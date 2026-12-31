import { afterEach, describe, expect, it, vi } from 'vitest';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { PLAYER_CONFIG } from '../src/config/constants';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SAVE_VERSION, SaveManager, type SaveStorage } from '../src/core/SaveManager';
import { createInitialGameState } from '../src/game/GameState';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  ALL_CAMPAIGN_MISSIONS,
  ARCHIVED_M01_MISSION,
  ARCHIVED_M02_MISSION,
  ARCHIVED_M03_MISSION,
  ARCHIVED_M04_MISSION,
  CAMPAIGN_MISSIONS,
  getMissionById,
  MISSION_TEST_CATALOG,
  REMOVED_MISSION_IDS,
  resolveNextSkipMissionId,
  SKIPPED_MISSION_IDS,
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
    const cleanId = sel.startsWith('#') ? sel.slice(1) : sel;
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
    value: 'mission-03',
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

describe('Campaign Opening Reorder (M03) & F3 Developer Mission Testing Tools', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('starts a new campaign directly on mission-11 (Mission 1), excludes M01/M02/M03/M04/M05 without renumbering IDs, and keeps M06 optional', () => {
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
      'mission-09',
    ]);
    expect(CAMPAIGN_MISSIONS.map((m) => m.number)).toEqual([11, 8, 7, 10, 0, 9]);
    expect(SKIPPED_MISSION_IDS.has('mission-01')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-02')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-03')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-04')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-05')).toBe(true);
    expect(REMOVED_MISSION_IDS.has('mission-04')).toBe(true);
    expect(ALL_CAMPAIGN_MISSIONS.some((m) => m.id === 'mission-06')).toBe(false);

    // M01, M02, M03, M04 definitions remain intact
    expect(ARCHIVED_M01_MISSION.number).toBe(1);
    expect(ARCHIVED_M02_MISSION.number).toBe(2);
    expect(ARCHIVED_M03_MISSION.number).toBe(3);
    expect(ARCHIVED_M04_MISSION.number).toBe(4);

    // Fresh campaign launches mission-11 (Mission 1) with zero dependency on M01/M02
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const collectibles = new CollectibleManager(bus);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);

    mm.startCampaign(0);
    const snap = mm.getSnapshot();
    expect(snap.missionId).toBe('mission-11');
    expect(snap.missionNumber).toBe(11);
    expect(snap.campaignOrdinal).toBe(1);
    expect(snap.testingMode).toBe(false);
    expect(mm.getActiveObjective()?.id).toBe('m11-open-drawer');
    expect(mm.getControlRoomLockState()).toBe('none');
    // Manager briefing is a radio dialogue scene now, not a phone text
    expect(phone.getMessages('work').some((m) => m.textKey === 'm0.phone')).toBe(false);
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.channel).toBe('radio');
  });

  it('migrates partial/completed M01, M02, and M04 legacy saves cleanly without soft-locking Control Room lock', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);

    // 1. Legacy partial M01 save with controlRoomLockState === 'required' must clear lock state and start the shift at mission-11
    const c1 = new CollectibleManager(bus);
    const mm1 = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, c1);
    expect(
      mm1.restoreSaveState({
        version: SAVE_VERSION,
        missionIndex: 0,
        activeMissionId: 'mission-01',
        objectiveIndex: 3,
        status: 'active',
        money: 0,
        completedMissions: [],
        completedSubTargets: [],
        rewardItemIds: [],
        controlRoomLockState: 'required',
        savedAt: Date.now(),
      }),
    ).toBe(true);
    expect(mm1.getActiveMission()?.id).toBe('mission-11');
    expect(mm1.getActiveObjective()?.id).toBe('m11-open-drawer');
    expect(mm1.getControlRoomLockState()).toBe('none');

    // 2. Legacy M02 save with golden-wrench reward item migrates cleanly onto mission-11 without marking M01 active-completed
    const c2 = new CollectibleManager(bus);
    const mm2 = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, c2);
    mm2.restoreSaveState({
      version: SAVE_VERSION,
      missionIndex: 1,
      activeMissionId: 'mission-02',
      objectiveIndex: 1,
      status: 'active',
      money: 400,
      completedMissions: ['mission-01'],
      completedSubTargets: [],
      rewardItemIds: ['golden-wrench'],
      savedAt: Date.now(),
    });
    expect(mm2.getActiveMission()?.id).toBe('mission-11');
    expect('money' in mm2.getSnapshot()).toBe(false);
    expect(mm2.hasCompletedMission('mission-01')).toBe(false);
    expect(c2.hasCollected('golden-wrench')).toBe(true);

    // 3. Legacy M04 save with completed M03 & M08 resumes at earliest uncompleted (M07) preserving completions & rewards
    const c3 = new CollectibleManager(bus);
    const mm3 = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, c3);
    mm3.restoreSaveState({
      version: SAVE_VERSION,
      missionIndex: 3,
      activeMissionId: 'mission-04',
      objectiveIndex: 1,
      status: 'active',
      money: 1500,
      completedMissions: ['mission-01', 'mission-08', 'mission-03'],
      completedSubTargets: [],
      rewardItemIds: ['security-commendation', 'watch-rolex-daytona', 'warehouse-hero-badge'],
      savedAt: Date.now(),
    });
    expect(mm3.getActiveMission()?.id).toBe('mission-07');
    expect(mm3.hasCompletedMission('mission-03')).toBe(false);
    expect(mm3.hasCompletedMission('mission-08')).toBe(true);
    expect(c3.hasCollected('warehouse-hero-badge')).toBe(true);
  });

  it('exposes accurate mission-11 & M00–M10 status catalog, disables M04, and ensures every playable spawn is collision-clear', () => {
    expect(MISSION_TEST_CATALOG.map((e) => e.id)).toEqual([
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

    const m3Entry = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-03')!;
    const m4Entry = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-04')!;
    const m6Entry = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-06')!;
    const m9Entry = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-09')!;
    expect(m3Entry.status).toBe('excluded');
    expect(m3Entry.playable).toBe(true);
    expect(m4Entry.status).toBe('removed');
    expect(m4Entry.playable).toBe(false);
    expect(m6Entry.status).toBe('optional');
    expect(m6Entry.playable).toBe(true);
    expect(m9Entry.status).toBe('campaign');
    expect(m9Entry.playable).toBe(true);

    // Build real WorldManager geometry and assert every playable spawn coordinate is unobstructed
    const assets = new AssetManager();
    const collision = new CollisionManager();
    new WorldManager(assets, collision, []);

    for (const entry of MISSION_TEST_CATALOG) {
      if (!entry.playable) continue;
      expect(entry.spawn).toBeDefined();
      const clear = collision.isPositionClear(
        entry.spawn!.position,
        PLAYER_CONFIG.radius,
        PLAYER_CONFIG.height,
      );
      expect(clear, `Expected spawn for ${entry.id} to be unobstructed`).toBe(true);
    }

    // M07 launch spawn (Control Room East exit) is a short walk from hungry Omer
    const m7Entry = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-07')!;
    const distToControl = Math.hypot(
      m7Entry.spawn!.position.x - WORLD_ANCHORS.controlRoom.spawn.position.x,
      m7Entry.spawn!.position.z - WORLD_ANCHORS.controlRoom.spawn.position.z,
    );
    expect(distToControl).toBeGreaterThan(4.8);
  });

  it('launches every playable mission in isolated Testing Mode, supports Skip & Restart, protects SaveManager, and restores cleanly on Exit', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const collectibles = new CollectibleManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const progression = new WorldProgressionManager();
    const palette = new WorldManager(assets, collision, []).palette;

    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);

    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
    const props = new MissionPropsController(palette, interactions, mm, collision, progression);
    bus.on('mission:scriptEvent', ({ eventId }) => props.handleScriptEvent(eventId));
    mm.setOnStatePersist(() => saveManager.save(mm.exportSaveState()));

    // Normal campaign starts on mission-11 objective 0 and writes initial normal save
    mm.startCampaign(0);
    mm.notifyInteract('noop'); // initial save via activateMission already persisted
    const baselineSave = saveManager.load()!;
    expect(baselineSave.activeMissionId).toBe('mission-11');
    expect(baselineSave.objectiveIndex).toBe(0);
    expect(baselineSave.completedMissions).toEqual([]);

    const saveSpy = vi.spyOn(saveManager, 'save');

    // Removed M04 cannot be launched in testing mode
    expect(mm.startTestMission(ARCHIVED_M04_MISSION)).toBe(false);
    expect(mm.isTestingMode()).toBe(false);

    // Every playable story mission launches cleanly without completing predecessors
    const playableStoryIds = [
      'mission-11',
      'mission-00',
      'mission-10',
      'mission-01',
      'mission-02',
      'mission-03',
      'mission-05',
      'mission-07',
      'mission-08',
      'mission-09',
    ];
    for (const id of playableStoryIds) {
      const def = getMissionById(id)!;
      expect(mm.startTestMission(def)).toBe(true);
      props.resetRuntimeState();
      props.update(0.016);
      expect(mm.isTestingMode()).toBe(true);
      expect(mm.getActiveMission()?.id).toBe(id);
      expect(mm.getActiveObjective()?.id).toBe(def.objectives[0].id);
      expect(mm.hasCompletedMission('mission-00')).toBe(false);
      expect(mm.hasCompletedMission('mission-03')).toBe(false);
    }

    // Launching M08 mid-way and completing it in Testing Mode must NOT write to SaveManager
    const preTestPhoneSnap = phone.exportSnapshot();
    expect(mm.startTestMission(getMissionById('mission-08')!)).toBe(true);
    props.resetRuntimeState();
    dialogue.close();
    mm.notifyCameraInspected(3);
    mm.notifyCameraInspected(1);
    dialogue.close();
    expect(mm.getActiveObjective()?.id).toBe('m8-warehouse-breach');

    // Restart Current Mission resets objectiveIndex to 0 cleanly
    expect(mm.restartCurrentMission()).toBe(true);
    expect(mm.getActiveMission()?.id).toBe('mission-08');
    expect(mm.getActiveObjective()?.id).toBe('m8-cctv-sweep');

    // Finish M08 inside testing mode -> grants temporary reward, zero SaveManager writes
    dialogue.close();
    mm.notifyCameraInspected(3);
    mm.notifyCameraInspected(1);
    dialogue.close();
    mm.notifyInteract('m8-wh-junction');
    dialogue.close();
    mm.notifyInteract('m8-f2-jammer');
    dialogue.close();
    mm.notifyInteract('m8-intruders-neutralized');
    dialogue.close();
    mm.notifyInteract('m8-stolen-duffel');
    dialogue.close();
    mm.notifyInteract('m8-police-done');
    dialogue.close();
    expect(collectibles.hasCollected('security-commendation')).toBe(true);
    expect('money' in mm.getSnapshot()).toBe(false);
    expect(saveSpy).not.toHaveBeenCalled();

    // Test optional M06 activity entry in testing mode
    expect(mm.startTestActivity('mission-06')).toBe(true);
    expect(mm.isTestingMode()).toBe(true);
    expect(mm.getTestingActivityId()).toBe('mission-06');
    expect(mm.getSnapshot().missionNumber).toBe(6);
    expect(mm.getSnapshot().campaignOrdinal).toBeNull();

    // Exit testing mode -> restores normal campaign mission-11 & revokes temporary test rewards
    const restoredCampaign = mm.exitTestingMode();
    phone.restoreSnapshot(preTestPhoneSnap);
    expect(restoredCampaign?.activeMissionId).toBe('mission-11');
    expect(mm.isTestingMode()).toBe(false);
    expect(mm.getActiveMission()?.id).toBe('mission-11');
    expect(mm.getActiveObjective()?.id).toBe('m11-open-drawer');
    expect('money' in mm.getSnapshot()).toBe(false);
    expect(collectibles.hasCollected('security-commendation')).toBe(false);
    expect(saveSpy).not.toHaveBeenCalled();

    // Verify deterministic skip sequence across 6-mission campaign order
    expect(resolveNextSkipMissionId('mission-11')).toBe('mission-08');
    expect(resolveNextSkipMissionId('mission-08')).toBe('mission-07');
    expect(resolveNextSkipMissionId('mission-07')).toBe('mission-10');
    expect(resolveNextSkipMissionId('mission-10')).toBe('mission-00');
    expect(resolveNextSkipMissionId('mission-00')).toBe('mission-09');
    expect(resolveNextSkipMissionId('mission-09')).toBe('mission-11');
    expect(resolveNextSkipMissionId('mission-01')).toBe('mission-11');
    expect(resolveNextSkipMissionId('mission-02')).toBe('mission-11');
    expect(resolveNextSkipMissionId('mission-03')).toBe('mission-11');
    expect(resolveNextSkipMissionId('mission-05')).toBe('mission-11');
    expect(resolveNextSkipMissionId('mission-06')).toBe('mission-07');
  });

  it('renders F3 Debug Overlay MISSION TESTING controls with M04 disabled, preserves selection, and emits debug actions in EN/HE', () => {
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
      expect(hudContainer.innerHTML).toContain('id="debug-mission-testing"');
      expect(hudContainer.innerHTML).toContain('MISSION TESTING');
      expect(hudContainer.innerHTML).toContain('value="mission-00"');
      expect(hudContainer.innerHTML).toContain('Mission 1 (mission-11)');
      expect(hudContainer.innerHTML).toContain('Mission 5 (mission-00)');
      expect(hudContainer.innerHTML).toContain('Mission 6 (mission-09)');
      expect(hudContainer.innerHTML).toContain('value="mission-01"');
      expect(hudContainer.innerHTML).toContain('value="mission-02"');
      expect(hudContainer.innerHTML).toContain('value="mission-03"');
      expect(hudContainer.innerHTML).toContain('value="mission-04" disabled');
      expect(hudContainer.innerHTML).toContain('value="mission-05"');
      expect(hudContainer.innerHTML).toContain('value="mission-06"');
      expect(hudContainer.innerHTML).toContain('value="mission-07"');
      expect(hudContainer.innerHTML).toContain('value="mission-08"');
      expect(hudContainer.innerHTML).toContain('value="mission-09"');
      expect(hudContainer.innerHTML).not.toContain('value="mission-09" disabled');

      const startedIds: string[] = [];
      let skipped = 0;
      let restarted = 0;
      let exited = 0;
      bus.on('debug:startMission', ({ missionId }) => startedIds.push(missionId));
      bus.on('debug:skipMission', () => {
        skipped += 1;
      });
      bus.on('debug:restartMission', () => {
        restarted += 1;
      });
      bus.on('debug:exitTestingMode', () => {
        exited += 1;
      });

      const state = createInitialGameState();
      state.debugVisible = true;
      state.activeMissionId = 'mission-07';
      state.activeMissionNumber = 7;
      state.activeCampaignOrdinal = 3;
      state.activeMissionTitle = 'LUNCH BREAK';
      state.missionTestingMode = false;
      hud.update(state);

      const modePill = hudContainer.querySelector('#debug-test-mode-pill')!;
      const selectEl = hudContainer.querySelector('#debug-mission-select')!;
      const startBtn = hudContainer.querySelector('#btn-debug-start-mission')!;
      const skipBtn = hudContainer.querySelector('#btn-debug-skip-mission')!;
      const restartBtn = hudContainer.querySelector('#btn-debug-restart-mission')!;
      const exitBtn = hudContainer.querySelector('#btn-debug-exit-test')!;

      expect(modePill.textContent).toBe('NORMAL CAMPAIGN');
      expect(exitBtn.disabled).toBe(true);

      // Select M08 and start -> verify user dropdown selection is NOT overwritten by subsequent update() frames
      selectEl.value = 'mission-08';
      selectEl.dispatch('change');
      hud.update(state);
      expect(selectEl.value).toBe('mission-08');

      startBtn.dispatch('click');
      skipBtn.dispatch('click');
      restartBtn.dispatch('click');
      expect(startedIds).toEqual(['mission-08']);
      expect(skipped).toBe(1);
      expect(restarted).toBe(1);

      // Testing mode active updates pill & enables Exit button
      state.missionTestingMode = true;
      state.activeMissionId = 'mission-08';
      state.activeMissionNumber = 8;
      state.activeCampaignOrdinal = 2;
      state.activeMissionTitle = 'SECURITY BREACH';
      hud.update(state);
      expect(modePill.textContent).toBe('TESTING MODE (UNSAVED)');
      expect(modePill.classList.contains('is-testing')).toBe(true);
      expect(exitBtn.disabled).toBe(false);

      exitBtn.dispatch('click');
      expect(exited).toBe(1);

      // MissionUI shows TEST pill in testing mode and localizes cleanly in Hebrew
      i18n.setLanguage('he');
      expect(hudContainer.innerHTML).toContain('בדיקת משימות');
      expect(hudContainer.innerHTML).toContain('בוטלה — לא זמינה');
      expect(hudContainer.innerHTML).toContain('משימה 6 (mission-09)');
      expect(hudContainer.innerHTML).toContain('משימה 2 (mission-08)');
      expect(hudContainer.innerHTML).toContain('משימה 4 (mission-10)');
      expect(hudContainer.innerHTML).toContain('משימה 1 (mission-11)');
      expect(hudContainer.innerHTML).not.toContain('טרם מומשה');

      hud.dispose();
      missionUI.dispose();
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  });
});
