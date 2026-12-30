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

describe('Phase 4.1 MissionSystem Campaign & Physics (M03 -> M08 -> M05 -> M07 & Archived M01/M02/M04)', () => {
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

  it('starts on mission-00 (Mission 1), prevents out-of-order completion, and progresses cleanly through mission-00 -> M03 -> M08 -> M05 -> M07', () => {
    const { bus, dialogue, collectibles, mm, props, danny, maya, yossi } = setupCampaign();

    mm.startCampaign();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-00');
    expect(mm.getSnapshot().campaignOrdinal).toBe(1);
    expect(mm.getActiveObjective()?.id).toBe('m0-head-outside');
    while (dialogue.isActive()) dialogue.advance();

    // Verify Yossi patrols cleanly when idle
    const yossiStart = yossi.getWorldPosition().clone();
    yossi.update(0.8);
    expect(yossi.getWorldPosition().distanceTo(yossiStart)).toBeGreaterThan(0.5);

    // Out-of-order checks
    mm.notifyCameraInspected(3);
    mm.notifyInteract('m2-runaway-cart');
    mm.notifyInteract('m5-jpg-le-male-bottle');
    expect(mm.getActiveObjective()?.id).toBe('m0-head-outside');
    expect(collectibles.hasCollected('perfume-jpg-le-male')).toBe(false);

    // --- MISSION 1 (mission-00: Suspicious Activity in the Parking Lot) ---
    mm.update(0.016, new THREE.Vector3(21.0, 0, 28.5));
    expect(mm.getActiveObjective()?.id).toBe('m0-question-suspects');
    mm.notifyInteract('m0-suspects-question');
    expect(mm.getActiveObjective()?.id).toBe('m0-stop-suspects');
    mm.notifyInteract('m0-suspects-stopped');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.getSnapshot().money).toBe(250);

    // --- MISSION 2 (mission-03: The Missing Watch, 2-of-3 clue gathering + hidden spoiler markers) ---
    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-03');
    expect(mm.getSnapshot().campaignOrdinal).toBe(2);
    expect(mm.getActiveObjective()?.id).toBe('m3-reach-showroom');
    while (dialogue.isActive()) dialogue.advance();

    mm.update(0.016, WORLD_ANCHORS.showroomF2.livingRoom.position.clone(), {
      committedFloor: 2,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.showroomF2.livingRoom.position.clone(),
      lastGroundedFloor: 2,
      supportingSurfaceId: 'f2-slab-west',
    });
    expect(mm.getActiveObjective()?.id).toBe('m3-gather-clues');

    danny.onInteract();
    expect(dialogue.getCurrentLine()?.speaker).toContain('DANNY');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getSnapshot().progressText).toBe('1/2');

    maya.onInteract();
    expect(dialogue.getCurrentLine()?.speaker).toContain('MAYA');
    // Maya should NOT spoil the Restaurant directly
    expect(dialogue.getCurrentLine()?.text.toLowerCase()).not.toContain('restaurant');
    while (dialogue.isActive()) dialogue.advance();

    // 2/2 clues advances to hidden-marker watch box search without requiring Yossi
    expect(mm.getActiveObjective()?.id).toBe('m3-inspect-watch-box');
    expect(mm.getCurrentMarkerPosition()).toBeNull();

    mm.notifyInteract('m3-watch-box-clue');
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.text.toLowerCase()).toContain('restaurant');
    while (dialogue.isActive()) dialogue.advance();

    // Watch search also hides marker
    expect(mm.getActiveObjective()?.id).toBe('m3-find-watch');
    expect(mm.getCurrentMarkerPosition()).toBeNull();
    mm.notifyInteract('m3-missing-watch');

    // Return to Danny restores marker
    expect(mm.getActiveObjective()?.id).toBe('m3-return-watch');
    expect(mm.getCurrentMarkerPosition()).not.toBeNull();
    danny.onInteract();
    while (dialogue.isActive()) dialogue.advance();

    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.getSnapshot().money).toBe(600);
    expect(collectibles.hasCollected('watch-rolex-daytona')).toBe(true);
    // Duplicate interact cannot grant extra money
    mm.notifyInteract('m3-missing-watch');
    expect(mm.getSnapshot().money).toBe(600);

    // --- MISSION 3 (mission-08: Security Breach right after M03) ---
    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-08');
    expect(mm.getSnapshot().campaignOrdinal).toBe(3);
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

    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.getSnapshot().money).toBe(1600);
    expect(collectibles.hasCollected('security-commendation')).toBe(true);

    // --- MISSION 4 (mission-05: The Perfume Heist & Midnight Noir collection directly after M08; M04 removed) ---
    mm.continueAfterCompletion();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-05');
    expect(mm.getSnapshot().campaignOrdinal).toBe(4);
    expect(mm.getActiveObjective()?.id).toBe('m5-reach-display');

    mm.update(0.016, WORLD_ANCHORS.showroom.m5Reach.position.clone(), {
      committedFloor: 2,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.showroom.m5Reach.position.clone(),
      lastGroundedFloor: 2,
      supportingSurfaceId: 'f2-slab-west',
    });
    expect(mm.getActiveObjective()?.id).toBe('m5-inspect-display');

    mm.notifyInteract('m5-empty-display');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m5-interview-witnesses');

    danny.onInteract();
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getSnapshot().progressText).toBe('1/2');
    maya.onInteract();
    while (dialogue.isActive()) dialogue.advance();

    // Live suspect tail begins on Floor 1; discreet distance (6m back) advances suspect into Checkout
    expect(mm.getActiveObjective()?.id).toBe('m5-tail-suspect');
    for (let i = 0; i < 120; i++) {
      const suspectPos = mm.getCurrentMarkerPosition()!;
      const followPos = new THREE.Vector3(suspectPos.x, 0, suspectPos.z - 6.0);
      props.update(0.05, followPos);
      mm.update(0.05, followPos);
      if (mm.getActiveObjective()?.id === 'm5-inspect-bag-clue') break;
    }

    // Confrontation / clue bag search hides marker
    expect(mm.getActiveObjective()?.id).toBe('m5-inspect-bag-clue');
    expect(mm.getCurrentMarkerPosition()).toBeNull();
    mm.notifyInteract('m5-suspect-confront');
    while (dialogue.isActive()) dialogue.advance();

    // Perfume bottle search hides marker until recovered
    expect(mm.getActiveObjective()?.id).toBe('m5-recover-perfume');
    expect(mm.getCurrentMarkerPosition()).toBeNull();
    mm.notifyInteract('m5-jpg-le-male-bottle');
    expect(collectibles.hasCollected('perfume-jpg-le-male')).toBe(true);
    while (dialogue.isActive()) dialogue.advance();

    expect(mm.getActiveObjective()?.id).toBe('m5-report-back');
    danny.onInteract();
    while (dialogue.isActive()) dialogue.advance();

    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.getSnapshot().money).toBe(2200);
    expect(collectibles.hasCollected('perfume-jpg-le-male')).toBe(true);

    // Duplicate notify cannot grant extra money
    mm.notifyInteract('m5-jpg-le-male-bottle');
    expect(mm.getSnapshot().money).toBe(2200);

    mm.continueAfterCompletion();
    // MISSION 5 (mission-07: Lunch Break -> Stolen Wolt -> Restaurant Discovery -> Steak Emergency)
    expect(mm.getActiveMission()?.id).toBe('mission-07');
    expect(mm.getSnapshot().campaignOrdinal).toBe(5);
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveObjective()?.id).toBe('m7-return-control');
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');

    mm.update(0.016, WORLD_ANCHORS.controlRoom.spawn.position.clone(), {
      committedFloor: 1,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
      lastGroundedFloor: 1,
      supportingSurfaceId: 'f1-floor',
    });
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-check-wolt');
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');

    mm.notifyInteract('m7-wolt-bag');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');
    expect(mm.getSnapshot().title).toBe('LUNCH BREAK');

    mm.update(0.016, WORLD_ANCHORS.restaurant.steakStation.position.clone(), {
      committedFloor: 2,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.restaurant.steakStation.position.clone(),
      lastGroundedFloor: 2,
      supportingSurfaceId: 'f2-slab-east-n',
    });
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-cook-steak');
    expect(mm.getSnapshot().title).toBe('STEAK EMERGENCY');
    expect(mm.getSnapshot().campaignOrdinal).toBe(5);

    mm.notifyInteract('m7-steak-complete');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.getSnapshot().money).toBe(2900);

    mm.continueAfterCompletion();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-10');
    expect(mm.getSnapshot().campaignOrdinal).toBe(6);
    expect(mm.getSnapshot().money).toBe(2900);
    expect(mm.getSnapshot().completedMissions).toEqual([
      'mission-00',
      'mission-03',
      'mission-08',
      'mission-05',
      'mission-07',
    ]);

    // Complete mission-10 (Urgent Call of Nature / מצוקקה) -> advances to mission-09
    bus.emit('restroom:stallExited', {});
    bus.emit('restroom:postExitFresheningComplete', {});
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.getSnapshot().money).toBe(3400);

    mm.continueAfterCompletion();
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveMission()?.id).toBe('mission-09');
    expect(mm.getSnapshot().campaignOrdinal).toBe(7);
    expect(mm.getSnapshot().money).toBe(3400);
    expect(mm.getSnapshot().completedMissions).toEqual([
      'mission-00',
      'mission-03',
      'mission-08',
      'mission-05',
      'mission-07',
      'mission-10',
    ]);
    // Campaign continues into Mission 6 without playing optional football
    expect(collectibles.hasCollected('personal-football')).toBe(false);
  });

  it('supports Mission 03 early physical clue discovery and archived M01/M02/M04 physics without teleporting', () => {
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
    expect(m1Harness.mm.getSnapshot().money).toBe(150);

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

    // 3. M03: verify finding watch box early after 1 clue advances cleanly & clears Danny override
    const { dialogue, mm, danny } = setupCampaign();
    mm.startCampaign(1);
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
