import * as THREE from 'three';
import { createDrivableCarModel, type DrivableCarRig } from '../assets/vehicles/DrivableCarModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager } from './CollisionManager';

type CarBehavior = 'through' | 'arriving' | 'parked' | 'leaving';

interface Waypoint {
  x: number;
  z: number;
  targetYaw?: number;
  reverse?: boolean;
}

interface TrafficCar {
  readonly id: string;
  readonly colliderId: string;
  readonly rig: DrivableCarRig;
  readonly bodyMeshes: THREE.Mesh[];
  readonly clonedMaterials: THREE.Material[];
  behavior: CarBehavior;
  laneX: number;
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
  occupiedBy: string | null;
}

const ROAD_MIN_Z = 75.4;
const ROAD_MAX_Z = 88.6;
const HALF_EXTENTS = new THREE.Vector3(0.9, 0.78, 2.07);
const LANE_WEST_X = 46.55;
const LANE_EAST_X = 54.45;
const LANE_CAPTURE_X = 1.35;
const FADE_MARGIN = 4.2;
const POOL_SIZE = 6;
const HIDDEN_Y = -40;

const PARKING_EXIT_X = 50.5;
const PARKING_EXIT_Z = 74.0;
const PARKING_BOULEVARD_Z = 67.0;

/**
 * Realistic parking lot and road traffic system:
 * - Cars arrive from road horizon and smoothly park in designated spots.
 * - Parked cars periodically back out, drive to the road, turn toward horizon.
 * - Distance-based alpha fade prevents popping at all horizon boundaries.
 * - Cloned materials per car ensure fading one car never affects others.
 */
export class RoadTrafficSystem {
  readonly group = new THREE.Group();
  private readonly cars: TrafficCar[] = [];
  private readonly collision: CollisionManager;
  private readonly palette: MaterialPalette;
  private spawnCooldown = 1.2;

  private readonly parkingSpots: ParkingSpot[] = [
    { id: 'spot-1', x: 22.0, z: 33.5, yaw: 0, occupiedBy: null },
    { id: 'spot-2', x: 30.0, z: 55.0, yaw: Math.PI, occupiedBy: null },
    { id: 'spot-3', x: 38.0, z: 55.0, yaw: 0, occupiedBy: null },
  ];

  constructor(palette: MaterialPalette, collision: CollisionManager) {
    this.collision = collision;
    this.palette = palette;
    this.group.name = 'RoadTraffic';

    for (let i = 0; i < POOL_SIZE; i++) {
      this.cars.push(this.createPooledCar(`traffic-${i}`));
    }

    // Baseline initial traffic cars (satisfies existing test expectations)
    this.activateThroughCar(this.cars[0], 1, 77.2);
    this.activateThroughCar(this.cars[1], -1, 86.8);

    // Initial parked visitor car to make parking lot feel active right away
    this.activateParkedCar(this.cars[2], this.parkingSpots[1]);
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

  update(dt: number, playerPos: THREE.Vector3): void {
    if (dt <= 0) return;

    this.spawnCooldown -= dt;
    if (this.spawnCooldown <= 0) {
      this.spawnCooldown = 2.4 + Math.random() * 3.2;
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
    // ~35% chance to spawn an arriving visitor car if a parking spot is open
    if (openSpot && Math.random() < 0.38) {
      const laneBusy = this.cars.some(
        (c) => c.active && c.dir === -1 && Math.abs(c.z - ROAD_MAX_Z) < 7.0,
      );
      if (!laneBusy) {
        this.activateArrivingCar(idle, openSpot);
        return;
      }
    }

    // Otherwise spawn road through-traffic
    const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
    const startZ = dir > 0 ? ROAD_MIN_Z : ROAD_MAX_Z;
    const laneBusy = this.cars.some(
      (c) => c.active && c.dir === dir && Math.abs(c.z - startZ) < 7.5,
    );
    if (!laneBusy) {
      this.activateThroughCar(idle, dir, startZ);
    }
  }

  private updateCarLifecycle(car: TrafficCar, dt: number, playerPos: THREE.Vector3): void {
    switch (car.behavior) {
      case 'through':
        this.updateThroughCar(car, dt, playerPos);
        break;
      case 'arriving':
        this.updateArrivingCar(car, dt, playerPos);
        break;
      case 'parked':
        this.updateParkedCar(car, dt);
        break;
      case 'leaving':
        this.updateLeavingCar(car, dt, playerPos);
        break;
    }
  }

  private updateThroughCar(car: TrafficCar, dt: number, playerPos: THREE.Vector3): void {
    const aheadZ = car.z + car.dir * 4.2;
    const playerAhead =
      Math.abs(playerPos.x - car.laneX) < LANE_CAPTURE_X &&
      Math.abs(playerPos.z - aheadZ) < 4.4 &&
      Math.sign(playerPos.z - car.z || car.dir) === car.dir;
    const step = playerAhead ? 0 : car.speed * dt;
    car.z += car.dir * step;
    car.x = car.laneX;

    const leftRoad = (car.dir > 0 && car.z > ROAD_MAX_Z) || (car.dir < 0 && car.z < ROAD_MIN_Z);
    if (leftRoad) {
      this.deactivateCar(car);
      return;
    }

    const yaw = car.dir > 0 ? 0 : Math.PI;
    car.yaw = yaw;
    this.updateCarTransform(car);
    this.updateDistanceFade(car);
  }

  private updateArrivingCar(car: TrafficCar, dt: number, playerPos: THREE.Vector3): void {
    if (car.waypointIndex >= car.waypoints.length) {
      // Reached spot; switch to parked
      car.behavior = 'parked';
      car.parkTimer = 22.0 + Math.random() * 26.0;
      return;
    }

    const target = car.waypoints[car.waypointIndex];
    const dx = target.x - car.x;
    const dz = target.z - car.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.45) {
      car.waypointIndex++;
      if (car.waypointIndex >= car.waypoints.length) {
        car.behavior = 'parked';
        car.parkTimer = 22.0 + Math.random() * 26.0;
        return;
      }
    }

    const targetYaw = target.targetYaw ?? Math.atan2(dx, dz);
    car.yaw = this.lerpAngle(car.yaw, targetYaw, 6.0 * dt);

    const distToPlayer = Math.hypot(playerPos.x - car.x, playerPos.z - car.z);
    const effectiveSpeed = distToPlayer < 3.0 ? 0 : car.speed;
    const step = Math.min(dist, effectiveSpeed * dt);
    const moveAngle = Math.atan2(dx, dz);
    car.x += Math.sin(moveAngle) * step;
    car.z += Math.cos(moveAngle) * step;

    this.updateCarTransform(car);
    this.updateDistanceFade(car);
  }

  private updateParkedCar(car: TrafficCar, dt: number): void {
    car.parkTimer -= dt;
    if (car.parkTimer <= 0) {
      this.startLeaving(car);
    }
  }

  private updateLeavingCar(car: TrafficCar, dt: number, playerPos: THREE.Vector3): void {
    if (car.waypointIndex >= car.waypoints.length) {
      // Reached end of departure route; despawn
      this.deactivateCar(car);
      return;
    }

    const target = car.waypoints[car.waypointIndex];
    const dx = target.x - car.x;
    const dz = target.z - car.z;
    const dist = Math.hypot(dx, dz);

    if (dist < 0.5) {
      car.waypointIndex++;
      if (car.waypointIndex >= car.waypoints.length) {
        this.deactivateCar(car);
        return;
      }
    }

    const moveAngle = Math.atan2(dx, dz);
    const targetYaw = target.reverse ? moveAngle + Math.PI : target.targetYaw ?? moveAngle;
    car.yaw = this.lerpAngle(car.yaw, targetYaw, 5.0 * dt);

    const distToPlayer = Math.hypot(playerPos.x - car.x, playerPos.z - car.z);
    const effectiveSpeed = distToPlayer < 3.0 ? 0 : car.speed;
    const step = Math.min(dist, effectiveSpeed * dt);
    car.x += Math.sin(moveAngle) * step;
    car.z += Math.cos(moveAngle) * step;

    this.updateCarTransform(car);
    this.updateDistanceFade(car);
  }

  private startLeaving(car: TrafficCar): void {
    const spot = this.parkingSpots.find((s) => s.id === car.assignedSpotId);
    if (spot) {
      spot.occupiedBy = null;
    }
    car.assignedSpotId = null;
    car.behavior = 'leaving';
    car.waypointIndex = 0;
    car.speed = 4.2 + Math.random() * 1.8;

    // Turn left or right toward road horizon
    const turnLeft = Math.random() < 0.5;
    const exitLaneX = turnLeft ? LANE_WEST_X : LANE_EAST_X;

    // Back out into aisle, navigate to parking exit, drive onto road and toward horizon
    const backZ = car.yaw === 0 ? car.z - 4.2 : car.z + 4.2;
    car.waypoints = [
      { x: car.x, z: backZ, reverse: true },
      { x: PARKING_EXIT_X, z: PARKING_BOULEVARD_Z },
      { x: PARKING_EXIT_X, z: PARKING_EXIT_Z },
      { x: exitLaneX, z: 78.0 },
      { x: exitLaneX, z: ROAD_MAX_Z + 1.0 },
    ];
  }

  private updateDistanceFade(car: TrafficCar): void {
    let alpha = 1.0;
    if (car.z >= ROAD_MAX_Z - FADE_MARGIN) {
      // Fade into/out of south horizon
      alpha = Math.max(0, (ROAD_MAX_Z - car.z) / FADE_MARGIN);
    } else if (car.z <= ROAD_MIN_Z + FADE_MARGIN && car.behavior === 'through') {
      // Fade into/out of north horizon
      alpha = Math.max(0, (car.z - ROAD_MIN_Z) / FADE_MARGIN);
    }

    car.currentOpacity = Math.max(0, Math.min(1, alpha));
    for (const mat of car.clonedMaterials) {
      mat.transparent = car.currentOpacity < 0.999;
      mat.opacity = car.currentOpacity;
    }

    // Despawn once faded out at boundary
    if (car.currentOpacity <= 0.02 && car.z >= ROAD_MAX_Z - 0.2) {
      this.deactivateCar(car);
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
    this.group.add(rig.root);

    const bodyMeshes: THREE.Mesh[] = [];
    const clonedMaterials: THREE.Material[] = [];

    // Clone all materials per car so opacity changes never bleed into other cars or assets
    rig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (Array.isArray(obj.material)) {
          obj.material = obj.material.map((m) => m.clone());
          clonedMaterials.push(...obj.material);
        } else if (obj.material) {
          obj.material = obj.material.clone();
          clonedMaterials.push(obj.material);
        }
        if (obj.material === bodyMat || (obj.material as THREE.MeshStandardMaterial).color) {
          bodyMeshes.push(obj);
        }
      }
    });

    const colliderId = `traffic-col-${id}`;
    this.collision.addOrientedBox(
      colliderId,
      new THREE.Vector3(LANE_WEST_X, HIDDEN_Y, ROAD_MIN_Z),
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
      clonedMaterials,
      behavior: 'through',
      laneX: LANE_WEST_X,
      x: LANE_WEST_X,
      z: ROAD_MIN_Z,
      yaw: 0,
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

  private activateThroughCar(car: TrafficCar, dir: 1 | -1, z: number): void {
    car.behavior = 'through';
    car.dir = dir;
    car.laneX = dir > 0 ? LANE_WEST_X : LANE_EAST_X;
    car.x = car.laneX;
    car.z = z;
    car.yaw = dir > 0 ? 0 : Math.PI;
    car.speed = 5.1 + Math.random() * 2.4;
    car.active = true;
    car.respawnIn = 0;
    car.assignedSpotId = null;

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
    this.updateDistanceFade(car);
  }

  private activateArrivingCar(car: TrafficCar, spot: ParkingSpot): void {
    spot.occupiedBy = car.id;
    car.behavior = 'arriving';
    car.dir = -1;
    car.laneX = LANE_EAST_X;
    car.x = LANE_EAST_X;
    car.z = ROAD_MAX_Z;
    car.yaw = Math.PI;
    car.speed = 4.8 + Math.random() * 1.8;
    car.active = true;
    car.respawnIn = 0;
    car.assignedSpotId = spot.id;
    car.waypointIndex = 0;

    // Route: enter from road horizon -> parking entrance -> access aisle -> spot
    car.waypoints = [
      { x: LANE_EAST_X, z: 76.0 },
      { x: PARKING_EXIT_X, z: PARKING_EXIT_Z },
      { x: PARKING_EXIT_X, z: PARKING_BOULEVARD_Z },
      { x: spot.x, z: PARKING_BOULEVARD_Z },
      { x: spot.x, z: spot.z, targetYaw: spot.yaw },
    ];

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
    this.updateDistanceFade(car);
  }

  private activateParkedCar(car: TrafficCar, spot: ParkingSpot): void {
    spot.occupiedBy = car.id;
    car.behavior = 'parked';
    car.x = spot.x;
    car.z = spot.z;
    car.yaw = spot.yaw;
    car.laneX = spot.x;
    car.speed = 4.5;
    car.active = true;
    car.respawnIn = 0;
    car.parkTimer = 18.0 + Math.random() * 22.0;
    car.assignedSpotId = spot.id;

    this.assignRandomColor(car);
    this.enableCarVisuals(car);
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
    car.respawnIn = 1.2 + Math.random() * 3.4;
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
