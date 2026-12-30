import * as THREE from 'three';
import { sfx } from '../audio/SoundEffects';
import type { CollectibleManager } from '../collectibles/CollectibleManager';
import type { EventBus, GameEvents } from '../core/EventBus';
import { CAMPAIGN_REVISION, SAVE_VERSION, type CampaignSaveData } from '../core/SaveManager';
import { i18n } from '../i18n/LocalizationManager';
import type { DialogueLine, DialogueManager } from '../npcs/DialogueManager';
import type { NPCInteraction } from '../npcs/NPCInteraction';
import type { FloorState } from '../player/PlayerController';
import { CALL_SCENARIOS, type PhoneManager } from '../ui/PhoneManager';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import {
  ALL_CAMPAIGN_MISSIONS,
  CAMPAIGN_MISSIONS,
  formatMissionBannerTitle,
  formatMissionModalTitle,
  getCampaignOrdinal,
  REMOVED_MISSION_IDS,
} from './MissionDefinitions';
import type {
  InvestigationState,
  MissionDefinition,
  MissionObjectiveDef,
} from './MissionObjectives';

export type CampaignStatus = 'idle' | 'active' | 'completed_screen' | 'campaign_complete' | 'ending';
export type ControlRoomLockState = 'none' | 'required' | 'secured';

export interface MissionSnapshot {
  missionId: string | null;
  missionNumber: number;
  campaignOrdinal: number | null;
  title: string;
  objectiveTitle: string;
  progressText: string;
  money: number;
  status: CampaignStatus;
  completedMissions: string[];
  testingMode: boolean;
  testingActivityId: string | null;
}

/**
 * Centralized, data-driven Mission Manager executing campaign missions sequentially
 * and providing isolated Developer Mission Testing launches without mutating saved campaign progress.
 */
export class MissionManager {
  private readonly missions: readonly MissionDefinition[];
  private readonly eventBus: EventBus<GameEvents>;
  private readonly dialogue: DialogueManager;
  private readonly phone: PhoneManager;
  private readonly collectibles?: CollectibleManager;
  private readonly npcs = new Map<string, NPCInteraction>();

  private missionIndex = -1;
  private objectiveIndex = 0;
  private status: CampaignStatus = 'idle';
  private money = 0;
  private readonly completedMissionIds = new Set<string>();
  private readonly completedSubTargets = new Set<string>();
  private readonly grantedRewardItemIds = new Set<string>();
  private controlRoomLockState: ControlRoomLockState = 'none';
  private deferredAction: (() => void) | null = null;
  private dynamicMarkerResolver?: (obj: MissionObjectiveDef) => THREE.Vector3 | null;
  private dynamicTravelGetter?: (key: string) => number;
  private dynamicStatusTextGetter?: (key: string) => string | null;
  private onStatePersist?: () => void;
  private lastEmittedTailStatus = '';

  private testingMode = false;
  private testingMission: MissionDefinition | null = null;
  private testingActivityId: string | null = null;
  private savedCampaignBeforeTest: CampaignSaveData | null = null;

  private m0CctvChecked = false;
  private m8CctvChecked = false;
  private m0ConfrontedOutOfOrder = false;
  private m8ConfrontedOutOfOrder = false;
  private m7CutsceneDialogueDelivered = false;
  private m9RadioDelivered = false;
  private readonly pendingDialogueScenes: Array<{
    title: string;
    lines: DialogueLine[];
    onClose?: () => void;
  }> = [];

  constructor(
    missions: readonly MissionDefinition[],
    eventBus: EventBus<GameEvents>,
    dialogue: DialogueManager,
    phone: PhoneManager,
    collectibles?: CollectibleManager,
  ) {
    this.missions = missions;
    this.eventBus = eventBus;
    this.dialogue = dialogue;
    this.phone = phone;
    this.collectibles = collectibles;
    this.eventBus.on('language:changed', () => this.emitState());
    this.eventBus.on('dialogue:changed', ({ active }) => {
      if (!active && this.pendingDialogueScenes.length > 0) {
        const next = this.pendingDialogueScenes.shift()!;
        this.startDialogueScene(next.title, next.lines, next.onClose);
      }
    });
    this.eventBus.on('restroom:stallExited', () => {
      if (
        this.status === 'active' &&
        this.getActiveMission()?.id === 'mission-10' &&
        this.getActiveObjective()?.id === 'm10-use-stall'
      ) {
        this.completeCurrentObjective();
        this.eventBus.emit('restroom:autoWashHands', {});
      }
    });
    this.eventBus.on('restroom:postExitFresheningComplete', () => {
      if (
        this.status === 'active' &&
        this.getActiveMission()?.id === 'mission-10' &&
        this.getActiveObjective()?.id === 'm10-wash-hands'
      ) {
        this.completeCurrentObjective();
      }
    });
  }

  private localize(key: string | undefined, fallback: string): string {
    return key ? i18n.t(key) : fallback;
  }

  /** Manager lines are always heard over Kfir's walkie-talkie, never face-to-face or by phone. */
  private markRadioLines(lines: readonly DialogueLine[]): DialogueLine[] {
    return lines.map((line) =>
      line.speakerKey === 'speaker.SHIFT MANAGER' || line.speaker === 'SHIFT MANAGER'
        ? { ...line, channel: 'radio' as const }
        : line,
    );
  }

  /**
   * Starts a dialogue scene, queueing it behind any active conversation instead
   * of overwriting it (which used to drop manager messages). Radio scenes open
   * with a squelch so Kfir visibly/audibly keys his walkie-talkie.
   */
  private startDialogueScene(title: string, lines: DialogueLine[], onClose?: () => void): void {
    if (this.dialogue.isActive()) {
      this.pendingDialogueScenes.push({ title, lines, onClose });
      return;
    }
    if (lines.some((line) => line.channel === 'radio')) {
      sfx.playRadio();
    }
    this.dialogue.start(title, lines, onClose);
  }

  private startManagerRadioScene(lines: DialogueLine[], onClose?: () => void): void {
    this.startDialogueScene(i18n.t('speaker.SHIFT MANAGER'), this.markRadioLines(lines), onClose);
  }

  registerNpcs(npcs: readonly NPCInteraction[]): void {
    for (const npc of npcs) {
      this.npcs.set(npc.id, npc);
    }
  }

  setDynamicMarkerResolver(resolver: (obj: MissionObjectiveDef) => THREE.Vector3 | null): void {
    this.dynamicMarkerResolver = resolver;
  }

  setDynamicTravelGetter(getter: (key: string) => number): void {
    this.dynamicTravelGetter = getter;
  }

  setDynamicStatusTextGetter(getter: (key: string) => string | null): void {
    this.dynamicStatusTextGetter = getter;
  }

  setOnStatePersist(callback: () => void): void {
    this.onStatePersist = callback;
  }

  refreshObjectiveHud(): void {
    this.emitState();
  }

  isTestingMode(): boolean {
    return this.testingMode;
  }

  getTestingActivityId(): string | null {
    return this.testingActivityId;
  }

  getControlRoomLockState(): ControlRoomLockState {
    return this.controlRoomLockState;
  }

  triggerControlRoomLockReminder(): boolean {
    if (this.status !== 'active' || this.controlRoomLockState !== 'none') return false;
    const activeMission = this.getActiveMission();
    if (!activeMission || activeMission.id !== 'mission-01') return false;

    this.controlRoomLockState = 'required';
    this.startManagerRadioScene([
      {
        speaker: i18n.t('speaker.SHIFT MANAGER'),
        speakerKey: 'speaker.SHIFT MANAGER',
        text: 'Kfir, the panel just pinged—you left the Control Room door unlocked! Head back and lock it behind you before checking the aisle.',
        textKey: 'm1.lockDoor.call.1',
      },
      {
        speaker: i18n.t('speaker.KFIR'),
        speakerKey: 'speaker.KFIR',
        text: 'Good catch—heading right back to close and lock it.',
        textKey: 'm1.lockDoor.call.2',
      },
    ]);
    this.emitState();
    return true;
  }

  markControlRoomDoorLocked(): void {
    const wasRequired = this.controlRoomLockState === 'required';
    if (this.controlRoomLockState === 'secured') return;
    this.controlRoomLockState = 'secured';
    if (wasRequired) {
      this.eventBus.emit('mission:notification', {
        kind: 'objective_done',
        title: i18n.t('m1.lockDoor.doneTitle'),
        subtitle: i18n.t('m1.lockDoor.doneSub'),
      });
    }
    this.emitState();
  }

  getInspectedCamIndices(): number[] {
    const out: number[] = [];
    for (const id of this.completedSubTargets) {
      if (id.startsWith('cam-')) {
        const n = Number(id.slice(4));
        if (Number.isInteger(n)) out.push(n);
      }
    }
    return out;
  }

  exportSaveState(extra?: {
    m0StoppedSuspects?: string[];
    m8NeutralizedIntruders?: string[];
  }): Omit<CampaignSaveData, 'version' | 'savedAt'> {
    if (this.testingMode && this.savedCampaignBeforeTest) {
      const { version: _v, savedAt: _s, ...preserved } = this.savedCampaignBeforeTest;
      return preserved;
    }
    return {
      campaignRevision: CAMPAIGN_REVISION,
      missionIndex: this.missionIndex,
      activeMissionId: this.getActiveMission()?.id,
      objectiveIndex: this.objectiveIndex,
      status: this.status,
      money: this.money,
      completedMissions: Array.from(this.completedMissionIds),
      completedSubTargets: Array.from(this.completedSubTargets),
      rewardItemIds: Array.from(this.grantedRewardItemIds),
      m0StoppedSuspects: extra?.m0StoppedSuspects ?? [],
      m8NeutralizedIntruders: extra?.m8NeutralizedIntruders ?? [],
      controlRoomLockState: this.controlRoomLockState,
    };
  }

  restoreSaveState(data: CampaignSaveData): boolean {
    if (this.missions.length === 0) return false;

    this.m0CctvChecked = false;
    this.m8CctvChecked = false;
    this.m0ConfrontedOutOfOrder = false;
    this.m8ConfrontedOutOfOrder = false;
    this.m7CutsceneDialogueDelivered = false;

    this.testingMode = false;
    this.testingMission = null;
    this.testingActivityId = null;
    this.savedCampaignBeforeTest = null;
    this.deferredAction = null;
    this.lastEmittedTailStatus = '';
    this.completedMissionIds.clear();
    for (const id of data.completedMissions) {
      if (this.missions.some((m) => m.id === id)) {
        this.completedMissionIds.add(id);
      }
    }

    const hasUntouchedZeroProgressLegacyStart =
      this.missions[0]?.id === 'mission-00' &&
      data.activeMissionId !== 'mission-00' &&
      data.status === 'active' &&
      data.objectiveIndex === 0 &&
      data.money === 0 &&
      data.completedMissions.length === 0 &&
      data.completedSubTargets.length === 0 &&
      data.rewardItemIds.length === 0 &&
      (data.m0StoppedSuspects?.length ?? 0) === 0 &&
      (data.m8NeutralizedIntruders?.length ?? 0) === 0;

    if (hasUntouchedZeroProgressLegacyStart) {
      this.completedMissionIds.clear();
      this.completedSubTargets.clear();
      this.grantedRewardItemIds.clear();
      this.money = 0;
      this.controlRoomLockState = 'none';
      this.missionIndex = -1;
      this.objectiveIndex = 0;
      this.status = 'idle';
      this.activateMission(0);
      return true;
    }

    let resolvedIdx =
      data.activeMissionId !== undefined
        ? this.missions.findIndex((m) => m.id === data.activeMissionId)
        : -1;

    // Revision 2 rewrote mission-00 (Lior's Loss): objective indices/sub-targets
    // from an older save no longer map onto the new objective list, so restart
    // that mission cleanly instead of resuming mid-flow at a wrong objective.
    const staleCampaignRevision = (data.campaignRevision ?? 1) < CAMPAIGN_REVISION;
    let resetObj = staleCampaignRevision && data.activeMissionId === 'mission-00';
    let allActiveCompleted = false;
    // True when the saved active mission is no longer in the campaign (e.g.
    // archived mission-05) and resolvedIdx already points at the next mission.
    let advancedPastArchivedMission = false;
    if (resolvedIdx < 0) {
      advancedPastArchivedMission = true;
      // Legacy save pointed to an excluded/removed mission (e.g., M01, M02, M04) or lacked activeMissionId ->
      // advance strictly past the highest already-completed active mission without replaying prior tiers.
      let highestCompletedIdx = -1;
      for (let i = 0; i < this.missions.length; i++) {
        if (this.completedMissionIds.has(this.missions[i].id)) {
          highestCompletedIdx = i;
        }
      }
      let nextActiveIdx = -1;
      for (let i = highestCompletedIdx + 1; i < this.missions.length; i++) {
        if (!this.completedMissionIds.has(this.missions[i].id)) {
          nextActiveIdx = i;
          break;
        }
      }
      if (nextActiveIdx >= 0) {
        resolvedIdx = nextActiveIdx;
      } else {
        resolvedIdx = Math.max(0, this.missions.length - 1);
        allActiveCompleted = this.missions.length > 0;
      }
      resetObj = true;
    }

    const targetMission = this.missions[resolvedIdx];
    const maxObj = Math.max(0, targetMission.objectives.length - 1);
    const clampedObj = resetObj ? 0 : Math.max(0, Math.min(data.objectiveIndex, maxObj));

    this.completedSubTargets.clear();
    if (!resetObj) {
      for (const sub of data.completedSubTargets) {
        this.completedSubTargets.add(sub);
      }
    }
    this.grantedRewardItemIds.clear();
    for (const rewardId of data.rewardItemIds) {
      this.grantedRewardItemIds.add(rewardId);
      const rewardMission = ALL_CAMPAIGN_MISSIONS.find((m) => m.reward.itemId === rewardId);
      const itemName = rewardMission?.reward.itemNameKey
        ? i18n.t(rewardMission.reward.itemNameKey)
        : rewardMission?.reward.itemName ?? rewardId;
      this.collectibles?.grantRewardItem(rewardId, itemName);
    }

    this.money = Math.max(0, data.money);
    this.missionIndex = resolvedIdx;
    this.objectiveIndex = clampedObj;
    this.controlRoomLockState =
      targetMission.id === 'mission-01' ? (data.controlRoomLockState ?? 'none') : 'none';
    this.status = allActiveCompleted
      ? 'campaign_complete'
      : data.status === 'idle'
        ? 'active'
        : data.status;

    if (this.shouldMigrateCompletedCampaignToFinale()) {
      const currentId = this.missions[this.missionIndex]?.id;
      if (currentId === 'mission-07' || currentId === 'mission-08') {
        this.completedMissionIds.add(currentId);
      }
      this.status = 'idle';
      this.activateMission(this.missions.findIndex((m) => m.id === 'mission-09'));
      return true;
    }

    // Ensure if save captured a completion modal open cleanly at reload, run the next mission transition cleanly
    if (this.status === 'completed_screen') {
      // Archived-mission saves already resolved to the next uncompleted
      // mission above; don't skip one more (active mission-05 -> mission-07).
      const nextIdx = advancedPastArchivedMission
        ? this.missionIndex
        : this.findNextUncompletedMissionIndex(this.missionIndex + 1);
      if (nextIdx >= 0) {
        this.status = 'idle';
        this.activateMission(nextIdx);
        return true;
      }
      this.status = 'campaign_complete';
      this.clearAllNpcOverrides();
      this.emitState();
      return true;
    }

    if (this.status === 'ending') {
      this.clearAllNpcOverrides();
      this.eventBus.emit('mission:scriptEvent', { eventId: 'm9_start_ending' });
      this.emitState(false);
      return true;
    }

    if (this.status === 'active') {
      this.setupObjectiveHooks();
    } else {
      this.clearAllNpcOverrides();
    }
    this.emitState(false);
    return true;
  }

  private shouldMigrateCompletedCampaignToFinale(): boolean {
    const finaleIdx = this.missions.findIndex((m) => m.id === 'mission-09');
    if (finaleIdx < 0) return false;
    if (this.completedMissionIds.has('mission-09')) return false;
    if (this.status !== 'campaign_complete') return false;
    return (
      this.completedMissionIds.has('mission-07') ||
      this.completedMissionIds.has('mission-08') ||
      this.missions[this.missionIndex]?.id === 'mission-07' ||
      this.missions[this.missionIndex]?.id === 'mission-08'
    );
  }

  resetCampaign(): void {
    this.pendingDialogueScenes.length = 0;
    this.deferredAction = null;
    this.testingMode = false;
    this.testingMission = null;
    this.testingActivityId = null;
    this.savedCampaignBeforeTest = null;
    for (const rewardId of this.grantedRewardItemIds) {
      this.collectibles?.revokeRewardItem(rewardId);
    }
    this.grantedRewardItemIds.clear();
    this.completedMissionIds.clear();
    this.completedSubTargets.clear();
    this.clearAllNpcOverrides();
    this.money = 0;
    this.missionIndex = -1;
    this.objectiveIndex = 0;
    this.controlRoomLockState = 'none';
    this.status = 'idle';
    this.lastEmittedTailStatus = '';
    this.m0CctvChecked = false;
    this.m8CctvChecked = false;
    this.m0ConfrontedOutOfOrder = false;
    this.m8ConfrontedOutOfOrder = false;
    this.startCampaign(0);
  }

  private captureCampaignSnapshotForTest(): void {
    if (this.testingMode) return;
    this.savedCampaignBeforeTest = {
      version: SAVE_VERSION,
      savedAt: Date.now(),
      ...this.exportSaveState(),
    };
    this.testingMode = true;
  }

  private revokeTemporaryTestRewards(): void {
    const campaignRewards = new Set(this.savedCampaignBeforeTest?.rewardItemIds ?? []);
    for (const rewardId of this.grantedRewardItemIds) {
      if (!campaignRewards.has(rewardId)) {
        this.collectibles?.revokeRewardItem(rewardId);
      }
    }
    this.grantedRewardItemIds.clear();
  }

  /**
   * Launches any playable mission cleanly in isolated developer Mission Testing Mode
   * without marking prior missions completed or overwriting normal campaign saves.
   */
  startTestMission(mission: MissionDefinition): boolean {
    if (REMOVED_MISSION_IDS.has(mission.id)) return false;

    this.captureCampaignSnapshotForTest();
    this.pendingDialogueScenes.length = 0;
    this.dialogue.close();
    this.dismissCompletionModal();
    this.deferredAction = null;
    this.revokeTemporaryTestRewards();

    this.testingActivityId = null;
    this.m0CctvChecked = false;
    this.m8CctvChecked = false;
    this.m0ConfrontedOutOfOrder = false;
    this.m8ConfrontedOutOfOrder = false;
    this.m7CutsceneDialogueDelivered = false;
    this.testingMission = mission;
    this.objectiveIndex = 0;
    this.status = 'active';
    this.money = 0;
    this.controlRoomLockState = 'none';
    this.lastEmittedTailStatus = '';
    this.completedMissionIds.clear();
    this.completedSubTargets.clear();
    this.clearAllNpcOverrides();

    this.runMissionStartHooks(mission);
    this.setupObjectiveHooks();
    this.emitState(false);
    return true;
  }

  /** Launches a non-campaign optional activity (such as M06 Football) inside isolated Testing Mode. */
  startTestActivity(activityId: string): boolean {
    this.captureCampaignSnapshotForTest();
    this.pendingDialogueScenes.length = 0;
    this.dialogue.close();
    this.dismissCompletionModal();
    this.deferredAction = null;
    this.revokeTemporaryTestRewards();

    this.testingMission = null;
    this.testingActivityId = activityId;
    this.objectiveIndex = 0;
    this.status = 'idle';
    this.money = 0;
    this.controlRoomLockState = 'none';
    this.lastEmittedTailStatus = '';
    this.completedMissionIds.clear();
    this.completedSubTargets.clear();
    this.clearAllNpcOverrides();

    this.emitState(false);
    return true;
  }

  /** Restarts the active mission safely inside isolated Testing Mode. */
  restartCurrentMission(): boolean {
    const mission = this.testingMode ? this.testingMission : this.getActiveMission();
    if (!mission) return false;
    return this.startTestMission(mission);
  }

  /** Exits Mission Testing Mode and restores the exact normal campaign snapshot prior to testing. */
  exitTestingMode(): CampaignSaveData | null {
    if (!this.testingMode) return null;

    this.pendingDialogueScenes.length = 0;
    this.dialogue.close();
    this.dismissCompletionModal();
    this.deferredAction = null;
    this.revokeTemporaryTestRewards();

    const saved = this.savedCampaignBeforeTest;
    this.testingMode = false;
    this.testingMission = null;
    this.testingActivityId = null;
    this.savedCampaignBeforeTest = null;

    if (saved) {
      this.restoreSaveState(saved);
    } else {
      this.emitState(false);
    }
    return saved;
  }

  private dismissCompletionModal(): void {
    this.eventBus.emit('mission:completionModal', {
      open: false,
      title: '',
      message: '',
      moneyReward: 0,
      isCampaignEnd: false,
    });
  }

  startCampaign(startIndex = 0, startObjectiveIndex = 0): void {
    if (this.status !== 'idle' || this.missions.length === 0) return;
    const clamped = Math.max(0, Math.min(startIndex, this.missions.length - 1));
    for (let i = 0; i < clamped; i++) {
      this.completedMissionIds.add(this.missions[i].id);
    }
    this.activateMission(clamped, startObjectiveIndex);
  }

  getStatus(): CampaignStatus {
    return this.status;
  }

  hasCompletedMission(missionId: string): boolean {
    return this.completedMissionIds.has(missionId);
  }

  isMissionCompleted(missionId: string): boolean {
    return this.completedMissionIds.has(missionId);
  }

  getInvestigationState(): InvestigationState {
    const spokeTo = new Set(this.completedSubTargets);
    return {
      spokeTo,
      hasSpokenTo: (npcId: string) => spokeTo.has(npcId),
    };
  }

  getActiveMission(): MissionDefinition | null {
    if (this.testingMode) {
      return this.testingMission;
    }
    if (this.missionIndex < 0 || this.missionIndex >= this.missions.length) return null;
    return this.missions[this.missionIndex];
  }

  getActiveObjective(): MissionObjectiveDef | null {
    const mission = this.getActiveMission();
    if (!mission || (this.status !== 'active' && this.status !== 'ending')) return null;
    if (this.status === 'ending') return null;
    return mission.objectives[this.objectiveIndex] ?? null;
  }

  isEndingActive(): boolean {
    return this.status === 'ending';
  }


  notifyVehicleEntered(vehicleId: string): void {
    if (this.status !== 'active' || this.deferredAction) return;
    const obj = this.getActiveObjective();
    if (vehicleId !== 'car-kfir') return;
    if (obj?.id === 'm9-leave-store') {
      this.completeCurrentObjective();
      if (this.getActiveObjective()?.id === 'm9-find-car') {
        this.completeCurrentObjective();
      }
      return;
    }
    if (obj?.id === 'm9-find-car') {
      this.completeCurrentObjective();
    }
  }

  finishHomeEnding(): void {
    if (this.status !== 'ending') return;
    this.completeActiveMission(true);
    if (this.testingMode) {
      this.status = 'idle';
      this.testingMission = null;
      this.clearAllNpcOverrides();
      this.emitState(false);
      return;
    }
    this.status = 'campaign_complete';
    this.clearAllNpcOverrides();
    this.emitState();
  }

  getCurrentMarkerPosition(): THREE.Vector3 | null {
    if (this.status === 'active' && this.controlRoomLockState === 'required') {
      return WORLD_ANCHORS.controlRoom.eastDoor.position.clone();
    }
    const obj = this.getActiveObjective();
    if (!obj || obj.hideMarker) return null;

    if (obj.dynamicTargetKey && this.dynamicMarkerResolver) {
      return this.dynamicMarkerResolver(obj) ?? obj.targetPos ?? null;
    }

    if (obj.type === 'talk_npc' && obj.targetIds) {
      for (const npcId of obj.targetIds) {
        if (!this.completedSubTargets.has(npcId)) {
          const liveNpc = this.npcs.get(npcId);
          if (liveNpc) return liveNpc.getWorldPosition();
          if (obj.targetNpcPositions?.[npcId]) return obj.targetNpcPositions[npcId];
        }
      }
    }

    return obj.targetPos ?? null;
  }

  private resolveCampaignOrdinal(missionId: string | null | undefined): number | null {
    if (!missionId) return null;
    return (
      getCampaignOrdinal(missionId, CAMPAIGN_MISSIONS) ??
      (!this.testingMode ? getCampaignOrdinal(missionId, this.missions) : null)
    );
  }

  private resolveDisplayTitle(
    mission: MissionDefinition,
    obj: MissionObjectiveDef | null,
  ): string {
    if (obj?.phaseTitleKey || obj?.phaseTitle) {
      return this.localize(obj.phaseTitleKey, obj.phaseTitle ?? mission.title);
    }
    return this.localize(mission.titleKey, mission.title);
  }

  private findNextUncompletedMissionIndex(startFrom: number): number {
    for (let i = Math.max(0, startFrom); i < this.missions.length; i++) {
      if (!this.completedMissionIds.has(this.missions[i].id)) {
        return i;
      }
    }
    return -1;
  }

  getSnapshot(): MissionSnapshot {
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    let progressText = '';
    if (obj?.dynamicTargetKey && this.dynamicStatusTextGetter) {
      const customStatus = this.dynamicStatusTextGetter(obj.dynamicTargetKey);
      if (customStatus) {
        progressText = customStatus;
      }
    }
    if (!progressText && obj?.requiredCamIndices && obj.requiredCamIndices.length > 1) {
      const doneCount = obj.requiredCamIndices.filter((idx) =>
        this.completedSubTargets.has(`cam-${idx}`),
      ).length;
      progressText = `${doneCount}/${obj.requiredCamIndices.length}`;
    }
    if (!progressText && obj?.targetIds) {
      const needed = obj.requiredCount ?? obj.targetIds.length;
      if (needed > 1) {
        const doneCount = Math.min(
          needed,
          obj.targetIds.filter((id) => this.completedSubTargets.has(id)).length +
            (this.completedSubTargets.has('cctv-cam01') ? 1 : 0),
        );
        progressText = `${doneCount}/${needed}`;
      }
    }

    const testingM6 = this.testingMode && this.testingActivityId === 'mission-06';

    return {
      missionId: mission?.id ?? (this.testingMode ? this.testingActivityId : null),
      missionNumber: mission?.number ?? (testingM6 ? 6 : 0),
      campaignOrdinal: this.resolveCampaignOrdinal(mission?.id),
      title:
        this.status === 'campaign_complete'
          ? i18n.t('mission.campaignComplete.title')
          : mission
            ? this.resolveDisplayTitle(mission, obj)
            : testingM6
              ? i18n.t('debug.test.m6Title')
              : i18n.t('mission.noActive'),
      objectiveTitle:
        this.status === 'campaign_complete'
          ? i18n.t('mission.campaignComplete.obj')
          : this.status === 'ending'
            ? i18n.t('m9.obj.home')
            : this.controlRoomLockState === 'required'
              ? i18n.t('m1.lockDoor.obj')
              : obj
                ? this.localize(obj.titleKey, obj.title)
                : '',
      progressText: this.controlRoomLockState === 'required' ? '' : progressText,
      money: this.money,
      status: this.status,
      completedMissions: Array.from(this.completedMissionIds),
      testingMode: this.testingMode,
      testingActivityId: this.testingActivityId,
    };
  }

  update(_dt: number, playerPos: THREE.Vector3, playerFloor?: FloorState): void {
    if (this.status !== 'active' || this.controlRoomLockState === 'required' || this.deferredAction) {
      return;
    }
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!obj) return;

    if (mission?.id === 'mission-09' && obj.id !== 'm9-hang-up') {
      const home = WORLD_ANCHORS.home.frontDoor.position;
      if (playerPos.z >= 90 && Math.hypot(playerPos.x - home.x, playerPos.z - home.z) <= 4.6) {
        this.skipToHomeArrival();
        return;
      }
      if (obj.id === 'm9-leave-store') {
        const car = WORLD_ANCHORS.parking.kfirCar.position;
        const alreadyOutsideF1 =
          playerPos.z >= 26.5 && (!playerFloor || playerFloor.committedFloor === 1);
        if (alreadyOutsideF1 || Math.hypot(playerPos.x - car.x, playerPos.z - car.z) <= 4.8) {
          this.completeCurrentObjective();
          return;
        }
      }
    }

    if (obj.type === 'reach_location') {
      if (obj.minPlayerZ !== undefined && playerPos.z < obj.minPlayerZ) return;
      if (obj.maxPlayerZ !== undefined && playerPos.z > obj.maxPlayerZ) return;
      if (
        obj.floor !== undefined &&
        playerFloor &&
        !playerFloor.onTransition &&
        playerFloor.committedFloor !== obj.floor
      ) {
        return;
      }

      if (obj.dynamicTargetKey && this.dynamicMarkerResolver) {
        const prevSnapProgress = this.lastEmittedTailStatus;
        const currSnapProgress =
          this.dynamicStatusTextGetter?.(obj.dynamicTargetKey) ?? '';
        if (currSnapProgress !== prevSnapProgress) {
          this.lastEmittedTailStatus = currSnapProgress;
          this.emitState();
        }
        if (
          obj.minTravelDistance !== undefined &&
          (this.dynamicTravelGetter?.(obj.dynamicTargetKey) ?? 0) < obj.minTravelDistance
        ) {
          return;
        }
        const livePos = this.dynamicMarkerResolver(obj);
        if (!livePos) return;
        if (Math.abs(playerPos.y - livePos.y) > 2.2) return;
        const dist = Math.hypot(playerPos.x - livePos.x, playerPos.z - livePos.z);
        if (dist <= (obj.chaseDistance ?? obj.radius ?? 3.5)) {
          this.completeCurrentObjective();
        }
        return;
      }

      if (obj.targetPos) {
        if (Math.abs(playerPos.y - obj.targetPos.y) > 2.2) return;
        const radius = obj.radius ?? 2.5;
        const dist = Math.hypot(playerPos.x - obj.targetPos.x, playerPos.z - obj.targetPos.z);
        if (dist <= radius) {
          this.completeCurrentObjective();
        }
      }
    }
  }

  notifyCameraInspected(camIndex: number): void {
    if (this.status !== 'active' || this.controlRoomLockState === 'required' || this.deferredAction) {
      return;
    }
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj) return;
    if (mission.id === 'mission-00') {
      this.m0CctvChecked = true;
    }
    if (mission.id === 'mission-08') {
      this.m8CctvChecked = true;
    }
    if (obj.type === 'inspect_camera') {
      if (obj.requiredCamIndices && obj.requiredCamIndices.length > 0) {
        if (!obj.requiredCamIndices.includes(camIndex)) return;
        const subKey = `cam-${camIndex}`;
        if (this.completedSubTargets.has(subKey)) return;
        this.completedSubTargets.add(subKey);
        const doneCount = obj.requiredCamIndices.filter((idx) =>
          this.completedSubTargets.has(`cam-${idx}`),
        ).length;
        const needed = obj.requiredCamIndices.length;
        if (doneCount >= needed) {
          this.completeCurrentObjective();
        } else {
          const leadKey = camIndex === 3 ? 'm8.cctvLead.wh' : 'm8.cctvLead.lot';
          this.eventBus.emit('mission:notification', {
            kind: 'objective_done',
            title: i18n.t('mission.banner.clueGathered', { done: doneCount, needed }),
            subtitle: i18n.t(leadKey),
          });
          this.emitState();
        }
        return;
      }
      if (obj.targetCamIndex === camIndex) {
        this.completeCurrentObjective();
        return;
      }
    }

    // M03 Investigative CCTV Lead: checking CAM 01 (Floor 2 Showroom & Restaurant) logs a real lead!
    if (
      mission.id === 'mission-03' &&
      camIndex === 0 &&
      (obj.id === 'm3-reach-showroom' || obj.id === 'm3-gather-clues') &&
      !this.completedSubTargets.has('cctv-cam01')
    ) {
      if (obj.id === 'm3-reach-showroom') {
        const gatherIdx = mission.objectives.findIndex((o) => o.id === 'm3-gather-clues');
        if (gatherIdx >= 0) {
          this.objectiveIndex = gatherIdx;
          this.setupObjectiveHooks();
        }
      }
      const activeObj = this.getActiveObjective();
      if (activeObj?.id === 'm3-gather-clues' && activeObj.targetIds) {
        this.completedSubTargets.add('cctv-cam01');
        const needed = activeObj.requiredCount ?? activeObj.targetIds.length;
        const doneCount = this.completedSubTargets.size;
        this.eventBus.emit('mission:notification', {
          kind: 'objective_done',
          title: i18n.t('mission.banner.clueGathered', { done: Math.min(doneCount, needed), needed }),
          subtitle: i18n.t('m3.cctvLead'),
        });
        if (doneCount >= needed) {
          this.completeCurrentObjective();
        } else {
          this.emitState();
        }
      }
    }
  }

  notifyMinigameComplete(minigameId: string): void {
    if (this.status !== 'active' || this.deferredAction) return;
    const obj = this.getActiveObjective();
    if (!obj || obj.type !== 'complete_minigame') return;
    if (obj.targetId === minigameId) {
      this.completeCurrentObjective();
    }
  }

  /**
   * Handles ranged firearm hits on mission targets (e.g., shooting M02 runaway cart brake latch
   * or M04 emergency power cut-off fuse box), preserving traditional on-foot [E] completion too.
   */
  notifyRangedTargetHit(targetId: string): void {
    if (this.status !== 'active' || this.controlRoomLockState === 'required' || this.deferredAction) return;
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj) return;

    if (mission.id === 'mission-02' && targetId === 'm2-runaway-cart') {
      if (obj.id === 'm2-follow-cart') {
        const stopIdx = mission.objectives.findIndex((o) => o.id === 'm2-stop-cart');
        if (stopIdx >= 0) {
          this.objectiveIndex = stopIdx;
          this.setupObjectiveHooks();
          this.emitState();
        }
      }
      return;
    }

    if (mission.id === 'mission-04' && targetId === 'm4-emergency-switch') {
      if (obj.id === 'm4-follow-forklift') {
        const swIdx = mission.objectives.findIndex((o) => o.id === 'm4-pull-emergency-switch');
        if (swIdx >= 0) {
          this.objectiveIndex = swIdx;
          this.setupObjectiveHooks();
        }
      }
      if (this.getActiveObjective()?.id === 'm4-pull-emergency-switch') {
        this.completeCurrentObjective();
      }
      return;
    }

    if (mission.id === 'mission-05' && targetId === 'm5-suspect-confront') {
      if (obj.id === 'm5-tail-suspect') {
        const bagIdx = mission.objectives.findIndex((o) => o.id === 'm5-inspect-bag-clue');
        if (bagIdx >= 0) {
          this.objectiveIndex = bagIdx;
          this.setupObjectiveHooks();
        }
      }
      if (this.getActiveObjective()?.id === 'm5-inspect-bag-clue') {
        this.completeCurrentObjective();
      }
      return;
    }

    if (mission.id === 'mission-08') {
      if (targetId === 'm8-wh-junction' && obj.id === 'm8-warehouse-breach') {
        this.completeCurrentObjective();
      } else if (targetId === 'm8-f2-jammer' && obj.id === 'm8-f2-trace') {
        this.completeCurrentObjective();
      }
    }
  }

  notifyInteract(targetId: string): void {
    if (this.status !== 'active' || this.controlRoomLockState === 'required' || this.deferredAction) return;
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj) return;

    if (
      mission.id === 'mission-10' &&
      obj.id === 'm10-use-stall' &&
      targetId === 'restroom-usable-stall-door'
    ) {
      return;
    }

    if (
      (obj.type === 'interact' || obj.type === 'collect' || obj.type === 'activate_switch') &&
      obj.targetId === targetId
    ) {
      if (targetId === 'm7-wolt-bag') {
        this.eventBus.emit('mission:scriptEvent', { eventId: 'm7_wolt_bag_cutscene' });
      }
      this.completeCurrentObjective();
      return;
    }

    if (mission.id === 'mission-09' && targetId === 'm9-manager-call' && obj.id === 'm9-hang-up') {
      this.completeCurrentObjective();
      return;
    }

    if (mission.id === 'mission-10') {
      if (targetId === 'restroom-sink-mirror' && obj.id === 'm10-wash-hands') {
        this.completeCurrentObjective();
        return;
      }
    }

    if (mission.id === 'mission-08' && targetId === 'm8-intruders-neutralized') {
      if (!this.m8CctvChecked) {
        this.m8ConfrontedOutOfOrder = true;
      }
      const confrontIdx = mission.objectives.findIndex((o) => o.id === 'm8-confront-intruders');
      if (confrontIdx >= 0) {
        this.objectiveIndex = confrontIdx;
        this.completeCurrentObjective();
      }
      return;
    }

    // Opening Mission 1 (mission-00): approaching & questioning the thieves directly skips the reach trigger seamlessly.
    // (CCTV check is a mandatory earlier objective now, so m0CctvChecked is always set before confrontation.)
    if (
      mission.id === 'mission-00' &&
      targetId === 'm0-suspects-question' &&
      obj.id === 'm0-head-outside'
    ) {
      const qIdx = mission.objectives.findIndex((o) => o.id === 'm0-question-suspects');
      if (qIdx >= 0) {
        this.objectiveIndex = qIdx;
        this.completeCurrentObjective();
      }
      return;
    }

    // Investigative discovery in Mission 03: finding a physical clue early skips remaining interviews
    if (mission.id === 'mission-03') {
      if (targetId === 'm3-watch-box-clue' && obj.id === 'm3-gather-clues') {
        const idx = mission.objectives.findIndex((o) => o.id === 'm3-inspect-watch-box');
        if (idx >= 0) {
          this.clearAllNpcOverrides();
          this.completedSubTargets.clear();
          this.objectiveIndex = idx;
          this.completeCurrentObjective();
        }
        return;
      }

      if (
        targetId === 'm3-missing-watch' &&
        (obj.id === 'm3-gather-clues' || obj.id === 'm3-inspect-watch-box')
      ) {
        const idx = mission.objectives.findIndex((o) => o.id === 'm3-find-watch');
        if (idx >= 0) {
          this.clearAllNpcOverrides();
          this.completedSubTargets.clear();
          this.objectiveIndex = idx;
          this.completeCurrentObjective();
        }
      }
    }

    // Mission 05: Confronting the suspect OR inspecting his dropped scented IKEA bag advances to bottle recovery
    if (mission.id === 'mission-05') {
      if (
        (targetId === 'm5-suspect-confront' || targetId === 'm5-clue-bag') &&
        (obj.id === 'm5-tail-suspect' || obj.id === 'm5-inspect-bag-clue')
      ) {
        const bagIdx = mission.objectives.findIndex((o) => o.id === 'm5-inspect-bag-clue');
        if (bagIdx >= 0) {
          this.objectiveIndex = bagIdx;
          this.completeCurrentObjective();
        }
      }
      return;
    }

    // Mission 07: interacting with the stolen Wolt bag directly advances past Control Room arrival if needed
    if (
      mission.id === 'mission-07' &&
      targetId === 'm7-wolt-bag' &&
      obj.id === 'm7-return-control'
    ) {
      this.eventBus.emit('mission:scriptEvent', { eventId: 'm7_wolt_bag_cutscene' });
      const woltIdx = mission.objectives.findIndex((o) => o.id === 'm7-check-wolt');
      if (woltIdx >= 0) {
        this.objectiveIndex = woltIdx;
        this.completeCurrentObjective();
      }
    }
  }

  notifyNpcTalked(npcId: string): void {
    if (this.status !== 'active' || this.controlRoomLockState === 'required' || this.deferredAction) return;
    const obj = this.getActiveObjective();
    if (!obj || obj.type !== 'talk_npc' || !obj.targetIds) return;
    if (!obj.targetIds.includes(npcId) || this.completedSubTargets.has(npcId)) return;

    this.completedSubTargets.add(npcId);
    // Clear override for this NPC immediately so completed mission dialogue never repeats
    this.npcs.get(npcId)?.setMissionDialogue(null, null);

    const needed = obj.requiredCount ?? obj.targetIds.length;
    const doneCount =
      obj.targetIds.filter((id) => this.completedSubTargets.has(id)).length +
      (this.completedSubTargets.has('cctv-cam01') ? 1 : 0);
    if (doneCount >= needed) {
      this.completeCurrentObjective();
    } else {
      this.eventBus.emit('mission:notification', {
        kind: 'objective_done',
        title: i18n.t('mission.banner.clueGathered', { done: doneCount, needed }),
        subtitle: this.localize(obj.titleKey, obj.title),
      });
      this.emitState();
    }
  }

  continueAfterCompletion(): void {
    if (this.status !== 'completed_screen') return;
    this.dismissCompletionModal();

    if (this.testingMode) {
      this.status = 'idle';
      this.testingMission = null;
      this.clearAllNpcOverrides();
      this.emitState(false);
      return;
    }

    const nextIndex = this.findNextUncompletedMissionIndex(this.missionIndex + 1);
    if (nextIndex >= 0) {
      this.activateMission(nextIndex);
    } else {
      this.status = 'campaign_complete';
      this.clearAllNpcOverrides();
      this.emitState();
    }
  }

  private activateMission(index: number, startObjectiveIndex = 0): void {
    const mission = this.missions[index];
    if (!mission || this.completedMissionIds.has(mission.id)) return;

    const maxObj = Math.max(0, mission.objectives.length - 1);
    const clampedObj = Math.max(0, Math.min(startObjectiveIndex, maxObj));

    if (mission.id === 'mission-09') this.m9RadioDelivered = false;
    this.missionIndex = index;
    this.objectiveIndex = clampedObj;
    this.status = 'active';
    this.completedSubTargets.clear();
    this.clearAllNpcOverrides();

    if (clampedObj === 0) {
      this.runMissionStartHooks(mission);
    }
    this.setupObjectiveHooks();
    this.emitState();
  }

  private runMissionStartHooks(mission: MissionDefinition): void {
    // A ringing phone from the previous mission must not leak into this one.
    if (this.phone.getActiveCall()) this.phone.endCall();
    // Non-manager work alerts (Yossi, Avi, security system, Kfir himself) stay on the phone.
    if (mission.openingPhoneMessage) {
      this.phone.receiveMessage(
        this.localize(mission.openingPhoneMessage.senderKey, mission.openingPhoneMessage.sender),
        this.localize(mission.openingPhoneMessage.textKey, mission.openingPhoneMessage.text),
        undefined,
        true,
        'work',
        mission.openingPhoneMessage.textKey,
        mission.openingPhoneMessage.senderKey,
      );
    }

    if (mission.id === 'mission-09') {
      this.phone.deliverShiranMilestone('m9-trigger');
      this.triggerLastShiftManagerRadio();
    }

    if (mission.id === 'mission-08') {
      sfx.playSecurityAlert();
      sfx.playRadio();
      this.phone.triggerIncomingCall({
        ...CALL_SCENARIOS.ikea_security,
        onAnswer: () => {
          this.phone.setActiveThread('work');
        },
      });
    }

    // Manager briefings arrive once, as a walkie-talkie dialogue scene. When a
    // mission already has an opening dialogue with the manager, that dialogue
    // IS the radio scene — the old duplicate phone text is gone.
    if (mission.openingDialogue) {
      this.startDialogueScene(
        this.localize(mission.openingDialogue.titleKey, mission.openingDialogue.title),
        this.markRadioLines(mission.openingDialogue.lines),
      );
    } else if (mission.openingRadioMessage) {
      const radio = mission.openingRadioMessage;
      if (mission.id === 'mission-05') {
        this.startManagerRadioScene([
          {
            speaker: 'SHIFT MANAGER',
            speakerKey: 'speaker.SHIFT MANAGER',
            text: 'Kfir, police just logged the van outside. Breathe for ten seconds, because Danny says a Le Male Le Parfum bottle vanished upstairs in Showroom.',
            textKey: 'm5.call.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Of course it did—back to Floor 2. Tell Danny I will inspect the fragrance display right away.',
            textKey: 'm5.call.2',
          },
        ]);
      } else {
        this.startManagerRadioScene([
          {
            speaker: radio.sender,
            speakerKey: radio.senderKey,
            text: radio.text,
            textKey: radio.textKey,
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Copy that — on it.',
            textKey: 'radio.ack',
          },
        ]);
      }
    }

    const ordinal = this.resolveCampaignOrdinal(mission.id);
    const firstObj = mission.objectives[0] ?? null;
    this.eventBus.emit('mission:notification', {
      kind: 'started',
      missionId: mission.id,
      title: formatMissionBannerTitle(mission.id, 'started', ordinal, this.missions),
      subtitle: this.resolveDisplayTitle(mission, firstObj),
      subtitleKey: firstObj?.phaseTitleKey ?? mission.titleKey,
    });
  }

  private setupObjectiveHooks(): void {
    this.clearAllNpcOverrides();
    const obj = this.getActiveObjective();
    if (!obj) return;

    if (obj.onStartEvent) {
      this.eventBus.emit('mission:scriptEvent', { eventId: obj.onStartEvent });
    }

    if (obj.id === 'm10-wash-hands') {
      return;
    }

    if (obj.id === 'm7-check-wolt') {
      this.m7CutsceneDialogueDelivered = true;
      this.eventBus.emit('mission:scriptEvent', { eventId: 'm7_wolt_bag_cutscene' });
    }

    if (obj.id === 'm9-hang-up' && !this.m9RadioDelivered) {
      this.triggerLastShiftManagerRadio();
    }

    if (obj.type === 'talk_npc' && obj.targetIds) {
      for (const npcId of obj.targetIds) {
        const npc = this.npcs.get(npcId);
        if (!npc) continue;
        const resolver = obj.npcDialogueResolver?.[npcId];
        const staticLines = obj.npcDialogues?.[npcId] ?? null;
        const dialogueSource = resolver
          ? () => resolver(this.getInvestigationState())
          : staticLines;
        npc.setMissionDialogue(dialogueSource, (id) => {
          this.notifyNpcTalked(id);
        });
      }
    }

    // Optional supporting friend hints during active search steps (e.g., David in Restaurant during M03)
    if (obj.id === 'm3-find-watch' || obj.id === 'm3-inspect-watch-box') {
      const david = this.npcs.get('friend-david');
      david?.setMissionDialogue(
        [
          {
            speaker: 'DAVID',
            speakerKey: 'speaker.DAVID',
            text: 'Looking for something shiny? Somebody left a heavy gold watch right by the meatball counter.',
            textKey: 'm3.davidHint.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Right next to the lingonberry tray—classic. Thanks, David.',
            textKey: 'm3.davidHint.2',
          },
        ],
        null,
      );
    }

    // Contextual employee reactions during M08 Security Breach
    if (this.getActiveMission()?.id === 'mission-08') {
      this.npcs.get('employee-yossi')?.setMissionDialogue(
        [
          {
            speaker: 'YOSSI (WAREHOUSE)',
            speakerKey: 'speaker.YOSSI (WAREHOUSE)',
            text: 'Somebody in dark gear sprinted down Aisle 02 and sparked the junction box before heading toward the exit!',
            textKey: 'm8.npc.yossi.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Stay clear of Aisle 02, Yossi—I’m cutting their bypass right now.',
            textKey: 'm8.npc.yossi.2',
          },
        ],
        null,
      );
      this.npcs.get('employee-maya')?.setMissionDialogue(
        [
          {
            speaker: 'MAYA (LIVING ROOM)',
            speakerKey: 'speaker.MAYA (LIVING ROOM)',
            text: 'Our Showroom tablets all lost signal at once—there’s a blinking red box by the east bridge near Kitchens!',
            textKey: 'm8.npc.maya.1',
          },
        ],
        null,
      );
      this.npcs.get('employee-danny')?.setMissionDialogue(
        [
          {
            speaker: 'DANNY (SHOWROOM)',
            speakerKey: 'speaker.DANNY (SHOWROOM)',
            text: 'I locked the Showroom register till you clear the alert, Kfir. Be careful out there!',
            textKey: 'm8.npc.danny.1',
          },
        ],
        null,
      );
    }

    // Contextual Control Room guard lines during Mission 5 Lunch Break -> Wolt discovery
    if (
      this.getActiveMission()?.id === 'mission-07' &&
      (obj.id === 'm7-return-control' || obj.id === 'm7-check-wolt')
    ) {
      this.npcs.get('guard-avi')?.setMissionDialogue(
        [
          {
            speaker: 'AVI (SECURITY)',
            speakerKey: 'speaker.AVI (SECURITY)',
            text: "Cameras are green across all three floors, Kfir. Grab your Wolt bag at the staff table upstairs—and don't leave the fries unattended!",
            textKey: 'm7.npc.avi.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Copy that, Avi—heading up to grab my lunch before it gets cold.',
            textKey: 'm7.npc.avi.2',
          },
        ],
        null,
      );
      this.npcs.get('guard-omer')?.setMissionDialogue(
        [
          {
            speaker: 'OMER (SECURITY)',
            speakerKey: 'speaker.OMER (SECURITY)',
            text: "I swear I didn't touch the staff table upstairs, bro... though it sure smelled like shawarma around here twenty minutes ago.",
            textKey: 'm7.npc.omer.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Relax, Omer—I am heading up to check on my order right now.',
            textKey: 'm7.npc.omer.2',
          },
        ],
        null,
      );
    }
  }

  completeCurrentObjective(): void {
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj || this.status !== 'active' || this.deferredAction) return;

    if (obj.onCompleteEvent) {
      if (obj.onCompleteEvent === 'm5_collect_perfume') {
        this.grantedRewardItemIds.add('perfume-jpg-le-male');
        this.collectibles?.grantRewardItem(
          'perfume-jpg-le-male',
          i18n.t('item.perfume-jpg-le-male'),
        );
      }
      this.eventBus.emit('mission:scriptEvent', { eventId: obj.onCompleteEvent });
    }

    const advanceOrFinish = (): void => {
      this.completedSubTargets.clear();
      if (this.objectiveIndex + 1 < mission.objectives.length) {
        this.objectiveIndex += 1;
        const nextObj = this.getActiveObjective();
        const nextTitle = nextObj ? this.localize(nextObj.titleKey, nextObj.title) : '';
        this.eventBus.emit('mission:notification', {
          kind: 'new_objective',
          missionId: mission.id,
          title: i18n.t('mission.banner.objectiveDone'),
          subtitle: nextObj ? i18n.t('mission.banner.nextPrefix', { title: nextTitle }) : '',
          subtitleKey: nextObj ? 'mission.banner.nextPrefix' : undefined,
        });
        this.setupObjectiveHooks();
        this.emitState();
      } else if (mission.id === 'mission-09') {
        this.beginHomeEnding();
      } else {
        this.completeActiveMission();
      }
    };

    if (obj.completionDialogue) {
      if (this.m7CutsceneDialogueDelivered && obj.id === 'm7-check-wolt') {
        this.m7CutsceneDialogueDelivered = false;
        advanceOrFinish();
        return;
      }
      // Wait for story dialogue to finish cleanly before advancing/showing completion modal
      this.deferredAction = advanceOrFinish;
      let lines = obj.completionDialogue.lines;
      let speaker = this.localize(obj.completionDialogue.speakerKey, obj.completionDialogue.speaker);
      if (
        mission.id === 'mission-08' &&
        obj.id === 'm8-confront-intruders' &&
        (this.m8ConfrontedOutOfOrder || !this.m8CctvChecked)
      ) {
        speaker = i18n.t('speaker.INTRUDER');
        lines = [
          {
            speaker: i18n.t('speaker.INTRUDER'),
            speakerKey: 'speaker.INTRUDER',
            text: "Wait—how did you find us so fast?! You didn't even check the control room!",
            textKey: 'm8.confront.outOfOrder',
          },
          {
            speaker: i18n.t('speaker.KFIR'),
            speakerKey: 'speaker.KFIR',
            text: 'Both intruders are down and zip-tied! Now secure the stolen hardware duffel before backup clears the lot.',
            textKey: 'm8.confrontDone.1',
          },
        ];
      }
      this.startDialogueScene(
        speaker,
        this.markRadioLines(lines),
        () => {
          const action = this.deferredAction;
          this.deferredAction = null;
          action?.();
        },
      );
      return;
    }

    advanceOrFinish();
  }

  hasCheckedControlRoomCctv(missionId?: string): boolean {
    const id = missionId ?? this.getActiveMission()?.id;
    if (id === 'mission-00') return this.m0CctvChecked;
    if (id === 'mission-08') return this.m8CctvChecked;
    return false;
  }

  isConfrontedOutOfOrder(missionId?: string): boolean {
    const id = missionId ?? this.getActiveMission()?.id;
    if (id === 'mission-00') return this.m0ConfrontedOutOfOrder;
    if (id === 'mission-08') return this.m8ConfrontedOutOfOrder;
    return false;
  }

  setControlRoomCctvChecked(missionId: string, checked = true): void {
    if (missionId === 'mission-00') this.m0CctvChecked = checked;
    if (missionId === 'mission-08') this.m8CctvChecked = checked;
  }

  setConfrontedOutOfOrder(missionId: string, outOfOrder = true): void {
    if (missionId === 'mission-00') this.m0ConfrontedOutOfOrder = outOfOrder;
    if (missionId === 'mission-08') this.m8ConfrontedOutOfOrder = outOfOrder;
  }

  private skipToHomeArrival(): void {
    const mission = this.getActiveMission();
    if (!mission || mission.id !== 'mission-09') return;
    const homeIdx = mission.objectives.findIndex((o) => o.id === 'm9-drive-home');
    if (homeIdx >= 0) this.objectiveIndex = homeIdx;
    this.beginHomeEnding();
  }

  private beginHomeEnding(): void {
    this.status = 'ending';
    this.clearAllNpcOverrides();
    this.eventBus.emit('mission:scriptEvent', { eventId: 'm9_start_ending' });
    this.emitState();
  }

  private triggerLastShiftManagerRadio(): void {
    if (this.m9RadioDelivered) return;
    this.m9RadioDelivered = true;
    this.startManagerRadioScene(
      [
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Kfir! Amazing job stopping that breach. Before you clock out, I have one tiny favor—',
          textKey: 'm9.call.1',
        },
        {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          text: "Boss, I tracked down Lior's stolen cologne, saved a ribeye, survived Code Brown, and stopped a store breach. Shiran is waiting—radio off, talk to me tomorrow!",
          textKey: 'm9.radio.2',
        },
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Fair enough... you earned it, Kfir. Go home to Shiran—see you next shift!',
          textKey: 'm9.radio.3',
        },
      ],
      () => {
        // Switching the radio off is the new "hang up": same objective, same flow.
        if (this.getActiveObjective()?.id === 'm9-hang-up') {
          this.completeCurrentObjective();
        }
      },
    );
  }

  private completeActiveMission(skipModal = false): void {
    const mission = this.getActiveMission();
    if (!mission || this.completedMissionIds.has(mission.id)) return;

    this.completedMissionIds.add(mission.id);
    this.clearAllNpcOverrides();

    const missionTitle = this.localize(mission.titleKey, mission.title);
    const completionMsg = this.localize(mission.completionMessageKey, mission.completionMessage);
    const itemName = mission.reward.itemName
      ? this.localize(mission.reward.itemNameKey, mission.reward.itemName)
      : undefined;

    // Grant rewards exactly once
    this.money += mission.reward.money;
    if (mission.reward.itemId && itemName) {
      this.grantedRewardItemIds.add(mission.reward.itemId);
      this.collectibles?.grantRewardItem(mission.reward.itemId, itemName);
    }

    // Milestone-triggered Shiran & Friends Group Chat updates
    if (mission.id === 'mission-02') {
      this.phone.deliverShiranMilestone('m2-complete');
      this.phone.deliverFriendsMilestone('m2-complete');
    } else if (mission.id === 'mission-03') {
      this.phone.deliverFriendsMilestone('m3-daytona');
    } else if (mission.id === 'mission-04') {
      this.phone.deliverShiranMilestone('m4-complete');
    } else if (mission.id === 'mission-05') {
      // Archived from the campaign (F3 only): Shiran's late-shift "wrapping up"
      // milestone stays tied to m5 rather than moving to the new mission-00 opener.
      this.phone.deliverShiranMilestone('m5-complete');
    } else if (mission.id === 'mission-07') {
      this.phone.deliverShiranMilestone('m7-complete');
      this.phone.deliverFriendsMilestone('m7-complete');
    } else if (mission.id === 'mission-08') {
      this.phone.deliverShiranMilestone('m8-complete');
      this.phone.deliverFriendsMilestone('m8-complete');
    }

    const hasRemaining = this.findNextUncompletedMissionIndex(this.missionIndex + 1) >= 0;
    const isCampaignEnd = !this.testingMode && !hasRemaining;
    const ordinal = this.resolveCampaignOrdinal(mission.id);
    this.status = 'completed_screen';

    this.eventBus.emit('mission:notification', {
      kind: 'completed',
      missionId: mission.id,
      title: formatMissionBannerTitle(mission.id, 'completed', ordinal, this.missions),
      subtitle: missionTitle,
      subtitleKey: mission.titleKey,
    });

    if (!skipModal) {
      this.eventBus.emit('mission:completionModal', {
        open: true,
        missionId: mission.id,
        title: formatMissionModalTitle(mission.id, missionTitle, ordinal, this.missions),
        message: completionMsg,
        moneyReward: mission.reward.money,
        itemReward: itemName,
        isCampaignEnd,
      });
    }

    this.emitState();
  }

  private clearAllNpcOverrides(): void {
    for (const npc of this.npcs.values()) {
      npc.setMissionDialogue(null, null);
    }
  }

  private emitState(persist = true): void {
    this.eventBus.emit('mission:stateChanged', this.getSnapshot());
    if (persist && !this.testingMode) {
      this.onStatePersist?.();
    }
  }
}
