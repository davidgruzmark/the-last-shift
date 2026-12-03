import * as THREE from 'three';
import type { KfirRig } from '../assets/characters/KfirModel';
import type { WeaponState } from './WeaponController';

/**
 * Attaches a low-poly service handgun + muzzle flash to Kfir's right hand,
 * angles the wrist cleanly across low-ready / aim / reload states so the barrel
 * points naturally forward down-range (never into the floor), and syncs hip holster visibility.
 */
export class WeaponModel {
  readonly heldGroup = new THREE.Group();
  readonly breechPoint = new THREE.Object3D();
  readonly muzzlePoint = new THREE.Object3D();
  private readonly muzzleFlash: THREE.Group;
  private readonly holsteredPistol: THREE.Object3D;
  private flashTimer = 0;
  private wristPitch = -0.26;

  constructor(kfirRig: KfirRig) {
    this.holsteredPistol = kfirRig.holsteredPistol;

    this.heldGroup.name = 'kfir-held-pistol';
    this.heldGroup.position.set(0.02, -0.485, 0.02);
    this.heldGroup.rotation.set(this.wristPitch, 0, -0.18);
    this.heldGroup.visible = false;

    const slideMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.35,
      metalness: 0.68,
      flatShading: true,
    });
    const frameMat = new THREE.MeshStandardMaterial({
      color: 0x15181c,
      roughness: 0.68,
      metalness: 0.22,
      flatShading: true,
    });
    const flashMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.92,
    });

    // When rightArm rotates forward (~ -1.20 low-ready to -1.55 aim), local -Y points forward (+Z world)
    // and local +Z points up (+Y world), so slide extends along -Y and grip sits inside the hand along -Z.
    const slide = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.19, 0.038), slideMat);
    slide.position.set(0, -0.075, 0.024);
    slide.castShadow = true;

    const frame = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.16, 0.022), frameMat);
    frame.position.set(0, -0.06, 0.0);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.033, 0.05, 0.088), frameMat);
    grip.position.set(0, -0.008, -0.044);
    grip.rotation.x = 0.22;

    const sight = new THREE.Mesh(
      new THREE.BoxGeometry(0.008, 0.012, 0.01),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, emissive: 0x475569 }),
    );
    sight.position.set(0, -0.155, 0.046);

    this.breechPoint.position.set(0, 0.01, 0.024);
    this.muzzlePoint.position.set(0, -0.185, 0.024);
    this.heldGroup.add(this.breechPoint, this.muzzlePoint);

    this.muzzleFlash = new THREE.Group();
    this.muzzleFlash.position.copy(this.muzzlePoint.position);
    const coreFlash = new THREE.Mesh(new THREE.OctahedronGeometry(0.048, 0), flashMat);
    const sparkBar = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.09, 0.022), flashMat);
    this.muzzleFlash.add(coreFlash, sparkBar);
    this.muzzleFlash.visible = false;

    this.heldGroup.add(slide, frame, grip, sight, this.muzzleFlash);
    kfirRig.rightArm.add(this.heldGroup);
  }

  setDrawn(drawn: boolean): void {
    this.heldGroup.visible = drawn;
    this.holsteredPistol.visible = !drawn;
    if (!drawn) {
      this.flashTimer = 0;
      this.muzzleFlash.visible = false;
    }
  }

  /**
   * Updates holster-to-hand visibility handoff during draw/holster transitions and
   * smoothly adjusts wrist pitch so low-ready points naturally forward rather than downward.
   */
  syncPose(
    state: WeaponState,
    stateProgress: number,
    aiming: boolean,
    recoil: number,
    dt: number,
  ): void {
    if (state === 'holstered') {
      this.setDrawn(false);
      return;
    }
    if (state === 'drawing') {
      const unholstered = stateProgress >= 0.28;
      this.heldGroup.visible = unholstered;
      this.holsteredPistol.visible = !unholstered;
    } else if (state === 'holstering') {
      const stillInHand = stateProgress < 0.72;
      this.heldGroup.visible = stillInHand;
      this.holsteredPistol.visible = !stillInHand;
      if (!stillInHand) {
        this.muzzleFlash.visible = false;
      }
    } else {
      this.heldGroup.visible = true;
      this.holsteredPistol.visible = false;
    }

    let targetWristPitch = -0.26 - recoil * 0.14;
    if (state === 'reloading') {
      targetWristPitch = -0.34;
    } else if (aiming) {
      targetWristPitch = -0.04 - recoil * 0.16;
    }

    const blend = dt > 0 ? 1 - Math.exp(-24 * dt) : 1;
    this.wristPitch += (targetWristPitch - this.wristPitch) * blend;
    this.heldGroup.rotation.x = this.wristPitch;
  }

  triggerMuzzleFlash(): void {
    this.flashTimer = 0.055;
    this.muzzleFlash.visible = true;
    this.muzzleFlash.rotation.y = Math.random() * Math.PI * 2;
  }

  update(dt: number): void {
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - dt);
      if (this.flashTimer <= 0) {
        this.muzzleFlash.visible = false;
      }
    }
  }

  getMuzzleWorldPosition(target = new THREE.Vector3()): THREE.Vector3 {
    this.heldGroup.updateMatrixWorld(true);
    return this.muzzlePoint.getWorldPosition(target);
  }

  getBarrelWorldDirection(target = new THREE.Vector3()): THREE.Vector3 {
    this.heldGroup.updateMatrixWorld(true);
    const breech = this.breechPoint.getWorldPosition(new THREE.Vector3());
    const muzzle = this.muzzlePoint.getWorldPosition(target);
    return muzzle.sub(breech).normalize();
  }
}
