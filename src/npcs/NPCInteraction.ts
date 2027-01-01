import * as THREE from 'three';
import { createNpcModel, type NpcModelResult, type NpcVisualConfig } from '../assets/characters/NpcModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import { CONTROL_ROOM_BOUNDS } from '../config/constants';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from '../interaction/Interactable';
import type { DoorInteraction } from '../interaction/DoorInteraction';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import {
  ESCALATOR_LANES,
  escalatorSurfaceY,
  getStoreNavGraph,
  type NavEdgeKind,
} from '../world/NavGraph';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import {
  computeDialogueClearancePush,
  type DialogueClearanceZone,
  type DialogueLine,
  type DialogueManager,
} from './DialogueManager';
import { NpcBrain, sharedPoiReservations } from './NpcBrain';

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
  /** Free-roam the store via the nav graph (escalators included),
   * with chance-meeting chats. Patrol points remain as fallback data. */
  freeRoam?: boolean;
}

export interface NpcRoamState {
  freeRoam: boolean;
  goalNodeId: string | null;
  goalZone: string | null;
  routeStepKind: NavEdgeKind | null;
  ridingEscalator: boolean;
  chattingWith: string | null;
  chatTimeLeft: number;
  chatCooldowns: Record<string, number>;
  brainState?: string;
}

interface RoamStep {
  position: THREE.Vector3;
  kind: NavEdgeKind;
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
  private readonly freeRoam: boolean;
  private roamGoalNodeId: string | null = null;
  private roamGoalZone: string | null = null;
  private roamRoute: RoamStep[] = [];
  private roamIdx = 0;
  private roamPause = 0;
  private roamSpeedCur = 0;
  private roamDepartDelay = 0;
  private roamRepaths = 0;
  private roamAnchor: THREE.Vector3 | null = null;
  private roamAnchorTimer = 0;
  private lastRoamGoalId: string | null = null;
  private lastRoamZone: string | null = null;
  private chatPartner: NPCInteraction | null = null;
  private chatTimer = 0;
  private readonly chatCooldowns = new Map<string, number>();
  private readonly chatCounts = new Map<string, number>();
  private stallTimer = 0;
  readonly brain: NpcBrain;
  private playerNearbyTimer = 0;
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
    this.freeRoam = def.freeRoam ?? false;
    this.brain = new NpcBrain(def.id, this.freeRoam ? 'friend' : 'staff');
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
      this.brain.interrupt('scripted');
      this.cancelChat();
      this.clearRoamRoute();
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
    this.brain.interrupt('scripted');
    this.cancelChat();
    this.clearRoamRoute();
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
    // Escalator riders are legitimately on a slope; snapping them to a
    // flat walkable spot fights the ride and oscillates at the comb.
    if (this.isRidingEscalator()) return false;
    const onEscalatorLane =
      (Math.abs(this.worldPos.x - ESCALATOR_LANES.up.x) < 0.75 ||
        Math.abs(this.worldPos.x - ESCALATOR_LANES.down.x) < 0.75) &&
      this.worldPos.z > 0.9 &&
      this.worldPos.z < 13.1 &&
      this.worldPos.y > 0.05 &&
      this.worldPos.y < 5.75;
    if (onEscalatorLane) return false;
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
    // Player dialogue preempts ambient life and releases any chat
    // partner back to the scheduler immediately (reported freeze).
    this.brain.interrupt('dialogue-with-player');
    this.cancelChat();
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
    if (otherNpcs && !this.isRidingEscalator()) {
      for (const other of otherNpcs) {
        if (
          other === this ||
          other.floor !== this.floor ||
          Math.abs(other.worldPos.y - this.worldPos.y) >= 2 ||
          other.isRidingEscalator()
        ) continue;
        const dx = this.worldPos.x - other.worldPos.x;
        const dz = this.worldPos.z - other.worldPos.z;
        const dist = Math.hypot(dx, dz);
        const minDist = 0.82;
        if (dist < minDist) {
          const cap = Math.min(0.05, dt * 1.4);
          const push = Math.min(minDist - dist, cap);
          const nx = dist > 1e-4 ? dx / dist : 0;
          const nz = dist > 1e-4 ? dz / dist : 1;
          const candidate = this.worldPos.clone();
          candidate.x += nx * push;
          candidate.z += nz * push;
          if (this.isWalkableSpot(candidate) || !this.isWalkableSpot(this.worldPos)) {
            this.worldPos.copy(candidate);
          }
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

    const dialogueSpeaker =
      this.dialogue.isActive() &&
      (this.dialogue.getState().npcName === this.npcName ||
        (dialogueClearance !== null &&
          dialogueClearance !== undefined &&
          this.isDialogueSpeaker(dialogueClearance)));
    if (this.freeRoam && this.patrolEnabled && !dialogueSpeaker) {
      this.tickChatCooldowns(dt);
      this.brain.tick(dt);
      // ...unless this NPC is the active dialogue speaker: he stays put
      // for the conversation even if it happens on a landing.
      const inTransit =
        this.isInEscalatorTransit() &&
        !(dialogueClearance && this.isDialogueSpeaker(dialogueClearance));
      if (this.chatPartner && inTransit) {
        // Never hold a chat on an escalator landing — keep moving.
        this.cancelChat();
      }
      if (this.chatPartner) {
        this.updateChat(dt);
        return;
      }
      // In escalator transit (riding or on a landing) the NPC keeps walking
      // even when Kfir is close: freezing to face him there deadlocks the
      // landing, with the conveyor pushing Kfir into the NPC indefinitely.
      // Standing near Kfir is a brief courtesy pause, never a freeze:
      // after a few seconds the scheduler takes over again. This is the
      // reported bug — two friends left motionless after Kfir talked to
      // the third and walked away with him.
      this.playerNearbyTimer = playerNearby && !inTransit ? this.playerNearbyTimer + dt : 0;
      const courtesyPause = playerNearby && !inTransit && this.playerNearbyTimer < 3.5;
      if (!courtesyPause) {
        if (!inTransit && !playerNearby) {
          this.maybeStartChanceChat(dt, otherNpcs);
          if (this.chatPartner) {
            this.updateChat(dt);
            return;
          }
        }
        this.brain.enter(this.isRidingEscalator() ? 'escalator-transit' : 'walk-to');
        this.updateRoam(dt, playerPos, otherNpcs);
        return;
      }
    }

    if (this.patrolEnabled && this.patrolPoints && !this.dialogue.isActive() && (!playerNearby || (this.isInEscalatorTransit() && !(dialogueClearance && this.isDialogueSpeaker(dialogueClearance))))) {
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
        let speedFactor = 1;
        if (otherNpcs) {
          const separation = this.computeNpcSeparation(dirX, dirZ, otherNpcs, playerPos);
          dirX = separation.dirX;
          dirZ = separation.dirZ;
          speedFactor = separation.speedFactor;
        }
        const next = this.worldPos
          .clone()
          .add(
            new THREE.Vector3(
              dirX * this.patrolSpeed * speedFactor * dt,
              (dy / dist) * this.patrolSpeed * speedFactor * dt,
              dirZ * this.patrolSpeed * speedFactor * dt,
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

    if (playerNearby && playerPos && !this.hasActivePath() && !this.isInEscalatorTransit()) {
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

  // ---- Free roam + chance-meeting chat (friends) ----

  getRoamState(): NpcRoamState {
    const step = this.roamRoute[this.roamIdx];
    return {
      freeRoam: this.freeRoam,
      goalNodeId: this.roamGoalNodeId,
      goalZone: this.roamGoalZone,
      routeStepKind: step?.kind ?? null,
      ridingEscalator: this.isRidingEscalator(),
      chattingWith: this.chatPartner?.id ?? null,
      chatTimeLeft: Math.max(0, this.chatTimer),
      chatCooldowns: Object.fromEntries(this.chatCooldowns),
      brainState: this.brain.state,
    };
  }

  private isRidingEscalator(): boolean {
    const step = this.roamRoute[this.roamIdx];
    return step?.kind === 'escalator';
  }

  private clearRoamRoute(): void {
    sharedPoiReservations.release(this.id);
    this.roamGoalNodeId = null;
    this.roamGoalZone = null;
    this.roamRoute = [];
    this.roamIdx = 0;
    this.roamSpeedCur = 0;
    this.roamAnchor = null;
    this.roamAnchorTimer = 0;
  }

  /** Send a free-roam NPC to a nav-graph node (used by QA/tests). */
  sendRoamTo(nodeId: string): boolean {
    if (!this.freeRoam) return false;
    return this.startRoamTo(nodeId);
  }

  private tickChatCooldowns(dt: number): void {
    for (const [id, left] of this.chatCooldowns) {
      if (left - dt <= 0) this.chatCooldowns.delete(id);
      else this.chatCooldowns.set(id, left - dt);
    }
  }

  /**
   * Escalator transit zone: the slope/atrium void plus both landings
   * (F2 top z -1.6..1.4, F1 bottom z 12.6..15.0). NPCs must never idle,
   * chat, or freeze facing the player here — it blocks the escalator exit.
   */
  isInEscalatorTransit(pos: THREE.Vector3 = this.worldPos): boolean {
    if (pos.x <= 19.4 || pos.x >= 29.6) return false;
    if (pos.z > 1.4 && pos.z < 12.6) return true; // slope / atrium void
    if (pos.y > 4.5 && pos.z >= -1.6 && pos.z <= 1.4) return true; // F2 landing
    if (pos.y < 1.3 && pos.z >= 12.6 && pos.z <= 15.0) return true; // F1 landing
    return false;
  }

  private inAtriumTransitBox(pos: THREE.Vector3): boolean {
    return this.isInEscalatorTransit(pos);
  }

  private canChatWith(other: NPCInteraction): boolean {
    if (!this.freeRoam || !other.freeRoam) return false;
    if (!this.patrolEnabled || !other.patrolEnabled) return false;
    if (this.seated || other.seated || this.pinned || other.pinned) return false;
    if (this.chatPartner || other.chatPartner) return false;
    if (this.hasActivePath() || other.hasActivePath()) return false;
    if (this.dialogue.isActive()) return false;
    if (this.floor !== other.floor) return false;
    const floorY = this.floor === 2 ? 5.8 : 0;
    if (Math.abs(this.worldPos.y - floorY) > 0.3) return false;
    if (Math.abs(other.worldPos.y - floorY) > 0.3) return false;
    if (this.inAtriumTransitBox(this.worldPos) || this.inAtriumTransitBox(other.worldPos)) {
      return false;
    }
    const dist = Math.hypot(
      this.worldPos.x - other.worldPos.x,
      this.worldPos.z - other.worldPos.z,
    );
    if (dist < 0.85 || dist > 2.9) return false;
    if ((this.chatCooldowns.get(other.id) ?? 0) > 0) return false;
    if ((other.chatCooldowns.get(this.id) ?? 0) > 0) return false;
    return true;
  }

  /** Start a chance-meeting chat if conditions allow. */
  tryStartFriendChat(other: NPCInteraction, durationSec?: number): boolean {
    if (!this.canChatWith(other)) return false;
    const duration = durationSec ?? 4 + Math.random() * 4;
    this.chatPartner = other;
    this.chatTimer = Math.min(duration, 8);
    other.chatPartner = this;
    other.chatTimer = this.chatTimer;
    this.brain.partnerId = other.id;
    other.brain.partnerId = this.id;
    this.brain.enter('chat');
    other.brain.enter('chat');
    this.roamSpeedCur = 0;
    other.roamSpeedCur = 0;
    return true;
  }

  private maybeStartChanceChat(
    dt: number,
    otherNpcs?: readonly NPCInteraction[],
  ): void {
    if (!otherNpcs) return;
    for (const other of otherNpcs) {
      if (other === this || this.id > other.id) continue; // lower id initiates
      if (this.canChatWith(other) && Math.random() < dt * 0.55) {
        this.tryStartFriendChat(other);
        return;
      }
    }
  }

  private cancelChat(): void {
    const partner = this.chatPartner;
    this.brain.partnerId = null;
    if (!partner) return;
    this.chatPartner = null;
    this.chatTimer = 0;
    if (partner.chatPartner === this) {
      partner.chatPartner = null;
      partner.chatTimer = 0;
      partner.brain.releaseToScheduler();
      // Released partners resume within a second, not after a long pause.
      partner.roamPause = Math.min(partner.roamPause, 0.6);
      partner.playerNearbyTimer = 99; // courtesy pause already served
    }
  }

  private finishChat(): void {
    const partner = this.chatPartner;
    if (!partner) return;
    const count = (this.chatCounts.get(partner.id) ?? 0) + 1;
    this.chatCounts.set(partner.id, count);
    partner.chatCounts.set(this.id, count);
    const cooldown = Math.min(240, 50 + Math.random() * 40 + (count - 1) * 60);
    this.chatCooldowns.set(partner.id, cooldown);
    partner.chatCooldowns.set(this.id, cooldown);
    this.chatPartner = null;
    this.chatTimer = 0;
    partner.chatPartner = null;
    partner.chatTimer = 0;
    this.brain.partnerId = null;
    partner.brain.partnerId = null;
    // Disperse to goals well away from each other; stagger departure.
    this.clearRoamRoute();
    partner.clearRoamRoute();
    const myGoal = this.pickRoamGoal(partner.worldPos);
    if (myGoal) this.startRoamTo(myGoal);
    partner.roamDepartDelay = 0.8;
    partner.roamPause = 0;
    const partnerGoal = partner.pickRoamGoal(this.worldPos, myGoal ?? undefined);
    if (partnerGoal) partner.startRoamTo(partnerGoal);
  }

  private updateChat(dt: number): void {
    const partner = this.chatPartner;
    if (!partner || partner.chatPartner !== this || this.dialogue.isActive()) {
      this.cancelChat();
      this.meshGroup.position.copy(this.worldPos);
      this.applyArticulatedPose('idle', dt, 0);
      return;
    }
    // Only one partner ticks the shared timer (both update per frame).
    if (this.id < partner.id) {
      this.chatTimer -= dt;
      partner.chatTimer = this.chatTimer;
    }
    const dx = partner.worldPos.x - this.worldPos.x;
    const dz = partner.worldPos.z - this.worldPos.z;
    if (Math.hypot(dx, dz) > 0.05) this.rotateToward(Math.atan2(dx, dz), dt);
    this.meshGroup.position.copy(this.worldPos);
    this.syncCollider();
    this.applyArticulatedPose('chat', dt, 0);
    if (this.chatTimer <= 0) this.finishChat();
  }

  private pickRoamGoal(avoidPos?: THREE.Vector3, excludeId?: string): string | null {
    const graph = getStoreNavGraph();
    const routineIds = [
      'f1-self-checkout-queue',
      'f1-checkout-east',
      'f2-cafeteria-queue',
      'f2-cafeteria-seat-approach',
      'f2-cafeteria-seat-approach-2',
    ];
    const useRoutine = !avoidPos && Math.random() < 0.1;
    let candidates = useRoutine
      ? routineIds.map((id) => graph.getNode(id)!).filter(Boolean)
      : graph.getRoamNodes([1, 2]);
    const wantOtherFloor = Math.random() < 0.38;
    const filtered = candidates.filter((node) => {
      if (node.id === this.lastRoamGoalId || node.id === excludeId) return false;
      if (
        sharedPoiReservations.holderCount(node.id) >= sharedPoiReservations.capacityOf(node.id) &&
        sharedPoiReservations.reservedPoi(this.id) !== node.id
      ) return false;
      const dist = Math.hypot(node.position.x - this.worldPos.x, node.position.z - this.worldPos.z);
      if (node.floor === this.floor && dist < 3.2) return false;
      if (avoidPos) {
        const fromPartner = Math.hypot(
          node.position.x - avoidPos.x,
          node.position.z - avoidPos.z,
        );
        if (node.floor === this.floor && (fromPartner < 8 || dist < 4)) return false;
      }
      if (this.lastPlayerPos && node.floor === this.floor) {
        const pd = Math.hypot(
          node.position.x - this.lastPlayerPos.x,
          node.position.z - this.lastPlayerPos.z,
        );
        if (pd < 2.4) return false;
      }
      return true;
    });
    if (filtered.length > 0) candidates = filtered;
    let pool = candidates;
    if (wantOtherFloor) {
      const other = candidates.filter((n) => n.floor !== this.floor);
      if (other.length > 0) pool = other;
    }
    const diffZone = pool.filter((n) => n.zone !== this.lastRoamZone);
    if (diffZone.length > 0 && Math.random() < 0.75) pool = diffZone;
    if (pool.length === 0) return null;
    return pool[Math.min(pool.length - 1, Math.floor(Math.random() * pool.length))].id;
  }

  private standingOffset(goal: THREE.Vector3, floor: FloorId): THREE.Vector3 {
    let h = 2166136261;
    for (let i = 0; i < this.id.length; i++) {
      h ^= this.id.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    const angle = ((h >>> 0) / 4294967296) * Math.PI * 2;
    for (const radius of [0.55, 0.35, 0]) {
      const candidate = new THREE.Vector3(
        goal.x + Math.cos(angle) * radius,
        goal.y,
        goal.z + Math.sin(angle) * radius,
      );
      if (radius === 0) return candidate;
      if (this.collision.isWalkablePosition(candidate, 0.38, 1.8, floor, this.colliderIds)) {
        return candidate;
      }
    }
    return goal.clone();
  }

  private startRoamTo(nodeId: string): boolean {
    const graph = getStoreNavGraph();
    const goalNode = graph.getNode(nodeId);
    if (!goalNode) return false;
    const route = graph.findRoute(this.worldPos, nodeId, {
      startFloorHint: this.floor,
      allowedFloors: [1, 2],
      excludeStaffOnly: true,
      preferEscalator: true,
    });
    if (route.nodes.length === 0) return false;
    const steps: RoamStep[] = [];
    let from = this.worldPos.clone();
    if (!this.isWalkableSpot(from) && Math.abs(from.y - (this.floor === 2 ? 5.8 : 0)) < 0.3) {
      let escaped = false;
      for (const radius of [0.3, 0.55, 0.85, 1.2, 1.7]) {
        for (let i = 0; i < 16 && !escaped; i++) {
          const angle = (i / 16) * Math.PI * 2;
          const escape = new THREE.Vector3(
            from.x + Math.cos(angle) * radius,
            from.y,
            from.z + Math.sin(angle) * radius,
          );
          if (this.isWalkableSpot(escape)) {
            steps.push({ position: escape, kind: 'walk' });
            from = escape.clone();
            escaped = true;
          }
        }
        if (escaped) break;
      }
    }
    for (let i = 0; i < route.nodes.length; i++) {
      const node = route.nodes[i];
      const kind: NavEdgeKind = i === 0 ? 'walk' : route.edgeKinds[i - 1];
      const isGoal = i === route.nodes.length - 1;
      const target =
        isGoal && node.kind === 'floor'
          ? this.standingOffset(node.position, node.floor === 2 ? 2 : 1)
          : node.position.clone();
      if (kind === 'escalator' || kind === 'stair') {
        steps.push({ position: target, kind });
        from = target.clone();
        continue;
      }
      const floor: FloorId = from.y >= 5.3 ? 2 : 1;
      if (Math.hypot(target.x - from.x, target.z - from.z) < 0.15) {
        from = target.clone();
        continue;
      }
      let leg: THREE.Vector3[] = [];
      if (this.collision.isWalkableSegment(from, target, 0.38, 1.8, floor, this.colliderIds)) {
        leg = [target];
      } else {
        leg = this.collision.findWalkPath(from, target, 0.44, 1.8, floor, this.colliderIds);
        if (leg.length === 0) {
          leg = this.collision.findWalkPath(from, target, 0.38, 1.8, floor, this.colliderIds);
        }
      }
      if (leg.length === 0) return false;
      for (const point of leg.slice(1)) steps.push({ position: point.clone(), kind: 'walk' });
      if (leg.length === 1) steps.push({ position: target, kind: 'walk' });
      from = target.clone();
    }
    if (steps.length === 0) steps.push({ position: goalNode.position.clone(), kind: 'walk' });
    if (!sharedPoiReservations.tryReserve(this.id, nodeId)) return false;
    this.roamGoalNodeId = nodeId;
    this.roamGoalZone = goalNode.zone ?? null;
    this.roamRoute = steps;
    this.roamIdx = 0;
    this.roamRepaths = 0;
    this.roamAnchor = this.worldPos.clone();
    this.roamAnchorTimer = 0;
    return true;
  }

  private updateRoam(
    dt: number,
    playerPos?: THREE.Vector3,
    otherNpcs?: readonly NPCInteraction[],
  ): void {
    if (this.isInEscalatorTransit()) {
      this.roamDepartDelay = 0;
      this.roamPause = 0;
    }
    if (this.roamDepartDelay > 0) {
      this.roamDepartDelay -= dt;
      this.meshGroup.position.copy(this.worldPos);
      this.applyArticulatedPose('idle', dt, 0);
      return;
    }
    if (this.roamPause > 0) {
      this.roamPause = Math.max(0, this.roamPause - dt);
      this.meshGroup.position.copy(this.worldPos);
      this.applyArticulatedPose('idle', dt, 0);
      return;
    }
    if (this.roamRoute.length === 0) {
      const goal = this.pickRoamGoal();
      if (!goal || !this.startRoamTo(goal)) {
        this.roamPause = this.isInEscalatorTransit() ? 0.2 : 1 + Math.random() * 2;
        this.meshGroup.position.copy(this.worldPos);
        this.applyArticulatedPose('idle', dt, 0);
        return;
      }
    }
    const step = this.roamRoute[this.roamIdx];
    if (!step) {
      this.arriveRoamGoal();
      return;
    }

    if (step.kind === 'escalator') {
      this.updateEscalatorRide(dt, step, playerPos);
      return;
    }

    const dx = step.position.x - this.worldPos.x;
    const dy = step.position.y - this.worldPos.y;
    const dz = step.position.z - this.worldPos.z;
    const dist = Math.hypot(dx, dy, dz);
    const isFinal = this.roamIdx === this.roamRoute.length - 1;
    if (dist < (isFinal ? 0.22 : 0.3)) {
      this.roamIdx += 1;
      if (this.roamIdx >= this.roamRoute.length) this.arriveRoamGoal();
      this.meshGroup.position.copy(this.worldPos);
      this.syncCollider();
      this.applyArticulatedPose('walk', dt, this.patrolSpeed);
      return;
    }

    let dirX = dx / dist;
    let dirZ = dz / dist;
    let speedFactor = 1;
    if (step.kind === 'walk' && otherNpcs) {
      const separation = this.computeNpcSeparation(dirX, dirZ, otherNpcs, playerPos);
      dirX = separation.dirX;
      dirZ = separation.dirZ;
      speedFactor = separation.speedFactor;
    }
    let targetSpeed = this.patrolSpeed * speedFactor;
    if (isFinal && dist < 1.2) targetSpeed *= Math.max(0.35, dist / 1.2);
    const accel = targetSpeed > this.roamSpeedCur ? 2.4 : 3.2;
    this.roamSpeedCur += THREE.MathUtils.clamp(
      targetSpeed - this.roamSpeedCur,
      -accel * dt,
      accel * dt,
    );
    const move = Math.min(dist, this.roamSpeedCur * dt);
    const next = this.worldPos.clone();
    next.x += dirX * move;
    next.z += dirZ * move;
    next.y += (dy / dist) * move;
    if (!this.applyWalkStep(next)) {
      this.roamSpeedCur = 0;
      this.tickRoamStuck(dt);
      this.meshGroup.position.copy(this.worldPos);
      this.applyArticulatedPose('idle', dt, 0);
      return;
    }
    if (Math.hypot(dx, dz) > 0.02) this.rotateToward(Math.atan2(dirX, dirZ), dt);
    this.tickRoamStuck(dt);
    this.meshGroup.position.copy(this.worldPos);
    this.syncCollider();
    this.applyArticulatedPose('walk', dt, Math.max(0.4, this.roamSpeedCur));
  }

  private arriveRoamGoal(): void {
    const goalId = this.roamGoalNodeId;
    this.lastRoamGoalId = goalId;
    this.lastRoamZone = this.roamGoalZone;
    const routine =
      goalId !== null &&
      (goalId.includes('queue') || goalId.includes('seat-approach') || goalId === 'f1-checkout-east');
    this.clearRoamRoute();
    this.roamPause = this.isInEscalatorTransit()
      ? 0
      : routine
        ? 6 + Math.random() * 6
        : randomNaturalPause();
    this.meshGroup.position.copy(this.worldPos);
    this.syncCollider();
  }

  private tickRoamStuck(dt: number): void {
    if (!this.roamAnchor) {
      this.roamAnchor = this.worldPos.clone();
      this.roamAnchorTimer = 0;
      return;
    }
    if (this.worldPos.distanceTo(this.roamAnchor) > 0.45) {
      this.roamAnchor.copy(this.worldPos);
      this.roamAnchorTimer = 0;
      return;
    }
    this.roamAnchorTimer += dt;
    if (this.roamAnchorTimer < 3.2) return;
    this.roamAnchor.copy(this.worldPos);
    this.roamAnchorTimer = 0;
    const goalId = this.roamGoalNodeId;
    if (goalId && this.roamRepaths < 1) {
      this.roamRepaths += 1;
      const repaths = this.roamRepaths;
      if (this.startRoamTo(goalId)) {
        this.roamRepaths = repaths;
        return;
      }
    }
    // Graceful give-up: pause briefly and choose somewhere else.
    // No teleport recovery for ordinary stuck cases. In escalator transit
    // repath immediately instead of pausing on the landing.
    this.clearRoamRoute();
    this.roamPause = this.isInEscalatorTransit() ? 0 : 1 + Math.random() * 1.5;
  }

  private updateEscalatorRide(
    dt: number,
    step: RoamStep,
    playerPos?: THREE.Vector3,
  ): void {
    const goingUp = step.position.y > this.worldPos.y + 0.1 || step.position.z < this.worldPos.z;
    const lane = goingUp ? ESCALATOR_LANES.up : ESCALATOR_LANES.down;
    const atComb = Math.abs(this.worldPos.y - (goingUp ? 0 : 5.8)) < 0.05;
    if (atComb) {
      // Boarding spacing: wait at the comb if someone is just ahead.
      for (const actor of this.collision.getDynamicActors()) {
        if (actor.id === this.id || !actor.enabled) continue;
        if (Math.abs(actor.position.x - lane.x) > 0.65) continue;
        const ahead = goingUp
          ? this.worldPos.z - actor.position.z
          : actor.position.z - this.worldPos.z;
        if (ahead > 0.1 && ahead < 1.25 && Math.abs(actor.position.y - this.worldPos.y) < 1.4) {
          this.meshGroup.position.copy(this.worldPos);
          this.applyArticulatedPose('idle', dt, 0);
          return;
        }
      }
      if (playerPos && Math.abs(playerPos.x - lane.x) < 0.65) {
        const ahead = goingUp ? this.worldPos.z - playerPos.z : playerPos.z - this.worldPos.z;
        if (ahead > 0.1 && ahead < 1.25 && Math.abs(playerPos.y - this.worldPos.y) < 1.4) {
          this.meshGroup.position.copy(this.worldPos);
          this.applyArticulatedPose('idle', dt, 0);
          return;
        }
      }
    }
    const dzTotal = step.position.z - this.worldPos.z;
    const rideSpeed = 1.55;
    const dz = THREE.MathUtils.clamp(dzTotal, -rideSpeed * dt, rideSpeed * dt);
    this.worldPos.z += dz;
    this.worldPos.x += (lane.x - this.worldPos.x) * Math.min(1, dt * 2.2);
    this.worldPos.y = escalatorSurfaceY(this.worldPos.z);
    this.rotateToward(goingUp ? Math.PI : 0, dt);
    this.meshGroup.position.copy(this.worldPos);
    this.syncCollider();
    this.applyArticulatedPose('idle', dt, 0);
    if (Math.abs(dzTotal) <= rideSpeed * dt + 1e-6) {
      this.worldPos.z = step.position.z;
      this.worldPos.y = step.position.y;
      this.roamIdx += 1;
      if (this.roamIdx >= this.roamRoute.length) this.arriveRoamGoal();
    }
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
      if (
        this.collision.isWalkableSegment(this.worldPos, goal, 0.38, 1.8, this.floor, this.colliderIds)
      ) {
        return [goal.clone()];
      }
      const wide = this.collision.findWalkPath(
        this.worldPos,
        goal,
        0.44,
        1.8,
        this.floor,
        this.colliderIds,
      );
      if (wide.length > 0) return wide;
      const narrow = this.collision.findWalkPath(
        this.worldPos,
        goal,
        0.38,
        1.8,
        this.floor,
        this.colliderIds,
      );
      // Grid search can fail for tight warehouse posts; walking direct
      // with collision sliding + stall recovery beats freezing.
      return narrow.length > 0 ? narrow : [goal.clone()];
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

    while (this.walkRouteIdx < this.walkRoute.length - 1) {
      const point = this.walkRoute[this.walkRouteIdx];
      const dist = this.worldPos.distanceTo(point);
      if (dist <= 0.08) {
        this.walkRouteIdx += 1;
        continue;
      }
      // Skip near route points when the next leg is provably clear, so
      // a large dt step is not consumed snapping to a point 0.2m away.
      if (
        dist < 0.6 &&
        Math.abs(point.y - this.worldPos.y) <= 0.15 &&
        this.collision.isWalkableSegment(
          this.worldPos,
          this.walkRoute[this.walkRouteIdx + 1],
          0.38,
          1.8,
          this.floor,
          this.colliderIds,
        )
      ) {
        this.walkRouteIdx += 1;
        continue;
      }
      break;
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
        this.collision.isWalkablePosition(this.worldPos, 0.38, 1.8, movementFloor, this.colliderIds) &&
        !this.collision.isWalkablePosition(
          resolved.position,
          0.38,
          1.8,
          movementFloor,
          this.colliderIds,
        )
      ) {
        // Corner-pocket slide: try axis-only / half / perpendicular
        // steps so a resolved step into furniture does not freeze the
        // NPC beside a table or counter forever.
        const attempts: Array<[number, number]> = [
          [delta.x, 0],
          [0, delta.z],
          [delta.x * 0.5, delta.z * 0.5],
          [-delta.z, delta.x],
          [delta.z, -delta.x],
        ];
        let slid = false;
        for (const [ax, az] of attempts) {
          if (Math.hypot(ax, az) < 1e-4) continue;
          const cand = this.collision.resolvePlayerMovement(
            this.worldPos,
            new THREE.Vector3(ax, 0, az),
            0.38,
            1.8,
            this.id,
            this.colliderIds,
            true,
          );
          if (
            this.collision.isWalkablePosition(cand.position, 0.38, 1.8, movementFloor, this.colliderIds) &&
            cand.position.distanceTo(this.worldPos) > 0.004
          ) {
            this.worldPos.copy(cand.position);
            slid = true;
            break;
          }
        }
        if (!slid) return false;
      } else {
        this.worldPos.copy(resolved.position);
      }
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

  private applyArticulatedPose(mode: 'idle' | 'walk' | 'sit' | 'chat', dt: number, speed: number): void {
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

    if (mode === 'chat') {
      this.idleTime += dt * 2.6;
      const gesture = Math.sin(this.idleTime * 2.1);
      const gesture2 = Math.sin(this.idleTime * 1.7 + 1.3);
      this.rig.hips.position.y += ((0.78 + Math.abs(gesture) * 0.012) * hs - this.rig.hips.position.y) * k;
      this.rig.torso.rotation.x += (0.06 + gesture2 * 0.03 - this.rig.torso.rotation.x) * k;
      this.rig.leftArm.rotation.x += (-0.55 + gesture * 0.38 - this.rig.leftArm.rotation.x) * k;
      this.rig.rightArm.rotation.x += (-0.55 - gesture * 0.38 - this.rig.rightArm.rotation.x) * k;
      this.rig.leftLeg.rotation.x += (0.07 - this.rig.leftLeg.rotation.x) * k;
      this.rig.rightLeg.rotation.x += (-0.07 - this.rig.rightLeg.rotation.x) * k;
      this.rig.leftKnee.rotation.x += (0.08 - this.rig.leftKnee.rotation.x) * k;
      this.rig.rightKnee.rotation.x += (0.08 - this.rig.rightKnee.rotation.x) * k;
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
