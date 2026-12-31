import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import * as THREE from 'three';
import { createPalette } from '../src/assets/materials/Palette';
import { ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import { EMPLOYEE_NPCS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { CinematicController, isKfirSpeaker } from '../src/game/CinematicController';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { ParkingLotIntroSystem } from '../src/missions/ParkingLotIntroSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { PlayerController } from '../src/player/PlayerController';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { buildShowroomFloor2 } from '../src/world/ShowroomFloor2Builder';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';

describe('Dialogue Camera, Kfir Reply Framing & Danny Hijack Regression Suite', () => {
  let bus: EventBus<GameEvents>;
  let collision: CollisionManager;
  let dialogue: DialogueManager;
  let camera: ThirdPersonCamera;
  let playerController: PlayerController;
  let cinematic: CinematicController;
  let interactions: InteractionManager;
  let palette: ReturnType<typeof createPalette>;

  beforeEach(() => {
    i18n.setLanguage('en');
    bus = new EventBus<GameEvents>();
    collision = new CollisionManager();
    collision.addBox('floor-1', new THREE.Vector3(-100, -2, -100), new THREE.Vector3(100, 0, 100));
    dialogue = new DialogueManager(bus);
    camera = new ThirdPersonCamera(16 / 9, collision);
    playerController = new PlayerController(new THREE.Vector3(0, 0, 0), collision, bus, 1);
    palette = createPalette(new AssetManager());
    interactions = new InteractionManager(bus, collision);

    cinematic = new CinematicController({
      thirdPersonCamera: camera,
      playerController,
      dialogue,
      collision,
      eventBus: bus,
    });
  });

  afterEach(() => {
    i18n.setLanguage('en');
  });

  describe('1. Danny never hijacks unrelated interactions or dialogues', () => {
    it('talking to parking lot thieves in Hebrew or English frames the thief & Kfir, never Danny', () => {
      // Register Danny FIRST, mirroring GameEngine startup order
      const dannyDef = EMPLOYEE_NPCS.find((n) => n.id === 'employee-danny')!;
      const dannyNpc = new NPCInteraction(dannyDef, palette, collision, dialogue);
      interactions.register(dannyNpc);
      cinematic.registerSpeaker(
        dannyNpc.getNpcName(),
        dannyNpc.getWorldPosition(),
        dannyNpc.getFacingYaw(),
        dannyNpc.getEyeHeight(),
        dannyNpc.isSeated(),
      );
      cinematic.registerSpeaker(
        dannyNpc.id,
        dannyNpc.getWorldPosition(),
        dannyNpc.getFacingYaw(),
        dannyNpc.getEyeHeight(),
        dannyNpc.isSeated(),
      );

      for (const locale of ['he', 'en'] as const) {
        i18n.setLanguage(locale);
        dialogue.close();

        const localInteractions = new InteractionManager(bus, collision);
        localInteractions.register(dannyNpc);
        const phone = new PhoneManager(bus, true);
        const missions = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
        // Objective 3 = m0-question-suspects (after talk-lior/check-cctv/head-outside)
        missions.startCampaign(4, 3); // mission-00
        dialogue.close();

        const parkingIntro = new ParkingLotIntroSystem({
          missions,
          dialogue,
          palette,
          interactions: localInteractions,
          collision,
        });

        const suspectPos = parkingIntro.getSuspects()[0].getWorldPosition().clone();
        const kfirPos = new THREE.Vector3(suspectPos.x, 0, suspectPos.z - 1.8);
        playerController.position.copy(kfirPos);
        playerController.facingYaw = 0; // Facing +Z toward the thieves

        // Update systems so suspects are visible & InteractionManager picks the nearest target
        parkingIntro.update(0.016, kfirPos);
        localInteractions.update(0.016, kfirPos, playerController.facingYaw, true, undefined, {
          committedFloor: 1,
          onTransition: false,
          supportingSurfaceId: 'floor-1',
          lastGroundedPos: kfirPos.clone(),
          lastGroundedFloor: 1,
        });

        const activeTarget = localInteractions.getActiveTarget();
        expect(activeTarget).not.toBeNull();
        expect(activeTarget?.id).not.toBe('employee-danny');
        expect(activeTarget?.id).toMatch(/^m0-suspect-/);

        // Trigger the thief confrontation dialogue
        activeTarget!.onInteract();
        expect(dialogue.isActive()).toBe(true);

        // Line 0: Kfir speaks -> camera MUST frame Kfir in the parking lot, NOT Danny inside the store
        const line0 = dialogue.getCurrentLine()!;
        const frame0 = cinematic.calculateDialogueCameraFrame(line0.speaker, line0.speakerKey);
        expect(frame0.lookAt.distanceTo(kfirPos)).toBeLessThan(2.0);
        expect(frame0.position.distanceTo(dannyDef.position)).toBeGreaterThan(25);

        // Line 1: Suspect in Black speaks -> camera MUST frame the thief in the parking lot, NOT Danny
        dialogue.advance();
        const line1 = dialogue.getCurrentLine()!;
        const frame1 = cinematic.calculateDialogueCameraFrame(line1.speaker, line1.speakerKey);
        expect(frame1.lookAt.distanceTo(suspectPos)).toBeLessThan(2.5);
        expect(frame1.position.distanceTo(dannyDef.position)).toBeGreaterThan(25);
      }
    });

    it('remote radio calls (Shift Manager) and unregistered speakers never teleport camera to Danny', () => {
      const dannyPos = WORLD_ANCHORS.showroom.danny.position.clone();
      cinematic.registerSpeaker('Danny', dannyPos, -Math.PI * 0.35, 1.56, false);

      // Kfir is far away in the Warehouse
      const kfirPos = new THREE.Vector3(21.0, 0, -24.0);
      playerController.position.copy(kfirPos);
      playerController.facingYaw = Math.PI;

      i18n.setLanguage('he');
      dialogue.start(i18n.t('speaker.SHIFT MANAGER'), [
        {
          speaker: 'SHIFT MANAGER',
          speakerKey: 'speaker.SHIFT MANAGER',
          text: 'Check camera 04.',
        },
      ]);

      const line = dialogue.getCurrentLine()!;
      const frame = cinematic.calculateDialogueCameraFrame(line.speaker, line.speakerKey);
      // Must stay on Kfir, NEVER jump to Danny at (10.6, 0, 1.4)
      expect(frame.lookAt.x).toBeCloseTo(kfirPos.x, 1);
      expect(frame.lookAt.z).toBeCloseTo(kfirPos.z, 1);
      expect(frame.position.distanceTo(dannyPos)).toBeGreaterThan(20);
    });

    it('InteractionManager never selects Floor 1 Danny when player is directly above him on Floor 2', () => {
      const dannyDef = EMPLOYEE_NPCS.find((n) => n.id === 'employee-danny')!;
      const dannyNpc = new NPCInteraction(dannyDef, palette, collision, dialogue);
      interactions.register(dannyNpc);

      const floor2DirectlyAboveDanny = new THREE.Vector3(
        dannyDef.position.x,
        5.8,
        dannyDef.position.z,
      );
      interactions.update(0.016, floor2DirectlyAboveDanny, 0, true, undefined, {
        committedFloor: 2,
        onTransition: false,
        supportingSurfaceId: 'f2-slab-west',
        lastGroundedPos: floor2DirectlyAboveDanny.clone(),
        lastGroundedFloor: 2,
      });

      expect(interactions.getActiveTarget()).toBeNull();
    });
  });

  describe('2. Kfir is shown from the front when replying in both Hebrew and English', () => {
    it('detects Kfir speaker names across English, Hebrew, role suffixes, and translation keys', () => {
      expect(isKfirSpeaker('KFIR')).toBe(true);
      expect(isKfirSpeaker('Kfir')).toBe(true);
      expect(isKfirSpeaker('Kfir (Security)')).toBe(true);
      expect(isKfirSpeaker('כפיר')).toBe(true);
      expect(isKfirSpeaker('כפיר (אבטחה)')).toBe(true);
      expect(isKfirSpeaker('anything', 'speaker.KFIR')).toBe(true);

      expect(isKfirSpeaker('DANNY')).toBe(false);
      expect(isKfirSpeaker('דני (אולם תצוגה)')).toBe(false);
      expect(isKfirSpeaker('MAYA (LIVING ROOM)')).toBe(false);
      expect(isKfirSpeaker('מאיה (סלון)')).toBe(false);
      expect(isKfirSpeaker('חשוד בשחור')).toBe(false);
    });

    it('frames Kfir front face when replying in Hebrew and English', () => {
      const kfirPos = new THREE.Vector3(16.6, 5.8, 5.0);
      const mayaPos = new THREE.Vector3(16.6, 5.8, 6.8);
      playerController.position.copy(kfirPos);
      playerController.facingYaw = Math.PI; // Initially facing away; dialogue should turn Kfir toward Maya

      cinematic.registerSpeaker('Maya', mayaPos, Math.PI, 1.56, false);

      for (const locale of ['he', 'en'] as const) {
        i18n.setLanguage(locale);
        dialogue.start('Maya', [
          {
            speaker: 'MAYA (LIVING ROOM)',
            speakerKey: 'speaker.MAYA (LIVING ROOM)',
            text: 'Hey Kfir!',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: 'On it, Maya.',
          },
        ]);

        // Kfir should now face Maya (+Z, yaw ≈ 0)
        const kfirForward = new THREE.Vector3(
          Math.sin(playerController.facingYaw),
          0,
          Math.cos(playerController.facingYaw),
        );
        const dirToMaya = mayaPos.clone().sub(kfirPos).setY(0).normalize();
        expect(kfirForward.dot(dirToMaya)).toBeGreaterThan(0.95);

        // Advance to Kfir's reply line
        dialogue.advance();
        const replyLine = dialogue.getCurrentLine()!;
        const frame = cinematic.calculateDialogueCameraFrame(
          replyLine.speaker,
          replyLine.speakerKey,
        );

        // LookAt targets Kfir's head
        expect(frame.lookAt.x).toBeCloseTo(kfirPos.x, 1);
        expect(frame.lookAt.z).toBeCloseTo(kfirPos.z, 1);
        expect(frame.lookAt.y).toBeCloseTo(kfirPos.y + 1.54, 1);

        // Camera is strictly in front of Kfir's face (positive dot product with Kfir's forward)
        const camOffset = frame.position.clone().sub(kfirPos).setY(0);
        expect(camOffset.dot(kfirForward)).toBeGreaterThan(0.8);

        dialogue.close();
      }
    });
  });

  describe('3. Maya & seated/standing NPC dialogue camera framing', () => {
    it('places dialogue camera cleanly in front of Maya face and unobstructed in Floor 2 Showroom', () => {
      // Build real Floor 2 Showroom geometry and colliders around Maya
      buildShowroomFloor2(palette, collision);

      const mayaDef = EMPLOYEE_NPCS.find((n) => n.id === 'employee-maya')!;
      const mayaNpc = new NPCInteraction(mayaDef, palette, collision, dialogue);

      // Register Maya at her default anchor facingYaw
      cinematic.registerSpeaker(
        mayaNpc.getNpcName(),
        mayaNpc.getWorldPosition(),
        mayaNpc.getFacingYaw(),
        mayaNpc.getEyeHeight(),
        mayaNpc.isSeated(),
      );

      // Place Kfir approaching Maya from the walkway
      playerController.position.set(17.8, 5.8, 5.6);
      playerController.facingYaw = Math.atan2(
        mayaDef.position.x - 17.8,
        mayaDef.position.z - 5.6,
      );

      const mayaYaw = mayaNpc.getFacingYaw();
      const mayaForward = new THREE.Vector3(Math.sin(mayaYaw), 0, Math.cos(mayaYaw));

      const frame = cinematic.calculateDialogueCameraFrame('MAYA (LIVING ROOM)');

      // Camera looks at Maya's head/face
      expect(frame.lookAt.x).toBeCloseTo(mayaDef.position.x, 1);
      expect(frame.lookAt.z).toBeCloseTo(mayaDef.position.z, 1);
      expect(frame.lookAt.y).toBeGreaterThan(mayaDef.position.y + 1.4);
      expect(frame.lookAt.y).toBeLessThan(mayaDef.position.y + 1.65);

      // Eye-level composition (~headY - 0.04)
      expect(Math.abs(frame.position.y - frame.lookAt.y)).toBeLessThan(0.12);

      // Strictly in front of Maya's face (positive dot product with Maya's forward vector)
      const camFromMaya = frame.position.clone().sub(mayaDef.position).setY(0);
      expect(camFromMaya.dot(mayaForward)).toBeGreaterThan(0.6);

      // Unobstructed line of sight from Maya's face to camera position in Showroom collision world
      expect(collision.hasLineOfSight(frame.lookAt, frame.position, mayaNpc.colliderIds)).toBe(true);
    });

    it('frames seated NPCs from their seated forward direction and clamps in front of desks/monitors', () => {
      // Simulate a seated guard at (1.35, 0, -2.55) facing North (yaw = PI, forward = (0, 0, -1))
      // with a solid console/monitor wall at z = -3.45
      const guardPos = new THREE.Vector3(1.35, 0, -2.55);
      const guardYaw = Math.PI;
      const guardForward = new THREE.Vector3(Math.sin(guardYaw), 0, Math.cos(guardYaw));

      collision.addBox(
        'ctrl-monitor-wall',
        new THREE.Vector3(-2.0, 0, -3.75),
        new THREE.Vector3(4.0, 2.4, -3.45),
        true,
      );

      cinematic.registerSpeaker('Avi', guardPos, guardYaw, 1.36, true);

      // Kfir stands BEHIND the seated guard's chair (z = -1.2)
      playerController.position.set(1.35, 0, -1.2);
      playerController.facingYaw = Math.PI;

      const frame = cinematic.calculateDialogueCameraFrame('AVI (SECURITY)');

      // Camera MUST still be in front of Avi's face (positive dot with guardForward), NOT behind his head
      const camFromGuard = frame.position.clone().sub(guardPos).setY(0);
      expect(camFromGuard.dot(guardForward)).toBeGreaterThan(0.5);

      // Camera MUST NOT clip behind the monitor wall at z = -3.45
      expect(frame.position.z).toBeGreaterThan(-3.45);
    });
  });
});
