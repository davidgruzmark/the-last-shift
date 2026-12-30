import { i18n } from '../i18n/LocalizationManager';
import {
  CAMPAIGN_MISSIONS,
  formatMissionBadgeText,
  getCampaignOrdinal,
} from '../missions/MissionDefinitions';
import type { MissionManager } from '../missions/MissionManager';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** Campaign mission list used by the main menu and pause menu. */
export class MissionsPanelUI {
  private readonly root: HTMLElement;
  private readonly listEl: HTMLElement;
  private visible = false;
  private unsubLang: (() => void) | null = null;
  private readonly missions: MissionManager;
  private readonly onClose: () => void;

  constructor(hudRoot: HTMLElement, missions: MissionManager, onClose: () => void) {
    this.missions = missions;
    this.onClose = onClose;
    this.root = document.createElement('div');
    this.root.id = 'missions-panel-layer';
    this.root.className = 'missions-panel-layer hidden';
    this.root.innerHTML = `
      <div class="missions-panel-card hud-panel">
        <div class="world-map-header">
          <h2 id="missions-panel-title"></h2>
          <button type="button" class="hud-btn" id="btn-missions-close"></button>
        </div>
        <div class="missions-panel-list" id="missions-panel-list"></div>
      </div>
    `;
    hudRoot.appendChild(this.root);
    this.listEl = this.root.querySelector('#missions-panel-list')!;
    this.root.querySelector('#btn-missions-close')!.addEventListener('click', () => this.onClose());
    this.refresh();
    this.unsubLang = i18n.onChange(() => this.refresh());
  }

  isOpen(): boolean {
    return this.visible;
  }

  show(): void {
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
    this.root.querySelector('#missions-panel-title')!.textContent = i18n.t('missions.title');
    this.root.querySelector('#btn-missions-close')!.textContent = i18n.t('map.close');
    const snap = this.missions.getSnapshot();
    const nextAvailableId =
      CAMPAIGN_MISSIONS.find((mission) => !snap.completedMissions.includes(mission.id))?.id ?? null;
    const rows = CAMPAIGN_MISSIONS.map((mission) => {
      const ordinal = getCampaignOrdinal(mission.id) ?? 0;
      const completed = snap.completedMissions.includes(mission.id);
      const active = snap.missionId === mission.id && (snap.status === 'active' || snap.status === 'ending');
      const available = !completed && !active && mission.id === nextAvailableId;
      const status = completed
        ? i18n.t('missions.complete')
        : active
          ? i18n.t('missions.active')
          : available
            ? i18n.t('missions.available')
            : i18n.t('missions.locked');
      const title = i18n.t(mission.titleKey ?? mission.title);
      const badge = formatMissionBadgeText(mission.id, completed ? 'completed' : 'active', ordinal);
      return `<div class="missions-panel-row${active ? ' is-active' : ''}${completed ? ' is-complete' : ''}">
        <span class="missions-panel-badge">${escapeHtml(badge)}</span>
        <span class="missions-panel-name">${escapeHtml(title)}</span>
        <span class="missions-panel-status">${escapeHtml(status)}</span>
      </div>`;
    });
    this.listEl.innerHTML = rows.join('');
  }
}
