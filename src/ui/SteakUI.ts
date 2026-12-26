import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { SteakMiniGame, SteakSnapshot } from '../minigames/SteakMiniGame';

/**
 * Bilingual EN/HE RTL overlay HUD for M07 Steak Master:
 * keeps center canvas clear on the 3D skillet while displaying thermometer gauge,
 * 5 doneness zones, sear balance bars, ingredients, and click + keyboard controls.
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
          <div class="hud-panel steak-result-card ${s.won ? 'won' : 'lost'}" id="steak-result-card">
            <div class="steak-result-title" id="steak-result-title">
              ${s.won ? i18n.t('steak.winTitle') : i18n.t('steak.loseTitle')}
            </div>
            <div class="steak-result-sub" id="steak-result-sub">
              ${s.reasonKey ? i18n.t(s.reasonKey, { doneness: donenessLabel }) : donenessLabel}
            </div>
            <div class="steak-result-actions">
              <button type="button" class="hud-btn active" id="btn-steak-retry">${i18n.t('steak.btn.retry')}</button>
              <button type="button" class="hud-btn" id="btn-steak-leave">${i18n.t('steak.btn.leave')}</button>
            </div>
          </div>
        `
        : '';

    this.container.innerHTML = `
      <div class="hud-panel steak-top-hud" id="steak-top-hud">
        <div class="steak-header-row">
          <span class="steak-title-tag">${i18n.t('steak.title')}</span>
          <span class="steak-target-pill" id="steak-target-pill">${i18n.t('steak.target')}: ${targetLabel}</span>
          <span class="steak-timer-pill" id="steak-timer-pill">${timeLeft}s</span>
        </div>

        <div class="steak-temp-row">
          <span class="steak-temp-num" id="steak-temp-num">${s.temperatureC.toFixed(1)}°C</span>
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
        <button type="button" class="hud-btn" id="btn-steak-flip">${i18n.t('steak.btn.flip')}</button>
        <button type="button" class="hud-btn ${s.hasButter ? 'active' : ''}" id="btn-steak-butter">${i18n.t('steak.btn.butter')}</button>
        <button type="button" class="hud-btn ${s.hasGarlic ? 'active' : ''}" id="btn-steak-garlic">${i18n.t('steak.btn.garlic')}</button>
        <button type="button" class="hud-btn ${s.hasRosemary ? 'active' : ''}" id="btn-steak-rosemary">${i18n.t('steak.btn.rosemary')}</button>
        <button type="button" class="hud-btn active" id="btn-steak-serve">${i18n.t('steak.btn.serve')}</button>
        <button type="button" class="hud-btn" id="btn-steak-exit">${i18n.t('steak.btn.leave')}</button>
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
