import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  AIM_CAMERA,
  COMBAT_READY_CAMERA,
  ThirdPersonCamera,
} from '../src/camera/ThirdPersonCamera';
import { PLAYER_CONFIG } from '../src/config/constants';
import { PlayerController } from '../src/player/PlayerController';
import { HitscanSystem } from '../src/weapons/HitscanSystem';
import { CollisionManager } from '../src/world/CollisionManager';

const IDLE = {
  moveX: 0,
  moveZ: 0,
  sprint: false,
  jumpPressed: false,
  lookDeltaX: 0,
  lookDeltaY: 0,
};

function project(camera: ThirdPersonCamera, point: THREE.Vector3): THREE.Vector3 {
  camera.camera.updateMatrixWorld();
  return point.clone().project(camera.camera);
}

describe('Over-the-Shoulder Aiming Camera & Dynamic Camera Offset', () => {
  it('blends smoothly across 3 tiers: exploration -> combat-ready -> ADS (offset, FOV, sensitivity)', () => {
    const camera = new ThirdPersonCamera(16 / 9, new CollisionManager());
    const player = new THREE.Vector3(0, 0, 0);
    camera.snapBehind(0);

    for (let i = 0; i < 90; i++) camera.update(1 / 60, player, IDLE, false, false, false);
    expect(camera.getShoulderOffset()).toBeCloseTo(0, 2);
    expect(camera.camera.fov).toBeCloseTo(60, 1);
    expect(camera.getLookSensitivityScale()).toBeCloseTo(1, 2);

    // Drawn low-ready (combat-ready tier)
    for (let i = 0; i < 90; i++) camera.update(1 / 60, player, IDLE, false, false, true);
    expect(camera.getShoulderOffset()).toBeCloseTo(COMBAT_READY_CAMERA.shoulderOffset, 2);
    expect(camera.camera.fov).toBeCloseTo(COMBAT_READY_CAMERA.fov, 1);
    expect(camera.getLookSensitivityScale()).toBeCloseTo(COMBAT_READY_CAMERA.sensitivityScale, 2);

    // Aiming down sights (ADS tier)
    for (let i = 0; i < 90; i++) camera.update(1 / 60, player, IDLE, true, false, true);
    expect(camera.getShoulderOffset()).toBeCloseTo(AIM_CAMERA.shoulderOffset, 2);
    expect(camera.camera.fov).toBeCloseTo(AIM_CAMERA.fov, 1);
    expect(camera.getLookSensitivityScale()).toBeCloseTo(AIM_CAMERA.sensitivityScale, 2);
  });

  it('swaps aim shoulder manually via toggleShoulderSide and places Kfir right of crosshair', () => {
    const camera = new ThirdPersonCamera(16 / 9, new CollisionManager());
    const player = new THREE.Vector3(0, 0, 0);
    camera.snapBehind(0);

    for (let i = 0; i < 90; i++) camera.update(1 / 60, player, IDLE, true, false, true);
    expect(camera.getShoulderSide()).toBe(1);
    expect(camera.getShoulderOffset()).toBeCloseTo(AIM_CAMERA.shoulderOffset, 2);

    const newSide = camera.toggleShoulderSide();
    expect(newSide).toBe(-1);
    for (let i = 0; i < 120; i++) camera.update(1 / 60, player, IDLE, true, false, true);
    expect(camera.getShoulderOffset()).toBeCloseTo(-AIM_CAMERA.shoulderOffset, 2);

    const head = project(camera, new THREE.Vector3(0, 1.55, 0));
    expect(head.x).toBeGreaterThan(0.28);
  });

  it('auto-flips shoulder when tight against a right wall and returns smoothly when clear', () => {
    const collision = new CollisionManager();
    // Place Kfir at (0, 0, 0) facing +Z (facingYaw = 0); right side is -X. Put a wall at x = -0.55..-0.25.
    collision.addBox('right-wall', new THREE.Vector3(-0.55, 0, -4), new THREE.Vector3(-0.25, 3, 4), true);

    const camera = new ThirdPersonCamera(16 / 9, collision);
    const player = new THREE.Vector3(0, 0, 0);
    camera.snapBehind(0);

    for (let i = 0; i < 90; i++) camera.update(1 / 60, player, IDLE, true, false, true);
    expect(camera.getShoulderSide()).toBe(-1);
    expect(camera.getShoulderOffset()).toBeLessThan(-0.6);

    // Move clear of the wall; camera should smoothly return to preferred right shoulder
    player.set(3, 0, 0);
    for (let i = 0; i < 120; i++) camera.update(1 / 60, player, IDLE, true, false, true);
    expect(camera.getShoulderSide()).toBe(1);
    expect(camera.getShoulderOffset()).toBeCloseTo(AIM_CAMERA.shoulderOffset, 2);
  });

  it('clamps shoulder offset when boxed in by walls on both sides', () => {
    const collision = new CollisionManager();
    collision.addBox('left-wall', new THREE.Vector3(-0.6, 0, -4), new THREE.Vector3(-0.32, 3, 4), true);
    collision.addBox('right-wall', new THREE.Vector3(0.32, 0, -4), new THREE.Vector3(0.6, 3, 4), true);

    const camera = new ThirdPersonCamera(16 / 9, collision);
    const player = new THREE.Vector3(0, 0, 0);
    camera.snapBehind(0);
    for (let i = 0; i < 90; i++) camera.update(1 / 60, player, IDLE, true, false, true);
    expect(Math.abs(camera.getShoulderOffset())).toBeLessThan(0.2);
  });

  it('applies dynamic strafe look-ahead offset and pitch compensation', () => {
    const camera = new ThirdPersonCamera(16 / 9, new CollisionManager());
    const player = new THREE.Vector3(0, 0, 0);
    camera.snapBehind(0);

    for (let i = 0; i < 90; i++) {
      camera.update(1 / 60, player, { ...IDLE, moveX: 1 }, true, false, true);
    }
    const rightStrafeOffset = camera.getDynamicOffset().lateral;

    for (let i = 0; i < 90; i++) {
      camera.update(1 / 60, player, { ...IDLE, moveX: -1 }, true, false, true);
    }
    const leftStrafeOffset = camera.getDynamicOffset().lateral;
    expect(rightStrafeOffset).toBeGreaterThan(AIM_CAMERA.shoulderOffset + 0.08);
    expect(leftStrafeOffset).toBeLessThan(AIM_CAMERA.shoulderOffset - 0.08);

    // Looking sharply upward pulls camera closer
    for (let i = 0; i < 90; i++) {
      camera.update(1 / 60, player, { ...IDLE, lookDeltaY: -8 }, true, false, true);
    }
    expect(camera.getDynamicOffset().distanceDelta).toBeLessThan(-0.08);
  });

  it('remains frame-rate independent between 30 Hz and 120 Hz while tracking a moving target', () => {
    const runAt = (dt: number) => {
      const cam = new ThirdPersonCamera(16 / 9, new CollisionManager());
      const player = new THREE.Vector3(0, 0, 0);
      cam.snapBehind(0);
      cam.update(dt, player, IDLE, true, false, true);
      const steps = Math.round(0.5 / dt);
      for (let i = 0; i < steps; i++) {
        player.x += 4.0 * dt;
        cam.update(dt, player, IDLE, true, false, true);
      }
      return cam.camera.position.distanceTo(player);
    };

    const dist30 = runAt(1 / 30);
    const dist120 = runAt(1 / 120);
    expect(Math.abs(dist30 - dist120)).toBeLessThan(0.08);
  });

  it('skips behind-player wall colliders in HitscanSystem when minDistance is passed', () => {
    const collision = new CollisionManager();
    // Wall sits behind player between camera (z=3) and player (z=0), at z=1.5
    collision.addBox('back-wall', new THREE.Vector3(-2, 0, 1.3), new THREE.Vector3(2, 3, 1.7));
    const hitscan = new HitscanSystem(collision);

    let targetHit = false;
    const result = hitscan.fireShot(
      new THREE.Vector3(0, 1.5, 3),
      new THREE.Vector3(0, 0, -1),
      new THREE.Vector3(0.3, 1.4, -0.3),
      [],
      undefined,
      [
        {
          id: 'front-target',
          getWorldCenter: () => new THREE.Vector3(0, 1.4, -4),
          radius: 0.5,
          height: 1.6,
          isShootable: () => true,
          onShotHit: () => {
            targetHit = true;
          },
        },
      ],
      55,
      2.85,
    );

    expect(targetHit).toBe(true);
    expect(result.hitType).toBe('target');
    expect(result.targetId).toBe('front-target');
  });

  it('damps PlayerController speed during ADS even when sprint is held', () => {
    const controller = new PlayerController(new THREE.Vector3(0, 0, 0), new CollisionManager());
    for (let i = 0; i < 60; i++) {
      controller.update(
        1 / 60,
        { ...IDLE, moveZ: 1, sprint: true },
        0,
        Math.PI,
        true,
      );
    }
    expect(controller.getHorizontalSpeed()).toBeLessThanOrEqual(PLAYER_CONFIG.walkSpeed * 0.65);
    expect(controller.getHorizontalSpeed()).toBeGreaterThan(PLAYER_CONFIG.walkSpeed * 0.5);
  });
});
