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
  leftElbowX: number;
  leftElbowZ: number;
  rightX: number;
  rightZ: number;
  rightElbowX: number;
  rightElbowZ: number;
  headX: number;
  /** Slight head turn toward the prop (radians, + turns toward his left). */
  headY: number;
}

/**
 * Held poses use the elbow joints: the upper arm stays low and tucked while
 * the forearm folds up, so the hand (and prop) ends beside the mouth/chest
 * instead of one rigid arm spearing across the face. Angles were solved
 * against the rig geometry (shoulder at torso-local (±0.33, 0.48, 0),
 * elbow 0.21 down the upper arm, hand 0.255 past the elbow):
 * - radio: hand at ~(0.34, 0.54, 0.20) — beside the chin, clear of the
 *   cheek/ear (head half-width 0.17 + ear), radio upright at mouth height.
 * - phone: hand at ~(-0.21, 0.30, 0.25) — chest height, screen tilted up.
 * - bag: hand low by the hip, bag hanging plumb.
 */
const POSES: Record<Exclude<HeldPropId, 'none'>, ArmPose> = {
  radio: {
    leftX: -0.55, leftZ: 0.42, leftElbowX: -2.24, leftElbowZ: -0.06,
    rightX: 0.04, rightZ: -0.11, rightElbowX: -0.08, rightElbowZ: 0,
    headX: 0.05, headY: 0.14,
  },
  phone: {
    leftX: 0.04, leftZ: 0.11, leftElbowX: -0.08, leftElbowZ: 0,
    rightX: -0.3, rightZ: -0.22, rightElbowX: -1.74, rightElbowZ: 0.71,
    headX: 0.42, headY: -0.08,
  },
  bag: {
    leftX: 0.04, leftZ: 0.11, leftElbowX: -0.08, leftElbowZ: 0,
    rightX: -0.42, rightZ: -0.14, rightElbowX: -0.15, rightElbowZ: -0.05,
    headX: 0.08, headY: 0,
  },
};

const REST_POSE: ArmPose = {
  leftX: 0, leftZ: 0.11, leftElbowX: 0, leftElbowZ: 0,
  rightX: 0, rightZ: -0.11, rightElbowX: 0, rightElbowZ: 0,
  headX: 0, headY: 0,
};

function mat(color: number, roughness = 0.75): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });
}

function buildHeldRadio(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'kfir-held-radio';
  // Chunky walkie-talkie, gripped at its base (group origin = hand centre):
  // body rises past the fingers to mouth height, antenna clear above it.
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.19, 0.055), mat(0x333e4a, 0.5));
  body.position.y = 0.075;
  const speaker = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.095, 0.012), mat(0xb8c4d0, 0.4));
  speaker.position.set(0, 0.095, 0.03);
  for (let i = 0; i < 3; i++) {
    const slot = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.009, 0.006), mat(0x14181d, 0.6));
    slot.position.set(0, 0.072 + i * 0.024, 0.037);
    group.add(slot);
  }
  const ptt = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.05, 0.03), mat(0xd97706, 0.5));
  ptt.position.set(-0.044, 0.1, 0);
  const knob = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.025, 8), mat(0x14181d, 0.6));
  knob.position.set(0.02, 0.18, 0);
  const led = new THREE.Mesh(
    new THREE.BoxGeometry(0.016, 0.016, 0.01),
    new THREE.MeshStandardMaterial({
      color: 0x2ecc71,
      emissive: 0x2ecc71,
      emissiveIntensity: 1.1,
      roughness: 0.3,
    }),
  );
  led.position.set(-0.02, 0.155, 0.03);
  const antenna = new THREE.Mesh(
    new THREE.CylinderGeometry(0.007, 0.011, 0.21, 6),
    mat(0x14181d, 0.7),
  );
  antenna.position.set(-0.024, 0.26, -0.01);
  antenna.rotation.z = 0.06;
  group.add(body, speaker, ptt, knob, led, antenna);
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
      emissiveIntensity: 0.85,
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
  private pose: ArmPose = { ...REST_POSE };
  private talkTime = 0;

  constructor(rig: KfirRig) {
    this.rig = rig;
    // Props ride the forearm groups at the hand (0.255 past the elbow).
    // Their local rotations counter the solved pose angles so each prop
    // sits upright in world space once the pose settles: radio vertical
    // with speaker facing forward, phone screen tilted up at his face,
    // bag hanging plumb from the grip.
    this.radioProp = buildHeldRadio();
    this.radioProp.position.set(0, -0.27, 0.01);
    this.radioProp.scale.setScalar(1.15);
    this.radioProp.rotation.set(2.647, -0.15, -0.336);
    this.radioProp.visible = false;
    rig.leftForearm.add(this.radioProp);

    this.phoneProp = buildHeldPhone();
    this.phoneProp.position.set(0, -0.27, 0.01);
    this.phoneProp.rotation.set(-0.623, 0.292, 2.411);
    this.phoneProp.scale.setScalar(1.25);
    this.phoneProp.visible = false;
    rig.rightForearm.add(this.phoneProp);

    this.bagProp = buildWoltBag(0.92);
    this.bagProp.position.set(0, -0.29, 0.01);
    this.bagProp.rotation.set(0.563, 0.084, 0.17);
    this.bagProp.visible = false;
    rig.rightForearm.add(this.bagProp);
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
  /** Hide every held prop without touching the pose (cinematic ending owns Kfir). */
  hideAll(): void {
    this.current = 'none';
    this.radioProp.visible = false;
    this.phoneProp.visible = false;
    this.bagProp.visible = false;
    if (this.rig.beltRadio) this.rig.beltRadio.visible = true;
  }

  update(dt: number, prop: HeldPropId, speaking = false): void {
    this.current = prop;
    this.radioProp.visible = prop === 'radio';
    this.phoneProp.visible = prop === 'phone';
    this.bagProp.visible = prop === 'bag';
    if (this.rig.beltRadio) {
      this.rig.beltRadio.visible = prop !== 'radio';
    }
    this.talkTime += Math.max(0, dt);
    const target = prop === 'none' ? { ...REST_POSE } : { ...POSES[prop] };
    if (speaking && (prop === 'radio' || prop === 'phone')) {
      const bob = Math.sin(this.talkTime * 7.5) * 0.03;
      if (prop === 'radio') target.leftElbowX += bob;
      else target.rightElbowX += bob;
      target.headX += Math.sin(this.talkTime * 7.5 + 0.6) * 0.02;
    }
    // Smooth in/out: releasing a prop eases the elbows/head back to rest
    // instead of snapping, then PlayerAnimation (which runs first and owns
    // the shoulders) takes over cleanly. While a prop is held this
    // controller owns both arms, elbows and the head tilt/turn.
    const blend = dt > 0 ? 1 - Math.exp(-10 * dt) : 1;
    const damp = (from: number, to: number) => from + (to - from) * blend;
    const next = { ...this.pose };
    (Object.keys(target) as Array<keyof ArmPose>).forEach((key) => {
      next[key] = damp(this.pose[key], target[key]);
    });
    this.pose = next;
    if (prop === 'none') {
      // Only unwind the joints PlayerAnimation does not own.
      this.rig.leftForearm.rotation.x = this.pose.leftElbowX;
      this.rig.leftForearm.rotation.z = this.pose.leftElbowZ;
      this.rig.rightForearm.rotation.x = this.pose.rightElbowX;
      this.rig.rightForearm.rotation.z = this.pose.rightElbowZ;
      this.rig.headGroup.rotation.y = this.pose.headY;
      return;
    }
    this.rig.leftArm.rotation.x = this.pose.leftX;
    this.rig.leftArm.rotation.z = this.pose.leftZ;
    this.rig.leftForearm.rotation.x = this.pose.leftElbowX;
    this.rig.leftForearm.rotation.z = this.pose.leftElbowZ;
    this.rig.rightArm.rotation.x = this.pose.rightX;
    this.rig.rightArm.rotation.z = this.pose.rightZ;
    this.rig.rightForearm.rotation.x = this.pose.rightElbowX;
    this.rig.rightForearm.rotation.z = this.pose.rightElbowZ;
    this.rig.headGroup.rotation.x = this.pose.headX;
    this.rig.headGroup.rotation.y = this.pose.headY;
  }
}
