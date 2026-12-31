import * as THREE from 'three';
import { CAMERA_CONFIG } from '../config/constants';
import type { InputState } from '../core/InputManager';
import type { CollisionManager } from '../world/CollisionManager';

/**
 * Over-the-shoulder aim framing. The pivot (crosshair centre) sits right (or left
 * when shoulder-swapped) of and above Kfir, so his body never blocks the crosshair:
 * at 2.15m with a 0.82m shoulder offset his centre projects ~0.46 NDC off-centre.
 * Aim ray is the camera centre ray (getGazeRay), i.e. exactly through the crosshair.
 */
export const AIM_CAMERA = {
  distance: 2.15,
  pivotHeight: 1.68,
  shoulderOffset: 0.82,
  fov: 48,
  sensitivityScale: 0.62,
} as const;

/** Low-ready over-the-shoulder framing when pistol is drawn without ADS. */
export const COMBAT_READY_CAMERA = {
  distance: 3.35,
  pivotHeight: 1.56,
  shoulderOffset: 0.42,
  fov: 57,
  sensitivityScale: 0.92,
} as const;

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Third-person orbital camera with 3-tier over-the-shoulder aiming, dynamic
 * wall-aware shoulder clearance & auto-flip, strafe look-ahead, pitch framing
 * compensation, decoupled player-position smoothing, and wall-collision raycasting.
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
  private activeSensitivityScale = 1;
  private preferredShoulderSide: 1 | -1 = 1;
  private autoShoulderSide: 1 | -1 = 1;
  private blendedShoulderSign = 1;
  private wallClampFactor = 1;
  private resolvedLateralOffset = 0;
  private dynamicStrafeOffset = 0;
  private dynamicPitchDistDelta = 0;
  private dynamicPitchHeightDelta = 0;
  private shakeImpulse = 0;
  private pitchKick = 0;
  private shakePhase = 0;
  private readonly smoothedPlayerPos = new THREE.Vector3();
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

  /** Toggles preferred shoulder side (1 = right, -1 = left) and returns the new side. */
  toggleShoulderSide(): 1 | -1 {
    this.preferredShoulderSide = this.preferredShoulderSide === 1 ? -1 : 1;
    this.autoShoulderSide = this.preferredShoulderSide;
    return this.preferredShoulderSide;
  }

  setShoulderSide(side: 1 | -1): void {
    this.preferredShoulderSide = side;
    this.autoShoulderSide = side;
  }

  getShoulderSide(): 1 | -1 {
    return this.autoShoulderSide;
  }

  /** Current resolved signed lateral offset (positive right, negative left, 0 hip exploration). */
  getShoulderOffset(): number {
    return this.resolvedLateralOffset;
  }

  getLookSensitivityScale(): number {
    return this.activeSensitivityScale;
  }

  getDynamicOffset(): { lateral: number; vertical: number; distanceDelta: number } {
    return {
      lateral: this.resolvedLateralOffset,
      vertical: this.dynamicPitchHeightDelta,
      distanceDelta: this.dynamicPitchDistDelta,
    };
  }

  /** Applies mouse yaw/pitch rotation scaled by the active aim sensitivity multiplier. */
  applyLookDelta(lookDeltaX: number, lookDeltaY: number): void {
    if (lookDeltaX === 0 && lookDeltaY === 0) return;
    const sens = CAMERA_CONFIG.sensitivity * this.activeSensitivityScale;
    this.yaw -= lookDeltaX * sens;
    this.pitch = THREE.MathUtils.clamp(
      this.pitch + lookDeltaY * sens,
      CAMERA_CONFIG.minPitch,
      CAMERA_CONFIG.maxPitch,
    );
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
    weaponDrawn = false,
  ): void {
    const safeDt = Math.max(0, dt);
    this.applyLookDelta(input.lookDeltaX, input.lookDeltaY);

    // Smooth in/out across exploration -> combat-ready -> ADS
    const modeBlend = 1 - Math.exp(-9 * safeDt);
    const targetDistLimit = isAiming
      ? AIM_CAMERA.distance
      : weaponDrawn
        ? COMBAT_READY_CAMERA.distance
        : CAMERA_CONFIG.distance;
    const targetPivotH = isAiming
      ? AIM_CAMERA.pivotHeight
      : weaponDrawn
        ? COMBAT_READY_CAMERA.pivotHeight
        : CAMERA_CONFIG.pivotHeight;
    const targetShoulderMag = isAiming
      ? AIM_CAMERA.shoulderOffset
      : weaponDrawn
        ? COMBAT_READY_CAMERA.shoulderOffset
        : 0;
    const targetFov = isAiming
      ? AIM_CAMERA.fov
      : weaponDrawn
        ? COMBAT_READY_CAMERA.fov
        : isSprinting
          ? 63.5
          : 60;
    const targetSens = isAiming
      ? AIM_CAMERA.sensitivityScale
      : weaponDrawn
        ? COMBAT_READY_CAMERA.sensitivityScale
        : 1.0;

    this.activeDistanceLimit += (targetDistLimit - this.activeDistanceLimit) * modeBlend;
    this.activePivotHeight += (targetPivotH - this.activePivotHeight) * modeBlend;
    this.activeShoulderOffset += (targetShoulderMag - this.activeShoulderOffset) * modeBlend;
    this.activeSensitivityScale += (targetSens - this.activeSensitivityScale) * modeBlend;

    // Subtle dynamic lateral lead while strafing
    const strafeMag = isAiming ? 0.16 : weaponDrawn ? 0.1 : 0.06;
    const targetStrafe = THREE.MathUtils.clamp(input.moveX, -1, 1) * strafeMag;
    const strafeBlend = 1 - Math.exp(-6.5 * safeDt);
    this.dynamicStrafeOffset += (targetStrafe - this.dynamicStrafeOffset) * strafeBlend;

    // Pitch framing compensation with deadzone around resting angle (0.24)
    let targetPitchDist = 0;
    let targetPitchHeight = 0;
    if (this.pitch < -0.05) {
      const tUp = Math.min(1, (-0.05 - this.pitch) / 0.4);
      targetPitchDist = -0.22 * tUp;
      targetPitchHeight = -0.05 * tUp;
    } else if (this.pitch > 0.3) {
      const tDown = Math.min(1, (this.pitch - 0.3) / 0.75);
      targetPitchDist = -0.1 * tDown;
      targetPitchHeight = 0.12 * tDown;
    }
    const pitchBlend = 1 - Math.exp(-8 * safeDt);
    this.dynamicPitchDistDelta += (targetPitchDist - this.dynamicPitchDistDelta) * pitchBlend;
    this.dynamicPitchHeightDelta += (targetPitchHeight - this.dynamicPitchHeightDelta) * pitchBlend;

    if (Math.abs(targetFov - this.activeFov) > 0.05) {
      this.activeFov += (targetFov - this.activeFov) * modeBlend;
      this.camera.fov = this.activeFov;
      this.camera.updateProjectionMatrix();
    }

    this.applyCameraFrame(
      safeDt,
      playerPosition,
      this.activePivotHeight + this.dynamicPitchHeightDelta,
      Math.max(CAMERA_CONFIG.minDistance, this.activeDistanceLimit + this.dynamicPitchDistDelta),
      this.activeShoulderOffset,
      isAiming,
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
    this.activeShoulderOffset += (0 - this.activeShoulderOffset) * modeBlend;
    this.activeSensitivityScale += (1 - this.activeSensitivityScale) * modeBlend;
    this.dynamicStrafeOffset += (0 - this.dynamicStrafeOffset) * modeBlend;
    this.dynamicPitchDistDelta += (0 - this.dynamicPitchDistDelta) * modeBlend;
    this.dynamicPitchHeightDelta += (0 - this.dynamicPitchHeightDelta) * modeBlend;

    this.applyCameraFrame(dt, vehiclePosition, this.activePivotHeight, this.activeDistanceLimit, 0, false);
  }

  private probeLateralClearance(
    centerPivot: THREE.Vector3,
    right: THREE.Vector3,
    signedDistance: number,
  ): number {
    const absDist = Math.abs(signedDistance);
    if (absDist < 1e-4) return 1;
    const target = centerPivot.clone().addScaledVector(right, signedDistance);
    const hit = this.collision.raycastCamera(
      centerPivot,
      target,
      CAMERA_CONFIG.collisionPadding,
      0,
    );
    return THREE.MathUtils.clamp(hit.distanceTo(centerPivot) / absDist, 0, 1);
  }

  private applyCameraFrame(
    dt: number,
    targetPosition: THREE.Vector3,
    pivotHeight: number,
    desiredDistance: number,
    shoulderMag = 0,
    isAiming = false,
  ): void {
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));

    if (this.returnActive) {
      const targetPivot = new THREE.Vector3(
        targetPosition.x,
        targetPosition.y + pivotHeight,
        targetPosition.z,
      );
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
      this.smoothedPlayerPos.copy(targetPosition);
      this.resolvedLateralOffset = 0;
      this.camera.lookAt(this.smoothedPivot);

      if (this.returnElapsed >= this.returnDuration) {
        this.returnActive = false;
        this.initialized = true;
      }
      return;
    }

    // Decouple player position smoothing from camera yaw orbit to eliminate rotational rubber-banding
    if (!this.initialized) {
      this.smoothedPlayerPos.copy(targetPosition);
      this.initialized = true;
    } else {
      const followRate = isAiming ? 18 : CAMERA_CONFIG.followSmoothness;
      const followBlend = 1 - Math.exp(-followRate * dt);
      this.smoothedPlayerPos.lerp(targetPosition, followBlend);
    }

    const centerPivot = new THREE.Vector3(
      this.smoothedPlayerPos.x,
      this.smoothedPlayerPos.y + pivotHeight,
      this.smoothedPlayerPos.z,
    );

    // Wall-aware dynamic shoulder clearance with hysteresis auto-swap while aiming
    if (shoulderMag > 0.05) {
      if (isAiming) {
        const prefClearance = this.probeLateralClearance(
          centerPivot,
          right,
          this.preferredShoulderSide * shoulderMag,
        );
        const oppClearance = this.probeLateralClearance(
          centerPivot,
          right,
          -this.preferredShoulderSide * shoulderMag,
        );
        if (this.autoShoulderSide === this.preferredShoulderSide) {
          if (prefClearance < 0.48 && oppClearance > 0.78) {
            this.autoShoulderSide = this.preferredShoulderSide === 1 ? -1 : 1;
          }
        } else if (prefClearance > 0.72) {
          this.autoShoulderSide = this.preferredShoulderSide;
        }
      } else {
        this.autoShoulderSide = this.preferredShoulderSide;
      }
    } else {
      this.autoShoulderSide = this.preferredShoulderSide;
    }

    const signBlend = 1 - Math.exp(-11 * dt);
    this.blendedShoulderSign += (this.autoShoulderSide - this.blendedShoulderSign) * signBlend;

    const desiredLateral = shoulderMag * this.blendedShoulderSign + this.dynamicStrafeOffset;

    let targetWallRatio = 1;
    if (Math.abs(desiredLateral) > 0.005) {
      targetWallRatio = this.probeLateralClearance(centerPivot, right, desiredLateral);
    }
    const clampRate = targetWallRatio < this.wallClampFactor ? 26 : 10;
    const clampBlend = 1 - Math.exp(-clampRate * dt);
    this.wallClampFactor += (targetWallRatio - this.wallClampFactor) * clampBlend;
    this.resolvedLateralOffset = desiredLateral * this.wallClampFactor;

    const activePivot = centerPivot.clone().addScaledVector(right, this.resolvedLateralOffset);
    this.smoothedPivot.copy(activePivot);

    // Offset from pivot: behind player along +Z when yaw = 0
    const effectivePitch = THREE.MathUtils.clamp(
      this.pitch + this.pitchKick,
      CAMERA_CONFIG.minPitch,
      CAMERA_CONFIG.maxPitch,
    );
    const horizDist = desiredDistance * Math.cos(effectivePitch);
    const vertOffset = desiredDistance * Math.sin(effectivePitch);

    const idealPos = new THREE.Vector3(
      activePivot.x + Math.sin(this.yaw) * horizDist,
      activePivot.y + vertOffset,
      activePivot.z + Math.cos(this.yaw) * horizDist,
    );

    const clampedPos = this.collision.raycastCamera(
      activePivot,
      idealPos,
      CAMERA_CONFIG.collisionPadding,
      CAMERA_CONFIG.minDistance,
    );

    const targetDist = clampedPos.distanceTo(activePivot);
    const speed =
      targetDist < this.currentDistance
        ? CAMERA_CONFIG.inwardSnapSpeed
        : CAMERA_CONFIG.outwardRecoverSpeed;
    const distBlend = 1 - Math.exp(-speed * dt);
    this.currentDistance += (targetDist - this.currentDistance) * distBlend;

    const forward = activePivot.clone().sub(idealPos).normalize();
    const backDir = forward.clone().negate();
    this.camera.position.copy(activePivot).addScaledVector(backDir, this.currentDistance);

    if (this.shakeImpulse > 0.0005 || Math.abs(this.pitchKick) > 0.0005) {
      const safeDt = Math.max(0, Math.min(dt, 0.1));
      this.shakePhase += safeDt * 58;
      const shakeX = Math.sin(this.shakePhase * 1.13) * this.shakeImpulse * 0.45;
      const shakeY = Math.cos(this.shakePhase * 1.71) * this.shakeImpulse * 0.35;
      this.camera.position.x += right.x * shakeX;
      this.camera.position.z += right.z * shakeX;
      this.camera.position.y += shakeY;

      const decay = Math.exp(-16 * safeDt);
      this.shakeImpulse *= decay;
      this.pitchKick *= decay;
      if (this.shakeImpulse < 0.0005) this.shakeImpulse = 0;
      if (Math.abs(this.pitchKick) < 0.0005) this.pitchKick = 0;
    }

    // Look parallel to the unshaken forward vector so recoil translates without twisting backward
    this.camera.lookAt(this.camera.position.clone().addScaledVector(forward, 10));
  }

  /** Places the camera for a scripted cinematic shot and resets follow smoothing afterward. */
  applyCinematic(position: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.returnActive = false;
    this.camera.position.copy(position);
    this.smoothedPivot.copy(lookAt);
    this.camera.lookAt(lookAt);
    this.resolvedLateralOffset = 0;
    this.wallClampFactor = 1;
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
    this.resolvedLateralOffset = 0;
    this.wallClampFactor = 1;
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
    this.wallClampFactor = 1;
    this.resolvedLateralOffset = 0;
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
    this.wallClampFactor = 1;
    this.resolvedLateralOffset = 0;
    this.dynamicStrafeOffset = 0;
    this.dynamicPitchDistDelta = 0;
    this.dynamicPitchHeightDelta = 0;
    this.autoShoulderSide = this.preferredShoulderSide;
    this.blendedShoulderSign = this.preferredShoulderSide;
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
