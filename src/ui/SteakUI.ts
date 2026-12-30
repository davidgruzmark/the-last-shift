import type { EventBus, GameEvents } from '../core/EventBus';
import { formatKeycapsHtml } from '../core/InputBindings';
import { i18n } from '../i18n/LocalizationManager';
import type { SteakMiniGame, SteakSnapshot } from '../minigames/SteakMiniGame';

/**
 * Bilingual EN/HE RTL kitchen prep ticket overlay for Steak Master:
 * crisp matte geometry, zero glow, keeping the center canvas clear on the 3D skillet.
 */
export class SteakUI {
  private readonly container: HTMLElement;
  private readonly steak: SteakMiniGame;
  private readonly unsubscribers: Array<() => void> = [];
  private latestSnapshot: SteakSnapshot;
  private cinematicActive = false;

  constructor(
    hudRoot: HTMLElement,
    eventBus: EventBus<GameEvents>,
    steak: SteakMiniGame,
  ) {
    this.steak = steak;
    this.latestSnapshot = steak.getSnapshot();

    this.container = document.createElement('div');
    this.container.id = 'steak-ui-layer';
    this.container.className = 'steak-ui-layer hidden';
    hudRoot.appendChild(this.container);

    this.unsubscribers.push(
      eventBus.on('steak:stateChanged', (snap) => {
        this.latestSnapshot = snap;
        this.render();
      }),
      eventBus.on('cinematic:stateChanged', ({ active, mode }) => {
        this.cinematicActive = active && mode === 'steak_eating';
        this.render();
      }),
      i18n.onChange(() => {
        this.render();
      }),
    );

    this.render();
  }

  dispose(): void {
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers.length = 0;
    this.container.remove();
  }

  private render(): void {
    const s = this.latestSnapshot;
    const shouldShow = s.visible && !this.cinematicActive;
    this.container.classList.toggle('hidden', !shouldShow);
    if (!shouldShow) return;

    const pct = Math.min(100, Math.max(0, ((s.temperatureC - 44) / (82 - 44)) * 100));
    const donenessLabel = i18n.t(`steak.doneness.${s.doneness}`);
    const targetLabel = i18n.t(`steak.doneness.${s.targetDoneness}`);
    const timeLeft = Math.max(0, Math.ceil(s.maxTimeSec - s.elapsedSec));
    const bottomPct = Math.min(100, Math.round((s.bottomSear / 0.9) * 100));
    const topPct = Math.min(100, Math.round((s.topSear / 0.9) * 100));

    const resultCard =
      s.phase === 'result'
        ? `
          <div class="kitchen-ticket steak-result-card ${s.won ? 'won' : 'lost'}" id="steak-result-card">
            <div class="steak-result-title" id="steak-result-title">
              ${s.won ? i18n.t('steak.winTitle') : i18n.t('steak.loseTitle')}
            </div>
            <div class="steak-result-sub" id="steak-result-sub">
              ${s.reasonKey ? i18n.t(s.reasonKey, { doneness: donenessLabel }) : donenessLabel}
            </div>
            <div class="steak-result-actions">
              <button type="button" class="steak-action-btn active" id="btn-steak-retry">${formatKeycapsHtml(i18n.t('steak.btn.retry'))}</button>
              <button type="button" class="steak-action-btn" id="btn-steak-leave">${formatKeycapsHtml(i18n.t('steak.btn.leave'))}</button>
            </div>
          </div>
        `
        : '';

    this.container.innerHTML = `
      <div class="kitchen-ticket steak-top-hud" id="steak-top-hud">
        <div class="steak-header-row">
          <span class="steak-title-tag">${i18n.t('steak.title')}</span>
          <span class="steak-target-pill" id="steak-target-pill">${i18n.t('steak.target')}: ${targetLabel}</span>
          <span class="steak-timer-pill mono-ltr" id="steak-timer-pill">${timeLeft}s</span>
        </div>

        <div class="steak-temp-row">
          <span class="steak-temp-num mono-ltr" id="steak-temp-num">${s.temperatureC.toFixed(1)}°C</span>
          <span class="steak-doneness-pill" id="steak-doneness-pill">${donenessLabel}</span>
        </div>

        <div class="steak-thermo-track" aria-label="Steak Thermometer">
          <div class="steak-zone zone-rare" title="${i18n.t('steak.doneness.rare')}">R</div>
          <div class="steak-zone zone-medrare" title="${i18n.t('steak.doneness.medium_rare')}">MR</div>
          <div class="steak-zone zone-med" title="${i18n.t('steak.doneness.medium')}">M</div>
          <div class="steak-zone zone-medwell" title="${i18n.t('steak.doneness.medium_well')}">MW</div>
          <div class="steak-zone zone-well" title="${i18n.t('steak.doneness.well_done')}">W</div>
          <div class="steak-thermo-needle" style="left: ${pct}%"></div>
        </div>

        <div class="steak-sear-row">
          <span>${i18n.t('steak.sideBottom')}: ${bottomPct}%</span>
          <span>${i18n.t('steak.sideTop')}: ${topPct}%</span>
          <span>${i18n.t('steak.flips')}: ${s.flips}</span>
        </div>
      </div>

      ${resultCard}

      <div class="hud-panel steak-controls-bar" id="steak-controls-bar">
        <button type="button" class="steak-action-btn" id="btn-steak-flip">${formatKeycapsHtml(i18n.t('steak.btn.flip'))}</button>
        <button type="button" class="steak-action-btn ${s.hasButter ? 'active' : ''}" id="btn-steak-butter">${formatKeycapsHtml(i18n.t('steak.btn.butter'))}</button>
        <button type="button" class="steak-action-btn ${s.hasGarlic ? 'active' : ''}" id="btn-steak-garlic">${formatKeycapsHtml(i18n.t('steak.btn.garlic'))}</button>
        <button type="button" class="steak-action-btn ${s.hasRosemary ? 'active' : ''}" id="btn-steak-rosemary">${formatKeycapsHtml(i18n.t('steak.btn.rosemary'))}</button>
        <button type="button" class="steak-action-btn serve-primary" id="btn-steak-serve">${formatKeycapsHtml(i18n.t('steak.btn.serve'))}</button>
        <button type="button" class="steak-action-btn" id="btn-steak-exit">${formatKeycapsHtml(i18n.t('steak.btn.leave'))}</button>
      </div>
    `;

    this.container.querySelector('#btn-steak-flip')?.addEventListener('click', () => {
      this.steak.flip();
    });
    this.container.querySelector('#btn-steak-butter')?.addEventListener('click', () => {
      this.steak.addButter();
    });
    this.container.querySelector('#btn-steak-garlic')?.addEventListener('click', () => {
      this.steak.addGarlic();
    });
    this.container.querySelector('#btn-steak-rosemary')?.addEventListener('click', () => {
      this.steak.addRosemary();
    });
    this.container.querySelector('#btn-steak-serve')?.addEventListener('click', () => {
      this.steak.serve();
    });
    this.container.querySelector('#btn-steak-exit')?.addEventListener('click', () => {
      this.steak.leave();
    });
    this.container.querySelector('#btn-steak-retry')?.addEventListener('click', () => {
      this.steak.retry();
    });
    this.container.querySelector('#btn-steak-leave')?.addEventListener('click', () => {
      this.steak.leave();
    });
  }
}
