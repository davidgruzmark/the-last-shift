import * as THREE from 'three';
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { BeerCollection, BEER_CATALOG } from '../src/collectibles/BeerCollection';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { PerfumeCollection, PERFUME_CATALOG } from '../src/collectibles/PerfumeCollection';
import { WatchCollection, WATCH_CATALOG } from '../src/collectibles/WatchCollection';
import { WorldCollectionProps } from '../src/collectibles/WorldCollectionProps';
import { AchievementManager } from '../src/core/AchievementManager';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SaveManager, SAVE_VERSION, type SaveStorage } from '../src/core/SaveManager';
import { createInitialGameState } from '../src/game/GameState';
import { i18n } from '../src/i18n/LocalizationManager';
import { TRANSLATIONS } from '../src/i18n/translations';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { FootballMiniGame, FOOTBALL_PITCH_BOUNDS, FOOTBALL_WIN_GOALS } from '../src/minigames/FootballMiniGame';
import {
  ALL_CAMPAIGN_MISSIONS,
  CAMPAIGN_MISSIONS,
  formatShiftClock,
  getMissionClockMinutes,
  MISSION_CLOCK_MINUTES,
  SHIFT_END_MINUTES,
  SHIFT_START_MINUTES,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';
import { DayNightSystem, nightFactorForClockMinutes } from '../src/world/DayNightSystem';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';

function memoryStorage(): SaveStorage & { store: Map<string, string> } {
  const store = new Map<string, string>();
  return {
    store,
    getItem: (k) => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: (k) => void store.delete(k),
  };
}

describe('Part C — collectibles cleanup + Goldstar', () => {
  afterEach(() => i18n.setLanguage('en'));

  it('final collectible list is 3 perfumes + 0 watches + 3 beers = 6 (Heineken/TAG removed)', () => {
    const bus = new EventBus<GameEvents>();
    const cm = new CollectibleManager(bus);
    const perfumes = new PerfumeCollection(cm, bus);
    const watches = new WatchCollection(cm, bus);
    const beers = new BeerCollection(cm, bus, null, null);

    expect(PERFUME_CATALOG.map((p) => p.id)).toEqual([
      'perfume-armani-code',
      'perfume-dior-sauvage',
      'perfume-jimmy-choo-man',
    ]);
    expect(watches.getEntries()).toEqual([]);
    expect(BEER_CATALOG.map((b) => b.id)).toEqual([
      'beer-weihenstephaner',
      'beer-goldstar',
      'beer-stella-artois',
    ]);
    const total =
      perfumes.getProgress().total + watches.getProgress().total + beers.getProgress().total;
    expect(total).toBe(6);

    const state = createInitialGameState();
    expect(state.perfumesTotal + state.watchesTotal + state.beersTotal).toBe(6);
    expect(state.shiftClockText).toBe('06:00');

    // Rolex data is kept but hidden/not obtainable; Casio/Omega/JPG are gone.
    expect(WATCH_CATALOG.find((w) => w.id === 'watch-rolex-daytona')?.obtainableInBuild).toBe(false);
    expect(WATCH_CATALOG.some((w) => w.id === 'watch-gshock')).toBe(false);
    expect(WATCH_CATALOG.some((w) => w.id === 'watch-omega-seamaster')).toBe(false);
  });

  it('old saves with removed/hidden items and Maccabi do not crash or break counts', () => {
    const bus = new EventBus<GameEvents>();
    const cm = new CollectibleManager(bus);
    cm.restoreCollectedIds([
      'perfume-jpg-le-male',
      'watch-gshock',
      'watch-omega-seamaster',
      'watch-rolex-daytona',
      'beer-maccabi',
      'perfume-dior-sauvage',
      'watch-tag-carrera',
      'beer-heineken',
    ]);
    // TAG Heuer + Heineken are retired: stripped from old saves.
    expect(cm.getCollectedIds().sort()).toEqual(['beer-goldstar', 'perfume-dior-sauvage']);
    expect(cm.grantRewardItem('watch-tag-carrera', 'TAG')).toBe(false);
    expect(cm.grantRewardItem('beer-heineken', 'Heineken')).toBe(false);

    const perfumes = new PerfumeCollection(cm, bus);
    const watches = new WatchCollection(cm, bus);
    const beers = new BeerCollection(cm, bus, null, null);
    expect(perfumes.getProgress()).toEqual({ collected: 1, total: 3 });
    expect(watches.getProgress()).toEqual({ collected: 0, total: 0 });
    expect(beers.getProgress()).toEqual({ collected: 1, total: 3 });
    expect(watches.hasLegendaryWatch()).toBe(false);

    // Persisted beer storage with Maccabi migrates to Goldstar too.
    const storage = memoryStorage();
    storage.setItem('beers', JSON.stringify(['beer-maccabi', 'beer-heineken']));
    const cm2 = new CollectibleManager(new EventBus<GameEvents>());
    const beers2 = new BeerCollection(cm2, undefined, 'beers', storage);
    expect(beers2.hasBeer('beer-goldstar')).toBe(true);
    // Heineken in the old beer save is dropped; Maccabi still migrates.
    expect(beers2.getProgress()).toEqual({ collected: 1, total: 3 });
  });

  it('collect-all achievements are reachable with the new totals', () => {
    const achievements = new AchievementManager(undefined, memoryStorage());
    achievements.noteCollections(2, 3);
    expect(achievements.isUnlocked('perfume_king')).toBe(false);
    achievements.noteCollections(3, 3);
    expect(achievements.isUnlocked('perfume_king')).toBe(true);
  });

  it('Goldstar bench bottle cannot be picked up directly; trying explains the Yossi 1v1 (EN+HE)', () => {
    const bus = new EventBus<GameEvents>();
    const cm = new CollectibleManager(bus);
    const perfumes = new PerfumeCollection(cm, bus);
    const watches = new WatchCollection(cm, bus);
    const beers = new BeerCollection(cm, bus, null, null);
    const interactions = new InteractionManager(bus);
    const palette = createPalette(new AssetManager());
    const props = new WorldCollectionProps(palette, interactions, cm, perfumes, watches, bus, {
      beers,
    });
    expect(props.group.getObjectByName('CollectionProp_beer-goldstar')).toBeDefined();
    expect(props.group.getObjectByName('CollectionProp_beer-maccabi')).toBeUndefined();

    const notes: GameEvents['mission:notification'][] = [];
    bus.on('mission:notification', (n) => notes.push(n));

    const pos = WORLD_ANCHORS.parking.beerGoldstar.position.clone();
    interactions.update(0.25, pos, 0, true);
    expect(interactions.getActiveTarget()?.id).toBe('beer-goldstar');
    expect(interactions.interact()).toBe(true);
    expect(beers.hasBeer('beer-goldstar')).toBe(false);
    expect(notes.at(-1)?.subtitle).toContain('beating him 1-on-1');
    expect(notes.at(-1)?.subtitle).toContain('Yossi');

    i18n.setLanguage('he');
    interactions.update(0.25, pos, 0, true);
    expect(interactions.interact()).toBe(true);
    expect(beers.hasBeer('beer-goldstar')).toBe(false);
    expect(notes.at(-1)?.subtitle).toContain('יוסי');
    expect(notes.at(-1)?.subtitle).toContain('1 על 1');
  });

  it('winning the 1v1 vs Yossi grants Goldstar once; bench bottle then hides', () => {
    const bus = new EventBus<GameEvents>();
    const cm = new CollectibleManager(bus);
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, cm);
    const beers = new BeerCollection(cm, bus, null, null);
    const interactions = new InteractionManager(bus);
    const palette = createPalette(new AssetManager());
    const football = new FootballMiniGame(palette, interactions, mm, bus, undefined, {
      collectibles: cm,
      phone,
      beers,
    });

    const perfumes = new PerfumeCollection(cm, bus);
    const watches = new WatchCollection(cm, bus);
    const props = new WorldCollectionProps(palette, interactions, cm, perfumes, watches, bus, {
      beers,
    });

    football.startMatch();
    const kfirPos = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.centerX,
      0,
      FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 1.8,
    );
    for (let goal = 1; goal <= FOOTBALL_WIN_GOALS; goal++) {
      if (football.getSnapshot().phase === 'goal_pause') {
        for (let t = 0; t < 35; t++) football.update(0.05, kfirPos, new THREE.Vector3());
      }
      football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.minZ + 2.2);
      football.opponentPosition.set(FOOTBALL_PITCH_BOUNDS.minX + 1.0, 0, FOOTBALL_PITCH_BOUNDS.centerZ);
      kfirPos.set(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.minZ + 3.2);
      expect(football.kick(kfirPos, new THREE.Vector3(0, 0, -1))).toBe(true);
      for (let t = 0; t < 30; t++) {
        football.update(0.04, kfirPos, new THREE.Vector3());
        if (football.getSnapshot().kfirScore === goal) break;
      }
      expect(football.getSnapshot().kfirScore).toBe(goal);
    }
    expect(football.getSnapshot().winner).toBe('kfir');
    expect(beers.hasBeer('beer-goldstar')).toBe(true);
    expect(beers.getProgress()).toEqual({ collected: 1, total: 3 });
    expect(cm.hasCollected('personal-football')).toBe(true);

    props.syncWithCollectibles(cm);
    expect(props.group.getObjectByName('CollectionProp_beer-goldstar')!.visible).toBe(false);
    // Granting again is a no-op.
    expect(beers.unlockBeer('beer-goldstar')).toBe(false);
    expect(beers.getProgress()).toEqual({ collected: 1, total: 3 });
  });
});

describe('Part F — shift clock 06:00-17:00, daylight until late dusk', () => {
  it('mission clock slots anticipate the final order', () => {
    expect(SHIFT_START_MINUTES).toBe(360);
    expect(SHIFT_END_MINUTES).toBe(1020);
    expect(formatShiftClock(getMissionClockMinutes(null))).toBe('06:00'); // perfume drawer / start
    expect(formatShiftClock(MISSION_CLOCK_MINUTES['mission-08'])).toBe('09:30'); // Security, morning
    expect(formatShiftClock(MISSION_CLOCK_MINUTES['mission-07'])).toBe('12:15'); // Steak
    expect(formatShiftClock(MISSION_CLOCK_MINUTES['mission-10'])).toBe('13:00'); // Code Brown
    expect(formatShiftClock(MISSION_CLOCK_MINUTES['mission-00'])).toBe('14:45'); // Lior, afternoon
    expect(formatShiftClock(MISSION_CLOCK_MINUTES['mission-09'])).toBe('16:45'); // Last Shift
    expect(formatShiftClock(getMissionClockMinutes('mission-09', 'campaign_complete'))).toBe('17:00');
    expect(formatShiftClock(getMissionClockMinutes('mission-09', 'ending'))).toBe('17:00');
  });

  it('no night before the late shift; dusk ramps 16:30 -> 17:00', () => {
    for (const minutes of [360, 570, 735, 780, 885, 990]) {
      expect(nightFactorForClockMinutes(minutes)).toBe(0);
    }
    expect(nightFactorForClockMinutes(1005)).toBeCloseTo(0.5);
    expect(nightFactorForClockMinutes(1020)).toBe(1);

    const dayNight = new DayNightSystem();
    expect(dayNight.getClockMinutes()).toBe(360);
    expect(dayNight.getMode()).toBe('day');
    dayNight.setClockMinutes(885, true);
    expect(dayNight.getMode()).toBe('day');
    expect(dayNight.getNightFactor()).toBe(0);
    dayNight.setClockMinutes(1005, true);
    expect(dayNight.getNightFactor()).toBeCloseTo(0.5);
    dayNight.setClockMinutes(1020, true);
    expect(dayNight.getNightFactor()).toBe(1);
  });
});

describe('Part G — no cash bonuses', () => {
  afterEach(() => i18n.setLanguage('en'));

  it('no mission reward carries money; non-cash trophies remain', () => {
    for (const mission of ALL_CAMPAIGN_MISSIONS) {
      expect('money' in mission.reward).toBe(false);
    }
    const byId = new Map(ALL_CAMPAIGN_MISSIONS.map((m) => [m.id, m]));
    expect(byId.get('mission-07')?.reward.itemId).toBe('golden-steak');
    expect(byId.get('mission-08')?.reward.itemId).toBe('security-commendation');
    expect(byId.get('mission-00')?.reward).toEqual({});
    expect(byId.get('mission-09')?.reward).toEqual({});
  });

  it('no money/bonus reward text in EN/HE dialogue', () => {
    for (const lang of ['en', 'he'] as const) {
      for (const [key, value] of Object.entries(TRANSLATIONS[lang])) {
        expect(value, `${lang}:${key}`).not.toMatch(/\$\d/);
        expect(value.toLowerCase(), `${lang}:${key}`).not.toContain('bonus');
        expect(value, `${lang}:${key}`).not.toContain('בונוס');
      }
    }
    expect(TRANSLATIONS.en['m7.complete']).toContain('Golden Steak');
    expect(TRANSLATIONS.en['m8.complete']).toContain('Chief Security Badge');
  });

  it('HUD/modal source has no $ badge or pay row', () => {
    const missionUi = fs.readFileSync('src/ui/MissionUI.ts', 'utf8');
    expect(missionUi).not.toContain('mission-money');
    expect(missionUi).not.toContain('moneyReward');
    expect(missionUi).not.toContain('payLabel');
    const hud = fs.readFileSync('src/ui/PrototypeHUD.ts', 'utf8');
    expect(hud).toContain('0/6');
    expect(hud).toContain('06:00');
  });

  it('old saves with a money field load, are stripped, and never re-written', () => {
    const storage = memoryStorage();
    const sm = new SaveManager(storage);
    storage.setItem(
      'kfir_last_shift_save_v1',
      JSON.stringify({
        version: SAVE_VERSION,
        campaignRevision: 2,
        missionIndex: 1,
        activeMissionId: 'mission-07',
        objectiveIndex: 0,
        status: 'active',
        money: 2900,
        completedMissions: ['mission-00'],
        completedSubTargets: [],
        rewardItemIds: ['watch-rolex-daytona', 'perfume-jpg-le-male', 'golden-steak'],
        collectedIds: ['watch-gshock', 'beer-maccabi'],
        savedAt: 1,
      }),
    );
    const loaded = sm.load();
    expect(loaded).not.toBeNull();
    expect(loaded && 'money' in loaded).toBe(false);

    const bus = new EventBus<GameEvents>();
    const cm = new CollectibleManager(bus);
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, cm);
    expect(mm.restoreSaveState(loaded!)).toBe(true);
    expect('money' in mm.getSnapshot()).toBe(false);
    // Retired reward items dropped; Golden Steak kept.
    expect(cm.hasCollected('watch-rolex-daytona')).toBe(false);
    expect(cm.hasCollected('perfume-jpg-le-male')).toBe(false);
    expect(cm.hasCollected('golden-steak')).toBe(true);
    const exported = mm.exportSaveState();
    expect('money' in exported).toBe(false);
    expect(exported.rewardItemIds).toEqual(['golden-steak']);

    sm.save(exported);
    const raw = storage.store.get('kfir_last_shift_save_v1')!;
    expect(raw).not.toContain('"money"');
    expect(sm.load()?.activeMissionId).toBe('mission-07');
  });

  it('a save without any money field also loads (new-format saves)', () => {
    const storage = memoryStorage();
    const sm = new SaveManager(storage);
    sm.save({
      campaignRevision: 2,
      missionIndex: 0,
      activeMissionId: 'mission-00',
      objectiveIndex: 0,
      status: 'active',
      completedMissions: [],
      completedSubTargets: [],
      rewardItemIds: [],
    });
    expect(sm.load()?.activeMissionId).toBe('mission-00');
  });
});
