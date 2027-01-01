import type { CampaignStatus, ControlRoomLockState } from '../missions/MissionManager';
import type { PerfumeChoice } from '../missions/MissionObjectives';

export type { PerfumeChoice };

export const SAVE_STORAGE_KEY = 'kfir_last_shift_save_v1';
export const SAVE_VERSION = 1;

/**
 * Campaign content revision (independent of SAVE_VERSION schema).
 * 1 = original campaign (Suspicious Activity opener, Perfume Heist in flow).
 * 2 = Lior's Loss opener (mission-00 rewritten), mission-05 archived.
 * 3 = Final order: Perfume Drawer (mission-11), Security Breach, Steak,
 *     Code Brown, Lior's Loss, The Last Shift. Pre-3 saves migrate in
 *     MissionManager.restoreSaveState (active mission identity preserved).
 * 4 = Wolt bridge intro to Steak (mission-07 objectives rewritten: hungry
 *     Omer -> radio the Giant -> phone order -> courier -> saleswoman ->
 *     steak). Pre-4 mid-Steak saves map onto the new stages in
 *     MissionManager.restoreSaveState (see migrateWoltObjectiveIndex).
 * Saves without this field predate revision tracking and count as revision 1.
 */
export const CAMPAIGN_REVISION = 4;


export interface CampaignSaveData {
  version: number;
  /** Optional for pre-revision saves; absent means revision 1. */
  campaignRevision?: number;
  missionIndex: number;
  activeMissionId?: string;
  objectiveIndex: number;
  status: CampaignStatus;
  /** Legacy cash-bonus field (removed in Part G): accepted and ignored on load, never written. */
  money?: number;
  completedMissions: string[];
  completedSubTargets: string[];
  rewardItemIds: string[];
  /** All collected item ids (world pickups + rewards). Optional for old saves. */
  collectedIds?: string[];
  /** Perfume picked in the mission-11 drawer scene. Absent in old saves. */
  perfumeChoice?: PerfumeChoice;
  /** Kfir took the Stella Artois home for the ending couch beer. */
  stellaTakenHome?: boolean;
  m0StoppedSuspects?: string[];
  m8NeutralizedIntruders?: string[];
  /**
   * Shiran's break-in message state. Absent = not arrived yet (or an old
   * save; MissionManager then derives it from completed missions).
   */
  shiranBreakInState?: 'pending' | 'answered';
  controlRoomLockState?: ControlRoomLockState;
  playerX?: number;
  playerY?: number;
  playerZ?: number;
  playerFacingYaw?: number;
  vehicleId?: string;
  vehicleX?: number;
  vehicleY?: number;
  vehicleZ?: number;
  vehicleYaw?: number;
  savedAt: number;
}

function optionalFinite(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

export interface SaveStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function getDefaultStorage(): SaveStorage | null {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  if (typeof localStorage !== 'undefined') {
    return localStorage;
  }
  return null;
}

function isValidStatus(value: unknown): value is CampaignStatus {
  return (
    value === 'idle' ||
    value === 'active' ||
    value === 'completed_screen' ||
    value === 'campaign_complete' ||
    value === 'ending'
  );
}

/**
 * Versioned campaign save persistence backed by localStorage.
 * Safely isolates campaign progression from standalone collectible/setting keys.
 */
export class SaveManager {
  private readonly storage: SaveStorage | null;
  private readonly storageKey: string;

  constructor(storage: SaveStorage | null = getDefaultStorage(), storageKey = SAVE_STORAGE_KEY) {
    this.storage = storage;
    this.storageKey = storageKey;
  }

  load(): CampaignSaveData | null {
    if (!this.storage) return null;
    try {
      const raw = this.storage.getItem(this.storageKey);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<CampaignSaveData> | null;
      if (!parsed || typeof parsed !== 'object') return null;
      if (parsed.version !== SAVE_VERSION) return null;
      if (typeof parsed.missionIndex !== 'number' || !Number.isInteger(parsed.missionIndex)) {
        return null;
      }
      if (typeof parsed.objectiveIndex !== 'number' || !Number.isInteger(parsed.objectiveIndex)) {
        return null;
      }
      if (!isValidStatus(parsed.status)) return null;
      if (!Array.isArray(parsed.completedMissions) || !Array.isArray(parsed.completedSubTargets)) {
        return null;
      }
      if (!Array.isArray(parsed.rewardItemIds)) return null;

      const lockState: ControlRoomLockState | undefined =
        parsed.controlRoomLockState === 'none' ||
        parsed.controlRoomLockState === 'required' ||
        parsed.controlRoomLockState === 'secured'
          ? parsed.controlRoomLockState
          : undefined;

      return {
        version: SAVE_VERSION,
        campaignRevision:
          typeof parsed.campaignRevision === 'number' &&
          Number.isInteger(parsed.campaignRevision)
            ? parsed.campaignRevision
            : undefined,
        missionIndex: parsed.missionIndex,
        activeMissionId:
          typeof parsed.activeMissionId === 'string' ? parsed.activeMissionId : undefined,
        objectiveIndex: parsed.objectiveIndex,
        status: parsed.status,
        completedMissions: parsed.completedMissions.filter((v): v is string => typeof v === 'string'),
        completedSubTargets: parsed.completedSubTargets.filter(
          (v): v is string => typeof v === 'string',
        ),
        rewardItemIds: parsed.rewardItemIds.filter((v): v is string => typeof v === 'string'),
        collectedIds: Array.isArray(parsed.collectedIds)
          ? parsed.collectedIds.filter((v): v is string => typeof v === 'string')
          : undefined,
        stellaTakenHome: parsed.stellaTakenHome === true ? true : undefined,
        perfumeChoice:
          parsed.perfumeChoice === 'acqua-di-gio' ||
          parsed.perfumeChoice === 'le-male-le-parfum'
            ? parsed.perfumeChoice
            : undefined,
        m0StoppedSuspects: Array.isArray(parsed.m0StoppedSuspects)
          ? parsed.m0StoppedSuspects.filter((v): v is string => typeof v === 'string')
          : [],
        m8NeutralizedIntruders: Array.isArray(parsed.m8NeutralizedIntruders)
          ? parsed.m8NeutralizedIntruders.filter((v): v is string => typeof v === 'string')
          : [],
        shiranBreakInState:
          parsed.shiranBreakInState === 'pending' ||
          parsed.shiranBreakInState === 'answered'
            ? parsed.shiranBreakInState
            : undefined,
        controlRoomLockState: lockState,
        playerX: optionalFinite(parsed.playerX),
        playerY: optionalFinite(parsed.playerY),
        playerZ: optionalFinite(parsed.playerZ),
        playerFacingYaw: optionalFinite(parsed.playerFacingYaw),
        vehicleId: typeof parsed.vehicleId === 'string' ? parsed.vehicleId : undefined,
        vehicleX: optionalFinite(parsed.vehicleX),
        vehicleY: optionalFinite(parsed.vehicleY),
        vehicleZ: optionalFinite(parsed.vehicleZ),
        vehicleYaw: optionalFinite(parsed.vehicleYaw),
        savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : 0,
      };
    } catch {
      return null;
    }
  }

  save(data: Omit<CampaignSaveData, 'version' | 'savedAt'>): void {
    if (!this.storage) return;
    try {
      const { money: _legacyMoney, ...rest } = data;
      const payload: CampaignSaveData = {
        ...rest,
        version: SAVE_VERSION,
        savedAt: Date.now(),
      };
      this.storage.setItem(this.storageKey, JSON.stringify(payload));
    } catch {
      // Ignore storage quota/availability errors cleanly
    }
  }

  clear(): void {
    if (!this.storage) return;
    try {
      this.storage.removeItem(this.storageKey);
    } catch {
      // Ignore storage errors cleanly
    }
  }
}
