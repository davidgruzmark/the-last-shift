import type { EventBus, GameEvents } from '../core/EventBus';
import { formatKeycapsHtml } from '../core/InputBindings';
import { i18n } from '../i18n/LocalizationManager';

/**
 * Minimal architectural firearm HUD: dynamic crosshair (only when drawn) and
 * bottom-right pistol ammo strip with segmented pips and active aim-mode keycaps.
 */
export class WeaponHUD {
  private readonly container: HTMLElement;
  private readonly crosshairEl: HTMLElement;
  private readonly badgeEl: HTMLElement;
  private readonly eventBus: EventBus<GameEvents>;
  private readonly unsubscribers: Array<() => void> = [];

  private latestState: GameEvents['weapon:stateChanged'] = {
    drawn: false,
    state: 'holstered',
    ammo: 12,
    magSize: 12,
    reloading: false,
    aiming: false,
    hitMarker: false,
  };

  constructor(hudRoot: HTMLElement, eventBus: EventBus<GameEvents>) {
    this.eventBus = eventBus;
    this.container = document.createElement('div');
    this.container.id = 'weapon-hud-layer';
    this.container.innerHTML = `
      <div class="weapon-crosshair hidden" id="weapon-crosshair" aria-hidden="true">
        <span class="cross-pip cross-top"></span>
        <span class="cross-pip cross-bottom"></span>
        <span class="cross-pip cross-left"></span>
        <span class="cross-pip cross-right"></span>
        <span class="cross-dot"></span>
      </div>
      <div class="hud-panel weapon-badge hidden" id="weapon-badge">
        <div class="weapon-badge-header">
          <span class="weapon-name" id="weapon-name-label"></span>
          <span class="weapon-ammo mono-ltr" id="weapon-ammo-label"></span>
        </div>
        <div class="weapon-pips" id="weapon-pips" aria-hidden="true"></div>
        <div class="weapon-sub" id="weapon-sub-label"></div>
      </div>
    `;
    hudRoot.appendChild(this.container);

    this.crosshairEl = this.container.querySelector('#weapon-crosshair')!;
    this.badgeEl = this.container.querySelector('#weapon-badge')!;

    this.unsubscribers.push(
      this.eventBus.on('weapon:stateChanged', (state) => {
        this.latestState = state;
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
    const s = this.latestState;
    this.crosshairEl.classList.toggle('hidden', !s.drawn);
    this.crosshairEl.classList.toggle('aiming', s.aiming);
    this.crosshairEl.classList.toggle('hit', s.hitMarker);
    this.crosshairEl.classList.toggle('firing', s.state === 'firing');
    this.badgeEl.classList.toggle('hidden', !s.drawn);

    const nameEl = this.badgeEl.querySelector('#weapon-name-label')!;
    const ammoEl = this.badgeEl.querySelector('#weapon-ammo-label')!;
    const pipsEl = this.badgeEl.querySelector('#weapon-pips')!;
    const subEl = this.badgeEl.querySelector('#weapon-sub-label')!;

    nameEl.textContent = i18n.t('weapon.pistol');
    ammoEl.textContent = s.reloading ? i18n.t('weapon.reloading') : `${s.ammo}/${s.magSize}`;

    const total = Math.max(1, s.magSize);
    pipsEl.innerHTML = Array.from({ length: total }, (_, idx) => {
      const filled = !s.reloading && idx < s.ammo;
      return `<span class="weapon-pip${filled ? ' filled' : ''}"></span>`;
    }).join('');

    subEl.innerHTML = formatKeycapsHtml(i18n.t('weapon.controls'));
  }
}
