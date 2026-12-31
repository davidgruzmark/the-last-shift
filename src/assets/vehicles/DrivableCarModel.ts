import * as THREE from 'three';
import type { MaterialPalette } from '../materials/Palette';
import {
  createCarWheel,
  createGreenhouseShape,
  createLowerBodyShape,
  createMazdaLogo,
  createRoundedBoxGeometry,
  createSmokedWindowMaterial,
  createTintedWindowMaterial,
  createWheelArchTrim,
  createWheelWell,
  extrudeCarProfile,
  type WheelStyle,
} from './CarBodyKit';

export interface DrivableCarRig {
  root: THREE.Group;
  frontLeftSteerPivot: THREE.Group;
  frontRightSteerPivot: THREE.Group;
  wheels: THREE.Object3D[];
  steeringWheel: THREE.Object3D;
  brakeLightMat: THREE.MeshStandardMaterial;
  headlightMat: THREE.MeshStandardMaterial;
  headlightBeams: THREE.Group;
  driverSeatLocal: THREE.Vector3;
  halfExtents: THREE.Vector3;
}

/**
 * Which car this is:
 * - `mazda`: Kfir's Mazda 3 — smoked see-through glass over a real interior,
 *   winged-M emblem front and rear, fastback hatch, signature grille wing.
 * - `generic`: traffic / visitor cars — opaque dark tinted windows, no cabin.
 * - `police`: patrol car — tinted windows, steel wheels, shield grille badge
 *   (livery + light bar are dressed on by PolicePickupSystem).
 */
export type CarVariant = 'mazda' | 'generic' | 'police';

export interface DrivableCarOptions {
  variant?: CarVariant;
}

const WHEEL_Z = 1.28;
const WHEEL_Y = 0.33;
const WHEEL_X = 0.92;

/**
 * Rounded low-poly car built from beveled side-profile extrusions: curved
 * nose/hood/tail, real wheel-arch cutouts with trim lips, a rounded glass
 * greenhouse, swept lights, mirrors, door seams and handles.
 * Forward faces +Z; driver seat sits at +X. Colliders/driving are unchanged:
 * halfExtents stays (0.97, 0.78, 2.1) and the wheelbase stays 2.56.
 */
export function createDrivableCarModel(
  palette: MaterialPalette,
  bodyMat: THREE.MeshStandardMaterial,
  options: DrivableCarOptions = {},
): DrivableCarRig {
  const variant = options.variant ?? 'mazda';
  const isMazda = variant === 'mazda';
  const root = new THREE.Group();
  root.name = 'DrivableCarRoot';
  root.userData.carVariant = variant;

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    roughness: 0.22,
    metalness: 0.88,
  });
  const blackTrimMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f17,
    roughness: 0.6,
    metalness: 0.25,
  });
  const darkGlassMat = createTintedWindowMaterial();
  const glassMat = isMazda ? createSmokedWindowMaterial() : darkGlassMat;

  const add = (mesh: THREE.Mesh, name: string, x: number, y: number, z: number) => {
    mesh.name = name;
    mesh.position.set(x, y, z);
    root.add(mesh);
    return mesh;
  };

  // --- Rounded lower body with wheel-arch cutouts ---
  const lowerBody = new THREE.Mesh(
    extrudeCarProfile(
      createLowerBodyShape({ beltY: 0.87, deckY: isMazda ? 0.86 : 0.89 }),
      1.9,
      0.08,
      12,
      isMazda ? 'body-fastback' : 'body-sedan',
    ),
    bodyMat,
  );
  add(lowerBody, 'car-body', 0, 0, 0);

  // Arch trim lips + shadowed wheel wells.
  for (const side of [1, -1] as const) {
    for (const wz of [WHEEL_Z, -WHEEL_Z]) {
      const trim = createWheelArchTrim(blackTrimMat);
      trim.position.set(side * 0.93, WHEEL_Y, wz);
      root.add(trim);
      const well = createWheelWell(side);
      well.position.set(side * 0.78, WHEEL_Y, wz);
      root.add(well);
    }
  }

  // --- Greenhouse: rounded glass cabin + body-color roof panel ---
  const greenhouse = new THREE.Mesh(
    extrudeCarProfile(createGreenhouseShape(isMazda), 1.56, 0.08, 12, isMazda ? 'cabin-fastback' : 'cabin-sedan'),
    glassMat,
  );
  greenhouse.name = 'car-window-greenhouse';
  greenhouse.userData.tintedWindow = !isMazda;
  root.add(greenhouse);

  const roof = new THREE.Mesh(createRoundedBoxGeometry(1.48, 0.08, 1.12, 0.04), bodyMat);
  add(roof, 'car-roof', 0, 1.5, -0.26);
  roof.rotation.x = 0.015;

  // B-pillar strips over the glass flanks + shark-fin antenna.
  for (const side of [1, -1] as const) {
    const pillar = new THREE.Mesh(createRoundedBoxGeometry(0.03, 0.56, 0.09, 0.012), blackTrimMat);
    add(pillar, 'car-b-pillar', side * 0.785, 1.17, -0.22);
    pillar.rotation.x = 0.06;
  }
  const finShape = new THREE.Shape();
  finShape.moveTo(0.14, 0);
  finShape.quadraticCurveTo(0.02, 0.13, -0.1, 0.1);
  finShape.quadraticCurveTo(-0.16, 0.04, -0.15, 0);
  finShape.lineTo(0.14, 0);
  const fin = new THREE.Mesh(extrudeCarProfile(finShape, 0.07, 0.02, 6, 'antenna-fin'), blackTrimMat);
  add(fin, 'car-antenna-fin', 0, 1.53, -0.72);

  // Rear spoiler lip (Mazda hatch) / subtle deck lip (sedans).
  const spoiler = new THREE.Mesh(
    createRoundedBoxGeometry(1.5, 0.055, isMazda ? 0.3 : 0.18, 0.025),
    isMazda ? blackTrimMat : bodyMat,
  );
  add(spoiler, 'car-rear-spoiler', 0, isMazda ? 0.94 : 0.93, isMazda ? -1.98 : -2.0);
  spoiler.rotation.x = isMazda ? 0.16 : 0.08;

  // --- Interior: only Kfir's Mazda has one (tinted cars hide the cabin) ---
  const steeringPivot = new THREE.Group();
  steeringPivot.name = 'car-steering-wheel';
  steeringPivot.position.set(0.44, 0.92, 0.35);
  steeringPivot.rotation.x = 0.35;
  root.add(steeringPivot);

  if (isMazda) {
    const floor = new THREE.Mesh(createRoundedBoxGeometry(1.5, 0.08, 2.0, 0.03), palette.metalDark);
    add(floor, 'car-interior-floor', 0, 0.36, -0.15);

    const dash = new THREE.Mesh(createRoundedBoxGeometry(1.44, 0.24, 0.36, 0.06), palette.darkNavy);
    add(dash, 'car-dashboard', 0, 0.8, 0.54);
    const consoleBox = new THREE.Mesh(
      createRoundedBoxGeometry(0.3, 0.22, 0.85, 0.05),
      palette.metalDark,
    );
    add(consoleBox, 'car-console', 0, 0.52, 0.02);

    for (const sx of [0.44, -0.44]) {
      const base = new THREE.Mesh(createRoundedBoxGeometry(0.48, 0.15, 0.5, 0.05), palette.metalDark);
      add(base, 'car-seat', sx, 0.47, -0.06);
      const back = new THREE.Mesh(createRoundedBoxGeometry(0.48, 0.56, 0.14, 0.05), palette.metalDark);
      add(back, 'car-seat-back', sx, 0.76, -0.28);
      back.rotation.x = -0.12;
      const headrest = new THREE.Mesh(
        createRoundedBoxGeometry(0.26, 0.16, 0.1, 0.04),
        palette.metalDark,
      );
      add(headrest, 'car-seat-headrest', sx, 1.12, -0.34);
    }
    const bench = new THREE.Mesh(createRoundedBoxGeometry(1.3, 0.42, 0.42, 0.06), palette.metalDark);
    add(bench, 'car-rear-bench', 0, 0.58, -0.92);

    const wheelRim = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.024, 8, 20), palette.metalDark);
    const wheelCross = new THREE.Mesh(createRoundedBoxGeometry(0.29, 0.035, 0.03, 0.012), palette.metalGrey);
    const hubLogo = createMazdaLogo();
    hubLogo.scale.setScalar(0.11);
    hubLogo.position.z = 0.02;
    steeringPivot.add(wheelRim, wheelCross, hubLogo);
  }

  // --- Front fascia: grille, emblem/badge, swept headlights ---
  const headlightMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xffe8a3,
    emissiveIntensity: 1.0,
    roughness: 0.2,
  });
  const brakeLightMat = new THREE.MeshStandardMaterial({
    color: 0xb91c1c,
    emissive: 0xef4444,
    emissiveIntensity: 0.32,
    roughness: 0.25,
  });
  const indicatorMat = new THREE.MeshStandardMaterial({
    color: 0xd97706,
    emissive: 0xf59e0b,
    emissiveIntensity: 0.35,
    roughness: 0.3,
  });

  const grille = new THREE.Mesh(createRoundedBoxGeometry(1.08, 0.3, 0.09, 0.05), blackTrimMat);
  add(grille, 'car-grille', 0, 0.56, 2.05);
  grille.rotation.x = 0.1;

  if (isMazda) {
    // Signature chrome wing sweeping under the grille + winged-M emblem.
    const wing = new THREE.Mesh(createRoundedBoxGeometry(1.24, 0.045, 0.06, 0.02), chromeMat);
    add(wing, 'car-grille-wing', 0, 0.42, 2.08);
    for (const side of [1, -1] as const) {
      const wingTip = new THREE.Mesh(createRoundedBoxGeometry(0.34, 0.04, 0.05, 0.018), chromeMat);
      add(wingTip, 'car-grille-wing-tip', side * 0.74, 0.47, 2.04);
      wingTip.rotation.z = side * 0.28;
      wingTip.rotation.y = side * -0.3;
    }
    const frontLogo = createMazdaLogo();
    frontLogo.scale.setScalar(0.36);
    frontLogo.position.set(0, 0.58, 2.11);
    frontLogo.rotation.x = 0.1;
    root.add(frontLogo);

    const rearLogo = createMazdaLogo();
    rearLogo.scale.setScalar(0.3);
    rearLogo.position.set(0, 0.78, -2.1);
    rearLogo.rotation.y = Math.PI;
    root.add(rearLogo);
  } else if (variant === 'police') {
    // Shield badge on a mesh grille instead of a brand emblem.
    for (let i = 0; i < 3; i += 1) {
      const slat = new THREE.Mesh(createRoundedBoxGeometry(1.0, 0.028, 0.03, 0.01), chromeMat);
      add(slat, 'car-grille-slat', 0, 0.47 + i * 0.09, 2.1);
    }
    const shieldShape = new THREE.Shape();
    shieldShape.moveTo(-0.09, 0.11);
    shieldShape.lineTo(0.09, 0.11);
    shieldShape.lineTo(0.09, -0.02);
    shieldShape.quadraticCurveTo(0.09, -0.1, 0, -0.15);
    shieldShape.quadraticCurveTo(-0.09, -0.1, -0.09, -0.02);
    shieldShape.lineTo(-0.09, 0.11);
    const shieldGeo = new THREE.ExtrudeGeometry(shieldShape, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 1,
      curveSegments: 8,
    });
    const shield = new THREE.Mesh(
      shieldGeo,
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xfacc15,
        emissiveIntensity: 0.25,
        roughness: 0.3,
        metalness: 0.7,
      }),
    );
    add(shield, 'car-police-shield', 0, 0.58, 2.1);
  } else {
    for (let i = 0; i < 2; i += 1) {
      const slat = new THREE.Mesh(createRoundedBoxGeometry(1.0, 0.035, 0.03, 0.012), chromeMat);
      add(slat, 'car-grille-slat', 0, 0.5 + i * 0.12, 2.1);
    }
  }

  for (const side of [1, -1] as const) {
    const housing = new THREE.Mesh(
      createRoundedBoxGeometry(0.42, 0.13, 0.12, 0.045),
      blackTrimMat,
    );
    add(housing, 'car-headlight-housing', side * 0.66, 0.7, 2.0);
    housing.rotation.y = side * -0.22;
    const lens = new THREE.Mesh(createRoundedBoxGeometry(0.36, 0.085, 0.06, 0.03), headlightMat);
    add(lens, 'car-headlight', side * 0.67, 0.7, 2.05);
    lens.rotation.y = side * -0.22;
    const drl = new THREE.Mesh(createRoundedBoxGeometry(0.34, 0.025, 0.03, 0.01), headlightMat);
    add(drl, 'car-headlight-drl', side * 0.67, 0.765, 2.03);
    drl.rotation.y = side * -0.22;
    const indicator = new THREE.Mesh(
      createRoundedBoxGeometry(0.09, 0.05, 0.05, 0.018),
      indicatorMat,
    );
    add(indicator, 'car-indicator', side * 0.88, 0.68, 1.96);
    indicator.rotation.y = side * -0.35;

    const tailHousing = new THREE.Mesh(
      createRoundedBoxGeometry(0.44, 0.15, 0.1, 0.045),
      blackTrimMat,
    );
    add(tailHousing, 'car-taillight-housing', side * 0.63, 0.74, -2.03);
    tailHousing.rotation.y = side * 0.18;
    const tail = new THREE.Mesh(createRoundedBoxGeometry(0.38, 0.1, 0.06, 0.03), brakeLightMat);
    add(tail, 'car-taillight', side * 0.64, 0.74, -2.07);
    tail.rotation.y = side * 0.18;
  }
  if (isMazda) {
    // Full-width rear light bar linking the twin taillights.
    const bar = new THREE.Mesh(createRoundedBoxGeometry(0.86, 0.045, 0.04, 0.018), brakeLightMat);
    add(bar, 'car-taillight-bar', 0, 0.74, -2.08);
  }

  // --- Bumpers / valances, plates, exhausts ---
  const frontValance = new THREE.Mesh(
    createRoundedBoxGeometry(1.84, 0.28, 0.24, 0.09),
    blackTrimMat,
  );
  add(frontValance, 'car-front-bumper', 0, 0.33, 1.99);
  const skid = new THREE.Mesh(createRoundedBoxGeometry(0.9, 0.07, 0.06, 0.025), chromeMat);
  add(skid, 'car-front-skid-plate', 0, 0.24, 2.1);

  const rearValance = new THREE.Mesh(
    createRoundedBoxGeometry(1.84, 0.3, 0.24, 0.09),
    blackTrimMat,
  );
  add(rearValance, 'car-rear-bumper', 0, 0.35, -1.99);
  if (isMazda) {
    for (const fx of [-0.3, 0, 0.3]) {
      const finDiff = new THREE.Mesh(createRoundedBoxGeometry(0.04, 0.16, 0.14, 0.015), blackTrimMat);
      add(finDiff, 'car-rear-diffuser-fin', fx, 0.26, -2.08);
    }
  }

  const plateMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 });
  const plateStripeMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.4 });
  const frontPlate = new THREE.Mesh(createRoundedBoxGeometry(0.46, 0.13, 0.03, 0.015), plateMat);
  add(frontPlate, 'car-license-plate-front', 0, 0.36, 2.12);
  const rearPlate = new THREE.Mesh(createRoundedBoxGeometry(0.46, 0.13, 0.03, 0.015), plateMat);
  add(rearPlate, 'car-license-plate-rear', 0, 0.58, -2.1);
  const rearPlateStripe = new THREE.Mesh(
    createRoundedBoxGeometry(0.07, 0.13, 0.035, 0.012),
    plateStripeMat,
  );
  add(rearPlateStripe, 'car-license-plate-stripe', -0.19, 0.58, -2.1);

  const exhaustXs = variant === 'generic' ? [0.58] : [-0.58, 0.58];
  for (const ex of exhaustXs) {
    const tipGeo = new THREE.CylinderGeometry(0.052, 0.058, 0.14, 14);
    tipGeo.rotateX(Math.PI / 2);
    const tip = new THREE.Mesh(tipGeo, chromeMat);
    add(tip, 'car-exhaust', ex, 0.25, -2.1);
  }

  // --- Flank details: mirrors, door seams/handles, side skirts ---
  for (const side of [1, -1] as const) {
    const stalk = new THREE.Mesh(createRoundedBoxGeometry(0.14, 0.035, 0.05, 0.015), blackTrimMat);
    add(stalk, 'car-mirror-stalk', side * 0.86, 0.98, 0.66);
    const mirror = new THREE.Mesh(createRoundedBoxGeometry(0.09, 0.15, 0.24, 0.035), bodyMat);
    add(mirror, 'car-mirror', side * 0.97, 1.03, 0.66);
    const mirrorGlass = new THREE.Mesh(
      createRoundedBoxGeometry(0.02, 0.12, 0.2, 0.008),
      darkGlassMat,
    );
    mirrorGlass.userData.tintedWindow = true;
    add(mirrorGlass, 'car-mirror-glass', side * 0.97, 1.03, 0.535);

    for (const seamZ of [0.54, -0.4]) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.54, 0.02), blackTrimMat);
      add(seam, 'car-door-seam', side * 0.945, 0.59, seamZ);
    }
    for (const handleZ of [0.4, -0.54]) {
      const handle = new THREE.Mesh(createRoundedBoxGeometry(0.03, 0.04, 0.17, 0.015), chromeMat);
      add(handle, 'car-door-handle', side * 0.95, 0.79, handleZ);
    }
    const skirt = new THREE.Mesh(createRoundedBoxGeometry(0.07, 0.15, 1.68, 0.03), blackTrimMat);
    add(skirt, 'car-side-skirt', side * 0.92, 0.27, 0);
  }

  // --- Headlight beams (unchanged behavior) ---
  const headlightBeams = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xfff6bf,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const beamGeo = new THREE.ConeGeometry(1.3, 6.0, 10, 1, true);
  beamGeo.rotateX(-Math.PI / 2);
  beamGeo.translate(0, 0, 3.0);
  for (const bx of [-0.62, 0.62]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(bx, 0.56, 2.1);
    headlightBeams.add(beam);
  }
  root.add(headlightBeams);

  // --- Wheels: front pair in steer pivots, rear pair on the chassis ---
  const wheelStyle: WheelStyle =
    variant === 'police' ? 'steel' : variant === 'mazda' ? 'dark' : 'alloy';
  const frontLeftSteerPivot = new THREE.Group();
  frontLeftSteerPivot.position.set(WHEEL_X, WHEEL_Y, WHEEL_Z);
  const flWheel = createCarWheel(wheelStyle, 1);
  frontLeftSteerPivot.add(flWheel);

  const frontRightSteerPivot = new THREE.Group();
  frontRightSteerPivot.position.set(-WHEEL_X, WHEEL_Y, WHEEL_Z);
  const frWheel = createCarWheel(wheelStyle, -1);
  frontRightSteerPivot.add(frWheel);

  const rlWheel = createCarWheel(wheelStyle, 1);
  rlWheel.position.set(WHEEL_X, WHEEL_Y, -WHEEL_Z);
  const rrWheel = createCarWheel(wheelStyle, -1);
  rrWheel.position.set(-WHEEL_X, WHEEL_Y, -WHEEL_Z);
  root.add(frontLeftSteerPivot, frontRightSteerPivot, rlWheel, rrWheel);

  root.traverse((child) => {
    if (child instanceof THREE.Mesh && child.material !== glassMat && child.material !== beamMat) {
      child.castShadow = true;
      child.receiveShadow = true;
    }
  });

  return {
    root,
    frontLeftSteerPivot,
    frontRightSteerPivot,
    wheels: [flWheel, frWheel, rlWheel, rrWheel],
    steeringWheel: steeringPivot,
    brakeLightMat,
    headlightMat,
    headlightBeams,
    driverSeatLocal: new THREE.Vector3(0.44, 0.34, -0.02),
    halfExtents: new THREE.Vector3(0.97, 0.78, 2.1),
  };
}
