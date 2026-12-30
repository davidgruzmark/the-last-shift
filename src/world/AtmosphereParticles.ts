import * as THREE from 'three';

/**
 * Subtle drifting dust motes around the player — the "particles" word from
 * the graphics-technique list. One THREE.Points draw call, no per-frame
 * allocation: positions live in a box that follows the player and wrap
 * inside it, so the effect works in every zone without zone setup.
 *
 * Count is driven by the graphics preset (0 on Low). Intensity fades the
 * motes in indoors / at night and almost out in bright outdoor daylight.
 */
export class AtmosphereParticles {
  readonly points: THREE.Points;
  private readonly geometry: THREE.BufferGeometry;
  private readonly material: THREE.PointsMaterial;
  private readonly positions: Float32Array;
  private readonly seeds: Float32Array;
  private readonly maxCount: number;
  private activeCount = 0;
  private intensity = 0;
  private time = 0;

  /** Half-extents of the box the motes drift in, centred on the player. */
  private static readonly BOX = { x: 14, y: 3.2, z: 14 } as const;

  constructor(maxCount = 700) {
    this.maxCount = maxCount;
    this.positions = new Float32Array(maxCount * 3);
    this.seeds = new Float32Array(maxCount);

    // Deterministic RNG so the field looks the same on every load.
    let state = 0x9e3779b9;
    const rand = (): number => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return ((state >>> 0) % 100000) / 100000;
    };

    const { x, y, z } = AtmosphereParticles.BOX;
    for (let i = 0; i < maxCount; i += 1) {
      this.positions[i * 3] = (rand() * 2 - 1) * x;
      this.positions[i * 3 + 1] = rand() * y;
      this.positions[i * 3 + 2] = (rand() * 2 - 1) * z;
      this.seeds[i] = rand() * Math.PI * 2;
    }

    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.positions, 3));
    this.geometry.setDrawRange(0, 0);

    this.material = new THREE.PointsMaterial({
      color: 0xfff3d6,
      size: 0.045,
      sizeAttenuation: true,
      map: AtmosphereParticles.createSpriteTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.name = 'atmosphere-dust';
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    this.points.visible = false;
  }

  /** Soft round sprite so motes read as dust, not square pixels. */
  private static createSpriteTexture(): THREE.Texture {
    const size = 64;
    const data = new Uint8Array(size * size * 4);
    for (let py = 0; py < size; py += 1) {
      for (let px = 0; px < size; px += 1) {
        const dx = (px / (size - 1)) * 2 - 1;
        const dy = (py / (size - 1)) * 2 - 1;
        const falloff = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy));
        const idx = (py * size + px) * 4;
        data[idx] = 255;
        data[idx + 1] = 255;
        data[idx + 2] = 255;
        data[idx + 3] = Math.round(falloff * falloff * 255);
      }
    }
    const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    texture.needsUpdate = true;
    return texture;
  }

  /** Graphics-preset hook: how many motes may draw (clamped to capacity). */
  setCount(count: number): void {
    this.activeCount = Math.max(0, Math.min(this.maxCount, Math.floor(count)));
    this.geometry.setDrawRange(0, this.activeCount);
    this.points.visible = this.activeCount > 0;
  }

  get count(): number {
    return this.activeCount;
  }

  /**
   * Advance the drift. `center` is the player position; `targetIntensity`
   * is 0..1 (indoors/night high, bright outdoors low) and is eased so zone
   * changes never pop.
   */
  update(dt: number, center: THREE.Vector3, targetIntensity: number): void {
    if (this.activeCount === 0) return;

    const clampedTarget = Math.max(0, Math.min(1, targetIntensity));
    const ease = Math.min(1, dt * 1.5);
    this.intensity += (clampedTarget - this.intensity) * ease;
    this.material.opacity = 0.34 * this.intensity;
    this.points.visible = this.intensity > 0.01;
    if (!this.points.visible || dt <= 0) {
      this.points.position.set(center.x, center.y, center.z);
      return;
    }

    this.time += dt;
    this.points.position.set(center.x, center.y, center.z);

    const { x, y, z } = AtmosphereParticles.BOX;
    for (let i = 0; i < this.activeCount; i += 1) {
      const seed = this.seeds[i];
      const ix = i * 3;
      // Slow sideways drift + gentle bob; each mote has its own phase.
      this.positions[ix] += Math.sin(this.time * 0.12 + seed) * 0.05 * dt + 0.02 * dt;
      this.positions[ix + 1] += Math.sin(this.time * 0.35 + seed * 2.1) * 0.03 * dt;
      this.positions[ix + 2] += Math.cos(this.time * 0.1 + seed) * 0.05 * dt;

      if (this.positions[ix] > x) this.positions[ix] -= x * 2;
      if (this.positions[ix] < -x) this.positions[ix] += x * 2;
      if (this.positions[ix + 2] > z) this.positions[ix + 2] -= z * 2;
      if (this.positions[ix + 2] < -z) this.positions[ix + 2] += z * 2;
      if (this.positions[ix + 1] > y) this.positions[ix + 1] = 0.1;
      if (this.positions[ix + 1] < 0) this.positions[ix + 1] = y - 0.1;
    }
    const attr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.map?.dispose();
    this.material.dispose();
  }
}
