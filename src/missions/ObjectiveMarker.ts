import * as THREE from 'three';

export interface ScreenNavState {
  visible: boolean;
  offScreen: boolean;
  x: number;
  y: number;
  angleRad: number;
  distanceMeters: number;
  verticalHint: 'same' | 'up' | 'down';
}


/** HUD panels the objective marker must never overlap (fractions of viewport). */
export const MARKER_HUD_RECTS: ReadonlyArray<{
  x0: number; y0: number; x1: number; y1: number;
}> = [
  { x0: 0, y0: 0, x1: 0.31, y1: 0.15 }, // top-left controls
  { x0: 0.33, y0: 0, x1: 0.67, y1: 0.19 }, // top-centre objective
  { x0: 0.79, y0: 0, x1: 1, y1: 0.18 }, // top-right status
  { x0: 0.81, y0: 0.69, x1: 1, y1: 1 }, // minimap
  { x0: 0.46, y0: 0.92, x1: 0.83, y1: 1 }, // bottom controls
  { x0: 0, y0: 0.87, x1: 0.37, y1: 1 }, // bottom-left weapon
];

/**
 * Pushes a marker point (pixels) out of every HUD rect to the nearest
 * rect edge, keeping it inside the viewport. Pure/testable.
 */
export function clampMarkerToPlayArea(
  x: number,
  y: number,
  viewportW: number,
  viewportH: number,
): { x: number; y: number } {
  let px = Math.min(Math.max(x, 36), viewportW - 36);
  let py = Math.min(Math.max(y, 28), viewportH - 28);
  for (const r of MARKER_HUD_RECTS) {
    const rx0 = r.x0 * viewportW;
    const ry0 = r.y0 * viewportH;
    const rx1 = r.x1 * viewportW;
    const ry1 = r.y1 * viewportH;
    if (px <= rx0 || px >= rx1 || py <= ry0 || py >= ry1) continue;
    // Candidate exits; prefer pushing below top panels / above bottom
    // panels (keeps the marker near its screen edge), else sideways.
    const exits = [
      { x: px, y: ry1 + 24, cost: ry1 - py },
      { x: px, y: ry0 - 24, cost: py - ry0 },
      { x: rx0 - 40, y: py, cost: px - rx0 },
      { x: rx1 + 40, y: py, cost: rx1 - px },
    ].filter(
      (e) => e.x >= 36 && e.x <= viewportW - 36 && e.y >= 28 && e.y <= viewportH - 28,
    );
    exits.sort((a, b) => a.cost - b.cost);
    if (exits.length > 0) {
      px = exits[0].x;
      py = exits[0].y;
    }
  }
  return { x: px, y: py };
}

/**
 * World-space 3D objective beacon + screen-space directional indicator calculator.
 */
export class ObjectiveMarker {
  readonly group = new THREE.Group();
  private readonly diamond: THREE.Mesh;
  private readonly floorRing: THREE.Mesh;
  private targetPos: THREE.Vector3 | null = null;
  private animTime = 0;

  constructor() {
    this.group.name = 'ObjectiveMarker';
    this.group.visible = false;

    const diamondGeo = new THREE.OctahedronGeometry(0.28, 0);
    const diamondMat = new THREE.MeshStandardMaterial({
      color: 0xffda1a,
      emissive: 0xffda1a,
      emissiveIntensity: 0.75,
      roughness: 0.25,
      flatShading: true,
    });
    this.diamond = new THREE.Mesh(diamondGeo, diamondMat);
    this.diamond.position.y = 2.35;

    const ringGeo = new THREE.RingGeometry(0.55, 0.75, 24);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xffda1a,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.8,
    });
    this.floorRing = new THREE.Mesh(ringGeo, ringMat);
    this.floorRing.rotation.x = -Math.PI / 2;
    this.floorRing.position.y = 0.03;

    this.group.add(this.diamond, this.floorRing);
  }

  setTarget(pos: THREE.Vector3 | null): void {
    if (!pos) {
      this.targetPos = null;
      this.group.visible = false;
      return;
    }
    this.targetPos = pos.clone();
    this.group.position.set(pos.x, pos.y, pos.z);
    this.group.visible = true;
  }

  update(dt: number): void {
    if (!this.targetPos) return;
    this.animTime += dt * 3.0;
    this.diamond.position.y = 2.35 + Math.sin(this.animTime) * 0.22;
    this.diamond.rotation.y += dt * 2.2;
    const pulse = 1 + Math.sin(this.animTime * 1.4) * 0.12;
    this.floorRing.scale.setScalar(pulse);
  }

  computeScreenNav(
    camera: THREE.Camera,
    playerPos: THREE.Vector3,
    viewportW: number,
    viewportH: number,
  ): ScreenNavState {
    if (!this.targetPos || viewportW <= 0 || viewportH <= 0) {
      return {
        visible: false,
        offScreen: false,
        x: 0,
        y: 0,
        angleRad: 0,
        distanceMeters: 0,
        verticalHint: 'same',
      };
    }

    const dy = this.targetPos.y - playerPos.y;
    const verticalHint: 'same' | 'up' | 'down' = dy > 2.4 ? 'up' : dy < -2.4 ? 'down' : 'same';
    const dist = Math.hypot(
      this.targetPos.x - playerPos.x,
      this.targetPos.z - playerPos.z,
    );

    const projected = new THREE.Vector3(
      this.targetPos.x,
      this.targetPos.y + 1.8,
      this.targetPos.z,
    ).project(camera);

    const isBehind = projected.z > 1;
    let ndcX = projected.x;
    let ndcY = projected.y;

    if (isBehind) {
      ndcX = -ndcX;
      ndcY = -ndcY;
    }

    const onScreen =
      !isBehind && Math.abs(ndcX) <= 0.88 && Math.abs(ndcY) <= 0.85;

    if (onScreen) {
      const clamped = clampMarkerToPlayArea(
        (ndcX * 0.5 + 0.5) * viewportW,
        Math.max(70, (-ndcY * 0.5 + 0.5) * viewportH - 36),
        viewportW,
        viewportH,
      );
      return {
        visible: verticalHint !== 'same',
        offScreen: false,
        x: clamped.x,
        y: clamped.y,
        angleRad: 0,
        distanceMeters: dist,
        verticalHint,
      };
    }

    // Clamp to safe viewport border so the directional arrow points cleanly toward the objective
    const angle = Math.atan2(-ndcY, ndcX);
    const maxNdc = Math.max(Math.abs(ndcX), Math.abs(ndcY), 1e-4);
    const clampedNdcX = (ndcX / maxNdc) * 0.86;
    const clampedNdcY = (ndcY / maxNdc) * 0.78;

    const clamped = clampMarkerToPlayArea(
      (clampedNdcX * 0.5 + 0.5) * viewportW,
      (-clampedNdcY * 0.5 + 0.5) * viewportH,
      viewportW,
      viewportH,
    );
    return {
      visible: true,
      offScreen: true,
      x: clamped.x,
      y: clamped.y,
      angleRad: angle,
      distanceMeters: dist,
      verticalHint,
    };
  }
}
