import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Animated achievement unlock toast. */
export class AchievementToastUI {
  private readonly root: HTMLElement;
  private readonly kickerEl: HTMLElement;
  private readonly titleEl: HTMLElement;
  private readonly descEl: HTMLElement;
  private hideTimer = 0;
  private unsub: (() => void) | null = null;
  private unsubLang: (() => void) | null = null;
  private last: GameEvents['achievement:unlocked'] | null = null;

  constructor(hudRoot: HTMLElement, eventBus: EventBus<GameEvents>) {
    this.root = document.createElement('div');
    this.root.id = 'achievement-toast';
    this.root.className = 'achievement-toast hidden';
    this.root.innerHTML = `
      <div class="achievement-toast-kicker" id="achievement-toast-kicker"></div>
      <div class="achievement-toast-title" id="achievement-toast-title"></div>
      <div class="achievement-toast-desc" id="achievement-toast-desc"></div>
    `;
    hudRoot.appendChild(this.root);
    this.kickerEl = this.root.querySelector('#achievement-toast-kicker')!;
    this.titleEl = this.root.querySelector('#achievement-toast-title')!;
    this.descEl = this.root.querySelector('#achievement-toast-desc')!;
    this.refreshLabels();
    this.unsub = eventBus.on('achievement:unlocked', (payload) => this.show(payload));
    this.unsubLang = i18n.onChange(() => this.refreshLabels());
  }

  dispose(): void {
    window.clearTimeout(this.hideTimer);
    this.unsub?.();
    this.unsubLang?.();
    this.root.remove();
  }

  private show(payload: GameEvents['achievement:unlocked']): void {
    this.last = payload;
    this.refreshLabels();
    this.root.classList.remove('hidden');
    this.root.classList.remove('achievement-toast-play');
    void this.root.offsetWidth;
    this.root.classList.add('achievement-toast-play');
    window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.root.classList.add('hidden');
      this.root.classList.remove('achievement-toast-play');
    }, 3600);
  }

  private refreshLabels(): void {
    this.kickerEl.textContent = i18n.t('achievement.unlocked');
    if (this.last) {
      this.titleEl.innerHTML = escapeHtml(this.last.title);
      this.descEl.innerHTML = escapeHtml(this.last.description);
    }
  }
}
