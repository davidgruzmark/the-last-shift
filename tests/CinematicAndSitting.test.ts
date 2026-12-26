import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect, beforeEach } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import { PlayerController } from '../src/player/PlayerController';
import { PlayerAnimation } from '../src/player/PlayerAnimation';
import { createKfirModel, type KfirRig } from '../src/assets/characters/KfirModel';
import { createPalette } from '../src/assets/materials/Palette';
import { AssetManager } from '../src/core/AssetManager';
import { CollisionManager } from '../src/world/CollisionManager';
import {
  CinematicController,
  createSteakPlateMesh,
} from '../src/game/CinematicController';

describe('Stream D: Cinematic Dialogues, Auto-Advance, Wolt & Steak Eating Cutscenes + Player Sitting', () => {
  let bus: EventBus<GameEvents>;
  let collision: CollisionManager;
  let dialogue: DialogueManager;
  let camera: ThirdPersonCamera;
  let playerController: PlayerController;
  let kfirRig: KfirRig;
  let playerAnimation: PlayerAnimation;
  let scene: THREE.Scene;
  let cinematic: CinematicController;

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
  });

  describe('1. Dialogue Auto-Advance Timer', () => {
    it('calculates duration scaled by text length (3.5s base up to 6.5s)', () => {
      const shortDur = dialogue.calculateLineDuration('Hi!');
      const medDur = dialogue.calculateLineDuration('Check your Wolt order at the staff table.');
      const longDur = dialogue.calculateLineDuration(
        'Somebody demolished half my shawarma and licked the garlic dip clean. Unbelievable—not even safe at the staff table upstairs.',
      );

      expect(shortDur).toBeGreaterThanOrEqual(3.5);
      expect(shortDur).toBeLessThanOrEqual(4.2);

      expect(medDur).toBeGreaterThan(4.2);
      expect(medDur).toBeLessThan(5.8);

      expect(longDur).toBeGreaterThanOrEqual(5.8);
      expect(longDur).toBeLessThanOrEqual(6.5);
    });

    it('automatically advances dialogue lines after timeout expires', () => {
      let closed = false;
      dialogue.start(
        'YOSSI',
        [
          { speaker: 'YOSSI', text: 'Line one text' },
          { speaker: 'KFIR', text: 'Line two response' },
        ],
        () => {
          closed = true;
        },
      );

      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getState().index).toBe(0);

      // Advance halfway
      dialogue.update(2.0);
      expect(dialogue.getState().index).toBe(0);
      expect(dialogue.getAutoAdvanceProgress()).toBeGreaterThan(0.4);

      // Advance past duration of line 1 (~3.8s)
      dialogue.update(2.5);
      expect(dialogue.getState().index).toBe(1);
      expect(dialogue.getCurrentLine()?.speaker).toBe('KFIR');

      // Advance past duration of line 2 to close cleanly
      dialogue.update(5.0);
      expect(dialogue.isActive()).toBe(false);
      expect(closed).toBe(true);
    });

    it('resets auto-advance timer when player advances manually', () => {
      dialogue.start('DANNY', [
        { speaker: 'DANNY', text: 'Welcome to showroom' },
        { speaker: 'KFIR', text: 'Thanks Danny' },
      ]);

      dialogue.update(2.5);
      expect(dialogue.getAutoAdvanceTimer()).toBeCloseTo(2.5, 1);

      // Manual advance (player pressed [E])
      const advanced = dialogue.advance();
      expect(advanced).toBe(true);
      expect(dialogue.getState().index).toBe(1);
      expect(dialogue.getAutoAdvanceTimer()).toBe(0);
      expect(dialogue.getAutoAdvanceProgress()).toBe(0);
    });

    it('emits dialogue:progress events on update', () => {
      const progressList: number[] = [];
      bus.on('dialogue:progress', ({ progress }) => {
        progressList.push(progress);
      });

      dialogue.start('OMER', [{ speaker: 'OMER', text: 'Security alert!' }]);
      dialogue.update(1.0);
      dialogue.update(1.0);

      expect(progressList.length).toBeGreaterThanOrEqual(2);
      expect(progressList[progressList.length - 1]).toBeGreaterThan(progressList[0]);
    });
  });

  describe('2. Per-Speaker Camera Framing & Registration', () => {
    it('registers and retrieves speaker world positions and targets cleanly', () => {
      const npcPos = new THREE.Vector3(12.5, 5.8, -4.2);
      cinematic.registerSpeaker('MAYA', npcPos, Math.PI / 2, 1.65);

      const target = cinematic.getSpeakerTarget('MAYA');
      expect(target).not.toBeNull();
      expect(target?.position.x).toBeCloseTo(12.5);
      expect(target?.position.y).toBeCloseTo(5.8);
      expect(target?.position.z).toBeCloseTo(-4.2);
      expect(target?.facingYaw).toBeCloseTo(Math.PI / 2);
    });

    it('frames camera on Kfir when Kfir is speaking and on NPC when NPC is speaking', () => {
      const kfirPos = new THREE.Vector3(10.0, 0, 5.0);
      playerController.position.copy(kfirPos);
      playerController.facingYaw = Math.PI; // Faces -Z toward Yossi at z=2

      const npcPos = new THREE.Vector3(10.0, 0, 2.0);
      cinematic.registerSpeaker('YOSSI', npcPos, 0, 1.6); // Faces +Z toward Kfir at z=5

      // When Kfir speaks: lookAt targets Kfir's upper body
      const kfirFrame = cinematic.calculateDialogueCameraFrame('KFIR');
      expect(kfirFrame.lookAt.x).toBeCloseTo(kfirPos.x);
      expect(kfirFrame.lookAt.y).toBeCloseTo(kfirPos.y + 1.52, 0.1);
      expect(kfirFrame.lookAt.z).toBeCloseTo(kfirPos.z);
      // Camera position sits in front of Kfir (between Kfir and NPC / over-the-shoulder)
      expect(kfirFrame.position.z).toBeLessThan(kfirPos.z);

      // When NPC speaks: lookAt targets NPC's upper body
      const npcFrame = cinematic.calculateDialogueCameraFrame('YOSSI');
      expect(npcFrame.lookAt.x).toBeCloseTo(npcPos.x);
      expect(npcFrame.lookAt.y).toBeCloseTo(npcPos.y + 1.5, 0.2);
      expect(npcFrame.lookAt.z).toBeCloseTo(npcPos.z);
      // Camera position sits in front of NPC (looking back at NPC)
      expect(npcFrame.position.z).toBeGreaterThan(npcPos.z);
    });

    it('emits cinematic:stateChanged when entering and leaving dialogue mode', () => {
      const events: boolean[] = [];
      bus.on('cinematic:stateChanged', ({ active }) => {
        events.push(active);
      });

      cinematic.startDialogueCinematic('DAVID', new THREE.Vector3(2, 0, 2));
      expect(cinematic.isCinematicActive()).toBe(true);

      cinematic.endDialogueCinematic();
      expect(cinematic.isCinematicActive()).toBe(false);

      expect(events).toEqual([true, false]);
    });
  });

  describe('3. Player Sitting Mechanic & Animation Poses', () => {
    it('sets seated state and position on PlayerController and returns isSeated true', () => {
      const seatPos = new THREE.Vector3(34.0, 5.8, -7.52);
      const seatYaw = Math.PI;

      expect(playerController.isSeated()).toBe(false);

      playerController.setSeated(true, seatPos, seatYaw);
      expect(playerController.isSeated()).toBe(true);
      expect(playerController.position.x).toBeCloseTo(34.0);
      expect(playerController.position.y).toBeCloseTo(5.8);
      expect(playerController.position.z).toBeCloseTo(-7.52);
      expect(playerController.facingYaw).toBeCloseTo(Math.PI);
      expect(playerController.animState).toBe('sit');
    });

    it('automatically stands up when player moves or jumps while seated', () => {
      playerController.setSeated(true, new THREE.Vector3(10, 0, 10), 0);
      expect(playerController.isSeated()).toBe(true);

      // Idle input: remains seated
      playerController.update(
        0.016,
        { moveX: 0, moveZ: 0, sprint: false, jumpPressed: false, lookDeltaX: 0, lookDeltaY: 0 },
        0,
      );
      expect(playerController.isSeated()).toBe(true);

      // Movement input: stands up and starts walking
      playerController.update(
        0.016,
        { moveX: 0, moveZ: 1, sprint: false, jumpPressed: false, lookDeltaX: 0, lookDeltaY: 0 },
        0,
      );
      expect(playerController.isSeated()).toBe(false);
      expect(playerController.animState).toBe('walk');
    });

    it('stands up when receiving input:interact (E)', () => {
      playerController.setSeated(true, new THREE.Vector3(10, 0, 10), 0);
      expect(playerController.isSeated()).toBe(true);

      bus.emit('input:interact', {});
      expect(playerController.isSeated()).toBe(false);
    });

    it('applies sit pose with lowered hips and bent knees in PlayerAnimation', () => {
      // Stand first
      playerAnimation.update(0.1, 'idle', 0);
      const standHipsY = kfirRig.hips.position.y;
      expect(standHipsY).toBeGreaterThan(0.7);

      // Transition into 'sit' pose over several frames
      for (let i = 0; i < 20; i++) {
        playerAnimation.update(0.016, 'sit', 0);
      }

      // Hips are lowered (matching NPCInteraction seated geometry ~0.54)
      expect(kfirRig.hips.position.y).toBeLessThan(0.62);
      expect(kfirRig.hips.position.y).toBeGreaterThan(0.48);

      // Both knees/legs are bent forward ~ -1.22 rad (~70 deg)
      expect(kfirRig.leftLeg.rotation.x).toBeCloseTo(-1.22, 0.15);
      expect(kfirRig.rightLeg.rotation.x).toBeCloseTo(-1.22, 0.15);
    });

    it('applies eat pose with seated leg bend and animated fork motion', () => {
      for (let i = 0; i < 20; i++) {
        playerAnimation.update(0.016, 'eat', 0);
      }

      // Seated hips & leg bend
      expect(kfirRig.hips.position.y).toBeLessThan(0.62);
      expect(kfirRig.leftLeg.rotation.x).toBeCloseTo(-1.22, 0.15);
      expect(kfirRig.rightLeg.rotation.x).toBeCloseTo(-1.22, 0.15);

      // Right arm has raised eating posture (raising fork toward mouth)
      expect(kfirRig.rightArm.rotation.x).toBeLessThan(-0.8);
      // Left arm rests on table
      expect(kfirRig.leftArm.rotation.x).toBeLessThan(-0.7);
    });
  });

  describe('4. CinematicController Lunch & Steak Cutscenes', () => {
    it('executes Wolt Lunch Discovery cutscene across camera shots and finishes cleanly', () => {
      let finished = false;
      const customStaffTable = {
        position: new THREE.Vector3(27.5, 11.4, 21.4), // Floor 3 staff corridor table
        facingYaw: Math.PI / 2,
      };

      cinematic.startLunchDiscoveryCutscene(customStaffTable, () => {
        finished = true;
      });

      expect(cinematic.isCutsceneActive()).toBe(true);
      expect(cinematic.getCutscenePhase()).toBe('arrive');

      // Update through arrive phase (~1.5s)
      cinematic.update(1.6);
      expect(cinematic.getCutscenePhase()).toBe('bag_closeup');

      // Update through bag close-up phase (~1.8s)
      cinematic.update(1.9);
      expect(cinematic.getCutscenePhase()).toBe('reaction');
      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.1');

      // Advance lines using E or skipOrAdvance()
      cinematic.skipOrAdvance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.2');

      cinematic.skipOrAdvance();
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.wolt.3');

      // Advance past last line
      cinematic.skipOrAdvance();
      expect(dialogue.isActive()).toBe(false);

      // Final update step transitions to done
      cinematic.update(0.5);
      expect(cinematic.isCutsceneActive()).toBe(false);
      expect(finished).toBe(true);
    });

    it('creates steak plate mesh with ribeye, garlic butter, and cutlery', () => {
      const plate = createSteakPlateMesh();
      expect(plate.name).toBe('cinematic-steak-plate');
      expect(plate.children.length).toBeGreaterThanOrEqual(4);
    });

    it('executes Steak Completion Dining cutscene, seats Kfir at table, and stands up on finish', () => {
      let steakCutsceneFinished = false;
      const restaurantTable = new THREE.Vector3(34.0, 5.8, -8.2);

      cinematic.startSteakEatingCutscene(restaurantTable, () => {
        steakCutsceneFinished = true;
      });

      expect(cinematic.isCutsceneActive()).toBe(true);
      expect(cinematic.getCutscenePhase()).toBe('celebrate');

      // Update through celebration phase (~1.2s)
      cinematic.update(1.3);
      expect(cinematic.getCutscenePhase()).toBe('sit_and_eat');
      expect(playerController.isSeated()).toBe(true);
      expect(playerController.animState).toBe('eat');
      expect(dialogue.isActive()).toBe(true);
      expect(dialogue.getCurrentLine()?.textKey).toBe('m7.done.1');

      // A steak plate was spawned in the scene
      const plate = scene.getObjectByName('cinematic-steak-plate');
      expect(plate).toBeDefined();

      // Advance dialogue line / finish eating: transitions into stand_up
      cinematic.skipOrAdvance();
      expect(dialogue.isActive()).toBe(false);
      expect(cinematic.getCutscenePhase()).toBe('stand_up');

      // Update past stand up animation (~0.7s) to complete cutscene
      cinematic.update(0.8);
      expect(cinematic.isCutsceneActive()).toBe(false);
      expect(playerController.isSeated()).toBe(false);
      expect(steakCutsceneFinished).toBe(true);

      // Plate mesh was removed from scene
      expect(scene.getObjectByName('cinematic-steak-plate')).toBeUndefined();
    });
  });

  describe('5. Smooth Cinematic Transitions & Fade-to-Black Curtain', () => {
    const idleInput = {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      jumpPressed: false,
      lookDeltaX: 0,
      lookDeltaY: 0,
    };

    it('runs full fade-to-black curtain lifecycle (fading_in -> holding/onBlackout -> fading_out -> idle)', () => {
      const fadeEvents: Array<{ phase: string; opacity: number }> = [];
      bus.on('cinematic:fadeChanged', ({ phase, opacity }) => {
        fadeEvents.push({ phase, opacity });
      });

      let blackoutCalled = false;
      let completeCalled = false;

      cinematic.triggerFadeTransition(
        () => {
          blackoutCalled = true;
        },
        {
          fadeInSec: 0.4,
          holdSec: 0.1,
          fadeOutSec: 0.4,
          onComplete: () => {
            completeCalled = true;
          },
        },
      );

      expect(cinematic.isFadeActive()).toBe(true);
      expect(cinematic.getFadeState().phase).toBe('fading_in');

      // Halfway through fade-in: opacity is between 0 and 1, blackout not fired yet
      cinematic.updateFade(0.2);
      expect(cinematic.getFadeState().phase).toBe('fading_in');
      expect(cinematic.getFadeState().opacity).toBeGreaterThan(0.2);
      expect(cinematic.getFadeState().opacity).toBeLessThan(0.8);
      expect(blackoutCalled).toBe(false);

      // Reach full black -> holding phase + onBlackout callback fires
      cinematic.updateFade(0.25);
      expect(cinematic.getFadeState().phase).toBe('holding');
      expect(cinematic.getFadeState().opacity).toBe(1);
      expect(blackoutCalled).toBe(true);
      expect(completeCalled).toBe(false);

      // Past hold -> enters fading_out
      cinematic.updateFade(0.12);
      expect(cinematic.getFadeState().phase).toBe('fading_out');

      // Mid fade-out -> opacity decreasing smoothly
      cinematic.updateFade(0.2);
      expect(cinematic.getFadeState().phase).toBe('fading_out');
      expect(cinematic.getFadeState().opacity).toBeGreaterThan(0.1);
      expect(cinematic.getFadeState().opacity).toBeLessThan(0.9);

      // Complete fade-out -> idle with opacity 0 and onComplete fired
      cinematic.updateFade(0.25);
      expect(cinematic.getFadeState().phase).toBe('idle');
      expect(cinematic.getFadeState().opacity).toBe(0);
      expect(cinematic.isFadeActive()).toBe(false);
      expect(completeCalled).toBe(true);
      expect(fadeEvents.length).toBeGreaterThanOrEqual(5);
    });

    it('triggers fade-to-black curtains when entering and exiting Wolt lunch and Steak eating cutscenes', () => {
      // Wolt lunch cutscene starts with fade-from-black curtain
      cinematic.startLunchDiscoveryCutscene({
        position: new THREE.Vector3(27.5, 11.4, 21.4),
        facingYaw: 0,
      });
      expect(cinematic.isFadeActive()).toBe(true);
      expect(cinematic.getFadeState().opacity).toBe(1);

      // Fade clears smoothly over ~0.55s
      cinematic.update(0.1);
      cinematic.update(0.5);
      expect(cinematic.getFadeState().opacity).toBe(0);

      cinematic.stopAll();
      // Stopping / finishing cutscene triggers exit fade-from-black curtain
      expect(cinematic.isFadeActive()).toBe(true);
      expect(cinematic.getFadeState().opacity).toBe(1);

      // Clear fade before testing Steak eating cutscene
      cinematic.updateFade(0.1);
      cinematic.updateFade(0.5);
      expect(cinematic.isFadeActive()).toBe(false);

      // Steak cutscene fades to black before cutting to the dining table
      cinematic.startSteakEatingCutscene(new THREE.Vector3(34.0, 5.8, -8.2));
      cinematic.update(0.9);
      expect(cinematic.getFadeState().phase).toBe('fading_in');

      // Entering sit_and_eat reveals seated Kfir from black
      cinematic.update(0.35);
      expect(cinematic.getCutscenePhase()).toBe('sit_and_eat');
      expect(cinematic.getFadeState().opacity).toBe(1);

      cinematic.stopAll();
    });

    it('gradually blends camera from live gameplay pose into NPC dialogue framing without snapping on frame 0', () => {
      const kfirPos = new THREE.Vector3(10.0, 0, 5.0);
      const npcPos = new THREE.Vector3(10.0, 0, 2.0);
      playerController.position.copy(kfirPos);
      playerController.facingYaw = 0;

      // Settle live third-person gameplay camera behind Kfir
      for (let i = 0; i < 60; i++) {
        camera.update(0.016, kfirPos, idleInput);
      }
      const gameplayCamPos = camera.camera.position.clone();

      cinematic.registerSpeaker('YOSSI', npcPos, Math.PI, 1.6);
      const targetNpcFrame = cinematic.calculateDialogueCameraFrame('YOSSI');
      const totalStartDist = gameplayCamPos.distanceTo(targetNpcFrame.position);
      expect(totalStartDist).toBeGreaterThan(1.5);

      // Start dialogue (simulates pressing E)
      dialogue.start('YOSSI', [
        { speaker: 'YOSSI', text: 'Hey Kfir, good shift today?' },
        { speaker: 'KFIR', text: 'Trying to survive the last shift!' },
      ]);

      // Frame 1 (16ms): camera MUST remain close to gameplay pose (no instant snap!)
      cinematic.update(0.016);
      const distFromGameplayFrame1 = camera.camera.position.distanceTo(gameplayCamPos);
      expect(distFromGameplayFrame1).toBeLessThan(totalStartDist * 0.1);

      // Midpoint (~0.36s): camera is smoothly partway toward speaker framing
      for (let i = 0; i < 22; i++) {
        cinematic.update(0.016);
      }
      const distMid = camera.camera.position.distanceTo(targetNpcFrame.position);
      expect(distMid).toBeGreaterThan(totalStartDist * 0.15);
      expect(distMid).toBeLessThan(totalStartDist * 0.85);

      // After blend completes (~0.8s total): camera converges onto NPC framing
      for (let i = 0; i < 35; i++) {
        cinematic.update(0.016);
      }
      expect(camera.camera.position.distanceTo(targetNpcFrame.position)).toBeLessThan(0.15);

      // Switch speaker to KFIR -> should glide smoothly instead of snapping on frame 1
      const beforeSwitchPose = camera.getCurrentPose();
      const targetKfirFrame = cinematic.calculateDialogueCameraFrame('KFIR');
      const switchPosDist = beforeSwitchPose.position.distanceTo(targetKfirFrame.position);
      const switchLookDist = beforeSwitchPose.lookAt.distanceTo(targetKfirFrame.lookAt);
      expect(switchPosDist).toBeGreaterThan(0.2);
      expect(switchLookDist).toBeGreaterThan(2.0);

      dialogue.advance();
      cinematic.update(0.016);
      const afterOneFramePose = camera.getCurrentPose();
      expect(afterOneFramePose.position.distanceTo(beforeSwitchPose.position)).toBeLessThan(
        switchPosDist * 0.1,
      );
      expect(afterOneFramePose.lookAt.distanceTo(beforeSwitchPose.lookAt)).toBeLessThan(
        switchLookDist * 0.1,
      );

      // Converges smoothly onto Kfir after ~0.65s
      for (let i = 0; i < 45; i++) {
        cinematic.update(0.016);
      }
      const settledPose = camera.getCurrentPose();
      expect(settledPose.position.distanceTo(targetKfirFrame.position)).toBeLessThan(0.15);
      expect(settledPose.lookAt.distanceTo(targetKfirFrame.lookAt)).toBeLessThan(0.15);
    });

    it('smoothly blends camera back to third-person gameplay follow pose when dialogue ends', () => {
      const kfirPos = new THREE.Vector3(10.0, 0, 5.0);
      const npcPos = new THREE.Vector3(10.0, 0, 2.0);
      playerController.position.copy(kfirPos);
      playerController.facingYaw = 0;

      // Establish gameplay camera pose
      for (let i = 0; i < 60; i++) {
        camera.update(0.016, kfirPos, idleInput);
      }
      const originalGameplayPos = camera.camera.position.clone();

      cinematic.registerSpeaker('YOSSI', npcPos, Math.PI, 1.6);
      dialogue.start('YOSSI', [{ speaker: 'YOSSI', text: 'See you around!' }]);

      // Converge into dialogue framing
      for (let i = 0; i < 60; i++) {
        cinematic.update(0.016);
      }
      const dialogueCamPos = camera.camera.position.clone();
      const returnDistance = dialogueCamPos.distanceTo(originalGameplayPos);
      expect(returnDistance).toBeGreaterThan(1.5);

      // End dialogue -> triggers smooth return
      dialogue.close();
      expect(camera.isReturning()).toBe(true);

      // First gameplay frame after dialogue ends: stays near dialogue pose (no jump-cut!)
      camera.update(0.016, kfirPos, idleInput);
      expect(camera.camera.position.distanceTo(dialogueCamPos)).toBeLessThan(returnDistance * 0.1);

      // Smoothly glides back to original gameplay follow pose over ~0.65s
      for (let i = 0; i < 45; i++) {
        camera.update(0.016, kfirPos, idleInput);
      }
      expect(camera.isReturning()).toBe(false);
      expect(camera.camera.position.distanceTo(originalGameplayPos)).toBeLessThan(0.15);
    });

    it('hides top gameplay HUD panels via cinematic-bars-active while letterbox bars are shown', () => {
      const uiSrc = fs.readFileSync(path.resolve('src/ui/InteractionUI.ts'), 'utf8');
      const cssSrc = fs.readFileSync(path.resolve('src/styles/main.css'), 'utf8');
      expect(uiSrc).toContain("classList.toggle('cinematic-bars-active', active)");
      expect(uiSrc).toContain("classList.remove('cinematic-bars-active')");
      expect(cssSrc).toContain('#hud-root.cinematic-bars-active #prototype-hud-layer .hud-left-column');
      expect(cssSrc).toContain('#hud-root.cinematic-bars-active #prototype-hud-layer .hud-top-right');
      expect(cssSrc).toContain('#hud-root.cinematic-bars-active #mission-ui-layer');
    });
  });
});
