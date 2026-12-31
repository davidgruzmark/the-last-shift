import * as THREE from 'three';
import { IKEA_COLORS } from '../../config/constants';
import type { MaterialPalette } from '../materials/Palette';

export interface NpcBuildScale {
  width?: number;
  depth?: number;
  height?: number;
}

export interface NpcVisualConfig {
  skinColor?: number;
  hairColor?: number;
  shirtColor?: number;
  pantsColor?: number;
  shoeColor?: number;
  shoeStyle?: 'default' | 'allstar';
  hoodie?: boolean;
  casual?: boolean;
  variant?: 'default' | 'female';
  hairStyle?: 'short' | 'ponytail' | 'highFade' | 'curly';
  beardColor?: number;
  beardAccentColor?: number;
  beardStyle?: 'full' | 'light';
  kippahColor?: number;
  jacketColor?: number;
  glasses?: 'round';
  glassesScale?: number;
  glassesColor?: number;
  glassesMetalness?: number;
  glassesRoughness?: number;
  mature?: boolean;
  securityUniform?: boolean;
  buildScale?: NpcBuildScale;
  badgeLabel?: string;
  badgeText?: string;
}

export interface NpcModelResult {
  root: THREE.Group;
  hips: THREE.Group;
  torso: THREE.Group;
  headGroup: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  /** Knee pivots (children of the leg pivots): rotate +x to bend the shin back. */
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  highlightRing: THREE.Mesh;
  heightScale: number;
  badge?: THREE.Mesh;
}

function mat(color: number, roughness = 0.82): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness: 0.04,
    flatShading: true,
  });
}

let cachedMetallicStudioEnvMap: THREE.CubeTexture | null | undefined;
function getMetallicStudioEnvMap(): THREE.CubeTexture | null {
  if (cachedMetallicStudioEnvMap !== undefined) return cachedMetallicStudioEnvMap;
  if (typeof document === 'undefined') {
    cachedMetallicStudioEnvMap = null;
    return null;
  }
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
  const bright = makeFace('#ffffff', '#cfd8e3');
  const top = makeFace('#ffffff', '#edf2f7');
  const bottom = makeFace('#cbd5e1', '#94a3b8');
  const cube = new THREE.CubeTexture([bright, bright, top, bottom, bright, bright]);
  cube.colorSpace = THREE.SRGBColorSpace;
  cube.needsUpdate = true;
  cachedMetallicStudioEnvMap = cube;
  return cube;
}

const ponytailTextureCache = new Map<number, THREE.CanvasTexture | null>();
function getPonytailHairTexture(baseHex: number): THREE.CanvasTexture | null {
  if (ponytailTextureCache.has(baseHex)) return ponytailTextureCache.get(baseHex) ?? null;
  if (typeof document === 'undefined') {
    ponytailTextureCache.set(baseHex, null);
    return null;
  }

  const canvas = document.createElement('canvas');
  canvas.width = 64;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    ponytailTextureCache.set(baseHex, null);
    return null;
  }

  const base = new THREE.Color(baseHex);
  const dark = base.clone().multiplyScalar(0.58);
  const mid = base.clone().multiplyScalar(1.12);
  const sheen = base.clone().lerp(new THREE.Color(0x8a6d5a), 0.34);

  const vertGrad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  vertGrad.addColorStop(0.0, `#${dark.getHexString()}`);
  vertGrad.addColorStop(0.22, `#${base.getHexString()}`);
  vertGrad.addColorStop(0.58, `#${mid.getHexString()}`);
  vertGrad.addColorStop(1.0, `#${dark.getHexString()}`);
  ctx.fillStyle = vertGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Subtle layered vertical hair strands for depth
  for (let i = 0; i < 28; i++) {
    const x = (i / 28) * canvas.width + ((i * 17) % 5) * 0.35;
    const width = i % 3 === 0 ? 2.2 : 1.2;
    const isLight = i % 4 === 0;
    ctx.fillStyle = isLight
      ? `rgba(${Math.round(sheen.r * 255)}, ${Math.round(sheen.g * 255)}, ${Math.round(sheen.b * 255)}, 0.42)`
      : 'rgba(8, 5, 5, 0.34)';
    ctx.fillRect(x, 0, width, canvas.height);
  }

  // Soft curved specular sheen band along the upper-middle curve of the ponytail
  const sheenGrad = ctx.createLinearGradient(0, 26, 0, 56);
  sheenGrad.addColorStop(0.0, 'rgba(255, 240, 228, 0)');
  sheenGrad.addColorStop(0.5, 'rgba(255, 240, 228, 0.22)');
  sheenGrad.addColorStop(1.0, 'rgba(255, 240, 228, 0)');
  ctx.fillStyle = sheenGrad;
  ctx.fillRect(0, 26, canvas.width, 30);

  // Gentle side vignette so strands wrap smoothly around box faces
  const sideGrad = ctx.createLinearGradient(0, 0, canvas.width, 0);
  sideGrad.addColorStop(0.0, 'rgba(0, 0, 0, 0.26)');
  sideGrad.addColorStop(0.18, 'rgba(0, 0, 0, 0)');
  sideGrad.addColorStop(0.82, 'rgba(0, 0, 0, 0)');
  sideGrad.addColorStop(1.0, 'rgba(0, 0, 0, 0.26)');
  ctx.fillStyle = sideGrad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  ponytailTextureCache.set(baseHex, tex);
  return tex;
}

/**
 * Articulated Stylized Low-Poly IKEA employee NPC matching Kfir's art direction,
 * supporting walking, idle, sitting, and distinct default/female silhouettes.
 */
export function createNpcModel(
  palette: MaterialPalette,
  config: NpcVisualConfig = {},
): NpcModelResult {
  const root = new THREE.Group();
  const isFemale = config.variant === 'female';
  const hairStyle = config.hairStyle ?? (isFemale ? 'ponytail' : 'short');
  const wScale = config.buildScale?.width ?? 1;
  const dScale = config.buildScale?.depth ?? 1;
  const hScale = config.buildScale?.height ?? 1;

  const skinMat = mat(config.skinColor ?? 0xe8be9e, 0.78);
  const hairMat = mat(config.hairColor ?? 0x3b281c, 0.88);
  const isSecurityUniform = config.securityUniform === true;
  const shirtMat = mat(
    config.shirtColor ?? (isSecurityUniform ? IKEA_COLORS.securityShirt : IKEA_COLORS.yellow),
    isSecurityUniform ? 0.82 : 0.76,
  );
  const pantsMat = mat(
    config.pantsColor ?? (isSecurityUniform ? IKEA_COLORS.securityPants : 0x1f2b3a),
    isSecurityUniform ? 0.86 : 0.85,
  );
  const isCasual = config.casual === true;
  const shoeStyle = config.shoeStyle ?? 'default';
  const shoesMat = new THREE.MeshStandardMaterial({
    color: config.shoeColor ?? (isSecurityUniform ? IKEA_COLORS.boots : 0x1d1e22),
    roughness: isSecurityUniform ? 0.72 : 0.75,
    metalness: isSecurityUniform ? 0.1 : 0.04,
    flatShading: true,
  });
  const soleWhiteMat = shoeStyle === 'allstar' ? mat(0xf1f5f9, 0.62) : null;
  const soleStripeMat = shoeStyle === 'allstar' ? mat(0x111318, 0.7) : null;
  const collarMat = isSecurityUniform ? mat(IKEA_COLORS.poloCollar, 0.8) : null;
  const eyeMat = mat(0x141418, 0.3);

  const badgeLabel = config.badgeLabel ?? config.badgeText ?? 'KFIR';
  const badgeMat = palette.getBadgeMaterial
    ? palette.getBadgeMaterial(badgeLabel)
    : (badgeLabel === 'GIANT' && palette.giantBadge ? palette.giantBadge : palette.kfirBadge);
  let badgeMesh: THREE.Mesh | undefined;

  const hips = new THREE.Group();
  hips.position.y = 0.78 * hScale;
  root.add(hips);

  const torso = new THREE.Group();
  torso.position.y = 0.08 * hScale;
  hips.add(torso);

  const headGroup = new THREE.Group();
  headGroup.position.set(0, 0.56 * hScale, 0);
  torso.add(headGroup);

  const buildLeg = (
    x: number,
    legW: number,
    shoeW: number,
    legH: number,
  ): { legPivot: THREE.Group; knee: THREE.Group } => {
    const legPivot = new THREE.Group();
    legPivot.position.set(x * wScale, -0.05 * hScale, 0);
    const scaledLegH = legH * hScale;
    // Thigh + knee pivot + shin: same silhouette as the old single-box
    // leg when straight, but seated poses can bend the knee so the shin
    // drops to the floor instead of sticking straight out of the chair.
    const kneeY = -0.34 * hScale;
    const thighTop = 0.02 * hScale;
    const thigh = new THREE.Mesh(
      new THREE.BoxGeometry(legW * wScale, thighTop - kneeY, (legW + 0.015) * dScale),
      pantsMat,
    );
    thigh.position.y = (thighTop + kneeY) / 2;
    const knee = new THREE.Group();
    knee.position.y = kneeY;
    const shinBottom = -scaledLegH + 0.02 * hScale;
    const shin = new THREE.Mesh(
      new THREE.BoxGeometry(legW * 0.92 * wScale, kneeY - shinBottom, (legW + 0.005) * dScale),
      pantsMat,
    );
    shin.position.y = (shinBottom - kneeY) / 2;
    const shoeBaseW = shoeW * wScale;
    const shoeBaseD = 0.21 * dScale;
    const shoeY = -0.68 * hScale - kneeY;
    const shoe = new THREE.Mesh(
      new THREE.BoxGeometry(shoeBaseW, 0.095, shoeBaseD),
      shoesMat,
    );
    shoe.name = 'NpcShoe';
    shoe.position.set(0, shoeY, 0.028 * dScale);
    knee.add(shin, shoe);

    if (shoeStyle === 'allstar' && soleWhiteMat && soleStripeMat) {
      const sole = new THREE.Mesh(
        new THREE.BoxGeometry(shoeBaseW * 1.03, 0.028, shoeBaseD * 1.03),
        soleWhiteMat,
      );
      sole.name = 'NpcShoeSole';
      sole.position.set(0, shoeY - 0.036, 0.028 * dScale);

      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(shoeBaseW * 1.04, 0.008, shoeBaseD * 1.035),
        soleStripeMat,
      );
      stripe.name = 'NpcShoeStripe';
      stripe.position.set(0, shoeY - 0.024, 0.028 * dScale);

      const toeCap = new THREE.Mesh(
        new THREE.BoxGeometry(shoeBaseW * 1.02, 0.044, shoeBaseD * 0.28),
        soleWhiteMat,
      );
      toeCap.name = 'NpcShoeToeCap';
      toeCap.position.set(0, shoeY - 0.012, 0.028 * dScale + shoeBaseD * 0.38);

      const laces = new THREE.Mesh(
        new THREE.BoxGeometry(shoeBaseW * 0.56, 0.014, shoeBaseD * 0.32),
        soleWhiteMat,
      );
      laces.name = 'NpcShoeLaces';
      laces.position.set(0, shoeY + 0.044, 0.028 * dScale + shoeBaseD * 0.14);

      knee.add(sole, stripe, toeCap, laces);
    }

    legPivot.add(thigh, knee);
    hips.add(legPivot);
    return { legPivot, knee };
  };

  const buildArm = (x: number, sleeveW: number, armW: number): THREE.Group => {
    const armPivot = new THREE.Group();
    armPivot.name = x >= 0 ? 'NpcLeftArm' : 'NpcRightArm';
    armPivot.position.set(x * wScale, 0.44 * hScale, 0);
    const scaledSleeveW = sleeveW * wScale;
    const scaledArmW = armW * Math.sqrt(wScale);
    const hasLongSleeves = config.jacketColor !== undefined || config.hoodie === true;
    const sleeveMat = config.jacketColor !== undefined ? mat(config.jacketColor, 0.78) : shirtMat;
    const sleeve = new THREE.Mesh(
      new THREE.BoxGeometry(scaledSleeveW, 0.19 * hScale, (sleeveW + 0.01) * dScale),
      sleeveMat,
    );
    sleeve.position.y = -0.08 * hScale;
    const lowerArmMat = hasLongSleeves ? sleeveMat : skinMat;
    const arm = new THREE.Mesh(
      new THREE.BoxGeometry(scaledArmW, (hasLongSleeves ? 0.24 : 0.31) * hScale, scaledArmW),
      lowerArmMat,
    );
    arm.position.y = (hasLongSleeves ? -0.275 : -0.31) * hScale;
    armPivot.add(sleeve, arm);
    if (hasLongSleeves) {
      const hand = new THREE.Mesh(
        new THREE.BoxGeometry(scaledArmW * 0.94, 0.08 * hScale, scaledArmW * 0.94),
        skinMat,
      );
      hand.name = 'NpcHand';
      hand.position.y = -0.43 * hScale;
      armPivot.add(hand);
    }
    if (isSecurityUniform && collarMat) {
      const sleeveCuff = new THREE.Mesh(
        new THREE.BoxGeometry((sleeveW + 0.006) * wScale, 0.025 * hScale, (sleeveW + 0.016) * dScale),
        collarMat,
      );
      sleeveCuff.position.y = -0.18 * hScale;
      armPivot.add(sleeveCuff);
    }
    torso.add(armPivot);
    return armPivot;
  };

  const buildGlasses = (headScaleVal: number, targetHeadGroup: THREE.Group): THREE.Group => {
    const gScale = config.glassesScale ?? 1.0;
    const metalness = config.glassesMetalness ?? 0.72;
    const envMap = metalness > 0.5 ? getMetallicStudioEnvMap() : null;
    const wireMat = new THREE.MeshStandardMaterial({
      color: config.glassesColor ?? 0x262930,
      roughness: config.glassesRoughness ?? 0.32,
      metalness,
      ...(envMap ? { envMap, envMapIntensity: 0.5 } : {}),
      flatShading: true,
    });
    const glasses = new THREE.Group();
    glasses.name = 'NpcGlasses';
    const rimRadius = 0.042 * headScaleVal * gScale;
    const rimTube = 0.0055 * headScaleVal;
    const rimGeo = new THREE.TorusGeometry(rimRadius, rimTube, 8, 20);
    const leftRim = new THREE.Mesh(rimGeo, wireMat);
    leftRim.position.set(0.065 * headScaleVal, 0.19 * headScaleVal, 0.168 * headScaleVal);
    const rightRim = new THREE.Mesh(rimGeo, wireMat);
    rightRim.position.set(-0.065 * headScaleVal, 0.19 * headScaleVal, 0.168 * headScaleVal);
    const bridge = new THREE.Mesh(
      new THREE.BoxGeometry(0.046 * headScaleVal, 0.009 * headScaleVal, 0.009 * headScaleVal),
      wireMat,
    );
    bridge.position.set(0, 0.195 * headScaleVal, 0.168 * headScaleVal);
    const endPieceGeo = new THREE.BoxGeometry(
      0.066 * headScaleVal,
      0.009 * headScaleVal,
      0.009 * headScaleVal,
    );
    const leftEnd = new THREE.Mesh(endPieceGeo, wireMat);
    leftEnd.position.set(0.137 * headScaleVal, 0.195 * headScaleVal, 0.168 * headScaleVal);
    const rightEnd = new THREE.Mesh(endPieceGeo, wireMat);
    rightEnd.position.set(-0.137 * headScaleVal, 0.195 * headScaleVal, 0.168 * headScaleVal);
    const templeGeo = new THREE.BoxGeometry(
      0.009 * headScaleVal,
      0.009 * headScaleVal,
      0.192 * headScaleVal,
    );
    const leftTemple = new THREE.Mesh(templeGeo, wireMat);
    leftTemple.position.set(0.168 * headScaleVal, 0.195 * headScaleVal, 0.074 * headScaleVal);
    const rightTemple = new THREE.Mesh(templeGeo, wireMat);
    rightTemple.position.set(-0.168 * headScaleVal, 0.195 * headScaleVal, 0.074 * headScaleVal);
    glasses.add(leftRim, rightRim, bridge, leftEnd, rightEnd, leftTemple, rightTemple);
    targetHeadGroup.add(glasses);
    return glasses;
  };

  if (config.mature) {
    torso.rotation.x = 0.06;
  }

  let leftLeg: THREE.Group;
  let rightLeg: THREE.Group;
  let leftKnee: THREE.Group;
  let rightKnee: THREE.Group;
  let leftArm: THREE.Group;
  let rightArm: THREE.Group;

  if (isFemale) {
    ({ legPivot: leftLeg, knee: leftKnee } = buildLeg(0.095, 0.13, 0.14, 0.65));
    ({ legPivot: rightLeg, knee: rightKnee } = buildLeg(-0.095, 0.13, 0.14, 0.65));

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.16, 0.21), pantsMat);
    hips.add(pelvis);

    const chest = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.5, 0.21), shirtMat);
    chest.name = 'FemaleTorso';
    chest.position.y = 0.25;
    torso.add(chest);
    if (config.hoodie === true) {
      const hoodieShadeMat = mat(
        new THREE.Color(config.shirtColor ?? 0x181a1f).offsetHSL(0, 0, 0.05).getHex(),
        0.86,
      );
      const stringMat = mat(0xd1d5db, 0.65);

      const hoodCollar = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.065, 0.22), hoodieShadeMat);
      hoodCollar.name = 'FemaleHoodieCollar';
      hoodCollar.position.set(0, 0.495, -0.005);

      const hoodBack = new THREE.Mesh(new THREE.BoxGeometry(0.285, 0.14, 0.12), hoodieShadeMat);
      hoodBack.name = 'FemaleHoodieHood';
      hoodBack.position.set(0, 0.455, -0.145);
      hoodBack.rotation.x = 0.26;

      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.14, 0.032), hoodieShadeMat);
      pocket.name = 'FemaleHoodiePocket';
      pocket.position.set(0, 0.135, 0.102);

      const stringGeo = new THREE.BoxGeometry(0.012, 0.115, 0.012);
      const stringL = new THREE.Mesh(stringGeo, stringMat);
      stringL.name = 'FemaleHoodieStringL';
      stringL.position.set(0.042, 0.415, 0.11);
      const stringR = new THREE.Mesh(stringGeo, stringMat);
      stringR.name = 'FemaleHoodieStringR';
      stringR.position.set(-0.042, 0.415, 0.11);

      torso.add(hoodCollar, hoodBack, pocket, stringL, stringR);
    } else if (!isCasual) {
      const collar = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.065, 0.18), palette.ikeaBlue);
      collar.name = 'NpcCollar';
      collar.position.set(0, 0.505, 0.01);
      const badge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.055, 0.02), badgeMat);
      badge.name = 'NpcBadge';
      badge.userData = {
        ...badge.userData,
        badgeLabel,
        badgeText: badgeLabel,
      };
      badge.position.set(0.1, 0.34, 0.112);
      torso.add(collar, badge);
      badgeMesh = badge;
    }

    leftArm = buildArm(0.255, 0.105, 0.085);
    rightArm = buildArm(-0.255, 0.105, 0.085);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.32, 0.28), skinMat);
    head.name = 'NpcHead';
    head.position.y = 0.15;
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.04, 0.02), eyeMat);
    eyeL.name = 'NpcEye';
    eyeL.position.set(0.06, 0.17, 0.142);
    const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.04, 0.02), eyeMat);
    eyeR.name = 'NpcEye';
    eyeR.position.set(-0.06, 0.17, 0.142);
    const browL = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.016, 0.018), hairMat);
    browL.name = 'NpcBrow';
    browL.position.set(0.06, 0.215, 0.143);
    const browR = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.016, 0.018), hairMat);
    browR.name = 'NpcBrow';
    browR.position.set(-0.06, 0.215, 0.143);
    const lipAccent = new THREE.Mesh(
      new THREE.BoxGeometry(0.075, 0.022, 0.018),
      mat(0xb8666a, 0.65),
    );
    lipAccent.name = 'NpcMouth';
    lipAccent.position.set(0, 0.075, 0.142);

    // Hair covers the crown and sits proud of the head faces so the hairline cannot z-fight.
    const hairCrown = new THREE.Mesh(new THREE.BoxGeometry(0.316, 0.1, 0.3), hairMat);
    hairCrown.name = 'NpcHair';
    hairCrown.position.set(0, 0.328, 0.004);
    const hairBack = new THREE.Mesh(new THREE.BoxGeometry(0.304, 0.26, 0.05), hairMat);
    hairBack.name = 'NpcHairBack';
    hairBack.position.set(0, 0.16, -0.178);
    headGroup.add(head, eyeL, eyeR, browL, browR, lipAccent, hairCrown, hairBack);

    [-0.166, 0.166].forEach((x) => {
      const sideLock = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.2, 0.1), hairMat);
      sideLock.name = 'NpcHairSide';
      sideLock.position.set(x, 0.17, -0.05);
      headGroup.add(sideLock);
    });

    if (hairStyle === 'curly') {
      const curls: Array<[number, number, number, number, number, number]> = [
        [0.0, 0.4, -0.02, 0.2, 0.1, 0.18],
        [0.12, 0.34, -0.04, 0.1, 0.12, 0.14],
        [-0.12, 0.34, -0.04, 0.1, 0.12, 0.14],
        [0.08, 0.3, -0.14, 0.1, 0.12, 0.1],
        [-0.08, 0.3, -0.14, 0.1, 0.12, 0.1],
        [0.0, 0.28, -0.18, 0.16, 0.14, 0.08],
      ];
      for (const [x, y, z, w, h, d] of curls) {
        const curl = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), hairMat);
        curl.name = 'FemaleCurlyHair';
        curl.position.set(x, y, z);
        headGroup.add(curl);
      }
    } else if (hairStyle === 'ponytail') {
      const hairTieMat = isCasual ? mat(0x2a2428, 0.72) : palette.ikeaBlue;
      const hairTie = new THREE.Mesh(
        new THREE.BoxGeometry(0.112, 0.055, 0.052),
        hairTieMat,
      );
      hairTie.name = 'FemaleHairTie';
      hairTie.position.set(0, 0.225, -0.215);

      const ponytailTex = getPonytailHairTexture(config.hairColor ?? 0x3b281c);
      const ponytailMat = ponytailTex
        ? new THREE.MeshStandardMaterial({
          map: ponytailTex,
          color: 0xffffff,
          roughness: 0.76,
          metalness: 0.04,
          flatShading: false,
        })
        : hairMat;

      const ponytail = new THREE.Mesh(new THREE.BoxGeometry(0.118, 0.32, 0.098), ponytailMat);
      ponytail.name = 'FemalePonytail';
      ponytail.position.set(0, 0.075, -0.255);
      ponytail.rotation.x = 0.24;

      const ponytailRidge = new THREE.Mesh(
        new THREE.BoxGeometry(0.082, 0.24, 0.028),
        ponytailMat,
      );
      ponytailRidge.name = 'FemalePonytailStrand';
      ponytailRidge.position.set(0, 0.08, -0.305);
      ponytailRidge.rotation.x = 0.24;

      const ponytailTip = new THREE.Mesh(new THREE.BoxGeometry(0.086, 0.125, 0.076), ponytailMat);
      ponytailTip.name = 'FemalePonytailTip';
      ponytailTip.position.set(0, -0.11, -0.305);
      ponytailTip.rotation.x = 0.14;

      headGroup.add(hairTie, ponytail, ponytailRidge, ponytailTip);
    }

    if (config.glasses === 'round') {
      buildGlasses(0.95, headGroup);
    }
  } else {
    ({ legPivot: leftLeg, knee: leftKnee } = buildLeg(0.11, 0.15, 0.16, 0.65));
    ({ legPivot: rightLeg, knee: rightKnee } = buildLeg(-0.11, 0.15, 0.16, 0.65));

    const pelvis = new THREE.Mesh(
      new THREE.BoxGeometry(0.4 * wScale, 0.16 * hScale, 0.22 * dScale),
      pantsMat,
    );
    hips.add(pelvis);

    const chest = new THREE.Mesh(
      new THREE.BoxGeometry(0.45 * wScale, 0.52 * hScale, 0.24 * dScale),
      shirtMat,
    );
    chest.position.y = 0.26 * hScale;
    torso.add(chest);
    if (config.jacketColor !== undefined) {
      const jacketMat = mat(config.jacketColor, 0.78);
      const backPanel = new THREE.Mesh(
        new THREE.BoxGeometry(0.47 * wScale, 0.53 * hScale, 0.06 * dScale),
        jacketMat,
      );
      backPanel.name = 'NpcJacketBack';
      backPanel.position.set(0, 0.26 * hScale, -0.105 * dScale);
      const panelW = 0.155 * wScale;
      const leftPanel = new THREE.Mesh(
        new THREE.BoxGeometry(panelW, 0.525 * hScale, 0.252 * dScale),
        jacketMat,
      );
      leftPanel.name = 'NpcJacketLeft';
      leftPanel.position.set(0.165 * wScale, 0.26 * hScale, 0.005 * dScale);
      const rightPanel = leftPanel.clone();
      rightPanel.name = 'NpcJacketRight';
      rightPanel.position.x = -0.165 * wScale;
      torso.add(backPanel, leftPanel, rightPanel);
    }
    if (isSecurityUniform && collarMat) {
      // Kfir-matched black security polo collar, V-neck placket, buttons, chest badge, belt & right-hip holster
      const buttonMat = new THREE.MeshStandardMaterial({
        color: 0x555d68,
        roughness: 0.5,
        metalness: 0.25,
        flatShading: true,
      });
      const holsterMat = new THREE.MeshStandardMaterial({
        color: 0x1a1c20,
        roughness: 0.7,
        metalness: 0.12,
        flatShading: true,
      });
      const gunmetalMat = new THREE.MeshStandardMaterial({
        color: 0x363d47,
        roughness: 0.38,
        metalness: 0.65,
        flatShading: true,
      });
      const pistolGripMat = new THREE.MeshStandardMaterial({
        color: 0x16181c,
        roughness: 0.85,
        metalness: 0.08,
        flatShading: true,
      });

      const collarGroup = new THREE.Group();
      collarGroup.name = 'NpcSecurityCollar';
      const backCollar = new THREE.Mesh(
        new THREE.BoxGeometry(0.26 * wScale, 0.062 * hScale, 0.075 * dScale),
        collarMat,
      );
      backCollar.position.set(0, 0.525 * hScale, -0.05 * dScale);
      const leftCollarFlap = new THREE.Mesh(
        new THREE.BoxGeometry(0.105 * wScale, 0.062 * hScale, 0.14 * dScale),
        collarMat,
      );
      leftCollarFlap.position.set(0.08 * wScale, 0.515 * hScale, 0.05 * dScale);
      leftCollarFlap.rotation.set(0, -0.12, -0.18);
      const rightCollarFlap = new THREE.Mesh(
        new THREE.BoxGeometry(0.105 * wScale, 0.062 * hScale, 0.14 * dScale),
        collarMat,
      );
      rightCollarFlap.position.set(-0.08 * wScale, 0.515 * hScale, 0.05 * dScale);
      rightCollarFlap.rotation.set(0, 0.12, 0.18);

      const neckV = new THREE.Mesh(
        new THREE.BoxGeometry(0.075 * wScale, 0.07 * hScale, 0.018 * dScale),
        skinMat,
      );
      neckV.position.set(0, 0.488 * hScale, 0.118 * dScale);
      const placket = new THREE.Mesh(
        new THREE.BoxGeometry(0.052 * wScale, 0.155 * hScale, 0.014 * dScale),
        collarMat,
      );
      placket.position.set(0, 0.405 * hScale, 0.122 * dScale);
      const btnGeo = new THREE.BoxGeometry(0.017, 0.017, 0.012);
      const topButton = new THREE.Mesh(btnGeo, buttonMat);
      topButton.position.set(0, 0.44 * hScale, 0.129 * dScale);
      const bottomButton = new THREE.Mesh(btnGeo, buttonMat);
      bottomButton.position.set(0, 0.375 * hScale, 0.129 * dScale);
      collarGroup.add(
        backCollar,
        leftCollarFlap,
        rightCollarFlap,
        neckV,
        placket,
        topButton,
        bottomButton,
      );

      const badge = new THREE.Mesh(
        new THREE.BoxGeometry(0.125, 0.068, 0.02),
        badgeMat,
      );
      badge.name = 'NpcSecurityBadge';
      badge.userData = {
        ...badge.userData,
        badgeLabel,
        badgeText: badgeLabel,
      };
      badge.position.set(0.125 * wScale, 0.345 * hScale, 0.128 * dScale);
      badgeMesh = badge;

      const belt = new THREE.Mesh(
        new THREE.BoxGeometry(0.46 * wScale, 0.068 * hScale, 0.252 * dScale),
        shoesMat,
      );
      belt.name = 'NpcSecurityBelt';
      belt.position.set(0, 0.03 * hScale, 0);

      const buckle = new THREE.Mesh(
        new THREE.BoxGeometry(0.078 * wScale, 0.058 * hScale, 0.028 * dScale),
        palette.metalGrey,
      );
      buckle.name = 'NpcSecurityBuckle';
      buckle.position.set(0, 0.03 * hScale, 0.128 * dScale);

      const holsterGroup = new THREE.Group();
      holsterGroup.name = 'NpcSecurityHolster';
      holsterGroup.position.set(-0.236 * wScale, 0.0, 0.01 * dScale);
      const beltLoop = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.072, 0.072), holsterMat);
      beltLoop.position.set(0.012, 0.028, 0);
      const holsterBody = new THREE.Mesh(new THREE.BoxGeometry(0.054, 0.145, 0.084), holsterMat);
      holsterBody.position.set(-0.012, -0.04, 0.005);
      holsterBody.rotation.x = 0.08;
      const retentionStrap = new THREE.Mesh(
        new THREE.BoxGeometry(0.062, 0.022, 0.088),
        palette.metalDark,
      );
      retentionStrap.position.set(-0.012, 0.02, 0.005);
      const pistolSlide = new THREE.Mesh(new THREE.BoxGeometry(0.034, 0.105, 0.054), gunmetalMat);
      pistolSlide.position.set(-0.012, -0.005, 0.015);
      pistolSlide.rotation.x = 0.12;
      const pistolGrip = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.082, 0.044), pistolGripMat);
      pistolGrip.position.set(-0.012, 0.062, -0.026);
      pistolGrip.rotation.x = -0.35;
      holsterGroup.add(beltLoop, holsterBody, retentionStrap, pistolSlide, pistolGrip);

      torso.add(collarGroup, badge, belt, buckle, holsterGroup);
    } else if (!isCasual) {
      const collar = new THREE.Mesh(
        new THREE.BoxGeometry(0.26 * wScale, 0.07 * hScale, 0.2 * dScale),
        palette.ikeaBlue,
      );
      collar.name = 'NpcCollar';
      collar.position.set(0, 0.52 * hScale, 0.01 * dScale);
      const badge = new THREE.Mesh(
        new THREE.BoxGeometry(0.11 * wScale, 0.06 * hScale, 0.02),
        badgeMat,
      );
      badge.name = 'NpcBadge';
      badge.userData = {
        ...badge.userData,
        badgeLabel,
        badgeText: badgeLabel,
      };
      badge.position.set(0.12 * wScale, 0.36 * hScale, 0.125 * dScale);
      torso.add(collar, badge);
      badgeMesh = badge;
    }

    leftArm = buildArm(0.31, 0.13, 0.1);
    rightArm = buildArm(-0.31, 0.13, 0.1);

    const headScale = hScale < 0.95 ? 0.95 : 1;
    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.32 * headScale, 0.34 * headScale, 0.3 * headScale),
      skinMat,
    );
    head.name = 'NpcHead';
    head.position.y = 0.17 * headScale;
    const eyeL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.02), eyeMat);
    eyeL.name = 'NpcEye';
    eyeL.position.set(0.065 * headScale, 0.19 * headScale, 0.152 * headScale);
    const eyeR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.02), eyeMat);
    eyeR.name = 'NpcEye';
    eyeR.position.set(-0.065 * headScale, 0.19 * headScale, 0.152 * headScale);
    // Mouth line below the mustache line (0.108-0.118) so the lower face
    // reads as a face; without it a dark bar at eye level (e.g. a thief's
    // shades) reads as a mustache floating on the forehead.
    const mouth = new THREE.Mesh(
      new THREE.BoxGeometry(0.07 * headScale, 0.016 * headScale, 0.018 * headScale),
      mat(0x8a5a52, 0.7),
    );
    mouth.name = 'NpcMouth';
    mouth.position.set(0, 0.082 * headScale, 0.152 * headScale);
    const browL = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.017, 0.018), hairMat);
    browL.name = 'NpcBrow';
    browL.position.set(0.065 * headScale, 0.235 * headScale, 0.153 * headScale);
    const browR = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.017, 0.018), hairMat);
    browR.name = 'NpcBrow';
    browR.position.set(-0.065 * headScale, 0.235 * headScale, 0.153 * headScale);
    headGroup.add(head, eyeL, eyeR, browL, browR, mouth);

    if (hairStyle === 'highFade') {
      // Cohesive low-poly high-fade haircut: sculpted dark crown + smooth two-step fade wrapping
      // around the sides and back of the skull (overlapping cleanly with zero floating strips).
      const topCrop = new THREE.Mesh(
        new THREE.BoxGeometry(0.332 * headScale, 0.068 * headScale, 0.312 * headScale),
        hairMat,
      );
      topCrop.name = 'NpcHighFadeTop';
      topCrop.position.set(0, 0.342 * headScale, 0.002 * headScale);

      const topCrest = new THREE.Mesh(
        new THREE.BoxGeometry(0.28 * headScale, 0.026 * headScale, 0.25 * headScale),
        hairMat,
      );
      topCrest.name = 'NpcHighFadeCrest';
      topCrest.position.set(0, 0.382 * headScale, 0.012 * headScale);

      const skinHex = config.skinColor ?? 0xe8be9e;
      const hairHex = config.hairColor ?? 0x1a191d;
      const upperFadeMat = mat(
        new THREE.Color(skinHex).lerp(new THREE.Color(hairHex), 0.72).getHex(),
        0.9,
      );
      const lowerFadeMat = mat(
        new THREE.Color(skinHex).lerp(new THREE.Color(hairHex), 0.4).getHex(),
        0.92,
      );

      // Upper fade band hugging back and sides directly under the top crop
      const fadeBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.326 * headScale, 0.08 * headScale, 0.044 * headScale),
        upperFadeMat,
      );
      fadeBack.name = 'NpcHighFadeSides';
      fadeBack.position.set(0, 0.282 * headScale, -0.146 * headScale);

      const fadeLeft = new THREE.Mesh(
        new THREE.BoxGeometry(0.024 * headScale, 0.072 * headScale, 0.23 * headScale),
        upperFadeMat,
      );
      fadeLeft.name = 'NpcHighFadeSide';
      fadeLeft.position.set(0.158 * headScale, 0.284 * headScale, -0.045 * headScale);
      const fadeRight = fadeLeft.clone();
      fadeRight.name = 'NpcHighFadeSide';
      fadeRight.position.x = -0.158 * headScale;

      // Lower tapered fade covering the lower back of the head and temples
      const lowerBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.32 * headScale, 0.095 * headScale, 0.036 * headScale),
        lowerFadeMat,
      );
      lowerBack.name = 'NpcHighFadeLowerBack';
      lowerBack.position.set(0, 0.205 * headScale, -0.144 * headScale);

      const lowerSideL = new THREE.Mesh(
        new THREE.BoxGeometry(0.02 * headScale, 0.085 * headScale, 0.165 * headScale),
        lowerFadeMat,
      );
      lowerSideL.name = 'NpcHighFadeLowerSide';
      lowerSideL.position.set(0.156 * headScale, 0.215 * headScale, -0.072 * headScale);
      const lowerSideR = lowerSideL.clone();
      lowerSideR.name = 'NpcHighFadeLowerSide';
      lowerSideR.position.x = -0.156 * headScale;

      headGroup.add(
        topCrop,
        topCrest,
        fadeBack,
        fadeLeft,
        fadeRight,
        lowerBack,
        lowerSideL,
        lowerSideR,
      );
    } else {
      const hair = new THREE.Mesh(
        new THREE.BoxGeometry(0.336 * headScale, 0.108 * headScale, 0.322 * headScale),
        hairMat,
      );
      hair.name = 'NpcHair';
      // Front, sides, and back clear the head faces; the bottom overlaps the crown.
      hair.position.set(0, 0.356 * headScale, 0.004 * headScale);
      const hairBack = new THREE.Mesh(
        new THREE.BoxGeometry(0.324 * headScale, 0.15 * headScale, 0.05 * headScale),
        hairMat,
      );
      hairBack.name = 'NpcHairBack';
      hairBack.position.set(0, 0.24 * headScale, -0.168 * headScale);
      headGroup.add(hair, hairBack);
    }

    if (config.beardColor !== undefined) {
      const beardMat = mat(config.beardColor, 0.9);
      const beard = new THREE.Group();
      beard.name = 'NpcBeard';
      const isLightBeard = config.beardStyle === 'light';

      if (isLightBeard) {
        const chinTrim = new THREE.Mesh(
          new THREE.BoxGeometry(0.324 * headScale, 0.072 * headScale, 0.082 * headScale),
          beardMat,
        );
        chinTrim.position.set(0, 0.036 * headScale, 0.114 * headScale);
        const sideJawL = new THREE.Mesh(
          new THREE.BoxGeometry(0.022 * headScale, 0.115 * headScale, 0.135 * headScale),
          beardMat,
        );
        sideJawL.position.set(0.155 * headScale, 0.078 * headScale, 0.056 * headScale);
        const sideJawR = sideJawL.clone();
        sideJawR.position.x = -0.155 * headScale;
        const mustache = new THREE.Mesh(
          new THREE.BoxGeometry(0.135 * headScale, 0.022 * headScale, 0.022 * headScale),
          beardMat,
        );
        mustache.name = 'NpcMustache';
        mustache.position.set(0, 0.108 * headScale, 0.154 * headScale);
        beard.add(chinTrim, sideJawL, sideJawR, mustache);

        if (config.beardAccentColor !== undefined) {
          const tintMat = mat(config.beardAccentColor, 0.88);
          const chinTint = new THREE.Mesh(
            new THREE.BoxGeometry(0.18 * headScale, 0.042 * headScale, 0.016 * headScale),
            tintMat,
          );
          chinTint.name = 'NpcBeardTint';
          chinTint.position.set(0, 0.032 * headScale, 0.151 * headScale);
          beard.add(chinTint);
        }
      } else {
        const chinBeard = new THREE.Mesh(
          new THREE.BoxGeometry(0.33 * headScale, 0.105 * headScale, 0.125 * headScale),
          beardMat,
        );
        chinBeard.position.set(0, 0.052 * headScale, 0.108 * headScale);
        const sideJawL = new THREE.Mesh(
          new THREE.BoxGeometry(0.032 * headScale, 0.15 * headScale, 0.16 * headScale),
          beardMat,
        );
        sideJawL.position.set(0.156 * headScale, 0.095 * headScale, 0.05 * headScale);
        const sideJawR = sideJawL.clone();
        sideJawR.position.x = -0.156 * headScale;
        const mustache = new THREE.Mesh(
          new THREE.BoxGeometry(0.145 * headScale, 0.028 * headScale, 0.03 * headScale),
          beardMat,
        );
        mustache.name = 'NpcMustache';
        mustache.position.set(0, 0.118 * headScale, 0.16 * headScale);
        beard.add(chinBeard, sideJawL, sideJawR, mustache);

        if (config.beardAccentColor !== undefined) {
          const tintMat = mat(config.beardAccentColor, 0.88);
          const chinTint = new THREE.Mesh(
            new THREE.BoxGeometry(0.15 * headScale, 0.052 * headScale, 0.022 * headScale),
            tintMat,
          );
          chinTint.name = 'NpcBeardTint';
          chinTint.position.set(0, 0.038 * headScale, 0.164 * headScale);
          const cheekTintL = new THREE.Mesh(
            new THREE.BoxGeometry(0.024 * headScale, 0.065 * headScale, 0.08 * headScale),
            tintMat,
          );
          cheekTintL.position.set(0.162 * headScale, 0.072 * headScale, 0.08 * headScale);
          const cheekTintR = cheekTintL.clone();
          cheekTintR.position.x = -0.162 * headScale;
          beard.add(chinTint, cheekTintL, cheekTintR);
        }
      }

      headGroup.add(beard);
    }

    if (config.glasses === 'round') {
      buildGlasses(headScale, headGroup);
    }

    if (config.kippahColor !== undefined) {
      const kippahMat = mat(config.kippahColor, 0.82);
      const kippah = new THREE.Mesh(
        new THREE.CylinderGeometry(0.075 * headScale, 0.115 * headScale, 0.042 * headScale, 8),
        kippahMat,
      );
      kippah.name = 'NpcKippah';
      kippah.position.set(0, 0.425 * headScale, -0.045 * headScale);
      kippah.rotation.x = -0.16;
      headGroup.add(kippah);
    }
  }

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.castShadow = true;
      const hairLike =
        /Hair|Fade|Ponytail|Brow|Kippah/.test(obj.name) ||
        obj.parent?.name === 'NpcBeard' ||
        obj.parent?.name === 'NpcGlasses';
      obj.receiveShadow = !hairLike;
    }
  });

  // Subtle floor selection ring shown when targeted
  const highlightRing = new THREE.Mesh(
    new THREE.RingGeometry(0.45, 0.56, 20),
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
    hips,
    torso,
    headGroup,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    leftKnee,
    rightKnee,
    highlightRing,
    heightScale: hScale,
    badge: badgeMesh,
  };
}
