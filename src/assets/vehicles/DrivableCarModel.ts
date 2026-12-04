import * as THREE from 'three';
import type { MaterialPalette } from '../materials/Palette';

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

function createWheelMesh(palette: MaterialPalette): THREE.Group {
  const wheelSpinGroup = new THREE.Group();

  const tire = new THREE.Mesh(
    new THREE.CylinderGeometry(0.33, 0.33, 0.24, 12),
    palette.metalDark,
  );
  tire.rotation.z = Math.PI / 2;
  tire.castShadow = true;

  const rim = new THREE.Mesh(
    new THREE.CylinderGeometry(0.19, 0.19, 0.25, 8),
    palette.white,
  );
  rim.rotation.z = Math.PI / 2;

  // Cross spoke bar so wheel spin is immediately noticeable while driving
  const spokeA = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.3, 0.055),
    palette.metalGrey,
  );
  const spokeB = new THREE.Mesh(
    new THREE.BoxGeometry(0.26, 0.055, 0.3),
    palette.metalGrey,
  );

  wheelSpinGroup.add(tire, rim, spokeA, spokeB);
  return wheelSpinGroup;
}

/**
 * Stylized low-poly Mazda 3 hatchback/fastback matching the world's visual language.
 * Forward faces +Z; left-hand driver seat sits at +X (+0.44) inside an openable interior cabin.
 */
export function createDrivableCarModel(
  palette: MaterialPalette,
  bodyMat: THREE.MeshStandardMaterial,
): DrivableCarRig {
  const root = new THREE.Group();
  root.name = 'DrivableCarRoot';

  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    roughness: 0.25,
    metalness: 0.85,
  });
  const blackTrimMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f17,
    roughness: 0.65,
    metalness: 0.2,
  });

  // Sculpted lower chassis, tapered sporty Mazda 3 hood & fastback rear hatch
  const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.54, 4.14), bodyMat);
  lowerBody.position.set(0, 0.52, 0);

  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.14, 1.24), bodyMat);
  hood.position.set(0, 0.82, 1.38);
  hood.rotation.x = 0.065;

  const frontNose = new THREE.Mesh(new THREE.BoxGeometry(1.86, 0.32, 0.26), bodyMat);
  frontNose.position.set(0, 0.58, 1.98);

  // Signature wide dark front grille + chrome lower wing trim
  const grille = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.24, 0.08), blackTrimMat);
  grille.position.set(0, 0.52, 2.11);
  const signatureWing = new THREE.Mesh(new THREE.BoxGeometry(1.16, 0.045, 0.09), chromeMat);
  signatureWing.position.set(0, 0.4, 2.115);

  const trunk = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.14, 0.66), bodyMat);
  trunk.position.set(0, 0.86, -1.66);

  // Open interior cabin with sleek swept pillars & fastback roof spoiler
  const interiorFloor = new THREE.Mesh(
    new THREE.BoxGeometry(1.64, 0.08, 1.92),
    palette.metalDark,
  );
  interiorFloor.position.set(0, 0.34, -0.1);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.64, 0.09, 1.88), bodyMat);
  roof.position.set(0, 1.46, -0.18);

  const rearSpoiler = new THREE.Mesh(new THREE.BoxGeometry(1.56, 0.07, 0.26), blackTrimMat);
  rearSpoiler.position.set(0, 1.44, -1.2);
  rearSpoiler.rotation.x = 0.14;

  // Roof pillars
  const pillarOffsets: Array<[number, number, number]> = [
    [-0.78, 1.13, 0.66],
    [0.78, 1.13, 0.66],
    [-0.78, 1.13, -0.18],
    [0.78, 1.13, -0.18],
    [-0.78, 1.13, -1.08],
    [0.78, 1.13, -1.08],
  ];
  for (const [px, py, pz] of pillarOffsets) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.62, 0.14), blackTrimMat);
    pillar.position.set(px, py, pz);
    root.add(pillar);
  }

  // Translucent cabin glass so Kfir and steering wheel remain visible inside
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x9bd3f5,
    roughness: 0.15,
    metalness: 0.1,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.54, 0.05), glassMat);
  frontGlass.position.set(0, 1.14, 0.72);
  frontGlass.rotation.x = -0.32;

  const rearGlass = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.56, 0.05), glassMat);
  rearGlass.position.set(0, 1.14, -1.24);
  rearGlass.rotation.x = 0.52;

  // Interior dashboard + two seats
  const dash = new THREE.Mesh(new THREE.BoxGeometry(1.58, 0.24, 0.34), palette.darkNavy);
  dash.position.set(0, 0.78, 0.56);

  const seatGeo = new THREE.BoxGeometry(0.46, 0.16, 0.48);
  const backGeo = new THREE.BoxGeometry(0.46, 0.52, 0.14);
  [0.44, -0.44].forEach((sx) => {
    const base = new THREE.Mesh(seatGeo, palette.metalDark);
    base.position.set(sx, 0.44, -0.04);
    const back = new THREE.Mesh(backGeo, palette.metalDark);
    back.position.set(sx, 0.72, -0.24);
    root.add(base, back);
  });

  // Steering column & visible steering wheel on driver (+X) side
  const steeringPivot = new THREE.Group();
  steeringPivot.position.set(0.44, 0.92, 0.35);
  steeringPivot.rotation.x = 0.35;

  const wheelRim = new THREE.Mesh(
    new THREE.TorusGeometry(0.15, 0.024, 6, 12),
    palette.metalDark,
  );
  const wheelCross = new THREE.Mesh(
    new THREE.BoxGeometry(0.28, 0.032, 0.025),
    palette.metalGrey,
  );
  steeringPivot.add(wheelRim, wheelCross);

  // Bumpers, lower diffuser, dual chrome exhausts & license accents
  const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.18, 0.16), blackTrimMat);
  frontBumper.position.set(0, 0.3, 2.09);
  const rearBumper = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.24, 0.16), blackTrimMat);
  rearBumper.position.set(0, 0.32, -2.09);

  [-0.58, 0.58].forEach((ex) => {
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.12, 8), chromeMat);
    tip.rotation.x = Math.PI / 2;
    tip.position.set(ex, 0.26, -2.16);
    root.add(tip);
  });

  // Swept slim LED headlights & Mazda-style twin-ring brake taillights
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

  const headGeo = new THREE.BoxGeometry(0.38, 0.09, 0.08);
  const hlL = new THREE.Mesh(headGeo, headlightMat);
  hlL.position.set(0.68, 0.63, 2.08);
  hlL.rotation.y = 0.16;
  const hlR = new THREE.Mesh(headGeo, headlightMat);
  hlR.position.set(-0.68, 0.63, 2.08);
  hlR.rotation.y = -0.16;

  const tailGeo = new THREE.BoxGeometry(0.38, 0.12, 0.07);
  const tailL = new THREE.Mesh(tailGeo, brakeLightMat);
  tailL.position.set(0.64, 0.7, -2.08);
  const tailR = new THREE.Mesh(tailGeo, brakeLightMat);
  tailR.position.set(-0.64, 0.7, -2.08);

  // Translucent forward headlight beams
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
  [-0.62, 0.62].forEach((bx) => {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(bx, 0.56, 2.1);
    headlightBeams.add(beam);
  });

  // Wheels: front wheels sit inside steer pivots, rear wheels sit directly on chassis
  const frontLeftSteerPivot = new THREE.Group();
  frontLeftSteerPivot.position.set(0.92, 0.33, 1.28);
  const flWheel = createWheelMesh(palette);
  frontLeftSteerPivot.add(flWheel);

  const frontRightSteerPivot = new THREE.Group();
  frontRightSteerPivot.position.set(-0.92, 0.33, 1.28);
  const frWheel = createWheelMesh(palette);
  frontRightSteerPivot.add(frWheel);

  const rlWheel = createWheelMesh(palette);
  rlWheel.position.set(0.92, 0.33, -1.28);

  const rrWheel = createWheelMesh(palette);
  rrWheel.position.set(-0.92, 0.33, -1.28);

  root.add(
    lowerBody,
    hood,
    frontNose,
    grille,
    signatureWing,
    trunk,
    interiorFloor,
    roof,
    rearSpoiler,
    frontGlass,
    rearGlass,
    dash,
    steeringPivot,
    frontBumper,
    rearBumper,
    hlL,
    hlR,
    tailL,
    tailR,
    headlightBeams,
    frontLeftSteerPivot,
    frontRightSteerPivot,
    rlWheel,
    rrWheel,
  );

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
