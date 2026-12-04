import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { createDrivableCarModel } from '../src/assets/vehicles/DrivableCarModel';
import { WAREHOUSE_BALL_PICKUP_ZONE } from '../src/config/constants';
import { FRIEND_NPCS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SAVE_VERSION, SaveManager, type SaveStorage } from '../src/core/SaveManager';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  ARCHIVED_M02_MISSION,
  CAMPAIGN_MISSIONS,
  SKIPPED_MISSION_IDS,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { MissionPropsController } from '../src/missions/MissionPropsController';
import { CustomerAISystem } from '../src/npcs/CustomerAI';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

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

  it('places M08 directly after M01, skips M02 without deleting ARCHIVED_M02_MISSION, and migrates legacy M02 saves', () => {
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-01',
      'mission-08',
      'mission-03',
      'mission-04',
      'mission-05',
      'mission-07',
    ]);
    expect(SKIPPED_MISSION_IDS.has('mission-02')).toBe(true);
    expect(ARCHIVED_M02_MISSION.id).toBe('mission-02');
    expect(ARCHIVED_M02_MISSION.objectives.length).toBeGreaterThan(0);

    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);

    // Legacy save pointing at skipped mission-02 transitions cleanly onto next incomplete mission (M08)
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
    expect(mm.getActiveMission()?.id).toBe('mission-08');
    expect(mm.getSnapshot().money).toBe(150);
  });

  it('enforces Control Room door locking on M01 when left unlocked, clears on lock, suppresses call if locked first, and persists', () => {
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mm.startCampaign(0);
    while (dialogue.isActive()) dialogue.advance();

    // Advance M01 until after CAM + Radio -> now on 'm1-leave-control'
    mm.notifyCameraInspected(3);
    mm.notifyInteract('m1-radio');
    expect(mm.getActiveObjective()?.id).toBe('m1-leave-control');

    // Leaving Control Room unlocked triggers mandatory reminder call & blocks mission progression
    expect(mm.triggerControlRoomLockReminder()).toBe(true);
    expect(mm.getControlRoomLockState()).toBe('required');
    expect(phone.getActiveCall()?.id).toBe('call-shift-manager');
    expect(phone.getMessages('work').some((m) => m.textKey === 'm1.lockDoor.phone')).toBe(true);
    expect(mm.getSnapshot().objectiveTitle).toBe(i18n.t('m1.lockDoor.obj'));
    const marker = mm.getCurrentMarkerPosition();
    expect(marker?.distanceTo(WORLD_ANCHORS.controlRoom.eastDoor.position)).toBeLessThan(0.01);

    // Reaching doorway & Warehouse clue stays blocked while door is unlocked
    mm.update(0.016, new THREE.Vector3(9.2, 0, 3.6));
    expect(mm.getActiveObjective()?.id).toBe('m1-leave-control');

    // Save & reload while lock is required
    saveManager.save(mm.exportSaveState());
    const mmReloaded = new MissionManager(
      CAMPAIGN_MISSIONS,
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
    const mmClean = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phoneClean);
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

  it('fixes M01 yellow cart collision (clear of Yossi and solid to player) and moves Warehouse football to SW corner', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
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
    expect(i18n.t('ambient.david.2')).toBe('סורי לא היה לי זמן');
    expect(i18n.t('ambient.david.3')).toBe('אבל זמן לגלידה אמריקאית יש לך');

    i18n.setLanguage('en');
    expect(i18n.t('ambient.david.1')).toBe('Did you see the TikTok I sent you?');
    expect(i18n.t('ambient.david.2')).toBe("Sorry, I didn't have time");
    expect(i18n.t('ambient.david.3')).toBe('Yet you have time for soft-serve ice cream');

    const morDef = FRIEND_NPCS.find((f) => f.id === 'friend-mor')!;
    expect(morDef.visual?.buildScale?.width).toBeCloseTo(1.21, 2);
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

    // Simulate ~40s across Restaurant & Escalator cycles
    for (let tick = 0; tick < 800; tick++) {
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
    }

    expect(maxSeatedSeen).toBeGreaterThanOrEqual(1);
    expect(sawEscalatorUp).toBe(true);
    expect(sawEscalatorDown).toBe(true);
    // Escalator ride changes Y smoothly (< 0.2m per 50ms tick, zero teleportation)
    expect(maxStepYJump).toBeLessThan(0.2);
  });
});
