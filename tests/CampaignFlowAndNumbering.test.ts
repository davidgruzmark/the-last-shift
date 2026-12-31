import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { PerfumeCollection } from '../src/collectibles/PerfumeCollection';
import { WatchCollection } from '../src/collectibles/WatchCollection';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InputManager } from '../src/core/InputManager';
import { SAVE_VERSION, SaveManager, type SaveStorage } from '../src/core/SaveManager';
import { createInitialGameState } from '../src/game/GameState';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { SteakMiniGame } from '../src/minigames/SteakMiniGame';
import {
  ARCHIVED_M01_MISSION,
  ARCHIVED_M03_MISSION,
  ARCHIVED_M05_MISSION,
  CAMPAIGN_MISSIONS,
  formatDebugMissionLabel,
  formatMissionBadgeText,
  formatMissionBannerTitle,
  formatMissionModalTitle,
  getMissionById,
  getMissionDisplayInfo,
  MISSION_TEST_CATALOG,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { MissionPropsController } from '../src/missions/MissionPropsController';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { MissionUI } from '../src/ui/MissionUI';
import { PhoneManager } from '../src/ui/PhoneManager';
import { PrototypeHUD } from '../src/ui/PrototypeHUD';
import { CollisionManager } from '../src/world/CollisionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';
import { WorldProgressionManager } from '../src/world/WorldProgressionManager';

function createMemoryStorage(): SaveStorage {
  const store = new Map<string, string>();
  return {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, value) => {
      store.set(key, value);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };
}

interface MockDomElement {
  id: string;
  innerHTML: string;
  textContent: string;
  value: string;
  disabled: boolean;
  children: MockDomElement[];
  listeners: Map<string, Array<(e: unknown) => void>>;
  classSet: Set<string>;
  style: Record<string, string>;
  classList: {
    add: (...c: string[]) => void;
    remove: (...c: string[]) => void;
    toggle: (c: string, force?: boolean) => boolean;
    contains: (c: string) => boolean;
  };
  setAttribute: (k: string, v: string) => void;
  appendChild: (c: MockDomElement) => void;
  addEventListener: (ev: string, fn: (e: unknown) => void) => void;
  dispatch: (ev: string, payload?: unknown) => void;
  blur: () => void;
  remove: () => void;
  querySelector: (sel: string) => MockDomElement | null;
  querySelectorAll: () => MockDomElement[];
}

function createMockElement(id = ''): MockDomElement {
  const byId = new Map<string, MockDomElement>();
  const ensureChild = (sel: string): MockDomElement => {
    const cleanId = sel.startsWith('#') || sel.startsWith('.') ? sel.slice(1) : sel;
    let existing = byId.get(cleanId);
    if (!existing) {
      existing = createMockElement(cleanId);
      byId.set(cleanId, existing);
    }
    return existing;
  };

  const classSet = new Set<string>();
  const listeners = new Map<string, Array<(e: unknown) => void>>();

  const el: MockDomElement = {
    id,
    innerHTML: '',
    textContent: '',
    value: 'mission-00',
    disabled: false,
    children: [],
    listeners,
    classSet,
    style: {},
    classList: {
      add: (...cs) => cs.forEach((c) => classSet.add(c)),
      remove: (...cs) => cs.forEach((c) => classSet.delete(c)),
      toggle: (c, force) => {
        const next = force !== undefined ? force : !classSet.has(c);
        if (next) classSet.add(c);
        else classSet.delete(c);
        return next;
      },
      contains: (c) => classSet.has(c),
    },
    setAttribute: () => {},
    appendChild: (child) => {
      el.children.push(child);
    },
    addEventListener: (ev, fn) => {
      const list = listeners.get(ev) ?? [];
      list.push(fn);
      listeners.set(ev, list);
    },
    dispatch: (ev, payload = {}) => {
      const eventObj = {
        currentTarget: el,
        target: el,
        code: '',
        stopPropagation: () => {},
        preventDefault: () => {},
        ...(typeof payload === 'object' && payload !== null ? payload : {}),
      };
      for (const fn of listeners.get(ev) ?? []) {
        fn(eventObj);
      }
    },
    blur: () => {},
    remove: () => {},
    querySelector: (sel) => ensureChild(sel),
    querySelectorAll: () => [],
  };

  return el;
}

describe('Campaign Flow Rework — Single Authoritative Numbering, Transitions & Mission 3 Lunch Break', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('derives consistent player-facing Mission 1–6 numbering with zero M0x leaks in EN & HE', () => {
    const activeIds = ['mission-11', 'mission-08', 'mission-07', 'mission-10', 'mission-00', 'mission-09'];

    activeIds.forEach((id, idx) => {
      const expectedOrd = idx + 1;
      const info = getMissionDisplayInfo(id);
      expect(info.campaignOrdinal).toBe(expectedOrd);
      expect(info.category).toBe('campaign');

      i18n.setLanguage('en');
      expect(formatMissionBadgeText(id, 'active')).toBe(`Mission ${expectedOrd}`);
      expect(formatMissionBannerTitle(id, 'started')).toBe(`MISSION ${expectedOrd} STARTED`);
      expect(formatMissionBannerTitle(id, 'completed')).toBe(`MISSION ${expectedOrd} COMPLETED`);
      expect(formatMissionModalTitle(id, 'TITLE')).toBe(`MISSION ${expectedOrd}: TITLE`);
      expect(formatDebugMissionLabel(id, 'TITLE')).toContain(`Mission ${expectedOrd} (${id})`);

      i18n.setLanguage('he');
      expect(formatMissionBadgeText(id, 'active')).toBe(`משימה ${expectedOrd}`);
      expect(formatMissionBannerTitle(id, 'started')).toBe(`משימה ${expectedOrd} החלה`);
      expect(formatMissionBannerTitle(id, 'completed')).toBe(`משימה ${expectedOrd} הושלמה!`);
      expect(formatMissionModalTitle(id, 'TITLE')).toBe(`משימה ${expectedOrd}: TITLE`);
    });

    // Non-campaign entries never show internal M0x codes in player badges/banners/modals
    i18n.setLanguage('en');
    expect(formatMissionBadgeText('mission-01', 'active')).toBe('ARCHIVE');
    expect(formatMissionBadgeText('mission-02', 'active')).toBe('ARCHIVE');
    expect(formatMissionBadgeText('mission-03', 'active')).toBe('ARCHIVE');
    expect(formatMissionBadgeText('mission-06', 'idle')).toBe('OPTIONAL');
    expect(formatMissionBadgeText(null, 'idle')).toBe('');
    expect(formatMissionBadgeText('mission-07', 'campaign_complete')).toBe('DONE');
    expect(formatMissionBannerTitle('mission-01', 'started')).toBe('ARCHIVE MISSION STARTED');
    expect(formatMissionBannerTitle('mission-02', 'completed')).toBe('ARCHIVE MISSION COMPLETED');
    expect(formatMissionModalTitle('mission-01', 'CART')).toBe('ARCHIVE: CART');

    i18n.setLanguage('he');
    expect(formatMissionBadgeText('mission-01', 'active')).toBe('ארכיון');
    expect(formatMissionBadgeText('mission-03', 'active')).toBe('ארכיון');
    expect(formatMissionBadgeText('mission-06', 'idle')).toBe('אופציונלי');
    expect(formatMissionBadgeText('mission-07', 'campaign_complete')).toBe('הושלם');

    for (const id of [...activeIds, 'mission-01', 'mission-02', 'mission-03', 'mission-06']) {
      for (const lang of ['en', 'he'] as const) {
        i18n.setLanguage(lang);
        const playerOutputs = [
          formatMissionBadgeText(id, id === 'mission-06' ? 'idle' : 'active'),
          formatMissionBannerTitle(id, 'started'),
          formatMissionBannerTitle(id, 'completed'),
          formatMissionModalTitle(id, 'TITLE'),
        ];
        for (const text of playerOutputs) {
          expect(text).not.toMatch(/\bM0[0-9]\b/);
        }
      }
    }
  });

  it('keeps MissionUI badges, banners, modals, phase titles, and F3 options synchronized across live EN/HE switching', () => {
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
      const dialogue = new DialogueManager(bus);
      const phone = new PhoneManager(bus, false);
      const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
      const hud = new PrototypeHUD(hudRoot as unknown as HTMLElement, bus);
      const missionUI = new MissionUI(hudRoot as unknown as HTMLElement, bus, mm);

      const hudContainer = (hud as unknown as { container: MockDomElement }).container;
      const uiContainer = (missionUI as unknown as { container: MockDomElement }).container;

      // Verify F3 dropdown lists Mission 1..6 sequentially BEFORE archived M05/M01/M02/M03, optional M06, removed M04
      const optionValues = [...hudContainer.innerHTML.matchAll(/<option value="([^"]+)"/g)].map(
        (m) => m[1],
      );
      expect(optionValues).toEqual([
        'mission-11',
        'mission-08',
        'mission-07',
        'mission-10',
        'mission-00',
        'mission-09',
        'mission-05',
        'mission-01',
        'mission-02',
        'mission-03',
        'mission-06',
        'mission-04',
      ]);
      expect(hudContainer.innerHTML).toContain('Mission 1 (mission-11)');
      expect(hudContainer.innerHTML).toContain('Mission 2 (mission-08)');
      expect(hudContainer.innerHTML).toContain('Mission 3 (mission-07)');
      expect(hudContainer.innerHTML).toContain('Mission 4 (mission-10)');
      expect(hudContainer.innerHTML).toContain('Mission 5 (mission-00)');
      expect(hudContainer.innerHTML).toContain('Mission 6 (mission-09)');

      // Start Mission 3 (index 2): banner & tracker must say Mission 3 + LUNCH BREAK (NOT Steak Emergency!)
      mm.startCampaign(2);
      const badgeEl = uiContainer.querySelector('#mission-num-badge')!;
      const titleEl = uiContainer.querySelector('#mission-tracker-title')!;
      const bannerEl = uiContainer.querySelector('#mission-banner')!;
      expect(badgeEl.textContent).toBe('Mission 3');
      expect(titleEl.textContent).toBe('LUNCH BREAK');
      expect(bannerEl.innerHTML).toContain('MISSION 3 STARTED');
      expect(bannerEl.innerHTML).toContain('LUNCH BREAK');

      // Live switch to Hebrew re-localizes badge, tracker title, and visible start banner cleanly
      i18n.setLanguage('he');
      expect(badgeEl.textContent).toBe('משימה 3');
      expect(titleEl.textContent).toBe('הפסקת צהריים');
      expect(bannerEl.querySelector('.mission-banner-title')?.textContent).toBe('משימה 3 החלה');
      expect(bannerEl.querySelector('.mission-banner-sub')?.textContent).toBe('הפסקת צהריים');

      // Active testing label on F3 also uses formatDebugMissionLabel in both EN and HE
      i18n.setLanguage('en');
      const state = createInitialGameState();
      state.debugVisible = true;
      state.activeMissionId = 'mission-07';
      state.activeMissionTitle = mm.getSnapshot().title;
      hud.update(state);
      expect(hudContainer.querySelector('#debug-test-active-mission')?.textContent).toContain(
        'Mission 3 (mission-07) — LUNCH BREAK',
      );

      // Launching archived M01 & optional M06 shows ARCHIVE / OPTIONAL instead of M01/M06
      mm.startTestMission(ARCHIVED_M01_MISSION);
      expect(badgeEl.textContent).toBe('ARCHIVE');
      expect(badgeEl.textContent).not.toContain('M01');

      mm.startTestActivity('mission-06');
      expect(badgeEl.textContent).toBe('OPTIONAL');
      expect(badgeEl.textContent).not.toContain('M06');

      // Completing a mission in Testing Mode emits isCampaignEnd: false & clears testingMission on Continue
      const openedModals: GameEvents['mission:completionModal'][] = [];
      bus.on('mission:completionModal', (payload) => {
        if (payload.open) openedModals.push(payload);
      });
      mm.startTestMission(ARCHIVED_M01_MISSION);
      dialogue.close();
      mm.notifyCameraInspected(3);
      mm.notifyInteract('m1-radio');
      mm.update(0.016, new THREE.Vector3(9.2, 0, 3.6));
      mm.update(0.016, WORLD_ANCHORS.warehouse.entrance.position.clone());
      mm.notifyInteract('m1-warehouse-clue');
      while (dialogue.isActive()) dialogue.advance();
      const lastModal = openedModals[openedModals.length - 1];
      expect(lastModal?.open).toBe(true);
      expect(lastModal?.isCampaignEnd).toBe(false);
      expect(lastModal?.title).toContain('ARCHIVE:');
      i18n.setLanguage('he');
      expect(uiContainer.querySelector('#mission-complete-title')?.textContent).toContain('ארכיון:');

      mm.continueAfterCompletion();
      expect(mm.getActiveMission()).toBeNull();
      expect(mm.getSnapshot().missionId).toBeNull();

      hud.dispose();
      missionUI.dispose();
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  });

  it('migrates untouched zero-progress saves by activating Mission 1 and persists cleanly, while resolving missing-activeMissionId legacy saves deterministically', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mm.setOnStatePersist(() => saveManager.save(mm.exportSaveState()));

    let startedBanners = 0;
    bus.on('mission:notification', (n) => {
      if (n.kind === 'started') startedBanners += 1;
    });

    // Untouched legacy save pointing to legacy mission-01 with zero progress
    const migratedZero = mm.restoreSaveState({
      version: SAVE_VERSION,
      missionIndex: 0,
      activeMissionId: 'mission-01',
      objectiveIndex: 0,
      status: 'active',
      money: 0,
      completedMissions: [],
      completedSubTargets: [],
      rewardItemIds: [],
      savedAt: Date.now(),
    });
    expect(migratedZero).toBe(true);
    expect(mm.getActiveMission()?.id).toBe('mission-11');
    expect(mm.getSnapshot().campaignOrdinal).toBe(1);
    expect(dialogue.isActive()).toBe(true);
    expect(startedBanners).toBe(1);
    expect(saveManager.load()?.activeMissionId).toBe('mission-11');

    // Legacy pre-activeMissionId save with completed M00, M07 & M10 and stale objectiveIndex = 3
    dialogue.close();
    const mm2 = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    const legacyNoId = mm2.restoreSaveState({
      version: 1,
      missionIndex: 3,
      objectiveIndex: 3,
      status: 'active',
      money: 600,
      completedMissions: ['mission-00', 'mission-07', 'mission-10'],
      completedSubTargets: ['cctv-cam01'],
      rewardItemIds: ['watch-rolex-daytona'],
      savedAt: Date.now(),
    });
    expect(legacyNoId).toBe(true);
    expect(mm2.getActiveMission()?.id).toBe('mission-08');
    expect(mm2.getActiveObjective()?.id).toBe('m8-cctv-sweep');
    expect(mm2.getSnapshot().campaignOrdinal).toBe(2);
  });

  it('wires believable narrative handoffs across Missions 1 -> 2 -> 3 -> 4 -> 5 -> 6 without obsolete cart references', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);

    // Archived M03 (F3) opens with Showroom Radio Call dialogue connecting back inside from Parking Lot
    expect(mm.startTestMission(ARCHIVED_M03_MISSION)).toBe(true);
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m3.open.1');
    dialogue.advance();
    expect(dialogue.getCurrentLine()?.textKey).toBe('m3.open.2');
    while (dialogue.isActive()) dialogue.advance();

    // Mission 2 (mission-08) opening lines remove obsolete cart/hand-washing references to later missions
    const m8 = getMissionById('mission-08')!;
    const m8OpenTexts = m8.openingDialogue!.lines.map((l) => l.text.toLowerCase());
    for (const line of m8OpenTexts) {
      expect(line).not.toContain('stray cart');
    }
    expect(i18n.t('m8.open.2')).not.toContain('stray cart');
    expect(i18n.t('m8.open.3').toLowerCase()).not.toContain('washed my hands');
    i18n.setLanguage('he');
    expect(i18n.t('m8.open.2')).not.toContain('עגלה תועה');
    expect(i18n.t('m8.open.3')).not.toContain('שטפתי ידיים');
    i18n.setLanguage('en');

    // Archived M05 (F3) Shift Manager briefing still arrives as a radio dialogue scene
    const mmM4 = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mmM4.startTestMission(ARCHIVED_M05_MISSION);
    expect(phone.getActiveCall()).toBeNull();
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.channel).toBe('radio');
    expect(dialogue.getCurrentLine()?.textKey).toBe('m5.call.1');
    dialogue.advance();
    expect(dialogue.getCurrentLine()?.textKey).toBe('m5.call.2');
    dialogue.close();

    // Danny's final archived-M05 report-back line hands Kfir off to the Control Room for lunch break
    const m5Report = getMissionById('mission-05')!.objectives.find((o) => o.id === 'm5-report-back')!;
    const reportLines = m5Report.npcDialogues?.['employee-danny'] ?? [];
    expect(reportLines[reportLines.length - 1]?.textKey).toBe('m5.report.3');
  });

  it('integrates Mission 3 3D Wolt prop, InteractionManager LOS, guard dialogue, and skillet smoke gating in WorldManager', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const interactions = new InteractionManager(bus, collision);
    const progression = new WorldProgressionManager();
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, handles.collectibles);
    mm.registerNpcs(handles.npcs);
    const props = new MissionPropsController(world.palette, interactions, mm, collision, progression);
    const steak = new SteakMiniGame(interactions, mm, bus, collision, handles.collectibles);

    expect(MISSION_TEST_CATALOG.find((e) => e.id === 'mission-07')?.spawn?.position.x).toBeCloseTo(
      WORLD_ANCHORS.controlRoom.eastDoorExit.position.x,
      2,
    );

    // Start Mission 3 (mission-07): begins as LUNCH BREAK at m7-return-control with smoke OFF
    mm.startCampaign(2);
    props.update(0.016, WORLD_ANCHORS.controlRoom.eastDoorExit.position.clone());
    steak.update(0.016);
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');
    expect(steak.visuals.burnerMat.emissiveIntensity).toBeCloseTo(0.45, 2);

    // Guard Avi and Guard Omer get contextual lunch break lines
    const avi = handles.npcs.find((n) => n.id === 'guard-avi')!;
    const omer = handles.npcs.find((n) => n.id === 'guard-omer')!;
    avi.onInteract();
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.npc.avi.1');
    dialogue.close();
    omer.onInteract();
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.npc.omer.1');
    dialogue.close();

    // 3D Wolt bag prop is visible on the Floor 3 staff corridor break table and reachable without LOS wall blocking
    const tableFrontPos = new THREE.Vector3(39.5, 11.4, 19.9);
    interactions.update(0.016, tableFrontPos, -Math.PI);
    expect(interactions.getActiveTarget()?.id).toBe('m7-wolt-bag');

    // Early interaction directly at Wolt bag skips past m7-return-control cleanly to Restaurant walk
    expect(interactions.interact()).toBe(true);
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.1');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');

    // Skillet smoke & emergency glow activate once heading up to Restaurant (m7-reach-kitchen / m7-cook-steak)
    props.update(0.016, tableFrontPos);
    steak.update(0.016);
    expect(steak.visuals.burnerMat.emissiveIntensity).toBeCloseTo(1.1, 2);

    // After checking the Wolt bag, no repeat [E] interaction triggers while it remains passively visible
    interactions.update(0.25, tableFrontPos, -Math.PI);
    expect(interactions.getActiveTarget()?.id).not.toBe('m7-wolt-bag');
  });

  it('advances reach_location completion dialogues line-by-line across continuous frames without resetting to index 0', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);

    mm.startCampaign(2);
    const ctrlPos = WORLD_ANCHORS.controlRoom.spawn.position.clone();
    mm.update(0.016, ctrlPos, {
      committedFloor: 1,
      onTransition: false,
      lastGroundedPos: ctrlPos,
      lastGroundedFloor: 1,
      supportingSurfaceId: 'f1-floor',
    });

    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.ctrlDone.1');
    dialogue.advance();

    // Simulate 15 animation frames while remaining inside m7-return-control radius
    for (let i = 0; i < 15; i++) {
      mm.update(0.016, ctrlPos);
    }
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getState().index).toBe(1);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.ctrlDone.2');
    dialogue.advance();
    expect(dialogue.isActive()).toBe(false);
    expect(mm.getActiveObjective()?.id).toBe('m7-check-wolt');

    mm.notifyInteract('m7-wolt-bag');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');

    const kitchenPos = WORLD_ANCHORS.restaurant.steakStation.position.clone();
    const kitchenFloor = {
      committedFloor: 2 as const,
      onTransition: false,
      lastGroundedPos: kitchenPos,
      lastGroundedFloor: 2 as const,
      supportingSurfaceId: 'f2-slab-east-n',
    };
    mm.update(0.016, kitchenPos, kitchenFloor);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.discover.1');
    dialogue.advance();
    for (let i = 0; i < 15; i++) {
      mm.update(0.016, kitchenPos, kitchenFloor);
    }
    expect(dialogue.getState().index).toBe(1);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.discover.2');
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');
    dialogue.advance();
    for (let i = 0; i < 15; i++) {
      mm.update(0.016, kitchenPos, kitchenFloor);
    }
    expect(dialogue.getState().index).toBe(2);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.discover.3');
    dialogue.advance();

    expect(dialogue.isActive()).toBe(false);
    expect(mm.getActiveObjective()?.id).toBe('m7-cook-steak');
    expect(mm.getSnapshot().title).toBe('STEAK EMERGENCY');
    expect(mm.getSnapshot().campaignOrdinal).toBe(3);

    // Mid-mission QA launch starts directly at objective index without popping incoming call overlay
    const phoneQa = new PhoneManager(bus, false);
    const mmQa = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phoneQa);
    mmQa.startCampaign(2, 3);
    expect(mmQa.getActiveMission()?.id).toBe('mission-07');
    expect(mmQa.getActiveObjective()?.id).toBe('m7-cook-steak');
    expect(phoneQa.getActiveCall()).toBeNull();
  });

  it('derives EN/HE Watch & Perfume collection source labels cleanly, runs next-mission hooks when restoring completed_screen saves, and deduplicates KeyE bursts', () => {
    const bus = new EventBus<GameEvents>();
    const collectibles = new CollectibleManager(bus);
    const watches = new WatchCollection(collectibles, bus);
    const perfumes = new PerfumeCollection(collectibles, bus);

    // Rolex is hidden and JPG removed: neither appears in collection entries,
    // and visible source labels stay free of stale archived ordinals.
    expect(watches.getEntries().find((e) => e.id === 'watch-rolex-daytona')).toBeUndefined();
    expect(perfumes.getEntries().find((e) => e.id === 'perfume-jpg-le-male')).toBeUndefined();
    for (const entry of [...watches.getEntries(), ...perfumes.getEntries()]) {
      expect(entry.acquisitionSource).not.toMatch(/\bM0[0-9]\b/);
      expect(entry.acquisitionSource).not.toContain('{num}');
    }

    i18n.setLanguage('he');
    expect(watches.getEntries()).toHaveLength(1);
    expect(perfumes.getEntries()).toHaveLength(3);
    for (const entry of [...watches.getEntries(), ...perfumes.getEntries()]) {
      expect(entry.acquisitionSource).not.toMatch(/\bM0[0-9]\b/);
    }
    i18n.setLanguage('en');

    // Reloading a save captured while completed_screen modal was open after Lior transitions into Mission 6 (mission-09) & persists
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mm.setOnStatePersist(() => saveManager.save(mm.exportSaveState()));

    const notifications: GameEvents['mission:notification'][] = [];
    bus.on('mission:notification', (n) => notifications.push(n));

    expect(
      mm.restoreSaveState({
        version: SAVE_VERSION,
        missionIndex: 0,
        activeMissionId: 'mission-00',
        objectiveIndex: 2,
        status: 'completed_screen',
        money: 250,
        completedMissions: ['mission-00'],
        completedSubTargets: [],
        rewardItemIds: [],
        savedAt: Date.now(),
      }),
    ).toBe(true);

    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-09');
    expect(mm.getSnapshot().campaignOrdinal).toBe(6);
    expect(mm.getActiveObjective()?.id).toBe('m9-hang-up');
    expect(notifications.some((n) => n.kind === 'started' && n.title === 'MISSION 6 STARTED')).toBe(
      true,
    );
    expect(saveManager.load()?.activeMissionId).toBe('mission-09');

    // InputManager deduplicates synthetic/bounced non-repeat keydown events before keyup
    const prevWin = (globalThis as Record<string, unknown>).window;
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevHtmlEl = (globalThis as Record<string, unknown>).HTMLElement;
    const winListeners = new Map<string, Array<(e: unknown) => void>>();
    const docListeners = new Map<string, Array<(e: unknown) => void>>();
    const elListeners = new Map<string, Array<(e: unknown) => void>>();

    (globalThis as Record<string, unknown>).HTMLElement = class MockHTMLElement {};
    (globalThis as Record<string, unknown>).window = {
      addEventListener: (ev: string, fn: (e: unknown) => void) => {
        const list = winListeners.get(ev) ?? [];
        list.push(fn);
        winListeners.set(ev, list);
      },
      removeEventListener: (ev: string, fn: (e: unknown) => void) => {
        winListeners.set(
          ev,
          (winListeners.get(ev) ?? []).filter((f) => f !== fn),
        );
      },
    };
    (globalThis as Record<string, unknown>).document = {
      pointerLockElement: null,
      addEventListener: (ev: string, fn: (e: unknown) => void) => {
        const list = docListeners.get(ev) ?? [];
        list.push(fn);
        docListeners.set(ev, list);
      },
      removeEventListener: () => {},
    };

    try {
      const mockTarget = {
        addEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = elListeners.get(ev) ?? [];
          list.push(fn);
          elListeners.set(ev, list);
        },
        removeEventListener: () => {},
      } as unknown as HTMLElement;

      const inputBus = new EventBus<GameEvents>();
      let interactCount = 0;
      inputBus.on('input:interact', () => {
        interactCount += 1;
      });
      const im = new InputManager(mockTarget, inputBus);

      const dispatchWinKey = (type: 'keydown' | 'keyup', code: string, repeat = false) => {
        for (const fn of winListeners.get(type) ?? []) {
          fn({ code, repeat, target: null, preventDefault: () => {} });
        }
      };

      dispatchWinKey('keydown', 'KeyE', false);
      dispatchWinKey('keydown', 'KeyE', false);
      dispatchWinKey('keydown', 'KeyE', true);
      expect(interactCount).toBe(1);

      dispatchWinKey('keyup', 'KeyE');
      dispatchWinKey('keydown', 'KeyE', false);
      expect(interactCount).toBe(2);
      im.dispose();
    } finally {
      (globalThis as Record<string, unknown>).HTMLElement = prevHtmlEl;
      (globalThis as Record<string, unknown>).window = prevWin;
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
  });
});
