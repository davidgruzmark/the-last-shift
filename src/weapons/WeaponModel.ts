import * as THREE from 'three';
import type { KfirRig } from '../assets/characters/KfirModel';

/**
 * Attaches a low-poly service handgun + muzzle flash to Kfir's right hand and
 * synchronizes visibility with his hip holster pistol mesh.
 */
export class WeaponModel {
  readonly heldGroup = new THREE.Group();
  readonly muzzlePoint = new THREE.Object3D();
  private readonly muzzleFlash: THREE.Group;
  private readonly holsteredPistol: THREE.Object3D;
  private flashTimer = 0;

  constructor(kfirRig: KfirRig) {
    this.holsteredPistol = kfirRig.holsteredPistol;

    this.heldGroup.name = 'kfir-held-pistol';
    this.heldGroup.position.set(0, -0.49, 0.015);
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

    // When rightArm rotates forward (rotation.x = -PI/2), local -Y points forward (+Z world)
    // and local +Z points up (+Y world), so slide extends along -Y and grip extends into -Z.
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

    this.muzzlePoint.position.set(0, -0.185, 0.024);
    this.heldGroup.add(this.muzzlePoint);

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
}
