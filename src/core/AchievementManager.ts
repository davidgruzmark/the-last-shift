import type { EventBus, GameEvents } from './EventBus';
import { i18n } from '../i18n/LocalizationManager';

export const ACHIEVEMENT_STORAGE_KEY = 'kfir_last_shift_achievements_v1';
export const FULL_TANK_DISTANCE_M = 250;

export type AchievementId =
  | 'first_day'
  | 'security_pro'
  | 'watch_collector'
  | 'perfume_king'
  | 'hat_trick'
  | 'steak_master'
  | 'full_tank'
  | 'love_is_waiting'
  | 'last_shift';

export interface AchievementDef {
  readonly id: AchievementId;
  readonly titleKey: string;
  readonly descKey: string;
}

export const ACHIEVEMENTS: readonly AchievementDef[] = [
  { id: 'first_day', titleKey: 'achievement.firstDay.title', descKey: 'achievement.firstDay.desc' },
  { id: 'security_pro', titleKey: 'achievement.securityPro.title', descKey: 'achievement.securityPro.desc' },
  { id: 'watch_collector', titleKey: 'achievement.watchCollector.title', descKey: 'achievement.watchCollector.desc' },
  { id: 'perfume_king', titleKey: 'achievement.perfumeKing.title', descKey: 'achievement.perfumeKing.desc' },
  { id: 'hat_trick', titleKey: 'achievement.hatTrick.title', descKey: 'achievement.hatTrick.desc' },
  { id: 'steak_master', titleKey: 'achievement.steakMaster.title', descKey: 'achievement.steakMaster.desc' },
  { id: 'full_tank', titleKey: 'achievement.fullTank.title', descKey: 'achievement.fullTank.desc' },
  { id: 'love_is_waiting', titleKey: 'achievement.loveIsWaiting.title', descKey: 'achievement.loveIsWaiting.desc' },
  { id: 'last_shift', titleKey: 'achievement.lastShift.title', descKey: 'achievement.lastShift.desc' },
];

export interface AchievementStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function defaultStorage(): AchievementStorage | null {
  if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  if (typeof localStorage !== 'undefined') return localStorage;
  return null;
}

/**
 * Persistent achievement unlocks with toast events. Unlocks survive New Game.
 */
export class AchievementManager {
  private readonly unlocked = new Set<AchievementId>();
  private driveDistanceM = 0;
  private readonly storage: AchievementStorage | null;
  private readonly eventBus?: EventBus<GameEvents>;
  private persistenceEnabled = true;

  constructor(eventBus?: EventBus<GameEvents>, storage: AchievementStorage | null = defaultStorage()) {
    this.eventBus = eventBus;
    this.storage = storage;
    this.restore();
  }

  setPersistenceEnabled(enabled: boolean): void {
    this.persistenceEnabled = enabled;
  }

  getUnlockedIds(): AchievementId[] {
    return ACHIEVEMENTS.map((a) => a.id).filter((id) => this.unlocked.has(id));
  }

  isUnlocked(id: AchievementId): boolean {
    return this.unlocked.has(id);
  }

  getDriveDistanceM(): number {
    return this.driveDistanceM;
  }

  noteMissionCompleted(missionId: string, completedCampaignCount: number): void {
    if (missionId === 'mission-00' || completedCampaignCount >= 1) {
      this.unlock('first_day');
    }
    if (completedCampaignCount >= 5) {
      this.unlock('security_pro');
    }
  }

  noteCollections(
    watches: number,
    perfumes: number,
    perfumeTotal: number,
    watchTotal = 0,
  ): void {
    // Collect-all is tied to the obtainable totals, so removing/hiding
    // collectibles (Part C) can never make these achievements impossible.
    if (watchTotal > 0 && watches >= watchTotal) this.unlock('watch_collector');
    if (perfumeTotal > 0 && perfumes >= perfumeTotal) this.unlock('perfume_king');
  }

  noteFootballGoals(kfirScore: number): void {
    if (kfirScore >= 3) this.unlock('hat_trick');
  }

  noteSteakResult(won: boolean | null, reasonKey: string | null): void {
    if (won && reasonKey === 'steak.result.perfect') this.unlock('steak_master');
  }

  noteDriveDistance(deltaM: number): void {
    if (deltaM <= 0) return;
    const before = this.driveDistanceM;
    this.driveDistanceM += deltaM;
    if (this.driveDistanceM >= FULL_TANK_DISTANCE_M) {
      this.unlock('full_tank');
    } else if (Math.floor(this.driveDistanceM / 10) > Math.floor(before / 10)) {
      // Persist progress every 10 m so quitting mid-way doesn't reset it;
      // unlock() alone was the only persist trigger.
      this.persist();
    }
  }

  noteReachedShiran(): void {
    this.unlock('love_is_waiting');
  }

  noteCampaignComplete(): void {
    this.unlock('last_shift');
  }

  unlock(id: AchievementId): boolean {
    if (!this.persistenceEnabled) return false;
    if (this.unlocked.has(id)) return false;
    this.unlocked.add(id);
    this.persist();
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    if (def) {
      this.eventBus?.emit('achievement:unlocked', {
        id,
        title: i18n.t(def.titleKey),
        description: i18n.t(def.descKey),
      });
    }
    return true;
  }

  private restore(): void {
    if (!this.storage) return;
    try {
      const raw = this.storage.getItem(ACHIEVEMENT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as { unlocked?: unknown; driveDistanceM?: unknown };
      if (Array.isArray(parsed.unlocked)) {
        for (const id of parsed.unlocked) {
          if (ACHIEVEMENTS.some((a) => a.id === id)) this.unlocked.add(id as AchievementId);
        }
      }
      if (typeof parsed.driveDistanceM === 'number' && Number.isFinite(parsed.driveDistanceM)) {
        this.driveDistanceM = Math.max(0, parsed.driveDistanceM);
      }
    } catch {
      // Ignore corrupt achievement saves.
    }
  }

  private persist(): void {
    if (!this.storage) return;
    try {
      this.storage.setItem(
        ACHIEVEMENT_STORAGE_KEY,
        JSON.stringify({
          unlocked: Array.from(this.unlocked),
          driveDistanceM: this.driveDistanceM,
        }),
      );
    } catch {
      // Ignore storage errors.
    }
  }
}
