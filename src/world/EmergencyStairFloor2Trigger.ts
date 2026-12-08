import * as THREE from 'three';
import { i18n } from '../i18n/LocalizationManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import { FLOOR_2_LANDING_BOUNDS } from './EmergencyStairwellBuilder';

export type StairFloor2Band = 'below' | 'landing' | 'above' | 'other';
export type StairApproachOrigin = 'none' | 'below' | 'above' | 'interior';

const STAIR_FLOOR2_STORAGE_KEY = 'kfir_last_shift_stair_f2_seen';

const STAIRWELL_ENVELOPE = {
  minX: 45.15,
  maxX: 50.0,
  minZ: 13.0,
  maxZ: 24.6,
} as const;

export interface TriggerStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): TriggerStorage | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  if (typeof localStorage !== 'undefined') {
    return localStorage;
  }
  return null;
}

/**
 * One-time Floor 2 exterior emergency stairwell dialogue trigger.
 * Fires automatically ONLY when ascending the exterior staircase from below (F1 -> F2 landing),
 * never when descending from Floor 3 or walking around Floor 2 interior, and persists state.
 */
export class EmergencyStairFloor2Trigger {
  private triggered: boolean;
  private lastBand: StairFloor2Band = 'other';
  private lastNonLandingOrigin: StairApproachOrigin = 'none';
  private readonly persistKey: string | null;
  private readonly storage: TriggerStorage | null;
  private persistenceEnabled = true;

  constructor(
    persistKey: string | null = STAIR_FLOOR2_STORAGE_KEY,
    storage: TriggerStorage | null = getDefaultStorage(),
  ) {
    this.persistKey = persistKey;
    this.storage = storage;
    this.triggered = this.loadPersisted();
  }

  setPersistenceEnabled(enabled: boolean): void {
    this.persistenceEnabled = enabled;
  }

  hasTriggered(): boolean {
    return this.triggered;
  }

  restoreTriggeredState(triggered: boolean): void {
    this.triggered = triggered;
    this.lastBand = 'other';
    this.lastNonLandingOrigin = 'none';
  }

  reset(clearStorage = true): void {
    this.triggered = false;
    this.lastBand = 'other';
    this.lastNonLandingOrigin = 'none';
    if (clearStorage && this.persistKey && this.storage) {
      try {
        this.storage.removeItem(this.persistKey);
      } catch {
        // Ignore storage errors
      }
    }
  }

  /** Evaluates Kfir's current position and surface, returning true only when the dialogue fires. */
  update(
    pos: THREE.Vector3,
    supportingSurfaceId: string | null,
    dialogue: DialogueManager,
    allowTrigger = true,
  ): boolean {
    const inStairwellXZ =
      pos.x >= STAIRWELL_ENVELOPE.minX &&
      pos.x <= STAIRWELL_ENVELOPE.maxX &&
      pos.z >= STAIRWELL_ENVELOPE.minZ &&
      pos.z <= STAIRWELL_ENVELOPE.maxZ;

    const insideLandingXZ =
      pos.x >= FLOOR_2_LANDING_BOUNDS.minX &&
      pos.x <= FLOOR_2_LANDING_BOUNDS.maxX &&
      pos.z >= FLOOR_2_LANDING_BOUNDS.minZ &&
      pos.z <= FLOOR_2_LANDING_BOUNDS.maxZ;

    let band: StairFloor2Band = this.lastBand;

    if (!inStairwellXZ) {
      band = 'other';
      this.lastNonLandingOrigin = 'interior';
    } else if (pos.y < 5.15) {
      band = 'below';
      this.lastNonLandingOrigin = 'below';
    } else if (pos.y > 6.45) {
      band = 'above';
      this.lastNonLandingOrigin = 'above';
    } else if (
      supportingSurfaceId === 'stair-landing-2' ||
      (insideLandingXZ &&
        pos.y >= FLOOR_2_LANDING_BOUNDS.minY &&
        pos.y <= FLOOR_2_LANDING_BOUNDS.maxY)
    ) {
      band = 'landing';
    }

    const enteredLanding = band === 'landing' && this.lastBand !== 'landing';
    const ascendingFromBelow = this.lastNonLandingOrigin === 'below';
    this.lastBand = band;

    if (this.triggered || !allowTrigger || !enteredLanding || !ascendingFromBelow) {
      return false;
    }

    this.triggered = true;
    this.savePersisted();

    dialogue.start(i18n.t('speaker.KFIR'), [
      {
        speaker: i18n.t('speaker.KFIR'),
        speakerKey: 'speaker.KFIR',
        text: i18n.t('stair.floor2.1'),
        textKey: 'stair.floor2.1',
      },
    ]);

    return true;
  }

  private loadPersisted(): boolean {
    if (!this.persistKey || !this.storage) {
      return false;
    }
    try {
      return this.storage.getItem(this.persistKey) === '1';
    } catch {
      return false;
    }
  }

  private savePersisted(): void {
    if (!this.persistenceEnabled || !this.persistKey || !this.storage) {
      return;
    }
    try {
      this.storage.setItem(this.persistKey, '1');
    } catch {
      // Ignore storage errors
    }
  }
}
