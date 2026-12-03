import * as THREE from 'three';
import { createNpcModel, type NpcModelResult, type NpcVisualConfig } from '../assets/characters/NpcModel';
import { createShoppingCart } from '../assets/environments/IkeaFurnitureAssets';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import type { NPCInteraction } from './NPCInteraction';

export interface CustomerRouteDef {
  readonly id: string;
  readonly floor: FloorId;
  readonly floorY: number;
  readonly speed: number;
  readonly pauseDuration: number;
  readonly hasCart: boolean;
  readonly startWaypointIndex: number;
  readonly visual: NpcVisualConfig;
  readonly waypoints: readonly [number, number][];
}

export interface CustomerStateSnapshot {
  id: string;
  floor: FloorId;
  hasCart: boolean;
  position: THREE.Vector3;
  cartPosition: THREE.Vector3 | null;
  browsing: boolean;
  waypointIndex: number;
}

interface CustomerActor {
  def: CustomerRouteDef;
  rig: NpcModelResult;
  cartGroup: THREE.Group | null;
  position: THREE.Vector3;
  cartPosition: THREE.Vector3;
  facingYaw: number;
  waypointIndex: number;
  pauseTimer: number;
  walkCycle: number;
  distUpdateAccum: number;
}

const CUSTOMER_RADIUS = 0.34;
const CART_LEAD_DIST = 0.86;
const DISTANT_UPDATE_STEP = 0.12;

export const CUSTOMER_DEFS: readonly CustomerRouteDef[] = [
  {
    id: 'cust-f1-west-cart',
    floor: 1,
    floorY: 0,
    speed: 1.42,
    pauseDuration: 2.4,
    hasCart: true,
    startWaypointIndex: 0,
    visual: {
      variant: 'default',
      casual: true,
      skinColor: 0xe6be9c,
      hairColor: 0x2d241e,
      shirtColor: 0x0d9488,
      pantsColor: 0x1e293b,
    },
    waypoints: [
      [17.6, -10.5],
      [17.6, 2.5],
      [17.6, 15.8],
      [24.2, 16.4],
      [19.2, 20.4],
    ],
  },
  {
    id: 'cust-f1-east-browse',
    floor: 1,
    floorY: 0,
    speed: 1.28,
    pauseDuration: 3.1,
    hasCart: false,
    startWaypointIndex: 1,
    visual: {
      variant: 'female',
      casual: true,
      hairStyle: 'ponytail',
      skinColor: 0xedc6a4,
      hairColor: 0x5c3824,
      shirtColor: 0xe11d48,
      pantsColor: 0x334155,
    },
    waypoints: [
      [32.4, -7.2],
      [32.4, 5.2],
      [32.4, 13.1],
      [17.8, 13.1],
      [17.8, 4.2],
    ],
  },
  {
    id: 'cust-f1-checkout-cart',
    floor: 1,
    floorY: 0,
    speed: 1.5,
    pauseDuration: 1.9,
    hasCart: true,
    startWaypointIndex: 2,
    visual: {
      variant: 'default',
      casual: true,
      skinColor: 0xd9aa82,
      hairColor: 0x18181b,
      shirtColor: 0x2563eb,
      pantsColor: 0x27272a,
    },
    waypoints: [
      [24.6, 21.0],
      [18.2, 21.0],
      [18.2, 15.0],
      [31.2, 15.0],
      [25.6, 16.8],
    ],
  },
  {
    id: 'cust-f1-north-cart',
    floor: 1,
    floorY: 0,
    speed: 1.34,
    pauseDuration: 2.8,
    hasCart: true,
    startWaypointIndex: 3,
    visual: {
      variant: 'female',
      casual: true,
      hairStyle: 'short',
      skinColor: 0xf0c9ab,
      hairColor: 0xb48246,
      shirtColor: 0xd97706,
      pantsColor: 0x1e293b,
    },
    waypoints: [
      [16.8, -12.6],
      [29.4, -12.6],
      [32.6, -6.0],
      [32.6, 13.1],
      [17.8, 13.1],
    ],
  },
  {
    id: 'cust-f2-showroom-cart',
    floor: 2,
    floorY: 5.8,
    speed: 1.38,
    pauseDuration: 2.6,
    hasCart: true,
    startWaypointIndex: 0,
    visual: {
      variant: 'female',
      casual: true,
      hairStyle: 'ponytail',
      skinColor: 0xe3b896,
      hairColor: 0x3b2618,
      shirtColor: 0x15803d,
      pantsColor: 0x334155,
    },
    waypoints: [
      [17.6, -1.2],
      [17.6, 15.4],
      [32.8, 15.4],
      [32.8, 1.0],
    ],
  },
  {
    id: 'cust-f2-office-bed-browse',
    floor: 2,
    floorY: 5.8,
    speed: 1.24,
    pauseDuration: 3.4,
    hasCart: false,
    startWaypointIndex: 2,
    visual: {
      variant: 'default',
      casual: true,
      skinColor: 0xdcb28f,
      hairColor: 0x222024,
      beardColor: 0x282428,
      shirtColor: 0x7c2d12,
      pantsColor: 0x1f2937,
    },
    waypoints: [
      [17.4, -12.0],
      [17.4, -2.5],
      [17.4, 8.2],
      [17.4, 21.0],
      [25.2, 21.0],
    ],
  },
  {
    id: 'cust-f2-mezz-cart',
    floor: 2,
    floorY: 5.8,
    speed: 1.46,
    pauseDuration: 2.2,
    hasCart: true,
    startWaypointIndex: 1,
    visual: {
      variant: 'female',
      casual: true,
      hairStyle: 'short',
      skinColor: 0xe8c3a5,
      hairColor: 0x6b3e26,
      shirtColor: 0x7c3aed,
      pantsColor: 0x1e293b,
    },
    waypoints: [
      [32.8, 17.4],
      [20.4, 17.4],
      [17.6, 9.6],
      [17.6, 0.2],
      [32.8, 0.2],
    ],
  },
  {
    id: 'cust-f2-rest-browse',
    floor: 2,
    floorY: 5.8,
    speed: 1.3,
    pauseDuration: 3.6,
    hasCart: false,
    startWaypointIndex: 2,
    visual: {
      variant: 'default',
      casual: true,
      skinColor: 0xe2b793,
      hairColor: 0x8b673c,
      shirtColor: 0x475569,
      pantsColor: 0x27272a,
    },
    waypoints: [
      [37.2, -9.8],
      [37.2, -1.6],
      [33.0, -0.5],
      [24.6, -1.6],
      [33.2, -8.4],
    ],
  },
] as const;

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

/**
 * Manages civilian IKEA customers and pushed shopping carts across Floor 1 and Floor 2,
 * with non-synchronized routes, display browsing pauses, obstacle/peer avoidance, and LOD throttling.
 */
export class CustomerAISystem {
  readonly group = new THREE.Group();
  private readonly actors: CustomerActor[] = [];
  private readonly collision: CollisionManager;

  constructor(palette: MaterialPalette, collision: CollisionManager) {
    this.group.name = 'CivilianCustomersGroup';
    this.collision = collision;

    for (const def of CUSTOMER_DEFS) {
      const rig = createNpcModel(palette, def.visual);
      rig.root.name = `Customer_${def.id}`;

      const startIdx = def.startWaypointIndex % def.waypoints.length;
      const nextIdx = (startIdx + 1) % def.waypoints.length;
      const [sx, sz] = def.waypoints[startIdx];
      const [nx, nz] = def.waypoints[nextIdx];
      const facingYaw = Math.atan2(nx - sx, nz - sz);

      const position = new THREE.Vector3(sx, def.floorY, sz);
      rig.root.position.copy(position);
      rig.root.rotation.y = facingYaw;
      this.group.add(rig.root);

      let cartGroup: THREE.Group | null = null;
      const cartPosition = new THREE.Vector3(
        sx + Math.sin(facingYaw) * CART_LEAD_DIST,
        def.floorY,
        sz + Math.cos(facingYaw) * CART_LEAD_DIST,
      );
      if (def.hasCart) {
        cartGroup = createShoppingCart(palette).group;
        cartGroup.name = `CustomerCart_${def.id}`;
        cartGroup.scale.setScalar(0.94);
        cartGroup.position.copy(cartPosition);
        cartGroup.rotation.y = facingYaw;
        this.group.add(cartGroup);
      }

      this.actors.push({
        def,
        rig,
        cartGroup,
        position,
        cartPosition,
        facingYaw,
        waypointIndex: nextIdx,
        pauseTimer: (startIdx * 0.45) % 1.4,
        walkCycle: startIdx * 1.3,
        distUpdateAccum: 0,
      });
    }
  }

  getCustomerCount(): number {
    return this.actors.length;
  }

  getCartCount(): number {
    return this.actors.filter((a) => a.cartGroup !== null).length;
  }

  getCustomerStates(): CustomerStateSnapshot[] {
    return this.actors.map((a) => ({
      id: a.def.id,
      floor: a.def.floor,
      hasCart: a.cartGroup !== null,
      position: a.position.clone(),
      cartPosition: a.cartGroup ? a.cartPosition.clone() : null,
      browsing: a.pauseTimer > 0,
      waypointIndex: a.waypointIndex,
    }));
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
  ): void {
    const safeDt = Math.min(Math.max(0, dt), 0.1);
    if (safeDt <= 0) return;

    for (const actor of this.actors) {
      const distSq =
        (actor.position.x - playerPos.x) ** 2 + (actor.position.z - playerPos.z) ** 2;
      const isFarOrOtherFloor = actor.def.floor !== playerFloor || distSq > 36 * 36;
      if (isFarOrOtherFloor) {
        actor.distUpdateAccum += safeDt;
        if (actor.distUpdateAccum < DISTANT_UPDATE_STEP) continue;
        const stepDt = actor.distUpdateAccum;
        actor.distUpdateAccum = 0;
        this.stepActor(actor, stepDt, playerPos, playerFloor, employeeNpcs);
      } else {
        this.stepActor(actor, safeDt, playerPos, playerFloor, employeeNpcs);
      }
    }
  }

  private stepActor(
    actor: CustomerActor,
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
  ): void {
    const [tx, tz] = actor.def.waypoints[actor.waypointIndex];
    const toTargetX = tx - actor.position.x;
    const toTargetZ = tz - actor.position.z;
    const distToTarget = Math.hypot(toTargetX, toTargetZ);

    if (actor.pauseTimer > 0) {
      actor.pauseTimer = Math.max(0, actor.pauseTimer - dt);
      this.animateCustomer(actor, dt, false);
      return;
    }

    if (distToTarget < 0.42) {
      actor.waypointIndex = (actor.waypointIndex + 1) % actor.def.waypoints.length;
      // Pause periodically at alternating waypoints to mimic browsing displays
      if (actor.waypointIndex % 2 === 1) {
        actor.pauseTimer = actor.def.pauseDuration;
      }
      this.animateCustomer(actor, dt, false);
      return;
    }

    const dirX = toTargetX / distToTarget;
    const dirZ = toTargetZ / distToTarget;
    let steerX = dirX;
    let steerZ = dirZ;
    let speedFactor = 1.0;

    // 1. Avoid / yield to Kfir when sharing floor & corridor
    if (playerFloor === actor.def.floor) {
      const kDx = actor.position.x - playerPos.x;
      const kDz = actor.position.z - playerPos.z;
      const kDist = Math.hypot(kDx, kDz);
      if (kDist > 1e-4 && kDist < 2.2) {
        const aheadDot = ((-kDx * dirX - kDz * dirZ) / kDist);
        if (kDist < 1.25 && aheadDot > 0.25) {
          speedFactor = 0.25;
        }
        const push = ((2.2 - kDist) / 2.2) * 1.45;
        steerX += (kDx / kDist) * push;
        steerZ += (kDz / kDist) * push;
      }
      // Also keep pushed cart clear of Kfir
      if (actor.cartGroup) {
        const cDx = actor.cartPosition.x - playerPos.x;
        const cDz = actor.cartPosition.z - playerPos.z;
        const cDist = Math.hypot(cDx, cDz);
        if (cDist > 1e-4 && cDist < 1.35) {
          speedFactor = Math.min(speedFactor, 0.15);
          steerX += (cDx / cDist) * 1.2;
          steerZ += (cDz / cDist) * 1.2;
        }
      }
    }

    // 2. Mutual separation against other customers & their carts + stationary employees
    for (const other of this.actors) {
      if (other === actor || other.def.floor !== actor.def.floor) continue;
      const refPoint = other.cartGroup ? other.cartPosition : other.position;
      const pDx = actor.position.x - other.position.x;
      const pDz = actor.position.z - other.position.z;
      const pDist = Math.hypot(pDx, pDz);
      const minGap = actor.def.hasCart || other.def.hasCart ? 2.15 : 1.5;
      if (pDist > 1e-4 && pDist < minGap) {
        const weight = ((minGap - pDist) / minGap) * 1.35;
        steerX += (pDx / pDist) * weight;
        steerZ += (pDz / pDist) * weight;
        if (pDist < minGap * 0.65 && other.def.id < actor.def.id) {
          speedFactor = Math.min(speedFactor, 0.35);
        }
      }
      if (other.cartGroup) {
        const pcDx = actor.position.x - refPoint.x;
        const pcDz = actor.position.z - refPoint.z;
        const pcDist = Math.hypot(pcDx, pcDz);
        if (pcDist > 1e-4 && pcDist < 1.7) {
          steerX += (pcDx / pcDist) * 1.1;
          steerZ += (pcDz / pcDist) * 1.1;
        }
      }
    }

    for (const emp of employeeNpcs) {
      if (emp.floor !== actor.def.floor) continue;
      const empPos = emp.getWorldPosition();
      const eDx = actor.position.x - empPos.x;
      const eDz = actor.position.z - empPos.z;
      const eDist = Math.hypot(eDx, eDz);
      if (eDist > 1e-4 && eDist < 1.55) {
        const push = ((1.55 - eDist) / 1.55) * 1.15;
        steerX += (eDx / eDist) * push;
        steerZ += (eDz / eDist) * push;
      }
    }

    const steerLen = Math.hypot(steerX, steerZ);
    if (steerLen > 1e-4) {
      steerX /= steerLen;
      steerZ /= steerLen;
    } else {
      steerX = dirX;
      steerZ = dirZ;
    }

    const stepDist = actor.def.speed * speedFactor * dt;
    const probePos = actor.position.clone();
    const desiredDelta = new THREE.Vector3(steerX * stepDist, 0, steerZ * stepDist);
    const resolved = this.collision.resolvePlayerMovement(probePos, desiredDelta, CUSTOMER_RADIUS, 1.75);
    actor.position.x = resolved.position.x;
    actor.position.z = resolved.position.z;
    actor.position.y = actor.def.floorY;

    const actualMoveX = actor.position.x - probePos.x;
    const actualMoveZ = actor.position.z - probePos.z;
    const actualSpeed = Math.hypot(actualMoveX, actualMoveZ) / Math.max(dt, 1e-4);

    const desiredYaw = Math.atan2(steerX, steerZ);
    actor.facingYaw = lerpAngle(actor.facingYaw, desiredYaw, Math.min(1, 7.5 * dt));

    actor.rig.root.position.copy(actor.position);
    actor.rig.root.rotation.y = actor.facingYaw;

    if (actor.cartGroup) {
      const targetCartX = actor.position.x + Math.sin(actor.facingYaw) * CART_LEAD_DIST;
      const targetCartZ = actor.position.z + Math.cos(actor.facingYaw) * CART_LEAD_DIST;
      const cartDelta = new THREE.Vector3(
        targetCartX - actor.cartPosition.x,
        0,
        targetCartZ - actor.cartPosition.z,
      );
      const cartResolved = this.collision.resolvePlayerMovement(
        actor.cartPosition,
        cartDelta,
        0.38,
        1.0,
      );
      actor.cartPosition.set(cartResolved.position.x, actor.def.floorY, cartResolved.position.z);
      actor.cartGroup.position.copy(actor.cartPosition);
      actor.cartGroup.rotation.y = lerpAngle(
        actor.cartGroup.rotation.y,
        actor.facingYaw,
        Math.min(1, 9.0 * dt),
      );
    }

    this.animateCustomer(actor, dt, actualSpeed > 0.25);
  }

  private animateCustomer(actor: CustomerActor, dt: number, moving: boolean): void {
    if (moving) {
      actor.walkCycle += dt * (actor.def.speed * 4.4);
      const swing = Math.sin(actor.walkCycle) * 0.42;
      actor.rig.leftLeg.rotation.x = swing;
      actor.rig.rightLeg.rotation.x = -swing;
      if (actor.cartGroup) {
        actor.rig.leftArm.rotation.x = -0.82 + Math.sin(actor.walkCycle * 2) * 0.04;
        actor.rig.rightArm.rotation.x = -0.82 + Math.sin(actor.walkCycle * 2) * 0.04;
      } else {
        actor.rig.leftArm.rotation.x = -swing * 0.65;
        actor.rig.rightArm.rotation.x = swing * 0.65;
      }
      actor.rig.headGroup.rotation.y = Math.sin(actor.walkCycle * 0.5) * 0.08;
      return;
    }

    // Idle / browsing furniture display
    const blend = Math.min(1, dt * 8);
    actor.walkCycle += dt * 1.4;
    actor.rig.leftLeg.rotation.x *= 1 - blend;
    actor.rig.rightLeg.rotation.x *= 1 - blend;
    if (actor.cartGroup) {
      actor.rig.leftArm.rotation.x = THREE.MathUtils.lerp(actor.rig.leftArm.rotation.x, -0.58, blend);
      actor.rig.rightArm.rotation.x = THREE.MathUtils.lerp(actor.rig.rightArm.rotation.x, -0.58, blend);
    } else {
      actor.rig.leftArm.rotation.x *= 1 - blend;
      actor.rig.rightArm.rotation.x *= 1 - blend;
    }
    actor.rig.headGroup.rotation.y = Math.sin(actor.walkCycle) * 0.26;
  }
}
