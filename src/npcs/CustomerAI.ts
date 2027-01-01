import * as THREE from 'three';
import { createNpcModel, type NpcModelResult, type NpcVisualConfig } from '../assets/characters/NpcModel';
import { createShoppingCart } from '../assets/environments/IkeaFurnitureAssets';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import {
  computeDialogueClearancePush,
  type DialogueClearanceZone,
} from './DialogueManager';
import type { NPCInteraction } from './NPCInteraction';
import { escalatorSurfaceY, getStoreNavGraph } from '../world/NavGraph';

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
  facingYaw: number;
  speed: number;
  pauseTimer: number;
  browsing: boolean;
  seated: boolean;
  escalatorPhase: CustomerEscalatorPhase;
  waypointIndex: number;
  checkoutPhase?: CheckoutPhase;
  checkoutLane?: number;
  checkoutLaneKind?: CheckoutLaneKind;
  escalatorProgress: number;
  eating: boolean;
  checkoutSlot?: number;
  inParkingLot?: boolean;
}

export type CheckoutLaneKind = 'staffed' | 'self-service';

export interface CheckoutLaneConfig {
  readonly id: number;
  readonly kind: CheckoutLaneKind;
  readonly counterX: number;
  readonly cashierX: number;
  readonly cashierZ: number;
  readonly laneX: number;
  readonly slots: readonly [number, number][];
  readonly payFacingYaw: number;
  readonly queueFacingYaw: number;
}

interface CustomerActor {
  def: CustomerRouteDef;
  rig: NpcModelResult;
  cartGroup: THREE.Group | null;
  currentFloor: FloorId;
  position: THREE.Vector3;
  cartPosition: THREE.Vector3;
  facingYaw: number;
  effectiveSpeed: number;
  browseDurationBias: number;
  headSwayFreq: number;
  headSwayPhase: number;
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
  /** Latched while stepped aside for a queue-inversion pass (see stepCheckoutActor). */
  checkoutSteppedAside: boolean;
  peerAvoidanceSides: Map<string, number>;
  routeStallTimer: number;
  /** Consecutive stall escalations (repath, then skip target) since last real movement. */
  stallEscalations: number;
  /**
   * Net-progress anchor: where the actor was when the current progress
   * window opened. Per-step movement can jitter ±5cm in a separation
   * equilibrium (employee/peer avoidance vs route steering cancelling
   * out), which used to reset the stall detector forever while the actor
   * never actually went anywhere. Only net displacement from this anchor
   * counts as progress.
   */
  progressAnchor: THREE.Vector3 | null;
  progressTimer: number;
  /** Cached per-actor offset waypoint target (see offsetWaypointTarget). */
  offsetTargetKey: string;
  offsetTarget: [number, number] | null;
  steerDirX: number;
  steerDirZ: number;
  speedCur: number;
  rideStart: THREE.Vector3 | null;
  rideEndZ: number;
  leavingSeat: boolean;
  seatGlide: boolean;
  parkingExitRoute: readonly [number, number][];
  parkingWaypointIdx: number;
  midPauseTimer: number;
}

const CUSTOMER_RADIUS = 0.34;
const CART_LEAD_DIST = 0.86;
const DISTANT_UPDATE_STEP = 0.06;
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
      [32.4, 15.2],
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
      [32.6, 15.2],
      [25.0, 15.2],
      [25.0, 13.1],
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
    dynamicSeat: {
      seat: { id: 'rest-table-3-se', position: [34.45, 5.8, -2.92], facingYaw: Math.PI },
      approach: [34.6, -1.7],
      sitDuration: 16,
      visitEveryCycles: 1,
    },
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
      sitDuration: 18,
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
    dynamicSeat: {
      seat: { id: 'rest-table-2-nw', position: [40.15, 5.8, -8.88], facingYaw: 0 },
      approach: [39.6, -10.1],
      sitDuration: 15,
      visitEveryCycles: 2,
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

function lerpAngle(
  current: number,
  target: number,
  alpha: number,
  maxDelta = Infinity,
): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return current + THREE.MathUtils.clamp(diff * alpha, -maxDelta, maxDelta);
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
  private checkoutLaneCursor = 0;
  /**
   * Post-fart shock cutaway (מצוקקה): staged extras guaranteed in frame
   * outside the Floor 2 restroom, plus every roaming customer frozen
   * mid-routine, turned toward the restroom in shock. Extras only exist
   * while the cutaway camera is away from the stall, so they appear and
   * vanish off-screen; real customers resume their routines untouched.
   */
  private readonly shockExtras: Array<{
    rig: NpcModelResult;
    phase: number;
    /** Head yaw (local) that points the face at the restroom entrance. */
    headYawToRestroom: number;
  }> = [];
  private shockTimer = 0;
  private shockElapsed = 0;

  /**
   * Six checkout lanes aligned with the physical registers. Queues stay on each counter's
   * customer side (counterX - 1.05), with three slots parallel to the register.
   */
  private readonly checkoutLanes = [14.2, 26.8, 10.2, 31.2, 35.8, 40.2].map(
    (counterX, index) => {
      const laneX = counterX - 1.05;
      return {
        id: index + 1,
        // Separated west pair (10.2 / 14.2) is self-service; east four staffed.
        kind: (counterX < 16.5 ? 'self-service' : 'staffed') as CheckoutLaneKind,
        counterX,
        cashierX: counterX + 0.86,
        cashierZ: 18.45,
        laneX,
        payFacingYaw: Math.PI / 2,
        queueFacingYaw: 0,
        slots: [
          [laneX, 18.42],
          [laneX, 16.5],
          [laneX, 14.7],
        ] as [number, number][],
        queue: [] as CustomerActor[],
      };
    },
  );

  private readonly parkingExitPath: readonly [number, number][] = [
    [21.0, 21.4],
    [21.0, 25.5],
    [21.0, 31.0],
    [18.0, 31.0],
    [18.0, 25.5],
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

      const actorIdx = this.actors.length;
      const effectiveSpeed = THREE.MathUtils.clamp(
        def.speed * (0.92 + Math.random() * 0.26),
        0.92,
        1.34,
      );
      const initialPause =
        seated || def.multiFloorEscalator
          ? 0
          : actorIdx % 3 === 1
            ? 0.65 + ((actorIdx * 0.91) % 2.4) + Math.random() * 0.9
            : 0;

      const actor: CustomerActor = {
        def,
        rig,
        cartGroup,
        currentFloor: def.floor,
        position,
        cartPosition,
        facingYaw,
        effectiveSpeed,
        browseDurationBias: 0.78 + Math.random() * 0.48,
        headSwayFreq: 0.42 + Math.random() * 0.34,
        headSwayPhase: Math.random() * Math.PI * 2,
        waypointIndex: def.startWaypointIndex % def.waypoints.length,
        walkRoute: [],
        walkRouteGoal: null,
        walkRouteFloor: def.floor,
        walkRouteIdx: 0,
        pauseTimer: initialPause,
        walkCycle: (actorIdx * 1.73 + Math.random() * 1.8) % (Math.PI * 2),
        distUpdateAccum: (actorIdx * 0.03) % DISTANT_UPDATE_STEP,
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
        checkoutSteppedAside: false,
        peerAvoidanceSides: new Map(),
        routeStallTimer: 0,
        stallEscalations: 0,
        progressAnchor: null,
        progressTimer: 0,
        offsetTargetKey: '',
        offsetTarget: null,
        steerDirX: Math.sin(facingYaw),
        steerDirZ: Math.cos(facingYaw),
        speedCur: 0,
        rideStart: null,
        rideEndZ: 0,
        leavingSeat: false,
        seatGlide: false,
        parkingExitRoute: this.parkingExitPath,
        parkingWaypointIdx: 0,
        midPauseTimer: 4.0 + ((actorIdx * 2.37) % 9.0) + Math.random() * 8.0,
      };
      if (seated) {
        this.applySeatedPose(actor, 1);
      }
      this.actors.push(actor);
    }

    // Staged shock extras west of the Floor 2 restroom entrance (x=35),
    // facing it. Hidden until the fart cutaway; see triggerFartShock.
    const shockSpots: Array<{
      x: number;
      z: number;
      cart: boolean;
      visual: NpcVisualConfig;
    }> = [
      {
        x: 29.6,
        z: 14.2,
        cart: false,
        visual: {
          variant: 'female', casual: true, hairStyle: 'ponytail',
          skinColor: 0xedc6a4, hairColor: 0x2d241e,
          shirtColor: 0xe11d48, pantsColor: 0x1e293b,
        },
      },
      {
        x: 31.3,
        z: 16.1,
        cart: false,
        visual: {
          variant: 'default', casual: true,
          skinColor: 0xe6be9c, hairColor: 0x4b3621,
          shirtColor: 0x0d9488, pantsColor: 0x334155,
        },
      },
      {
        x: 30.1,
        z: 18.5,
        cart: false,
        visual: {
          variant: 'default', casual: true, beardColor: 0x282428,
          skinColor: 0xdcb28f, hairColor: 0x222024,
          shirtColor: 0xf59e0b, pantsColor: 0x27272a,
        },
      },
      {
        x: 32.7,
        z: 19.7,
        cart: false,
        visual: {
          variant: 'female', casual: true, hairStyle: 'short',
          skinColor: 0xe8c3a5, hairColor: 0x6b3e26,
          shirtColor: 0x2563eb, pantsColor: 0x1e293b,
        },
      },
    ];
    shockSpots.forEach((spot, idx) => {
      const rig = createNpcModel(palette, spot.visual);
      rig.root.name = `FartShockExtra_${idx}`;
      const yaw = Math.atan2(35.0 - spot.x, 17.2 - spot.z);
      rig.root.position.set(spot.x, 5.8, spot.z);
      rig.root.rotation.y = yaw;
      rig.root.visible = false;
      this.group.add(rig.root);
      if (spot.cart) {
        const cart = createShoppingCart(palette).group;
        cart.name = 'FartShockExtraCart';
        cart.scale.setScalar(0.94);
        cart.position.set(
          spot.x + Math.sin(yaw) * CART_LEAD_DIST,
          5.8,
          spot.z + Math.cos(yaw) * CART_LEAD_DIST,
        );
        cart.rotation.y = yaw;
        cart.visible = false;
        rig.root.userData.shockCart = cart;
        this.group.add(cart);
      }
      // No floating "!" marks (overkill): the reaction is the freeze,
      // hands to mouth/nose, and heads turning toward the restrooms.
      // Extras stand at varied angles so the head turn reads; body yaw
      // is offset from the restroom direction, heads turn to it.
      const bodyYaw = yaw + (idx % 2 === 0 ? 0.85 : -0.7);
      rig.root.rotation.y = bodyYaw;
      this.shockExtras.push({
        rig,
        phase: idx * 1.37,
        headYawToRestroom: yaw - bodyYaw,
      });
    });
  }

  /** Freeze every customer in shock at the stall fart; extras fill the frame. */
  triggerFartShock(durationSec: number): void {
    this.shockTimer = Math.max(this.shockTimer, durationSec);
    this.shockElapsed = 0;
    for (const extra of this.shockExtras) {
      extra.rig.root.visible = true;
      const cart = extra.rig.root.userData.shockCart as THREE.Group | undefined;
      if (cart) cart.visible = true;
    }
  }

  isFartShockActive(): boolean {
    return this.shockTimer > 0;
  }

  getFartShockExtraCount(): number {
    return this.shockExtras.filter((e) => e.rig.root.visible).length;
  }

  private applyShockPose(rig: NpcModelResult, elapsed: number, phase: number, headYaw = 0): void {
    // Startled hop in the first beat, then frozen: hands to mouth/nose,
    // head pulled back, slight tremble. One pose, held — the joke is the
    // whole store stopping, not a dance.
    const hop = elapsed < 0.32 ? Math.sin((elapsed / 0.32) * Math.PI) * 0.09 : 0;
    rig.hips.position.y = 0.78 + hop;
    const tremble = Math.sin(elapsed * 26 + phase) * 0.02;
    rig.leftArm.rotation.set(-2.05 + tremble, 0, -0.42);
    rig.rightArm.rotation.set(-1.92 - tremble, 0, 0.42);
    rig.leftLeg.rotation.x = 0.12;
    rig.rightLeg.rotation.x = -0.12;
    rig.leftKnee.rotation.x = 0.08;
    rig.rightKnee.rotation.x = 0.08;
    // Heads turn toward the restrooms over the first beat of the echo,
    // then hold. Clamped so it reads as a head turn, not an owl.
    const turnK = THREE.MathUtils.clamp(elapsed / 0.45, 0, 1);
    const easedTurn = turnK * turnK * (3 - 2 * turnK);
    const clampedHeadYaw = THREE.MathUtils.clamp(headYaw, -1.0, 1.0);
    rig.headGroup.rotation.set(-0.22, clampedHeadYaw * easedTurn + tremble * 2, 0.06);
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
      facingYaw: a.facingYaw,
      speed: a.effectiveSpeed,
      pauseTimer: a.pauseTimer,
      browsing: a.pauseTimer > 0 && !a.seated,
      seated: a.seated,
      escalatorPhase: a.escalatorPhase,
      waypointIndex: a.waypointIndex,
      checkoutPhase: a.checkoutPhase,
      checkoutLane:
        a.checkoutLaneIndex >= 0 ? this.checkoutLanes[a.checkoutLaneIndex]?.id : undefined,
      checkoutLaneKind:
        a.checkoutLaneIndex >= 0 ? this.checkoutLanes[a.checkoutLaneIndex]?.kind : undefined,
      escalatorProgress: a.escalatorProgress,
      eating: a.seated,
      checkoutSlot: a.checkoutSlot >= 0 ? a.checkoutSlot : undefined,
      inParkingLot:
        a.checkoutPhase === 'parking_lot' || (a.position.z >= 24.5 && a.currentFloor === 1),
    }));
  }

  getCheckoutLaneConfigs(): readonly CheckoutLaneConfig[] {
    return this.checkoutLanes.map((l) => ({
      id: l.id,
      kind: l.kind,
      counterX: l.counterX,
      cashierX: l.cashierX,
      cashierZ: l.cashierZ,
      laneX: l.laneX,
      slots: l.slots.map(([sx, sz]) => [sx, sz] as [number, number]),
      payFacingYaw: l.payFacingYaw,
      queueFacingYaw: l.queueFacingYaw,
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
    let laneIdx = preferredLaneIndex ?? -1;
    if (preferredLaneIndex === undefined) {
      let shortestQueue = Infinity;
      for (let offset = 0; offset < this.checkoutLanes.length; offset++) {
        const candidate = (this.checkoutLaneCursor + offset) % this.checkoutLanes.length;
        const queueLength = this.checkoutLanes[candidate].queue.length;
        if (
          queueLength < shortestQueue &&
          queueLength < this.checkoutLanes[candidate].slots.length
        ) {
          laneIdx = candidate;
          shortestQueue = queueLength;
        }
      }
    }
    const lane = this.checkoutLanes[laneIdx];
    if (!lane || lane.queue.length >= lane.slots.length) {
      return false;
    }
    actor.checkoutLaneIndex = laneIdx;
    actor.checkoutSteppedAside = false;
    actor.checkoutSlot = lane.queue.length;
    actor.pauseTimer = 0;
    lane.queue.push(actor);
    actor.checkoutPhase = 'approach_lane';
    this.checkoutLaneCursor = (laneIdx + 1) % this.checkoutLanes.length;
    return true;
  }

  sendShopperToCheckout(actorId: string, laneIndex?: number): boolean {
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

  clearBystandersFromDialogue(clearance: DialogueClearanceZone): void {
    for (const actor of this.actors) {
      this.enforceDialogueClearance(actor, 1 / 30, clearance, true);
    }
  }

  update(
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
    dialogueClearance?: DialogueClearanceZone | null,
  ): void {
    const safeDt = Math.min(Math.max(dt, 0), 0.1);
    if (this.shockTimer > 0) {
      this.shockTimer -= safeDt;
      this.shockElapsed += safeDt;
      const done = this.shockTimer <= 0;
      for (const extra of this.shockExtras) {
        this.applyShockPose(
          extra.rig,
          this.shockElapsed,
          extra.phase,
          extra.headYawToRestroom,
        );
        if (done) {
          extra.rig.root.visible = false;
          const cart = extra.rig.root.userData.shockCart as THREE.Group | undefined;
          if (cart) cart.visible = false;
        }
      }
      if (!done) {
        // Everyone heard it: roaming customers stop mid-routine and turn
        // toward the restroom. Escalator riders keep riding (no freezing
        // mid-slope); seated diners just throw their hands up.
        for (const actor of this.actors) {
          if (actor.escalatorPhase !== 'none') {
            this.stepActor(actor, safeDt, playerPos, playerFloor, employeeNpcs, dialogueClearance);
            continue;
          }
          if (!actor.seated) {
            const targetYaw = Math.atan2(35.0 - actor.position.x, 17.2 - actor.position.z);
            // Head turns first/fast toward the restrooms; body follows
            // partway. The relative head yaw is what reads on camera.
            let headRel = targetYaw - actor.facingYaw;
            while (headRel > Math.PI) headRel -= Math.PI * 2;
            while (headRel < -Math.PI) headRel += Math.PI * 2;
            actor.facingYaw = lerpAngle(actor.facingYaw, targetYaw, Math.min(1, 2.2 * safeDt), 1.1 * safeDt);
            actor.rig.root.rotation.y = actor.facingYaw;
            this.applyShockPose(actor.rig, this.shockElapsed, actor.headSwayPhase, headRel);
          } else {
            actor.rig.leftArm.rotation.set(-2.4, 0, -0.5);
            actor.rig.rightArm.rotation.set(-2.4, 0, 0.5);
            const seatYaw = Math.atan2(35.0 - actor.position.x, 17.2 - actor.position.z);
            let headRel = seatYaw - actor.facingYaw;
            while (headRel > Math.PI) headRel -= Math.PI * 2;
            while (headRel < -Math.PI) headRel += Math.PI * 2;
            const turnK = THREE.MathUtils.clamp(this.shockElapsed / 0.45, 0, 1);
            actor.rig.headGroup.rotation.set(
              -0.25,
              THREE.MathUtils.clamp(headRel, -1.0, 1.0) * turnK,
              0,
            );
          }
        }
        return;
      }
      // Shock over: fall through and routines resume this same frame.
    }
    for (const actor of this.actors) {
      const distSq =
        (actor.position.x - playerPos.x) ** 2 + (actor.position.z - playerPos.z) ** 2;
      const inDialogueFloor =
        dialogueClearance != null && actor.currentFloor === dialogueClearance.floor;
      const isFarOrOtherFloor =
        actor.escalatorPhase === 'none' &&
        !inDialogueFloor &&
        (actor.currentFloor !== playerFloor || distSq > 36 * 36);
      if (isFarOrOtherFloor) {
        actor.distUpdateAccum += safeDt;
        if (actor.distUpdateAccum < DISTANT_UPDATE_STEP) continue;
        const stepDt = actor.distUpdateAccum;
        actor.distUpdateAccum = 0;
        this.stepActor(actor, stepDt, playerPos, playerFloor, employeeNpcs, dialogueClearance);
      } else {
        this.stepActor(actor, safeDt, playerPos, playerFloor, employeeNpcs, dialogueClearance);
      }
    }
  }

  private enforceDialogueClearance(
    actor: CustomerActor,
    dt: number,
    clearance: DialogueClearanceZone,
    immediate: boolean,
  ): boolean {
    if (
      actor.seated ||
      actor.escalatorPhase !== 'none' ||
      actor.currentFloor !== clearance.floor
    ) {
      return false;
    }

    const bodyPush = computeDialogueClearancePush(actor.position, clearance);
    const cartPush = actor.cartGroup
      ? computeDialogueClearancePush(actor.cartPosition, clearance, -0.1)
      : { inside: false, minDist: Infinity, dirX: 0, dirZ: 0 };

    if (!bodyPush.inside && !cartPush.inside) {
      return false;
    }

    const push = bodyPush.inside ? bodyPush : cartPush;
    actor.pauseTimer = 0;

    const remaining = Math.max(0.08, clearance.radius - push.minDist + 0.12);
    const step = immediate
      ? push.minDist < 1.15
        ? Math.min(remaining, Math.max(0.45, 1.25 - push.minDist))
        : Math.min(remaining, 0.28)
      : Math.min(remaining, Math.max(actor.def.speed * 1.9, 2.2) * dt);

    const floorY = this.getFloorY(actor.currentFloor);
    const probePos = actor.position.clone();
    probePos.y = floorY;

    let bestPos = this.collision.resolvePlayerMovement(
      probePos,
      new THREE.Vector3(push.dirX * step, 0, push.dirZ * step),
      CUSTOMER_RADIUS,
      1.75,
      actor.def.id,
    ).position;
    let bestMoved = Math.hypot(bestPos.x - probePos.x, bestPos.z - probePos.z);
    let moveDirX = push.dirX;
    let moveDirZ = push.dirZ;

    if (bestMoved < step * 0.35) {
      const tangents: Array<[number, number]> = [
        [-push.dirZ, push.dirX],
        [push.dirZ, -push.dirX],
      ];
      let bestMinDist = computeDialogueClearancePush(bestPos, clearance).minDist;
      for (const [tx, tz] of tangents) {
        const candidate = this.collision.resolvePlayerMovement(
          probePos,
          new THREE.Vector3(tx * step, 0, tz * step),
          CUSTOMER_RADIUS,
          1.75,
          actor.def.id,
        ).position;
        const candMinDist = computeDialogueClearancePush(candidate, clearance).minDist;
        if (candMinDist > bestMinDist + 0.01) {
          bestMinDist = candMinDist;
          bestPos = candidate;
          bestMoved = Math.hypot(bestPos.x - probePos.x, bestPos.z - probePos.z);
          moveDirX = tx;
          moveDirZ = tz;
        }
      }
    }

    actor.position.set(bestPos.x, floorY, bestPos.z);
    const desiredYaw = Math.atan2(moveDirX, moveDirZ);
    actor.facingYaw = immediate
      ? desiredYaw
      : lerpAngle(actor.facingYaw, desiredYaw, Math.min(1, 9.5 * dt), 3.0 * dt);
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
      actor.cartPosition.set(cartResolved.position.x, floorY, cartResolved.position.z);
      actor.cartGroup.position.copy(actor.cartPosition);
      actor.cartGroup.rotation.y = actor.facingYaw;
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

    this.animateCustomer(actor, dt, bestMoved > 0.005);
    return true;
  }

  private getFloorY(floor: FloorId): number {
    return floor === 2 ? ESCALATOR_RISE : 0;
  }

  /**
   * Escalator exit lanes on both landings (up lane x~21.6, down lane
   * x~24.4): customers must keep moving here, but browsing elsewhere on
   * the landing apron is fine.
   */
  private isOnEscalatorLanding(pos: THREE.Vector3): boolean {
    const inExitLane =
      (pos.x >= 20.4 && pos.x <= 22.8) || (pos.x >= 23.2 && pos.x <= 25.6);
    if (!inExitLane) return false;
    if (pos.y > 4.5 && pos.z >= -1.6 && pos.z <= 2.2) return true;
    if (pos.y < 1.3 && pos.z >= 11.8 && pos.z <= 15.0) return true;
    return false;
  }

  private stepActor(
    actor: CustomerActor,
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
    dialogueClearance?: DialogueClearanceZone | null,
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
      this.stepEscalatorRide(actor, dt, playerPos);
      return;
    }

    // 2.2. Active Dialogue Clearance Zone: gently push bystanders outside ~1.8m of speaker & Kfir
    if (dialogueClearance && this.enforceDialogueClearance(actor, dt, dialogueClearance, false)) {
      return;
    }

    // 2.5. Checkout Queuing, Paying & Parking Lot Cart Exit
    if (actor.checkoutPhase !== 'none') {
      this.stepCheckoutActor(actor, dt, playerPos, playerFloor, employeeNpcs, dialogueClearance);
      return;
    }

    // Approach checkout lanes when reaching checkout area
    if (
      actor.currentFloor === 1 &&
      actor.checkoutPhase === 'none' &&
      !actor.seated &&
      actor.escalatorPhase === 'none'
    ) {
      if (
        (actor.def.id === 'cust-f1-checkout-cart' &&
          actor.loopCycles === 0 &&
          actor.waypointIndex === actor.def.startWaypointIndex) ||
        (actor.def.id === 'cust-f1-entrance-cart' && actor.waypointIndex === 1) ||
        (actor.def.id === 'cust-f1-east-browse' && actor.waypointIndex === 2)
      ) {
        this.assignActorToCheckout(actor);
        return;
      }
    }

    if (actor.leavingSeat && actor.def.dynamicSeat) {
      const [ax, az] = actor.def.dynamicSeat.approach;
      const dx = ax - actor.position.x;
      const dz = az - actor.position.z;
      const dist = Math.hypot(dx, dz);
      const floorY = this.getFloorY(actor.currentFloor);
      if (dist < 0.12) {
        actor.leavingSeat = false;
        actor.position.y = floorY;
        if (actor.def.multiFloorEscalator) {
          actor.waypointIndex = 0;
          actor.escalatorTargetPhase =
            actor.currentFloor === 1 ? 'approach_up' : 'approach_down';
        }
      } else {
        const step = Math.min(dist, actor.effectiveSpeed * 0.7 * dt);
        actor.position.x += (dx / dist) * step;
        actor.position.z += (dz / dist) * step;
        actor.position.y = floorY;
        actor.facingYaw = lerpAngle(
          actor.facingYaw,
          Math.atan2(dx, dz),
          Math.min(1, 5.0 * dt),
          3.0 * dt,
        );
      }
      actor.rig.root.position.copy(actor.position);
      actor.rig.root.rotation.y = actor.facingYaw;
      this.collision.setDynamicActor(
        actor.def.id,
        actor.position.x,
        actor.position.y,
        actor.position.z,
        CUSTOMER_RADIUS,
        1.75,
        actor.currentFloor,
      );
      this.animateCustomer(actor, dt, true);
      return;
    }

    // 3. Approaching Restaurant Seat or Escalator Boarding Point
    if (actor.headingToSeat && actor.def.dynamicSeat) {
      const [sx, sy, sz] = actor.def.dynamicSeat.seat.position;
      const [ax, az] = actor.def.dynamicSeat.approach;
      const dist = Math.hypot(sx - actor.position.x, sz - actor.position.z);
      const sitDown = (): void => {
        actor.position.set(sx, sy, sz);
        actor.facingYaw = actor.def.dynamicSeat!.seat.facingYaw;
        actor.rig.root.position.copy(actor.position);
        actor.rig.root.rotation.y = actor.facingYaw;
        actor.seated = true;
        actor.headingToSeat = false;
        actor.seatTimer = actor.def.dynamicSeat!.sitDuration;
        actor.routeStallTimer = 0;
        actor.stallEscalations = 0;
        this.applySeatedPose(actor, 1);
      };
      if (dist < 0.18) {
        actor.seatGlide = false;
        sitDown();
        return;
      }
      const distApproach = Math.hypot(ax - actor.position.x, az - actor.position.z);
      // Latch the glide once close to the approach point: without the
      // latch, separation pushes oscillated actors across the threshold
      // and they never sat down.
      if (distApproach <= 0.45) actor.seatGlide = true;
      if (!actor.seatGlide) {
        // Route to the walkable approach point, NOT the seat itself: the
        // seat position overlaps the chair/table collider, so a walk route
        // to it is always empty and the customer froze wherever they were
        // when the seat visit triggered.
        this.steerMoveActor(actor, ax, az, dt, playerPos, playerFloor, employeeNpcs, 1, dialogueClearance, 'seat');
        return;
      }
      // Final glide from the approach point into the chair: direct movement
      // (no walk route; the destination is intentionally inside the chair
      // footprint), with a stall fallback that sits or abandons the seat.
      const step = Math.min(dist, actor.effectiveSpeed * 0.7 * dt);
      const beforeX = actor.position.x;
      const beforeZ = actor.position.z;
      actor.position.x += ((sx - actor.position.x) / dist) * step;
      actor.position.z += ((sz - actor.position.z) / dist) * step;
      actor.position.y = sy;
      actor.facingYaw = lerpAngle(
        actor.facingYaw,
        Math.atan2(sx - beforeX, sz - beforeZ),
        Math.min(1, 5.0 * dt),
        3.0 * dt,
      );
      actor.rig.root.position.copy(actor.position);
      actor.rig.root.rotation.y = actor.facingYaw;
      this.collision.setDynamicActor(
        actor.def.id,
        actor.position.x,
        actor.position.y,
        actor.position.z,
        CUSTOMER_RADIUS,
        1.75,
        actor.currentFloor,
      );
      if (Math.hypot(actor.position.x - beforeX, actor.position.z - beforeZ) < 0.005) {
        this.handleStall(actor, dt, 'seat');
      } else {
        actor.routeStallTimer = 0;
      }
      this.animateCustomer(actor, dt, true);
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
        const goingUp = actor.escalatorTargetPhase === 'approach_up';
        const laneX = goingUp ? ESCALATOR_UP_X : ESCALATOR_DOWN_X;
        // Boarding spacing: queue behind the comb while a rider/player
        // is just ahead on the same lane instead of piling onto them.
        let laneBlocked = false;
        for (const other of this.actors) {
          if (other === actor || other.escalatorPhase === 'none') continue;
          if (Math.abs(other.position.x - laneX) > 0.65) continue;
          const ahead = goingUp
            ? actor.position.z - other.position.z
            : other.position.z - actor.position.z;
          if (ahead > 0.1 && ahead < 1.6) laneBlocked = true;
        }
        if (
          playerFloor === actor.currentFloor &&
          Math.abs(playerPos.x - laneX) < 0.65
        ) {
          const ahead = goingUp
            ? actor.position.z - playerPos.z
            : playerPos.z - actor.position.z;
          if (ahead > 0.1 && ahead < 1.6) laneBlocked = true;
        }
        if (laneBlocked && bDist < 1.5) {
          const queueZ = goingUp ? bz + 1.35 : bz - 1.35;
          this.steerMoveActor(actor, bx, queueZ, dt, playerPos, playerFloor, employeeNpcs, 1, dialogueClearance, 'escalator');
          return;
        }
        if (bDist < 0.42) {
          // Ride begins exactly where the customer stands: no snap.
          actor.escalatorPhase = goingUp ? 'riding_up' : 'riding_down';
          actor.escalatorProgress = 0;
          actor.rideStart = actor.position.clone();
          actor.rideEndZ = goingUp ? 0.7 : 13.3;
          actor.walkRoute = [];
          actor.walkRouteGoal = null;
          actor.rig.root.position.copy(actor.position);
          return;
        }
        this.steerMoveActor(actor, bx, bz, dt, playerPos, playerFloor, employeeNpcs, 1, dialogueClearance, 'escalator');
        return;
      }
    }

    const activeWaypoints = actor.def.multiFloorEscalator
      ? actor.currentFloor === 1
        ? actor.def.multiFloorEscalator.f1Loop
        : actor.def.multiFloorEscalator.f2Loop
      : actor.def.waypoints;

    const [rawTx, rawTz] = activeWaypoints[actor.waypointIndex % activeWaypoints.length];
    // Per-actor offset slot: shared waypoint points (corridor junctions,
    // restaurant spots also used by friend patrols) otherwise pull several
    // customers onto the exact same spot, where separation steering and
    // the arrival radius fight each other and the cluster never disperses.
    const [tx, tz] = this.offsetWaypointTarget(actor, rawTx, rawTz, actor.waypointIndex);
    const toTargetX = tx - actor.position.x;
    const toTargetZ = tz - actor.position.z;
    const distToTarget = Math.hypot(toTargetX, toTargetZ);

    if (actor.pauseTimer > 0) {
      actor.pauseTimer = Math.max(0, actor.pauseTimer - dt);
      // Browsing/paused customers still keep personal space: without this a
      // cluster that formed at a shared point stayed frozen for the whole
      // pause (separation only ran while steering).
      this.applyPersonalSpaceSeparation(actor, dt, playerPos, playerFloor, employeeNpcs);
      actor.rig.headGroup.rotation.y =
        Math.sin(actor.walkCycle * actor.headSwayFreq + actor.headSwayPhase) * 0.18;
      this.animateCustomer(actor, dt, false);
      return;
    }

    actor.midPauseTimer -= dt;
    if (actor.midPauseTimer <= 0) {
      if (this.isOnEscalatorLanding(actor.position)) {
        // Never browse-pause on an escalator landing (blocks the exit);
        // defer the pause until the customer has cleared it.
        actor.midPauseTimer = 0.5;
      } else {
        actor.midPauseTimer = 7.5 + Math.random() * 14.5;
        actor.pauseTimer = randomBrowsingPause(actor.def.pauseDuration * actor.browseDurationBias);
        this.animateCustomer(actor, dt, false);
        return;
      }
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
            actor.def.id === 'cust-f1-west-cart' ||
            actor.def.id === 'cust-f1-north-cart' ||
            actor.def.id === 'cust-f1-east-browse')
        ) {
          this.assignActorToCheckout(actor);
          return;
        }
      }
      // Arrival pause, except on an escalator landing (keep clearing it).
      actor.pauseTimer = this.isOnEscalatorLanding(actor.position)
        ? 0
        : randomBrowsingPause(actor.def.pauseDuration * actor.browseDurationBias);
      this.animateCustomer(actor, dt, false);
      return;
    }

    this.steerMoveActor(actor, tx, tz, dt, playerPos, playerFloor, employeeNpcs, 1, dialogueClearance, 'waypoint');
  }

  private stepCheckoutActor(
    actor: CustomerActor,
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
    dialogueClearance?: DialogueClearanceZone | null,
  ): void {
    const lane = this.checkoutLanes[actor.checkoutLaneIndex];
    if (!lane) {
      actor.checkoutPhase = 'none';
      return;
    }

    if (actor.checkoutPhase === 'approach_lane' || actor.checkoutPhase === 'queuing') {
      const slotIdx = Math.min(actor.checkoutSlot, lane.slots.length - 1);
      const [rawSlotX, slotZ] = lane.slots[slotIdx];
      // Queue inversion guard: if a queued shopper reached her slot before
      // slot 0 got past her, she steps aside (west, into the aisle) until
      // slot 0 passes — otherwise she blocks the lane and it deadlocks.
      const frontShopper = lane.queue[0];
      // Only intervene on a real inversion: this shopper already settled
      // at her slot while slot 0 is close behind her and still approaching.
      // Normal queue order/timing is untouched. Once aside, she stays aside
      // until slot 0 is paying — stepping back early re-blocks the lane.
      // Latch the step-aside: releasing it as soon as slot 0's z passes this
      // slot (the old condition) snapped this shopper and her parked cart
      // back into the aisle while slot 0 was still squeezing past, wedging
      // slot 0 between the counter and this cart short of the till. Stay
      // aside until slot 0 is actually paying (or gone / we advance).
      if (
        actor.checkoutSlot === 0 ||
        frontShopper === undefined ||
        frontShopper === actor ||
        frontShopper.checkoutPhase === 'paying' ||
        frontShopper.checkoutPhase === 'exiting_to_parking' ||
        frontShopper.checkoutPhase === 'parking_lot' ||
        frontShopper.checkoutPhase === 'none'
      ) {
        actor.checkoutSteppedAside = false;
      } else if (
        actor.checkoutSlot > 0 &&
        actor.checkoutPhase === 'queuing' &&
        frontShopper.checkoutPhase === 'approach_lane' &&
        frontShopper.position.z < slotZ + 0.2 &&
        Math.hypot(
          frontShopper.position.x - actor.position.x,
          frontShopper.position.z - actor.position.z,
        ) < 2.4
      ) {
        actor.checkoutSteppedAside = true;
      }
      const stepAside = actor.checkoutSteppedAside && actor.checkoutSlot > 0;
      const slotX = stepAside ? rawSlotX - 0.95 : rawSlotX;
      // Slot 0 must not snap into the pay slot while the previous shopper
      // is still exiting through it: hold at the queue head until she has
      // cleared well past the slot, or the two bodies overlap at the till.
      if (actor.checkoutSlot === 0) {
        const exitingBlocker = this.actors.some(
          (other) =>
            other !== actor &&
            other.checkoutLaneIndex === actor.checkoutLaneIndex &&
            (other.checkoutPhase === 'exiting_to_parking' ||
              other.checkoutPhase === 'parking_lot') &&
            Math.hypot(other.position.x - slotX, other.position.z - slotZ) < 1.7,
        );
        if (exitingBlocker) {
          this.steerMoveActor(
            actor,
            slotX,
            slotZ - 1.15,
            dt,
            playerPos,
            playerFloor,
            employeeNpcs,
            1,
            dialogueClearance,
          );
          return;
        }
      }
      const dist = Math.hypot(slotX - actor.position.x, slotZ - actor.position.z);
      if (dist < 0.62) {
        // Settle glide into the exact slot (body + cart), no snap.
        const targetYaw = actor.checkoutSlot === 0 ? lane.payFacingYaw : lane.queueFacingYaw;
        const step = Math.min(dist, 0.8 * dt);
        if (dist > 1e-4) {
          actor.position.x += ((slotX - actor.position.x) / dist) * step;
          actor.position.z += ((slotZ - actor.position.z) / dist) * step;
        }
        actor.facingYaw = lerpAngle(actor.facingYaw, targetYaw, Math.min(1, 6 * dt), 3 * dt);
        actor.rig.root.position.copy(actor.position);
        actor.rig.root.rotation.y = actor.facingYaw;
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
          const cartOffsetZ = actor.checkoutSlot === 0 ? 0.72 : 0.76;
          const cartTarget = new THREE.Vector3(slotX, actor.position.y, slotZ + cartOffsetZ);
          const cartDelta = cartTarget.sub(actor.cartPosition);
          const cartDist = cartDelta.length();
          if (cartDist > 1e-4) {
            actor.cartPosition.addScaledVector(cartDelta.normalize(), Math.min(cartDist, 0.9 * dt));
          }
          actor.cartGroup.position.copy(actor.cartPosition);
          actor.cartGroup.rotation.y = lerpAngle(
            actor.cartGroup.rotation.y,
            lane.queueFacingYaw,
            Math.min(1, 6 * dt),
            3 * dt,
          );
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
        if (dist <= 0.07) {
          actor.facingYaw = targetYaw;
          actor.rig.root.rotation.y = actor.facingYaw;
          if (actor.checkoutSlot === 0) {
            actor.checkoutPhase = 'paying';
            actor.checkoutPayTimer =
              lane.kind === 'self-service' ? 5.5 + Math.random() * 2 : 4.0 + Math.random();
          } else {
            actor.checkoutPhase = 'queuing';
          }
        }
        this.animateCustomer(actor, dt, dist > 0.07);
        return;
      }

      // Route cleanly through the Market Hall <-> Checkout doorway (x in [15.5..26.5] at z=14.0)
      // and always enter the checkout aisle from the north/store side so shoppers never slam
      // into showroom-south-w, clip counters/cashiers, or overtake/block shoppers ahead in line.
      let navX = slotX;
      let navZ = slotZ;
      const aheadInQueue =
        actor.checkoutSlot > 0 ? lane.queue[actor.checkoutSlot - 1] : undefined;
      const waitingForAheadToPass =
        aheadInQueue !== undefined &&
        aheadInQueue.checkoutPhase !== 'paying' &&
        aheadInQueue.position.z < slotZ + 0.6;

      if (actor.position.z < 14.35) {
        const doorX = lane.counterX < 16.5 ? 16.8 : 25.0;
        if (actor.position.x < 16.2 || actor.position.x > 25.8 || Math.abs(slotX - doorX) > 1.2) {
          navX = doorX;
          navZ = 14.8;
        }
      } else if (actor.position.z > 19.6 && Math.abs(actor.position.x - 21.0) > 1.8) {
        // On the exit side of checkout counters: step into the open central promenade (x=21) first
        navX = 21.0;
        navZ = 20.6;
      } else if (actor.position.z > 19.6) {
        // Walk north up the central promenade before entering the customer aisle from the store side
        navX = 21.0;
        navZ = 15.4;
      } else if (
        actor.position.x > lane.counterX + 0.4 &&
        actor.position.z > 15.8
      ) {
        // Well east of the checkout counter (past its east face): step north
        // to the open corridor (z=14.8) first. The +0.4 hysteresis matters:
        // a slot-0 shopper squeezed east by the queue behind her sits around
        // counterX-0.2..counterX+0.2, and bouncing her north from there
        // looped forever (north to align, south to the slot, squeezed east,
        // north again) without ever reaching the till.
        navX = actor.position.x;
        navZ = 14.8;
      } else if (
        Math.abs(actor.position.x - lane.laneX) > 0.35 &&
        (actor.position.z < 15.6 || Math.abs(actor.position.x - lane.laneX) > 1.1)
      ) {
        // Move horizontally along the open north checkout corridor (z=14.8) to
        // align cleanly with laneX — but only while still north of the queue
        // aisle or badly misaligned. Once in the aisle (z >= 15.6) a small
        // lateral offset heads straight for the slot instead of being sent
        // back north, which oscillated against queue separation pressure.
        navX = lane.laneX;
        navZ = 14.8;
      } else if (waitingForAheadToPass) {
        // Hold briefly in the north staging area until the shopper ahead moves into the aisle
        navX = lane.laneX;
        navZ = Math.min(slotZ - 1.1, 14.8);
      }

      this.steerMoveActor(actor, navX, navZ, dt, playerPos, playerFloor, employeeNpcs, 2.3, dialogueClearance);
      return;
    }

    if (actor.checkoutPhase === 'paying') {
      actor.rig.root.position.copy(actor.position);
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
        actor.cartGroup.position.copy(actor.cartPosition);
      }
      actor.facingYaw = lerpAngle(actor.facingYaw, lane.payFacingYaw, Math.min(1, 6 * dt), 3 * dt);
      actor.rig.root.rotation.y = actor.facingYaw;
      actor.checkoutPayTimer -= dt;
      actor.walkCycle += dt * 3.5;
      if (lane.kind === 'self-service') {
        // Scan-and-bag: one arm sweeps items over the scanner, head
        // checks the touchscreen between beeps.
        actor.rig.rightArm.rotation.x = -0.75 + Math.sin(actor.walkCycle * 1.4) * 0.42;
        actor.rig.leftArm.rotation.x = -0.45 + Math.cos(actor.walkCycle * 1.4) * 0.18;
        actor.rig.headGroup.rotation.y = Math.sin(actor.walkCycle * 0.7) * 0.3;
      } else {
        actor.rig.leftArm.rotation.x = -0.55 + Math.sin(actor.walkCycle) * 0.14;
        actor.rig.rightArm.rotation.x = -0.55 - Math.sin(actor.walkCycle) * 0.14;
      }
      if (actor.checkoutPayTimer <= 0) {
        // Paying finished! Advance the queue for the lane
        lane.queue.splice(0, 1);
        for (let i = 0; i < lane.queue.length; i++) {
          const waiting = lane.queue[i];
          waiting.checkoutSlot = i;
          waiting.checkoutPhase = 'approach_lane';
        }

        this.parkingExitCount++;
        if (actor.def.hasCart) {
          actor.checkoutPhase = 'exiting_to_parking';
          actor.parkingExitRoute = [[lane.laneX, 21.2], ...this.parkingExitPath];
          actor.parkingWaypointIdx = 0;
        } else {
          actor.checkoutPhase = 'none';
          actor.waypointIndex = 0;
        }
      }
      return;
    }

    if (actor.checkoutPhase === 'exiting_to_parking' || actor.checkoutPhase === 'parking_lot') {
      const [rawPx, rawPz] = actor.parkingExitRoute[actor.parkingWaypointIdx];
      const [px, pz] = this.offsetWaypointTarget(
        actor,
        rawPx,
        rawPz,
        100 + actor.parkingWaypointIdx,
      );
      const dist = Math.hypot(px - actor.position.x, pz - actor.position.z);
      if (actor.position.z >= 24.5) {
        actor.checkoutPhase = 'parking_lot';
      }
      if (dist < 0.55) {
        actor.parkingWaypointIdx++;
        if (actor.parkingWaypointIdx >= actor.parkingExitRoute.length) {
          this.parkingExitsCompleted++;
          actor.checkoutPhase = 'none';
          actor.waypointIndex = 0;
          return;
        }
      }
      this.steerMoveActor(actor, px, pz, dt, playerPos, playerFloor, employeeNpcs, 1, dialogueClearance, 'waypoint');
      return;
    }
  }

  private leaveRestaurantSeat(actor: CustomerActor): void {
    actor.seated = false;
    actor.leavingSeat = true;
    actor.rig.hips.position.y = 0.78;
    actor.rig.leftLeg.rotation.x = 0;
    actor.rig.rightLeg.rotation.x = 0;
    actor.rig.leftKnee.rotation.x = 0;
    actor.rig.rightKnee.rotation.x = 0;
    actor.rig.leftArm.rotation.x = 0;
    actor.rig.rightArm.rotation.x = 0;
    if (actor.activeSeatId) {
      this.occupiedSeats.delete(actor.activeSeatId);
      actor.activeSeatId = null;
    }
    // Glide out to the approach point in stepActor (no snap).
    actor.rig.root.position.copy(actor.position);
  }

  private stepEscalatorRide(actor: CustomerActor, dt: number, playerPos?: THREE.Vector3): void {
    const isUp = actor.escalatorPhase === 'riding_up';
    const start = actor.rideStart ?? actor.position.clone();
    const totalZ = actor.rideEndZ - start.z;
    // Ride spacing: slow if a rider/player is just ahead on the lane.
    let speed = ESCALATOR_SPEED;
    const laneX = isUp ? ESCALATOR_UP_X : ESCALATOR_DOWN_X;
    const checkAhead = (ox: number, oz: number): void => {
      if (Math.abs(ox - laneX) > 0.65) return;
      const ahead = isUp ? actor.position.z - oz : oz - actor.position.z;
      if (ahead > 0.1 && ahead < 1.25) speed = Math.min(speed, ESCALATOR_SPEED * 0.35);
    };
    for (const other of this.actors) {
      if (other !== actor && other.escalatorPhase !== 'none') {
        checkAhead(other.position.x, other.position.z);
      }
    }
    if (playerPos) checkAhead(playerPos.x, playerPos.z);

    const dzStep = THREE.MathUtils.clamp(totalZ * actor.escalatorProgress + (isUp ? -speed : speed) * dt, Math.min(0, totalZ), Math.max(0, totalZ));
    actor.escalatorProgress =
      Math.abs(totalZ) > 1e-4 ? THREE.MathUtils.clamp(dzStep / totalZ, 0, 1) : 1;
    const z = start.z + totalZ * actor.escalatorProgress;
    const xBlend = Math.min(1, actor.escalatorProgress / 0.14);
    const x = start.x + (laneX - start.x) * xBlend;
    actor.position.set(x, escalatorSurfaceY(z), z);
    if (actor.cartGroup) {
      // Cart rides the step ahead of the customer; leaving it at the
      // landing produced the black box spilling onto the exit.
      const cartZ = z + (isUp ? -0.85 : 0.85);
      actor.cartPosition.set(laneX, escalatorSurfaceY(cartZ), cartZ);
      actor.cartGroup.position.copy(actor.cartPosition);
      actor.cartGroup.rotation.y = isUp ? Math.PI : 0;
    }
    actor.facingYaw = lerpAngle(actor.facingYaw, isUp ? Math.PI : 0, Math.min(1, 4 * dt), 2.5 * dt);
    actor.rig.root.position.copy(actor.position);
    actor.rig.root.rotation.y = actor.facingYaw;
    this.collision.setDynamicActor(
      actor.def.id,
      actor.position.x,
      actor.position.y,
      actor.position.z,
      CUSTOMER_RADIUS,
      1.75,
      actor.escalatorProgress > 0.85 ? (isUp ? 2 : 1) : actor.currentFloor,
    );
    this.animateCustomer(actor, dt, false);

    if (actor.escalatorProgress >= 1) {
      // Alight exactly at the ride end, then walk the loop: no teleport.
      actor.escalatorPhase = 'none';
      actor.currentFloor = isUp ? 2 : 1;
      actor.position.y = this.getFloorY(actor.currentFloor);
      actor.escalatorTargetPhase = isUp ? 'approach_down' : 'approach_up';
      actor.waypointIndex = 0;
      actor.rideStart = null;
      actor.walkRoute = [];
      actor.walkRouteGoal = null;
      actor.loopCycles += 1;
      actor.rig.root.position.copy(actor.position);
      // Living-world routines on loop completion.
      if (
        actor.currentFloor === 2 &&
        actor.def.dynamicSeat &&
        actor.loopCycles % actor.def.dynamicSeat.visitEveryCycles === 0 &&
        !this.occupiedSeats.has(actor.def.dynamicSeat.seat.id)
      ) {
        this.occupiedSeats.add(actor.def.dynamicSeat.seat.id);
        actor.activeSeatId = actor.def.dynamicSeat.seat.id;
        actor.headingToSeat = true;
      } else if (actor.currentFloor === 1 && actor.loopCycles % 3 === 0) {
        this.assignActorToCheckout(actor);
      }
    }
  }

  /** Deterministic per-actor hash (stable across runs; no Math.random). */
  private actorHash(actor: CustomerActor): number {
    let h = 2166136261;
    for (let i = 0; i < actor.def.id.length; i++) {
      h ^= actor.def.id.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) / 4294967296;
  }

  /**
   * Per-actor offset slot around a shared waypoint point. The offset
   * direction is deterministic per actor and rotates per waypoint, and the
   * candidate is validated walkable/clear (falling back to smaller radii,
   * other directions, then the raw point) so an offset never targets
   * furniture or a wall. Cached per (floor, waypoint, point).
   */
  private offsetWaypointTarget(
    actor: CustomerActor,
    tx: number,
    tz: number,
    waypointIndex: number,
  ): [number, number] {
    const key = `${actor.currentFloor}:${waypointIndex}:${tx},${tz}`;
    if (actor.offsetTargetKey === key && actor.offsetTarget) {
      return actor.offsetTarget;
    }
    const floorY = this.getFloorY(actor.currentFloor);
    const baseAngle = this.actorHash(actor) * Math.PI * 2 + waypointIndex * 2.399963;
    let chosen: [number, number] = [tx, tz];
    outer: for (const radius of [0.42, 0.3, 0.18]) {
      for (let k = 0; k < 4; k++) {
        const angle = baseAngle + (k * Math.PI) / 2;
        const cx = tx + Math.cos(angle) * radius;
        const cz = tz + Math.sin(angle) * radius;
        const pos = new THREE.Vector3(cx, floorY, cz);
        const ok =
          actor.currentFloor === 2
            ? this.collision.isWalkablePosition(pos, CUSTOMER_RADIUS, 1.75, actor.currentFloor)
            : this.collision.isPositionClear(pos, CUSTOMER_RADIUS, 1.75);
        if (ok) {
          chosen = [cx, cz];
          break outer;
        }
      }
    }
    actor.offsetTargetKey = key;
    actor.offsetTarget = chosen;
    return chosen;
  }

  /**
   * Gentle personal-space separation for actors that are not steering
   * (browsing pause): push away from peers/employees/player inside ~0.9m,
   * resolved through world collision so nobody is pushed into furniture.
   */
  private applyPersonalSpaceSeparation(
    actor: CustomerActor,
    dt: number,
    playerPos: THREE.Vector3,
    playerFloor: FloorId,
    employeeNpcs: readonly NPCInteraction[],
  ): void {
    const PERSONAL_SPACE = 0.9;
    let pushX = 0;
    let pushZ = 0;
    const addPush = (ox: number, oz: number): void => {
      const dx = actor.position.x - ox;
      const dz = actor.position.z - oz;
      const dist = Math.hypot(dx, dz);
      if (dist >= PERSONAL_SPACE) return;
      if (dist > 1e-4) {
        const strength = (PERSONAL_SPACE - dist) / PERSONAL_SPACE;
        pushX += (dx / dist) * strength;
        pushZ += (dz / dist) * strength;
      } else {
        // Coincident: each actor breaks away in its own deterministic
        // direction instead of every actor pushing the same way.
        const angle = this.actorHash(actor) * Math.PI * 2;
        pushX += Math.cos(angle);
        pushZ += Math.sin(angle);
      }
    };
    for (const other of this.actors) {
      if (other === actor || other.currentFloor !== actor.currentFloor) continue;
      if (other.escalatorPhase !== 'none') continue;
      addPush(other.position.x, other.position.z);
    }
    for (const emp of employeeNpcs) {
      if (emp.floor !== actor.currentFloor) continue;
      const empPos = emp.getWorldPosition();
      if (Math.abs(empPos.y - actor.position.y) >= 2.0) continue;
      addPush(empPos.x, empPos.z);
    }
    if (playerFloor === actor.currentFloor) {
      addPush(playerPos.x, playerPos.z);
    }
    const pushLen = Math.hypot(pushX, pushZ);
    if (pushLen < 1e-4) return;
    const step = Math.min(0.5 * dt, 0.05) * Math.min(1, pushLen);
    const floorY = this.getFloorY(actor.currentFloor);
    const probePos = actor.position.clone();
    probePos.y = floorY;
    const resolved = this.collision.resolvePlayerMovement(
      probePos,
      new THREE.Vector3((pushX / pushLen) * step, 0, (pushZ / pushLen) * step),
      CUSTOMER_RADIUS,
      1.75,
      actor.def.id,
    );
    if (
      actor.currentFloor === 2 &&
      !this.collision.isWalkablePosition(resolved.position, CUSTOMER_RADIUS, 1.75, actor.currentFloor)
    ) {
      return;
    }
    actor.position.set(resolved.position.x, floorY, resolved.position.z);
    actor.rig.root.position.copy(actor.position);
    this.collision.setDynamicActor(
      actor.def.id,
      actor.position.x,
      actor.position.y,
      actor.position.z,
      CUSTOMER_RADIUS,
      1.75,
      actor.currentFloor,
    );
  }

  /**
   * Stall escalation shared by every steering failure mode (empty route,
   * unwalkable step, movement cancelled by separation/collision): first
   * repath, then — where the caller allows it — skip to a new target so a
   * blocked point (player standing on it, peer equilibrium, bad route)
   * can never freeze a customer for the rest of the session.
   */
  private handleStall(actor: CustomerActor, dt: number, stuckSkip: 'none' | 'waypoint' | 'seat' | 'escalator'): void {
    actor.routeStallTimer += dt;
    if (actor.routeStallTimer < 1.4) return;
    actor.routeStallTimer = 0;
    this.escalateStall(actor, stuckSkip);
  }

  /**
   * One stall escalation step: first a repath, then (second consecutive
   * escalation with no net progress in between) skip the target where the
   * caller allows it, or a deterministic sidestep where it does not
   * (checkout approach: the slot is still the goal, just break the
   * equilibrium that is holding the shopper in place).
   */
  private escalateStall(
    actor: CustomerActor,
    stuckSkip: 'none' | 'waypoint' | 'seat' | 'escalator',
  ): void {
    actor.stallEscalations += 1;
    actor.walkRoute = [];
    actor.walkRouteGoal = null;
    actor.walkRouteIdx = 0;
    actor.peerAvoidanceSides.clear();
    if (actor.stallEscalations >= 2) {
      actor.stallEscalations = 0;
      if (stuckSkip !== 'none') {
        this.skipCurrentTarget(actor, stuckSkip);
      } else {
        this.sidestepActor(actor);
      }
    }
  }

  /** Advance past the current target after repeated stalls, with a sidestep. */
  private skipCurrentTarget(actor: CustomerActor, mode: 'waypoint' | 'seat' | 'escalator'): void {
    if (mode === 'seat') {
      // Give up on the seat (blocked approach) and resume the loop; the
      // seat reservation must be released or it stays occupied forever.
      actor.headingToSeat = false;
      if (actor.activeSeatId) {
        this.occupiedSeats.delete(actor.activeSeatId);
        actor.activeSeatId = null;
      }
    } else if (mode === 'escalator') {
      // Boarding point blocked: do another loop instead of freezing there.
      actor.waypointIndex = 0;
    } else if (actor.checkoutPhase === 'exiting_to_parking' || actor.checkoutPhase === 'parking_lot') {
      actor.parkingWaypointIdx += 1;
      if (actor.parkingWaypointIdx >= actor.parkingExitRoute.length) {
        this.parkingExitsCompleted++;
        actor.checkoutPhase = 'none';
        actor.waypointIndex = 0;
      }
    } else if (actor.def.multiFloorEscalator) {
      const activeLoop =
        actor.currentFloor === 1
          ? actor.def.multiFloorEscalator.f1Loop
          : actor.def.multiFloorEscalator.f2Loop;
      // Capping at length hands over to the escalator-boarding branch.
      actor.waypointIndex = Math.min(actor.waypointIndex + 1, activeLoop.length);
    } else {
      actor.waypointIndex = (actor.waypointIndex + 1) % actor.def.waypoints.length;
    }
    actor.pauseTimer = 0;
    actor.offsetTargetKey = '';
    actor.offsetTarget = null;
    this.sidestepActor(actor);
  }

  /** Deterministic sidestep to break an equilibrium, only into a clear spot. */
  private sidestepActor(actor: CustomerActor): void {
    const floorY = this.getFloorY(actor.currentFloor);
    const baseAngle = this.actorHash(actor) * Math.PI * 2;
    for (let k = 0; k < 4; k++) {
      const angle = baseAngle + (k * Math.PI) / 2;
      const probePos = actor.position.clone();
      probePos.y = floorY;
      const resolved = this.collision.resolvePlayerMovement(
        probePos,
        new THREE.Vector3(Math.cos(angle) * 0.22, 0, Math.sin(angle) * 0.22),
        CUSTOMER_RADIUS,
        1.75,
        actor.def.id,
      );
      if (
        actor.currentFloor === 2 &&
        !this.collision.isWalkablePosition(
          resolved.position,
          CUSTOMER_RADIUS,
          1.75,
          actor.currentFloor,
        )
      ) {
        continue;
      }
      if (Math.hypot(resolved.position.x - probePos.x, resolved.position.z - probePos.z) > 0.12) {
        actor.position.set(resolved.position.x, floorY, resolved.position.z);
        actor.rig.root.position.copy(actor.position);
        break;
      }
    }
  }

  /**
   * Same-floor route on BOTH floors (floor-1 straight lines used to
   * wedge customers on escalator bodies/rails/furniture). Direct only
   * when the segment is provably walkable; grid path otherwise; if the
   * bounded grid search fails, detour via nav-graph corridor nodes.
   */
  private buildCustomerRoute(
    actor: CustomerActor,
    start: THREE.Vector3,
    goal: THREE.Vector3,
  ): THREE.Vector3[] {
    const floor = actor.currentFloor;
    if (!this.collision.isWalkablePosition(start, CUSTOMER_RADIUS, 1.75, floor)) {
      // Wedged against an escalator rail / furniture: route to the
      // nearest walkable escape point first, or every leg fails and
      // stall-skip cycles targets forever without moving.
      for (const radius of [0.25, 0.45, 0.7, 1.0, 1.4, 1.9]) {
        for (let i = 0; i < 16; i++) {
          const angle = (i / 16) * Math.PI * 2 + this.actorHash(actor);
          const escape = new THREE.Vector3(
            start.x + Math.cos(angle) * radius,
            start.y,
            start.z + Math.sin(angle) * radius,
          );
          if (this.collision.isWalkablePosition(escape, CUSTOMER_RADIUS, 1.75, floor)) {
            return [start, escape, goal];
          }
        }
      }
      return [];
    }
    if (this.collision.isWalkableSegment(start, goal, CUSTOMER_RADIUS, 1.75, floor)) {
      return [start, goal];
    }
    const direct = this.collision.findWalkPath(start, goal, CUSTOMER_RADIUS, 1.75, floor);
    if (direct.length > 0) return direct;
    const graph = getStoreNavGraph();
    const route = graph.findRoute(start, goal, {
      startFloorHint: floor,
      goalFloorHint: floor,
      allowedFloors: [floor],
      excludeStaffOnly: true,
    });
    if (route.nodes.length === 0) return [];
    const points: THREE.Vector3[] = [start];
    let from = start;
    for (const node of route.nodes) {
      const target = node.position.clone();
      target.y = start.y;
      if (Math.hypot(target.x - from.x, target.z - from.z) < 0.15) continue;
      const leg = this.collision.isWalkableSegment(from, target, CUSTOMER_RADIUS, 1.75, floor)
        ? [target]
        : this.collision.findWalkPath(from, target, CUSTOMER_RADIUS, 1.75, floor);
      if (leg.length === 0) return [];
      for (const point of leg.slice(1)) points.push(point.clone());
      if (leg.length === 1) points.push(target);
      from = target;
    }
    const lastLeg = this.collision.isWalkableSegment(from, goal, CUSTOMER_RADIUS, 1.75, floor)
      ? [goal]
      : this.collision.findWalkPath(from, goal, CUSTOMER_RADIUS, 1.75, floor);
    if (lastLeg.length === 0) return [];
    for (const point of lastLeg.slice(1)) points.push(point.clone());
    if (lastLeg.length === 1) points.push(goal);
    return points;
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
    dialogueClearance?: DialogueClearanceZone | null,
    stuckSkip: 'none' | 'waypoint' | 'seat' | 'escalator' = 'none',
  ): void {
    const floorY = this.getFloorY(actor.currentFloor);
    const actorStartPos = actor.position.clone();
    const goal = new THREE.Vector3(tx, floorY, tz);
    if (
      !actor.walkRouteGoal ||
      actor.walkRouteGoal.distanceToSquared(goal) > 1e-6 ||
      actor.walkRouteFloor !== actor.currentFloor
    ) {
      actor.walkRouteGoal = goal;
      actor.walkRouteFloor = actor.currentFloor;
      const start = new THREE.Vector3(actor.position.x, floorY, actor.position.z);
      actor.walkRoute = this.buildCustomerRoute(actor, start, goal);
      actor.walkRouteIdx = actor.walkRoute.length > 1 ? 1 : 0;
    }
    if (actor.walkRoute.length === 0) {
      // No route (goal/start unwalkable or BFS found nothing). This used
      // to freeze forever: the goal stayed cached so the route was never
      // recomputed and the stall timer below never ran.
      this.handleStall(actor, dt, stuckSkip);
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
        const pushK = Math.min(minKfirDist - kDist, 0.05);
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
          const pushC = Math.min(minCartDist - cDist, 0.05);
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
      if (
        other === actor ||
        other.currentFloor !== actor.currentFloor ||
        Math.abs(other.position.y - actor.position.y) >= 2.0 ||
        other.escalatorPhase !== 'none'
      ) {
        continue;
      }
      const sameCheckoutQueue =
        actor.checkoutPhase !== 'none' &&
        other.checkoutPhase !== 'none' &&
        actor.checkoutLaneIndex >= 0 &&
        actor.checkoutLaneIndex === other.checkoutLaneIndex;
      const pDx = actor.position.x - other.position.x;
      const pDz = actor.position.z - other.position.z;
      const pDist = Math.hypot(pDx, pDz);
      const minPeerDist = CUSTOMER_RADIUS * 2 + 0.08; // 0.76m
      if (pDist < minPeerDist) {
        const pushP = Math.min(minPeerDist - pDist, 0.05);
        // Coincident actors must not all push in the same (+X) direction;
        // each breaks away along its own deterministic heading.
        const tieAngle = this.actorHash(actor) * Math.PI * 2;
        const nx = pDist > 1e-4 ? pDx / pDist : Math.cos(tieAngle);
        const nz = pDist > 1e-4 ? pDz / pDist : Math.sin(tieAngle);
        actor.position.x += nx * pushP;
        actor.position.z += nz * pushP;
      }
      const minGap = sameCheckoutQueue
        ? 1.15
        : actor.def.hasCart || other.def.hasCart
          ? 2.15
          : 1.5;
      if (pDist > minGap + 0.5) {
        actor.peerAvoidanceSides.delete(other.def.id);
      }
      if (pDist > 1e-4 && pDist < minGap) {
        let weight = ((minGap - pDist) / minGap) * (sameCheckoutQueue ? 0.65 : 1.45);
        // Extra personal-space term inside ~0.95m so bodies spread out
        // instead of settling into a tight cluster at a shared point.
        if (!sameCheckoutQueue && pDist < 0.95) {
          weight += ((0.95 - pDist) / 0.95) * 2.2;
        }
        steerX += (pDx / pDist) * weight;
        steerZ += (pDz / pDist) * weight;
        const aheadDot = (-pDx * dirX - pDz * dirZ) / pDist;
        // Queue inversion: slots are assigned before arrival, so a later-slot
        // shopper can reach her slot first and stand in slot 0's path. Without
        // a lateral detour, forward steering and same-queue repulsion cancel
        // out and the lane deadlocks for the rest of the session. Let slot 0
        // (only) step around a queued higher-slot peer.
        const mustPassQueuedPeer =
          sameCheckoutQueue &&
          actor.checkoutSlot === 0 &&
          other.checkoutSlot > 0 &&
          other.checkoutPhase === 'queuing';
        if ((!sameCheckoutQueue || mustPassQueuedPeer) && aheadDot > 0.15) {
          let side = actor.peerAvoidanceSides.get(other.def.id);
          if (side === undefined) {
            const cross = dirX * pDz - dirZ * pDx;
            side =
              Math.abs(cross) > 0.08
                ? cross < 0
                  ? -1
                  : 1
                : actor.def.id < other.def.id
                  ? -1
                  : 1;
            actor.peerAvoidanceSides.set(other.def.id, side);
          }
          const lateralWeight = ((minGap - pDist) / minGap) * 1.35;
          steerX += -dirZ * side * lateralWeight;
          steerZ += dirX * side * lateralWeight;
          if (pDist < minGap * 0.7) {
            speedFactor = Math.min(speedFactor, 0.65);
          }
        }
        if (!sameCheckoutQueue && pDist < minGap * 0.65 && other.def.id < actor.def.id) {
          speedFactor = Math.min(speedFactor, 0.35);
        }
      }
      if (other.cartGroup && !sameCheckoutQueue) {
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
      if (
        emp.floor !== actor.currentFloor ||
        Math.abs(emp.getWorldPosition().y - actor.position.y) >= 2.0
      ) {
        continue;
      }
      const empPos = emp.getWorldPosition();
      const eDx = actor.position.x - empPos.x;
      const eDz = actor.position.z - empPos.z;
      const eDist = Math.hypot(eDx, eDz);
      const minEmpDist = CUSTOMER_RADIUS + 0.44; // 0.78m hard non-overlap
      if (eDist < minEmpDist) {
        const pushE = Math.min(minEmpDist - eDist, 0.05);
        const nx = eDist > 1e-4 ? eDx / eDist : 1;
        const nz = eDist > 1e-4 ? eDz / eDist : 0;
        actor.position.x += nx * pushE;
        actor.position.z += nz * pushE;
      }
      const avoidEmpRadius = actor.cartGroup ? 2.1 : 1.75;
      if (eDist > 1e-4 && eDist < avoidEmpRadius) {
        const nx = eDx / eDist;
        const nz = eDz / eDist;
        const aheadDot = -nx * dirX - nz * dirZ;
        const push = ((avoidEmpRadius - eDist) / avoidEmpRadius) * 2.4;
        steerX += nx * push;
        steerZ += nz * push;
        if (aheadDot > 0.35) {
          // Smooth lateral detour around stationary/talking NPCs instead of pushing through them
          const tangentSide = (-nz * dirX + nx * dirZ) >= 0 ? 1 : -1;
          const tangentWeight = ((avoidEmpRadius - eDist) / avoidEmpRadius) * 1.6;
          steerX += -nz * tangentSide * tangentWeight;
          steerZ += nx * tangentSide * tangentWeight;
        }
        if (eDist < 1.15 && aheadDot > 0.25) {
          speedFactor = Math.min(speedFactor, 0.4);
        }
      }
      if (actor.cartGroup) {
        const ceDx = actor.cartPosition.x - empPos.x;
        const ceDz = actor.cartPosition.z - empPos.z;
        const ceDist = Math.hypot(ceDx, ceDz);
        if (ceDist > 1e-4 && ceDist < 1.35) {
          steerX += (ceDx / ceDist) * 1.6;
          steerZ += (ceDz / ceDist) * 1.6;
          if (ceDist < 0.95) {
            speedFactor = Math.min(speedFactor, 0.3);
          }
        }
      }
    }

    if (dialogueClearance && dialogueClearance.floor === actor.currentFloor) {
      const avoidRadius = dialogueClearance.radius + (actor.cartGroup ? 1.1 : 0.85);
      for (const center of dialogueClearance.centers) {
        const cDx = actor.position.x - center.x;
        const cDz = actor.position.z - center.z;
        const cDist = Math.hypot(cDx, cDz);
        if (cDist > 1e-4 && cDist < avoidRadius) {
          const nx = cDx / cDist;
          const nz = cDz / cDist;
          const aheadDot = -nx * dirX - nz * dirZ;
          const push = ((avoidRadius - cDist) / avoidRadius) * 2.8;
          steerX += nx * push;
          steerZ += nz * push;
          if (aheadDot > 0.2) {
            const tangentSide = (-nz * dirX + nx * dirZ) >= 0 ? 1 : -1;
            steerX += -nz * tangentSide * 1.5;
            steerZ += nx * tangentSide * 1.5;
          }
        }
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

    // Smooth steering direction (faster response when stopped dead
    // ahead) and ease speed in/out; slow on final arrival.
    const alpha = speedFactor === 0 ? Math.min(1, dt * 14) : Math.min(1, dt * 7);
    actor.steerDirX += (steerX - actor.steerDirX) * alpha;
    actor.steerDirZ += (steerZ - actor.steerDirZ) * alpha;
    const smoothLen = Math.hypot(actor.steerDirX, actor.steerDirZ);
    if (smoothLen > 1e-4) {
      steerX = actor.steerDirX / smoothLen;
      steerZ = actor.steerDirZ / smoothLen;
    }
    const goalDistNow = Math.hypot(tx - actor.position.x, tz - actor.position.z);
    let targetSpeed = actor.effectiveSpeed * speedFactor * speedMultiplier;
    if (goalDistNow < 1.1) targetSpeed *= Math.max(0.4, goalDistNow / 1.1);
    const accel = targetSpeed > actor.speedCur ? 2.6 : 3.4;
    actor.speedCur += THREE.MathUtils.clamp(targetSpeed - actor.speedCur, -accel * dt, accel * dt);
    const stepDist = actor.speedCur * dt;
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
      this.collision.isWalkablePosition(probePos, CUSTOMER_RADIUS, 1.75, actor.currentFloor) &&
      !this.collision.isWalkablePosition(resolved.position, CUSTOMER_RADIUS, 1.75, actor.currentFloor)
    ) {
      // Corner-pocket slide attempts before declaring a stall.
      let slid: THREE.Vector3 | null = null;
      const attempts: Array<[number, number]> = [
        [desiredDelta.x, 0],
        [0, desiredDelta.z],
        [desiredDelta.x * 0.5, desiredDelta.z * 0.5],
        [-desiredDelta.z, desiredDelta.x],
        [desiredDelta.z, -desiredDelta.x],
      ];
      for (const [ax, az] of attempts) {
        if (Math.hypot(ax, az) < 1e-4) continue;
        const cand = this.collision.resolvePlayerMovement(
          probePos,
          new THREE.Vector3(ax, 0, az),
          CUSTOMER_RADIUS,
          1.75,
          actor.def.id,
        );
        if (
          this.collision.isWalkablePosition(cand.position, CUSTOMER_RADIUS, 1.75, actor.currentFloor) &&
          cand.position.distanceTo(probePos) > 0.004
        ) {
          slid = cand.position;
          break;
        }
      }
      if (!slid) {
        this.handleStall(actor, dt, stuckSkip);
        this.animateCustomer(actor, dt, false);
        return;
      }
      resolved.position.copy(slid);
    }
    actor.position.x = resolved.position.x;
    actor.position.z = resolved.position.z;
    actor.position.y = floorY;

    // Post-movement safety net: never overlap an employee/talking NPC or enter an active dialogue clearance zone
    for (const emp of employeeNpcs) {
      if (
        emp.floor !== actor.currentFloor ||
        Math.abs(emp.getWorldPosition().y - actor.position.y) >= 2.0
      ) {
        continue;
      }
      const empPos = emp.getWorldPosition();
      const eDx = actor.position.x - empPos.x;
      const eDz = actor.position.z - empPos.z;
      const eDist = Math.hypot(eDx, eDz);
      const minEmpDist = CUSTOMER_RADIUS + 0.42;
      if (eDist < minEmpDist) {
        const nx = eDist > 1e-4 ? eDx / eDist : 1;
        const nz = eDist > 1e-4 ? eDz / eDist : 0;
        const push = Math.min(minEmpDist - eDist, 0.06);
        actor.position.x += nx * push;
        actor.position.z += nz * push;
      }
    }

    if (dialogueClearance && dialogueClearance.floor === actor.currentFloor) {
      for (const center of dialogueClearance.centers) {
        const cDx = actor.position.x - center.x;
        const cDz = actor.position.z - center.z;
        const cDist = Math.hypot(cDx, cDz);
        if (cDist < dialogueClearance.radius) {
          const nx = cDist > 1e-4 ? cDx / cDist : 1;
          const nz = cDist > 1e-4 ? cDz / cDist : 0;
          const push = Math.min(dialogueClearance.radius - cDist, 0.06);
          actor.position.x += nx * push;
          actor.position.z += nz * push;
        }
      }
    }

    for (const other of this.actors) {
      if (other === actor || other.currentFloor !== actor.currentFloor || other.seated) continue;
      const dx = actor.position.x - other.position.x;
      const dz = actor.position.z - other.position.z;
      const dist = Math.hypot(dx, dz);
      const minDist = CUSTOMER_RADIUS + CUSTOMER_RADIUS + 0.06;
      if (dist > 1e-4 && dist < minDist) {
        const push = Math.min(minDist - dist, 0.06);
        actor.position.x += (dx / dist) * push;
        actor.position.z += (dz / dist) * push;
      } else if (dist <= 1e-4) {
        actor.position.z += 0.06;
      }
      if (other.cartGroup) {
        const cdx = actor.position.x - other.cartPosition.x;
        const cdz = actor.position.z - other.cartPosition.z;
        const cdist = Math.hypot(cdx, cdz);
        const cartMinDist = CUSTOMER_RADIUS + 0.42 + 0.06;
        if (cdist > 1e-4 && cdist < cartMinDist) {
          const push = Math.min(cartMinDist - cdist, 0.06);
          actor.position.x += (cdx / cdist) * push;
          actor.position.z += (cdz / cdist) * push;
        }
      }
    }

    if (
      probePos.distanceToSquared(actorStartPos) > 1e-8 ||
      actor.position.distanceToSquared(resolved.position) > 1e-8
    ) {
      const safetyDelta = actor.position.clone().sub(actorStartPos);
      safetyDelta.y = 0;
      const safetyResolved = this.collision.resolvePlayerMovement(
        actorStartPos,
        safetyDelta,
        CUSTOMER_RADIUS,
        1.75,
        actor.def.id,
        undefined,
        true,
      );
      const safetyPositionClear = this.collision.isPositionClear(
        safetyResolved.position,
        CUSTOMER_RADIUS,
        1.75,
        [actor.def.id],
      );
      if (
        safetyPositionClear &&
        (actor.currentFloor !== 2 ||
          this.collision.isWalkablePosition(
            safetyResolved.position,
            CUSTOMER_RADIUS,
            1.75,
            actor.currentFloor,
          ))
      ) {
        actor.position.set(safetyResolved.position.x, floorY, safetyResolved.position.z);
      } else {
        actor.position.copy(actorStartPos);
      }
    }

    const actualMoveX = actor.position.x - probePos.x;
    const actualMoveZ = actor.position.z - probePos.z;
    const actualSpeed = Math.hypot(actualMoveX, actualMoveZ) / Math.max(dt, 1e-4);

    const desiredYaw = Math.atan2(steerX, steerZ);
    actor.facingYaw = lerpAngle(actor.facingYaw, desiredYaw, Math.min(1, 5.0 * dt), 3.0 * dt);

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
        Math.min(1, 6.5 * dt),
        3.0 * dt,
      );
    }

    for (const other of this.actors) {
      if (other === actor || !actor.cartGroup || other.currentFloor !== actor.currentFloor) continue;
      if (other.cartGroup) {
        const dx = actor.cartPosition.x - other.cartPosition.x;
        const dz = actor.cartPosition.z - other.cartPosition.z;
        const dist = Math.hypot(dx, dz);
        const minDist = 0.84;
        if (dist > 1e-4 && dist < minDist) {
          const push = Math.min(minDist - dist, 0.06);
          actor.cartPosition.x += (dx / dist) * push;
          actor.cartPosition.z += (dz / dist) * push;
        }
      }
    }

    const movedDist = Math.hypot(
      actor.position.x - actorStartPos.x,
      actor.position.z - actorStartPos.z,
    );
    if (movedDist < Math.max(0.01, stepDist * 0.3)) {
      // Barely moved despite wanting to (separation equilibrium, blocked
      // corridor, player standing on the target): escalate repath -> skip.
      this.handleStall(actor, dt, stuckSkip);
    } else {
      actor.routeStallTimer = 0;
      // NOTE: stallEscalations is deliberately not reset here. Oscillating
      // ±5cm in an avoidance equilibrium counts as "moved" every step and
      // used to wipe the escalation count forever; only net displacement
      // from the progress anchor (below) proves real progress.
    }

    // Net-progress watchdog: steering for seconds without actually getting
    // anywhere (goal still far away) is a stall even if every individual
    // step jittered. Holding near the goal (queue staging, arrival) is
    // legitimate and simply re-anchors.
    const goalDist = Math.hypot(tx - actor.position.x, tz - actor.position.z);
    if (!actor.progressAnchor || goalDist <= 1.2) {
      actor.progressAnchor = actor.position.clone();
      actor.progressTimer = 0;
    } else if (
      Math.hypot(
        actor.position.x - actor.progressAnchor.x,
        actor.position.z - actor.progressAnchor.z,
      ) > 0.45
    ) {
      actor.progressAnchor.copy(actor.position);
      actor.progressTimer = 0;
      actor.stallEscalations = 0;
    } else {
      actor.progressTimer += dt;
      if (actor.progressTimer >= 4.5) {
        actor.progressAnchor.copy(actor.position);
        actor.progressTimer = 0;
        this.escalateStall(actor, stuckSkip);
      }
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
    actor.rig.leftKnee.rotation.x = 1.25;
    actor.rig.rightKnee.rotation.x = 1.25;
    // Eating: fork arm cycles plate-to-mouth, other arm steadies tray.
    const bite = Math.sin(actor.walkCycle * 1.6 + actor.headSwayPhase);
    actor.rig.rightArm.rotation.x = -0.85 + Math.max(0, bite) * 0.55;
    actor.rig.leftArm.rotation.x = -0.62 + Math.sin(actor.walkCycle * 0.7) * 0.05;
    actor.rig.headGroup.rotation.y = Math.sin(actor.walkCycle) * 0.22;
    actor.rig.headGroup.rotation.x = 0.12 + Math.max(0, bite) * 0.1;
  }

  private animateCustomer(actor: CustomerActor, dt: number, moving: boolean): void {
    actor.rig.hips.position.y = 0.78;
    // Clear any shock-pose residue (arm splay / head tilt) as routines resume.
    actor.rig.leftArm.rotation.z *= Math.max(0, 1 - dt * 8);
    actor.rig.rightArm.rotation.z *= Math.max(0, 1 - dt * 8);
    actor.rig.headGroup.rotation.x *= Math.max(0, 1 - dt * 8);
    actor.rig.headGroup.rotation.z *= Math.max(0, 1 - dt * 8);
    if (moving) {
      actor.walkCycle += dt * (actor.effectiveSpeed * 3.6);
      const swing = Math.sin(actor.walkCycle) * 0.42;
      actor.rig.leftLeg.rotation.x = swing;
      actor.rig.rightLeg.rotation.x = -swing;
      actor.rig.leftKnee.rotation.x = Math.max(0, -Math.cos(actor.walkCycle)) * 0.4;
      actor.rig.rightKnee.rotation.x = Math.max(0, Math.cos(actor.walkCycle)) * 0.4;
      if (actor.cartGroup) {
        actor.rig.leftArm.rotation.x = -0.82 + Math.sin(actor.walkCycle * 2) * 0.04;
        actor.rig.rightArm.rotation.x = -0.82 + Math.sin(actor.walkCycle * 2) * 0.04;
      } else {
        actor.rig.leftArm.rotation.x = -swing * 0.65;
        actor.rig.rightArm.rotation.x = swing * 0.65;
      }
      actor.rig.headGroup.rotation.y =
        Math.sin(actor.walkCycle * actor.headSwayFreq + actor.headSwayPhase) * 0.08;
      return;
    }

    const blend = Math.min(1, dt * 8);
    actor.walkCycle += dt * (1.15 + actor.headSwayFreq * 0.6);
    actor.rig.leftLeg.rotation.x *= 1 - blend;
    actor.rig.rightLeg.rotation.x *= 1 - blend;
    actor.rig.leftKnee.rotation.x *= 1 - blend;
    actor.rig.rightKnee.rotation.x *= 1 - blend;
    if (actor.cartGroup) {
      actor.rig.leftArm.rotation.x = THREE.MathUtils.lerp(actor.rig.leftArm.rotation.x, -0.58, blend);
      actor.rig.rightArm.rotation.x = THREE.MathUtils.lerp(actor.rig.rightArm.rotation.x, -0.58, blend);
    } else {
      actor.rig.leftArm.rotation.x *= 1 - blend;
      actor.rig.rightArm.rotation.x *= 1 - blend;
    }
    actor.rig.headGroup.rotation.y =
      Math.sin(actor.walkCycle + actor.headSwayPhase) * 0.26;
  }
}
