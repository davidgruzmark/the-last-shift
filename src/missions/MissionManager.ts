import * as THREE from 'three';
import { sfx } from '../audio/SoundEffects';
import {
  RETIRED_COLLECTIBLE_IDS,
  type CollectibleManager,
} from '../collectibles/CollectibleManager';
import type { EventBus, GameEvents } from '../core/EventBus';
import { CAMPAIGN_REVISION, SAVE_VERSION, type CampaignSaveData } from '../core/SaveManager';
import { i18n } from '../i18n/LocalizationManager';
import type { DialogueLine, DialogueManager } from '../npcs/DialogueManager';
import type { NPCInteraction } from '../npcs/NPCInteraction';
import type { FloorState } from '../player/PlayerController';
import type { PhoneManager } from '../ui/PhoneManager';
import { RESTROOM_BOUNDS } from '../world/RestroomBuilder';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import {
  ALL_CAMPAIGN_MISSIONS,
  CAMPAIGN_MISSIONS,
  formatMissionBannerTitle,
  formatMissionModalTitle,
  getCampaignOrdinal,
  REMOVED_MISSION_IDS,
} from './MissionDefinitions';
import {
  buildCourierLines,
  buildGiantRadioLines,
  buildWoltOrderLines,
  migrateWoltObjectiveIndex,
  WOLT_COURIER_INTERACT_ID,
  WOLT_ORDER_INTERACT_ID,
  WOLT_RADIO_INTERACT_ID,
} from './WoltBridge';
import type {
  InvestigationState,
  MissionDefinition,
  MissionObjectiveDef,
  PerfumeChoice,
} from './MissionObjectives';

/**
 * Where Lior waits when Kfir is inside the Floor 2 restroom at mission-00
 * start: outside the entrance (west wall x=35, opening z 16.0..18.4),
 * never inside by the sinks.
 */
export const LIOR_RESTROOM_WAIT_POS = new THREE.Vector3(33.8, 5.8, 17.2);

export type CampaignStatus = 'idle' | 'active' | 'completed_screen' | 'campaign_complete' | 'ending';
export type ControlRoomLockState = 'none' | 'required' | 'secured';

export interface MissionSnapshot {
  missionId: string | null;
  missionNumber: number;
  campaignOrdinal: number | null;
  title: string;
  objectiveTitle: string;
  progressText: string;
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
  private readonly completedMissionIds = new Set<string>();
  private readonly completedSubTargets = new Set<string>();
  private readonly grantedRewardItemIds = new Set<string>();
  private controlRoomLockState: ControlRoomLockState = 'none';
  private deferredAction: (() => void) | null = null;
  // Perfume drawer: the choice dialogue waits a beat after [E] so the
  // drawer can slide open and both bottles are actually seen standing in
  // the tray before Kfir has to pick one (the dialogue camera otherwise
  // cuts straight to his face and the bottles are never visible).
  private pendingPerfumeDialogue: { timer: number; start: () => void } | null = null;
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
  // Wolt bridge scene guard: bumped whenever a reset/test/restore cancels
  // a playing scripted scene so its onClose cannot advance the wrong flow.
  private woltSceneToken = 0;
  private woltOrderChoice: string | null = null;
  private m9RadioDelivered = false;
  private perfumeChoice: PerfumeChoice | null = null;
  private stellaTakenHome = false;
  private stellaAlreadyHad = false;
  // Lior runs to Kfir at mission-00 start (see updateLiorRunToKfir).
  private liorRunTimer = 0;
  private liorRepathTimer = 0;
  private liorBestDist = Infinity;
  private liorStuckTimer = 0;
  private readonly pendingDialogueScenes: Array<{
    title: string;
    lines: DialogueLine[];
    onClose?: () => void;
    onChoice?: (choiceId: string) => void;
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
        this.startDialogueScene(next.title, next.lines, next.onClose, next.onChoice);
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
    this.eventBus.on('collectible:collected', ({ id }) => {
      if (
        id === 'beer-stella-artois' &&
        this.status === 'active' &&
        this.getActiveMission()?.id === 'mission-09' &&
        this.getActiveObjective()?.id === 'm9-take-stella'
      ) {
        this.stellaAlreadyHad = false;
        this.completeCurrentObjective();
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
  private startDialogueScene(
    title: string,
    lines: DialogueLine[],
    onClose?: () => void,
    onChoice?: (choiceId: string) => void,
  ): void {
    if (this.dialogue.isActive()) {
      this.pendingDialogueScenes.push({ title, lines, onClose, onChoice });
      return;
    }
    if (lines.some((line) => line.channel === 'radio')) {
      sfx.playRadio();
    }
    this.dialogue.start(title, lines, onClose, onChoice);
  }

  getPerfumeChoice(): PerfumeChoice | null {
    return this.perfumeChoice;
  }

  /** True once Kfir has the Stella for the ending (taken now or earlier). */
  hasStellaTakenHome(): boolean {
    return this.stellaTakenHome;
  }

  /** Records the mission-11 drawer pick, plays the spray scene, and persists. */
  private applyPerfumeChoice(choiceId: string): void {
    if (choiceId !== 'acqua-di-gio' && choiceId !== 'le-male-le-parfum') return;
    this.perfumeChoice = choiceId;
    this.eventBus.emit('mission:scriptEvent', {
      eventId: `m11_perfume_spray:${choiceId}`,
    });
    this.emitState();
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
    const shiranBreakInState = this.phone.getShiranBreakInState();
    return {
      campaignRevision: CAMPAIGN_REVISION,
      missionIndex: this.missionIndex,
      activeMissionId: this.getActiveMission()?.id,
      objectiveIndex: this.objectiveIndex,
      status: this.status,
      completedMissions: Array.from(this.completedMissionIds),
      completedSubTargets: Array.from(this.completedSubTargets),
      rewardItemIds: Array.from(this.grantedRewardItemIds),
      perfumeChoice: this.perfumeChoice ?? undefined,
      stellaTakenHome: this.stellaTakenHome || undefined,
      m0StoppedSuspects: extra?.m0StoppedSuspects ?? [],
      m8NeutralizedIntruders: extra?.m8NeutralizedIntruders ?? [],
      shiranBreakInState:
        shiranBreakInState === 'none' ? undefined : shiranBreakInState,
      controlRoomLockState: this.controlRoomLockState,
    };
  }

  /**
   * Shiran's break-in message follows campaign progress, never the other
   * way round: before mission-08 is completed it does not exist (even if
   * a save or snapshot claims otherwise); after completion it is pending
   * until answered, across reloads.
   */
  private reconcileShiranBreakInState(data: CampaignSaveData): void {
    if (!this.completedMissionIds.has('mission-08')) {
      this.phone.restoreShiranBreakInState('none');
      return;
    }
    const state =
      data.shiranBreakInState ??
      (this.phone.getShiranBreakInState() === 'answered' ? 'answered' : 'pending');
    this.phone.restoreShiranBreakInState(state);
  }

  restoreSaveState(data: CampaignSaveData): boolean {
    if (this.missions.length === 0) return false;

    this.m0CctvChecked = false;
    this.m8CctvChecked = false;
    this.m0ConfrontedOutOfOrder = false;
    this.m8ConfrontedOutOfOrder = false;
    this.woltSceneToken += 1;
    this.woltOrderChoice = null;

    this.testingMode = false;
    this.testingMission = null;
    this.testingActivityId = null;
    this.savedCampaignBeforeTest = null;
    this.deferredAction = null;
    this.pendingPerfumeDialogue = null;
    this.lastEmittedTailStatus = '';
    this.completedMissionIds.clear();
    for (const id of data.completedMissions) {
      if (this.missions.some((m) => m.id === id)) {
        this.completedMissionIds.add(id);
      }
    }
    this.perfumeChoice = data.perfumeChoice ?? null;
    this.stellaTakenHome =
      data.stellaTakenHome === true ||
      ((data.status === 'ending' || data.status === 'campaign_complete') &&
        (data.collectedIds?.includes('beer-stella-artois') ?? false));
    this.resetLiorRunState();

    // Revision 3 final order (Perfume Drawer -> Security -> Steak -> Code
    // Brown -> Lior -> Last Shift). Pre-reorder saves keep their active
    // mission identity/objective and completed flags; anyone already past
    // the 06:00 start has the perfume drawer marked done so they are never
    // sent back to shift start, and progression wraps to the earliest
    // uncompleted mission so reordered slots (e.g. Security) are not skipped.
    const preReorderSave = (data.campaignRevision ?? 1) < 3;
    const pastShiftStart =
      this.completedMissionIds.size > 0 ||
      // Objective progress only counts inside a current campaign mission;
      // progress in an archived mission does not skip the 06:00 start.
      (data.objectiveIndex > 0 &&
        data.activeMissionId !== undefined &&
        this.missions.some((m) => m.id === data.activeMissionId)) ||
      data.status === 'completed_screen' ||
      data.status === 'campaign_complete' ||
      data.status === 'ending' ||
      (data.activeMissionId !== undefined &&
        ['mission-07', 'mission-10', 'mission-08', 'mission-09'].includes(data.activeMissionId));
    if (
      preReorderSave &&
      pastShiftStart &&
      this.missions.some((m) => m.id === 'mission-11')
    ) {
      this.completedMissionIds.add('mission-11');
    }

    const hasUntouchedZeroProgressLegacyStart =
      this.missions[0]?.id === 'mission-11' &&
      data.activeMissionId !== 'mission-11' &&
      data.status === 'active' &&
      data.objectiveIndex === 0 &&
      (data.money ?? 0) === 0 &&
      data.completedMissions.length === 0 &&
      data.completedSubTargets.length === 0 &&
      data.rewardItemIds.length === 0 &&
      (data.m0StoppedSuspects?.length ?? 0) === 0 &&
      (data.m8NeutralizedIntruders?.length ?? 0) === 0;

    if (hasUntouchedZeroProgressLegacyStart) {
      this.perfumeChoice = null;
      this.completedMissionIds.clear();
      this.completedSubTargets.clear();
      this.grantedRewardItemIds.clear();
      this.controlRoomLockState = 'none';
      this.missionIndex = -1;
      this.objectiveIndex = 0;
      this.status = 'idle';
      this.reconcileShiranBreakInState(data);
      this.activateMission(0);
      return true;
    }

    this.reconcileShiranBreakInState(data);

    let resolvedIdx =
      data.activeMissionId !== undefined
        ? this.missions.findIndex((m) => m.id === data.activeMissionId)
        : -1;

    // Revision 2 rewrote mission-00 (Lior's Loss): objective indices/sub-targets
    // from an older save no longer map onto the new objective list, so restart
    // that mission cleanly instead of resuming mid-flow at a wrong objective.
    // Only revision-1 mission-00 objectives are stale; revision-2 saves
    // resume Lior's Loss at the same objective under the new order.
    let resetObj =
      (data.campaignRevision ?? 1) < 2 && data.activeMissionId === 'mission-00';
    let allActiveCompleted = false;
    // True when the saved active mission is no longer in the campaign (e.g.
    // archived mission-05) and resolvedIdx already points at the next mission.
    let advancedPastArchivedMission = false;
    if (
      resolvedIdx >= 0 &&
      data.status === 'active' &&
      this.completedMissionIds.has(this.missions[resolvedIdx].id)
    ) {
      // Active pointer already completed (reorder/manual save): fall through
      // to the earliest uncompleted mission instead of replaying it.
      resolvedIdx = -1;
    }
    if (resolvedIdx < 0) {
      advancedPastArchivedMission = true;
      // Legacy save pointed to an excluded/removed mission (e.g., M01, M02, M04),
      // lacked activeMissionId, or pointed at a completed mission -> resume at
      // the earliest uncompleted mission in the current order.
      const nextActiveIdx = this.findNextUncompletedMissionIndex(0);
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
    // Revision 4 rewrote mission-07 with the Wolt bridge intro: pre-4
    // objective indices map onto the new stages (old stolen-bag check ->
    // meet the courier; past the intro -> restaurant/steak).
    const migratedObjIndex =
      !resetObj &&
      (data.campaignRevision ?? 1) < 4 &&
      targetMission.id === 'mission-07' &&
      data.activeMissionId === 'mission-07'
        ? migrateWoltObjectiveIndex(data.objectiveIndex)
        : data.objectiveIndex;
    const clampedObj = resetObj ? 0 : Math.max(0, Math.min(migratedObjIndex, maxObj));

    this.completedSubTargets.clear();
    if (!resetObj) {
      for (const sub of data.completedSubTargets) {
        this.completedSubTargets.add(sub);
      }
    }
    this.grantedRewardItemIds.clear();
    for (const rewardId of data.rewardItemIds) {
      // Retired/hidden collectibles (JPG, Casio, Omega, Rolex) are dropped
      // from old saves so they cannot reappear or break counts.
      if (RETIRED_COLLECTIBLE_IDS.has(rewardId)) continue;
      this.grantedRewardItemIds.add(rewardId);
      const rewardMission = ALL_CAMPAIGN_MISSIONS.find((m) => m.reward.itemId === rewardId);
      const itemName = rewardMission?.reward.itemNameKey
        ? i18n.t(rewardMission.reward.itemNameKey)
        : rewardMission?.reward.itemName ?? rewardId;
      this.collectibles?.grantRewardItem(rewardId, itemName);
    }

    // Legacy save money is ignored (cash bonuses removed in Part G).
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
      this.reconcileShiranBreakInState(data);
      this.activateMission(this.missions.findIndex((m) => m.id === 'mission-09'));
      return true;
    }

    // Ensure if save captured a completion modal open cleanly at reload, run the next mission transition cleanly
    if (this.status === 'completed_screen') {
      // Archived-mission saves already resolved to the earliest uncompleted
      // mission above; don't skip one more. Otherwise wrap around so a
      // pre-reorder save finishing Lior still reaches Security/Steak/Code.
      const nextIdx = advancedPastArchivedMission
        ? this.missionIndex
        : this.findNextUncompletedMissionIndex(this.missionIndex + 1, true);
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
    this.woltSceneToken += 1;
    this.woltOrderChoice = null;
    this.pendingDialogueScenes.length = 0;
    this.deferredAction = null;
    this.pendingPerfumeDialogue = null;
    this.testingMode = false;
    this.testingMission = null;
    this.testingActivityId = null;
    this.savedCampaignBeforeTest = null;
    for (const rewardId of this.grantedRewardItemIds) {
      this.collectibles?.revokeRewardItem(rewardId);
    }
    this.grantedRewardItemIds.clear();
    this.perfumeChoice = null;
    this.stellaTakenHome = false;
    this.resetLiorRunState();
    this.phone.restoreShiranBreakInState('none');
    this.completedMissionIds.clear();
    this.completedSubTargets.clear();
    this.clearAllNpcOverrides();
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
    this.pendingPerfumeDialogue = null;
    this.revokeTemporaryTestRewards();

    this.testingActivityId = null;
    this.m0CctvChecked = false;
    this.m8CctvChecked = false;
    this.m0ConfrontedOutOfOrder = false;
    this.m8ConfrontedOutOfOrder = false;
    this.woltSceneToken += 1;
    this.woltOrderChoice = null;
    this.testingMission = mission;
    if (mission.id === 'mission-11') this.perfumeChoice = null;
    this.resetLiorRunState();
    this.objectiveIndex = 0;
    this.status = 'active';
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
    this.pendingPerfumeDialogue = null;
    this.revokeTemporaryTestRewards();

    this.testingMission = null;
    this.testingActivityId = activityId;
    this.objectiveIndex = 0;
    this.status = 'idle';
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
    this.pendingPerfumeDialogue = null;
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
      perfumeChoice: this.perfumeChoice,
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
    const remainingIdx = this.findNextUncompletedMissionIndex(0);
    if (remainingIdx >= 0) {
      this.status = 'idle';
      this.activateMission(remainingIdx);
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
          // Counter NPCs (the cashier) are marked on the customer side,
          // where Kfir can actually reach and talk to them.
          if (liveNpc) return liveNpc.getObjectiveMarkerPosition();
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

  private findNextUncompletedMissionIndex(startFrom: number, wrap = false): number {
    for (let i = Math.max(0, startFrom); i < this.missions.length; i++) {
      if (!this.completedMissionIds.has(this.missions[i].id)) {
        return i;
      }
    }
    if (wrap) {
      for (let i = 0; i < Math.min(Math.max(0, startFrom), this.missions.length); i++) {
        if (!this.completedMissionIds.has(this.missions[i].id)) {
          return i;
        }
      }
    }
    return -1;
  }

  private resetLiorRunState(): void {
    this.liorRunTimer = 0;
    this.liorRepathTimer = 0;
    this.liorBestDist = Infinity;
    this.liorStuckTimer = 0;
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
      status: this.status,
      completedMissions: Array.from(this.completedMissionIds),
      testingMode: this.testingMode,
      testingActivityId: this.testingActivityId,
    };
  }

  update(dt: number, playerPos: THREE.Vector3, playerFloor?: FloorState): void {
    if (this.pendingPerfumeDialogue) {
      this.pendingPerfumeDialogue.timer -= dt;
      if (this.pendingPerfumeDialogue.timer <= 0) {
        const { start } = this.pendingPerfumeDialogue;
        this.pendingPerfumeDialogue = null;
        start();
      }
    }
    if (this.status !== 'active' || this.controlRoomLockState === 'required' || this.deferredAction) {
      return;
    }
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!obj) return;

    if (mission?.id === 'mission-00' && obj.id === 'm0-talk-lior') {
      this.updateLiorRunToKfir(dt, playerPos);
      return;
    }

    if (mission?.id === 'mission-09' && obj.id !== 'm9-hang-up') {
      const home = WORLD_ANCHORS.home.frontDoor.position;
      if (
        obj.id === 'm9-drive-home' &&
        playerPos.z >= 90 &&
        Math.hypot(playerPos.x - home.x, playerPos.z - home.z) <= 4.6
      ) {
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

  /** True when Kfir is inside the Floor 2 restroom footprint. */
  private isPlayerInRestroom(playerPos: THREE.Vector3): boolean {
    return (
      playerPos.y >= 5.3 &&
      playerPos.x >= RESTROOM_BOUNDS.minX &&
      playerPos.x <= RESTROOM_BOUNDS.maxX &&
      playerPos.z >= RESTROOM_BOUNDS.minZ &&
      playerPos.z <= RESTROOM_BOUNDS.maxZ
    );
  }

  /**
   * Lior runs to Kfir wherever he is when mission-00 starts: periodic
   * repathing at sprint speed (cross-floor routes stage through the wide
   * staircase inside NPCInteraction), and a hard fallback (stuck 6s
   * without closing distance, long cross-floor run, or 30s total) that
   * places him on a validated walkable spot beside Kfir so the talk
   * objective can never softlock.
   *
   * Safety rules (Code Brown -> Lior transition used to strand him in
   * the restroom sink):
   * - While any dialogue is open (the mission opening), timers freeze and
   *   he neither paths nor teleports.
   * - If Kfir is inside the Floor 2 restroom, Lior runs to the entrance
   *   and waits outside the door; he never enters, and the fallback
   *   places him at that wait spot instead of beside Kfir.
   * - Arrival requires same floor, close range AND clear line of sight,
   *   so he never starts the talk through a wall/vanity.
   * - The fallback spot is validated walkable + LOS; if no safe spot
   *   exists he keeps running and retries instead of teleporting into
   *   geometry.
   */
  private updateLiorRunToKfir(dt: number, playerPos: THREE.Vector3): void {
    const lior = this.npcs.get('friend-lior');
    if (!lior) return;
    lior.setPatrolEnabled(false);
    lior.setControlRoomAuthorized(true);

    // Opening/radio dialogue: freeze everything. Timers must not run
    // (and the fallback must not fire) while a scene is playing.
    if (this.dialogue.isActive()) return;

    // If he somehow ended up embedded in geometry, snap out first.
    lior.recoverToWalkableSpot();

    const liorPos = lior.getWorldPosition();
    const playerInRestroom = this.isPlayerInRestroom(playerPos);
    const targetPos = playerInRestroom ? LIOR_RESTROOM_WAIT_POS : playerPos;
    const distToPlayer = Math.hypot(playerPos.x - liorPos.x, playerPos.z - liorPos.z);
    const distToTarget = Math.hypot(targetPos.x - liorPos.x, targetPos.z - liorPos.z);
    const sameFloorAsPlayer = Math.abs(playerPos.y - liorPos.y) < 1.8;
    const sameFloorAsTarget = Math.abs(targetPos.y - liorPos.y) < 1.8;

    // Arrival: close to Kfir himself, same floor, with clear LOS.
    if (
      !playerInRestroom &&
      sameFloorAsPlayer &&
      distToPlayer <= 2.3 &&
      lior.hasLineOfSightTo(playerPos)
    ) {
      lior.clearPath();
      this.resetLiorRunState();
      lior.onInteract();
      return;
    }

    // Waiting politely outside the restroom door while Kfir is inside:
    // idle there (facing the entrance) without burning fallback timers.
    if (playerInRestroom && sameFloorAsTarget && distToTarget <= 0.9) {
      lior.clearPath();
      this.resetLiorRunState();
      lior.setPositionImmediate(
        liorPos.clone(),
        Math.atan2(playerPos.x - liorPos.x, playerPos.z - liorPos.z),
      );
      return;
    }

    this.liorRunTimer += dt;
    // Progress is measured along the route, not straight-line: the
    // staircase detour legitimately increases horizontal distance to a
    // Floor 2 target while he is making perfect progress.
    const progressDist = lior.getRemainingPathDistance();
    if (progressDist === null) {
      // Route not built yet (first frame after setPath): don't judge.
    } else if (progressDist < this.liorBestDist - 0.4) {
      this.liorBestDist = progressDist;
      this.liorStuckTimer = 0;
    } else {
      this.liorStuckTimer += dt;
    }

    const fallbackDue =
      this.liorRunTimer >= 30 ||
      this.liorStuckTimer >= 6 ||
      (!sameFloorAsTarget && this.liorRunTimer >= 18);
    if (fallbackDue) {
      const spot = playerInRestroom
        ? lior.isWalkableSpot(LIOR_RESTROOM_WAIT_POS)
          ? LIOR_RESTROOM_WAIT_POS.clone()
          : lior.findSafeSpotNear(LIOR_RESTROOM_WAIT_POS)
        : lior.findSafeSpotNear(playerPos);
      if (spot) {
        lior.clearPath();
        lior.setPositionImmediate(
          spot,
          Math.atan2(playerPos.x - spot.x, playerPos.z - spot.z),
        );
        this.resetLiorRunState();
        if (!playerInRestroom) {
          lior.onInteract();
        }
        return;
      }
      // No safe spot right now: keep running and retry the fallback in
      // a few seconds rather than teleporting into a wall or the sink.
      this.liorStuckTimer = 0;
      this.liorRunTimer = Math.min(this.liorRunTimer, 24);
    }

    this.liorRepathTimer -= dt;
    if (this.liorRepathTimer <= 0 || !lior.hasActivePath()) {
      this.liorRepathTimer = 0.8;
      lior.setPath([targetPos.clone()], undefined, 4.3);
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

    if (targetId === 'home-front-door-lock') {
      if (!(mission.id === 'mission-09' && obj.id === 'm9-drive-home')) {
        this.startDialogueScene(i18n.t('speaker.KFIR'), [
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Not yet. Finish the shift first—Shiran can wait a few more hours.',
            textKey: 'home.locked.1',
          },
        ]);
      }
      return;
    }

    if (
      mission.id === 'mission-10' &&
      obj.id === 'm10-use-stall' &&
      targetId === 'restroom-usable-stall-door'
    ) {
      return;
    }

    // Wolt bridge scripted scenes: the interact starts a dialogue scene and
    // the objective only advances when the scene closes.
    if (mission.id === 'mission-07' && obj.targetId === targetId) {
      if (targetId === WOLT_RADIO_INTERACT_ID && obj.id === 'm7-radio-giant') {
        this.startWoltScene('m7-radio-giant', i18n.t('speaker.THE GIANT'), buildGiantRadioLines());
        return;
      }
      if (targetId === WOLT_ORDER_INTERACT_ID && obj.id === 'm7-order-wolt') {
        this.startWoltScene(
          'm7-order-wolt',
          i18n.t('speaker.WOLT APP'),
          buildWoltOrderLines(),
          (choiceId) => {
            this.woltOrderChoice = choiceId;
          },
          () => {
            this.phone.receiveMessage(
              i18n.t('speaker.WOLT APP'),
              i18n.t('m7.order.phoneMsg'),
              undefined,
              true,
              'work',
              'm7.order.phoneMsg',
              'speaker.WOLT APP',
            );
          },
        );
        return;
      }
      if (targetId === WOLT_COURIER_INTERACT_ID && obj.id === 'm7-meet-courier') {
        this.startWoltScene(
          'm7-meet-courier',
          i18n.t('speaker.WOLT COURIER'),
          buildCourierLines(),
        );
        return;
      }
    }

    if (
      (obj.type === 'interact' || obj.type === 'collect' || obj.type === 'activate_switch') &&
      obj.targetId === targetId
    ) {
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

    // Lior's Loss (mission-00): approaching & questioning the thieves directly skips the reach trigger seamlessly.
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

  /** Choice picked in the Wolt phone-ordering scene, if any. */
  getWoltOrderChoice(): string | null {
    return this.woltOrderChoice;
  }

  /**
   * Cancels any playing Wolt bridge scene: its onClose will no longer
   * advance the objective. Called before resets/test launches close the
   * dialogue out from under the scene.
   */
  cancelWoltScenes(): void {
    this.woltSceneToken += 1;
  }

  private startWoltScene(
    objectiveId: string,
    title: string,
    lines: DialogueLine[],
    onChoice?: (choiceId: string) => void,
    onSceneDone?: () => void,
  ): void {
    // startDialogueScene queues behind any active conversation, so the
    // scene can never be dropped (which would softlock the objective).
    const token = ++this.woltSceneToken;
    this.startDialogueScene(
      title,
      lines,
      () => {
        if (token !== this.woltSceneToken) return;
        if (this.status !== 'active') return;
        if (this.getActiveMission()?.id !== 'mission-07') return;
        if (this.getActiveObjective()?.id !== objectiveId) return;
        onSceneDone?.();
        this.completeCurrentObjective();
      },
      onChoice,
    );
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

    const nextIndex = this.findNextUncompletedMissionIndex(this.missionIndex + 1, true);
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
    if (mission.id === 'mission-00') this.resetLiorRunState();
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
      // Single channel: alert siren + manager walkie-talkie dialogue below.
      // No phone text and no forced incoming-call answer/disconnect.
      sfx.playSecurityAlert();
      sfx.playRadio();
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

    if (obj.id === 'm9-hang-up' && !this.m9RadioDelivered) {
      this.triggerLastShiftManagerRadio();
    }

    if (
      obj.id === 'm11-put-stella-fridge' &&
      this.collectibles?.hasCollected('beer-stella-artois')
    ) {
      // Already placed and taken earlier: never softlock on an empty fridge.
      this.completeCurrentObjective();
      return;
    }

    if (
      obj.id === 'm9-take-stella' &&
      this.collectibles?.hasCollected('beer-stella-artois')
    ) {
      // Already took it earlier in the shift: acknowledge and move on,
      // never send the player back to an empty fridge.
      this.stellaAlreadyHad = true;
      this.completeCurrentObjective();
      return;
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

    // Contextual Control Room guard lines during the Wolt bridge lunch break.
    // Omer's override only applies after the hungry talk objective, so it
    // never overwrites that objective's own mission dialogue.
    if (this.getActiveMission()?.id === 'mission-07') {
      if (
        obj.id === 'm7-hungry-omer' ||
        obj.id === 'm7-radio-giant' ||
        obj.id === 'm7-order-wolt' ||
        obj.id === 'm7-meet-courier'
      ) {
        this.npcs.get('guard-avi')?.setMissionDialogue(
          [
            {
              speaker: 'AVI (SECURITY)',
              speakerKey: 'speaker.AVI (SECURITY)',
              text: 'Cameras are green, Kfir. I can hear Omer\u2019s stomach from here.',
              textKey: 'm7.npc.avi.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Copy that, Avi — Wolt is already on its way.',
              textKey: 'm7.npc.avi.2',
            },
          ],
          null,
        );
      }
      if (
        obj.id === 'm7-radio-giant' ||
        obj.id === 'm7-order-wolt' ||
        obj.id === 'm7-meet-courier'
      ) {
        this.npcs.get('guard-omer')?.setMissionDialogue(
          [
            {
              speaker: 'OMER (SECURITY)',
              speakerKey: 'speaker.OMER (SECURITY)',
              text: 'If the Giant\u2019s double shawarma shows up and mine does not, I am defecting to the stairwell.',
              textKey: 'm7.npc.omer.1',
            },
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: 'Relax, Omer. Nobody touches anybody\u2019s fries. That is the law now.',
              textKey: 'm7.npc.omer.2',
            },
          ],
          null,
        );
      }
    }
  }

  completeCurrentObjective(): void {
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj || this.status !== 'active' || this.deferredAction) return;

    if (obj.onCompleteEvent) {
      // Archived M05: recovering the JPG bottle no longer grants a collectible
      // (removed from the display/collection in Part C; model kept for later).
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

    if (obj.id === 'm9-take-stella') {
      this.stellaTakenHome = true;
    }

    if (obj.completionDialogue) {
      // Wait for story dialogue to finish cleanly before advancing/showing completion modal
      this.deferredAction = advanceOrFinish;
      let lines = obj.completionDialogue.lines;
      if (obj.id === 'm9-take-stella' && this.stellaAlreadyHad) {
        lines = [
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'Wait, I already grabbed that earlier. Good — time to head home.',
            textKey: 'm9.stella.have.1',
          },
        ];
      }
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
      const startScene = (): void => {
        this.startDialogueScene(
          speaker,
          this.markRadioLines(lines),
          () => {
            const action = this.deferredAction;
            this.deferredAction = null;
            action?.();
          },
          (choiceId) => this.applyPerfumeChoice(choiceId),
        );
      };
      if (obj.id === 'm11-open-drawer') {
        // Let the drawer slide open and show both bottles first.
        this.pendingPerfumeDialogue = { timer: 1.5, start: startScene };
      } else {
        startScene();
      }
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
          text: 'Kfir! Amazing job getting that bottle back for Lior. Before you clock out, I have one tiny favor—',
          textKey: 'm9.call.1',
        },
        {
          speaker: 'KFIR',
          speakerKey: 'speaker.KFIR',
          text: "Boss, I stopped a store breach, saved a ribeye, survived Code Brown, and chased down Lior's stolen cologne. Shiran is waiting—radio off, talk to me tomorrow!",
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
    const rewardItemId =
      mission.reward.itemId && !RETIRED_COLLECTIBLE_IDS.has(mission.reward.itemId)
        ? mission.reward.itemId
        : undefined;
    const itemName =
      rewardItemId && mission.reward.itemName
        ? this.localize(mission.reward.itemNameKey, mission.reward.itemName)
        : undefined;

    // Grant the non-cash reward item exactly once (no cash bonuses).
    if (rewardItemId && itemName) {
      this.grantedRewardItemIds.add(rewardItemId);
      this.collectibles?.grantRewardItem(rewardItemId, itemName);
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
      // milestone stays tied to m5 rather than moving to mission-00.
      this.phone.deliverShiranMilestone('m5-complete');
    } else if (mission.id === 'mission-07') {
      this.phone.deliverShiranMilestone('m7-complete');
      this.phone.deliverFriendsMilestone('m7-complete');
    } else if (mission.id === 'mission-08') {
      // Shiran hears about the break-in only now that it is over (09:30).
      this.phone.deliverShiranBreakInMessage();
      this.phone.deliverFriendsMilestone('m8-complete');
    }

    const hasRemaining = this.findNextUncompletedMissionIndex(0) >= 0;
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
