import * as THREE from 'three';
import { createDrivableCarModel, type DrivableCarRig } from '../assets/vehicles/DrivableCarModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager } from './CollisionManager';

interface TrafficCar {
  readonly id: string;
  readonly colliderId: string;
  readonly rig: DrivableCarRig;
  readonly laneX: number;
  readonly dir: 1 | -1;
  readonly speed: number;
  z: number;
}

const ROAD_MIN_Z = 75.4;
const ROAD_MAX_Z = 88.6;
const HALF_EXTENTS = new THREE.Vector3(0.9, 0.78, 2.07);
const LANE_WEST_X = 46.55;
const LANE_EAST_X = 54.45;
const LANE_CAPTURE_X = 1.35;

/**
 * Small looping traffic on the lot-to-home road. Cars stay in their lanes,
 * pause when the player is close ahead, and wrap so the route never stays blocked.
 */
export class RoadTrafficSystem {
  readonly group = new THREE.Group();
  private readonly cars: TrafficCar[] = [];
  private readonly collision: CollisionManager;

  constructor(palette: MaterialPalette, collision: CollisionManager) {
    this.collision = collision;
    this.group.name = 'RoadTraffic';

    this.spawnCar(palette, 'traffic-west', LANE_WEST_X, 1, 6.4, 77.2, palette.carColors[1] ?? palette.ikeaBlue);
    this.spawnCar(palette, 'traffic-east', LANE_EAST_X, -1, 5.6, 86.8, palette.carColors[2] ?? palette.carColors[0]);
  }

  getCars(): readonly { id: string; position: THREE.Vector3; moving: boolean }[] {
    return this.cars.map((car) => ({
      id: car.id,
      position: new THREE.Vector3(car.laneX, 0, car.z),
      moving: true,
    }));
  }

  update(dt: number, playerPos: THREE.Vector3): void {
    if (dt <= 0) return;
    for (const car of this.cars) {
      const aheadZ = car.z + car.dir * 4.2;
      const playerAhead =
        Math.abs(playerPos.x - car.laneX) < LANE_CAPTURE_X &&
        Math.abs(playerPos.z - aheadZ) < 4.4 &&
        Math.sign(playerPos.z - car.z || car.dir) === car.dir;
      const step = playerAhead ? 0 : car.speed * dt;
      car.z += car.dir * step;
      if (car.dir > 0 && car.z > ROAD_MAX_Z) car.z = ROAD_MIN_Z;
      if (car.dir < 0 && car.z < ROAD_MIN_Z) car.z = ROAD_MAX_Z;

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

  private spawnCar(
    palette: MaterialPalette,
    id: string,
    laneX: number,
    dir: 1 | -1,
    speed: number,
    z: number,
    bodyMat: THREE.MeshStandardMaterial,
  ): void {
    const rig = createDrivableCarModel(palette, bodyMat);
    rig.root.name = id;
    const yaw = dir > 0 ? 0 : Math.PI;
    rig.root.position.set(laneX, 0, z);
    rig.root.rotation.y = yaw;
    this.group.add(rig.root);

    const colliderId = `traffic-col-${id}`;
    this.collision.addOrientedBox(
      colliderId,
      new THREE.Vector3(laneX, HALF_EXTENTS.y, z),
      HALF_EXTENTS,
      yaw,
      false,
    );
    this.cars.push({ id, colliderId, rig, laneX, dir, speed, z });
  }
}
