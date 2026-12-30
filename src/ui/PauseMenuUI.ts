import { i18n } from '../i18n/LocalizationManager';

export interface PauseMenuHandlers {
  onResume: () => void;
  onMissions: () => void;
  onInventory: () => void;
  onMap: () => void;
  onSettings: () => void;
  onMainMenu: () => void;
}

/** Pause overlay with every spec button wired to a real action. */
export class PauseMenuUI {
  private readonly root: HTMLElement;
  private visible = false;
  private unsubLang: (() => void) | null = null;

  constructor(hudRoot: HTMLElement, handlers: PauseMenuHandlers) {
    this.root = document.createElement('div');
    this.root.id = 'pause-menu-layer';
    this.root.className = 'pause-menu-layer hidden';
    this.root.innerHTML = `
      <div class="pause-menu-card hud-panel">
        <h2 class="pause-menu-title" id="pause-menu-title"></h2>
        <div class="pause-menu-actions">
          <button type="button" class="hud-btn active" id="btn-pause-resume"></button>
          <button type="button" class="hud-btn" id="btn-pause-missions"></button>
          <button type="button" class="hud-btn" id="btn-pause-inventory"></button>
          <button type="button" class="hud-btn" id="btn-pause-map"></button>
          <button type="button" class="hud-btn" id="btn-pause-settings"></button>
          <button type="button" class="hud-btn" id="btn-pause-main"></button>
        </div>
      </div>
    `;
    hudRoot.appendChild(this.root);
    this.root.querySelector('#btn-pause-resume')!.addEventListener('click', () => handlers.onResume());
    this.root.querySelector('#btn-pause-missions')!.addEventListener('click', () => handlers.onMissions());
    this.root.querySelector('#btn-pause-inventory')!.addEventListener('click', () => handlers.onInventory());
    this.root.querySelector('#btn-pause-map')!.addEventListener('click', () => handlers.onMap());
    this.root.querySelector('#btn-pause-settings')!.addEventListener('click', () => handlers.onSettings());
    this.root.querySelector('#btn-pause-main')!.addEventListener('click', () => handlers.onMainMenu());
    this.refresh();
    this.unsubLang = i18n.onChange(() => this.refresh());
  }

  isVisible(): boolean {
    return this.visible;
  }

  show(): void {
    this.visible = true;
    this.root.classList.remove('hidden');
    this.refresh();
  }

  hide(): void {
    this.visible = false;
    this.root.classList.add('hidden');
  }

  dispose(): void {
    this.unsubLang?.();
    this.root.remove();
  }

  private refresh(): void {
    this.root.querySelector('#pause-menu-title')!.textContent = i18n.t('pause.title');
    this.root.querySelector('#btn-pause-resume')!.textContent = i18n.t('pause.resume');
    this.root.querySelector('#btn-pause-missions')!.textContent = i18n.t('pause.missions');
    this.root.querySelector('#btn-pause-inventory')!.textContent = i18n.t('pause.inventory');
    this.root.querySelector('#btn-pause-map')!.textContent = i18n.t('pause.map');
    this.root.querySelector('#btn-pause-settings')!.textContent = i18n.t('pause.settings');
    this.root.querySelector('#btn-pause-main')!.textContent = i18n.t('pause.mainMenu');
  }
}
