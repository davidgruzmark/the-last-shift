import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { createPalette } from '../src/assets/materials/Palette';
import { AssetManager } from '../src/core/AssetManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import {
  CAMPAIGN_MISSIONS,
  ALL_CAMPAIGN_MISSIONS,
  getMissionById,
  getCampaignOrdinal,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { SteakMiniGame } from '../src/minigames/SteakMiniGame';
import { buildExteriorEmergencyStairwell } from '../src/world/EmergencyStairwellBuilder';
import { MissionPropsController } from '../src/missions/MissionPropsController';
import { WorldProgressionManager } from '../src/world/WorldProgressionManager';
import { ParkingLotIntroSystem } from '../src/missions/ParkingLotIntroSystem';
import { BreachIntruderSystem } from '../src/missions/BreachIntruderSystem';
import { i18n } from '../src/i18n/LocalizationManager';

describe('Stream C: Staff Corridor Relocation, Urgent Poop ("מצוקקה"), Out-of-Order Dialogue & Steak Gating', () => {
  let bus: EventBus<GameEvents>;
  let dialogue: DialogueManager;
  let phone: PhoneManager;
  let collectibles: CollectibleManager;
  let interactions: InteractionManager;
  let collision: CollisionManager;
  let mm: MissionManager;

  beforeEach(() => {
    bus = new EventBus<GameEvents>();
    dialogue = new DialogueManager(bus);
    phone = new PhoneManager(bus, true);
    collectibles = new CollectibleManager(bus);
    interactions = new InteractionManager(bus);
    collision = new CollisionManager();
    mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
    i18n.setLanguage('en');
  });

  afterEach(() => {
    i18n.setLanguage('en');
  });

  describe('1. Floor 3 Staff Corridor Wolt Discovery, Table & Chairs', () => {
    it('furnishes Floor 3 service corridor with a break table and two chairs with solid collisions', () => {
      const palette = createPalette(new AssetManager());
      const root = new THREE.Group();
      const group = buildExteriorEmergencyStairwell(root, palette, collision);

      expect(group).toBeDefined();

      const colliders = collision.getColliders();
      const tableBox = colliders.find((c) => c.id === 'f3-break-table');
      const chairBox1 = colliders.find((c) => c.id === 'f3-break-chair-1');
      const chairBox2 = colliders.find((c) => c.id === 'f3-break-chair-2');

      expect(tableBox).toBeDefined();
      expect(chairBox1).toBeDefined();
      expect(chairBox2).toBeDefined();

      // Check bounds are within Floor 3 service corridor: y >= 11.4, x in [23.5..45.1], z in [18.2..24.0]
      expect(tableBox!.min.x).toBeGreaterThanOrEqual(23.5);
      expect(tableBox!.max.x).toBeLessThanOrEqual(45.1);
      expect(tableBox!.min.y).toBeCloseTo(11.4, 1);
      expect(tableBox!.max.y).toBeCloseTo(12.15, 2);
      expect(tableBox!.min.z).toBeGreaterThanOrEqual(18.2);

      // Verify the table does not block the corridor walkway (z: [20.0..23.5])
      expect(tableBox!.max.z).toBeLessThan(19.8);

      // Verify secret beer fridge at (26.2, 11.4, 18.72) is clear of the break table
      const fridgeDist = Math.hypot(
        WORLD_ANCHORS.floor3.secretFridge.position.x - tableBox!.min.x,
        WORLD_ANCHORS.floor3.secretFridge.position.z - tableBox!.min.z,
      );
      expect(fridgeDist).toBeGreaterThan(10);
    });

    it('positions floor3 staffCorridorTable and woltOrder anchors on top of the break table at floor 3', () => {
      expect(WORLD_ANCHORS.floor3.staffCorridorTable).toBeDefined();
      expect(WORLD_ANCHORS.floor3.woltOrder).toBeDefined();

      expect(WORLD_ANCHORS.floor3.staffCorridorTable.floor).toBe(3);
      expect(WORLD_ANCHORS.floor3.woltOrder.floor).toBe(3);
      expect(WORLD_ANCHORS.floor3.woltOrder.zone).toBe('Service Corridor');
      expect(WORLD_ANCHORS.floor3.woltOrder.position.y).toBeCloseTo(12.15, 2);
      expect(WORLD_ANCHORS.floor3.woltOrder.position.x).toBeCloseTo(39.5, 1);
      expect(WORLD_ANCHORS.floor3.woltOrder.position.z).toBeCloseTo(19.1, 1);
    });

    it('wires M07 stolen lunch bag and objective target to the upstairs staff corridor table', () => {
      const progression = new WorldProgressionManager();
      const palette = createPalette(new AssetManager());
      const props = new MissionPropsController(palette, interactions, mm, collision, progression);

      mm.startCampaign(2); // mission-07
      expect(mm.getActiveMission()?.id).toBe('mission-07');

      // Objective m7-check-wolt references upstairs staff corridor table on Floor 3
      const m7 = getMissionById('mission-07')!;
      const woltObj = m7.objectives.find((o) => o.id === 'm7-check-wolt')!;
      expect(woltObj.floor).toBe(3);
      expect(woltObj.targetPos?.y).toBeCloseTo(12.15, 2);
      expect(woltObj.targetPos?.x).toBeCloseTo(39.5, 1);
      expect(woltObj.targetPos?.z).toBeCloseTo(19.1, 1);
      expect(woltObj.title.toLowerCase()).toContain('upstairs staff corridor');

      // Translations refer to upstairs staff corridor in EN and HE
      i18n.setLanguage('en');
      expect(i18n.t('m7.obj.wolt').toLowerCase()).toContain('upstairs staff corridor');
      expect(i18n.t('m7.ctrlDone.1').toLowerCase()).toContain('staff corridor');

      i18n.setLanguage('he');
      expect(i18n.t('m7.obj.wolt')).toContain('מסדרון');
      expect(i18n.t('m7.ctrlDone.1')).toContain('מסדרון');

      // Interaction is active on Floor 3 at the break table
      i18n.setLanguage('en');
      const tablePlayerPos = new THREE.Vector3(39.5, 11.4, 19.9);
      props.update(0.016, tablePlayerPos);
      interactions.update(0.016, tablePlayerPos, -Math.PI);
      expect(interactions.getActiveTarget()?.id).toBe('m7-wolt-bag');
    });
  });

  describe('2. Urgent Poop ("מצוקקה") Mission Definition & Completion Flow', () => {
    it('defines mission-10 ("מצוקקה" / "Code Brown") in ALL_CAMPAIGN_MISSIONS and CAMPAIGN_MISSIONS', () => {
      const m10 = getMissionById('mission-10');
      expect(m10).toBeDefined();
      expect(m10!.number).toBe(10);
      expect(m10!.id).toBe('mission-10');
      expect(ALL_CAMPAIGN_MISSIONS.some((m) => m.id === 'mission-10')).toBe(true);

      i18n.setLanguage('he');
      expect(i18n.t('m10.title')).toBe('מצוקקה');

      i18n.setLanguage('en');
      expect(i18n.t('m10.title')).toBe('CODE BROWN');

      expect(getCampaignOrdinal('mission-10')).toBe(4);
      expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
        'mission-11',
        'mission-08',
        'mission-07',
        'mission-10',
        'mission-00',
        'mission-09',
      ]);
      const stallObjective = m10!.objectives.find((objective) => objective.id === 'm10-use-stall');
      expect(stallObjective?.targetId).toBe('restroom-usable-stall-door');
      expect(stallObjective?.targetPos?.x).toBeCloseTo(40.75);
    });

    it('completes mission-10 after the restroom sequence emits stallExited', () => {
      let autoWashEmitted = false;
      bus.on('restroom:autoWashHands', () => {
        autoWashEmitted = true;
      });

      mm.startCampaign(3); // mission-10
      expect(mm.getActiveMission()?.id).toBe('mission-10');
      expect(mm.getActiveObjective()?.id).toBe('m10-use-stall');

      // Opening the door is not completion; the full exit sequence is.
      mm.notifyInteract('restroom-usable-stall-door');
      expect(mm.getActiveObjective()?.id).toBe('m10-use-stall');
      expect(autoWashEmitted).toBe(false);
      bus.emit('restroom:stallExited', {});

      // Stall usage triggers the post-exit hand-wash objective.
      expect(autoWashEmitted).toBe(true);
      expect(mm.getActiveObjective()?.id).toBe('m10-wash-hands');

      // Mission completes cleanly into completed_screen
      bus.emit('restroom:postExitFresheningComplete', {});
      expect(mm.getStatus()).toBe('completed_screen');
      expect(mm.hasCompletedMission('mission-10')).toBe(true);

      // Continuing advances to Mission 5 (mission-00 Lior's Loss)
      mm.continueAfterCompletion();
      expect(mm.getActiveMission()?.id).toBe('mission-00');
      expect(mm.getSnapshot().campaignOrdinal).toBe(5);
    });

    it('completes mission-10 via EventBus "restroom:stallExited" event seamlessly', () => {
      let autoWashEmitted = false;
      bus.on('restroom:autoWashHands', () => {
        autoWashEmitted = true;
      });

      mm.startCampaign(3); // mission-10
      expect(mm.getActiveMission()?.id).toBe('mission-10');
      expect(mm.getActiveObjective()?.id).toBe('m10-use-stall');

      // Stream A interactive stall emits stallExited event
      bus.emit('restroom:stallExited', {});

      expect(autoWashEmitted).toBe(true);
      bus.emit('restroom:postExitFresheningComplete', {});
      expect(mm.getStatus()).toBe('completed_screen');
    });

    it('does not complete mission-10 from crossing stall bounds without the exit event', () => {
      let autoWashEmitted = false;
      bus.on('restroom:autoWashHands', () => {
        autoWashEmitted = true;
      });

      mm.startCampaign(3); // mission-10
      expect(mm.getActiveMission()?.id).toBe('mission-10');
      while (dialogue.isActive()) dialogue.advance();

      // Step inside usable stall bounds (minX: 41.6, maxX: 44.5, minZ: 16.0, maxZ: 18.3, floor 2)
      mm.update(0.016, new THREE.Vector3(43.0, 5.8, 17.0), {
        committedFloor: 2,
        onTransition: false,
        lastGroundedPos: new THREE.Vector3(43.0, 5.8, 17.0),
        lastGroundedFloor: 2,
        supportingSurfaceId: 'f2-restroom-tile',
      });
      expect(dialogue.isActive()).toBe(false);

      // Walking out without the scripted door sequence is not a completed use.
      mm.update(0.016, new THREE.Vector3(40.0, 5.8, 17.0), {
        committedFloor: 2,
        onTransition: false,
        lastGroundedPos: new THREE.Vector3(40.0, 5.8, 17.0),
        lastGroundedFloor: 2,
        supportingSurfaceId: 'f2-restroom-tile',
      });

      expect(autoWashEmitted).toBe(false);
      expect(mm.getActiveObjective()?.id).toBe('m10-use-stall');
      bus.emit('restroom:stallExited', {});
      expect(autoWashEmitted).toBe(true);
      bus.emit('restroom:postExitFresheningComplete', {});
      expect(mm.getStatus()).toBe('completed_screen');
    });
  });

  describe('3. Out-of-Order Mission Dialogue (M00 & M08)', () => {
    it('plays surprised out-of-order dialogue in M00 when confronting suspects before inspecting CCTV', () => {
      const palette = createPalette(new AssetManager());
      const parkingSystem = new ParkingLotIntroSystem({
        missions: mm,
        dialogue,
        palette,
        interactions,
        collision,
      });

      // Jump straight to head-outside (skipping talk/CCTV) to exercise the out-of-order path
      mm.startCampaign(4, 2); // mission-00
      expect(mm.getActiveMission()?.id).toBe('mission-00');
      expect(mm.getActiveObjective()?.id).toBe('m0-head-outside');
      expect(mm.hasCheckedControlRoomCctv('mission-00')).toBe(false);
      while (dialogue.isActive()) dialogue.advance();

      // Update parking system so suspects are visible and in huddle
      parkingSystem.update(0.016, new THREE.Vector3(21.5, 0, 39.4));

      // Question suspects directly in lot without inspecting Control Room computer
      parkingSystem.getSuspects()[0].onInteract();

      expect(dialogue.isActive()).toBe(true);
      expect(mm.isConfrontedOutOfOrder('mission-00')).toBe(true);

      // Second line must be the surprised out-of-order line
      dialogue.advance(); // Advance past Kfir's question
      expect(dialogue.getCurrentLine()?.textKey).toBe('m0.confront.outOfOrder');

      i18n.setLanguage('he');
      expect(dialogue.getCurrentLine()?.text).toBe('רגע, איך מצאת אותנו כל כך מהר?! אפילו לא בדקת בבקרה!');
      i18n.setLanguage('en');
      expect(dialogue.getCurrentLine()?.text).toBe(
        "Wait—how did you find us so fast?! You didn't even check the control room!",
      );

      while (dialogue.isActive()) dialogue.advance();
      expect(parkingSystem.getPhase()).toBe('fleeing');
      expect(mm.getActiveObjective()?.id).toBe('m0-stop-suspects');
    });

    it('plays normal dialogue in M00 when CCTV is inspected in Control Room first', () => {
      const palette = createPalette(new AssetManager());
      const parkingSystem = new ParkingLotIntroSystem({
        missions: mm,
        dialogue,
        palette,
        interactions,
        collision,
      });

      mm.startCampaign(4); // mission-00
      while (dialogue.isActive()) dialogue.advance();
      // Talk to Lior, then inspect CCTV cameras in Control Room
      mm.notifyNpcTalked('friend-lior');
      expect(mm.getActiveObjective()?.id).toBe('m0-check-cctv');
      mm.notifyCameraInspected(1);
      while (dialogue.isActive()) dialogue.advance();
      expect(mm.hasCheckedControlRoomCctv('mission-00')).toBe(true);
      expect(mm.getActiveObjective()?.id).toBe('m0-head-outside');

      // Update parking system so suspects are visible and in huddle
      parkingSystem.update(0.016, new THREE.Vector3(21.5, 0, 39.4));

      // Question suspects
      parkingSystem.getSuspects()[0].onInteract();
      expect(dialogue.isActive()).toBe(true);
      expect(mm.isConfrontedOutOfOrder('mission-00')).toBe(false);

      dialogue.advance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('m0.confront.2');
      expect(dialogue.getCurrentLine()?.text).toBe('Relax, officer... we were just admiring the paint job.');
    });

    it('allows confronting M08 intruders before CCTV sweep and plays surprised dialogue without soft-locking', () => {
      const palette = createPalette(new AssetManager());
      const breach = new BreachIntruderSystem(mm, palette, interactions, collision);

      mm.startCampaign(1); // mission-08
      expect(mm.getActiveMission()?.id).toBe('mission-08');
      expect(mm.getActiveObjective()?.id).toBe('m8-cctv-sweep');
      expect(mm.hasCheckedControlRoomCctv('mission-08')).toBe(false);
      while (dialogue.isActive()) dialogue.advance();

      // Update breach system so actors are visible
      breach.update(0.016, new THREE.Vector3(24.5, 0, 44.5));

      // Intruders can be confronted directly even during m8-cctv-sweep!
      const leader = breach.getIntruders().find((i) => i.id === 'm8-intruder-leader')!;
      expect(leader.canInteract()).toBe(true);

      // Apprehend leader early without checking CCTV
      leader.onInteract();
      expect(mm.isConfrontedOutOfOrder('mission-08')).toBe(true);

      // Dialogue triggers surprised line
      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getCurrentLine()?.textKey).toBe('m8.confront.outOfOrder');

      i18n.setLanguage('he');
      expect(dialogue.getCurrentLine()?.text).toBe('רגע, איך מצאת אותנו כל כך מהר?! אפילו לא בדקת בבקרה!');
      i18n.setLanguage('en');
      expect(dialogue.getCurrentLine()?.text).toBe(
        "Wait—how did you find us so fast?! You didn't even check the control room!",
      );

      while (dialogue.isActive()) dialogue.advance();

      // Mission cleanly advances to m8-secure-loot without soft-lock!
      expect(mm.getActiveObjective()?.id).toBe('m8-secure-loot');

      // Recover loot duffel bag -> completes M08
      mm.notifyInteract('m8-stolen-duffel');
      while (dialogue.isActive()) dialogue.advance();
      expect(mm.getStatus()).toBe('completed_screen');
      expect(mm.hasCompletedMission('mission-08')).toBe(true);
    });
  });

  describe('4. Steak Station Interaction Gating', () => {
    it('blocks steak station interaction prior to m7-cook-steak and allows it once active', () => {
      const testAt = (idx: number) => {
        const hBus = new EventBus<GameEvents>();
        const hMm = new MissionManager(
          CAMPAIGN_MISSIONS,
          hBus,
          new DialogueManager(hBus),
          new PhoneManager(hBus, false),
        );
        const hInteractions = new InteractionManager(hBus);
        const hSteak = new SteakMiniGame(hInteractions, hMm, hBus, new CollisionManager());
        hMm.startCampaign(idx);
        return hSteak.canInteract();
      };

      // Blocked before mission-07 cook objective (indices 0-2); voluntary
      // replay allowed after mission-07 (indices 3+)
      expect(testAt(0)).toBe(false);
      expect(testAt(1)).toBe(false);
      expect(testAt(2)).toBe(false);
      expect(testAt(3)).toBe(true);
      expect(testAt(4)).toBe(true);

      const steak = new SteakMiniGame(interactions, mm, bus, collision, collectibles);

      // Start mission-07: blocked during return-control, check-wolt, reach-kitchen
      mm.startCampaign(2); // mission-07
      expect(mm.getActiveMission()?.id).toBe('mission-07');
      expect(mm.getActiveObjective()?.id).toBe('m7-return-control');
      expect(steak.canInteract()).toBe(false);

      // Reach Control Room -> objective becomes m7-check-wolt
      mm.update(0.016, WORLD_ANCHORS.controlRoom.spawn.position.clone(), {
        committedFloor: 1,
        onTransition: false,
        lastGroundedPos: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
        lastGroundedFloor: 1,
        supportingSurfaceId: 'f1-floor',
      });
      while (dialogue.isActive()) dialogue.advance();
      expect(mm.getActiveObjective()?.id).toBe('m7-check-wolt');
      expect(steak.canInteract()).toBe(false);

      // Check Wolt bag -> objective becomes m7-reach-kitchen
      mm.notifyInteract('m7-wolt-bag');
      while (dialogue.isActive()) dialogue.advance();
      expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');
      expect(steak.canInteract()).toBe(false);

      // Reach Kitchen -> discovers smoke and objective advances to m7-cook-steak
      mm.update(0.016, WORLD_ANCHORS.restaurant.steakStation.position.clone(), {
        committedFloor: 2,
        onTransition: false,
        lastGroundedPos: WORLD_ANCHORS.restaurant.steakStation.position.clone(),
        lastGroundedFloor: 2,
        supportingSurfaceId: 'f2-slab-east-n',
      });
      while (dialogue.isActive()) dialogue.advance();
      expect(mm.getActiveObjective()?.id).toBe('m7-cook-steak');

      // Now it is allowed!
      expect(steak.canInteract()).toBe(true);

      // When cooking starts, canInteract is false
      steak.startSession();
      expect(steak.canInteract()).toBe(false);

      // After completing mission-07, steak can be replayed when idle
      mm.notifyInteract('m7-steak-complete');
      while (dialogue.isActive()) dialogue.advance();
      expect(mm.hasCompletedMission('mission-07')).toBe(true);
      steak.leave(); // returns to idle
      expect(steak.canInteract()).toBe(true);
    });
  });
});
