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

interface Waypoint {
  x: number;
  z: number;
  targetYaw?: number;
  reverse?: boolean;
  speedLimit?: number;
}

interface MaterialFadeEntry {
  material: THREE.Material;
  baseOpacity: number;
  baseTransparent: boolean;
  baseDepthWrite: boolean;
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
  speed: number;
  active: boolean;
  respawnIn: number;
  parkTimer: number;
  assignedSpotId: string | null;
  waypoints: Waypoint[];
  waypointIndex: number;
  currentOpacity: number;
}

interface ParkingSpot {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
  readonly drivewayX: number;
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
const POOL_SIZE = 8;
const HIDDEN_Y = -40;

// Main East-West Boulevard (z = 62..72, yellow centerline at z = 67.0)
export const BOULEVARD_CENTERLINE_Z = 67.0;
export const BOULEVARD_WESTBOUND_Z = 64.5; // North side of centerline, heading -X (yaw = -PI/2)
export const BOULEVARD_EASTBOUND_Z = 69.5; // South side of centerline, heading +X (yaw = +PI/2)
export const BOULEVARD_MIN_X = -16.8;
export const BOULEVARD_MAX_X = 76.8;
export const BOULEVARD_FADE_MARGIN = 6.8; // Fades ONLY in [-16.8..-10.0] and [70.0..76.8]; 100% opaque in [-10..70]

// North-South Connector Road (x = 45..56, yellow centerline at x = 50.5, z = 74..90.4)
const CONNECTOR_SOUTHBOUND_X = 46.55; // West side of centerline, heading +Z (yaw = 0)
const CONNECTOR_NORTHBOUND_X = 54.45; // East side of centerline, heading -Z (yaw = PI)

// Residential Street at south end of connector (z = 90.4..96.6, x = 27.2..74.8)
const RESIDENTIAL_WESTBOUND_Z = 92.2;
const RESIDENTIAL_EASTBOUND_Z = 94.8;
const RESIDENTIAL_MIN_X = 27.8;
const RESIDENTIAL_MAX_X = 74.2;
const RESIDENTIAL_FADE_MARGIN = 5.5;

const LOT_AISLE_Z = 59.5;
const LOT_UPPER_AISLE_Z = 48.0;

/**
 * Realistic two-way road & parking lot traffic system:
 * - Two-way Eastbound (+X, z=69.5) and Westbound (-X, z=64.5) traffic on the main boulevard
 *   on their proper sides of the yellow centerline (z=67.0), facing travel direction.
 * - Connector traffic links the boulevard with Residential Street without ever fading mid-road.
 * - Arriving and leaving parking-lot cars smoothly turn left or right onto/off the main road
 *   at an unhurried pace through the open driveways.
 * - Cars stay 100% opaque everywhere near the parking lot / player area and ONLY fade smoothly
 *   near the far horizon ends of the roads, preserving subtle headlight cones without artifacts.
 */
export class RoadTrafficSystem {
  readonly group = new THREE.Group();
  private readonly cars: TrafficCar[] = [];
  private readonly collision: CollisionManager;
  private readonly palette: MaterialPalette;
  private spawnCooldown = 1.4;

  private readonly parkingSpots: ParkingSpot[] = [
    { id: 'spot-1', x: 22.0, z: 33.5, yaw: 0, drivewayX: 10.0, occupiedBy: null },
    { id: 'spot-2', x: 30.0, z: 55.0, yaw: Math.PI, drivewayX: 33.0, occupiedBy: null },
    { id: 'spot-3', x: 38.0, z: 55.0, yaw: 0, drivewayX: 33.0, occupiedBy: null },
  ];

  constructor(palette: MaterialPalette, collision: CollisionManager) {
    this.collision = collision;
    this.palette = palette;
    this.group.name = 'RoadTraffic';

    for (let i = 0; i < POOL_SIZE; i++) {
      this.cars.push(this.createPooledCar(`traffic-${i}`));
    }

    // Two-way main boulevard traffic (both 100% opaque in the main viewing corridor)
    this.activateBoulevardCar(this.cars[0], -1, 34.0, 6.0);
    this.activateBoulevardCar(this.cars[1], 1, 18.0, 6.2);

    // Connector road southbound car turning onto residential street (keeps centerline x=50.5 clear)
    this.activateConnectorCar(this.cars[2], 1, 77.5);

    // Initial parked visitor car in the parking lot
    this.activateParkedCar(this.cars[3], this.parkingSpots[1]);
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

  update(dt: number, playerPos: THREE.Vector3): void {
    if (dt <= 0) return;

    this.spawnCooldown -= dt;
    if (this.spawnCooldown <= 0) {
      this.spawnCooldown = 2.4 + Math.random() * 2.8;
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
    // ~30% chance to spawn an arriving visitor car if a parking spot is open
    if (openSpot && Math.random() < 0.3) {
      const fromEast = Math.random() < 0.5;
      const startX = fromEast ? BOULEVARD_MAX_X : BOULEVARD_MIN_X;
      const laneZ = fromEast ? BOULEVARD_WESTBOUND_Z : BOULEVARD_EASTBOUND_Z;
      if (!this.isSpawnAreaBusy(startX, laneZ, 10.0)) {
        this.activateArrivingCar(idle, openSpot, fromEast ? -1 : 1);
        return;
      }
    }

    // ~25% chance to spawn connector-to-boulevard / residential-street traffic
    if (Math.random() < 0.25) {
      const goingSouth = Math.random() < 0.5;
      if (goingSouth) {
        const startX = BOULEVARD_MIN_X;
        if (!this.isSpawnAreaBusy(startX, BOULEVARD_EASTBOUND_Z, 10.0)) {
          this.activateConnectorCar(idle, 1);
          return;
        }
      } else {
        const startX = RESIDENTIAL_MAX_X;
        if (!this.isSpawnAreaBusy(startX, RESIDENTIAL_WESTBOUND_Z, 10.0)) {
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
    if (!this.isSpawnAreaBusy(startX, laneZ, 11.0)) {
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
        this.updateThroughCar(car, dt, playerPos);
        break;
      case 'arriving':
        this.updateWaypointCar(car, dt, playerPos, () => {
          car.behavior = 'parked';
          car.lane = 'parking_lot';
          car.parkTimer = 20.0 + Math.random() * 24.0;
        });
        break;
      case 'parked':
        this.updateParkedCar(car, dt);
        break;
      case 'leaving':
        this.updateWaypointCar(car, dt, playerPos, () => {
          this.deactivateCar(car);
        });
        break;
    }
  }

  private updateThroughCar(car: TrafficCar, dt: number, playerPos: THREE.Vector3): void {
    if (car.waypoints.length > 0) {
      this.updateWaypointCar(car, dt, playerPos, () => {
        this.deactivateCar(car);
      });
      return;
    }

    // Pure eastbound / westbound boulevard through-car
    const forwardX = car.dir;
    const playerAhead = this.isObstacleAhead(car, playerPos.x, playerPos.z, forwardX, 0, 5.2, 2.0);
    const carAhead = this.cars.some(
      (other) =>
        other !== car &&
        other.active &&
        this.isObstacleAhead(car, other.x, other.z, forwardX, 0, 7.2, 2.2),
    );
    const step = playerAhead || carAhead ? 0 : car.speed * dt;
    car.x += car.dir * step;
    car.yaw = car.dir > 0 ? Math.PI / 2 : -Math.PI / 2;

    const leftRoad =
      (car.dir > 0 && car.x > BOULEVARD_MAX_X) || (car.dir < 0 && car.x < BOULEVARD_MIN_X);
    if (leftRoad) {
      this.deactivateCar(car);
      return;
    }

    this.updateCarTransform(car);
    this.updateHorizonFade(car);
  }

  private updateWaypointCar(
    car: TrafficCar,
    dt: number,
    playerPos: THREE.Vector3,
    onComplete: () => void,
  ): void {
    if (car.waypointIndex >= car.waypoints.length) {
      onComplete();
      return;
    }

    const target = car.waypoints[car.waypointIndex];
    const dx = target.x - car.x;
    const dz = target.z - car.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.55) {
      if (target.targetYaw !== undefined) {
        car.yaw = target.targetYaw;
      }
      car.waypointIndex++;
      if (car.waypointIndex >= car.waypoints.length) {
        onComplete();
        return;
      }
      this.updateCarTransform(car);
      this.updateHorizonFade(car);
      return;
    }

    const dirX = dx / dist;
    const dirZ = dz / dist;
    const moveAngle = Math.atan2(dx, dz);
    const desiredYaw = target.reverse ? moveAngle + Math.PI : moveAngle;
    car.yaw = this.lerpAngle(car.yaw, desiredYaw, Math.min(1, 5.5 * dt));

    const playerNear =
      this.isObstacleAhead(car, playerPos.x, playerPos.z, dirX, dirZ, 4.6, 2.0) ||
      Math.hypot(playerPos.x - car.x, playerPos.z - car.z) < 2.8;
    const carAhead = this.cars.some(
      (other) =>
        other !== car &&
        other.active &&
        other.behavior !== 'parked' &&
        this.isObstacleAhead(car, other.x, other.z, dirX, dirZ, 6.2, 2.2),
    );

    const effectiveSpeed = playerNear || carAhead ? 0 : Math.min(car.speed, target.speedLimit ?? car.speed);
    const step = Math.min(dist, effectiveSpeed * dt);
    car.x += dirX * step;
    car.z += dirZ * step;

    this.updateCarTransform(car);
    this.updateHorizonFade(car);
  }

  private isObstacleAhead(
    car: TrafficCar,
    ox: number,
    oz: number,
    fwdX: number,
    fwdZ: number,
    lookAhead: number,
    halfWidth: number,
  ): boolean {
    const rx = ox - car.x;
    const rz = oz - car.z;
    const along = rx * fwdX + rz * fwdZ;
    if (along <= 0.5 || along > lookAhead) return false;
    const lateral = Math.abs(rx * -fwdZ + rz * fwdX);
    return lateral < halfWidth;
  }

  private updateParkedCar(car: TrafficCar, dt: number): void {
    car.parkTimer -= dt;
    if (car.parkTimer <= 0) {
      this.startLeaving(car);
    }
  }

  private startLeaving(car: TrafficCar): void {
    const spot = this.parkingSpots.find((s) => s.id === car.assignedSpotId);
    const drivewayX = spot?.drivewayX ?? 33.0;
    if (spot) {
      spot.occupiedBy = null;
    }
    car.assignedSpotId = null;
    car.behavior = 'leaving';
    car.waypointIndex = 0;
    car.speed = 5.6 + Math.random() * 1.2;

    // Smoothly turn left (eastbound +X, z=69.5) or right (westbound -X, z=64.5) onto main boulevard
    const turnEastbound = Math.random() < 0.5;
    car.dir = turnEastbound ? 1 : -1;
    car.lane = turnEastbound ? 'boulevard_eastbound' : 'boulevard_westbound';

    const backZ = Math.abs(car.yaw) < Math.PI * 0.5 ? car.z - 4.2 : car.z + 4.2;
    const waypoints: Waypoint[] = [
      { x: car.x, z: backZ, reverse: true, speedLimit: 2.6 },
    ];

    if (car.z < 45.0) {
      waypoints.push({ x: drivewayX, z: LOT_UPPER_AISLE_Z, speedLimit: 3.8 });
    }
    waypoints.push({ x: drivewayX, z: LOT_AISLE_Z, speedLimit: 3.8 });

    if (turnEastbound) {
      // Smooth wide left turn across westbound lane into eastbound lane (z = 69.5)
      waypoints.push(
        { x: drivewayX, z: 64.5, speedLimit: 3.6 },
        { x: drivewayX + 2.8, z: 67.5, speedLimit: 3.8 },
        { x: drivewayX + 6.5, z: BOULEVARD_EASTBOUND_Z, speedLimit: 4.8 },
        { x: BOULEVARD_MAX_X + 0.5, z: BOULEVARD_EASTBOUND_Z, speedLimit: car.speed },
      );
    } else {
      // Smooth right turn into westbound lane (z = 64.5)
      waypoints.push(
        { x: drivewayX - 2.4, z: 63.2, speedLimit: 3.6 },
        { x: drivewayX - 6.0, z: BOULEVARD_WESTBOUND_Z, speedLimit: 4.6 },
        { x: BOULEVARD_MIN_X - 0.5, z: BOULEVARD_WESTBOUND_Z, speedLimit: car.speed },
      );
    }

    car.waypoints = waypoints;
  }

  /**
   * Computes horizon-only opacity fade.
   * Cars remain 100% opaque everywhere in the parking lot, connector road, and main viewing
   * corridor; fading ONLY occurs near the far west/east horizon ends of the roads.
   */
  private updateHorizonFade(car: TrafficCar): void {
    let alpha = 1.0;

    if (car.z >= 60.0 && car.z <= 73.5) {
      // Main East-West Boulevard: 100% opaque across x in [-10.0, 70.0]
      if (car.x < BOULEVARD_MIN_X + BOULEVARD_FADE_MARGIN) {
        alpha = Math.max(0, (car.x - BOULEVARD_MIN_X) / BOULEVARD_FADE_MARGIN);
      } else if (car.x > BOULEVARD_MAX_X - BOULEVARD_FADE_MARGIN) {
        alpha = Math.max(0, (BOULEVARD_MAX_X - car.x) / BOULEVARD_FADE_MARGIN);
      }
    } else if (car.z >= 90.0) {
      // Residential Street: 100% opaque across x in [33.3, 68.7]
      if (car.x < RESIDENTIAL_MIN_X + RESIDENTIAL_FADE_MARGIN) {
        alpha = Math.max(0, (car.x - RESIDENTIAL_MIN_X) / RESIDENTIAL_FADE_MARGIN);
      } else if (car.x > RESIDENTIAL_MAX_X - RESIDENTIAL_FADE_MARGIN) {
        alpha = Math.max(0, (RESIDENTIAL_MAX_X - car.x) / RESIDENTIAL_FADE_MARGIN);
      }
    }

    car.currentOpacity = Math.max(0, Math.min(1, alpha));
    const isFading = car.currentOpacity < 0.999;

    for (const entry of car.fadeEntries) {
      entry.material.opacity = entry.baseOpacity * car.currentOpacity;
      entry.material.transparent = entry.baseTransparent || isFading;
      entry.material.depthWrite = entry.baseDepthWrite && !isFading;
    }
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
    const rig = createDrivableCarModel(this.palette, bodyMat);
    rig.root.name = id;
    rig.root.visible = false;

    // Keep traffic headlight cones compact and subtle so they never look like giant translucent artifacts
    rig.headlightBeams.scale.set(0.5, 0.5, 0.5);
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
        const baseOpacity = isBeam ? Math.min(orig.opacity, 0.06) : orig.opacity;
        cloned.opacity = baseOpacity;
        fadeEntries.push({
          material: cloned,
          baseOpacity,
          baseTransparent: orig.transparent,
          baseDepthWrite: orig.depthWrite,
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
      speed: 6,
      active: false,
      respawnIn: 0,
      parkTimer: 0,
      assignedSpotId: null,
      waypoints: [],
      waypointIndex: 0,
      currentOpacity: 1,
    };
  }

  private activateBoulevardCar(
    car: TrafficCar,
    dir: 1 | -1,
    startX: number,
    fixedSpeed?: number,
  ): void {
    car.behavior = 'through';
    car.dir = dir;
    car.lane = dir > 0 ? 'boulevard_eastbound' : 'boulevard_westbound';
    car.x = startX;
    car.z = dir > 0 ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
    car.yaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    car.speed = fixedSpeed ?? 5.4 + Math.random() * 1.8;
    car.active = true;
    car.respawnIn = 0;
    car.assignedSpotId = null;
    car.waypoints = [];
    car.waypointIndex = 0;

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
    this.updateHorizonFade(car);
  }

  private activateConnectorCar(car: TrafficCar, dir: 1 | -1, startZ?: number): void {
    car.behavior = 'through';
    car.dir = dir;
    car.lane = dir > 0 ? 'connector_southbound' : 'connector_northbound';
    car.speed = 5.2 + Math.random() * 1.4;
    car.active = true;
    car.respawnIn = 0;
    car.assignedSpotId = null;
    car.waypointIndex = 0;

    if (dir > 0) {
      const turnEast = Math.random() < 0.5;
      if (startZ !== undefined) {
        // Initial southbound connector car already on the connector road
        car.x = CONNECTOR_SOUTHBOUND_X;
        car.z = startZ;
        car.yaw = 0;
        car.waypoints = turnEast
          ? [
              { x: CONNECTOR_SOUTHBOUND_X, z: 92.2, speedLimit: 4.5 },
              { x: 50.5, z: RESIDENTIAL_EASTBOUND_Z, speedLimit: 4.2 },
              { x: RESIDENTIAL_MAX_X + 0.4, z: RESIDENTIAL_EASTBOUND_Z, speedLimit: car.speed },
            ]
          : [
              { x: CONNECTOR_SOUTHBOUND_X, z: 90.8, speedLimit: 4.5 },
              { x: 43.0, z: RESIDENTIAL_WESTBOUND_Z, speedLimit: 4.2 },
              { x: RESIDENTIAL_MIN_X - 0.4, z: RESIDENTIAL_WESTBOUND_Z, speedLimit: car.speed },
            ];
      } else {
        // Enter from west boulevard horizon, turn smoothly south down connector onto residential street
        car.x = BOULEVARD_MIN_X;
        car.z = BOULEVARD_EASTBOUND_Z;
        car.yaw = Math.PI / 2;
        car.waypoints = [
          { x: 43.5, z: BOULEVARD_EASTBOUND_Z, speedLimit: car.speed },
          { x: CONNECTOR_SOUTHBOUND_X, z: 72.5, speedLimit: 4.0 },
          { x: CONNECTOR_SOUTHBOUND_X, z: 91.5, speedLimit: 5.0 },
          ...(turnEast
            ? [
                { x: 50.5, z: RESIDENTIAL_EASTBOUND_Z, speedLimit: 4.2 },
                { x: RESIDENTIAL_MAX_X + 0.4, z: RESIDENTIAL_EASTBOUND_Z, speedLimit: car.speed },
              ]
            : [
                { x: 43.0, z: RESIDENTIAL_WESTBOUND_Z, speedLimit: 4.2 },
                { x: RESIDENTIAL_MIN_X - 0.4, z: RESIDENTIAL_WESTBOUND_Z, speedLimit: car.speed },
              ]),
        ];
      }
    } else {
      // Enter from residential street east horizon, turn north up connector onto main boulevard
      const turnWest = Math.random() < 0.6;
      car.x = RESIDENTIAL_MAX_X;
      car.z = RESIDENTIAL_WESTBOUND_Z;
      car.yaw = -Math.PI / 2;
      car.waypoints = [
        { x: 57.0, z: RESIDENTIAL_WESTBOUND_Z, speedLimit: 5.0 },
        { x: CONNECTOR_NORTHBOUND_X, z: 89.5, speedLimit: 4.0 },
        { x: CONNECTOR_NORTHBOUND_X, z: 72.5, speedLimit: 5.0 },
        ...(turnWest
          ? [
              { x: 51.0, z: BOULEVARD_WESTBOUND_Z, speedLimit: 4.2 },
              { x: BOULEVARD_MIN_X - 0.5, z: BOULEVARD_WESTBOUND_Z, speedLimit: car.speed },
            ]
          : [
              { x: 58.0, z: BOULEVARD_EASTBOUND_Z, speedLimit: 4.2 },
              { x: BOULEVARD_MAX_X + 0.5, z: BOULEVARD_EASTBOUND_Z, speedLimit: car.speed },
            ]),
      ];
    }

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
    this.updateHorizonFade(car);
  }

  private activateArrivingCar(car: TrafficCar, spot: ParkingSpot, dir: 1 | -1): void {
    spot.occupiedBy = car.id;
    car.behavior = 'arriving';
    car.dir = dir;
    car.lane = dir > 0 ? 'boulevard_eastbound' : 'boulevard_westbound';
    car.x = dir > 0 ? BOULEVARD_MIN_X : BOULEVARD_MAX_X;
    car.z = dir > 0 ? BOULEVARD_EASTBOUND_Z : BOULEVARD_WESTBOUND_Z;
    car.yaw = dir > 0 ? Math.PI / 2 : -Math.PI / 2;
    car.speed = 5.4 + Math.random() * 1.2;
    car.active = true;
    car.respawnIn = 0;
    car.assignedSpotId = spot.id;
    car.waypointIndex = 0;

    const dX = spot.drivewayX;
    const approachTurn: Waypoint[] =
      dir > 0
        ? [
            // Driving eastbound (+X, z=69.5): smooth left turn into parking driveway
            { x: dX - 5.0, z: BOULEVARD_EASTBOUND_Z, speedLimit: car.speed },
            { x: dX - 1.8, z: 66.8, speedLimit: 3.8 },
            { x: dX, z: 63.0, speedLimit: 3.6 },
          ]
        : [
            // Driving westbound (-X, z=64.5): smooth right turn into parking driveway
            { x: dX + 5.0, z: BOULEVARD_WESTBOUND_Z, speedLimit: car.speed },
            { x: dX + 1.8, z: 63.2, speedLimit: 3.8 },
            { x: dX, z: 61.8, speedLimit: 3.6 },
          ];

    const lotWaypoints: Waypoint[] = [{ x: dX, z: LOT_AISLE_Z, speedLimit: 3.8 }];
    if (spot.z < 45.0) {
      lotWaypoints.push(
        { x: dX, z: LOT_UPPER_AISLE_Z, speedLimit: 3.8 },
        { x: spot.x, z: LOT_UPPER_AISLE_Z, speedLimit: 3.5 },
      );
    } else {
      lotWaypoints.push({ x: spot.x, z: LOT_AISLE_Z, speedLimit: 3.5 });
    }
    lotWaypoints.push({ x: spot.x, z: spot.z, targetYaw: spot.yaw, speedLimit: 2.8 });

    car.waypoints = [...approachTurn, ...lotWaypoints];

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
    car.speed = 4.5;
    car.active = true;
    car.respawnIn = 0;
    car.parkTimer = 18.0 + Math.random() * 22.0;
    car.assignedSpotId = spot.id;
    car.waypoints = [];
    car.waypointIndex = 0;

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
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
    car.active = false;
    car.respawnIn = 1.2 + Math.random() * 2.8;
    car.rig.root.visible = false;
    car.rig.root.position.set(car.x, HIDDEN_Y, car.z);
    this.collision.setColliderEnabled(car.colliderId, false);
    this.collision.updateOrientedBox(
      car.colliderId,
      new THREE.Vector3(car.x, HIDDEN_Y, car.z),
      HALF_EXTENTS,
      car.yaw,
    );
  }

  private lerpAngle(from: number, to: number, t: number): number {
    let diff = (to - from) % (Math.PI * 2);
    if (diff > Math.PI) diff -= Math.PI * 2;
    if (diff < -Math.PI) diff += Math.PI * 2;
    return from + diff * Math.min(1, Math.max(0, t));
  }
}
