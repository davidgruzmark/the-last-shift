import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { PerfumeCollection } from '../src/collectibles/PerfumeCollection';
import { WatchCollection } from '../src/collectibles/WatchCollection';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SAVE_VERSION, SaveManager, type SaveStorage } from '../src/core/SaveManager';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  CAMPAIGN_MISSIONS,
  getCampaignOrdinal,
  resolveNextSkipMissionId,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { ParkingLotIntroSystem } from '../src/missions/ParkingLotIntroSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { MissionUI } from '../src/ui/MissionUI';
import { PhoneManager } from '../src/ui/PhoneManager';
import { DynamicPropSystem } from '../src/vehicles/DynamicPropSystem';
import { HitscanSystem } from '../src/weapons/HitscanSystem';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

function createMemoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

interface MockDomElement {
  id: string;
  className: string;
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
  const bySel = new Map<string, MockDomElement>();
  const ensureChild = (sel: string): MockDomElement => {
    const clean = sel.replace(/^[#.]/, '');
    let existing = bySel.get(clean);
    if (!existing) {
      existing = createMockElement(clean);
      bySel.set(clean, existing);
    }
    return existing;
  };

  const classSet = new Set<string>();
  const listeners = new Map<string, Array<(e: unknown) => void>>();

  const el: MockDomElement = {
    id,
    className: '',
    innerHTML: '',
    textContent: '',
    value: '',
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

function buildOpeningWorldHarness() {
  const assets = new AssetManager();
  const collision = new CollisionManager();
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const phone = new PhoneManager(bus, true);
  const interactions = new InteractionManager(bus, collision);
  const world = new WorldManager(assets, collision, []);
  const handles = world.populateInteractions(interactions, dialogue, bus);
  const dynamicProps = new DynamicPropSystem(collision);
  dynamicProps.populateParkingLotProps(world.palette);

  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, handles.collectibles);
  mm.registerNpcs(handles.npcs);

  const notices: string[] = [];
  const intro = new ParkingLotIntroSystem({
    missions: mm,
    dialogue,
    palette: world.palette,
    interactions,
    collision,
    dynamicProps,
    onNotice: (msg) => notices.push(msg),
  });
  mm.setDynamicMarkerResolver((obj) =>
    intro.getActiveTargetPosition(obj.dynamicTargetKey ?? '', new THREE.Vector3(21, 0, 39)),
  );
  mm.setDynamicStatusTextGetter((key) => intro.getStatusText(key));
  bus.on('mission:scriptEvent', ({ eventId }) => intro.handleScriptEvent(eventId));

  const hitscan = new HitscanSystem(collision);
  return {
    assets,
    collision,
    bus,
    dialogue,
    phone,
    interactions,
    world,
    handles,
    dynamicProps,
    mm,
    intro,
    hitscan,
    notices,
  };
}

type OpeningHarness = ReturnType<typeof buildOpeningWorldHarness>;

/** Drives mission-00 through talk-to-Lior + CAM 02 so the thieves can be questioned outside. */
function driveToParkingLot(h: OpeningHarness): void {
  h.mm.notifyNpcTalked('friend-lior');
  h.mm.notifyCameraInspected(1);
  while (h.dialogue.isActive()) h.dialogue.advance();
  h.mm.update(0.016, new THREE.Vector3(21.0, 0, 28.5));
}

/** After all thieves are stopped: police pickup, perfume recovery, return to Lior. */
function finishLiorMission(h: OpeningHarness): void {
  while (h.dialogue.isActive()) h.dialogue.advance();
  h.mm.notifyInteract('m0-police-done');
  h.mm.notifyInteract('m0-jimmy-choo-bottle');
  while (h.dialogue.isActive()) h.dialogue.advance();
  h.mm.notifyNpcTalked('friend-lior');
  while (h.dialogue.isActive()) h.dialogue.advance();
}

describe('Parking Lot Mission (mission-00), Contextual Tutorial & Sequential Numbering', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('uses sequential Mission 1–6 ordinals across HUD, banners, modals, and Collections in EN & HE without gaps', () => {
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
      'mission-09',
    ]);
    expect(CAMPAIGN_MISSIONS.map((m) => getCampaignOrdinal(m.id))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(getCampaignOrdinal('mission-01')).toBeNull();
    expect(getCampaignOrdinal('mission-02')).toBeNull();
    expect(getCampaignOrdinal('mission-03')).toBeNull();
    expect(getCampaignOrdinal('mission-04')).toBeNull();
    expect(getCampaignOrdinal('mission-05')).toBeNull();
    expect(getCampaignOrdinal('mission-06')).toBeNull();
    expect(getCampaignOrdinal('mission-09')).toBe(6);

    expect(resolveNextSkipMissionId('mission-00')).toBe('mission-09');
    expect(resolveNextSkipMissionId('mission-11')).toBe('mission-08');
    expect(resolveNextSkipMissionId('mission-01')).toBe('mission-11');
    expect(resolveNextSkipMissionId('mission-02')).toBe('mission-11');
    expect(resolveNextSkipMissionId('mission-03')).toBe('mission-11');
    expect(resolveNextSkipMissionId('mission-06')).toBe('mission-07');

    // Hidden Rolex / removed JPG never appear; visible source labels stay
    // free of stale archived ordinals in EN & HE.
    const cBus = new EventBus<GameEvents>();
    const cm = new CollectibleManager(cBus);
    const watches = new WatchCollection(cm, cBus);
    const perfumes = new PerfumeCollection(cm, cBus);
    expect(watches.getEntries().map((w) => w.id)).toEqual(['watch-tag-carrera']);
    expect(perfumes.getEntries().map((p) => p.id)).not.toContain('perfume-jpg-le-male');
    for (const entry of [...watches.getEntries(), ...perfumes.getEntries()]) {
      expect(entry.acquisitionSource).not.toMatch(/\bM0[0-9]\b/);
    }

    i18n.setLanguage('he');
    for (const entry of [...watches.getEntries(), ...perfumes.getEntries()]) {
      expect(entry.acquisitionSource).not.toMatch(/\bM0[0-9]\b/);
    }
    i18n.setLanguage('en');

    // Mock DOM MissionUI checks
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
      const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, cm);
      const ui = new MissionUI(hudRoot as unknown as HTMLElement, bus, mm);
      const uiContainer = (ui as unknown as { container: MockDomElement }).container;
      const badgeEl = uiContainer.querySelector('#mission-num-badge')!;
      const titleEl = uiContainer.querySelector('#mission-tracker-title')!;
      const bannerEl = uiContainer.querySelector('#mission-banner')!;
      const hintEl = uiContainer.querySelector('#mission-tutorial-hint')!;
      const modalTitleEl = uiContainer.querySelector('#mission-complete-title')!;

      mm.startCampaign(4);
      expect(mm.getSnapshot().campaignOrdinal).toBe(5);
      expect(badgeEl.textContent).toBe('Mission 5');
      expect(titleEl.textContent).toBe("LIOR'S LOSS");
      expect(bannerEl.innerHTML).toContain('MISSION 5 STARTED');
      expect(bannerEl.innerHTML).not.toContain('M03');
      expect(bannerEl.innerHTML).not.toContain('M00');

      // Contextual tutorial hint renders hidden initially and toggles cleanly
      expect(uiContainer.innerHTML).toContain('class="hud-panel mission-tutorial-hint hidden"');
      ui.setTutorialHint(i18n.t('m0.tut.basics'));
      expect(hintEl.classList.contains('hidden')).toBe(false);
      expect(hintEl.textContent).toContain('WASD');
      ui.setTutorialHint(null);
      expect(hintEl.classList.contains('hidden')).toBe(true);

      // Switching to Hebrew updates Mission 5 badge and title immediately
      i18n.setLanguage('he');
      expect(badgeEl.textContent).toBe('משימה 5');
      expect(titleEl.textContent).toBe('האבידה של הבוכרי');
      i18n.setLanguage('en');

      // Completing Mission 5 -> Mission 6 (mission-09) displays sequential banners & modal titles
      while (dialogue.isActive()) dialogue.advance();
      mm.notifyNpcTalked('friend-lior');
      mm.notifyCameraInspected(1);
      while (dialogue.isActive()) dialogue.advance();
      mm.update(0.016, new THREE.Vector3(21.0, 0, 28.5));
      mm.notifyInteract('m0-suspects-question');
      mm.notifyInteract('m0-suspects-stopped');
      while (dialogue.isActive()) dialogue.advance();
      mm.notifyInteract('m0-police-done');
      mm.notifyInteract('m0-jimmy-choo-bottle');
      while (dialogue.isActive()) dialogue.advance();
      mm.notifyNpcTalked('friend-lior');
      while (dialogue.isActive()) dialogue.advance();
      expect(modalTitleEl.textContent).toBe("MISSION 5: LIOR'S LOSS");

      i18n.setLanguage('he');
      expect(modalTitleEl.textContent).toBe('משימה 5: האבידה של הבוכרי');
      i18n.setLanguage('en');

      mm.continueAfterCompletion();
      expect(mm.getActiveMission()?.id).toBe('mission-09');
      expect(badgeEl.textContent).toBe('Mission 6');
      expect(bannerEl.innerHTML).toContain('MISSION 6 STARTED');

      ui.dispose();
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  });

  it('keeps contextual tutorial strictly staged so weapon hints only appear when suspects flee (EN & HE)', () => {
    for (const lang of ['en', 'he'] as const) {
      i18n.setLanguage(lang);
      const basics = i18n.t('m0.tut.basics').toLowerCase();
      const sprint = i18n.t('m0.tut.sprint').toLowerCase();
      const encounter = i18n.t('m0.tut.encounter').toLowerCase();

      // Early stages teach movement / E / Shift without spoiling gun controls
      for (const weaponWord of ['pistol', 'aim', 'fire', 'אקדח', 'כיוון', 'ירי']) {
        expect(basics).not.toContain(weaponWord);
        expect(sprint).not.toContain(weaponWord);
      }

      if (lang === 'en') {
        expect(basics).toContain('wasd');
        expect(basics).toContain('[e]');
        expect(sprint).toContain('shift');
        expect(encounter).toContain('pistol');
        expect(encounter).toContain('[e]');
      } else {
        expect(basics).toContain('wasd');
        expect(basics).toContain('[e]');
        expect(sprint).toContain('shift');
        expect(encounter).toContain('אקדח');
        expect(encounter).toContain('[e]');
      }
    }
  });

  it('spawns 3 distinct unobstructed black-clad suspects and completes mission-00 via Option A (Pursuit + [E]) into Mission 6', () => {
    const hA = buildOpeningWorldHarness();
    const { collision, dialogue, mm, intro } = hA;
    mm.startCampaign(4);
    while (dialogue.isActive()) dialogue.advance();
    intro.update(0.016, new THREE.Vector3(0, 0, 2.5));

    const suspects = intro.getSuspects();
    expect(suspects).toHaveLength(3);

    // Distinct build heights; thieves hidden until after the CCTV check
    const heights = new Set<number>();
    for (const s of suspects) {
      expect(s.meshGroup.visible).toBe(false);
      expect(collision.isPositionClear(s.getWorldPosition(), 0.36, 1.75)).toBe(true);
      heights.add(Number((s.meshGroup.children[0].scale.y ?? 1).toFixed(3)));
    }
    expect(intro.getSuspects().map((s) => s.id)).toEqual([
      'm0-suspect-alpha',
      'm0-suspect-bravo',
      'm0-suspect-charlie',
    ]);

    // Talk to Lior, check CAM 02, walk outside Main Entrance -> Question objective
    driveToParkingLot(hA);
    intro.update(0.016, new THREE.Vector3(21.2, 0, 38.2));
    expect(suspects.every((s) => s.meshGroup.visible)).toBe(true);
    expect(mm.getActiveObjective()?.id).toBe('m0-question-suspects');
    expect(intro.getPhase()).toBe('huddle');

    // Approach & press [E] to question suspects
    const lotPos = new THREE.Vector3(21.2, 0, 38.2);
    intro.update(0.016, lotPos);
    expect(suspects[0].canInteract()).toBe(true);
    suspects[0].onInteract();
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getState().total).toBe(5);
    while (dialogue.isActive()) dialogue.advance();

    // Suspects bolt into fleeing phase & grace window prevents accidental instant double-E arrest
    expect(intro.getPhase()).toBe('fleeing');
    expect(mm.getActiveObjective()?.id).toBe('m0-stop-suspects');
    expect(mm.getSnapshot().progressText).toBe('0/3');
    expect(suspects[0].canInteract()).toBe(false);

    // After 0.5s grace, Option A pursuit [E] stops all 3 suspects cleanly -> police/perfume/return -> no-cash completion -> Mission 6
    intro.update(0.6, lotPos);
    expect(suspects[0].canInteract()).toBe(true);
    suspects[0].onInteract();
    expect(mm.getSnapshot().progressText).toBe('1/3');
    suspects[1].onInteract();
    expect(mm.getSnapshot().progressText).toBe('2/3');
    suspects[2].onInteract();

    expect(intro.getPhase()).toBe('stopped');
    expect(dialogue.isActive()).toBe(true);
    finishLiorMission(hA);

    expect(mm.getStatus()).toBe('completed_screen');
    expect('money' in mm.getSnapshot()).toBe(false);
    expect(mm.hasCompletedMission('mission-00')).toBe(true);

    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-09');
    expect(mm.getSnapshot().campaignOrdinal).toBe(6);
  });

  it('completes mission-00 via Option B (existing Hitscan weapon, 2 non-lethal hits per suspect) while respecting wall occlusion', () => {
    const hB = buildOpeningWorldHarness();
    const { dialogue, mm, intro, hitscan, handles } = hB;
    mm.startCampaign(4);
    while (dialogue.isActive()) dialogue.advance();

    // Advance through Lior/CCTV/outside to the fleeing encounter
    driveToParkingLot(hB);
    intro.update(0.016, new THREE.Vector3(21.2, 0, 38.2));
    intro.getSuspects()[0].onInteract();
    while (dialogue.isActive()) dialogue.advance();
    expect(intro.getPhase()).toBe('fleeing');

    const suspects = intro.getSuspects();

    // Shot from inside Control Room toward Parking Lot suspect is blocked by store wall
    const blockedShot = hitscan.fireShot(
      new THREE.Vector3(0, 1.4, 2.5),
      suspects[0].getWorldCenter().clone().sub(new THREE.Vector3(0, 1.4, 2.5)).normalize(),
      new THREE.Vector3(0, 1.3, 2.5),
      handles.npcs,
      undefined,
      intro.getShootableTargets(),
      120,
    );
    expect(blockedShot.hitType).toBe('world');
    expect(suspects[0].isStopped()).toBe(false);

    // Step briefly and fire 2 clear warning shots per fleeing suspect in the open Parking Lot
    intro.update(0.25, new THREE.Vector3(21.0, 0, 35.0));
    for (let idx = 0; idx < suspects.length; idx++) {
      const target = suspects[idx];
      for (let hit = 0; hit < 2; hit++) {
        const origin = target.getWorldPosition().clone().add(new THREE.Vector3(0, 1.4, -3.5));
        const dir = target.getWorldCenter().clone().sub(origin).normalize();
        const res = hitscan.fireShot(
          origin,
          dir,
          origin,
          handles.npcs,
          undefined,
          intro.getShootableTargets(),
        );
        expect(res.hitType).toBe('target');
        expect(res.targetId).toBe(target.id);
      }
      expect(target.isStopped()).toBe(true);
    }

    finishLiorMission(hB);
    expect(mm.getStatus()).toBe('completed_screen');
    expect('money' in mm.getSnapshot()).toBe(false);
    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-09');
  });

  it('navigates all 3 fleeing suspects across the real Parking Lot for 30s without clipping or getting stuck on cars/props', () => {
    const hNav = buildOpeningWorldHarness();
    const { collision, dialogue, dynamicProps, mm, intro } = hNav;
    // Add Kfir's parked Mazda collider matching VehicleManager parking bay at (14, 0, 33.5)
    collision.addBox(
      'kfir-mazda-static-test',
      new THREE.Vector3(12.9, 0, 31.2),
      new THREE.Vector3(15.1, 1.6, 35.8),
    );

    mm.startCampaign(4);
    while (dialogue.isActive()) dialogue.advance();
    driveToParkingLot(hNav);
    intro.update(0.016, new THREE.Vector3(21.2, 0, 38.2));
    intro.getSuspects()[0].onInteract();
    while (dialogue.isActive()) dialogue.advance();

    const suspects = intro.getSuspects();
    const dt = 1 / 60;
    const windowAnchors = suspects.map((s) => s.getWorldPosition().clone());
    const minWindowDisplacements = suspects.map(() => Infinity);

    for (let tick = 1; tick <= 1800; tick++) {
      // Simulate chasing player jogging after suspect 0
      const chaseTarget = suspects[0].getWorldPosition();
      const playerPos = new THREE.Vector3(chaseTarget.x, 0, Math.max(28.0, chaseTarget.z - 2.6));
      dynamicProps.update(dt, []);
      intro.update(dt, playerPos);

      for (let i = 0; i < suspects.length; i++) {
        const pos = suspects[i].getWorldPosition();
        expect(pos.x).toBeGreaterThanOrEqual(-15.5);
        expect(pos.x).toBeLessThanOrEqual(53.5);
        expect(pos.z).toBeGreaterThanOrEqual(27.5);
        expect(pos.z).toBeLessThanOrEqual(69.5);
        expect(
          collision.isPositionClear(pos, 0.34, 1.75),
          `Suspect ${suspects[i].id} clipped collider at tick ${tick}: (${pos.x.toFixed(2)}, ${pos.z.toFixed(2)})`,
        ).toBe(true);
      }

      if (tick % 120 === 0) {
        for (let i = 0; i < suspects.length; i++) {
          const moved = suspects[i].getWorldPosition().distanceTo(windowAnchors[i]);
          if (moved < minWindowDisplacements[i]) {
            minWindowDisplacements[i] = moved;
          }
          windowAnchors[i].copy(suspects[i].getWorldPosition());
        }
      }
    }

    for (let i = 0; i < suspects.length; i++) {
      expect(
        minWindowDisplacements[i],
        `Expected suspect ${suspects[i].id} to move cleanly in every 2s window`,
      ).toBeGreaterThan(0.8);
    }
  });

  it('persists stopped mission-00 suspects and applies deterministic legacy save migration rules safely', () => {
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);

    // 1. Mid-mission-00 reload preserves stopped suspects & 1/3 progress
    const h1 = buildOpeningWorldHarness();
    h1.mm.startCampaign(4);
    while (h1.dialogue.isActive()) h1.dialogue.advance();
    driveToParkingLot(h1);
    h1.intro.update(0.016, new THREE.Vector3(21.2, 0, 38.2));
    h1.intro.getSuspects()[0].onInteract();
    while (h1.dialogue.isActive()) h1.dialogue.advance();
    h1.intro.update(0.6, new THREE.Vector3(21.2, 0, 38.2));
    h1.intro.getSuspects()[0].onInteract();

    saveManager.save(
      h1.mm.exportSaveState({ m0StoppedSuspects: h1.intro.getStoppedIds() }),
    );
    const savedMid = saveManager.load()!;
    expect(savedMid.m0StoppedSuspects).toEqual(['m0-suspect-alpha']);

    const h2 = buildOpeningWorldHarness();
    expect(h2.mm.restoreSaveState(savedMid)).toBe(true);
    h2.intro.restoreStoppedIds(savedMid.m0StoppedSuspects ?? []);
    expect(h2.mm.getActiveMission()?.id).toBe('mission-00');
    expect(h2.mm.getActiveObjective()?.id).toBe('m0-stop-suspects');
    expect(h2.intro.getPhase()).toBe('fleeing');
    expect(h2.intro.getStatusText('m0_suspects')).toBe('1/3');

    // 2. Untouched zero-progress legacy mission-03 save -> maps cleanly to new opening mission-11
    const mmZeroLegacy = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mmZeroLegacy.restoreSaveState({
      version: SAVE_VERSION,
      missionIndex: 0,
      activeMissionId: 'mission-03',
      objectiveIndex: 0,
      status: 'active',
      money: 0,
      completedMissions: [],
      completedSubTargets: [],
      rewardItemIds: [],
      savedAt: Date.now(),
    });
    expect(mmZeroLegacy.getActiveMission()?.id).toBe('mission-11');
    expect(mmZeroLegacy.getSnapshot().campaignOrdinal).toBe(1);

    // 3. Archived mission-03 save with completed mission-00 -> earliest uncompleted mission-08 (Mission 2) without marking M03 completed
    const mmMidM3 = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mmMidM3.restoreSaveState({
      version: SAVE_VERSION,
      missionIndex: 1,
      activeMissionId: 'mission-03',
      objectiveIndex: 1,
      status: 'active',
      money: 850,
      completedMissions: ['mission-00'],
      completedSubTargets: ['employee-danny'],
      rewardItemIds: [],
      savedAt: Date.now(),
    });
    expect(mmMidM3.getActiveMission()?.id).toBe('mission-08');
    expect(mmMidM3.getSnapshot().campaignOrdinal).toBe(2);
    expect(mmMidM3.hasCompletedMission('mission-00')).toBe(true);
    expect(mmMidM3.hasCompletedMission('mission-03')).toBe(false);

    // 4. Legacy mission-04 save with completed M03+M08 -> earliest uncompleted mission-07 (Mission 3), never marks archived IDs completed
    const mmLegacyM4 = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mmLegacyM4.restoreSaveState({
      version: SAVE_VERSION,
      missionIndex: 3,
      activeMissionId: 'mission-04',
      objectiveIndex: 0,
      status: 'active',
      money: 1350,
      completedMissions: ['mission-01', 'mission-03', 'mission-08'],
      completedSubTargets: [],
      rewardItemIds: [],
      savedAt: Date.now(),
    });
    expect(mmLegacyM4.getActiveMission()?.id).toBe('mission-07');
    expect(mmLegacyM4.getSnapshot().campaignOrdinal).toBe(3);
    expect(mmLegacyM4.hasCompletedMission('mission-03')).toBe(false);
    expect(mmLegacyM4.hasCompletedMission('mission-08')).toBe(true);
    expect(mmLegacyM4.hasCompletedMission('mission-01')).toBe(false);
    expect(mmLegacyM4.hasCompletedMission('mission-02')).toBe(false);
  });
});
