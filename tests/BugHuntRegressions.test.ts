import { describe, expect, it } from 'vitest';
import { SaveManager, SAVE_STORAGE_KEY, type SaveStorage } from '../src/core/SaveManager';
import {
  AchievementManager,
  ACHIEVEMENT_STORAGE_KEY,
} from '../src/core/AchievementManager';

function createMemoryStorage(): SaveStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

const baseSave = {
  missionIndex: 2,
  objectiveIndex: 1,
  status: 'active' as const,
  money: 120,
  completedMissions: ['mission-00'],
  completedSubTargets: [],
  rewardItemIds: ['reward-x'],
};

describe('bug hunt regressions', () => {
  it('world collectibles survive a save/load round-trip', () => {
    const storage = createMemoryStorage();
    const saves = new SaveManager(storage);
    saves.save({
      ...baseSave,
      collectedIds: ['perfume-dior', 'watch-tag', 'keycard-spare', 'reward-x'],
    });
    const loaded = saves.load();
    expect(loaded?.collectedIds).toEqual([
      'perfume-dior',
      'watch-tag',
      'keycard-spare',
      'reward-x',
    ]);
  });

  it('old saves without collectedIds still load (undefined, not a crash)', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      SAVE_STORAGE_KEY,
      JSON.stringify({ ...baseSave, version: 1, savedAt: 1 }),
    );
    const loaded = new SaveManager(storage).load();
    expect(loaded).not.toBeNull();
    expect(loaded?.collectedIds).toBeUndefined();
    expect(loaded?.rewardItemIds).toEqual(['reward-x']);
  });

  it('drive-distance achievement progress persists before any unlock', () => {
    const storage = createMemoryStorage();
    const achievements = new AchievementManager(undefined, storage);
    achievements.noteDriveDistance(200);
    const raw = storage.map.get(ACHIEVEMENT_STORAGE_KEY);
    expect(raw).toBeDefined();
    expect(JSON.parse(raw!).driveDistanceM).toBe(200);

    const restored = new AchievementManager(undefined, storage);
    restored.noteDriveDistance(60);
    expect(restored.isUnlocked('full_tank')).toBe(true);
  });
});
