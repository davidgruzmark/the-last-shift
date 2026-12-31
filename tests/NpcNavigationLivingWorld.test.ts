import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { FRIEND_NPCS } from '../src/config/worldInteractions';
import { CustomerAISystem } from '../src/npcs/CustomerAI';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { CollisionManager } from '../src/world/CollisionManager';
import { createStoreNavGraph } from '../src/world/NavGraph';
import { WorldManager } from '../src/world/WorldManager';

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function withSeededRandom<T>(seed: number, run: () => T): T {
  const original = Math.random;
  Math.random = createSeededRandom(seed);
  try {
    return run();
  } finally {
    Math.random = original;
  }
}

describe('NPC navigation + living world', () => {
  it('nav graph: every node walkable, walk edges pathable, escalators directed, no staff-only nodes', () => {
    const collision = new CollisionManager();
    new WorldManager(new AssetManager(), collision, []);
    const graph = createStoreNavGraph();

    for (const node of graph.getNodes()) {
      expect(node.staffOnly ?? false).toBe(false);
      expect(node.floor).not.toBe(3);
      expect(node.position.y).toBeLessThan(8);
      const floor = node.floor === 'transition' ? 1 : node.floor;
      expect(
        collision.isWalkablePosition(node.position, 0.38, 1.8, floor),
        `node ${node.id} walkable`,
      ).toBe(true);
    }
    for (const node of graph.getNodes()) {
      for (const edge of graph.getEdgesFrom(node.id)) {
        if (edge.kind !== 'walk') continue;
        const to = graph.getNode(edge.to)!;
        const floor = (node.floor === 'transition' ? 1 : node.floor) as 1 | 2;
        expect(
          collision.findWalkPath(node.position, to.position, 0.38, 1.8, floor).length,
          `walk edge ${edge.from} -> ${edge.to}`,
        ).toBeGreaterThan(0);
      }
    }

    const up = graph.findRoute('f1-checkout-promenade', 'f2-restaurant', {
      allowedFloors: [1, 2],
      excludeStaffOnly: true,
      preferEscalator: true,
    });
    expect(up.edgeKinds).toContain('escalator');
    expect(up.nodes.some((n) => n.id === 'f1-esc-up-bottom')).toBe(true);
    expect(up.nodes.some((n) => n.id === 'f2-esc-up-top')).toBe(true);

    const down = graph.findRoute('f2-living', 'f1-entrance', {
      allowedFloors: [1, 2],
      excludeStaffOnly: true,
      preferEscalator: true,
    });
    expect(down.edgeKinds).toContain('escalator');
    const downIds = down.nodes.map((n) => n.id);
    const upTopIdx = downIds.indexOf('f2-esc-up-top');
    if (upTopIdx >= 0) expect(downIds[upTopIdx + 1]).not.toBe('f1-esc-up-bottom');

    const roam = graph.getRoamNodes([1, 2]);
    expect(roam.length).toBeGreaterThanOrEqual(14);
    expect(roam.every((n) => n.kind === 'floor')).toBe(true);
    expect(new Set(roam.map((n) => n.zone)).size).toBeGreaterThanOrEqual(5);
  });

  it("Kfir's friends roam both floors via escalators, never staff-only areas, without teleporting or prolonged stuck", () => {
    withSeededRandom(42, () => {
      const collision = new CollisionManager();
      const world = new WorldManager(new AssetManager(), collision, []);
      const dialogue = new DialogueManager(new EventBus<GameEvents>());
      const friends = FRIEND_NPCS.map(
        (def) => new NPCInteraction(def, world.palette, collision, dialogue),
      );
      expect(friends.every((f) => f.getRoamState().freeRoam)).toBe(true);

      const player = new THREE.Vector3(0, 0, 40);
      const prev = new Map(friends.map((f) => [f.id, f.getWorldPosition().clone()]));
      const floors = new Map(friends.map((f) => [f.id, new Set<number>()]));
      const zones = new Set<string>();
      const anchor = new Map(
        friends.map((f) => [f.id, { pos: f.getWorldPosition().clone(), t: 0, max: 0 }]),
      );
      let maxStep = 0;
      let sawEscalatorRide = false;

      for (let frame = 0; frame < 30 * 240; frame++) {
        for (const friend of friends) friend.update(1 / 30, player, friends);
        for (const friend of friends) {
          const cur = friend.getWorldPosition();
          maxStep = Math.max(maxStep, cur.distanceTo(prev.get(friend.id)!));
          prev.set(friend.id, cur.clone());
          floors.get(friend.id)!.add(friend.floor);
          const state = friend.getRoamState();
          if (state.goalZone) zones.add(state.goalZone);
          if (state.ridingEscalator) sawEscalatorRide = true;
          expect(cur.y).toBeLessThan(8);
          expect(cur.x < 7.2 && cur.z > -6 && cur.z < 6).toBe(false);
          const a = anchor.get(friend.id)!;
          if (state.chattingWith || !state.goalNodeId) {
            a.pos = cur.clone();
            a.t = 0;
          } else {
            a.t += 1 / 30;
            if (cur.distanceTo(a.pos) > 0.6) {
              a.pos = cur.clone();
              a.t = 0;
            } else {
              a.max = Math.max(a.max, a.t);
            }
          }
        }
      }

      for (const friend of friends) {
        expect([...floors.get(friend.id)!].sort()).toEqual([1, 2]);
        expect(anchor.get(friend.id)!.max).toBeLessThan(22);
      }
      expect(sawEscalatorRide).toBe(true);
      expect(zones.size).toBeGreaterThanOrEqual(4);
      expect(maxStep).toBeLessThan(0.12);
    });
  });

  it('chance meeting: friends stop, face each other, chat, disperse, and cooldown prevents loops', () => {
    withSeededRandom(11, () => {
      const collision = new CollisionManager();
      const world = new WorldManager(new AssetManager(), collision, []);
      const dialogue = new DialogueManager(new EventBus<GameEvents>());
      const david = new NPCInteraction(FRIEND_NPCS[0], world.palette, collision, dialogue);
      const mor = new NPCInteraction(FRIEND_NPCS[1], world.palette, collision, dialogue);
      david.setPositionImmediate(new THREE.Vector3(17.8, 0, 4.0));
      mor.setPositionImmediate(new THREE.Vector3(19.3, 0, 4.0));
      const pair = [david, mor];
      const player = new THREE.Vector3(-20, 0, -20);

      expect(david.tryStartFriendChat(mor, 5)).toBe(true);
      expect(david.getRoamState().chattingWith).toBe('friend-mor');
      expect(mor.getRoamState().chattingWith).toBe('friend-david');

      const startDavid = david.getWorldPosition().clone();
      for (let frame = 0; frame < 30 * 3; frame++) {
        david.update(1 / 30, player, pair);
        mor.update(1 / 30, player, pair);
      }
      expect(david.getRoamState().chattingWith).toBe('friend-mor');
      expect(david.getWorldPosition().distanceTo(startDavid)).toBeLessThan(0.15);
      const toMor = Math.atan2(
        mor.getWorldPosition().x - david.getWorldPosition().x,
        mor.getWorldPosition().z - david.getWorldPosition().z,
      );
      let yawDiff = Math.abs(david.getFacingYaw() - toMor);
      if (yawDiff > Math.PI) yawDiff = Math.PI * 2 - yawDiff;
      expect(yawDiff).toBeLessThan(0.35);

      for (let frame = 0; frame < 30 * 4; frame++) {
        david.update(1 / 30, player, pair);
        mor.update(1 / 30, player, pair);
      }
      expect(david.getRoamState().chattingWith).toBeNull();
      expect(david.getRoamState().chatCooldowns['friend-mor']).toBeGreaterThan(40);
      expect(mor.getRoamState().chatCooldowns['friend-david']).toBeGreaterThan(40);
      expect(david.tryStartFriendChat(mor, 5)).toBe(false);

      // Disperse: they separate substantially after the chat (they may
      // naturally reconverge later, so track the max separation).
      let maxApart = 0;
      for (let frame = 0; frame < 30 * 30; frame++) {
        david.update(1 / 30, player, pair);
        mor.update(1 / 30, player, pair);
        maxApart = Math.max(
          maxApart,
          david.getWorldPosition().distanceTo(mor.getWorldPosition()),
        );
      }
      expect(maxApart).toBeGreaterThan(4);
    });
  });

  it('customers ride escalators both ways, queue (incl. self-service), sit+eat, and do not cluster or teleport', () => {
    withSeededRandom(7, () => {
      const collision = new CollisionManager();
      const world = new WorldManager(new AssetManager(), collision, []);
      const customers = new CustomerAISystem(world.palette, collision);

      const lanes = customers.getCheckoutLaneConfigs();
      expect(lanes.filter((l) => l.kind === 'self-service').length).toBe(2);
      expect(lanes.filter((l) => l.kind === 'staffed').length).toBe(4);

      const player = new THREE.Vector3(21, 0, 30);
      let maxStep = 0;
      let sawUp = false;
      let sawDown = false;
      let maxSeated = 0;
      const payingKinds = new Set<string>();
      const prev = new Map<string, THREE.Vector3>();
      const anchor = new Map<string, { pos: THREE.Vector3; t: number; max: number }>();
      const riderFloors = new Map<string, Set<number>>();
      let clusterFrames = 0;

      for (let frame = 0; frame < 30 * 240; frame++) {
        customers.update(1 / 30, player, 1, []);
        const states = customers.getCustomerStates();
        maxSeated = Math.max(maxSeated, states.filter((s) => s.seated).length);
        for (let i = 0; i < states.length; i++) {
          for (let j = i + 1; j < states.length; j++) {
            const a = states[i];
            const b = states[j];
            if (a.floor !== b.floor || a.seated || b.seated) continue;
            if (a.escalatorPhase !== 'none' || b.escalatorPhase !== 'none') continue;
            if (a.position.distanceTo(b.position) < 0.5) clusterFrames++;
          }
        }
        for (const st of states) {
          if (st.escalatorPhase === 'riding_up') sawUp = true;
          if (st.escalatorPhase === 'riding_down') sawDown = true;
          if (st.checkoutPhase === 'paying' && st.checkoutLaneKind) {
            payingKinds.add(st.checkoutLaneKind);
          }
          if (st.id.startsWith('cust-esc-rider')) {
            if (!riderFloors.has(st.id)) riderFloors.set(st.id, new Set());
            riderFloors.get(st.id)!.add(st.floor);
          }
          const p = prev.get(st.id);
          if (p) maxStep = Math.max(maxStep, st.position.distanceTo(p));
          prev.set(st.id, st.position.clone());
          let a = anchor.get(st.id);
          if (!a) {
            a = { pos: st.position.clone(), t: 0, max: 0 };
            anchor.set(st.id, a);
          }
          a.t += 1 / 30;
          if (st.position.distanceTo(a.pos) > 0.6 || st.seated) {
            a.pos = st.position.clone();
            a.t = 0;
          } else {
            a.max = Math.max(a.max, a.t);
          }
        }
      }

      expect(sawUp).toBe(true);
      expect(sawDown).toBe(true);
      for (const floors of riderFloors.values()) {
        expect([...floors].sort()).toEqual([1, 2]);
      }
      expect(payingKinds.has('self-service')).toBe(true);
      expect(payingKinds.has('staffed')).toBe(true);
      expect(maxSeated).toBeGreaterThanOrEqual(2);
      expect(maxStep).toBeLessThan(0.4);
      expect(clusterFrames).toBeLessThan(30 * 6);
      for (const [id, a] of anchor) {
        if (id === 'cust-f2-rest-sit-1') continue;
        expect(a.max, `${id} prolonged stuck`).toBeLessThan(26);
      }
    });
  });

  it('self-service checkout exists with signage, no cashier, and queues can use it', () => {
    const collision = new CollisionManager();
    const world = new WorldManager(new AssetManager(), collision, []);
    const checkoutHall = world.root.getObjectByName('CheckoutHall')!;
    const selfLanes: THREE.Object3D[] = [];
    const cashiers: THREE.Object3D[] = [];
    checkoutHall.traverse((obj) => {
      if (obj.userData.isSelfCheckout) selfLanes.push(obj);
      if (obj.userData.isCheckoutCashier) cashiers.push(obj);
    });
    expect(selfLanes.length).toBe(2);
    expect(cashiers.length).toBe(4);
    expect(checkoutHall.getObjectByName('SelfCheckout_OverheadSign')).toBeDefined();
    expect(checkoutHall.getObjectByName('SelfCheckoutSign_1')).toBeDefined();
    expect(collision.getColliders().some((c) => c.id === 'chk-cashier-1')).toBe(false);
    expect(collision.getColliders().some((c) => c.id === 'chk-cashier-2')).toBe(false);
    expect(collision.getColliders().some((c) => c.id === 'chk-cashier-3')).toBe(true);

    withSeededRandom(3, () => {
      const customers = new CustomerAISystem(world.palette, collision);
      expect(customers.sendShopperToCheckout('cust-f1-checkout-cart', 0)).toBe(true);
      let sawSelfPaying = false;
      for (let frame = 0; frame < 30 * 90 && !sawSelfPaying; frame++) {
        customers.update(1 / 30, new THREE.Vector3(-20, 0, -20), 1, []);
        const shopper = customers
          .getCustomerStates()
          .find((s) => s.id === 'cust-f1-checkout-cart')!;
        if (shopper.checkoutPhase === 'paying') {
          expect(shopper.checkoutLaneKind).toBe('self-service');
          sawSelfPaying = true;
        }
      }
      expect(sawSelfPaying).toBe(true);
    });
  });
});
