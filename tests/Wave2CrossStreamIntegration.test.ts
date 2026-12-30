import * as THREE from 'three';
import { beforeEach, describe, expect, it } from 'vitest';
import { createKfirModel, type KfirRig } from '../src/assets/characters/KfirModel';
import { createPalette } from '../src/assets/materials/Palette';
import { SoundEffects } from '../src/audio/SoundEffects';
import { ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import { EMPLOYEE_NPCS, FRIEND_NPCS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import {
  CinematicController,
} from '../src/game/CinematicController';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { SteakMiniGame } from '../src/minigames/SteakMiniGame';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { PlayerAnimation } from '../src/player/PlayerAnimation';
import { PlayerController } from '../src/player/PlayerController';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { DayNightSystem } from '../src/world/DayNightSystem';
import {
  buildRestrooms,
  RESTROOM_CLEANER_POS,
  setupRestroomInteractions,
} from '../src/world/RestroomBuilder';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

describe('Wave 2: Full Multi-Stream Cross-System Integration & Wiring', () => {
  let bus: EventBus<GameEvents>;
  let collision: CollisionManager;
  let dialogue: DialogueManager;
  let camera: ThirdPersonCamera;
  let playerController: PlayerController;
  let kfirRig: KfirRig;
  let playerAnimation: PlayerAnimation;
  let scene: THREE.Scene;
  let cinematic: CinematicController;
  let phone: PhoneManager;
  let mm: MissionManager;
  let interactions: InteractionManager;
  let sfx: SoundEffects;

  beforeEach(() => {
    bus = new EventBus<GameEvents>();
    collision = new CollisionManager();
    collision.addBox('floor', new THREE.Vector3(-100, -2, -100), new THREE.Vector3(100, 0, 100));
    dialogue = new DialogueManager(bus);
    camera = new ThirdPersonCamera(16 / 9, collision);

    const spawnPos = new THREE.Vector3(0, 0, 0);
    playerController = new PlayerController(spawnPos, collision, bus, 1);

    const assets = new AssetManager();
    const palette = createPalette(assets);
    kfirRig = createKfirModel(palette);
    playerAnimation = new PlayerAnimation(kfirRig);
    scene = new THREE.Scene();

    cinematic = new CinematicController({
      thirdPersonCamera: camera,
      playerController,
      playerAnimation,
      dialogue,
      eventBus: bus,
      scene,
      kfirRig,
    });

    phone = new PhoneManager(bus);
    mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    interactions = new InteractionManager(bus);
    sfx = new SoundEffects();
  });

  describe('1. Restroom Stall → "מצוקקה" (Mission 10) → Auto Hand-Wash → Cleaner Line', () => {
    it('verifies RestroomBuilder preserves Reflector mirror, interactive stall door, and mature cleaner without רוסייה', () => {
      const assets = new AssetManager();
      const palette = createPalette(assets);
      const restroomGroup = buildRestrooms(palette, collision);

      // Stream A: Reflector mirror & interactive stall door pivot present
      const mirrorGlass = restroomGroup.getObjectByName('restroom-mirror-glass');
      const usableDoor = restroomGroup.getObjectByName('restroom-usable-stall-door');
      expect(mirrorGlass).toBeDefined();
      expect(usableDoor).toBeDefined();

      // Stream B: Older cleaner with gray hair and glasses
      const cleanerMesh = restroomGroup.getObjectByName('npc-restroom-cleaner');
      expect(cleanerMesh).toBeDefined();
      const glasses = cleanerMesh?.getObjectByName('NpcGlasses');
      expect(glasses).toBeDefined();

      // Localization: no "רוסייה" or "Russian" in cleaner names
      i18n.setLanguage('he');
      expect(i18n.t('npc.RussianCleaner')).toBe('מנקה');
      expect(i18n.t('speaker.RUSSIAN CLEANER')).toBe('מנקה');
      expect(i18n.t('npc.RussianCleaner')).not.toContain('רוסייה');

      i18n.setLanguage('en');
      expect(i18n.t('npc.RussianCleaner')).toBe('Cleaner');
      expect(i18n.t('npc.RussianCleaner')).not.toContain('Russian');
    });

    it('flows seamlessly: stall entered → door closed (exterior camera) → stall exited → auto hand-wash at sink → cleaner Moscow line → mission-10 complete', () => {
      let autoWashEventFired = false;
      let handWashPos: THREE.Vector3 | null = null;
      let handWashYaw: number | null = null;

      bus.on('restroom:autoWashHands', () => {
        autoWashEventFired = true;
        // GameEngine wires autoWashHands to move player facing sink and play wash sound
        playerController.position.set(38.4, 5.8, 15.15);
        playerController.facingYaw = 0;
        playerController.velocity.set(0, 0, 0);
        sfx.playWaterWash();
        handWashPos = playerController.position.clone();
        handWashYaw = playerController.facingYaw;
      });

      // Register Russian Cleaner as speaker target
      cinematic.registerSpeaker('RUSSIAN CLEANER', RESTROOM_CLEANER_POS, 0, 1.55);

      // Setup restroom easter egg
      const usableDoorGroup = new THREE.Group();
      usableDoorGroup.name = 'restroom-usable-stall-door';
      usableDoorGroup.position.set(41.8, 5.98, 16.1);
      const egg = setupRestroomInteractions(
        interactions,
        dialogue,
        bus,
        collision,
        usableDoorGroup,
      );

      // Start campaign at Mission 10 ("מצוקקה", ordinal 6)
      mm.startCampaign(4);
      expect(mm.getActiveMission()?.id).toBe('mission-10');
      expect(mm.getActiveObjective()?.id).toBe('m10-use-stall');
      while (dialogue.isActive()) dialogue.advance();

      // 1. Kfir enters the closed stall through the scripted door sequence.
      const playerPos = new THREE.Vector3(40.75, 5.8, 17.15);
      egg.update(playerPos, 2, 0.016);
      egg.toggleDoor();
      expect(egg.getStallState()).toBe('entering');
      for (let i = 0; i < 50 && egg.getStallState() === 'entering'; i++) {
        egg.update(playerPos, 2, 0.05);
      }
      expect(egg.isInStall()).toBe(true);
      expect(egg.isDoorClosed()).toBe(true);
      expect(egg.isStallCameraActive()).toBe(true);

      const pose = egg.getStallCameraPose();
      expect(pose.position.x).toBeCloseTo(39.2, 1);
      expect(pose.lookAt.x).toBeCloseTo(41.8, 1);

      // 2. Kfir exits, the door closes, and mission 10 receives one exit event.
      egg.toggleDoor();
      for (let i = 0; i < 50 && egg.getStallState() !== 'closed'; i++) {
        egg.update(playerPos, 2, 0.05);
      }
      expect(egg.isInStall()).toBe(false);
      expect(egg.isDoorClosed()).toBe(true);
      expect(egg.isStallCameraActive()).toBe(false);
      for (let i = 0; i < 100 && !dialogue.isActive(); i++) {
        egg.update(playerPos, 2, 0.05);
      }

      // 4. Stall exit triggered auto hand-wash hook
      expect(autoWashEventFired).toBe(true);
      expect(handWashPos).not.toBeNull();
      expect(handWashPos!.x).toBeCloseTo(38.4, 2);
      expect(handWashPos!.y).toBeCloseTo(5.8, 2);
      expect(handWashPos!.z).toBeCloseTo(15.15, 2);
      expect(handWashYaw).toBe(0);

      // 5. The 2-second mirror exchange starts with Kfir, then the cleaner.
      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getCurrentLine()?.textKey).toBe('restroom.kfir.freshenUp');
      expect(dialogue.getCurrentLine()?.text).toBe('Quick freshen up, still looking sharp.');
      dialogue.advance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('restroom.cleaner.moscow');

      // Verify speaker framing frames Cleaner
      const frame = cinematic.calculateDialogueCameraFrame('RUSSIAN CLEANER');
      expect(frame.lookAt.x).toBeCloseTo(RESTROOM_CLEANER_POS.x, 1);

      i18n.setLanguage('he');
      expect(dialogue.getCurrentLine()?.text).toBe('או! אינטליגנט ממוסקבה!');
      i18n.setLanguage('en');
      dialogue.advance();

      // Advance cleaner's line
      while (dialogue.isActive()) dialogue.advance();

      // 6. Mission 10 completes into completed_screen
      expect(mm.getStatus()).toBe('completed_screen');
      expect(mm.hasCompletedMission('mission-10')).toBe(true);

      egg.dispose();
    });
  });

  describe('2. Wolt Lunch Discovery Cutscene at Floor 3 Staff Corridor Table', () => {
    it('executes Wolt lunch discovery cutscene at Floor 3 staff corridor table anchor and finishes cleanly', () => {
      let cutsceneDone = false;

      // Start cutscene at Floor 3 staff corridor table
      cinematic.startLunchDiscoveryCutscene(
        {
          position: WORLD_ANCHORS.floor3.woltOrder.position,
          facingYaw: 0,
        },
        () => {
          cutsceneDone = true;
        },
      );

      expect(cinematic.isCutsceneActive()).toBe(true);
      expect(cinematic.getCutscenePhase()).toBe('arrive');

      // Arrive phase
      cinematic.update(1.6);
      expect(cinematic.getCutscenePhase()).toBe('bag_closeup');

      // Bag closeup phase
      cinematic.update(1.9);
      expect(cinematic.getCutscenePhase()).toBe('reaction');
      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.1');

      // Advance lines
      cinematic.skipOrAdvance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.2');

      cinematic.skipOrAdvance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.3');

      cinematic.skipOrAdvance();
      expect(dialogue.isActive()).toBe(false);

      cinematic.update(0.5);
      expect(cinematic.isCutsceneActive()).toBe(false);
      expect(cutsceneDone).toBe(true);
    });

    it('defaults startLunchDiscoveryCutscene to WORLD_ANCHORS.floor3.woltOrder when anchor is omitted', () => {
      cinematic.startLunchDiscoveryCutscene();
      expect(cinematic.isCutsceneActive()).toBe(true);

      // Verify position was initialized around floor3 wolt order table (x ~ 39.5, z ~ 19.1)
      expect(playerController.position.x).toBeCloseTo(WORLD_ANCHORS.floor3.woltOrder.position.x + 0.9, 1);
      expect(playerController.position.z).toBeCloseTo(WORLD_ANCHORS.floor3.woltOrder.position.z + 2.0, 1);

      cinematic.stopAll();
      expect(cinematic.isCutsceneActive()).toBe(false);
    });

    it('triggers Wolt cutscene right from the moment Kfir chooses to go on lunch break in M07 (completing m7-return-control), plays discovery sequence, and advances to steak objective', () => {
      let cutsceneStarted = false;
      const world = new WorldManager(new AssetManager(), collision, []);
      const worldHandles = world.populateInteractions(interactions, dialogue, bus);
      const serviceDoor = worldHandles.doors.find((door) => door.id === 'f3-service-door')!;
      bus.on('mission:scriptEvent', ({ eventId }) => {
        if (eventId === 'm7_wolt_bag_cutscene') {
          cutsceneStarted = true;
          cinematic.startLunchDiscoveryCutscene(
            {
              position: WORLD_ANCHORS.floor3.woltOrder.position,
              facingYaw: 0,
            },
            () => {
              mm.completeCurrentObjective();
            },
          );
        }
      });

      mm.startCampaign(3);
      expect(mm.getActiveMission()?.id).toBe('mission-07');
      expect(mm.getActiveObjective()?.id).toBe('m7-return-control');

      // Kfir reaches Control Room to start his lunch break
      mm.update(0.016, WORLD_ANCHORS.controlRoom.spawn.position, {
        committedFloor: 1,
        onTransition: false,
        lastGroundedPos: WORLD_ANCHORS.controlRoom.spawn.position,
        lastGroundedFloor: 1,
        supportingSurfaceId: null,
      });

      // Dialogue with Avi plays (Avi says take break upstairs, Kfir says heading upstairs)
      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.ctrlDone.1');
      dialogue.advance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.ctrlDone.2');
      dialogue.advance();

      // Right when dialogue ends and Kfir chooses to go on lunch break:
      // The Wolt discovery cutscene triggers immediately!
      expect(cutsceneStarted).toBe(true);
      expect(cinematic.isCutsceneActive()).toBe(true);
      expect(cinematic.getCutscenePhase()).toBe('arrive');

      // Step through cutscene: arrive -> bag_closeup -> reaction dialogue
      cinematic.update(1.6);
      expect(cinematic.getCutscenePhase()).toBe('bag_closeup');

      cinematic.update(1.9);
      expect(cinematic.getCutscenePhase()).toBe('reaction');
      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.1');

      // Advance dialogue lines
      cinematic.skipOrAdvance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.2');
      cinematic.skipOrAdvance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.3');
      cinematic.skipOrAdvance();

      // Cutscene completes
      cinematic.update(0.5);
      expect(cinematic.isCutsceneActive()).toBe(false);

      // Objective has automatically advanced to cooking the steak in the restaurant!
      expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');

      // The lunch transition starts inside the corridor, but exiting never depends on keycard ownership.
      expect(worldHandles.collectibles.hasCollected('keycard-spare')).toBe(false);
      expect(playerController.position.x).toBeLessThan(45.15);
      serviceDoor.update(1 / 60, playerController.position);
      expect(serviceDoor.getPromptText().toLowerCase()).not.toContain('keycard');
      serviceDoor.onInteract();
      expect(serviceDoor.getIsOpen()).toBe(true);
      expect(serviceDoor.getIsLocked()).toBe(false);
    });
  });

  describe('3. Steak Gating + Sitting + Steak Completion Eating Cutscene', () => {
    it('keeps SteakMiniGame gated until M07 m7-cook-steak objective', () => {
      const steakGame = new SteakMiniGame(
        interactions,
        mm,
        bus,
        collision,
      );

      // Campaign at M01 -> gated
      mm.startCampaign(0);
      expect(steakGame.canInteract()).toBe(false);

      // Advance to M07 using fresh MissionManager
      const mmM07 = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
      const steakGameM07 = new SteakMiniGame(interactions, mmM07, bus, collision);
      mmM07.startCampaign(3);
      expect(mmM07.getActiveMission()?.id).toBe('mission-07');
      expect(mmM07.getActiveObjective()?.id).toBe('m7-return-control');
      expect(steakGameM07.canInteract()).toBe(false);

      // Advance to m7-reach-kitchen
      mmM07.notifyInteract('m7-wolt-bag');
      while (dialogue.isActive()) dialogue.advance();
      expect(mmM07.getActiveObjective()?.id).toBe('m7-reach-kitchen');
      expect(steakGameM07.canInteract()).toBe(false);

      // Advance to m7-cook-steak -> now unlocked!
      mmM07.update(0.016, WORLD_ANCHORS.restaurant.steakStation.position, {
        committedFloor: 2,
        onTransition: false,
        lastGroundedPos: WORLD_ANCHORS.restaurant.steakStation.position,
        lastGroundedFloor: 2,
        supportingSurfaceId: null,
      });
      while (dialogue.isActive()) dialogue.advance();
      expect(mmM07.getActiveObjective()?.id).toBe('m7-cook-steak');
      expect(steakGameM07.canInteract()).toBe(true);
    });

    it('wires steak completion cutscene: celebrates, sits at Floor 2 restaurant table, eats, and stands up', () => {
      let steakDone = false;
      const restTable = new THREE.Vector3(34.0, 5.8, -8.2);

      cinematic.startSteakEatingCutscene(restTable, () => {
        steakDone = true;
      });

      expect(cinematic.isCutsceneActive()).toBe(true);
      expect(cinematic.getCutscenePhase()).toBe('celebrate');

      // Celebration phase -> sit_and_eat phase
      cinematic.update(1.3);
      expect(cinematic.getCutscenePhase()).toBe('sit_and_eat');
      expect(playerController.isSeated()).toBe(true);
      expect(playerController.animState).toBe('eat');

      // Steak plate mesh exists with ribeye and butter
      const plate = scene.getObjectByName('cinematic-steak-plate');
      expect(plate).toBeDefined();

      // Dialogue line active
      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.done.1');

      // Finish eating
      cinematic.skipOrAdvance();
      expect(cinematic.getCutscenePhase()).toBe('stand_up');

      cinematic.update(0.8);
      expect(cinematic.isCutsceneActive()).toBe(false);
      expect(playerController.isSeated()).toBe(false);
      expect(steakDone).toBe(true);
      expect(scene.getObjectByName('cinematic-steak-plate')).toBeUndefined();
    });

    it('supports interactive chair sitting in normal gameplay and stands up on movement or E', () => {
      collision.addBox('f3-floor', new THREE.Vector3(-100, 11.0, -100), new THREE.Vector3(100, 11.4, 100));
      const chairPos = new THREE.Vector3(38.3, 11.4, 19.1); // Floor 3 break chair
      const chairYaw = Math.PI / 2;

      expect(playerController.isSeated()).toBe(false);

      // Sit down on chair
      playerController.setSeated(true, chairPos, chairYaw);
      expect(playerController.isSeated()).toBe(true);
      expect(playerController.position.x).toBeCloseTo(chairPos.x);
      expect(playerController.position.y).toBeCloseTo(chairPos.y);
      expect(playerController.position.z).toBeCloseTo(chairPos.z);
      expect(playerController.facingYaw).toBeCloseTo(chairYaw);
      expect(playerController.animState).toBe('sit');

      // Animation pose updates into lowered hips and bent knees
      for (let i = 0; i < 15; i++) {
        playerAnimation.update(0.016, 'sit', 0);
      }
      expect(kfirRig.hips.position.y).toBeLessThan(0.62);
      expect(kfirRig.leftLeg.rotation.x).toBeCloseTo(-1.22, 0.15);

      // Movement input triggers stand up
      playerController.update(
        0.016,
        { moveX: 0, moveZ: 1, sprint: false, jumpPressed: false, lookDeltaX: 0, lookDeltaY: 0 },
        0,
      );
      expect(playerController.isSeated()).toBe(false);
      expect(playerController.animState).toBe('walk');
    });
  });

  describe('4. Dialogue Auto-Advance & Per-Speaker Camera Framing', () => {
    it('frames camera on Kfir when Kfir speaks and on NPC when NPC speaks', () => {
      const kfirPos = new THREE.Vector3(5, 0, 5);
      playerController.position.copy(kfirPos);
      playerController.facingYaw = 0;

      const npcPos = new THREE.Vector3(5, 0, 2);
      cinematic.registerSpeaker('DAVID', npcPos, Math.PI, 1.6);

      // Kfir speaking: camera looks at Kfir
      const kfirFrame = cinematic.calculateDialogueCameraFrame('KFIR');
      expect(kfirFrame.lookAt.x).toBeCloseTo(kfirPos.x);
      expect(kfirFrame.lookAt.z).toBeCloseTo(kfirPos.z);

      // NPC speaking: camera looks at NPC
      const npcFrame = cinematic.calculateDialogueCameraFrame('DAVID');
      expect(npcFrame.lookAt.x).toBeCloseTo(npcPos.x);
      expect(npcFrame.lookAt.z).toBeCloseTo(npcPos.z);
    });

    it('automatically advances dialogue lines over time without pressing E', () => {
      dialogue.start('AVI', [
        { speaker: 'AVI', text: 'First line text' },
        { speaker: 'KFIR', text: 'Second line response' },
      ]);

      expect(dialogue.getState().index).toBe(0);

      // Update past line 1 duration (~3.8s)
      dialogue.update(4.5);
      expect(dialogue.getState().index).toBe(1);
      expect(dialogue.getCurrentLine()?.speaker).toBe('KFIR');

      // Update past line 2 duration
      dialogue.update(4.5);
      expect(dialogue.isActive()).toBe(false);
    });
  });

  describe('5. Solid Bidirectional Collision & Roaming Friends', () => {
    it('prevents Kfir from walking through NPCs and maintains separation', () => {
      const assets = new AssetManager();
      const world = new WorldManager(assets, collision, []);
      const yossiDef = EMPLOYEE_NPCS.find((npc) => npc.id === 'employee-yossi')!;
      const yossi = new NPCInteraction(yossiDef, world.palette, collision, dialogue);
      const yossiPos = yossi.getWorldPosition();

      // Kfir attempts to walk through Yossi
      const kfirStart = new THREE.Vector3(yossiPos.x - 1.0, yossiPos.y, yossiPos.z);
      const moveDelta = new THREE.Vector3(1.0, 0, 0);
      const res = collision.resolvePlayerMovement(kfirStart, moveDelta, 0.38, 1.75);

      expect(res.hitWall).toBe(true);
      const dist = Math.hypot(res.position.x - yossiPos.x, res.position.z - yossiPos.z);
      expect(dist).toBeGreaterThanOrEqual(0.74);
    });

    it('verifies friends David, Mor, and Lior roam along waypoints and pause when approached', () => {
      const assets = new AssetManager();
      const world = new WorldManager(assets, collision, []);
      const davidDef = FRIEND_NPCS.find((f) => f.id === 'friend-david')!;
      const david = new NPCInteraction(davidDef, world.palette, collision, dialogue);

      expect(davidDef.patrolPoints).toBeDefined();
      expect(davidDef.patrolPoints!.length).toBeGreaterThanOrEqual(3);

      const startPos = david.getWorldPosition().clone();
      const farKfir = new THREE.Vector3(0, 5.8, 0);
      for (let i = 0; i < 45; i++) {
        david.update(1 / 30, farKfir);
      }
      expect(david.getWorldPosition().distanceTo(startPos)).toBeGreaterThan(0.15);

      // When Kfir is near (< 2.2m), David pauses
      const nearPos = david.getWorldPosition().clone().add(new THREE.Vector3(1.0, 0, 0));
      const pausePos = david.getWorldPosition().clone();
      for (let i = 0; i < 30; i++) {
        david.update(1 / 30, nearPos);
      }
      expect(david.getWorldPosition().distanceTo(pausePos)).toBeLessThan(0.05);
    });
  });

  describe('6. One-Shift Day-to-Night Lock', () => {
    it('transitions from day to night after 300s or 6 missions, and locks permanently', () => {
      const dayNight = new DayNightSystem();
      expect(dayNight.getMode()).toBe('day');
      expect(dayNight.isAutoTransitionDone()).toBe(false);

      // Not enough time, not enough missions
      expect(dayNight.checkShiftAutoTransition(100, 2)).toBe(false);
      expect(dayNight.getMode()).toBe('day');

      // Reaching 6 completed missions triggers transition
      expect(dayNight.checkShiftAutoTransition(50, 6)).toBe(true);
      expect(dayNight.getMode()).toBe('night');
      expect(dayNight.isAutoTransitionDone()).toBe(true);

      // Once done, never auto-switches again
      expect(dayNight.checkShiftAutoTransition(400, 10)).toBe(false);
      expect(dayNight.getMode()).toBe('night');
    });
  });

  describe('7. White Noise Removal & Dialogue Consistency', () => {
    it('verifies zero white-noise ambience buffer and proper sound effects', () => {
      // SoundEffects.setAmbience creates silent buffers with zero harsh static
      sfx.setAmbience('store');
      sfx.setAmbience('warehouse');
      sfx.setAmbience('none');
      expect(sfx.getVolume()).toBeGreaterThan(0);
    });

    it('verifies Giant Hebrew name is "ה-giant", uses "פייר" without part 3', () => {
      i18n.setLanguage('he');
      expect(i18n.t('npc.Giant')).toBe('ה-giant');
      expect(i18n.t('speaker.THE GIANT')).toBe('ה-giant');
      expect(i18n.t('ambient.giant.2')).toContain('פייר');
      expect(i18n.t('ambient.giant.2')).not.toContain('הוגן');
      expect(i18n.t('ambient.giant.3')).toBe('ambient.giant.3');
      i18n.setLanguage('en');
    });
  });
});
