import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { PARKING_ROAD_EXIT, WORLD_ZONES } from '../src/config/constants';
import {
  AchievementManager,
  FULL_TANK_DISTANCE_M,
} from '../src/core/AchievementManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import { TRANSLATIONS } from '../src/i18n/translations';
import { CAMPAIGN_MISSIONS, formatMissionBannerTitle } from '../src/missions/MissionDefinitions';
import { HomeSweetHomeEnding } from '../src/missions/HomeSweetHomeEnding';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { MissionUI } from '../src/ui/MissionUI';
import { PhoneManager } from '../src/ui/PhoneManager';
import type { EndingUI } from '../src/ui/EndingUI';
import { SaveManager, type SaveStorage } from '../src/core/SaveManager';
import { AssetManager } from '../src/core/AssetManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { RoadTrafficSystem } from '../src/world/RoadTrafficSystem';
import { WorldManager } from '../src/world/WorldManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { music } from '../src/audio/MusicSystem';
import { ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import { sfx } from '../src/audio/SoundEffects';
import { MissionsPanelUI } from '../src/ui/MissionsPanelUI';

function createMemoryStorage(): SaveStorage & { getItem: (key: string) => string | null } {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
}

function createMockElement(id = ''): any {
  const byId = new Map<string, any>();
  const el: any = {
    id,
    innerHTML: '',
    textContent: '',
    classSet: new Set<string>(),
    style: {},
    classList: {
      add: (...c: string[]) => c.forEach((x) => el.classSet.add(x)),
      remove: (...c: string[]) => c.forEach((x) => el.classSet.delete(x)),
      toggle: (c: string, force?: boolean) => {
        if (force === true) el.classSet.add(c);
        else if (force === false) el.classSet.delete(c);
        else if (el.classSet.has(c)) el.classSet.delete(c);
        else el.classSet.add(c);
        return el.classSet.has(c);
      },
      contains: (c: string) => el.classSet.has(c),
    },
    setAttribute: () => {},
    appendChild: (child: unknown) => {
      el.children = el.children ?? [];
      el.children.push(child);
    },
    addEventListener: () => {},
    blur: () => {},
    remove: () => {},
    querySelector: (sel: string) => {
      const clean = sel.startsWith('#') || sel.startsWith('.') ? sel.slice(1) : sel;
      if (!byId.has(clean)) byId.set(clean, createMockElement(clean));
      return byId.get(clean);
    },
    querySelectorAll: () => [],
  };
  return el;
}

function stubEndingUI(): EndingUI {
  return {
    showComplete() {},
    showCall() {},
    showTheEnd() {},
    hide() {},
    isVisible() {
      return false;
    },
    dispose() {},
  } as unknown as EndingUI;
}

describe('Phase 7 polish and finale defect repairs', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('shows Mission 6 started on the Mission 9 / mission-09 banner', () => {
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevWin = (globalThis as Record<string, unknown>).window;
    const hudRoot = createMockElement('hud-root');
    (globalThis as Record<string, unknown>).document = {
      createElement: () => createMockElement(),
      documentElement: { lang: 'en', dir: 'ltr' },
      activeElement: null,
    };
    (globalThis as Record<string, unknown>).window = {
      setTimeout: () => 1,
      clearTimeout: () => {},
    };
    try {
      const bus = new EventBus<GameEvents>();
      const mm = new MissionManager(
        CAMPAIGN_MISSIONS,
        bus,
        new DialogueManager(bus),
        new PhoneManager(bus, false),
      );
      const ui = new MissionUI(hudRoot as unknown as HTMLElement, bus, mm);
      mm.startCampaign(6);
      const banner = (ui as unknown as { container: { querySelector: (s: string) => { innerHTML: string } } })
        .container.querySelector('#mission-banner');
      expect(formatMissionBannerTitle('mission-09', 'started')).toBe('MISSION 7 STARTED');
      expect(banner.innerHTML).toContain('MISSION 7 STARTED');
      expect(banner.innerHTML).not.toContain('MISSION 5 STARTED');
      expect(banner.innerHTML).toContain('THE LAST SHIFT');
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  });

  it('widens the road and keeps traffic lanes clear of the center route', () => {
    expect(WORLD_ZONES.road.maxX - WORLD_ZONES.road.minX).toBeGreaterThanOrEqual(14);
    expect(PARKING_ROAD_EXIT.maxX - PARKING_ROAD_EXIT.minX).toBeGreaterThanOrEqual(10);

    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const traffic = new RoadTrafficSystem(world.palette, collision);
    const cars = traffic.getCars();
    expect(Math.abs(cars[0].position.x - 50.5)).toBeGreaterThan(3.5);
    expect(Math.abs(cars[1].position.x - 50.5)).toBeGreaterThan(3.5);
    expect(collision.isPositionClear(new THREE.Vector3(50.5, 0, 84), 1.2, 1.6)).toBe(true);
  });

  it('frames Shiran in the open doorway during HOME SWEET HOME dialogue', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const kfirRig = createKfirModel(world.palette);
    const ending = new HomeSweetHomeEnding({
      worldRoot: world.root,
      kfirRig,
      dialogue,
      phone: new PhoneManager(bus, true),
      endingUI: stubEndingUI(),
      onFinished: () => {},
    });
    ending.start();
    for (let i = 0; i < 90 && ending.getPhase() !== 'dialogue'; i++) {
      ending.update(1 / 30);
    }
    expect(ending.getPhase()).toBe('dialogue');
    const shiran = world.root.getObjectByName('npc-shiran')!;
    const door = world.root.getObjectByName('home-front-door')!;
    expect(shiran.position.x).toBeGreaterThan(50.1);
    expect(shiran.position.x).toBeLessThan(50.9);
    expect(shiran.position.z).toBeLessThan(100.4);
    expect(door.position.x).toBeLessThan(49.7);
    expect(door.position.z).toBeGreaterThan(100.2);
    expect(kfirRig.hips.position.y).toBeGreaterThan(0.7);
    expect(kfirRig.root.position.x).toBeLessThan(50.0);
    expect(kfirRig.root.position.z).toBeLessThan(99.5);
    expect(Math.hypot(kfirRig.root.position.x - door.position.x, kfirRig.root.position.z - door.position.z)).toBeGreaterThan(1.2);
    expect(WORLD_ANCHORS.home.keysDrop.position.x).toBeCloseTo(52.85);
    expect(WORLD_ANCHORS.home.keysDrop.position.z).toBeCloseTo(102.55);

    dialogue.close();
    for (let i = 0; i < 240 && ending.getPhase() !== 'keys'; i++) {
      if (dialogue.isActive()) dialogue.advance();
      ending.update(1 / 30);
    }
    expect(ending.getPhase()).toBe('keys');
    expect(kfirRig.root.position.z).toBeLessThan(102.2);
    expect(collision.isPositionClear(kfirRig.root.position, 0.35, 1.6)).toBe(true);

    dialogue.close();
    for (let i = 0; i < 420 && ending.getPhase() !== 'pullback'; i++) {
      ending.update(1 / 30);
    }
    expect(ending.getPhase()).toBe('pullback');
    expect(door.position.z).toBeGreaterThan(99.8);
    for (let i = 0; i < 60 && ending.getPhase() === 'pullback'; i++) {
      ending.update(1 / 30);
      expect(ending.getCameraPose().position.z).toBeLessThan(99.4);
    }
    for (let i = 0; i < 80 && ending.getPhase() !== 'complete'; i++) {
      ending.update(1 / 30);
    }
    expect(ending.getPhase()).toBe('complete');
    const pullback = ending.getCameraPose();
    expect(pullback.position.y).toBeLessThan(3.1);
    expect(pullback.position.z).toBeLessThan(96.5);
    expect(pullback.position.z).toBeGreaterThan(86);

    const parked = WORLD_ANCHORS.home.parkedCar.position;
    expect(Math.abs(parked.x - 50.5)).toBeGreaterThan(5.5);
    expect(parked.z).toBeLessThan(pullback.lookAt.z);
    expect(collision.isPositionClear(parked, 1.2, 1.6)).toBe(true);
  });

  it('seats Kfir and Shiran, holds THE END, and ignores skipToEnd while idle', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const kfirRig = createKfirModel(world.palette);
    let finished = 0;
    let endVisible = false;
    const ending = new HomeSweetHomeEnding({
      worldRoot: world.root,
      kfirRig,
      dialogue,
      phone: new PhoneManager(bus, true),
      endingUI: {
        showComplete() {},
        showCall() {},
        showTheEnd() {
          endVisible = true;
        },
        hide() {
          endVisible = false;
        },
        isVisible() {
          return endVisible;
        },
        dispose() {},
      } as unknown as EndingUI,
      onFinished: () => {
        finished += 1;
      },
    });

    ending.skipToEnd();
    expect(ending.getPhase()).toBe('idle');
    expect(finished).toBe(0);

    ending.start();
    for (let i = 0; i < 90 && ending.getPhase() !== 'dialogue'; i++) {
      ending.update(1 / 30);
    }
    dialogue.close();
    for (let i = 0; i < 480 && ending.getPhase() !== 'sit'; i++) {
      ending.update(1 / 30);
    }
    expect(ending.getPhase()).toBe('sit');
    ending.update(1 / 30);
    expect(kfirRig.hips.position.y).toBeLessThan(0.55);
    expect(kfirRig.leftLeg.rotation.x).toBeLessThan(-1);
    const shiranHips = world.root.getObjectByName('npc-shiran-hips')!;
    expect(shiranHips.position.y).toBeLessThan(0.55);
    expect(world.root.getObjectByName('npc-shiran')!.position.x).toBeLessThan(49);

    ending.skipToEnd();
    expect(ending.getPhase()).toBe('end');
    expect(ending.isHoldingTheEnd()).toBe(true);
    for (let i = 0; i < 120; i++) ending.update(1 / 30);
    expect(finished).toBe(1);
    expect(ending.isActive()).toBe(true);
    expect(ending.isHoldingTheEnd()).toBe(true);
    expect(endVisible).toBe(true);
    ending.dismiss();
    expect(ending.isActive()).toBe(false);
    expect(endVisible).toBe(false);
    expect(kfirRig.hips.position.y).toBeCloseTo(0.78);
  });

  it('unlocks and persist the spec achievements', () => {
    const storage = createMemoryStorage();
    const bus = new EventBus<GameEvents>();
    const unlocked: string[] = [];
    bus.on('achievement:unlocked', ({ id }) => unlocked.push(id));
    const achievements = new AchievementManager(bus, storage);
    achievements.noteMissionCompleted('mission-00', 1);
    achievements.noteMissionCompleted('mission-07', 5);
    achievements.noteCollections(3, 4, 4);
    achievements.noteFootballGoals(3);
    achievements.noteSteakResult(true, 'steak.result.perfect');
    achievements.noteDriveDistance(FULL_TANK_DISTANCE_M);
    achievements.noteReachedShiran();
    achievements.noteCampaignComplete();
    expect(achievements.getUnlockedIds()).toEqual([
      'first_day',
      'security_pro',
      'watch_collector',
      'perfume_king',
      'hat_trick',
      'steak_master',
      'full_tank',
      'love_is_waiting',
      'last_shift',
    ]);
    expect(unlocked).toHaveLength(9);

    const restored = new AchievementManager(undefined, storage);
    expect(restored.isUnlocked('last_shift')).toBe(true);
    expect(TRANSLATIONS.en['menu.title']).toBe('KFIR: THE LAST SHIFT');
    expect(TRANSLATIONS.he['menu.newGame']).toBe('משחק חדש');
    expect(TRANSLATIONS.en['pause.resume']).toBe('RESUME');
    expect(TRANSLATIONS.en['achievement.hatTrick.title']).toBe('HAT-TRICK');
    expect(TRANSLATIONS.en['settings.audioTitle']).toBe('Audio');
    expect(TRANSLATIONS.he['settings.muteMusic']).toBe('השתק מוזיקה');
    expect(TRANSLATIONS.en['missions.available']).toBe('AVAILABLE');
    expect(TRANSLATIONS.he['missions.available']).toBe('זמינה');

    const locked = new AchievementManager(undefined, createMemoryStorage());
    locked.setPersistenceEnabled(false);
    expect(locked.unlock('first_day')).toBe(false);
    expect(locked.isUnlocked('first_day')).toBe(false);

    expect(typeof sfx.playFootstep).toBe('function');
    expect(typeof sfx.playPickup).toBe('function');
    expect(typeof sfx.playBallKick).toBe('function');
    expect(typeof sfx.playRadio).toBe('function');
    expect(typeof sfx.playCardReader).toBe('function');
    expect(typeof sfx.playEmergencyDoor).toBe('function');
    expect(typeof sfx.playTireScreech).toBe('function');
    expect(typeof sfx.playPanSizzle).toBe('function');
    expect(typeof sfx.setEngine).toBe('function');
    expect(typeof sfx.setAmbience).toBe('function');
    expect(typeof sfx.setSizzle).toBe('function');
    sfx.playFootstep();
    sfx.setEngine(false, 0);
    sfx.setAmbience('none');
    sfx.setSizzle(false);
    music.setMood('ending');
    music.setVolume(0.3);
    music.setMuted(true);
    expect(music.getMood()).toBe('ending');
    expect(music.getVolume()).toBe(0.3);
    expect(music.isMuted()).toBe(true);
    music.setMuted(false);
    music.setMood('menu');
  });

  it('keeps Continue available after a campaign save is written', () => {
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);
    const bus = new EventBus<GameEvents>();
    const mm = new MissionManager(
      CAMPAIGN_MISSIONS,
      bus,
      new DialogueManager(bus),
      new PhoneManager(bus, false),
    );
    mm.setOnStatePersist(() => {
      saveManager.save(mm.exportSaveState());
    });
    mm.startCampaign(0);
    expect(saveManager.load()?.activeMissionId).toBe('mission-00');
    const restoreBus = new EventBus<GameEvents>();
    const restored = new MissionManager(
      CAMPAIGN_MISSIONS,
      restoreBus,
      new DialogueManager(restoreBus),
      new PhoneManager(restoreBus, false),
    );
    expect(restored.restoreSaveState(saveManager.load()!)).toBe(true);
    expect(restored.getActiveMission()?.id).toBe('mission-00');
  });

  it('keeps optional player and vehicle pose on Continue saves without breaking old saves', () => {
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);
    saveManager.save({
      missionIndex: 0,
      activeMissionId: 'mission-00',
      objectiveIndex: 0,
      status: 'active',
      money: 0,
      completedMissions: [],
      completedSubTargets: [],
      rewardItemIds: [],
    });
    const legacy = saveManager.load();
    expect(legacy?.activeMissionId).toBe('mission-00');
    expect(legacy?.playerX).toBeUndefined();
    expect(legacy?.vehicleId).toBeUndefined();

    saveManager.save({
      missionIndex: 5,
      activeMissionId: 'mission-09',
      objectiveIndex: 3,
      status: 'active',
      money: 40,
      completedMissions: ['mission-00'],
      completedSubTargets: [],
      rewardItemIds: [],
      playerX: 50.5,
      playerY: 0,
      playerZ: 81.5,
      playerFacingYaw: 0,
      vehicleId: 'car-kfir',
      vehicleX: 50.5,
      vehicleY: 0,
      vehicleZ: 81.5,
      vehicleYaw: 0,
    });
    const posed = saveManager.load();
    expect(posed?.playerX).toBeCloseTo(50.5);
    expect(posed?.playerZ).toBeCloseTo(81.5);
    expect(posed?.playerFacingYaw).toBeCloseTo(0);
    expect(posed?.vehicleId).toBe('car-kfir');
    expect(posed?.vehicleZ).toBeCloseTo(81.5);
    expect(posed?.vehicleYaw).toBeCloseTo(0);
  });

  it('marks the next campaign mission as available before play starts', () => {
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevWin = (globalThis as Record<string, unknown>).window;
    const hudRoot = createMockElement('hud-root');
    (globalThis as Record<string, unknown>).document = {
      createElement: () => createMockElement(),
      documentElement: { lang: 'en', dir: 'ltr' },
      activeElement: null,
    };
    (globalThis as Record<string, unknown>).window = {
      setTimeout: () => 1,
      clearTimeout: () => {},
    };
    try {
      const bus = new EventBus<GameEvents>();
      const mm = new MissionManager(
        CAMPAIGN_MISSIONS,
        bus,
        new DialogueManager(bus),
        new PhoneManager(bus, false),
      );
      const panel = new MissionsPanelUI(hudRoot as unknown as HTMLElement, mm, () => {});
      panel.show();
      const list = hudRoot.children[0].querySelector('#missions-panel-list');
      const firstRow = String(list.innerHTML).split('missions-panel-row')[1] ?? '';
      expect(firstRow).toContain('AVAILABLE');
      expect(firstRow).not.toContain('LOCKED');
      panel.dispose();
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  });

  it('snaps the follow camera south of a +Z-facing player after the ending', () => {
    const camera = new ThirdPersonCamera(16 / 9, new CollisionManager());
    const player = new THREE.Vector3(50.5, 0, 99.55);
    camera.snapBehind(0);
    camera.update(1, player, {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      jumpPressed: false,
      lookDeltaX: 0,
      lookDeltaY: 0,
    });
    expect(camera.camera.position.z).toBeLessThan(player.z - 2.5);
    expect(Math.abs(camera.camera.position.x - player.x)).toBeLessThan(0.4);
    expect(camera.getYaw()).toBeCloseTo(Math.PI);
  });

  it('keeps achievement toasts visible during the cinematic ending', () => {
    const css = fs.readFileSync(path.resolve('src/styles/main.css'), 'utf8');
    const hideBlock = css.slice(
      css.indexOf('#hud-root.cinematic-ending #prototype-hud-layer'),
      css.indexOf('#prototype-hud-layer.cinematic-hidden'),
    );
    expect(hideBlock).toContain('#hud-root.cinematic-ending #minimap-layer');
    expect(hideBlock).not.toContain('#achievement-toast');
  });

  it('keeps the mission start banner readable even if its pop-in animation stalls', () => {
    const css = fs.readFileSync(path.resolve('src/styles/main.css'), 'utf8');
    const bannerBlock = css.slice(
      css.indexOf('.mission-banner {'),
      css.indexOf('.mission-banner-completed {'),
    );
    expect(bannerBlock).toContain('opacity: 1');
    expect(bannerBlock).toContain('animation: missionBannerIn');
    expect(bannerBlock).not.toContain('msgPopIn');
    const keyframes = css.slice(
      css.indexOf('@keyframes missionBannerIn'),
      css.indexOf('.mission-banner {'),
    );
    expect(keyframes).not.toContain('opacity');
  });

  it('keeps the world map canvas inside its panel and clears mobile HUD overlap', () => {
    const css = fs.readFileSync(path.resolve('src/styles/main.css'), 'utf8');
    expect(css).toContain('.world-map-card {\n  width: min(568px, calc(100vw - 32px));\n}');
    const mapCanvas = css.slice(css.indexOf('#world-map-canvas {'), css.indexOf('.world-map-header {'));
    expect(mapCanvas).toContain('width: min(100%, min(520px, calc(100vh - 160px)))');
    expect(mapCanvas).not.toContain('width: min(520px, calc(100vw - 64px))');
    expect(css).toContain('#hud-root.touch-active .hud-controls');
    expect(css).toContain('#hud-root.touch-active #pointer-prompt');
    expect(css).toContain('@media (max-width: 899px) and (min-height: 560px)');
    expect(css).toContain('top: 148px;');
    expect(TRANSLATIONS.en['m0.tut.sprintTouch']).toContain('RUN');
    expect(TRANSLATIONS.he['m0.tut.sprintTouch']).toContain('RUN');
  });

  it('answers ringing calls from the keyboard and hides chat during the call screen', () => {
    const engine = fs.readFileSync(path.resolve('src/game/GameEngine.ts'), 'utf8');
    const input = fs.readFileSync(path.resolve('src/core/InputManager.ts'), 'utf8');
    const css = fs.readFileSync(path.resolve('src/styles/main.css'), 'utf8');
    expect(input).toContain("event.code === 'Enter'");
    expect(input).toContain("input:phoneAnswer");
    expect(input).toContain("input:phoneDecline");
    expect(engine).toContain("input:phoneAnswer");
    expect(css).toContain('.smartphone-shell.phone-call-mode .chat-thread');
    expect(TRANSLATIONS.en['call.answerHint']).toContain('Enter');
    expect(TRANSLATIONS.he['call.answerHint']).toContain('Enter');
    expect(TRANSLATIONS.he['zone.Market Hall']).toBe('האולם הסמוך לבקרה');
    expect(TRANSLATIONS.he['m3.obj.return']).toContain('באולם הסמוך לבקרה');
    expect(TRANSLATIONS.he['m3.obj.return']).not.toContain('שוק התצוגה');
  });

  it('restores the main menu before classifying overlay state', () => {
    const src = fs.readFileSync(path.resolve('src/game/GameEngine.ts'), 'utf8');
    const sync = src.slice(src.indexOf('private syncOverlayState(): void {'), src.indexOf('private applyGraphicsQuality'));
    expect(sync.indexOf('this.restoreMenuIfNeeded()')).toBeGreaterThan(-1);
    expect(sync.indexOf('this.restoreMenuIfNeeded()')).toBeLessThan(sync.indexOf('const nextOverlay'));
    expect(sync.indexOf('this.restorePauseIfNeeded()')).toBeLessThan(sync.indexOf('const nextOverlay'));
  });
});
