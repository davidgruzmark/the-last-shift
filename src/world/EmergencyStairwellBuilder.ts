import * as THREE from 'three';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager, FloorId, SurfaceFloorTag } from './CollisionManager';
import { addBox, addWallSegment } from './WorldGeometryHelpers';

export const FLOOR1_5_Y = 2.9;
export const FLOOR2_5_Y = 8.6;
export const FLOOR3_Y = 11.4;

export const FLOOR_2_LANDING_BOUNDS = {
  minX: 45.35,
  maxX: 49.65,
  minZ: 21.75,
  maxZ: 24.25,
  minY: 5.5,
  maxY: 6.15,
} as const;

export interface EmergencyStairwellOptions {
  buildCollisionOnly?: boolean;
}

/** Creates an outdoor 6-face CubeTexture reflection map for realistic galvanized & brushed steel. */
function createOutdoorSteelEnvMap(): THREE.CubeTexture | null {
  if (typeof document === 'undefined') return null;

  const makeFace = (topHex: string, bottomHex: string): HTMLCanvasElement => {
    const canvas = document.createElement('canvas');
    canvas.width = 16;
    canvas.height = 16;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createLinearGradient(0, 0, 0, 16);
      grad.addColorStop(0, topHex);
      grad.addColorStop(1, bottomHex);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 16, 16);
    }
    return canvas;
  };

  const side = makeFace('#d6e8f9', '#7d8792');
  const top = makeFace('#cde2f7', '#e6f1fc');
  const bottom = makeFace('#5b626b', '#444a52');

  const cube = new THREE.CubeTexture([side, side, top, bottom, side, side]);
  cube.colorSpace = THREE.SRGBColorSpace;
  cube.needsUpdate = true;
  return cube;
}

/** Creates a subtle galvanized diamond-grate steel texture for walkways and stair treads. */
function createSteelGrateTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 64;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#c2ccd6';
  ctx.fillRect(0, 0, 64, 64);

  ctx.strokeStyle = '#9aa5b1';
  ctx.lineWidth = 2;
  for (let i = -64; i < 128; i += 16) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + 64, 64);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i + 64, 0);
    ctx.lineTo(i, 64);
    ctx.stroke();
  }

  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  for (let y = 4; y < 64; y += 16) {
    for (let x = 4; x < 64; x += 16) {
      ctx.fillRect(x, y, 4, 4);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 6);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Phase 2D: Builds the exterior industrial galvanized steel fire escape along the East IKEA facade
 * connecting Ground (F1, Y=0) -> Floor 1.5 -> Floor 2 (Y=5.8 Showroom/Kitchens doorway) ->
 * Floor 2.5 -> Floor 3 (Y=11.4), plus the navigable, flicker-free Floor 3 Interior Service Corridor.
 */
export function buildExteriorEmergencyStairwell(
  root: THREE.Group,
  palette: MaterialPalette,
  collision: CollisionManager,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'EmergencyStairwellAndFloor3';

  const steelEnvMap = createOutdoorSteelEnvMap();
  const grateTexture = createSteelGrateTexture();

  // Coherent galvanized / brushed industrial steel materials (bright silver/grey metallic finish)
  const structuralSteelMat = new THREE.MeshStandardMaterial({
    color: 0x9aa6b4,
    roughness: 0.36,
    metalness: 0.56,
    ...(steelEnvMap ? { envMap: steelEnvMap, envMapIntensity: 0.72 } : {}),
  });
  const galvanizedSteelMat = new THREE.MeshStandardMaterial({
    color: 0xc2ccd6,
    roughness: 0.3,
    metalness: 0.52,
    ...(grateTexture ? { map: grateTexture } : {}),
    ...(steelEnvMap ? { envMap: steelEnvMap, envMapIntensity: 0.8 } : {}),
  });
  const brushedRailSteelMat = new THREE.MeshStandardMaterial({
    color: 0xd8e0e8,
    roughness: 0.24,
    metalness: 0.62,
    ...(steelEnvMap ? { envMap: steelEnvMap, envMapIntensity: 0.88 } : {}),
  });
  const bracketDarkSteelMat = new THREE.MeshStandardMaterial({
    color: 0x6f7a87,
    roughness: 0.44,
    metalness: 0.5,
    ...(steelEnvMap ? { envMap: steelEnvMap, envMapIntensity: 0.65 } : {}),
  });
  // Restrained safety accent used strictly for thin stair nosing & landing warning trim
  const safetyAccentMat = new THREE.MeshStandardMaterial({
    color: 0xd4a017,
    roughness: 0.45,
    metalness: 0.18,
  });

  // Interior Floor 3 Service Corridor materials
  const corridorFloorMat = new THREE.MeshStandardMaterial({
    color: 0x76808a,
    roughness: 0.86,
    metalness: 0.1,
  });
  const corridorWallMat = new THREE.MeshStandardMaterial({
    color: 0xd5dce3,
    roughness: 0.82,
    metalness: 0.04,
  });
  const pipeBlueMat = new THREE.MeshStandardMaterial({
    color: 0x2563eb,
    roughness: 0.38,
    metalness: 0.42,
  });
  const pipeRedMat = new THREE.MeshStandardMaterial({
    color: 0xdc2626,
    roughness: 0.38,
    metalness: 0.42,
  });

  // 1. Exterior East Service Apron & Ground Pad (F1, Y=0)
  addBox(group, collision, 'stair-apron-f1', 48.2, -0.5, 18.8, 6.4, 1.0, 12.8, palette.asphalt, {
    castShadow: false,
    surfaceMeta: { floor: 1, zoneId: 'Emergency Stairwell' },
  });
  const pad = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.03, 11.2), palette.sidewalk);
  pad.position.set(47.5, 0.015, 18.8);
  pad.receiveShadow = true;
  group.add(pad);

  // Outer perimeter ground curb fencing on East & North apron edges (south z=24.4 stays open for F1 entry)
  addBox(group, collision, 'stair-apron-bound-e', 51.4, 0.75, 18.8, 0.3, 1.5, 12.8, structuralSteelMat);
  addBox(group, collision, 'stair-apron-bound-n', 48.2, 0.75, 12.3, 6.4, 1.5, 0.3, structuralSteelMat);

  // Invisible-visual collider helper so open pipe railings look real AND stop movement reliably
  const addColliderOnly = (
    id: string,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ): void => {
    const half = new THREE.Vector3(w / 2, h / 2, d / 2);
    const center = new THREE.Vector3(x, y, z);
    collision.addBox(id, center.clone().sub(half), center.clone().add(half), false);
  };

  // Visual helper: open industrial steel railing (top tube, mid tube, kickplate, vertical posts) + solid collider
  const addOpenSteelRailing = (
    id: string,
    x: number,
    yBase: number,
    z: number,
    w: number,
    d: number,
    height = 1.08,
  ): void => {
    const spanX = w >= d;
    const len = spanX ? w : d;
    const thick = 0.055;

    // Top brushed steel handrail + mid safety rail + bottom kickplate
    const topRail = new THREE.Mesh(
      new THREE.BoxGeometry(spanX ? len : thick, 0.055, spanX ? thick : len),
      brushedRailSteelMat,
    );
    topRail.position.set(x, yBase + height - 0.03, z);

    const midRail = new THREE.Mesh(
      new THREE.BoxGeometry(spanX ? len : 0.04, 0.04, spanX ? 0.04 : len),
      structuralSteelMat,
    );
    midRail.position.set(x, yBase + height * 0.52, z);

    const kickPlate = new THREE.Mesh(
      new THREE.BoxGeometry(spanX ? len : 0.03, 0.1, spanX ? 0.03 : len),
      structuralSteelMat,
    );
    kickPlate.position.set(x, yBase + 0.06, z);

    group.add(topRail, midRail, kickPlate);

    const postCount = Math.max(2, Math.round(len / 1.05) + 1);
    for (let i = 0; i < postCount; i++) {
      const t = postCount === 1 ? 0 : i / (postCount - 1) - 0.5;
      const offset = t * (len - 0.08);
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.05, height, 0.05), structuralSteelMat);
      post.position.set(x + (spanX ? offset : 0), yBase + height / 2, z + (spanX ? 0 : offset));
      post.castShadow = true;
      group.add(post);
    }

    addColliderOnly(id, x, yBase + height / 2, z, Math.max(w, 0.1), height, Math.max(d, 0.1));
  };

  // Structural corner & mid H-columns anchored into concrete footings — WITH solid colliders
  const topY = FLOOR3_Y + 1.25;
  [
    [45.42, 13.48],
    [49.58, 13.48],
    [45.42, 24.12],
    [49.58, 24.12],
    [45.42, 18.8],
    [49.58, 18.8],
  ].forEach(([cx, cz], idx) => {
    addBox(
      group,
      collision,
      `stair-col-${idx}`,
      cx,
      topY / 2,
      cz,
      0.18,
      topY,
      0.18,
      structuralSteelMat,
      { blocksCamera: false },
    );
    // Baseplate flange
    const flange = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.32), bracketDarkSteelMat);
    flange.position.set(cx, 0.04, cz);
    group.add(flange);
  });

  // Exterior wall anchor struts tying the steel frame to the East facade
  [FLOOR1_5_Y, 5.8, FLOOR2_5_Y, FLOOR3_Y].forEach((anchorY) => {
    [14.2, 18.8, 22.8].forEach((az) => {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.12), bracketDarkSteelMat);
      strut.position.set(45.22, anchorY - 0.1, az);
      group.add(strut);
    });
  });

  // Solid full-height perimeter guards enclosing the stair structure so Kfir cannot walk through beams/sides at any floor
  // 1) East outer perimeter & flight guard (x = 49.60, z = 13.40..24.20, y = 0..top)
  addColliderOnly('stair-perimeter-east', 49.62, (FLOOR3_Y + 1.2) / 2, 18.8, 0.14, FLOOR3_Y + 1.2, 10.8);
  // 2) North outer perimeter under & around 1.5 / 2.5 landings (x = 45.35..49.65, z = 13.42, y = 0..top)
  addColliderOnly('stair-perimeter-north', 47.5, (FLOOR3_Y + 1.2) / 2, 13.42, 4.3, FLOOR3_Y + 1.2, 0.14);
  // 3) West outer flight guard between landings (x = 45.40, z = 16.05..21.75, y = 0..top) — landings N/S open for F2/F3 doors
  addColliderOnly('stair-west-flight-guard', 45.4, (FLOOR3_Y + 1.2) / 2, 18.9, 0.14, FLOOR3_Y + 1.2, 5.7);
  // 4) Ground-level South-East security fence/under-stair enclosure (blocks walking under Landing 2 & Flight 1B at Y=0..2.9)
  addOpenSteelRailing('stair-f1-se-barrier', 48.62, 0, 24.14, 1.92, 0.08, 1.35);
  addOpenSteelRailing('stair-f1-se-divgate', 47.65, 0, 22.98, 0.08, 2.32, 1.35);
  addColliderOnly('stair-f1-eastbay-under', 48.62, 1.45, 22.98, 1.96, 2.9, 2.4);

  // Full-height industrial steel center spine separating West (1A/2A) and East (1B/2B) stair flights
  addColliderOnly('stair-center-divider-full', 47.65, (FLOOR3_Y + 1.2) / 2, 18.9, 0.14, FLOOR3_Y + 1.2, 5.75);
  // Visible steel spine posts & double rails at each level
  [0, FLOOR1_5_Y, 5.8, FLOOR2_5_Y, FLOOR3_Y].forEach((lvlY) => {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.055, 5.75), brushedRailSteelMat);
    rail.position.set(47.65, lvlY + 1.04, 18.9);
    const mid = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 5.75), structuralSteelMat);
    mid.position.set(47.65, lvlY + 0.56, 18.9);
    group.add(rail, mid);
  });
  [16.05, 17.45, 18.9, 20.35, 21.75].forEach((pz) => {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.07, topY, 0.07), structuralSteelMat);
    post.position.set(47.65, topY / 2, pz);
    group.add(post);
  });

  // Helper to build a metal grated landing platform with perimeter edge I-beams & open steel guardrails
  const addLanding = (
    id: string,
    y: number,
    zCenter: number,
    depth: number,
    floorTag: SurfaceFloorTag,
    fromFloor?: FloorId,
    toFloor?: FloorId,
    hasWestDoorOpening = false,
    signText?: string,
  ): void => {
    const minX = 45.35;
    const maxX = 49.65;
    const width = maxX - minX;
    const xCenter = (minX + maxX) / 2;
    const slabH = 0.16;

    // Galvanized grated landing deck
    addBox(group, collision, id, xCenter, y - slabH / 2, zCenter, width, slabH, depth, galvanizedSteelMat, {
      surfaceMeta: {
        floor: floorTag,
        ...(fromFloor !== undefined ? { fromFloor } : {}),
        ...(toFloor !== undefined ? { toFloor } : {}),
        zoneId: floorTag === 3 ? 'Service Corridor' : 'Emergency Stairwell',
      },
    });

    // Edge steel structural I-beam fascia around landing
    const beamH = 0.2;
    const beamS = new THREE.Mesh(new THREE.BoxGeometry(width + 0.04, beamH, 0.06), structuralSteelMat);
    beamS.position.set(xCenter, y - beamH / 2 - 0.01, zCenter + depth / 2);
    const beamN = beamS.clone();
    beamN.position.z = zCenter - depth / 2;
    const beamE = new THREE.Mesh(new THREE.BoxGeometry(0.06, beamH, depth + 0.04), structuralSteelMat);
    beamE.position.set(maxX, y - beamH / 2 - 0.01, zCenter);
    group.add(beamS, beamN, beamE);

    // Subtle restrained yellow safety nosing on landing flight-entry edge only
    const nosingEdgeZ = zCenter < 18 ? zCenter + depth / 2 - 0.03 : zCenter - depth / 2 + 0.03;
    const nosing = new THREE.Mesh(new THREE.BoxGeometry(width - 0.18, 0.014, 0.055), safetyAccentMat);
    nosing.position.set(xCenter, y + 0.006, nosingEdgeZ);
    group.add(nosing);

    // Open industrial steel guardrails
    addOpenSteelRailing(`${id}-rail-e`, maxX - 0.04, y, zCenter, 0.08, depth);
    if (zCenter < 18) {
      addOpenSteelRailing(`${id}-rail-n`, xCenter, y, zCenter - depth / 2 + 0.04, width, 0.08);
      addOpenSteelRailing(`${id}-rail-w`, minX + 0.04, y, zCenter, 0.08, depth);
    } else {
      addOpenSteelRailing(`${id}-rail-s`, xCenter, y, zCenter + depth / 2 - 0.04, width, 0.08);
      if (!hasWestDoorOpening) {
        addOpenSteelRailing(`${id}-rail-w`, minX + 0.04, y, zCenter, 0.08, depth);
      }
    }

    if (signText) {
      const signZ = hasWestDoorOpening ? 21.35 : zCenter;
      const sign = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.3, 0.96), bracketDarkSteelMat);
      sign.position.set(45.32, y + 1.65, signZ);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.035, 0.9), safetyAccentMat);
      stripe.position.set(45.32, y + 1.51, signZ);
      group.add(sign, stripe);
    }
  };

  // Helper to build a metal grated stair flight between Z bounds with smooth walkable slope & steel stringers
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

    // Smooth walkable slope collider filling full flight bay width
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

    // Visual galvanized steel treads + thin metallic front nosing strip
    const stepGeo = new THREE.BoxGeometry(width - 0.08, 0.065, stepTreadDepth * 0.94);
    const stepMesh = new THREE.InstancedMesh(stepGeo, galvanizedSteelMat, numSteps);
    stepMesh.castShadow = true;
    stepMesh.receiveShadow = true;
    const dummy = new THREE.Object3D();
    for (let i = 0; i < numSteps; i++) {
      const t = (i + 0.5) / numSteps;
      const z = lowSide === 'max' ? THREE.MathUtils.lerp(zMax, zMin, t) : THREE.MathUtils.lerp(zMin, zMax, t);
      const y = THREE.MathUtils.lerp(yLow, yHigh, t);
      dummy.position.set(xCenter, y - 0.032, z);
      dummy.updateMatrix();
      stepMesh.setMatrixAt(i, dummy.matrix);
    }
    stepMesh.instanceMatrix.needsUpdate = true;
    group.add(stepMesh);

    // Side structural diagonal steel stringers, brushed steel handrails, and balusters
    const diagLen = Math.hypot(run, rise);
    const pitchAngle = Math.atan2(rise, run) * (lowSide === 'max' ? 1 : -1);
    const midY = (yLow + yHigh) / 2;
    const midZ = (zMin + zMax) / 2;

    [-width / 2 + 0.04, width / 2 - 0.04].forEach((offsetX) => {
      const stringer = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, diagLen), structuralSteelMat);
      stringer.position.set(xCenter + offsetX, midY - 0.12, midZ);
      stringer.rotation.x = pitchAngle;
      stringer.castShadow = true;
      group.add(stringer);

      const handrail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.055, diagLen), brushedRailSteelMat);
      handrail.position.set(xCenter + offsetX, midY + 0.95, midZ);
      handrail.rotation.x = pitchAngle;
      group.add(handrail);

      const midRail = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, diagLen), structuralSteelMat);
      midRail.position.set(xCenter + offsetX, midY + 0.5, midZ);
      midRail.rotation.x = pitchAngle;
      group.add(midRail);
    });
  };

  // --- West / East Switchback Flights (F1 Y=0 -> F1.5 -> F2 -> F2.5 -> F3 Y=11.4) ---
  // Outer continuous East vertical steel guard bars along mid stair flights
  addOpenSteelRailing('stair-mid-rail-east-f2', 49.6, 5.8, 18.9, 0.08, 5.8);
  addOpenSteelRailing('stair-mid-rail-west-f2', 45.4, 5.8, 18.9, 0.08, 5.8);

  // Lower tier: F1 (z=21.8, Y=0) -> F1.5 Landing (z=16.0, Y=2.9) -> F2 Landing (z=21.8, Y=5.8)
  addStairFlight('stair-flight-1a', 46.55, 2.06, 16.0, 21.8, 0, FLOOR1_5_Y, 'max', 1, 2, 14);
  addLanding('stair-landing-1-5', FLOOR1_5_Y, 14.7, 2.6, 'transition', 1, 2, false, 'FLOOR 1.5');
  addStairFlight('stair-flight-1b', 48.64, 1.84, 16.0, 21.8, FLOOR1_5_Y, 5.8, 'min', 1, 2, 14);
  addLanding('stair-landing-2', 5.8, 23.0, 2.4, 2, undefined, undefined, true, 'FLOOR 2');

  // Threshold sill cleanly filling gap between f2-slab-east-s (x=45.00) and stair-landing-2 (x=45.35)
  addBox(group, collision, 'stair-threshold-f2', 45.175, 5.8 - 0.08, 22.9, 0.33, 0.16, 1.9, galvanizedSteelMat, {
    surfaceMeta: { floor: 2, zoneId: 'Emergency Stairwell' },
  });


  // F2 doorway dressing: the landing met a blank wall gap and the
  // interior floor slab read as a floating beige platform. Frame the
  // opening, hang a push-bar fire door held open flat against the
  // exterior wall, sign it, and fascia the slab edge so the landing
  // clearly connects into the building.
  {
    const doorMat = new THREE.MeshStandardMaterial({
      color: 0x3f6212, roughness: 0.55, metalness: 0.25, flatShading: true,
    });
    const frameMat = bracketDarkSteelMat;
    // Jambs + header around the z=[21.9..23.8] opening at x=45.15.
    for (const jambZ of [21.92, 23.78]) {
      const jamb = new THREE.Mesh(new THREE.BoxGeometry(0.36, 2.65, 0.14), frameMat);
      jamb.position.set(45.15, 5.8 + 1.325, jambZ);
      jamb.castShadow = true;
      group.add(jamb);
    }
    const header = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 2.0), frameMat);
    header.position.set(45.15, 5.8 + 2.62, 22.85);
    group.add(header);
    // Fire door leaf, open flat against the exterior wall north of the
    // opening, with push bar and small wired-glass window.
    const leaf = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.45, 1.05), doorMat);
    leaf.name = 'stair-f2-fire-door-open';
    leaf.position.set(45.42, 5.8 + 1.225, 21.32);
    leaf.castShadow = true;
    group.add(leaf);
    const pushBar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.07, 0.85), brushedRailSteelMat);
    pushBar.position.set(45.49, 5.8 + 1.05, 21.32);
    group.add(pushBar);
    const doorWindow = new THREE.Mesh(
      new THREE.BoxGeometry(0.03, 0.55, 0.28),
      new THREE.MeshStandardMaterial({ color: 0xbfd9e8, roughness: 0.2, metalness: 0.4 }),
    );
    doorWindow.position.set(45.46, 5.8 + 1.75, 21.32);
    group.add(doorWindow);
    // Green EXIT sign above the opening, exterior side.
    const exitSign = new THREE.Mesh(
      new THREE.BoxGeometry(0.08, 0.3, 1.0),
      new THREE.MeshStandardMaterial({
        color: 0x15803d, emissive: 0x16a34a, emissiveIntensity: 0.85, roughness: 0.4,
      }),
    );
    exitSign.name = 'stair-f2-exit-sign';
    exitSign.position.set(45.42, 5.8 + 2.42, 22.85);
    group.add(exitSign);
    // Dark steel fascia under the interior slab's east edge + support
    // columns, so the floor reads as building structure, not a slab
    // floating into the wall.
    const fascia = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.34, 10.0), frameMat);
    fascia.name = 'stair-f2-slab-fascia';
    fascia.position.set(45.04, 5.8 - 0.17, 19.0);
    group.add(fascia);
    for (const colZ of [15.2, 20.6]) {
      const column = new THREE.Mesh(new THREE.BoxGeometry(0.28, 5.8, 0.28), structuralSteelMat);
      column.position.set(45.3, 2.9, colZ);
      column.castShadow = true;
      group.add(column);
    }
  }

  // Upper tier: F2 (z=21.8, Y=5.8) -> F2.5 Landing (z=16.0, Y=8.6) -> F3 Landing (z=21.8, Y=11.4)
  addStairFlight('stair-flight-2a', 46.55, 2.06, 16.0, 21.8, 5.8, FLOOR2_5_Y, 'max', 2, 3, 14);
  addLanding('stair-landing-2-5', FLOOR2_5_Y, 14.7, 2.6, 'transition', 2, 3, false);
  addStairFlight('stair-flight-2b', 48.64, 1.84, 16.0, 21.8, FLOOR2_5_Y, FLOOR3_Y, 'min', 2, 3, 14);
  addLanding('stair-landing-3', FLOOR3_Y, 23.0, 2.4, 3, undefined, undefined, true, 'FLOOR 3');

  // Threshold sill cleanly bridging East Service Corridor floor (x=45.00) and stair-landing-3 (x=45.35)
  addBox(group, collision, 'stair-threshold-f3', 45.175, FLOOR3_Y - 0.08, 22.9, 0.33, 0.16, 1.9, galvanizedSteelMat, {
    surfaceMeta: { floor: 3, zoneId: 'Service Corridor' },
  });

  // Chair for The Giant, facing the Floor 3 doorway from the outdoor landing
  const giantChair = addBox(group, collision, 'stair-giant-chair', 48.35, FLOOR3_Y + 0.24, 23.55, 0.5, 0.48, 0.5, palette.ikeaBlue);
  giantChair.name = 'stair-giant-chair';

  // --- 2. Floor 3 Interior Service Corridor (strictly non-overlapping bounds; top of slab = FLOOR3_Y = 11.40) ---
  // f2-ceiling top stops at 11.22 (in ShowroomFloor2Builder); corridor floor runs 11.24..11.40 -> zero Z-fighting!
  const corrH = 3.4;
  const corrSlabT = 0.16;
  const corrCenterX = 34.52;
  const corrCenterZ = 20.97;
  const corrW = 20.96; // x: [24.04..45.00]
  const corrD = 5.46; // z: [18.24..23.70]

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

  // Corridor Roof seated 0.01m above wall tops (bottom Y = 14.81, top Y = 15.11)
  addBox(
    group,
    collision,
    'f3-service-corridor-roof',
    corrCenterX,
    FLOOR3_Y + corrH + 0.16,
    corrCenterZ,
    21.6,
    0.3,
    6.0,
    structuralSteelMat,
    { castShadow: false, receiveShadow: false },
  );

  // Non-overlapping perimeter enclosure walls (f3-wall-south stops at z=23.94, clear of facadeTop z=23.97)
  addWallSegment(group, collision, 'f3-wall-north', corrCenterX, 18.12, corrW, 0.24, corrH, corridorWallMat, palette, FLOOR3_Y, false);
  addWallSegment(group, collision, 'f3-wall-south', corrCenterX, 23.82, corrW, 0.24, corrH, corridorWallMat, palette, FLOOR3_Y, false);
  addWallSegment(group, collision, 'f3-wall-west', 23.92, corrCenterZ, 0.24, 5.94, corrH, corridorWallMat, palette, FLOOR3_Y, false);

  // East wall with doorway opening at z in [21.95..23.82] for locked keycard door f3-service-door (x=45.15, z=21.96)
  addWallSegment(group, collision, 'f3-wall-east-n', 45.15, 19.97, 0.28, 3.94, corrH, corridorWallMat, palette, FLOOR3_Y, false);
  addWallSegment(group, collision, 'f3-wall-east-jamb-s', 45.15, 23.885, 0.28, 0.11, 2.68, corridorWallMat, palette, FLOOR3_Y, false);
  addWallSegment(group, collision, 'f3-wall-east-lintel', 45.15, 22.945, 0.28, 1.99, corrH - 2.68, corridorWallMat, palette, FLOOR3_Y + 2.68, false);

  // Interior overhead industrial lights (housed cleanly below roof without face coplanarity)
  [27.5, 32.0, 36.5, 41.5].forEach((lx) => {
    const housing = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 0.34), bracketDarkSteelMat);
    housing.position.set(lx, FLOOR3_Y + corrH - 0.05, 21.0);
    const tube = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.04, 0.22), palette.lightPanel);
    tube.position.set(lx, FLOOR3_Y + corrH - 0.115, 21.0);
    group.add(housing, tube);
  });

  // Overhead perforated cable tray & HVAC/Sprinkler pipes spanning corridor length
  const cableTray = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.06, 0.45), galvanizedSteelMat);
  cableTray.position.set(34.5, FLOOR3_Y + 2.95, 19.3);
  const hvacPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 19.6, 10), pipeBlueMat);
  hvacPipe.rotation.z = Math.PI / 2;
  hvacPipe.position.set(34.5, FLOOR3_Y + 3.05, 18.65);
  const sprinklerPipe = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 19.6, 8), pipeRedMat);
  sprinklerPipe.rotation.z = Math.PI / 2;
  sprinklerPipe.position.set(34.5, FLOOR3_Y + 3.12, 22.6);
  group.add(cableTray, hvacPipe, sprinklerPipe);

  // Marked maintenance doors along North corridor wall (offset cleanly from inner wall face z=18.24)
  [28.5, 36.0].forEach((dx, idx) => {
    const doorFrame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 2.35, 0.08), bracketDarkSteelMat);
    doorFrame.position.set(dx, FLOOR3_Y + 1.18, 18.29);
    const doorLeaf = new THREE.Mesh(
      new THREE.BoxGeometry(1.16, 2.22, 0.04),
      idx === 0 ? palette.ikeaBlue : galvanizedSteelMat,
    );
    doorLeaf.position.set(dx, FLOOR3_Y + 1.12, 18.355);
    const signPlate = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.18, 0.02), safetyAccentMat);
    signPlate.position.set(dx, FLOOR3_Y + 1.65, 18.39);
    group.add(doorFrame, doorLeaf, signPlate);
  });

  // Electrical transformer & control panel cabinets at West end (x=24.45, z=19.5)
  addBox(group, collision, 'f3-elec-cabinet-1', 24.45, FLOOR3_Y + 1.0, 19.5, 0.7, 2.0, 1.35, bracketDarkSteelMat);
  const meterFace = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.45, 0.65), safetyAccentMat);
  meterFace.position.set(24.82, FLOOR3_Y + 1.35, 19.5);
  group.add(meterFace);

  // Industrial HVAC compressor unit at (32.8, FLOOR3_Y, 23.0)
  addBox(group, collision, 'f3-hvac-unit', 32.8, FLOOR3_Y + 0.72, 23.0, 1.8, 1.44, 1.1, structuralSteelMat);

  // Upstairs staff corridor break table and two chairs (along North wall at x=39.5, z=19.1)
  const breakTable = new THREE.Group();
  breakTable.name = 'f3-break-table';
  breakTable.position.set(39.5, FLOOR3_Y, 19.1);
  const breakTop = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.07, 0.8), palette.wood);
  breakTop.position.y = 0.715;
  breakTop.castShadow = true;
  breakTop.receiveShadow = true;
  breakTable.add(breakTop);
  [
    [-0.6, -0.32],
    [0.6, -0.32],
    [-0.6, 0.32],
    [0.6, 0.32],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.68, 0.065), palette.metalDark);
    leg.position.set(lx, 0.34, lz);
    leg.castShadow = true;
    breakTable.add(leg);
  });
  group.add(breakTable);
  collision.addBox(
    'f3-break-table',
    new THREE.Vector3(39.5 - 0.7, FLOOR3_Y, 19.1 - 0.4),
    new THREE.Vector3(39.5 + 0.7, FLOOR3_Y + 0.75, 19.1 + 0.4),
    true,
  );

  [
    { id: 'f3-break-chair-1', x: 38.3, backX: -0.21 },
    { id: 'f3-break-chair-2', x: 40.7, backX: 0.21 },
  ].forEach((c) => {
    const chair = new THREE.Group();
    chair.name = c.id;
    chair.position.set(c.x, FLOOR3_Y, 19.1);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.06, 0.48), palette.ikeaBlue);
    seat.position.y = 0.45;
    seat.castShadow = true;
    seat.receiveShadow = true;
    const backrest = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.42, 0.48), palette.ikeaBlue);
    backrest.position.set(c.backX, 0.69, 0);
    backrest.castShadow = true;
    chair.add(seat, backrest);
    [
      [-0.19, -0.19],
      [0.19, -0.19],
      [-0.19, 0.19],
      [0.19, 0.19],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.44, 0.045), palette.metalDark);
      leg.position.set(lx, 0.22, lz);
      chair.add(leg);
    });
    group.add(chair);
    collision.addBox(
      c.id,
      new THREE.Vector3(c.x - 0.24, FLOOR3_Y, 19.1 - 0.24),
      new THREE.Vector3(c.x + 0.24, FLOOR3_Y + 0.48, 19.1 + 0.24),
      true,
    );
  });

  // Subtle floor safety striping spaced cleanly off corridor floor & walls
  const stripeS = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.014, 0.12), safetyAccentMat);
  stripeS.position.set(34.5, FLOOR3_Y + 0.015, 23.4);
  const stripeN = new THREE.Mesh(new THREE.BoxGeometry(19.6, 0.014, 0.12), safetyAccentMat);
  stripeN.position.set(34.5, FLOOR3_Y + 0.015, 18.55);
  group.add(stripeN, stripeS);

  root.add(group);
  return group;
}
