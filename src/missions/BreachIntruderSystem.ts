import * as THREE from 'three';
import { createNpcModel, type NpcModelResult } from '../assets/characters/NpcModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import { sfx } from '../audio/SoundEffects';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable, InteractableType } from '../interaction/Interactable';
import type { InteractionManager } from '../interaction/InteractionManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import type { ShootableTarget } from '../weapons/HitscanSystem';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import type { MissionManager } from './MissionManager';

const HITS_TO_SURRENDER = 3;
const GETAWAY_VAN_POS = new THREE.Vector3(24.0, 0, 48.0);
const WH_JUNCTION_POS = new THREE.Vector3(22.5, 0, -25.0);
const F2_JAMMER_POS = new THREE.Vector3(33.6, 5.8, 2.2);
const DUFFEL_FALLBACK_POS = new THREE.Vector3(24.2, 0, 45.2);
/** Corner waypoints for custody walks around the van / police car. */
const VAN_CORNERS = {
  ne: new THREE.Vector3(28.4, 0, 45.2),
  nw: new THREE.Vector3(19.6, 0, 45.2),
  se: new THREE.Vector3(28.4, 0, 50.8),
  sw: new THREE.Vector3(19.6, 0, 50.8),
} as const;

/** True when the straight custody route would clip the parked van. */
function segmentCrossesVan(from: THREE.Vector3, to: THREE.Vector3): boolean {
  // Van footprint expanded by a walking margin.
  const minX = GETAWAY_VAN_POS.x - 3.0;
  const maxX = GETAWAY_VAN_POS.x + 3.0;
  const minZ = GETAWAY_VAN_POS.z - 1.8;
  const maxZ = GETAWAY_VAN_POS.z + 1.8;
  const dx = to.x - from.x;
  const dz = to.z - from.z;
  let tMin = 0;
  let tMax = 1;
  for (const [origin, delta, lo, hi] of [
    [from.x, dx, minX, maxX],
    [from.z, dz, minZ, maxZ],
  ] as const) {
    if (Math.abs(delta) < 1e-6) {
      if (origin < lo || origin > hi) return false;
      continue;
    }
    let t1 = (lo - origin) / delta;
    let t2 = (hi - origin) / delta;
    if (t1 > t2) [t1, t2] = [t2, t1];
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return false;
  }
  return true;
}

class M8DeviceInteractable implements Interactable, ShootableTarget {
  readonly id: string;
  readonly type: InteractableType = 'activate_switch';
  readonly floor: FloorId;
  readonly radius = 2.6;
  readonly height: number;
  readonly meshGroup = new THREE.Group();

  private readonly worldPos: THREE.Vector3;
  private readonly promptKey: string;
  private readonly fallbackPrompt: string;
  private readonly isEligible: () => boolean;
  private readonly onResolve: () => void;
  private readonly ring: THREE.Mesh;
  private active = false;

  constructor(options: {
    id: string;
    floor: FloorId;
    position: THREE.Vector3;
    height: number;
    promptKey: string;
    fallbackPrompt: string;
    mesh: THREE.Object3D;
    isEligible: () => boolean;
    onResolve: () => void;
  }) {
    this.id = options.id;
    this.floor = options.floor;
    this.worldPos = options.position.clone();
    this.height = options.height;
    this.promptKey = options.promptKey;
    this.fallbackPrompt = options.fallbackPrompt;
    this.isEligible = options.isEligible;
    this.onResolve = options.onResolve;

    this.meshGroup.name = `M8Prop_${options.id}`;
    this.meshGroup.position.copy(options.position);
    this.meshGroup.add(options.mesh);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.38, 0.52, 16),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = 0.04;
    this.meshGroup.add(this.ring);
  }

  setVisible(visible: boolean): void {
    this.active = visible;
    this.ring.visible = visible;
    this.meshGroup.visible = visible;
  }

  setPosition(pos: THREE.Vector3): void {
    this.worldPos.copy(pos);
    this.meshGroup.position.copy(pos);
  }

  getWorldPosition(): THREE.Vector3 {
    return this.worldPos;
  }

  getWorldCenter(): THREE.Vector3 {
    return new THREE.Vector3(
      this.worldPos.x,
      this.worldPos.y + this.height * 0.5,
      this.worldPos.z,
    );
  }

  canInteract(): boolean {
    return this.active && this.isEligible();
  }

  isShootable(): boolean {
    return this.canInteract();
  }

  getPromptText(): string {
    return i18n.t(this.promptKey, undefined) || this.fallbackPrompt;
  }

  getPriority(): number {
    return 1.35;
  }

  setHighlighted(highlighted: boolean): void {
    const mat = this.ring.material as THREE.MeshBasicMaterial;
    mat.color.setHex(highlighted ? 0x2ecc71 : 0xef4444);
    this.ring.scale.setScalar(highlighted ? 1.25 : 1.0);
  }

  onInteract(): void {
    if (!this.canInteract()) return;
    this.onResolve();
  }

  onShotHit(): { notice?: string } {
    if (!this.canInteract()) return {};
    this.onResolve();
    return { notice: i18n.t(`m8.shot.${this.id}`) };
  }
}

interface IntruderActorConfig {
  id: 'm8-intruder-lookout' | 'm8-intruder-leader';
  shirtColor: number;
  bandColor: number;
  skinColor: number;
  whWaypoints?: readonly THREE.Vector3[];
  lotWaypoints: readonly THREE.Vector3[];
  lootDuffel?: boolean;
}

class BreachIntruderActor implements Interactable, ShootableTarget {
  readonly id: 'm8-intruder-lookout' | 'm8-intruder-leader';
  readonly type: InteractableType = 'npc';
  readonly floor: FloorId = 1;
  readonly radius = 3.2;
  readonly height = 1.78;
  readonly meshGroup = new THREE.Group();

  private readonly rig: NpcModelResult;
  private readonly position = new THREE.Vector3();
  private readonly bagVisual: THREE.Mesh | null;
  private readonly markerRing: THREE.Mesh;
  private readonly whWaypoints: readonly THREE.Vector3[];
  private readonly lotWaypoints: readonly THREE.Vector3[];
  private readonly collision: CollisionManager;
  private readonly canConfront: () => boolean;
  private readonly onSurrenderCallback: (actor: BreachIntruderActor) => void;

  private wpIdx = 0;
  private hits = 0;
  private neutralized = false;
  private visible = false;
  private facingYaw = 0;
  private walkCycle = 0;
  private flinchTimer = 0;
  private fledWarehouse = false;
  private activeZone: 'warehouse' | 'lot' = 'lot';

  constructor(
    config: IntruderActorConfig,
    palette: MaterialPalette,
    collision: CollisionManager,
    canConfront: () => boolean,
    onSurrender: (actor: BreachIntruderActor) => void,
  ) {
    this.id = config.id;
    this.collision = collision;
    this.whWaypoints = config.whWaypoints ?? [];
    this.lotWaypoints = config.lotWaypoints;
    this.canConfront = canConfront;
    this.onSurrenderCallback = onSurrender;

    this.rig = createNpcModel(palette, {
      variant: 'default',
      casual: true,
      skinColor: config.skinColor,
      hairColor: 0x111827,
      shirtColor: config.shirtColor,
      pantsColor: 0x0f172a,
    });
    this.rig.root.name = `IntruderRig_${config.id}`;

    // Tactical knit beanie/cap + crimson armband so intruders clearly contrast IKEA staff & shoppers
    const beanieMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.78,
      flatShading: true,
    });
    const beanie = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.14, 0.36), beanieMat);
    beanie.position.y = 0.34;
    const armBand = new THREE.Mesh(
      new THREE.BoxGeometry(0.19, 0.11, 0.19),
      new THREE.MeshStandardMaterial({
        color: config.bandColor,
        emissive: config.bandColor,
        emissiveIntensity: 0.28,
        roughness: 0.5,
        flatShading: true,
      }),
    );
    armBand.position.y = -0.14;
    this.rig.headGroup.add(beanie);
    this.rig.leftArm.add(armBand);

    if (config.lootDuffel) {
      const duffel = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.28, 0.24),
        new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.7, flatShading: true }),
      );
      duffel.position.set(0.24, -0.05, -0.04);
      this.rig.hips.add(duffel);
      this.bagVisual = duffel;
    } else {
      this.bagVisual = null;
    }

    this.markerRing = new THREE.Mesh(
      new THREE.RingGeometry(0.42, 0.56, 16),
      new THREE.MeshBasicMaterial({
        color: 0xef4444,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.markerRing.rotation.x = -Math.PI / 2;
    this.markerRing.position.y = 0.03;

    this.meshGroup.name = `M8Intruder_${config.id}`;
    this.meshGroup.add(this.rig.root, this.markerRing);
    this.placeInZone('lot');
  }

  placeInZone(zone: 'warehouse' | 'lot'): void {
    this.activeZone = zone;
    this.wpIdx = 0;
    const src = zone === 'warehouse' && this.whWaypoints.length > 0 ? this.whWaypoints : this.lotWaypoints;
    this.position.copy(src[0]);
    this.meshGroup.position.copy(this.position);
  }

  getActiveZone(): 'warehouse' | 'lot' {
    return this.activeZone;
  }

  hasFledWarehouse(): boolean {
    return this.fledWarehouse;
  }

  setFledWarehouse(v: boolean): void {
    this.fledWarehouse = v;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.meshGroup.visible = visible;
  }

  isVisible(): boolean {
    return this.visible;
  }

  isNeutralized(): boolean {
    return this.neutralized;
  }

  reset(): void {
    this.hits = 0;
    this.neutralized = false;
    this.flinchTimer = 0;
    this.fledWarehouse = false;
    if (this.bagVisual) this.bagVisual.visible = true;
    this.rig.hips.position.y = 0.78;
    this.rig.leftArm.rotation.x = 0;
    this.rig.rightArm.rotation.x = 0;
    this.rig.leftLeg.rotation.x = 0;
    this.rig.rightLeg.rotation.x = 0;
    this.placeInZone(this.whWaypoints.length > 0 ? 'warehouse' : 'lot');
  }

  forceNeutralized(): void {
    this.hits = HITS_TO_SURRENDER;
    this.neutralized = true;
    if (this.bagVisual) this.bagVisual.visible = false;
    this.markerRing.visible = false;
  }

  getWorldPosition(): THREE.Vector3 {
    return this.position;
  }

  /** Instant reposition (police-sequence watchdog / boarding snap). */
  teleportTo(pos: THREE.Vector3, facingYaw?: number): void {
    this.position.set(pos.x, 0, pos.z);
    this.meshGroup.position.copy(this.position);
    if (facingYaw !== undefined) {
      this.facingYaw = facingYaw;
      this.rig.root.rotation.y = facingYaw;
    }
  }

  /**
   * Custody walk used by PolicePickupSystem: shuffles toward `target`
   * with hands raised. Direct steering, except the getaway van (parked
   * between the confrontation area and the police queue) is routed
   * around via its corners. The sequence watchdog teleports
   * on timeout, so this can never softlock. True once at the target.
   */
  walkHandsUpStep(dt: number, target: THREE.Vector3, speed = 1.55): boolean {
    let goal = target;
    // Route around the van (and the police car west of it, whose boarding
    // queue is on the north side) via the corners on the burglar's side.
    const southOfLane = this.position.z > 49.0 && target.z < 46.5;
    if (segmentCrossesVan(this.position, target) || southOfLane) {
      const eastSide = this.position.x >= GETAWAY_VAN_POS.x;
      const route =
        this.position.z >= GETAWAY_VAN_POS.z
          ? eastSide
            ? [VAN_CORNERS.se, VAN_CORNERS.ne]
            : [VAN_CORNERS.sw, VAN_CORNERS.nw]
          : eastSide
            ? [VAN_CORNERS.ne]
            : [VAN_CORNERS.nw];
      const corner = route.find(
        (c) => Math.hypot(c.x - this.position.x, c.z - this.position.z) > 0.5,
      );
      if (corner) goal = corner;
    }
    const dx = goal.x - this.position.x;
    const dz = goal.z - this.position.z;
    const dist = Math.hypot(dx, dz);
    const k = 1 - Math.exp(-12 * dt);
    this.rig.leftArm.rotation.x += (-2.85 - this.rig.leftArm.rotation.x) * k;
    this.rig.rightArm.rotation.x += (-2.85 - this.rig.rightArm.rotation.x) * k;
    this.markerRing.visible = false;
    if (dist <= 0.38) {
      this.rig.leftLeg.rotation.x += (0 - this.rig.leftLeg.rotation.x) * k;
      this.rig.rightLeg.rotation.x += (0 - this.rig.rightLeg.rotation.x) * k;
      this.rig.hips.position.y += (0.72 - this.rig.hips.position.y) * k;
      return goal === target;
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
    this.rig.hips.position.y = 0.74 + Math.abs(Math.cos(this.walkCycle)) * 0.025;
    this.rig.leftLeg.rotation.x = swing;
    this.rig.rightLeg.rotation.x = -swing;
    return goal === target && dist - step <= 0.38;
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

  getWorldCenter(): THREE.Vector3 {
    return new THREE.Vector3(this.position.x, this.position.y + 0.9, this.position.z);
  }

  canInteract(): boolean {
    return this.visible && !this.neutralized && this.canConfront();
  }

  isShootable(): boolean {
    return this.canInteract();
  }

  getPromptText(): string {
    return i18n.t('mprop.m8-apprehend');
  }

  getPriority(): number {
    return 1.8;
  }

  setHighlighted(highlighted: boolean): void {
    const mat = this.markerRing.material as THREE.MeshBasicMaterial;
    mat.color.setHex(highlighted ? 0x2ecc71 : 0xef4444);
    this.markerRing.scale.setScalar(highlighted ? 1.2 : 1.0);
  }

  onInteract(): void {
    if (!this.canInteract()) return;
    this.neutralize();
  }

  onShotHit(): { notice?: string } {
    if (!this.canInteract()) return {};
    this.hits += 1;
    this.flinchTimer = 0.35;
    if (this.hits >= HITS_TO_SURRENDER) {
      this.neutralize();
      return { notice: i18n.t('m8.intruder.surrendered') };
    }
    const left = HITS_TO_SURRENDER - this.hits;
    return { notice: i18n.t('m8.intruder.hit', { left }) };
  }

  private neutralize(): void {
    if (this.neutralized) return;
    this.hits = HITS_TO_SURRENDER;
    this.neutralized = true;
    if (this.bagVisual) this.bagVisual.visible = false;
    this.markerRing.visible = false;
    this.onSurrenderCallback(this);
  }

  update(dt: number, playerPos?: THREE.Vector3, fleeOnly = false): void {
    if (!this.visible) return;

    this.markerRing.visible = !this.neutralized && this.canConfront();
    if (this.flinchTimer > 0) {
      this.flinchTimer = Math.max(0, this.flinchTimer - dt);
    }

    if (this.neutralized) {
      const k = 1 - Math.exp(-12 * dt);
      this.rig.hips.position.y += (0.64 - this.rig.hips.position.y) * k;
      this.rig.leftArm.rotation.x += (-2.7 - this.rig.leftArm.rotation.x) * k;
      this.rig.rightArm.rotation.x += (-2.7 - this.rig.rightArm.rotation.x) * k;
      this.rig.leftLeg.rotation.x += (0 - this.rig.leftLeg.rotation.x) * k;
      this.rig.rightLeg.rotation.x += (0 - this.rig.rightLeg.rotation.x) * k;
      return;
    }

    const wps =
      this.activeZone === 'warehouse' && this.whWaypoints.length > 0
        ? this.whWaypoints
        : this.lotWaypoints;
    const target = wps[this.wpIdx % wps.length];
    let dx = target.x - this.position.x;
    let dz = target.z - this.position.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.45) {
      this.wpIdx = (this.wpIdx + 1) % wps.length;
      if (fleeOnly && this.wpIdx === 0) {
        this.fledWarehouse = true;
        this.placeInZone('lot');
        return;
      }
    }

    let dirX = dist > 1e-4 ? dx / dist : 0;
    let dirZ = dist > 1e-4 ? dz / dist : 1;

    // Evade Kfir gently if within medium distance so player can still close in for [E] apprehension
    if (this.activeZone === 'lot' && playerPos && playerPos.y < 3.0) {
      const kDx = this.position.x - playerPos.x;
      const kDz = this.position.z - playerPos.z;
      const kDist = Math.hypot(kDx, kDz);
      if (kDist > 1.8 && kDist < 3.4) {
        dirX += (kDx / kDist) * 0.55;
        dirZ += (kDz / kDist) * 0.55;
      }
    }

    const len = Math.hypot(dirX, dirZ);
    if (len > 1e-4) {
      dirX /= len;
      dirZ /= len;
    }

    const speed = fleeOnly ? 4.4 : this.canConfront() ? 2.8 : 1.75;
    const delta = new THREE.Vector3(dirX * speed * dt, 0, dirZ * speed * dt);
    const resolved = this.collision.resolvePlayerMovement(this.position, delta, 0.36, 1.75);
    this.position.set(resolved.position.x, 0, resolved.position.z);
    this.meshGroup.position.copy(this.position);

    const desiredYaw = Math.atan2(dirX, dirZ);
    let yawDiff = desiredYaw - this.facingYaw;
    while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
    while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
    this.facingYaw += yawDiff * Math.min(1, 8 * dt);
    this.rig.root.rotation.y = this.facingYaw;

    this.walkCycle += speed * dt * 4.2;
    const swing = Math.sin(this.walkCycle) * 0.48;
    this.rig.hips.position.y = 0.78 + Math.abs(Math.cos(this.walkCycle)) * 0.03;
    this.rig.leftLeg.rotation.x = swing;
    this.rig.rightLeg.rotation.x = -swing;
    if (this.flinchTimer > 0) {
      this.rig.leftArm.rotation.x = -1.6;
      this.rig.rightArm.rotation.x = -1.6;
    } else {
      this.rig.leftArm.rotation.x = -swing * 0.7;
      this.rig.rightArm.rotation.x = swing * 0.7;
    }
  }
}

function buildGetawayVanMesh(): THREE.Group {
  const van = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e293b,
    roughness: 0.65,
    metalness: 0.25,
    flatShading: true,
  });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.85 });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    roughness: 0.2,
    metalness: 0.5,
  });

  const chassis = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.45, 2.05), bodyMat);
  chassis.position.set(0, 1.05, 0);
  chassis.castShadow = true;
  chassis.receiveShadow = true;

  const cab = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.85, 1.92), bodyMat);
  cab.position.set(1.35, 1.55, 0);
  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.55, 1.65), glassMat);
  windshield.position.set(2.02, 1.58, 0);

  const cargoTop = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.75, 2.0), bodyMat);
  cargoTop.position.set(-0.68, 1.85, 0);

  const bumperF = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 2.12), trimMat);
  bumperF.position.set(2.24, 0.44, 0);
  const bumperR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.26, 2.12), trimMat);
  bumperR.position.set(-2.24, 0.44, 0);

  const wheelGeo = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 10);
  const wheelOffsets: [number, number][] = [
    [1.4, 1.02],
    [1.4, -1.02],
    [-1.35, 1.02],
    [-1.35, -1.02],
  ];
  for (const [wx, wz] of wheelOffsets) {
    const wheel = new THREE.Mesh(wheelGeo, trimMat);
    wheel.rotation.x = Math.PI / 2;
    wheel.position.set(wx, 0.36, wz);
    van.add(wheel);
  }

  van.add(chassis, cab, windshield, cargoTop, bumperF, bumperR);
  return van;
}

function buildJunctionBoxVisual(): { root: THREE.Group; ledMat: THREE.MeshStandardMaterial } {
  const root = new THREE.Group();
  const postMat = new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.75, metalness: 0.4 });
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.5 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 1.2,
  });

  const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.35, 0.18), postMat);
  post.position.y = 0.675;
  const cabinet = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.48, 0.24), boxMat);
  cabinet.position.set(0, 1.15, 0.08);
  const led = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.06), ledMat);
  led.position.set(0.14, 1.28, 0.21);
  const crowbar = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.05, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xdc2626, metalness: 0.5, roughness: 0.45 }),
  );
  crowbar.position.set(0.32, 0.04, 0.36);
  crowbar.rotation.y = 0.6;
  root.add(post, cabinet, led, crowbar);
  return { root, ledMat };
}

function buildJammerVisual(): { root: THREE.Group; ledMat: THREE.MeshStandardMaterial } {
  const root = new THREE.Group();
  const caseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6, metalness: 0.35 });
  const mastMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.4, metalness: 0.8 });
  const ledMat = new THREE.MeshStandardMaterial({
    color: 0xef4444,
    emissive: 0xef4444,
    emissiveIntensity: 1.3,
  });

  const caseMesh = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.34, 0.42), caseMat);
  caseMesh.position.y = 0.17;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.85, 8), mastMat);
  mast.position.set(0.12, 0.72, 0);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 8), ledMat);
  beacon.position.set(0.12, 1.16, 0);
  root.add(caseMesh, mast, beacon);
  return { root, ledMat };
}

function buildDuffelVisual(): THREE.Group {
  const root = new THREE.Group();
  const bag = new THREE.Mesh(
    new THREE.BoxGeometry(0.68, 0.36, 0.42),
    new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.75, flatShading: true }),
  );
  bag.position.y = 0.18;
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.09, 0.44),
    new THREE.MeshStandardMaterial({
      color: 0xffda1a,
      emissive: 0xd97706,
      emissiveIntensity: 0.35,
      roughness: 0.5,
    }),
  );
  stripe.position.y = 0.25;
  root.add(bag, stripe);
  return root;
}

/**
 * Self-contained Phase 6.6 Mission 08 (Security Breach) controller:
 * manages CCTV-visible patrolling intruders, Floor 1 Warehouse tampered junction box,
 * Floor 2 Showroom signal jammer, Parking Lot getaway van confrontation (gunfire or [E]),
 * stolen duffel recovery, and clean teardown outside M08.
 */
export class BreachIntruderSystem {
  readonly group = new THREE.Group();
  private readonly missions: MissionManager;
  private readonly collision: CollisionManager;
  private readonly onIntruderStateChange?: () => void;
  private readonly dialogue?: DialogueManager;
  private lastPlayerPos: THREE.Vector3 | null = null;

  private readonly vanGroup: THREE.Group;
  private readonly junctionProp: M8DeviceInteractable;
  private readonly junctionLedMat: THREE.MeshStandardMaterial;
  private readonly jammerProp: M8DeviceInteractable;
  private readonly jammerLedMat: THREE.MeshStandardMaterial;
  private readonly duffelProp: M8DeviceInteractable;

  private readonly lookout: BreachIntruderActor;
  private readonly leader: BreachIntruderActor;
  private readonly intruders: readonly BreachIntruderActor[];
  private pulseTimer = 0;
  private custodyMode = false;
  private takenAway = false;

  constructor(
    missions: MissionManager,
    palette: MaterialPalette,
    interactions: InteractionManager,
    collision: CollisionManager,
    onIntruderStateChange?: () => void,
    dialogue?: DialogueManager,
  ) {
    this.group.name = 'M8SecurityBreachGroup';
    this.missions = missions;
    this.collision = collision;
    this.onIntruderStateChange = onIntruderStateChange;
    this.dialogue = dialogue;

    this.vanGroup = buildGetawayVanMesh();
    this.vanGroup.position.copy(GETAWAY_VAN_POS);
    this.vanGroup.visible = false;
    this.group.add(this.vanGroup);
    this.collision.addBox(
      'm8-getaway-van',
      new THREE.Vector3(GETAWAY_VAN_POS.x - 2.35, 0, GETAWAY_VAN_POS.z - 1.15),
      new THREE.Vector3(GETAWAY_VAN_POS.x + 2.35, 2.25, GETAWAY_VAN_POS.z + 1.15),
      true,
    );
    this.collision.setColliderEnabled('m8-getaway-van', false);

    const junctionVis = buildJunctionBoxVisual();
    this.junctionLedMat = junctionVis.ledMat;
    this.junctionProp = new M8DeviceInteractable({
      id: 'm8-wh-junction',
      floor: 1,
      position: WH_JUNCTION_POS,
      height: 1.45,
      promptKey: 'mprop.m8-wh-junction',
      fallbackPrompt: 'PRESS E TO DISARM TAMPERED JUNCTION',
      mesh: junctionVis.root,
      isEligible: () =>
        this.missions.getActiveMission()?.id === 'mission-08' &&
        this.missions.getActiveObjective()?.id === 'm8-warehouse-breach',
      onResolve: () => {
        sfx.playJammerDisable();
        this.missions.notifyInteract('m8-wh-junction');
      },
    });

    const jammerVis = buildJammerVisual();
    this.jammerLedMat = jammerVis.ledMat;
    this.jammerProp = new M8DeviceInteractable({
      id: 'm8-f2-jammer',
      floor: 2,
      position: F2_JAMMER_POS,
      height: 1.35,
      promptKey: 'mprop.m8-f2-jammer',
      fallbackPrompt: 'PRESS E TO DISABLE SIGNAL JAMMER',
      mesh: jammerVis.root,
      isEligible: () =>
        this.missions.getActiveMission()?.id === 'mission-08' &&
        this.missions.getActiveObjective()?.id === 'm8-f2-trace',
      onResolve: () => {
        sfx.playJammerDisable();
        this.missions.notifyInteract('m8-f2-jammer');
      },
    });

    this.duffelProp = new M8DeviceInteractable({
      id: 'm8-stolen-duffel',
      floor: 1,
      position: DUFFEL_FALLBACK_POS,
      height: 0.7,
      promptKey: 'mprop.m8-stolen-duffel',
      fallbackPrompt: 'PRESS E TO RECOVER STOLEN HARDWARE',
      mesh: buildDuffelVisual(),
      isEligible: () =>
        this.missions.getActiveMission()?.id === 'mission-08' &&
        this.missions.getActiveObjective()?.id === 'm8-secure-loot',
      onResolve: () => {
        this.missions.notifyInteract('m8-stolen-duffel');
      },
    });

    const canConfront = (): boolean =>
      this.missions.getActiveMission()?.id === 'mission-08' &&
      this.missions.getStatus() === 'active';

    const onSurrender = (actor: BreachIntruderActor): void => {
      if (!this.missions.hasCheckedControlRoomCctv('mission-08')) {
        this.missions.setConfrontedOutOfOrder('mission-08', true);
      }
      if (this.lastPlayerPos) {
        actor.faceToward(this.lastPlayerPos);
      }
      if (this.dialogue) {
        const pos = actor.getWorldPosition().clone();
        const yaw = actor.getFacingYaw();
        this.dialogue.registerSpeaker('INTRUDER', pos, yaw, 1.56);
        this.dialogue.registerSpeaker(i18n.t('speaker.INTRUDER'), pos, yaw, 1.56);
      }
      if (actor.id === 'm8-intruder-leader') {
        this.duffelProp.setPosition(
          new THREE.Vector3(actor.getWorldPosition().x + 0.55, 0, actor.getWorldPosition().z),
        );
        if (!this.missions.hasCheckedControlRoomCctv('mission-08')) {
          this.lookout.forceNeutralized();
        }
      }
      this.missions.refreshObjectiveHud();
      this.onIntruderStateChange?.();
      if (this.intruders.every((intruder) => intruder.isNeutralized())) {
        this.missions.notifyInteract('m8-intruders-neutralized');
      }
    };

    this.lookout = new BreachIntruderActor(
      {
        id: 'm8-intruder-lookout',
        shirtColor: 0x18181b,
        bandColor: 0xdc2626,
        skinColor: 0xddb492,
        whWaypoints: [
          new THREE.Vector3(22.5, 0, -28.0),
          new THREE.Vector3(22.5, 0, -21.5),
          new THREE.Vector3(22.5, 0, -15.5),
        ],
        lotWaypoints: [
          new THREE.Vector3(20.4, 0, 43.8),
          new THREE.Vector3(23.8, 0, 42.2),
          new THREE.Vector3(19.6, 0, 47.4),
        ],
      },
      palette,
      collision,
      canConfront,
      onSurrender,
    );

    this.leader = new BreachIntruderActor(
      {
        id: 'm8-intruder-leader',
        shirtColor: 0x1e293b,
        bandColor: 0xef4444,
        skinColor: 0xd0a27d,
        lotWaypoints: [
          new THREE.Vector3(27.6, 0, 44.2),
          new THREE.Vector3(28.4, 0, 48.2),
          new THREE.Vector3(24.6, 0, 44.2),
        ],
        lootDuffel: true,
      },
      palette,
      collision,
      canConfront,
      onSurrender,
    );

    this.intruders = [this.lookout, this.leader];

    for (const item of [
      this.junctionProp,
      this.jammerProp,
      this.duffelProp,
      this.lookout,
      this.leader,
    ]) {
      this.group.add(item.meshGroup);
      interactions.register(item);
    }
  }

  getShootableTargets(): readonly ShootableTarget[] {
    return [this.junctionProp, this.jammerProp, this.lookout, this.leader];
  }

  getIntruders(): readonly BreachIntruderActor[] {
    return this.intruders;
  }

  getNeutralizedIds(): string[] {
    return this.intruders.filter((i) => i.isNeutralized()).map((i) => i.id);
  }

  restoreNeutralizedIds(ids: readonly string[]): void {
    this.custodyMode = false;
    this.takenAway = false;
    for (const intruder of this.intruders) {
      intruder.reset();
      if (ids.includes(intruder.id)) {
        intruder.forceNeutralized();
      }
    }
    if (this.missions.getActiveMission()?.id === 'mission-08') {
      const objId = this.missions.getActiveObjective()?.id;
      if (
        objId === 'm8-confront-intruders' ||
        objId === 'm8-secure-loot' ||
        objId === 'm8-police-pickup'
      ) {
        this.lookout.placeInZone('lot');
        this.leader.placeInZone('lot');
        if (this.leader.isNeutralized()) {
          this.duffelProp.setPosition(
            new THREE.Vector3(
              this.leader.getWorldPosition().x + 0.55,
              0,
              this.leader.getWorldPosition().z,
            ),
          );
        }
      }
    }
  }

  isCustodyMode(): boolean {
    return this.custodyMode;
  }

  isTakenAway(): boolean {
    return this.takenAway;
  }

  /**
   * Hands the neutralized burglars to PolicePickupSystem: hands-up,
   * visible, and exempt from this system's per-frame stepping until
   * releaseCustody(). Safe to call again on sequence restart.
   */
  prepareForPolicePickup(): void {
    this.custodyMode = true;
    this.takenAway = false;
    for (const intruder of this.intruders) {
      intruder.forceNeutralized();
      intruder.setVisible(true);
    }
  }

  /** Burglars boarded and left; keep them hidden for the rest of M08. */
  markTakenAway(): void {
    this.takenAway = true;
    for (const intruder of this.intruders) {
      intruder.setVisible(false);
    }
  }

  releaseCustody(): void {
    this.custodyMode = false;
  }

  reset(): void {
    this.custodyMode = false;
    this.takenAway = false;
    this.vanGroup.visible = false;
    this.collision.setColliderEnabled('m8-getaway-van', false);
    this.junctionProp.setVisible(false);
    this.jammerProp.setVisible(false);
    this.duffelProp.setVisible(false);
    for (const intruder of this.intruders) {
      intruder.setVisible(false);
      intruder.reset();
    }
  }

  getActiveTargetPosition(dynamicKey: string): THREE.Vector3 | null {
    if (this.missions.getActiveMission()?.id !== 'mission-08') return null;
    if (dynamicKey === 'm8_intruders') {
      const active = this.intruders.find((i) => !i.isNeutralized());
      return active ? active.getWorldPosition().clone() : DUFFEL_FALLBACK_POS.clone();
    }
    if (dynamicKey === 'm8_loot') {
      return this.duffelProp.getWorldPosition().clone();
    }
    return null;
  }

  getStatusText(dynamicKey: string): string | null {
    if (this.missions.getActiveMission()?.id !== 'mission-08') return null;
    if (dynamicKey === 'm8_intruders') {
      const done = this.intruders.filter((i) => i.isNeutralized()).length;
      return `${done}/${this.intruders.length}`;
    }
    return null;
  }

  update(dt: number, playerPos?: THREE.Vector3): void {
    if (playerPos) {
      if (!this.lastPlayerPos) this.lastPlayerPos = playerPos.clone();
      else this.lastPlayerPos.copy(playerPos);
    }
    const activeMission = this.missions.getActiveMission();
    const activeObj = this.missions.getActiveObjective();
    const isM8Active =
      activeMission?.id === 'mission-08' && this.missions.getStatus() === 'active';

    this.vanGroup.visible = isM8Active;
    this.collision.setColliderEnabled('m8-getaway-van', isM8Active);

    if (!isM8Active) {
      this.junctionProp.setVisible(false);
      this.jammerProp.setVisible(false);
      this.duffelProp.setVisible(false);
      this.lookout.setVisible(false);
      this.leader.setVisible(false);
      return;
    }

    const objId = activeObj?.id;
    this.pulseTimer += dt * 6;
    const pulse = 0.5 + Math.abs(Math.sin(this.pulseTimer)) * 1.1;

    this.junctionProp.setVisible(objId === 'm8-warehouse-breach');
    this.junctionLedMat.emissiveIntensity = pulse;

    this.jammerProp.setVisible(objId === 'm8-f2-trace');
    this.jammerLedMat.emissiveIntensity = pulse;

    this.duffelProp.setVisible(objId === 'm8-secure-loot');

    // Police sequence owns the burglars (walk-to-car, boarding, hiding);
    // after pickup they stay gone while the van remains as evidence.
    if (this.custodyMode) {
      // Pose-only stepping (neutralized hands-up lerp); PolicePickupSystem
      // owns their positions.
      for (const intruder of this.intruders) intruder.update(dt, playerPos);
      return;
    }
    if (this.takenAway) {
      this.lookout.setVisible(false);
      this.leader.setVisible(false);
      return;
    }

    if (objId === 'm8-cctv-sweep') {
      if (this.lookout.getActiveZone() !== 'warehouse') this.lookout.placeInZone('warehouse');
      this.lookout.setVisible(true);
      this.leader.setVisible(true);
      this.lookout.update(dt, playerPos, false);
      this.leader.update(dt, playerPos, false);
    } else if (objId === 'm8-warehouse-breach') {
      this.lookout.setVisible(!this.lookout.hasFledWarehouse());
      this.leader.setVisible(true);
      if (this.lookout.getActiveZone() === 'warehouse' && !this.lookout.hasFledWarehouse()) {
        const dist = playerPos
          ? Math.hypot(
              playerPos.x - this.lookout.getWorldPosition().x,
              playerPos.z - this.lookout.getWorldPosition().z,
            )
          : 99;
        this.lookout.update(dt, playerPos, dist < 11.5);
      }
      this.leader.update(dt, playerPos, false);
    } else if (objId === 'm8-f2-trace') {
      if (this.lookout.getActiveZone() !== 'lot') this.lookout.placeInZone('lot');
      this.lookout.setVisible(true);
      this.leader.setVisible(true);
      this.lookout.update(dt, playerPos, false);
      this.leader.update(dt, playerPos, false);
    } else {
      if (this.lookout.getActiveZone() !== 'lot') this.lookout.placeInZone('lot');
      this.lookout.setVisible(true);
      this.leader.setVisible(true);
      this.lookout.update(dt, playerPos, false);
      this.leader.update(dt, playerPos, false);
    }
  }
}
