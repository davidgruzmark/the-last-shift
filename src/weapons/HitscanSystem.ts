import * as THREE from 'three';
import type { NPCInteraction } from '../npcs/NPCInteraction';
import type { DynamicPropSystem } from '../vehicles/DynamicPropSystem';
import type { CollisionManager } from '../world/CollisionManager';

export interface ShootableTarget {
  id: string;
  getWorldCenter(): THREE.Vector3;
  radius: number;
  height: number;
  isShootable(): boolean;
  onShotHit(hitPoint: THREE.Vector3, rayDir: THREE.Vector3): { notice?: string } | void;
}

export interface HitscanShotResult {
  hitType: 'target' | 'npc' | 'prop' | 'world' | 'sky';
  hitPoint: THREE.Vector3;
  distance: number;
  targetId?: string;
  notice?: string;
  npc?: NPCInteraction;
  npcBark?: string;
}

interface TransientTracer {
  line: THREE.Line;
  mat: THREE.LineBasicMaterial;
  ttl: number;
  maxTtl: number;
}

interface TransientSpark {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  ttl: number;
  maxTtl: number;
}

function intersectRaySphereOrCylinder(
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  center: THREE.Vector3,
  radius: number,
  height: number,
  maxDist: number,
  minDist = 0.05,
): number | null {
  // Approximate standing humanoid / prop volume via 2 stacked spheres for fast, accurate arcade hits
  const testSphere = (cy: number, r: number): number | null => {
    const ocX = origin.x - center.x;
    const ocY = origin.y - cy;
    const ocZ = origin.z - center.z;
    const b = ocX * dir.x + ocY * dir.y + ocZ * dir.z;
    const c = ocX * ocX + ocY * ocY + ocZ * ocZ - r * r;
    const disc = b * b - c;
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    if (t >= minDist && t <= maxDist) return t;
    return null;
  };

  if (height <= 0.8) {
    return testSphere(center.y + height * 0.5, radius);
  }
  const lower = testSphere(center.y + 0.52, radius);
  const upper = testSphere(center.y + Math.min(height - 0.35, 1.32), radius * 0.92);
  if (lower !== null && upper !== null) return Math.min(lower, upper);
  return lower ?? upper;
}

/**
 * Arcade hitscan resolver that stops shots cleanly against solid walls/shelves,
 * reacts on friendly NPCs (startled flinch) and dynamic props, and renders fading tracer/impact FX.
 */
export class HitscanSystem {
  readonly fxGroup = new THREE.Group();
  private readonly collision: CollisionManager;
  private readonly tracers: TransientTracer[] = [];
  private readonly sparks: TransientSpark[] = [];

  constructor(collision: CollisionManager) {
    this.fxGroup.name = 'WeaponHitscanFX';
    this.collision = collision;
  }

  fireShot(
    rayOrigin: THREE.Vector3,
    rayDirection: THREE.Vector3,
    muzzleWorldPos: THREE.Vector3,
    npcs: readonly NPCInteraction[],
    dynamicProps?: DynamicPropSystem,
    shootableTargets: readonly ShootableTarget[] = [],
    maxDistance = 55,
    minDistance = 0.05,
  ): HitscanShotResult {
    const dir = rayDirection.clone().normalize();
    const safeMinDist = Math.max(0.05, Math.min(minDistance, maxDistance - 0.1));

    // 1. Solid world geometry check (ignore NPC & mission cart/forklift colliders tested explicitly below)
    const wallRayStart =
      safeMinDist > 0.05 ? rayOrigin.clone().addScaledVector(dir, safeMinDist) : rayOrigin;
    const wallRayLen = Math.max(0.1, maxDistance - (safeMinDist > 0.05 ? safeMinDist : 0));
    const rawWallHit = this.collision.raycastWorld(
      wallRayStart,
      dir,
      wallRayLen,
      ['kfir', 'm1-cart-col', 'm2-cart-col', 'm4-forklift-col'],
      ['npc-col-'],
    );
    const wallHit = rawWallHit
      ? {
          point: rawWallHit.point,
          distance: rawWallHit.distance + (safeMinDist > 0.05 ? safeMinDist : 0),
        }
      : null;
    const maxAllowedDist = wallHit ? wallHit.distance : maxDistance;

    // 2. Check active mission shootable targets (e.g., M02 cart brake latch, M04 emergency cut-off, M05 suspect warning)
    let bestTarget: ShootableTarget | undefined;
    let bestTargetDist = maxAllowedDist;
    for (const target of shootableTargets) {
      if (!target.isShootable()) continue;
      const center = target.getWorldCenter();
      const basePos = new THREE.Vector3(center.x, center.y - target.height * 0.5, center.z);
      const t = intersectRaySphereOrCylinder(
        rayOrigin,
        dir,
        basePos,
        target.radius,
        target.height,
        bestTargetDist,
        safeMinDist,
      );
      if (t !== null && t < bestTargetDist) {
        bestTargetDist = t;
        bestTarget = target;
      }
    }

    if (bestTarget) {
      const hitPoint = rayOrigin.clone().addScaledVector(dir, bestTargetDist);
      const outcome = bestTarget.onShotHit(hitPoint, dir);
      this.spawnSpark(hitPoint, 0xffda1a);
      this.spawnTracer(muzzleWorldPos, hitPoint);
      return {
        hitType: 'target',
        targetId: bestTarget.id,
        notice: outcome?.notice,
        hitPoint,
        distance: bestTargetDist,
      };
    }

    // 3. Check friendly NPCs strictly in front of walls
    let bestNpc: NPCInteraction | undefined;
    let bestNpcDist = maxAllowedDist;
    const npcPos = new THREE.Vector3();

    for (const npc of npcs) {
      npcPos.copy(npc.getWorldPosition());
      const t = intersectRaySphereOrCylinder(
        rayOrigin,
        dir,
        npcPos,
        0.44,
        1.75,
        bestNpcDist,
        safeMinDist,
      );
      if (t !== null && t < bestNpcDist) {
        bestNpcDist = t;
        bestNpc = npc;
      }
    }

    // 3. Check lightweight dynamic props strictly in front of wall & closer than NPC hit
    let bestPropId: string | undefined;
    let bestPropDist = bestNpc ? bestNpcDist : maxAllowedDist;
    if (dynamicProps) {
      for (const prop of dynamicProps.getProps()) {
        const t = intersectRaySphereOrCylinder(
          rayOrigin,
          dir,
          prop.position,
          Math.max(0.32, prop.radius * 1.1),
          Math.max(0.45, prop.height),
          bestPropDist,
          safeMinDist,
        );
        if (t !== null && t < bestPropDist) {
          bestPropDist = t;
          bestPropId = prop.id;
        }
      }
    }

    let result: HitscanShotResult;

    if (bestPropId && dynamicProps) {
      const prop = dynamicProps.getProp(bestPropId);
      const hitPoint = rayOrigin.clone().addScaledVector(dir, bestPropDist);
      if (prop) {
        const impulse = Math.min(9.5, 4.2 / prop.mass);
        prop.velocity.x += dir.x * impulse;
        prop.velocity.z += dir.z * impulse;
        prop.tiltVelX += dir.z * 5.0;
        prop.tiltVelZ += -dir.x * 5.0;
        prop.hitCount += 1;
      }
      this.spawnSpark(hitPoint, 0xfbbf24);
      result = { hitType: 'prop', hitPoint, distance: bestPropDist };
    } else if (bestNpc) {
      const hitPoint = rayOrigin.clone().addScaledVector(dir, bestNpcDist);
      const npcBark = bestNpc.triggerStartledReaction();
      this.spawnSpark(hitPoint, 0xfef08a);
      result = {
        hitType: 'npc',
        hitPoint,
        distance: bestNpcDist,
        npc: bestNpc,
        npcBark,
      };
    } else if (wallHit) {
      this.spawnSpark(wallHit.point, 0xf97316);
      result = {
        hitType: 'world',
        hitPoint: wallHit.point,
        distance: wallHit.distance,
      };
    } else {
      const skyPoint = rayOrigin.clone().addScaledVector(dir, maxDistance);
      result = {
        hitType: 'sky',
        hitPoint: skyPoint,
        distance: maxDistance,
      };
    }

    this.spawnTracer(muzzleWorldPos, result.hitPoint);
    return result;
  }

  update(dt: number): void {
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.ttl -= dt;
      if (t.ttl <= 0) {
        this.fxGroup.remove(t.line);
        t.line.geometry.dispose();
        t.mat.dispose();
        this.tracers.splice(i, 1);
      } else {
        t.mat.opacity = Math.max(0, t.ttl / t.maxTtl);
      }
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.ttl -= dt;
      if (s.ttl <= 0) {
        this.fxGroup.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mat.dispose();
        this.sparks.splice(i, 1);
      } else {
        const ratio = s.ttl / s.maxTtl;
        s.mat.opacity = ratio;
        s.mesh.scale.setScalar(0.6 + (1 - ratio) * 0.9);
      }
    }
  }

  private spawnTracer(start: THREE.Vector3, end: THREE.Vector3): void {
    const geo = new THREE.BufferGeometry().setFromPoints([start, end]);
    const mat = new THREE.LineBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
    });
    const line = new THREE.Line(geo, mat);
    this.fxGroup.add(line);
    this.tracers.push({ line, mat, ttl: 0.065, maxTtl: 0.065 });
  }

  private spawnSpark(point: THREE.Vector3, color: number): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
    });
    const mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.085, 0), mat);
    mesh.position.copy(point);
    this.fxGroup.add(mesh);
    this.sparks.push({ mesh, mat, ttl: 0.18, maxTtl: 0.18 });
  }
}
