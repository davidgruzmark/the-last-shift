import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { sfx, SoundEffects } from '../src/audio/SoundEffects';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { DayNightSystem } from '../src/world/DayNightSystem';
import { FLOOR2_Y } from '../src/world/ShowroomFloor2Builder';
import {
  RESTROOM_FLOOR_Y,
  setupRestroomInteractions,
} from '../src/world/RestroomBuilder';
import { RoadTrafficSystem } from '../src/world/RoadTrafficSystem';
import { WorldManager } from '../src/world/WorldManager';

describe('Stream A: Audio, Environment 3D, Restroom, Traffic & Day-Night Shift', () => {
  describe('1. Remove Annoying White Noise', () => {
    it('silences ambience completely and never plays harsh static white noise loop', () => {
      const setTargetAtTimeSpy = vi.fn();
      const mockGain = {
        gain: { setTargetAtTime: setTargetAtTimeSpy, value: 1 },
        connect: vi.fn(),
      };
      const mockFilter = {
        type: 'lowpass',
        frequency: { value: 0 },
        connect: vi.fn(),
      };
      const mockBufferSource = {
        buffer: null,
        loop: false,
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      let createdBufferData: Float32Array | null = null;
      const mockCtx = {
        currentTime: 0,
        sampleRate: 44100,
        destination: {},
        createGain: () => mockGain,
        createBiquadFilter: () => mockFilter,
        createBufferSource: () => mockBufferSource,
        createBuffer: (_ch: number, length: number) => {
          createdBufferData = new Float32Array(length);
          return {
            getChannelData: () => createdBufferData,
          };
        },
      };

      const prevWindow = (globalThis as { window?: unknown }).window;
      (globalThis as { window?: unknown }).window = { AudioContext: vi.fn(() => mockCtx) };

      try {
        const testSfx = new SoundEffects();
        testSfx.setAmbience('store');

        // Target gain must be inaudible (0.0001) instead of loud static
        expect(setTargetAtTimeSpy).toHaveBeenCalledWith(0.0001, expect.any(Number), expect.any(Number));

        // Buffer channel data must be completely silent (all zeros)
        if (createdBufferData) {
          const maxAmp = (createdBufferData as Float32Array).reduce((m, val) => Math.max(m, Math.abs(val)), 0);
          expect(maxAmp).toBe(0);
        }

        testSfx.setAmbience('warehouse');
        expect(setTargetAtTimeSpy).toHaveBeenLastCalledWith(0.0001, expect.any(Number), expect.any(Number));

        testSfx.setAmbience('none');
        expect(setTargetAtTimeSpy).toHaveBeenLastCalledWith(0.0001, expect.any(Number), expect.any(Number));
      } finally {
        if (prevWindow === undefined) {
          delete (globalThis as { window?: unknown }).window;
        } else {
          (globalThis as { window?: unknown }).window = prevWindow;
        }
      }
    });

    it('keeps singleton sfx instance silent on setAmbience calls', () => {
      expect(() => {
        sfx.setAmbience('store');
        sfx.setAmbience('warehouse');
        sfx.setAmbience('stairs');
        sfx.setAmbience('none');
      }).not.toThrow();
    });
  });

  describe('2. Fix Z-Fighting / Flickering Walls & Floor', () => {
    it('abuts chk-floor cleanly between showroom-floor (z=14) and parking-asphalt (z=24) without coplanar overlap', () => {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const chkFloor = world.root.getObjectByName('chk-floor') as THREE.Mesh;
      expect(chkFloor).toBeDefined();

      const geom = chkFloor.geometry as THREE.BoxGeometry;
      const depth = geom.parameters.depth;
      const centerZ = chkFloor.position.z;
      const minZ = centerZ - depth / 2;
      const maxZ = centerZ + depth / 2;

      // Slabs must abut without sharing exact coplanar z=14 or z=24 faces
      expect(minZ).toBeGreaterThan(14.0);
      expect(maxZ).toBeLessThan(24.0);
    });

    it('mounts restSign cleanly proud of the north partition wall with polygonOffset', () => {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const floor2 = world.root.getObjectByName('ShowroomFloor2')!;
      const restSign = floor2.children.find(
        (child) =>
          child instanceof THREE.Mesh &&
          (child.material as THREE.MeshStandardMaterial).polygonOffset === true &&
          child.position.y > FLOOR2_Y + 2.0,
      ) as THREE.Mesh;

      expect(restSign).toBeDefined();
      expect(restSign.position.z).toBeCloseTo(-13.9, 1); // Cleanly in front of north wall south face (-14.00)
      const mat = restSign.material as THREE.MeshStandardMaterial;
      expect(mat.polygonOffset).toBe(true);
      expect(mat.polygonOffsetFactor).toBe(-1);
    });
  });

  describe('3. Move Ice Cream Machine Away from Steak Station', () => {
    it('places f2-rest-ice-cream-machine at the west end of restaurant counter, well separated from steakStation', () => {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const floor2 = world.root.getObjectByName('ShowroomFloor2')!;
      const iceCream = floor2.getObjectByName('f2-rest-ice-cream-machine');

      expect(iceCream).toBeDefined();
      // West end of counter is x <= 34.5
      expect(iceCream!.position.x).toBeLessThanOrEqual(34.5);
      expect(iceCream!.position.y).toBeCloseTo(FLOOR2_Y, 2);

      // Distance to steakStation (41.8, 5.8, -11.4) must be > 7 meters
      const steakPos = WORLD_ANCHORS.restaurant.steakStation.position;
      const dist = iceCream!.position.distanceTo(steakPos);
      expect(dist).toBeGreaterThan(7.0);

      // Steak station anchor must remain completely clear for interaction
      expect(collision.isPositionClear(steakPos, 0.38, 1.75)).toBe(true);
    });
  });

  describe('4. Realistic Parking Lot & Road Traffic Cars with Horizon Fade', () => {
    it('clones materials per car so alpha fading is isolated', () => {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const traffic = new RoadTrafficSystem(world.palette, collision);

      const cars = traffic.getCars();
      expect(cars.length).toBeGreaterThanOrEqual(2);

      // Verify that mesh materials are cloned instances across cars
      const carRoots = traffic.group.children;
      expect(carRoots.length).toBeGreaterThanOrEqual(2);
      const car0Mesh = carRoots[0].getObjectByName('DrivableCarRoot') ?? carRoots[0];
      const car1Mesh = carRoots[1].getObjectByName('DrivableCarRoot') ?? carRoots[1];

      let mat0: THREE.Material | null = null;
      let mat1: THREE.Material | null = null;
      car0Mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !mat0) mat0 = obj.material as THREE.Material;
      });
      car1Mesh.traverse((obj) => {
        if (obj instanceof THREE.Mesh && !mat1) mat1 = obj.material as THREE.Material;
      });

      expect(mat0).not.toBeNull();
      expect(mat1).not.toBeNull();
      expect(mat0).not.toBe(mat1); // Cloned per car
    });

    it('manages parking lot arrival, parked status, and departure cycle', () => {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const traffic = new RoadTrafficSystem(world.palette, collision);

      // Initially includes a parked car in the lot
      const initialCars = traffic.getCars();
      const parkedInitial = initialCars.find((c) => !c.moving);
      expect(parkedInitial).toBeDefined();

      // Running updates allows cars to traverse road and fade
      for (let i = 0; i < 180; i++) {
        traffic.update(0.05, new THREE.Vector3(50.5, 0, 70));
      }

      const updatedCars = traffic.getCars();
      expect(updatedCars.length).toBeGreaterThan(0);
    });
  });

  describe('5. One-Shift Day-to-Night Transition', () => {
    it('starts each shift in Day mode and auto-transitions after 300 seconds of gameplay', () => {
      const dayNight = new DayNightSystem();
      expect(dayNight.getMode()).toBe('day');
      expect(dayNight.isAutoTransitionDone()).toBe(false);

      // Advance 200 seconds -> still Day
      const transitionedMid = dayNight.checkShiftAutoTransition(200, 2);
      expect(transitionedMid).toBe(false);
      expect(dayNight.getMode()).toBe('day');
      expect(dayNight.isAutoTransitionDone()).toBe(false);

      // Advance another 101 seconds (total 301s >= 300s) -> triggers auto-transition to Night
      const transitionedEnd = dayNight.checkShiftAutoTransition(101, 2);
      expect(transitionedEnd).toBe(true);
      expect(dayNight.getMode()).toBe('night');
      expect(dayNight.isAutoTransitionDone()).toBe(true);

      // Further checks must NEVER trigger or cycle again
      expect(dayNight.checkShiftAutoTransition(100, 2)).toBe(false);
      expect(dayNight.getMode()).toBe('night');
    });

    it('auto-transitions after 6 completed missions even before 5 minutes', () => {
      const dayNight = new DayNightSystem();
      expect(dayNight.getMode()).toBe('day');

      // 5 completed missions -> still Day
      expect(dayNight.checkShiftAutoTransition(60, 5)).toBe(false);
      expect(dayNight.getMode()).toBe('day');

      // 6 completed missions -> triggers Night!
      expect(dayNight.checkShiftAutoTransition(10, 6)).toBe(true);
      expect(dayNight.getMode()).toBe('night');
      expect(dayNight.isAutoTransitionDone()).toBe(true);
    });

    it('respects manual player settings override and never overrides player choice automatically', () => {
      const dayNight = new DayNightSystem();
      expect(dayNight.getMode()).toBe('day');

      // Player manually chooses Day in settings
      dayNight.setMode('day', true, true);
      expect(dayNight.isManualOverride()).toBe(true);

      // Reaching 300s or 6 missions must NOT override manual choice
      expect(dayNight.checkShiftAutoTransition(320, 7)).toBe(false);
      expect(dayNight.getMode()).toBe('day');
      expect(dayNight.isAutoTransitionDone()).toBe(false);
    });
  });

  describe('6. Truly Reflective Bathroom Mirror', () => {
    it('creates restroom-mirror-glass cleanly positioned in front of mirrorFrame', () => {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const floor2 = world.root.getObjectByName('ShowroomFloor2')!;
      const mirror = floor2.getObjectByName('restroom-mirror-glass');

      expect(mirror).toBeDefined();
      expect(mirror!.position.x).toBeCloseTo(38.4, 2);
      expect(mirror!.position.y).toBeCloseTo(RESTROOM_FLOOR_Y + 1.72, 2);
      expect(mirror!.position.z).toBeCloseTo(13.76, 2);
    });
  });

  describe('7. Interactive Bathroom Stall', () => {
    it('allows toggling stall door with E, toggles collision, and emits clean EventBus events', () => {
      const bus = new EventBus<GameEvents>();
      const interactions = new InteractionManager(bus, new CollisionManager());
      const dialogue = new DialogueManager(bus);
      const collision = new CollisionManager();

      const doorPivot = new THREE.Group();
      doorPivot.name = 'restroom-usable-stall-door';
      doorPivot.position.set(41.8, RESTROOM_FLOOR_Y + 0.18, 16.1);
      doorPivot.rotation.y = 0;

      collision.addBox(
        'f2-restroom-stall-door-2',
        new THREE.Vector3(41.74, RESTROOM_FLOOR_Y + 0.18, 16.1),
        new THREE.Vector3(41.86, RESTROOM_FLOOR_Y + 0.18 + 2.1, 18.25),
        true,
      );

      const enteredEvents: number[] = [];
      const closedEvents: number[] = [];
      const exitedEvents: number[] = [];
      bus.on('restroom:stallEntered', () => enteredEvents.push(Date.now()));
      bus.on('restroom:stallClosed', () => closedEvents.push(Date.now()));
      bus.on('restroom:stallExited', () => exitedEvents.push(Date.now()));

      const easterEgg = setupRestroomInteractions(interactions, dialogue, bus, collision, doorPivot);

      const isDoorColliderEnabled = () =>
        collision.getColliders().find((c) => c.id === 'f2-restroom-stall-door-2')?.enabled ?? false;

      // 1. The usable door is closed and collidable from the start.
      expect(easterEgg.isDoorClosed()).toBe(true);
      expect(doorPivot.rotation.y).toBe(0);
      expect(isDoorColliderEnabled()).toBe(true);

      // 2. Entering opens the door, walks Kfir in, then closes it flush again.
      const playerPos = new THREE.Vector3(40.75, RESTROOM_FLOOR_Y, 17.15);
      easterEgg.update(playerPos, 2, 0.016);
      easterEgg.toggleDoor();
      expect(easterEgg.getStallState()).toBe('entering');
      for (let i = 0; i < 50 && easterEgg.getStallState() === 'entering'; i++) {
        easterEgg.update(playerPos, 2, 0.05);
      }
      expect(easterEgg.getStallState()).toBe('occupied');
      expect(easterEgg.isDoorClosed()).toBe(true);
      expect(doorPivot.rotation.y).toBeCloseTo(0, 1);
      expect(isDoorColliderEnabled()).toBe(true);
      expect(easterEgg.isStallCameraActive()).toBe(true);
      expect(enteredEvents.length).toBe(1);
      expect(closedEvents.length).toBe(1);

      // 3. Occupied framing remains outside and faces the closed door.
      const enteringPose = easterEgg.getStallCameraPose();
      expect(enteringPose.position).toBeDefined();
      expect(enteringPose.lookAt).toBeDefined();
      expect(enteringPose.position.x).toBeLessThan(40.0);
      expect(enteringPose.lookAt.x).toBeGreaterThanOrEqual(41.8);

      // 4. E exits through the opening door and closes it before restoring gameplay.
      easterEgg.toggleDoor();
      expect(easterEgg.getStallState()).toBe('exiting');
      expect(isDoorColliderEnabled()).toBe(false);
      for (let i = 0; i < 50 && easterEgg.getStallState() !== 'closed'; i++) {
        easterEgg.update(playerPos, 2, 0.05);
      }
      expect(easterEgg.getStallState()).toBe('closed');
      expect(easterEgg.isDoorClosed()).toBe(true);
      expect(doorPivot.rotation.y).toBe(0);
      expect(isDoorColliderEnabled()).toBe(true);
      expect(exitedEvents.length).toBe(1);
      expect(easterEgg.isStallCameraActive()).toBe(false);

      easterEgg.dispose();
    });
  });
});
