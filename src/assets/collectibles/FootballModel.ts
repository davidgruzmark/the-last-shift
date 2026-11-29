import * as THREE from 'three';
import type { MaterialPalette } from '../materials/Palette';

export const FOOTBALL_RADIUS = 0.24;

/**
 * Builds a stylized low-poly soccer ball with contrasting classic pentagon panels.
 */
export function createFootballMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LowPolyFootball';

  const whiteMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.45,
    metalness: 0.06,
    flatShading: true,
  });
  const blackMat = new THREE.MeshStandardMaterial({
    color: 0x0f172a,
    roughness: 0.55,
    metalness: 0.1,
    flatShading: true,
  });

  const ballCore = new THREE.Mesh(
    new THREE.IcosahedronGeometry(FOOTBALL_RADIUS, 1),
    whiteMat,
  );
  ballCore.castShadow = true;
  ballCore.receiveShadow = true;
  group.add(ballCore);

  // Add dark low-poly pentagon patch caps evenly across axes for clear rotation readability
  const patchGeo = new THREE.CylinderGeometry(0.088, 0.088, 0.025, 5);
  const dirs: Array<[number, number, number]> = [
    [0, 1, 0],
    [0, -1, 0],
    [1, 0.35, 0],
    [-1, -0.35, 0],
    [0, 0.35, 1],
    [0, -0.35, -1],
  ];
  const up = new THREE.Vector3(0, 1, 0);
  for (const [dx, dy, dz] of dirs) {
    const patch = new THREE.Mesh(patchGeo, blackMat);
    const dir = new THREE.Vector3(dx, dy, dz).normalize();
    patch.position.copy(dir).multiplyScalar(FOOTBALL_RADIUS * 0.94);
    patch.quaternion.setFromUnitVectors(up, dir);
    group.add(patch);
  }

  return group;
}

/**
 * Builds an IKEA-styled low-poly mini-pitch football goal with posts, crossbar, and mesh net.
 */
export function createIkeaGoalMesh(
  palette: MaterialPalette,
  accentColor: number,
  width = 3.2,
  height = 1.65,
  depth = 1.05,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'IkeaFootballGoal';

  const postMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    roughness: 0.35,
    metalness: 0.25,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.35,
    metalness: 0.25,
    emissive: accentColor,
    emissiveIntensity: 0.18,
  });
  const netMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.28,
    side: THREE.DoubleSide,
    wireframe: true,
  });

  const halfW = width / 2;
  const leftPost = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, height, 8), postMat);
  leftPost.position.set(-halfW, height / 2, 0);
  const rightPost = leftPost.clone();
  rightPost.position.x = halfW;

  const crossbar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.055, 0.055, width + 0.11, 8),
    trimMat,
  );
  crossbar.rotation.z = Math.PI / 2;
  crossbar.position.set(0, height, 0);

  // Rear frame supports
  const backBottom = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, 0.06), palette.metalGrey);
  backBottom.position.set(0, 0.03, depth);
  const backLeft = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, depth), palette.metalGrey);
  backLeft.position.set(-halfW, 0.03, depth / 2);
  const backRight = backLeft.clone();
  backRight.position.x = halfW;

  const backNet = new THREE.Mesh(new THREE.PlaneGeometry(width, height, 8, 5), netMat);
  backNet.position.set(0, height / 2, depth);
  const topNet = new THREE.Mesh(new THREE.PlaneGeometry(width, depth, 8, 3), netMat);
  topNet.rotation.x = Math.PI / 2;
  topNet.position.set(0, height, depth / 2);

  group.add(leftPost, rightPost, crossbar, backBottom, backLeft, backRight, backNet, topNet);
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material !== netMat) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return group;
}

/**
 * Builds an improvised employee-made football goal assembled from galvanized warehouse pipes,
 * industrial elbow tape markings, wooden shipping pallet anchors, and simple netting.
 */
export function createImprovisedGoalMesh(
  palette: MaterialPalette,
  accentColor: number,
  width = 3.2,
  height = 1.65,
  depth = 1.05,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ImprovisedEmployeeGoal';

  const pipeMat = new THREE.MeshStandardMaterial({
    color: 0x94a3b8,
    roughness: 0.48,
    metalness: 0.65,
    flatShading: true,
  });
  const tapeMat = new THREE.MeshStandardMaterial({
    color: accentColor,
    roughness: 0.42,
    metalness: 0.12,
  });
  const netMat = new THREE.MeshBasicMaterial({
    color: 0xdbeafe,
    transparent: true,
    opacity: 0.32,
    side: THREE.DoubleSide,
    wireframe: true,
  });

  const halfW = width / 2;
  // Galvanized scaffolding upright pipes + top crossbar
  const leftPost = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.056, height, 8), pipeMat);
  leftPost.position.set(-halfW, height / 2, 0);
  const rightPost = leftPost.clone();
  rightPost.position.x = halfW;

  const crossbar = new THREE.Mesh(
    new THREE.CylinderGeometry(0.052, 0.052, width + 0.14, 8),
    pipeMat,
  );
  crossbar.rotation.z = Math.PI / 2;
  crossbar.position.set(0, height, 0);

  // Colored warehouse tape cuffs around corners & mid-posts for visibility
  [-halfW, halfW].forEach((px) => {
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.24, 8), tapeMat);
    cuff.position.set(px, height - 0.16, 0);
    const baseCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.064, 0.22, 8), tapeMat);
    baseCuff.position.set(px, 0.18, 0);
    group.add(cuff, baseCuff);

    // Repurposed wooden pallet skids weighting the back corners
    const palletSkid = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.12, 0.68), palette.wood);
    palletSkid.position.set(px, 0.06, depth * 0.72);
    const palletCross = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.05, 0.24), palette.darkWood);
    palletCross.position.set(px, 0.14, depth * 0.72);
    group.add(palletSkid, palletCross);
  });

  const barTape = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.062, 0.85, 8), tapeMat);
  barTape.rotation.z = Math.PI / 2;
  barTape.position.set(0, height, 0);
  group.add(barTape);

  // Angled rear support struts + rear base pipe
  const backBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, width, 6), pipeMat);
  backBottom.rotation.z = Math.PI / 2;
  backBottom.position.set(0, 0.04, depth);

  [-halfW, halfW].forEach((px) => {
    const sideBase = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, depth, 6), pipeMat);
    sideBase.rotation.x = Math.PI / 2;
    sideBase.position.set(px, 0.04, depth / 2);

    const strutLen = Math.hypot(height, depth);
    const backStrut = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, strutLen, 6), pipeMat);
    backStrut.position.set(px, height / 2, depth / 2);
    backStrut.rotation.x = Math.atan2(depth, height);
    group.add(sideBase, backStrut);
  });

  const backNet = new THREE.Mesh(new THREE.PlaneGeometry(width, height, 7, 4), netMat);
  backNet.position.set(0, height / 2, depth * 0.92);
  const topNet = new THREE.Mesh(new THREE.PlaneGeometry(width, depth, 7, 2), netMat);
  topNet.rotation.x = Math.PI / 2;
  topNet.position.set(0, height * 0.96, depth / 2);

  group.add(leftPost, rightPost, crossbar, backBottom, backNet, topNet);
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && obj.material !== netMat) {
      obj.castShadow = true;
      obj.receiveShadow = true;
    }
  });
  return group;
}

/** Orange warehouse safety cone used for improvised pitch corners & vehicle physics props. */
export function createPitchConeMesh(): THREE.Group {
  const group = new THREE.Group();
  const base = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.04, 0.32),
    new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.7 }),
  );
  base.position.y = 0.02;
  const cone = new THREE.Mesh(
    new THREE.ConeGeometry(0.13, 0.42, 8),
    new THREE.MeshStandardMaterial({ color: 0xf97316, roughness: 0.55 }),
  );
  cone.position.y = 0.23;
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(0.072, 0.095, 0.09, 8),
    new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.4 }),
  );
  band.position.y = 0.25;
  group.add(base, cone, band);
  return group;
}
