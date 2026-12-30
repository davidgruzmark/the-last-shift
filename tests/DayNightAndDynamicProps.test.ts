import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { SoundEffects } from '../src/audio/SoundEffects';
import { SurveillanceCameraSystem } from '../src/camera/SurveillanceCameraSystem';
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

    const hemiLight = world.root.children.find(
      (child): child is THREE.HemisphereLight =>
        (child as THREE.HemisphereLight).isHemisphereLight === true,
    )!;
    expect(hemiLight).toBeDefined();

    // Switch to Night mode
    world.setTimeOfDay('night');
    for (let i = 0; i < 60; i++) {
      world.updateAtmosphere(1 / 30, 'Parking Lot', scene);
    }
    expect(world.getTimeOfDay()).toBe('night');
    expect(world.dayNight.getNightFactor()).toBeGreaterThan(0.95);
    expect(world.sunLight.intensity).toBeCloseTo(0.76, 1);
    expect(hemiLight.intensity).toBeCloseTo(0.78, 1);
    expect(world.sunLight.intensity).toBeLessThan(daySunOutdoors * 0.7);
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

    // Control Room preserves readable dark-ops lighting even during Night
    for (let i = 0; i < 60; i++) {
      world.updateAtmosphere(1 / 30, 'Control Room', scene);
    }
    expect(world.sunLight.intensity).toBeCloseTo(0.32, 1);
    expect(hemiLight.intensity).toBeCloseTo(0.58, 1);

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

  it('keeps stairwell ambience silent without creating or playing white noise', () => {
    const startSpy = vi.fn();
    const stopSpy = vi.fn();
    const disconnectSpy = vi.fn();
    const setTargetSpy = vi.fn();
    const createBufferSourceSpy = vi.fn(() => ({
      buffer: null,
      loop: false,
      connect: vi.fn(),
      start: startSpy,
      stop: stopSpy,
      disconnect: disconnectSpy,
    }));

    class MockAudioContext {
      state = 'running';
      currentTime = 0;
      sampleRate = 44100;
      destination = {};
      createGain() {
        return {
          gain: { setTargetAtTime: setTargetSpy, setValueAtTime: vi.fn() },
          connect: vi.fn(),
        };
      }
      createBuffer(_channels: number, length: number) {
        const data = new Float32Array(length);
        return { getChannelData: () => data };
      }
      createBufferSource() {
        return createBufferSourceSpy();
      }
      createBiquadFilter() {
        return {
          type: 'lowpass',
          frequency: { value: 0 },
          connect: vi.fn(),
        };
      }
    }

    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { AudioContext: MockAudioContext };

    try {
      const localSfx = new SoundEffects();
      // Starting directly in stairs must not create or start any noise buffer
      localSfx.setAmbience('stairs');
      expect(createBufferSourceSpy).not.toHaveBeenCalled();
      expect(startSpy).not.toHaveBeenCalled();

      // Transitioning from store -> stairs must stop the store loop and not start stairs noise
      localSfx.setAmbience('store');
      expect(createBufferSourceSpy).toHaveBeenCalledTimes(1);
      expect(startSpy).toHaveBeenCalledTimes(1);

      localSfx.setAmbience('stairs');
      expect(stopSpy).toHaveBeenCalledTimes(1);
      expect(disconnectSpy).toHaveBeenCalledTimes(1);
      expect(createBufferSourceSpy).toHaveBeenCalledTimes(1);
      expect(setTargetSpy).toHaveBeenLastCalledWith(0.0001, 0, 0.08);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });

  it('temporarily exposes CCTV wall monitor feeds cleanly (especially daytime Parking Lot) and restores Control Room lighting', () => {
    const surveillance = new SurveillanceCameraSystem();
    const hemi = new THREE.HemisphereLight(0x112233, 0x223344, 0.58);
    const sun = new THREE.DirectionalLight(0x334455, 0.32);
    const scene = new THREE.Scene();

    const capturedPerFeed: Array<{ hemi: number; sun: number }> = [];
    const mockRenderer = {
      shadowMap: { autoUpdate: true },
      getRenderTarget: () => null,
      setRenderTarget: vi.fn(),
      clear: vi.fn(),
      render: vi.fn(() => {
        capturedPerFeed.push({ hemi: hemi.intensity, sun: sun.intensity });
      }),
    } as unknown as THREE.WebGLRenderer;

    surveillance.updateWallMonitors(0.016, mockRenderer, scene, true, false, { hemi, sun }, false);

    expect(capturedPerFeed.length).toBe(4);
    // Feed 0 (Showroom): bright indoor lighting
    expect(capturedPerFeed[0].hemi).toBeCloseTo(0.96, 2);
    expect(capturedPerFeed[0].sun).toBeCloseTo(1.15, 2);
    // Feed 1 (Parking Lot): bright daytime outdoor lighting
    expect(capturedPerFeed[1].hemi).toBeCloseTo(1.05, 2);
    expect(capturedPerFeed[1].sun).toBeCloseTo(1.35, 2);

    // Exact Control Room lighting is restored after rendering
    expect(hemi.intensity).toBeCloseTo(0.58, 4);
    expect(sun.intensity).toBeCloseTo(0.32, 4);
    expect(hemi.color.getHex()).toBe(0x112233);
    expect(hemi.groundColor.getHex()).toBe(0x223344);
    expect(sun.color.getHex()).toBe(0x334455);

    // Night mode Parking Lot uses lit night outdoor CCTV exposure
    capturedPerFeed.length = 0;
    const nightSurv = new SurveillanceCameraSystem();
    nightSurv.updateWallMonitors(0.016, mockRenderer, scene, true, false, { hemi, sun }, true);
    expect(capturedPerFeed[1].hemi).toBeCloseTo(0.82, 2);
    expect(capturedPerFeed[1].sun).toBeCloseTo(0.78, 2);
    expect(hemi.intensity).toBeCloseTo(0.58, 4);
    expect(sun.intensity).toBeCloseTo(0.32, 4);
  });
});
