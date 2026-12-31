import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { CAMPAIGN_REVISION, SAVE_VERSION, type CampaignSaveData } from '../src/core/SaveManager';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { HomeSweetHomeEnding } from '../src/missions/HomeSweetHomeEnding';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { LIOR_RESTROOM_WAIT_POS, MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import type { EndingUI } from '../src/ui/EndingUI';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { DayNightSystem } from '../src/world/DayNightSystem';
import { RESTROOM_BOUNDS } from '../src/world/RestroomBuilder';
import { WorldManager } from '../src/world/WorldManager';

/**
 * David QA regressions:
 * 1. The restaurant cashier must be talkable from the customer side of
 *    the counter (the counter collider used to block the talk LOS).
 * 2. Lior must not get stuck in the restroom sink at the Code Brown ->
 *    Lior transition (cross-floor diagonal + fallback timers firing
 *    during the opening dialogue).
 * 3. Ending cinematic: Shiran walks through the doorway, seated knees
 *    bend with feet on the floor, and the Stella dialogue beat is gone.
 */

function legacySave(overrides: Partial<CampaignSaveData>): CampaignSaveData {
  return {
    version: SAVE_VERSION,
    campaignRevision: CAMPAIGN_REVISION,
    missionIndex: 4,
    activeMissionId: 'mission-00',
    objectiveIndex: 0,
    status: 'active',
    money: 0,
    completedMissions: ['mission-11', 'mission-08', 'mission-07', 'mission-10'],
    completedSubTargets: [],
    rewardItemIds: [],
    savedAt: Date.now(),
    ...overrides,
  };
}

function drainDialogue(dialogue: DialogueManager): string[] {
  const keys: string[] = [];
  let guard = 0;
  while (dialogue.isActive() && guard++ < 60) {
    const key = dialogue.getCurrentLine()?.textKey;
    if (key) keys.push(key);
    if (dialogue.getCurrentLine()?.choices?.length) break;
    dialogue.advance();
  }
  return keys;
}

function makeWorldHarness() {
  const assets = new AssetManager();
  const collision = new CollisionManager();
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const interactions = new InteractionManager(bus, collision);
  const world = new WorldManager(assets, collision, []);
  const handles = world.populateInteractions(interactions, dialogue, bus);
  const phone = new PhoneManager(bus, true);
  const collectibles = new CollectibleManager(bus);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
  mm.registerNpcs(handles.npcs);
  return { assets, collision, bus, dialogue, interactions, world, handles, phone, mm };
}

const FLOOR2 = {
  committedFloor: 2 as const,
  onTransition: false,
  lastGroundedPos: new THREE.Vector3(),
  lastGroundedFloor: 2 as const,
  supportingSurfaceId: 'f2-floor',
};

describe('David QA — cashier counter talk, Lior restroom run, ending cinematic', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    i18n.setLanguage('en');
  });

  it('cashier is talkable from the customer side of the counter (and still from behind it)', () => {
    const { dialogue, interactions, handles, mm } = makeWorldHarness();
    const cashier = handles.npcs.find((n) => n.id === 'employee-noa')!;
    expect(cashier).toBeDefined();
    expect(cashier.getNpcName()).toBe('The Cashier');
    // Body stays behind the counter; the talk point is customer-side.
    expect(cashier.getWorldPosition().z).toBeLessThan(-12.7);
    expect(cashier.getObjectiveMarkerPosition().z).toBeCloseTo(-11.35, 2);

    // Customer side: standing in front of the counter, facing her.
    const customerSide = new THREE.Vector3(37.6, 5.8, -10.6);
    interactions.update(0.016, customerSide, Math.PI, true, undefined, {
      ...FLOOR2,
      lastGroundedPos: customerSide,
    });
    expect(interactions.getActiveTarget()?.id).toBe('employee-noa');
    expect(interactions.interact()).toBe(true);
    expect(dialogue.isActive()).toBe(true);
    drainDialogue(dialogue);

    // Staff side still works too (body point is closer there).
    const staffSide = new THREE.Vector3(37.6, 5.8, -14.3);
    interactions.update(0.25, staffSide, 0, true, undefined, {
      ...FLOOR2,
      lastGroundedPos: staffSide,
    });
    expect(interactions.getActiveTarget()?.id).toBe('employee-noa');

    // The mission-07 objective marker points at the customer side.
    const m7 = CAMPAIGN_MISSIONS.find((m) => m.id === 'mission-07')!;
    const objectiveIndex = m7.objectives.findIndex((o) => o.id === 'm7-reach-kitchen');
    mm.restoreSaveState(
      legacySave({
        activeMissionId: 'mission-07',
        missionIndex: CAMPAIGN_MISSIONS.indexOf(m7),
        objectiveIndex,
        completedMissions: ['mission-11', 'mission-08'],
      }),
    );
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');
    const marker = mm.getCurrentMarkerPosition();
    expect(marker).not.toBeNull();
    expect(marker!.z).toBeCloseTo(-11.35, 2);
    expect(marker!.x).toBeCloseTo(37.6, 2);
  });

  it('Lior waits outside the restroom door, never enters, and timers freeze during dialogue', () => {
    const { dialogue, handles, mm } = makeWorldHarness();
    const lior = handles.npcs.find((n) => n.id === 'friend-lior')!;
    const liorStart = lior.getWorldPosition().clone();

    mm.restoreSaveState(legacySave({}));
    expect(mm.getActiveObjective()?.id).toBe('m0-talk-lior');

    // Kfir is at the restroom sinks when the mission starts, and the
    // opening dialogue is playing. For 40 simulated seconds Lior must
    // not move, path, or get fallback-teleported beside Kfir.
    const kfirInRestroom = new THREE.Vector3(38.4, 5.8, 15.15);
    // The mission-opening radio scene is playing (in game it starts when
    // Code Brown completes and this mission activates).
    dialogue.start('SHIFT MANAGER', [
      { speaker: 'SHIFT MANAGER', text: 'Lior is heading straight for you.' },
      { speaker: 'KFIR', text: 'I am right here — let him come to me.' },
    ]);
    expect(dialogue.isActive()).toBe(true);
    for (let frame = 0; frame < 30 * 40; frame++) {
      mm.update(1 / 30, kfirInRestroom);
      lior.update(1 / 30, kfirInRestroom, []);
    }
    expect(lior.getWorldPosition().distanceTo(liorStart)).toBeLessThan(0.05);
    expect(mm.getActiveObjective()?.id).toBe('m0-talk-lior');

    // Dialogue over: he runs cross-floor (via the stairs) to the
    // restroom entrance and waits OUTSIDE. No teleport steps, never
    // inside the restroom footprint, never embedded in geometry on F2.
    drainDialogue(dialogue);
    let previous = lior.getWorldPosition().clone();
    let maxStep = 0;
    let sawStairs = false;
    for (let frame = 0; frame < 30 * 60; frame++) {
      mm.update(1 / 30, kfirInRestroom);
      lior.update(1 / 30, kfirInRestroom, []);
      const pos = lior.getWorldPosition();
      maxStep = Math.max(maxStep, pos.distanceTo(previous));
      previous = pos.clone();
      if (pos.y > 0.4 && pos.y < 5.4) sawStairs = true;
      const insideRestroom =
        pos.y >= 5.3 &&
        pos.x >= RESTROOM_BOUNDS.minX &&
        pos.x <= RESTROOM_BOUNDS.maxX &&
        pos.z >= RESTROOM_BOUNDS.minZ &&
        pos.z <= RESTROOM_BOUNDS.maxZ;
      expect(insideRestroom, `Lior entered restroom at ${pos.toArray()}`).toBe(false);
      if (pos.y >= 5.65) {
        // On the Floor 2 slab (not the stair ramp): must be walkable.
        expect(lior.isWalkableSpot(pos), `Lior unwalkable at ${pos.toArray()}`).toBe(true);
      }
      if (pos.distanceTo(LIOR_RESTROOM_WAIT_POS) <= 0.9) break;
    }
    expect(sawStairs).toBe(true);
    expect(maxStep).toBeLessThan(0.35); // walked the whole way, no fallback teleport
    expect(lior.getWorldPosition().distanceTo(LIOR_RESTROOM_WAIT_POS)).toBeLessThanOrEqual(0.95);
    expect(lior.getWorldPosition().x).toBeLessThan(RESTROOM_BOUNDS.minX);
    // Still waiting: no talk started through the restroom wall.
    expect(dialogue.isActive()).toBe(false);
    expect(mm.getActiveObjective()?.id).toBe('m0-talk-lior');

    // Kfir comes out: now Lior closes in and starts the talk.
    const kfirOutside = new THREE.Vector3(33.0, 5.8, 17.2);
    let talked = false;
    for (let frame = 0; frame < 30 * 20 && !talked; frame++) {
      mm.update(1 / 30, kfirOutside);
      lior.update(1 / 30, kfirOutside, []);
      if (dialogue.isActive()) talked = true;
    }
    expect(talked).toBe(true);
    drainDialogue(dialogue);
    expect(mm.getActiveObjective()?.id).toBe('m0-check-cctv');
  });

  it('Lior recovers out of the vanity and safe spots are validated walkable + LOS', () => {
    const { handles } = makeWorldHarness();
    const lior = handles.npcs.find((n) => n.id === 'friend-lior')!;

    // Simulate the old bug: embedded in the sink vanity.
    lior.setPositionImmediate(new THREE.Vector3(38.4, 5.8, 14.15));
    expect(lior.isWalkableSpot(lior.getWorldPosition())).toBe(false);
    lior.update(1 / 30, new THREE.Vector3(-30, 0, -30), []);
    const recovered = lior.getWorldPosition();
    expect(lior.isWalkableSpot(recovered)).toBe(true);
    const inVanity =
      recovered.x > 36.4 && recovered.x < 40.4 && recovered.z > 13.79 && recovered.z < 14.51;
    expect(inVanity).toBe(false);

    // Fallback spot search near the sinks must never return the vanity.
    const sinkPos = new THREE.Vector3(38.4, 5.8, 15.15);
    const spot = lior.findSafeSpotNear(sinkPos);
    expect(spot).not.toBeNull();
    expect(lior.isWalkableSpot(spot!)).toBe(true);
    const spotInVanity =
      spot!.x > 36.4 && spot!.x < 40.4 && spot!.z > 13.79 && spot!.z < 14.51;
    expect(spotInVanity).toBe(false);
  });

  it('day/night lighting never diverges on negative or huge frame dt', () => {
    // Slow-frame rAF timestamps can lag performance.now(), producing a
    // negative dt that used to explode sun/hemi intensities to millions
    // (white/black screen). Blends must stay bounded.
    const dayNight = new DayNightSystem();
    dayNight.setClockMinutes(16 * 60 + 45);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.9);
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9bc7f0);
    scene.fog = new THREE.Fog(0x9bc7f0, 78, 245);
    for (const dt of [-2.1, -0.5, 0, 10, 1 / 30]) {
      dayNight.update(dt, 'Residential', { hemi, sun }, scene);
      expect(dayNight.getNightFactor()).toBeGreaterThanOrEqual(0);
      expect(dayNight.getNightFactor()).toBeLessThanOrEqual(1);
      expect(Math.abs(sun.intensity)).toBeLessThan(3);
      expect(Math.abs(hemi.intensity)).toBeLessThan(3);
    }
  });

  it('ending: Shiran walks through the doorway, knees bend seated, no Stella dialogue', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const kfirRig = createKfirModel(world.palette);
    const endingUI = {
      showComplete() {},
      showCall() {},
      showTheEnd() {},
      hide() {},
      isVisible: () => false,
      dispose() {},
    } as unknown as EndingUI;
    const ending = new HomeSweetHomeEnding({
      worldRoot: world.root,
      kfirRig,
      dialogue,
      phone,
      endingUI,
      onFinished: () => {},
      fadeToBlack: () => {},
      fadeFromBlack: () => {},
    });
    const shiran = world.root.getObjectByName('npc-shiran')!;
    const shiranLeftLeg = world.root.getObjectByName('npc-shiran-left-leg')!;
    const door = world.root.getObjectByName('home-front-door')!;

    const step = (seconds: number) => {
      const frames = Math.round(seconds * 30);
      for (let i = 0; i < frames; i++) ending.update(1 / 30);
    };
    const advanceTo = (phase: string, maxSeconds = 25) => {
      for (let i = 0; i < maxSeconds * 30 && ending.getPhase() !== phase; i++) {
        if (dialogue.isActive()) dialogue.advance();
        ending.update(1 / 30);
      }
      expect(ending.getPhase()).toBe(phase);
    };

    ending.start();
    advanceTo('door');
    // Mid-door-phase: door is part-swung on its hinge (not teleported
    // open) and Shiran is walking (leg swing) toward the doorway.
    let maxShiranSwing = 0;
    let sawPartialDoor = false;
    for (let i = 0; i < 30 * 2 && ending.getPhase() === 'door'; i++) {
      ending.update(1 / 30);
      maxShiranSwing = Math.max(maxShiranSwing, Math.abs(shiranLeftLeg.rotation.x));
      if (door.rotation.y < -0.2 && door.rotation.y > -1.7) sawPartialDoor = true;
    }
    expect(sawPartialDoor).toBe(true);
    expect(maxShiranSwing).toBeGreaterThan(0.2);
    // She ends in the doorway, having walked there.
    expect(shiran.position.z).toBeGreaterThan(99.9);
    expect(shiran.position.z).toBeLessThan(100.6);
    expect(door.rotation.y).toBeLessThan(-1.7); // fully open

    advanceTo('keys');
    // Kfir walks in through the doorway (leg swing, crossing z=100).
    let maxKfirSwing = 0;
    let crossedDoorway = false;
    for (let i = 0; i < 30 * 3 && ending.getPhase() === 'keys'; i++) {
      ending.update(1 / 30);
      maxKfirSwing = Math.max(maxKfirSwing, Math.abs(kfirRig.leftLeg.rotation.x));
      if (kfirRig.root.position.z > 100.2) crossedDoorway = true;
    }
    expect(maxKfirSwing).toBeGreaterThan(0.2);
    expect(crossedDoorway).toBe(true);

    advanceTo('sit');
    // Silent sit: no dialogue beat at all during the whole phase.
    for (let i = 0; i < 30 * 2 && ending.getPhase() === 'sit'; i++) {
      ending.update(1 / 30);
      expect(dialogue.isActive()).toBe(false);
    }
    // Natural seated pose: thighs level, knees bent, feet on the floor
    // in front of the sofa (front edge x=48.16), not through it.
    expect(kfirRig.leftLeg.rotation.x).toBeLessThan(-1);
    expect(kfirRig.leftKnee.rotation.x).toBeGreaterThan(0.9);
    expect(kfirRig.rightKnee.rotation.x).toBeGreaterThan(0.9);
    kfirRig.root.updateWorldMatrix(true, true);
    const boot = kfirRig.leftKnee.children[1];
    const bootPos = boot.getWorldPosition(new THREE.Vector3());
    expect(bootPos.y).toBeGreaterThan(-0.02);
    expect(bootPos.y).toBeLessThan(0.2);
    expect(bootPos.x).toBeGreaterThan(48.0);
    const shiranLeftKnee = world.root.getObjectByName('npc-shiran-left-knee')!;
    expect(shiranLeftKnee.rotation.x).toBeGreaterThan(0.9);

    // Warm living-room light swells for the couch beat.
    const warm = world.root.getObjectByName('home-living-room-light') as THREE.PointLight;
    expect(warm.intensity).toBeGreaterThan(1.6);

    step(0.35);
    expect(ending.getPhase()).toBe('ps5');
  });
});
