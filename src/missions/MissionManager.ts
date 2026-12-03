import * as THREE from 'three';
import type { CollectibleManager } from '../collectibles/CollectibleManager';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import type { NPCInteraction } from '../npcs/NPCInteraction';
import type { FloorState } from '../player/PlayerController';
import { CALL_SCENARIOS, type PhoneManager } from '../ui/PhoneManager';
import type {
  InvestigationState,
  MissionDefinition,
  MissionObjectiveDef,
} from './MissionObjectives';

export type CampaignStatus = 'idle' | 'active' | 'completed_screen' | 'campaign_complete';

export interface MissionSnapshot {
  missionId: string | null;
  missionNumber: number;
  title: string;
  objectiveTitle: string;
  progressText: string;
  money: number;
  status: CampaignStatus;
  completedMissions: string[];
}

/**
 * Centralized, data-driven Mission Manager executing campaign missions sequentially.
 * Completely decoupled from mission data so Missions 5-9 can be appended without core rewrites.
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
  private deferredAction: (() => void) | null = null;
  private dynamicMarkerResolver?: (obj: MissionObjectiveDef) => THREE.Vector3 | null;
  private dynamicTravelGetter?: (key: string) => number;
  private dynamicStatusTextGetter?: (key: string) => string | null;
  private lastEmittedTailStatus = '';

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
  }

  private localize(key: string | undefined, fallback: string): string {
    return key ? i18n.t(key) : fallback;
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

  startCampaign(startIndex = 0): void {
    if (this.status !== 'idle' || this.missions.length === 0) return;
    const clamped = Math.max(0, Math.min(startIndex, this.missions.length - 1));
    for (let i = 0; i < clamped; i++) {
      this.completedMissionIds.add(this.missions[i].id);
    }
    this.activateMission(clamped);
  }

  getStatus(): CampaignStatus {
    return this.status;
  }

  hasCompletedMission(missionId: string): boolean {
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
    if (this.missionIndex < 0 || this.missionIndex >= this.missions.length) return null;
    return this.missions[this.missionIndex];
  }

  getActiveObjective(): MissionObjectiveDef | null {
    const mission = this.getActiveMission();
    if (!mission || this.status !== 'active') return null;
    return mission.objectives[this.objectiveIndex] ?? null;
  }

  getCurrentMarkerPosition(): THREE.Vector3 | null {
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

    return {
      missionId: mission?.id ?? null,
      missionNumber: mission?.number ?? 0,
      title:
        this.status === 'campaign_complete'
          ? i18n.t('mission.campaignComplete.title')
          : mission
            ? this.localize(mission.titleKey, mission.title)
            : i18n.t('mission.noActive'),
      objectiveTitle:
        this.status === 'campaign_complete'
          ? i18n.t('mission.campaignComplete.obj')
          : obj
            ? this.localize(obj.titleKey, obj.title)
            : '',
      progressText,
      money: this.money,
      status: this.status,
      completedMissions: Array.from(this.completedMissionIds),
    };
  }

  update(_dt: number, playerPos: THREE.Vector3, playerFloor?: FloorState): void {
    if (this.status !== 'active') return;
    const obj = this.getActiveObjective();
    if (!obj) return;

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
    if (this.status !== 'active') return;
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj) return;
    if (obj.type === 'inspect_camera' && obj.targetCamIndex === camIndex) {
      this.completeCurrentObjective();
      return;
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
    if (this.status !== 'active') return;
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
    if (this.status !== 'active') return;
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
    }
  }

  notifyInteract(targetId: string): void {
    if (this.status !== 'active') return;
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj) return;

    if (
      (obj.type === 'interact' || obj.type === 'collect' || obj.type === 'activate_switch') &&
      obj.targetId === targetId
    ) {
      this.completeCurrentObjective();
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
    }
  }

  notifyNpcTalked(npcId: string): void {
    if (this.status !== 'active') return;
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
    this.eventBus.emit('mission:completionModal', {
      open: false,
      title: '',
      message: '',
      moneyReward: 0,
      isCampaignEnd: false,
    });

    const nextIndex = this.missionIndex + 1;
    if (nextIndex < this.missions.length) {
      this.activateMission(nextIndex);
    } else {
      this.status = 'campaign_complete';
      this.clearAllNpcOverrides();
      this.emitState();
    }
  }

  private activateMission(index: number): void {
    const mission = this.missions[index];
    if (!mission || this.completedMissionIds.has(mission.id)) return;

    this.missionIndex = index;
    this.objectiveIndex = 0;
    this.status = 'active';
    this.completedSubTargets.clear();
    this.clearAllNpcOverrides();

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

    if (mission.id === 'mission-05') {
      this.phone.triggerIncomingCall({
        ...CALL_SCENARIOS.shift_manager,
        onAnswer: () => {
          this.phone.setActiveThread('work');
        },
      });
    }

    if (mission.openingDialogue && !this.dialogue.isActive()) {
      this.dialogue.start(
        this.localize(mission.openingDialogue.titleKey, mission.openingDialogue.title),
        mission.openingDialogue.lines,
      );
    }

    this.eventBus.emit('mission:notification', {
      kind: 'started',
      title: i18n.t('mission.banner.started', { num: mission.number }),
      subtitle: this.localize(mission.titleKey, mission.title),
    });

    this.setupObjectiveHooks();
    this.emitState();
  }

  private setupObjectiveHooks(): void {
    this.clearAllNpcOverrides();
    const obj = this.getActiveObjective();
    if (!obj) return;

    if (obj.onStartEvent) {
      this.eventBus.emit('mission:scriptEvent', { eventId: obj.onStartEvent });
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
  }

  private completeCurrentObjective(): void {
    const mission = this.getActiveMission();
    const obj = this.getActiveObjective();
    if (!mission || !obj || this.status !== 'active') return;

    if (obj.onCompleteEvent) {
      if (obj.onCompleteEvent === 'm5_collect_perfume') {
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
          title: i18n.t('mission.banner.objectiveDone'),
          subtitle: nextObj ? i18n.t('mission.banner.nextPrefix', { title: nextTitle }) : '',
        });
        this.setupObjectiveHooks();
        this.emitState();
      } else {
        this.completeActiveMission();
      }
    };

    if (obj.completionDialogue) {
      // Wait for story dialogue to finish cleanly before advancing/showing completion modal
      this.deferredAction = advanceOrFinish;
      this.dialogue.start(
        this.localize(obj.completionDialogue.speakerKey, obj.completionDialogue.speaker),
        obj.completionDialogue.lines,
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

  private completeActiveMission(): void {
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
      this.phone.deliverShiranMilestone('m5-complete');
    } else if (mission.id === 'mission-07') {
      this.phone.deliverShiranMilestone('m7-complete');
      this.phone.deliverFriendsMilestone('m7-complete');
    }

    const isCampaignEnd = this.missionIndex + 1 >= this.missions.length;
    this.status = 'completed_screen';

    this.eventBus.emit('mission:notification', {
      kind: 'completed',
      title: i18n.t('mission.banner.completed', { num: mission.number }),
      subtitle: missionTitle,
    });

    this.eventBus.emit('mission:completionModal', {
      open: true,
      title: i18n.t('mission.modal.title', { num: mission.number, title: missionTitle }),
      message: completionMsg,
      moneyReward: mission.reward.money,
      itemReward: itemName,
      isCampaignEnd,
    });

    this.emitState();
  }

  private clearAllNpcOverrides(): void {
    for (const npc of this.npcs.values()) {
      npc.setMissionDialogue(null, null);
    }
  }

  private emitState(): void {
    this.eventBus.emit('mission:stateChanged', this.getSnapshot());
  }
}
