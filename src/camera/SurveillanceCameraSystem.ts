import * as THREE from 'three';
import { SECURITY_CAMERA_FEEDS } from '../interaction/ComputerInteraction';

const MAIN_WIDTH = 384;
const MAIN_HEIGHT = 216;
const THUMB_WIDTH = 160;
const THUMB_HEIGHT = 90;
const WALL_WIDTH = 256;
const WALL_HEIGHT = 144;

const MAIN_INTERVAL = 1 / 15; // ~15 FPS for selected live feed

/** Base vertical FOV of every CCTV feed at 1x zoom. */
export const CCTV_BASE_FOV = 62;
/**
 * Render layer reserved for CCTV-only actors (e.g. the Lior break-in replay
 * ghosts). The main third-person camera only sees layer 0, so objects placed
 * solely on this layer appear on surveillance feeds (terminal + wall) and
 * never leak into the real world view.
 */
export const CCTV_ONLY_LAYER = 2;

/** Vertical FOV for a zoom multiplier (true optical-style zoom). */
export function cctvZoomToFov(zoom: number): number {
  const clamped = Math.max(1, Math.min(8, zoom));
  const halfBase = Math.tan(((CCTV_BASE_FOV / 2) * Math.PI) / 180);
  return (2 * Math.atan(halfBase / clamped) * 180) / Math.PI;
}

/** Optional per-frame view override for the selected (main) feed. */
export interface SurveillanceViewOptions {
  /** Zoom multiplier for the main feed (thumbnails/wall stay at 1x). */
  zoom?: number;
  /** Aim the main feed at this world point instead of its sweep target. */
  focus?: THREE.Vector3 | null;
}
const THUMB_INTERVAL = 0.18; // Round-robin thumbnail refresh
const WALL_INTERVAL = 0.1; // Round-robin 1 wall screen every 100ms when inside Control Room

// Precomputed linear -> sRGB LUT so offscreen WebGLRenderTarget output matches screen brightness
const LINEAR_TO_SRGB = new Uint8Array(256);
for (let i = 0; i < 256; i++) {
  const lin = i / 255;
  const srgb =
    lin <= 0.0031308 ? lin * 12.92 : 1.055 * Math.pow(lin, 1 / 2.4) - 0.055;
  LINEAR_TO_SRGB[i] = Math.min(255, Math.max(0, Math.round(srgb * 255)));
}

export interface SurveillanceLights {
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
}

interface SurveillanceCamEntry {
  camera: THREE.PerspectiveCamera;
  baseLookAt: THREE.Vector3;
  baseOffset: THREE.Vector3;
  phaseOffset: number;
}

/**
 * Renders live 3D surveillance feeds from dedicated world-space cameras into
 * WebGLRenderTargets and blits them to persistent terminal <canvas> elements.
 * Performs zero rendering when the security computer interface is closed.
 */
export class SurveillanceCameraSystem {
  private readonly entries: SurveillanceCamEntry[];
  private readonly mainTarget: THREE.WebGLRenderTarget;
  private readonly thumbTarget: THREE.WebGLRenderTarget;
  private readonly wallTargets: THREE.WebGLRenderTarget[];
  private readonly wallScreenCache = new WeakMap<THREE.Scene, THREE.Mesh[]>();
  private readonly mainPixelBuf = new Uint8Array(MAIN_WIDTH * MAIN_HEIGHT * 4);
  private readonly thumbPixelBuf = new Uint8Array(THUMB_WIDTH * THUMB_HEIGHT * 4);

  private mainImageData: ImageData | null = null;
  private thumbImageData: ImageData | null = null;

  private wasOpen = false;
  private elapsed = 0;
  private mainTimer = 0;
  private thumbTimer = 0;
  private wallTimer = 0;
  private nextThumbIdx = 0;
  private nextWallIdx = 0;
  private wallInitialized = false;
  private lastRenderedActiveCam = -1;
  private lastRenderedZoom = 1;
  private renderCount = 0;
  private wallRenderCount = 0;

  constructor() {
    this.entries = SECURITY_CAMERA_FEEDS.map((feed, idx) => {
      const cam = new THREE.PerspectiveCamera(CCTV_BASE_FOV, MAIN_WIDTH / MAIN_HEIGHT, 0.2, 95);
      cam.layers.enable(CCTV_ONLY_LAYER);
      cam.position.copy(feed.position);
      cam.lookAt(feed.lookAt);
      return {
        camera: cam,
        baseLookAt: feed.lookAt.clone(),
        baseOffset: feed.lookAt.clone().sub(feed.position),
        phaseOffset: idx * 1.4,
      };
    });

    this.mainTarget = new THREE.WebGLRenderTarget(MAIN_WIDTH, MAIN_HEIGHT, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.thumbTarget = new THREE.WebGLRenderTarget(THUMB_WIDTH, THUMB_HEIGHT, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });
    this.wallTargets = this.entries.map(() => {
      const rt = new THREE.WebGLRenderTarget(WALL_WIDTH, WALL_HEIGHT, {
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        generateMipmaps: false,
        depthBuffer: true,
      });
      rt.texture.colorSpace = THREE.SRGBColorSpace;
      return rt;
    });
  }

  getCameras(): readonly THREE.PerspectiveCamera[] {
    return this.entries.map((e) => e.camera);
  }

  getWallFeedTexture(feedIndex: number): THREE.Texture {
    const idx = Math.max(0, Math.min(feedIndex, this.wallTargets.length - 1));
    return this.wallTargets[idx].texture;
  }

  getWallFeedTextures(): readonly THREE.Texture[] {
    return this.wallTargets.map((rt) => rt.texture);
  }

  getWallFeedCount(): number {
    return this.wallTargets.length;
  }

  getRenderCount(): number {
    return this.renderCount;
  }

  getWallRenderCount(): number {
    return this.wallRenderCount;
  }

  update(
    dt: number,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    isOpen: boolean,
    activeCamIndex: number,
    mainCanvas: HTMLCanvasElement,
    thumbCanvases: readonly HTMLCanvasElement[],
    lights?: SurveillanceLights,
    isNight = false,
    view?: SurveillanceViewOptions,
  ): void {
    if (!isOpen) {
      this.wasOpen = false;
      this.lastRenderedActiveCam = -1;
      this.lastRenderedZoom = 1;
      return;
    }

    this.elapsed += dt;
    this.mainTimer += dt;
    this.thumbTimer += dt;

    const zoom = Math.max(1, Math.min(8, view?.zoom ?? 1));
    const focus = view?.focus ?? null;

    // Gentle CCTV pan sweep around each camera's target. The selected feed
    // pans less as it zooms (and not at all while a focus point owns it, e.g.
    // the Lior replay tracking the car), so the subject stays framed.
    for (let i = 0; i < this.entries.length; i++) {
      const entry = this.entries[i];
      if (i === activeCamIndex && focus) {
        entry.camera.lookAt(focus.x, focus.y, focus.z);
        continue;
      }
      const panScale = i === activeCamIndex ? 1 / zoom : 1;
      const panAngle = Math.sin(this.elapsed * 0.45 + entry.phaseOffset) * 0.08 * panScale;
      const cos = Math.cos(panAngle);
      const sin = Math.sin(panAngle);
      const rx = entry.baseOffset.x * cos - entry.baseOffset.z * sin;
      const rz = entry.baseOffset.x * sin + entry.baseOffset.z * cos;
      entry.camera.lookAt(
        entry.camera.position.x + rx,
        entry.baseLookAt.y,
        entry.camera.position.z + rz,
      );
    }

    const justOpened = !this.wasOpen;
    this.wasOpen = true;

    const prevTarget = renderer.getRenderTarget();
    const prevAutoUpdate = renderer.shadowMap.autoUpdate;
    const savedLights = lights ? this.captureLights(lights) : null;
    renderer.shadowMap.autoUpdate = false;

    try {
      // On first frame after opening, render all thumbnails + active main feed immediately
      if (justOpened) {
        for (let i = 0; i < this.entries.length; i++) {
          const thumbCanvas = thumbCanvases[i];
          if (thumbCanvas) {
            this.applyZoom(i, 1);
            this.applyFeedLighting(i, lights, isNight);
            this.renderFeedToCanvas(
              renderer,
              scene,
              this.entries[i].camera,
              this.thumbTarget,
              this.thumbPixelBuf,
              THUMB_WIDTH,
              THUMB_HEIGHT,
              thumbCanvas,
              true,
            );
          }
        }
        this.applyZoom(activeCamIndex, zoom);
        this.applyFeedLighting(activeCamIndex, lights, isNight);
        this.renderMainFeed(renderer, scene, activeCamIndex, mainCanvas);
        this.mainTimer = 0;
        this.thumbTimer = 0;
        this.lastRenderedActiveCam = activeCamIndex;
        this.lastRenderedZoom = zoom;
        return;
      }

      // Render main active feed immediately on camera switch / zoom change,
      // or at ~15 FPS
      if (
        activeCamIndex !== this.lastRenderedActiveCam ||
        Math.abs(zoom - this.lastRenderedZoom) > 0.001 ||
        this.mainTimer >= MAIN_INTERVAL
      ) {
        this.applyZoom(activeCamIndex, zoom);
        this.applyFeedLighting(activeCamIndex, lights, isNight);
        this.renderMainFeed(renderer, scene, activeCamIndex, mainCanvas);
        this.mainTimer = 0;
        this.lastRenderedActiveCam = activeCamIndex;
        this.lastRenderedZoom = zoom;
      }

      // Refresh one thumbnail round-robin every THUMB_INTERVAL
      if (this.thumbTimer >= THUMB_INTERVAL && thumbCanvases.length > 0) {
        const idx = this.nextThumbIdx % this.entries.length;
        const thumbCanvas = thumbCanvases[idx];
        if (thumbCanvas) {
          this.applyZoom(idx, 1);
          this.applyFeedLighting(idx, lights, isNight);
          this.renderFeedToCanvas(
            renderer,
            scene,
            this.entries[idx].camera,
            this.thumbTarget,
            this.thumbPixelBuf,
            THUMB_WIDTH,
            THUMB_HEIGHT,
            thumbCanvas,
            true,
          );
        }
        this.nextThumbIdx = (idx + 1) % this.entries.length;
        this.thumbTimer = 0;
      }
    } finally {
      if (lights && savedLights) {
        this.restoreLights(lights, savedLights);
      }
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.autoUpdate = prevAutoUpdate;
    }
  }

  /**
   * Renders live 3D feeds directly into GPU WebGLRenderTarget textures bound to
   * the Control Room CCTV wall monitors (zero CPU readback, zero cost when outside).
   */
  updateWallMonitors(
    dt: number,
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    playerInControlRoom: boolean,
    computerOpen: boolean,
    lights?: SurveillanceLights,
    isNight = false,
  ): void {
    if (!playerInControlRoom || computerOpen || this.wallTargets.length === 0) {
      this.wallTimer = 0;
      return;
    }

    this.elapsed += dt;
    this.wallTimer += dt;

    for (const entry of this.entries) {
      const panAngle = Math.sin(this.elapsed * 0.45 + entry.phaseOffset) * 0.08;
      const cos = Math.cos(panAngle);
      const sin = Math.sin(panAngle);
      const rx = entry.baseOffset.x * cos - entry.baseOffset.z * sin;
      const rz = entry.baseOffset.x * sin + entry.baseOffset.z * cos;
      entry.camera.lookAt(
        entry.camera.position.x + rx,
        entry.baseLookAt.y,
        entry.camera.position.z + rz,
      );
    }

    const prevTarget = renderer.getRenderTarget();
    const prevAutoUpdate = renderer.shadowMap.autoUpdate;
    const savedLights = lights ? this.captureLights(lights) : null;
    // Hide meshes displaying wallTargets textures while rendering into wallTargets
    // to avoid WebGL framebuffer-texture feedback loops (GL_INVALID_OPERATION 1282).
    const screenMeshes = this.getWallScreenMeshes(scene);
    const savedVisibility = screenMeshes.map((m) => m.visible);
    for (const m of screenMeshes) {
      m.visible = false;
    }
    renderer.shadowMap.autoUpdate = false;

    try {
      if (!this.wallInitialized) {
        this.wallInitialized = true;
        for (let i = 0; i < this.wallTargets.length; i++) {
          this.applyZoom(i, 1);
          this.applyFeedLighting(i, lights, isNight);
          renderer.setRenderTarget(this.wallTargets[i]);
          renderer.clear();
          renderer.render(scene, this.entries[i].camera);
          this.wallRenderCount += 1;
        }
        this.wallTimer = 0;
        return;
      }

      if (this.wallTimer >= WALL_INTERVAL) {
        const idx = this.nextWallIdx % this.wallTargets.length;
        this.applyZoom(idx, 1);
        this.applyFeedLighting(idx, lights, isNight);
        renderer.setRenderTarget(this.wallTargets[idx]);
        renderer.clear();
        renderer.render(scene, this.entries[idx].camera);
        this.wallRenderCount += 1;
        this.nextWallIdx = (idx + 1) % this.wallTargets.length;
        this.wallTimer = 0;
      }
    } finally {
      for (let i = 0; i < screenMeshes.length; i++) {
        screenMeshes[i].visible = savedVisibility[i];
      }
      if (lights && savedLights) {
        this.restoreLights(lights, savedLights);
      }
      renderer.setRenderTarget(prevTarget);
      renderer.shadowMap.autoUpdate = prevAutoUpdate;
    }
  }

  private getWallScreenMeshes(scene: THREE.Scene): THREE.Mesh[] {
    const cached = this.wallScreenCache.get(scene);
    if (cached) return cached;
    const targetTextures = new Set<THREE.Texture>(this.wallTargets.map((rt) => rt.texture));
    const found: THREE.Mesh[] = [];
    scene.traverse((obj) => {
      if (!(obj instanceof THREE.Mesh)) return;
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        if (!mat) continue;
        const std = mat as THREE.MeshStandardMaterial;
        if (
          (std.map && targetTextures.has(std.map)) ||
          (std.emissiveMap && targetTextures.has(std.emissiveMap))
        ) {
          found.push(obj);
          break;
        }
      }
    });
    this.wallScreenCache.set(scene, found);
    return found;
  }

  dispose(): void {
    this.mainTarget.dispose();
    this.thumbTarget.dispose();
    for (const rt of this.wallTargets) {
      rt.dispose();
    }
  }

  private isOutdoorParkingFeed(feedIndex: number): boolean {
    const feed = SECURITY_CAMERA_FEEDS[feedIndex];
    if (!feed) return false;
    return feed.id === 'CAM 02' || feed.id === 'CAM 06' || feed.name.toLowerCase().includes('parking');
  }

  private captureLights(lights: SurveillanceLights): {
    hemiIntensity: number;
    sunIntensity: number;
    hemiColor: THREE.Color;
    hemiGroundColor: THREE.Color;
    sunColor: THREE.Color;
  } {
    return {
      hemiIntensity: lights.hemi.intensity,
      sunIntensity: lights.sun.intensity,
      hemiColor: lights.hemi.color.clone(),
      hemiGroundColor: lights.hemi.groundColor.clone(),
      sunColor: lights.sun.color.clone(),
    };
  }

  private restoreLights(
    lights: SurveillanceLights,
    saved: {
      hemiIntensity: number;
      sunIntensity: number;
      hemiColor: THREE.Color;
      hemiGroundColor: THREE.Color;
      sunColor: THREE.Color;
    },
  ): void {
    lights.hemi.intensity = saved.hemiIntensity;
    lights.sun.intensity = saved.sunIntensity;
    lights.hemi.color.copy(saved.hemiColor);
    lights.hemi.groundColor.copy(saved.hemiGroundColor);
    lights.sun.color.copy(saved.sunColor);
  }

  private applyFeedLighting(
    feedIndex: number,
    lights: SurveillanceLights | undefined,
    isNight: boolean,
  ): void {
    if (!lights) return;
    if (this.isOutdoorParkingFeed(feedIndex)) {
      if (!isNight) {
        lights.hemi.intensity = 1.05;
        lights.sun.intensity = 1.35;
        lights.hemi.color.setHex(0xe8f4ff);
        lights.hemi.groundColor.setHex(0x8a8278);
        lights.sun.color.setHex(0xfff8ec);
      } else {
        lights.hemi.intensity = 0.82;
        lights.sun.intensity = 0.78;
        lights.hemi.color.setHex(0x88b2f5);
        lights.hemi.groundColor.setHex(0x5a6e8c);
        lights.sun.color.setHex(0x9ecaff);
      }
      return;
    }

    lights.hemi.intensity = 0.96;
    lights.sun.intensity = 1.15;
    lights.hemi.color.setHex(0xe2f0ff);
    lights.hemi.groundColor.setHex(0x847a70);
    lights.sun.color.setHex(0xfff6e8);
  }

  /** Set one feed camera's FOV from a zoom multiplier (no-op if unchanged). */
  private applyZoom(camIndex: number, zoom: number): void {
    const entry = this.entries[camIndex] ?? this.entries[0];
    const fov = cctvZoomToFov(zoom);
    if (Math.abs(entry.camera.fov - fov) > 0.001) {
      entry.camera.fov = fov;
      entry.camera.updateProjectionMatrix();
    }
  }

  private renderMainFeed(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camIndex: number,
    canvas: HTMLCanvasElement,
  ): void {
    const entry = this.entries[camIndex] ?? this.entries[0];
    this.renderFeedToCanvas(
      renderer,
      scene,
      entry.camera,
      this.mainTarget,
      this.mainPixelBuf,
      MAIN_WIDTH,
      MAIN_HEIGHT,
      canvas,
      false,
    );
  }

  private renderFeedToCanvas(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    target: THREE.WebGLRenderTarget,
    pixelBuf: Uint8Array,
    width: number,
    height: number,
    canvas: HTMLCanvasElement,
    isThumb: boolean,
  ): void {
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.render(scene, camera);
    renderer.readRenderTargetPixels(target, 0, 0, width, height, pixelBuf);
    this.renderCount += 1;

    let imgData = isThumb ? this.thumbImageData : this.mainImageData;
    if (!imgData || imgData.width !== width || imgData.height !== height) {
      imgData = ctx.createImageData(width, height);
      if (isThumb) {
        this.thumbImageData = imgData;
      } else {
        this.mainImageData = imgData;
      }
    }

    const dst = imgData.data;
    const rowBytes = width * 4;
    // Flip Y from WebGL bottom-up origin to Canvas 2D top-down + convert linear to sRGB
    for (let y = 0; y < height; y++) {
      const srcRow = (height - 1 - y) * rowBytes;
      const dstRow = y * rowBytes;
      for (let x = 0; x < rowBytes; x += 4) {
        dst[dstRow + x] = LINEAR_TO_SRGB[pixelBuf[srcRow + x]];
        dst[dstRow + x + 1] = LINEAR_TO_SRGB[pixelBuf[srcRow + x + 1]];
        dst[dstRow + x + 2] = LINEAR_TO_SRGB[pixelBuf[srcRow + x + 2]];
        dst[dstRow + x + 3] = 255;
      }
    }

    ctx.putImageData(imgData, 0, 0);
  }
}
