import * as THREE from 'three';
import { createPitchConeMesh } from '../assets/collectibles/FootballModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import { WORLD_ZONES } from '../config/constants';
import type { CollisionManager } from '../world/CollisionManager';
import type { VehicleController } from './VehicleController';

export type DynamicPropKind = 'cone' | 'barrier' | 'crate' | 'pallet';

export interface DynamicPropConfig {
  id: string;
  kind: DynamicPropKind;
  mesh: THREE.Object3D;
  position: THREE.Vector3;
  mass: number;
  radius: number;
  height: number;
  maxTiltRad: number;
  carSpeedRetention: number;
  yaw?: number;
}

export interface DynamicPropState {
  id: string;
  kind: DynamicPropKind;
  mesh: THREE.Object3D;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  yaw: number;
  angularVelocity: number;
  tiltX: number;
  tiltZ: number;
  tiltVelX: number;
  tiltVelZ: number;
  mass: number;
  radius: number;
  height: number;
  maxTiltRad: number;
  carSpeedRetention: number;
  hitCount: number;
}

function createPlasticBarrierMesh(palette: MaterialPalette): THREE.Group {
  const group = new THREE.Group();
  const legMat = palette.metalGrey;
  [-0.52, 0.52].forEach((lx) => {
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.56), legMat);
    foot.position.set(lx, 0.04, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.84, 0.08), legMat);
    leg.position.set(lx, 0.45, 0);
    group.add(foot, leg);
  });

  const board = new THREE.Mesh(
    new THREE.BoxGeometry(1.24, 0.24, 0.08),
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.5 }),
  );
  board.position.set(0, 0.72, 0);
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.245, 0.086),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.45 }),
  );
  stripe.position.set(0, 0.72, 0);
  group.add(board, stripe);
  return group;
}

function createLooseCrateMesh(palette: MaterialPalette): THREE.Group {
  const group = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.62, 0.76), palette.boxLabel);
  box.position.y = 0.31;
  box.castShadow = true;
  box.receiveShadow = true;
  const tape = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.63, 0.77), palette.ikeaYellow);
  tape.position.y = 0.31;
  group.add(box, tape);
  return group;
}

function createLoosePalletMesh(palette: MaterialPalette): THREE.Group {
  const group = new THREE.Group();
  const slatGeo = new THREE.BoxGeometry(1.18, 0.045, 0.22);
  [-0.4, 0, 0.4].forEach((zOff) => {
    const slat = new THREE.Mesh(slatGeo, palette.wood);
    slat.position.set(0, 0.14, zOff);
    slat.castShadow = true;
    slat.receiveShadow = true;
    group.add(slat);
  });
  const blockGeo = new THREE.BoxGeometry(0.16, 0.11, 0.16);
  [-0.46, 0, 0.46].forEach((xOff) => {
    [-0.4, 0.4].forEach((zOff) => {
      const block = new THREE.Mesh(blockGeo, palette.darkWood);
      block.position.set(xOff, 0.055, zOff);
      block.castShadow = true;
      group.add(block);
    });
  });
  return group;
}

/**
 * Lightweight physics simulation for selected movable exterior props (traffic cones,
 * plastic barriers, stray crates, and loose wooden pallets) without converting
 * static store geometry, parked cars, or mission items into dynamic rigid bodies.
 */
export class DynamicPropSystem {
  readonly group = new THREE.Group();
  private readonly props: DynamicPropState[] = [];
  private readonly collision: CollisionManager;

  constructor(collision: CollisionManager) {
    this.group.name = 'DynamicPropsRoot';
    this.collision = collision;
  }

  registerProp(config: DynamicPropConfig): DynamicPropState {
    const state: DynamicPropState = {
      id: config.id,
      kind: config.kind,
      mesh: config.mesh,
      position: config.position.clone(),
      velocity: new THREE.Vector3(),
      yaw: config.yaw ?? 0,
      angularVelocity: 0,
      tiltX: 0,
      tiltZ: 0,
      tiltVelX: 0,
      tiltVelZ: 0,
      mass: Math.max(0.25, config.mass),
      radius: config.radius,
      height: config.height,
      maxTiltRad: config.maxTiltRad,
      carSpeedRetention: config.carSpeedRetention,
      hitCount: 0,
    };
    state.mesh.position.copy(state.position);
    state.mesh.rotation.set(0, state.yaw, 0);
    this.group.add(state.mesh);
    this.props.push(state);
    return state;
  }

  getProps(): readonly DynamicPropState[] {
    return this.props;
  }

  getProp(id: string): DynamicPropState | undefined {
    return this.props.find((p) => p.id === id);
  }

  /**
   * Populates curated lightweight cones, barriers, crates, and pallets along
   * open Parking Lot and loading driveway margins without blocking spawn or doors.
   */
  populateParkingLotProps(palette: MaterialPalette): void {
    const specs: Array<{ id: string; kind: DynamicPropKind; x: number; z: number; yaw?: number }> = [
      { id: 'dyn-cone-1', kind: 'cone', x: 10.2, z: 31.8 },
      { id: 'dyn-cone-2', kind: 'cone', x: 11.8, z: 42.5 },
      { id: 'dyn-cone-3', kind: 'cone', x: 17.5, z: 42.5 },
      { id: 'dyn-cone-4', kind: 'cone', x: 26.8, z: 31.0 },
      { id: 'dyn-cone-5', kind: 'cone', x: 53.5, z: 43.0 },
      { id: 'dyn-barrier-1', kind: 'barrier', x: 8.0, z: 48.0, yaw: 0.12 },
      { id: 'dyn-barrier-2', kind: 'barrier', x: 28.0, z: 49.0, yaw: -0.15 },
      { id: 'dyn-crate-1', kind: 'crate', x: -3.5, z: 29.0, yaw: 0.25 },
      { id: 'dyn-crate-2', kind: 'crate', x: -4.8, z: 29.4, yaw: -0.18 },
      { id: 'dyn-crate-3', kind: 'crate', x: 49.5, z: 36.5, yaw: 0.4 },
      { id: 'dyn-pallet-1', kind: 'pallet', x: -5.2, z: 39.0, yaw: 0.1 },
      { id: 'dyn-pallet-2', kind: 'pallet', x: 52.5, z: 36.5, yaw: Math.PI / 2 },
    ];

    for (const spec of specs) {
      let mesh: THREE.Object3D;
      let mass: number;
      let radius: number;
      let height: number;
      let maxTiltRad: number;
      let carSpeedRetention: number;

      if (spec.kind === 'cone') {
        mesh = createPitchConeMesh();
        mass = 0.45;
        radius = 0.28;
        height = 0.46;
        maxTiltRad = 1.32;
        carSpeedRetention = 0.985;
      } else if (spec.kind === 'barrier') {
        mesh = createPlasticBarrierMesh(palette);
        mass = 1.1;
        radius = 0.62;
        height = 0.88;
        maxTiltRad = 1.35;
        carSpeedRetention = 0.945;
      } else if (spec.kind === 'crate') {
        mesh = createLooseCrateMesh(palette);
        mass = 1.4;
        radius = 0.48;
        height = 0.64;
        maxTiltRad = 0.34;
        carSpeedRetention = 0.93;
      } else {
        mesh = createLoosePalletMesh(palette);
        mass = 2.8;
        radius = 0.72;
        height = 0.22;
        maxTiltRad = 0.18;
        carSpeedRetention = 0.88;
      }

      this.registerProp({
        id: spec.id,
        kind: spec.kind,
        mesh,
        position: new THREE.Vector3(spec.x, 0, spec.z),
        mass,
        radius,
        height,
        maxTiltRad,
        carSpeedRetention,
        yaw: spec.yaw ?? 0,
      });
    }
  }

  update(dt: number, vehicles: readonly VehicleController[]): void {
    if (dt <= 0) return;

    // 1. Vehicle-vs-prop impulse & separation
    for (const vehicle of vehicles) {
      const carSpeed = vehicle.getSpeed();
      const speedAbs = Math.abs(carSpeed);
      if (speedAbs < 0.2) continue;

      const sinY = Math.sin(vehicle.yaw);
      const cosY = Math.cos(vehicle.yaw);
      const travelSign = carSpeed >= 0 ? 1 : -1;
      const fwdX = sinY * travelSign;
      const fwdZ = cosY * travelSign;

      const bodyRadius = Math.min(vehicle.rig.halfExtents.x, vehicle.rig.halfExtents.z) * 0.96;
      const span = Math.max(0, vehicle.rig.halfExtents.z - bodyRadius * 0.85);
      const sampleOffsets = [-span, 0, span];

      for (const prop of this.props) {
        let deepestOverlap = 0;
        let sepX = 0;
        let sepZ = 0;

        for (const zOff of sampleOffsets) {
          const sx = vehicle.position.x + sinY * zOff;
          const sz = vehicle.position.z + cosY * zOff;
          const dx = prop.position.x - sx;
          const dz = prop.position.z - sz;
          const minDist = bodyRadius + prop.radius;
          const distSq = dx * dx + dz * dz;
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(distSq);
            const overlap = minDist - dist;
            if (overlap > deepestOverlap) {
              deepestOverlap = overlap;
              if (dist > 0.0001) {
                sepX = dx / dist;
                sepZ = dz / dist;
              } else {
                sepX = fwdX;
                sepZ = fwdZ;
              }
            }
          }
        }

        if (deepestOverlap > 0) {
          // Separate prop cleanly outside the car body footprint
          prop.position.x += sepX * (deepestOverlap + 0.04);
          prop.position.z += sepZ * (deepestOverlap + 0.04);

          const impulseMag = Math.min(13.5, Math.max(2.0, speedAbs * 1.45) / prop.mass);
          const dirX = THREE.MathUtils.lerp(sepX, fwdX, 0.55);
          const dirZ = THREE.MathUtils.lerp(sepZ, fwdZ, 0.55);
          const dirLen = Math.hypot(dirX, dirZ) || 1;
          const nx = dirX / dirLen;
          const nz = dirZ / dirLen;

          prop.velocity.x = nx * impulseMag;
          prop.velocity.z = nz * impulseMag;
          prop.hitCount += 1;

          // Impart topple tilt & angular spin
          const spinSign = sepX * fwdZ - sepZ * fwdX >= 0 ? 1 : -1;
          prop.angularVelocity = spinSign * Math.min(8.5, impulseMag * 0.9);
          prop.tiltVelX += (nz * impulseMag * 1.6) / Math.max(0.6, prop.mass);
          prop.tiltVelZ += (-nx * impulseMag * 1.6) / Math.max(0.6, prop.mass);

          vehicle.applyCollisionDrag(prop.carSpeedRetention);
        }
      }
    }

    // 2. Soft prop-to-prop scatter separation
    for (let i = 0; i < this.props.length; i++) {
      const a = this.props[i];
      for (let j = i + 1; j < this.props.length; j++) {
        const b = this.props[j];
        const dx = b.position.x - a.position.x;
        const dz = b.position.z - a.position.z;
        const minDist = (a.radius + b.radius) * 0.92;
        const distSq = dx * dx + dz * dz;
        if (distSq > 0.0001 && distSq < minDist * minDist) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const nz = dz / dist;
          const push = (minDist - dist) * 0.5;
          a.position.x -= nx * push;
          a.position.z -= nz * push;
          b.position.x += nx * push;
          b.position.z += nz * push;

          const relSpeed = a.velocity.distanceTo(b.velocity);
          if (relSpeed > 0.4) {
            const share = Math.min(4.0, relSpeed * 0.45);
            b.velocity.x += nx * (share / b.mass);
            b.velocity.z += nz * (share / b.mass);
            a.velocity.x -= nx * (share / a.mass);
            a.velocity.z -= nz * (share / a.mass);
          }
        }
      }
    }

    // 3. Integrate prop slide, wall/bound containment, topple damping & mesh transform
    const minX = WORLD_ZONES.parkingLot.minX + 1.2;
    const maxX = WORLD_ZONES.parkingLot.maxX - 1.2;
    const minZ = WORLD_ZONES.parkingLot.minZ + 1.4; // Keep outside building doors at z = 25
    const maxZ = WORLD_ZONES.parkingLot.maxZ - 1.2;

    for (const prop of this.props) {
      const speedSq = prop.velocity.lengthSq();
      if (speedSq > 0.0004) {
        const candX = prop.position.x + prop.velocity.x * dt;
        const candZ = prop.position.z + prop.velocity.z * dt;

        // Check static world collision per axis so sliding along walls/parked cars stays smooth
        const tryX = new THREE.Vector3(candX, prop.position.y, prop.position.z);
        if (candX >= minX && candX <= maxX && this.collision.isPositionClear(tryX, prop.radius, prop.height)) {
          prop.position.x = candX;
        } else {
          prop.velocity.x *= -0.35;
        }

        const tryZ = new THREE.Vector3(prop.position.x, prop.position.y, candZ);
        if (candZ >= minZ && candZ <= maxZ && this.collision.isPositionClear(tryZ, prop.radius, prop.height)) {
          prop.position.z = candZ;
        } else {
          prop.velocity.z *= -0.35;
        }

        const friction = Math.exp(-3.4 * dt);
        prop.velocity.multiplyScalar(friction);
      } else {
        prop.velocity.set(0, 0, 0);
      }

      // Hard outer safety clamp (guarantees props can never leave outdoor apron or NaN)
      prop.position.x = THREE.MathUtils.clamp(prop.position.x, minX, maxX);
      prop.position.z = THREE.MathUtils.clamp(prop.position.z, minZ, maxZ);

      prop.yaw += prop.angularVelocity * dt;
      prop.angularVelocity *= Math.exp(-4.2 * dt);

      prop.tiltX = THREE.MathUtils.clamp(prop.tiltX + prop.tiltVelX * dt, -prop.maxTiltRad, prop.maxTiltRad);
      prop.tiltZ = THREE.MathUtils.clamp(prop.tiltZ + prop.tiltVelZ * dt, -prop.maxTiltRad, prop.maxTiltRad);
      prop.tiltVelX *= Math.exp(-6.0 * dt);
      prop.tiltVelZ *= Math.exp(-6.0 * dt);

      // Keep heavier crates/pallets settling back flat while light cones/barriers remain visibly tipped over
      if (prop.maxTiltRad <= 0.45) {
        const settle = Math.exp(-5.0 * dt);
        prop.tiltX *= settle;
        prop.tiltZ *= settle;
      }

      prop.mesh.position.copy(prop.position);
      prop.mesh.rotation.order = 'YXZ';
      prop.mesh.rotation.set(prop.tiltX, prop.yaw, prop.tiltZ);
    }
  }
}
