import * as THREE from 'three';
import { createNpcModel, type NpcModelResult, type NpcVisualConfig } from '../assets/characters/NpcModel';
import { createShoppingCart } from '../assets/environments/IkeaFurnitureAssets';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import type { NPCInteraction } from './NPCInteraction';

export type CustomerEscalatorPhase = 'none' | 'riding_up' | 'riding_down';

interface RestaurantSeatDef {
  id: string;
  position: [number, number, number]; // x, y, z
  facingYaw: number;
}

interface EscalatorWaypoints {
  f1Approach: [number, number];
  f1Exit: [number, number];
  f2Approach: [number, number];
  f2Exit: [number, number];
  f1Loop: readonly [number, number][];
  f2Loop: readonly [number, number][];
}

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
  readonly fixedSeat?: RestaurantSeatDef;
  readonly dynamicSeat?: {
    seat: RestaurantSeatDef;
    approach: [number, number];
    sitDuration: number;
    visitEveryCycles: number;
  };
  readonly multiFloorEscalator?: EscalatorWaypoints;
}

export type CheckoutPhase =
  | 'none'
  | 'approach_lane'
  | 'queuing'
  | 'paying'
  | 'exiting_to_parking'
  | 'parking_lot';

export interface CustomerStateSnapshot {
  id: string;
  floor: FloorId;
  hasCart: boolean;
  position: THREE.Vector3;
  cartPosition: THREE.Vector3 | null;
  browsing: boolean;
  seated: boolean;
  escalatorPhase: CustomerEscalatorPhase;
  waypointIndex: number;
  checkoutPhase?: CheckoutPhase;
  checkoutLane?: number;
  checkoutSlot?: number;
  inParkingLot?: boolean;
}

interface CustomerActor {
  def: CustomerRouteDef;
  rig: NpcModelResult;
  cartGroup: THREE.Group | null;
  currentFloor: FloorId;
  position: THREE.Vector3;
  cartPosition: THREE.Vector3;
  facingYaw: number;
  waypointIndex: number;
  walkRoute: THREE.Vector3[];
  walkRouteGoal: THREE.Vector3 | null;
  walkRouteFloor: FloorId;
  walkRouteIdx: number;
  pauseTimer: number;
  walkCycle: number;
  distUpdateAccum: number;
  seated: boolean;
  seatTimer: number;
  headingToSeat: boolean;
  activeSeatId: string | null;
  loopCycles: number;
  escalatorPhase: CustomerEscalatorPhase;
  escalatorProgress: number;
  escalatorTargetPhase: 'approach_up' | 'approach_down' | null;
  checkoutPhase: CheckoutPhase;
  checkoutLaneIndex: number;
  checkoutSlot: number;
  checkoutPayTimer: number;
  parkingWaypointIdx: number;
  midPauseTimer: number;
}

const CUSTOMER_RADIUS = 0.34;
const CART_LEAD_DIST = 0.86;
const DISTANT_UPDATE_STEP = 0.12;
const ESCALATOR_Z_BOTTOM = 12.0;
const ESCALATOR_Z_TOP = 2.0;
const ESCALATOR_RUN = ESCALATOR_Z_BOTTOM - ESCALATOR_Z_TOP; // 10.0m
const ESCALATOR_RISE = 5.8;
const ESCALATOR_SPEED = 1.8;
const ESCALATOR_UP_X = 21.6;
const ESCALATOR_DOWN_X = 24.4;

export const CUSTOMER_DEFS: readonly CustomerRouteDef[] = [
  {
    id: 'cust-f1-west-cart',
    floor: 1,
    floorY: 0,
    speed: 1.12,
    pauseDuration: 3.5,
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
    speed: 1.18,
    pauseDuration: 4.0,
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
    speed: 1.05,
    pauseDuration: 3.5,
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
    speed: 1.10,
    pauseDuration: 4.0,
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
    id: 'cust-f1-entrance-cart',
    floor: 1,
    floorY: 0,
    speed: 1.12,
    pauseDuration: 3.5,
    hasCart: true,
    startWaypointIndex: 0,
    visual: {
      variant: 'female',
      casual: true,
      hairStyle: 'ponytail',
      skinColor: 0xe6be9c,
      hairColor: 0x3b2618,
      shirtColor: 0x0284c7,
      pantsColor: 0x1e293b,
    },
    waypoints: [
      [20.2, 22.6],
      [22.6, 18.8],
      [24.2, 22.6],
      [17.6, 22.2],
    ],
  },
  {
    id: 'cust-f1-stairwell-browse',
    floor: 1,
    floorY: 0,
    speed: 1.08,
    pauseDuration: 4.5,
    hasCart: false,
    startWaypointIndex: 0,
    visual: {
      variant: 'default',
      casual: true,
      skinColor: 0xe1b490,
      hairColor: 0x2c221c,
      shirtColor: 0x059669,
      pantsColor: 0x334155,
    },
    waypoints: [
      [44.2, 26.8],
      [47.4, 26.8],
      [47.4, 31.2],
      [42.5, 30.2],
    ],
  },
  {
    id: 'cust-f2-showroom-cart',
    floor: 2,
    floorY: 5.8,
    speed: 1.06,
    pauseDuration: 4.0,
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
    id: 'cust-f2-mezz-cart',
    floor: 2,
    floorY: 5.8,
    speed: 1.04,
    pauseDuration: 3.8,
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
    id: 'cust-f2-rest-sit-1',
    floor: 2,
    floorY: 5.8,
    speed: 1.02,
    pauseDuration: 4.5,
    hasCart: false,
    startWaypointIndex: 0,
    visual: {
      variant: 'default',
      casual: true,
      skinColor: 0xe2b793,
      hairColor: 0x4b3621,
      shirtColor: 0x475569,
      pantsColor: 0x27272a,
    },
    waypoints: [[33.55, -8.88]],
    fixedSeat: {
      id: 'rest-table-1-nw',
      position: [33.55, 5.8, -8.88],
      facingYaw: 0,
    },
  },
  {
    id: 'cust-f2-rest-sit-2',
    floor: 2,
    floorY: 5.8,
    speed: 1.08,
    pauseDuration: 4.0,
    hasCart: false,
    startWaypointIndex: 0,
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
      [37.2, -9.8],
      [35.4, -5.8],
      [37.2, -1.6],
      [33.0, -0.5],
      [37.4, -2.8],
    ],
    dynamicSeat: {
      seat: {
        id: 'rest-table-4-se',
        position: [41.05, 5.8, -2.92],
        facingYaw: Math.PI,
      },
      approach: [41.6, -1.6],
      sitDuration: 5.5,
      visitEveryCycles: 1,
    },
  },
  {
    id: 'cust-esc-rider-a',
    floor: 1,
    floorY: 0,
    speed: 1.16,
    pauseDuration: 3.5,
    hasCart: false,
    startWaypointIndex: 0,
    visual: {
      variant: 'female',
      casual: true,
      hairStyle: 'ponytail',
      skinColor: 0xe8c1a0,
      hairColor: 0x4a2c18,
      shirtColor: 0xdb2777,
      pantsColor: 0x1e293b,
    },
    waypoints: [
      [18.2, 13.1],
      [21.6, 13.0],
    ],
    multiFloorEscalator: {
      f1Approach: [21.6, 12.6],
      f1Exit: [24.4, 13.0],
      f2Approach: [24.4, 1.4],
      f2Exit: [21.6, 1.0],
      f1Loop: [
        [24.4, 13.1],
        [18.2, 13.1],
      ],
      f2Loop: [
        [21.6, 0.2],
        [17.6, 0.2],
        [17.6, 14.8],
        [27.6, 14.8],
        [32.6, 14.8],
        [32.6, 0.2],
      ],
    },
  },
  {
    id: 'cust-esc-rider-b',
    floor: 2,
    floorY: 5.8,
    speed: 1.14,
    pauseDuration: 3.8,
    hasCart: false,
    startWaypointIndex: 0,
    visual: {
      variant: 'default',
      casual: true,
      skinColor: 0xddb28e,
      hairColor: 0x26201b,
      shirtColor: 0x0f766e,
      pantsColor: 0x1f2937,
    },
    waypoints: [
      [27.0, 0.2],
      [24.4, 1.0],
    ],
    multiFloorEscalator: {
      f1Approach: [21.6, 12.6],
      f1Exit: [24.4, 13.0],
      f2Approach: [24.4, 1.4],
      f2Exit: [21.6, 1.0],
      f1Loop: [
        [24.4, 13.1],
        [32.4, 13.1],
        [32.4, 3.0],
        [17.8, 3.0],
        [17.8, 13.1],
      ],
      f2Loop: [
        [21.6, 0.2],
        [32.4, 0.2],
        [27.0, 0.2],
      ],
    },
  },
] as const;

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

export function randomBrowsingPause(baseDuration = 4): number {
  return Math.min(8, Math.max(3, baseDuration + Math.random() * 4));
}

/**
 * Manages civilian IKEA customers and pushed shopping carts across Floor 1 and Floor 2,
 * including product display browsing, Restaurant table seating, Up/Down escalator riding,
 * obstacle/peer avoidance, and LOD throttling.
 */
export class CustomerAISystem {
  readonly group = new THREE.Group();
  private readonly actors: CustomerActor[] = [];
  private readonly occupiedSeats = new Set<string>();
  private readonly collision: CollisionManager;

  private readonly checkoutLanes = [
    {
      id: 1,
      laneX: 13.5,
      slots: [
        [13.5, 18.4],
        [13.5, 16.5],
        [13.5, 14.7],
      ] as [number, number][],
      queue: [] as CustomerActor[],
    },
    {
      id: 2,
      laneX: 25.2,
      slots: [
        [25.2, 18.4],
        [25.2, 16.5],
        [25.2, 14.7],
      ] as [number, number][],
      queue: [] as CustomerActor[],
    },
  ];

  private readonly parkingExitPath: readonly [number, number][] = [
    [21.0, 21.0],
    [21.0, 25.0],
    [21.0, 31.0],
    [18.0, 31.0],
    [18.0, 25.0],
    [20.0, 22.0],
  ];

  private parkingExitCount = 0;
  private parkingExitsCompleted = 0;

  constructor(palette: MaterialPalette, collision: CollisionManager) {
    this.group.name = 'CivilianCustomersGroup';
    this.collision = collision;

    for (const def of CUSTOMER_DEFS) {
      const rig = createNpcModel(palette, def.visual);
      rig.root.name = `Customer_${def.id}`;

      let position: THREE.Vector3;
      let facingYaw = 0;
      let seated = false;
      let activeSeatId: string | null = null;

      if (def.fixedSeat) {
        const [sx, sy, sz] = def.fixedSeat.position;
        position = new THREE.Vector3(sx, sy, sz);
        facingYaw = def.fixedSeat.facingYaw;
        seated = true;
        activeSeatId = def.fixedSeat.id;
        this.occupiedSeats.add(def.fixedSeat.id);
      } else {
        const startIdx = def.startWaypointIndex % def.waypoints.length;
        const nextIdx = (startIdx + 1) % def.waypoints.length;
        const [sx, sz] = def.waypoints[startIdx];
        const [nx, nz] = def.waypoints[nextIdx];
        facingYaw = nx !== sx || nz !== sz ? Math.atan2(nx - sx, nz - sz) : 0;
        position = new THREE.Vector3(sx, def.floorY, sz);
      }

      rig.root.position.copy(position);
      rig.root.rotation.y = facingYaw;
      this.group.add(rig.root);

      let cartGroup: THREE.Group | null = null;
      const cartPosition = new THREE.Vector3(
        position.x + Math.sin(facingYaw) * CART_LEAD_DIST,
        def.floorY,
        position.z + Math.cos(facingYaw) * CART_LEAD_DIST,
      );
      if (def.hasCart) {
        cartGroup = createShoppingCart(palette).group;
        cartGroup.name = `CustomerCart_${def.id}`;
        cartGroup.scale.setScalar(0.94);
        cartGroup.position.copy(cartPosition);
        cartGroup.rotation.y = facingYaw;
        this.group.add(cartGroup);
      }

      this.collision.setDynamicActor(
        def.id,
        position.x,
        position.y,
        position.z,
        CUSTOMER_RADIUS,
        1.75,
        def.floor,
      );
      if (def.hasCart) {
        this.collision.setDynamicActor(
          `cart-${def.id}`,
          cartPosition.x,
          cartPosition.y,
          cartPosition.z,
          0.42,
          1.0,
          def.floor,
        );
      }

      const escalatorTargetPhase = def.multiFloorEscalator
        ? def.floor === 1
          ? 'approach_up'
          : 'approach_down'
        : null;

      const actor: CustomerActor = {
        def,
        rig,
        cartGroup,
        currentFloor: def.floor,
        position,
        cartPosition,
        facingYaw,
        waypointIndex: def.startWaypointIndex % def.waypoints.length,
        walkRoute: [],
        walkRouteGoal: null,
        walkRouteFloor: def.floor,
        walkRouteIdx: 0,
        pauseTimer: 0,
        walkCycle: (this.actors.length * 1.1) % (Math.PI * 2),
        distUpdateAccum: (this.actors.length * 0.03) % DISTANT_UPDATE_STEP,
        seated,
        seatTimer: 0,
        headingToSeat: false,
        activeSeatId,
        loopCycles: 0,
        escalatorPhase: 'none',
        escalatorProgress: 0,
        escalatorTargetPhase,
        checkoutPhase: 'none',
        checkoutLaneIndex: -1,
        checkoutSlot: -1,
        checkoutPayTimer: 0,
        parkingWaypointIdx: 0,
        midPauseTimer: 8 + Math.random() * 12,
      };
      if (seated) {
        this.applySeatedPose(actor, 1);
      }
      this.actors.push(actor);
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
      floor: a.currentFloor,
      hasCart: a.def.hasCart,
      position: a.position.clone(),
      cartPosition: a.cartGroup ? a.cartPosition.clone() : null,
      browsing: a.pauseTimer > 0 && !a.seated,
      seated: a.seated,
      escalatorPhase: a.escalatorPhase,
      waypointIndex: a.waypointIndex,
      checkoutPhase: a.checkoutPhase,
      checkoutLane:
        a.checkoutLaneIndex >= 0 ? this.checkoutLanes[a.checkoutLaneIndex]?.id : undefined,
      checkoutSlot: a.checkoutSlot >= 0 ? a.checkoutSlot : undefined,
      inParkingLot:
        a.checkoutPhase === 'parking_lot' || (a.position.z >= 24.5 && a.currentFloor === 1),
    }));
  }

  assignActorToCheckout(actor: CustomerActor, preferredLaneIndex?: number): boolean {
    if (
      actor.currentFloor !== 1 ||
      actor.checkoutPhase !== 'none' ||
      actor.seated ||
      actor.escalatorPhase !== 'none'
    ) {
      return false;
    }
    let laneIdx = preferredLaneIndex ?? 1;
    if (preferredLaneIndex === undefined) {
      laneIdx = this.checkoutLanes[0].queue.length < this.checkoutLanes[1].queue.length ? 0 : 1;
    }
    const lane = this.checkoutLanes[laneIdx];
    if (lane.queue.length >= lane.slots.length) {
      return false;
    }
    actor.checkoutLaneIndex = laneIdx;
    actor.checkoutSlot = lane.queue.length;
    lane.queue.push(actor);
    actor.checkoutPhase = actor.checkoutSlot === 0 ? 'approach_lane' : 'queuing';
    return true;
  }

  sendShopperToCheckout(actorId: string, laneIndex = 1): boolean {
    const actor = this.actors.find((a) => a.def.id === actorId);
    if (!actor) return false;
    return this.assignActorToCheckout(actor, laneIndex);
  }

  getCheckoutQueues(): Array<{ lane: number; actors: string[]; paying?: string }> {
    return this.checkoutLanes.map((l) => ({
      lane: l.id,
      actors: l.queue.map((a) => a.def.id),
      paying: l.queue.find((a) => a.checkoutPhase === 'paying')?.def.id,
    }));
  }

  hasShopperExitedToParkingLot(): boolean {
    return (
      this.parkingExitsCompleted > 0 ||
      this.actors.some(
        (a) => a.checkoutPhase === 'parking_lot' || (a.position.z >= 24.5 && a.currentFloor === 1),
      )
    );
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    for (const actor of this.actors) {
      const distSq =
        (actor.position.x - playerPos.x) ** 2 + (actor.position.z - playerPos.z) ** 2;
      const isFarOrOtherFloor =
        actor.escalatorPhase === 'none' && (actor.currentFloor !== playerFloor || distSq > 36 * 36);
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

  private getFloorY(floor: FloorId): number {
    return floor === 2 ? ESCALATOR_RISE : 0;
  }

  private stepActor(
    actor: CustomerActor,
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
  ): void {
    // 1. Seated in IKEA Restaurant
    if (actor.seated) {
      if (actor.def.dynamicSeat && !actor.def.fixedSeat) {
        actor.seatTimer -= dt;
        if (actor.seatTimer <= 0) {
          this.leaveRestaurantSeat(actor);
          return;
        }
      }
      this.applySeatedPose(actor, dt);
      return;
    }

    // 2. Smooth Escalator Transition (Up or Down, zero teleportation)
    if (actor.escalatorPhase !== 'none' && actor.def.multiFloorEscalator) {
      this.stepEscalatorRide(actor, dt);
      return;
    }

    // 2.5. Checkout Queuing, Paying & Parking Lot Cart Exit
    if (actor.checkoutPhase !== 'none') {
      this.stepCheckoutActor(actor, dt, playerPos, playerFloor, employeeNpcs);
      return;
    }

    // Approach checkout lanes when reaching checkout area
    if (
      actor.currentFloor === 1 &&
      actor.checkoutPhase === 'none' &&
      !actor.seated &&
      actor.escalatorPhase === 'none'
    ) {
      if (actor.def.id === 'cust-f1-checkout-cart' && actor.waypointIndex === 1) {
        this.assignActorToCheckout(actor, 1);
        return;
      }
      if (
        actor.def.id === 'cust-f1-entrance-cart' &&
        actor.waypointIndex === 1 &&
        this.checkoutLanes[1].queue.length > 0
      ) {
        this.assignActorToCheckout(actor, 1);
        return;
      }
    }

    // 3. Approaching Restaurant Seat or Escalator Boarding Point
    if (actor.headingToSeat && actor.def.dynamicSeat) {
      const [sx, sy, sz] = actor.def.dynamicSeat.seat.position;
      const dist = Math.hypot(sx - actor.position.x, sz - actor.position.z);
      if (dist < 0.35) {
        actor.position.set(sx, sy, sz);
        actor.facingYaw = actor.def.dynamicSeat.seat.facingYaw;
        actor.rig.root.position.copy(actor.position);
        actor.rig.root.rotation.y = actor.facingYaw;
        actor.seated = true;
        actor.headingToSeat = false;
        actor.seatTimer = actor.def.dynamicSeat.sitDuration;
        this.applySeatedPose(actor, 1);
        return;
      }
      this.steerMoveActor(actor, sx, sz, dt, playerPos, playerFloor, employeeNpcs);
      return;
    }

    if (actor.escalatorTargetPhase && actor.def.multiFloorEscalator) {
      const esc = actor.def.multiFloorEscalator;
      const [bx, bz] =
        actor.escalatorTargetPhase === 'approach_up' ? esc.f1Approach : esc.f2Approach;
      const activeLoop =
        actor.currentFloor === 1 ? esc.f1Loop : esc.f2Loop;
      if (actor.waypointIndex >= activeLoop.length) {
        const bDist = Math.hypot(bx - actor.position.x, bz - actor.position.z);
        if (bDist < 0.42) {
          actor.escalatorPhase =
            actor.escalatorTargetPhase === 'approach_up' ? 'riding_up' : 'riding_down';
          actor.escalatorProgress = actor.escalatorPhase === 'riding_up' ? 0 : 1;
          actor.position.set(
            actor.escalatorPhase === 'riding_up' ? ESCALATOR_UP_X : ESCALATOR_DOWN_X,
            actor.escalatorPhase === 'riding_up' ? 0 : ESCALATOR_RISE,
            actor.escalatorPhase === 'riding_up' ? ESCALATOR_Z_BOTTOM : ESCALATOR_Z_TOP,
          );
          actor.walkRoute = [];
          actor.walkRouteGoal = null;
          actor.facingYaw = actor.escalatorPhase === 'riding_up' ? Math.PI : 0;
          actor.rig.root.position.copy(actor.position);
          actor.rig.root.rotation.y = actor.facingYaw;
          return;
        }
        this.steerMoveActor(actor, bx, bz, dt, playerPos, playerFloor, employeeNpcs);
        return;
      }
    }

    const activeWaypoints = actor.def.multiFloorEscalator
      ? actor.currentFloor === 1
        ? actor.def.multiFloorEscalator.f1Loop
        : actor.def.multiFloorEscalator.f2Loop
      : actor.def.waypoints;

    const [tx, tz] = activeWaypoints[actor.waypointIndex % activeWaypoints.length];
    const toTargetX = tx - actor.position.x;
    const toTargetZ = tz - actor.position.z;
    const distToTarget = Math.hypot(toTargetX, toTargetZ);

    if (actor.pauseTimer > 0) {
      actor.pauseTimer = Math.max(0, actor.pauseTimer - dt);
      actor.rig.headGroup.rotation.y = Math.sin(actor.walkCycle * 0.5) * 0.18;
      this.animateCustomer(actor, dt, false);
      return;
    }

    actor.midPauseTimer -= dt;
    if (actor.midPauseTimer <= 0) {
      actor.midPauseTimer = 10 + Math.random() * 14;
      actor.pauseTimer = randomBrowsingPause(actor.def.pauseDuration);
      this.animateCustomer(actor, dt, false);
      return;
    }

    if (distToTarget < 0.44) {
      const nextIdx = actor.waypointIndex + 1;
      if (actor.def.multiFloorEscalator && nextIdx >= activeWaypoints.length) {
        actor.waypointIndex = activeWaypoints.length;
        actor.escalatorTargetPhase =
          actor.currentFloor === 1 ? 'approach_up' : 'approach_down';
        this.animateCustomer(actor, dt, false);
        return;
      }

      actor.waypointIndex = nextIdx % activeWaypoints.length;
      if (actor.waypointIndex === 0) {
        actor.loopCycles += 1;
        if (
          actor.def.dynamicSeat &&
          actor.loopCycles % actor.def.dynamicSeat.visitEveryCycles === 0 &&
          !this.occupiedSeats.has(actor.def.dynamicSeat.seat.id)
        ) {
          this.occupiedSeats.add(actor.def.dynamicSeat.seat.id);
          actor.activeSeatId = actor.def.dynamicSeat.seat.id;
          actor.headingToSeat = true;
          this.animateCustomer(actor, dt, false);
          return;
        }

        // Periodically cycle Floor 1 shoppers through checkout
        if (
          actor.currentFloor === 1 &&
          actor.checkoutPhase === 'none' &&
          actor.loopCycles > 0 &&
          (actor.def.id === 'cust-f1-checkout-cart' ||
            actor.def.id === 'cust-f1-entrance-cart' ||
            actor.def.id === 'cust-f1-west-cart')
        ) {
          this.assignActorToCheckout(actor);
          return;
        }
      }
      actor.pauseTimer = randomBrowsingPause(actor.def.pauseDuration);
      this.animateCustomer(actor, dt, false);
      return;
    }

    this.steerMoveActor(actor, tx, tz, dt, playerPos, playerFloor, employeeNpcs);
  }

  private stepCheckoutActor(
    actor: CustomerActor,
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
  ): void {
    const lane = this.checkoutLanes[actor.checkoutLaneIndex];
    if (!lane) {
      actor.checkoutPhase = 'none';
      return;
    }

    if (actor.checkoutPhase === 'approach_lane' || actor.checkoutPhase === 'queuing') {
      const slotIdx = Math.min(actor.checkoutSlot, lane.slots.length - 1);
      const [slotX, slotZ] = lane.slots[slotIdx];
      const dist = Math.hypot(slotX - actor.position.x, slotZ - actor.position.z);
      const arrivalRadius = actor.checkoutSlot === 0 ? 1.2 : 3.0;
      if (dist < arrivalRadius) {
        actor.position.x = slotX;
        actor.position.z = slotZ;
        actor.facingYaw = 0; // Face register (+Z South)
        actor.rig.root.position.copy(actor.position);
        actor.rig.root.rotation.y = actor.facingYaw;
        if (actor.checkoutSlot === 0) {
          actor.checkoutPhase = 'paying';
          actor.checkoutPayTimer = 2.8; // Brief pause to pay / scan items
        } else {
          actor.checkoutPhase = 'queuing';
          this.animateCustomer(actor, dt, false);
        }
        return;
      }
      this.steerMoveActor(actor, slotX, slotZ, dt, playerPos, playerFloor, employeeNpcs, 1.2);
      return;
    }

    if (actor.checkoutPhase === 'paying') {
      actor.checkoutPayTimer -= dt;
      actor.walkCycle += dt * 3.5;
      // Active pay/scan arm animation at register
      actor.rig.leftArm.rotation.x = -0.55 + Math.sin(actor.walkCycle) * 0.14;
      actor.rig.rightArm.rotation.x = -0.55 - Math.sin(actor.walkCycle) * 0.14;
      if (actor.checkoutPayTimer <= 0) {
        // Paying finished! Advance the queue for the lane
        lane.queue.splice(0, 1);
        for (let i = 0; i < lane.queue.length; i++) {
          const waiting = lane.queue[i];
          waiting.checkoutSlot = i;
          waiting.checkoutPhase = i === 0 ? 'approach_lane' : 'queuing';
        }

        this.parkingExitCount++;
        if (actor.def.hasCart) {
          actor.checkoutPhase = 'exiting_to_parking';
          actor.parkingWaypointIdx = 0;
        } else {
          actor.checkoutPhase = 'none';
          actor.waypointIndex = 0;
        }
      }
      return;
    }

    if (actor.checkoutPhase === 'exiting_to_parking' || actor.checkoutPhase === 'parking_lot') {
      const [px, pz] = this.parkingExitPath[actor.parkingWaypointIdx];
      const dist = Math.hypot(px - actor.position.x, pz - actor.position.z);
      if (actor.position.z >= 24.5) {
        actor.checkoutPhase = 'parking_lot';
      }
      if (dist < 0.5) {
        actor.parkingWaypointIdx++;
        if (actor.parkingWaypointIdx >= this.parkingExitPath.length) {
          this.parkingExitsCompleted++;
          actor.checkoutPhase = 'none';
          actor.waypointIndex = 0;
          return;
        }
      }
      this.steerMoveActor(actor, px, pz, dt, playerPos, playerFloor, employeeNpcs);
      return;
    }
  }

  private leaveRestaurantSeat(actor: CustomerActor): void {
    actor.seated = false;
    actor.rig.hips.position.y = 0.78;
    actor.rig.leftLeg.rotation.x = 0;
    actor.rig.rightLeg.rotation.x = 0;
    actor.rig.leftArm.rotation.x = 0;
    actor.rig.rightArm.rotation.x = 0;
    if (actor.activeSeatId) {
      this.occupiedSeats.delete(actor.activeSeatId);
      actor.activeSeatId = null;
    }
    if (actor.def.dynamicSeat) {
      const [ax, az] = actor.def.dynamicSeat.approach;
      actor.position.set(ax, actor.def.floorY, az);
      actor.rig.root.position.copy(actor.position);
    }
  }

  private stepEscalatorRide(actor: CustomerActor, dt: number): void {
    const rate = ESCALATOR_SPEED / ESCALATOR_RUN;
    const isUp = actor.escalatorPhase === 'riding_up';
    actor.escalatorProgress = THREE.MathUtils.clamp(
      actor.escalatorProgress + (isUp ? rate : -rate) * dt,
      0,
      1,
    );

    const x = isUp ? ESCALATOR_UP_X : ESCALATOR_DOWN_X;
    const y = actor.escalatorProgress * ESCALATOR_RISE;
    const z = ESCALATOR_Z_BOTTOM - actor.escalatorProgress * ESCALATOR_RUN;
    actor.position.set(x, y, z);
    actor.facingYaw = isUp ? Math.PI : 0;
    actor.rig.root.position.copy(actor.position);
    actor.rig.root.rotation.y = actor.facingYaw;
    this.animateCustomer(actor, dt, false);

    if ((isUp && actor.escalatorProgress >= 1) || (!isUp && actor.escalatorProgress <= 0)) {
      const esc = actor.def.multiFloorEscalator!;
      actor.escalatorPhase = 'none';
      actor.currentFloor = isUp ? 2 : 1;
      actor.escalatorTargetPhase = isUp ? 'approach_down' : 'approach_up';
      actor.waypointIndex = 0;
      const [ex, ez] = isUp ? esc.f2Exit : esc.f1Exit;
      actor.position.set(ex, this.getFloorY(actor.currentFloor), ez);
      actor.walkRoute = [];
      actor.walkRouteGoal = null;
      actor.rig.root.position.copy(actor.position);
    }
  }

  private steerMoveActor(
    actor: CustomerActor,
    tx: number,
    tz: number,
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
    speedMultiplier = 1,
  ): void {
    const floorY = this.getFloorY(actor.currentFloor);
    const goal = new THREE.Vector3(tx, floorY, tz);
    if (
      !actor.walkRouteGoal ||
      actor.walkRouteGoal.distanceToSquared(goal) > 1e-6 ||
      actor.walkRouteFloor !== actor.currentFloor
    ) {
      actor.walkRouteGoal = goal;
      actor.walkRouteFloor = actor.currentFloor;
      actor.walkRoute =
        actor.currentFloor === 2
          ? this.collision.findWalkPath(
              new THREE.Vector3(actor.position.x, floorY, actor.position.z),
              goal,
              CUSTOMER_RADIUS,
              1.75,
              actor.currentFloor,
            )
          : [new THREE.Vector3(actor.position.x, floorY, actor.position.z), goal];
      actor.walkRouteIdx = actor.walkRoute.length > 1 ? 1 : 0;
    }
    if (actor.walkRoute.length === 0) {
      this.animateCustomer(actor, dt, false);
      return;
    }
    while (
      actor.walkRouteIdx < actor.walkRoute.length - 1 &&
      Math.hypot(
        actor.walkRoute[actor.walkRouteIdx].x - actor.position.x,
        actor.walkRoute[actor.walkRouteIdx].z - actor.position.z,
      ) < 0.28
    ) {
      actor.walkRouteIdx += 1;
    }
    const routeTarget = actor.walkRoute[actor.walkRouteIdx];
    const toTargetX = routeTarget.x - actor.position.x;
    const toTargetZ = routeTarget.z - actor.position.z;
    const distToTarget = Math.hypot(toTargetX, toTargetZ);
    const dirX = distToTarget > 1e-4 ? toTargetX / distToTarget : 0;
    const dirZ = distToTarget > 1e-4 ? toTargetZ / distToTarget : 1;
    let steerX = dirX;
    let steerZ = dirZ;
    let speedFactor = 1.0;

    if (playerFloor === actor.currentFloor) {
      const kDx = actor.position.x - playerPos.x;
      const kDz = actor.position.z - playerPos.z;
      const kDist = Math.hypot(kDx, kDz);
      const minKfirDist = CUSTOMER_RADIUS + 0.38; // 0.72m
      if (kDist < minKfirDist && kDist > 1e-4) {
        const pushK = minKfirDist - kDist;
        actor.position.x += (kDx / kDist) * pushK;
        actor.position.z += (kDz / kDist) * pushK;
      }
      if (kDist > 1e-4 && kDist < 2.2) {
        const aheadDot = (-kDx * dirX - kDz * dirZ) / kDist;
        if (kDist < 1.35 && aheadDot > 0.15) {
          speedFactor = 0;
        }
        const push = ((2.2 - kDist) / 2.2) * 1.45;
        steerX += (kDx / kDist) * push;
        steerZ += (kDz / kDist) * push;
      }
      if (actor.cartGroup) {
        const cDx = actor.cartPosition.x - playerPos.x;
        const cDz = actor.cartPosition.z - playerPos.z;
        const cDist = Math.hypot(cDx, cDz);
        const minCartDist = 0.42 + 0.38; // 0.80m
        if (cDist < minCartDist && cDist > 1e-4) {
          const pushC = minCartDist - cDist;
          actor.cartPosition.x += (cDx / cDist) * pushC;
          actor.cartPosition.z += (cDz / cDist) * pushC;
        }
        if (cDist > 1e-4 && cDist < 1.45) {
          speedFactor = 0;
          steerX += (cDx / cDist) * 1.2;
          steerZ += (cDz / cDist) * 1.2;
        }
      }
    }

    for (const other of this.actors) {
      if (other === actor || other.currentFloor !== actor.currentFloor || other.escalatorPhase !== 'none') {
        continue;
      }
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
        const pcDx = actor.position.x - other.cartPosition.x;
        const pcDz = actor.position.z - other.cartPosition.z;
        const pcDist = Math.hypot(pcDx, pcDz);
        if (pcDist > 1e-4 && pcDist < 1.7) {
          steerX += (pcDx / pcDist) * 1.1;
          steerZ += (pcDz / pcDist) * 1.1;
        }
      }
    }

    for (const emp of employeeNpcs) {
      if (emp.floor !== actor.currentFloor) continue;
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

    const stepDist = actor.def.speed * speedFactor * speedMultiplier * dt;
    const probePos = actor.position.clone();
    probePos.y = floorY;
    const desiredDelta = new THREE.Vector3(steerX * stepDist, 0, steerZ * stepDist);
    const resolved = this.collision.resolvePlayerMovement(
      probePos,
      desiredDelta,
      CUSTOMER_RADIUS,
      1.75,
      actor.def.id,
    );
    if (
      actor.currentFloor === 2 &&
      !this.collision.isWalkablePosition(resolved.position, CUSTOMER_RADIUS, 1.75, actor.currentFloor)
    ) {
      this.animateCustomer(actor, dt, false);
      return;
    }
    actor.position.x = resolved.position.x;
    actor.position.z = resolved.position.z;
    actor.position.y = floorY;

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
        `cart-${actor.def.id}`,
      );
      if (
        actor.currentFloor !== 2 ||
        this.collision.isWalkablePosition(cartResolved.position, 0.38, 1.0, actor.currentFloor)
      ) {
        actor.cartPosition.set(cartResolved.position.x, floorY, cartResolved.position.z);
      }
      actor.cartGroup.position.copy(actor.cartPosition);
      actor.cartGroup.rotation.y = lerpAngle(
        actor.cartGroup.rotation.y,
        actor.facingYaw,
        Math.min(1, 9.0 * dt),
      );
    }

    this.collision.setDynamicActor(
      actor.def.id,
      actor.position.x,
      actor.position.y,
      actor.position.z,
      CUSTOMER_RADIUS,
      1.75,
      actor.currentFloor,
    );
    if (actor.cartGroup) {
      this.collision.setDynamicActor(
        `cart-${actor.def.id}`,
        actor.cartPosition.x,
        actor.cartPosition.y,
        actor.cartPosition.z,
        0.42,
        1.0,
        actor.currentFloor,
      );
    }

    if (
      Math.hypot(
        routeTarget.x - actor.position.x,
        routeTarget.z - actor.position.z,
      ) < 0.28 &&
      actor.walkRouteIdx < actor.walkRoute.length - 1
    ) {
      actor.walkRouteIdx += 1;
    }

    this.animateCustomer(actor, dt, actualSpeed > 0.25);
  }

  private applySeatedPose(actor: CustomerActor, dt: number): void {
    actor.walkCycle += dt * 1.1;
    actor.rig.hips.position.y = 0.5;
    actor.rig.leftLeg.rotation.x = -1.35;
    actor.rig.rightLeg.rotation.x = -1.35;
    actor.rig.leftArm.rotation.x = -0.55;
    actor.rig.rightArm.rotation.x = -0.55;
    actor.rig.headGroup.rotation.y = Math.sin(actor.walkCycle) * 0.22;
  }

  private animateCustomer(actor: CustomerActor, dt: number, moving: boolean): void {
    actor.rig.hips.position.y = 0.78;
    if (moving) {
      actor.walkCycle += dt * (actor.def.speed * 3.6);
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
