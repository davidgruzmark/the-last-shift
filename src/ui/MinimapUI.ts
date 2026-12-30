import * as THREE from 'three';
import { WORLD_ZONES } from '../config/constants';
import { i18n } from '../i18n/LocalizationManager';

const MAP_MIN_X = -22;
const MAP_MAX_X = 82;
const MAP_MIN_Z = -48;
const MAP_MAX_Z = 114;

export interface MinimapSnapshot {
  player: THREE.Vector3;
  yaw: number;
  objective: THREE.Vector3 | null;
}

/** Corner minimap plus a shared world-to-canvas projection used by the full map. */
export class MinimapUI {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private visible = true;
  private unsubLang: (() => void) | null = null;

  constructor(hudRoot: HTMLElement) {
    this.root = document.createElement('div');
    this.root.id = 'minimap-layer';
    this.root.className = 'minimap-layer hud-panel';
    this.root.innerHTML = `
      <div class="minimap-label" id="minimap-label"></div>
      <canvas id="minimap-canvas" width="168" height="168"></canvas>
    `;
    hudRoot.appendChild(this.root);
    this.canvas = this.root.querySelector('#minimap-canvas')!;
    this.ctx = this.canvas.getContext('2d');
    this.refreshLabel();
    this.unsubLang = i18n.onChange(() => this.refreshLabel());
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle('hidden', !visible);
  }

  update(snap: MinimapSnapshot): void {
    if (!this.visible || !this.ctx) return;
    drawWorldMap(this.ctx, this.canvas.width, this.canvas.height, snap, false);
  }

  dispose(): void {
    this.unsubLang?.();
    this.root.remove();
  }

  private refreshLabel(): void {
    this.root.querySelector('#minimap-label')!.textContent = i18n.t('minimap.label');
  }
}

export function drawWorldMap(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  snap: MinimapSnapshot,
  detailed: boolean,
): void {
  ctx.clearRect(0, 0, width, height);
  ctx.fillStyle = '#132033';
  ctx.fillRect(0, 0, width, height);

  const project = (x: number, z: number): [number, number] => {
    const px = ((x - MAP_MIN_X) / (MAP_MAX_X - MAP_MIN_X)) * width;
    const py = ((z - MAP_MIN_Z) / (MAP_MAX_Z - MAP_MIN_Z)) * height;
    return [px, py];
  };

  const fillZone = (
    minX: number,
    maxX: number,
    minZ: number,
    maxZ: number,
    color: string,
  ): void => {
    const [x0, y0] = project(minX, minZ);
    const [x1, y1] = project(maxX, maxZ);
    ctx.fillStyle = color;
    ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
  };

  fillZone(WORLD_ZONES.warehouse.minX, WORLD_ZONES.warehouse.maxX, WORLD_ZONES.warehouse.minZ, WORLD_ZONES.warehouse.maxZ, '#3d4a3a');
  fillZone(WORLD_ZONES.showroom.minX, WORLD_ZONES.showroom.maxX, WORLD_ZONES.showroom.minZ, WORLD_ZONES.showroom.maxZ, '#2d4d73');
  fillZone(WORLD_ZONES.checkout.minX, WORLD_ZONES.checkout.maxX, WORLD_ZONES.checkout.minZ, WORLD_ZONES.checkout.maxZ, '#355f8a');
  fillZone(WORLD_ZONES.parkingLot.minX, WORLD_ZONES.parkingLot.maxX, WORLD_ZONES.parkingLot.minZ, WORLD_ZONES.parkingLot.maxZ, '#3a414c');
  fillZone(WORLD_ZONES.road.minX, WORLD_ZONES.road.maxX, WORLD_ZONES.road.minZ, WORLD_ZONES.road.maxZ, '#2a3038');
  fillZone(WORLD_ZONES.residential.minX, WORLD_ZONES.residential.maxX, WORLD_ZONES.residential.minZ, WORLD_ZONES.residential.maxZ, '#3f6a45');
  fillZone(WORLD_ZONES.home.minX, WORLD_ZONES.home.maxX, WORLD_ZONES.home.minZ, WORLD_ZONES.home.maxZ, '#8a5a3a');
  fillZone(WORLD_ZONES.controlRoom.minX, WORLD_ZONES.controlRoom.maxX, WORLD_ZONES.controlRoom.minZ, WORLD_ZONES.controlRoom.maxZ, '#1b2838');

  if (snap.objective) {
    const [ox, oy] = project(snap.objective.x, snap.objective.z);
    ctx.fillStyle = '#ffda1a';
    ctx.beginPath();
    ctx.arc(ox, oy, detailed ? 6 : 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  const [px, py] = project(snap.player.x, snap.player.z);
  ctx.save();
  ctx.translate(px, py);
  // Yaw 0 faces +Z (south). Map +Z is down the canvas, and canvas rotate() is clockwise.
  ctx.rotate(-snap.yaw);
  ctx.fillStyle = '#7dd3fc';
  ctx.beginPath();
  ctx.moveTo(0, detailed ? 9 : 6);
  ctx.lineTo(detailed ? 6 : 4, detailed ? -7 : -5);
  ctx.lineTo(detailed ? -6 : -4, detailed ? -7 : -5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
