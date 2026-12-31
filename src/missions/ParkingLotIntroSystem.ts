import * as THREE from 'three';
import { createNpcModel, type NpcModelResult, type NpcVisualConfig } from '../assets/characters/NpcModel';
import { createParkedCar } from '../assets/environments/IkeaFurnitureAssets';
import type { MaterialPalette } from '../assets/materials/Palette';
import { sfx } from '../audio/SoundEffects';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable, InteractableType } from '../interaction/Interactable';
import type { InteractionManager } from '../interaction/InteractionManager';
import type { DialogueLine, DialogueManager } from '../npcs/DialogueManager';
import type { DynamicPropSystem } from '../vehicles/DynamicPropSystem';
import type { ShootableTarget } from '../weapons/HitscanSystem';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import type { MissionManager } from './MissionManager';

const HITS_TO_STOP = 2;
const LOT_MIN_X = -15.5;
const LOT_MAX_X = 53.5;
const LOT_MIN_Z = 27.5;
const LOT_MAX_Z = 69.5;
const LOOKAHEAD_ANGLES_RAD = [
  0,
  Math.PI / 6,
  -Math.PI / 6,
  Math.PI / 3,
  -Math.PI / 3,
  Math.PI / 2,
  -Math.PI / 2,
  (Math.PI * 3) / 4,
  (-Math.PI * 3) / 4,
];

/**
 * Confrontation dialogue (EN fallback text; part A supplies translations for
 * m0.confront.1-5 / m0.confront.outOfOrder). Story: the three thieves broke
 * into Lior's car in Row B and stole his Jimmy Choo Man perfume.
 */
export const M0_CONFRONT_LINES: DialogueLine[] = [
  {
    speaker: 'KFIR',
    speakerKey: 'speaker.KFIR',
    text: "Hey! IKEA security. Step away from my friend's car—slowly.",
    textKey: 'm0.confront.1',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: 'Relax, officer... we were just admiring the paint job.',
    textKey: 'm0.confront.2',
  },
  {
    speaker: 'KFIR',
    speakerKey: 'speaker.KFIR',
    text: "Funny. The paint job didn't smash its own window. What's in your hand—is that Jimmy Choo?",
    textKey: 'm0.confront.3',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: "Uh... it's mine! I always smell this good!",
    textKey: 'm0.confront.4',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: 'Forget it—split up and run!',
    textKey: 'm0.confront.5',
  },
];

export const M0_CONFRONT_LINES_OUT_OF_ORDER: DialogueLine[] = [
  {
    speaker: 'KFIR',
    speakerKey: 'speaker.KFIR',
    text: "Hey! IKEA security. Step away from my friend's car—slowly.",
    textKey: 'm0.confront.1',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: "Wait—how did you find us so fast?! You didn't even check the control room!",
    textKey: 'm0.confront.outOfOrder',
  },
  {
    speaker: 'KFIR',
    speakerKey: 'speaker.KFIR',
    text: "Funny. The paint job didn't smash its own window. What's in your hand—is that Jimmy Choo?",
    textKey: 'm0.confront.3',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: "Uh... it's mine! I always smell this good!",
    textKey: 'm0.confront.4',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: 'Forget it—split up and run!',
    textKey: 'm0.confront.5',
  },
];

/** Objectives in which the thieves can be questioned (head-outside is the
 *  out-of-order shortcut; talk/CCTV stages only show them, e.g. on CAM 02). */
export const M0_QUESTIONABLE_OBJECTIVES: ReadonlySet<string> = new Set([
  'm0-head-outside',
  'm0-question-suspects',
]);

/** All objectives before the chase; rewinding into any resets the huddle. */
const M0_PRE_CHASE_OBJECTIVES: ReadonlySet<string> = new Set([
  'm0-talk-lior',
  'm0-check-cctv',
  'm0-head-outside',
  'm0-question-suspects',
]);

/**
 * Lior's broken-into car, Row B. East side faces CAM 02 (44.5, 9.2, 62 ->
 * lookAt 20, 1.4, 34), so the thieves huddle on the camera side of the car.
 * They stay hidden in the lot until the control-room CCTV check is done
 * (visible on the feed while the terminal is open), so Kfir cannot simply
 * walk outside and see them standing there while Lior is still talking.
 */
export const M0_LIOR_CAR_POSITION = new THREE.Vector3(24.0, 0, 43.0);
export const M0_LIOR_CAR_YAW = 0;
export const M0_LIOR_CAR_COLLIDER_ID = 'm0-lior-car';

export type SuspectIntroPhase = 'huddle' | 'fleeing' | 'stopped';

/** Shared black-clad thief looks (alpha, bravo, charlie). The CCTV replay
 *  ghosts reuse these so the recording matches the men in the lot. */
export const M0_THIEF_VISUALS: readonly NpcVisualConfig[] = [
  {
    variant: 'default',
    casual: true,
    hairStyle: 'highFade',
    hairColor: 0x171717,
    skinColor: 0xddb492,
    shirtColor: 0x27272a,
    jacketColor: 0x111318,
    pantsColor: 0x090b0e,
    buildScale: { width: 0.94, depth: 0.94, height: 1.04 },
  },
  {
    variant: 'default',
    casual: true,
    hairStyle: 'short',
    hairColor: 0x262626,
    beardStyle: 'light',
    beardColor: 0x1f2937,
    skinColor: 0xd0a27d,
    shirtColor: 0x1e293b,
    jacketColor: 0x18181b,
    pantsColor: 0x111827,
    buildScale: { width: 1.09, depth: 1.08, height: 0.99 },
  },
  {
    variant: 'default',
    casual: true,
    hairStyle: 'ponytail',
    hairColor: 0x111827,
    skinColor: 0xe6bf9f,
    shirtColor: 0x0f1115,
    pantsColor: 0x0a0d12,
    buildScale: { width: 1.0, depth: 1.0, height: 1.01 },
  },
];

interface SuspectActorConfig {
  id: 'm0-suspect-alpha' | 'm0-suspect-bravo' | 'm0-suspect-charlie';
  huddlePos: THREE.Vector3;
  huddleYaw: number;
  fleeWaypoints: readonly THREE.Vector3[];
  visual: NpcVisualConfig;
  accessory: 'hoodie_shades' | 'beanie_sling' | 'cap_vest';
}

export class ParkingLotSuspectActor implements Interactable, ShootableTarget {
  readonly id: 'm0-suspect-alpha' | 'm0-suspect-bravo' | 'm0-suspect-charlie';
  readonly type: InteractableType = 'npc';
  readonly floor: FloorId = 1;
  readonly radius = 3.5;
  readonly hitRadius = 0.72;
  readonly height = 1.78;
  readonly meshGroup = new THREE.Group();

  private readonly rig: NpcModelResult;
  private readonly markerRing: THREE.Mesh;
  private readonly huddlePos: THREE.Vector3;
  private readonly huddleYaw: number;
  private readonly fleeWaypoints: readonly THREE.Vector3[];
  private readonly collision: CollisionManager;
  private readonly getPhase: () => SuspectIntroPhase;
  private readonly canInteractNow: () => boolean;
  private readonly canShootNow: () => boolean;
  private readonly onQuestionTrigger: () => void;
  private readonly onStoppedCallback: (actor: ParkingLotSuspectActor, method: 'pursuit' | 'weapon') => {
    done: number;
    total: number;
  };
  private readonly onNotice?: (msg: string) => void;

  private readonly position = new THREE.Vector3();
  private wpIdx = 0;
  private hits = 0;
  private stopped = false;
  private visible = false;
  private facingYaw = 0;
  private walkCycle = 0;
  private flinchTimer = 0;
  private stumbleTimer = 0;
  private stuckCheckTimer = 0;
  private lastProgressAnchor = new THREE.Vector3();
  private sidestepSign = 1;
  private highlighted = false;
  private idleSeed: number;

  constructor(
    config: SuspectActorConfig,
    palette: MaterialPalette,
    collision: CollisionManager,
    callbacks: {
      getPhase: () => SuspectIntroPhase;
      canInteractNow: () => boolean;
      canShootNow: () => boolean;
      onQuestionTrigger: () => void;
      onStopped: (
        actor: ParkingLotSuspectActor,
        method: 'pursuit' | 'weapon',
      ) => { done: number; total: number };
      onNotice?: (msg: string) => void;
    },
  ) {
    this.id = config.id;
    this.huddlePos = config.huddlePos.clone();
    this.huddleYaw = config.huddleYaw;
    this.fleeWaypoints = config.fleeWaypoints;
    this.collision = collision;
    this.getPhase = callbacks.getPhase;
    this.canInteractNow = callbacks.canInteractNow;
    this.canShootNow = callbacks.canShootNow;
    this.onQuestionTrigger = callbacks.onQuestionTrigger;
    this.onStoppedCallback = callbacks.onStopped;
    this.onNotice = callbacks.onNotice;
    this.idleSeed = config.id === 'm0-suspect-alpha' ? 0.2 : config.id === 'm0-suspect-bravo' ? 1.8 : 3.4;

    this.rig = createNpcModel(palette, config.visual);
    this.rig.root.name = `ParkingSuspectRig_${config.id}`;
    this.attachDistinctBlackAttireProps(config.accessory);

    this.markerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 16),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.markerRing.rotation.x = -Math.PI / 2;
    this.markerRing.position.y = 0.03;

    this.meshGroup.name = `M0Suspect_${config.id}`;
    this.meshGroup.add(this.rig.root, this.markerRing);
    this.resetToHuddle();
  }

  private attachDistinctBlackAttireProps(accessory: SuspectActorConfig['accessory']): void {
    const darkClothMat = new THREE.MeshStandardMaterial({
      color: 0x111318,
      roughness: 0.86,
      flatShading: true,
    });
    const charcoalTrimMat = new THREE.MeshStandardMaterial({
      color: 0x27272a,
      roughness: 0.72,
      flatShading: true,
    });
    const visorMat = new THREE.MeshStandardMaterial({
      color: 0x05070b,
      roughness: 0.2,
      metalness: 0.65,
      flatShading: true,
    });

    if (accessory === 'hoodie_shades') {
      const hoodBack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.3, 0.22), darkClothMat);
      hoodBack.position.set(0, 0.22, -0.06);
      // Sunglasses as two lenses centred on the eyes (eye line y=0.19 in
      // head-group space) with a bridge and temple arms running back to the
      // hood. The old single floating bar read as a mustache on the
      // forehead, especially in profile with the brows visible above it.
      const shades = new THREE.Group();
      shades.name = 'SuspectShades';
      for (const side of [1, -1]) {
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.115, 0.085, 0.035), visorMat);
        lens.name = 'SuspectShadesLens';
        lens.position.set(side * 0.073, 0.19, 0.162);
        const temple = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.03, 0.24), visorMat);
        temple.name = 'SuspectShadesTemple';
        temple.position.set(side * 0.163, 0.205, 0.05);
        shades.add(lens, temple);
      }
      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.025, 0.03), visorMat);
      bridge.name = 'SuspectShadesBridge';
      bridge.position.set(0, 0.205, 0.162);
      shades.add(bridge);
      this.rig.headGroup.add(hoodBack, shades);
    } else if (accessory === 'beanie_sling') {
      const beanie = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.33), charcoalTrimMat);
      beanie.position.set(0, 0.34, -0.01);
      const sling = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 0.32), darkClothMat);
      sling.position.set(0.24, 0.16, -0.04);
      this.rig.headGroup.add(beanie);
      this.rig.torso.add(sling);
    } else {
      const capCrown = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.33), darkClothMat);
      capCrown.position.set(0, 0.33, -0.01);
      const capBrim = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.035, 0.16), visorMat);
      capBrim.position.set(0, 0.28, 0.2);
      const vest = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.42, 0.27), charcoalTrimMat);
      vest.position.set(0, 0.27, 0);
      this.rig.headGroup.add(capCrown, capBrim);
      this.rig.torso.add(vest);
    }
  }

  resetToHuddle(): void {
    this.wpIdx = 0;
    this.hits = 0;
    this.stopped = false;
    this.flinchTimer = 0;
    this.stumbleTimer = 0;
    this.stuckCheckTimer = 0;
    this.walkCycle = 0;
    this.highlighted = false;
    this.position.copy(this.huddlePos);
    this.lastProgressAnchor.copy(this.huddlePos);
    this.facingYaw = this.huddleYaw;
    this.meshGroup.position.copy(this.position);
    this.rig.root.rotation.y = this.facingYaw;
    this.rig.headGroup.rotation.y = 0;
    this.rig.hips.position.y = 0.78 * this.rig.heightScale;
    this.rig.leftArm.rotation.x = 0;
    this.rig.rightArm.rotation.x = 0;
    this.rig.leftLeg.rotation.x = 0;
    this.rig.rightLeg.rotation.x = 0;
    const mat = this.markerRing.material as THREE.MeshBasicMaterial;
    mat.color.setHex(0xf59e0b);
    this.markerRing.visible = true;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.meshGroup.visible = visible;
  }

  isVisible(): boolean {
    return this.visible;
  }

  /** Instant reposition (police-sequence watchdog / boarding snap). */
  teleportTo(pos: THREE.Vector3, facingYaw?: number): void {
    this.position.set(pos.x, 0, pos.z);
    this.meshGroup.position.copy(this.position);
    if (facingYaw !== undefined) {
      this.facingYaw = facingYaw;
      this.rig.root.rotation.y = facingYaw;
    }
    this.lastProgressAnchor.copy(this.position);
  }

  /**
   * Custody walk used by PolicePickupSystem: shuffles toward `target` with
   * hands raised. Direct steering (no collision) — the authored route crosses
   * the open promenade, and the sequence watchdog teleports on timeout.
   * Returns true once within boarding distance of the target.
   */
  walkHandsUpStep(dt: number, target: THREE.Vector3, speed = 1.55): boolean {
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const k = 1 - Math.exp(-12 * dt);
    this.rig.leftArm.rotation.x += (-2.85 - this.rig.leftArm.rotation.x) * k;
    this.rig.rightArm.rotation.x += (-2.85 - this.rig.rightArm.rotation.x) * k;
    this.rig.headGroup.rotation.y = 0;
    if (dist <= 0.38) {
      this.rig.leftLeg.rotation.x += (0 - this.rig.leftLeg.rotation.x) * k;
      this.rig.rightLeg.rotation.x += (0 - this.rig.rightLeg.rotation.x) * k;
      this.rig.hips.position.y += (0.72 * this.rig.heightScale - this.rig.hips.position.y) * k;
      return true;
    }
    const step = Math.min(dist, speed * dt);
    this.position.x += (dx / dist) * step;
    this.position.z += (dz / dist) * step;
    this.position.y = 0;
    this.meshGroup.position.copy(this.position);
    const desiredYaw = Math.atan2(dx, dz);
    let yawDiff = desiredYaw - this.facingYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.facingYaw += yawDiff * Math.min(1, 8 * dt);
    this.rig.root.rotation.y = this.facingYaw;
    this.walkCycle += speed * dt * 3.4;
    const swing = Math.sin(this.walkCycle) * 0.42;
    this.rig.hips.position.y =
      0.74 * this.rig.heightScale + Math.abs(Math.cos(this.walkCycle)) * 0.025;
    this.rig.leftLeg.rotation.x = swing;
    this.rig.rightLeg.rotation.x = -swing;
    return dist - step <= 0.38;
  }

  isStopped(): boolean {
    return this.stopped;
  }

  forceStopped(): void {
    this.hits = HITS_TO_STOP;
    this.stopped = true;
    this.stumbleTimer = 0;
    this.flinchTimer = 0;
    this.markerRing.visible = false;
  }

  getWorldPosition(): THREE.Vector3 {
    return this.position;
  }

  getFacingYaw(): number {
    return this.facingYaw;
  }

  faceToward(target: THREE.Vector3): void {
    const dx = target.x - this.position.x;
    const dz = target.z - this.position.z;
    if (Math.hypot(dx, dz) > 0.05) {
      this.facingYaw = Math.atan2(dx, dz);
      this.rig.root.rotation.y = this.facingYaw;
    }
  }

  /** HitscanSystem computes basePos.y = center.y - height * 0.5, so return position.y + height * 0.5. */
  getWorldCenter(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + this.height * 0.5, this.position.z);
  }

  canInteract(): boolean {
    return this.visible && !this.stopped && this.canInteractNow();
  }

  isShootable(): boolean {
    return this.visible && !this.stopped && this.canShootNow();
  }

  /** Expose slightly generous radius for hitscan targets without shrinking interact radius. */
  getHitscanRadius(): number {
    return this.hitRadius;
  }

  getPromptText(): string {
    return this.getPhase() === 'huddle'
      ? i18n.t('mprop.m0-question-suspects')
      : i18n.t('mprop.m0-stop-suspect');
  }

  getPriority(): number {
    return this.getPhase() === 'fleeing' ? 1.95 : 1.7;
  }

  setHighlighted(highlighted: boolean): void {
    this.highlighted = highlighted;
    const mat = this.markerRing.material as THREE.MeshBasicMaterial;
    const baseHex = this.getPhase() === 'huddle' ? 0xf59e0b : 0xef4444;
    mat.color.setHex(highlighted ? 0x2ecc71 : baseHex);
    this.markerRing.scale.setScalar(highlighted ? 1.2 : 1.0);
  }

  onInteract(): void {
    if (!this.canInteract()) return;
    if (this.getPhase() === 'huddle') {
      this.onQuestionTrigger();
      return;
    }
    if (this.getPhase() === 'fleeing') {
      this.stopSuspect('pursuit');
    }
  }

  onShotHit(): { notice?: string } {
    if (!this.isShootable()) return {};
    this.hits += 1;
    this.flinchTimer = 0.42;
    this.stumbleTimer = 0.55;
    if (this.hits >= HITS_TO_STOP) {
      const { done, total } = this.stopSuspect('weapon');
      return { notice: i18n.t('m0.suspect.stopped', { done, total }) };
    }
    const left = HITS_TO_STOP - this.hits;
    return { notice: i18n.t('m0.suspect.hit', { left }) };
  }

  private stopSuspect(method: 'pursuit' | 'weapon'): { done: number; total: number } {
    if (this.stopped) return { done: HITS_TO_STOP, total: 3 };
    this.hits = HITS_TO_STOP;
    this.stopped = true;
    this.markerRing.visible = false;
    const progress = this.onStoppedCallback(this, method);
    if (method === 'pursuit') {
      this.onNotice?.(i18n.t('m0.suspect.stopped', progress));
    }
    return progress;
  }

  stepActor(
    dt: number,
    options: {
      phase: SuspectIntroPhase;
      playerPos?: THREE.Vector3;
      otherSuspects: readonly ParkingLotSuspectActor[];
      dynamicProps?: DynamicPropSystem;
      runSpeed: number;
    },
  ): void {
    if (!this.visible) return;

    this.markerRing.visible = !this.stopped;
    const mat = this.markerRing.material as THREE.MeshBasicMaterial;
    if (!this.stopped) {
      const baseHex = options.phase === 'huddle' ? 0xf59e0b : 0xef4444;
      mat.color.setHex(this.highlighted ? 0x2ecc71 : baseHex);
    }

    if (this.flinchTimer > 0) this.flinchTimer = Math.max(0, this.flinchTimer - dt);
    if (this.stumbleTimer > 0) this.stumbleTimer = Math.max(0, this.stumbleTimer - dt);

    if (this.stopped) {
      const k = 1 - Math.exp(-12 * dt);
      this.rig.hips.position.y +=
        (0.66 * this.rig.heightScale - this.rig.hips.position.y) * k;
      this.rig.leftArm.rotation.x += (-2.7 - this.rig.leftArm.rotation.x) * k;
      this.rig.rightArm.rotation.x += (-2.7 - this.rig.rightArm.rotation.x) * k;
      this.rig.leftLeg.rotation.x += (0 - this.rig.leftLeg.rotation.x) * k;
      this.rig.rightLeg.rotation.x += (0 - this.rig.rightLeg.rotation.x) * k;
      return;
    }

    if (options.phase === 'huddle') {
      // Subtle suspicious idle posture: occasional glancing around in their black jackets
      this.idleSeed += dt * 1.4;
      this.rig.headGroup.rotation.y = Math.sin(this.idleSeed) * 0.28;
      this.rig.hips.position.y =
        0.78 * this.rig.heightScale + Math.sin(this.idleSeed * 1.5) * 0.01;
      this.rig.leftLeg.rotation.x = 0;
      this.rig.rightLeg.rotation.x = 0;
      this.rig.leftArm.rotation.x = 0.06;
      this.rig.rightArm.rotation.x = -0.06;
      return;
    }

    // Fleeing navigation through the Parking Lot with obstacle avoidance & anti-stuck recovery
    this.rig.headGroup.rotation.y = 0;
    const wp = this.fleeWaypoints[this.wpIdx % this.fleeWaypoints.length];
    const toWpX = wp.x - this.position.x;
    const toWpZ = wp.z - this.position.z;
    const distToWp = Math.hypot(toWpX, toWpZ);
    if (distToWp < 1.35) {
      this.wpIdx = (this.wpIdx + 1) % this.fleeWaypoints.length;
    }

    let desiredX = distToWp > 1e-4 ? toWpX / distToWp : 0;
    let desiredZ = distToWp > 1e-4 ? toWpZ / distToWp : 1;

    // Gentle evasive bias away from chasing player while keeping open paths
    if (options.playerPos && options.playerPos.y < 3.0) {
      const awayX = this.position.x - options.playerPos.x;
      const awayZ = this.position.z - options.playerPos.z;
      const pDist = Math.hypot(awayX, awayZ);
      if (pDist > 1.8 && pDist < 5.2) {
        const w = (1 - pDist / 5.2) * 0.65;
        desiredX += (awayX / pDist) * w;
        desiredZ += (awayZ / pDist) * w;
      }
    }

    // Inter-suspect separation so fleeing suspects never overlap or pin each other
    for (const other of options.otherSuspects) {
      if (
        other === this ||
        other.isStopped() ||
        Math.abs(other.position.y - this.position.y) >= 2.0
      ) {
        continue;
      }
      const sx = this.position.x - other.position.x;
      const sz = this.position.z - other.position.z;
      const sDist = Math.hypot(sx, sz);
      if (sDist > 1e-4 && sDist < 1.55) {
        const push = (1.55 - sDist) / 1.55;
        desiredX += (sx / sDist) * push * 1.4;
        desiredZ += (sz / sDist) * push * 1.4;
      }
    }

    // Repulsion from dynamic Parking Lot traffic cones / barriers
    if (options.dynamicProps) {
      for (const prop of options.dynamicProps.getProps()) {
        const px = this.position.x - prop.position.x;
        const pz = this.position.z - prop.position.z;
        const avoidDist = prop.radius + 0.9;
        const pDist = Math.hypot(px, pz);
        if (pDist > 1e-4 && pDist < avoidDist) {
          const push = ((avoidDist - pDist) / avoidDist) * 1.65;
          desiredX += (px / pDist) * push;
          desiredZ += (pz / pDist) * push;
        }
      }
    }

    // Soft lot boundary push so suspects stay outside on open asphalt
    if (this.position.x < LOT_MIN_X + 1.4) desiredX += 1.5;
    if (this.position.x > LOT_MAX_X - 1.4) desiredX -= 1.5;
    if (this.position.z < LOT_MIN_Z + 1.4) desiredZ += 1.5;
    if (this.position.z > LOT_MAX_Z - 1.4) desiredZ -= 1.5;

    let dLen = Math.hypot(desiredX, desiredZ);
    if (dLen > 1e-4) {
      desiredX /= dLen;
      desiredZ /= dLen;
    } else {
      desiredX = 0;
      desiredZ = 1;
    }

    // Multi-angle collision lookahead steering around parked cars, lamps, curbs, and walls
    const baseAngle = Math.atan2(desiredX, desiredZ);
    let steerDirX = desiredX;
    let steerDirZ = desiredZ;
    let foundClearDir = false;
    let bestClearScore = -1;
    let bestFallbackX = desiredX;
    let bestFallbackZ = desiredZ;

    for (const offset of LOOKAHEAD_ANGLES_RAD) {
      const ang = baseAngle + offset * this.sidestepSign;
      const tx = Math.sin(ang);
      const tz = Math.cos(ang);
      const probeX = this.position.x + tx * 1.15;
      const probeZ = this.position.z + tz * 1.15;
      if (
        probeX < LOT_MIN_X ||
        probeX > LOT_MAX_X ||
        probeZ < LOT_MIN_Z ||
        probeZ > LOT_MAX_Z
      ) {
        continue;
      }
      const probe = this.collision.resolvePlayerMovement(
        this.position,
        new THREE.Vector3(tx * 1.15, 0, tz * 1.15),
        0.35,
        1.75,
      );
      if (!probe.hitWall) {
        steerDirX = tx;
        steerDirZ = tz;
        foundClearDir = true;
        break;
      }
      const movedDist = Math.hypot(
        probe.position.x - this.position.x,
        probe.position.z - this.position.z,
      );
      if (movedDist > bestClearScore) {
        bestClearScore = movedDist;
        bestFallbackX = tx;
        bestFallbackZ = tz;
      }
    }

    if (!foundClearDir) {
      steerDirX = bestFallbackX;
      steerDirZ = bestFallbackZ;
    }

    const effectiveSpeed = this.stumbleTimer > 0 ? Math.min(2.0, options.runSpeed * 0.45) : options.runSpeed;
    const delta = new THREE.Vector3(steerDirX * effectiveSpeed * dt, 0, steerDirZ * effectiveSpeed * dt);
    const resolved = this.collision.resolvePlayerMovement(this.position, delta, 0.36, 1.75);
    this.position.set(
      THREE.MathUtils.clamp(resolved.position.x, LOT_MIN_X, LOT_MAX_X),
      0,
      THREE.MathUtils.clamp(resolved.position.z, LOT_MIN_Z, LOT_MAX_Z),
    );
    this.meshGroup.position.copy(this.position);

    // Stuck watchdog: if colliding or displaced < 0.42m over 0.65s, flip sidestep and advance waypoint
    this.stuckCheckTimer += dt;
    if (this.stuckCheckTimer >= 0.65) {
      const moved = this.position.distanceTo(this.lastProgressAnchor);
      if (moved < 0.42) {
        this.sidestepSign *= -1;
        this.wpIdx = (this.wpIdx + 1) % this.fleeWaypoints.length;
      }
      this.lastProgressAnchor.copy(this.position);
      this.stuckCheckTimer = 0;
    }

    const desiredYaw = Math.atan2(steerDirX, steerDirZ);
    let yawDiff = desiredYaw - this.facingYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.facingYaw += yawDiff * Math.min(1, 10 * dt);
    this.rig.root.rotation.y = this.facingYaw;

    this.walkCycle += effectiveSpeed * dt * 4.4;
    const swing = Math.sin(this.walkCycle) * 0.64;
    this.rig.hips.position.y =
      0.78 * this.rig.heightScale + Math.abs(Math.cos(this.walkCycle)) * 0.04;
    this.rig.leftLeg.rotation.x = swing;
    this.rig.rightLeg.rotation.x = -swing;
    if (this.flinchTimer > 0) {
      this.rig.leftArm.rotation.x = -1.6;
      this.rig.rightArm.rotation.x = -1.6;
    } else {
      this.rig.leftArm.rotation.x = -swing * 0.85;
      this.rig.rightArm.rotation.x = swing * 0.85;
    }
  }
}

class SuspectShootableAdapter implements ShootableTarget {
  readonly id: string;
  readonly radius: number;
  readonly height: number;
  private readonly actor: ParkingLotSuspectActor;

  constructor(actor: ParkingLotSuspectActor) {
    this.id = actor.id;
    this.radius = actor.getHitscanRadius();
    this.height = actor.height;
    this.actor = actor;
  }

  getWorldCenter(): THREE.Vector3 {
    return this.actor.getWorldCenter();
  }

  isShootable(): boolean {
    return this.actor.isShootable();
  }

  onShotHit(): { notice?: string } {
    return this.actor.onShotHit();
  }
}

/**
 * Manages the Parking Lot opening mission encounter (`mission-00`):
 * three visually distinct suspects in black clothing who huddle near the Main Entrance lot,
 * respond to Kfir's questioning, and bolt along collision-avoiding routes until stopped
 * via close-range pursuit `[E]` or the existing firearm system.
 */
export class ParkingLotIntroSystem {
  readonly group = new THREE.Group();
  private readonly missions: MissionManager;
  private readonly dialogue: DialogueManager;
  private readonly dynamicProps?: DynamicPropSystem;
  private readonly suspects: readonly ParkingLotSuspectActor[];
  private readonly shootables: readonly ShootableTarget[];
  private readonly onNotice?: (msg: string) => void;
  private readonly onSuspectStateChange?: () => void;
  private readonly collision: CollisionManager;
  private readonly liorCarGroup: THREE.Group;
  private readonly alarmLightMat: THREE.MeshStandardMaterial;
  private readonly alarmBlinkMat: THREE.MeshStandardMaterial;

  private phase: SuspectIntroPhase = 'huddle';
  private fleeGraceTimer = 0;
  private fleeBurstTimer = 0;
  private sessionToken = 0;
  private lastPlayerPos: THREE.Vector3 | null = null;
  /** PolicePickupSystem drives the suspects; update() must not override them. */
  private custodyMode = false;
  /** Thieves have boarded the police car and left the lot. */
  private takenAway = false;
  private alarmTimer = 0;
  /** CCTV terminal open: thieves render on the feed even before the check completes. */
  private cctvPreviewActive = false;
  /** Break-in replay playing: ghost actors own the feed, real thieves hide. */
  private cctvReplayActive = false;

  constructor(options: {
    missions: MissionManager;
    dialogue: DialogueManager;
    palette: MaterialPalette;
    interactions: InteractionManager;
    collision: CollisionManager;
    dynamicProps?: DynamicPropSystem;
    onNotice?: (msg: string) => void;
    onSuspectStateChange?: () => void;
  }) {
    this.group.name = 'ParkingLotIntroSystemRoot';
    this.collision = options.collision;
    this.missions = options.missions;
    this.dialogue = options.dialogue;
    this.dynamicProps = options.dynamicProps;
    this.onNotice = options.onNotice;
    this.onSuspectStateChange = options.onSuspectStateChange;

    const getPhase = (): SuspectIntroPhase => this.phase;
    const isMission00Active = (): boolean =>
      this.missions.getActiveMission()?.id === 'mission-00' &&
      this.missions.getStatus() === 'active';

    const canInteractNow = (): boolean => {
      if (!isMission00Active()) return false;
      const objId = this.missions.getActiveObjective()?.id;
      if (this.phase === 'huddle') {
        return (
          objId !== undefined &&
          M0_QUESTIONABLE_OBJECTIVES.has(objId) &&
          !this.dialogue.isActive()
        );
      }
      if (this.phase === 'fleeing') {
        return objId === 'm0-stop-suspects' && this.fleeGraceTimer <= 0;
      }
      return false;
    };

    const canShootNow = (): boolean =>
      isMission00Active() &&
      this.phase === 'fleeing' &&
      this.missions.getActiveObjective()?.id === 'm0-stop-suspects';

    const onQuestionTrigger = (): void => {
      this.startQuestionDialogue();
    };

    const onStopped = (_actor: ParkingLotSuspectActor): { done: number; total: number } => {
      const total = this.suspects.length;
      const done = this.suspects.filter((s) => s.isStopped()).length;
      this.missions.refreshObjectiveHud();
      this.onSuspectStateChange?.();
      if (done >= total) {
        this.phase = 'stopped';
        this.missions.notifyInteract('m0-suspects-stopped');
      }
      return { done, total };
    };

    const configs: SuspectActorConfig[] = [
      {
        id: 'm0-suspect-alpha',
        huddlePos: new THREE.Vector3(25.9, 0, 41.4),
        huddleYaw: -1.25,
        fleeWaypoints: [
          new THREE.Vector3(20.5, 0, 37.5),
          new THREE.Vector3(14.5, 0, 46.5),
          new THREE.Vector3(4.5, 0, 46.5),
          new THREE.Vector3(-7.5, 0, 44.0),
          new THREE.Vector3(-7.5, 0, 33.5),
          new THREE.Vector3(7.5, 0, 29.2),
          new THREE.Vector3(20.5, 0, 35.5),
        ],
        visual: M0_THIEF_VISUALS[0],
        accessory: 'hoodie_shades',
      },
      {
        id: 'm0-suspect-bravo',
        huddlePos: new THREE.Vector3(26.2, 0, 43.6),
        huddleYaw: -1.85,
        fleeWaypoints: [
          new THREE.Vector3(27.5, 0, 40.5),
          new THREE.Vector3(43.5, 0, 41.2),
          new THREE.Vector3(46.5, 0, 52.5),
          new THREE.Vector3(33.0, 0, 56.5),
          new THREE.Vector3(25.5, 0, 46.5),
          new THREE.Vector3(22.5, 0, 37.5),
        ],
        visual: M0_THIEF_VISUALS[1],
        accessory: 'beanie_sling',
      },
      {
        id: 'm0-suspect-charlie',
        huddlePos: new THREE.Vector3(25.6, 0, 45.4),
        huddleYaw: -2.45,
        fleeWaypoints: [
          new THREE.Vector3(20.5, 0, 48.5),
          new THREE.Vector3(9.5, 0, 53.5),
          new THREE.Vector3(9.5, 0, 65.5),
          new THREE.Vector3(32.5, 0, 65.5),
          new THREE.Vector3(32.5, 0, 49.5),
          new THREE.Vector3(21.5, 0, 43.5),
        ],
        visual: M0_THIEF_VISUALS[2],
        accessory: 'cap_vest',
      },
    ];

    this.suspects = configs.map(
      (cfg) =>
        new ParkingLotSuspectActor(cfg, options.palette, options.collision, {
          getPhase,
          canInteractNow,
          canShootNow,
          onQuestionTrigger,
          onStopped,
          onNotice: this.onNotice,
        }),
    );

    this.shootables = this.suspects.map((s) => new SuspectShootableAdapter(s));

    for (const suspect of this.suspects) {
      this.group.add(suspect.meshGroup);
      options.interactions.register(suspect);
    }

    const car = this.buildLiorCar(options.palette);
    this.liorCarGroup = car.group;
    this.alarmLightMat = car.alarmLightMat;
    this.alarmBlinkMat = car.alarmBlinkMat;
    this.group.add(this.liorCarGroup);
    // Toggleable collider: only solid while mission-00 is active, so the
    // mission-scoped car can never softlock the lot in later missions.
    this.collision.addOrientedBox(
      M0_LIOR_CAR_COLLIDER_ID,
      new THREE.Vector3(M0_LIOR_CAR_POSITION.x, 0.75, M0_LIOR_CAR_POSITION.z),
      new THREE.Vector3(0.98, 0.75, 2.1),
      M0_LIOR_CAR_YAW,
      true,
    );
    this.collision.setColliderEnabled(M0_LIOR_CAR_COLLIDER_ID, false);
    this.liorCarGroup.visible = false;
  }

  /**
   * Lior's car with break-in dressing: open driver door on the CAM 02 side,
   * smashed-window glass shards on the asphalt, and a blinking alarm beacon.
   */
  private buildLiorCar(palette: MaterialPalette): {
    group: THREE.Group;
    alarmLightMat: THREE.MeshStandardMaterial;
    alarmBlinkMat: THREE.MeshStandardMaterial;
  } {
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x7c2d12,
      roughness: 0.32,
      metalness: 0.45,
      flatShading: true,
    });
    const built = createParkedCar(palette, bodyMat);
    const group = built.group;
    group.name = 'M0LiorCar';
    group.position.copy(M0_LIOR_CAR_POSITION);
    group.rotation.y = M0_LIOR_CAR_YAW;

    // Open front door, swung out on the east (camera) side.
    const doorPivot = new THREE.Group();
    doorPivot.position.set(0.96, 0, 0.95);
    doorPivot.rotation.y = -1.05;
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.95, 1.05), bodyMat);
    door.position.set(0, 0.78, -0.52);
    door.castShadow = true;
    const doorGlass = new THREE.Mesh(
      new THREE.BoxGeometry(0.05, 0.34, 0.9),
      // Dark tinted glass, matching every other non-Kfir car.
      new THREE.MeshStandardMaterial({
        color: 0x0b1420,
        roughness: 0.12,
        metalness: 0.55,
        emissive: 0x0a1626,
        emissiveIntensity: 0.35,
        flatShading: true,
      }),
    );
    doorGlass.name = 'car-window-door';
    doorGlass.userData.tintedWindow = true;
    doorGlass.position.set(0, 1.28, -0.52);
    doorPivot.add(door, doorGlass);
    group.add(doorPivot);

    // Smashed side window: dark opening + glass shards scattered beside the car.
    const smashedWindow = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.42, 0.85),
      new THREE.MeshStandardMaterial({ color: 0x0a0f16, roughness: 0.9, flatShading: true }),
    );
    smashedWindow.position.set(0.85, 1.18, 0.35);
    group.add(smashedWindow);
    const shardMat = new THREE.MeshStandardMaterial({
      color: 0xcfe9f7,
      roughness: 0.1,
      metalness: 0.2,
      transparent: true,
      opacity: 0.8,
      emissive: 0x9fd4ef,
      emissiveIntensity: 0.25,
      flatShading: true,
    });
    const shardOffsets: Array<[number, number, number]> = [
      [1.35, 0.5, 0.4], [1.6, 0.1, 1.2], [1.25, 0.9, 2.1], [1.8, 0.75, 0.9],
      [1.45, -0.25, 1.7], [1.15, 0.25, 2.8], [1.7, 1.15, 2.4], [1.3, 1.35, 0.2],
    ];
    for (const [sx, sz, rot] of shardOffsets) {
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.03, 3), shardMat);
      shard.position.set(sx, 0.025, sz);
      shard.rotation.y = rot;
      group.add(shard);
    }

    // Alarm beacon on the dash + blinking indicator lamps.
    const alarmLightMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.15,
      roughness: 0.3,
      flatShading: true,
    });
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.09, 8, 6), alarmLightMat);
    beacon.position.set(0, 1.56, 0.55);
    group.add(beacon);
    const alarmBlinkMat = new THREE.MeshStandardMaterial({
      color: 0x92400e,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.1,
      roughness: 0.3,
      flatShading: true,
    });
    for (const bx of [-0.8, 0.8]) {
      const blinker = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.06), alarmBlinkMat);
      blinker.position.set(bx, 0.62, 2.08);
      group.add(blinker);
      const blinkerRear = blinker.clone();
      blinkerRear.position.z = -2.08;
      group.add(blinkerRear);
    }
    return { group, alarmLightMat, alarmBlinkMat };
  }

  private startQuestionDialogue(): void {
    if (this.dialogue.isActive() || this.phase !== 'huddle') return;
    const token = this.sessionToken;
    const outOfOrder = !this.missions.hasCheckedControlRoomCctv('mission-00');
    if (outOfOrder) {
      this.missions.setConfrontedOutOfOrder('mission-00', true);
    }

    // Register the closest active huddle suspect so the dialogue camera frames
    // the actual thief in the parking lot rather than any unrelated store NPC.
    let speakerSuspect = this.suspects[0];
    if (this.lastPlayerPos) {
      let bestDistSq = Infinity;
      for (const s of this.suspects) {
        const dSq = s.getWorldPosition().distanceToSquared(this.lastPlayerPos);
        if (dSq < bestDistSq) {
          bestDistSq = dSq;
          speakerSuspect = s;
        }
      }
      for (const s of this.suspects) {
        s.faceToward(this.lastPlayerPos);
      }
    }
    const suspectPos = speakerSuspect.getWorldPosition().clone();
    const suspectYaw = speakerSuspect.getFacingYaw();
    const localizedSpeaker = i18n.t('speaker.SUSPECT IN BLACK');
    this.dialogue.registerSpeaker('SUSPECT IN BLACK', suspectPos, suspectYaw, 1.58, false);
    this.dialogue.registerSpeaker('speaker.SUSPECT IN BLACK', suspectPos, suspectYaw, 1.58, false);
    if (localizedSpeaker) {
      this.dialogue.registerSpeaker(localizedSpeaker, suspectPos, suspectYaw, 1.58, false);
    }

    const lines = outOfOrder ? M0_CONFRONT_LINES_OUT_OF_ORDER : M0_CONFRONT_LINES;
    this.dialogue.start(localizedSpeaker, lines, () => {
      if (token !== this.sessionToken) return;
      if (this.missions.getActiveMission()?.id !== 'mission-00') return;
      const objId = this.missions.getActiveObjective()?.id;
      if (objId !== undefined && M0_QUESTIONABLE_OBJECTIVES.has(objId)) {
        this.triggerFlee(true);
        this.missions.notifyInteract('m0-suspects-question');
      }
    });
  }

  triggerFlee(fromInteraction = true): void {
    if (this.phase === 'fleeing' || this.phase === 'stopped') return;
    this.phase = 'fleeing';
    this.fleeGraceTimer = fromInteraction ? 0.5 : 0;
    this.fleeBurstTimer = 1.0;
    sfx.playSecurityAlert();
    sfx.playRadio();
  }

  handleScriptEvent(eventId: string): void {
    if (eventId === 'm0_suspects_flee') {
      this.triggerFlee(false);
    }
  }

  getSuspects(): readonly ParkingLotSuspectActor[] {
    return this.suspects;
  }

  getShootableTargets(): readonly ShootableTarget[] {
    return this.shootables;
  }

  getPhase(): SuspectIntroPhase {
    return this.phase;
  }

  setCctvPreviewActive(active: boolean): void {
    this.cctvPreviewActive = active;
  }

  setCctvReplayActive(active: boolean): void {
    this.cctvReplayActive = active;
  }

  isCctvReplayActive(): boolean {
    return this.cctvReplayActive;
  }

  /**
   * Thieves are revealed once the CCTV-check objective is behind Kfir
   * (head-outside onward), or while he is looking at the CCTV terminal.
   * During talk-lior / check-cctv they are not standing visible in the lot.
   */
  areThievesRevealed(): boolean {
    if (this.missions.getActiveMission()?.id !== 'mission-00') return false;
    // During the rewind replay only the CCTV-layer ghosts are on the feed;
    // the real thieves must not double up next to their recorded selves.
    if (this.cctvReplayActive) return false;
    if (this.cctvPreviewActive) return true;
    const objId = this.missions.getActiveObjective()?.id;
    return (
      objId !== undefined &&
      objId !== 'm0-talk-lior' &&
      objId !== 'm0-check-cctv'
    );
  }

  getStoppedIds(): string[] {
    return this.suspects.filter((s) => s.isStopped()).map((s) => s.id);
  }

  restoreStoppedIds(ids: readonly string[]): void {
    this.custodyMode = false;
    for (const suspect of this.suspects) {
      suspect.resetToHuddle();
      if (ids.includes(suspect.id)) {
        suspect.forceStopped();
      }
    }
    const objId = this.missions.getActiveObjective()?.id;
    const isM0 = this.missions.getActiveMission()?.id === 'mission-00';
    if (isM0 && objId === 'm0-stop-suspects') {
      this.takenAway = false;
      this.phase = this.suspects.every((s) => s.isStopped()) ? 'stopped' : 'fleeing';
    } else if (isM0 && objId === 'm0-police-pickup') {
      // Mid-police reload: thieves wait hands-up; PolicePickupSystem restarts
      // via the refired onStartEvent (or GameEngine's restore check).
      this.takenAway = false;
      this.phase = 'stopped';
      for (const suspect of this.suspects) suspect.forceStopped();
    } else if (isM0 && (objId === 'm0-recover-perfume' || objId === 'm0-return-lior')) {
      this.takenAway = true;
      this.phase = 'stopped';
      for (const suspect of this.suspects) {
        suspect.forceStopped();
        suspect.setVisible(false);
      }
    } else {
      this.takenAway = false;
      this.phase = 'huddle';
    }
  }

  reset(): void {
    this.sessionToken += 1;
    this.phase = 'huddle';
    this.fleeGraceTimer = 0;
    this.fleeBurstTimer = 0;
    this.custodyMode = false;
    this.takenAway = false;
    this.cctvReplayActive = false;
    this.liorCarGroup.visible = false;
    this.collision.setColliderEnabled(M0_LIOR_CAR_COLLIDER_ID, false);
    for (const suspect of this.suspects) {
      suspect.setVisible(false);
      suspect.resetToHuddle();
    }
  }

  isCustodyMode(): boolean {
    return this.custodyMode;
  }

  isTakenAway(): boolean {
    return this.takenAway;
  }

  isLiorCarVisible(): boolean {
    return this.liorCarGroup.visible;
  }

  /**
   * Hands the stopped thieves to PolicePickupSystem: hands-up, visible, and
   * exempt from this system's per-frame stepping until releaseCustody().
   * Safe to call again on sequence restart (idempotent).
   */
  prepareForPolicePickup(): void {
    this.custodyMode = true;
    this.takenAway = false;
    this.phase = 'stopped';
    for (const suspect of this.suspects) {
      suspect.forceStopped();
      suspect.setVisible(true);
    }
  }

  /** Thieves boarded and left; keep them hidden for the rest of mission-00. */
  markTakenAway(): void {
    this.takenAway = true;
    this.phase = 'stopped';
    for (const suspect of this.suspects) {
      suspect.setVisible(false);
    }
  }

  releaseCustody(): void {
    this.custodyMode = false;
  }

  getActiveTargetPosition(dynamicKey: string, referencePos?: THREE.Vector3): THREE.Vector3 | null {
    if (this.missions.getActiveMission()?.id !== 'mission-00') return null;
    if (dynamicKey !== 'm0_suspects') return null;

    let best: ParkingLotSuspectActor | null = null;
    let bestDist = Infinity;
    for (const s of this.suspects) {
      if (s.isStopped()) continue;
      if (!referencePos) return s.getWorldPosition().clone();
      const d = s.getWorldPosition().distanceToSquared(referencePos);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return best ? best.getWorldPosition().clone() : null;
  }

  getStatusText(dynamicKey: string): string | null {
    if (this.missions.getActiveMission()?.id !== 'mission-00') return null;
    if (dynamicKey !== 'm0_suspects') return null;
    const done = this.suspects.filter((s) => s.isStopped()).length;
    return `${done}/${this.suspects.length}`;
  }

  update(dt: number, playerPos?: THREE.Vector3): void {
    if (playerPos) {
      if (!this.lastPlayerPos) {
        this.lastPlayerPos = playerPos.clone();
      } else {
        this.lastPlayerPos.copy(playerPos);
      }
    }
    const activeMission = this.missions.getActiveMission();
    const isM0Active =
      activeMission?.id === 'mission-00' && this.missions.getStatus() === 'active';

    if (!isM0Active) {
      for (const s of this.suspects) {
        s.setVisible(false);
      }
      this.liorCarGroup.visible = false;
      this.collision.setColliderEnabled(M0_LIOR_CAR_COLLIDER_ID, false);
      return;
    }

    // Lior's broken-into car is present from mission start. The thieves
    // themselves stay hidden until after the CCTV check (see
    // areThievesRevealed); the car stays for the whole mission and its
    // collider is only solid while the mission is active.
    this.liorCarGroup.visible = true;
    this.collision.setColliderEnabled(M0_LIOR_CAR_COLLIDER_ID, true);
    this.alarmTimer += dt;
    const alarmOn = Math.sin(this.alarmTimer * 7.0) > 0;
    this.alarmLightMat.emissiveIntensity = alarmOn ? 2.4 : 0.15;
    this.alarmBlinkMat.emissiveIntensity = alarmOn ? 0.1 : 2.0;

    const objId = this.missions.getActiveObjective()?.id;

    // Police sequence owns the thieves (walk-to-car, boarding, hiding).
    if (this.custodyMode) return;

    if (objId === 'm0-stop-suspects' && this.phase === 'huddle') {
      this.phase = 'fleeing';
      this.fleeBurstTimer = 1.0;
    } else if (
      objId !== undefined &&
      M0_PRE_CHASE_OBJECTIVES.has(objId) &&
      this.phase !== 'huddle'
    ) {
      // Rewind (test launch / restore / out-of-order confront that the
      // mission did not skip ahead from): back to the huddle by the car.
      this.phase = 'huddle';
      this.takenAway = false;
      for (const s of this.suspects) s.resetToHuddle();
    } else if (
      objId === 'm0-police-pickup' ||
      objId === 'm0-recover-perfume' ||
      objId === 'm0-return-lior'
    ) {
      this.phase = 'stopped';
      if (objId !== 'm0-police-pickup') this.takenAway = true;
    }

    if (this.fleeGraceTimer > 0) {
      this.fleeGraceTimer = Math.max(0, this.fleeGraceTimer - dt);
    }
    if (this.fleeBurstTimer > 0) {
      this.fleeBurstTimer = Math.max(0, this.fleeBurstTimer - dt);
    }

    const runSpeed = this.fleeBurstTimer > 0 ? 5.85 : 4.65;
    const revealed = this.areThievesRevealed();
    for (const suspect of this.suspects) {
      suspect.setVisible(revealed && !this.takenAway);
      if (this.takenAway || !revealed) continue;
      suspect.stepActor(dt, {
        phase: this.phase,
        playerPos,
        otherSuspects: this.suspects,
        dynamicProps: this.dynamicProps,
        runSpeed,
      });
    }
  }
}
