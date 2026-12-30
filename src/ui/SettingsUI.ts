import { sfx } from '../audio/SoundEffects';
import { GRAPHICS_PRESETS, type GraphicsQuality } from '../config/graphicsPresets';
import type { EventBus, GameEvents } from '../core/EventBus';
import { CONTROL_REFERENCE_ROWS } from '../core/InputBindings';
import { i18n } from '../i18n/LocalizationManager';
import type { LanguageCode } from '../i18n/translations';
import type { AimControlMode } from '../weapons/WeaponController';
import type { TimeOfDay } from '../world/DayNightSystem';

const TIME_STORAGE_KEY = 'kfir_time_of_day';
const AIM_MODE_STORAGE_KEY = 'kfir_aim_mode';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Matte industrial Security Operations Settings ledger with live EN/HE switching,
 * graphics/sky/aim toggles, and a canonical Controls Reference section.
 */
export class SettingsUI {
  private readonly container: HTMLElement;
  private readonly modalEl: HTMLElement;
  private readonly eventBus: EventBus<GameEvents>;
  private readonly onStateChange: () => void;

  private open = false;
  private activeQuality: GraphicsQuality;
  private activeTimeOfDay: TimeOfDay;
  private activeAimMode: AimControlMode;
  private unsubscribers: Array<() => void> = [];

  constructor(
    hudRoot: HTMLElement,
    eventBus: EventBus<GameEvents>,
    initialQuality: GraphicsQuality,
    onStateChange: () => void,
  ) {
    this.container = document.createElement('div');
    this.container.id = 'settings-ui-layer';
    hudRoot.appendChild(this.container);

    this.eventBus = eventBus;
    this.activeQuality = initialQuality;
    this.activeTimeOfDay = this.loadSavedTimeOfDay();
    this.activeAimMode = this.loadSavedAimMode();
    this.onStateChange = onStateChange;

    this.render();
    this.modalEl = this.container.querySelector('#settings-modal')!;
    this.unsubscribers.push(
      i18n.onChange(() => {
        this.render();
      }),
      this.eventBus.on('graphics:changed', ({ quality }) => {
        this.activeQuality = quality;
        this.syncButtons();
      }),
      this.eventBus.on('timeOfDay:changed', ({ mode }) => {
        this.activeTimeOfDay = mode;
        this.syncButtons();
      }),
      this.eventBus.on('aimMode:changed', ({ mode }) => {
        this.activeAimMode = mode;
        this.syncButtons();
      }),
    );
  }

  getTimeOfDay(): TimeOfDay {
    return this.activeTimeOfDay;
  }

  getAimMode(): AimControlMode {
    return this.activeAimMode;
  }

  private loadSavedAimMode(): AimControlMode {
    try {
      const saved =
        typeof localStorage !== 'undefined' ? localStorage.getItem(AIM_MODE_STORAGE_KEY) : null;
      return saved === 'hold' ? 'hold' : 'toggle';
    } catch {
      return 'toggle';
    }
  }

  private loadSavedTimeOfDay(): TimeOfDay {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(TIME_STORAGE_KEY) : null;
      return saved === 'night' ? 'night' : 'day';
    } catch {
      return 'day';
    }
  }

  isOpen(): boolean {
    return this.open;
  }

  openModal(): void {
    this.open = true;
    this.modalEl.classList.remove('hidden');
    this.syncButtons();
    this.onStateChange();
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.modalEl.classList.add('hidden');
    this.onStateChange();
  }

  toggle(): boolean {
    if (this.open) {
      this.close();
    } else {
      this.openModal();
    }
    return this.open;
  }

  dispose(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
    this.container.remove();
  }

  private renderControlsReferenceHtml(): string {
    return CONTROL_REFERENCE_ROWS.map(
      (row) => `
        <div class="controls-ref-row">
          <span class="controls-ref-label">${escapeHtml(i18n.t(row.labelKey))}</span>
          <kbd class="kbd-cap mono-ltr">${escapeHtml(row.keys)}</kbd>
        </div>
      `,
    ).join('');
  }

  private render(): void {
    const wasOpen = this.open;
    const isFullscreen =
      typeof document !== 'undefined' && Boolean(document.fullscreenElement);

    this.container.innerHTML = `
      <div class="modal-backdrop ${wasOpen ? '' : 'hidden'}" id="settings-modal" role="dialog" aria-label="${escapeHtml(i18n.t('settings.title'))}">
        <div class="ops-ledger settings-card">
          <div class="ops-ledger-header">
            <div>
              <div class="ops-ledger-tag">${escapeHtml(i18n.t('settings.tag'))}</div>
              <h2 class="ops-ledger-title">${escapeHtml(i18n.t('settings.title'))}</h2>
            </div>
            <button type="button" class="ops-close-btn" id="btn-settings-close">${escapeHtml(i18n.t('settings.close'))}</button>
          </div>

          <div class="ops-ledger-row">
            <div class="ops-row-meta">
              <div class="settings-label">${escapeHtml(i18n.t('settings.languageTitle'))}</div>
              <p class="settings-desc">${escapeHtml(i18n.t('settings.languageDesc'))}</p>
            </div>
            <div class="ops-seg-group">
              <button type="button" class="ops-seg-btn" id="btn-lang-en" data-lang="en">
                ${escapeHtml(i18n.t('settings.lang.en'))}
              </button>
              <button type="button" class="ops-seg-btn" id="btn-lang-he" data-lang="he">
                ${escapeHtml(i18n.t('settings.lang.he'))}
              </button>
            </div>
          </div>

          <div class="ops-ledger-row">
            <div class="ops-row-meta">
              <div class="settings-label">${escapeHtml(i18n.t('settings.graphicsTitle'))}</div>
            </div>
            <div class="ops-seg-group">
              ${(['low', 'medium', 'high'] as const)
                .map(
                  (q) => `
                  <button type="button" class="ops-seg-btn" data-settings-quality="${q}">
                    ${escapeHtml(i18n.t(`settings.graphics.${q}`))}
                  </button>
                `,
                )
                .join('')}
            </div>
          </div>

          <div class="ops-ledger-row">
            <div class="ops-row-meta">
              <div class="settings-label">${escapeHtml(i18n.t('settings.timeOfDayTitle'))}</div>
            </div>
            <div class="ops-seg-group">
              <button type="button" class="ops-seg-btn" id="btn-time-day" data-time-of-day="day">
                ${escapeHtml(i18n.t('settings.timeOfDay.day'))}
              </button>
              <button type="button" class="ops-seg-btn" id="btn-time-night" data-time-of-day="night">
                ${escapeHtml(i18n.t('settings.timeOfDay.night'))}
              </button>
            </div>
          </div>

          <div class="ops-ledger-row">
            <div class="ops-row-meta">
              <div class="settings-label">${escapeHtml(i18n.t('settings.aimModeTitle'))}</div>
              <p class="settings-desc">${escapeHtml(i18n.t('settings.aimModeDesc'))}</p>
            </div>
            <div class="ops-seg-group">
              <button type="button" class="ops-seg-btn" id="btn-aim-toggle" data-aim-mode="toggle">
                ${escapeHtml(i18n.t('settings.aimMode.toggle'))}
              </button>
              <button type="button" class="ops-seg-btn" id="btn-aim-hold" data-aim-mode="hold">
                ${escapeHtml(i18n.t('settings.aimMode.hold'))}
              </button>
            </div>
          </div>

          <div class="ops-ledger-row">
            <div class="ops-row-meta">
              <div class="settings-label">${escapeHtml(i18n.t('settings.displayTitle'))}</div>
            </div>
            <div class="ops-seg-group">
              <button type="button" class="ops-seg-btn" id="btn-settings-fullscreen">
                ${escapeHtml(isFullscreen ? i18n.t('hud.btn.exitFullscreen') : i18n.t('hud.btn.fullscreen'))}
              </button>
              <button type="button" class="ops-seg-btn ops-seg-danger" id="btn-settings-reset-save">
                ${escapeHtml(i18n.t('settings.resetSave'))}
              </button>
            </div>
          </div>

          <div class="ops-controls-section">
            <div class="ops-controls-heading">${escapeHtml(i18n.t('controls.ref.heading'))}</div>
            <div class="controls-ref-grid">
              ${this.renderControlsReferenceHtml()}
            </div>
          </div>
        </div>
      </div>
    `;

    (this as unknown as { modalEl: HTMLElement }).modalEl =
      this.container.querySelector('#settings-modal')!;

    this.container.querySelector('#btn-settings-close')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur?.();
      sfx.playUiTick();
      this.close();
    });

    this.container.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playUiTick();
        const lang = btn.dataset.lang as LanguageCode;
        i18n.setLanguage(lang);
      });
    });

    this.container
      .querySelectorAll<HTMLButtonElement>('[data-settings-quality]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          const quality = btn.dataset.settingsQuality as GraphicsQuality;
          if (GRAPHICS_PRESETS[quality]) {
            sfx.playUiTick();
            this.activeQuality = quality;
            this.eventBus.emit('graphics:changed', { quality });
            this.syncButtons();
          }
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('[data-time-of-day]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          sfx.playUiTick();
          const mode = btn.dataset.timeOfDay === 'night' ? 'night' : 'day';
          this.activeTimeOfDay = mode;
          try {
            if (typeof localStorage !== 'undefined') localStorage.setItem(TIME_STORAGE_KEY, mode);
          } catch {
            // ignore storage errors
          }
          this.eventBus.emit('timeOfDay:changed', { mode });
          this.syncButtons();
        });
      });

    this.container
      .querySelectorAll<HTMLButtonElement>('[data-aim-mode]')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          sfx.playUiTick();
          const mode: AimControlMode = btn.dataset.aimMode === 'hold' ? 'hold' : 'toggle';
          this.activeAimMode = mode;
          try {
            if (typeof localStorage !== 'undefined') localStorage.setItem(AIM_MODE_STORAGE_KEY, mode);
          } catch {
            // ignore storage errors
          }
          this.eventBus.emit('aimMode:changed', { mode });
          this.syncButtons();
        });
      });

    this.container
      .querySelector('#btn-settings-fullscreen')!
      .addEventListener('click', (e) => {
        (e.currentTarget as HTMLButtonElement).blur?.();
        sfx.playUiTick();
        if (!document.fullscreenElement) {
          void document.documentElement.requestFullscreen?.().catch(() => {});
        } else {
          void document.exitFullscreen?.().catch(() => {});
        }
      });

    this.container
      .querySelector('#btn-settings-reset-save')!
      .addEventListener('click', (e) => {
        (e.currentTarget as HTMLButtonElement).blur?.();
        sfx.playUiTick();
        this.eventBus.emit('save:reset', {});
        this.close();
      });

    this.syncButtons();
  }

  private syncButtons(): void {
    const activeLang = i18n.getLanguage();
    this.container.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.lang === activeLang);
    });
    this.container
      .querySelectorAll<HTMLButtonElement>('[data-settings-quality]')
      .forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.settingsQuality === this.activeQuality);
      });
    this.container
      .querySelectorAll<HTMLButtonElement>('[data-time-of-day]')
      .forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.timeOfDay === this.activeTimeOfDay);
      });
    this.container
      .querySelectorAll<HTMLButtonElement>('[data-aim-mode]')
      .forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.aimMode === this.activeAimMode);
      });
  }
}
