import { i18n } from '../i18n/LocalizationManager';
import { drawWorldMap, type MinimapSnapshot } from './MinimapUI';

/** Full-screen map opened with M or from the pause menu. */
export class WorldMapUI {
  private readonly root: HTMLElement;
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D | null;
  private visible = false;
  private lastSnap: MinimapSnapshot | null = null;
  private unsubLang: (() => void) | null = null;
  private readonly onClose: () => void;

  constructor(hudRoot: HTMLElement, onClose: () => void) {
    this.onClose = onClose;
    this.root = document.createElement('div');
    this.root.id = 'world-map-layer';
    this.root.className = 'world-map-layer hidden';
    this.root.innerHTML = `
      <div class="world-map-card hud-panel">
        <div class="world-map-header">
          <h2 id="world-map-title"></h2>
          <button type="button" class="hud-btn" id="btn-world-map-close"></button>
        </div>
        <canvas id="world-map-canvas" width="520" height="520"></canvas>
      </div>
    `;
    hudRoot.appendChild(this.root);
    this.canvas = this.root.querySelector('#world-map-canvas')!;
    this.ctx = this.canvas.getContext('2d');
    this.root.querySelector('#btn-world-map-close')!.addEventListener('click', () => this.onClose());
    this.refresh();
    this.unsubLang = i18n.onChange(() => this.refresh());
  }

  isOpen(): boolean {
    return this.visible;
  }

  show(snap: MinimapSnapshot): void {
    this.visible = true;
    this.lastSnap = snap;
    this.root.classList.remove('hidden');
    this.refresh();
    this.redraw();
  }

  hide(): void {
    this.visible = false;
    this.root.classList.add('hidden');
  }

  update(snap: MinimapSnapshot): void {
    this.lastSnap = snap;
    if (this.visible) this.redraw();
  }

  dispose(): void {
    this.unsubLang?.();
    this.root.remove();
  }

  private redraw(): void {
    if (!this.ctx || !this.lastSnap) return;
    drawWorldMap(this.ctx, this.canvas.width, this.canvas.height, this.lastSnap, true);
  }

  private refresh(): void {
    this.root.querySelector('#world-map-title')!.textContent = i18n.t('map.title');
    this.root.querySelector('#btn-world-map-close')!.textContent = i18n.t('map.close');
  }
}
