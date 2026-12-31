import * as THREE from 'three';
import { CAMERA_CONFIG } from '../config/constants';
import type { InputState } from '../core/InputManager';
import type { CollisionManager } from '../world/CollisionManager';

/**
 * Over-the-shoulder aim framing. The pivot (crosshair centre) sits right of
 * and above Kfir, so his body renders left/down of centre and never blocks
 * the crosshair: at 2.15m with a 0.82m shoulder offset his centre projects
 * ~0.46 NDC left of centre, head below centre via the raised pivot. The
 * old 0.55m/2.35m framing left his head/arm over the crosshair. Aim ray is
 * the camera centre ray (getGazeRay), i.e. exactly through the crosshair.
 */
export const AIM_CAMERA = {
  distance: 2.15,
  pivotHeight: 1.68,
  shoulderOffset: 0.82,
  fov: 50,
} as const;

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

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
  private shakeImpulse = 0;
  private pitchKick = 0;
  private shakePhase = 0;
  private readonly smoothedPivot = new THREE.Vector3();
  private initialized = false;

  // Smooth return-to-gameplay blend state (after dialogue / cutscene / minigame)
  private returnActive = false;
  private returnElapsed = 0;
  private returnDuration = 0.6;
  private readonly returnStartPos = new THREE.Vector3();
  private readonly returnStartLookAt = new THREE.Vector3();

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

  /** Current blended shoulder offset (0 hip-fire, AIM_CAMERA.shoulderOffset aiming). */
  getShoulderOffset(): number {
    return this.activeShoulderOffset;
  }

  /** Triggers a short damped camera recoil/impact shake and optional upward pitch kick. */
  addImpulse(shakeStrength: number, pitchKick = 0): void {
    if (!Number.isFinite(shakeStrength) || !Number.isFinite(pitchKick)) return;
    this.shakeImpulse = Math.min(0.18, this.shakeImpulse + Math.max(0, shakeStrength));
    this.pitchKick = THREE.MathUtils.clamp(this.pitchKick + pitchKick, -0.06, 0.08);
  }

  getCollision(): CollisionManager {
    return this.collision;
  }

  /** Returns the camera's exact current world position and lookAt target. */
  getCurrentPose(): { position: THREE.Vector3; lookAt: THREE.Vector3 } {
    return {
      position: this.camera.position.clone(),
      lookAt: this.smoothedPivot.clone(),
    };
  }

  isReturning(): boolean {
    return this.returnActive;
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

  update(
    dt: number,
    playerPosition: THREE.Vector3,
    input: InputState,
    isAiming = false,
    isSprinting = false,
  ): void {
    // Rotate camera from mouse deltas
    this.yaw -= input.lookDeltaX * CAMERA_CONFIG.sensitivity;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + input.lookDeltaY * CAMERA_CONFIG.sensitivity,
      CAMERA_CONFIG.minPitch,
      CAMERA_CONFIG.maxPitch,
    );

    // Smooth in/out: exponential blend settles in ~0.35s without a snap.
    const modeBlend = 1 - Math.exp(-9 * dt);
    const targetDistLimit = isAiming ? AIM_CAMERA.distance : CAMERA_CONFIG.distance;
    const targetPivotH = isAiming ? AIM_CAMERA.pivotHeight : CAMERA_CONFIG.pivotHeight;
    const targetShoulder = isAiming ? AIM_CAMERA.shoulderOffset : 0;
    const targetFov = isAiming ? AIM_CAMERA.fov : isSprinting ? 63.5 : 60;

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

    if (this.returnActive) {
      const horizDist = desiredDistance * Math.cos(this.pitch);
      const vertOffset = desiredDistance * Math.sin(this.pitch);

      const idealPos = new THREE.Vector3(
        targetPivot.x + Math.sin(this.yaw) * horizDist,
        targetPivot.y + vertOffset,
        targetPivot.z + Math.cos(this.yaw) * horizDist,
      );

      const clampedPos = this.collision.raycastCamera(
        targetPivot,
        idealPos,
        CAMERA_CONFIG.collisionPadding,
        CAMERA_CONFIG.minDistance,
      );
      const targetDist = clampedPos.distanceTo(targetPivot);
      this.currentDistance = targetDist;

      const dir = idealPos.clone().sub(targetPivot).normalize();
      const finalFollowPos = targetPivot.clone().addScaledVector(dir, targetDist);

      this.returnElapsed = Math.min(this.returnDuration, this.returnElapsed + Math.max(0.001, dt));
      const alpha = easeInOutCubic(this.returnElapsed / this.returnDuration);

      this.camera.position.lerpVectors(this.returnStartPos, finalFollowPos, alpha);
      this.smoothedPivot.lerpVectors(this.returnStartLookAt, targetPivot, alpha);
      this.camera.lookAt(this.smoothedPivot);

      if (this.returnElapsed >= this.returnDuration) {
        this.returnActive = false;
        this.initialized = true;
      }
      return;
    }

    if (!this.initialized) {
      this.smoothedPivot.copy(targetPivot);
      this.initialized = true;
    } else {
      const followBlend = 1 - Math.exp(-CAMERA_CONFIG.followSmoothness * dt);
      this.smoothedPivot.lerp(targetPivot, followBlend);
    }

    // Offset from pivot: behind player along +Z when yaw = 0
    const effectivePitch = THREE.MathUtils.clamp(
      this.pitch + this.pitchKick,
      CAMERA_CONFIG.minPitch,
      CAMERA_CONFIG.maxPitch,
    );
    const horizDist = desiredDistance * Math.cos(effectivePitch);
    const vertOffset = desiredDistance * Math.sin(effectivePitch);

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

    if (this.shakeImpulse > 0.0005 || Math.abs(this.pitchKick) > 0.0005) {
      const safeDt = Math.max(0, Math.min(dt, 0.1));
      this.shakePhase += safeDt * 58;
      const shakeX = Math.sin(this.shakePhase * 1.13) * this.shakeImpulse * 0.45;
      const shakeY = Math.cos(this.shakePhase * 1.71) * this.shakeImpulse * 0.35;
      const rightVecX = Math.cos(this.yaw);
      const rightVecZ = -Math.sin(this.yaw);
      this.camera.position.x += rightVecX * shakeX;
      this.camera.position.z += rightVecZ * shakeX;
      this.camera.position.y += shakeY;

      const decay = Math.exp(-16 * safeDt);
      this.shakeImpulse *= decay;
      this.pitchKick *= decay;
      if (this.shakeImpulse < 0.0005) this.shakeImpulse = 0;
      if (Math.abs(this.pitchKick) < 0.0005) this.pitchKick = 0;
    }

    this.camera.lookAt(this.smoothedPivot);
  }

  /** Places the camera for a scripted cinematic shot and resets follow smoothing afterward. */
  applyCinematic(position: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.returnActive = false;
    this.camera.position.copy(position);
    this.smoothedPivot.copy(lookAt);
    this.camera.lookAt(lookAt);
    this.initialized = false;
  }

  /**
   * Smoothly interpolates the camera toward a cinematic shot position and target.
   */
  smoothCinematic(dt: number, position: THREE.Vector3, lookAt: THREE.Vector3, speed = 12): void {
    this.returnActive = false;
    const blend = 1 - Math.exp(-speed * Math.max(0.001, dt));
    this.camera.position.lerp(position, blend);
    this.smoothedPivot.lerp(lookAt, blend);
    this.camera.lookAt(this.smoothedPivot);
    this.initialized = false;
  }

  /** Smoothly blends a cinematic camera back into its normal player-follow frame. */
  smoothToFollow(dt: number, playerPosition: THREE.Vector3, input: InputState): void {
    this.returnActive = false;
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
   * Smoothly glides the camera back from its current cinematic/dialogue pose
   * into the normal third-person follow camera over `durationSec` seconds.
   */
  beginSmoothReturn(facingYaw?: number, durationSec = 0.62): void {
    this.returnStartPos.copy(this.camera.position);
    this.returnStartLookAt.copy(this.smoothedPivot);
    if (facingYaw !== undefined) {
      this.yaw = facingYaw + Math.PI;
      this.pitch = 0.24;
      this.currentDistance = CAMERA_CONFIG.distance;
    }
    this.returnActive = true;
    this.returnElapsed = 0;
    this.returnDuration = Math.max(0.05, durationSec);
    this.initialized = true;
  }

  /**
   * Restores the follow camera behind a character facing `facingYaw`.
   * Character local forward is +Z, and camera yaw 0 sits on +Z, so behind is facingYaw + PI.
   * facingYaw 0 → camera yaw PI → camera south of the player, looking north.
   */
  snapBehind(facingYaw: number): void {
    this.returnActive = false;
    this.yaw = facingYaw + Math.PI;
    this.pitch = 0.24;
    this.currentDistance = CAMERA_CONFIG.distance;
    this.initialized = false;
  }

  /** Smoothly frames the Steak Master 3D skillet while active. */
  focusStation(dt: number, stationPos: THREE.Vector3): void {
    this.returnActive = false;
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
