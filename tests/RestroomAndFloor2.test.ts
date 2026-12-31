import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { sfx } from '../src/audio/SoundEffects';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { CustomerAISystem } from '../src/npcs/CustomerAI';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { CollisionManager } from '../src/world/CollisionManager';
import {
  FART_SHOCK_TOTAL_SEC,
  RESTROOM_BOUNDS,
  RESTROOM_CLEANER_POS,
  RESTROOM_FLOOR_Y,
  RESTROOM_SINK_MIRROR_POS,
  setupRestroomInteractions,
} from '../src/world/RestroomBuilder';
import { FLOOR2_Y, buildShowroomFloor2 } from '../src/world/ShowroomFloor2Builder';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';
import { EMPLOYEE_NPCS } from '../src/config/worldInteractions';

describe('Floor 2 Showroom Upgrades, Restaurant, Restrooms & Russian Cleaner Easter Egg', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('builds Floor 2 Restrooms, WC sign, stalls, sinks/mirror, Russian cleaner, and relocated furniture left of Restaurant', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const floor2 = world.root.getObjectByName('ShowroomFloor2');
    expect(floor2).toBeDefined();

    // Restrooms root & architecture
    const restrooms = floor2?.getObjectByName('Floor2Restrooms');
    expect(restrooms).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-floor-tiles')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-wc-sign')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-usable-stall-door')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-toilet-1')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-toilet-2')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-toilet-3')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-mirror-sink')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-mirror-glass')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-hand-dryer')).toBeDefined();
    expect(restrooms?.getObjectByName('npc-restroom-cleaner')).toBeDefined();
    expect(restrooms?.getObjectByName('restroom-mop-bucket')).toBeDefined();
    const closedDoor = restrooms?.getObjectByName('restroom-usable-stall-door') as THREE.Group;
    expect(closedDoor.rotation.y).toBe(0);

    // Usable stall interior and restroom entrance are physically walkable by Kfir
    const entrancePos = new THREE.Vector3(
      RESTROOM_BOUNDS.minX,
      FLOOR2_Y,
      (RESTROOM_BOUNDS.entranceMinZ + RESTROOM_BOUNDS.entranceMaxZ) / 2,
    );
    expect(collision.isPositionClear(entrancePos, 0.34, 1.75)).toBe(true);

    const usableStallCenter = new THREE.Vector3(42.6, FLOOR2_Y, 17.15);
    expect(collision.isPositionClear(usableStallCenter, 0.34, 1.75)).toBe(true);

    // Relocated displaced furniture sits cleanly left of the Restaurant on f2-slab-north: x [20.5..29.5], z [-13.2..-4.5]
    for (const id of ['f2-sr-kitchen-2', 'f2-sr-dining-table', 'f2-sr-kitchen-kallax']) {
      const obj = floor2?.getObjectByName(id);
      expect(obj).toBeDefined();
      expect(obj!.position.x).toBeGreaterThanOrEqual(20.5);
      expect(obj!.position.x).toBeLessThanOrEqual(29.5);
      expect(obj!.position.z).toBeGreaterThanOrEqual(-13.2);
      expect(obj!.position.z).toBeLessThanOrEqual(-4.5);
    }

    // Escalator/stair top landings (z = 0..2.0) stay wide open
    for (const landing of [
      WORLD_ANCHORS.vertical.escalatorUpTop.position,
      WORLD_ANCHORS.vertical.escalatorDownTop.position,
      WORLD_ANCHORS.vertical.stairsTop.position,
    ]) {
      expect(collision.isPositionClear(landing, 0.36, 1.75)).toBe(true);
    }
  });

  it('starts with a closed middle stall door matching the other closed doors', () => {
    const world = new WorldManager(new AssetManager(), new CollisionManager(), []);
    const restrooms = world.root.getObjectByName('Floor2Restrooms')!;
    const doorIds = [
      'f2-restroom-stall-door-1',
      'restroom-usable-stall-door',
      'f2-restroom-stall-door-3',
    ];
    const doors = doorIds.map((id) => restrooms.getObjectByName(id) as THREE.Group);
    const panels = doors.map((door) => door.getObjectByName(`${door.name}-panel`) as THREE.Mesh);
    const latches = doors.map((door) => door.getObjectByName(`${door.name}-latch`) as THREE.Mesh);

    expect(doors[1].rotation.y).toBe(0);
    for (const panel of panels) {
      expect(Array.from(panel.geometry.attributes.position.array)).toEqual(
        Array.from(panels[0].geometry.attributes.position.array),
      );
      expect(panel.material).toBe(panels[0].material);
      expect(panel.position.toArray()).toEqual(panels[0].position.toArray());
    }
    for (const latch of latches) {
      expect(Array.from(latch.geometry.attributes.position.array)).toEqual(
        Array.from(latches[0].geometry.attributes.position.array),
      );
      expect(latch.material).toBe(latches[0].material);
      expect(latch.position.toArray()).toEqual(latches[0].position.toArray());
    }
    expect(doors[1].position.y).toBe(doors[0].position.y);
    expect(doors[1].position.x).toBe(doors[0].position.x);
  });

  it('includes Restaurant saleswoman Noa, American soft-serve ice cream machine, schnitzel & fries, and fuller Floor 2 displays without blocking critical anchors', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const floor2 = world.root.getObjectByName('ShowroomFloor2')!;

    // Restaurant saleswoman Noa is an interactive pinned NPC behind the
    // counter (no static cashier rig duplicating her in the builder).
    expect(floor2.getObjectByName('f2-rest-cashier')).toBeUndefined();
    const noa = EMPLOYEE_NPCS.find((n) => n.id === 'employee-noa')!;
    expect(noa.position.z).toBeLessThan(-12.7); // Behind counter, facing south
    expect(noa.pinned).toBe(true);

    expect(floor2.getObjectByName('f2-rest-ice-cream-machine')).toBeDefined();
    expect(floor2.getObjectByName('f2-food-schnitzel-fries')).toBeDefined();
    expect(floor2.getObjectByName('f2-food-meatballs')).toBeDefined();
    expect(floor2.getObjectByName('f2-food-cinnamon-buns')).toBeDefined();
    expect(floor2.getObjectByName('f2-food-salmon-salad')).toBeDefined();
    expect(floor2.getObjectByName('f2-food-drink-dispenser')).toBeDefined();
    expect(floor2.getObjectByName('f2-table-schnitzel-fries')).toBeDefined();

    // Fuller Showroom furniture & lived-in props
    expect(floor2.getObjectByName('f2-sr-living-billy')).toBeDefined();
    expect(floor2.getObjectByName('f2-sr-living-hemnes')).toBeDefined();
    expect(floor2.getObjectByName('f2-office-billy-2')).toBeDefined();
    expect(floor2.getObjectByName('f2-sr-bed-wardrobe-2')).toBeDefined();
    expect(floor2.getObjectByName('f2-sr-bed-kallax')).toBeDefined();
    expect(floor2.getObjectByName('f2-sr-kitchen-pantry')).toBeDefined();
    expect(floor2.getObjectByName('f2-prop-vase')).toBeDefined();
    expect(floor2.getObjectByName('f2-prop-books')).toBeDefined();
    expect(floor2.getObjectByName('f2-prop-mug')).toBeDefined();
    expect(floor2.getObjectByName('f2-prop-frame')).toBeDefined();
    expect(floor2.getObjectByName('f2-prop-basket')).toBeDefined();

    // Critical Floor 2 mission anchors, F2 jammer, steakStation, and Emergency Stairwell passage stay clear
    const criticalPoints = [
      WORLD_ANCHORS.showroom.maya.position,
      WORLD_ANCHORS.friends.mor.position,
      WORLD_ANCHORS.showroom.malmWatchBox.position,
      WORLD_ANCHORS.showroom.m5Reach.position,
      WORLD_ANCHORS.showroom.m5EmptyDisplay.position,
      WORLD_ANCHORS.restaurant.steakStation.position,
      new THREE.Vector3(33.6, FLOOR2_Y, 2.2), // F2_JAMMER_POS
      new THREE.Vector3(44.0, FLOOR2_Y, 22.8), // East Emergency Stairwell doorway passage
      new THREE.Vector3(38.0, FLOOR2_Y, 22.4), // Corridor south of restrooms toward emergency stairs
    ];
    for (const pt of criticalPoints) {
      expect(collision.isPositionClear(pt, 0.34, 1.75)).toBe(true);
    }
  });

  it('triggers the Russian cleaner Moscow intellectual Easter egg after entering & exiting the stall and using the sink/mirror', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);

    // Build Floor 2 geometry so real restroom colliders are active
    const world = new WorldManager(assets, collision, []);
    expect(world.root.getObjectByName('Floor2Restrooms')).toBeDefined();

    const usableDoor = world.root.getObjectByName('restroom-usable-stall-door') as THREE.Group;
    const easterEgg = setupRestroomInteractions(
      interactions,
      dialogue,
      bus,
      collision,
      usableDoor,
    );
    let stallExitedEvents = 0;
    bus.on('restroom:stallExited', () => stallExitedEvents++);
    let fartHeardEvents = 0;
    bus.on('restroom:fartHeard', () => fartHeardEvents++);
    const f2FloorState = {
      committedFloor: 2 as const,
      onTransition: false,
      transitionId: null,
      lastGroundedPos: new THREE.Vector3(38.4, FLOOR2_Y, 15.5),
      lastGroundedFloor: 2 as const,
      supportingSurfaceId: 'f2-slab-east-s',
    };

    // 1. Before entering stall: interacting with sink/mirror plays Kfir's casual freshen-up line
    const inFrontOfSink = new THREE.Vector3(RESTROOM_SINK_MIRROR_POS.x, FLOOR2_Y, 15.5);
    easterEgg.update(inFrontOfSink, 2);
    expect(easterEgg.isInStall()).toBe(false);
    expect(easterEgg.hasExitedStall()).toBe(false);

    interactions.update(0.016, inFrontOfSink, Math.PI, true, undefined, f2FloorState);
    expect(interactions.getActiveTarget()?.id).toBe('restroom-sink-mirror');
    expect(interactions.getActiveTarget()?.getPromptText()).toBe('Wash hands / Look in mirror');

    expect(interactions.interact()).toBe(true);
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.text).toBe('Quick freshen up, still looking sharp.');
    dialogue.close();

    // 2. Kfir enters through the closed door and waits inside while the door stays shut.
    const playerPosition = new THREE.Vector3(40.75, FLOOR2_Y, 17.15);
    easterEgg.update(playerPosition, 2);
    easterEgg.stallDoorInteractable?.onInteract();
    expect(easterEgg.getStallState()).toBe('entering');
    expect(easterEgg.isDoorClosed()).toBe(true);
    easterEgg.update(playerPosition, 2, 0.55);
    expect(usableDoor.rotation.y).toBe(0);
    easterEgg.update(playerPosition, 2, 0.2);
    expect(usableDoor.rotation.y).toBeGreaterThan(0);
    expect(playerPosition.x).toBeCloseTo(40.75, 2);
    easterEgg.update(playerPosition, 2, 0.2);
    easterEgg.update(playerPosition, 2, 0.275);
    expect(easterEgg.isPlayerMoving()).toBe(true);
    expect(playerPosition.x).toBeGreaterThan(40.75);
    expect(playerPosition.x).toBeLessThan(42.35);
    for (let i = 0; i < 50 && easterEgg.getStallState() === 'entering'; i++) {
      easterEgg.update(playerPosition, 2, 0.05);
    }
    expect(easterEgg.getStallState()).toBe('occupied');
    expect(easterEgg.isInStall()).toBe(true);
    expect(easterEgg.hasExitedStall()).toBe(false);
    expect(easterEgg.isDoorClosed()).toBe(true);
    expect(easterEgg.isStallCameraActive()).toBe(true);
    expect(Math.abs(usableDoor.rotation.y)).toBeLessThan(0.013);
    expect(playerPosition.x).toBeCloseTo(42.35, 2);
    const rattlePosition = usableDoor.position.x;
    const rattleYaw = usableDoor.rotation.y;
    easterEgg.update(playerPosition, 2, 0.05);
    expect(Math.abs(usableDoor.position.x - rattlePosition) + Math.abs(usableDoor.rotation.y - rattleYaw))
      .toBeGreaterThan(0);
    expect(easterEgg.stallDoorInteractable?.getPromptText()).toBe('[E] Exit stall');

    // 2b. Post-fart shock cutaway: the store hears it once, exit is held
    // while the camera zooms out to the customers and back to the stall.
    expect(easterEgg.isFartShockActive()).toBe(true);
    const stallPose = easterEgg.getStallCameraPose();
    bus.emit('input:interact', {});
    expect(easterEgg.getStallState()).toBe('occupied');
    let widestX = stallPose.position.x;
    let maxZ = stallPose.position.z;
    let maxY = stallPose.position.y;
    for (let i = 0; i < 200 && easterEgg.isFartShockActive(); i++) {
      easterEgg.update(playerPosition, 2, 0.05);
      const pose = easterEgg.getStallCameraPose().position;
      widestX = Math.min(widestX, pose.x);
      maxZ = Math.max(maxZ, pose.z);
      maxY = Math.max(maxY, pose.y);
    }
    expect(fartHeardEvents).toBe(1);
    expect(widestX).toBeLessThan(33); // pulled out west of the restroom entrance
    // Framing stays inside the store: pulling further south/higher showed
    // blue escalator/signage and void beyond the walls (player report).
    expect(maxZ).toBeLessThanOrEqual(23.5);
    expect(maxY).toBeLessThanOrEqual(RESTROOM_FLOOR_Y + 3.1);
    expect(easterEgg.isFartShockActive()).toBe(false);
    expect(easterEgg.getStallCameraPose().position.x).toBeCloseTo(stallPose.position.x, 2);
    expect(FART_SHOCK_TOTAL_SEC).toBeGreaterThan(4);
    expect(FART_SHOCK_TOTAL_SEC).toBeLessThan(7);

    // 3. The input:interact (E) EventBus flow starts a smooth exit even if distance
    // or normal interaction gating would not expose the stall target.
    bus.emit('input:interact', {});
    expect(easterEgg.getStallState()).toBe('exiting');
    expect(easterEgg.isDoorClosed()).toBe(false);
    let cameraReturned = false;
    for (let i = 0; i < 50 && easterEgg.getStallState() !== 'closed'; i++) {
      easterEgg.update(playerPosition, 2, 0.05);
      cameraReturned ||= easterEgg.isStallCameraReturning();
    }
    expect(cameraReturned).toBe(true);
    expect(easterEgg.getStallState()).toBe('closed');
    expect(easterEgg.isInStall()).toBe(false);
    expect(easterEgg.hasExitedStall()).toBe(true);
    expect(easterEgg.isDoorClosed()).toBe(true);
    expect(usableDoor.rotation.y).toBe(0);
    expect(stallExitedEvents).toBe(1);

    // The exit automatically walks Kfir to the sink, washes for two seconds,
    // then starts the mirror exchange without another interaction.
    for (let i = 0; i < 100 && !dialogue.isActive(); i++) {
      easterEgg.update(playerPosition, 2, 0.05);
    }
    expect(easterEgg.isPostExitSequenceActive()).toBe(true);
    expect(playerPosition.x).toBeCloseTo(38.4, 2);
    expect(playerPosition.z).toBeCloseTo(15.15, 2);
    expect(dialogue.getCurrentLine()?.text).toBe('Quick freshen up, still looking sharp.');
    dialogue.advance();
    expect(dialogue.getCurrentLine()?.speaker).toBe('CLEANER');
    expect(dialogue.getCurrentLine()?.text).toBe('Oh! An intellectual from Moscow!');

    // Live switch to Hebrew updates the line to exact Hebrew text
    i18n.setLanguage('he');
    expect(dialogue.getCurrentLine()?.speaker).toBe('מנקה');
    expect(dialogue.getCurrentLine()?.text).toBe('או! אינטליגנט ממוסקבה!');
    dialogue.advance();

    // 4. Flag resets after triggering; using the sink again without re-entering stall gives casual line
    expect(easterEgg.hasExitedStall()).toBe(false);
    interactions.update(0.25, inFrontOfSink, Math.PI, true, undefined, f2FloorState);
    expect(interactions.getActiveTarget()?.getPromptText()).toBe('שטוף ידיים / הבט במראה');
    expect(interactions.interact()).toBe(true);
    expect(dialogue.getCurrentLine()?.text).toBe('התרעננות קצרה, עדיין נראה חד.');
    dialogue.close();

    // 5. Re-entering & exiting the stall re-arms the Easter egg
    playerPosition.set(40.75, FLOOR2_Y, 17.15);
    easterEgg.update(playerPosition, 2);
    easterEgg.stallDoorInteractable?.onInteract();
    for (let i = 0; i < 50 && easterEgg.getStallState() === 'entering'; i++) {
      easterEgg.update(playerPosition, 2, 0.05);
    }
    for (let i = 0; i < 200 && easterEgg.isFartShockActive(); i++) {
      easterEgg.update(playerPosition, 2, 0.05);
    }
    easterEgg.stallDoorInteractable?.onInteract();
    for (let i = 0; i < 50 && easterEgg.getStallState() !== 'closed'; i++) {
      easterEgg.update(playerPosition, 2, 0.05);
    }
    expect(easterEgg.hasExitedStall()).toBe(true);

    // 6. Russian Cleaner is also directly talkable with E
    const nearCleaner = new THREE.Vector3(RESTROOM_CLEANER_POS.x + 0.6, FLOOR2_Y, RESTROOM_CLEANER_POS.z - 1.2);
    const yawToCleaner = Math.atan2(
      RESTROOM_CLEANER_POS.x - nearCleaner.x,
      RESTROOM_CLEANER_POS.z - nearCleaner.z,
    );
    interactions.update(0.25, nearCleaner, yawToCleaner, true, undefined, f2FloorState);
    expect(interactions.getActiveTarget()?.id).toBe('npc-restroom-cleaner');
    expect(interactions.interact()).toBe(true);
    expect(dialogue.getCurrentLine()?.speaker).toBe('מנקה');
    expect(dialogue.getCurrentLine()?.text).toContain('שטפתי');
    dialogue.close();

    easterEgg.dispose();
  });

  it('builds standalone buildShowroomFloor2 cleanly with Restrooms attached', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const standalone = buildShowroomFloor2(world.palette, new CollisionManager());
    expect(standalone.getObjectByName('Floor2Restrooms')).toBeDefined();
    expect(standalone.getObjectByName('f2-rest-cashier')).toBeUndefined(); // Noa is an NPC, not a static rig
    expect(standalone.getObjectByName('f2-rest-ice-cream-machine')).toBeDefined();
  });

  it('freezes customers in shock at the fart, stages extras in frame, then resumes routines', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const customers = new CustomerAISystem(world.palette, collision);
    const playerPos = new THREE.Vector3(42.35, FLOOR2_Y, 17.15);

    expect(customers.getFartShockExtraCount()).toBe(0);
    customers.triggerFartShock(3);
    expect(customers.isFartShockActive()).toBe(true);
    expect(customers.getFartShockExtraCount()).toBe(4);

    // Roaming customers hold position while shocked.
    const before = customers.getCustomerStates().map((s) => s.position.clone());
    for (let i = 0; i < 40; i++) customers.update(0.05, playerPos, 2, []);
    const during = customers.getCustomerStates();
    during.forEach((s, i) => {
      if (s.escalatorPhase === 'none') {
        expect(s.position.distanceTo(before[i])).toBeLessThan(0.01);
      }
    });
    expect(customers.isFartShockActive()).toBe(true);

    // After the shock the extras vanish and routines move again.
    for (let i = 0; i < 40 && customers.isFartShockActive(); i++) {
      customers.update(0.05, playerPos, 2, []);
    }
    expect(customers.isFartShockActive()).toBe(false);
    expect(customers.getFartShockExtraCount()).toBe(0);
    const frozenAt = customers.getCustomerStates().map((s) => s.position.clone());
    for (let i = 0; i < 120; i++) customers.update(0.05, playerPos, 2, []);
    const moved = customers
      .getCustomerStates()
      .some((s, i) => s.position.distanceTo(frozenAt[i]) > 0.2);
    expect(moved).toBe(true);
  });

  it('ships quick-reverb-fart.mp3 (>30KB) and plays safely in Node without throwing', () => {
    const mp3Path = path.resolve('public/audio/quick-reverb-fart.mp3');
    expect(fs.existsSync(mp3Path)).toBe(true);
    expect(fs.readFileSync(mp3Path).length).toBeGreaterThan(30_000);
    expect(() => sfx.playQuickReverbFart()).not.toThrow();
  });
});
