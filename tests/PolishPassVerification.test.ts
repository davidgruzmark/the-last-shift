import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { createDrivableCarModel } from '../src/assets/vehicles/DrivableCarModel';
import { WAREHOUSE_BALL_PICKUP_ZONE } from '../src/config/constants';
import { FRIEND_NPCS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SAVE_VERSION, SaveManager, type SaveStorage } from '../src/core/SaveManager';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { ComputerInteraction } from '../src/interaction/ComputerInteraction';
import {
  ARCHIVED_M01_MISSION,
  ARCHIVED_M02_MISSION,
  ARCHIVED_M03_MISSION,
  ARCHIVED_M04_MISSION,
  CAMPAIGN_MISSIONS,
  SKIPPED_MISSION_IDS,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { MissionPropsController } from '../src/missions/MissionPropsController';
import { CustomerAISystem } from '../src/npcs/CustomerAI';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { InteractionUI } from '../src/ui/InteractionUI';
import { MissionUI } from '../src/ui/MissionUI';
import { CALL_SCENARIOS, PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

// Deterministic RNG so NPC simulation tests don't flake on Math.random
// (same helper as RoadTrafficPileup.test.ts).
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createMemoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, val: string) => {
      map.set(key, val);
    },
    removeItem: (key: string) => {
      map.delete(key);
    },
  };
}

describe('Polish Pass — World Immersion, Campaign Reorder, Door Lock, Escalators & NPCs', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('starts campaign with mission-11 -> M08 -> M07 -> M10 -> M00 -> M09, preserves archived M01/M02/M03/M04/M05 definitions, and migrates legacy saves', () => {
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
      'mission-09',
    ]);
    expect(SKIPPED_MISSION_IDS.has('mission-01')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-02')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-03')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-04')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-05')).toBe(true);
    expect(ARCHIVED_M01_MISSION.id).toBe('mission-01');
    expect(ARCHIVED_M02_MISSION.id).toBe('mission-02');
    expect(ARCHIVED_M02_MISSION.objectives.length).toBeGreaterThan(0);
    expect(ARCHIVED_M03_MISSION.id).toBe('mission-03');
    expect(ARCHIVED_M04_MISSION.id).toBe('mission-04');

    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);

    // Legacy save pointing at skipped mission-02 transitions cleanly onto first incomplete active mission (mission-11)
    const restored = mm.restoreSaveState({
      version: SAVE_VERSION,
      missionIndex: 1,
      activeMissionId: 'mission-02',
      objectiveIndex: 2,
      status: 'active',
      money: 150,
      completedMissions: ['mission-01'],
      completedSubTargets: [],
      rewardItemIds: ['espresso-cup'],
      savedAt: Date.now(),
    });
    expect(restored).toBe(true);
    expect(mm.getActiveMission()?.id).toBe('mission-11');
    expect('money' in mm.getSnapshot()).toBe(false);
  });

  it('enforces Control Room door locking on archived M01 when left unlocked, clears on lock, suppresses call if locked first, and persists', () => {
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const mm = new MissionManager([ARCHIVED_M01_MISSION], bus, dialogue, phone);
    mm.startCampaign(0);
    while (dialogue.isActive()) dialogue.advance();

    // Advance M01 until after CAM + Radio -> now on 'm1-leave-control'
    mm.notifyCameraInspected(3);
    mm.notifyInteract('m1-radio');
    expect(mm.getActiveObjective()?.id).toBe('m1-leave-control');

    // Leaving Control Room unlocked triggers one mandatory radio scene & blocks progression
    expect(mm.triggerControlRoomLockReminder()).toBe(true);
    expect(mm.getControlRoomLockState()).toBe('required');
    expect(phone.getActiveCall()).toBeNull();
    expect(phone.getMessages('work').some((m) => m.senderKey === 'speaker.SHIFT MANAGER')).toBe(false);
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.channel).toBe('radio');
    expect(dialogue.getCurrentLine()?.textKey).toBe('m1.lockDoor.call.1');
    expect(mm.getSnapshot().objectiveTitle).toBe(i18n.t('m1.lockDoor.obj'));
    const marker = mm.getCurrentMarkerPosition();
    expect(marker?.distanceTo(WORLD_ANCHORS.controlRoom.eastDoor.position)).toBeLessThan(0.01);

    // Reaching doorway & Warehouse clue stays blocked while door is unlocked
    mm.update(0.016, new THREE.Vector3(9.2, 0, 3.6));
    expect(mm.getActiveObjective()?.id).toBe('m1-leave-control');

    // Save & reload while lock is required
    saveManager.save(mm.exportSaveState());
    const mmReloaded = new MissionManager(
      [ARCHIVED_M01_MISSION],
      bus,
      dialogue,
      new PhoneManager(bus, false),
    );
    mmReloaded.restoreSaveState(saveManager.load()!);
    expect(mmReloaded.getControlRoomLockState()).toBe('required');

    // Locking the Control Room door lifts block immediately
    mmReloaded.markControlRoomDoorLocked();
    expect(mmReloaded.getControlRoomLockState()).toBe('secured');
    expect(mmReloaded.getSnapshot().objectiveTitle).not.toBe(i18n.t('m1.lockDoor.obj'));

    // Separate scenario: locking BEFORE leaving suppresses reminder call completely
    const phoneClean = new PhoneManager(bus, false);
    const mmClean = new MissionManager([ARCHIVED_M01_MISSION], bus, dialogue, phoneClean);
    mmClean.startCampaign(0);
    while (dialogue.isActive()) dialogue.advance();
    mmClean.markControlRoomDoorLocked();
    expect(mmClean.getControlRoomLockState()).toBe('secured');
    expect(mmClean.triggerControlRoomLockReminder()).toBe(false);
    expect(phoneClean.getActiveCall()).toBeNull();
  });

  it('clears walkable space beneath the elevated escalator north half and keeps green/red signage colors distinct', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);

    // Underneath the elevated north half of the F1->F2 escalator (y >= 2.15m) is walkable
    expect(collision.isPositionClear(new THREE.Vector3(23.0, 0, 3.5), 0.36, 1.75)).toBe(true);
    // Low south entrance beside escalator rail remains solid
    expect(collision.isPositionClear(new THREE.Vector3(23.0, 0, 11.4), 0.36, 1.75)).toBe(false);

    // Distinct Green (Up: 0x22c55e) & Red (Down: 0xef4444) escalator plate meshes exist in scene
    const foundColors = new Set<number>();
    world.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && 'color' in m && m.color instanceof THREE.Color) {
            const hex = m.color.getHex();
            if (hex === 0x22c55e || hex === 0xef4444) foundColors.add(hex);
          }
        }
      }
    });
    expect(foundColors.has(0x22c55e)).toBe(true);
    expect(foundColors.has(0xef4444)).toBe(true);

    // Distant horizon skyline group present
    expect(world.root.getObjectByName('DistantUrbanHorizon')).toBeDefined();
  });

  it('fixes archived M01 yellow cart collision (clear of Yossi and solid to player) and moves Warehouse football to SW corner', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const mm = new MissionManager([ARCHIVED_M01_MISSION], bus, dialogue, phone);
    const props = new MissionPropsController(world.palette, interactions, mm, collision);
    mm.startCampaign(0);
    while (dialogue.isActive()) dialogue.advance();
    props.update(0.016);

    const m1CartCol = collision.getColliders().find((c) => c.id === 'm1-cart-col');
    expect(m1CartCol?.enabled).toBe(true);

    // Verify yellow cart loops cleanly without touching Yossi
    const yossi = handles.npcs.find((n) => n.id === 'employee-yossi')!;
    let minYossiDist = Infinity;
    for (let i = 0; i < 180; i++) {
      props.update(1 / 30);
      yossi.update(1 / 30, new THREE.Vector3(0, 0, 2.5));
      const cartCenter = m1CartCol!.min.clone().add(m1CartCol!.max).multiplyScalar(0.5);
      const d = Math.hypot(
        cartCenter.x - yossi.getWorldPosition().x,
        cartCenter.z - yossi.getWorldPosition().z,
      );
      if (d < minYossiDist) minYossiDist = d;
    }
    expect(minYossiDist).toBeGreaterThan(2.5);

    // Football corner placement in accessible SW Warehouse corner
    expect(WAREHOUSE_BALL_PICKUP_ZONE.x).toBe(12.2);
    expect(WAREHOUSE_BALL_PICKUP_ZONE.z).toBe(-15.6);
    expect(
      collision.isPositionClear(WORLD_ANCHORS.warehouse.ballPickup.position, 0.4, 1.0),
    ).toBe(true);
  });

  it('uses David exact TikTok/ice-cream Hebrew lines and Mor broader build with white shirt + black jacket', () => {
    i18n.setLanguage('he');
    expect(i18n.t('ambient.david.1')).toBe('ראית את הטיקטוק ששלחתי לך?');
    expect(i18n.t('ambient.david.2')).toBe('סורי לא היה לי זמן.');
    expect(i18n.t('ambient.david.3')).toBe('אבל זמן לגלידה אמריקאית יש לך.');

    i18n.setLanguage('en');
    expect(i18n.t('ambient.david.1')).toBe('Did you see the TikTok I sent you?');
    expect(i18n.t('ambient.david.2')).toBe("Sorry, I didn't have time.");
    expect(i18n.t('ambient.david.3')).toBe('Yet you have time for soft-serve ice cream.');

    const morDef = FRIEND_NPCS.find((f) => f.id === 'friend-mor')!;
    expect(morDef.visual?.buildScale?.width).toBeCloseTo(1.32, 2);
    expect(morDef.visual?.shirtColor).toBe(0xf8fafc);
    expect(morDef.visual?.jacketColor).toBe(0x111827);
    expect(morDef.visual?.kippahColor).toBe(0x141418);
    expect(morDef.visual?.beardColor).toBe(0x1a1718);

    // Verify Mazda 3 metallic blue styling compiles and constructs cleanly
    const assets = new AssetManager();
    const palette = createPalette(assets);
    const car = createDrivableCarModel(
      palette,
      new THREE.MeshStandardMaterial({ color: 0x0f2b5b, metalness: 0.72, roughness: 0.24 }),
    );
    expect(car.wheels.length).toBe(4);
    expect(car.headlightMat).toBeDefined();
    expect(car.brakeLightMat).toBeDefined();
  });

  it('supports CustomerAI Restaurant seating and smooth Up/Down escalator floor transitions', () => {
    // Seeded: with live Math.random, whether anyone rides the escalator
    // down within the simulated window was luck, and CI flaked on it.
    const randSpy = vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(42));
    try {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const customerAI = new CustomerAISystem(world.palette, collision);
    const kfirFar = new THREE.Vector3(-40, 0, 50);

    let maxSeatedSeen = 0;
    let sawEscalatorUp = false;
    let sawEscalatorDown = false;
    let maxStepYJump = 0;
    const prevY = new Map<string, number>();
    for (const s of customerAI.getCustomerStates()) {
      prevY.set(s.id, s.position.y);
    }

    // Simulate up to ~120s across Restaurant & Escalator cycles, stopping
    // once seating + both escalator directions have all been observed.
    for (let tick = 0; tick < 2400; tick++) {
      customerAI.update(0.05, kfirFar, 2, handles.npcs);
      const states = customerAI.getCustomerStates();
      const seatedCount = states.filter((s) => s.seated).length;
      if (seatedCount > maxSeatedSeen) maxSeatedSeen = seatedCount;

      for (const s of states) {
        if (s.escalatorPhase === 'riding_up') sawEscalatorUp = true;
        if (s.escalatorPhase === 'riding_down') sawEscalatorDown = true;
        const dy = Math.abs(s.position.y - (prevY.get(s.id) ?? s.position.y));
        if (dy > maxStepYJump) maxStepYJump = dy;
        prevY.set(s.id, s.position.y);
      }
      if (tick >= 800 && maxSeatedSeen >= 1 && sawEscalatorUp && sawEscalatorDown) break;
    }

    expect(maxSeatedSeen).toBeGreaterThanOrEqual(1);
    expect(sawEscalatorUp).toBe(true);
    expect(sawEscalatorDown).toBe(true);
    // Escalator ride changes Y smoothly (< 0.2m per 50ms tick, zero teleportation)
    expect(maxStepYJump).toBeLessThan(0.2);
    } finally {
      randSpy.mockRestore();
    }
  });

  it('toggles dialogue phone-open-shift with PhoneManager and wraps tracker + banner inside #mission-top-stack', () => {
    const createMockEl = () => {
      const classes = new Set<string>();
      let cls = '';
      const children = new Map<string, ReturnType<typeof createMockEl>>();
      const el = {
        id: '',
        innerHTML: '',
        textContent: '',
        value: '',
        placeholder: '',
        scrollTop: 0,
        scrollHeight: 0,
        style: {
          setProperty: () => {},
        } as unknown as CSSStyleDeclaration,
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
          toggle: (c: string, force?: boolean) => {
            if (force === undefined ? !classes.has(c) : force) classes.add(c);
            else classes.delete(c);
          },
          contains: (c: string) => classes.has(c),
        },
        set className(val: string) {
          cls = val;
          classes.clear();
          val.split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        },
        get className() {
          return cls;
        },
        setAttribute: () => {},
        appendChild: () => {},
        addEventListener: () => {},
        remove: () => {},
        querySelector: (selector: string) => {
          if (!children.has(selector)) children.set(selector, createMockEl());
          return children.get(selector)!;
        },
        querySelectorAll: () => [],
      };
      return el;
    };

    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevWin = (globalThis as Record<string, unknown>).window;
    const hudRoot = createMockEl();
    (globalThis as Record<string, unknown>).document = {
      createElement: () => createMockEl(),
      documentElement: { lang: 'en', dir: 'ltr' },
    };
    (globalThis as Record<string, unknown>).window = {
      setTimeout: () => 1,
      clearTimeout: () => {},
    };

    try {
      const bus = new EventBus<GameEvents>();
      const dialogue = new DialogueManager(bus);
      const computer = new ComputerInteraction(new THREE.Vector3(0, 0, 0), bus);
      const phone = new PhoneManager(bus, false);
      const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);

      const interactionUI = new InteractionUI(
        hudRoot as unknown as HTMLElement,
        bus,
        dialogue,
        computer,
        phone,
        mm,
      );
      const missionUI = new MissionUI(hudRoot as unknown as HTMLElement, bus, mm);

      const dialogueEl = (
        interactionUI as unknown as { dialogueEl: ReturnType<typeof createMockEl> }
      ).dialogueEl;
      const missionContainer = (
        missionUI as unknown as { container: { innerHTML: string } }
      ).container;

      expect(dialogueEl.classList.contains('phone-open-shift')).toBe(false);

      // Opening incoming call while dialogue starts shifts dialogue panel clear of smartphone
      phone.triggerIncomingCall({ ...CALL_SCENARIOS.ikea_security });
      dialogue.start('SHIFT MANAGER', [{ speaker: 'SHIFT MANAGER', text: 'Lock the door.' }]);
      expect(dialogueEl.classList.contains('phone-open-shift')).toBe(true);

      // Closing phone restores centered dialogue layout
      phone.closePhone();
      expect(dialogueEl.classList.contains('phone-open-shift')).toBe(false);

      // Re-opening phone directly also applies phone-open-shift
      phone.openPhone();
      expect(dialogueEl.classList.contains('phone-open-shift')).toBe(true);
      phone.closePhone();

      // MissionUI wraps both #mission-tracker and #mission-banner inside #mission-top-stack
      expect(missionContainer.innerHTML).toContain('id="mission-top-stack"');
      const stackIdx = missionContainer.innerHTML.indexOf('id="mission-top-stack"');
      const trackerIdx = missionContainer.innerHTML.indexOf('id="mission-tracker"');
      const bannerIdx = missionContainer.innerHTML.indexOf('id="mission-banner"');
      expect(stackIdx).toBeGreaterThanOrEqual(0);
      expect(trackerIdx).toBeGreaterThan(stackIdx);
      expect(bannerIdx).toBeGreaterThan(trackerIdx);

      interactionUI.dispose();
      missionUI.dispose();
    } finally {
      (globalThis as Record<string, unknown>).document = prevDoc;
      (globalThis as Record<string, unknown>).window = prevWin;
    }
  });
});
