import type { EventBus, GameEvents } from '../core/EventBus';
import { formatKeycapsHtml } from '../core/InputBindings';
import { i18n } from '../i18n/LocalizationManager';
import {
  formatMissionBadgeText,
  formatMissionBannerTitle,
  formatMissionModalTitle,
} from '../missions/MissionDefinitions';
import type { MissionManager } from '../missions/MissionManager';
import type { ScreenNavState } from '../missions/ObjectiveMarker';

export interface TutorialHintMeta {
  stepIndex?: number;
  stepTotal?: number;
  moveDone?: boolean;
  lookDone?: boolean;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

const NAV_CHEVRON_SVG = `<svg class="nav-arrow" width="11" height="11" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true"><polygon points="2,1 11,6 2,11 4.5,6"/></svg>`;

/**
 * Renders the Active Mission HUD strip, IKEA-manual tutorial card,
 * flat mission notification banners, directional navigation indicator,
 * and Shift Incident Clearance Slip completion modal.
 */
export class MissionUI {
  private readonly container: HTMLElement;
  private readonly eventBus: EventBus<GameEvents>;
  private readonly missions: MissionManager;

  private trackerEl!: HTMLElement;
  private missionBadgeEl!: HTMLElement;
  private missionTestPillEl!: HTMLElement;
  private missionTitleEl!: HTMLElement;
  private objectiveTextEl!: HTMLElement;
  private moneyBadgeEl!: HTMLElement;
  private tutorialHintEl!: HTMLElement;
  private bannerEl!: HTMLElement;
  private navIndicatorEl!: HTMLElement;
  private completionModalEl!: HTMLElement;
  private completionTitleEl!: HTMLElement;
  private completionMsgEl!: HTMLElement;
  private completionRewardsEl!: HTMLElement;
  private bannerTimer = 0;
  private moneyBumpTimer = 0;
  private objectiveTickTimer = 0;
  private lastMoney = 0;
  private lastObjectiveText = '';
  private suppressObjectiveBanners = false;
  private lastTutorialHint: string | null = null;
  private lastTutorialMetaKey = '';
  private lastBanner: GameEvents['mission:notification'] | null = null;
  private lastModalPayload: GameEvents['mission:completionModal'] | null = null;
  private unsubscribers: Array<() => void> = [];

  constructor(hudRoot: HTMLElement, eventBus: EventBus<GameEvents>, missions: MissionManager) {
    this.container = document.createElement('div');
    this.container.id = 'mission-ui-layer';
    hudRoot.appendChild(this.container);

    this.eventBus = eventBus;
    this.missions = missions;

    this.render();
    this.bindEvents();
  }

  setTutorialHint(text: string | null, meta?: TutorialHintMeta): void {
    const normalized = text && text.trim().length > 0 ? text : null;
    const metaKey = meta
      ? `${meta.stepIndex ?? ''}-${meta.stepTotal ?? ''}-${meta.moveDone ? 1 : 0}-${meta.lookDone ? 1 : 0}`
      : '';
    if (normalized === this.lastTutorialHint && metaKey === this.lastTutorialMetaKey) return;
    this.lastTutorialHint = normalized;
    this.lastTutorialMetaKey = metaKey;

    if (!normalized) {
      this.tutorialHintEl.textContent = '';
      this.tutorialHintEl.innerHTML = '';
      this.tutorialHintEl.classList.add('hidden');
      return;
    }

    const stepBadge =
      meta?.stepIndex && meta?.stepTotal
        ? `<span class="tut-step-tag mono-ltr">${meta.stepIndex}/${meta.stepTotal}</span>`
        : `<span class="tut-step-tag">${escapeHtml(i18n.t('onboarding.tipTag'))}</span>`;

    const checkRow =
      meta?.moveDone !== undefined || meta?.lookDone !== undefined
        ? `<span class="tut-checks">
             <span class="tut-check${meta.moveDone ? ' done' : ''}">${meta.moveDone ? '✓' : '·'} ${escapeHtml(i18n.t('hud.controls.move'))}</span>
             <span class="tut-check${meta.lookDone ? ' done' : ''}">${meta.lookDone ? '✓' : '·'} ${escapeHtml(i18n.t('onboarding.lookLabel'))}</span>
           </span>`
        : '';

    this.tutorialHintEl.textContent = normalized;
    this.tutorialHintEl.innerHTML = `${stepBadge}<span class="tut-body">${formatKeycapsHtml(normalized)}</span>${checkRow}`;
    this.tutorialHintEl.classList.remove('hidden');
  }

  updateNavigation(nav: ScreenNavState): void {
    if (!nav.visible) {
      this.navIndicatorEl.classList.add('hidden');
      return;
    }
    this.navIndicatorEl.classList.remove('hidden');
    this.navIndicatorEl.style.left = `${nav.x}px`;
    this.navIndicatorEl.style.top = `${nav.y}px`;
    const deg = (nav.angleRad * 180) / Math.PI;
    const arrowEl = this.navIndicatorEl.querySelector<HTMLElement>('.nav-arrow');
    const distEl = this.navIndicatorEl.querySelector<HTMLElement>('.nav-dist');
    if (arrowEl) {
      arrowEl.style.display = nav.offScreen ? '' : 'none';
      arrowEl.style.transform = `rotate(${deg}deg)`;
    }
    if (distEl) {
      const vBadge = nav.verticalHint === 'up' ? ' ▲' : nav.verticalHint === 'down' ? ' ▼' : '';
      distEl.textContent = `${Math.round(nav.distanceMeters)}m${vBadge}`;
    }
  }

  dispose(): void {
    window.clearTimeout(this.bannerTimer);
    window.clearTimeout(this.moneyBumpTimer);
    window.clearTimeout(this.objectiveTickTimer);
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
    this.container.remove();
  }

  private formatBadgeText(snap: {
    missionId: string | null;
    status: 'idle' | 'active' | 'completed_screen' | 'campaign_complete' | 'ending';
    campaignOrdinal: number | null;
  }): string {
    return formatMissionBadgeText(snap.missionId, snap.status, snap.campaignOrdinal);
  }

  private setObjectiveText(rawText: string): void {
    this.objectiveTextEl.textContent = rawText;
    this.objectiveTextEl.innerHTML = formatKeycapsHtml(rawText);
    if (this.lastObjectiveText && this.lastObjectiveText !== rawText) {
      this.objectiveTextEl.classList.remove('objective-tick');
      void this.objectiveTextEl.offsetWidth;
      this.objectiveTextEl.classList.add('objective-tick');
      window.clearTimeout(this.objectiveTickTimer);
      this.objectiveTickTimer = window.setTimeout(() => {
        this.objectiveTextEl.classList.remove('objective-tick');
      }, 360);
    }
    this.lastObjectiveText = rawText;
  }

  private render(): void {
    this.container.innerHTML = `
      <div class="mission-top-stack" id="mission-top-stack">
        <div class="hud-panel mission-tracker" id="mission-tracker">
          <div class="mission-tracker-top">
            <span class="mission-num-badge" id="mission-num-badge">${escapeHtml(i18n.t('mission.badge.active', { num: 1 }))}</span>
            <span class="mission-test-pill hidden" id="mission-test-pill">TEST</span>
            <span class="mission-tracker-title" id="mission-tracker-title">${escapeHtml(i18n.t('m0.title'))}</span>
            <span class="mission-money-badge mono-ltr" id="mission-money-badge">$0</span>
          </div>
          <div class="mission-objective-line" id="mission-objective-line">Loading shift...</div>
        </div>

        <div class="hud-panel mission-tutorial-hint hidden" id="mission-tutorial-hint"></div>

        <div class="hud-panel mission-banner hidden" id="mission-banner"></div>
      </div>

      <div class="hud-panel mission-nav-indicator hidden" id="mission-nav-indicator">
        ${NAV_CHEVRON_SVG}
        <span class="nav-dist mono-ltr">0m</span>
      </div>

      <div class="modal-backdrop hidden" id="mission-completion-modal" role="dialog" aria-label="${escapeHtml(i18n.t('mission.modal.tag'))}">
        <div class="clearance-slip mission-complete-card">
          <div class="clearance-slip-header">
            <span class="clearance-brand">${escapeHtml(i18n.t('hud.badge'))}</span>
            <span class="mission-complete-tag" id="mission-complete-tag">${escapeHtml(i18n.t('mission.modal.tag'))}</span>
          </div>
          <h2 class="mission-complete-title" id="mission-complete-title"></h2>
          <p class="mission-complete-msg" id="mission-complete-msg"></p>
          <div class="mission-complete-rewards" id="mission-complete-rewards"></div>
          <button type="button" class="mission-continue-btn" id="btn-mission-continue">
            <span>${escapeHtml(i18n.t('mission.modal.continue'))}</span>
            <kbd class="kbd-cap kbd-on-blue">E / Enter</kbd>
          </button>
        </div>
      </div>
    `;

    this.trackerEl = this.container.querySelector('#mission-tracker')!;
    this.missionBadgeEl = this.container.querySelector('#mission-num-badge')!;
    this.missionTestPillEl = this.container.querySelector('#mission-test-pill')!;
    this.missionTitleEl = this.container.querySelector('#mission-tracker-title')!;
    this.objectiveTextEl = this.container.querySelector('#mission-objective-line')!;
    this.moneyBadgeEl = this.container.querySelector('#mission-money-badge')!;
    this.tutorialHintEl = this.container.querySelector('#mission-tutorial-hint')!;
    this.bannerEl = this.container.querySelector('#mission-banner')!;
    this.navIndicatorEl = this.container.querySelector('#mission-nav-indicator')!;
    this.completionModalEl = this.container.querySelector('#mission-completion-modal')!;
    this.completionTitleEl = this.container.querySelector('#mission-complete-title')!;
    this.completionMsgEl = this.container.querySelector('#mission-complete-msg')!;
    this.completionRewardsEl = this.container.querySelector('#mission-complete-rewards')!;

    this.container.querySelector('#btn-mission-continue')!.addEventListener('click', (e) => {
      (e.currentTarget as HTMLButtonElement).blur?.();
      this.missions.continueAfterCompletion();
    });
  }

  private bindEvents(): void {
    this.unsubscribers.push(
      this.eventBus.on('mission:stateChanged', (snap) => {
        const showTestingActivity = snap.testingMode && Boolean(snap.testingActivityId);
        this.trackerEl.classList.toggle(
          'hidden',
          snap.status === 'ending' || (snap.status === 'idle' && !showTestingActivity),
        );
        this.missionBadgeEl.textContent = this.formatBadgeText(snap);
        this.missionTestPillEl.textContent = i18n.t('mission.badge.test');
        this.missionTestPillEl.classList.toggle('hidden', !snap.testingMode);
        this.missionTitleEl.textContent = snap.title;
        this.moneyBadgeEl.textContent = `$${snap.money}`;
        if (snap.money > this.lastMoney) {
          this.moneyBadgeEl.classList.remove('pay-bump');
          void this.moneyBadgeEl.offsetWidth;
          this.moneyBadgeEl.classList.add('pay-bump');
          window.clearTimeout(this.moneyBumpTimer);
          this.moneyBumpTimer = window.setTimeout(() => {
            this.moneyBadgeEl.classList.remove('pay-bump');
          }, 420);
        }
        this.lastMoney = snap.money;
        const suffix = snap.progressText ? ` (${snap.progressText})` : '';
        this.setObjectiveText(`${snap.objectiveTitle}${suffix}`);
      }),
      this.eventBus.on('football:stateChanged', (snap) => {
        const matchActiveHud = snap.visible && snap.mode === 'match';
        this.suppressObjectiveBanners = matchActiveHud;
        if (matchActiveHud) {
          window.clearTimeout(this.bannerTimer);
          this.lastBanner = null;
          this.bannerEl.classList.add('hidden');
        }
      }),
      this.eventBus.on('mission:notification', (payload) => {
        if (
          this.suppressObjectiveBanners &&
          (payload.kind === 'objective_done' || payload.kind === 'new_objective')
        ) {
          return;
        }
        this.showBanner(payload);
      }),
      this.eventBus.on('mission:completionModal', (payload) => {
        this.lastModalPayload = payload.open ? payload : null;
        this.completionModalEl.classList.toggle('hidden', !payload.open);
        if (payload.open) {
          this.container.querySelector('#mission-complete-tag')!.textContent =
            i18n.t('mission.modal.tag');
          this.completionTitleEl.textContent = payload.title;
          this.completionMsgEl.textContent = payload.message;
          const rewards: string[] = [
            `<div class="clearance-reward-row"><span class="clearance-reward-label">${escapeHtml(i18n.t('mission.modal.payLabel'))}</span><span class="reward-pill mono-ltr">+$${payload.moneyReward}</span></div>`,
          ];
          if (payload.itemReward) {
            rewards.push(
              `<div class="clearance-reward-row"><span class="clearance-reward-label">${escapeHtml(i18n.t('mission.modal.itemLabel'))}</span><span class="reward-pill reward-item">${escapeHtml(payload.itemReward)}</span></div>`,
            );
          }
          this.completionRewardsEl.innerHTML = rewards.join('');
          const btn = this.container.querySelector<HTMLButtonElement>('#btn-mission-continue')!;
          const label = payload.isCampaignEnd
            ? i18n.t('mission.modal.finish')
            : i18n.t('mission.modal.continue');
          btn.innerHTML = `<span>${escapeHtml(label)}</span><kbd class="kbd-cap kbd-on-blue">E / Enter</kbd>`;
        }
      }),
      i18n.onChange(() => {
        this.completionModalEl.setAttribute('aria-label', i18n.t('mission.modal.tag'));
        const snap = this.missions.getSnapshot();
        this.missionBadgeEl.textContent = this.formatBadgeText(snap);
        this.missionTestPillEl.textContent = i18n.t('mission.badge.test');
        this.missionTestPillEl.classList.toggle('hidden', !snap.testingMode);
        this.missionTitleEl.textContent = snap.title;
        const suffix = snap.progressText ? ` (${snap.progressText})` : '';
        this.setObjectiveText(`${snap.objectiveTitle}${suffix}`);

        if (this.lastBanner && !this.bannerEl.classList.contains('hidden')) {
          let bannerTitle = this.lastBanner.title;
          let bannerSub = this.lastBanner.subtitle;
          const bannerMissionId = this.lastBanner.missionId ?? snap.missionId;
          if (this.lastBanner.kind === 'started' || this.lastBanner.kind === 'completed') {
            bannerTitle = formatMissionBannerTitle(bannerMissionId, this.lastBanner.kind);
          } else if (this.lastBanner.kind === 'new_objective') {
            bannerTitle = i18n.t('mission.banner.objectiveDone');
          }
          if (this.lastBanner.subtitleKey === 'mission.banner.nextPrefix') {
            const activeObj = this.missions.getActiveObjective();
            const objTitle = activeObj
              ? i18n.t(activeObj.titleKey ?? activeObj.title)
              : snap.objectiveTitle;
            bannerSub = i18n.t('mission.banner.nextPrefix', { title: objTitle });
          } else if (this.lastBanner.subtitleKey) {
            bannerSub = i18n.t(this.lastBanner.subtitleKey, this.lastBanner.subtitleParams);
          }
          const titleEl = this.bannerEl.querySelector<HTMLElement>('.mission-banner-title');
          const subEl = this.bannerEl.querySelector<HTMLElement>('.mission-banner-sub');
          if (titleEl) titleEl.textContent = bannerTitle;
          if (subEl) subEl.textContent = bannerSub;
        }

        if (this.lastModalPayload?.open) {
          const m = this.missions.getActiveMission();
          const tagEl = this.container.querySelector('#mission-complete-tag');
          if (tagEl) tagEl.textContent = i18n.t('mission.modal.tag');
          if (m) {
            const localizedTitle = i18n.t(m.titleKey ?? m.title);
            this.completionTitleEl.textContent = formatMissionModalTitle(
              m.id,
              localizedTitle,
              m.id === snap.missionId ? snap.campaignOrdinal : undefined,
            );
            this.completionMsgEl.textContent = i18n.t(
              m.completionMessageKey ?? m.completionMessage,
            );
            if (m.reward.itemName) {
              const rewardItemEl = this.completionRewardsEl.querySelector<HTMLElement>('.reward-item');
              if (rewardItemEl) {
                rewardItemEl.textContent = m.reward.itemNameKey
                  ? i18n.t(m.reward.itemNameKey)
                  : m.reward.itemName;
              }
            }
            const btn = this.container.querySelector<HTMLButtonElement>('#btn-mission-continue')!;
            const label = this.lastModalPayload.isCampaignEnd
              ? i18n.t('mission.modal.finish')
              : i18n.t('mission.modal.continue');
            btn.innerHTML = `<span>${escapeHtml(label)}</span><kbd class="kbd-cap kbd-on-blue">E / Enter</kbd>`;
          }
        }
      }),
    );
  }

  setHudVisible(visible: boolean): void {
    this.container.classList.toggle('hidden', !visible);
  }

  private resolveBannerTitle(payload: GameEvents['mission:notification']): string {
    if ((payload.kind === 'started' || payload.kind === 'completed') && payload.missionId) {
      return formatMissionBannerTitle(payload.missionId, payload.kind);
    }
    return payload.title;
  }

  private showBanner(payload: GameEvents['mission:notification']): void {
    window.clearTimeout(this.bannerTimer);
    this.lastBanner = payload;
    const title = this.resolveBannerTitle(payload);
    this.bannerEl.className = `hud-panel mission-banner mission-banner-${payload.kind}`;
    this.bannerEl.innerHTML = `
      <div class="mission-banner-title">${escapeHtml(title)}</div>
      <div class="mission-banner-sub">${escapeHtml(payload.subtitle)}</div>
    `;
    this.bannerEl.classList.remove('hidden');
    this.bannerTimer = window.setTimeout(() => {
      this.lastBanner = null;
      this.bannerEl.classList.add('hidden');
    }, 3400);
  }
}
