import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';

/**
 * Full-screen HOME SWEET HOME cards: mission complete, IKEA Security ring, THE END.
 */
export class EndingUI {
  private readonly root: HTMLElement;
  private readonly cardEl: HTMLElement;
  private unsubLang: (() => void) | null = null;
  private mode: 'hidden' | 'complete' | 'call' | 'end' = 'hidden';

  constructor(hudRoot: HTMLElement, eventBus: EventBus<GameEvents>) {
    this.root = document.createElement('div');
    this.root.id = 'ending-ui-layer';
    this.root.className = 'ending-overlay hidden';
    this.root.innerHTML = `
      <div class="ending-card" id="ending-card">
        <div class="ending-kicker" id="ending-kicker"></div>
        <h2 class="ending-title" id="ending-title"></h2>
        <p class="ending-sub" id="ending-sub"></p>
      </div>
    `;
    hudRoot.appendChild(this.root);
    this.cardEl = this.root.querySelector('#ending-card')!;
    this.unsubLang = i18n.onChange(() => this.refresh());
    eventBus.on('language:changed', () => this.refresh());
  }

  showComplete(): void {
    this.mode = 'complete';
    this.refresh();
  }

  showCall(): void {
    this.mode = 'call';
    this.refresh();
  }

  showTheEnd(): void {
    this.mode = 'end';
    this.refresh();
  }

  hide(): void {
    this.mode = 'hidden';
    this.refresh();
  }

  isVisible(): boolean {
    return this.mode !== 'hidden';
  }

  dispose(): void {
    this.unsubLang?.();
    this.root.remove();
  }

  private refresh(): void {
    this.root.classList.toggle('hidden', this.mode === 'hidden');
    this.root.classList.toggle('ending-black', this.mode === 'end');
    this.cardEl.classList.toggle('hidden', this.mode === 'hidden');
    const kicker = this.root.querySelector('#ending-kicker')!;
    const title = this.root.querySelector('#ending-title')!;
    const sub = this.root.querySelector('#ending-sub')!;
    if (this.mode === 'complete') {
      kicker.textContent = i18n.t('ending.missionCompleted');
      title.textContent = i18n.t('ending.survived');
      sub.textContent = i18n.t('ending.respect');
    } else if (this.mode === 'call') {
      kicker.textContent = i18n.t('ending.incoming');
      title.textContent = i18n.t('call.ikeaSecurity.caller');
      // No subtitle on the final card (the urgent-line text was cut).
      sub.textContent = '';
    } else if (this.mode === 'end') {
      kicker.textContent = '';
      title.textContent = i18n.t('ending.theEnd');
      sub.textContent = i18n.t('ending.pressEsc');
    }
  }
}
