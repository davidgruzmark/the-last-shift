import * as THREE from 'three';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager, FloorId, SurfaceFloorTag } from './CollisionManager';
import { addBox, addWallSegment } from './WorldGeometryHelpers';

export const FLOOR1_5_Y = 2.9;
export const FLOOR2_5_Y = 8.6;
export const FLOOR3_Y = 11.4;

export const FLOOR_1_5_LANDING_BOUNDS = {
  minX: 45.2,
  maxX: 49.85,
  minZ: 13.2,
  maxZ: 16.25,
  minY: FLOOR1_5_Y - 0.3,
  maxY: FLOOR1_5_Y + 0.35,
} as const;

export interface EmergencyStairwellOptions {
  buildCollisionOnly?: boolean;
}

/**
 * Phase 2D: Builds the exterior industrial metal fire escape along the East IKEA facade
 * connecting Ground (F1, Y=0) -> Floor 1.5 -> Floor 2 (Y=5.8 Showroom/Kitchens doorway) ->
 * Floor 2.5 -> Floor 3 (Y=11.4), plus the navigable Floor 3 Interior Service Corridor.
 */
export function buildExteriorEmergencyStairwell(
  root: THREE.Group,
  palette: MaterialPalette,
  collision: CollisionManager,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'EmergencyStairwellAndFloor3';

  const steelDarkMat = new THREE.MeshStandardMaterial({
    color: 0x323a45,
    roughness: 0.62,
    metalness: 0.72,
    flatShading: true,
  });
  const steelGrateMat = new THREE.MeshStandardMaterial({
    color: 0x525d6b,
    roughness: 0.55,
    metalness: 0.78,
    flatShading: true,
  });
  const yellowRailMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    roughness: 0.45,
    metalness: 0.25,
    flatShading: true,
  });
  const corridorFloorMat = new THREE.MeshStandardMaterial({
    color: 0x646e78,
    roughness: 0.85,
    metalness: 0.15,
    flatShading: true,
  });
  const corridorWallMat = new THREE.MeshStandardMaterial({
    color: 0xd5dce3,
    roughness: 0.82,
    flatShading: true,
  });
  const pipeBlueMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.4,
    metalness: 0.45,
  });
  const pipeRedMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.4,
    metalness: 0.45,
  });

  // 1. Exterior East Service Apron & Ground Pad (F1, Y=0)
  // Connects South Parking/Sidewalk (z >= 24) to Stairwell Base at (46.8, 0, 23.0)
  addBox(group, collision, 'stair-apron-f1', 48.2, -0.5, 18.8, 6.4, 1.0, 12.8, palette.asphalt, {
    castShadow: false,
    surfaceMeta: { floor: 1, zoneId: 'Emergency Stairwell' },
  });
  // Concrete housekeeping pad beneath the steel stairs
  const pad = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.04, 11.4), palette.sidewalk);
  pad.position.set(47.5, 0.02, 18.8);
  pad.receiveShadow = true;
  group.add(pad);

  // Outer perimeter ground curb fencing on East & North apron edges (south z=24.4 stays wide open)
  addBox(group, collision, 'stair-apron-bound-e', 51.4, 0.75, 18.8, 0.3, 1.5, 12.8, steelDarkMat);
  addBox(group, collision, 'stair-apron-bound-n', 48.2, 0.75, 12.3, 6.4, 1.5, 0.3, steelDarkMat);

  // Structural corner & mid H-columns anchored into concrete footings + store East wall brackets
  const topY = FLOOR3_Y + 1.25;
  [
    [45.45, 13.48],
    [49.55, 13.48],
    [45.45, 24.08],
    [49.55, 24.08],
    [45.45, 18.8],
    [49.55, 18.8],
  ].forEach(([cx, cz], idx) => {
    const col = new THREE.Mesh(new THREE.BoxGeometry(0.16, topY, 0.16), steelDarkMat);
    col.name = `StairColumn_${idx}`;
    col.position.set(cx, topY / 2, cz);
    col.castShadow = true;
    col.receiveShadow = true;
    group.add(col);
  });

  // Wall anchor struts tying the exterior staircase to the East facade
  [FLOOR1_5_Y, 5.8, FLOOR2_5_Y, FLOOR3_Y].forEach((anchorY) => {
    [14.2, 18.8, 22.8].forEach((az) => {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.14, 0.14), steelDarkMat);
      strut.position.set(45.18, anchorY - 0.12, az);
      group.add(strut);
    });
  });

  // Helper to build a metal landing platform with colliders & guardrails
  const addLanding = (
    id: string,
    y: number,
    zCenter: number,
    depth: number,
    floorTag: SurfaceFloorTag,
    fromFloor?: FloorId,
    toFloor?: FloorId,
    hasEastDoorOpening = false,
    signText?: string,
  ): void => {
    const minX = 45.35;
    const maxX = 49.65;
    const width = maxX - minX;
    const xCenter = (minX + maxX) / 2;
    const slabH = 0.16;

    addBox(group, collision, id, xCenter, y - slabH / 2, zCenter, width, slabH, depth, steelGrateMat, {
      surfaceMeta: {
        floor: floorTag,
        ...(fromFloor !== undefined ? { fromFloor } : {}),
        ...(toFloor !== undefined ? { toFloor } : {}),
        zoneId: floorTag === 3 ? 'Service Corridor' : 'Emergency Stairwell',
      },
    });

    // Edge steel beams
    const railH = 1.06;
    const addRail = (rid: string, rx: number, rz: number, rw: number, rd: number): void => {
      addBox(
        group,
        collision,
        rid,
        rx,
        y + railH / 2,
        rz,
        rw,
        railH,
        rd,
        yellowRailMat,
        { blocksCamera: false, castShadow: false },
      );
      const midBar = new THREE.Mesh(
        new THREE.BoxGeometry(Math.max(0.06, rw), 0.06, Math.max(0.06, rd)),
        steelDarkMat,
      );
      midBar.position.set(rx, y + railH * 0.5, rz);
      group.add(midBar);
    };

    // East outer guardrail on all elevated landings
    addRail(`${id}-rail-e`, maxX - 0.05, zCenter, 0.1, depth);

    // North outer guardrail on N-side intermediate landings (z ~ 13.4..16.0)
    if (zCenter < 18) {
      addRail(`${id}-rail-n`, xCenter, zCenter - depth / 2 + 0.05, width, 0.1);
      addRail(`${id}-rail-w`, minX + 0.05, zCenter, 0.1, depth);
    } else {
      // South landings (z ~ 21.8..24.2): South guardrail across landing, West wall open at z=[21.9..23.8] for store doors
      addRail(`${id}-rail-s`, xCenter, zCenter + depth / 2 - 0.05, width, 0.1);
      if (!hasEastDoorOpening) {
        addRail(`${id}-rail-w`, minX + 0.05, zCenter, 0.1, depth);
      }
    }

    if (signText) {
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.34, 1.1), palette.ikeaBlue);
      sign.position.set(45.28, y + 1.65, zCenter);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.07, 1.05), palette.ikeaYellow);
      stripe.position.set(45.28, y + 1.48, zCenter);
      group.add(sign, stripe);
    }
  };

  // Helper to build a metal grated stair flight between Z bounds with smooth walkable slope & stringers
  const addStairFlight = (
    id: string,
    xCenter: number,
    width: number,
    zMin: number,
    zMax: number,
    yLow: number,
    yHigh: number,
    lowSide: 'min' | 'max',
    fromFloor: FloorId,
    toFloor: FloorId,
    numSteps = 14,
  ): void => {
    const run = zMax - zMin;
    const rise = yHigh - yLow;
    const stepTreadDepth = run / numSteps;

    // Smooth slope collider (spans slightly into start/end landings for bump-free transitions)
    collision.addSlope({
      id,
      minX: xCenter - width / 2,
      maxX: xCenter + width / 2,
      minZ: zMin - 0.12,
      maxZ: zMax + 0.12,
      axis: 'z',
      yLow,
      yHigh,
      lowSide,
      surfaceMeta: {
        floor: 'transition',
        fromFloor,
        toFloor,
        zoneId: 'Emergency Stairwell',
      },
      blocksCamera: false,
    });

    // Visual grated steps
    const stepGeo = new THREE.BoxGeometry(width - 0.12, 0.07, stepTreadDepth * 0.92);
    const stepMesh = new THREE.InstancedMesh(stepGeo, steelGrateMat, numSteps);
    stepMesh.castShadow = true;
    stepMesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < numSteps; i++) {
      const t = (i + 0.5) / numSteps;
      const z = lowSide === 'max' ? THREE.MathUtils.lerp(zMax, zMin, t) : THREE.MathUtils.lerp(zMin, zMax, t);
      const y = THREE.MathUtils.lerp(yLow, yHigh, t);
      dummy.position.set(xCenter, y - 0.035, z);
      dummy.updateMatrix();
      stepMesh.setMatrixAt(i, dummy.matrix);
    }
    stepMesh.instanceMatrix.needsUpdate = true;
    group.add(stepMesh);

    // Side structural diagonal stringer beams & handrails
    const diagLen = Math.hypot(run, rise);
    const pitchAngle = Math.atan2(rise, run) * (lowSide === 'max' ? 1 : -1);
    const midY = (yLow + yHigh) / 2;
    const midZ = (zMin + zMax) / 2;

    [-width / 2 + 0.04, width / 2 - 0.04].forEach((offsetX) => {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.22, diagLen), steelDarkMat);
      stringer.position.set(xCenter + offsetX, midY - 0.12, midZ);
      stringer.rotation.x = pitchAngle;
      group.add(stringer);

      const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, diagLen), yellowRailMat);
      handrail.position.set(xCenter + offsetX, midY + 0.95, midZ);
      handrail.rotation.x = pitchAngle;
      group.add(handrail);
    });
  };

  // --- West / East Switchback Flights (F1 Y=0 -> F1.5 -> F2 -> F2.5 -> F3 Y=11.4) ---
  // Center divider barrier between West & East stair runs so players cannot clip across mid-flight
  addBox(group, collision, 'stair-center-divider-1', 47.74, 3.3, 18.9, 0.1, 6.2, 5.7, yellowRailMat, {
    blocksCamera: false,
  });
  addBox(group, collision, 'stair-center-divider-2', 47.74, 8.9, 18.9, 0.1, 5.8, 5.7, yellowRailMat, {
    blocksCamera: false,
  });
  // Outer East & West flight side guardrails
  addBox(group, collision, 'stair-outer-e-wall', 49.6, 6.0, 18.9, 0.1, 12.0, 5.8, steelDarkMat, {
    blocksCamera: false,
    castShadow: false,
  });

  // Lower tier: F1 (z=21.8, Y=0) -> F1.5 Landing (z=16.0, Y=2.9) -> F2 Landing (z=21.8, Y=5.8)
  addStairFlight('stair-flight-1a', 46.85, 1.7, 16.0, 21.8, 0, FLOOR1_5_Y, 'max', 1, 2, 14);
  addLanding('stair-landing-1-5', FLOOR1_5_Y, 14.7, 2.6, 'transition', 1, 2, false, 'FLOOR 1.5');
  addStairFlight('stair-flight-1b', 48.65, 1.7, 16.0, 21.8, FLOOR1_5_Y, 5.8, 'min', 1, 2, 14);
  addLanding('stair-landing-2', 5.8, 23.0, 2.4, 2, undefined, undefined, true, 'FLOOR 2');

  // Threshold sill bridging East Checkout/Showroom wall doorway (x: 44.95..45.45) on Floor 2
  addBox(group, collision, 'stair-threshold-f2', 45.2, 5.8 - 0.08, 22.9, 0.55, 0.16, 2.0, steelGrateMat, {
    surfaceMeta: { floor: 2, zoneId: 'Emergency Stairwell' },
  });

  // Upper tier: F2 (z=21.8, Y=5.8) -> F2.5 Landing (z=16.0, Y=8.6) -> F3 Landing (z=21.8, Y=11.4)
  addStairFlight('stair-flight-2a', 46.85, 1.7, 16.0, 21.8, 5.8, FLOOR2_5_Y, 'max', 2, 3, 14);
  addLanding('stair-landing-2-5', FLOOR2_5_Y, 14.7, 2.6, 'transition', 2, 3, false);
  addStairFlight('stair-flight-2b', 48.65, 1.7, 16.0, 21.8, FLOOR2_5_Y, FLOOR3_Y, 'min', 2, 3, 14);
  addLanding('stair-landing-3', FLOOR3_Y, 23.0, 2.4, 3, undefined, undefined, true, 'FLOOR 3');

  // Threshold sill bridging East facade into Floor 3 Service Corridor (x: 44.95..45.45)
  addBox(group, collision, 'stair-threshold-f3', 45.2, FLOOR3_Y - 0.08, 22.9, 0.55, 0.16, 2.0, steelGrateMat, {
    surfaceMeta: { floor: 3, zoneId: 'Service Corridor' },
  });

  // --- 2. Floor 3 Interior Service Corridor (x [24.0..45.0], z [18.2..23.8], Y = 11.4) ---
  const corrH = 3.4;
  const corrSlabT = 0.14;
  const corrCenterX = 34.5;
  const corrCenterZ = 21.0;
  const corrW = 21.0;
  const corrD = 5.6;

  // Walkable service corridor slab sitting cleanly atop f2-ceiling (11.4)
  addBox(
    group,
    collision,
    'f3-service-corridor-floor',
    corrCenterX,
    FLOOR3_Y - corrSlabT / 2,
    corrCenterZ,
    corrW,
    corrSlabT,
    corrD,
    corridorFloorMat,
    {
      castShadow: false,
      surfaceMeta: { floor: 3, zoneId: 'Service Corridor' },
    },
  );

  // Corridor Roof & Industrial Fluorescent Lighting
  addBox(
    group,
    collision,
    'f3-service-corridor-roof',
    corrCenterX,
    FLOOR3_Y + corrH + 0.15,
    corrCenterZ,
    corrW + 0.6,
    0.3,
    corrD + 0.6,
    steelDarkMat,
    { castShadow: false, receiveShadow: false },
  );

  // Enclosure walls around the Floor 3 Service Corridor
  addWallSegment(group, collision, 'f3-wall-north', corrCenterX, 18.12, corrW + 0.3, 0.24, corrH, corridorWallMat, palette, FLOOR3_Y, false);
  addWallSegment(group, collision, 'f3-wall-south', corrCenterX, 23.88, corrW + 0.3, 0.24, corrH, corridorWallMat, palette, FLOOR3_Y, false);
  addWallSegment(group, collision, 'f3-wall-west', 23.92, corrCenterZ, 0.24, corrD + 0.24, corrH, corridorWallMat, palette, FLOOR3_Y, false);

  // East wall with doorway opening at z in [21.95, 23.85] for locked keycard door f3-service-door (x=45.15, z=22.9)
  addWallSegment(group, collision, 'f3-wall-east-n', 45.15, 20.05, 0.28, 3.8, corrH, corridorWallMat, palette, FLOOR3_Y, false);
  addWallSegment(group, collision, 'f3-wall-east-lintel', 45.15, 22.9, 0.28, 1.9, corrH - 2.68, corridorWallMat, palette, FLOOR3_Y + 2.68, false);

  // Interior overhead industrial lights, cable trays, color-coded piping & service alcoves
  [27.5, 32.0, 36.5, 41.5].forEach((lx) => {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.34), steelDarkMat);
    housing.position.set(lx, FLOOR3_Y + corrH - 0.05, 21.0);
    const tube = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.05, 0.22), palette.lightPanel);
    tube.position.set(lx, FLOOR3_Y + corrH - 0.1, 21.0);
    group.add(housing, tube);
  });

  // Overhead perforated cable tray & HVAC/Sprinkler pipes spanning corridor length
  const cableTray = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.06, 0.45), steelGrateMat);
  cableTray.position.set(34.5, FLOOR3_Y + 2.95, 19.3);
  const hvacPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 19.6, 10), pipeBlueMat);
  hvacPipe.rotation.z = Math.PI / 2;
  hvacPipe.position.set(34.5, FLOOR3_Y + 3.05, 18.65);
  const sprinklerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 19.6, 8), pipeRedMat);
  sprinklerPipe.rotation.z = Math.PI / 2;
  sprinklerPipe.position.set(34.5, FLOOR3_Y + 3.12, 22.6);
  group.add(cableTray, hvacPipe, sprinklerPipe);

  // Marked service doors along North corridor wall + electrical breaker banks
  [28.5, 36.0].forEach((dx, idx) => {
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.35, 0.1), steelDarkMat);
    doorFrame.position.set(dx, FLOOR3_Y + 1.18, 18.28);
    const doorLeaf = new THREE.Mesh(
      new THREE.BoxGeometry(1.16, 2.22, 0.06),
      idx === 0 ? palette.ikeaBlue : steelGrateMat,
    );
    doorLeaf.position.set(dx, FLOOR3_Y + 1.12, 18.31);
    const signPlate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.18, 0.03), palette.ikeaYellow);
    signPlate.position.set(dx, FLOOR3_Y + 1.65, 18.35);
    group.add(doorFrame, doorLeaf, signPlate);
  });

  // Electrical transformer & control panel cabinets at West end (x=24.35, z=19.8)
  addBox(group, collision, 'f3-elec-cabinet-1', 24.45, FLOOR3_Y + 1.0, 19.5, 0.7, 2.0, 1.35, steelDarkMat);
  const meterFace = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.45, 0.65), palette.ikeaYellow);
  meterFace.position.set(24.82, FLOOR3_Y + 1.35, 19.5);
  group.add(meterFace);

  // Industrial HVAC compressor unit at (32.8, FLOOR3_Y, 22.95)
  addBox(group, collision, 'f3-hvac-unit', 32.8, FLOOR3_Y + 0.72, 23.05, 1.8, 1.44, 1.1, steelGrateMat);

  // Yellow hazard striping along corridor floor edge
  const stripeS = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.012, 0.14), palette.ikeaYellow);
  stripeS.position.set(34.5, FLOOR3_Y + 0.008, 23.45);
  const stripeN = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.012, 0.14), palette.ikeaYellow);
  stripeN.position.set(34.5, FLOOR3_Y + 0.008, 18.55);
  group.add(stripeN, stripeS);

  root.add(group);
  return group;
}
