import * as THREE from 'three';

/**
 * Subtle drifting dust motes — the "particles" word from the
 * graphics-technique list. One THREE.Points draw call, no per-frame
 * allocation.
 *
 * Motes are WORLD-anchored: each has a fixed world position (plus a slow
 * drift) and the Points object sits at the origin, so the player walks
 * *through* the dust instead of the whole field following the POV. A mote
 * is only recycled (wrapped to the opposite side of the volume) once it is
 * farther than the box half-extent from the player, i.e. far away and
 * effectively invisible, which keeps density around the player in every
 * zone without zone setup.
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
  /** False until the field has been scattered around the first centre. */
  private placed = false;

  /** Half-extents of the world volume kept populated around the player. */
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
      size: 0.04,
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
    const ease = Math.min(1, Math.max(0, dt) * 1.5);
    this.intensity += (clampedTarget - this.intensity) * ease;
    this.material.opacity = 0.22 * this.intensity;
    this.points.visible = this.intensity > 0.01;

    // World-anchored: the Points object never moves with the player.
    this.points.position.set(0, 0, 0);

    const { x, y, z } = AtmosphereParticles.BOX;
    if (!this.placed) {
      // First placement only: scatter the initial local field around the
      // player. After this, motes keep their world positions.
      for (let i = 0; i < this.maxCount; i += 1) {
        this.positions[i * 3] += center.x;
        this.positions[i * 3 + 1] += center.y;
        this.positions[i * 3 + 2] += center.z;
      }
      this.placed = true;
    }

    if (dt > 0) {
      this.time += dt;
      for (let i = 0; i < this.activeCount; i += 1) {
        const seed = this.seeds[i];
        const ix = i * 3;
        // Slow sideways drift + gentle bob; each mote has its own phase.
        this.positions[ix] += Math.sin(this.time * 0.12 + seed) * 0.05 * dt + 0.02 * dt;
        this.positions[ix + 1] += Math.sin(this.time * 0.35 + seed * 2.1) * 0.03 * dt;
        this.positions[ix + 2] += Math.cos(this.time * 0.1 + seed) * 0.05 * dt;
      }
    }

    // Recycle only motes that ended up far from the player (walked past,
    // floor change, teleport): wrap them to the opposite side of the
    // volume. Motes near the player never move with the POV.
    for (let i = 0; i < this.activeCount; i += 1) {
      const ix = i * 3;
      this.positions[ix] = center.x + AtmosphereParticles.wrapDelta(this.positions[ix] - center.x, x);
      this.positions[ix + 2] =
        center.z + AtmosphereParticles.wrapDelta(this.positions[ix + 2] - center.z, z);
      const relY = this.positions[ix + 1] - center.y;
      const spanY = y + 0.1;
      this.positions[ix + 1] =
        center.y - 0.1 + (((relY + 0.1) % spanY) + spanY) % spanY;
    }
    const attr = this.geometry.getAttribute('position') as THREE.BufferAttribute;
    attr.needsUpdate = true;
  }

  /** Wrap a centre-relative offset into [-half, half) toroidally. */
  private static wrapDelta(delta: number, half: number): number {
    const span = half * 2;
    return ((((delta + half) % span) + span) % span) - half;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.map?.dispose();
    this.material.dispose();
  }
}
