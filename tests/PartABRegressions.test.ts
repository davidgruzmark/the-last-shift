import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { createNpcModel } from '../src/assets/characters/NpcModel';
import { FRIEND_NPCS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InputManager, type InputState } from '../src/core/InputManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import type { MissionManager } from '../src/missions/MissionManager';
import { ParkingLotIntroSystem } from '../src/missions/ParkingLotIntroSystem';
import { CustomerAISystem } from '../src/npcs/CustomerAI';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PlayerController } from '../src/player/PlayerController';
import { AtmosphereParticles } from '../src/world/AtmosphereParticles';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

// Deterministic RNG so NPC simulation tests don't flake on Math.random
// (same helper as PolishPassVerification.test.ts).
function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeInput(overrides: Partial<InputState> = {}): InputState {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jumpPressed: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
    ...overrides,
  };
}

describe('Part A+B regressions (escalator body, NPC clustering, sprint latch, dust, thief face)', () => {
  it('A1: escalator body blocks approach from behind (F1 north) and low side, riding still works', () => {
    const collision = new CollisionManager();
    new WorldManager(new AssetManager(), collision);

    // From behind: north of the up escalator on F1, sprinting south (+Z)
    // straight at/through the escalator body. The elevated north half is a
    // walk-under passage, but he must be stopped before the body lowers to
    // head height (surface ~2.2m at z=8.2) instead of clipping inside it.
    const behind = new PlayerController(new THREE.Vector3(21.6, 0, 0.5), collision);
    let maxZ = -Infinity;
    for (let i = 0; i < 300; i++) {
      behind.update(1 / 60, makeInput({ moveZ: 1, sprint: true }), Math.PI);
      maxZ = Math.max(maxZ, behind.position.z);
    }
    expect(maxZ).toBeLessThan(8.3);
    expect(behind.position.y).toBeCloseTo(0, 1);

    // Same from behind the down escalator.
    const behindDown = new PlayerController(new THREE.Vector3(24.4, 0, 0.5), collision);
    let maxZDown = -Infinity;
    for (let i = 0; i < 300; i++) {
      behindDown.update(1 / 60, makeInput({ moveZ: 1, sprint: true }), Math.PI);
      maxZDown = Math.max(maxZDown, behindDown.position.z);
    }
    expect(maxZDown).toBeLessThan(8.3);

    // Low side approach (west, z=10) stays blocked by rail/body.
    const side = new PlayerController(new THREE.Vector3(18.5, 0, 10), collision);
    for (let i = 0; i < 180; i++) {
      side.update(1 / 60, makeInput({ moveZ: 1, sprint: true }), -Math.PI / 2);
    }
    expect(side.position.x).toBeLessThan(20.4);
    expect(side.position.y).toBeCloseTo(0, 1);

    // Riding/walking the steps still works in both directions: idle ride up,
    // idle ride down, and walking down the up escalator against the belt.
    const idle = makeInput();
    const riderUp = new PlayerController(new THREE.Vector3(21.6, 0, 12.25), collision);
    for (let i = 0; i < 480 && riderUp.position.z >= 1.65; i++) {
      riderUp.update(1 / 60, idle, 0);
    }
    expect(riderUp.position.y).toBeCloseTo(5.8, 1);
    expect(riderUp.position.z).toBeLessThan(1.65);

    const riderDown = new PlayerController(new THREE.Vector3(24.4, 5.8, 1.75), collision);
    for (let i = 0; i < 480 && riderDown.position.z <= 12.35; i++) {
      riderDown.update(1 / 60, idle, Math.PI);
    }
    expect(riderDown.position.y).toBeCloseTo(0, 1);
    expect(riderDown.position.z).toBeGreaterThan(12.35);

    const walkDownUp = new PlayerController(new THREE.Vector3(21.6, 5.8, 1.4), collision);
    for (let i = 0; i < 300 && walkDownUp.position.z <= 12.4; i++) {
      walkDownUp.update(1 / 60, makeInput({ moveZ: 1, sprint: true }), Math.PI);
    }
    expect(walkDownUp.position.z).toBeGreaterThan(12.4);
    expect(walkDownUp.position.y).toBeCloseTo(0, 1);
  });

  it('A2: customers do not stay clustered or stuck over a long seeded simulation', () => {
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

      // Player stands in the restaurant on a point customers target, the
      // reported cluster spot; employees patrol as in game.
      const playerPos = new THREE.Vector3(37.2, 5.8, -1.6);
      const dt = 0.05;
      const totalTicks = 3600; // 180 simulated seconds
      // Rolling 20s displacement windows per customer.
      const windowTicks = 400;
      const snapshots: Array<Map<string, THREE.Vector3>> = [];
      let closePairSamples = 0;
      let pairSamples = 0;
      let maxCluster = 0;

      for (let tick = 0; tick < totalTicks; tick++) {
        customerAI.update(dt, playerPos, 2, handles.npcs);
        for (const npc of handles.npcs) npc.update(dt, playerPos, handles.npcs);
        if (tick % windowTicks === 0) {
          snapshots.push(
            new Map(customerAI.getCustomerStates().map((s) => [s.id, s.position.clone()])),
          );
        }
        if (tick % 20 === 0) {
          const states = customerAI.getCustomerStates().filter((s) => !s.seated);
          for (let i = 0; i < states.length; i++) {
            let near = 0;
            for (let j = 0; j < states.length; j++) {
              if (i === j || states[i].floor !== states[j].floor) continue;
              const d = Math.hypot(
                states[i].position.x - states[j].position.x,
                states[i].position.z - states[j].position.z,
              );
              if (d < 1.1) near++;
              if (j > i) {
                pairSamples++;
                if (d < 0.62) closePairSamples++;
              }
            }
            maxCluster = Math.max(maxCluster, near + 1);
          }
        }
      }

      // No persistent body-overlap clustering (personal space ~0.76m).
      expect(closePairSamples / Math.max(1, pairSamples)).toBeLessThan(0.01);
      expect(maxCluster).toBeLessThanOrEqual(3);

      // Nobody (except the permanently seated diner and anyone legitimately
      // queued/paying at checkout) stays put for two consecutive 20s windows.
      const finalStates = new Map(customerAI.getCustomerStates().map((s) => [s.id, s]));
      for (const [id, final] of finalStates) {
        if (final.seated) continue;
        let stuckWindows = 0;
        let maxStuckWindows = 0;
        for (let w = 1; w < snapshots.length; w++) {
          const a = snapshots[w - 1].get(id)!;
          const b = snapshots[w].get(id)!;
          const moved = Math.hypot(b.x - a.x, b.z - a.z);
          const queued =
            final.checkoutPhase === 'queuing' || final.checkoutPhase === 'paying';
          if (moved < 0.5 && !queued) {
            stuckWindows++;
            maxStuckWindows = Math.max(maxStuckWindows, stuckWindows);
          } else {
            stuckWindows = 0;
          }
        }
        expect(maxStuckWindows, `${id} stuck for ${maxStuckWindows * 20}s`).toBeLessThan(2);
      }
    } finally {
      randSpy.mockRestore();
    }
  }, 60_000);

  it('A3: sprint cannot latch across blur, visibility loss, pointer-lock loss, or key repeat after clear', () => {
    const prevWin = (globalThis as Record<string, unknown>).window;
    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevHtmlEl = (globalThis as Record<string, unknown>).HTMLElement;
    const winListeners = new Map<string, Array<(e: unknown) => void>>();
    const docListeners = new Map<string, Array<(e: unknown) => void>>();
    const addTo =
      (map: Map<string, Array<(e: unknown) => void>>) =>
      (ev: string, fn: (e: unknown) => void) => {
        const list = map.get(ev) ?? [];
        list.push(fn);
        map.set(ev, list);
      };
    const removeFrom =
      (map: Map<string, Array<(e: unknown) => void>>) =>
      (ev: string, fn: (e: unknown) => void) => {
        map.set(ev, (map.get(ev) ?? []).filter((f) => f !== fn));
      };

    (globalThis as Record<string, unknown>).HTMLElement = class MockHTMLElement {};
    (globalThis as Record<string, unknown>).window = {
      addEventListener: addTo(winListeners),
      removeEventListener: removeFrom(winListeners),
    };
    const docState = { pointerLockElement: null as unknown, hidden: false };
    (globalThis as Record<string, unknown>).document = {
      get pointerLockElement() {
        return docState.pointerLockElement;
      },
      get hidden() {
        return docState.hidden;
      },
      activeElement: null,
      addEventListener: addTo(docListeners),
      removeEventListener: removeFrom(docListeners),
    };

    try {
      const mockTarget = {
        addEventListener: () => {},
        removeEventListener: () => {},
      } as unknown as HTMLElement;
      const im = new InputManager(mockTarget, new EventBus<GameEvents>());
      const fireWin = (type: string, event: unknown = {}) => {
        for (const fn of winListeners.get(type) ?? []) fn(event);
      };
      const fireDoc = (type: string, event: unknown = {}) => {
        for (const fn of docListeners.get(type) ?? []) fn(event);
      };
      const key = (type: 'keydown' | 'keyup', code: string, repeat = false) =>
        fireWin(type, { code, repeat, target: null, preventDefault: () => {} });

      // Baseline: Shift+W sprints.
      key('keydown', 'ShiftLeft');
      key('keydown', 'KeyW');
      expect(im.getInputState().sprint).toBe(true);
      expect(im.getInputState().moveZ).toBe(1);

      // Window blur (keyup missed) clears keyboard AND touch sprint/move.
      im.setTouchSprint(true);
      im.setTouchMove(0.5, 0.5);
      fireWin('blur');
      expect(im.getInputState().sprint).toBe(false);
      expect(im.getInputState().moveZ).toBe(0);
      expect(im.getInputState().moveX).toBe(0);

      // Tab hidden (visibilitychange) clears a held Shift whose keyup is lost.
      key('keydown', 'ShiftRight');
      key('keydown', 'KeyW');
      expect(im.getInputState().sprint).toBe(true);
      docState.hidden = true;
      fireDoc('visibilitychange');
      expect(im.getInputState().sprint).toBe(false);
      expect(im.getInputState().moveZ).toBe(0);
      docState.hidden = false;

      // Pointer-lock loss (Esc to browser chrome) clears held keys.
      key('keydown', 'ShiftLeft');
      expect(im.getInputState().sprint).toBe(true);
      docState.pointerLockElement = null;
      fireDoc('pointerlockchange');
      expect(im.getInputState().sprint).toBe(false);

      // Overlay open clears keys; OS key-repeat from the still-held Shift
      // must not re-latch sprint after the overlay closes.
      key('keydown', 'ShiftLeft');
      key('keydown', 'KeyW');
      im.clearKeys();
      key('keydown', 'ShiftLeft', true);
      key('keydown', 'KeyW', true);
      expect(im.getInputState().sprint).toBe(false);
      expect(im.getInputState().moveZ).toBe(0);
      // A fresh press still works.
      key('keyup', 'ShiftLeft');
      key('keydown', 'ShiftLeft');
      expect(im.getInputState().sprint).toBe(true);
      im.dispose();
    } finally {
      (globalThis as Record<string, unknown>).HTMLElement = prevHtmlEl;
      (globalThis as Record<string, unknown>).window = prevWin;
      (globalThis as Record<string, unknown>).document = prevDoc;
    }
  });

  it('B: dust motes are world-anchored and do not translate with the player', () => {
    const dust = new AtmosphereParticles(200);
    dust.setCount(200);
    const center = new THREE.Vector3(10, 0, -5);
    for (let i = 0; i < 120; i++) dust.update(1 / 60, center, 1);
    expect(dust.points.visible).toBe(true);
    // The Points object itself never follows the camera/player.
    expect(dust.points.position.toArray()).toEqual([0, 0, 0]);

    const positions = dust.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    const before: Array<[number, number, number]> = [];
    for (let i = 0; i < 200; i++) {
      before.push([positions.getX(i), positions.getY(i), positions.getZ(i)]);
      // Scattered in a world volume around the player.
      expect(Math.abs(positions.getX(i) - center.x)).toBeLessThanOrEqual(14.01);
      expect(Math.abs(positions.getZ(i) - center.z)).toBeLessThanOrEqual(14.01);
    }

    // Player walks 3m east / 2m south: motes stay where they are in the
    // world (only their slow drift, <5cm over half a second).
    const moved = new THREE.Vector3(13, 0, -3);
    for (let i = 0; i < 30; i++) dust.update(1 / 60, moved, 1);
    // Motes that were anywhere near the player must not have translated
    // with them; only motes left beyond the volume radius may recycle to
    // the far side.
    let maxShift = 0;
    let recycled = 0;
    for (let i = 0; i < 200; i++) {
      const dx = positions.getX(i) - before[i][0];
      const dz = positions.getZ(i) - before[i][2];
      const shift = Math.hypot(dx, dz);
      const wasNear =
        Math.abs(before[i][0] - moved.x) < 10 && Math.abs(before[i][2] - moved.z) < 10;
      if (wasNear) maxShift = Math.max(maxShift, shift);
      else if (shift > 1) recycled++;
    }
    expect(maxShift).toBeLessThan(0.05);
    expect(recycled).toBeLessThan(60);
    expect(dust.points.position.toArray()).toEqual([0, 0, 0]);

    // Teleporting far away recycles motes into the volume around the new
    // position (only far motes wrap), still world-anchored thereafter.
    const far = new THREE.Vector3(60, 5.8, 40);
    dust.update(1 / 60, far, 1);
    for (let i = 0; i < 200; i++) {
      expect(Math.abs(positions.getX(i) - far.x)).toBeLessThanOrEqual(14.01);
      expect(Math.abs(positions.getZ(i) - far.z)).toBeLessThanOrEqual(14.01);
      expect(positions.getY(i)).toBeGreaterThanOrEqual(far.y - 0.11);
      expect(positions.getY(i)).toBeLessThanOrEqual(far.y + 3.21);
    }
    dust.dispose();
  });

  it('face: thief shades sit at eye level as sunglasses; mustaches sit at mouth level', () => {
    const palette = createPalette(new AssetManager());
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const missions = {
      getActiveMission: () => ({ id: 'mission-00' }),
      getActiveObjective: () => ({ id: 'm0-talk-lior' }),
      getStatus: () => 'active',
      notifyInteract: () => {},
      refreshObjectiveHud: () => {},
      hasCheckedControlRoomCctv: () => false,
      setConfrontedOutOfOrder: () => {},
    } as unknown as MissionManager;
    const intro = new ParkingLotIntroSystem({
      missions,
      dialogue,
      palette,
      interactions,
      collision,
    });

    const findAll = (root: THREE.Object3D, name: string): THREE.Object3D[] => {
      const found: THREE.Object3D[] = [];
      root.traverse((obj) => {
        if (obj.name === name) found.push(obj);
      });
      return found;
    };

    const [alpha, bravo] = intro.getSuspects();
    // Alpha (hoodie + shades): two lenses centred on the eyes with temple
    // arms, not one floating bar that reads as a forehead mustache.
    const lenses = findAll(alpha.meshGroup, 'SuspectShadesLens');
    const temples = findAll(alpha.meshGroup, 'SuspectShadesTemple');
    const alphaEyes = findAll(alpha.meshGroup, 'NpcEye');
    expect(lenses).toHaveLength(2);
    expect(temples).toHaveLength(2);
    expect(alphaEyes).toHaveLength(2);
    const eyeY = alphaEyes[0].position.y;
    for (const lens of lenses) {
      expect(Math.abs(lens.position.y - eyeY)).toBeLessThan(0.02);
    }
    // A mouth below the shades anchors the lower face.
    const alphaMouth = findAll(alpha.meshGroup, 'NpcMouth');
    expect(alphaMouth).toHaveLength(1);
    expect(alphaMouth[0].position.y).toBeLessThan(eyeY - 0.07);

    // Bravo (light beard): mustache at mouth level, well below the eyes.
    const bravoEyes = findAll(bravo.meshGroup, 'NpcEye');
    const bravoMustache = findAll(bravo.meshGroup, 'NpcMustache');
    expect(bravoMustache).toHaveLength(1);
    expect(bravoMustache[0].position.y).toBeLessThan(bravoEyes[0].position.y - 0.06);
    expect(bravoMustache[0].position.y).toBeGreaterThan(0.05);

    // Lior (full beard, shorter build): same mouth-level mustache check.
    const liorDef = FRIEND_NPCS.find((f) => f.id === 'friend-lior')!;
    const lior = createNpcModel(palette, liorDef.visual);
    const liorEyes = findAll(lior.headGroup, 'NpcEye');
    const liorMustache = findAll(lior.headGroup, 'NpcMustache');
    expect(liorEyes).toHaveLength(2);
    expect(liorMustache).toHaveLength(1);
    expect(liorMustache[0].position.y).toBeLessThan(liorEyes[0].position.y - 0.05);
    expect(liorMustache[0].position.y).toBeGreaterThan(0.04);
  });
});
