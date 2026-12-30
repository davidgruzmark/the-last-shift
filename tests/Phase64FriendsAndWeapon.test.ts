import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { bindContextAwareNpcDialogues } from '../src/config/worldInteractions';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  ARCHIVED_M02_MISSION,
  ARCHIVED_M03_MISSION,
  ARCHIVED_M04_MISSION,
  ARCHIVED_M05_MISSION,
  CAMPAIGN_MISSIONS,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { MissionPropsController } from '../src/missions/MissionPropsController';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PlayerAnimation } from '../src/player/PlayerAnimation';
import { PhoneManager } from '../src/ui/PhoneManager';
import { DynamicPropSystem } from '../src/vehicles/DynamicPropSystem';
import { HitscanSystem } from '../src/weapons/HitscanSystem';
import { WEAPON_CONFIG, WeaponController } from '../src/weapons/WeaponController';
import { WeaponModel } from '../src/weapons/WeaponModel';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

describe('Phase 6.4: Three Friends Cast & Modular Arcade Firearm System', () => {
  it('spawns David, Mor, and Lior on F1/F2 in casual clothes with non-overlapping clear spots and reactive M03/M05 dialogues', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const friends = ['friend-david', 'friend-mor', 'friend-lior'].map((id) =>
      handles.npcs.find((n) => n.id === id),
    );
    expect(friends.every((f) => f !== undefined)).toBe(true);

    const [david, mor, lior] = friends as NonNullable<(typeof friends)[number]>[];
    expect(david.floor).toBe(2);
    expect(mor.floor).toBe(2);
    expect(lior.floor).toBe(1);

    // Every friend stands clear of walls/displays (only their own collider excluded)
    for (const friend of [david, mor, lior]) {
      const pos = friend.getWorldPosition();
      expect(collision.isPositionClear(pos, 0.36, 1.75, friend.colliderIds)).toBe(true);
    }

    // Verify customized 3D appearance traits for David, Mor, and Lior
    const davidBeard = david.meshGroup.getObjectByName('NpcBeard');
    expect(davidBeard).toBeDefined();
    expect(david.meshGroup.getObjectByName('NpcBeardTint')).toBeDefined();
    expect(david.meshGroup.getObjectByName('NpcGlasses')).toBeDefined();
    expect(david.meshGroup.getObjectByName('NpcKippah')).toBeUndefined();
    expect(mor.meshGroup.getObjectByName('NpcKippah')).toBeDefined();
    expect(mor.meshGroup.getObjectByName('NpcBeard')).toBeDefined();
    expect(mor.meshGroup.getObjectByName('NpcBeardTint')).toBeDefined();
    expect(mor.meshGroup.getObjectByName('NpcGlasses')).toBeUndefined();
    expect(lior.meshGroup.getObjectByName('NpcHighFadeTop')).toBeDefined();
    expect(lior.meshGroup.getObjectByName('NpcHighFadeSides')).toBeDefined();
    expect(lior.meshGroup.getObjectByName('NpcBeard')).toBeDefined();
    expect(lior.meshGroup.getObjectByName('NpcKippah')).toBeUndefined();

    // Measure torso widths & full heights (ignoring highlightRing)
    const measureRig = (group: THREE.Group) => {
      group.updateMatrixWorld(true);
      const savedPos = group.position.clone();
      const savedRot = group.rotation.clone();
      group.position.set(0, 0, 0);
      group.rotation.set(0, 0, 0);
      const ring = group.children.find(
        (c) => c instanceof THREE.Mesh && c.geometry instanceof THREE.RingGeometry,
      );
      if (ring) ring.visible = false;
      group.updateMatrixWorld(true);
      const box = new THREE.Box3();
      group.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.visible) {
          box.expandByObject(obj);
        }
      });
      if (ring) ring.visible = true;
      group.position.copy(savedPos);
      group.rotation.copy(savedRot);
      group.updateMatrixWorld(true);
      return box;
    };
    const davidBox = measureRig(david.meshGroup);
    const morBox = measureRig(mor.meshGroup);
    const liorBox = measureRig(lior.meshGroup);
    expect(davidBox.min.y).toBeGreaterThanOrEqual(-0.02);
    expect(liorBox.min.y).toBeGreaterThanOrEqual(-0.02);
    expect(morBox.max.x - morBox.min.x).toBeGreaterThan(davidBox.max.x - davidBox.min.x);
    expect(morBox.max.x - morBox.min.x).toBeGreaterThan(liorBox.max.x - liorBox.min.x);
    expect(morBox.max.z - morBox.min.z).toBeGreaterThan(davidBox.max.z - davidBox.min.z);
    expect(liorBox.max.x - liorBox.min.x).toBeGreaterThan(davidBox.max.x - davidBox.min.x);
    expect(liorBox.max.y).toBeLessThan(davidBox.max.y);
    expect(liorBox.max.y).toBeLessThan(morBox.max.y);

    // Verify all security guards wear security uniforms with their own chest badge, collar, belt, buckle, holster
    expect(handles.staffGuards.length).toBeGreaterThanOrEqual(2);
    for (const guard of handles.staffGuards) {
      const badge = guard.meshGroup.getObjectByName('NpcSecurityBadge') as THREE.Mesh | undefined;
      expect(badge).toBeDefined();
      expect(badge!.material).toBe(world.palette.getBadgeMaterial(guard.getNpcName()));
      expect(guard.meshGroup.getObjectByName('NpcSecurityCollar')).toBeDefined();
      expect(guard.meshGroup.getObjectByName('NpcSecurityBelt')).toBeDefined();
      expect(guard.meshGroup.getObjectByName('NpcSecurityBuckle')).toBeDefined();
      expect(guard.meshGroup.getObjectByName('NpcSecurityHolster')).toBeDefined();
    }

    // Bind reactive mission dialogue and test progression awareness
    const phone = new PhoneManager(bus, true);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mm.registerNpcs(handles.npcs);
    bindContextAwareNpcDialogues(handles.npcs, mm);

    david.onInteract();
    expect(dialogue.getCurrentLine()?.text).toContain('TikTok');
    dialogue.close();

    // Verify David switches to Rolex Daytona remark when archived mission-03 is completed
    const completedM3 = new Set(['mission-03']);
    bindContextAwareNpcDialogues(handles.npcs, {
      hasCompletedMission: (id: string) => completedM3.has(id),
    } as unknown as MissionManager);
    david.onInteract();
    expect(dialogue.getCurrentLine()?.text).toContain('Rolex Daytona');
    dialogue.close();

    // Verify Mor switches to M05 reaction once mission-05 is completed
    const completedSet = new Set(['mission-03', 'mission-05']);
    bindContextAwareNpcDialogues(handles.npcs, {
      hasCompletedMission: (id: string) => completedSet.has(id),
    } as unknown as MissionManager);
    mor.onInteract();
    expect(dialogue.getCurrentLine()?.text).toContain('Jean Paul Gaultier');
    dialogue.close();
  });

  it('toggles pistol cleanly between holster and hand, fires 12-round Option A mag, auto-reloads on empty, and force-holsters safely', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const rig = createKfirModel(world.palette);
    const bus = new EventBus<GameEvents>();
    const wc = new WeaponController(bus);
    const wm = new WeaponModel(rig);

    expect(wc.isDrawn()).toBe(false);
    expect(rig.holsteredPistol.visible).toBe(true);
    expect(wm.heldGroup.visible).toBe(false);

    // Draw pistol
    wc.toggleDraw();
    wm.setDrawn(wc.isDrawn());
    expect(wc.getState()).toBe('drawing');
    expect(rig.holsteredPistol.visible).toBe(false);
    expect(wm.heldGroup.visible).toBe(true);

    // Wait draw completion -> ready
    wc.update(WEAPON_CONFIG.drawDurationSec + 0.05);
    expect(wc.getState()).toBe('ready');

    // Aiming shifts to 'aiming'
    wc.setAiming(true);
    expect(wc.isAiming()).toBe(true);

    // Fire 11 shots -> decrements to 1 left, cooldown enforces fire rate
    for (let i = 0; i < WEAPON_CONFIG.magSize - 1; i++) {
      expect(wc.tryFire()).toBe(true);
      expect(wc.tryFire()).toBe(false); // Cooldown blocks immediate rapid trigger
      wc.update(WEAPON_CONFIG.fireCooldownSec + 0.02);
    }
    expect(wc.getAmmo()).toBe(1);

    // 12th shot empties mag -> triggers auto-reload
    expect(wc.tryFire()).toBe(true);
    expect(wc.getAmmo()).toBe(0);
    expect(wc.isReloading()).toBe(true);

    // Finish reload -> refills to 12 cleanly
    wc.update(WEAPON_CONFIG.reloadDurationSec + 0.05);
    expect(wc.isReloading()).toBe(false);
    expect(wc.getAmmo()).toBe(WEAPON_CONFIG.magSize);

    // Force holster hides held gun & restores holster
    wc.forceHolster();
    wm.setDrawn(wc.isDrawn());
    expect(wc.isDrawn()).toBe(false);
    expect(rig.holsteredPistol.visible).toBe(true);
    expect(wm.heldGroup.visible).toBe(false);
  });

  it('holds the drawn pistol in a natural forward low-ready pose (never pointing at the floor) and supports laptop V-toggle aim without RMB', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const rig = createKfirModel(world.palette);
    const anim = new PlayerAnimation(rig);
    const bus = new EventBus<GameEvents>();
    const wc = new WeaponController(bus);
    const wm = new WeaponModel(rig);

    // Draw pistol and step through draw transition into low-ready ('ready')
    wc.toggleDraw();
    for (let i = 0; i < 25; i++) {
      const dt = 1 / 60;
      wc.update(dt);
      anim.update(dt, 'idle', 0, {
        drawn: wc.isDrawn(),
        state: wc.getState(),
        stateProgress: wc.getStateProgress(),
        aiming: wc.isAiming(),
        reloading: wc.isReloading(),
        recoil: wc.getRecoil(),
        pitch: 0.24,
      });
      wm.syncPose(wc.getState(), wc.getStateProgress(), wc.isAiming(), wc.getRecoil(), dt);
    }

    expect(wc.getState()).toBe('ready');
    expect(wc.isAiming()).toBe(false);
    // Two-handed inward grip (rightArm at -0.33 rotates +Z inward; leftArm at +0.33 rotates -Z inward)
    expect(rig.rightArm.rotation.z).toBeGreaterThan(0.1);
    expect(rig.leftArm.rotation.z).toBeLessThan(-0.2);

    // Verify world barrel direction in idle low-ready points forward (+Z > 0.90) with slight natural dip (Y > -0.26), NEVER at floor!
    const idleDir = wm.getBarrelWorldDirection();
    expect(idleDir.z).toBeGreaterThan(0.9);
    expect(idleDir.y).toBeGreaterThan(-0.26);
    expect(idleDir.y).toBeLessThan(0.1);

    // Verify sprinting forward lean does NOT tip the low-ready barrel into the floor either!
    for (let i = 0; i < 20; i++) {
      const dt = 1 / 60;
      anim.update(dt, 'sprint', 6.5, {
        drawn: wc.isDrawn(),
        state: wc.getState(),
        stateProgress: wc.getStateProgress(),
        aiming: false,
        reloading: false,
        recoil: 0,
        pitch: 0.24,
      });
      wm.syncPose(wc.getState(), wc.getStateProgress(), false, 0, dt);
    }
    const sprintDir = wm.getBarrelWorldDirection();
    expect(sprintDir.z).toBeGreaterThan(0.9);
    expect(sprintDir.y).toBeGreaterThan(-0.26);

    // Laptop keyboard Aim Toggle ('V' -> handleAimKeyToggle) enters and exits aiming WITHOUT RMB!
    expect(wc.getAimMode()).toBe('toggle');
    expect(wc.handleAimKeyToggle()).toBe(true);
    expect(wc.isAiming()).toBe(true);
    expect(wc.tryFire()).toBe(true); // Shoot while V-aimed without holding RMB
    expect(wc.getAmmo()).toBe(11);
    wc.update(0.25);
    expect(wc.isAiming()).toBe(true); // Still aimed in toggle mode after firing!

    // Pressing V again exits aim cleanly back to low-ready
    expect(wc.handleAimKeyToggle()).toBe(false);
    expect(wc.isAiming()).toBe(false);
    expect(wc.getState()).toBe('ready');

    // Configurable 'hold' mode also works cleanly alongside preserved RMB
    wc.setAimMode('hold');
    wc.setKeyAimHeld(true);
    expect(wc.isAiming()).toBe(true);
    wc.setKeyAimHeld(false);
    expect(wc.isAiming()).toBe(false);
    wc.setAiming(true); // RMB hold preserved
    expect(wc.isAiming()).toBe(true);
  });

  it('blocks hitscan shots cleanly at walls/racks, startles NPCs non-lethally, and knocks dynamic outdoor cones', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const hitscan = new HitscanSystem(collision);
    const dynamicProps = new DynamicPropSystem(collision);
    dynamicProps.populateParkingLotProps(world.palette);

    // 1. Shoot from behind a Warehouse rack (wh-rack-w2 at x=10.5, z=-28) toward Yossi -> MUST stop at rack!
    const rackTest = hitscan.fireShot(
      new THREE.Vector3(7.0, 1.3, -28.0),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(7.0, 1.3, -28.0),
      handles.npcs,
      dynamicProps,
    );
    expect(rackTest.hitType).toBe('world');
    expect(rackTest.hitPoint.x).toBeLessThan(11.0);

    // 2. Shoot with clear line of sight toward Lior at (16.8, 0, 19.6) -> triggers non-lethal startled reaction
    const lior = handles.npcs.find((n) => n.id === 'friend-lior')!;
    const liorPos = lior.getWorldPosition();
    const npcShot = hitscan.fireShot(
      new THREE.Vector3(liorPos.x, 1.25, liorPos.z + 3.0),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(liorPos.x, 1.25, liorPos.z + 2.6),
      handles.npcs,
      dynamicProps,
    );
    expect(npcShot.hitType).toBe('npc');
    expect(npcShot.npc?.id).toBe('friend-lior');
    expect(npcShot.npcBark).toContain('Kfir');

    // 3. Shoot an outdoor dynamic traffic cone (dyn-cone-2 at 11.8, 0, 42.5) -> pushes & tilts cone
    const cone = dynamicProps.getProp('dyn-cone-2')!;
    const startZ = cone.position.z;
    const propShot = hitscan.fireShot(
      new THREE.Vector3(11.8, 0.25, 38.0),
      new THREE.Vector3(0, 0, 1),
      new THREE.Vector3(11.8, 0.8, 38.5),
      handles.npcs,
      dynamicProps,
    );
    expect(propShot.hitType).toBe('prop');
    for (let i = 0; i < 30; i++) dynamicProps.update(1 / 60, []);
    expect(cone.position.z).toBeGreaterThan(startZ + 0.3);
  });

  it('integrates firearm agency, CCTV leads, Friends, and live discreet suspect tailing across M02-M05', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, handles.collectibles);
    mm.registerNpcs(handles.npcs);
    const props = new MissionPropsController(world.palette, interactions, mm, collision);
    mm.setDynamicMarkerResolver((obj) => props.getDynamicMarkerPosition(obj));
    mm.setDynamicTravelGetter((key) => props.getDynamicTravelDistance(key));
    mm.setDynamicStatusTextGetter((key) => props.getDynamicStatusText(key));
    bus.on('mission:scriptEvent', ({ eventId }) => props.handleScriptEvent(eventId));

    const hitscan = new HitscanSystem(collision);

    // 1. Standalone archived M02 -> shoot the runaway cart's brake latch from range!
    const m2Mm = new MissionManager([ARCHIVED_M02_MISSION], bus, dialogue, phone, handles.collectibles);
    const m2Props = new MissionPropsController(world.palette, interactions, m2Mm, collision);
    m2Mm.setDynamicMarkerResolver((obj) => m2Props.getDynamicMarkerPosition(obj));
    m2Mm.setDynamicTravelGetter((key) => m2Props.getDynamicTravelDistance(key));
    const scriptHandler = ({ eventId }: { eventId: string }) => m2Props.handleScriptEvent(eventId);
    bus.on('mission:scriptEvent', scriptHandler);
    m2Mm.startCampaign(0);
    expect(m2Mm.getActiveMission()?.id).toBe('mission-02');
    m2Mm.update(0.016, new THREE.Vector3(17.5, 0, -18.2));
    expect(m2Mm.getActiveObjective()?.id).toBe('m2-follow-cart');
    m2Props.update(0.2);

    const cartCenter = m2Props
      .getShootableTargets()
      .find((t) => t.id === 'm2-runaway-cart-latch')!
      .getWorldCenter();
    const m2Shot = hitscan.fireShot(
      new THREE.Vector3(cartCenter.x, 0.75, cartCenter.z + 6.0),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(cartCenter.x, 0.75, cartCenter.z + 5.6),
      handles.npcs,
      undefined,
      m2Props.getShootableTargets(),
    );
    expect(m2Shot.hitType).toBe('target');
    expect(m2Shot.targetId).toBe('m2-runaway-cart-latch');
    for (let i = 0; i < 40; i++) m2Props.update(0.05);
    expect(m2Mm.getActiveObjective()?.id).toBe('m2-investigate-cause');
    m2Mm.notifyInteract('m2-cart-clipboard');
    while (dialogue.isActive()) dialogue.advance();
    m2Mm.resetCampaign();
    m2Props.update(0.016);

    // 2. Archived M03 via F3 testing -> Check CAM 01 + Mor + David hint
    expect(mm.startTestMission(ARCHIVED_M03_MISSION)).toBe(true);
    expect(mm.getActiveMission()?.id).toBe('mission-03');
    mm.notifyCameraInspected(0); // CAM 01 Showroom & Restaurant feed!
    expect(mm.getActiveObjective()?.id).toBe('m3-gather-clues');
    expect(mm.getSnapshot().progressText).toBe('1/2');

    const mor = handles.npcs.find((n) => n.id === 'friend-mor')!;
    mor.onInteract();
    expect(dialogue.getCurrentLine()?.text).toContain('MALM');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m3-inspect-watch-box');

    const david = handles.npcs.find((n) => n.id === 'friend-david')!;
    david.onInteract();
    expect(dialogue.getCurrentLine()?.text).toContain('meatball counter');
    dialogue.close();

    mm.notifyInteract('m3-watch-box-clue');
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyInteract('m3-missing-watch');
    const danny = handles.npcs.find((n) => n.id === 'employee-danny')!;
    danny.onInteract();
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    mm.continueAfterCompletion();

    // 3. Standalone archived M04 -> Shoot North Wall red emergency fuse box from across aisle!
    const m4Mm = new MissionManager([ARCHIVED_M04_MISSION], bus, dialogue, phone, handles.collectibles);
    const m4Props = new MissionPropsController(world.palette, interactions, m4Mm, collision);
    m4Mm.setDynamicMarkerResolver((obj) => m4Props.getDynamicMarkerPosition(obj));
    m4Mm.setDynamicTravelGetter((key) => m4Props.getDynamicTravelDistance(key));
    bus.on('mission:scriptEvent', ({ eventId }) => m4Props.handleScriptEvent(eventId));
    m4Mm.startCampaign(0);
    expect(m4Mm.getActiveMission()?.id).toBe('mission-04');
    m4Mm.update(0.016, new THREE.Vector3(21.0, 0, -17.5));
    m4Props.update(0.2);
    const swPos = WORLD_ANCHORS.warehouse.m4EmergencySwitch.position;
    const m4Shot = hitscan.fireShot(
      new THREE.Vector3(swPos.x, 1.0, swPos.z + 9.0),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(swPos.x, 1.0, swPos.z + 8.5),
      handles.npcs,
      undefined,
      m4Props.getShootableTargets(),
    );
    expect(m4Shot.hitType).toBe('target');
    expect(m4Shot.targetId).toBe('m4-emergency-cutoff');
    expect(m4Mm.getActiveObjective()?.id).toBe('m4-confirm-stopped');
    for (let i = 0; i < 45; i++) m4Props.update(0.05);
    m4Mm.notifyInteract('m4-forklift-inspect');
    while (dialogue.isActive()) dialogue.advance();
    m4Mm.resetCampaign();
    m4Props.update(0.016);

    // 4. Archived M05 (F3 testing) -> Question Lior + Maya -> discreet live tail -> surrender!
    mm.resetCampaign();
    mm.startTestMission(ARCHIVED_M05_MISSION);
    expect(mm.getActiveMission()?.id).toBe('mission-05');
    phone.declineCall();
    mm.update(0.016, WORLD_ANCHORS.showroom.m5Reach.position.clone(), {
      committedFloor: 2,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.showroom.m5Reach.position.clone(),
      lastGroundedFloor: 2,
      supportingSurfaceId: 'f2-slab-west',
    });
    mm.notifyInteract('m5-empty-display');
    while (dialogue.isActive()) dialogue.advance();

    const lior = handles.npcs.find((n) => n.id === 'friend-lior')!;
    const maya = handles.npcs.find((n) => n.id === 'employee-maya')!;
    lior.onInteract();
    expect(dialogue.getCurrentLine()?.text).toContain('Jimmy Choo');
    while (dialogue.isActive()) dialogue.advance();
    maya.onInteract();
    while (dialogue.isActive()) dialogue.advance();

    expect(mm.getActiveObjective()?.id).toBe('m5-tail-suspect');
    const initialSuspectPos = mm.getCurrentMarkerPosition()!.clone();

    // Crowding < 2.35m freezes suspect & sets TOO CLOSE status
    props.update(0.2, new THREE.Vector3(initialSuspectPos.x, 0, initialSuspectPos.z - 1.0));
    mm.update(0.05, new THREE.Vector3(initialSuspectPos.x, 0, initialSuspectPos.z - 1.0));
    expect(mm.getCurrentMarkerPosition()!.distanceTo(initialSuspectPos)).toBeLessThan(0.01);
    expect(mm.getSnapshot().progressText).toContain('TOO CLOSE');

    // Backing off to 6m lets suspect sneak into Checkout Hall -> completes tail
    for (let i = 0; i < 120; i++) {
      const sp = mm.getCurrentMarkerPosition()!;
      const tailPos = new THREE.Vector3(sp.x, 0, sp.z - 6.0);
      props.update(0.05, tailPos);
      mm.update(0.05, tailPos);
      if (mm.getActiveObjective()?.id === 'm5-inspect-bag-clue') break;
    }
    expect(mm.getActiveObjective()?.id).toBe('m5-inspect-bag-clue');

    // Fire warning shot at cornered suspect -> surrenders & unlocks bottle recovery!
    const corneredCenter = props
      .getShootableTargets()
      .find((t) => t.id === 'm5-suspect-target')!
      .getWorldCenter();
    const m5Shot = hitscan.fireShot(
      new THREE.Vector3(corneredCenter.x - 4.0, 1.0, corneredCenter.z),
      new THREE.Vector3(1, 0, 0),
      new THREE.Vector3(corneredCenter.x - 3.6, 1.0, corneredCenter.z),
      handles.npcs,
      undefined,
      props.getShootableTargets(),
    );
    expect(m5Shot.hitType).toBe('target');
    expect(m5Shot.targetId).toBe('m5-suspect-target');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m5-recover-perfume');
  });
});
