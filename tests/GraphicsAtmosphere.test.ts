import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GRAPHICS_PRESETS } from '../src/config/graphicsPresets';
import { AtmosphereParticles } from '../src/world/AtmosphereParticles';
import { getNoiseBumpTexture } from '../src/assets/materials/Palette';

describe('graphics atmosphere pass', () => {
  it('gates the new effects by preset: off on low, on for medium/high', () => {
    expect(GRAPHICS_PRESETS.low.atmosphereParticles).toBe(0);
    expect(GRAPHICS_PRESETS.low.environmentIntensity).toBe(0);
    expect(GRAPHICS_PRESETS.low.vignetteOpacity).toBe(0);
    expect(GRAPHICS_PRESETS.medium.atmosphereParticles).toBeGreaterThan(0);
    expect(GRAPHICS_PRESETS.high.atmosphereParticles).toBeGreaterThan(
      GRAPHICS_PRESETS.medium.atmosphereParticles,
    );
    expect(GRAPHICS_PRESETS.high.environmentIntensity).toBeGreaterThan(
      GRAPHICS_PRESETS.medium.environmentIntensity,
    );
  });

  it('dust motes are world-anchored, fade by intensity, and respect count', () => {
    const dust = new AtmosphereParticles(100);
    dust.setCount(50);
    expect(dust.count).toBe(50);
    dust.setCount(10000);
    expect(dust.count).toBe(100);
    dust.setCount(50);

    const center = new THREE.Vector3(10, 1, -5);
    for (let i = 0; i < 120; i += 1) dust.update(1 / 60, center, 1);
    expect(dust.points.visible).toBe(true);
    // World-anchored: the field does not follow the POV; motes live at
    // fixed world positions in a volume around the player.
    expect(dust.points.position.toArray()).toEqual([0, 0, 0]);
    const material = dust.points.material as THREE.PointsMaterial;
    expect(material.opacity).toBeGreaterThan(0.15);

    // Bright-outdoor intensity fades the motes almost out.
    for (let i = 0; i < 240; i += 1) dust.update(1 / 60, center, 0);
    expect(material.opacity).toBeLessThan(0.02);

    dust.setCount(0);
    expect(dust.points.visible).toBe(false);
    dust.dispose();
  });

  it('keeps every mote inside its world volume around the player', () => {
    const dust = new AtmosphereParticles(200);
    dust.setCount(200);
    const center = new THREE.Vector3(20, 5.8, 8);
    for (let i = 0; i < 600; i += 1) dust.update(1 / 30, center, 1);
    const positions = dust.points.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < 200; i += 1) {
      expect(Math.abs(positions.getX(i) - center.x)).toBeLessThanOrEqual(14);
      expect(Math.abs(positions.getZ(i) - center.z)).toBeLessThanOrEqual(14);
      expect(positions.getY(i)).toBeGreaterThanOrEqual(center.y - 0.1);
      expect(positions.getY(i)).toBeLessThanOrEqual(center.y + 3.2);
    }
    dust.dispose();
  });

  it('procedural noise bump texture is shared, tileable and non-uniform', () => {
    const a = getNoiseBumpTexture();
    const b = getNoiseBumpTexture();
    expect(a).toBe(b);
    expect(a.wrapS).toBe(THREE.RepeatWrapping);
    expect(a.wrapT).toBe(THREE.RepeatWrapping);
    const data = (a.image as { data: Uint8Array }).data;
    const values = new Set<number>();
    for (let i = 0; i < data.length; i += 4) values.add(data[i]);
    expect(values.size).toBeGreaterThan(20);
  });
});
