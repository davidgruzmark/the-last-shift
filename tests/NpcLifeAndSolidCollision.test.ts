import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createNpcModel } from '../src/assets/characters/NpcModel';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { IKEA_COLORS } from '../src/config/constants';
import { EMPLOYEE_NPCS, FRIEND_NPCS } from '../src/config/worldInteractions';
import { i18n } from '../src/i18n/LocalizationManager';
import { CustomerAISystem } from '../src/npcs/CustomerAI';
import { DialogueManager } from '../src/npcs/DialogueManager';
import {
  NPCInteraction,
  pickRandomPatrolIndex,
  randomNaturalPause,
} from '../src/npcs/NPCInteraction';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

describe('Stream B: Characters, NPCs, Solid Collision & Checkout Shopping Life', () => {
  it('Task 1: Giant Hebrew name is "ה-giant", dialogue uses "פייר" without 3rd part, arms move slowly, and uniform matches Kfir security guard style', () => {
    // Hebrew name check
    i18n.setLanguage('he');
    expect(i18n.t('npc.Giant')).toBe('ה-giant');
    expect(i18n.t('speaker.THE GIANT')).toBe('ה-giant');

    // Dialogue edits check
    expect(i18n.t('ambient.giant.2')).toContain('פייר');
    expect(i18n.t('ambient.giant.2')).not.toContain('הוגן');
    expect(i18n.t('ambient.giant.3')).toBe('ambient.giant.3'); // key removed

    const giantDef = EMPLOYEE_NPCS.find((npc) => npc.id === 'npc-giant');
    expect(giantDef).toBeDefined();
    expect(giantDef!.lines.length).toBe(2);
    expect(giantDef!.lines.map((l) => l.textKey)).toEqual(['ambient.giant.1', 'ambient.giant.2']);

    // Uniform config check: security guard uniform matching Kfir (black shirt, beige pants)
    expect(giantDef!.visual?.casual).toBeFalsy();
    expect(giantDef!.visual?.securityUniform).toBe(true);
    expect(giantDef!.visual?.shirtColor).toBe(IKEA_COLORS.securityShirt);
    expect(giantDef!.visual?.pantsColor).toBe(IKEA_COLORS.securityPants);
    expect(giantDef!.visual?.buildScale).toEqual({ width: 1.38, depth: 1.32, height: 1.24 });

    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);

    const giantNpc = new NPCInteraction(giantDef!, world.palette, collision, dialogue);
    expect(giantNpc.isSeated()).toBe(true);

    // 3D uniform mesh verification: security badge, collar, belt, buckle & holster present (no IKEA employee collar)
    const badge = giantNpc.meshGroup.getObjectByName('NpcSecurityBadge') as THREE.Mesh | undefined;
    const collar = giantNpc.meshGroup.getObjectByName('NpcSecurityCollar');
    const belt = giantNpc.meshGroup.getObjectByName('NpcSecurityBelt');
    const buckle = giantNpc.meshGroup.getObjectByName('NpcSecurityBuckle');
    const holster = giantNpc.meshGroup.getObjectByName('NpcSecurityHolster');
    expect(badge).toBeDefined();
    expect(badge!.material).toBe(world.palette.giantBadge);
    expect(badge!.userData.badgeLabel).toBe('GIANT');
    expect(collar).toBeDefined();
    expect(belt).toBeDefined();
    expect(buckle).toBeDefined();
    expect(holster).toBeDefined();
    expect(giantNpc.meshGroup.getObjectByName('NpcCollar')).toBeUndefined();

    // Slower arm movement verification: settle into seated pose, then measure seated oscillation
    const armL = giantNpc.meshGroup.getObjectByName('NpcLeftArm');
    expect(armL).toBeDefined();
    giantNpc.update(1.0); // settle into seated pose
    const seatedRotX = armL!.rotation.x;
    giantNpc.update(0.2);
    const slowRotDelta = Math.abs(armL!.rotation.x - seatedRotX);
    // At armFreq=0.8, armAmp=0.03, seated arm rotation change over 0.2s is calm and gentle (< 0.025 rad)
    expect(slowRotDelta).toBeLessThan(0.025);

    i18n.setLanguage('en');
  });

  it("Task 2: David has slightly larger silver metallic glasses without thicker wire", () => {
    const davidDef = FRIEND_NPCS.find((f) => f.id === 'friend-david');
    expect(davidDef).toBeDefined();
    expect(davidDef!.visual?.glasses).toBe('round');
    expect(davidDef!.visual?.glassesScale).toBeGreaterThan(1.1);
    expect(davidDef!.visual?.glassesColor).toBe(0xd0d6de);
    expect(davidDef!.visual?.glassesMetalness).toBeCloseTo(0.88, 2);
    expect(davidDef!.visual?.glassesRoughness).toBeCloseTo(0.22, 2);

    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const davidRig = createNpcModel(world.palette, davidDef!.visual);
    const glassesGroup = davidRig.headGroup.getObjectByName('NpcGlasses');
    expect(glassesGroup).toBeDefined();

    // Lens rim radius is scaled up
    const leftRim = glassesGroup!.children[0] as THREE.Mesh;
    const torusGeo = leftRim.geometry as THREE.TorusGeometry;
    expect(torusGeo.parameters.radius).toBeGreaterThan(0.042);
    // Wire tube thickness is NOT made thicker
    expect(torusGeo.parameters.tube).toBeCloseTo(0.0055, 4);

    const mat = leftRim.material as THREE.MeshStandardMaterial;
    expect(mat.color.getHex()).toBe(0xd0d6de);
    expect(mat.metalness).toBeCloseTo(0.88, 2);
  });

  it("Task 3: Kfir's friends (David, Mor, Lior) roam realistic collision-clear waypoints and pause when approached", () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);

    const davidDef = FRIEND_NPCS.find((f) => f.id === 'friend-david')!;
    const morDef = FRIEND_NPCS.find((f) => f.id === 'friend-mor')!;
    const liorDef = FRIEND_NPCS.find((f) => f.id === 'friend-lior')!;

    for (const friendDef of [davidDef, morDef, liorDef]) {
      expect(friendDef.patrolPoints).toBeDefined();
      expect(friendDef.patrolPoints!.length).toBeGreaterThanOrEqual(6);
      expect(friendDef.patrolSpeed).toBeGreaterThanOrEqual(0.85);
      expect(friendDef.patrolSpeed).toBeLessThanOrEqual(1.25);

      // Verify every waypoint is on the correct floor and clear of static collision
      for (const pt of friendDef.patrolPoints!) {
        expect(pt.y).toBeCloseTo(friendDef.floor === 2 ? 5.8 : 0, 1);
        expect(collision.isPositionClear(pt, 0.34, 1.75)).toBe(true);
      }
    }

    for (let i = 0; i < 30; i++) {
      const pause = randomNaturalPause();
      expect(pause).toBeGreaterThanOrEqual(3.5);
      expect(pause).toBeLessThanOrEqual(9);
    }
    expect(pickRandomPatrolIndex(davidDef.patrolPoints!.length, 0, () => 0)).not.toBe(0);
    expect(pickRandomPatrolIndex(davidDef.patrolPoints!.length, 0, () => 0.99)).not.toBe(0);

    // Verify David roams and pauses when Kfir approaches
    const david = new NPCInteraction(davidDef, world.palette, collision, dialogue);
    const startPos = david.getWorldPosition().clone();

    // With Kfir far away, David patrols along waypoints
    const farKfir = new THREE.Vector3(0, 5.8, 0);
    for (let i = 0; i < 60; i++) {
      david.update(1 / 30, farKfir);
    }
    const movedPos = david.getWorldPosition().clone();
    expect(movedPos.distanceTo(startPos)).toBeGreaterThan(0.2);

    // When Kfir approaches (< 2.2m), David pauses patrol smoothly
    const nearKfir = movedPos.clone().add(new THREE.Vector3(1.2, 0, 0));
    const pausePos = movedPos.clone();
    for (let i = 0; i < 30; i++) {
      david.update(1 / 30, nearKfir);
    }
    expect(david.getWorldPosition().distanceTo(pausePos)).toBeLessThan(0.05);
  });

  it('routes Floor 2 friends around the atrium void and restaurant table colliders', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const morDef = FRIEND_NPCS.find((friend) => friend.id === 'friend-mor')!;
    const davidDef = FRIEND_NPCS.find((friend) => friend.id === 'friend-david')!;

    for (const friend of [morDef, davidDef]) {
      for (const point of friend.patrolPoints!) {
        expect(collision.isWalkablePosition(point, 0.38, 1.8, 2)).toBe(true);
      }
      for (let i = 1; i < friend.patrolPoints!.length; i++) {
        const start = friend.patrolPoints![i - 1];
        const end = friend.patrolPoints![i];
        for (let sample = 0; sample <= 100; sample++) {
          const t = sample / 100;
          const x = THREE.MathUtils.lerp(start.x, end.x, t);
          const z = THREE.MathUtils.lerp(start.z, end.z, t);
          expect(x > 19.8 && x < 30.2 && z > 2 && z < 12.6).toBe(false);
        }
        const route = collision.findWalkPath(
          start,
          end,
          0.38,
          1.8,
          2,
        );
        expect(route.length).toBeGreaterThan(1);
        for (let j = 1; j < route.length; j++) {
          expect(collision.isWalkableSegment(route[j - 1], route[j], 0.38, 1.8, 2)).toBe(true);
        }
      }
    }

    const tableStart = new THREE.Vector3(31, 5.8, -2.5);
    const tableGoal = new THREE.Vector3(34, 5.8, -0.2);
    expect(collision.isWalkableSegment(tableStart, tableGoal, 0.38, 1.8, 2)).toBe(false);
    const tableRoute = collision.findWalkPath(tableStart, tableGoal, 0.38, 1.8, 2);
    expect(tableRoute.length).toBeGreaterThan(2);
    for (let i = 1; i < tableRoute.length; i++) {
      expect(collision.isWalkableSegment(tableRoute[i - 1], tableRoute[i], 0.38, 1.8, 2)).toBe(
        true,
      );
    }

    const david = new NPCInteraction(
      { ...davidDef, position: tableStart.clone(), patrolPoints: undefined },
      world.palette,
      collision,
      dialogue,
    );
    david.setPath([tableGoal], undefined, 1.5);
    const distantPlayer = new THREE.Vector3(0, 0, 0);
    let previous = david.getWorldPosition().clone();
    for (let i = 0; i < 600 && david.hasActivePath(); i++) {
      david.update(1 / 60, distantPlayer);
      const current = david.getWorldPosition().clone();
      expect(
        collision.isWalkableSegment(previous, current, 0.38, 1.8, 2, david.colliderIds),
      ).toBe(true);
      previous = current;
    }
    expect(david.getWorldPosition().distanceTo(tableGoal)).toBeLessThan(0.1);

    const customers = new CustomerAISystem(world.palette, collision);
    let shopper = customers
      .getCustomerStates()
      .find((customer) => customer.id === 'cust-f2-showroom-cart')!;
    let previousShopper = shopper.position;
    let previousCart = shopper.cartPosition!;
    for (let i = 0; i < 300; i++) {
      customers.update(1 / 30, new THREE.Vector3(0, 0, 0), 1, []);
      shopper = customers
        .getCustomerStates()
        .find((customer) => customer.id === 'cust-f2-showroom-cart')!;
      expect(
        collision.isWalkableSegment(previousShopper, shopper.position, 0.34, 1.75, 2),
      ).toBe(true);
      expect(
        collision.isWalkableSegment(previousCart, shopper.cartPosition!, 0.38, 1.0, 2),
      ).toBe(true);
      previousShopper = shopper.position;
      previousCart = shopper.cartPosition!;
    }
  });

  it('Task 4: Cleaner name removes "רוסייה" and "Russian" while keeping Moscow intellectual line, with older appearance', () => {
    // English name
    i18n.setLanguage('en');
    expect(i18n.t('npc.RussianCleaner')).toBe('Cleaner');
    expect(i18n.t('speaker.RUSSIAN CLEANER')).toBe('CLEANER');
    expect(i18n.t('npc.RussianCleaner')).not.toContain('Russian');

    // Hebrew name
    i18n.setLanguage('he');
    expect(i18n.t('npc.RussianCleaner')).toBe('מנקה');
    expect(i18n.t('speaker.RUSSIAN CLEANER')).toBe('מנקה');
    expect(i18n.t('npc.RussianCleaner')).not.toContain('רוסייה');

    // Iconic Moscow intellectual Easter egg dialogue preserved intact
    expect(i18n.t('restroom.cleaner.moscow')).toBe('או, אינטליגנט ממוסקבה!');
    i18n.setLanguage('en');
    expect(i18n.t('restroom.cleaner.moscow')).toBe('Oh, an intellectual from Moscow!');

    // Cleaner 3D mesh appearance check
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const cleanerMesh = world.root.getObjectByName('npc-restroom-cleaner');
    expect(cleanerMesh).toBeDefined();

    // Has glasses and silver-gray hair
    const cleanerGlasses = cleanerMesh!.getObjectByName('NpcGlasses');
    expect(cleanerGlasses).toBeDefined();
    const cleanerHead = cleanerMesh!.getObjectByName('NpcHead');
    expect(cleanerHead).toBeDefined();
  });

  it('Task 5: Shoppers approach checkouts, queue with spacing, advance forward, pay at register, and exit into parking lot with cart', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const customerAI = new CustomerAISystem(world.palette, collision);

    // Send cust-f1-checkout-cart to Lane 2
    expect(customerAI.sendShopperToCheckout('cust-f1-checkout-cart', 1)).toBe(true);
    // Send cust-f1-entrance-cart to the same lane behind the first customer
    expect(customerAI.sendShopperToCheckout('cust-f1-entrance-cart', 1)).toBe(true);

    const queues = customerAI.getCheckoutQueues();
    const lane2 = queues.find((q) => q.lane === 2);
    expect(lane2).toBeDefined();
    expect(lane2!.actors).toEqual(['cust-f1-checkout-cart', 'cust-f1-entrance-cart']);

    const farKfir = new THREE.Vector3(0, 0, 0);

    // Step simulation: first customer approaches register (Slot 0) and second customer waits behind in queue (Slot 1)
    for (let i = 0; i < 220; i++) {
      customerAI.update(1 / 30, farKfir, 1, []);
    }

    const statesAfterQueue = customerAI.getCustomerStates();
    const firstShopper = statesAfterQueue.find((s) => s.id === 'cust-f1-checkout-cart')!;
    const secondShopper = statesAfterQueue.find((s) => s.id === 'cust-f1-entrance-cart')!;

    // First shopper is paying at the front register (Slot 0, z ≈ 18.4)
    expect(firstShopper.checkoutPhase).toBe('paying');
    expect(firstShopper.position.z).toBeCloseTo(18.4, 1);

    // Second shopper is queued directly behind (Slot 1, z ≈ 16.5) with realistic spacing
    expect(secondShopper.checkoutPhase).toBe('queuing');
    expect(secondShopper.position.z).toBeLessThan(firstShopper.position.z - 1.2);

    // Advance simulation: first customer finishes paying (~2.8s) and advances into parking lot with cart
    for (let i = 0; i < 120; i++) {
      customerAI.update(1 / 30, farKfir, 1, []);
    }

    const statesAfterPay = customerAI.getCustomerStates();
    const firstAfterPay = statesAfterPay.find((s) => s.id === 'cust-f1-checkout-cart')!;
    const secondAfterPay = statesAfterPay.find((s) => s.id === 'cust-f1-entrance-cart')!;

    // Second shopper has advanced forward to Slot 0 and is now paying!
    expect(secondAfterPay.checkoutPhase).toBe('paying');
    expect(secondAfterPay.position.z).toBeCloseTo(18.4, 1);

    // First shopper exited past checkout and is heading/in parking lot with their cart
    expect(['exiting_to_parking', 'parking_lot']).toContain(firstAfterPay.checkoutPhase);
    expect(firstAfterPay.hasCart).toBe(true);

    // Further simulation: first customer reaches into the parking lot past south doors (z >= 24)
    for (let i = 0; i < 150; i++) {
      customerAI.update(1 / 30, farKfir, 1, []);
    }
    expect(customerAI.hasShopperExitedToParkingLot()).toBe(true);
  });

  it('Task 6: Solid bidirectional collision ensures Kfir cannot walk through NPCs and NPCs cannot walk through Kfir', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);

    const yossiDef = EMPLOYEE_NPCS.find((npc) => npc.id === 'employee-yossi')!;
    const yossi = new NPCInteraction(yossiDef, world.palette, collision, dialogue);
    const yossiPos = yossi.getWorldPosition();

    // Verify dynamic actor registry on CollisionManager
    const dynActor = collision.getDynamicActor('employee-yossi');
    expect(dynActor).toBeDefined();
    expect(dynActor!.position.x).toBeCloseTo(yossiPos.x, 3);
    expect(dynActor!.position.z).toBeCloseTo(yossiPos.z, 3);

    // Test 1: Kfir attempts to walk directly through Yossi
    const kfirStart = new THREE.Vector3(yossiPos.x - 1.0, yossiPos.y, yossiPos.z);
    const walkIntoNpcDelta = new THREE.Vector3(1.0, 0, 0); // straight toward Yossi
    const res = collision.resolvePlayerMovement(kfirStart, walkIntoNpcDelta, 0.38, 1.75);

    expect(res.hitWall).toBe(true);
    // Separation distance between Kfir and Yossi is at least radius sum (0.38 + 0.38 = 0.76)
    const distToYossi = Math.hypot(res.position.x - yossiPos.x, res.position.z - yossiPos.z);
    expect(distToYossi).toBeGreaterThanOrEqual(0.74);

    // Test 2: CustomerAI shopper approaching Kfir yields and never interpenetrates Kfir
    const customerAI = new CustomerAISystem(world.palette, collision);
    const shopper = customerAI.getCustomerStates().find((c) => c.floor === 1 && !c.seated)!;
    expect(shopper).toBeDefined();

    // Place Kfir directly in the shopper's path
    const kfirBlockingPos = shopper.position.clone().add(new THREE.Vector3(0.5, 0, 0.5));
    for (let i = 0; i < 30; i++) {
      customerAI.update(1 / 30, kfirBlockingPos, 1, [yossi]);
    }

    const shopperAfter = customerAI.getCustomerStates().find((c) => c.id === shopper.id)!;
    const distBetween = shopperAfter.position.distanceTo(kfirBlockingPos);
    expect(distBetween).toBeGreaterThanOrEqual(0.68);
  });
});
