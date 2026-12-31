import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createParkedCar } from '../src/assets/environments/IkeaFurnitureAssets';
import { createPalette, type MaterialPalette } from '../src/assets/materials/Palette';
import { TINTED_WINDOW_COLOR } from '../src/assets/vehicles/CarBodyKit';
import {
  createDrivableCarModel,
  type CarVariant,
} from '../src/assets/vehicles/DrivableCarModel';
import { AssetManager } from '../src/core/AssetManager';
import { POLICE_LIVERY_TEXT } from '../src/missions/PolicePickupSystem';

function makePalette(): MaterialPalette {
  return createPalette(new AssetManager());
}

function bodyMat(color = 0x334155): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.3, metalness: 0.4 });
}

function collect(root: THREE.Object3D, pred: (o: THREE.Object3D) => boolean): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  root.traverse((o) => {
    if (pred(o)) out.push(o);
  });
  return out;
}

function windowMeshes(root: THREE.Object3D): THREE.Mesh[] {
  return collect(
    root,
    (o) => o instanceof THREE.Mesh && o.userData.tintedWindow === true,
  ) as THREE.Mesh[];
}

function luminance(color: THREE.Color): number {
  return 0.2126 * color.r + 0.7152 * color.g + 0.0722 * color.b;
}

function expectDarkTintedWindows(root: THREE.Object3D): void {
  const windows = windowMeshes(root);
  expect(windows.length).toBeGreaterThan(0);
  for (const win of windows) {
    const mat = win.material as THREE.MeshStandardMaterial;
    // Opaque + near-black: an empty cabin must not show through.
    expect(mat.transparent).toBe(false);
    expect(mat.opacity).toBeGreaterThanOrEqual(0.95);
    expect(mat.color.getHex()).toBe(TINTED_WINDOW_COLOR);
    expect(luminance(mat.color)).toBeLessThan(0.08);
  }
  const greenhouse = collect(root, (o) => o.name === 'car-window-greenhouse');
  expect(greenhouse.length).toBe(1);
}

describe('Vehicle visuals — tinted windows, Mazda emblem, police livery', () => {
  it.each(['generic', 'police'] as CarVariant[])(
    '%s cars have opaque dark tinted windows and no visible interior',
    (variant) => {
      const car = createDrivableCarModel(makePalette(), bodyMat(), { variant });
      expectDarkTintedWindows(car.root);
      // No seats/dashboard to see through the glass, and no Mazda emblem.
      expect(collect(car.root, (o) => o.name === 'car-seat').length).toBe(0);
      expect(collect(car.root, (o) => o.name === 'car-dashboard').length).toBe(0);
      expect(collect(car.root, (o) => o.userData.mazdaLogo === true).length).toBe(0);
    },
  );

  it('parked cars have opaque dark tinted windows', () => {
    const palette = makePalette();
    const parked = createParkedCar(palette, palette.carColors[1]);
    expectDarkTintedWindows(parked.group);
    expect(collect(parked.group, (o) => o.name === 'car-wheel').length).toBe(4);
    expect(collect(parked.group, (o) => o.name === 'car-wheel-arch-trim').length).toBe(4);
    // Collider unchanged from the old slab-sided parked car.
    expect(parked.colliderSize!.toArray()).toEqual([1.96, 1.5, 4.2]);
    expect(parked.colliderOffset!.toArray()).toEqual([0, 0.75, 0]);
  });

  it("Kfir's Mazda keeps see-through smoked glass, an interior, and winged-M emblems front + rear", () => {
    const car = createDrivableCarModel(
      makePalette(),
      bodyMat(0x0f2b5b),
      { variant: 'mazda' },
    );
    const greenhouse = collect(
      car.root,
      (o) => o.name === 'car-window-greenhouse',
    )[0] as THREE.Mesh;
    const glass = greenhouse.material as THREE.MeshStandardMaterial;
    expect(glass.transparent).toBe(true);
    expect(glass.opacity).toBeLessThan(0.6);
    expect(collect(car.root, (o) => o.name === 'car-seat').length).toBe(2);
    expect(collect(car.root, (o) => o.name === 'car-dashboard').length).toBe(1);

    const logos = collect(car.root, (o) => o.userData.mazdaLogo === true);
    // Front grille + rear hatch + steering-wheel hub.
    expect(logos.length).toBe(3);
    const front = logos.find((l) => l.position.z > 2);
    const rear = logos.find((l) => l.position.z < -2);
    expect(front).toBeDefined();
    expect(rear).toBeDefined();
    for (const logo of [front!, rear!]) {
      const parts = collect(logo, (o) => o.name.startsWith('mazda-logo-'));
      expect(parts.map((p) => p.name).sort()).toEqual([
        'mazda-logo-backing',
        'mazda-logo-ring',
        'mazda-logo-wings',
      ]);
      // Recognizable proportions: wider than tall, ring scaled into an oval.
      const ring = parts.find((p) => p.name === 'mazda-logo-ring')!;
      expect(ring.scale.x).toBeGreaterThan(1.2);
    }
    expect(rear!.rotation.y).toBeCloseTo(Math.PI);
  });

  it('default variant is the Mazda (back-compat for existing callers)', () => {
    const car = createDrivableCarModel(makePalette(), bodyMat(0x0f2b5b));
    expect(collect(car.root, (o) => o.userData.mazdaLogo === true).length).toBe(3);
  });

  it('rounded body: profile extrusion with arch cutouts stays inside the old footprint', () => {
    for (const variant of ['mazda', 'generic', 'police'] as CarVariant[]) {
      const car = createDrivableCarModel(makePalette(), bodyMat(), { variant });
      const body = collect(car.root, (o) => o.name === 'car-body')[0] as THREE.Mesh;
      body.geometry.computeBoundingBox();
      const bb = body.geometry.boundingBox!;
      // Same overall footprint as before (colliders/driving untouched).
      expect(bb.max.x).toBeLessThanOrEqual(0.97);
      expect(bb.min.x).toBeGreaterThanOrEqual(-0.97);
      expect(bb.max.z).toBeLessThanOrEqual(2.12);
      expect(bb.min.z).toBeGreaterThanOrEqual(-2.12);
      expect(bb.max.y).toBeLessThan(1.0);
      expect(bb.min.y).toBeGreaterThan(0.15);
      // Extruded profile, not a 24-vertex box: curves + arches need real geometry.
      expect(body.geometry.attributes.position.count).toBeGreaterThan(300);
      expect(collect(car.root, (o) => o.name === 'car-wheel-arch-trim').length).toBe(4);
      expect(collect(car.root, (o) => o.name === 'car-wheel-well').length).toBe(4);
      expect(collect(car.root, (o) => o.name === 'car-wheel-spokes').length).toBe(4);
      expect(collect(car.root, (o) => o.name === 'car-mirror').length).toBe(2);
      expect(car.wheels.length).toBe(4);
      expect(car.halfExtents.toArray()).toEqual([0.97, 0.78, 2.1]);
      expect(car.driverSeatLocal.toArray()).toEqual([0.44, 0.34, -0.02]);
      // Mesh budget guard so the detail pass cannot balloon draw calls.
      const meshCount = collect(car.root, (o) => o instanceof THREE.Mesh).length;
      expect(meshCount).toBeLessThan(130);
    }
  });

  it('police car lettering is English-only POLICE', () => {
    expect(POLICE_LIVERY_TEXT).toBe('POLICE');
    // No Hebrew (or any non-Latin) characters in the livery text.
    expect(POLICE_LIVERY_TEXT).not.toMatch(/[֐-׿]/);
    expect(POLICE_LIVERY_TEXT).toMatch(/^[A-Z]+$/);
  });
});
