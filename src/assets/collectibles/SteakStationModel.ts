import * as THREE from 'three';

export interface SteakStationVisuals {
  root: THREE.Group;
  panGroup: THREE.Group;
  steakPivot: THREE.Group;
  steakTopMat: THREE.MeshStandardMaterial;
  steakBottomMat: THREE.MeshStandardMaterial;
  burnerMat: THREE.MeshStandardMaterial;
  butterGroup: THREE.Group;
  garlicGroup: THREE.Group;
  rosemaryGroup: THREE.Group;
  smokePuffs: Array<{ mesh: THREE.Mesh; phase: number }>;
  sparks: Array<{ mesh: THREE.Mesh; phase: number; angle: number }>;
  highlightRing: THREE.Mesh;
}

/**
 * 3D Steak Master skillet station placed on the Floor 2 IKEA Restaurant Kitchen counter:
 * cast-iron pan, glowing induction burner, ribeye steak (with dynamic sear colors & flip pivot),
 * melting butter pat, garlic cloves, rosemary sprig, animated smoke puffs, and golden sparks.
 */
export function createSteakStationModel(): SteakStationVisuals {
  const root = new THREE.Group();
  root.name = 'SteakMasterStation';

  const ironMat = new THREE.MeshStandardMaterial({
    color: 0x1f242b,
    roughness: 0.48,
    metalness: 0.78,
    flatShading: true,
  });
  const counterBaseMat = new THREE.MeshStandardMaterial({
    color: 0xd4a373,
    roughness: 0.72,
    flatShading: true,
  });
  const burnerMat = new THREE.MeshStandardMaterial({
    color: 0xff5a1f,
    emissive: 0xff4500,
    emissiveIntensity: 0.8,
    roughness: 0.35,
  });

  // Compact kitchen prep island pedestal sitting firmly on Floor 2 floor (Y = 0 local)
  const stand = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.9, 0.85), counterBaseMat);
  stand.position.y = 0.45;
  stand.castShadow = true;
  stand.receiveShadow = true;
  const topSlab = new THREE.Mesh(
    new THREE.BoxGeometry(1.22, 0.08, 0.92),
    new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.25 }),
  );
  topSlab.position.y = 0.94;
  topSlab.castShadow = true;
  topSlab.receiveShadow = true;
  root.add(stand, topSlab);

  const burnerPlate = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.03, 18), ironMat);
  burnerPlate.position.y = 0.99;
  const burnerRing = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.27, 18), burnerMat);
  burnerRing.rotation.x = -Math.PI / 2;
  burnerRing.position.y = 1.008;
  root.add(burnerPlate, burnerRing);

  // Cast-iron skillet
  const panGroup = new THREE.Group();
  panGroup.position.set(0, 1.03, 0);
  const panBase = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.25, 0.075, 16), ironMat);
  panBase.position.y = 0.038;
  panBase.castShadow = true;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.03, 0.34), ironMat);
  handle.position.set(0, 0.075, 0.42);
  handle.rotation.x = -0.14;
  panGroup.add(panBase, handle);
  root.add(panGroup);

  // 3D Ribeye Steak with top/bottom faces for realistic flip & sear tracking
  const steakPivot = new THREE.Group();
  steakPivot.position.set(0, 0.095, 0);
  const steakTopMat = new THREE.MeshStandardMaterial({
    color: 0xa63a3a,
    roughness: 0.6,
    flatShading: true,
  });
  const steakBottomMat = new THREE.MeshStandardMaterial({
    color: 0x8f3030,
    roughness: 0.6,
    flatShading: true,
  });
  const topSlabMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.034, 0.18), steakTopMat);
  topSlabMesh.position.y = 0.017;
  const bottomSlabMesh = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.034, 0.18), steakBottomMat);
  bottomSlabMesh.position.y = -0.017;
  const fatCap = new THREE.Mesh(
    new THREE.BoxGeometry(0.04, 0.068, 0.182),
    new THREE.MeshStandardMaterial({ color: 0xfef3c7, roughness: 0.5 }),
  );
  fatCap.position.x = 0.135;
  steakPivot.add(topSlabMesh, bottomSlabMesh, fatCap);
  panGroup.add(steakPivot);

  // Interactive Aroma Ingredients (shown as added)
  const butterGroup = new THREE.Group();
  const butterPat = new THREE.Mesh(
    new THREE.BoxGeometry(0.065, 0.025, 0.055),
    new THREE.MeshStandardMaterial({ color: 0xfde047, roughness: 0.3 }),
  );
  butterPat.position.set(-0.02, 0.145, 0.01);
  butterGroup.add(butterPat);
  butterGroup.visible = false;
  panGroup.add(butterGroup);

  const garlicGroup = new THREE.Group();
  const garlicMat = new THREE.MeshStandardMaterial({ color: 0xfaf5e6, roughness: 0.45 });
  [-0.14, 0.15].forEach((gx, idx) => {
    const clove = new THREE.Mesh(new THREE.DodecahedronGeometry(0.028, 0), garlicMat);
    clove.position.set(gx, 0.095, idx === 0 ? 0.11 : -0.1);
    garlicGroup.add(clove);
  });
  garlicGroup.visible = false;
  panGroup.add(garlicGroup);

  const rosemaryGroup = new THREE.Group();
  const sprigStem = new THREE.Mesh(
    new THREE.BoxGeometry(0.16, 0.012, 0.014),
    new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.7 }),
  );
  sprigStem.position.set(0.04, 0.14, -0.04);
  sprigStem.rotation.y = 0.4;
  rosemaryGroup.add(sprigStem);
  rosemaryGroup.visible = false;
  panGroup.add(rosemaryGroup);

  // Smoke puffs rising above skillet
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.42,
  });
  const smokePuffs: Array<{ mesh: THREE.Mesh; phase: number }> = [];
  for (let i = 0; i < 6; i++) {
    const puff = new THREE.Mesh(new THREE.DodecahedronGeometry(0.055, 0), smokeMat);
    puff.position.set(0, 0.25 + i * 0.12, 0);
    panGroup.add(puff);
    smokePuffs.push({ mesh: puff, phase: i / 6 });
  }

  // Golden sizzle sparks
  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
  const sparks: Array<{ mesh: THREE.Mesh; phase: number; angle: number }> = [];
  for (let i = 0; i < 6; i++) {
    const spark = new THREE.Mesh(new THREE.OctahedronGeometry(0.018, 0), sparkMat);
    panGroup.add(spark);
    sparks.push({ mesh: spark, phase: i / 6, angle: (i * Math.PI * 2) / 6 });
  }

  const highlightRing = new THREE.Mesh(
    new THREE.RingGeometry(0.7, 0.84, 24),
    new THREE.MeshBasicMaterial({
      color: 0xffda1a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    }),
  );
  highlightRing.rotation.x = -Math.PI / 2;
  highlightRing.position.y = 0.025;
  highlightRing.visible = false;
  root.add(highlightRing);

  return {
    root,
    panGroup,
    steakPivot,
    steakTopMat,
    steakBottomMat,
    burnerMat,
    butterGroup,
    garlicGroup,
    rosemaryGroup,
    smokePuffs,
    sparks,
    highlightRing,
  };
}
