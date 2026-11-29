import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import type { InputState } from '../src/core/InputManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { PlayerController } from '../src/player/PlayerController';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { DynamicPropSystem } from '../src/vehicles/DynamicPropSystem';
import { VehicleManager } from '../src/vehicles/VehicleManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

function makeInput(partial: Partial<InputState> = {}): InputState {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jumpPressed: false,
    handbrake: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
    ...partial,
  };
}

describe('Stage W3: Outdoor Day/Night Sky & DynamicPropSystem', () => {
  it('switches outdoor Parking Lot sky, lighting, and lamps cleanly between Day and Night while preserving Control Room & indoor store lighting', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x9bc7f0);
    scene.fog = new THREE.Fog(0x9bc7f0, 52, 118);

    // Default starts in Day mode
    expect(world.getTimeOfDay()).toBe('day');
    world.updateAtmosphere(2.0, 'Parking Lot', scene);
    const daySunOutdoors = world.sunLight.intensity;
    const dayBgLuminance = (scene.background as THREE.Color).r + (scene.background as THREE.Color).b;

    // Switch to Night mode
    world.setTimeOfDay('night');
    for (let i = 0; i < 60; i++) {
      world.updateAtmosphere(1 / 30, 'Parking Lot', scene);
    }
    expect(world.getTimeOfDay()).toBe('night');
    expect(world.dayNight.getNightFactor()).toBeGreaterThan(0.95);
    expect(world.sunLight.intensity).toBeLessThan(daySunOutdoors * 0.55);
    const nightBgLuminance = (scene.background as THREE.Color).r + (scene.background as THREE.Color).b;
    expect(nightBgLuminance).toBeLessThan(dayBgLuminance * 0.5);

    // Outdoor street lamps & floodlights glow brightly at Night
    let foundLampHead = false;
    world.root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh && obj.userData.isOutdoorLampHead) {
        foundLampHead = true;
        const mat = (obj as THREE.Mesh).material as THREE.MeshStandardMaterial;
        expect(mat.emissiveIntensity).toBeGreaterThan(1.4);
      }
    });
    expect(foundLampHead).toBe(true);

    // Control Room ALWAYS preserves dark-ops lighting even during Night
    for (let i = 0; i < 60; i++) {
      world.updateAtmosphere(1 / 30, 'Control Room', scene);
    }
    expect(world.sunLight.intensity).toBeCloseTo(0.16, 1);

    // Indoor store zones stay comfortably bright in Night mode
    for (let i = 0; i < 60; i++) {
      world.updateAtmosphere(1 / 30, 'Market Hall', scene);
    }
    expect(world.sunLight.intensity).toBeGreaterThan(0.8);

    // Switching back to Day restores bright outdoor sky
    world.setTimeOfDay('day', true);
    for (let i = 0; i < 60; i++) {
      world.updateAtmosphere(1 / 30, 'Parking Lot', scene);
    }
    expect(world.sunLight.intensity).toBeGreaterThan(1.1);
  });

  it('knocks & slides lightweight cones further/faster than heavy pallets on car impact without NaN or clipping', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const interactions = new InteractionManager(bus, collision);
    const kfirRig = createKfirModel(world.palette);
    const player = new PlayerController(new THREE.Vector3(14, 0, 36), collision, bus);
    const vm = new VehicleManager(world.palette, collision, interactions, bus, kfirRig, player);
    const car = vm.spawnVehicle({
      id: 'car-dyn-test',
      name: 'Car',
      position: new THREE.Vector3(11.8, 0, 35.0),
      yaw: 0, // Facing +Z South directly toward dyn-cone-2 at (11.8, 42.5)
      bodyMat: world.palette.carColors[0],
    });

    const dynamicProps = new DynamicPropSystem(collision);
    dynamicProps.populateParkingLotProps(world.palette);
    const cone = dynamicProps.getProp('dyn-cone-2')!;
    const heavyPallet = dynamicProps.registerProp({
      id: 'test-heavy-pallet',
      kind: 'pallet',
      mesh: new THREE.Group(),
      position: new THREE.Vector3(24.0, 0, 42.5),
      mass: 2.8,
      radius: 0.72,
      height: 0.22,
      maxTiltRad: 0.18,
      carSpeedRetention: 0.88,
    });

    const coneStartZ = cone.position.z;
    vm.enterVehicle(car);
    for (let i = 0; i < 20; i++) vm.updateDriving(1 / 60, makeInput(), true);

    // Drive straight through the traffic cone
    for (let i = 0; i < 110; i++) {
      vm.updateDriving(1 / 60, makeInput({ moveZ: 1, sprint: true }), true);
      dynamicProps.update(1 / 60, vm.getVehicles());
    }
    const coneDisplacement = cone.position.distanceTo(new THREE.Vector3(11.8, 0, coneStartZ));
    expect(cone.hitCount).toBeGreaterThanOrEqual(1);
    expect(coneDisplacement).toBeGreaterThan(2.5);
    expect(Math.hypot(cone.tiltX, cone.tiltZ)).toBeGreaterThan(0.25);

    // Hit the heavier pallet from identical approach distance & drive frames
    car.position.set(24.0, 0, 35.0);
    car.yaw = 0;
    car.applyCollisionDrag(0.25);
    for (let i = 0; i < 110; i++) {
      vm.updateDriving(1 / 60, makeInput({ moveZ: 1, sprint: true }), true);
      dynamicProps.update(1 / 60, vm.getVehicles());
    }
    const palletDisplacement = heavyPallet.position.distanceTo(new THREE.Vector3(24.0, 0, 42.5));
    expect(heavyPallet.hitCount).toBeGreaterThanOrEqual(1);
    expect(palletDisplacement).toBeGreaterThan(0.4);
    expect(coneDisplacement).toBeGreaterThan(palletDisplacement);
    expect(Number.isFinite(cone.position.x)).toBe(true);
    expect(Number.isFinite(heavyPallet.position.z)).toBe(true);
  });
});
