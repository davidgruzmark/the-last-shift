import * as THREE from 'three';

export type FloorId = 1 | 2 | 3;
export type SurfaceFloorTag = FloorId | 'transition';

export interface SurfaceMeta {
  floor: SurfaceFloorTag;
  fromFloor?: FloorId;
  toFloor?: FloorId;
  zoneId?: string;
}

export interface ColliderBox {
  id: string;
  min: THREE.Vector3;
  max: THREE.Vector3;
  blocksCamera: boolean;
  enabled: boolean;
  rotationY?: number;
  center?: THREE.Vector3;
  halfExtents?: THREE.Vector3;
  surfaceMeta?: SurfaceMeta;
}

export interface SlopeCollider {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  axis: 'x' | 'z';
  yLow: number;
  yHigh: number;
  lowSide: 'min' | 'max';
  surfaceMeta: SurfaceMeta;
  conveyorVelocity?: THREE.Vector3;
  blocksCamera: boolean;
  enabled: boolean;
}

export interface ConveyorZone {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  y: number;
  conveyorVelocity: THREE.Vector3;
}

export interface DynamicActor {
  id: string;
  position: THREE.Vector3;
  radius: number;
  height: number;
  floor?: FloorId;
  enabled: boolean;
}

export interface MovementResult {
  position: THREE.Vector3;
  grounded: boolean;
  hitCeiling: boolean;
  hitWall: boolean;
  supportingSurfaceId: string | null;
  supportingFloor: SurfaceFloorTag | null;
  conveyorVelocity: THREE.Vector3 | null;
}

export interface VehicleMovementResult {
  position: THREE.Vector3;
  hitWall: boolean;
  hitNormal: THREE.Vector3;
  grounded: boolean;
}

const STEP_CLEARANCE = 0.05;
const GROUND_EPSILON = 0.015;
const SLOPE_SNAP_BELOW = 0.55;
const SLOPE_SNAP_ABOVE = 0.45;
const DYNAMIC_ACTOR_CLEARANCE = 0.06;

/**
 * Deterministic AABB, Y-oriented OBB, & walkable Slope/Ramp collision + raycast manager.
 * Resolves cylinder/capsule-like player movement against solid boxes and slopes using
 * Circle-vs-Box separation plus surface-aware vertical floor/ceiling support.
 */
export class CollisionManager {
  private colliders: ColliderBox[] = [];
  private slopes: SlopeCollider[] = [];
  private conveyorZones: ConveyorZone[] = [];
  private dynamicActors = new Map<string, DynamicActor>();

  setDynamicActor(
    id: string,
    x: number,
    y: number,
    z: number,
    radius = 0.38,
    height = 1.8,
    floor?: FloorId,
  ): void {
    const existing = this.dynamicActors.get(id);
    if (existing) {
      existing.position.set(x, y, z);
      existing.radius = radius;
      existing.height = height;
      existing.floor = floor;
      existing.enabled = true;
    } else {
      this.dynamicActors.set(id, {
        id,
        position: new THREE.Vector3(x, y, z),
        radius,
        height,
        floor,
        enabled: true,
      });
    }
  }

  removeDynamicActor(id: string): void {
    this.dynamicActors.delete(id);
  }

  getDynamicActor(id: string): DynamicActor | undefined {
    return this.dynamicActors.get(id);
  }

  getDynamicActors(): readonly DynamicActor[] {
    return Array.from(this.dynamicActors.values());
  }

  resolveDynamicActorCollisions(
    pos: THREE.Vector3,
    radius: number,
    height = 1.75,
    ignoreId?: string,
  ): { position: THREE.Vector3; hit: boolean } {
    const outPos = pos.clone();
    let hit = false;
    for (let pass = 0; pass < 3; pass++) {
      let passHit = false;
      for (const actor of this.dynamicActors.values()) {
        if (!actor.enabled || actor.id === ignoreId) continue;
        if (actor.floor !== undefined && ignoreId) {
          const movingFloor = this.dynamicActors.get(ignoreId)?.floor;
          if (movingFloor !== undefined && actor.floor !== movingFloor) continue;
        }
        if (Math.abs(outPos.y - actor.position.y) > Math.min(height, actor.height)) continue;
        const dx = outPos.x - actor.position.x;
        const dz = outPos.z - actor.position.z;
        const dist = Math.hypot(dx, dz);
        const minDist = radius + actor.radius + DYNAMIC_ACTOR_CLEARANCE;
        if (dist < minDist) {
          passHit = hit = true;
          if (dist > 1e-4) {
            // Cap per-pass correction: full-overlap resolution in one
            // frame reads as a visible pop/jitter at escalator exits
            // and queue slots. Remaining overlap resolves over frames.
            const push = Math.min(minDist - dist + 0.012, 0.04);
            outPos.x += (dx / dist) * push;
            outPos.z += (dz / dist) * push;
          } else {
            const angle = (actor.id.length % 12) * (Math.PI / 6);
            outPos.x += Math.cos(angle) * 0.04;
            outPos.z += Math.sin(angle) * 0.04;
          }
        }
      }
      if (!passHit) break;
    }
    return { position: outPos, hit };
  }

  addBox(
    id: string,
    min: THREE.Vector3,
    max: THREE.Vector3,
    blocksCamera = true,
    surfaceMeta?: SurfaceMeta,
  ): void {
    this.colliders.push({
      id,
      min: min.clone(),
      max: max.clone(),
      blocksCamera,
      enabled: true,
      surfaceMeta,
    });
  }

  addSlope(options: {
    id: string;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    axis: 'x' | 'z';
    yLow: number;
    yHigh: number;
    lowSide: 'min' | 'max';
    surfaceMeta: SurfaceMeta;
    conveyorVelocity?: THREE.Vector3;
    blocksCamera?: boolean;
  }): void {
    this.slopes.push({
      id: options.id,
      minX: Math.min(options.minX, options.maxX),
      maxX: Math.max(options.minX, options.maxX),
      minZ: Math.min(options.minZ, options.maxZ),
      maxZ: Math.max(options.minZ, options.maxZ),
      axis: options.axis,
      yLow: options.yLow,
      yHigh: options.yHigh,
      lowSide: options.lowSide,
      surfaceMeta: options.surfaceMeta,
      conveyorVelocity: options.conveyorVelocity?.clone(),
      blocksCamera: options.blocksCamera ?? false,
      enabled: true,
    });
  }

  addOrientedBox(
    id: string,
    center: THREE.Vector3,
    halfExtents: THREE.Vector3,
    rotationY: number,
    blocksCamera = true,
  ): void {
    const box: ColliderBox = {
      id,
      min: new THREE.Vector3(),
      max: new THREE.Vector3(),
      blocksCamera,
      enabled: true,
      rotationY,
      center: center.clone(),
      halfExtents: halfExtents.clone(),
    };
    this.syncOrientedBounds(box);
    this.colliders.push(box);
  }

  updateBox(id: string, min: THREE.Vector3, max: THREE.Vector3): void {
    for (const box of this.colliders) {
      if (box.id === id) {
        box.min.copy(min);
        box.max.copy(max);
        box.rotationY = undefined;
        box.center = undefined;
        box.halfExtents = undefined;
      }
    }
  }

  updateOrientedBox(
    id: string,
    center: THREE.Vector3,
    halfExtents: THREE.Vector3,
    rotationY: number,
  ): void {
    for (const box of this.colliders) {
      if (box.id === id) {
        box.center = (box.center ?? new THREE.Vector3()).copy(center);
        box.halfExtents = (box.halfExtents ?? new THREE.Vector3()).copy(halfExtents);
        box.rotationY = rotationY;
        this.syncOrientedBounds(box);
      }
    }
  }

  setColliderEnabled(id: string, enabled: boolean): void {
    for (const box of this.colliders) {
      if (box.id === id) {
        box.enabled = enabled;
      }
    }
  }

  getColliders(): readonly ColliderBox[] {
    return this.colliders;
  }

  getSlopes(): readonly SlopeCollider[] {
    return this.slopes;
  }

  clear(): void {
    this.colliders = [];
    this.slopes = [];
    this.conveyorZones = [];
  }

  addConveyorZone(options: {
    id: string;
    minX: number;
    maxX: number;
    minZ: number;
    maxZ: number;
    y: number;
    conveyorVelocity: THREE.Vector3;
  }): void {
    this.conveyorZones.push({
      id: options.id,
      minX: Math.min(options.minX, options.maxX),
      maxX: Math.max(options.minX, options.maxX),
      minZ: Math.min(options.minZ, options.maxZ),
      maxZ: Math.max(options.minZ, options.maxZ),
      y: options.y,
      conveyorVelocity: options.conveyorVelocity.clone(),
    });
  }

  private sampleSlopeAt(
    x: number,
    z: number,
    refY: number,
    radius: number,
  ): { slope: SlopeCollider; surfaceY: number } | null {
    let best: { slope: SlopeCollider; surfaceY: number } | null = null;
    let bestDiff = Infinity;
    const pad = radius * 0.45;

    for (const slope of this.slopes) {
      if (!slope.enabled) continue;
      if (
        x < slope.minX - pad ||
        x > slope.maxX + pad ||
        z < slope.minZ - pad ||
        z > slope.maxZ + pad
      ) {
        continue;
      }

      const span = slope.axis === 'x' ? slope.maxX - slope.minX : slope.maxZ - slope.minZ;
      if (span <= 1e-4) continue;
      const coord = slope.axis === 'x' ? x : z;
      const minC = slope.axis === 'x' ? slope.minX : slope.minZ;
      const rawT = THREE.MathUtils.clamp((coord - minC) / span, 0, 1);
      const t = slope.lowSide === 'min' ? rawT : 1 - rawT;
      const surfaceY = THREE.MathUtils.lerp(slope.yLow, slope.yHigh, t);

      if (refY >= surfaceY - SLOPE_SNAP_BELOW && refY <= surfaceY + SLOPE_SNAP_ABOVE) {
        const diff = Math.abs(refY - surfaceY);
        if (diff < bestDiff) {
          bestDiff = diff;
          best = { slope, surfaceY };
        }
      }
    }
    return best;
  }

  resolvePlayerMovement(
    currentPos: THREE.Vector3,
    desiredDelta: THREE.Vector3,
    radius: number,
    height: number,
    ignoreActorId?: string,
    ignoreColliderIds?: readonly string[],
    ignoreDynamicActors = false,
  ): MovementResult {
    const nextPos = currentPos.clone();
    let hitWall = false;
    let hitCeiling = false;
    let grounded = false;
    let supportingSurfaceId: string | null = null;
    let supportingFloor: SurfaceFloorTag | null = null;
    let conveyorVelocity: THREE.Vector3 | null = null;

    // 1. Horizontal XZ resolution using Circle-vs-Box minimum separation.
    const horizDist = Math.hypot(desiredDelta.x, desiredDelta.z);
    const maxStep = Math.max(0.05, radius * 0.5);
    const substeps = Math.max(1, Math.ceil(horizDist / maxStep));
    const stepX = desiredDelta.x / substeps;
    const stepZ = desiredDelta.z / substeps;
    const jumpingUp = desiredDelta.y > 0.08;
    const movingFloor = ignoreActorId
      ? this.dynamicActors.get(ignoreActorId)?.floor
      : undefined;

    for (let step = 0; step < substeps; step++) {
      nextPos.x += stepX;
      nextPos.z += stepZ;

      // Lift Y smoothly along an active staircase/ramp before horizontal slab tests so landing rims never snag
      const slopeFollow = !jumpingUp ? this.sampleSlopeAt(nextPos.x, nextPos.z, nextPos.y, radius) : null;
      const effectiveMinY = slopeFollow ? Math.max(nextPos.y, slopeFollow.surfaceY) : nextPos.y;

      for (let pass = 0; pass < 2; pass++) {
        for (const box of this.colliders) {
          if (!box.enabled || ignoreColliderIds?.includes(box.id)) continue;
          if (!this.overlapsY(effectiveMinY + STEP_CLEARANCE, effectiveMinY + height - STEP_CLEARANCE, box)) {
            continue;
          }
          // Allow stepping smoothly onto the destination landing slab at the top/intermediate landing of a staircase/ramp
          if (
            slopeFollow &&
            box.max.y >= effectiveMinY &&
            box.max.y - slopeFollow.surfaceY <= 0.45 &&
            (box.surfaceMeta?.floor === slopeFollow.slope.surfaceMeta.toFloor ||
              box.surfaceMeta?.floor === slopeFollow.slope.surfaceMeta.fromFloor ||
              box.surfaceMeta?.floor === 'transition')
          ) {
            continue;
          }

          if (box.center && box.halfExtents && box.rotationY !== undefined) {
            if (this.resolveCircleOBB(nextPos, radius, box.center, box.halfExtents, box.rotationY)) {
              hitWall = true;
            }
            continue;
          }

          if (this.resolveCircleAABB(nextPos, radius, box)) {
            hitWall = true;
          }
        }
      }
    }

    // 1.5. Dynamic Actor Separation (NPCs, shoppers, carts)
    for (const actor of ignoreDynamicActors ? [] : this.dynamicActors.values()) {
      if (!actor.enabled) continue;
      if (movingFloor !== undefined && actor.floor !== undefined && actor.floor !== movingFloor) {
        continue;
      }
      if (
        ignoreActorId &&
        (actor.id === ignoreActorId ||
          actor.id === `cart-${ignoreActorId}` ||
          (ignoreActorId.startsWith('cart-') && actor.id === ignoreActorId.replace('cart-', '')))
      ) {
        continue;
      }
      if (Math.abs(nextPos.y - actor.position.y) > 1.6) continue;
      const dx = nextPos.x - actor.position.x;
      const dz = nextPos.z - actor.position.z;
      const dist = Math.hypot(dx, dz);
      const minDist = radius + actor.radius;
      if (dist < minDist) {
        hitWall = true;
        if (dist > 1e-4) {
          const push = Math.min(minDist - dist, 0.06);
          nextPos.x += (dx / dist) * push;
          nextPos.z += (dz / dist) * push;
        } else {
          nextPos.z += 0.06;
        }
      }
    }

    // 2. Vertical Y resolution (boxes + slopes/stairs)
    nextPos.y += desiredDelta.y;
    for (const box of this.colliders) {
      if (!box.enabled || ignoreColliderIds?.includes(box.id)) continue;
      if (!this.overlapsCircleXZ(nextPos.x, nextPos.z, radius * 0.92, box)) {
        continue;
      }
      if (nextPos.y < box.max.y && nextPos.y + height > box.min.y) {
        if (desiredDelta.y <= 0 && currentPos.y >= box.max.y - STEP_CLEARANCE) {
          nextPos.y = box.max.y;
          grounded = true;
          supportingSurfaceId = box.id;
          supportingFloor = box.surfaceMeta?.floor ?? supportingFloor;
        } else if (desiredDelta.y > 0 && currentPos.y + height <= box.min.y + STEP_CLEARANCE) {
          nextPos.y = box.min.y - height;
          hitCeiling = true;
        }
      }
    }

    // Resolve Slope / Stair / Escalator support
    const slopeHit = this.sampleSlopeAt(nextPos.x, nextPos.z, nextPos.y, radius);
    if (slopeHit && (desiredDelta.y <= 0.08 || nextPos.y <= slopeHit.surfaceY + 0.05)) {
      const isTransitionDescent =
        Boolean(slopeHit.slope.conveyorVelocity) ||
        slopeHit.slope.surfaceMeta.floor === 'transition';
      if (
        slopeHit.surfaceY >= nextPos.y - SLOPE_SNAP_ABOVE &&
        (!grounded || slopeHit.surfaceY >= nextPos.y - 0.02 || isTransitionDescent)
      ) {
        nextPos.y = slopeHit.surfaceY;
        grounded = true;
        supportingSurfaceId = slopeHit.slope.id;
        supportingFloor = slopeHit.slope.surfaceMeta.floor;
        conveyorVelocity = slopeHit.slope.conveyorVelocity
          ? slopeHit.slope.conveyorVelocity.clone()
          : null;
      }
    }

    // Also mark grounded if standing flush on a surface even with 0 vertical delta
    if (!grounded && desiredDelta.y <= 0) {
      for (const box of this.colliders) {
        if (!box.enabled || ignoreColliderIds?.includes(box.id)) continue;
        if (!this.overlapsCircleXZ(nextPos.x, nextPos.z, radius * 0.92, box)) {
          continue;
        }
        if (Math.abs(nextPos.y - box.max.y) <= GROUND_EPSILON) {
          nextPos.y = box.max.y;
          grounded = true;
          supportingSurfaceId = box.id;
          supportingFloor = box.surfaceMeta?.floor ?? supportingFloor;
          break;
        }
      }
    }

    // Also apply flat escalator entry/exit comb-plate conveyor zones when standing flush on F1/F2 landings
    if (!conveyorVelocity && grounded) {
      for (const zone of this.conveyorZones) {
        if (
          nextPos.x >= zone.minX - radius * 0.25 &&
          nextPos.x <= zone.maxX + radius * 0.25 &&
          nextPos.z >= zone.minZ &&
          nextPos.z <= zone.maxZ &&
          Math.abs(nextPos.y - zone.y) <= 0.16
        ) {
          conveyorVelocity = zone.conveyorVelocity.clone();
          break;
        }
      }
    }

    return {
      position: nextPos,
      grounded,
      hitCeiling,
      hitWall,
      supportingSurfaceId,
      supportingFloor,
      conveyorVelocity,
    };
  }

  /**
   * Resolves oriented vehicle XZ motion using substepped multi-circle separation against
   * world AABBs and OBBs, plus terrain grounding so vehicles never pass through walls or floors.
   */
  resolveVehicleMovement(
    currentPos: THREE.Vector3,
    desiredDelta: THREE.Vector3,
    halfExtents: THREE.Vector3,
    rotationY: number,
    ignoreColliderIds?: readonly string[],
  ): VehicleMovementResult {
    const nextPos = currentPos.clone();
    let hitWall = false;
    const hitNormal = new THREE.Vector3();

    const circleRadius = Math.min(halfExtents.x, halfExtents.z);
    const span = Math.max(0, halfExtents.z - circleRadius);
    const offsets = span > 0.05 ? [-span, 0, span] : [0];
    const sinY = Math.sin(rotationY);
    const cosY = Math.cos(rotationY);

    const horizDist = Math.hypot(desiredDelta.x, desiredDelta.z);
    const substeps = Math.max(1, Math.ceil(horizDist / 0.25));
    const stepX = desiredDelta.x / substeps;
    const stepZ = desiredDelta.z / substeps;
    const samplePos = new THREE.Vector3();

    for (let step = 0; step < substeps; step++) {
      nextPos.x += stepX;
      nextPos.z += stepZ;

      for (let pass = 0; pass < 3; pass++) {
        for (const zOff of offsets) {
          for (const box of this.colliders) {
            if (!box.enabled) continue;
            if (ignoreColliderIds && ignoreColliderIds.includes(box.id)) continue;
            // Ignore flat floor slabs (max.y <= 0.15) while colliding against walls, props & curbs
            if (box.max.y <= 0.15) continue;
            if (!this.overlapsY(0.15, halfExtents.y * 2, box)) continue;

            const cx = nextPos.x + sinY * zOff;
            const cz = nextPos.z + cosY * zOff;
            samplePos.set(cx, nextPos.y, cz);
            const startX = samplePos.x;
            const startZ = samplePos.z;
            let collided = false;

            if (box.center && box.halfExtents && box.rotationY !== undefined) {
              collided = this.resolveCircleOBB(
                samplePos,
                circleRadius,
                box.center,
                box.halfExtents,
                box.rotationY,
              );
            } else {
              collided = this.resolveCircleAABB(samplePos, circleRadius, box);
            }

            if (collided) {
              const pushX = samplePos.x - startX;
              const pushZ = samplePos.z - startZ;
              nextPos.x += pushX;
              nextPos.z += pushZ;
              hitNormal.x += pushX;
              hitNormal.z += pushZ;
              hitWall = true;
            }
          }
        }
      }
    }

    if (hitNormal.lengthSq() > 1e-8) {
      hitNormal.normalize();
    }

    // Clamp onto supporting ground surface
    let grounded = false;
    for (const box of this.colliders) {
      if (!box.enabled) continue;
      if (ignoreColliderIds && ignoreColliderIds.includes(box.id)) continue;
      if (!this.overlapsCircleXZ(nextPos.x, nextPos.z, circleRadius * 0.6, box)) continue;
      if (box.max.y <= 0.25 && box.max.y >= -0.25) {
        nextPos.y = Math.max(0, box.max.y);
        grounded = true;
        break;
      }
    }
    if (!grounded) {
      nextPos.y = Math.max(0, currentPos.y);
    }

    return { position: nextPos, hitWall, hitNormal, grounded };
  }

  /**
   * Checks whether a standing cylinder fits cleanly without colliding with world obstacles
   * and while standing on supported floor geometry (safe vehicle exit check).
   */
  isPositionClear(
    pos: THREE.Vector3,
    radius: number,
    height: number,
    ignoreColliderIds?: readonly string[],
  ): boolean {
    const supportSlope = this.sampleSlopeAt(pos.x, pos.z, pos.y, radius);
    let hasFloor = false;
    for (const box of this.colliders) {
      if (!box.enabled) continue;
      if (ignoreColliderIds && ignoreColliderIds.includes(box.id)) continue;

      if (
        this.overlapsCircleXZ(pos.x, pos.z, radius * 0.5, box) &&
        Math.abs(pos.y - box.max.y) <= 0.15
      ) {
        hasFloor = true;
      }

      if (!this.overlapsY(pos.y + 0.08, pos.y + height - 0.05, box)) {
        continue;
      }
      if (
        supportSlope &&
        box.max.y >= supportSlope.surfaceY &&
        box.max.y - supportSlope.surfaceY <= 0.45 &&
        (box.surfaceMeta?.floor === supportSlope.slope.surfaceMeta.toFloor ||
          box.surfaceMeta?.floor === supportSlope.slope.surfaceMeta.fromFloor ||
          box.surfaceMeta?.floor === 'transition')
      ) {
        continue;
      }
      if (this.overlapsCircleXZ(pos.x, pos.z, radius, box)) {
        return false;
      }
    }
    if (!hasFloor && supportSlope) {
      hasFloor = true;
    }
    return hasFloor;
  }

  isWalkablePosition(
    pos: THREE.Vector3,
    radius: number,
    height: number,
    floor: FloorId,
    ignoreColliderIds?: readonly string[],
  ): boolean {
    if (!this.isPositionClear(pos, radius, height, ignoreColliderIds)) return false;
    if (floor !== 2) return true;

    const slope = this.sampleSlopeAt(pos.x, pos.z, pos.y, radius);
    if (slope?.slope.surfaceMeta.floor === 'transition') return true;

    return this.colliders.some(
      (box) =>
        box.enabled &&
        !ignoreColliderIds?.includes(box.id) &&
        box.surfaceMeta?.floor === floor &&
        Math.abs(pos.y - box.max.y) <= 0.15 &&
        this.overlapsCircleXZ(pos.x, pos.z, radius * 0.6, box),
    );
  }

  isWalkableSegment(
    start: THREE.Vector3,
    end: THREE.Vector3,
    radius: number,
    height: number,
    floor: FloorId,
    ignoreColliderIds?: readonly string[],
  ): boolean {
    const distance = start.distanceTo(end);
    const samples = Math.max(1, Math.ceil(distance / 0.15));
    for (let i = 0; i <= samples; i++) {
      const pos = start.clone().lerp(end, i / samples);
      if (!this.isWalkablePosition(pos, radius, height, floor, ignoreColliderIds)) return false;
    }
    return true;
  }

  findWalkPath(
    start: THREE.Vector3,
    goal: THREE.Vector3,
    radius: number,
    height: number,
    floor: FloorId,
    ignoreColliderIds?: readonly string[],
  ): THREE.Vector3[] {
    if (Math.abs(start.y - goal.y) > 0.15) return [];
    if (!this.isWalkablePosition(start, radius, height, floor, ignoreColliderIds)) return [];
    if (!this.isWalkablePosition(goal, radius, height, floor, ignoreColliderIds)) return [];
    if (this.isWalkableSegment(start, goal, radius, height, floor, ignoreColliderIds)) {
      return [start.clone(), goal.clone()];
    }

    const cellSize = 0.4;
    const margin = 3;
    const minX = Math.floor((Math.min(start.x, goal.x) - margin) / cellSize) * cellSize;
    const minZ = Math.floor((Math.min(start.z, goal.z) - margin) / cellSize) * cellSize;
    const maxX = Math.max(start.x, goal.x) + margin;
    const maxZ = Math.max(start.z, goal.z) + margin;
    const columns = Math.ceil((maxX - minX) / cellSize) + 1;
    const rows = Math.ceil((maxZ - minZ) / cellSize) + 1;
    const key = (x: number, z: number): number => z * columns + x;
    const position = (x: number, z: number): THREE.Vector3 =>
      new THREE.Vector3(minX + x * cellSize, start.y, minZ + z * cellSize);
    const startX = Math.round((start.x - minX) / cellSize);
    const startZ = Math.round((start.z - minZ) / cellSize);
    const goalX = Math.round((goal.x - minX) / cellSize);
    const goalZ = Math.round((goal.z - minZ) / cellSize);
    const getNearbyCells = (x: number, z: number): Array<[number, number]> => {
      const cells: Array<[number, number]> = [];
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const cx = x + dx;
          const cz = z + dz;
          if (cx < 0 || cx >= columns || cz < 0 || cz >= rows) continue;
          cells.push([cx, cz]);
        }
      }
      return cells;
    };
    const cellWalkable = new Map<number, boolean>();
    const isCellWalkable = (x: number, z: number): boolean => {
      const k = key(x, z);
      let v = cellWalkable.get(k);
      if (v === undefined) {
        v = this.isWalkablePosition(position(x, z), radius, height, floor, ignoreColliderIds);
        cellWalkable.set(k, v);
      }
      return v;
    };
    const startCells = getNearbyCells(startX, startZ).filter(([x, z]) =>
      this.isWalkableSegment(start, position(x, z), radius, height, floor, ignoreColliderIds),
    );
    const goalCells = new Set(
      getNearbyCells(goalX, goalZ)
        .filter(([x, z]) =>
          this.isWalkableSegment(position(x, z), goal, radius, height, floor, ignoreColliderIds),
        )
        .map(([x, z]) => key(x, z)),
    );
    if (startCells.length === 0 || goalCells.size === 0) return [];

    const queue: number[] = [];
    const previous = new Map<number, number>();
    const visited = new Set<number>();
    const cellCoords = new Map<number, [number, number]>();
    for (const [x, z] of startCells) {
      const cellKey = key(x, z);
      if (visited.has(cellKey)) continue;
      visited.add(cellKey);
      cellCoords.set(cellKey, [x, z]);
      queue.push(cellKey);
    }

    let found: number | null = null;
    for (let head = 0; head < queue.length && head < 20000; head++) {
      const currentKey = queue[head];
      if (goalCells.has(currentKey)) {
        found = currentKey;
        break;
      }
      const [x, z] = cellCoords.get(currentKey)!;
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const nextX = x + dx;
        const nextZ = z + dz;
        if (nextX < 0 || nextX >= columns || nextZ < 0 || nextZ >= rows) continue;
        const nextKey = key(nextX, nextZ);
        if (visited.has(nextKey)) continue;
        if (!isCellWalkable(nextX, nextZ)) continue;
        const midPos = position((x + nextX) / 2, (z + nextZ) / 2);
        if (!this.isWalkablePosition(midPos, radius, height, floor, ignoreColliderIds)) {
          continue;
        }
        visited.add(nextKey);
        previous.set(nextKey, currentKey);
        cellCoords.set(nextKey, [nextX, nextZ]);
        queue.push(nextKey);
      }
    }
    if (found === null) return [];

    const reversed: THREE.Vector3[] = [];
    for (let current: number | undefined = found; current !== undefined; current = previous.get(current)) {
      const [x, z] = cellCoords.get(current)!;
      reversed.push(position(x, z));
      if (!previous.has(current)) break;
    }
    reversed.reverse();
    const raw = [start.clone(), ...reversed, goal.clone()];
    // String-pulling: greedily shortcut to the furthest visible point
    // so NPCs walk smooth diagonals instead of 0.4m grid staircases.
    const smoothed: THREE.Vector3[] = [raw[0]];
    let anchorIdx = 0;
    while (anchorIdx < raw.length - 1) {
      let nextIdx = anchorIdx + 1;
      for (let j = raw.length - 1; j > anchorIdx + 1; j--) {
        if (
          this.isWalkableSegment(raw[anchorIdx], raw[j], radius, height, floor, ignoreColliderIds)
        ) {
          nextIdx = j;
          break;
        }
      }
      smoothed.push(raw[nextIdx]);
      anchorIdx = nextIdx;
    }
    return smoothed;
  }

  /**
   * Raycasts from camera pivot toward ideal camera position using slab intersection.
   * Clamps camera in front of obstacles (including oriented doors) so it never clips.
   */
  raycastCamera(
    origin: THREE.Vector3,
    target: THREE.Vector3,
    padding: number,
    minDistance = 0.6,
  ): THREE.Vector3 {
    const dir = target.clone().sub(origin);
    const totalDist = dir.length();
    if (totalDist < 1e-5) return target.clone();
    dir.divideScalar(totalDist);

    let closestHit = totalDist;

    for (const box of this.colliders) {
      if (!box.enabled || !box.blocksCamera) continue;

      let hitDist: number | null;
      if (box.center && box.halfExtents && box.rotationY !== undefined) {
        hitDist = this.intersectRayOBB(
          origin,
          dir,
          totalDist,
          box.center,
          box.halfExtents,
          box.rotationY,
        );
      } else {
        hitDist = this.intersectRayAABB(origin, dir, totalDist, box.min, box.max);
      }

      if (hitDist !== null && hitDist < closestHit) {
        closestHit = hitDist;
      }
    }

    if (closestHit < totalDist) {
      const clampedDist = Math.max(minDistance, closestHit - padding);
      return origin.clone().addScaledVector(dir, clampedDist);
    }

    return target.clone();
  }

  /**
   * Returns true if the line segment from origin to target is unobstructed by enabled colliders.
   */
  hasLineOfSight(
    origin: THREE.Vector3,
    target: THREE.Vector3,
    ignoreColliderIds?: readonly string[],
  ): boolean {
    const dir = target.clone().sub(origin);
    const totalDist = dir.length();
    if (totalDist < 1e-4) return true;
    dir.divideScalar(totalDist);

    const maxCheckDist = Math.max(0.01, totalDist - 0.15);

    for (const box of this.colliders) {
      if (!box.enabled) continue;
      if (ignoreColliderIds && ignoreColliderIds.includes(box.id)) continue;

      let hitDist: number | null;
      if (box.center && box.halfExtents && box.rotationY !== undefined) {
        hitDist = this.intersectRayOBB(
          origin,
          dir,
          maxCheckDist,
          box.center,
          box.halfExtents,
          box.rotationY,
        );
      } else {
        hitDist = this.intersectRayAABB(origin, dir, maxCheckDist, box.min, box.max);
      }

      if (hitDist !== null && hitDist < maxCheckDist) {
        return false;
      }
    }

    return true;
  }

  /**
   * Raycasts against enabled world colliders and returns the closest hit point/distance,
   * or null if unobstructed up to maxDistance.
   */
  raycastWorld(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    maxDistance: number,
    ignoreColliderIds?: readonly string[],
    ignorePrefixes?: readonly string[],
  ): { distance: number; point: THREE.Vector3; colliderId: string } | null {
    const dir = direction.clone();
    if (dir.lengthSq() < 1e-8) return null;
    dir.normalize();

    let closestDist = maxDistance;
    let hitId: string | null = null;

    for (const box of this.colliders) {
      if (!box.enabled) continue;
      if (ignoreColliderIds && ignoreColliderIds.includes(box.id)) continue;
      if (ignorePrefixes && ignorePrefixes.some((p) => box.id.startsWith(p))) continue;

      let hitDist: number | null;
      if (box.center && box.halfExtents && box.rotationY !== undefined) {
        hitDist = this.intersectRayOBB(
          origin,
          dir,
          closestDist,
          box.center,
          box.halfExtents,
          box.rotationY,
        );
      } else {
        hitDist = this.intersectRayAABB(origin, dir, closestDist, box.min, box.max);
      }

      if (hitDist !== null && hitDist < closestDist) {
        closestDist = hitDist;
        hitId = box.id;
      }
    }

    if (!hitId) return null;
    return {
      distance: closestDist,
      point: origin.clone().addScaledVector(dir, closestDist),
      colliderId: hitId,
    };
  }

  isCircleOverlappingAABB(
    cx: number,
    cz: number,
    radius: number,
    min: THREE.Vector3,
    max: THREE.Vector3,
  ): boolean {
    const closestX = Math.max(min.x, Math.min(cx, max.x));
    const closestZ = Math.max(min.z, Math.min(cz, max.z));
    const dx = cx - closestX;
    const dz = cz - closestZ;
    return dx * dx + dz * dz < radius * radius;
  }

  isCircleOverlappingOBB(
    cx: number,
    cz: number,
    radius: number,
    center: THREE.Vector3,
    half: THREE.Vector3,
    rotationY: number,
  ): boolean {
    const relX = cx - center.x;
    const relZ = cz - center.z;
    const cos = Math.cos(rotationY);
    const sin = Math.sin(rotationY);
    const localX = relX * cos - relZ * sin;
    const localZ = relX * sin + relZ * cos;

    const closestX = Math.max(-half.x, Math.min(localX, half.x));
    const closestZ = Math.max(-half.z, Math.min(localZ, half.z));
    const dx = localX - closestX;
    const dz = localZ - closestZ;
    return dx * dx + dz * dz < radius * radius;
  }

  private resolveCircleAABB(pos: THREE.Vector3, radius: number, box: ColliderBox): boolean {
    const closestX = Math.max(box.min.x, Math.min(pos.x, box.max.x));
    const closestZ = Math.max(box.min.z, Math.min(pos.z, box.max.z));
    const dx = pos.x - closestX;
    const dz = pos.z - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq >= radius * radius) {
      return false;
    }

    if (distSq > 1e-10) {
      const dist = Math.sqrt(distSq);
      const overlap = radius - dist;
      pos.x += (dx / dist) * overlap;
      pos.z += (dz / dist) * overlap;
    } else {
      const penLeft = pos.x - box.min.x;
      const penRight = box.max.x - pos.x;
      const penBack = pos.z - box.min.z;
      const penFront = box.max.z - pos.z;
      const minPen = Math.min(penLeft, penRight, penBack, penFront);

      if (minPen === penLeft) {
        pos.x = box.min.x - radius;
      } else if (minPen === penRight) {
        pos.x = box.max.x + radius;
      } else if (minPen === penBack) {
        pos.z = box.min.z - radius;
      } else {
        pos.z = box.max.z + radius;
      }
    }
    return true;
  }

  private resolveCircleOBB(
    pos: THREE.Vector3,
    radius: number,
    center: THREE.Vector3,
    half: THREE.Vector3,
    rotationY: number,
  ): boolean {
    const relX = pos.x - center.x;
    const relZ = pos.z - center.z;
    const cos = Math.cos(rotationY);
    const sin = Math.sin(rotationY);

    // World -> local space (Three.js rotation.y: x' = x*cos - z*sin, z' = x*sin + z*cos)
    const localX = relX * cos - relZ * sin;
    const localZ = relX * sin + relZ * cos;

    const closestX = Math.max(-half.x, Math.min(localX, half.x));
    const closestZ = Math.max(-half.z, Math.min(localZ, half.z));
    const dx = localX - closestX;
    const dz = localZ - closestZ;
    const distSq = dx * dx + dz * dz;

    if (distSq >= radius * radius) {
      return false;
    }

    let pushLocalX = 0;
    let pushLocalZ = 0;

    if (distSq > 1e-10) {
      const dist = Math.sqrt(distSq);
      const overlap = radius - dist;
      pushLocalX = (dx / dist) * overlap;
      pushLocalZ = (dz / dist) * overlap;
    } else {
      const penLeft = localX + half.x;
      const penRight = half.x - localX;
      const penBack = localZ + half.z;
      const penFront = half.z - localZ;
      const minPen = Math.min(penLeft, penRight, penBack, penFront);

      if (minPen === penLeft) {
        pushLocalX = -half.x - radius - localX;
      } else if (minPen === penRight) {
        pushLocalX = half.x + radius - localX;
      } else if (minPen === penBack) {
        pushLocalZ = -half.z - radius - localZ;
      } else {
        pushLocalZ = half.z + radius - localZ;
      }
    }

    // Rotate push delta back to world space (transpose rotation)
    pos.x += pushLocalX * cos + pushLocalZ * sin;
    pos.z += -pushLocalX * sin + pushLocalZ * cos;
    return true;
  }

  private syncOrientedBounds(box: ColliderBox): void {
    if (!box.center || !box.halfExtents || box.rotationY === undefined) return;
    const c = Math.abs(Math.cos(box.rotationY));
    const s = Math.abs(Math.sin(box.rotationY));
    const extentX = box.halfExtents.x * c + box.halfExtents.z * s;
    const extentZ = box.halfExtents.x * s + box.halfExtents.z * c;
    box.min.set(
      box.center.x - extentX,
      box.center.y - box.halfExtents.y,
      box.center.z - extentZ,
    );
    box.max.set(
      box.center.x + extentX,
      box.center.y + box.halfExtents.y,
      box.center.z + extentZ,
    );
  }

  private overlapsY(minY: number, maxY: number, box: ColliderBox): boolean {
    return maxY > box.min.y && minY < box.max.y;
  }

  private overlapsCircleXZ(cx: number, cz: number, radius: number, box: ColliderBox): boolean {
    if (box.center && box.halfExtents && box.rotationY !== undefined) {
      const relX = cx - box.center.x;
      const relZ = cz - box.center.z;
      const cos = Math.cos(box.rotationY);
      const sin = Math.sin(box.rotationY);
      const localX = relX * cos - relZ * sin;
      const localZ = relX * sin + relZ * cos;
      const closestX = Math.max(-box.halfExtents.x, Math.min(localX, box.halfExtents.x));
      const closestZ = Math.max(-box.halfExtents.z, Math.min(localZ, box.halfExtents.z));
      const dx = localX - closestX;
      const dz = localZ - closestZ;
      return dx * dx + dz * dz < radius * radius;
    }

    const closestX = Math.max(box.min.x, Math.min(cx, box.max.x));
    const closestZ = Math.max(box.min.z, Math.min(cz, box.max.z));
    const dx = cx - closestX;
    const dz = cz - closestZ;
    return dx * dx + dz * dz < radius * radius;
  }

  private intersectRayOBB(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    center: THREE.Vector3,
    half: THREE.Vector3,
    rotationY: number,
  ): number | null {
    const cos = Math.cos(rotationY);
    const sin = Math.sin(rotationY);

    const ox = origin.x - center.x;
    const oz = origin.z - center.z;
    const localOrigin = new THREE.Vector3(
      ox * cos - oz * sin,
      origin.y - center.y,
      ox * sin + oz * cos,
    );
    const localDir = new THREE.Vector3(
      dir.x * cos - dir.z * sin,
      dir.y,
      dir.x * sin + dir.z * cos,
    );

    const min = new THREE.Vector3(-half.x, -half.y, -half.z);
    const max = new THREE.Vector3(half.x, half.y, half.z);
    return this.intersectRayAABB(localOrigin, localDir, maxDist, min, max);
  }

  private intersectRayAABB(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    min: THREE.Vector3,
    max: THREE.Vector3,
  ): number | null {
    let tmin = 0;
    let tmax = maxDist;

    const axes: Array<['x' | 'y' | 'z']> = [['x'], ['y'], ['z']];
    for (const [axis] of axes) {
      const d = dir[axis];
      const o = origin[axis];
      const bmin = min[axis];
      const bmax = max[axis];

      if (Math.abs(d) < 1e-8) {
        if (o < bmin || o > bmax) return null;
      } else {
        let t1 = (bmin - o) / d;
        let t2 = (bmax - o) / d;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) return null;
      }
    }

    return tmin > 0 ? tmin : null;
  }
}
