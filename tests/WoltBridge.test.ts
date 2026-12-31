import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { createPalette } from '../src/assets/materials/Palette';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { CAMPAIGN_REVISION, type CampaignSaveData } from '../src/core/SaveManager';
import { TRANSLATIONS } from '../src/i18n/translations';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  CAMPAIGN_MISSIONS,
  getMissionById,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import {
  buildCourierLines,
  buildGiantRadioLines,
  buildWoltOrderLines,
  migrateWoltObjectiveIndex,
  WOLT_STAGE_IDS,
} from '../src/missions/WoltBridge';
import {
  COURIER_ARRIVAL_TIMEOUT_SEC,
  COURIER_STOP_POS,
  WoltBridgeSystem,
} from '../src/missions/WoltBridgeSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { HeldPropController, resolveHeldProp } from '../src/player/HeldPropController';
import { PhoneManager } from '../src/ui/PhoneManager';

function makeHarness() {
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const phone = new PhoneManager(bus, false);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
  return { bus, dialogue, phone, mm };
}

/** Advances a dialogue to the end, recording keys/channels/speakers. */
function drain(dialogue: DialogueManager) {
  const seen: Array<{ key?: string; channel?: string; speakerKey?: string }> = [];
  let guard = 0;
  while (dialogue.isActive() && guard++ < 40) {
    const line = dialogue.getCurrentLine();
    seen.push({ key: line?.textKey, channel: line?.channel, speakerKey: line?.speakerKey });
    if (line?.choices?.length) {
      dialogue.choose(line.choices[0].id);
    } else {
      dialogue.advance();
    }
  }
  return seen;
}

function playToCourier(mm: MissionManager, dialogue: DialogueManager): void {
  mm.notifyNpcTalked('guard-omer');
  mm.notifyInteract('m7-radio-giant');
  drain(dialogue);
  mm.notifyInteract('m7-order-wolt');
  drain(dialogue);
}

describe('Wolt bridge (mission-07 intro)', () => {
  it('keeps campaign order/count and runs the Wolt stages in order', () => {
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
      'mission-09',
    ]);
    const m7 = getMissionById('mission-07')!;
    expect(m7.objectives.map((o) => o.id)).toEqual([...WOLT_STAGE_IDS]);
    expect(m7.reward.itemId).toBe('golden-steak');
  });

  it('plays hungry Omer -> Giant radio -> phone order -> courier -> saleswoman -> steak', () => {
    const { mm, dialogue, phone } = makeHarness();
    mm.startCampaign(2); // mission-07, right after Security Breach
    expect(mm.getActiveObjective()?.id).toBe('m7-hungry-omer');
    // Omer's hungry text opens the mission.
    expect(phone.getMessages('work').some((m) => m.textKey === 'm7.phone')).toBe(true);

    mm.notifyNpcTalked('guard-omer');
    expect(mm.getActiveObjective()?.id).toBe('m7-radio-giant');

    mm.notifyInteract('m7-radio-giant');
    expect(dialogue.hasRadioLines()).toBe(true);
    const radio = drain(dialogue);
    expect(radio.map((l) => l.key)).toEqual([
      'm7.radioGiant.1',
      'm7.radioGiant.2',
      'm7.radioGiant.3',
      'm7.radioGiant.4',
      'm7.radioGiant.5',
      'm7.radioGiant.6',
    ]);
    // Whole conversation is over the walkie-talkie; the Giant says yes.
    expect(radio.every((l) => l.channel === 'radio')).toBe(true);
    expect(radio.some((l) => l.speakerKey === 'speaker.THE GIANT')).toBe(true);
    expect(mm.getActiveObjective()?.id).toBe('m7-order-wolt');

    mm.notifyInteract('m7-order-wolt');
    const order = drain(dialogue);
    expect(order.map((l) => l.key)).toContain('m7.order.confirmed');
    expect(mm.getWoltOrderChoice()).toBe('extra-fries');
    expect(phone.getMessages('work').some((m) => m.textKey === 'm7.order.phoneMsg')).toBe(true);
    expect(mm.getActiveObjective()?.id).toBe('m7-meet-courier');

    mm.notifyInteract('m7-courier-bag');
    const courier = drain(dialogue);
    expect(courier.map((l) => l.key)).toEqual([
      'm7.courier.1',
      'm7.courier.2',
      'm7.courier.3',
      'm7.courier.4',
      'm7.courier.5',
      'm7.courier.6',
    ]);
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');

    mm.notifyNpcTalked('employee-noa');
    expect(mm.getActiveObjective()?.id).toBe('m7-cook-steak');

    mm.notifyInteract('m7-steak-complete');
    const done = drain(dialogue);
    expect(done.map((l) => l.key)).toEqual(['m7.done.1', 'm7.done.2']);
    expect(mm.getStatus()).toBe('completed_screen');
  });

  it('saleswoman tells the kitchen situation; the Shift Manager never does', () => {
    const m7 = getMissionById('mission-07')!;
    const allLines = [
      ...m7.objectives.flatMap((o) => [
        ...(o.completionDialogue?.lines ?? []),
        ...Object.values(o.npcDialogues ?? {}).flat(),
      ]),
      ...buildGiantRadioLines(),
      ...buildWoltOrderLines(),
      ...buildCourierLines(),
    ];
    expect(allLines.some((l) => l.speakerKey === 'speaker.SHIFT MANAGER')).toBe(false);
    const saleswoman = m7.objectives.find((o) => o.id === 'm7-reach-kitchen')!;
    expect(saleswoman.type).toBe('talk_npc');
    expect(saleswoman.targetIds).toEqual(['employee-noa']);
    const lines = saleswoman.npcDialogues!['employee-noa'];
    expect(lines[0].speakerKey).toBe('speaker.NOA (RESTAURANT)');
    expect(lines[0].textKey).toBe('m7.saleswoman.1');
    // Old stolen-bag / manager kitchen beats are gone from both languages.
    for (const lang of ['en', 'he'] as const) {
      expect(TRANSLATIONS[lang]['m7.wolt.1']).toBeUndefined();
      expect(TRANSLATIONS[lang]['m7.discover.2']).toBeUndefined();
      expect(TRANSLATIONS[lang]['m7.ctrlDone.1']).toBeUndefined();
      expect(TRANSLATIONS[lang]['m7.saleswoman.1']).toBeTruthy();
      expect(TRANSLATIONS[lang]['m7.radioGiant.4']).toBeTruthy();
      expect(TRANSLATIONS[lang]['m7.courier.3']).toBeTruthy();
    }
  });

  it('courier rides in, waits at the entrance, hands over the bag and leaves', () => {
    const { bus, mm, dialogue } = makeHarness();
    const palette = createPalette(new AssetManager());
    const interactions = new InteractionManager(bus);
    const system = new WoltBridgeSystem({ palette, interactions, missions: mm, dialogue });
    const playerPos = new THREE.Vector3(21, 0, 24);

    mm.startCampaign(2);
    playToCourier(mm, dialogue);
    expect(mm.getActiveObjective()?.id).toBe('m7-meet-courier');

    // Courier spawns and rides toward the entrance; timeout guarantees arrival.
    system.update(0.1, playerPos, 0);
    expect(system.getCourierState()).toBe('riding_in');
    let elapsed = 0;
    while (system.getCourierState() === 'riding_in' && elapsed < COURIER_ARRIVAL_TIMEOUT_SEC + 1) {
      system.update(0.25, playerPos, 0);
      elapsed += 0.25;
    }
    expect(system.getCourierState()).toBe('waiting');
    expect(system.getCourierPosition().distanceTo(COURIER_STOP_POS)).toBeLessThan(0.01);
    expect(system.isBagTaken()).toBe(false);

    // Taking the bag via the registered interactable starts the handover scene.
    interactions.update(0.1, playerPos, Math.PI, true);
    const target = interactions.getActiveTarget();
    // Gaze-less update may or may not pick the courier; drive it directly too.
    if (target?.id === 'm7-courier-bag') target.onInteract();
    else mm.notifyInteract('m7-courier-bag');
    drain(dialogue);
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');

    // Courier departs and despawns; no softlock left behind.
    system.update(0.1, playerPos, 0);
    expect(['departing', 'hidden']).toContain(system.getCourierState());
    elapsed = 0;
    while (system.getCourierState() !== 'hidden' && elapsed < COURIER_ARRIVAL_TIMEOUT_SEC + 2) {
      system.update(0.25, playerPos, 0);
      elapsed += 0.25;
    }
    expect(system.getCourierState()).toBe('hidden');
  });

  it('held-prop priority: radio wins, then phone, then bag; gun suppresses bag', () => {
    expect(resolveHeldProp({ radio: true, phone: true, bag: true, gunDrawn: true })).toBe('radio');
    expect(resolveHeldProp({ radio: false, phone: true, bag: true, gunDrawn: false })).toBe('phone');
    expect(resolveHeldProp({ radio: false, phone: false, bag: true, gunDrawn: false })).toBe('bag');
    expect(resolveHeldProp({ radio: false, phone: false, bag: true, gunDrawn: true })).toBe('none');
    expect(resolveHeldProp({ radio: false, phone: false, bag: false, gunDrawn: false })).toBe('none');
  });

  it('held radio pose bends the elbow, radio beside the mouth clear of the head', () => {
    const palette = createPalette(new AssetManager());
    const rig = createKfirModel(palette);
    const held = new HeldPropController(rig);
    expect(rig.beltRadio.visible).toBe(true);

    for (let i = 0; i < 30; i++) held.update(1 / 30, 'radio', true);
    expect(held.getCurrentProp()).toBe('radio');
    expect(held.isPropVisible('radio')).toBe(true);
    expect(held.isPropVisible('phone')).toBe(false);
    expect(held.isPropVisible('bag')).toBe(false);
    expect(rig.beltRadio.visible).toBe(false);
    // Natural bend: upper arm stays low/tucked, forearm folds up so the
    // hand ends beside the chin, clear of the cheek/ear (head half-width
    // 0.17 + ear ~0.20) and in front of the face plane.
    expect(rig.leftArm.rotation.x).toBeGreaterThan(-0.9);
    expect(rig.leftForearm.rotation.x).toBeLessThan(-1.9);
    rig.root.updateMatrixWorld(true);
    const radioPos = new THREE.Vector3();
    rig.leftForearm.children
      .find((c) => c.name === 'kfir-held-radio')
      ?.getWorldPosition(radioPos);
    expect(radioPos.x).toBeGreaterThan(0.26);
    expect(radioPos.y).toBeGreaterThan(1.3);
    expect(radioPos.y).toBeLessThan(1.55);
    expect(radioPos.z).toBeGreaterThan(0.12);

    for (let i = 0; i < 30; i++) held.update(1 / 30, 'phone', false);
    expect(held.isPropVisible('phone')).toBe(true);
    expect(held.isPropVisible('radio')).toBe(false);
    expect(rig.beltRadio.visible).toBe(true);
    expect(rig.rightForearm.rotation.x).toBeLessThan(-1.2);
    expect(rig.headGroup.rotation.x).toBeGreaterThan(0.2);

    for (let i = 0; i < 30; i++) held.update(1 / 30, 'bag', false);
    expect(held.isPropVisible('bag')).toBe(true);
    expect(rig.rightArm.rotation.x).toBeLessThan(-0.3);
    expect(rig.rightArm.rotation.x).toBeGreaterThan(-0.8);

    // Releasing eases the elbows back to rest instead of snapping/chopping.
    for (let i = 0; i < 60; i++) held.update(1 / 30, 'none');
    expect(held.isPropVisible('bag')).toBe(false);
    expect(rig.beltRadio.visible).toBe(true);
    expect(Math.abs(rig.leftForearm.rotation.x)).toBeLessThan(0.05);
    expect(Math.abs(rig.rightForearm.rotation.x)).toBeLessThan(0.05);
    expect(Math.abs(rig.headGroup.rotation.y)).toBeLessThan(0.05);
  });

  it('migrates pre-Wolt mid-Steak saves onto sensible new stages', () => {
    expect(migrateWoltObjectiveIndex(0)).toBe(0);
    expect(migrateWoltObjectiveIndex(1)).toBe(3);
    expect(migrateWoltObjectiveIndex(2)).toBe(4);
    expect(migrateWoltObjectiveIndex(3)).toBe(5);
    expect(CAMPAIGN_REVISION).toBe(4);

    const base: CampaignSaveData = {
      version: 1,
      campaignRevision: 3,
      missionIndex: 2,
      activeMissionId: 'mission-07',
      objectiveIndex: 1, // old stolen-bag check
      status: 'active',
      completedMissions: ['mission-11', 'mission-08'],
      completedSubTargets: [],
      rewardItemIds: [],
      savedAt: Date.now(),
    };
    const { mm } = makeHarness();
    expect(mm.restoreSaveState(base)).toBe(true);
    expect(mm.getActiveObjective()?.id).toBe('m7-meet-courier');

    const pastIntro = makeHarness();
    expect(
      pastIntro.mm.restoreSaveState({ ...base, objectiveIndex: 2 }),
    ).toBe(true);
    expect(pastIntro.mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');

    const cooking = makeHarness();
    expect(cooking.mm.restoreSaveState({ ...base, objectiveIndex: 3 })).toBe(true);
    expect(cooking.mm.getActiveObjective()?.id).toBe('m7-cook-steak');

    // New-revision saves resume exactly where they were.
    const fresh = makeHarness();
    expect(
      fresh.mm.restoreSaveState({ ...base, campaignRevision: 4, objectiveIndex: 1 }),
    ).toBe(true);
    expect(fresh.mm.getActiveObjective()?.id).toBe('m7-radio-giant');
  });

  it('F3-style test launch starts the new intro from hungry Omer', () => {
    const { mm, dialogue } = makeHarness();
    expect(mm.startTestMission(getMissionById('mission-07')!)).toBe(true);
    expect(mm.getActiveObjective()?.id).toBe('m7-hungry-omer');
    playToCourier(mm, dialogue);
    expect(mm.getActiveObjective()?.id).toBe('m7-meet-courier');
  });
});
