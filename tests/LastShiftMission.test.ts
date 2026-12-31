import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { PLAYER_CONFIG } from '../src/config/constants';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SAVE_VERSION } from '../src/core/SaveManager';
import { i18n } from '../src/i18n/LocalizationManager';
import { TRANSLATIONS } from '../src/i18n/translations';
import {
  CAMPAIGN_MISSIONS,
  getCampaignOrdinal,
  getMissionById,
  MISSION_TEST_CATALOG,
} from '../src/missions/MissionDefinitions';
import { HomeSweetHomeEnding } from '../src/missions/HomeSweetHomeEnding';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';
import type { EndingUI } from '../src/ui/EndingUI';
import { CollisionManager } from '../src/world/CollisionManager';
import { RoadTrafficSystem } from '../src/world/RoadTrafficSystem';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

const M9_KEYS = [
  'm9.title',
  'm9.desc',
  'm9.obj.hangup',
  'm9.obj.stella',
  'm9.stella.take.1',
  'm9.stella.have.1',
  'ending.kfir.stella',
  'm9.obj.leave',
  'm9.obj.car',
  'm9.obj.home',
  'm9.call.1',
  'm9.radio.2',
  'm9.radio.3',
  'shiran.msg.m9',
  'speaker.SHIRAN',
  'ending.shiran.1',
  'ending.kfir.1',
  'ending.missionCompleted',
  'ending.survived',
  'ending.respect',
  'ending.incoming',
  'ending.theEnd',
] as const;

function makeHarness() {
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const phone = new PhoneManager(bus, true);
  const collectibles = new CollectibleManager(bus);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
  return { bus, dialogue, phone, collectibles, mm };
}

function stubEndingUI(): EndingUI {
  return {
    showComplete() {},
    showCall() {},
    showTheEnd() {},
    hide() {},
    isVisible() {
      return false;
    },
    dispose() {},
  } as unknown as EndingUI;
}

describe('Mission 6 / mission-09 The Last Shift and HOME SWEET HOME', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('ends the active campaign with mission-09 as player-facing Mission 6', () => {
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
      'mission-09',
    ]);
    expect(CAMPAIGN_MISSIONS.at(-1)?.id).toBe('mission-09');
    expect(getCampaignOrdinal('mission-09')).toBe(6);
    expect(getMissionById('mission-09')?.objectives.map((o) => o.id)).toEqual([
      'm9-hang-up',
      'm9-take-stella',
      'm9-leave-store',
      'm9-find-car',
      'm9-drive-home',
    ]);
  });

  it('progresses mission-07 -> mission-10 -> mission-00 -> mission-09 instead of early campaign_complete', () => {
    const { bus, mm, dialogue } = makeHarness();
    mm.startCampaign(2);
    expect(mm.getActiveMission()?.id).toBe('mission-07');
    mm.update(0.016, WORLD_ANCHORS.controlRoom.spawn.position.clone(), {
      committedFloor: 1,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
      lastGroundedFloor: 1,
      supportingSurfaceId: 'f1-floor',
    });
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyInteract('m7-wolt-bag');
    while (dialogue.isActive()) dialogue.advance();
    mm.update(0.016, WORLD_ANCHORS.restaurant.steakStation.position.clone(), {
      committedFloor: 2,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.restaurant.steakStation.position.clone(),
      lastGroundedFloor: 2,
      supportingSurfaceId: 'f2-slab-east-n',
    });
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyInteract('m7-steak-complete');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');

    mm.continueAfterCompletion();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-10');
    expect(mm.getSnapshot().campaignOrdinal).toBe(4);
    expect(mm.getStatus()).not.toBe('campaign_complete');

    // Complete mission-10 -> advances to Lior mission-00 (Mission 5)
    bus.emit('restroom:stallExited', {});
    bus.emit('restroom:postExitFresheningComplete', {});
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');

    mm.continueAfterCompletion();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-00');
    expect(mm.getSnapshot().campaignOrdinal).toBe(5);

    // Complete Lior -> advances to finale mission-09 (Mission 6)
    dialogue.close();
    mm.notifyNpcTalked('friend-lior');
    dialogue.close();
    mm.notifyCameraInspected(1);
    dialogue.close();
    mm.update(0.1, new THREE.Vector3(21.0, 0, 28.5));
    mm.notifyInteract('m0-suspects-question');
    dialogue.close();
    mm.notifyInteract('m0-suspects-stopped');
    dialogue.close();
    mm.notifyInteract('m0-police-done');
    dialogue.close();
    mm.notifyInteract('m0-jimmy-choo-bottle');
    dialogue.close();
    mm.notifyNpcTalked('friend-lior');
    dialogue.close();
    expect(mm.getStatus()).toBe('completed_screen');

    mm.continueAfterCompletion();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-09');
    expect(mm.getSnapshot().campaignOrdinal).toBe(6);
  });

  it('delivers Shiran m9-trigger and the 3-line Shift Manager radio scene when mission-09 starts', () => {
    const { mm, phone, dialogue } = makeHarness();
    mm.startCampaign(5);
    expect(mm.getActiveMission()?.id).toBe('mission-09');
    expect(phone.hasMilestoneSent('m9-trigger')).toBe(true);
    expect(phone.getMessages('shiran').some((m) => m.textKey === 'shiran.msg.m9')).toBe(true);
    expect(phone.getMessages('shiran').some((m) => m.text === 'When are you coming home?')).toBe(true);
    expect(phone.getActiveCall()).toBeNull();
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.channel).toBe('radio');
    expect(dialogue.getCurrentLine()?.textKey).toBe('m9.call.1');
    dialogue.advance();
    expect(dialogue.getCurrentLine()?.textKey).toBe('m9.radio.2');
    dialogue.advance();
    expect(dialogue.getCurrentLine()?.textKey).toBe('m9.radio.3');
    expect(mm.getActiveObjective()?.id).toBe('m9-hang-up');
  });

  it('advances the mission when Kfir finishes the 3-line radio scene or closes it early', () => {
    const listened = makeHarness();
    listened.mm.startCampaign(5);
    expect(listened.dialogue.isActive()).toBe(true);
    while (listened.dialogue.isActive()) listened.dialogue.advance();
    expect(listened.mm.getActiveObjective()?.id).toBe('m9-take-stella');
    listened.mm.notifyInteract('beer-stella-artois');
    while (listened.dialogue.isActive()) listened.dialogue.advance();
    expect(listened.mm.getActiveObjective()?.id).toBe('m9-leave-store');
    expect(listened.mm.hasStellaTakenHome()).toBe(true);
    expect(listened.phone.getActiveCall()).toBeNull();

    const cutShort = makeHarness();
    cutShort.mm.startCampaign(5);
    cutShort.dialogue.close();
    expect(cutShort.mm.getActiveObjective()?.id).toBe('m9-take-stella');
  });

  it('auto-advances m9-leave-store when Kfir is already outside on Floor 1 or enters car-kfir directly', () => {
    const outside = makeHarness();
    outside.mm.startCampaign(5);
    outside.dialogue.close();
    outside.mm.notifyInteract('beer-stella-artois');
    outside.dialogue.close();
    outside.mm.update(0.016, new THREE.Vector3(24.0, 0, 44.0), {
      committedFloor: 1,
      onTransition: false,
      lastGroundedPos: new THREE.Vector3(24.0, 0, 44.0),
      lastGroundedFloor: 1,
      supportingSurfaceId: 'parking-lot',
    });
    expect(outside.mm.getActiveObjective()?.id).toBe('m9-find-car');

    const directCar = makeHarness();
    directCar.mm.startCampaign(5);
    directCar.dialogue.close();
    directCar.mm.notifyInteract('beer-stella-artois');
    directCar.dialogue.close();
    expect(directCar.mm.getActiveObjective()?.id).toBe('m9-leave-store');
    directCar.mm.notifyVehicleEntered('car-kfir');
    expect(directCar.mm.getActiveObjective()?.id).toBe('m9-drive-home');
  });

  it('enters the HOME SWEET HOME ending on home arrival instead of campaign_complete', () => {
    const { mm, bus, dialogue } = makeHarness();
    const events: string[] = [];
    bus.on('mission:scriptEvent', ({ eventId }) => events.push(eventId));

    mm.startCampaign(5);
    mm.update(0.016, WORLD_ANCHORS.home.frontDoor.position.clone());
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveObjective()?.id).toBe('m9-hang-up');

    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m9-take-stella');
    // Driving home is gated until the Stella is taken.
    mm.notifyVehicleEntered('car-kfir');
    mm.update(0.016, WORLD_ANCHORS.home.frontDoor.position.clone());
    expect(mm.getStatus()).toBe('active');
    mm.notifyInteract('beer-stella-artois');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.hasStellaTakenHome()).toBe(true);
    mm.notifyVehicleEntered('car-kfir');
    mm.update(0.016, WORLD_ANCHORS.home.frontDoor.position.clone());
    expect(mm.getStatus()).toBe('ending');
    expect(mm.isEndingActive()).toBe(true);
    expect(events).toContain('m9_start_ending');
    expect(mm.getStatus()).not.toBe('campaign_complete');

    mm.finishHomeEnding();
    expect(mm.hasCompletedMission('mission-09')).toBe(true);
    expect(mm.getStatus()).toBe('campaign_complete');
  });

  it('lets F3 launch playable campaign mission-09 from a collision-clear spawn', () => {
    const entry = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-09')!;
    expect(entry.status).toBe('campaign');
    expect(entry.playable).toBe(true);
    expect(entry.spawn).toBeDefined();

    const assets = new AssetManager();
    const collision = new CollisionManager();
    new WorldManager(assets, collision, []);
    expect(
      collision.isPositionClear(entry.spawn!.position, PLAYER_CONFIG.radius, PLAYER_CONFIG.height),
    ).toBe(true);

    const { mm, phone, dialogue } = makeHarness();
    mm.startCampaign(0);
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.startTestMission(getMissionById('mission-09')!)).toBe(true);
    expect(mm.isTestingMode()).toBe(true);
    expect(mm.getActiveMission()?.id).toBe('mission-09');
    expect(mm.getActiveObjective()?.id).toBe('m9-hang-up');
    expect(phone.hasMilestoneSent('m9-trigger')).toBe(true);
    expect(phone.getActiveCall()).toBeNull();
    expect(dialogue.getCurrentLine()?.channel).toBe('radio');
  });

  it('migrates post-mission-08 and legacy post-mission-07 campaign_complete saves onto mission-09', () => {
    const { mm } = makeHarness();
    expect(
      mm.restoreSaveState({
        version: SAVE_VERSION,
        missionIndex: 3,
        activeMissionId: 'mission-08',
        objectiveIndex: 4,
        status: 'campaign_complete',
        money: 2900,
        completedMissions: ['mission-00', 'mission-07', 'mission-10', 'mission-08'],
        completedSubTargets: [],
        rewardItemIds: [],
        savedAt: Date.now(),
      }),
    ).toBe(true);
    expect(mm.getActiveMission()?.id).toBe('mission-09');
    expect(mm.getStatus()).toBe('active');
    expect(mm.getSnapshot().campaignOrdinal).toBe(6);
    expect(mm.hasCompletedMission('mission-08')).toBe(true);
    expect(mm.hasCompletedMission('mission-09')).toBe(false);

    const legacyM07 = makeHarness();
    expect(
      legacyM07.mm.restoreSaveState({
        version: SAVE_VERSION,
        missionIndex: 1,
        activeMissionId: 'mission-07',
        objectiveIndex: 3,
        status: 'campaign_complete',
        money: 2900,
        completedMissions: ['mission-00', 'mission-03', 'mission-08', 'mission-05', 'mission-07'],
        completedSubTargets: [],
        rewardItemIds: [],
        savedAt: Date.now(),
      }),
    ).toBe(true);
    expect(legacyM07.mm.getActiveMission()?.id).toBe('mission-09');
    expect(legacyM07.mm.getSnapshot().campaignOrdinal).toBe(6);

    const earlier = makeHarness();
    expect(
      earlier.mm.restoreSaveState({
        version: SAVE_VERSION,
        missionIndex: 1,
        activeMissionId: 'mission-05',
        objectiveIndex: 1,
        status: 'active',
        money: 1350,
        completedMissions: ['mission-00'],
        completedSubTargets: [],
        rewardItemIds: [],
        savedAt: Date.now(),
      }),
    ).toBe(true);
    // Archived mission-05 saves with mission-00 completed advance to earliest
    // uncompleted mission in the final order (Security Breach, Mission 2).
    expect(earlier.mm.getActiveMission()?.id).toBe('mission-08');
    expect(earlier.mm.getStatus()).toBe('active');
  });

  it('keeps bilingual keys for every new player-facing Mission 6 and ending line', () => {
    for (const key of M9_KEYS) {
      expect(TRANSLATIONS.en[key], `missing EN ${key}`).toBeTruthy();
      expect(TRANSLATIONS.he[key], `missing HE ${key}`).toBeTruthy();
    }
    expect(TRANSLATIONS.en['shiran.msg.m9']).toBe('When are you coming home?');
    expect(TRANSLATIONS.he['shiran.msg.m9']).toBe('מתי אתה חוזר הביתה?');
    expect(TRANSLATIONS.he['m9.call.1']).toBe(
      'כפיר! עבודה מטורפת על החזרת הבקבוק לליאור. רגע לפני שאתה מדפיס יציאה, יש לי רק עוד טובה קטנה—',
    );
    expect(TRANSLATIONS.he['ending.shiran.1']).toBe('סוף סוף! חשבתי שאתה גר באיקאה.');
    expect(TRANSLATIONS.he['ending.kfir.1']).toBe('משמרת ארוכה.');

    i18n.setLanguage('he');
    expect(i18n.t('shiran.msg.m9')).toBe('מתי אתה חוזר הביתה?');
    expect(i18n.t('m9.call.1')).toBe(
      'כפיר! עבודה מטורפת על החזרת הבקבוק לליאור. רגע לפני שאתה מדפיס יציאה, יש לי רק עוד טובה קטנה—',
    );
    i18n.setLanguage('en');
    expect(i18n.t('ending.survived')).toBe('KFIR HAS SURVIVED ANOTHER SHIFT.');
  });

  it('moves avoidable road traffic without permanently blocking the home route', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const traffic = new RoadTrafficSystem(world.palette, collision);
    const before = traffic.getCars().map((car) => car.position.z);
    const playerFar = new THREE.Vector3(14, 0, 33.5);
    for (let i = 0; i < 45; i++) traffic.update(1 / 30, playerFar);
    const after = traffic.getCars();
    expect(after.length).toBeGreaterThanOrEqual(2);
    expect(after.some((car, index) => before[index] === undefined || car.position.z !== before[index])).toBe(true);
    expect(after.filter((car) => car.moving).length).toBeGreaterThanOrEqual(2);
    expect(collision.getColliders().some((c) => c.id.startsWith('traffic-col-'))).toBe(true);

    const mid = WORLD_ANCHORS.road.midRoute.position;
    expect(collision.isPositionClear(mid, 1.05, 1.6)).toBe(true);

    const cars = traffic.getCars();
    expect(Math.abs(cars[0].position.x - 50.5)).toBeGreaterThan(2.4);
    expect(Math.abs(cars[1].position.x - 50.5)).toBeGreaterThan(2.4);
  });

  it('plays the in-engine HOME SWEET HOME ending through THE END', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    let finished = false;
    const ending = new HomeSweetHomeEnding({
      worldRoot: world.root,
      kfirRig: createKfirModel(world.palette),
      dialogue,
      phone,
      endingUI: stubEndingUI(),
      onFinished: () => {
        finished = true;
      },
    });

    ending.start();
    expect(ending.isActive()).toBe(true);
    expect(ending.getPhase()).toBe('arrive');

    for (let i = 0; i < 900 && !finished; i++) {
      ending.update(1 / 30);
      if (dialogue.isActive()) dialogue.advance();
    }

    expect(finished).toBe(true);
    expect(ending.getPhase()).toBe('end');
    expect(ending.isHoldingTheEnd()).toBe(true);
    expect(ending.isActive()).toBe(true);
    expect(phone.isOpen()).toBe(false);
    expect(phone.getActiveCall()).toBeNull();
    ending.dismiss();
    expect(ending.getPhase()).toBe('done');
    expect(ending.isActive()).toBe(false);
  });
});
