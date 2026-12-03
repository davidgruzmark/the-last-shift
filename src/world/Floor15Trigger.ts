import * as THREE from 'three';
import { i18n } from '../i18n/LocalizationManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import { FLOOR_1_5_LANDING_BOUNDS } from './EmergencyStairwellBuilder';

export type StairElevationBand = 'below' | 'landing' | 'above';

const FLOOR_1_5_STORAGE_KEY = 'kfir_last_shift_floor15_seen';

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
 * One-time Floor 1.5 ascending dialogue trigger.
 * Fires automatically ONLY when ascending from below (F1 -> F1.5 landing) and
 * never when descending from upper floors (F2/F3 -> F1.5) or on repeated climbs.
 */
export class Floor15Trigger {
  private triggered: boolean;
  private lastBand: StairElevationBand = 'below';
  private lastNonLandingBand: 'below' | 'above' = 'below';
  private readonly persistKey: string | null;
  private readonly storage: TriggerStorage | null;

  constructor(
    persistKey: string | null = FLOOR_1_5_STORAGE_KEY,
    storage: TriggerStorage | null = getDefaultStorage(),
  ) {
    this.persistKey = persistKey;
    this.storage = storage;
    this.triggered = this.loadPersisted();
  }

  hasTriggered(): boolean {
    return this.triggered;
  }

  reset(clearStorage = true): void {
    this.triggered = false;
    this.lastBand = 'below';
    this.lastNonLandingBand = 'below';
    if (clearStorage && this.persistKey && this.storage) {
      try {
        this.storage.removeItem(this.persistKey);
      } catch {
        // Ignore storage errors
      }
    }
  }

  /** Evaluates Kfir's current position and surface, returning true only if dialogue fired this frame. */
  update(
    pos: THREE.Vector3,
    supportingSurfaceId: string | null,
    dialogue: DialogueManager,
    allowTrigger = true,
  ): boolean {
    const insideXZ =
      pos.x >= FLOOR_1_5_LANDING_BOUNDS.minX &&
      pos.x <= FLOOR_1_5_LANDING_BOUNDS.maxX &&
      pos.z >= FLOOR_1_5_LANDING_BOUNDS.minZ &&
      pos.z <= FLOOR_1_5_LANDING_BOUNDS.maxZ;

    let band: StairElevationBand = this.lastBand;
    if (pos.y < 2.2) {
      band = 'below';
    } else if (pos.y > 3.65) {
      band = 'above';
    } else if (
      supportingSurfaceId === 'stair-landing-1-5' ||
      (insideXZ &&
        pos.y >= FLOOR_1_5_LANDING_BOUNDS.minY &&
        pos.y <= FLOOR_1_5_LANDING_BOUNDS.maxY)
    ) {
      band = 'landing';
    }

    const enteredLanding = band === 'landing' && this.lastBand !== 'landing';
    const cameFromBelow = this.lastNonLandingBand === 'below';

    if (band === 'below' || band === 'above') {
      this.lastNonLandingBand = band;
    }
    this.lastBand = band;

    if (this.triggered || !allowTrigger || !enteredLanding || !cameFromBelow) {
      return false;
    }

    this.triggered = true;
    this.savePersisted();

    dialogue.start(i18n.t('speaker.KFIR'), [
      {
        speaker: i18n.t('speaker.KFIR'),
        speakerKey: 'speaker.KFIR',
        text: i18n.t('stair.floor15.1'),
        textKey: 'stair.floor15.1',
      },
      {
        speaker: i18n.t('speaker.KFIR'),
        speakerKey: 'speaker.KFIR',
        text: i18n.t('stair.floor15.2'),
        textKey: 'stair.floor15.2',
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
    if (!this.persistKey || !this.storage) {
      return;
    }
    try {
      this.storage.setItem(this.persistKey, '1');
    } catch {
      // Ignore storage errors
    }
  }
}
