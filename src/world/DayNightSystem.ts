import * as THREE from 'three';
import type { WorldZoneId } from '../config/constants';

export type TimeOfDay = 'day' | 'night';

/** Shift bounds in minutes after midnight: 06:00 start, 17:00 end. */
export const SHIFT_START_MINUTES = 6 * 60;
export const SHIFT_END_MINUTES = 17 * 60;
/** Dusk only begins in the final half hour of the shift (16:30). */
export const DUSK_START_MINUTES = 16 * 60 + 30;

/**
 * Night/dusk blend for a shift-clock time: full daylight from 06:00 through
 * lunch and the afternoon, ramping to night only across 16:30-17:00 (the
 * final mission / leaving). Never driven by elapsed real minutes.
 */
export function nightFactorForClockMinutes(clockMinutes: number): number {
  if (clockMinutes <= DUSK_START_MINUTES) return 0;
  if (clockMinutes >= SHIFT_END_MINUTES) return 1;
  return (clockMinutes - DUSK_START_MINUTES) / (SHIFT_END_MINUTES - DUSK_START_MINUTES);
}

const DAY_SKY_COLOR = new THREE.Color(0x9bc7f0);
const NIGHT_SKY_COLOR = new THREE.Color(0x162744);

const DAY_HEMI_SKY = new THREE.Color(0xdceeff);
const DAY_HEMI_GROUND = new THREE.Color(0x7d746b);
const DAY_SUN_COLOR = new THREE.Color(0xfff6e8);

const NIGHT_HEMI_SKY = new THREE.Color(0x84aaf0);
const NIGHT_HEMI_GROUND = new THREE.Color(0x5a6e8c);
const NIGHT_SUN_COLOR = new THREE.Color(0x9ecbff);
const NIGHT_FILL_COLOR = new THREE.Color(0x88b0f0);

const LAMP_DAY_COLOR = new THREE.Color(0xf8fafc);
const LAMP_NIGHT_COLOR = new THREE.Color(0xfde68a);

function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function createSkyTexture(mode: TimeOfDay): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  if (mode === 'day') {
    grad.addColorStop(0.0, '#3b82f6');
    grad.addColorStop(0.38, '#7dd3fc');
    grad.addColorStop(0.65, '#bae6fd');
    grad.addColorStop(1.0, '#e0f2fe');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Soft sun halo (full-canvas fill so gradient never clips into a square)
    const sunGrad = ctx.createRadialGradient(780, 124, 8, 780, 124, 110);
    sunGrad.addColorStop(0, 'rgba(255, 252, 232, 0.98)');
    sunGrad.addColorStop(0.32, 'rgba(254, 240, 138, 0.5)');
    sunGrad.addColorStop(1, 'rgba(254, 240, 138, 0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle procedural cirrus clouds
    ctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    [
      [184, 128, 116, 22],
      [260, 120, 88, 18],
      [500, 96, 140, 24],
      [590, 104, 96, 17],
      [880, 164, 108, 21],
    ].forEach(([cx, cy, rx, ry]) => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
    });
  } else {
    // Rich natural midnight-indigo gradient blending smoothly into NIGHT_SKY_COLOR horizon fog
    grad.addColorStop(0.0, '#071022');
    grad.addColorStop(0.28, '#0c1a36');
    grad.addColorStop(0.52, '#13264a');
    grad.addColorStop(0.72, '#1a3159');
    grad.addColorStop(0.88, '#1f365c');
    grad.addColorStop(1.0, '#162744');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    // Subtle Milky Way stardust band angled softly across upper sky
    ctx.save();
    ctx.translate(canvas.width * 0.52, canvas.height * 0.24);
    ctx.rotate(-0.22);
    const mwGrad = ctx.createRadialGradient(0, 0, 24, 0, 0, 360);
    mwGrad.addColorStop(0.0, 'rgba(162, 188, 232, 0.085)');
    mwGrad.addColorStop(0.45, 'rgba(120, 152, 208, 0.04)');
    mwGrad.addColorStop(1.0, 'rgba(120, 152, 208, 0)');
    ctx.fillStyle = mwGrad;
    ctx.scale(1.6, 0.34);
    ctx.beginPath();
    ctx.arc(0, 0, 360, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Soft atmospheric night horizon glow (warm-slate coastal city bounce)
    const horizonGlow = ctx.createLinearGradient(0, canvas.height * 0.48, 0, canvas.height * 0.85);
    horizonGlow.addColorStop(0, 'rgba(56, 86, 134, 0)');
    horizonGlow.addColorStop(0.6, 'rgba(56, 86, 134, 0.22)');
    horizonGlow.addColorStop(1, 'rgba(22, 39, 68, 0)');
    ctx.fillStyle = horizonGlow;
    ctx.fillRect(0, canvas.height * 0.48, canvas.width, canvas.height * 0.38);

    // Natural pseudo-random starfield (no diagonal grid pattern)
    const rand = createSeededRandom(20261231);
    const starTints = ['240, 246, 255', '214, 232, 255', '255, 244, 224', '228, 238, 252'];
    for (let i = 0; i < 320; i++) {
      const sx = rand() * canvas.width;
      const heightBias = Math.pow(rand(), 1.35);
      const sy = heightBias * canvas.height * 0.56;
      const horizonFade = 1 - Math.max(0, (sy / (canvas.height * 0.56) - 0.55) / 0.45);
      const roll = rand();
      const radius = roll > 0.96 ? 1.8 : roll > 0.8 ? 1.25 : 0.72 + rand() * 0.35;
      const alpha = (0.32 + rand() * 0.6) * horizonFade;
      const tint = starTints[i % starTints.length];

      ctx.fillStyle = `rgba(${tint}, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(sx, sy, radius, 0, Math.PI * 2);
      ctx.fill();

      // Delicate glow on the brightest stars
      if (roll > 0.965 && horizonFade > 0.5) {
        const starGlow = ctx.createRadialGradient(sx, sy, 0.5, sx, sy, 6.5);
        starGlow.addColorStop(0, `rgba(${tint}, ${(alpha * 0.55).toFixed(3)})`);
        starGlow.addColorStop(1, `rgba(${tint}, 0)`);
        ctx.fillStyle = starGlow;
        ctx.beginPath();
        ctx.arc(sx, sy, 6.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle wispy night cirrus clouds
    const drawNightCloud = (cx: number, cy: number, rx: number, ry: number, alpha: number): void => {
      const cg = ctx.createRadialGradient(cx, cy, rx * 0.08, cx, cy, rx);
      cg.addColorStop(0, `rgba(148, 178, 224, ${alpha})`);
      cg.addColorStop(0.6, `rgba(116, 146, 198, ${(alpha * 0.45).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(92, 122, 172, 0)');
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(1, ry / rx);
      ctx.fillStyle = cg;
      ctx.beginPath();
      ctx.arc(0, 0, rx, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawNightCloud(210, 148, 140, 22, 0.095);
    drawNightCloud(325, 134, 110, 18, 0.075);
    drawNightCloud(620, 168, 165, 24, 0.07);
    drawNightCloud(840, 126, 130, 19, 0.065);

    // Unclipped atmospheric moon halo + softly shaded moon disc
    const mx = 264;
    const my = 112;
    const outerGlow = ctx.createRadialGradient(mx, my, 12, mx, my, 145);
    outerGlow.addColorStop(0.0, 'rgba(226, 240, 255, 0.55)');
    outerGlow.addColorStop(0.22, 'rgba(168, 204, 248, 0.24)');
    outerGlow.addColorStop(0.55, 'rgba(104, 148, 214, 0.07)');
    outerGlow.addColorStop(1.0, 'rgba(104, 148, 214, 0)');
    ctx.fillStyle = outerGlow;
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    ctx.save();
    ctx.beginPath();
    ctx.arc(mx, my, 20, 0, Math.PI * 2);
    ctx.clip();

    const moonDisc = ctx.createRadialGradient(mx - 6, my - 6, 3, mx, my, 22);
    moonDisc.addColorStop(0.0, '#f8fafc');
    moonDisc.addColorStop(0.7, '#dce7f5');
    moonDisc.addColorStop(1.0, '#a8bdd8');
    ctx.fillStyle = moonDisc;
    ctx.fillRect(mx - 22, my - 22, 44, 44);

    // Soft lunar mare patches
    ctx.fillStyle = 'rgba(116, 138, 170, 0.24)';
    [
      [mx - 5, my - 4, 6.5, 5],
      [mx + 6, my + 3, 5.5, 4.5],
      [mx - 1, my + 8, 4.8, 3.8],
      [mx + 5, my - 8, 3.6, 3.2],
    ].forEach(([cx, cy, rx, ry]) => {
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0.3, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Coordinates outdoor Day/Night sky rendering, parking lot & employee yard lamps,
 * and smooth zone-aware atmospheric lighting while keeping indoor store areas
 * comfortable and Control Room dark-ops intact.
 */
export class DayNightSystem {
  readonly skyGroup = new THREE.Group();
  private readonly dayDomeMat: THREE.MeshBasicMaterial;
  private readonly nightDomeMat: THREE.MeshBasicMaterial;
  private readonly parkingLampLight: THREE.PointLight;
  private readonly yardLampLight: THREE.PointLight;
  private readonly nightFillLight: THREE.DirectionalLight;
  private readonly interiorNightLights: Array<{ light: THREE.PointLight; nightIntensity: number }> = [];
  private readonly lampMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly interiorWindowMaterials: THREE.MeshStandardMaterial[] = [];

  private mode: TimeOfDay = 'day';
  private nightFactor = 0;
  private lampsScanned = false;
  private manualOverride = false;
  /** Current shift-clock time driving the lighting (minutes after midnight). */
  private clockMinutes = SHIFT_START_MINUTES;
  /** Explicit target when setMode() is used (e.g. the main-menu backdrop). */
  private modeOverrideTarget: number | null = null;

  constructor() {
    this.skyGroup.name = 'SkyDomeRoot';

    const dayTex = createSkyTexture('day');
    const nightTex = createSkyTexture('night');

    this.dayDomeMat = new THREE.MeshBasicMaterial({
      ...(dayTex ? { map: dayTex } : {}),
      color: dayTex ? 0xffffff : 0x9bc7f0,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    this.nightDomeMat = new THREE.MeshBasicMaterial({
      ...(nightTex ? { map: nightTex } : {}),
      color: nightTex ? 0xffffff : 0x162744,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      transparent: true,
      opacity: 0,
    });

    const dayDome = new THREE.Mesh(new THREE.SphereGeometry(185, 48, 32), this.dayDomeMat);
    dayDome.name = 'SkyDome_Day';
    const nightDome = new THREE.Mesh(new THREE.SphereGeometry(183, 48, 32), this.nightDomeMat);
    nightDome.name = 'SkyDome_Night';
    this.skyGroup.add(dayDome, nightDome);

    // Practical outdoor warm sodium/LED pools active only at night
    this.parkingLampLight = new THREE.PointLight(0xffdfb0, 0, 52, 1.4);
    this.parkingLampLight.position.set(20, 6.4, 41);
    this.yardLampLight = new THREE.PointLight(0xffe6ba, 0, 38, 1.3);
    this.yardLampLight.position.set(66, 6.4, 46);
    this.skyGroup.add(this.parkingLampLight, this.yardLampLight);

    // Opposite-azimuth cool rim/fill light at night so characters are never pitch-black silhouettes
    this.nightFillLight = new THREE.DirectionalLight(NIGHT_FILL_COLOR, 0);
    this.nightFillLight.position.set(-14, 12, -16);
    this.nightFillLight.castShadow = false;
    this.skyGroup.add(this.nightFillLight);

    // Practical indoor lights visible from outside through doorways at night
    const addNightPool = (
      color: number,
      x: number,
      y: number,
      z: number,
      distance: number,
      nightIntensity: number,
    ): void => {
      const light = new THREE.PointLight(color, 0, distance, 1.25);
      light.position.set(x, y, z);
      this.skyGroup.add(light);
      this.interiorNightLights.push({ light, nightIntensity });
    };

    // Main Entrance / Checkout Hall interior glow
    addNightPool(0xfff1d6, 21, 4.6, 19.5, 28, 3.2);
    // Floor 2 Showroom near East Emergency Doorway
    addNightPool(0xfff1d6, 42.2, 8.2, 22.2, 22, 2.8);
    // Floor 3 Service Corridor (visible straight through the open stairwell doorway)
    addNightPool(0xf8fafc, 41.2, 13.8, 21.8, 22, 3.0);
    addNightPool(0xf8fafc, 33.2, 13.8, 21.0, 22, 2.4);
    // Exterior Emergency Stairwell landing lights (keep Kfir & NPCs readable from all angles)
    addNightPool(0xe2ecff, 47.4, 14.0, 22.2, 16, 1.9);
    addNightPool(0xe2ecff, 47.4, 8.4, 22.2, 16, 1.7);
  }

  /**
   * Explicit day/night override, used only for non-gameplay backdrops
   * (main menu). Gameplay lighting goes through setClockMinutes() so it is
   * tied to the mission/shift clock, never to elapsed real minutes.
   */
  setMode(mode: TimeOfDay, immediate = false, isManual = false): void {
    this.mode = mode;
    this.modeOverrideTarget = mode === 'night' ? 1 : 0;
    if (isManual) {
      this.manualOverride = true;
    }
    if (immediate) {
      this.nightFactor = this.modeOverrideTarget;
      this.nightDomeMat.opacity = this.nightFactor;
      this.syncLampVisuals();
    }
  }

  /**
   * Drive lighting from the shift clock (mission schedule). Daylight holds
   * until dusk at 16:30; the blend reaches night at the 17:00 shift end.
   * Clears any backdrop/manual override so the schedule is authoritative
   * during gameplay.
   */
  setClockMinutes(clockMinutes: number, immediate = false): void {
    this.clockMinutes = Math.max(
      SHIFT_START_MINUTES,
      Math.min(SHIFT_END_MINUTES, clockMinutes),
    );
    this.modeOverrideTarget = null;
    this.manualOverride = false;
    const target = nightFactorForClockMinutes(this.clockMinutes);
    this.mode = target > 0 ? 'night' : 'day';
    if (immediate) {
      this.nightFactor = target;
      this.nightDomeMat.opacity = this.nightFactor;
      this.syncLampVisuals();
    }
  }

  getClockMinutes(): number {
    return this.clockMinutes;
  }

  /** Target night blend for the current clock/override (0 = day, 1 = night). */
  getTargetNightFactor(): number {
    return this.modeOverrideTarget ?? nightFactorForClockMinutes(this.clockMinutes);
  }

  isManualOverride(): boolean {
    return this.manualOverride;
  }

  resetShift(): void {
    this.setClockMinutes(SHIFT_START_MINUTES, true);
  }

  getMode(): TimeOfDay {
    return this.mode;
  }

  getNightFactor(): number {
    return this.nightFactor;
  }

  registerOutdoorLampRoot(root: THREE.Object3D): void {
    if (this.lampsScanned) return;
    this.lampsScanned = true;
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const mesh = obj as THREE.Mesh;
        if (obj.userData.isOutdoorLampHead && mesh.material instanceof THREE.MeshStandardMaterial) {
          this.lampMaterials.push(mesh.material);
        }
        if (
          obj.userData.isInteriorLitWindow &&
          mesh.material instanceof THREE.MeshStandardMaterial &&
          !this.interiorWindowMaterials.includes(mesh.material)
        ) {
          this.interiorWindowMaterials.push(mesh.material);
        }
      }
    });
    this.syncLampVisuals();
  }

  update(
    dt: number,
    zone: WorldZoneId,
    lights: { hemi: THREE.HemisphereLight; sun: THREE.DirectionalLight },
    scene?: THREE.Scene,
    lampRoot?: THREE.Object3D,
  ): void {
    if (lampRoot && !this.lampsScanned) {
      this.registerOutdoorLampRoot(lampRoot);
    }

    // Defensive clamp: a negative/huge dt would make the exponential
    // blends diverge and blow the sun/hemi intensities to +/- millions.
    dt = Math.max(0, Math.min(dt, 0.25));
    const targetNight = this.getTargetNightFactor();
    const skyBlend = 1 - Math.exp(-3.8 * dt);
    this.nightFactor += (targetNight - this.nightFactor) * skyBlend;
    if (Math.abs(this.nightFactor - targetNight) < 0.002) {
      this.nightFactor = targetNight;
    }

    this.nightDomeMat.opacity = this.nightFactor;
    this.syncLampVisuals();

    // Update outdoor Scene background & fog smoothly
    if (scene) {
      const targetBg = DAY_SKY_COLOR.clone().lerp(NIGHT_SKY_COLOR, this.nightFactor);
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(targetBg);
      } else {
        scene.background = targetBg;
      }
      if (scene.fog instanceof THREE.Fog) {
        scene.fog.color.copy(targetBg);
        scene.fog.near = THREE.MathUtils.lerp(68, 58, this.nightFactor);
        scene.fog.far = THREE.MathUtils.lerp(195, 185, this.nightFactor);
      }
    }

    // Zone-aware atmosphere lighting:
    // 1. Control Room ALWAYS stays dark-ops regardless of outdoor time of day
    // 2. Parking Lot responds fully to Night sky
    // 3. Indoor Store (Showroom / Market Hall / Warehouse / Checkout) stays comfortably illuminated in both Day & Night
    let targetHemiIntensity: number;
    let targetSunIntensity: number;
    let targetHemiSky: THREE.Color;
    let targetHemiGround: THREE.Color;
    let targetSunColor: THREE.Color;

    if (zone === 'Control Room') {
      targetHemiIntensity = 0.58;
      targetSunIntensity = 0.32;
      targetHemiSky = DAY_HEMI_SKY;
      targetHemiGround = DAY_HEMI_GROUND;
      targetSunColor = DAY_SUN_COLOR;
    } else if (zone === 'Service Corridor') {
      targetHemiIntensity = 0.72;
      targetSunIntensity = 0.48;
      targetHemiSky = DAY_HEMI_SKY;
      targetHemiGround = DAY_HEMI_GROUND;
      targetSunColor = DAY_SUN_COLOR;
    } else if (
      zone === 'Parking Lot' ||
      zone === 'Emergency Stairwell' ||
      zone === 'Road' ||
      zone === 'Residential'
    ) {
      targetHemiIntensity = THREE.MathUtils.lerp(0.94, 0.78, this.nightFactor);
      targetSunIntensity = THREE.MathUtils.lerp(1.28, 0.76, this.nightFactor);
      targetHemiSky = DAY_HEMI_SKY.clone().lerp(NIGHT_HEMI_SKY, this.nightFactor);
      targetHemiGround = DAY_HEMI_GROUND.clone().lerp(NIGHT_HEMI_GROUND, this.nightFactor);
      targetSunColor = DAY_SUN_COLOR.clone().lerp(NIGHT_SUN_COLOR, this.nightFactor);
    } else {
      targetHemiIntensity = THREE.MathUtils.lerp(0.92, 0.84, this.nightFactor);
      targetSunIntensity = THREE.MathUtils.lerp(1.22, 0.9, this.nightFactor);
      targetHemiSky = DAY_HEMI_SKY;
      targetHemiGround = DAY_HEMI_GROUND;
      targetSunColor = DAY_SUN_COLOR;
    }

    const lightBlend = 1 - Math.exp(-5.0 * dt);
    lights.hemi.intensity += (targetHemiIntensity - lights.hemi.intensity) * lightBlend;
    lights.sun.intensity += (targetSunIntensity - lights.sun.intensity) * lightBlend;
    lights.hemi.color.lerp(targetHemiSky, lightBlend);
    lights.hemi.groundColor.lerp(targetHemiGround, lightBlend);
    lights.sun.color.lerp(targetSunColor, lightBlend);
  }

  private syncLampVisuals(): void {
    const glowIntensity = THREE.MathUtils.lerp(0.25, 1.85, this.nightFactor);
    const activeColor = LAMP_DAY_COLOR.clone().lerp(LAMP_NIGHT_COLOR, this.nightFactor);

    for (const mat of this.lampMaterials) {
      mat.emissive.copy(activeColor);
      mat.emissiveIntensity = glowIntensity;
    }

    this.parkingLampLight.intensity = this.nightFactor * 2.4;
    this.yardLampLight.intensity = this.nightFactor * 2.6;
    this.nightFillLight.intensity = this.nightFactor * 0.68;

    for (const entry of this.interiorNightLights) {
      entry.light.intensity = this.nightFactor * entry.nightIntensity;
    }

    const windowGlow = THREE.MathUtils.lerp(0.08, 0.95, this.nightFactor);
    for (const mat of this.interiorWindowMaterials) {
      mat.emissiveIntensity = windowGlow;
    }
  }
}
