import type { KfirRig } from '../assets/characters/KfirModel';
import type { PlayerAnimState } from '../core/EventBus';
import type { WeaponState } from '../weapons/WeaponController';

function damp(current: number, target: number, lambda: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

interface GaitConfig {
  strideLength: number;
  legAmp: number;
  armAmp: number;
  armOutward: number;
  forwardLean: number;
  bounce: number;
}

export const GAIT_STRIDE_LENGTHS = {
  walk: 1.05,
  run: 1.32,
  sprint: 1.52,
} as const;

const GAIT_CONFIGS: Record<'walk' | 'run' | 'sprint', GaitConfig> = {
  walk: {
    strideLength: 1.05,
    legAmp: 0.6,
    armAmp: 0.45,
    armOutward: 0.11,
    forwardLean: 0.05,
    bounce: 0.038,
  },
  run: {
    strideLength: 1.32,
    legAmp: 0.84,
    armAmp: 0.72,
    armOutward: 0.16,
    forwardLean: 0.14,
    bounce: 0.065,
  },
  sprint: {
    strideLength: 1.52,
    legAmp: 1.02,
    armAmp: 0.9,
    armOutward: 0.2,
    forwardLean: 0.22,
    bounce: 0.085,
  },
};

export interface WeaponAnimOverlay {
  drawn: boolean;
  state?: WeaponState;
  stateProgress?: number;
  aiming: boolean;
  reloading: boolean;
  recoil: number;
  pitch: number;
}

/**
 * Procedural animation state machine for Kfir's Stylized Low-Poly rig.
 * Locks stride phase to actual ground speed to eliminate foot sliding.
 */
export class PlayerAnimation {
  private cycleTime = 0;
  private keyTurnRemaining = 0;
  private keyTurnDuration = 0.85;
  private readonly rig: KfirRig;

  constructor(rig: KfirRig) {
    this.rig = rig;
  }

  getCycleTime(): number {
    return this.cycleTime;
  }

  playKeyTurnAnimation(durationSec = 0.85): void {
    this.keyTurnDuration = Math.max(0.25, durationSec);
    this.keyTurnRemaining = this.keyTurnDuration;
  }

  isPlayingKeyTurn(): boolean {
    return this.keyTurnRemaining > 0;
  }

  update(
    dt: number,
    state: PlayerAnimState,
    horizontalSpeed: number,
    weaponOverlay?: WeaponAnimOverlay,
  ): void {
    const blend = 16;

    // Knees: bent ~90 degrees when seated/eating so shins drop to the
    // floor; straight otherwise (the gait branch adds its own bend).
    const kneeTarget = state === 'sit' || state === 'eat' ? 1.18 : 0;
    this.rig.leftKnee.rotation.x = damp(this.rig.leftKnee.rotation.x, kneeTarget, blend, dt);
    this.rig.rightKnee.rotation.x = damp(this.rig.rightKnee.rotation.x, kneeTarget, blend, dt);

    if (this.keyTurnRemaining > 0) {
      this.keyTurnRemaining = Math.max(0, this.keyTurnRemaining - dt);
      const p = 1 - this.keyTurnRemaining / this.keyTurnDuration;
      // Raise right arm to lock height and twist wrist to turn key cleanly
      const reach = Math.sin(Math.min(1, p / 0.25) * (Math.PI / 2));
      const twist = p > 0.28 && p < 0.82 ? Math.sin(((p - 0.28) / 0.54) * Math.PI) : 0;
      this.rig.hips.position.y = damp(this.rig.hips.position.y, 0.78, blend, dt);
      this.rig.torso.rotation.x = damp(this.rig.torso.rotation.x, 0.06 * reach, blend, dt);
      this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, -1.25 * reach, 24, dt);
      this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, -0.15 - twist * 0.65, 24, dt);
      this.rig.leftArm.rotation.x = damp(this.rig.leftArm.rotation.x, 0.08, blend, dt);
      this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, 0.12, blend, dt);
      this.rig.leftLeg.rotation.x = damp(this.rig.leftLeg.rotation.x, 0, blend, dt);
      this.rig.rightLeg.rotation.x = damp(this.rig.rightLeg.rotation.x, 0, blend, dt);
      return;
    }

    if (state === 'idle') {
      this.cycleTime += dt * 2.2;
      const breath = Math.sin(this.cycleTime) * 0.014;

      this.rig.hips.position.y = damp(this.rig.hips.position.y, 0.78 + breath, blend, dt);
      this.rig.torso.rotation.x = damp(this.rig.torso.rotation.x, 0, blend, dt);
      this.rig.headGroup.rotation.x = damp(
        this.rig.headGroup.rotation.x,
        Math.sin(this.cycleTime * 0.5) * 0.03,
        blend,
        dt,
      );

      this.rig.leftLeg.rotation.x = damp(this.rig.leftLeg.rotation.x, 0, blend, dt);
      this.rig.rightLeg.rotation.x = damp(this.rig.rightLeg.rotation.x, 0, blend, dt);
      if (weaponOverlay?.drawn) {
        this.applyWeaponUpperBody(dt, weaponOverlay);
      } else {
        this.rig.leftArm.rotation.x = damp(this.rig.leftArm.rotation.x, 0.04 + breath * 1.4, blend, dt);
        this.rig.rightArm.rotation.x = damp(
          this.rig.rightArm.rotation.x,
          -0.04 - breath * 1.4,
          blend,
          dt,
        );
        this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, 0.11, blend, dt);
        this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, -0.11, blend, dt);
      }
      return;
    }

    if (state === 'jump') {
      this.rig.hips.position.y = damp(this.rig.hips.position.y, 0.84, blend, dt);
      this.rig.torso.rotation.x = damp(this.rig.torso.rotation.x, 0.08, blend, dt);
      this.rig.headGroup.rotation.x = damp(this.rig.headGroup.rotation.x, -0.06, blend, dt);

      this.rig.leftLeg.rotation.x = damp(this.rig.leftLeg.rotation.x, -0.45, blend, dt);
      this.rig.rightLeg.rotation.x = damp(this.rig.rightLeg.rotation.x, 0.35, blend, dt);
      if (weaponOverlay?.drawn) {
        this.applyWeaponUpperBody(dt, weaponOverlay);
      } else {
        this.rig.leftArm.rotation.x = damp(this.rig.leftArm.rotation.x, -0.85, blend, dt);
        this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, -0.65, blend, dt);
        this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, 0.28, blend, dt);
        this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, -0.28, blend, dt);
      }
      return;
    }

    if (state === 'sit') {
      this.cycleTime += dt * 1.8;
      const breath = Math.sin(this.cycleTime) * 0.01;
      this.rig.hips.position.y = damp(this.rig.hips.position.y, 0.54 + breath, blend, dt);
      this.rig.torso.rotation.x = damp(this.rig.torso.rotation.x, 0.04, blend, dt);
      this.rig.headGroup.rotation.x = damp(this.rig.headGroup.rotation.x, 0.04, blend, dt);

      // 90-degree bend at hips/knees matching NPCInteraction seated geometry
      this.rig.leftLeg.rotation.x = damp(this.rig.leftLeg.rotation.x, -1.22, blend, dt);
      this.rig.rightLeg.rotation.x = damp(this.rig.rightLeg.rotation.x, -1.22, blend, dt);

      if (weaponOverlay?.drawn) {
        this.applyWeaponUpperBody(dt, weaponOverlay);
      } else {
        this.rig.leftArm.rotation.x = damp(this.rig.leftArm.rotation.x, -0.82, blend, dt);
        this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, -0.82, blend, dt);
        this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, 0.16, blend, dt);
        this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, -0.16, blend, dt);
      }
      return;
    }

    if (state === 'eat') {
      this.cycleTime += dt * 2.2;
      const chew = Math.sin(this.cycleTime * 2.0);
      const forkMotion = Math.sin(this.cycleTime);

      this.rig.hips.position.y = damp(this.rig.hips.position.y, 0.54, blend, dt);
      this.rig.torso.rotation.x = damp(this.rig.torso.rotation.x, 0.08, blend, dt);
      this.rig.headGroup.rotation.x = damp(
        this.rig.headGroup.rotation.x,
        0.08 + chew * 0.03,
        blend,
        dt,
      );

      // Seated bend at hips/knees
      this.rig.leftLeg.rotation.x = damp(this.rig.leftLeg.rotation.x, -1.22, blend, dt);
      this.rig.rightLeg.rotation.x = damp(this.rig.rightLeg.rotation.x, -1.22, blend, dt);

      // Left arm resting comfortably on table near plate
      this.rig.leftArm.rotation.x = damp(this.rig.leftArm.rotation.x, -0.85, blend, dt);
      this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, 0.22, blend, dt);

      // Right arm: gentle fork-to-mouth eating motion
      const eatArmPitch = -1.18 + forkMotion * 0.32;
      const eatArmInward = 0.12 + Math.max(0, forkMotion) * 0.18;
      this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, eatArmPitch, 20, dt);
      this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, -eatArmInward, 20, dt);
      return;
    }

    // Distance-locked stride cycle: advances exactly with resolved ground travel
    const gait = GAIT_CONFIGS[state];
    this.cycleTime += (horizontalSpeed * dt * Math.PI) / gait.strideLength;

    const swing = Math.sin(this.cycleTime);
    const bounce = Math.abs(Math.cos(this.cycleTime)) * gait.bounce;

    this.rig.hips.position.y = damp(this.rig.hips.position.y, 0.78 + bounce, 20, dt);
    this.rig.torso.rotation.x = damp(this.rig.torso.rotation.x, gait.forwardLean, blend, dt);
    this.rig.headGroup.rotation.x = damp(
      this.rig.headGroup.rotation.x,
      -gait.forwardLean * 0.5,
      blend,
      dt,
    );

    this.rig.leftLeg.rotation.x = damp(this.rig.leftLeg.rotation.x, swing * gait.legAmp, 24, dt);
    this.rig.rightLeg.rotation.x = damp(this.rig.rightLeg.rotation.x, -swing * gait.legAmp, 24, dt);
    this.rig.leftKnee.rotation.x = damp(
      this.rig.leftKnee.rotation.x,
      Math.max(0, -Math.cos(this.cycleTime)) * 0.5,
      24,
      dt,
    );
    this.rig.rightKnee.rotation.x = damp(
      this.rig.rightKnee.rotation.x,
      Math.max(0, Math.cos(this.cycleTime)) * 0.5,
      24,
      dt,
    );

    if (weaponOverlay?.drawn) {
      this.applyWeaponUpperBody(dt, weaponOverlay);
    } else {
      this.rig.leftArm.rotation.x = damp(this.rig.leftArm.rotation.x, -swing * gait.armAmp, 24, dt);
      this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, swing * gait.armAmp, 24, dt);
      this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, gait.armOutward, blend, dt);
      this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, -gait.armOutward, blend, dt);
    }
  }

  private applyWeaponUpperBody(dt: number, overlay?: WeaponAnimOverlay): void {
    if (!overlay?.drawn) return;
    const armRate = 24;
    const torsoLean = this.rig.torso.rotation.x;
    const wState = overlay.state ?? (overlay.reloading ? 'reloading' : overlay.aiming ? 'aiming' : 'ready');
    const prog = overlay.stateProgress ?? 1;

    // Smooth holster reach & draw sweep (rightArm is at x = -0.33, leftArm is at x = +0.33;
    // positive rightArm.z and negative leftArm.z bring both hands inward to centerline!)
    if (wState === 'drawing') {
      if (prog < 0.28) {
        this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, 0.16 - torsoLean, 28, dt);
        this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, -0.06, 28, dt);
      } else {
        this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, -1.2 - torsoLean, 28, dt);
        this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, 0.2, 28, dt);
        this.rig.leftArm.rotation.x = damp(this.rig.leftArm.rotation.x, -1.12 - torsoLean, 24, dt);
        this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, -0.36, 24, dt);
      }
      return;
    }

    if (wState === 'holstering') {
      if (prog < 0.72) {
        this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, 0.14 - torsoLean, 26, dt);
        this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, -0.06, 26, dt);
      }
      return;
    }

    if (overlay.reloading || wState === 'reloading') {
      const magMotion = Math.sin(prog * Math.PI * 2) * 0.14;
      this.rig.rightArm.rotation.x = damp(this.rig.rightArm.rotation.x, -1.12 - torsoLean, armRate, dt);
      this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, 0.22, armRate, dt);
      this.rig.leftArm.rotation.x = damp(
        this.rig.leftArm.rotation.x,
        -1.18 - torsoLean + magMotion,
        armRate,
        dt,
      );
      this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, -0.44, armRate, dt);
      return;
    }

    const recoilKick = overlay.recoil * 0.24;
    if (overlay.aiming) {
      const pitchOffset = Math.max(-0.42, Math.min(0.42, overlay.pitch * 0.65));
      this.rig.rightArm.rotation.x = damp(
        this.rig.rightArm.rotation.x,
        -1.53 - torsoLean + pitchOffset - recoilKick,
        armRate,
        dt,
      );
      this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, 0.2, armRate, dt);
      this.rig.leftArm.rotation.x = damp(
        this.rig.leftArm.rotation.x,
        -1.48 - torsoLean + pitchOffset - recoilKick * 0.75,
        armRate,
        dt,
      );
      this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, -0.42, armRate, dt);
    } else {
      // Natural two-handed security low-ready: chest/rib height pointing forward (~8 deg below horizon), never at floor
      this.rig.rightArm.rotation.x = damp(
        this.rig.rightArm.rotation.x,
        -1.2 - torsoLean - recoilKick,
        armRate,
        dt,
      );
      this.rig.rightArm.rotation.z = damp(this.rig.rightArm.rotation.z, 0.2, armRate, dt);
      this.rig.leftArm.rotation.x = damp(
        this.rig.leftArm.rotation.x,
        -1.12 - torsoLean - recoilKick * 0.7,
        armRate,
        dt,
      );
      this.rig.leftArm.rotation.z = damp(this.rig.leftArm.rotation.z, -0.36, armRate, dt);
    }
  }
}
