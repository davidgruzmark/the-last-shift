import * as THREE from 'three';

export type PerfumeVariant =
  | 'acqua-di-gio'
  | 'jpg-le-male'
  | 'armani-code'
  | 'dior-sauvage'
  | 'jimmy-choo-man';

export interface PerfumeBottleRig {
  group: THREE.Group;
  sparkles: THREE.Object3D[];
}

/** The two emergency scents Kfir can pick from the control-room drawer. */
export type PerfumeSprayChoice = 'acqua-di-gio' | 'le-male-le-parfum';

export function perfumeVariantForChoice(choice: PerfumeSprayChoice): PerfumeVariant {
  return choice === 'acqua-di-gio' ? 'acqua-di-gio' : 'jpg-le-male';
}

interface BottleStyle {
  glassColor: number;
  emissiveColor: number;
  coreColor: number;
  accentHex: string;
  accentColor: number;
  capColor: number;
  sparkleColor: number;
  titleLine1: string;
  titleLine2: string;
  subtitle: string;
  silhouette: 'torso' | 'tall-rounded' | 'cylinder-ribbed' | 'smoked-flask' | 'frosted-flask';
}

const BOTTLE_STYLES: Record<PerfumeVariant, BottleStyle> = {
  'acqua-di-gio': {
    // Acqua di Giò PARFUM (not the pale EDT): black cap over glass that
    // fades from opaque black at the shoulder to frosted transparent at
    // the base — the gradient is painted by createGradientGlassTexture.
    glassColor: 0x2a2f33,
    emissiveColor: 0x0a0c0e,
    coreColor: 0x11151a,
    accentHex: '#d7dee2',
    accentColor: 0xc7d2d8,
    capColor: 0x0c0e11,
    sparkleColor: 0x9be8e0,
    titleLine1: 'ACQUA DI GIÒ',
    titleLine2: 'PARFUM',
    subtitle: 'GIORGIO ARMANI',
    silhouette: 'frosted-flask',
  },
  'jpg-le-male': {
    glassColor: 0x161922,
    emissiveColor: 0x0b0e16,
    coreColor: 0x090b10,
    accentHex: '#e6be53',
    accentColor: 0xc39a45,
    capColor: 0x1f2430,
    sparkleColor: 0xfbbf24,
    titleLine1: 'LE MALE',
    titleLine2: 'LE PARFUM',
    subtitle: 'JEAN PAUL GAULTIER',
    silhouette: 'torso',
  },
  'armani-code': {
    glassColor: 0x101319,
    emissiveColor: 0x0b101b,
    coreColor: 0x06080d,
    accentHex: '#e2e8f0',
    accentColor: 0xcbd5e1,
    capColor: 0x181c24,
    sparkleColor: 0x34d399,
    titleLine1: 'ARMANI',
    titleLine2: 'CODE',
    subtitle: 'GIORGIO ARMANI · PARFUM',
    silhouette: 'tall-rounded',
  },
  'dior-sauvage': {
    glassColor: 0x0c2448,
    emissiveColor: 0x0a1c3a,
    coreColor: 0x070d18,
    accentHex: '#93c5fd',
    accentColor: 0xdbeafe,
    capColor: 0x0f172a,
    sparkleColor: 0x60a5fa,
    titleLine1: 'DIOR',
    titleLine2: 'SAUVAGE',
    subtitle: 'EAU DE PARFUM',
    silhouette: 'cylinder-ribbed',
  },
  'jimmy-choo-man': {
    glassColor: 0x64748b,
    emissiveColor: 0x334155,
    coreColor: 0x1e293b,
    accentHex: '#e2e8f0',
    accentColor: 0xcbd5e1,
    capColor: 0x1e222b,
    sparkleColor: 0x38bdf8,
    titleLine1: 'JIMMY CHOO',
    titleLine2: 'MAN',
    subtitle: 'EAU DE TOILETTE',
    silhouette: 'smoked-flask',
  },
};

function createBottleLabelTexture(style: BottleStyle): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 160;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  ctx.fillStyle = '#090d16';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = style.accentHex;
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  ctx.fillStyle = style.accentHex;
  ctx.textAlign = 'center';
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(style.titleLine1, canvas.width / 2, 68);
  ctx.font = 'bold 30px sans-serif';
  ctx.fillText(style.titleLine2, canvas.width / 2, 108);

  ctx.fillStyle = '#cbd5e1';
  ctx.font = 'bold 12px sans-serif';
  ctx.fillText(style.subtitle, canvas.width / 2, 136);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/**
 * Vertical black-to-frosted gradient for the Acqua di Giò Parfum flacon:
 * opaque black glass at the shoulder dissolving into frosted, translucent
 * glass at the base. Painted with alpha so the lower bottle stays glassy.
 * Cylinder UVs put v=1 at the top, and canvas row 0 maps to v=1.
 */
function createGradientGlassTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, 'rgba(8,10,13,1)');
  grad.addColorStop(0.34, 'rgba(16,20,24,0.98)');
  grad.addColorStop(0.58, 'rgba(52,62,68,0.92)');
  grad.addColorStop(0.8, 'rgba(140,158,160,0.78)');
  grad.addColorStop(1, 'rgba(205,220,218,0.66)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  // Frosted speckle in the lower half so the fade reads as frosted glass.
  ctx.fillStyle = 'rgba(235,245,244,0.20)';
  for (let i = 0; i < 420; i++) {
    const y = canvas.height * (0.55 + Math.random() * 0.45);
    ctx.fillRect(Math.random() * canvas.width, y, 1.6, 1.6);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Brand text printed straight onto the glass (no label plate). */
function createPrintedTextTexture(style: BottleStyle): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 200;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = style.accentHex;
  ctx.textAlign = 'center';
  ctx.font = '600 34px Georgia, serif';
  ctx.fillText(style.titleLine1, canvas.width / 2, 74);
  ctx.font = '600 26px Georgia, serif';
  ctx.fillText(style.titleLine2, canvas.width / 2, 116);
  ctx.font = '500 17px Georgia, serif';
  ctx.globalAlpha = 0.85;
  ctx.fillText(style.subtitle, canvas.width / 2, 152);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Builds any of the 4 recognizable real-world stylized low-poly 3D perfume bottles:
 * - Jean Paul Gaultier Le Male Le Parfum (matte black ribbed sailor torso + gold collar)
 * - Armani Code Parfum (tall matte-black architectural flacon + silver accent cap)
 * - Dior Sauvage EDP (heavy midnight-blue/charcoal glass cylinder + ribbed black magnetic cap)
 * - Jimmy Choo Man EDT (smoked-grey rectangular glass flask + brushed silver trim)
 */
export function createPerfumeBottle(
  variant: PerfumeVariant,
  options?: { sparkles?: boolean },
): PerfumeBottleRig {
  const style = BOTTLE_STYLES[variant];
  const group = new THREE.Group();
  group.name = `PerfumeBottle_${variant}`;

  const isOpaqueTorso = style.silhouette === 'torso';
  const glassMat = new THREE.MeshStandardMaterial({
    color: style.glassColor,
    roughness: isOpaqueTorso ? 0.55 : 0.16,
    metalness: isOpaqueTorso ? 0.15 : 0.28,
    emissive: style.emissiveColor,
    emissiveIntensity: 0.25,
    transparent: !isOpaqueTorso,
    opacity: isOpaqueTorso ? 1.0 : style.silhouette === 'smoked-flask' ? 0.78 : 0.92,
    flatShading: true,
  });

  const darkCoreMat = new THREE.MeshStandardMaterial({
    color: style.coreColor,
    roughness: 0.32,
    metalness: 0.42,
    flatShading: true,
  });

  const trimMat = new THREE.MeshStandardMaterial({
    color: style.accentColor,
    roughness: 0.22,
    metalness: 0.88,
    emissive: style.accentColor,
    emissiveIntensity: 0.07,
    flatShading: true,
  });

  const capMat = new THREE.MeshStandardMaterial({
    color: style.capColor,
    roughness: 0.26,
    metalness: 0.55,
    flatShading: true,
  });

  if (style.silhouette === 'torso') {
    // JPG Le Male Le Parfum: matte-black sailor torso, broad chest tapering
    // to a narrow waist, gold collar/neck and fine gold marinière stripes.
    const baseFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.128, 0.045, 10), darkCoreMat);
    baseFoot.position.y = 0.022;
    const baseGoldRing = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.014, 10), trimMat);
    baseGoldRing.position.y = 0.052;
    const hips = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.118, 0.13, 10), glassMat);
    hips.scale.set(1.05, 1.0, 0.8);
    hips.position.y = 0.12;
    const waist = new THREE.Mesh(new THREE.CylinderGeometry(0.104, 0.1, 0.07, 10), glassMat);
    waist.scale.set(1.06, 1.0, 0.79);
    waist.position.y = 0.215;
    const chest = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.112, 0.17, 10), glassMat);
    chest.scale.set(1.12, 1.0, 0.76);
    chest.position.y = 0.325;
    // Shoulder caps so the silhouette reads as a torso, not a cone.
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.062, 8, 6), glassMat);
      shoulder.scale.set(1.15, 0.72, 0.85);
      shoulder.position.set(side * 0.135, 0.398, 0);
      group.add(shoulder);
    }

    // Fine gold marinière pinstripes across chest and waist.
    const stripeRows: Array<[number, number]> = [
      [0.17, 0.11], [0.225, 0.108], [0.285, 0.128], [0.345, 0.146],
    ];
    for (const [sy, r] of stripeRows) {
      const stripe = new THREE.Mesh(
        new THREE.CylinderGeometry(r, r * 0.985, 0.007, 10),
        new THREE.MeshStandardMaterial({ color: 0x9a7a34, roughness: 0.35, metalness: 0.8, flatShading: true }),
      );
      stripe.scale.set(1.1, 1.0, 0.78);
      stripe.position.y = sy;
      group.add(stripe);
    }

    const goldCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.092, 0.055, 10), trimMat);
    goldCollar.position.y = 0.432;
    const nozzleNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.044, 0.06, 10), trimMat);
    nozzleNeck.position.y = 0.485;
    const nozzleHead = new THREE.Mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.042, 10), capMat);
    nozzleHead.position.y = 0.532;
    const nozzleGoldBand = new THREE.Mesh(new THREE.CylinderGeometry(0.039, 0.039, 0.012, 10), trimMat);
    nozzleGoldBand.position.y = 0.516;

    group.add(baseFoot, baseGoldRing, hips, waist, chest, goldCollar, nozzleNeck, nozzleHead, nozzleGoldBand);
  } else if (style.silhouette === 'cylinder-ribbed') {
    // Dior Sauvage EDP: heavy dark-blue cylinder + metallic neck + vertically ribbed black cap
    const baseGlass = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.138, 0.065, 14), darkCoreMat);
    baseGlass.position.y = 0.032;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.29, 14), glassMat);
    body.position.y = 0.21;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.112, 0.112, 0.24, 12), darkCoreMat);
    core.position.y = 0.21;
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.142, 0.055, 14), glassMat);
    shoulder.position.y = 0.382;
    const silverNeck = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.062, 0.04, 12), trimMat);
    silverNeck.position.y = 0.425;
    const magneticCap = new THREE.Mesh(new THREE.CylinderGeometry(0.084, 0.084, 0.125, 12), capMat);
    magneticCap.position.y = 0.505;
    // Vertical cap ribs
    for (let r = 0; r < 8; r++) {
      const a = (r / 8) * Math.PI * 2;
      const rib = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.115, 0.014), darkCoreMat);
      rib.position.set(Math.cos(a) * 0.084, 0.505, Math.sin(a) * 0.084);
      group.add(rib);
    }
    group.add(baseGlass, body, core, shoulder, silverNeck, magneticCap);
  } else if (style.silhouette === 'smoked-flask') {
    // Jimmy Choo Man EDT: crisp rectangular smoked-grey glass flask + silver collar + textured black cap
    const baseTrim = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.045, 0.16), darkCoreMat);
    baseTrim.position.y = 0.022;
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.33, 0.15), glassMat);
    body.position.y = 0.21;
    const innerTint = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.25, 0.1), darkCoreMat);
    innerTint.position.y = 0.21;
    const silverBand = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.155), trimMat);
    silverBand.position.y = 0.38;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.052, 0.045, 8), trimMat);
    neck.position.y = 0.42;
    const rectCap = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.11, 0.115), capMat);
    rectCap.position.y = 0.495;
    group.add(baseTrim, body, innerTint, silverBand, neck, rectCap);
  } else if (style.silhouette === 'frosted-flask') {
    // Acqua di Giò Parfum: rounded-rectangle flacon, glass fading from
    // opaque black at the shoulder to frosted transparent at the base,
    // topped by the signature matte-black cylindrical cap.
    const gradientTex = createGradientGlassTexture();
    const gradientMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      ...(gradientTex ? { map: gradientTex } : {}),
      roughness: 0.32,
      metalness: 0.12,
      transparent: true,
      opacity: 1.0,
      flatShading: true,
    });
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.148, 0.155, 0.35, 14), gradientMat);
    body.scale.set(1.12, 1.0, 0.64);
    body.position.y = 0.195;
    // Thick frosted-glass base the gradient dissolves into.
    const baseGlass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.152, 0.158, 0.05, 14),
      new THREE.MeshStandardMaterial({
        color: 0xc9d8d5, roughness: 0.5, metalness: 0.05,
        transparent: true, opacity: 0.82, flatShading: true,
      }),
    );
    baseGlass.scale.set(1.12, 1.0, 0.64);
    baseGlass.position.y = 0.028;
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.146, 0.065, 14), gradientMat);
    shoulder.scale.set(1.12, 1.0, 0.64);
    shoulder.position.y = 0.4;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.052, 0.045, 12), trimMat);
    neck.position.y = 0.45;
    const capRing = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.016, 14), trimMat);
    capRing.position.y = 0.478;
    const blackCap = new THREE.Mesh(new THREE.CylinderGeometry(0.086, 0.09, 0.125, 14), capMat);
    blackCap.position.y = 0.545;
    const capTop = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.086, 0.018, 14), capMat);
    capTop.position.y = 0.615;
    group.add(body, baseGlass, shoulder, neck, capRing, blackCap, capTop);
  } else {
    // Armani Code Parfum: tall rounded-square matte-black architectural flacon + silver cap/band
    const baseTrim = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.045, 0.17), trimMat);
    baseTrim.position.y = 0.022;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.135, 0.13, 0.37, 8), glassMat);
    body.scale.set(1.0, 1.0, 0.68);
    body.position.y = 0.23;
    const core = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.1, 0.31, 8), darkCoreMat);
    core.scale.set(1.0, 1.0, 0.68);
    core.position.y = 0.23;
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.13, 0.05, 8), glassMat);
    shoulder.scale.set(1.0, 1.0, 0.68);
    shoulder.position.y = 0.435;
    const silverCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.03, 10), trimMat);
    silverCollar.position.y = 0.475;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.078, 0.074, 0.11, 10), capMat);
    cap.position.y = 0.545;
    group.add(baseTrim, body, core, shoulder, silverCollar, cap);
  }

  // Acqua di Giò Parfum and Le Male print their names straight onto the
  // glass; the other flacons keep the mounted brand plate.
  if (style.silhouette === 'frosted-flask' || style.silhouette === 'torso') {
    const printTex = createPrintedTextTexture(style);
    if (printTex) {
      const printMat = new THREE.MeshBasicMaterial({
        map: printTex, transparent: true, depthWrite: false,
      });
      const isAdg = style.silhouette === 'frosted-flask';
      const printW = isAdg ? 0.27 : 0.2;
      const printY = isAdg ? 0.27 : 0.13;
      const printZ = isAdg ? 0.098 : 0.094;
      for (const side of [1, -1]) {
        const print = new THREE.Mesh(new THREE.PlaneGeometry(printW, printW * 0.625), printMat);
        print.position.set(0, printY, side * printZ);
        if (side < 0) print.rotation.y = Math.PI;
        group.add(print);
      }
    }
  } else {
  // Brand plate texture mounted cleanly on front/back
  const labelTex = createBottleLabelTexture(style);
  const labelMat = new THREE.MeshStandardMaterial({
    color: labelTex ? 0xffffff : style.accentColor,
    ...(labelTex ? { map: labelTex } : {}),
    roughness: 0.35,
    metalness: 0.2,
  });
  const labelZ = style.silhouette === 'cylinder-ribbed' ? 0.148 : style.silhouette === 'smoked-flask' ? 0.078 : 0.095;
  const frontLabel = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.01), labelMat);
  frontLabel.position.set(0, 0.21, labelZ);
  const backLabel = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.13, 0.01), labelMat);
  backLabel.position.set(0, 0.21, -labelZ);
  group.add(frontLabel, backLabel);
  }

  // Floating sparkle motes mark world collectibles; a bottle sitting in a
  // drawer or gripped in Kfir's hand must read as a plain physical bottle.
  const sparkles: THREE.Object3D[] = [];
  const sparkleMat = new THREE.MeshBasicMaterial({
    color: style.sparkleColor,
    transparent: true,
    opacity: 0.85,
  });
  const sparkleGeo = new THREE.OctahedronGeometry(0.035, 0);
  const sparkleOffsets: Array<[number, number, number]> = [
    [0.24, 0.3, 0.12],
    [-0.24, 0.42, -0.1],
    [0.18, 0.55, -0.18],
    [-0.2, 0.18, 0.18],
  ];
  if (options?.sparkles !== false) {
    for (const [sx, sy, sz] of sparkleOffsets) {
      const mote = new THREE.Mesh(sparkleGeo, sparkleMat.clone());
      mote.position.set(sx, sy, sz);
      group.add(mote);
      sparkles.push(mote);
    }
  }

  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh && !sparkles.includes(obj)) {
      obj.castShadow = true;
    }
  });

  return { group, sparkles };
}

/** Builds the Mission 05 Jean Paul Gaultier Le Male Le Parfum flacon. */
export function createJpgLeMaleBottle(): PerfumeBottleRig {
  const rig = createPerfumeBottle('jpg-le-male');
  rig.group.name = 'JpgLeMaleBottle';
  return rig;
}
