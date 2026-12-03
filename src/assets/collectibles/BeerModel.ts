import * as THREE from 'three';

export type BeerVariant = 'nordic-lager' | 'malm-ipa' | 'shift-stout' | 'kallax-wheat' | 'secret-reserve';

export interface BeerModelRig {
  group: THREE.Group;
  sparkles: THREE.Object3D[];
}

const BEER_PALETTES: Record<
  BeerVariant,
  { glass: number; label: number; cap: number; style: 'bottle' | 'mug'; emissive?: number }
> = {
  'nordic-lager': { glass: 0x1e6b3a, label: 0xffda1a, cap: 0xd4af37, style: 'bottle' },
  'malm-ipa': { glass: 0x7c3f16, label: 0xf97316, cap: 0x1e293b, style: 'bottle' },
  'shift-stout': { glass: 0x18181b, label: 0x94a3b8, cap: 0xfacc15, style: 'bottle' },
  'kallax-wheat': { glass: 0xd97706, label: 0xfef3c7, cap: 0xf8fafc, style: 'mug' },
  'secret-reserve': {
    glass: 0x0ea5e9,
    label: 0x7dd3fc,
    cap: 0xfbbf24,
    style: 'bottle',
    emissive: 0x38bdf8,
  },
};

/**
 * Stylized low-poly collectible beer bottles & frosted wheat mug for Beer Collection.
 */
export function createBeerModel(variant: BeerVariant): BeerModelRig {
  const pal = BEER_PALETTES[variant];
  const group = new THREE.Group();
  const sparkles: THREE.Object3D[] = [];

  if (pal.style === 'mug') {
    const glassMat = new THREE.MeshStandardMaterial({
      color: pal.glass,
      roughness: 0.22,
      metalness: 0.12,
      flatShading: true,
    });
    const foamMat = new THREE.MeshStandardMaterial({
      color: 0xf8fafc,
      roughness: 0.85,
      flatShading: true,
    });
    const mugBody = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.11, 0.34, 8), glassMat);
    mugBody.position.y = 0.17;
    const foamTop = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.12, 0.08, 8), foamMat);
    foamTop.position.y = 0.36;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.022, 6, 10, Math.PI), glassMat);
    handle.rotation.z = -Math.PI / 2;
    handle.position.set(0.11, 0.19, 0);
    const band = new THREE.Mesh(
      new THREE.CylinderGeometry(0.122, 0.118, 0.08, 8),
      new THREE.MeshStandardMaterial({ color: pal.label, roughness: 0.4 }),
    );
    band.position.y = 0.17;
    group.add(mugBody, foamTop, handle, band);
  } else {
    const glassMat = new THREE.MeshStandardMaterial({
      color: pal.glass,
      roughness: 0.2,
      metalness: 0.15,
      flatShading: true,
      ...(pal.emissive ? { emissive: pal.emissive, emissiveIntensity: 0.24 } : {}),
    });
    const labelMat = new THREE.MeshStandardMaterial({
      color: pal.label,
      roughness: 0.45,
      flatShading: true,
      ...(pal.emissive ? { emissive: pal.emissive, emissiveIntensity: 0.16 } : {}),
    });
    const capMat = new THREE.MeshStandardMaterial({
      color: pal.cap,
      roughness: 0.3,
      metalness: 0.78,
    });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.088, 0.28, 8), glassMat);
    body.position.y = 0.14;
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.085, 0.11, 8), glassMat);
    shoulder.position.y = 0.335;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.036, 0.13, 8), glassMat);
    neck.position.y = 0.45;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.03, 8), capMat);
    cap.position.y = 0.525;
    const label = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.088, 0.13, 8), labelMat);
    label.position.y = 0.15;
    group.add(body, shoulder, neck, cap, label);

    if (variant === 'secret-reserve') {
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.039, 0.08, 8), capMat);
      collar.position.y = 0.465;
      group.add(collar);
    }
  }

  const sparkMat = new THREE.MeshBasicMaterial({
    color: variant === 'secret-reserve' ? pal.cap : pal.label,
  });
  for (let i = 0; i < 3; i++) {
    const s = new THREE.Mesh(new THREE.OctahedronGeometry(0.032, 0), sparkMat);
    const angle = (i * Math.PI * 2) / 3;
    s.position.set(Math.cos(angle) * 0.22, 0.28 + i * 0.08, Math.sin(angle) * 0.22);
    sparkles.push(s);
    group.add(s);
  }

  return { group, sparkles };
}
