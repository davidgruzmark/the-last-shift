import * as THREE from 'three';
import { CAMERA_CONFIG } from '../config/constants';
import type { InputState } from '../core/InputManager';
import type { CollisionManager } from '../world/CollisionManager';

/**
 * Third-person orbital camera with smooth target tracking, mouse yaw/pitch control,
 * and wall-collision raycasting to prevent clipping through walls.
 */
export class ThirdPersonCamera {
  readonly camera: THREE.PerspectiveCamera;
  private yaw = 0; // Starts behind Kfir looking toward -Z (the CCTV console)
  private pitch = 0.24;
  private currentDistance: number = CAMERA_CONFIG.distance;
  private activeDistanceLimit: number = CAMERA_CONFIG.distance;
  private activePivotHeight: number = CAMERA_CONFIG.pivotHeight;
  private activeShoulderOffset = 0;
  private activeFov = 60;
  private readonly smoothedPivot = new THREE.Vector3();
  private initialized = false;

  private readonly collision: CollisionManager;

  constructor(aspect: number, collision: CollisionManager) {
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.2, 290);
    this.collision = collision;
  }

  getYaw(): number {
    return this.yaw;
  }

  getPitch(): number {
    return this.pitch;
  }

  getCurrentDistance(): number {
    return this.currentDistance;
  }

  getGazeRay(): { origin: THREE.Vector3; direction: THREE.Vector3 } {
    this.camera.updateMatrixWorld();
    const direction = new THREE.Vector3();
    this.camera.getWorldDirection(direction);
    return {
      origin: this.camera.position.clone(),
      direction,
    };
  }

  setAspect(aspect: number): void {
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number, playerPosition: THREE.Vector3, input: InputState, isAiming = false): void {
    // Rotate camera from mouse deltas
    this.yaw -= input.lookDeltaX * CAMERA_CONFIG.sensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + input.lookDeltaY * CAMERA_CONFIG.sensitivity,
      CAMERA_CONFIG.minPitch,
      CAMERA_CONFIG.maxPitch,
    );

    const modeBlend = 1 - Math.exp(-10 * dt);
    const targetDistLimit = isAiming ? 2.35 : CAMERA_CONFIG.distance;
    const targetPivotH = isAiming ? 1.56 : CAMERA_CONFIG.pivotHeight;
    const targetShoulder = isAiming ? 0.55 : 0;
    const targetFov = isAiming ? 48 : 60;

    this.activeDistanceLimit += (targetDistLimit - this.activeDistanceLimit) * modeBlend;
    this.activePivotHeight += (targetPivotH - this.activePivotHeight) * modeBlend;
    this.activeShoulderOffset += (targetShoulder - this.activeShoulderOffset) * modeBlend;

    if (Math.abs(targetFov - this.activeFov) > 0.05) {
      this.activeFov += (targetFov - this.activeFov) * modeBlend;
      this.camera.fov = this.activeFov;
      this.camera.updateProjectionMatrix();
    }

    this.applyCameraFrame(
      dt,
      playerPosition,
      this.activePivotHeight,
      this.activeDistanceLimit,
      this.activeShoulderOffset,
    );
  }

  /**
   * Dedicated third-person driving camera that follows smoothly behind the vehicle,
   * adjusts naturally during turns, allows optional mouse look, and prevents wall clipping.
   */
  updateDriving(
    dt: number,
    vehiclePosition: THREE.Vector3,
    vehicleYaw: number,
    vehicleSpeed: number,
    input: InputState,
  ): void {
    const manualLook = Math.abs(input.lookDeltaX) > 0.01 || Math.abs(input.lookDeltaY) > 0.01;
    if (manualLook) {
      this.yaw -= input.lookDeltaX * CAMERA_CONFIG.sensitivity;
      this.pitch = THREE.MathUtils.clamp(
        this.pitch + input.lookDeltaY * CAMERA_CONFIG.sensitivity,
        -0.1,
        0.75,
      );
    } else {
      // Gently align behind the vehicle (+PI offsets from +Z vehicle heading to camera behind car)
      const desiredYaw = vehicleYaw + Math.PI;
      let diff = desiredYaw - this.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      const alignRate = Math.abs(vehicleSpeed) > 0.6 ? 5.2 : 3.2;
      this.yaw += diff * (1 - Math.exp(-alignRate * dt));

      const targetPitch = 0.27;
      this.pitch += (targetPitch - this.pitch) * (1 - Math.exp(-5.0 * dt));
    }

    const modeBlend = 1 - Math.exp(-7 * dt);
    const speedZoom = Math.min(1.1, Math.abs(vehicleSpeed) * 0.05);
    const targetDist = 6.7 + speedZoom;
    this.activeDistanceLimit += (targetDist - this.activeDistanceLimit) * modeBlend;
    this.activePivotHeight += (1.75 - this.activePivotHeight) * modeBlend;

    this.applyCameraFrame(dt, vehiclePosition, this.activePivotHeight, this.activeDistanceLimit);
  }

  private applyCameraFrame(
    dt: number,
    targetPosition: THREE.Vector3,
    pivotHeight: number,
    desiredDistance: number,
    shoulderRightOffset = 0,
  ): void {
    const rightX = Math.cos(this.yaw) * shoulderRightOffset;
    const rightZ = -Math.sin(this.yaw) * shoulderRightOffset;
    const targetPivot = new THREE.Vector3(
      targetPosition.x + rightX,
      targetPosition.y + pivotHeight,
      targetPosition.z + rightZ,
    );

    if (!this.initialized) {
      this.smoothedPivot.copy(targetPivot);
      this.initialized = true;
    } else {
      const followBlend = 1 - Math.exp(-CAMERA_CONFIG.followSmoothness * dt);
      this.smoothedPivot.lerp(targetPivot, followBlend);
    }

    // Offset from pivot: behind player along +Z when yaw = 0
    const horizDist = desiredDistance * Math.cos(this.pitch);
    const vertOffset = desiredDistance * Math.sin(this.pitch);

    const idealPos = new THREE.Vector3(
      this.smoothedPivot.x + Math.sin(this.yaw) * horizDist,
      this.smoothedPivot.y + vertOffset,
      this.smoothedPivot.z + Math.cos(this.yaw) * horizDist,
    );

    const clampedPos = this.collision.raycastCamera(
      this.smoothedPivot,
      idealPos,
      CAMERA_CONFIG.collisionPadding,
      CAMERA_CONFIG.minDistance,
    );

    const targetDist = clampedPos.distanceTo(this.smoothedPivot);
    const speed =
      targetDist < this.currentDistance
        ? CAMERA_CONFIG.inwardSnapSpeed
        : CAMERA_CONFIG.outwardRecoverSpeed;
    const distBlend = 1 - Math.exp(-speed * dt);
    this.currentDistance += (targetDist - this.currentDistance) * distBlend;

    const dir = idealPos.clone().sub(this.smoothedPivot).normalize();
    this.camera.position.copy(this.smoothedPivot).addScaledVector(dir, this.currentDistance);
    this.camera.lookAt(this.smoothedPivot);
  }

  /** Places the camera for a scripted cinematic shot and resets follow smoothing afterward. */
  applyCinematic(position: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.camera.position.copy(position);
    this.smoothedPivot.copy(lookAt);
    this.camera.lookAt(lookAt);
    this.initialized = false;
  }

  /**
   * Smoothly interpolates the camera toward a cinematic shot position and target.
   */
  smoothCinematic(dt: number, position: THREE.Vector3, lookAt: THREE.Vector3, speed = 12): void {
    const blend = 1 - Math.exp(-speed * Math.max(0.001, dt));
    this.camera.position.lerp(position, blend);
    this.smoothedPivot.lerp(lookAt, blend);
    this.camera.lookAt(this.smoothedPivot);
    this.initialized = false;
  }

  /** Smoothly blends a cinematic camera back into its normal player-follow frame. */
  smoothToFollow(dt: number, playerPosition: THREE.Vector3, input: InputState): void {
    const fromPosition = this.camera.position.clone();
    const fromLookAt = this.smoothedPivot.clone();
    this.update(dt, playerPosition, input);
    const targetPosition = this.camera.position.clone();
    const targetLookAt = this.smoothedPivot.clone();
    const blend = 1 - Math.exp(-7 * Math.max(0.001, dt));
    this.camera.position.copy(fromPosition).lerp(targetPosition, blend);
    this.smoothedPivot.copy(fromLookAt).lerp(targetLookAt, blend);
    this.camera.lookAt(this.smoothedPivot);
    this.initialized = true;
  }

  /**
   * Restores the follow camera behind a character facing `facingYaw`.
   * Character local forward is +Z, and camera yaw 0 sits on +Z, so behind is facingYaw + PI.
   * facingYaw 0 → camera yaw PI → camera south of the player, looking north.
   */
  snapBehind(facingYaw: number): void {
    this.yaw = facingYaw + Math.PI;
    this.pitch = 0.24;
    this.currentDistance = CAMERA_CONFIG.distance;
    this.initialized = false;
  }

  /** Smoothly frames the Steak Master 3D skillet while active. */
  focusStation(dt: number, stationPos: THREE.Vector3): void {
    const blend = 1 - Math.exp(-8.5 * Math.max(0.016, dt));
    const lookTarget = new THREE.Vector3(stationPos.x, stationPos.y + 1.12, stationPos.z);
    const camTarget = new THREE.Vector3(
      stationPos.x + 0.35,
      stationPos.y + 2.05,
      stationPos.z + 1.25,
    );
    this.smoothedPivot.lerp(lookTarget, blend);
    this.camera.position.lerp(camTarget, blend);
    this.camera.lookAt(this.smoothedPivot);
  }
}
