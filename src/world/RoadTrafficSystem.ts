import * as THREE from 'three';
import { createDrivableCarModel, type DrivableCarRig } from '../assets/vehicles/DrivableCarModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager } from './CollisionManager';

export type CarBehavior = 'through' | 'arriving' | 'parked' | 'leaving';
export type TrafficLaneId =
  | 'boulevard_eastbound'
  | 'boulevard_westbound'
  | 'connector_southbound'
  | 'connector_northbound'
  | 'parking_lot';

interface ControlPoint {
  x: number;
  z: number;
  fillet?: number;
  speedLimit?: number;
}

interface PathSample {
  x: number;
  z: number;
  s: number;
  yaw: number;
  curvature: number;
  speedLimit: number;
}

interface PathStage {
  samples: PathSample[];
  totalLength: number;
  reverse: boolean;
  pauseAfterSec: number;
}

interface MaterialFadeEntry {
  material: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
  baseDepthWrite: boolean;
  isBeam: boolean;
}

interface TrafficCar {
  readonly id: string;
  readonly colliderId: string;
  readonly rig: DrivableCarRig;
  readonly bodyMeshes: THREE.Mesh[];
  readonly fadeEntries: MaterialFadeEntry[];
  behavior: CarBehavior;
  lane: TrafficLaneId;
  x: number;
  z: number;
  yaw: number;
  dir: 1 | -1;
  targetSpeed: number;
  currentSpeed: number;
  steerAngle: number;
  active: boolean;
  respawnIn: number;
  parkTimer: number;
  shiftPauseTimer: number;
  waitTimer: number;
  holdTimer: number;
  lotDrivewayX: number;
  assignedSpotId: string | null;
  stages: PathStage[];
  stageIndex: number;
  stageDist: number;
  currentOpacity: number;
}

interface ParkingSpot {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly drivewayX: number;
  readonly reverseExitX: number;
  occupiedBy: string | null;
}

export interface TrafficCarStateSnapshot {
  id: string;
  behavior: CarBehavior;
  lane: TrafficLaneId;
  position: THREE.Vector3;
  yaw: number;
  opacity: number;
  moving: boolean;
}

const HALF_EXTENTS = new THREE.Vector3(0.9, 0.78, 2.07);
const WHEEL_RADIUS = 0.33;
const WHEELBASE = 2.56;
const POOL_SIZE = 8;
const HIDDEN_Y = -40;

// Main East-West Boulevard (z = 62..72, yellow centerline at z = 67.0)
// Visual asphalt extends cleanly from x = -34..94; cars are 100% opaque across [-20..80]
// and fade smoothly ONLY far past the parking lot edges ([-30..-20] and [80..90]).
export const BOULEVARD_CENTERLINE_Z = 67.0;
export const BOULEVARD_WESTBOUND_Z = 64.5; // North side of centerline, heading -X (yaw = -PI/2)
export const BOULEVARD_EASTBOUND_Z = 69.5; // South side of centerline, heading +X (yaw = +PI/2)
export const BOULEVARD_MIN_X = -30.0;
export const BOULEVARD_MAX_X = 90.0;
export const BOULEVARD_FADE_MARGIN = 10.0;

// North-South Connector Road (x = 45..56, yellow centerline at x = 50.5, z = 74..90.4)
const CONNECTOR_SOUTHBOUND_X = 47.75; // Centered in West lane [45.0..50.5], heading +Z (yaw = 0)
const CONNECTOR_NORTHBOUND_X = 53.25; // Centered in East lane [50.5..56.0], heading -Z (yaw = PI)

// Residential Street at south end of connector (z = 90.4..96.6, centerline z = 93.5)
const RESIDENTIAL_WESTBOUND_Z = 91.95;
const RESIDENTIAL_EASTBOUND_Z = 95.05;
const RESIDENTIAL_MIN_X = 20.5;
const RESIDENTIAL_MAX_X = 81.5;
const RESIDENTIAL_FADE_MARGIN = 5.5;

const LOT_SOUTH_AISLE_Z = 59.35;
const LOT_TURN_ABORT_SEC = 2.7;
const YIELD_TIMEOUT_SEC = 3.0;
const STALL_TIMEOUT_SEC = 5.0;
const MERGE_HOLD_Z = 61.15;
const SAME_LANE_HALF_WIDTH = 2.15;
const FOLLOW_LOOKAHEAD = 8.0;

function normalizeAngle(angle: number): number {
  let a = angle % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return a;
}

function lerpAngle(from: number, to: number, t: number): number {
  return normalizeAngle(from + normalizeAngle(to - from) * Math.min(1, Math.max(0, t)));
}

/**
 * Builds a C1-smooth, arc-length-sampled path from polyline control points by replacing
 * every interior corner with a quadratic Bézier fillet curve.
 * Cars moving along this path always face the exact curve tangent (zero sideways crab-walking).
 */
function buildSmoothStage(
  controlPoints: readonly ControlPoint[],
  defaultSpeed: number,
  reverse = false,
  pauseAfterSec = 0,
): PathStage {
  const dense: Array<{ x: number; z: number; speedLimit: number }> = [];
  const n = controlPoints.length;
  if (n < 2) {
    const p = controlPoints[0] ?? { x: 0, z: 0 };
    return {
      samples: [{ x: p.x, z: p.z, s: 0, yaw: 0, curvature: 0, speedLimit: defaultSpeed }],
      totalLength: 0,
      reverse,
      pauseAfterSec,
    };
  }

  const pushPoint = (x: number, z: number, speedLimit: number): void => {
    const last = dense[dense.length - 1];
    if (last && Math.hypot(x - last.x, z - last.z) < 0.05) return;
    dense.push({ x, z, speedLimit });
  };

  const sampleLine = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    speedA: number,
    speedB: number,
  ): void => {
    const len = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(len / 0.45));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pushPoint(ax + (bx - ax) * t, az + (bz - az) * t, speedA + (speedB - speedA) * t);
    }
  };

  // Precompute entry/exit fillet points at every interior vertex
  const cornerStart: Array<{ x: number; z: number }> = [];
  const cornerEnd: Array<{ x: number; z: number }> = [];

  for (let i = 1; i < n - 1; i++) {
    const prev = controlPoints[i - 1];
    const curr = controlPoints[i];
    const next = controlPoints[i + 1];

    const v1x = prev.x - curr.x;
    const v1z = prev.z - curr.z;
    const len1 = Math.hypot(v1x, v1z);

    const v2x = next.x - curr.x;
    const v2z = next.z - curr.z;
    const len2 = Math.hypot(v2x, v2z);

    const reqFillet = curr.fillet ?? 3.0;
    const maxFillet = Math.min(len1 * 0.46, len2 * 0.46, reqFillet);

    if (len1 > 0.1 && len2 > 0.1 && maxFillet > 0.15) {
      cornerStart[i] = {
        x: curr.x + (v1x / len1) * maxFillet,
        z: curr.z + (v1z / len1) * maxFillet,
      };
      cornerEnd[i] = {
        x: curr.x + (v2x / len2) * maxFillet,
        z: curr.z + (v2z / len2) * maxFillet,
      };
    } else {
      cornerStart[i] = { x: curr.x, z: curr.z };
      cornerEnd[i] = { x: curr.x, z: curr.z };
    }
  }

  let curX = controlPoints[0].x;
  let curZ = controlPoints[0].z;
  let curSpeed = controlPoints[0].speedLimit ?? defaultSpeed;

  for (let i = 1; i < n - 1; i++) {
    const curr = controlPoints[i];
    const cStart = cornerStart[i];
    const cEnd = cornerEnd[i];
    const cornerSpeed = curr.speedLimit ?? defaultSpeed;

    sampleLine(curX, curZ, cStart.x, cStart.z, curSpeed, cornerSpeed);

    // Sample quadratic Bézier (cStart -> curr -> cEnd)
    const arcChord =
      Math.hypot(curr.x - cStart.x, curr.z - cStart.z) +
      Math.hypot(cEnd.x - curr.x, cEnd.z - curr.z);
    const arcSteps = Math.max(4, Math.ceil(arcChord / 0.35));
    for (let k = 1; k <= arcSteps; k++) {
      const t = k / arcSteps;
      const omt = 1 - t;
      const bx = omt * omt * cStart.x + 2 * omt * t * curr.x + t * t * cEnd.x;
      const bz = omt * omt * cStart.z + 2 * omt * t * curr.z + t * t * cEnd.z;
      pushPoint(bx, bz, cornerSpeed);
    }

    curX = cEnd.x;
    curZ = cEnd.z;
    curSpeed = cornerSpeed;
  }

  const endPt = controlPoints[n - 1];
  sampleLine(curX, curZ, endPt.x, endPt.z, curSpeed, endPt.speedLimit ?? defaultSpeed);

  // Compute cumulative arc length, exact tangent yaw, and curvature-aware speed limit
  const samples: PathSample[] = [];
  let accumS = 0;

  for (let i = 0; i < dense.length; i++) {
    const p = dense[i];
    if (i > 0) {
      accumS += Math.hypot(p.x - dense[i - 1].x, p.z - dense[i - 1].z);
    }
    const prev = dense[Math.max(0, i - 1)];
    const next = dense[Math.min(dense.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const travelYaw = Math.hypot(dx, dz) > 1e-5 ? Math.atan2(dx, dz) : 0;
    const yaw = normalizeAngle(reverse ? travelYaw + Math.PI : travelYaw);

    samples.push({
      x: p.x,
      z: p.z,
      s: accumS,
      yaw,
      curvature: 0,
      speedLimit: p.speedLimit,
    });
  }

  for (let i = 0; i < samples.length; i++) {
    const prev = samples[Math.max(0, i - 1)];
    const next = samples[Math.min(samples.length - 1, i + 1)];
    const ds = Math.max(0.05, next.s - prev.s);
    const dYaw = normalizeAngle(next.yaw - prev.yaw);
    const curvature = dYaw / ds;
    samples[i].curvature = curvature;

    // Naturally slow through tight curves so turning cars feel weighty and grounded
    const absCurv = Math.abs(curvature);
    if (absCurv > 0.04) {
      const curveCap = Math.max(reverse ? 1.8 : 2.6, 2.5 / Math.sqrt(absCurv));
      samples[i].speedLimit = Math.min(samples[i].speedLimit, curveCap);
    }
  }

  return {
    samples,
    totalLength: accumS,
    reverse,
    pauseAfterSec,
  };
}

function sampleStageAt(
  stage: PathStage,
  dist: number,
): { x: number; z: number; yaw: number; curvature: number; speedLimit: number } {
  const { samples } = stage;
  if (samples.length === 1 || dist <= 0) {
    const s0 = samples[0];
    return {
      x: s0.x,
      z: s0.z,
      yaw: s0.yaw,
      curvature: s0.curvature,
      speedLimit: s0.speedLimit,
    };
  }
  if (dist >= stage.totalLength) {
    const last = samples[samples.length - 1];
    return {
      x: last.x,
      z: last.z,
      yaw: last.yaw,
      curvature: 0,
      speedLimit: last.speedLimit,
    };
  }

  // Binary search for segment containing dist
  let lo = 0;
  let hi = samples.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].s <= dist) lo = mid;
    else hi = mid;
  }

  const a = samples[lo];
  const b = samples[hi];
  const segLen = Math.max(1e-5, b.s - a.s);
  const t = (dist - a.s) / segLen;
  return {
    x: a.x + (b.x - a.x) * t,
    z: a.z + (b.z - a.z) * t,
    yaw: lerpAngle(a.yaw, b.yaw, t),
    curvature: a.curvature + (b.curvature - a.curvature) * t,
    speedLimit: a.speedLimit + (b.speedLimit - a.speedLimit) * t,
  };
}

/**
 * Realistic two-way road & parking lot traffic system:
 * - Cars follow smooth arc-length Bézier-filleted curves so forward heading always matches travel
 *   direction (zero sideways crab-walking, zero 180-degree snaps).
 * - Two-way Eastbound (+X, z=69.5) and Westbound (-X, z=64.5) boulevard lanes on proper sides
 *   of the yellow centerline (z=67.0), plus centered two-way Connector and Residential Street lanes.
 * - Arriving and leaving parking-lot cars use clean Row C bay centers via open driveways with
 *   realistic two-stage reverse-out + forward-merge maneuvers and cross-traffic yielding.
 * - Spinning wheels, steered front wheels, dynamic brake lights, night-only subtle headlight beams,
 *   and horizon-only fading far beyond the parking lot edges.
 */
export class RoadTrafficSystem {
  readonly group = new THREE.Group();
  private readonly cars: TrafficCar[] = [];
  private readonly collision: CollisionManager;
  private readonly palette: MaterialPalette;
  private spawnCooldown = 1.6;
  private nightFactor = 0;

  // All spots sit DEAD CENTER inside Row C painted parking bays (lines at 4,8,12,30,34,38,42),
  // facing nose-in North (yaw = PI), clear of all static cars, lamps, barriers, and suspects.
  private readonly parkingSpots: ParkingSpot[] = [
    { id: 'spot-1', x: 32.0, z: 54.6, yaw: Math.PI, drivewayX: 32.75, reverseExitX: 28.4, occupiedBy: null },
    { id: 'spot-2', x: 40.0, z: 54.6, yaw: Math.PI, drivewayX: 32.75, reverseExitX: 43.6, occupiedBy: null },
    { id: 'spot-3', x: 10.0, z: 54.6, yaw: Math.PI, drivewayX: 10.5, reverseExitX: 6.4, occupiedBy: null },
  ];

  constructor(palette: MaterialPalette, collision: CollisionManager) {
    this.collision = collision;
    this.palette = palette;
    this.group.name = 'RoadTraffic';

    for (let i = 0; i < POOL_SIZE; i++) {
      this.cars.push(this.createPooledCar(`traffic-${i}`));
    }

    // Two-way main boulevard traffic (100% opaque across the entire parking lot viewing corridor)
    this.activateBoulevardCar(this.cars[0], -1, 34.0, 6.0);
    this.activateBoulevardCar(this.cars[1], 1, 18.0, 6.2);

    // Connector road southbound car turning onto residential street
    this.activateConnectorCar(this.cars[2], 1, 77.5);

    // Initial parked visitor car centered cleanly inside Row C bay (x=32.0 between lines 30 & 34)
    this.activateParkedCar(this.cars[3], this.parkingSpots[0]);
  }

  getCars(): readonly { id: string; position: THREE.Vector3; moving: boolean }[] {
    return this.cars
      .filter((car) => car.active)
      .map((car) => ({
        id: car.id,
        position: new THREE.Vector3(car.x, 0, car.z),
        moving: car.behavior !== 'parked',
      }));
  }

  getCarStates(): readonly TrafficCarStateSnapshot[] {
    return this.cars
      .filter((car) => car.active)
      .map((car) => ({
        id: car.id,
        behavior: car.behavior,
        lane: car.lane,
        position: new THREE.Vector3(car.x, 0, car.z),
        yaw: car.yaw,
        opacity: car.currentOpacity,
        moving: car.behavior !== 'parked',
      }));
  }

  update(dt: number, playerPos: THREE.Vector3, nightFactor = 0): void {
    if (dt <= 0) return;
    this.nightFactor = Math.max(0, Math.min(1, nightFactor));

    this.spawnCooldown -= dt;
    if (this.spawnCooldown <= 0) {
      this.spawnCooldown = 2.6 + Math.random() * 2.8;
      this.trySpawnNextCar();
    }

    for (const car of this.cars) {
      if (!car.active) {
        car.respawnIn = Math.max(0, car.respawnIn - dt);
        continue;
      }

      this.updateCarLifecycle(car, dt, playerPos);
    }
  }

  private trySpawnNextCar(): void {
    const idle = this.cars.find((c) => !c.active && c.respawnIn <= 0);
    if (!idle) return;

    const openSpot = this.parkingSpots.find((s) => !s.occupiedBy);
    const activeLotMovers = this.cars.filter(
      (c) => c.active && (c.behavior === 'arriving' || c.behavior === 'leaving'),
    ).length;

    // Unhurried, realistic visitor rate: at most 1 arriving/leaving car at a time so driveways never jam
    if (openSpot && activeLotMovers === 0 && Math.random() < 0.24) {
      const fromEast = Math.random() < 0.5;
      const startX = fromEast ? BOULEVARD_MAX_X : BOULEVARD_MIN_X;
      const laneZ = fromEast ? BOULEVARD_WESTBOUND_Z : BOULEVARD_EASTBOUND_Z;
      const drivewayBusy = this.cars.some(
        (c) =>
          c.active &&
          c.z > 60.5 &&
          c.z < 72.0 &&
          (Math.abs(c.x - 32.75) < 9.0 || Math.abs(c.x - 10.5) < 9.0),
      );
      if (!drivewayBusy && !this.isSpawnAreaBusy(startX, laneZ, 13.0)) {
        this.activateArrivingCar(idle, openSpot, fromEast ? -1 : 1);
        return;
      }
    }

    // ~24% chance to spawn connector-to-boulevard / residential-street traffic
    if (Math.random() < 0.24) {
      const goingSouth = Math.random() < 0.5;
      if (goingSouth) {
        const startX = BOULEVARD_MIN_X;
        if (!this.isSpawnAreaBusy(startX, BOULEVARD_EASTBOUND_Z, 12.0)) {
          this.activateConnectorCar(idle, 1);
          return;
        }
      } else {
        const startX = RESIDENTIAL_MAX_X;
        if (!this.isSpawnAreaBusy(startX, RESIDENTIAL_WESTBOUND_Z, 12.0)) {
          this.activateConnectorCar(idle, -1);
          return;
        }
      }
    }

    // Main boulevard two-way through-traffic: balance eastbound and westbound lanes
    const eastCount = this.cars.filter(
      (c) => c.active && c.lane === 'boulevard_eastbound',
    ).length;
    const westCount = this.cars.filter(
      (c) => c.active && c.lane === 'boulevard_westbound',
    ).length;
    const dir: 1 | -1 =
      eastCount < westCount ? 1 : westCount < eastCount ? -1 : Math.random() < 0.5 ? 1 : -1;
    const startX = dir > 0 ? BOULEVARD_MIN_X : BOULEVARD_MAX_X;
    const laneZ = dir > 0 ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
    if (!this.isSpawnAreaBusy(startX, laneZ, 14.0)) {
      this.activateBoulevardCar(idle, dir, startX);
    }
  }

  private isSpawnAreaBusy(x: number, z: number, minDist: number): boolean {
    return this.cars.some(
      (c) => c.active && Math.hypot(c.x - x, c.z - z) < minDist,
    );
  }

  private updateCarLifecycle(car: TrafficCar, dt: number, playerPos: THREE.Vector3): void {
    switch (car.behavior) {
      case 'through':
        this.updateStagedCar(car, dt, playerPos, () => {
          this.deactivateCar(car);
        });
        break;
      case 'arriving':
        this.updateStagedCar(car, dt, playerPos, () => {
          car.behavior = 'parked';
          car.lane = 'parking_lot';
          car.currentSpeed = 0;
          car.steerAngle = 0;
          car.parkTimer = 24.0 + Math.random() * 24.0;
          this.syncWheelAndLightVisuals(car, 0, false, dt);
        });
        break;
      case 'parked':
        this.updateParkedCar(car, dt);
        break;
      case 'leaving':
        this.updateStagedCar(car, dt, playerPos, () => {
          this.deactivateCar(car);
        });
        break;
    }
  }

  private updateStagedCar(
    car: TrafficCar,
    dt: number,
    playerPos: THREE.Vector3,
    onComplete: () => void,
  ): void {
    if (car.stageIndex >= car.stages.length) {
      onComplete();
      return;
    }

    if (car.shiftPauseTimer > 0) {
      car.shiftPauseTimer = Math.max(0, car.shiftPauseTimer - dt);
      car.currentSpeed = 0;
      this.syncWheelAndLightVisuals(car, 0, true, dt);
      this.updateHorizonFade(car);
      return;
    }

    const stage = car.stages[car.stageIndex];
    const currentSample = sampleStageAt(stage, car.stageDist);
    const travelYaw = stage.reverse ? normalizeAngle(currentSample.yaw + Math.PI) : currentSample.yaw;
    const moveDirX = Math.sin(travelYaw);
    const moveDirZ = Math.cos(travelYaw);

    // Check obstacles ahead (player, other traffic cars, and cross-traffic at turns/intersections)
    const blocked = this.isBlockedAhead(car, stage, moveDirX, moveDirZ, playerPos);
    if (blocked) {
      car.waitTimer += dt;
    } else {
      car.waitTimer = 0;
    }
    if (this.isInMergeHoldZone(car)) {
      car.holdTimer += dt;
    } else {
      car.holdTimer = 0;
    }

    if (this.shouldAbortLotTurn(car)) {
      this.abortArrivingTurn(car);
      return;
    }
    if (car.waitTimer >= STALL_TIMEOUT_SEC) {
      this.deactivateCar(car);
      return;
    }

    // Smooth deceleration when approaching the end of a reverse stage or parking spot
    const remainingDist = Math.max(0, stage.totalLength - car.stageDist);
    const isFinalStopStage =
      car.behavior === 'arriving' && car.stageIndex === car.stages.length - 1;
    const isReverseEnd = stage.reverse || stage.pauseAfterSec > 0;
    let desiredSpeed = Math.min(car.targetSpeed, currentSample.speedLimit);
    if ((isFinalStopStage || isReverseEnd) && remainingDist < 3.2) {
      desiredSpeed = Math.min(desiredSpeed, Math.max(0.75, remainingDist * 0.85));
    }
    if (blocked) {
      desiredSpeed = 0;
    }

    const accel = desiredSpeed < car.currentSpeed ? 11.5 : 5.5;
    if (car.currentSpeed < desiredSpeed) {
      car.currentSpeed = Math.min(desiredSpeed, car.currentSpeed + accel * dt);
    } else {
      car.currentSpeed = Math.max(desiredSpeed, car.currentSpeed - accel * dt);
    }

    const ds = car.currentSpeed * dt;
    car.stageDist = Math.min(stage.totalLength, car.stageDist + ds);

    const nextSample = sampleStageAt(stage, car.stageDist);
    car.x = nextSample.x;
    car.z = nextSample.z;
    car.yaw = nextSample.yaw;

    // Steer front wheels smoothly to match curve curvature
    const rawSteer = THREE.MathUtils.clamp(
      nextSample.curvature * WHEELBASE * (stage.reverse ? -1 : 1),
      -0.52,
      0.52,
    );
    car.steerAngle += (rawSteer - car.steerAngle) * Math.min(1, 10 * dt);

    const signedDs = stage.reverse ? -ds : ds;
    const braking = blocked || desiredSpeed < car.currentSpeed - 0.6 || car.currentSpeed < 0.2;
    this.updateCarTransform(car);
    this.syncWheelAndLightVisuals(car, signedDs, braking, dt);
    this.updateHorizonFade(car);

    if (car.stageDist >= stage.totalLength - 0.02) {
      const pause = stage.pauseAfterSec;
      car.stageIndex++;
      car.stageDist = 0;
      if (car.stageIndex >= car.stages.length) {
        onComplete();
      } else if (pause > 0) {
        car.shiftPauseTimer = pause;
        car.currentSpeed = 0;
      }
    }
  }

  private isBlockedAhead(
    car: TrafficCar,
    stage: PathStage,
    fwdX: number,
    fwdZ: number,
    playerPos: THREE.Vector3,
  ): boolean {
    // 1. Player clearance check
    const playerAhead = this.isPointInForwardCorridor(
      car.x,
      car.z,
      playerPos.x,
      playerPos.z,
      fwdX,
      fwdZ,
      stage.reverse ? 3.8 : 5.6,
      2.1,
    );
    if (playerAhead) return true;
    if (Math.hypot(playerPos.x - car.x, playerPos.z - car.z) < 2.8) {
      const rx = playerPos.x - car.x;
      const rz = playerPos.z - car.z;
      if (rx * fwdX + rz * fwdZ > 0) return true;
    }

    // 2. Other traffic cars: forward lane following + hard anti-overlap + intersection yielding
    const isYieldingManeuver =
      car.behavior === 'leaving' ||
      car.behavior === 'arriving' ||
      car.lane === 'connector_southbound' ||
      car.lane === 'connector_northbound';
    const yieldTimedOut = car.waitTimer >= YIELD_TIMEOUT_SEC || car.holdTimer >= YIELD_TIMEOUT_SEC;
    const committedToIntersection = isYieldingManeuver && this.isCommittedToIntersection(car);

    for (const other of this.cars) {
      if (other === car || !other.active) continue;

      const rx = other.x - car.x;
      const rz = other.z - car.z;
      const dist = Math.hypot(rx, rz);
      if (dist > 15.0) continue;

      const along = rx * fwdX + rz * fwdZ;
      const lateral = Math.abs(rx * -fwdZ + rz * fwdX);

      // Direct forward following gap (never rear-end or clip any car ahead)
      const lookAhead = other.behavior === 'parked' ? 5.0 : FOLLOW_LOOKAHEAD;
      const halfWidth = other.behavior === 'parked' ? 1.7 : SAME_LANE_HALF_WIDTH;
      if (
        along > 0.35 &&
        along < lookAhead &&
        lateral < halfWidth
      ) {
        return true;
      }

      // Personal space is corridor-only so a lot merger cannot freeze the adjacent boulevard lane.
      if (dist < 2.65) {
        return true;
      }
      if (
        dist < 4.65 &&
        along > 0.25 &&
        lateral < SAME_LANE_HALF_WIDTH
      ) {
        return true;
      }

      const boulevardThrough =
        car.behavior === 'through' &&
        (car.lane === 'boulevard_eastbound' || car.lane === 'boulevard_westbound');
      // Through cars keep rolling past a merger that is still inside the lot throat.
      if (boulevardThrough && other.z < 62.05) {
        continue;
      }

      // Cross-traffic intersection yielding for cars turning onto/across the boulevard or connector.
      // Once a car has entered the conflict zone it must clear it instead of freezing mid-turn.
      if (
        isYieldingManeuver &&
        !yieldTimedOut &&
        !committedToIntersection &&
        other.behavior !== 'parked' &&
        other.currentSpeed > 0.35
      ) {
        const otherFwdX = Math.sin(other.yaw);
        const otherFwdZ = Math.cos(other.yaw);
        const headingDot = fwdX * otherFwdX + fwdZ * otherFwdZ;
        // Crossing or opposing traffic
        if (headingDot < 0.55) {
          const ourLook = sampleStageAt(stage, Math.min(stage.totalLength, car.stageDist + 5.0));
          const otherPredX = other.x + otherFwdX * other.currentSpeed * 1.4;
          const otherPredZ = other.z + otherFwdZ * other.currentSpeed * 1.4;
          const futureDist = Math.hypot(ourLook.x - otherPredX, ourLook.z - otherPredZ);
          const nowToOurLook = Math.hypot(ourLook.x - other.x, ourLook.z - other.z);
          // Only yield if other car is approaching our conflict point and has higher priority (through traffic)
          const otherApproaching =
            (ourLook.x - other.x) * otherFwdX + (ourLook.z - other.z) * otherFwdZ > 0.3;
          const otherHasPriority =
            other.behavior === 'through' || (other.behavior === car.behavior && other.id < car.id);
          if (otherHasPriority && otherApproaching && (futureDist < 5.0 || nowToOurLook < 5.5)) {
            return true;
          }
        }
      }
    }

    if (car.behavior === 'leaving' && car.z < MERGE_HOLD_Z && !this.isLotMergeGapClear(car)) {
      if (car.holdTimer < YIELD_TIMEOUT_SEC && !this.isLotMergeMouthClear(car)) {
        return true;
      }
    }

    if (this.shouldHoldBeforeBoulevardMerge(car) && !this.isConnectorBoulevardGapClear(car)) {
      if (car.holdTimer < YIELD_TIMEOUT_SEC && !this.isConnectorBoulevardMouthClear()) {
        return true;
      }
    }

    return false;
  }

  private isCommittedToIntersection(car: TrafficCar): boolean {
    if (car.behavior === 'leaving' && car.z >= MERGE_HOLD_Z) return true;
    if (car.behavior === 'arriving') {
      const laneZ = car.dir > 0 ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
      if (Math.abs(car.z - laneZ) > 1.15) return true;
    }
    if (car.lane === 'connector_northbound' && car.z < 72.4) return true;
    if (car.lane === 'connector_southbound' && car.z > 71.2 && car.z < 90.0) return true;
    return false;
  }

  private isInMergeHoldZone(car: TrafficCar): boolean {
    if (car.behavior === 'leaving' && car.z < MERGE_HOLD_Z) return true;
    return this.shouldHoldBeforeBoulevardMerge(car);
  }

  private shouldHoldBeforeBoulevardMerge(car: TrafficCar): boolean {
    return car.lane === 'connector_northbound' && car.z <= 77.6 && car.z >= 72.4;
  }

  private isConnectorBoulevardGapClear(car: TrafficCar): boolean {
    for (const other of this.cars) {
      if (other === car || !other.active || other.behavior === 'parked') continue;
      if (other.z < 62.8 || other.z > 71.2) continue;
      if (Math.abs(other.x - 50.5) > 11.0) continue;
      return false;
    }
    return true;
  }

  private isConnectorBoulevardMouthClear(): boolean {
    for (const other of this.cars) {
      if (!other.active || other.behavior === 'parked') continue;
      if (other.z < 62.8 || other.z > 71.2) continue;
      if (Math.abs(other.x - 50.5) < 6.0) return false;
    }
    return true;
  }

  private shouldAbortLotTurn(car: TrafficCar): boolean {
    if (car.behavior !== 'arriving' || car.waitTimer < LOT_TURN_ABORT_SEC) return false;
    const laneZ = car.dir > 0 ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
    if (Math.abs(car.z - laneZ) > 1.15) return false;
    return !this.hasSameLaneLeaderAhead(car);
  }

  private hasSameLaneLeaderAhead(car: TrafficCar): boolean {
    const fwdX = Math.sin(car.yaw);
    const fwdZ = Math.cos(car.yaw);
    for (const other of this.cars) {
      if (other === car || !other.active || other.behavior === 'parked') continue;
      const rx = other.x - car.x;
      const rz = other.z - car.z;
      const along = rx * fwdX + rz * fwdZ;
      const lateral = Math.abs(rx * -fwdZ + rz * fwdX);
      if (along > 0.4 && along < FOLLOW_LOOKAHEAD && lateral < SAME_LANE_HALF_WIDTH) {
        return true;
      }
    }
    return false;
  }

  private abortArrivingTurn(car: TrafficCar): void {
    if (car.assignedSpotId) {
      const spot = this.parkingSpots.find((s) => s.id === car.assignedSpotId);
      if (spot && spot.occupiedBy === car.id) spot.occupiedBy = null;
      car.assignedSpotId = null;
    }
    car.lotDrivewayX = 0;

    const dir = car.dir;
    const laneZ = dir > 0 ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
    const endX = dir > 0 ? BOULEVARD_MAX_X + 0.5 : BOULEVARD_MIN_X - 0.5;
    car.behavior = 'through';
    car.lane = dir > 0 ? 'boulevard_eastbound' : 'boulevard_westbound';
    car.z = laneZ;
    car.yaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    car.holdTimer = 0;
    car.shiftPauseTimer = 0;

    const stage = buildSmoothStage(
      [
        { x: car.x, z: laneZ, speedLimit: car.targetSpeed },
        { x: endX, z: laneZ, speedLimit: car.targetSpeed },
      ],
      car.targetSpeed,
      false,
      0,
    );
    car.stages = [stage];
    car.stageIndex = 0;
    car.stageDist = 0;
    this.updateCarTransform(car);
  }

  private drivewayXFor(car: TrafficCar): number {
    if (car.lotDrivewayX !== 0) return car.lotDrivewayX;
    if (car.assignedSpotId) {
      const spot = this.parkingSpots.find((s) => s.id === car.assignedSpotId);
      if (spot) return spot.drivewayX;
    }
    return Math.abs(car.x - 10.5) < Math.abs(car.x - 32.75) ? 10.5 : 32.75;
  }

  private isLotMergeGapClear(car: TrafficCar): boolean {
    const drivewayX = this.drivewayXFor(car);
    const mergeEastbound = car.dir > 0;
    for (const other of this.cars) {
      if (other === car || !other.active || other.behavior === 'parked') continue;
      const nearDriveway = Math.abs(other.x - drivewayX) < 11.5;
      if (!nearDriveway) continue;
      if (Math.abs(other.z - BOULEVARD_WESTBOUND_Z) < 1.9) return false;
      if (mergeEastbound && Math.abs(other.z - BOULEVARD_EASTBOUND_Z) < 1.9) return false;
      if (!mergeEastbound && Math.abs(other.z - BOULEVARD_WESTBOUND_Z) < 1.9) return false;
    }
    return true;
  }

  private isLotMergeMouthClear(car: TrafficCar): boolean {
    const drivewayX = this.drivewayXFor(car);
    for (const other of this.cars) {
      if (other === car || !other.active || other.behavior === 'parked') continue;
      if (Math.hypot(other.x - drivewayX, other.z - BOULEVARD_WESTBOUND_Z) < 5.2) return false;
      if (car.dir > 0 && Math.hypot(other.x - drivewayX, other.z - BOULEVARD_EASTBOUND_Z) < 5.2) {
        return false;
      }
    }
    return true;
  }

  private isPointInForwardCorridor(
    x: number,
    z: number,
    ox: number,
    oz: number,
    fwdX: number,
    fwdZ: number,
    lookAhead: number,
    halfWidth: number,
  ): boolean {
    const rx = ox - x;
    const rz = oz - z;
    const along = rx * fwdX + rz * fwdZ;
    if (along <= 0.4 || along > lookAhead) return false;
    const lateral = Math.abs(rx * -fwdZ + rz * fwdX);
    return lateral < halfWidth;
  }

  private updateParkedCar(car: TrafficCar, dt: number): void {
    car.parkTimer -= dt;
    this.syncWheelAndLightVisuals(car, 0, false, dt);
    this.updateHorizonFade(car);
    if (car.parkTimer <= 0) {
      // Wait until no other car is maneuvering in the lot before backing out
      const lotBusy = this.cars.some(
        (other) =>
          other !== car &&
          other.active &&
          (other.behavior === 'arriving' || other.behavior === 'leaving'),
      );
      if (!lotBusy) {
        this.startLeaving(car);
      } else {
        car.parkTimer = 2.0;
      }
    }
  }

  private startLeaving(car: TrafficCar): void {
    const spot = this.parkingSpots.find((s) => s.id === car.assignedSpotId);
    const drivewayX = spot?.drivewayX ?? 32.75;
    const reverseExitX = spot?.reverseExitX ?? 28.4;
    car.lotDrivewayX = drivewayX;
    if (spot) {
      spot.occupiedBy = null;
    }
    car.assignedSpotId = null;
    car.behavior = 'leaving';
    car.waitTimer = 0;
    car.holdTimer = 0;
    car.targetSpeed = 5.4 + Math.random() * 1.2;
    car.currentSpeed = 0;

    // Smoothly turn left (eastbound +X, z=69.5) or right (westbound -X, z=64.5) onto main boulevard
    const turnEastbound = Math.random() < 0.5;
    car.dir = turnEastbound ? 1 : -1;
    car.lane = turnEastbound ? 'boulevard_eastbound' : 'boulevard_westbound';

    // Stage 0: Smooth reverse arc out of Row C bay into south aisle (z = 59.35), aligning nose toward driveway
    const reverseStage = buildSmoothStage(
      [
        { x: car.x, z: car.z, speedLimit: 2.1 },
        { x: car.x, z: LOT_SOUTH_AISLE_Z, fillet: 2.4, speedLimit: 2.2 },
        { x: reverseExitX, z: LOT_SOUTH_AISLE_Z, speedLimit: 2.0 },
      ],
      2.2,
      true,
      0.35,
    );

    // Stage 1: Drive smoothly forward along south aisle, curve South out the open driveway, and merge into boulevard lane
    const mergeZ = turnEastbound ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
    const exitEndX = turnEastbound ? BOULEVARD_MAX_X + 0.5 : BOULEVARD_MIN_X - 0.5;
    const forwardStage = buildSmoothStage(
      [
        { x: reverseExitX, z: LOT_SOUTH_AISLE_Z, speedLimit: 3.4 },
        { x: drivewayX, z: LOT_SOUTH_AISLE_Z, fillet: 2.5, speedLimit: 3.5 },
        { x: drivewayX, z: mergeZ, fillet: turnEastbound ? 3.8 : 3.0, speedLimit: 4.2 },
        { x: exitEndX, z: mergeZ, speedLimit: car.targetSpeed },
      ],
      car.targetSpeed,
      false,
      0,
    );

    car.stages = [reverseStage, forwardStage];
    car.stageIndex = 0;
    car.stageDist = 0;
  }

  /**
   * Computes horizon-only opacity fade.
   * Cars remain 100% opaque everywhere in the parking lot, connector road, and entire visible
   * boulevard corridor (x in [-20..80]); fading ONLY occurs far out past the lot boundaries.
   */
  private updateHorizonFade(car: TrafficCar): void {
    let alpha = 1.0;

    if (car.z >= 60.0 && car.z <= 73.5) {
      if (car.x < BOULEVARD_MIN_X + BOULEVARD_FADE_MARGIN) {
        alpha = Math.max(0, (car.x - BOULEVARD_MIN_X) / BOULEVARD_FADE_MARGIN);
      } else if (car.x > BOULEVARD_MAX_X - BOULEVARD_FADE_MARGIN) {
        alpha = Math.max(0, (BOULEVARD_MAX_X - car.x) / BOULEVARD_FADE_MARGIN);
      }
    } else if (car.z >= 90.0) {
      if (car.x < RESIDENTIAL_MIN_X + RESIDENTIAL_FADE_MARGIN) {
        alpha = Math.max(0, (car.x - RESIDENTIAL_MIN_X) / RESIDENTIAL_FADE_MARGIN);
      } else if (car.x > RESIDENTIAL_MAX_X - RESIDENTIAL_FADE_MARGIN) {
        alpha = Math.max(0, (RESIDENTIAL_MAX_X - car.x) / RESIDENTIAL_FADE_MARGIN);
      }
    }

    car.currentOpacity = Math.max(0, Math.min(1, alpha));
    const isFading = car.currentOpacity < 0.999;
    const showBeams = car.behavior !== 'parked' && this.nightFactor >= 0.35;
    car.rig.headlightBeams.visible = showBeams;

    for (const entry of car.fadeEntries) {
      if (entry.isBeam) {
        const beamNightScale = showBeams ? THREE.MathUtils.clamp((this.nightFactor - 0.25) / 0.75, 0, 1) : 0;
        entry.material.opacity = entry.baseOpacity * beamNightScale * car.currentOpacity;
        entry.material.transparent = true;
        entry.material.depthWrite = false;
      } else {
        entry.material.opacity = entry.baseOpacity * car.currentOpacity;
        entry.material.transparent = entry.baseTransparent || isFading;
        entry.material.depthWrite = entry.baseDepthWrite && !isFading;
      }
    }
  }

  private syncWheelAndLightVisuals(
    car: TrafficCar,
    signedDs: number,
    braking: boolean,
    dt: number,
  ): void {
    // Spin all 4 wheels matching signed travel distance
    if (Math.abs(signedDs) > 1e-5) {
      const wheelSpin = signedDs / WHEEL_RADIUS;
      for (const wheel of car.rig.wheels) {
        wheel.rotation.x += wheelSpin;
      }
    }
    // Front wheel steering pivots
    car.rig.frontLeftSteerPivot.rotation.y = car.steerAngle;
    car.rig.frontRightSteerPivot.rotation.y = car.steerAngle;

    // Subtle brake lights when slowing/stopped, off when parked
    const targetBrakeEmissive = car.behavior === 'parked' ? 0.05 : braking ? 1.35 : 0.32;
    car.rig.brakeLightMat.emissiveIntensity +=
      (targetBrakeEmissive - car.rig.brakeLightMat.emissiveIntensity) * Math.min(1, 12 * dt);

    const targetHeadlightEmissive =
      car.behavior === 'parked' ? 0.05 : 0.4 + this.nightFactor * 0.9;
    car.rig.headlightMat.emissiveIntensity = targetHeadlightEmissive;
  }

  private updateCarTransform(car: TrafficCar): void {
    car.rig.root.position.set(car.x, 0, car.z);
    car.rig.root.rotation.y = car.yaw;
    this.collision.updateOrientedBox(
      car.colliderId,
      new THREE.Vector3(car.x, HALF_EXTENTS.y, car.z),
      HALF_EXTENTS,
      car.yaw,
    );
  }

  private createPooledCar(id: string): TrafficCar {
    const bodyMat = this.palette.carColors[0];
    // Visitor/traffic cars get opaque dark tinted windows — no empty cabin on show.
    const rig = createDrivableCarModel(this.palette, bodyMat, { variant: 'generic' });
    rig.root.name = id;
    rig.root.visible = false;

    // Keep traffic headlight cones compact, subtle, and hidden during daytime/parked
    rig.headlightBeams.scale.set(0.42, 0.38, 0.42);
    rig.headlightBeams.visible = false;
    this.group.add(rig.root);

    const bodyMeshes: THREE.Mesh[] = [];
    const fadeEntries: MaterialFadeEntry[] = [];
    const headlightBeamMeshes = new Set<THREE.Object3D>();
    rig.headlightBeams.traverse((obj) => {
      if (obj instanceof THREE.Mesh) headlightBeamMeshes.add(obj);
    });

    // Clone materials per car so opacity & color changes stay isolated per car
    rig.root.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const isBeam = headlightBeamMeshes.has(obj);
      const cloneOne = (orig: THREE.Material): THREE.Material => {
        const cloned = orig.clone();
        const baseOpacity = isBeam ? Math.min(orig.opacity, 0.05) : orig.opacity;
        cloned.opacity = baseOpacity;
        fadeEntries.push({
          material: cloned,
          baseOpacity,
          baseTransparent: orig.transparent,
          baseDepthWrite: orig.depthWrite,
          isBeam,
        });
        return cloned;
      };

      if (Array.isArray(obj.material)) {
        const isBody = obj.material.includes(bodyMat);
        obj.material = obj.material.map(cloneOne);
        if (isBody) bodyMeshes.push(obj);
      } else if (obj.material) {
        const isBody = obj.material === bodyMat;
        obj.material = cloneOne(obj.material);
        if (isBody) bodyMeshes.push(obj);
      }
    });

    const colliderId = `traffic-col-${id}`;
    this.collision.addOrientedBox(
      colliderId,
      new THREE.Vector3(BOULEVARD_MIN_X, HIDDEN_Y, BOULEVARD_EASTBOUND_Z),
      HALF_EXTENTS,
      0,
      false,
    );
    this.collision.setColliderEnabled(colliderId, false);

    return {
      id,
      colliderId,
      rig,
      bodyMeshes,
      fadeEntries,
      behavior: 'through',
      lane: 'boulevard_eastbound',
      x: BOULEVARD_MIN_X,
      z: BOULEVARD_EASTBOUND_Z,
      yaw: Math.PI / 2,
      dir: 1,
      targetSpeed: 6,
      currentSpeed: 6,
      steerAngle: 0,
      active: false,
      respawnIn: 0,
      parkTimer: 0,
      shiftPauseTimer: 0,
      waitTimer: 0,
      holdTimer: 0,
      lotDrivewayX: 0,
      assignedSpotId: null,
      stages: [],
      stageIndex: 0,
      stageDist: 0,
      currentOpacity: 1,
    };
  }

  private activateBoulevardCar(
    car: TrafficCar,
    dir: 1 | -1,
    startX: number,
    fixedSpeed?: number,
  ): void {
    const speed = fixedSpeed ?? 5.6 + Math.random() * 1.8;
    const laneZ = dir > 0 ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
    const endX = dir > 0 ? BOULEVARD_MAX_X + 0.5 : BOULEVARD_MIN_X - 0.5;

    car.behavior = 'through';
    car.dir = dir;
    car.lane = dir > 0 ? 'boulevard_eastbound' : 'boulevard_westbound';
    car.x = startX;
    car.z = laneZ;
    car.yaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    car.targetSpeed = speed;
    car.currentSpeed = speed;
    car.steerAngle = 0;
    car.active = true;
    car.respawnIn = 0;
    car.shiftPauseTimer = 0;
    car.waitTimer = 0;
    car.holdTimer = 0;
    car.lotDrivewayX = 0;
    car.assignedSpotId = null;

    const stage = buildSmoothStage(
      [
        { x: startX, z: laneZ, speedLimit: speed },
        { x: endX, z: laneZ, speedLimit: speed },
      ],
      speed,
      false,
      0,
    );
    car.stages = [stage];
    car.stageIndex = 0;
    car.stageDist = 0;

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
    this.updateHorizonFade(car);
  }

  private activateConnectorCar(car: TrafficCar, dir: 1 | -1, startZ?: number): void {
    const speed = 5.4 + Math.random() * 1.4;
    car.behavior = 'through';
    car.dir = dir;
    car.lane = dir > 0 ? 'connector_southbound' : 'connector_northbound';
    car.targetSpeed = speed;
    car.currentSpeed = speed;
    car.steerAngle = 0;
    car.active = true;
    car.respawnIn = 0;
    car.shiftPauseTimer = 0;
    car.waitTimer = 0;
    car.holdTimer = 0;
    car.lotDrivewayX = 0;
    car.assignedSpotId = null;

    let points: ControlPoint[];
    if (dir > 0) {
      const turnEast = Math.random() < 0.5;
      const resZ = turnEast ? RESIDENTIAL_EASTBOUND_Z : RESIDENTIAL_WESTBOUND_Z;
      const resEndX = turnEast ? RESIDENTIAL_MAX_X + 0.4 : RESIDENTIAL_MIN_X - 0.4;
      if (startZ !== undefined) {
        points = [
          { x: CONNECTOR_SOUTHBOUND_X, z: startZ, speedLimit: speed },
          { x: CONNECTOR_SOUTHBOUND_X, z: resZ, fillet: turnEast ? 3.8 : 2.8, speedLimit: 4.0 },
          { x: resEndX, z: resZ, speedLimit: speed },
        ];
      } else {
        points = [
          { x: BOULEVARD_MIN_X, z: BOULEVARD_EASTBOUND_Z, speedLimit: speed },
          { x: CONNECTOR_SOUTHBOUND_X, z: BOULEVARD_EASTBOUND_Z, fillet: 3.6, speedLimit: 4.0 },
          { x: CONNECTOR_SOUTHBOUND_X, z: resZ, fillet: turnEast ? 3.8 : 2.8, speedLimit: 4.0 },
          { x: resEndX, z: resZ, speedLimit: speed },
        ];
      }
    } else {
      const turnWest = Math.random() < 0.6;
      const blvdZ = turnWest ? BOULEVARD_WESTBOUND_Z : BOULEVARD_EASTBOUND_Z;
      const blvdEndX = turnWest ? BOULEVARD_MIN_X - 0.5 : BOULEVARD_MAX_X + 0.5;
      points = [
        { x: RESIDENTIAL_MAX_X, z: RESIDENTIAL_WESTBOUND_Z, speedLimit: speed },
        { x: CONNECTOR_NORTHBOUND_X, z: RESIDENTIAL_WESTBOUND_Z, fillet: 3.2, speedLimit: 4.0 },
        { x: CONNECTOR_NORTHBOUND_X, z: blvdZ, fillet: turnWest ? 4.0 : 3.2, speedLimit: 4.0 },
        { x: blvdEndX, z: blvdZ, speedLimit: speed },
      ];
    }

    const stage = buildSmoothStage(points, speed, false, 0);
    const s0 = sampleStageAt(stage, 0);
    car.x = s0.x;
    car.z = s0.z;
    car.yaw = s0.yaw;
    car.stages = [stage];
    car.stageIndex = 0;
    car.stageDist = 0;

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
    this.updateHorizonFade(car);
  }

  private activateArrivingCar(car: TrafficCar, spot: ParkingSpot, dir: 1 | -1): void {
    const speed = 5.4 + Math.random() * 1.1;
    spot.occupiedBy = car.id;
    car.behavior = 'arriving';
    car.dir = dir;
    car.lane = dir > 0 ? 'boulevard_eastbound' : 'boulevard_westbound';
    car.targetSpeed = speed;
    car.currentSpeed = speed;
    car.steerAngle = 0;
    car.active = true;
    car.respawnIn = 0;
    car.shiftPauseTimer = 0;
    car.waitTimer = 0;
    car.holdTimer = 0;
    car.lotDrivewayX = spot.drivewayX;
    car.assignedSpotId = spot.id;

    const startX = dir > 0 ? BOULEVARD_MIN_X : BOULEVARD_MAX_X;
    const laneZ = dir > 0 ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
    const dX = spot.drivewayX;

    let points: ControlPoint[];
    if (Math.abs(spot.x - dX) <= 1.2) {
      // Bay aligned right beside driveway (spot-1 or spot-3): smooth pull straight into bay nose-in
      points = [
        { x: startX, z: laneZ, speedLimit: speed },
        { x: dX, z: laneZ, fillet: dir > 0 ? 4.0 : 3.2, speedLimit: 3.8 },
        { x: dX, z: LOT_SOUTH_AISLE_Z, fillet: 1.4, speedLimit: 3.0 },
        { x: spot.x, z: 57.2, fillet: 1.0, speedLimit: 2.4 },
        { x: spot.x, z: spot.z, speedLimit: 1.8 },
      ];
    } else {
      // Offset bay (spot-2 at x=40.0): enter driveway, turn smoothly along south aisle, then turn nose-in North
      points = [
        { x: startX, z: laneZ, speedLimit: speed },
        { x: dX, z: laneZ, fillet: dir > 0 ? 4.0 : 3.2, speedLimit: 3.8 },
        { x: dX, z: LOT_SOUTH_AISLE_Z, fillet: 2.5, speedLimit: 3.2 },
        { x: spot.x, z: LOT_SOUTH_AISLE_Z, fillet: 2.3, speedLimit: 2.6 },
        { x: spot.x, z: spot.z, speedLimit: 1.8 },
      ];
    }

    const stage = buildSmoothStage(points, speed, false, 0);
    const s0 = sampleStageAt(stage, 0);
    car.x = s0.x;
    car.z = s0.z;
    car.yaw = s0.yaw;
    car.stages = [stage];
    car.stageIndex = 0;
    car.stageDist = 0;

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
    this.updateHorizonFade(car);
  }

  private activateParkedCar(car: TrafficCar, spot: ParkingSpot): void {
    spot.occupiedBy = car.id;
    car.behavior = 'parked';
    car.lane = 'parking_lot';
    car.x = spot.x;
    car.z = spot.z;
    car.yaw = spot.yaw;
    car.targetSpeed = 4.5;
    car.currentSpeed = 0;
    car.steerAngle = 0;
    car.active = true;
    car.respawnIn = 0;
    car.shiftPauseTimer = 0;
    car.waitTimer = 0;
    car.holdTimer = 0;
    car.lotDrivewayX = spot.drivewayX;
    car.parkTimer = 22.0 + Math.random() * 22.0;
    car.assignedSpotId = spot.id;
    car.stages = [];
    car.stageIndex = 0;
    car.stageDist = 0;

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
    this.syncWheelAndLightVisuals(car, 0, false, 0.1);
    this.updateHorizonFade(car);
  }

  private assignRandomColor(car: TrafficCar): void {
    const colors = this.palette.carColors;
    const bodyMat = colors[Math.floor(Math.random() * colors.length)] ?? colors[0];
    for (const mesh of car.bodyMeshes) {
      if (mesh.material instanceof THREE.MeshStandardMaterial) {
        mesh.material.color.copy(bodyMat.color);
      }
    }
  }

  private enableCarVisuals(car: TrafficCar): void {
    car.rig.root.visible = true;
    car.rig.root.position.set(car.x, 0, car.z);
    car.rig.root.rotation.y = car.yaw;
    this.collision.setColliderEnabled(car.colliderId, true);
    this.collision.updateOrientedBox(
      car.colliderId,
      new THREE.Vector3(car.x, HALF_EXTENTS.y, car.z),
      HALF_EXTENTS,
      car.yaw,
    );
  }

  private deactivateCar(car: TrafficCar): void {
    if (car.assignedSpotId) {
      const spot = this.parkingSpots.find((s) => s.id === car.assignedSpotId);
      if (spot && spot.occupiedBy === car.id) spot.occupiedBy = null;
      car.assignedSpotId = null;
    }
    car.lotDrivewayX = 0;
    car.active = false;
    car.currentSpeed = 0;
    car.waitTimer = 0;
    car.holdTimer = 0;
    car.respawnIn = 1.4 + Math.random() * 2.8;
    car.rig.root.visible = false;
    car.rig.headlightBeams.visible = false;
    car.rig.root.position.set(car.x, HIDDEN_Y, car.z);
    this.collision.setColliderEnabled(car.colliderId, false);
    this.collision.updateOrientedBox(
      car.colliderId,
      new THREE.Vector3(car.x, HIDDEN_Y, car.z),
      HALF_EXTENTS,
      car.yaw,
    );
  }
}
