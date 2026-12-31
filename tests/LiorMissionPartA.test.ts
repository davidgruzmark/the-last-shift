import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { createPalette } from '../src/assets/materials/Palette';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { PERFUME_CATALOG, PerfumeCollection } from '../src/collectibles/PerfumeCollection';
import { WatchCollection } from '../src/collectibles/WatchCollection';
import { WorldCollectionProps } from '../src/collectibles/WorldCollectionProps';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import {
  CAMPAIGN_REVISION,
  SAVE_VERSION,
  SaveManager,
  type CampaignSaveData,
  type SaveStorage,
} from '../src/core/SaveManager';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  ARCHIVED_M05_MISSION,
  CAMPAIGN_MISSIONS,
  getCampaignOrdinal,
  getMissionById,
  MISSION_TEST_CATALOG,
  SKIPPED_MISSION_IDS,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';

function makeManager() {
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const phone = new PhoneManager(bus, false);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
  return { bus, dialogue, phone, mm };
}

function baseSave(overrides: Partial<CampaignSaveData>): CampaignSaveData {
  return {
    version: SAVE_VERSION,
    missionIndex: 0,
    activeMissionId: 'mission-00',
    objectiveIndex: 0,
    status: 'active',
    money: 0,
    completedMissions: [],
    completedSubTargets: [],
    rewardItemIds: [],
    savedAt: 0,
    ...overrides,
  };
}

describe("Lior's Loss (mission-00) & archived Perfume Heist — Part A", () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('runs campaign 11,08,07,10,00,09 with ordinals 1-6 and archives mission-03 and mission-05 as excluded/playable', () => {
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
      'mission-09',
    ]);
    expect(CAMPAIGN_MISSIONS).toHaveLength(6);
    expect(CAMPAIGN_MISSIONS.map((m) => getCampaignOrdinal(m.id))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(getCampaignOrdinal('mission-03')).toBeNull();
    expect(getCampaignOrdinal('mission-05')).toBeNull();
    expect(SKIPPED_MISSION_IDS.has('mission-03')).toBe(true);
    expect(SKIPPED_MISSION_IDS.has('mission-05')).toBe(true);

    const m3Catalog = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-03');
    expect(m3Catalog?.status).toBe('excluded');
    expect(m3Catalog?.playable).toBe(true);

    const m5Catalog = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-05');
    expect(m5Catalog?.status).toBe('excluded');
    expect(m5Catalog?.playable).toBe(true);
    // Archived definition keeps its perfume reward for F3 testing.
    expect(ARCHIVED_M05_MISSION.id).toBe('mission-05');
    expect(ARCHIVED_M05_MISSION.reward.itemId).toBe('perfume-jpg-le-male');
  });

  it('defines the 8-objective Lior flow with no cash reward and bilingual titles', () => {
    const m0 = getMissionById('mission-00')!;
    expect(m0.title).toBe("LIOR'S LOSS");
    i18n.setLanguage('he');
    expect(i18n.t('m0.title')).toBe('האבידה של הבוכרי');
    i18n.setLanguage('en');
    expect(i18n.t('m0.title')).toBe("LIOR'S LOSS");

    expect(m0.objectives.map((o) => o.id)).toEqual([
      'm0-talk-lior',
      'm0-check-cctv',
      'm0-head-outside',
      'm0-question-suspects',
      'm0-stop-suspects',
      'm0-police-pickup',
      'm0-recover-perfume',
      'm0-return-lior',
    ]);
    const [talk, cctv, outside, question, stop, police, perfume, ret] = m0.objectives;
    expect(talk.type).toBe('talk_npc');
    expect(talk.targetIds).toEqual(['friend-lior']);
    expect(cctv.type).toBe('inspect_camera');
    expect(cctv.targetCamIndex).toBe(1);
    expect(cctv.targetPos?.equals(WORLD_ANCHORS.controlRoom.computer.position)).toBe(true);
    expect(outside.type).toBe('reach_location');
    expect(question.targetId).toBe('m0-suspects-question');
    expect(question.onCompleteEvent).toBe('m0_suspects_flee');
    expect(stop.targetId).toBe('m0-suspects-stopped');
    expect(stop.dynamicTargetKey).toBe('m0_suspects');
    expect(police.targetId).toBe('m0-police-done');
    expect(police.hideMarker).toBe(true);
    expect(police.onStartEvent).toBe('m0_police_arrive');
    expect(perfume.type).toBe('collect');
    expect(perfume.targetId).toBe('m0-jimmy-choo-bottle');
    expect(perfume.dynamicTargetKey).toBe('m0_perfume');
    expect(ret.type).toBe('talk_npc');
    expect(ret.targetIds).toEqual(['friend-lior']);
    expect(m0.reward).toEqual({});
    expect(m0.completionMessage).toContain('Jimmy Choo');
  });

  it('plays through the full Lior flow in MissionManager and advances to mission-09', () => {
    const scriptEvents: string[] = [];
    const bus = new EventBus<GameEvents>();
    const dlg = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const mgr = new MissionManager(CAMPAIGN_MISSIONS, bus, dlg, phone);
    bus.on('mission:scriptEvent', ({ eventId }) => scriptEvents.push(eventId));

    mgr.startCampaign(4);
    expect(mgr.getActiveMission()?.id).toBe('mission-00');
    expect(mgr.getActiveObjective()?.id).toBe('m0-talk-lior');
    dlg.close(); // opening manager radio scene

    mgr.notifyNpcTalked('friend-lior');
    expect(mgr.getActiveObjective()?.id).toBe('m0-check-cctv');

    mgr.notifyCameraInspected(0); // wrong camera: no advance
    expect(mgr.getActiveObjective()?.id).toBe('m0-check-cctv');
    mgr.notifyCameraInspected(1);
    dlg.close(); // CCTV completion dialogue
    expect(mgr.hasCheckedControlRoomCctv('mission-00')).toBe(true);
    expect(mgr.getActiveObjective()?.id).toBe('m0-head-outside');

    mgr.update(0.1, new THREE.Vector3(21.0, 0, 28.5));
    expect(mgr.getActiveObjective()?.id).toBe('m0-question-suspects');

    mgr.notifyInteract('m0-suspects-question');
    expect(scriptEvents).toContain('m0_suspects_flee');
    expect(mgr.getActiveObjective()?.id).toBe('m0-stop-suspects');

    mgr.notifyInteract('m0-suspects-stopped');
    dlg.close(); // Kfir radios manager / manager replies
    expect(mgr.getActiveObjective()?.id).toBe('m0-police-pickup');
    expect(scriptEvents).toContain('m0_police_arrive');

    mgr.notifyInteract('m0-police-done');
    expect(mgr.getActiveObjective()?.id).toBe('m0-recover-perfume');

    mgr.notifyInteract('m0-jimmy-choo-bottle');
    dlg.close(); // perfume recovered line
    expect(mgr.getActiveObjective()?.id).toBe('m0-return-lior');

    mgr.notifyNpcTalked('friend-lior');
    dlg.close(); // manager radio thanks
    expect(mgr.getSnapshot().status).toBe('completed_screen');
    expect('money' in mgr.getSnapshot()).toBe(false);
    expect(mgr.hasCompletedMission('mission-00')).toBe(true);

    mgr.continueAfterCompletion();
    expect(mgr.getActiveMission()?.id).toBe('mission-09');
    expect(getCampaignOrdinal(mgr.getActiveMission()?.id)).toBe(6);
  });

  it('resets mid-old-mission-00 saves to objective 0 and persists the current campaign revision', () => {
    const { dialogue, mm } = makeManager();
    const oldSave = baseSave({
      objectiveIndex: 2,
      completedSubTargets: ['friend-lior', 'cam-1'],
      money: 120,
    });
    expect(mm.restoreSaveState(oldSave)).toBe(true);
    dialogue.close();
    expect(mm.getActiveMission()?.id).toBe('mission-00');
    expect(mm.getActiveObjective()?.id).toBe('m0-talk-lior');
    const exported = mm.exportSaveState();
    expect(exported.objectiveIndex).toBe(0);
    expect(exported.completedSubTargets).toEqual([]);
    expect(exported.campaignRevision).toBe(CAMPAIGN_REVISION);
    expect('money' in exported).toBe(false);

    // Current-revision mid-mission-00 saves resume exactly where they left off.
    const fresh = makeManager();
    expect(
      fresh.mm.restoreSaveState(
        baseSave({
          campaignRevision: CAMPAIGN_REVISION,
          objectiveIndex: 3,
          completedSubTargets: ['x'],
        }),
      ),
    ).toBe(true);
    fresh.dialogue.close();
    expect(fresh.mm.getActiveObjective()?.id).toBe('m0-question-suspects');
  });

  it('advances active mission-05 saves to mission-08 (active and completed_screen)', () => {
    for (const status of ['active', 'completed_screen'] as const) {
      const { dialogue, mm } = makeManager();
      expect(
        mm.restoreSaveState(
          baseSave({
            missionIndex: 1,
            activeMissionId: 'mission-05',
            objectiveIndex: 4,
            status,
            completedMissions: ['mission-00'],
            money: 1600,
          }),
        ),
      ).toBe(true);
      dialogue.close();
      expect(mm.getActiveMission()?.id).toBe('mission-08');
      expect(mm.getActiveObjective()?.id).toBe('m8-cctv-sweep');
      expect(mm.hasCompletedMission('mission-05')).toBe(false);
    }
  });

  it('round-trips campaignRevision through SaveManager without bumping SAVE_VERSION', () => {
    const store = new Map<string, string>();
    const storage: SaveStorage = {
      getItem: (k) => store.get(k) ?? null,
      setItem: (k, v) => void store.set(k, v),
      removeItem: (k) => void store.delete(k),
    };
    const sm = new SaveManager(storage);
    const { campaignRevision: _r, version: _v, savedAt: _s, ...rest } = baseSave({
      campaignRevision: CAMPAIGN_REVISION,
    });
    sm.save({ ...rest, campaignRevision: CAMPAIGN_REVISION });
    const loaded = sm.load();
    expect(loaded?.version).toBe(SAVE_VERSION);
    expect(loaded?.campaignRevision).toBe(CAMPAIGN_REVISION);
  });

  it('removes the floating JPG display collectible (model kept for the future drawer choice)', () => {
    expect(PERFUME_CATALOG.find((p) => p.id === 'perfume-jpg-le-male')).toBeUndefined();

    const bus = new EventBus<GameEvents>();
    const cm = new CollectibleManager(bus);
    const perfumes = new PerfumeCollection(cm, bus);
    expect(perfumes.getEntries().find((e) => e.id === 'perfume-jpg-le-male')).toBeUndefined();
    expect(perfumes.getProgress()).toEqual({ collected: 0, total: 3 });
    expect(perfumes.unlockPerfume('perfume-jpg-le-male')).toBe(false);
    expect(cm.grantRewardItem('perfume-jpg-le-male', 'JPG')).toBe(false);

    const watches = new WatchCollection(cm, bus);
    const interactions = new InteractionManager(bus);
    const dialogue = new DialogueManager(bus);
    const palette = createPalette(new AssetManager());
    const props = new WorldCollectionProps(palette, interactions, cm, perfumes, watches, bus, {
      dialogue,
    });
    expect(props.group.getObjectByName('CollectionProp_perfume-jpg-le-male')).toBeUndefined();

    const displayPos = WORLD_ANCHORS.showroom.m5EmptyDisplay.position.clone();
    interactions.update(0.25, displayPos, 0, true);
    expect(interactions.interact()).toBe(false);
    expect(perfumes.hasPerfume('perfume-jpg-le-male')).toBe(false);
  });
});
