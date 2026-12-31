import * as THREE from 'three';

/**
 * Shared car-body building blocks: rounded side-profile extrusions (with real
 * wheel-arch cutouts), dark tinted window glass for non-Kfir cars, nicer
 * wheels, and the Mazda winged-M emblem drawn as geometry.
 *
 * Car local space: forward is +Z, up is +Y, width spans X. Profile shapes are
 * authored in (z, y) and extruded across the width with a bevel, so every
 * panel edge comes out rounded instead of slab-sided.
 */

/** Near-black blue-grey used for every non-Kfir car's windows. */
export const TINTED_WINDOW_COLOR = 0x0b1420;

/**
 * Opaque dark tint: you cannot see an empty cabin through it. A hint of blue
 * emissive + metalness keeps it reading as glass under night lighting.
 */
export function createTintedWindowMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: TINTED_WINDOW_COLOR,
    roughness: 0.12,
    metalness: 0.55,
    emissive: 0x0a1626,
    emissiveIntensity: 0.35,
  });
}

/** Smoked but see-through glass for Kfir's Mazda, so he stays visible inside. */
export function createSmokedWindowMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color: 0x6f9cc4,
    roughness: 0.1,
    metalness: 0.3,
    transparent: true,
    opacity: 0.38,
    depthWrite: false,
  });
}

/**
 * Extrude a (z, y) side profile across the car's width. `width` is the total
 * span including the bevel, which rounds the flanks where they meet the
 * profile outline.
 */
const profileGeoCache = new Map<string, THREE.ExtrudeGeometry>();

export function extrudeCarProfile(
  shape: THREE.Shape,
  width: number,
  bevel = 0.07,
  curveSegments = 12,
  cacheKey?: string,
): THREE.ExtrudeGeometry {
  // Extrusion triangulation is the expensive part of building a car; identical
  // profiles (every traffic/parked car) share one geometry.
  const key = cacheKey ? `${cacheKey}|${width}|${bevel}|${curveSegments}` : null;
  if (key) {
    const cached = profileGeoCache.get(key);
    if (cached) return cached;
  }
  const depth = Math.max(0.05, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.72,
    bevelSegments: 3,
    curveSegments,
  });
  geo.translate(0, 0, -depth / 2);
  // Shape X (authored as car Z, front +) -> car +Z; extrusion axis -> car X.
  geo.rotateY(-Math.PI / 2);
  if (key) profileGeoCache.set(key, geo);
  return geo;
}

/** Box with genuinely rounded edges/corners, via a beveled rounded-rect extrusion. */
const roundedBoxCache = new Map<string, THREE.ExtrudeGeometry>();

export function createRoundedBoxGeometry(
  w: number,
  h: number,
  d: number,
  radius = 0.04,
): THREE.BoxGeometry | THREE.ExtrudeGeometry {
  const cacheKey = `${w}|${h}|${d}|${radius}`;
  const cachedBox = roundedBoxCache.get(cacheKey);
  if (cachedBox) return cachedBox;
  const r = Math.min(radius, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001);
  if (r <= 0.004) return new THREE.BoxGeometry(w, h, d);
  const bevel = r * 0.8;
  const sw = w - bevel * 2;
  const sh = h - bevel * 2;
  const cr = Math.max(0.005, r - bevel * 0.5);
  const x = -sw / 2;
  const y = -sh / 2;
  const shape = new THREE.Shape();
  shape.moveTo(x + cr, y);
  shape.lineTo(x + sw - cr, y);
  shape.quadraticCurveTo(x + sw, y, x + sw, y + cr);
  shape.lineTo(x + sw, y + sh - cr);
  shape.quadraticCurveTo(x + sw, y + sh, x + sw - cr, y + sh);
  shape.lineTo(x + cr, y + sh);
  shape.quadraticCurveTo(x, y + sh, x, y + sh - cr);
  shape.lineTo(x, y + cr);
  shape.quadraticCurveTo(x, y, x + cr, y);
  const depth = Math.max(0.01, d - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.9,
    bevelSegments: 2,
    curveSegments: 6,
  });
  geo.translate(0, 0, -depth / 2);
  roundedBoxCache.set(cacheKey, geo);
  return geo;
}

export interface CarProfileOptions {
  /** Beltline height where the greenhouse sits. */
  beltY?: number;
  /** Rear deck height (trunk). Lower + longer slope reads as a fastback. */
  deckY?: number;
  noseY?: number;
  archRadius?: number;
  wheelZ?: number;
  wheelY?: number;
}

/**
 * Lower-body side profile: rounded nose, sloping hood, flat beltline, short
 * rear deck, and semicircular wheel-arch cutouts along the bottom edge.
 * Overall length stays within z ±2.08 once the extrusion bevel is added.
 */
export function createLowerBodyShape(options: CarProfileOptions = {}): THREE.Shape {
  const beltY = options.beltY ?? 0.87;
  const deckY = options.deckY ?? 0.88;
  const archR = options.archRadius ?? 0.43;
  const wheelZ = options.wheelZ ?? 1.28;
  const wheelY = options.wheelY ?? 0.33;
  const sillY = 0.26;

  const s = new THREE.Shape();
  s.moveTo(1.86, sillY);
  // Rounded nose up to the hood leading edge.
  s.quadraticCurveTo(2.03, 0.3, 2.02, 0.52);
  s.quadraticCurveTo(2.01, 0.68, 1.86, 0.77);
  // Hood rising gently to the beltline.
  s.quadraticCurveTo(1.42, beltY - 0.02, 0.92, beltY);
  s.lineTo(-1.35, beltY + 0.015);
  // Rear deck / trunk lip, then the rounded tail.
  s.quadraticCurveTo(-1.74, deckY + 0.01, -1.94, deckY - 0.08);
  s.quadraticCurveTo(-2.03, 0.66, -2.02, 0.47);
  s.quadraticCurveTo(-2.01, 0.32, -1.9, sillY);
  // Bottom edge, rear to front, arcing over each wheel.
  s.lineTo(-wheelZ - archR, sillY);
  s.absarc(-wheelZ, wheelY, archR, Math.PI + 0.16, -0.16, true);
  s.lineTo(wheelZ - archR, sillY);
  s.absarc(wheelZ, wheelY, archR, Math.PI + 0.16, -0.16, true);
  s.lineTo(1.86, sillY);
  return s;
}

/**
 * Greenhouse (cabin glass) side profile: raked windshield, rounded roof,
 * sloping rear glass. `fastback` stretches the rear slope for the Mazda hatch;
 * otherwise it is a notchback sedan cabin.
 */
export function createGreenhouseShape(fastback = false): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0.88, 0.82);
  s.quadraticCurveTo(0.64, 1.16, 0.34, 1.37);
  s.quadraticCurveTo(0.2, 1.45, -0.08, 1.455);
  s.lineTo(-0.58, 1.455);
  if (fastback) {
    s.quadraticCurveTo(-1.02, 1.34, -1.44, 0.9);
    s.lineTo(-1.44, 0.82);
  } else {
    s.quadraticCurveTo(-0.9, 1.3, -1.16, 0.92);
    s.lineTo(-1.16, 0.82);
  }
  s.lineTo(0.88, 0.82);
  return s;
}

export type WheelStyle = 'alloy' | 'steel' | 'dark';

let sharedTireGeo: THREE.LatheGeometry | null = null;
let sharedStarGeo: THREE.ExtrudeGeometry | null = null;
let sharedRingGeo: THREE.TorusGeometry | null = null;
let sharedHubGeo: THREE.CylinderGeometry | null = null;

function tireGeometry(radius: number): THREE.LatheGeometry {
  if (sharedTireGeo && Math.abs(radius - 0.335) < 1e-6) return sharedTireGeo;
  // Rounded-shoulder tire carcass profile (radius, offset along axle).
  const pts = [
    new THREE.Vector2(radius * 0.78, -0.12),
    new THREE.Vector2(radius * 0.93, -0.115),
    new THREE.Vector2(radius * 0.995, -0.06),
    new THREE.Vector2(radius, 0),
    new THREE.Vector2(radius * 0.995, 0.06),
    new THREE.Vector2(radius * 0.93, 0.115),
    new THREE.Vector2(radius * 0.78, 0.12),
  ];
  const geo = new THREE.LatheGeometry(pts, 22);
  geo.rotateZ(Math.PI / 2); // axle Y -> X
  if (Math.abs(radius - 0.335) < 1e-6) sharedTireGeo = geo;
  return geo;
}

function spokeStarGeometry(): THREE.ExtrudeGeometry {
  if (sharedStarGeo) return sharedStarGeo;
  // Five-spoke star: alternating outer/inner points, extruded across the axle.
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? 0.2 : 0.085;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) shape.moveTo(px, py);
    else shape.lineTo(px, py);
  }
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: 0.2,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.014,
    bevelSegments: 1,
    curveSegments: 4,
  });
  geo.translate(0, 0, -0.1);
  geo.rotateY(Math.PI / 2); // extrusion axis -> X (the axle)
  sharedStarGeo = geo;
  return geo;
}

/**
 * One wheel, origin at the hub, axle along X. `side` (+1 = +X flank) puts the
 * polished rim ring on the outward face. Spin by rotating the group on X.
 */
export function createCarWheel(
  style: WheelStyle,
  side: 1 | -1,
  radius = 0.335,
): THREE.Group {
  const wheel = new THREE.Group();
  wheel.name = 'car-wheel';

  const tireMat = new THREE.MeshStandardMaterial({
    color: 0x11141a,
    roughness: 0.92,
    metalness: 0.05,
  });
  const tire = new THREE.Mesh(tireGeometry(radius), tireMat);
  tire.name = 'car-tire';

  const rimMat = new THREE.MeshStandardMaterial({
    color: style === 'alloy' ? 0xc7d0da : style === 'steel' ? 0x39424e : 0x1c222b,
    roughness: style === 'alloy' ? 0.28 : 0.5,
    metalness: style === 'alloy' ? 0.85 : 0.55,
  });
  const spokes = new THREE.Mesh(spokeStarGeometry(), rimMat);
  spokes.name = 'car-wheel-spokes';

  const ringMat = new THREE.MeshStandardMaterial({
    color: style === 'dark' ? 0x2b333f : 0xe2e8f0,
    roughness: 0.22,
    metalness: 0.9,
  });
  if (!sharedRingGeo) {
    sharedRingGeo = new THREE.TorusGeometry(0.2, 0.026, 8, 24);
    sharedRingGeo.rotateY(Math.PI / 2);
  }
  const ringGeo = sharedRingGeo;
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.name = 'car-wheel-rim-ring';
  ring.position.x = side * 0.105;

  if (!sharedHubGeo) {
    sharedHubGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.26, 12);
    sharedHubGeo.rotateZ(Math.PI / 2);
  }
  const hubGeo = sharedHubGeo;
  const hub = new THREE.Mesh(hubGeo, ringMat);
  hub.name = 'car-wheel-hub';

  wheel.add(tire, spokes, ring, hub);
  return wheel;
}

/** Half-torus trim lip that frames a wheel-arch cutout on one flank. */
const archTrimCache = new Map<number, THREE.TorusGeometry>();
const wheelWellCache = new Map<string, THREE.CircleGeometry>();

export function createWheelArchTrim(
  material: THREE.Material,
  archRadius = 0.435,
): THREE.Mesh {
  let geo = archTrimCache.get(archRadius);
  if (!geo) {
    geo = new THREE.TorusGeometry(archRadius, 0.038, 8, 20, Math.PI);
    geo.rotateY(Math.PI / 2); // arc into the ZY plane, bulging up
    archTrimCache.set(archRadius, geo);
  }
  const trim = new THREE.Mesh(geo, material);
  trim.name = 'car-wheel-arch-trim';
  return trim;
}

/** Dark disc behind a wheel so the arch reads as a shadowed wheel well. */
export function createWheelWell(side: 1 | -1, archRadius = 0.44): THREE.Mesh {
  const key = `${side}|${archRadius}`;
  let geo = wheelWellCache.get(key);
  if (!geo) {
    geo = new THREE.CircleGeometry(archRadius, 20);
    geo.rotateY(side > 0 ? Math.PI / 2 : -Math.PI / 2);
    wheelWellCache.set(key, geo);
  }
  const well = new THREE.Mesh(
    geo,
    new THREE.MeshStandardMaterial({ color: 0x07090d, roughness: 0.95 }),
  );
  well.name = 'car-wheel-well';
  return well;
}

/**
 * The Mazda emblem as drawn geometry: a chrome oval ring around the winged-M
 * (two swept wings meeting at a low center point), on a dark backing disc so
 * it pops against grille or paint. Faces +Z; unit width ≈ 0.98, height ≈ 0.72.
 */
let sharedLogoGeos: {
  backing: THREE.CircleGeometry;
  ring: THREE.TorusGeometry;
  wings: THREE.ExtrudeGeometry | null;
} | null = null;

export function createMazdaLogo(): THREE.Group {
  const logo = new THREE.Group();
  logo.name = 'mazda-logo';
  logo.userData.mazdaLogo = true;

  const chrome = new THREE.MeshStandardMaterial({
    color: 0xe8eef5,
    roughness: 0.18,
    metalness: 0.92,
  });
  if (!sharedLogoGeos) {
    sharedLogoGeos = {
      backing: new THREE.CircleGeometry(0.335, 28),
      ring: new THREE.TorusGeometry(0.335, 0.042, 10, 36),
      wings: null,
    };
  }
  const backing = new THREE.Mesh(
    sharedLogoGeos.backing,
    new THREE.MeshStandardMaterial({ color: 0x0a0e14, roughness: 0.45, metalness: 0.4 }),
  );
  backing.name = 'mazda-logo-backing';
  backing.scale.set(1.42, 1, 1);
  backing.position.z = -0.012;

  const ring = new THREE.Mesh(sharedLogoGeos.ring, chrome);
  ring.name = 'mazda-logo-ring';
  ring.scale.set(1.42, 1, 0.6);

  // Winged M: swept wing tops with a center dip, undersides diving to the
  // low center point — the recognizable Mazda silhouette.
  const wing = new THREE.Shape();
  wing.moveTo(-0.45, 0.03);
  wing.bezierCurveTo(-0.34, 0.25, -0.17, 0.27, -0.055, 0.11);
  wing.bezierCurveTo(-0.02, 0.05, 0.02, 0.05, 0.055, 0.11);
  wing.bezierCurveTo(0.17, 0.27, 0.34, 0.25, 0.45, 0.03);
  wing.bezierCurveTo(0.34, -0.02, 0.23, -0.03, 0.14, -0.1);
  wing.bezierCurveTo(0.08, -0.16, 0.035, -0.21, 0, -0.27);
  wing.bezierCurveTo(-0.035, -0.21, -0.08, -0.16, -0.14, -0.1);
  wing.bezierCurveTo(-0.23, -0.03, -0.34, -0.02, -0.45, 0.03);
  if (!sharedLogoGeos.wings) {
    sharedLogoGeos.wings = new THREE.ExtrudeGeometry(wing, {
      depth: 0.035,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 1,
      curveSegments: 12,
    });
  }
  const wingGeo = sharedLogoGeos.wings;
  const wings = new THREE.Mesh(wingGeo, chrome);
  wings.name = 'mazda-logo-wings';
  wings.position.z = -0.01;

  logo.add(backing, ring, wings);
  return logo;
}
