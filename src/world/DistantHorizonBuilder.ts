import * as THREE from 'three';

export interface DistantHorizonHandle {
  group: THREE.Group;
  updateTimeOfDay: (nightFactor: number) => void;
}

interface TowerPlacement {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  yaw: number;
  hasGlow: boolean;
}

function isInsidePlayablePerimeter(x: number, z: number): boolean {
  return x >= -34 && x <= 94 && z >= -58 && z <= 118;
}

function deterministicHash(seed: number): number {
  const s = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/**
 * Generates an inexpensive instanced distant city/suburban skyline ring beyond the
 * playable Rishon LeZion IKEA perimeter, adding atmospheric depth from F2/F3 & lot.
 */
export function buildDistantHorizon(): DistantHorizonHandle {
  const group = new THREE.Group();
  group.name = 'DistantUrbanHorizon';

  // Muted outer suburban verge extending cleanly from map edges into distant fog
  const horizonGroundMat = new THREE.MeshStandardMaterial({
    color: 0x627060,
    roughness: 0.98,
    metalness: 0.0,
  });
  const horizonGround = new THREE.Mesh(
    new THREE.RingGeometry(118, 260, 48),
    horizonGroundMat,
  );
  horizonGround.rotation.x = -Math.PI / 2;
  horizonGround.position.set(25, -0.08, 18);
  horizonGround.receiveShadow = false;
  group.add(horizonGround);

  const placements: TowerPlacement[] = [];
  const totalRingSlots = 84;
  for (let i = 0; i < totalRingSlots; i++) {
    const angle = (i / totalRingSlots) * Math.PI * 2 + (deterministicHash(i + 1) - 0.5) * 0.04;
    const band = i % 2 === 0 ? 112 + deterministicHash(i * 3 + 7) * 34 : 154 + deterministicHash(i * 5 + 11) * 48;
    const x = 24 + Math.cos(angle) * band;
    const z = 12 + Math.sin(angle) * band;
    if (isInsidePlayablePerimeter(x, z)) continue;

    const isFarBand = band >= 150;
    const w = (isFarBand ? 9.5 : 7.5) + deterministicHash(i * 7 + 3) * 11.0;
    const d = (isFarBand ? 9.5 : 7.5) + deterministicHash(i * 11 + 5) * 10.5;
    const h = (isFarBand ? 22 : 11) + deterministicHash(i * 13 + 9) * (isFarBand ? 28 : 16);
    const yaw = deterministicHash(i * 17 + 1) * Math.PI * 0.5;
    placements.push({ x, z, w, d, h, yaw, hasGlow: i % 3 === 0 });
  }

  const blockGeo = new THREE.BoxGeometry(1, 1, 1);
  const blockMat = new THREE.MeshStandardMaterial({
    color: 0x93a4b5,
    roughness: 0.92,
    metalness: 0.04,
    flatShading: true,
  });
  const blocksMesh = new THREE.InstancedMesh(blockGeo, blockMat, placements.length);
  blocksMesh.castShadow = false;
  blocksMesh.receiveShadow = false;

  const glowPlacements = placements.filter((p) => p.hasGlow);
  const glowGeo = new THREE.BoxGeometry(1, 1, 1);
  const glowMat = new THREE.MeshStandardMaterial({
    color: 0xfef3c7,
    emissive: 0xfde68a,
    emissiveIntensity: 0.08,
    roughness: 0.8,
  });
  const glowMesh = new THREE.InstancedMesh(glowGeo, glowMat, Math.max(1, glowPlacements.length));
  glowMesh.castShadow = false;
  glowMesh.receiveShadow = false;

  const dummy = new THREE.Object3D();
  const baseToneA = new THREE.Color(0x8899aa);
  const baseToneB = new THREE.Color(0xa6b2be);
  const baseToneC = new THREE.Color(0x78899c);
  const colorTmp = new THREE.Color();

  placements.forEach((p, idx) => {
    dummy.position.set(p.x, p.h * 0.5 - 0.1, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(p.w, p.h, p.d);
    dummy.updateMatrix();
    blocksMesh.setMatrixAt(idx, dummy.matrix);

    const pick = idx % 3 === 0 ? baseToneA : idx % 3 === 1 ? baseToneB : baseToneC;
    colorTmp.copy(pick).offsetHSL(0, 0, (deterministicHash(idx + 31) - 0.5) * 0.06);
    blocksMesh.setColorAt(idx, colorTmp);
  });
  blocksMesh.instanceMatrix.needsUpdate = true;
  if (blocksMesh.instanceColor) blocksMesh.instanceColor.needsUpdate = true;

  glowPlacements.forEach((p, idx) => {
    dummy.position.set(p.x, p.h * 0.62, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.scale.set(p.w * 1.015, p.h * 0.42, p.d * 1.015);
    dummy.updateMatrix();
    glowMesh.setMatrixAt(idx, dummy.matrix);
  });
  glowMesh.instanceMatrix.needsUpdate = true;

  group.add(blocksMesh, glowMesh);

  // Soft vertical-gradient atmospheric haze veils around the out-of-map perimeter
  // so distant skyline geometry gradually fades & blurs into the horizon sky.
  const createHazeAlphaTexture = (peakAlpha: number): THREE.CanvasTexture | null => {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = 4;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
    grad.addColorStop(0.0, 'rgba(255, 255, 255, 0)');
    grad.addColorStop(0.32, `rgba(255, 255, 255, ${(peakAlpha * 0.45).toFixed(3)})`);
    grad.addColorStop(0.68, `rgba(255, 255, 255, ${peakAlpha.toFixed(3)})`);
    grad.addColorStop(1.0, `rgba(255, 255, 255, ${(peakAlpha * 0.85).toFixed(3)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  };

  const innerHazeTex = createHazeAlphaTexture(0.28);
  const outerHazeTex = createHazeAlphaTexture(0.48);

  const dayHaze = new THREE.Color(0x9bc7f0);
  const nightHaze = new THREE.Color(0x162744);

  const innerHazeMat = new THREE.MeshBasicMaterial({
    color: dayHaze.clone(),
    ...(innerHazeTex ? { alphaMap: innerHazeTex } : {}),
    transparent: true,
    opacity: innerHazeTex ? 1 : 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const innerHazeVeil = new THREE.Mesh(
    new THREE.CylinderGeometry(108, 108, 42, 48, 1, true),
    innerHazeMat,
  );
  innerHazeVeil.name = 'HorizonHazeVeil_Inner';
  innerHazeVeil.position.set(24, 18, 12);

  const outerHazeMat = new THREE.MeshBasicMaterial({
    color: dayHaze.clone(),
    ...(outerHazeTex ? { alphaMap: outerHazeTex } : {}),
    transparent: true,
    opacity: outerHazeTex ? 1 : 0.24,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  const outerHazeVeil = new THREE.Mesh(
    new THREE.CylinderGeometry(148, 148, 60, 48, 1, true),
    outerHazeMat,
  );
  outerHazeVeil.name = 'HorizonHazeVeil_Outer';
  outerHazeVeil.position.set(24, 24, 12);

  group.add(innerHazeVeil, outerHazeVeil);

  const dayGround = new THREE.Color(0x627060);
  const nightGround = new THREE.Color(0x1b2638);
  const dayBlock = new THREE.Color(0x93a4b5);
  const nightBlock = new THREE.Color(0x283548);

  return {
    group,
    updateTimeOfDay(nightFactor: number): void {
      horizonGroundMat.color.copy(dayGround).lerp(nightGround, nightFactor);
      blockMat.color.copy(dayBlock).lerp(nightBlock, nightFactor);
      innerHazeMat.color.copy(dayHaze).lerp(nightHaze, nightFactor);
      outerHazeMat.color.copy(dayHaze).lerp(nightHaze, nightFactor);
      glowMat.emissiveIntensity = THREE.MathUtils.lerp(0.06, 0.72, nightFactor);
    },
  };
}
