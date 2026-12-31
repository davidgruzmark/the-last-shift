import * as THREE from 'three';
import type { KfirRig } from '../assets/characters/KfirModel';

export type HeldPropId = 'none' | 'radio' | 'phone' | 'bag';

export interface HeldPropRequest {
  /** A radio dialogue scene is playing (Kfir speaks or listens on the walkie-talkie). */
  radio: boolean;
  /** Kfir is ordering on his phone. */
  phone: boolean;
  /** Kfir is carrying the Wolt bag. */
  bag: boolean;
  /** The pistol is drawn. */
  gunDrawn: boolean;
}

/**
 * Held-prop priority: the walkie-talkie wins during radio dialogue, then
 * the phone while ordering, then the Wolt bag. A drawn pistol suppresses
 * the bag (both hands on the gun); the bag comes back once holstered.
 * Dialogue already force-holsters the pistol, so radio/phone never fight it.
 */
export function resolveHeldProp(request: HeldPropRequest): HeldPropId {
  if (request.radio) return 'radio';
  if (request.phone) return 'phone';
  if (request.bag && !request.gunDrawn) return 'bag';
  return 'none';
}

interface ArmPose {
  leftX: number;
  leftZ: number;
  rightX: number;
  rightZ: number;
  headX: number;
}

const POSES: Record<Exclude<HeldPropId, 'none'>, ArmPose> = {
  // Left hand brings the walkie-talkie up to Kfir's mouth/ear.
  radio: { leftX: -2.42, leftZ: -0.42, rightX: 0.04, rightZ: -0.11, headX: 0.06 },
  // Right hand holds the phone up at chest height, head tilted down at it.
  phone: { leftX: 0.04, leftZ: 0.11, rightX: -1.18, rightZ: 0.34, headX: 0.34 },
  // Right hand carries the Wolt bag down by his side.
  bag: { leftX: 0.04, leftZ: 0.11, rightX: -0.52, rightZ: 0.14, headX: 0.1 },
};

function mat(color: number, roughness = 0.75): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });
}

function buildHeldRadio(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'kfir-held-radio';
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.15, 0.075), mat(0x20262e, 0.6));
  body.position.y = 0.03;
  const speaker = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.06, 0.01), mat(0x8f9aa5, 0.5));
  speaker.position.set(0, 0.045, 0.042);
  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.014, 0.014, 0.01),
    new THREE.MeshStandardMaterial({
      color: 0x2ecc71,
      emissive: 0x2ecc71,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    }),
  );
  led.position.set(0.016, 0.095, 0.042);
  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.006, 0.009, 0.15, 6),
    mat(0x14181d, 0.7),
  );
  antenna.position.set(-0.014, 0.17, -0.02);
  antenna.rotation.z = 0.12;
  group.add(body, speaker, led, antenna);
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) child.castShadow = true;
  });
  return group;
}

function buildHeldPhone(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'kfir-held-phone';
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.17, 0.014), mat(0x14181d, 0.45));
  body.position.y = 0.04;
  // Bright Wolt-blue app screen with a white order card.
  const screen = new THREE.Mesh(
    new THREE.BoxGeometry(0.072, 0.152, 0.004),
    new THREE.MeshStandardMaterial({
      color: 0x009de0,
      emissive: 0x009de0,
      emissiveIntensity: 0.55,
      roughness: 0.35,
    }),
  );
  screen.position.set(0, 0.04, 0.009);
  const card = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.05, 0.004), mat(0xffffff, 0.5));
  card.position.set(0, 0.055, 0.012);
  group.add(body, screen, card);
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) child.castShadow = true;
  });
  return group;
}

export function buildWoltBag(scale = 1): THREE.Group {
  const group = new THREE.Group();
  group.name = 'wolt-bag';
  const blue = mat(0x009de0, 0.65);
  const darkBlue = mat(0x007ab8, 0.75);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.32, 0.2), blue);
  body.position.y = -0.19;
  const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.05, 0.21), darkBlue);
  cuff.position.y = -0.035;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.07, 0.205), mat(0xffffff, 0.6));
  stripe.position.y = -0.2;
  const receipt = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.12, 0.012), mat(0xf4efe4, 0.8));
  receipt.position.set(0.03, -0.13, 0.106);
  receipt.rotation.z = -0.06;
  // Carry handles meeting at the grip point (group origin).
  const handleMat = mat(0xffffff, 0.7);
  for (const side of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.09, 0.02), handleMat);
    handle.position.set(side * 0.07, -0.005, 0);
    handle.rotation.z = side * -0.5;
    group.add(handle);
  }
  group.add(body, cuff, stripe, receipt);
  group.scale.setScalar(scale);
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) child.castShadow = true;
  });
  return group;
}

/**
 * Kfir's held props (walkie-talkie / phone / Wolt bag) and the arm poses
 * that go with them. Applied after PlayerAnimation each frame; while a
 * prop is held this controller owns both arms and the head tilt, and it
 * releases them cleanly when the prop goes away. The belt radio hides
 * while the held radio is out so there is never a duplicate.
 */
export class HeldPropController {
  private readonly rig: KfirRig;
  private readonly radioProp: THREE.Group;
  private readonly phoneProp: THREE.Group;
  private readonly bagProp: THREE.Group;
  private current: HeldPropId = 'none';
  private pose: ArmPose = { leftX: 0, leftZ: 0.11, rightX: 0, rightZ: -0.11, headX: 0 };
  private talkTime = 0;

  constructor(rig: KfirRig) {
    this.rig = rig;
    this.radioProp = buildHeldRadio();
    this.radioProp.position.set(0, -0.47, 0.03);
    this.radioProp.rotation.set(0.5, 0, 0.15);
    this.radioProp.visible = false;
    rig.leftArm.add(this.radioProp);

    this.phoneProp = buildHeldPhone();
    this.phoneProp.position.set(0, -0.47, 0.04);
    this.phoneProp.rotation.set(-0.9, 0, 0);
    this.phoneProp.visible = false;
    rig.rightArm.add(this.phoneProp);

    this.bagProp = buildWoltBag(0.92);
    this.bagProp.position.set(0, -0.5, 0.02);
    this.bagProp.visible = false;
    rig.rightArm.add(this.bagProp);
  }

  getCurrentProp(): HeldPropId {
    return this.current;
  }

  isPropVisible(prop: Exclude<HeldPropId, 'none'>): boolean {
    if (prop === 'radio') return this.radioProp.visible;
    if (prop === 'phone') return this.phoneProp.visible;
    return this.bagProp.visible;
  }

  /**
   * Advances the held pose. `speaking` adds a small talk bob (radio/phone
   * scenes while Kfir's own line is showing); listening stays steadier.
   */
  update(dt: number, prop: HeldPropId, speaking = false): void {
    this.current = prop;
    this.radioProp.visible = prop === 'radio';
    this.phoneProp.visible = prop === 'phone';
    this.bagProp.visible = prop === 'bag';
    if (this.rig.beltRadio) {
      this.rig.beltRadio.visible = prop !== 'radio';
    }
    if (prop === 'none') return;

    this.talkTime += Math.max(0, dt);
    const target = { ...POSES[prop] };
    if (speaking && (prop === 'radio' || prop === 'phone')) {
      const bob = Math.sin(this.talkTime * 7.5) * 0.035;
      if (prop === 'radio') target.leftX += bob;
      else target.rightX += bob;
      target.headX += Math.sin(this.talkTime * 7.5 + 0.6) * 0.02;
    }
    const blend = dt > 0 ? 1 - Math.exp(-16 * dt) : 1;
    const damp = (from: number, to: number) => from + (to - from) * blend;
    this.pose = {
      leftX: damp(this.pose.leftX, target.leftX),
      leftZ: damp(this.pose.leftZ, target.leftZ),
      rightX: damp(this.pose.rightX, target.rightX),
      rightZ: damp(this.pose.rightZ, target.rightZ),
      headX: damp(this.pose.headX, target.headX),
    };
    // Only the prop arm is fully posed; the free arm keeps its animated
    // swing unless the prop pose explicitly parks it (radio/phone/bag all
    // park the free arm near idle so the silhouette reads clearly).
    this.rig.leftArm.rotation.x = this.pose.leftX;
    this.rig.leftArm.rotation.z = this.pose.leftZ;
    this.rig.rightArm.rotation.x = this.pose.rightX;
    this.rig.rightArm.rotation.z = this.pose.rightZ;
    this.rig.headGroup.rotation.x = this.pose.headX;
  }
}
