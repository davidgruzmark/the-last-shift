import * as THREE from 'three';
import { createDrivableCarModel, type DrivableCarRig } from '../assets/vehicles/DrivableCarModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager } from './CollisionManager';

interface TrafficCar {
  readonly id: string;
  readonly colliderId: string;
  readonly rig: DrivableCarRig;
  readonly bodyMeshes: THREE.Mesh[];
  laneX: number;
  dir: 1 | -1;
  speed: number;
  z: number;
  active: boolean;
  respawnIn: number;
}

const ROAD_MIN_Z = 75.4;
const ROAD_MAX_Z = 88.6;
const HALF_EXTENTS = new THREE.Vector3(0.9, 0.78, 2.07);
const LANE_WEST_X = 46.55;
const LANE_EAST_X = 54.45;
const LANE_CAPTURE_X = 1.35;
const POOL_SIZE = 4;
const HIDDEN_Y = -40;

/**
 * Randomized lot-to-home traffic. Cars spawn on a timer, drive one pass,
 * then leave the road and return later with a new lane, speed, and color.
 */
export class RoadTrafficSystem {
  readonly group = new THREE.Group();
  private readonly cars: TrafficCar[] = [];
  private readonly collision: CollisionManager;
  private readonly palette: MaterialPalette;
  private spawnCooldown = 0.4;

  constructor(palette: MaterialPalette, collision: CollisionManager) {
    this.collision = collision;
    this.palette = palette;
    this.group.name = 'RoadTraffic';

    for (let i = 0; i < POOL_SIZE; i++) {
      this.cars.push(this.createPooledCar(`traffic-${i}`));
    }
    this.activateCar(this.cars[0], 1, 77.2);
    this.activateCar(this.cars[1], -1, 86.8);
  }

  getCars(): readonly { id: string; position: THREE.Vector3; moving: boolean }[] {
    return this.cars
      .filter((car) => car.active)
      .map((car) => ({
        id: car.id,
        position: new THREE.Vector3(car.laneX, 0, car.z),
        moving: true,
      }));
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    if (dt <= 0) return;
    this.spawnCooldown -= dt;
    if (this.spawnCooldown <= 0) {
      const idle = this.cars.find((car) => !car.active && car.respawnIn <= 0);
      if (idle) {
        const dir: 1 | -1 = Math.random() < 0.5 ? 1 : -1;
        const startZ = dir > 0 ? ROAD_MIN_Z : ROAD_MAX_Z;
        const laneBusy = this.cars.some(
          (car) => car.active && car.dir === dir && Math.abs(car.z - startZ) < 7.5,
        );
        if (!laneBusy) this.activateCar(idle, dir, startZ);
      }
      this.spawnCooldown = 1.6 + Math.random() * 2.8;
    }

    for (const car of this.cars) {
      if (!car.active) {
        car.respawnIn = Math.max(0, car.respawnIn - dt);
        continue;
      }
      const aheadZ = car.z + car.dir * 4.2;
      const playerAhead =
        Math.abs(playerPos.x - car.laneX) < LANE_CAPTURE_X &&
        Math.abs(playerPos.z - aheadZ) < 4.4 &&
        Math.sign(playerPos.z - car.z || car.dir) === car.dir;
      const step = playerAhead ? 0 : car.speed * dt;
      car.z += car.dir * step;
      const leftRoad = (car.dir > 0 && car.z > ROAD_MAX_Z) || (car.dir < 0 && car.z < ROAD_MIN_Z);
      if (leftRoad) {
        this.deactivateCar(car);
        continue;
      }

      const yaw = car.dir > 0 ? 0 : Math.PI;
      car.rig.root.position.set(car.laneX, 0, car.z);
      car.rig.root.rotation.y = yaw;
      this.collision.updateOrientedBox(
        car.colliderId,
        new THREE.Vector3(car.laneX, HALF_EXTENTS.y, car.z),
        HALF_EXTENTS,
        yaw,
      );
    }
  }

  private createPooledCar(id: string): TrafficCar {
    const bodyMat = this.palette.carColors[0];
    const rig = createDrivableCarModel(this.palette, bodyMat);
    rig.root.name = id;
    rig.root.visible = false;
    this.group.add(rig.root);
    const bodyMeshes: THREE.Mesh[] = [];
    rig.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material === bodyMat) bodyMeshes.push(obj);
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
      laneX: LANE_WEST_X,
      dir: 1,
      speed: 6,
      z: ROAD_MIN_Z,
      active: false,
      respawnIn: 0,
    };
  }

  private activateCar(car: TrafficCar, dir: 1 | -1, z: number): void {
    car.dir = dir;
    car.laneX = dir > 0 ? LANE_WEST_X : LANE_EAST_X;
    car.speed = 5.1 + Math.random() * 2.4;
    car.z = z;
    car.active = true;
    car.respawnIn = 0;
    const colors = this.palette.carColors;
    const bodyMat = colors[Math.floor(Math.random() * colors.length)] ?? colors[0];
    for (const mesh of car.bodyMeshes) mesh.material = bodyMat;
    const yaw = dir > 0 ? 0 : Math.PI;
    car.rig.root.visible = true;
    car.rig.root.position.set(car.laneX, 0, car.z);
    car.rig.root.rotation.y = yaw;
    this.collision.setColliderEnabled(car.colliderId, true);
    this.collision.updateOrientedBox(
      car.colliderId,
      new THREE.Vector3(car.laneX, HALF_EXTENTS.y, car.z),
      HALF_EXTENTS,
      yaw,
    );
  }

  private deactivateCar(car: TrafficCar): void {
    car.active = false;
    car.respawnIn = 1.2 + Math.random() * 3.4;
    car.rig.root.visible = false;
    car.rig.root.position.set(car.laneX, HIDDEN_Y, car.z);
    this.collision.setColliderEnabled(car.colliderId, false);
    this.collision.updateOrientedBox(
      car.colliderId,
      new THREE.Vector3(car.laneX, HIDDEN_Y, car.z),
      HALF_EXTENTS,
      car.dir > 0 ? 0 : Math.PI,
    );
  }
}
