import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { DoorInteraction } from '../src/interaction/DoorInteraction';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { CustomerAISystem } from '../src/npcs/CustomerAI';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { CollisionManager } from '../src/world/CollisionManager';
import {
  BOULEVARD_CENTERLINE_Z,
  BOULEVARD_EASTBOUND_Z,
  BOULEVARD_FADE_MARGIN,
  BOULEVARD_MAX_X,
  BOULEVARD_MIN_X,
  BOULEVARD_WESTBOUND_Z,
  RoadTrafficSystem,
} from '../src/world/RoadTrafficSystem';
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

describe('World simulation fixes: checkout queues, NPC sliding doors, and two-way road traffic', () => {
  it('places checkout queues on the customer side parallel to the counter and faces paying shoppers toward the cashier', () => {
    // Seeded: with live Math.random, ambient shoppers sometimes blocked the
    // lane long enough that the payer never reached 'paying' in the window.
    const randSpy = vi.spyOn(Math, 'random').mockImplementation(createSeededRandom(42));
    try {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const customerAI = new CustomerAISystem(world.palette, collision);

    const checkoutHall = world.root.getObjectByName('CheckoutHall')!;
    expect(checkoutHall).toBeDefined();

    const laneConfigs = customerAI.getCheckoutLaneConfigs();
    expect(laneConfigs.length).toBeGreaterThanOrEqual(2);

    for (const lane of laneConfigs) {
      // Customer aisle must be strictly on the -X (customer) side of the counter, NEVER behind the +X cashier
      expect(lane.laneX).toBeLessThan(lane.counterX - 0.5);
      expect(lane.cashierX).toBeGreaterThan(lane.counterX + 0.5);

      // Every slot in the queue lies along the same customer aisle X (parallel to the checkout lane)
      for (const [sx] of lane.slots) {
        expect(sx).toBeCloseTo(lane.laneX, 4);
      }
      // Slots line up behind Slot 0 along -Z with clean spacing
      expect(lane.slots[0][1]).toBeCloseTo(lane.cashierZ, 1);
      expect(lane.slots[1][1]).toBeLessThan(lane.slots[0][1] - 1.2);
      expect(lane.slots[2][1]).toBeLessThan(lane.slots[1][1] - 1.2);

      // Paying customer faces +X (+PI/2) directly toward the cashier (who faces -X = -PI/2)
      expect(lane.payFacingYaw).toBeCloseTo(Math.PI / 2, 4);
    }

    // Verify live simulation: paying customer stands on customer side facing cashier; queued customer stands directly behind
    expect(customerAI.sendShopperToCheckout('cust-f1-checkout-cart', 1)).toBe(true);
    expect(customerAI.sendShopperToCheckout('cust-f1-entrance-cart', 1)).toBe(true);

    const lane2 = laneConfigs[1];
    const farPlayer = new THREE.Vector3(0, 0, 0);
    // Simulate up to ~80s; snapshot the moment payer + queue are in place
    // (the payer finishes and leaves a few seconds later, so asserting on
    // end-of-window state would be racy).
    let snapshot: ReturnType<typeof customerAI.getCustomerStates> | null = null;
    for (let i = 0; i < 2400; i++) {
      customerAI.update(1 / 30, farPlayer, 1, []);
      const cur = customerAI.getCustomerStates();
      const p = cur.find((s) => s.id === 'cust-f1-checkout-cart')!;
      const q = cur.find((s) => s.id === 'cust-f1-entrance-cart')!;
      if (
        p.checkoutPhase === 'paying' &&
        q.checkoutPhase === 'queuing' &&
        Math.abs(q.position.x - lane2.laneX) < 0.05 &&
        q.position.z < p.position.z - 1.2
      ) {
        snapshot = cur;
        break;
      }
    }

    expect(snapshot, 'payer + queued shopper never settled into lane 2').not.toBeNull();
    const payer = snapshot!.find((s) => s.id === 'cust-f1-checkout-cart')!;
    const queued = snapshot!.find((s) => s.id === 'cust-f1-entrance-cart')!;

    expect(payer.checkoutPhase).toBe('paying');
    expect(payer.position.x).toBeCloseTo(lane2.laneX, 2);
    expect(payer.position.x).toBeLessThan(lane2.counterX - 0.5);
    expect(payer.facingYaw).toBeCloseTo(Math.PI / 2, 2);

    expect(queued.checkoutPhase).toBe('queuing');
    expect(queued.position.x).toBeCloseTo(payer.position.x, 2);
    expect(queued.position.z).toBeLessThan(payer.position.z - 1.2);
    } finally {
      randSpy.mockRestore();
    }
  });

  it('opens automatic sliding glass doors for approaching NPCs/shoppers even when the player is far away', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const autoDoor = handles.doors.find((d) => d.id === 'main-entrance-sliding')!;
    expect(autoDoor).toBeDefined();

    // Player far away in Control Room
    const farPlayer = new THREE.Vector3(0, 0, 0);
    autoDoor.update(0.1, farPlayer);
    expect(autoDoor.getIsOpen()).toBe(false);

    // Register an approaching NPC near the sliding glass door at (21, 0, 22.0)
    collision.setDynamicActor('npc-exiting-shopper', 21, 0, 22.0, 0.34, 1.75, 1);
    for (let i = 0; i < 45; i++) {
      autoDoor.update(1 / 30, farPlayer);
    }
    expect(autoDoor.getIsOpen()).toBe(true);

    // Door passage at (21, 0, 23.82) is physically clear for the NPC to walk through
    const pass = collision.resolvePlayerMovement(
      new THREE.Vector3(21, 0, 23.0),
      new THREE.Vector3(0, 0, 2.0),
      0.34,
      1.75,
      'npc-exiting-shopper',
    );
    expect(pass.position.z).toBeGreaterThan(24.5);

    // Once NPC walks far away into parking lot, the door closes again
    collision.setDynamicActor('npc-exiting-shopper', 21, 0, 34.0, 0.34, 1.75, 1);
    for (let i = 0; i < 60; i++) {
      autoDoor.update(1 / 30, farPlayer);
    }
    expect(autoDoor.getIsOpen()).toBe(false);
  });

  it('lets exiting checkout shoppers with carts pass cleanly through live sliding doors and desynchronizes shopper timings', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);
    const customerAI = new CustomerAISystem(world.palette, collision);

    // Verify shoppers are desynchronized (distinct speeds and staggered initial browsing pauses)
    const initialStates = customerAI.getCustomerStates();
    const uniqueSpeeds = new Set(initialStates.map((s) => Number(s.speed.toFixed(4))));
    expect(uniqueSpeeds.size).toBeGreaterThanOrEqual(8);
    const pausedInitially = initialStates.filter((s) => !s.seated && s.pauseTimer > 0);
    const movingInitially = initialStates.filter((s) => !s.seated && s.pauseTimer === 0);
    expect(pausedInitially.length).toBeGreaterThan(0);
    expect(movingInitially.length).toBeGreaterThan(0);

    // Send a cart shopper to checkout and tick BOTH customerAI and the live sliding exit doors while player is far away
    expect(customerAI.sendShopperToCheckout('cust-f1-checkout-cart', 1)).toBe(true);
    const farPlayer = new THREE.Vector3(0, 0, 0);
    let doorOpenedForShopper = false;
    const autoDoor = handles.doors.find((d) => d.id === 'main-entrance-sliding') as DoorInteraction;

    for (let i = 0; i < 600; i++) {
      customerAI.update(1 / 30, farPlayer, 1, handles.npcs);
      autoDoor.update(1 / 30, farPlayer);
      if (autoDoor.getIsOpen()) {
        doorOpenedForShopper = true;
      }
      if (customerAI.hasShopperExitedToParkingLot()) {
        break;
      }
    }

    expect(doorOpenedForShopper).toBe(true);
    expect(customerAI.hasShopperExitedToParkingLot()).toBe(true);
  });

  it('drives road cars in both directions on proper sides of the yellow centerline and fades only near far horizons', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const traffic = new RoadTrafficSystem(world.palette, collision);

    const initial = traffic.getCarStates();
    const eastbound = initial.find((c) => c.lane === 'boulevard_eastbound');
    const westbound = initial.find((c) => c.lane === 'boulevard_westbound');
    expect(eastbound).toBeDefined();
    expect(westbound).toBeDefined();

    // Eastbound drives south of yellow centerline (z = 69.5 > 67.0) facing +X (+PI/2)
    expect(eastbound!.position.z).toBeCloseTo(BOULEVARD_EASTBOUND_Z, 2);
    expect(eastbound!.position.z).toBeGreaterThan(BOULEVARD_CENTERLINE_Z);
    expect(eastbound!.yaw).toBeCloseTo(Math.PI / 2, 2);

    // Westbound drives north of yellow centerline (z = 64.5 < 67.0) facing -X (-PI/2)
    expect(westbound!.position.z).toBeCloseTo(BOULEVARD_WESTBOUND_Z, 2);
    expect(westbound!.position.z).toBeLessThan(BOULEVARD_CENTERLINE_Z);
    expect(westbound!.yaw).toBeCloseTo(-Math.PI / 2, 2);

    // Both cars are 100% opaque in the main viewing corridor near the parking lot
    expect(eastbound!.opacity).toBe(1);
    expect(westbound!.opacity).toBe(1);

    // Verify headlight beam materials stay subtle (never blown up to opacity 1.0)
    let checkedBeams = 0;
    traffic.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.geometry instanceof THREE.ConeGeometry) {
        const mat = obj.material as THREE.MeshBasicMaterial;
        expect(mat.opacity).toBeLessThanOrEqual(0.08);
        checkedBeams++;
      }
    });
    expect(checkedBeams).toBeGreaterThan(0);

    // Step traffic forward: verify cars move in opposite X directions, remain 100% opaque in middle corridor,
    // and ONLY fade when entering the far horizon zones
    const farPlayer = new THREE.Vector3(14, 0, 33.5);
    const startEastX = eastbound!.position.x;
    const startWestX = westbound!.position.x;

    let sawHorizonFade = false;
    for (let i = 0; i < 420; i++) {
      traffic.update(1 / 20, farPlayer);
      for (const car of traffic.getCarStates()) {
        const inMiddleBoulevard =
          car.position.z >= 60.0 &&
          car.position.z <= 73.5 &&
          car.position.x >= BOULEVARD_MIN_X + BOULEVARD_FADE_MARGIN + 0.5 &&
          car.position.x <= BOULEVARD_MAX_X - BOULEVARD_FADE_MARGIN - 0.5;
        if (inMiddleBoulevard) {
          expect(car.opacity).toBe(1);
        }
        const inConnectorMid = car.position.z >= 74.0 && car.position.z <= 89.5;
        if (inConnectorMid) {
          expect(car.opacity).toBe(1);
        }
        if (car.opacity < 0.95) {
          sawHorizonFade = true;
          // Any fading car must be near a far horizon boundary, NEVER in the middle of the road
          const nearBoulevardHorizon =
            car.position.x <= BOULEVARD_MIN_X + BOULEVARD_FADE_MARGIN + 0.1 ||
            car.position.x >= BOULEVARD_MAX_X - BOULEVARD_FADE_MARGIN - 0.1;
          const nearResidentialHorizon =
            car.position.z >= 90.0 && (car.position.x <= 34.0 || car.position.x >= 68.0);
          expect(nearBoulevardHorizon || nearResidentialHorizon).toBe(true);
        }
      }
      if (i === 10) {
        const after10 = traffic.getCarStates();
        const eNow = after10.find((c) => c.id === eastbound!.id);
        const wNow = after10.find((c) => c.id === westbound!.id);
        if (eNow) expect(eNow.position.x).toBeGreaterThan(startEastX + 1.0);
        if (wNow) expect(wNow.position.x).toBeLessThan(startWestX - 1.0);
      }
    }

    expect(sawHorizonFade).toBe(true);
  });

  it('routes Market Hall shoppers through the z=14 doorway into Checkout Lane 1 without stalling on showroom-south-w', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const customerAI = new CustomerAISystem(world.palette, collision);

    expect(customerAI.sendShopperToCheckout('cust-f1-west-cart', 0)).toBe(true);
    const farPlayer = new THREE.Vector3(0, 0, 0);
    let reachedPaying = false;
    for (let i = 0; i < 900; i++) {
      customerAI.update(1 / 30, farPlayer, 1, []);
      const state = customerAI.getCustomerStates().find((s) => s.id === 'cust-f1-west-cart')!;
      if (state.checkoutPhase === 'paying') {
        reachedPaying = true;
        expect(state.position.x).toBeCloseTo(13.15, 1);
        expect(state.position.z).toBeCloseTo(18.42, 1);
        expect(state.facingYaw).toBeCloseTo(Math.PI / 2, 2);
        break;
      }
    }
    expect(reachedPaying).toBe(true);
  });

  it('keeps traffic cars aligned with instantaneous travel direction without crab-walking or colliding with lot obstacles', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const traffic = new RoadTrafficSystem(world.palette, collision);

    const farPlayer = new THREE.Vector3(21, 0, 26);
    const prevPos = new Map<string, { x: number; z: number; yaw: number }>();

    for (let i = 0; i < 900; i++) {
      traffic.update(1 / 30, farPlayer, 0);
      const states = traffic.getCarStates();

      for (const car of states) {
        const prev = prevPos.get(car.id);
        if (prev && car.moving) {
          const dx = car.position.x - prev.x;
          const dz = car.position.z - prev.z;
          const dist = Math.hypot(dx, dz);
          // Ignore pooled respawn teleport jumps
          if (dist > 0.05 && dist < 2.0) {
            const fwdX = Math.sin(car.yaw);
            const fwdZ = Math.cos(car.yaw);
            const absDot = Math.abs((dx * fwdX + dz * fwdZ) / dist);
            const crabDeg = Math.acos(Math.min(1, absDot)) * (180 / Math.PI);
            expect(crabDeg).toBeLessThan(8);
          }
        }
        prevPos.set(car.id, { x: car.position.x, z: car.position.z, yaw: car.yaw });

        // Never cut through the M00 suspect huddle at (21, 40) or parking barriers at (8, 48) / (28, 49)
        expect(Math.hypot(car.position.x - 21, car.position.z - 40)).toBeGreaterThan(5.0);
        expect(Math.hypot(car.position.x - 8, car.position.z - 48)).toBeGreaterThan(2.5);
        expect(Math.hypot(car.position.x - 28, car.position.z - 49)).toBeGreaterThan(2.5);
      }
    }
  });
});
