import { i18n } from '../i18n/LocalizationManager';
import type { LanguageCode } from '../i18n/translations';

export interface OnboardingState {
  isSavedShift: boolean;
  missionOrdinal: number | null;
  missionTitle: string | null;
  shiftClockText: string;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Diegetic IKEA Security Employee Shift Punch-Card shown over the live 3D Control Room
 * on non-QA sessions. Lets the player toggle EN/HE immediately and clock in smoothly.
 */
export class OnboardingUI {
  private readonly container: HTMLElement;
  private readonly onClockIn: () => void;
  private open = false;
  private state: OnboardingState = {
    isSavedShift: false,
    missionOrdinal: 1,
    missionTitle: null,
    shiftClockText: '08:05',
  };
  private unsubLang?: () => void;

  constructor(hudRoot: HTMLElement, onClockIn: () => void) {
    this.onClockIn = onClockIn;
    this.container = document.createElement('div');
    this.container.id = 'onboarding-ui-layer';
    hudRoot.appendChild(this.container);
    this.render();
    this.unsubLang = i18n.onChange(() => this.render());
  }

  isOpen(): boolean {
    return this.open;
  }

  show(state: OnboardingState): void {
    this.state = state;
    this.open = true;
    this.render();
  }

  hide(): void {
    if (!this.open) return;
    this.open = false;
    const overlay = this.container.querySelector<HTMLElement>('#onboarding-overlay');
    overlay?.classList.add('hidden');
  }

  confirmClockIn(): boolean {
    if (!this.open) return false;
    this.hide();
    this.onClockIn();
    return true;
  }

  dispose(): void {
    this.unsubLang?.();
    this.container.remove();
  }

  private render(): void {
    const activeLang = i18n.getLanguage();
    const isSaved = this.state.isSavedShift;
    const shiftSummary = isSaved && this.state.missionOrdinal !== null
      ? `${i18n.t('mission.badge.active', { num: this.state.missionOrdinal })}${this.state.missionTitle ? ` · ${this.state.missionTitle}` : ''}`
      : i18n.t('onboarding.shiftNew');
    const ctaText = isSaved ? i18n.t('onboarding.resumeBtn') : i18n.t('onboarding.clockInBtn');
    const subtitle = isSaved ? i18n.t('onboarding.subtitleResume') : i18n.t('onboarding.subtitleNew');

    this.container.innerHTML = `
      <div class="onboarding-overlay ${this.open ? '' : 'hidden'}" id="onboarding-overlay" role="dialog" aria-label="${escapeHtml(i18n.t('hud.title'))}">
        <div class="punch-card" id="onboarding-punch-card">
          <div class="punch-card-stripe">
            <span class="punch-card-brand">${escapeHtml(i18n.t('hud.badge'))}</span>
            <span class="punch-card-sector">${escapeHtml(i18n.t('onboarding.sector'))}</span>
          </div>

          <div class="punch-card-body">
            <div class="punch-card-hole" aria-hidden="true"></div>
            <h1 class="punch-card-title">${escapeHtml(i18n.t('hud.title'))}</h1>
            <p class="punch-card-sub">${escapeHtml(subtitle)}</p>

            <div class="punch-card-ledger">
              <div class="punch-ledger-row">
                <span class="punch-ledger-key">${escapeHtml(i18n.t('onboarding.roleLabel'))}</span>
                <span class="punch-ledger-val">${escapeHtml(i18n.t('onboarding.roleValue'))}</span>
              </div>
              <div class="punch-ledger-row">
                <span class="punch-ledger-key">${escapeHtml(i18n.t('onboarding.timeLabel'))}</span>
                <span class="punch-ledger-val mono-ltr">${escapeHtml(this.state.shiftClockText)}</span>
              </div>
              <div class="punch-ledger-row">
                <span class="punch-ledger-key">${escapeHtml(i18n.t('onboarding.assignmentLabel'))}</span>
                <span class="punch-ledger-val">${escapeHtml(shiftSummary)}</span>
              </div>
            </div>

            <div class="punch-card-lang" role="group" aria-label="Language">
              <button type="button" class="punch-lang-btn ${activeLang === 'en' ? 'active' : ''}" data-onboard-lang="en">${escapeHtml(i18n.t('settings.lang.en'))}</button>
              <button type="button" class="punch-lang-btn ${activeLang === 'he' ? 'active' : ''}" data-onboard-lang="he">${escapeHtml(i18n.t('settings.lang.he'))}</button>
            </div>

            <div class="punch-card-keys">
              <span><kbd class="kbd-cap">WASD</kbd> ${escapeHtml(i18n.t('hud.controls.move'))}</span>
              <span><kbd class="kbd-cap">${escapeHtml(i18n.t('onboarding.mouseKey'))}</kbd> ${escapeHtml(i18n.t('onboarding.lookLabel'))}</span>
              <span><kbd class="kbd-cap">E</kbd> ${escapeHtml(i18n.t('hud.controls.interact'))}</span>
            </div>

            <button type="button" class="punch-clock-in-btn" id="btn-clock-in">
              <span>${escapeHtml(ctaText)}</span>
              <kbd class="kbd-cap kbd-on-blue">Enter</kbd>
            </button>
          </div>
        </div>
      </div>
    `;

    this.container.querySelectorAll<HTMLButtonElement>('[data-onboard-lang]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        const lang = btn.dataset.onboardLang as LanguageCode;
        i18n.setLanguage(lang);
        (e.currentTarget as HTMLButtonElement).blur?.();
      });
    });

    this.container.querySelector<HTMLButtonElement>('#btn-clock-in')?.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur?.();
      this.confirmClockIn();
    });
  }
}
