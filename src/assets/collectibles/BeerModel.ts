import * as THREE from 'three';

export type BeerVariant = 'stella-artois' | 'heineken' | 'weihenstephaner' | 'goldstar';

export interface BeerModelRig {
  group: THREE.Group;
  sparkles: THREE.Object3D[];
}

const BEER_PALETTES: Record<
  BeerVariant,
  { glass: number; label: number; cap: number; emblem?: number; collar?: number; emissive?: number }
> = {
  'stella-artois': {
    glass: 0xd99b26, // authentic golden-amber liquid
    label: 0xfef9ec,
    cap: 0xd4af37,
    emblem: 0xdc2626,
    collar: 0xd4af37,
    emissive: 0xf59e0b,
  },
  heineken: {
    glass: 0x166534, // iconic emerald green bottle
    label: 0xf8fafc,
    cap: 0x16a34a,
    emblem: 0xdc2626,
    collar: 0x16a34a,
  },
  weihenstephaner: {
    glass: 0xb46218, // Bavarian wheat amber glass
    label: 0x1d4ed8,
    cap: 0xeab308,
    emblem: 0xfef3c7,
    collar: 0xfef3c7,
  },
  goldstar: {
    glass: 0x3b2314, // dark brown bottle
    label: 0x172554, // deep navy label
    cap: 0xd4af37, // gold cap
    emblem: 0xfacc15, // gold star emblem band
    collar: 0x172554,
  },
};

/**
 * Stylized low-poly collectible beer bottles for the 4 real brands in Beer Collection.
 */
export function createBeerModel(variant: BeerVariant): BeerModelRig {
  const pal = BEER_PALETTES[variant];
  const group = new THREE.Group();
  const sparkles: THREE.Object3D[] = [];

  const glassMat = new THREE.MeshStandardMaterial({
    color: pal.glass,
    roughness: 0.2,
    metalness: 0.14,
    flatShading: true,
    ...(pal.emissive ? { emissive: pal.emissive, emissiveIntensity: 0.16 } : {}),
  });
  const labelMat = new THREE.MeshStandardMaterial({
    color: pal.label,
    roughness: 0.42,
    flatShading: true,
  });
  const capMat = new THREE.MeshStandardMaterial({
    color: pal.cap,
    roughness: 0.28,
    metalness: 0.78,
  });

  const bodyH = variant === 'weihenstephaner' ? 0.3 : 0.27;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.088, bodyH, 8), glassMat);
  body.position.y = bodyH / 2;
  const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.085, 0.11, 8), glassMat);
  shoulder.position.y = bodyH + 0.055;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.13, 8), glassMat);
  neck.position.y = bodyH + 0.17;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 8), capMat);
  cap.position.y = bodyH + 0.245;
  const label = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.135, 8), labelMat);
  label.position.y = bodyH * 0.52;
  group.add(body, shoulder, neck, cap, label);

  if (pal.collar !== undefined) {
    const collarMat = new THREE.MeshStandardMaterial({
      color: pal.collar,
      roughness: 0.34,
      metalness: 0.55,
    });
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.038, 0.075, 8), collarMat);
    collar.position.y = bodyH + 0.185;
    group.add(collar);
  }

  if (pal.emblem !== undefined) {
    const emblemMat = new THREE.MeshStandardMaterial({
      color: pal.emblem,
      roughness: 0.4,
      flatShading: true,
    });
    const emblemBand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.182), emblemMat);
    emblemBand.position.y = bodyH * 0.54;
    group.add(emblemBand);
  }

  const sparkMat = new THREE.MeshBasicMaterial({ color: pal.cap });
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.03, 0), sparkMat);
    const angle = (i * Math.PI * 2) / 3;
    s.position.set(Math.cos(angle) * 0.22, 0.28 + i * 0.08, Math.sin(angle) * 0.22);
    sparkles.push(s);
    group.add(s);
  }

  return { group, sparkles };
}
