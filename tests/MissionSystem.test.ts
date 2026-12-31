import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  ARCHIVED_M01_MISSION,
  ARCHIVED_M02_MISSION,
  ARCHIVED_M03_MISSION,
  ARCHIVED_M04_MISSION,
  CAMPAIGN_MISSIONS,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { MissionPropsController } from '../src/missions/MissionPropsController';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';

describe('Phase 4.1 MissionSystem Campaign & Physics (M11 -> M08 -> M07 -> M10 -> M00 -> M09 & Archived M01/M02/M03/M04/M05)', () => {
  function setupCampaign(missions = CAMPAIGN_MISSIONS) {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const collectibles = new CollectibleManager(bus);
    const assets = new AssetManager();
    const palette = createPalette(assets);
    const collision = new CollisionManager();
    const interactions = new InteractionManager(bus, collision);

    const makeNpc = (id: string, name: string, pos: THREE.Vector3, patrolPoints?: THREE.Vector3[]) =>
      new NPCInteraction(
        {
          id,
          name,
          position: pos,
          facingYaw: 0,
          patrolPoints,
          patrolSpeed: 1.6,
          lines: [{ speaker: name, text: 'Ambient' }],
        },
        palette,
        collision,
        dialogue,
      );

    const danny = makeNpc('employee-danny', 'Danny', WORLD_ANCHORS.showroom.danny.position.clone());
    const maya = makeNpc('employee-maya', 'Maya', WORLD_ANCHORS.showroom.maya.position.clone());
    const yossi = makeNpc(
      'employee-yossi',
      'Yossi',
      new THREE.Vector3(18.2, 0, -19.0),
      [new THREE.Vector3(18.2, 0, -19.0), new THREE.Vector3(18.6, 0, -24.5)],
    );

    const mm = new MissionManager(missions, bus, dialogue, phone, collectibles);
    mm.registerNpcs([danny, maya, yossi]);

    const props = new MissionPropsController(palette, interactions, mm, collision);
    mm.setDynamicMarkerResolver((obj) => props.getDynamicMarkerPosition(obj));
    mm.setDynamicTravelGetter((key) => props.getDynamicTravelDistance(key));
    bus.on('mission:scriptEvent', ({ eventId }) => props.handleScriptEvent(eventId));

    return { bus, dialogue, phone, collectibles, collision, interactions, mm, props, danny, maya, yossi };
  }

  it('starts on mission-11 (Mission 1), prevents out-of-order completion, and progresses cleanly through M11 -> M08 -> M07 -> M10 -> M00 -> M09', () => {
    const { bus, dialogue, collectibles, mm, yossi } = setupCampaign();

    mm.startCampaign();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-11');
    expect(mm.getSnapshot().campaignOrdinal).toBe(1);
    expect(mm.getActiveObjective()?.id).toBe('m11-open-drawer');
    while (dialogue.isActive()) dialogue.advance();

    // Verify Yossi patrols cleanly when idle
    const yossiStart = yossi.getWorldPosition().clone();
    yossi.update(0.8);
    expect(yossi.getWorldPosition().distanceTo(yossiStart)).toBeGreaterThan(0.5);

    // Out-of-order checks
    mm.notifyCameraInspected(3);
    mm.notifyInteract('m2-runaway-cart');
    mm.notifyInteract('m5-jpg-le-male-bottle');
    expect(mm.getActiveObjective()?.id).toBe('m11-open-drawer');
    expect(collectibles.hasCollected('perfume-jpg-le-male')).toBe(false);

    // --- MISSION 1 (mission-11: The Perfume Drawer) ---
    mm.notifyInteract('m11-perfume-drawer');
    mm.update(1.6, new THREE.Vector3(-5.15, 0, 4.6)); // drawer slides open first
    expect(dialogue.isActive()).toBe(true);
    dialogue.advance(); // Kfir opens the drawer
    expect(dialogue.getCurrentLine()?.choices?.map((c) => c.id)).toEqual([
      'acqua-di-gio',
      'le-male-le-parfum',
    ]);
    dialogue.advance(); // cannot skip the choice
    expect(dialogue.getCurrentLine()?.choices).toBeDefined();
    expect(dialogue.choose('acqua-di-gio')).toBe(true);
    expect(mm.getPerfumeChoice()).toBe('acqua-di-gio');
    while (dialogue.isActive()) dialogue.advance();
    // Right after perfume: Stella (bought on the way to work) into the fridge.
    expect(mm.getActiveObjective()?.id).toBe('m11-put-stella-fridge');
    mm.notifyInteract('fridge-put-stella');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');

    // --- MISSION 2 (mission-08: Security Breach) ---
    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-08');
    expect(mm.getSnapshot().campaignOrdinal).toBe(2);
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyCameraInspected(3);
    mm.notifyCameraInspected(1);
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-warehouse-breach');
    mm.notifyInteract('m8-wh-junction');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-f2-trace');
    mm.notifyInteract('m8-f2-jammer');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-confront-intruders');
    mm.notifyInteract('m8-intruders-neutralized');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-secure-loot');
    mm.notifyInteract('m8-stolen-duffel');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-police-pickup');
    mm.notifyInteract('m8-police-done');
    while (dialogue.isActive()) dialogue.advance();

    expect(mm.getStatus()).toBe('completed_screen');
    expect('money' in mm.getSnapshot()).toBe(false);
    expect(collectibles.hasCollected('security-commendation')).toBe(true);

    // --- MISSION 3 (mission-07: Hungry Omer -> Giant radio -> Wolt order -> Courier -> Saleswoman -> Steak) ---
    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-07');
    expect(mm.getSnapshot().campaignOrdinal).toBe(3);
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveObjective()?.id).toBe('m7-hungry-omer');
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');

    mm.notifyNpcTalked('guard-omer');
    expect(mm.getActiveObjective()?.id).toBe('m7-radio-giant');
    mm.notifyInteract('m7-radio-giant');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-order-wolt');

    mm.notifyInteract('m7-order-wolt');
    while (dialogue.isActive()) {
      const line = dialogue.getCurrentLine();
      if (line?.choices?.length) dialogue.choose(line.choices[0].id);
      else dialogue.advance();
    }
    expect(mm.getActiveObjective()?.id).toBe('m7-meet-courier');
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');

    mm.notifyInteract('m7-courier-bag');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');

    mm.notifyNpcTalked('employee-noa');
    expect(mm.getActiveObjective()?.id).toBe('m7-cook-steak');
    expect(mm.getSnapshot().title).toBe('STEAK EMERGENCY');
    expect(mm.getSnapshot().campaignOrdinal).toBe(3);

    mm.notifyInteract('m7-steak-complete');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    expect('money' in mm.getSnapshot()).toBe(false);

    // --- MISSION 4 (mission-10: Code Brown / מצוקקה) ---
    mm.continueAfterCompletion();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-10');
    expect(mm.getSnapshot().campaignOrdinal).toBe(4);
    expect('money' in mm.getSnapshot()).toBe(false);
    expect(mm.getSnapshot().completedMissions).toEqual(['mission-11', 'mission-08', 'mission-07']);

    bus.emit('restroom:stallExited', {});
    bus.emit('restroom:postExitFresheningComplete', {});
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    expect('money' in mm.getSnapshot()).toBe(false);

    // --- MISSION 5 (mission-00: Lior's Loss in the Parking Lot) ---
    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-00');
    expect(mm.getSnapshot().campaignOrdinal).toBe(5);
    expect(mm.getActiveObjective()?.id).toBe('m0-talk-lior');
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyNpcTalked('friend-lior');
    expect(mm.getActiveObjective()?.id).toBe('m0-check-cctv');
    mm.notifyCameraInspected(1);
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m0-head-outside');
    mm.update(0.016, new THREE.Vector3(21.0, 0, 28.5));
    expect(mm.getActiveObjective()?.id).toBe('m0-question-suspects');
    mm.notifyInteract('m0-suspects-question');
    expect(mm.getActiveObjective()?.id).toBe('m0-stop-suspects');
    mm.notifyInteract('m0-suspects-stopped');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m0-police-pickup');
    mm.notifyInteract('m0-police-done');
    expect(mm.getActiveObjective()?.id).toBe('m0-recover-perfume');
    mm.notifyInteract('m0-jimmy-choo-bottle');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m0-return-lior');
    mm.notifyNpcTalked('friend-lior');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    expect('money' in mm.getSnapshot()).toBe(false);

    // --- MISSION 6 (mission-09: The Last Shift finale) ---
    mm.continueAfterCompletion();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-09');
    expect(mm.getSnapshot().campaignOrdinal).toBe(6);
    expect('money' in mm.getSnapshot()).toBe(false);
    expect(mm.getSnapshot().completedMissions).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
    ]);
    // Campaign continues into Mission 6 without playing optional football
    expect(collectibles.hasCollected('personal-football')).toBe(false);
  });

  it('supports archived M03 early physical clue discovery and archived M01/M02/M04 physics without teleporting', () => {
    // 1. Verify archived M01 completes cleanly end-to-end when invoked standalone
    const m1Harness = setupCampaign([ARCHIVED_M01_MISSION]);
    m1Harness.mm.startCampaign(0);
    expect(m1Harness.mm.getActiveMission()?.id).toBe('mission-01');
    while (m1Harness.dialogue.isActive()) m1Harness.dialogue.advance();
    m1Harness.mm.notifyCameraInspected(3);
    m1Harness.mm.notifyInteract('m1-radio');
    m1Harness.mm.update(0.016, new THREE.Vector3(9.2, 0, 3.6));
    m1Harness.mm.update(0.016, WORLD_ANCHORS.warehouse.entrance.position.clone());
    m1Harness.mm.notifyInteract('m1-warehouse-clue');
    while (m1Harness.dialogue.isActive()) m1Harness.dialogue.advance();
    expect(m1Harness.mm.getStatus()).toBe('completed_screen');
    expect('money' in m1Harness.mm.getSnapshot()).toBe(false);

    // 2. Verify archived M02 cart loops continuously, pushes player collider, and brakes dynamically
    const m2Harness = setupCampaign([ARCHIVED_M02_MISSION]);
    m2Harness.mm.startCampaign(0);
    m2Harness.mm.update(0.016, new THREE.Vector3(16.2, 0, -19.5));
    for (let i = 0; i < 120; i++) m2Harness.props.update(0.05);
    const cartObj = {
      id: 'm2-follow-cart',
      type: 'reach_location' as const,
      title: '',
      dynamicTargetKey: 'm2_cart' as const,
    };
    const posAfter6s = m2Harness.props.getDynamicMarkerPosition(cartObj)!.clone();
    m2Harness.props.update(0.2);
    const posAfter6_2s = m2Harness.props.getDynamicMarkerPosition(cartObj)!;
    expect(posAfter6_2s.distanceTo(posAfter6s)).toBeGreaterThan(0.5);

    const cartCol = m2Harness.collision.getColliders().find((c) => c.id === 'm2-cart-col');
    expect(cartCol?.enabled).toBe(true);
    const colTest = m2Harness.collision.resolvePlayerMovement(
      new THREE.Vector3(posAfter6_2s.x, 0, posAfter6_2s.z),
      new THREE.Vector3(0, -0.01, 0),
      0.38,
      1.7,
    );
    expect(colTest.hitWall).toBe(true);

    m2Harness.mm.update(0.016, posAfter6_2s);
    expect(m2Harness.mm.getActiveObjective()?.id).toBe('m2-stop-cart');
    m2Harness.mm.notifyInteract('m2-runaway-cart');
    expect(m2Harness.mm.getActiveObjective()?.id).toBe('m2-investigate-cause');
    m2Harness.mm.notifyInteract('m2-cart-clipboard');
    while (m2Harness.dialogue.isActive()) m2Harness.dialogue.advance();
    m2Harness.mm.resetCampaign();
    m2Harness.props.update(0.016);

    // 3. Archived M03: verify finding watch box early after 1 clue advances cleanly & clears Danny override
    const { dialogue, mm, danny, collectibles } = setupCampaign([ARCHIVED_M03_MISSION]);
    mm.startCampaign(0);
    while (dialogue.isActive()) dialogue.advance();
    mm.update(0.016, WORLD_ANCHORS.showroomF2.livingRoom.position.clone(), {
      committedFloor: 2,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.showroomF2.livingRoom.position.clone(),
      lastGroundedFloor: 2,
      supportingSurfaceId: 'f2-slab-west',
    });
    danny.onInteract();
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m3-gather-clues');
    mm.notifyInteract('m3-watch-box-clue');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m3-find-watch');

    mm.notifyInteract('m3-missing-watch');
    danny.onInteract();
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    // Rolex is hidden (Part C): archived M03 completes but grants no collectible.
    expect(collectibles.hasCollected('watch-rolex-daytona')).toBe(false);

    // 4. Archived M04: verify Emergency Stop decelerates forklift smoothly without teleporting
    const m4Harness = setupCampaign([ARCHIVED_M04_MISSION]);
    m4Harness.mm.startCampaign(0);
    m4Harness.mm.update(0.016, new THREE.Vector3(21.0, 0, -17.5));
    for (let i = 0; i < 40; i++) m4Harness.props.update(0.05);
    const fkObj = {
      id: 'm4-follow-forklift',
      type: 'reach_location' as const,
      title: '',
      dynamicTargetKey: 'm4_forklift' as const,
    };
    const fkBeforeStop = m4Harness.props.getDynamicMarkerPosition(fkObj)!.clone();
    m4Harness.mm.update(0.016, new THREE.Vector3(fkBeforeStop.x, 0, Math.min(-24, fkBeforeStop.z)));
    expect(m4Harness.mm.getActiveObjective()?.id).toBe('m4-pull-emergency-switch');
    m4Harness.mm.notifyInteract('m4-emergency-switch');
    m4Harness.props.update(0.05);
    const fkRightAfterSwitch = m4Harness.props.getDynamicMarkerPosition(fkObj)!.clone();
    expect(fkRightAfterSwitch.distanceTo(fkBeforeStop)).toBeLessThan(1.0);
    for (let i = 0; i < 40; i++) m4Harness.props.update(0.05);
    const fkStopped1 = m4Harness.props.getDynamicMarkerPosition(fkObj)!.clone();
    m4Harness.props.update(0.2);
    const fkStopped2 = m4Harness.props.getDynamicMarkerPosition(fkObj)!;
    expect(fkStopped2.distanceTo(fkStopped1)).toBeLessThan(0.001);
  });
});
