import { sfx } from '../audio/SoundEffects';
import { getFriendProfile, type FriendMemberId } from '../config/friendsProfiles';
import type { EventBus, GameEvents } from '../core/EventBus';
import { parseInteractionPrompt } from '../core/InputBindings';
import { i18n } from '../i18n/LocalizationManager';
import {
  SECURITY_CAMERA_FEEDS,
  type ComputerInteraction,
} from '../interaction/ComputerInteraction';
import type { MissionManager } from '../missions/MissionManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import type { PhoneManager } from './PhoneManager';

/** Format shift-clock seconds as HH:MM:SS, clamped to the 06:00-17:00 shift. */
export function formatCctvTimestamp(totalSeconds: number): string {
  const clamped = Math.max(6 * 3600, Math.min(17 * 3600, Math.floor(totalSeconds)));
  const hh = String(Math.floor(clamped / 3600)).padStart(2, '0');
  const mm = String(Math.floor((clamped % 3600) / 60)).padStart(2, '0');
  const ss = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}:${ss}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Renders and manages all Phase 3–6.2 interaction UI overlays:
 * - Interaction prompt pill
 * - NPC Dialogue panel
 * - IKEA Security OS computer terminal modal (4 live 3D camera feeds)
 * - Modern 9:19 smartphone messaging + Incoming Call overlay (Shiran & Work Alerts)
 * - Collectible & incoming-message notification toasts
 */
export class InteractionUI {
  private readonly container: HTMLElement;
  private readonly eventBus: EventBus<GameEvents>;
  private readonly dialogue: DialogueManager;
  private readonly computer: ComputerInteraction;
  private readonly phone: PhoneManager;
  private readonly missions?: MissionManager;

  private promptEl!: HTMLElement;
  private dialogueEl!: HTMLElement;
  private dialogueSpeakerEl!: HTMLElement;
  private dialogueTextEl!: HTMLElement;
  private dialogueProgressEl!: HTMLElement;
  private dialogueAutoAdvanceFillEl!: HTMLElement;
  private dialogueNextBtnEl!: HTMLButtonElement;
  private dialogueChoicesEl!: HTMLElement;
  private dialogueCloseBtnEl!: HTMLButtonElement;
  private cinematicBarTopEl!: HTMLElement;
  private cinematicBarBottomEl!: HTMLElement;
  private cinematicVignetteEl!: HTMLElement;
  private cinematicFadeEl!: HTMLElement;
  private cinematicActive = false;
  private terminalBadgeEl!: HTMLElement;
  private terminalTitleEl!: HTMLElement;
  private terminalCloseBtnEl!: HTMLButtonElement;
  private computerEl!: HTMLElement;
  private camTabsEl!: HTMLElement;
  private camFeedEl!: HTMLElement;
  private cctvMainCanvas!: HTMLCanvasElement;
  private cctvThumbCanvases: HTMLCanvasElement[] = [];
  private cctvScreenEl!: HTMLElement;
  private cctvLabelEl!: HTMLElement;
  private cctvStatusEl!: HTMLElement;
  private cctvTimestampEl!: HTMLElement;
  private cctvFeedTagEl!: HTMLElement;
  private cctvZoomOutBtnEl!: HTMLButtonElement;
  private cctvZoomInBtnEl!: HTMLButtonElement;
  private cctvZoomLabelEl!: HTMLElement;
  private cctvZoomHintEl!: HTMLElement;
  private cctvReplayBarEl!: HTMLElement;
  private cctvReplayCaptionEl!: HTMLElement;
  private cctvReplayProgressFillEl!: HTMLElement;
  private cctvReplaySkipBtnEl!: HTMLButtonElement;
  private cctvReplayActive = false;
  private cctvReplayZoom = 1;
  private readonly onSkipCctvReplay?: () => void;
  private phoneEl!: HTMLElement;
  private phoneTabShiranEl!: HTMLButtonElement;
  private phoneTabFriendsEl!: HTMLButtonElement;
  private phoneTabWorkEl!: HTMLButtonElement;
  private phoneAvatarEl!: HTMLElement;
  private phoneContactNameEl!: HTMLElement;
  private phoneContactStatusEl!: HTMLElement;
  private phoneClosePillEl!: HTMLButtonElement;
  private phoneMessagesEl!: HTMLElement;
  private phoneRequiredReplyEl!: HTMLElement;
  private phoneInputEl!: HTMLInputElement;
  private phoneTimeEl!: HTMLElement;
  private callOverlayEl!: HTMLElement;
  private toastStackEl!: HTMLElement;
  private lastRenderedMsgCount = 0;
  private lastRenderedThread = '';
  private unsubscribers: Array<() => void> = [];

  constructor(
    hudRoot: HTMLElement,
    eventBus: EventBus<GameEvents>,
    dialogue: DialogueManager,
    computer: ComputerInteraction,
    phone: PhoneManager,
    missions?: MissionManager,
    onSkipCctvReplay?: () => void,
  ) {
    this.container = document.createElement('div');
    this.container.id = 'interaction-ui-layer';
    hudRoot.appendChild(this.container);

    this.eventBus = eventBus;
    this.dialogue = dialogue;
    this.computer = computer;
    this.phone = phone;
    this.missions = missions;
    this.onSkipCctvReplay = onSkipCctvReplay;

    this.render();
    this.bindEvents();
  }

  dispose(): void {
    for (const unsub of this.unsubscribers) {
      unsub();
    }
    this.unsubscribers = [];
    this.container.parentElement?.classList.remove('cinematic-bars-active');
    this.container.remove();
  }

  private render(): void {
    this.container.innerHTML = `
      <div class="toast-stack" id="toast-stack"></div>

      <div class="cinematic-vignette" id="cinematic-vignette" aria-hidden="true"></div>
      <div class="cinematic-letterbox cinematic-letterbox-top hidden" id="cinematic-bar-top" aria-hidden="true"></div>
      <div class="cinematic-letterbox cinematic-letterbox-bottom hidden" id="cinematic-bar-bottom" aria-hidden="true"></div>
      <div class="cinematic-fade-curtain" id="cinematic-fade-curtain" aria-hidden="true"></div>

      <div class="hud-panel interaction-prompt hidden" id="interaction-prompt"></div>

      <div class="hud-panel dialogue-panel hidden" id="dialogue-panel" role="dialog" aria-label="NPC Dialogue">
        <div class="dialogue-header">
          <span class="dialogue-speaker" id="dialogue-speaker">EMPLOYEE</span>
          <span class="dialogue-progress" id="dialogue-progress" dir="ltr">1 / 3</span>
        </div>
        <div class="dialogue-text" id="dialogue-text"></div>
        <div class="dialogue-auto-advance-bar" id="dialogue-auto-advance-bar" aria-hidden="true">
          <div class="dialogue-auto-advance-fill" id="dialogue-auto-advance-fill"></div>
        </div>
        <div class="dialogue-choices hidden" id="dialogue-choices"></div>
        <div class="dialogue-actions">
          <button type="button" class="hud-btn active" id="btn-dialogue-next"></button>
          <button type="button" class="hud-btn" id="btn-dialogue-close"></button>
        </div>
      </div>

      <div class="modal-backdrop hidden" id="computer-modal" role="dialog" aria-label="Security Workstation">
        <div class="hud-panel computer-terminal">
          <div class="terminal-topbar">
            <div class="terminal-title">
              <span class="ikea-badge" id="terminal-badge"></span>
              <span id="terminal-title-text"></span>
            </div>
            <button type="button" class="hud-btn terminal-close-btn" id="btn-computer-close"></button>
          </div>
          <div class="terminal-body">
            <div class="terminal-sidebar" id="terminal-cam-tabs"></div>
            <div class="terminal-viewport" id="terminal-cam-feed"></div>
          </div>
        </div>
      </div>

      <div class="smartphone-shell hidden" id="phone-panel" role="dialog" aria-label="Kfir Smartphone">
        <div class="smartphone-btn-vol-up" aria-hidden="true"></div>
        <div class="smartphone-btn-vol-down" aria-hidden="true"></div>
        <div class="smartphone-btn-power" aria-hidden="true"></div>

        <div class="smartphone-bezel">
          <div class="smartphone-screen">
            <div class="smartphone-notch" aria-hidden="true">
              <span class="notch-speaker"></span>
              <span class="notch-camera"></span>
            </div>

            <div class="smartphone-statusbar">
              <span class="statusbar-time" id="phone-status-time">06:02</span>
              <div class="statusbar-icons" aria-hidden="true">
                <svg width="14" height="10" viewBox="0 0 14 10" fill="currentColor">
                  <rect x="0" y="7" width="2.2" height="3" rx="0.6" />
                  <rect x="3.6" y="5" width="2.2" height="5" rx="0.6" />
                  <rect x="7.2" y="2.5" width="2.2" height="7.5" rx="0.6" />
                  <rect x="10.8" y="0" width="2.2" height="10" rx="0.6" />
                </svg>
                <svg width="13" height="10" viewBox="0 0 16 12" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">
                  <path d="M1.5 4.2C5.2 1 10.8 1 14.5 4.2" />
                  <path d="M4.2 7C6.4 5 9.6 5 11.8 7" />
                  <circle cx="8" cy="10.2" r="1.1" fill="currentColor" stroke="none" />
                </svg>
                <span class="battery-pill">
                  <span class="battery-level"></span>
                </span>
              </div>
            </div>

            <div class="chat-app-header">
              <button type="button" class="chat-back-btn" id="btn-phone-close" title="Close Phone (P / Esc)">
                ‹
              </button>
              <div class="chat-avatar">
                <span id="phone-avatar-letter">S</span>
                <span class="chat-online-dot"></span>
              </div>
              <div class="chat-contact-meta">
                <div class="chat-contact-name" id="phone-contact-name"></div>
                <div class="chat-contact-status" id="phone-contact-status"></div>
              </div>
              <button type="button" class="chat-close-pill" id="btn-phone-close-pill"></button>
            </div>

            <div class="phone-thread-tabs" role="tablist" aria-label="Conversations">
              <button type="button" class="phone-thread-tab active" id="phone-tab-shiran" role="tab"></button>
              <button type="button" class="phone-thread-tab" id="phone-tab-friends" role="tab"></button>
              <button type="button" class="phone-thread-tab" id="phone-tab-work" role="tab"></button>
            </div>

            <div class="phone-call-overlay hidden" id="phone-call-overlay" role="region" aria-label="Incoming Call"></div>

            <div class="chat-thread" id="phone-messages"></div>
            <div class="phone-required-reply hidden" id="phone-required-reply"></div>

            <form class="chat-composer" id="phone-composer">
              <input
                type="text"
                class="chat-input"
                id="phone-input"
                maxlength="120"
                autocomplete="off"
              />
              <button type="submit" class="chat-send-btn" id="btn-phone-send" aria-label="Send message">
                ↑
              </button>
            </form>

            <div class="smartphone-home-indicator" aria-hidden="true"></div>
          </div>
        </div>
      </div>
    `;

    this.toastStackEl = this.container.querySelector('#toast-stack')!;
    this.cinematicVignetteEl = this.container.querySelector('#cinematic-vignette')!;
    this.cinematicBarTopEl = this.container.querySelector('#cinematic-bar-top')!;
    this.cinematicBarBottomEl = this.container.querySelector('#cinematic-bar-bottom')!;
    this.cinematicFadeEl = this.container.querySelector('#cinematic-fade-curtain')!;
    this.promptEl = this.container.querySelector('#interaction-prompt')!;
    this.dialogueEl = this.container.querySelector('#dialogue-panel')!;
    this.dialogueSpeakerEl = this.container.querySelector('#dialogue-speaker')!;
    this.dialogueTextEl = this.container.querySelector('#dialogue-text')!;
    this.dialogueProgressEl = this.container.querySelector('#dialogue-progress')!;
    this.dialogueAutoAdvanceFillEl = this.container.querySelector('#dialogue-auto-advance-fill')!;
    this.dialogueChoicesEl = this.container.querySelector('#dialogue-choices')!;
    this.dialogueNextBtnEl = this.container.querySelector('#btn-dialogue-next')!;
    this.dialogueCloseBtnEl = this.container.querySelector('#btn-dialogue-close')!;
    this.terminalBadgeEl = this.container.querySelector('#terminal-badge')!;
    this.terminalTitleEl = this.container.querySelector('#terminal-title-text')!;
    this.terminalCloseBtnEl = this.container.querySelector('#btn-computer-close')!;
    this.computerEl = this.container.querySelector('#computer-modal')!;
    this.camTabsEl = this.container.querySelector('#terminal-cam-tabs')!;
    this.camFeedEl = this.container.querySelector('#terminal-cam-feed')!;
    this.phoneEl = this.container.querySelector('#phone-panel')!;
    this.phoneTabShiranEl = this.container.querySelector('#phone-tab-shiran')!;
    this.phoneTabFriendsEl = this.container.querySelector('#phone-tab-friends')!;
    this.phoneTabWorkEl = this.container.querySelector('#phone-tab-work')!;
    this.phoneAvatarEl = this.container.querySelector('#phone-avatar-letter')!;
    this.phoneContactNameEl = this.container.querySelector('#phone-contact-name')!;
    this.phoneContactStatusEl = this.container.querySelector('#phone-contact-status')!;
    this.phoneClosePillEl = this.container.querySelector('#btn-phone-close-pill')!;
    this.phoneMessagesEl = this.container.querySelector('#phone-messages')!;
    this.phoneRequiredReplyEl = this.container.querySelector('#phone-required-reply')!;
    this.phoneInputEl = this.container.querySelector('#phone-input')!;
    this.phoneTimeEl = this.container.querySelector('#phone-status-time')!;
    this.callOverlayEl = this.container.querySelector('#phone-call-overlay')!;

    this.phoneTabShiranEl.addEventListener('click', () => {
      sfx.playUiTick();
      this.phone.setActiveThread('shiran');
    });
    this.phoneTabFriendsEl.addEventListener('click', () => {
      sfx.playUiTick();
      this.phone.setActiveThread('friends');
    });
    this.phoneTabWorkEl.addEventListener('click', () => {
      sfx.playUiTick();
      this.phone.setActiveThread('work');
    });

    this.container.addEventListener('keydown', (e) => {
      const replyOptions = this.phone.getRequiredShiranReplyOptions();
      if (this.phone.isOpen() && this.phone.getActiveThread() === 'shiran' && replyOptions.length > 0) {
        const replyIdx = Number(e.key) - 1;
        if (Number.isInteger(replyIdx) && replyOptions[replyIdx]) {
          e.preventDefault();
          e.stopPropagation();
          this.phone.sendRequiredShiranReply(replyOptions[replyIdx]);
          return;
        }
      }
      const choices = this.dialogue.getCurrentLine()?.choices;
      if (!choices?.length) return;
      const idx = Number(e.key) - 1;
      if (Number.isInteger(idx) && choices[idx]) {
        e.preventDefault();
        e.stopPropagation();
        this.dialogue.choose(choices[idx].id);
      }
    });
    this.dialogueNextBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur?.();
      this.dialogue.advance();
    });
    this.dialogueCloseBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur?.();
      this.dialogue.close();
    });
    this.terminalCloseBtnEl.addEventListener('click', () => this.computer.close());
    this.container.querySelector('#btn-phone-close')!.addEventListener('click', () => {
      this.phone.closePhone();
    });
    this.phoneClosePillEl.addEventListener('click', () => {
      this.phone.closePhone();
    });

    const composer = this.container.querySelector<HTMLFormElement>('#phone-composer')!;
    composer.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = this.phoneInputEl.value;
      if (this.phone.sendReply(text)) {
        this.phoneInputEl.value = '';
      }
    });

    this.phoneInputEl.addEventListener('keydown', (e) => {
      if (e.code !== 'Escape') {
        e.stopPropagation();
      }
    });

    this.initSurveillanceDom();
    this.syncStaticLabels();
    this.updateComputerSelection(0);
    this.renderPhoneMessages();
    this.renderCallOverlay();
    this.syncDialoguePhoneLayout();
  }

  getSurveillanceCanvases(): {
    main: HTMLCanvasElement;
    thumbs: readonly HTMLCanvasElement[];
  } {
    return {
      main: this.cctvMainCanvas,
      thumbs: this.cctvThumbCanvases,
    };
  }

  /**
   * Feed timestamp on the shift clock (06:00-17:00 schedule), never the
   * player's real wall-clock time. GameEngine passes the current shift
   * seconds — or the rewound replay timestamp while a replay runs.
   */
  updateSurveillanceClock(totalSeconds: number = 6 * 3600): void {
    this.cctvTimestampEl.textContent = formatCctvTimestamp(totalSeconds);
  }

  /**
   * Show/hide the CCTV replay chrome (caption, progress, skip button) and
   * swap the LIVE tag for REPLAY. Called by GameEngine while the Lior
   * break-in replay runs; pass null when it ends/skips/cancels.
   */
  setCctvReplayUi(
    state: {
      phase: 'rewinding' | 'playing';
      progress: number;
      captionKey: string;
      zoom?: number;
    } | null,
  ): void {
    this.cctvReplayActive = state !== null;
    this.cctvReplayZoom = state?.zoom ?? 1;
    this.updateZoomUi();
    this.cctvReplayBarEl.classList.toggle('hidden', state === null);
    this.cctvScreenEl.classList.toggle('cctv-rewinding', state?.phase === 'rewinding');
    this.cctvFeedTagEl.textContent = i18n.t(state ? 'cam.replayTag' : 'cam.liveFeed');
    if (state) {
      this.cctvReplayCaptionEl.textContent = i18n.t(state.captionKey);
      const pct = Math.max(0, Math.min(100, state.progress * 100));
      this.cctvReplayProgressFillEl.style.width = `${pct.toFixed(1)}%`;
    }
  }

  isCctvReplayUiActive(): boolean {
    return this.cctvReplayActive;
  }

  private updateZoomUi(): void {
    // During the replay the feed auto-zooms; the label shows the effective
    // magnification (auto-zoom x the player's own zoom step).
    const zoom = Math.min(6, this.cctvReplayZoom * this.computer.getZoom());
    this.cctvZoomLabelEl.textContent = `${zoom.toFixed(1)}×`;
    this.cctvZoomInBtnEl.disabled = !this.computer.canZoomIn();
    this.cctvZoomOutBtnEl.disabled = !this.computer.canZoomOut();
  }

  private syncDialoguePhoneLayout(): void {
    this.dialogueEl.classList.toggle('phone-open-shift', this.phone.isUiVisible());
  }

  private syncStaticLabels(): void {
    this.dialogueCloseBtnEl.textContent = i18n.t('dialogue.close');
    this.terminalBadgeEl.textContent = i18n.t('terminal.badge');
    this.terminalTitleEl.textContent = i18n.t('terminal.title');
    this.terminalCloseBtnEl.textContent = i18n.t('terminal.close');
    this.phoneClosePillEl.textContent = i18n.t('phone.close');
    this.cctvZoomHintEl.textContent = i18n.t('cam.zoomHint');
    this.cctvZoomInBtnEl.title = i18n.t('cam.zoomIn');
    this.cctvZoomOutBtnEl.title = i18n.t('cam.zoomOut');
    this.cctvReplaySkipBtnEl.textContent = i18n.t('cam.replay.skip');
    if (!this.cctvReplayActive) {
      this.cctvFeedTagEl.textContent = i18n.t('cam.liveFeed');
    }
    this.updateComputerSelection(this.computer.getActiveCamera());
  }

  private resolveSpeakerRole(speaker: string): 'kfir' | 'security' | 'suspect' | 'staff' {
    const s = speaker.toUpperCase();
    if (s.includes('KFIR') || s.includes('כפיר')) return 'kfir';
    if (
      s.includes('SHIFT') ||
      s.includes('AVI') ||
      s.includes('OMER') ||
      s.includes('SECURITY') ||
      s.includes('מנהל') ||
      s.includes('אבי') ||
      s.includes('עומר') ||
      s.includes('אבטחה')
    ) {
      return 'security';
    }
    if (s.includes('SUSPECT') || s.includes('INTRUDER') || s.includes('חשוד') || s.includes('פורץ')) {
      return 'suspect';
    }
    return 'staff';
  }

  private syncCinematicLetterboxes(active: boolean): void {
    this.cinematicBarTopEl?.classList.toggle('hidden', !active);
    this.cinematicBarBottomEl?.classList.toggle('hidden', !active);
    this.cinematicVignetteEl?.classList.toggle('active', active);
    this.container.parentElement?.classList.toggle('cinematic-bars-active', active);
  }

  private bindEvents(): void {
    this.unsubscribers.push(
      this.eventBus.on('interaction:promptChanged', ({ prompt }) => {
        if (prompt) {
          const parsed = parseInteractionPrompt(prompt);
          this.promptEl.classList.toggle('is-warning', parsed.tone === 'warning');
          this.promptEl.textContent = prompt;
          this.promptEl.innerHTML = parsed.key
            ? `<kbd class="prompt-keycap">${escapeHtml(parsed.key)}</kbd><span class="prompt-action">${escapeHtml(parsed.action)}</span>`
            : `<span class="prompt-action">${escapeHtml(parsed.action)}</span>`;
          this.promptEl.classList.remove('hidden');
        } else {
          this.promptEl.classList.add('hidden');
        }
      }),
      this.eventBus.on('dialogue:changed', (payload) => {
        this.dialogueEl.classList.toggle('hidden', !payload.active);
        this.syncDialoguePhoneLayout();
        this.syncCinematicLetterboxes(payload.active || this.cinematicActive);
        if (payload.active) {
          this.dialogueEl.setAttribute('data-speaker-role', this.resolveSpeakerRole(payload.speaker));
          const isRadio = payload.channel === 'radio';
          this.dialogueEl.classList.toggle('dialogue-radio', isRadio);
          this.dialogueSpeakerEl.textContent = isRadio
            ? `📻 ${payload.speaker} · ${i18n.t('dialogue.radioTag')}`
            : payload.speaker;
          this.dialogueTextEl.textContent = payload.text;
          const choices = payload.choices ?? [];
          this.dialogueChoicesEl.classList.toggle('hidden', choices.length === 0);
          this.dialogueNextBtnEl.classList.toggle('hidden', choices.length > 0);
          this.dialogueChoicesEl.innerHTML = choices
            .map(
              (choice, i) =>
                `<button type="button" class="hud-btn dialogue-choice-btn" data-choice-id="${escapeHtml(choice.id)}"><kbd class="kbd-cap">${i + 1}</kbd><span>${escapeHtml(choice.text)}</span></button>`,
            )
            .join('');
          this.dialogueChoicesEl
            .querySelectorAll<HTMLButtonElement>('[data-choice-id]')
            .forEach((btn) => {
              btn.addEventListener('click', () => {
                btn.blur?.();
                sfx.playUiTick();
                this.dialogue.choose(btn.dataset.choiceId ?? '');
              });
            });
          this.dialogueProgressEl.textContent = `${payload.index + 1} / ${payload.total}`;
          const nextRaw =
            payload.index + 1 < payload.total ? i18n.t('dialogue.next') : i18n.t('dialogue.finish');
          this.dialogueNextBtnEl.textContent = nextRaw;
          this.dialogueNextBtnEl.innerHTML = escapeHtml(nextRaw).replace(
            /\(E\)/,
            '<kbd class="kbd-cap kbd-on-blue">E</kbd>',
          );
          const closeRaw = i18n.t('dialogue.close');
          this.dialogueCloseBtnEl.textContent = closeRaw;
          this.dialogueCloseBtnEl.innerHTML = escapeHtml(closeRaw).replace(
            /\(Esc\)/,
            '<kbd class="kbd-cap">Esc</kbd>',
          );
          this.dialogueTextEl.classList.remove('dialogue-line-enter');
          void this.dialogueTextEl.offsetWidth;
          this.dialogueTextEl.classList.add('dialogue-line-enter');
        } else {
          if (this.dialogueAutoAdvanceFillEl) {
            this.dialogueAutoAdvanceFillEl.style.width = '0%';
          }
        }
      }),
      this.eventBus.on('dialogue:progress', ({ progress }) => {
        if (this.dialogueAutoAdvanceFillEl) {
          this.dialogueAutoAdvanceFillEl.style.width = `${Math.min(100, Math.max(0, progress * 100))}%`;
        }
      }),
      this.eventBus.on('cinematic:stateChanged', ({ active }) => {
        this.cinematicActive = active;
        this.syncCinematicLetterboxes(this.dialogue.isActive() || this.cinematicActive);
      }),
      this.eventBus.on('cinematic:fadeChanged', ({ opacity, durationSec }) => {
        if (!this.cinematicFadeEl) return;
        this.cinematicFadeEl.style.transitionDuration = durationSec > 0 ? `${durationSec}s` : '0s';
        this.cinematicFadeEl.style.opacity = String(Math.max(0, Math.min(1, opacity)));
      }),
      this.eventBus.on('computer:changed', ({ open, activeCam }) => {
        this.computerEl.classList.toggle('hidden', !open);
        if (open) {
          this.updateComputerSelection(activeCam);
          this.updateSurveillanceClock();
        }
      }),
      this.eventBus.on('mission:stateChanged', () => {
        if (this.computer.isOpen()) {
          this.updateComputerSelection(this.computer.getActiveCamera());
        }
      }),
      this.eventBus.on('phone:changed', ({ open, latestNotification }) => {
        this.phoneEl.classList.toggle('hidden', !open || !this.phone.isUiVisible());
        this.syncDialoguePhoneLayout();
        this.updateStatusClock();
        this.renderPhoneMessages();
        this.renderCallOverlay();
        if (latestNotification && !open && !this.phone.isUiSuppressed()) {
          this.showToast(
            i18n.t('phone.toast.newMessage', { sender: latestNotification.sender }),
            latestNotification.text,
            'phone',
          );
        }
      }),
      this.eventBus.on('phone:callChanged', () => {
        this.phoneEl.classList.toggle('hidden', !this.phone.isUiVisible());
        this.syncDialoguePhoneLayout();
        this.renderCallOverlay();
      }),
      this.eventBus.on('collectible:collected', ({ id, name }) => {
        const isGear = id === 'keycard-spare';
        const title = isGear ? i18n.t('toast.gearCollected') : i18n.t('toast.archiveAdded');
        this.showToast(title, name, 'collectible');
      }),
      i18n.onChange(() => {
        this.syncStaticLabels();
        this.renderPhoneMessages();
        this.renderCallOverlay();
      }),
    );
  }

  private updateStatusClock(): void {
    const messages = this.phone.getMessages();
    const last = messages[messages.length - 1];
    this.phoneTimeEl.textContent = last ? last.time : '06:02';
  }

  private initSurveillanceDom(): void {
    this.camTabsEl.innerHTML = SECURITY_CAMERA_FEEDS.map(
      (cam, idx) => `
        <button type="button" class="terminal-cam-btn" data-cam="${idx}">
          <canvas class="cctv-thumb-canvas" width="160" height="90"></canvas>
          <div class="terminal-cam-meta">
            <kbd class="kbd-cap mono-ltr">${idx + 1}</kbd>
            <span class="cam-dot" style="background:${cam.accent}"></span>
            <span class="cam-tab-label">${escapeHtml(cam.id)} · ${escapeHtml(i18n.t(`cam.${idx}.name`))}</span>
            <span class="cam-breach-tag hidden"></span>
          </div>
        </button>
      `,
    ).join('');

    this.cctvThumbCanvases = Array.from(
      this.camTabsEl.querySelectorAll<HTMLCanvasElement>('.cctv-thumb-canvas'),
    );

    this.camTabsEl.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
      btn.addEventListener('click', () => {
        sfx.playUiTick();
        const idx = Number(btn.dataset.cam);
        this.computer.selectCamera(idx);
      });
    });

    this.camFeedEl.innerHTML = `
      <div class="cctv-feed-screen" id="cctv-screen">
        <canvas class="cctv-main-canvas" id="cctv-main-canvas" width="384" height="216"></canvas>
        <div class="cctv-scanlines" aria-hidden="true"></div>
        <div class="cctv-feed-header">
          <span><span class="cctv-rec">● REC</span> <span id="cctv-label"></span></span>
          <span id="cctv-timestamp">06:02:00</span>
        </div>
        <div class="cctv-feed-footer">
          <span id="cctv-status"></span>
          <span id="cctv-feed-tag">LIVE 3D FEED</span>
        </div>
      </div>
      <div class="cctv-controls">
        <button type="button" class="hud-btn cctv-zoom-btn" id="btn-cctv-zoom-out" aria-label="Zoom out">−</button>
        <span class="cctv-zoom-label" id="cctv-zoom-label">1.0×</span>
        <button type="button" class="hud-btn cctv-zoom-btn" id="btn-cctv-zoom-in" aria-label="Zoom in">+</button>
        <span class="cctv-zoom-hint" id="cctv-zoom-hint"></span>
      </div>
      <div class="cctv-replay-bar hidden" id="cctv-replay-bar">
        <span class="cctv-replay-caption" id="cctv-replay-caption"></span>
        <div class="cctv-replay-progress" aria-hidden="true">
          <div class="cctv-replay-progress-fill" id="cctv-replay-progress-fill"></div>
        </div>
        <button type="button" class="hud-btn cctv-replay-skip-btn" id="btn-cctv-replay-skip"></button>
      </div>
    `;

    this.cctvScreenEl = this.camFeedEl.querySelector('#cctv-screen')!;
    this.cctvMainCanvas = this.camFeedEl.querySelector('#cctv-main-canvas')!;
    this.cctvLabelEl = this.camFeedEl.querySelector('#cctv-label')!;
    this.cctvStatusEl = this.camFeedEl.querySelector('#cctv-status')!;
    this.cctvTimestampEl = this.camFeedEl.querySelector('#cctv-timestamp')!;
    this.cctvFeedTagEl = this.camFeedEl.querySelector('#cctv-feed-tag')!;
    this.cctvZoomOutBtnEl = this.camFeedEl.querySelector('#btn-cctv-zoom-out')!;
    this.cctvZoomInBtnEl = this.camFeedEl.querySelector('#btn-cctv-zoom-in')!;
    this.cctvZoomLabelEl = this.camFeedEl.querySelector('#cctv-zoom-label')!;
    this.cctvZoomHintEl = this.camFeedEl.querySelector('#cctv-zoom-hint')!;
    this.cctvReplayBarEl = this.camFeedEl.querySelector('#cctv-replay-bar')!;
    this.cctvReplayCaptionEl = this.camFeedEl.querySelector('#cctv-replay-caption')!;
    this.cctvReplayProgressFillEl = this.camFeedEl.querySelector('#cctv-replay-progress-fill')!;
    this.cctvReplaySkipBtnEl = this.camFeedEl.querySelector('#btn-cctv-replay-skip')!;

    this.cctvZoomInBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur?.();
      sfx.playUiTick();
      this.computer.zoomIn();
    });
    this.cctvZoomOutBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur?.();
      sfx.playUiTick();
      this.computer.zoomOut();
    });
    this.cctvReplaySkipBtnEl.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur?.();
      sfx.playUiTick();
      this.onSkipCctvReplay?.();
    });
    // Mouse wheel over the feed zooms, like a real CCTV viewer.
    this.cctvScreenEl.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if (e.deltaY < 0) this.computer.zoomIn();
        else if (e.deltaY > 0) this.computer.zoomOut();
      },
      { passive: false },
    );
  }

  private updateComputerSelection(activeCam: number): void {
    this.updateZoomUi();
    const activeObj = this.missions?.getActiveObjective();
    const isM8Sweep =
      this.missions?.getActiveMission()?.id === 'mission-08' && activeObj?.id === 'm8-cctv-sweep';
    const requiredCams = activeObj?.requiredCamIndices ?? [];
    const inspectedCams = this.missions?.getInspectedCamIndices() ?? [];

    this.camTabsEl.querySelectorAll<HTMLButtonElement>('[data-cam]').forEach((btn) => {
      const idx = Number(btn.dataset.cam);
      btn.classList.toggle('active', idx === activeCam);
      const isReq = isM8Sweep && requiredCams.includes(idx);
      const isInspected = isReq && inspectedCams.includes(idx);
      btn.classList.toggle('breach-alert', isReq && !isInspected);
      btn.classList.toggle('breach-verified', isReq && isInspected);
      const tagEl = btn.querySelector<HTMLElement>('.cam-breach-tag');
      if (tagEl) {
        tagEl.classList.toggle('hidden', !isReq);
        if (isReq) {
          tagEl.textContent = isInspected
            ? i18n.t('cam.breachVerified')
            : i18n.t('cam.breachAlert');
        }
      }
      const cam = SECURITY_CAMERA_FEEDS[idx];
      const lbl = btn.querySelector('.cam-tab-label');
      if (cam && lbl) {
        lbl.textContent = `${cam.id} · ${i18n.t(`cam.${idx}.name`)}`;
      }
    });

    const cam = SECURITY_CAMERA_FEEDS[activeCam] ?? SECURITY_CAMERA_FEEDS[0];
    const camIdx = SECURITY_CAMERA_FEEDS.indexOf(cam);
    const resolvedIdx = camIdx >= 0 ? camIdx : 0;
    const isBreachCam = isM8Sweep && requiredCams.includes(resolvedIdx);
    const isBreachDone = isBreachCam && inspectedCams.includes(resolvedIdx);
    this.cctvScreenEl.style.setProperty(
      '--cam-accent',
      isBreachCam ? (isBreachDone ? '#2ecc71' : '#ef4444') : cam.accent,
    );
    this.cctvLabelEl.textContent = i18n.t(`cam.${resolvedIdx}.label`);
    if (isBreachCam) {
      const breachStatus = isBreachDone
        ? i18n.t('cam.breachVerified')
        : i18n.t('cam.breachAlert');
      this.cctvStatusEl.textContent = `${i18n.t(`cam.${resolvedIdx}.location`)} · ${breachStatus}`;
    } else {
      this.cctvStatusEl.textContent = `${i18n.t(`cam.${resolvedIdx}.location`)} · ${i18n.t(`cam.${resolvedIdx}.status`)}`;
    }
  }

  private renderPhoneMessages(): void {
    const activeThread = this.phone.getActiveThread();
    const isShiran = activeThread === 'shiran';
    const isFriends = activeThread === 'friends';

    this.phoneTabShiranEl.classList.toggle('active', isShiran);
    this.phoneTabFriendsEl.classList.toggle('active', isFriends);
    this.phoneTabWorkEl.classList.toggle('active', activeThread === 'work');

    const shiranUnread = this.phone.getUnreadCount('shiran');
    this.phoneTabShiranEl.innerHTML = `${escapeHtml(i18n.t('phone.tab.shiran'))} <span class="phone-tab-badge ${shiranUnread <= 0 ? 'hidden' : ''}" id="phone-shiran-unread">${shiranUnread}</span>`;

    const friendsUnread = this.phone.getUnreadCount('friends');
    this.phoneTabFriendsEl.innerHTML = `${escapeHtml(i18n.t('phone.tab.friends'))} <span class="phone-tab-badge ${friendsUnread <= 0 ? 'hidden' : ''}" id="phone-friends-unread">${friendsUnread}</span>`;

    const workUnread = this.phone.getUnreadCount('work');
    this.phoneTabWorkEl.innerHTML = `${escapeHtml(i18n.t('phone.tab.work'))} <span class="phone-tab-badge ${workUnread <= 0 ? 'hidden' : ''}" id="phone-work-unread">${workUnread}</span>`;

    this.phoneAvatarEl.textContent = isShiran
      ? i18n.isRtl()
        ? 'ש'
        : 'S'
      : isFriends
        ? i18n.isRtl()
          ? 'ח'
          : 'G'
        : i18n.isRtl()
          ? 'א'
          : 'I';
    this.phoneContactNameEl.textContent = isShiran
      ? i18n.t('phone.contact.shiranName')
      : isFriends
        ? i18n.t('phone.contact.friendsName')
        : i18n.t('phone.contact.workName');
    this.phoneContactStatusEl.textContent = isShiran
      ? i18n.t('phone.contact.shiranStatus')
      : isFriends
        ? i18n.t('phone.contact.friendsStatus')
        : i18n.t('phone.contact.workStatus');
    this.phoneInputEl.placeholder = isShiran
      ? i18n.t('phone.placeholder.shiran')
      : isFriends
        ? i18n.t('phone.placeholder.friends')
        : i18n.t('phone.placeholder.work');

    const messages = this.phone.getMessages(activeThread);
    if (messages.length === 0) {
      this.phoneMessagesEl.innerHTML = `<div class="chat-day-divider">${escapeHtml(i18n.t('phone.empty'))}</div>`;
      this.lastRenderedMsgCount = 0;
      this.lastRenderedThread = activeThread;
      this.renderRequiredShiranReply(isShiran);
      return;
    }

    const sameThread = this.lastRenderedThread === activeThread;
    const shouldAnimateLast = sameThread && messages.length > this.lastRenderedMsgCount;
    this.lastRenderedMsgCount = messages.length;
    this.lastRenderedThread = activeThread;

    const bubblesHtml = messages
      .map((m, i) => {
        const isOut = m.direction === 'outgoing';
        const animateClass = shouldAnimateLast && i === messages.length - 1 ? 'msg-pop-in' : '';
        const profile = m.senderId ? getFriendProfile(m.senderId as FriendMemberId) : undefined;
        const senderColorStyle = profile ? ` style="color: ${escapeHtml(profile.bubbleColor)}"` : '';
        const senderLabel =
          !isOut && !isShiran
            ? `<div class="chat-sender-tag"${senderColorStyle}>${escapeHtml(m.sender)}</div>`
            : '';
        return `
          <div class="chat-row ${isOut ? 'chat-row-out' : 'chat-row-in'} ${animateClass}">
            <div class="chat-bubble ${isOut ? 'chat-bubble-out' : 'chat-bubble-in'}">
              ${senderLabel}
              <div class="chat-bubble-text">${escapeHtml(m.text)}</div>
              <div class="chat-bubble-meta">
                <span>${escapeHtml(m.time)}</span>
                ${isOut ? '<span class="chat-ticks">✓✓</span>' : ''}
              </div>
            </div>
          </div>
        `;
      })
      .join('');

    this.phoneMessagesEl.innerHTML = `<div class="chat-day-divider">${escapeHtml(i18n.t('phone.today'))}</div>${bubblesHtml}`;
    this.phoneMessagesEl.scrollTop = this.phoneMessagesEl.scrollHeight;
    this.renderRequiredShiranReply(isShiran);
  }

  private renderRequiredShiranReply(isShiran: boolean): void {
    const options = isShiran ? this.phone.getRequiredShiranReplyOptions() : [];
    if (options.length === 0) {
      this.phoneRequiredReplyEl.classList.add('hidden');
      this.phoneRequiredReplyEl.innerHTML = '';
      return;
    }
    this.phoneRequiredReplyEl.classList.remove('hidden');
    this.phoneRequiredReplyEl.innerHTML = `
      <div class="phone-required-reply-title">${escapeHtml(i18n.t('phone.requiredReply'))}</div>
      ${options
        .map(
          (key, i) => `<button type="button" class="phone-required-reply-btn" data-reply-key="${escapeHtml(key)}"><kbd>${i + 1}</kbd><span>${escapeHtml(i18n.t(key))}</span></button>`,
        )
        .join('')}
    `;
    this.phoneRequiredReplyEl
      .querySelectorAll<HTMLButtonElement>('.phone-required-reply-btn')
      .forEach((btn) => {
        btn.addEventListener('click', () => {
          sfx.playUiTick();
          if (btn.dataset.replyKey) this.phone.sendRequiredShiranReply(btn.dataset.replyKey);
        });
      });
  }

  private renderCallOverlay(): void {
    const call = this.phone.getActiveCall();
    if (!call) {
      this.callOverlayEl.classList.add('hidden');
      this.callOverlayEl.innerHTML = '';
      this.phoneEl.classList.remove('phone-call-mode');
      return;
    }

    this.callOverlayEl.classList.remove('hidden');
    this.phoneEl.classList.add('phone-call-mode');
    const isRinging = call.status === 'ringing';
    const statusLabel = isRinging ? i18n.t('call.ringing') : i18n.t('call.connected');
    const avatarChar = call.callerName.slice(0, 1).toUpperCase();
    const hint = isRinging
      ? `${i18n.t('call.answerHint')} · ${i18n.t('call.declineHint')}`
      : i18n.t('call.hangupHint');

    this.callOverlayEl.innerHTML = `
      <div class="phone-call-card">
        <div class="phone-call-status">${escapeHtml(statusLabel)}</div>
        <div class="phone-call-avatar">${escapeHtml(avatarChar)}</div>
        <div class="phone-call-caller">${escapeHtml(call.callerName)}</div>
        <div class="phone-call-sub">${escapeHtml(call.subtitle)}</div>
        <div class="phone-call-hint">${escapeHtml(hint)}</div>
        <div class="phone-call-actions">
          ${
            isRinging
              ? `
                <button type="button" class="call-action-btn call-btn-answer" id="btn-call-answer">${escapeHtml(i18n.t('call.answer'))}</button>
                <button type="button" class="call-action-btn call-btn-decline" id="btn-call-decline">${escapeHtml(i18n.t('call.decline'))}</button>
              `
              : `
                <button type="button" class="call-action-btn call-btn-decline" id="btn-call-hangup">${escapeHtml(i18n.t('call.hangup'))}</button>
              `
          }
        </div>
      </div>
    `;

    this.callOverlayEl.querySelector('#btn-call-answer')?.addEventListener('click', () => {
      this.phone.answerCall();
    });
    this.callOverlayEl.querySelector('#btn-call-decline')?.addEventListener('click', () => {
      this.phone.declineCall();
    });
    this.callOverlayEl.querySelector('#btn-call-hangup')?.addEventListener('click', () => {
      this.phone.endCall();
    });
  }

  private showToast(title: string, body: string, kind: 'phone' | 'collectible'): void {
    const toast = document.createElement('div');
    toast.className = `hud-panel hud-toast hud-toast-${kind}`;
    toast.innerHTML = `
      <div class="hud-toast-title">${escapeHtml(title)}</div>
      <div class="hud-toast-body">${escapeHtml(body)}</div>
    `;
    this.toastStackEl.appendChild(toast);
    window.setTimeout(() => {
      toast.classList.add('fade-out');
      window.setTimeout(() => toast.remove(), 280);
    }, 3600);
  }
}
