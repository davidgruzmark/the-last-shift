import { i18n } from '../i18n/LocalizationManager';

export interface MainMenuHandlers {
  onNewGame: () => void;
  onContinue: () => void;
  onMissions: () => void;
  onCollection: () => void;
  onSettings: () => void;
}

/** Opening screen required by the spec: title, subtitle, and working menu buttons. */
export class MainMenuUI {
  private readonly root: HTMLElement;
  private readonly continueBtn: HTMLButtonElement;
  private visible = false;
  private continueEnabled = false;
  private unsubLang: (() => void) | null = null;

  constructor(hudRoot: HTMLElement, handlers: MainMenuHandlers) {
    this.root = document.createElement('div');
    this.root.id = 'main-menu-layer';
    this.root.className = 'main-menu-layer hidden';
    this.root.innerHTML = `
      <div class="main-menu-card hud-panel">
        <div class="main-menu-kicker" id="main-menu-kicker"></div>
        <h1 class="main-menu-title" id="main-menu-title"></h1>
        <p class="main-menu-subtitle" id="main-menu-subtitle"></p>
        <div class="main-menu-actions">
          <button type="button" class="hud-btn active" id="btn-menu-new"></button>
          <button type="button" class="hud-btn" id="btn-menu-continue"></button>
          <button type="button" class="hud-btn" id="btn-menu-missions"></button>
          <button type="button" class="hud-btn" id="btn-menu-collection"></button>
          <button type="button" class="hud-btn" id="btn-menu-settings"></button>
        </div>
      </div>
    `;
    hudRoot.appendChild(this.root);
    this.continueBtn = this.root.querySelector('#btn-menu-continue')!;
    this.root.querySelector('#btn-menu-new')!.addEventListener('click', () => handlers.onNewGame());
    this.continueBtn.addEventListener('click', () => {
      if (this.continueEnabled) handlers.onContinue();
    });
    this.root.querySelector('#btn-menu-missions')!.addEventListener('click', () => handlers.onMissions());
    this.root.querySelector('#btn-menu-collection')!.addEventListener('click', () => handlers.onCollection());
    this.root.querySelector('#btn-menu-settings')!.addEventListener('click', () => handlers.onSettings());
    this.refresh();
    this.unsubLang = i18n.onChange(() => this.refresh());
  }

  isVisible(): boolean {
    return this.visible;
  }

  show(continueEnabled: boolean): void {
    this.continueEnabled = continueEnabled;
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
    this.root.querySelector('#main-menu-kicker')!.textContent = i18n.t('hud.badge');
    this.root.querySelector('#main-menu-title')!.textContent = i18n.t('menu.title');
    this.root.querySelector('#main-menu-subtitle')!.textContent = i18n.t('menu.subtitle');
    this.root.querySelector('#btn-menu-new')!.textContent = i18n.t('menu.newGame');
    this.continueBtn.textContent = i18n.t('menu.continue');
    this.continueBtn.disabled = !this.continueEnabled;
    this.root.querySelector('#btn-menu-missions')!.textContent = i18n.t('menu.missions');
    this.root.querySelector('#btn-menu-collection')!.textContent = i18n.t('menu.collection');
    this.root.querySelector('#btn-menu-settings')!.textContent = i18n.t('menu.settings');
  }
}
