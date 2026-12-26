import * as THREE from 'three';
import { createNpcModel, type NpcModelResult, type NpcVisualConfig } from '../assets/characters/NpcModel';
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

const CONFRONT_LINES: DialogueLine[] = [
  {
    speaker: 'KFIR',
    speakerKey: 'speaker.KFIR',
    text: "Hey, guys—IKEA security. What are you doing hanging around customers' cars here?",
    textKey: 'm0.confront.1',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: 'Relax, officer... just admiring the paint jobs.',
    textKey: 'm0.confront.2',
  },
  {
    speaker: 'KFIR',
    speakerKey: 'speaker.KFIR',
    text: 'Nobody checks four rows of bumpers in matching black jackets. Show me some ID.',
    textKey: 'm0.confront.3',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: 'Yeah—catch us if you want one! Split up and run!',
    textKey: 'm0.confront.4',
  },
];

const CONFRONT_LINES_OUT_OF_ORDER: DialogueLine[] = [
  {
    speaker: 'KFIR',
    speakerKey: 'speaker.KFIR',
    text: "Hey, guys—IKEA security. What are you doing hanging around customers' cars here?",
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
    text: 'Nobody checks four rows of bumpers in matching black jackets. Show me some ID.',
    textKey: 'm0.confront.3',
  },
  {
    speaker: 'SUSPECT IN BLACK',
    speakerKey: 'speaker.SUSPECT IN BLACK',
    text: 'Yeah—catch us if you want one! Split up and run!',
    textKey: 'm0.confront.4',
  },
];

export type SuspectIntroPhase = 'huddle' | 'fleeing' | 'stopped';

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
      const shades = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.06, 0.04), visorMat);
      shades.position.set(0, 0.19, 0.16);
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

  private phase: SuspectIntroPhase = 'huddle';
  private fleeGraceTimer = 0;
  private fleeBurstTimer = 0;
  private sessionToken = 0;
  private lastPlayerPos: THREE.Vector3 | null = null;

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
          (objId === 'm0-head-outside' || objId === 'm0-question-suspects') &&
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
        huddlePos: new THREE.Vector3(20.6, 0, 39.2),
        huddleYaw: 0.7,
        fleeWaypoints: [
          new THREE.Vector3(14.5, 0, 46.5),
          new THREE.Vector3(4.5, 0, 46.5),
          new THREE.Vector3(-7.5, 0, 44.0),
          new THREE.Vector3(-7.5, 0, 33.5),
          new THREE.Vector3(7.5, 0, 29.2),
          new THREE.Vector3(20.5, 0, 35.5),
        ],
        visual: {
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
        accessory: 'hoodie_shades',
      },
      {
        id: 'm0-suspect-bravo',
        huddlePos: new THREE.Vector3(22.4, 0, 38.9),
        huddleYaw: -0.85,
        fleeWaypoints: [
          new THREE.Vector3(27.5, 0, 40.5),
          new THREE.Vector3(43.5, 0, 41.2),
          new THREE.Vector3(46.5, 0, 52.5),
          new THREE.Vector3(33.0, 0, 56.5),
          new THREE.Vector3(25.5, 0, 46.5),
          new THREE.Vector3(22.5, 0, 37.5),
        ],
        visual: {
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
        accessory: 'beanie_sling',
      },
      {
        id: 'm0-suspect-charlie',
        huddlePos: new THREE.Vector3(21.4, 0, 40.5),
        huddleYaw: Math.PI - 0.1,
        fleeWaypoints: [
          new THREE.Vector3(20.5, 0, 48.5),
          new THREE.Vector3(9.5, 0, 53.5),
          new THREE.Vector3(9.5, 0, 65.5),
          new THREE.Vector3(32.5, 0, 65.5),
          new THREE.Vector3(32.5, 0, 49.5),
          new THREE.Vector3(21.5, 0, 43.5),
        ],
        visual: {
          variant: 'default',
          casual: true,
          hairStyle: 'ponytail',
          hairColor: 0x111827,
          skinColor: 0xe6bf9f,
          shirtColor: 0x0f1115,
          pantsColor: 0x0a0d12,
          buildScale: { width: 1.0, depth: 1.0, height: 1.01 },
        },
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

    const lines = outOfOrder ? CONFRONT_LINES_OUT_OF_ORDER : CONFRONT_LINES;
    this.dialogue.start(localizedSpeaker, lines, () => {
      if (token !== this.sessionToken) return;
      if (this.missions.getActiveMission()?.id !== 'mission-00') return;
      const objId = this.missions.getActiveObjective()?.id;
      if (objId === 'm0-head-outside' || objId === 'm0-question-suspects') {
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

  getStoppedIds(): string[] {
    return this.suspects.filter((s) => s.isStopped()).map((s) => s.id);
  }

  restoreStoppedIds(ids: readonly string[]): void {
    for (const suspect of this.suspects) {
      suspect.resetToHuddle();
      if (ids.includes(suspect.id)) {
        suspect.forceStopped();
      }
    }
    const objId = this.missions.getActiveObjective()?.id;
    if (this.missions.getActiveMission()?.id === 'mission-00' && objId === 'm0-stop-suspects') {
      this.phase = this.suspects.every((s) => s.isStopped()) ? 'stopped' : 'fleeing';
    } else {
      this.phase = 'huddle';
    }
  }

  reset(): void {
    this.sessionToken += 1;
    this.phase = 'huddle';
    this.fleeGraceTimer = 0;
    this.fleeBurstTimer = 0;
    for (const suspect of this.suspects) {
      suspect.setVisible(false);
      suspect.resetToHuddle();
    }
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
      return;
    }

    const objId = this.missions.getActiveObjective()?.id;
    if (objId === 'm0-stop-suspects' && this.phase === 'huddle') {
      this.phase = 'fleeing';
      this.fleeBurstTimer = 1.0;
    } else if (
      (objId === 'm0-head-outside' || objId === 'm0-question-suspects') &&
      this.phase !== 'huddle'
    ) {
      this.phase = 'huddle';
      for (const s of this.suspects) s.resetToHuddle();
    }

    if (this.fleeGraceTimer > 0) {
      this.fleeGraceTimer = Math.max(0, this.fleeGraceTimer - dt);
    }
    if (this.fleeBurstTimer > 0) {
      this.fleeBurstTimer = Math.max(0, this.fleeBurstTimer - dt);
    }

    const runSpeed = this.fleeBurstTimer > 0 ? 5.85 : 4.65;
    for (const suspect of this.suspects) {
      suspect.setVisible(true);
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
