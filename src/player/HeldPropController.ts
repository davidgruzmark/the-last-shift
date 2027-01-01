import * as THREE from 'three';
import type { KfirRig } from '../assets/characters/KfirModel';
import {
  createPerfumeBottle,
  perfumeVariantForChoice,
  type PerfumeSprayChoice,
} from '../assets/collectibles/PerfumeBottleModel';
import { sfx } from '../audio/SoundEffects';
import { createBeerModel } from '../assets/collectibles/BeerModel';

export type HeldPropId = 'none' | 'radio' | 'phone' | 'bag' | 'coffee' | 'perfume';
export type { PerfumeSprayChoice };

export interface HeldPropRequest {
  /** Kfir is spraying perfume on his neck (the drawer choice scene). */
  perfume?: boolean;
  /** A radio dialogue scene is playing (Kfir speaks or listens on the walkie-talkie). */
  radio: boolean;
  /** Kfir is ordering on his phone. */
  phone: boolean;
  /** Kfir is carrying the Wolt bag. */
  bag: boolean;
  /** The pistol is drawn. */
  gunDrawn: boolean;
  /** Kfir is carrying a black coffee from the break room. */
  coffee?: boolean;
}

/**
 * Held-prop priority: the perfume bottle wins outright while Kfir sprays
 * (it is the whole point of that scene — a radio/phone/bag must never
 * replace the bottle in his hand mid-spray), then the walkie-talkie during
 * radio dialogue, then the phone while ordering, then the Wolt bag. A
 * drawn pistol suppresses the bag (both hands on the gun); the bag comes
 * back once holstered. Dialogue already force-holsters the pistol, so
 * radio/phone never fight it.
 */
export function resolveHeldProp(request: HeldPropRequest): HeldPropId {
  if (request.perfume) return 'perfume';
  if (request.radio) return 'radio';
  if (request.phone) return 'phone';
  if (request.bag && !request.gunDrawn) return 'bag';
  if (request.coffee && !request.gunDrawn) return 'coffee';
  return 'none';
}

/** Which hand carries the supermarket bag given the primary held prop. */
export function resolveGroceryBagHand(prop: HeldPropId): 'left' | 'right' {
  // The walkie-talkie lives in the left hand, so the bag swaps right for
  // radio scenes; perfume/phone/coffee/gun use the right, bag stays left.
  return prop === 'radio' ? 'right' : 'left';
}

/** Live perfume-spray scene state, driven by MissionPropsController's timer. */
export interface PerfumeSprayState {
  choice: PerfumeSprayChoice;
  /** Seconds since Kfir picked the scent up out of the drawer. */
  elapsed: number;
}

/**
 * Spray-scene timeline (seconds): reach in and lift the bottle, raise it to
 * the side of his neck, two clear "pssh" presses with a hold between them
 * so the bottle and mist actually register on camera, then lower it back
 * toward the drawer. MissionPropsController ends the scene (and returns
 * the bottle to the drawer) at `duration`.
 */
export const PERFUME_SPRAY_TIMELINE = {
  raiseStart: 0.15,
  raiseEnd: 0.85,
  puffs: [1.05, 1.85] as readonly number[],
  lowerStart: 2.75,
  duration: 3.5,
} as const;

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
  // Cup carried at chest height in the right hand, ready to sip.
  coffee: {
    leftX: 0.04, leftZ: 0.11, leftElbowX: -0.08, leftElbowZ: 0,
    rightX: -0.38, rightZ: -0.2, rightElbowX: -1.55, rightElbowZ: 0.45,
    headX: 0.18, headY: -0.05,
  },
  // Perfume spray: right hand raised beside the neck, bottle in front of
  // the chest/shoulder line so the dialogue close-up frames it. Solved FK:
  // hand at torso-local ~(-0.32, 0.58, 0.30), nozzle up at cheek height
  // tilted in toward the neck. Head turns a touch toward the bottle.
  perfume: {
    leftX: 0.04, leftZ: 0.11, leftElbowX: -0.08, leftElbowZ: 0,
    rightX: -1.05, rightZ: -0.45, rightElbowX: -1.65, rightElbowZ: 0.4,
    headX: 0.06, headY: -0.16,
  },
};

/** Reaching into the drawer, bottle low in front of him, before the raise. */
const PERFUME_REACH_POSE: ArmPose = {
  leftX: 0.04, leftZ: 0.11, leftElbowX: -0.08, leftElbowZ: 0,
  rightX: -0.78, rightZ: -0.28, rightElbowX: -0.38, rightElbowZ: 0.08,
  headX: 0.3, headY: -0.08,
};

function smoothstep(a: number, b: number, t: number): number {
  const k = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** Perfume arm pose for a point in the spray timeline (reach -> neck -> reach). */
function perfumePoseAt(elapsed: number): ArmPose {
  const { raiseStart, raiseEnd, puffs, lowerStart, duration } = PERFUME_SPRAY_TIMELINE;
  const raised =
    smoothstep(raiseStart, raiseEnd, elapsed) *
    (1 - smoothstep(lowerStart, duration - 0.15, elapsed));
  // Small press dip on each "pssh": the whole hand pushes in a touch.
  let press = 0;
  for (const puffAt of puffs) {
    press = Math.max(press, Math.exp(-(((elapsed - puffAt) / 0.09) ** 2)));
  }
  const pose = { ...PERFUME_REACH_POSE };
  (Object.keys(pose) as Array<keyof ArmPose>).forEach((key) => {
    pose[key] = PERFUME_REACH_POSE[key] + (POSES.perfume[key] - PERFUME_REACH_POSE[key]) * raised;
  });
  pose.rightElbowX += press * 0.1;
  pose.rightX += press * 0.05;
  return pose;
}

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

export function buildHeldCoffeeCup(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'kfir-held-coffee';
  const mugMat = mat(0xf8fafc, 0.35);
  const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.038, 0.1, 12), mugMat);
  mug.position.y = 0.02;
  const coffee = new THREE.Mesh(
    new THREE.CylinderGeometry(0.04, 0.04, 0.008, 12),
    mat(0x1a0f08, 0.25),
  );
  coffee.position.y = 0.066;
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 6, 12), mugMat);
  handle.position.set(0.052, 0.02, 0);
  const sleeve = new THREE.Mesh(
    new THREE.CylinderGeometry(0.047, 0.042, 0.035, 12),
    mat(0x0058a3, 0.6),
  );
  sleeve.position.y = 0.005;
  group.add(mug, coffee, handle, sleeve);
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
 * Supermarket shopping bag with the beer Kfir bought on the way to work:
 * white plastic bag, carry handles meeting at the grip (group origin),
 * bottle neck/label sticking out of the top at believable scale
 * (bottle ~0.33m tall, same scale as the ending couch beer).
 */
export function buildSupermarketBag(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'kfir-supermarket-bag';
  const plastic = mat(0xf5f2ea, 0.85);
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.34, 0.17), plastic);
  body.position.y = -0.24;
  const cuff = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.045, 0.18), mat(0xe7e1d2, 0.85));
  cuff.position.y = -0.085;
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.302, 0.07, 0.172), mat(0x2e7d32, 0.7));
  stripe.position.y = -0.3;
  group.add(body, cuff, stripe);
  const handleMat = mat(0xe7e1d2, 0.85);
  for (const side of [-1, 1]) {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.1, 0.018), handleMat);
    handle.position.set(side * 0.075, -0.02, 0);
    handle.rotation.z = side * -0.55;
    group.add(handle);
  }
  // Beer bottle inside: body hidden in the bag, shoulder/neck/cap and the
  // top of the label above the rim so it reads as a beer in a bag.
  const beer = createBeerModel('stella-artois').group;
  beer.name = 'supermarket-bag-beer';
  beer.scale.setScalar(0.62);
  beer.position.set(0.03, -0.34, 0);
  beer.rotation.z = 0.06;
  group.add(beer);
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) child.castShadow = true;
  });
  return group;
}

/** Soft radial sprite so mist particles render as round puffs, not squares. */
function createMistSpriteTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 31);
  grad.addColorStop(0, 'rgba(255,255,255,0.95)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.5)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const PERFUME_MIST_COUNT = 360;

/**
 * Kfir's held props (walkie-talkie / phone / Wolt bag / perfume bottle)
 * and the arm poses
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
  private readonly coffeeProp: THREE.Group;
  private readonly groceryBagLeft: THREE.Group;
  private readonly groceryBagRight: THREE.Group;
  private groceryBagVisible = false;
  private groceryBagHand: 'left' | 'right' | null = null;
  private readonly perfumeProps: Record<PerfumeSprayChoice, THREE.Group>;
  private perfumeChoice: PerfumeSprayChoice | null = null;
  private perfumePuffsFired = 0;
  private perfumeLastElapsed = -1;
  // Mist simulated in rig-root space so the cone stays glued between the
  // nozzle and Kfir's neck even if he shifts during the scene.
  private readonly mistPoints: THREE.Points;
  private readonly mistVelocities = new Float32Array(PERFUME_MIST_COUNT * 3);
  private readonly mistAges = new Float32Array(PERFUME_MIST_COUNT).fill(99);
  private readonly mistLives = new Float32Array(PERFUME_MIST_COUNT).fill(99);
  private readonly mistCone: THREE.Mesh;
  private mistConeAge = 99;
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

    this.coffeeProp = buildHeldCoffeeCup();
    this.coffeeProp.position.set(0, -0.27, 0.01);
    // Counter-rotation solved against the coffee arm pose so the mug sits
    // upright in his hand (the old angles laid it on its side, reading as
    // a white/black ball in dialogue close-ups).
    this.coffeeProp.rotation.set(1.22, -0.23, 0.07);
    this.coffeeProp.scale.setScalar(1.3);
    this.coffeeProp.visible = false;
    rig.rightForearm.add(this.coffeeProp);

    // Supermarket bag rides whichever forearm is free (see
    // resolveGroceryBagHand); counter-rotations mirror the Wolt bag pose
    // so it hangs plumb from the grip in either hand.
    this.groceryBagLeft = buildSupermarketBag();
    this.groceryBagLeft.position.set(0, -0.29, 0.01);
    this.groceryBagLeft.rotation.set(0.563, -0.084, -0.17);
    this.groceryBagLeft.visible = false;
    rig.leftForearm.add(this.groceryBagLeft);
    this.groceryBagRight = buildSupermarketBag();
    this.groceryBagRight.position.set(0, -0.29, 0.01);
    this.groceryBagRight.rotation.set(0.563, 0.084, 0.17);
    this.groceryBagRight.visible = false;
    rig.rightForearm.add(this.groceryBagRight);
    // Perfume bottles ride the right hand at the same scale as the drawer
    // bottles (0.68) so pickup/put-back reads as the same physical bottle.
    // The counter-rotation was solved against the spray pose so the bottle
    // sits upright, label facing out-forward, nozzle tilted in at his neck;
    // the grip offset puts his fingers around the lower third of the flacon.
    const buildHeldPerfume = (choice: PerfumeSprayChoice): THREE.Group => {
      const holder = new THREE.Group();
      holder.name = `kfir-held-perfume-${choice}`;
      const bottle = createPerfumeBottle(perfumeVariantForChoice(choice), {
        sparkles: false,
      }).group;
      bottle.scale.setScalar(0.68);
      bottle.position.y = -0.13;
      holder.add(bottle);
      holder.position.set(0, -0.27, 0.01);
      holder.rotation.order = 'YXZ';
      holder.rotation.set(0.581, -2.926, -2.909);
      holder.visible = false;
      rig.rightForearm.add(holder);
      return holder;
    };
    this.perfumeProps = {
      'acqua-di-gio': buildHeldPerfume('acqua-di-gio'),
      'le-male-le-parfum': buildHeldPerfume('le-male-le-parfum'),
    };

    const mistPositions = new Float32Array(PERFUME_MIST_COUNT * 3);
    const mistGeo = new THREE.BufferGeometry();
    mistGeo.setAttribute('position', new THREE.BufferAttribute(mistPositions, 3));
    mistGeo.setAttribute(
      'aSize',
      new THREE.BufferAttribute(new Float32Array(PERFUME_MIST_COUNT), 1),
    );
    mistGeo.setAttribute(
      'aAlpha',
      new THREE.BufferAttribute(new Float32Array(PERFUME_MIST_COUNT), 1),
    );
    this.mistPoints = new THREE.Points(
      mistGeo,
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uColor: { value: new THREE.Color(0xf2faff) },
          uScale: { value: 700 },
          uMap: { value: createMistSpriteTexture() },
        },
        vertexShader: `
          attribute float aSize;
          attribute float aAlpha;
          varying float vAlpha;
          uniform float uScale;
          void main() {
            vAlpha = aAlpha;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            gl_PointSize = aSize * uScale / max(0.1, -mv.z);
            gl_Position = projectionMatrix * mv;
          }`,
        fragmentShader: `
          varying float vAlpha;
          uniform vec3 uColor;
          uniform sampler2D uMap;
          void main() {
            float a = texture2D(uMap, gl_PointCoord).a * vAlpha;
            if (a < 0.003) discard;
            gl_FragColor = vec4(uColor, a);
          }`,
      }),
    );
    this.mistPoints.name = 'kfir-perfume-mist';
    this.mistPoints.frustumCulled = false;
    this.mistPoints.visible = false;
    this.mistPoints.renderOrder = 20;
    rig.root.add(this.mistPoints);

    // Translucent spray cone nozzle -> neck, flashed on each press so the
    // jet reads even between particle puffs.
    this.mistCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.17, 1, 18, 1, true),
      new THREE.MeshBasicMaterial({
        color: 0xeaf6ff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    );
    this.mistCone.name = 'kfir-perfume-cone';
    this.mistCone.visible = false;
    this.mistCone.renderOrder = 19;
    rig.root.add(this.mistCone);
  }

  getCurrentProp(): HeldPropId {
    return this.current;
  }

  isPropVisible(prop: Exclude<HeldPropId, 'none'>): boolean {
    if (prop === 'radio') return this.radioProp.visible;
    if (prop === 'phone') return this.phoneProp.visible;
    if (prop === 'coffee') return this.coffeeProp.visible;
    if (prop === 'perfume') {
      return this.perfumeChoice !== null && this.perfumeProps[this.perfumeChoice].visible;
    }
    return this.bagProp.visible;
  }

  isGroceryBagVisible(): boolean {
    return this.groceryBagVisible;
  }

  getGroceryBagHand(): 'left' | 'right' | null {
    return this.groceryBagHand;
  }

  /** Which scent's bottle is in Kfir's hand right now (null when none). */
  getPerfumeChoice(): PerfumeSprayChoice | null {
    return this.current === 'perfume' ? this.perfumeChoice : null;
  }

  /** Test/inspection helper: how many mist particles are currently alive. */
  getAlivePerfumeParticles(): number {
    let alive = 0;
    for (let i = 0; i < this.mistAges.length; i++) {
      if (this.mistAges[i] < this.mistLives[i]) alive++;
    }
    return alive;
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
    this.coffeeProp.visible = false;
    this.groceryBagLeft.visible = false;
    this.groceryBagRight.visible = false;
    this.groceryBagVisible = false;
    this.groceryBagHand = null;
    this.perfumeProps['acqua-di-gio'].visible = false;
    this.perfumeProps['le-male-le-parfum'].visible = false;
    this.mistPoints.visible = false;
    this.mistCone.visible = false;
    this.mistAges.fill(99);
    if (this.rig.beltRadio) this.rig.beltRadio.visible = true;
  }

  /**
   * Emits one mist puff from the held bottle's nozzle toward Kfir's neck,
   * in rig-root space, and flashes the spray cone along the same axis.
   */
  private emitPerfumePuff(puffIndex: number): void {
    if (!this.perfumeChoice) return;
    sfx.playPerfumeSpray();
    const holder = this.perfumeProps[this.perfumeChoice];
    const bottle = holder.children[0];
    this.rig.root.updateWorldMatrix(true, true);
    // Nozzle tip in bottle-local space (cap top ~0.62), via world into root.
    const nozzleWorld = bottle.localToWorld(new THREE.Vector3(0, 0.6, 0));
    const origin = this.rig.root.worldToLocal(nozzleWorld);
    // Aim at the side of the neck / upper chest.
    const target = new THREE.Vector3(-0.06, 1.44, 0.1);
    const dir = target.clone().sub(origin);
    const dist = Math.max(0.15, dir.length());
    dir.divideScalar(dist);
    const side = new THREE.Vector3(0, 1, 0).cross(dir).normalize();
    const up = dir.clone().cross(side).normalize();

    const material = this.mistPoints.material as THREE.ShaderMaterial;
    (material.uniforms.uColor.value as THREE.Color).setHex(
      this.perfumeChoice === 'acqua-di-gio' ? 0xe8f8f4 : 0xfff3da,
    );
    const positions = this.mistPoints.geometry.getAttribute(
      'position',
    ) as THREE.BufferAttribute;
    const perPuff = Math.floor(positions.count / PERFUME_SPRAY_TIMELINE.puffs.length);
    const start = puffIndex * perPuff;
    for (let n = 0; n < perPuff; n++) {
      const i = start + n;
      positions.setXYZ(
        i,
        origin.x + (Math.random() - 0.5) * 0.02,
        origin.y + (Math.random() - 0.5) * 0.02,
        origin.z + (Math.random() - 0.5) * 0.02,
      );
      const speed = 0.85 + Math.random() * 0.75;
      const spreadA = (Math.random() - 0.5) * 0.55;
      const spreadB = (Math.random() - 0.5) * 0.55;
      const vel = dir
        .clone()
        .multiplyScalar(speed)
        .addScaledVector(side, spreadA * speed)
        .addScaledVector(up, spreadB * speed);
      this.mistVelocities[i * 3] = vel.x;
      this.mistVelocities[i * 3 + 1] = vel.y;
      this.mistVelocities[i * 3 + 2] = vel.z;
      this.mistAges[i] = 0;
      this.mistLives[i] = 0.8 + Math.random() * 0.55;
    }
    positions.needsUpdate = true;
    this.mistPoints.visible = true;

    // Cone: apex at the nozzle, base opening onto the neck.
    const coneLen = dist + 0.12;
    this.mistCone.scale.set(1, coneLen, 1);
    this.mistCone.position.copy(origin).addScaledVector(dir, coneLen / 2);
    this.mistCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
    this.mistCone.visible = true;
    this.mistConeAge = 0;
  }

  private updatePerfumeMist(dt: number): void {
    if (dt <= 0) return;
    this.mistConeAge += dt;
    const coneMat = this.mistCone.material as THREE.MeshBasicMaterial;
    coneMat.opacity = Math.max(0, 0.34 * (1 - this.mistConeAge / 0.38));
    if (coneMat.opacity <= 0.01) this.mistCone.visible = false;

    const positions = this.mistPoints.geometry.getAttribute(
      'position',
    ) as THREE.BufferAttribute;
    const sizes = this.mistPoints.geometry.getAttribute('aSize') as THREE.BufferAttribute;
    const alphas = this.mistPoints.geometry.getAttribute('aAlpha') as THREE.BufferAttribute;
    const drag = Math.exp(-2.1 * dt);
    let anyAlive = false;
    for (let i = 0; i < positions.count; i++) {
      if (this.mistAges[i] >= this.mistLives[i]) {
        alphas.setX(i, 0);
        continue;
      }
      anyAlive = true;
      this.mistAges[i] += dt;
      const lifeK = Math.min(1, this.mistAges[i] / this.mistLives[i]);
      this.mistVelocities[i * 3] *= drag;
      this.mistVelocities[i * 3 + 1] = this.mistVelocities[i * 3 + 1] * drag + 0.16 * dt;
      this.mistVelocities[i * 3 + 2] *= drag;
      positions.setXYZ(
        i,
        positions.getX(i) + this.mistVelocities[i * 3] * dt,
        positions.getY(i) + this.mistVelocities[i * 3 + 1] * dt,
        positions.getZ(i) + this.mistVelocities[i * 3 + 2] * dt,
      );
      sizes.setX(i, 0.035 + lifeK * 0.16);
      alphas.setX(i, 0.5 * Math.pow(Math.sin(Math.PI * lifeK), 0.6));
    }
    positions.needsUpdate = true;
    sizes.needsUpdate = true;
    alphas.needsUpdate = true;
    if (!anyAlive && this.current !== 'perfume') this.mistPoints.visible = false;
    const material = this.mistPoints.material as THREE.ShaderMaterial;
    if (typeof window !== 'undefined') {
      material.uniforms.uScale.value =
        window.innerHeight * Math.min(2, window.devicePixelRatio || 1) * 0.87;
    }
  }

  update(
    dt: number,
    prop: HeldPropId,
    speaking = false,
    perfume?: PerfumeSprayState | null,
    groceryBag = false,
  ): void {
    this.current = prop;
    this.groceryBagVisible = groceryBag;
    this.groceryBagHand = groceryBag ? resolveGroceryBagHand(prop) : null;
    this.groceryBagLeft.visible = groceryBag && this.groceryBagHand === 'left';
    this.groceryBagRight.visible = groceryBag && this.groceryBagHand === 'right';
    this.radioProp.visible = prop === 'radio';
    this.phoneProp.visible = prop === 'phone';
    this.bagProp.visible = prop === 'bag';
    this.coffeeProp.visible = prop === 'coffee';
    if (prop === 'perfume' && perfume) {
      // A new scene (choice changed or the timer restarted) re-arms puffs.
      if (
        this.perfumeChoice !== perfume.choice ||
        perfume.elapsed < this.perfumeLastElapsed
      ) {
        this.perfumePuffsFired = 0;
        this.mistAges.fill(99);
      }
      this.perfumeChoice = perfume.choice;
      this.perfumeLastElapsed = perfume.elapsed;
      this.perfumeProps['acqua-di-gio'].visible = perfume.choice === 'acqua-di-gio';
      this.perfumeProps['le-male-le-parfum'].visible =
        perfume.choice === 'le-male-le-parfum';
      while (
        this.perfumePuffsFired < PERFUME_SPRAY_TIMELINE.puffs.length &&
        perfume.elapsed >= PERFUME_SPRAY_TIMELINE.puffs[this.perfumePuffsFired]
      ) {
        this.emitPerfumePuff(this.perfumePuffsFired);
        this.perfumePuffsFired++;
      }
    } else {
      this.perfumeProps['acqua-di-gio'].visible = false;
      this.perfumeProps['le-male-le-parfum'].visible = false;
      if (prop !== 'perfume') {
        this.perfumeChoice = null;
        this.perfumeLastElapsed = -1;
        this.perfumePuffsFired = 0;
      }
    }
    this.updatePerfumeMist(Math.max(0, dt));
    if (this.rig.beltRadio) {
      this.rig.beltRadio.visible = prop !== 'radio';
    }
    this.talkTime += Math.max(0, dt);
    const target =
      prop === 'none'
        ? { ...REST_POSE }
        : prop === 'perfume' && perfume
          ? perfumePoseAt(perfume.elapsed)
          : { ...POSES[prop] };
    if (groceryBag) {
      // Bag arm hangs low by the hip in the free hand; the primary prop
      // keeps its own arm/head pose untouched.
      if (this.groceryBagHand === 'left') {
        target.leftX = -0.42;
        target.leftZ = 0.14;
        target.leftElbowX = -0.15;
        target.leftElbowZ = 0.05;
      } else {
        target.rightX = POSES.bag.rightX;
        target.rightZ = POSES.bag.rightZ;
        target.rightElbowX = POSES.bag.rightElbowX;
        target.rightElbowZ = POSES.bag.rightElbowZ;
      }
    }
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
    // The perfume pose is timeline-driven (raise / press / lower), so track
    // it tightly; other props ease in/out at the gentler rate.
    const blend = dt > 0 ? 1 - Math.exp(-(prop === 'perfume' ? 18 : 10) * dt) : 1;
    const damp = (from: number, to: number) => from + (to - from) * blend;
    const next = { ...this.pose };
    (Object.keys(target) as Array<keyof ArmPose>).forEach((key) => {
      next[key] = damp(this.pose[key], target[key]);
    });
    this.pose = next;
    if (prop === 'none' && !groceryBag) {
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
