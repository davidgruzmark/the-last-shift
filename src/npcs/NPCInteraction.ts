import * as THREE from 'three';
import { createNpcModel, type NpcModelResult, type NpcVisualConfig } from '../assets/characters/NpcModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import { CONTROL_ROOM_BOUNDS } from '../config/constants';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from '../interaction/Interactable';
import type { DoorInteraction } from '../interaction/DoorInteraction';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import {
  computeDialogueClearancePush,
  type DialogueClearanceZone,
  type DialogueLine,
  type DialogueManager,
} from './DialogueManager';

export interface NpcDefinition {
  id: string;
  name: string;
  nameKey?: string;
  position: THREE.Vector3;
  floor?: FloorId;
  facingYaw: number;
  visual?: NpcVisualConfig;
  lines: DialogueLine[];
  patrolPoints?: THREE.Vector3[];
  patrolSpeed?: number;
  allowControlRoomEntry?: boolean;
  seated?: boolean;
  /** Fixed post (e.g. cashier behind a counter): never patrols, never
   * gets pushed by dialogue clearance or NPC separation. */
  pinned?: boolean;
  /** Customer-side talk point for NPCs behind a counter: proximity, gaze
   * and line-of-sight are measured to this point (instead of the body
   * behind the counter collider) and the objective marker points here. */
  interactionPoint?: THREE.Vector3;
  extraColliderIds?: readonly string[];
}

export type DialogueLinesOrResolver = DialogueLine[] | (() => DialogueLine[]);

export function randomNaturalPause(): number {
  return 3.5 + Math.random() * 5.5;
}

export function pickRandomPatrolIndex(
  pointCount: number,
  currentIndex: number,
  random: () => number = Math.random,
): number {
  if (pointCount <= 1) return 0;
  const candidates: number[] = [];
  for (let i = 0; i < pointCount; i++) {
    if (i !== currentIndex) candidates.push(i);
  }
  return candidates[Math.min(candidates.length - 1, Math.floor(random() * candidates.length))];
}

const CONTROL_ROOM_MIN_CLEAR_X =
  CONTROL_ROOM_BOUNDS.width / 2 + CONTROL_ROOM_BOUNDS.wallThickness + 0.55;

/**
 * Interactive IKEA employee NPC supporting proximity talk prompts,
 * dynamic mission/ambient dialogue resolvers, articulated walk/idle/sit animations,
 * NavGraph path-following, door passage requests, and collision registration.
 */
export class NPCInteraction implements Interactable {
  readonly id: string;
  readonly type = 'npc' as const;
  readonly radius = 2.6;
  private readonly _colliderIds: string[];
  readonly meshGroup: THREE.Group;

  get floor(): FloorId {
    if (this.worldPos.y >= 10.8) return 3;
    if (this.worldPos.y >= 5.3) return 2;
    return 1;
  }

  get colliderIds(): readonly string[] {
    return this._colliderIds;
  }

  private readonly rig: NpcModelResult;
  private readonly npcName: string;
  private readonly npcNameKey?: string;
  private readonly defaultLines: DialogueLine[];
  private missionLines: DialogueLinesOrResolver | null = null;
  private ambientResolver: (() => DialogueLine[]) | null = null;
  private onTalkFinished: ((npcId: string) => void) | null = null;
  private controlRoomAuthorized: boolean;
  private readonly dialogue: DialogueManager;
  private readonly collision: CollisionManager;
  private readonly highlightRing: THREE.Mesh;
  private readonly worldPos: THREE.Vector3;
  private readonly patrolPoints: THREE.Vector3[] | null;
  private readonly patrolSpeed: number;
  private patrolIdx = 1;
  private patrolPause = 0;
  private patrolEnabled = true;
  private midStrollPauseTimer = 8 + Math.random() * 10;
  private idleTime = Math.random() * Math.PI * 2;
  private walkCycle = 0;
  private seated = false;
  private readonly pinned: boolean;
  private readonly interactionPoint: THREE.Vector3 | null;
  private seatedYaw = 0;
  private activePath: THREE.Vector3[] = [];
  private pathIdx = 0;
  private pathSpeed = 2.15;
  private walkRouteGoal: THREE.Vector3 | null = null;
  private walkRoute: THREE.Vector3[] = [];
  private walkRouteIdx = 0;
  private onPathArrive: (() => void) | null = null;
  private navDoors: readonly DoorInteraction[] = [];
  private stallTimer = 0;
  private patrolStallTimer = 0;
  private startleTimer = 0;
  private lastPlayerPos: THREE.Vector3 | null = null;

  constructor(
    def: NpcDefinition,
    palette: MaterialPalette,
    collision: CollisionManager,
    dialogue: DialogueManager,
  ) {
    this.id = def.id;
    this.npcName = def.name;
    this.npcNameKey = def.nameKey;
    this.defaultLines = def.lines;
    this.controlRoomAuthorized = def.allowControlRoomEntry ?? false;
    this.dialogue = dialogue;
    this.collision = collision;
    this.worldPos = def.position.clone();
    this.patrolPoints =
      def.patrolPoints && def.patrolPoints.length >= 2
        ? def.patrolPoints.map((p) => p.clone())
        : null;
    this.patrolSpeed = def.patrolSpeed ?? 1.5;
    this.pinned = def.pinned ?? false;
    this.interactionPoint = def.interactionPoint?.clone() ?? null;

    const visualConfig: NpcVisualConfig = {
      ...(def.id === 'npc-giant' ? { badgeLabel: 'GIANT', badgeText: 'GIANT' } : {}),
      ...def.visual,
    };
    this.rig = createNpcModel(palette, visualConfig);
    this.meshGroup = this.rig.root;
    this.highlightRing = this.rig.highlightRing;
    this.meshGroup.name = `NPC_${def.id}`;
    this.meshGroup.position.copy(def.position);
    this.meshGroup.rotation.y = def.facingYaw;

    const colliderId = `npc-col-${def.id}`;
    this._colliderIds = [colliderId, ...(def.extraColliderIds ?? [])];

    collision.addBox(
      colliderId,
      new THREE.Vector3(def.position.x - 0.34, def.position.y, def.position.z - 0.34),
      new THREE.Vector3(def.position.x + 0.34, def.position.y + 1.8, def.position.z + 0.34),
      false,
    );
    collision.setDynamicActor(
      def.id,
      def.position.x,
      def.position.y,
      def.position.z,
      0.38,
      1.8,
      this.floor,
    );
    if (def.seated) {
      this.setSeated(true, def.position, def.facingYaw);
    }
  }

  setNavigationDoors(doors: readonly DoorInteraction[]): void {
    this.navDoors = doors;
  }

  /**
   * Suppresses ambient patrol (e.g. pinning Lior at Checkout for the
   * mission-00 talk/return objectives). Disabling also drops any scripted
   * path/walk route so the NPC idles in place; re-enabling resumes patrol
   * from wherever the NPC currently stands.
   */
  setPatrolEnabled(enabled: boolean): void {
    const wasEnabled = this.patrolEnabled;
    this.patrolEnabled = enabled;
    if (!enabled && wasEnabled) {
      this.clearPath();
      this.patrolPause = 0;
      this.patrolStallTimer = 0;
    }
  }

  isPatrolEnabled(): boolean {
    return this.patrolEnabled;
  }

  addIgnoredColliderId(colliderId: string): void {
    if (!this._colliderIds.includes(colliderId)) {
      this._colliderIds.push(colliderId);
    }
  }

  setPath(points: readonly THREE.Vector3[], onArrive?: () => void, speed = 2.15): void {
    this.seated = false;
    this.activePath = points.map((p) => p.clone());
    this.pathIdx = 0;
    // Repathing to the same goal (Lior chasing Kfir repaths every 0.8s)
    // keeps the already-built route instead of re-running pathfinding.
    const sameGoal =
      points.length === 1 &&
      this.walkRouteGoal !== null &&
      this.walkRoute.length > 0 &&
      points[0].distanceToSquared(this.walkRouteGoal) <= 1e-6;
    if (!sameGoal) this.clearWalkRoute();
    this.pathSpeed = speed;
    this.onPathArrive = onArrive ?? null;
    this.stallTimer = 0;
  }

  hasActivePath(): boolean {
    return this.activePath.length > 0 && this.pathIdx < this.activePath.length;
  }

  /**
   * Distance left along the current route (null when no route is built).
   * Progress metric for scripted runs: unlike straight-line distance it
   * keeps shrinking through legitimate detours like the staircase.
   */
  getRemainingPathDistance(): number | null {
    if (!this.hasActivePath() || this.walkRoute.length === 0) return null;
    let remaining = 0;
    let from = this.worldPos;
    for (let i = this.walkRouteIdx; i < this.walkRoute.length; i++) {
      remaining += from.distanceTo(this.walkRoute[i]);
      from = this.walkRoute[i];
    }
    for (let i = this.pathIdx + 1; i < this.activePath.length; i++) {
      remaining += from.distanceTo(this.activePath[i]);
      from = this.activePath[i];
    }
    return remaining;
  }

  clearPath(): void {
    this.activePath = [];
    this.pathIdx = 0;
    this.clearWalkRoute();
    this.onPathArrive = null;
  }

  /** Plays a non-lethal arcade startle flinch when fired at or near, returning a localized bark. */
  triggerStartledReaction(): string {
    this.startleTimer = 1.35;
    return i18n.t('weapon.npcBark');
  }

  setPositionImmediate(pos: THREE.Vector3, facingYaw?: number): void {
    this.worldPos.copy(pos);
    this.meshGroup.position.copy(pos);
    if (facingYaw !== undefined) {
      this.meshGroup.rotation.y = facingYaw;
    }
    this.syncCollider();
  }

  setSeated(seated: boolean, seatPos?: THREE.Vector3, facingYaw?: number): void {
    this.seated = seated;
    if (seated) {
      this.clearPath();
      if (seatPos) this.worldPos.copy(seatPos);
      if (facingYaw !== undefined) {
        this.seatedYaw = facingYaw;
        this.meshGroup.rotation.y = facingYaw;
      }
      this.meshGroup.position.copy(this.worldPos);
      this.syncCollider();
    }
  }

  isSeated(): boolean {
    return this.seated;
  }

  setMissionDialogue(
    lines: DialogueLinesOrResolver | null,
    onTalkFinished?: ((npcId: string) => void) | null,
  ): void {
    this.missionLines = lines;
    this.onTalkFinished = onTalkFinished ?? null;
  }

  setAmbientDialogueResolver(resolver: (() => DialogueLine[]) | null): void {
    this.ambientResolver = resolver;
  }

  setControlRoomAuthorized(allowed: boolean): void {
    this.controlRoomAuthorized = allowed;
  }

  isControlRoomAuthorized(): boolean {
    return this.controlRoomAuthorized;
  }

  getNpcName(): string {
    return this.npcName;
  }

  getLocalizedName(): string {
    return this.npcNameKey ? i18n.t(this.npcNameKey) : this.npcName;
  }

  getEyeHeight(): number {
    return (this.seated ? 1.36 : 1.56) * this.rig.heightScale;
  }

  getFacingYaw(): number {
    return this.meshGroup.rotation.y;
  }

  getWorldPosition(): THREE.Vector3 {
    return this.worldPos;
  }

  /**
   * Point the interaction system measures range/gaze/LOS against. For a
   * counter NPC this is the customer-side point, so Kfir can talk across
   * the counter without the counter collider blocking the LOS ray; if he
   * somehow ends up behind the counter, the (closer) body point is used
   * instead so talking still works from the staff side.
   */
  getInteractionPointFor(playerPos?: THREE.Vector3): THREE.Vector3 {
    if (!this.interactionPoint) return this.worldPos;
    if (!playerPos) return this.interactionPoint;
    const toPoint = Math.hypot(
      playerPos.x - this.interactionPoint.x,
      playerPos.z - this.interactionPoint.z,
    );
    const toBody = Math.hypot(playerPos.x - this.worldPos.x, playerPos.z - this.worldPos.z);
    return toBody < toPoint ? this.worldPos : this.interactionPoint;
  }

  /** Where the objective marker should point: the customer side of the
   * counter for counter NPCs, otherwise the NPC's live position. */
  getObjectiveMarkerPosition(): THREE.Vector3 {
    return this.interactionPoint ?? this.worldPos;
  }

  /** True when this NPC's body cylinder fits at `pos` on its floor. */
  isWalkableSpot(pos: THREE.Vector3): boolean {
    const floor: FloorId = pos.y >= 10.8 ? 3 : pos.y >= 5.3 ? 2 : 1;
    return this.collision.isWalkablePosition(pos, 0.38, 1.8, floor, this.colliderIds);
  }

  /** Eye-to-eye line of sight from this NPC to `targetPos`. */
  hasLineOfSightTo(targetPos: THREE.Vector3): boolean {
    const origin = new THREE.Vector3(this.worldPos.x, this.worldPos.y + 1.35, this.worldPos.z);
    const target = new THREE.Vector3(targetPos.x, targetPos.y + 1.35, targetPos.z);
    return this.collision.hasLineOfSight(origin, target, this.colliderIds);
  }

  /**
   * Finds a validated spot near `anchorPos` (walkable + clear LOS to the
   * anchor) for scripted placement, preferring the direction the NPC is
   * coming from. Returns null when nothing nearby is safe — callers must
   * keep walking instead of teleporting into geometry.
   */
  findSafeSpotNear(anchorPos: THREE.Vector3): THREE.Vector3 | null {
    const baseYaw = Math.atan2(this.worldPos.x - anchorPos.x, this.worldPos.z - anchorPos.z);
    for (const radius of [1.9, 2.4, 3.0, 1.5]) {
      for (let i = 0; i < 16; i++) {
        // Fan out from the preferred direction: 0, ±1, ±2, ... steps.
        const step = i === 0 ? 0 : Math.ceil(i / 2) * (i % 2 === 1 ? 1 : -1);
        const yaw = baseYaw + step * (Math.PI / 8);
        const spot = new THREE.Vector3(
          anchorPos.x + Math.sin(yaw) * radius,
          anchorPos.y,
          anchorPos.z + Math.cos(yaw) * radius,
        );
        if (!this.isWalkableSpot(spot)) continue;
        const origin = new THREE.Vector3(spot.x, spot.y + 1.35, spot.z);
        const target = new THREE.Vector3(anchorPos.x, anchorPos.y + 1.35, anchorPos.z);
        if (!this.collision.hasLineOfSight(origin, target, this.colliderIds)) continue;
        return spot;
      }
    }
    return null;
  }

  /**
   * Recovery: if the NPC somehow ended up inside geometry (e.g. shoved
   * into the restroom vanity), snap to the nearest walkable spot on the
   * same floor and drop the cached route so it repaths cleanly.
   * Returns true when a snap happened.
   */
  recoverToWalkableSpot(): boolean {
    if (this.pinned || this.seated) return false;
    // Mid-staircase positions are legitimately "unwalkable" by the flat
    // floor test; never snap someone off the ramp.
    if (this.isOnStaircase(this.worldPos)) return false;
    const nearestFloorY = [0, 5.8, 11.4].reduce((best, y) =>
      Math.abs(y - this.worldPos.y) < Math.abs(best - this.worldPos.y) ? y : best,
    );
    if (Math.abs(nearestFloorY - this.worldPos.y) > 0.3) return false;
    if (this.isWalkableSpot(this.worldPos)) return false;
    for (const radius of [0.12, 0.24, 0.36, 0.5, 0.65, 0.8, 1.0, 1.3, 1.6, 2.0, 2.6, 3.2]) {
      for (let i = 0; i < 16; i++) {
        const yaw = (i / 16) * Math.PI * 2;
        const spot = new THREE.Vector3(
          this.worldPos.x + Math.sin(yaw) * radius,
          this.worldPos.y,
          this.worldPos.z + Math.cos(yaw) * radius,
        );
        if (this.isWalkableSpot(spot)) {
          this.setPositionImmediate(spot);
          this.clearWalkRoute();
          return true;
        }
      }
    }
    return false;
  }

  canInteract(): boolean {
    return !this.dialogue.isActive();
  }

  getPromptText(): string {
    const name = this.npcNameKey ? i18n.t(this.npcNameKey) : this.npcName;
    const displayName = i18n.isRtl() ? name : name.toUpperCase();
    return i18n.t('prompt.talkNpc', { name: displayName });
  }

  getPriority(): number {
    return this.missionLines ? 1.2 : 0;
  }

  setHighlighted(active: boolean): void {
    this.highlightRing.visible = active;
  }

  private syncDialogueSpeakerRegistration(): void {
    const pos = this.worldPos.clone();
    const yaw = this.getFacingYaw();
    const eyeH = this.getEyeHeight();
    this.dialogue.registerSpeaker(this.npcName, pos, yaw, eyeH, this.seated);
    this.dialogue.registerSpeaker(this.id, pos, yaw, eyeH, this.seated);
    const localized = this.getLocalizedName();
    if (localized && localized !== this.npcName) {
      this.dialogue.registerSpeaker(localized, pos, yaw, eyeH, this.seated);
    }
  }

  onInteract(): void {
    this.patrolPause = randomNaturalPause();
    this.clearPath();
    const resolvedMission =
      typeof this.missionLines === 'function' ? this.missionLines() : this.missionLines;
    const activeLines = resolvedMission ?? this.ambientResolver?.() ?? this.defaultLines;
    const cb = this.onTalkFinished;
    if (!this.seated && this.lastPlayerPos) {
      const dx = this.lastPlayerPos.x - this.worldPos.x;
      const dz = this.lastPlayerPos.z - this.worldPos.z;
      if (Math.hypot(dx, dz) > 0.05) {
        this.meshGroup.rotation.y = Math.atan2(dx, dz);
      }
    }
    this.syncDialogueSpeakerRegistration();
    this.dialogue.start(this.npcName, activeLines, () => {
      cb?.(this.id);
    });
  }

  private clampOutsideControlRoom(pos: THREE.Vector3): void {
    if (this.controlRoomAuthorized) return;
    const halfW = CONTROL_ROOM_BOUNDS.width / 2;
    const halfD = CONTROL_ROOM_BOUNDS.depth / 2;
    if (
      pos.x < CONTROL_ROOM_MIN_CLEAR_X &&
      pos.x > -halfW - 0.5 &&
      pos.z > -halfD - 0.5 &&
      pos.z < halfD + 0.5
    ) {
      pos.x = CONTROL_ROOM_MIN_CLEAR_X;
    }
  }

  clearFromDialogueZone(clearance: DialogueClearanceZone): void {
    if (this.pinned) return;
    this.enforceDialogueClearance(1 / 30, clearance, true);
  }

  private isDialogueSpeaker(clearance: DialogueClearanceZone): boolean {
    if (clearance.activeSpeakerId && this.id === clearance.activeSpeakerId) return true;
    if (
      clearance.activeSpeakerName &&
      (this.npcName.toUpperCase() === clearance.activeSpeakerName.toUpperCase() ||
        this.getLocalizedName().toUpperCase() === clearance.activeSpeakerName.toUpperCase())
    ) {
      return true;
    }
    return false;
  }

  private enforceDialogueClearance(
    dt: number,
    clearance: DialogueClearanceZone,
    immediate: boolean,
  ): boolean {
    if (
      this.seated ||
      this.floor !== clearance.floor ||
      this.isDialogueSpeaker(clearance)
    ) {
      return false;
    }

    const push = computeDialogueClearancePush(this.worldPos, clearance);
    if (!push.inside) return false;

    const remaining = Math.max(0.08, clearance.radius - push.minDist + 0.12);
    const step = immediate
      ? push.minDist < 1.15
        ? Math.min(remaining, Math.max(0.45, 1.25 - push.minDist))
        : Math.min(remaining, 0.28)
      : Math.min(remaining, 2.2 * dt);

    const probe = this.worldPos.clone();
    const resolved = this.collision.resolvePlayerMovement(
      probe,
      new THREE.Vector3(push.dirX * step, 0, push.dirZ * step),
      0.36,
      1.75,
      this.id,
    );
    this.worldPos.x = resolved.position.x;
    this.worldPos.z = resolved.position.z;
    this.clampOutsideControlRoom(this.worldPos);
    this.rotateToward(Math.atan2(push.dirX, push.dirZ), immediate ? 1 : dt);
    this.meshGroup.position.copy(this.worldPos);
    this.syncCollider();
    this.applyArticulatedPose('walk', dt, 1.6);
    return true;
  }

  update(
    dt: number,
    playerPos?: THREE.Vector3,
    otherNpcs?: readonly NPCInteraction[],
    dialogueClearance?: DialogueClearanceZone | null,
  ): void {
    if (playerPos) {
      if (!this.lastPlayerPos) {
        this.lastPlayerPos = playerPos.clone();
      } else {
        this.lastPlayerPos.copy(playerPos);
      }
    }
    if (this.pinned) {
      this.idleTime += dt * 2.2;
      this.meshGroup.position.copy(this.worldPos);
      this.applyArticulatedPose('idle', dt, 0);
      return;
    }
    // Never stay embedded in geometry (vanity, counter, wall): snap out
    // to the nearest walkable spot before doing anything else.
    this.recoverToWalkableSpot();
    if (otherNpcs) {
      for (const other of otherNpcs) {
        if (
          other === this ||
          other.floor !== this.floor ||
          Math.abs(other.worldPos.y - this.worldPos.y) >= 2
        ) continue;
        const dx = this.worldPos.x - other.worldPos.x;
        const dz = this.worldPos.z - other.worldPos.z;
        const dist = Math.hypot(dx, dz);
        const minDist = 0.82;
        if (dist > 1e-4 && dist < minDist) {
          const push = minDist - dist;
          this.worldPos.x += (dx / dist) * push;
          this.worldPos.z += (dz / dist) * push;
        } else if (dist <= 1e-4) {
          this.worldPos.z += minDist;
        }
      }
      this.syncCollider();
    }
    const sameFloor = playerPos !== undefined && Math.abs(playerPos.y - this.worldPos.y) < 1.8;
    const playerNearby =
      sameFloor &&
      Math.hypot(playerPos.x - this.worldPos.x, playerPos.z - this.worldPos.z) < 2.6;

    if (this.seated) {
      const speed = this.id === 'npc-giant' ? 0.75 : 3.0;
      this.idleTime += dt * speed;
      this.meshGroup.position.copy(this.worldPos);
      this.meshGroup.rotation.y = this.seatedYaw;
      this.applyArticulatedPose('sit', dt, 0);
      return;
    }

    if (dialogueClearance && this.enforceDialogueClearance(dt, dialogueClearance, false)) {
      return;
    }

    // Priority 1: Scripted multi-waypoint NavGraph path following (e.g., shift rotation)
    if (this.hasActivePath() && !this.dialogue.isActive()) {
      const target = this.activePath[this.pathIdx];
      const routeStep = this.getWalkRouteStep(target);
      if (!routeStep) {
        this.applyArticulatedPose('idle', dt, 0);
        return;
      }
      // Check physical door passage before crossing closed doorways
      for (const door of this.navDoors) {
        const passage = door.requestNpcPassage(this.worldPos, this.controlRoomAuthorized);
        if (passage === 'opening' || passage === 'blocked') {
          this.applyArticulatedPose('idle', dt, 0);
          return;
        }
      }

      const dx = routeStep.position.x - this.worldPos.x;
      const dy = routeStep.position.y - this.worldPos.y;
      const dz = routeStep.position.z - this.worldPos.z;
      const dist = Math.hypot(dx, dy, dz);

      // Polite yield if player stands directly in path (< 0.95m ahead)
      const horizDist = Math.hypot(dx, dz);
      const blockedByPlayer =
        playerPos !== undefined &&
        Math.abs(playerPos.y - this.worldPos.y) < 1.8 &&
        Math.hypot(playerPos.x - this.worldPos.x, playerPos.z - this.worldPos.z) < 0.95;
      if (blockedByPlayer) {
        this.stallTimer += dt;
        this.applyArticulatedPose('idle', dt, 0);
        return;
      }
      this.stallTimer = 0;

      const step = this.pathSpeed * dt;
      if (dist <= step + 0.05) {
        if (!this.applyWalkStep(routeStep.position, this.floor === 2, true)) {
          this.applyArticulatedPose('idle', dt, 0);
          return;
        }
        if (routeStep.isFinal) {
          this.pathIdx += 1;
          this.clearWalkRoute();
        } else {
          this.walkRouteIdx += 1;
        }
        if (this.pathIdx >= this.activePath.length) {
          const cb = this.onPathArrive;
          this.clearPath();
          this.meshGroup.position.copy(this.worldPos);
          this.syncCollider();
          this.applyArticulatedPose('idle', dt, 0);
          cb?.();
          return;
        }
      } else {
        let dirX = dx / dist;
        let dirZ = dz / dist;
        let speedFactor = 1;
        if (otherNpcs) {
          const separation = this.computeNpcSeparation(dirX, dirZ, otherNpcs, playerPos);
          dirX = separation.dirX;
          dirZ = separation.dirZ;
          speedFactor = separation.speedFactor;
        }
        const next = this.worldPos
          .clone()
          .add(new THREE.Vector3(dirX * step * speedFactor, (dy / dist) * step * speedFactor, dirZ * step * speedFactor));
        if (!this.applyWalkStep(next, this.floor === 2, true)) {
          this.applyArticulatedPose('idle', dt, 0);
          return;
        }
        if (horizDist > 0.02) {
          this.rotateToward(Math.atan2(dx, dz), dt);
        }
      }

      this.meshGroup.position.copy(this.worldPos);
      this.syncCollider();
      this.applyArticulatedPose('walk', dt, this.pathSpeed);
      return;
    }

    if (this.patrolEnabled && this.patrolPoints && !this.dialogue.isActive() && !playerNearby) {
      if (this.patrolPause > 0) {
        this.patrolPause = Math.max(0, this.patrolPause - dt);
        this.meshGroup.position.copy(this.worldPos);
        this.applyArticulatedPose('idle', dt, 0);
        return;
      }

      this.midStrollPauseTimer -= dt;
      if (this.midStrollPauseTimer <= 0) {
        this.patrolPause = randomNaturalPause();
        this.midStrollPauseTimer = 8 + Math.random() * 12;
        this.applyArticulatedPose('idle', dt, 0);
        return;
      }

      const target = this.patrolPoints[this.patrolIdx].clone();
      this.clampOutsideControlRoom(target);
      const routeStep = this.getWalkRouteStep(target);
      if (!routeStep) {
        this.patrolIdx =
          this.id === 'friend-lior'
            ? (this.patrolIdx + 1) % this.patrolPoints.length
            : pickRandomPatrolIndex(this.patrolPoints.length, this.patrolIdx);
        this.clearWalkRoute();
        this.applyArticulatedPose('idle', dt, 0);
        return;
      }
      const patrolStart = this.worldPos.clone();
      const dx = routeStep.position.x - this.worldPos.x;
      const dy = routeStep.position.y - this.worldPos.y;
      const dz = routeStep.position.z - this.worldPos.z;
      const dist = Math.hypot(dx, dy, dz);

      if (dist <= this.patrolSpeed * dt + 0.04) {
        if (!this.applyWalkStep(routeStep.position)) {
          this.applyArticulatedPose('idle', dt, 0);
          return;
        }
        if (this.worldPos.distanceTo(routeStep.position) <= 0.08) {
          if (routeStep.isFinal) {
            this.patrolIdx =
              this.id === 'friend-lior'
                ? (this.patrolIdx + 1) % this.patrolPoints.length
                : pickRandomPatrolIndex(this.patrolPoints.length, this.patrolIdx);
            this.patrolPause = randomNaturalPause();
            this.clearWalkRoute();
          } else {
            this.walkRouteIdx += 1;
          }
        }
      } else {
        let dirX = dx / dist;
        let dirZ = dz / dist;
        if (otherNpcs) {
          for (const other of otherNpcs) {
            if (
              other === this ||
              other.floor !== this.floor ||
              Math.abs(other.worldPos.y - this.worldPos.y) >= 2.0
            ) {
              continue;
            }
            const oPos = other.getWorldPosition();
            const oDx = this.worldPos.x - oPos.x;
            const oDz = this.worldPos.z - oPos.z;
            const oDist = Math.hypot(oDx, oDz);
            if (oDist > 1e-4 && oDist < 1.55) {
              const push = ((1.55 - oDist) / 1.55) * 1.8;
              dirX += (oDx / oDist) * push;
              dirZ += (oDz / oDist) * push;
            }
          }
          const dLen = Math.hypot(dirX, dirZ);
          if (dLen > 1e-4) {
            dirX /= dLen;
            dirZ /= dLen;
          }
        }
        const next = this.worldPos
          .clone()
          .add(
            new THREE.Vector3(
              dirX * this.patrolSpeed * dt,
              (dy / dist) * this.patrolSpeed * dt,
              dirZ * this.patrolSpeed * dt,
            ),
          );
        if (!this.applyWalkStep(next)) {
          this.applyArticulatedPose('idle', dt, 0);
          return;
        }
        this.rotateToward(Math.atan2(dirX, dirZ), dt);
      }

      if (this.worldPos.distanceTo(patrolStart) < 0.005) {
        this.patrolStallTimer += dt;
        if (this.patrolStallTimer >= 1.5) {
          this.patrolIdx =
            this.id === 'friend-lior'
              ? (this.patrolIdx + 1) % this.patrolPoints.length
              : pickRandomPatrolIndex(this.patrolPoints.length, this.patrolIdx);
          this.clearWalkRoute();
          this.patrolStallTimer = 0;
        }
      } else {
        this.patrolStallTimer = 0;
      }

      this.meshGroup.position.copy(this.worldPos);
      this.syncCollider();
      this.applyArticulatedPose('walk', dt, this.patrolSpeed);
      return;
    }

    if (playerNearby && playerPos && !this.hasActivePath()) {
      const pDx = playerPos.x - this.worldPos.x;
      const pDz = playerPos.z - this.worldPos.z;
      if (Math.hypot(pDx, pDz) > 0.05) {
        this.rotateToward(Math.atan2(pDx, pDz), dt);
      }
      if (this.patrolPoints && this.patrolPause <= 0) {
        this.patrolPause = randomNaturalPause();
      }
      if (this.dialogue.isActive() && this.dialogue.getState().npcName === this.npcName) {
        this.syncDialogueSpeakerRegistration();
      }
    }

    this.meshGroup.position.copy(this.worldPos);
    this.applyArticulatedPose('idle', dt, 0);
  }

  private computeNpcSeparation(
    dirX: number,
    dirZ: number,
    otherNpcs: readonly NPCInteraction[],
    playerPos?: THREE.Vector3,
  ): { dirX: number; dirZ: number; speedFactor: number } {
    let steerX = dirX;
    let steerZ = dirZ;
    let speedFactor = 1;

    for (const other of otherNpcs) {
      if (
        other === this ||
        other.floor !== this.floor ||
        Math.abs(other.worldPos.y - this.worldPos.y) >= 2
      ) continue;
      const dx = this.worldPos.x - other.worldPos.x;
      const dz = this.worldPos.z - other.worldPos.z;
      const dist = Math.hypot(dx, dz);
      const minDist = 0.82;
      if (dist > 1e-4 && dist < 1.8) {
        const weight = ((1.8 - dist) / 1.8) * 2.2;
        steerX += (dx / dist) * weight;
        steerZ += (dz / dist) * weight;
        if (dist < minDist) speedFactor = Math.min(speedFactor, 0.25);
        else if (dist < 1.2) speedFactor = Math.min(speedFactor, 0.55);
      }
    }

    if (playerPos && Math.abs(playerPos.y - this.worldPos.y) < 1.8) {
      const dx = this.worldPos.x - playerPos.x;
      const dz = this.worldPos.z - playerPos.z;
      const dist = Math.hypot(dx, dz);
      if (dist > 1e-4 && dist < 1.65) {
        const weight = ((1.65 - dist) / 1.65) * 2.6;
        steerX += (dx / dist) * weight;
        steerZ += (dz / dist) * weight;
        if (dist < 0.82) speedFactor = 0;
        else if (dist < 1.15) speedFactor = Math.min(speedFactor, 0.35);
      }
    }

    const len = Math.hypot(steerX, steerZ);
    if (len > 1e-4) {
      steerX /= len;
      steerZ /= len;
    }
    return { dirX: steerX, dirZ: steerZ, speedFactor };
  }

  private clearWalkRoute(): void {
    this.walkRouteGoal = null;
    this.walkRoute = [];
    this.walkRouteIdx = 0;
  }

  /** True when `pos` is on (or at either end of) the wide staircase. */
  private isOnStaircase(pos: THREE.Vector3): boolean {
    const bottom = WORLD_ANCHORS.vertical.stairsBottom.position;
    const top = WORLD_ANCHORS.vertical.stairsTop.position;
    return (
      Math.abs(pos.x - bottom.x) <= 1.1 &&
      pos.z >= top.z - 0.6 &&
      pos.z <= bottom.z + 0.6 &&
      pos.y >= -0.15 &&
      pos.y <= top.y + 0.15
    );
  }

  /** Same-floor path leg; returns [] when no walkable route exists. */
  private findSameFloorLeg(from: THREE.Vector3, to: THREE.Vector3): THREE.Vector3[] {
    if (Math.hypot(from.x - to.x, from.z - to.z) <= 0.12) return [to.clone()];
    const floor: FloorId = from.y >= 10.8 ? 3 : from.y >= 5.3 ? 2 : 1;
    return this.collision.findWalkPath(from, to, 0.38, 1.8, floor, this.colliderIds);
  }

  /**
   * Builds the waypoint route to `goal`. Cross-floor goals are NEVER
   * walked in a straight diagonal (that cut through the restroom vanity
   * and floor slabs): the route stages through the wide staircase —
   * same-floor path to the stair entry, up/down the stair anchors, then
   * a same-floor path on the goal floor. Stair-to-stair patrol segments
   * (already aligned with the ramp) walk directly.
   */
  private buildWalkRoute(goal: THREE.Vector3): THREE.Vector3[] {
    if (Math.abs(this.worldPos.y - goal.y) <= 0.15) {
      const shouldFindPath = this.floor === 2 || this.id === 'friend-lior';
      return shouldFindPath
        ? this.collision.findWalkPath(this.worldPos, goal, 0.38, 1.8, this.floor, this.colliderIds)
        : [goal.clone()];
    }

    if (this.isOnStaircase(this.worldPos) && this.isOnStaircase(goal)) {
      return [goal.clone()];
    }

    const goingUp = goal.y > this.worldPos.y;
    const entry = (
      goingUp
        ? WORLD_ANCHORS.vertical.stairsBottom.position
        : WORLD_ANCHORS.vertical.stairsTop.position
    ).clone();
    const exit = (
      goingUp
        ? WORLD_ANCHORS.vertical.stairsTop.position
        : WORLD_ANCHORS.vertical.stairsBottom.position
    ).clone();
    const mid = WORLD_ANCHORS.vertical.stairsMid.position.clone();

    const legIn = this.isOnStaircase(this.worldPos)
      ? []
      : this.findSameFloorLeg(this.worldPos, entry);
    if (!this.isOnStaircase(this.worldPos) && legIn.length === 0) return [];
    const legOut = this.isOnStaircase(goal) ? [goal.clone()] : this.findSameFloorLeg(exit, goal);
    if (legOut.length === 0) return [];

    return [...legIn, mid, exit, ...legOut.slice(1)];
  }

  private getWalkRouteStep(
    goal: THREE.Vector3,
  ): { position: THREE.Vector3; isFinal: boolean } | null {
    if (!this.walkRouteGoal || this.walkRouteGoal.distanceToSquared(goal) > 1e-6) {
      this.walkRouteGoal = goal.clone();
      this.walkRoute = this.buildWalkRoute(goal);
      this.walkRouteIdx = this.walkRoute.length > 1 ? 1 : 0;
    }
    if (this.walkRoute.length === 0) return null;

    while (
      this.walkRouteIdx < this.walkRoute.length - 1 &&
      this.worldPos.distanceTo(this.walkRoute[this.walkRouteIdx]) <= 0.08
    ) {
      this.walkRouteIdx += 1;
    }
    return {
      position: this.walkRoute[this.walkRouteIdx],
      isFinal: this.walkRouteIdx === this.walkRoute.length - 1,
    };
  }

  private applyWalkStep(
    nextPosition: THREE.Vector3,
    useCollision = true,
    scripted = false,
  ): boolean {
    // Scripted movement on the staircase ramp: flat-floor collision
    // resolution shoves the NPC backwards at the top; the staged ramp
    // route itself is the constraint. Patrol keeps collision so it
    // stays grounded on the slope between stair anchors.
    if (
      scripted &&
      (this.isOnStaircase(this.worldPos) || this.isOnStaircase(nextPosition))
    ) {
      useCollision = false;
    }
    if (!useCollision) {
      this.worldPos.copy(nextPosition);
      this.clampOutsideControlRoom(this.worldPos);
      return true;
    }

    const movementFloor: FloorId = this.worldPos.y >= 5.3 ? 2 : this.floor;
    const delta = nextPosition.clone().sub(this.worldPos);
    if (Math.abs(delta.y) <= 0.15) {
      const resolved = this.collision.resolvePlayerMovement(
        this.worldPos,
        delta,
        0.38,
        1.8,
        this.id,
        this.colliderIds,
        true,
      );
      const separated = this.collision.resolveDynamicActorCollisions(
        resolved.position,
        0.38,
        1.8,
        this.id,
      );
      resolved.position.copy(separated.position);
      if (
        movementFloor === 2 &&
        !this.collision.isWalkablePosition(
          resolved.position,
          0.38,
          1.8,
          movementFloor,
          this.colliderIds,
        )
      ) {
        return false;
      }
      this.worldPos.copy(resolved.position);
    } else {
      this.worldPos.copy(nextPosition);
    }
    this.clampOutsideControlRoom(this.worldPos);
    return true;
  }

  private rotateToward(targetYaw: number, dt: number): void {
    let diff = targetYaw - this.meshGroup.rotation.y;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.meshGroup.rotation.y += diff * Math.min(1, dt * 8);
  }

  private syncCollider(): void {
    this.collision.updateBox(
      this.colliderIds[0],
      new THREE.Vector3(this.worldPos.x - 0.34, this.worldPos.y, this.worldPos.z - 0.34),
      new THREE.Vector3(this.worldPos.x + 0.34, this.worldPos.y + 1.8, this.worldPos.z + 0.34),
    );
    this.collision.setDynamicActor(
      this.id,
      this.worldPos.x,
      this.worldPos.y,
      this.worldPos.z,
      0.38,
      1.8,
      this.floor,
    );
  }

  private applyArticulatedPose(mode: 'idle' | 'walk' | 'sit', dt: number, speed: number): void {
    const hs = this.rig.heightScale;
    if (this.startleTimer > 0) {
      this.startleTimer = Math.max(0, this.startleTimer - dt);
      const duckK = 1 - Math.exp(-18 * dt);
      this.rig.hips.position.y += (0.64 * hs - this.rig.hips.position.y) * duckK;
      this.rig.torso.rotation.x += (0.28 - this.rig.torso.rotation.x) * duckK;
      this.rig.leftArm.rotation.x += (-1.35 - this.rig.leftArm.rotation.x) * duckK;
      this.rig.rightArm.rotation.x += (-1.35 - this.rig.rightArm.rotation.x) * duckK;
      this.rig.leftLeg.rotation.x += (-0.35 - this.rig.leftLeg.rotation.x) * duckK;
      this.rig.rightLeg.rotation.x += (0.25 - this.rig.rightLeg.rotation.x) * duckK;
      this.rig.leftKnee.rotation.x += (0.55 - this.rig.leftKnee.rotation.x) * duckK;
      this.rig.rightKnee.rotation.x += (0.4 - this.rig.rightKnee.rotation.x) * duckK;
      return;
    }

    const k = 1 - Math.exp(-14 * dt);
    this.rig.torso.rotation.x += (0 - this.rig.torso.rotation.x) * k;
    if (mode === 'sit') {
      const armFreq = this.id === 'npc-giant' ? 0.8 : 2.4;
      const armAmp = this.id === 'npc-giant' ? 0.03 : 0.08;
      const typing = Math.sin(this.idleTime * armFreq) * armAmp;
      this.rig.hips.position.y += (0.56 * hs - this.rig.hips.position.y) * k;
      this.rig.leftLeg.rotation.x += (-1.22 - this.rig.leftLeg.rotation.x) * k;
      this.rig.rightLeg.rotation.x += (-1.22 - this.rig.rightLeg.rotation.x) * k;
      // Bent knees: shins drop back down so feet rest on the floor
      // instead of the whole leg sticking straight out of the chair.
      this.rig.leftKnee.rotation.x += (1.18 - this.rig.leftKnee.rotation.x) * k;
      this.rig.rightKnee.rotation.x += (1.18 - this.rig.rightKnee.rotation.x) * k;
      this.rig.leftArm.rotation.x += (-0.82 + typing - this.rig.leftArm.rotation.x) * k;
      this.rig.rightArm.rotation.x += (-0.82 - typing - this.rig.rightArm.rotation.x) * k;
      return;
    }

    if (mode === 'walk') {
      this.walkCycle += speed * dt * 3.6;
      const swing = Math.sin(this.walkCycle);
      const bob = Math.abs(Math.cos(this.walkCycle)) * 0.04;
      this.rig.hips.position.y += ((0.78 + bob) * hs - this.rig.hips.position.y) * k;
      this.rig.leftLeg.rotation.x += (swing * 0.58 - this.rig.leftLeg.rotation.x) * k;
      this.rig.rightLeg.rotation.x += (-swing * 0.58 - this.rig.rightLeg.rotation.x) * k;
      const leftKneeBend = Math.max(0, -Math.cos(this.walkCycle)) * 0.45;
      const rightKneeBend = Math.max(0, Math.cos(this.walkCycle)) * 0.45;
      this.rig.leftKnee.rotation.x += (leftKneeBend - this.rig.leftKnee.rotation.x) * k;
      this.rig.rightKnee.rotation.x += (rightKneeBend - this.rig.rightKnee.rotation.x) * k;
      this.rig.leftArm.rotation.x += (-swing * 0.45 - this.rig.leftArm.rotation.x) * k;
      this.rig.rightArm.rotation.x += (swing * 0.45 - this.rig.rightArm.rotation.x) * k;
      return;
    }

    this.idleTime += dt * 2.0;
    const breath = Math.sin(this.idleTime) * 0.012;
    this.rig.hips.position.y += ((0.78 + breath) * hs - this.rig.hips.position.y) * k;
    this.rig.leftLeg.rotation.x += (0 - this.rig.leftLeg.rotation.x) * k;
    this.rig.rightLeg.rotation.x += (0 - this.rig.rightLeg.rotation.x) * k;
    this.rig.leftKnee.rotation.x += (0 - this.rig.leftKnee.rotation.x) * k;
    this.rig.rightKnee.rotation.x += (0 - this.rig.rightKnee.rotation.x) * k;
    this.rig.leftArm.rotation.x += (0.04 + breath - this.rig.leftArm.rotation.x) * k;
    this.rig.rightArm.rotation.x += (-0.04 - breath - this.rig.rightArm.rotation.x) * k;
  }
}
