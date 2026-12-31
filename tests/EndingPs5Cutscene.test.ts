import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { sfx } from '../src/audio/SoundEffects';
import { AssetManager } from '../src/core/AssetManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import { HomeSweetHomeEnding, PS5_PRESS_TIME } from '../src/missions/HomeSweetHomeEnding';
import { DialogueManager } from '../src/npcs/DialogueManager';
import type { EndingUI } from '../src/ui/EndingUI';
import { PhoneManager } from '../src/ui/PhoneManager';
import {
  getHomeEntertainment,
  HOME_ENTERTAINMENT_ANCHORS,
  HomeEntertainment,
  PS5_LED_POWER_DURATION,
  sampleTvGameplayActor,
  TV_BOOT_DURATION,
  TV_CANVAS_HEIGHT,
  TV_CANVAS_WIDTH,
} from '../src/world/HomeEntertainment';
import { WorldManager } from '../src/world/WorldManager';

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

function makeWorld(): WorldManager {
  return new WorldManager(new AssetManager(), new CollisionManager(), []);
}

function rgb(hex: number): { r: number; g: number; b: number } {
  return {
    r: (hex >> 16) & 0xff,
    g: (hex >> 8) & 0xff,
    b: hex & 0xff,
  };
}

function worldPos(obj: THREE.Object3D): THREE.Vector3 {
  obj.updateWorldMatrix(true, false);
  return obj.getWorldPosition(new THREE.Vector3());
}

describe('Shiran home entertainment rig and PS5 ending cutscene', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    i18n.setLanguage('en');
  });

  it('builds the PS5, TV, DualSense and couch beer rig in the living room in the powered-off state', () => {
    const world = makeWorld();
    const entry = getHomeEntertainment(world.root);
    expect(entry).toBeInstanceOf(HomeEntertainment);
    const ent = entry!;

    expect(ent.name).toBe('home-entertainment');
    expect(ent.getObjectByName('home-tv-unit')).toBeTruthy();
    expect(ent.getObjectByName('home-tv')).toBeTruthy();
    expect(ent.getObjectByName('home-tv-screen')).toBeTruthy();
    expect(ent.getObjectByName('home-ps5')).toBeTruthy();
    expect(ent.getObjectByName('home-ps5-core')).toBeTruthy();
    expect(ent.getObjectByName('home-ps5-plate-left')).toBeTruthy();
    expect(ent.getObjectByName('home-ps5-plate-right')).toBeTruthy();
    expect(ent.getObjectByName('home-ps5-led')).toBeTruthy();
    expect(ent.getObjectByName('home-dualsense')).toBeTruthy();
    expect(ent.getObjectByName('home-dualsense-light-left')).toBeTruthy();
    expect(ent.getObjectByName('home-dualsense-light-right')).toBeTruthy();
    expect(ent.getObjectByName('home-couch-beer')).toBeTruthy();

    expect(ent.isPoweredOn()).toBe(false);
    expect(ent.getScreenState()).toBe('off');
    expect(ent.getLedIntensity()).toBe(0);
    expect(ent.getTvGlowIntensity()).toBe(0);
    expect(ent.getPs5GlowIntensity()).toBe(0);
    expect(ent.getControllerLightIntensity()).toBe(0);

    // Rig sits on the TV wall opposite the sofa, props on the coffee table.
    const tvPos = ent.getTvScreenWorldPosition();
    expect(tvPos.x).toBeGreaterThan(51.2);
    expect(tvPos.y).toBeGreaterThan(0.9);
    expect(tvPos.y).toBeLessThan(1.3);
    expect(tvPos.z).toBeGreaterThan(104.8);
    const ps5Pos = ent.getPs5WorldPosition();
    expect(ps5Pos.distanceTo(tvPos)).toBeLessThan(2.2);
    expect(worldPos(ent.beer).distanceTo(HOME_ENTERTAINMENT_ANCHORS.beerTable)).toBeLessThan(1e-6);
    expect(worldPos(ent.controller).distanceTo(HOME_ENTERTAINMENT_ANCHORS.controllerTable)).toBeLessThan(1e-6);
    expect(ent.beer.position.y).toBeGreaterThan(0.5);

    // TV canvas exists only in browser environments; dimensions stay fixed for layout tests.
    expect(TV_CANVAS_WIDTH).toBe(640);
    expect(TV_CANVAS_HEIGHT).toBe(360);
  });

  it('boots the PS5 LED from blue to white, wakes the practical lights, and swaps TV boot to live gameplay', () => {
    const world = makeWorld();
    const ent = getHomeEntertainment(world.root)!;

    ent.powerOn();
    expect(ent.isPoweredOn()).toBe(true);
    expect(ent.getScreenState()).toBe('boot');

    ent.update(0.2);
    expect(ent.getPowerElapsed()).toBeCloseTo(0.2, 5);
    expect(ent.getScreenState()).toBe('boot');
    const early = rgb(ent.getLedColorHex());
    expect(early.b).toBeGreaterThan(early.r + 100);
    expect(early.b).toBeGreaterThan(200);
    expect(ent.getLedIntensity()).toBeGreaterThan(1);
    expect(ent.getTvGlowIntensity()).toBeGreaterThan(0);
    expect(ent.getPs5GlowIntensity()).toBeGreaterThan(0);
    expect(ent.getControllerLightIntensity()).toBeGreaterThan(0);

    // powerOn is idempotent while already powered.
    ent.powerOn();
    expect(ent.getPowerElapsed()).toBeCloseTo(0.2, 5);

    ent.update(PS5_LED_POWER_DURATION - 0.2 + 0.05);
    const late = rgb(ent.getLedColorHex());
    expect(late.r).toBeGreaterThan(220);
    expect(late.g).toBeGreaterThan(240);
    expect(late.b).toBeGreaterThan(250);
    expect(ent.getPs5GlowIntensity()).toBeGreaterThan(ent.getLedIntensity() - 1);
    expect(ent.getPowerElapsed()).toBeCloseTo(PS5_LED_POWER_DURATION + 0.05, 5);

    // Still inside the 1.35s boot window, then gameplay takes over.
    ent.update(TV_BOOT_DURATION - PS5_LED_POWER_DURATION - 0.2);
    expect(ent.getScreenState()).toBe('boot');
    ent.update(0.3);
    expect(ent.getScreenState()).toBe('game');
    expect(ent.getLedColorHex()).toBe(0xeaf6ff);

    // Controller light pulses while the console is awake.
    ent.update(0.4);
    expect(ent.getControllerLightIntensity()).toBeGreaterThan(1);

    ent.reset();
    expect(ent.isPoweredOn()).toBe(false);
    expect(ent.getScreenState()).toBe('off');
    expect(ent.getPowerElapsed()).toBe(0);
    expect(ent.getLedIntensity()).toBe(0);
    expect(ent.getTvGlowIntensity()).toBe(0);
    expect(ent.getPs5GlowIntensity()).toBe(0);
    expect(ent.getControllerLightIntensity()).toBe(0);
    expect(ent.getLedColorHex()).toBe(0x2f7dff);
    expect(worldPos(ent.beer).distanceTo(HOME_ENTERTAINMENT_ANCHORS.beerTable)).toBeLessThan(1e-6);
    expect(worldPos(ent.controller).distanceTo(HOME_ENTERTAINMENT_ANCHORS.controllerTable)).toBeLessThan(1e-6);
  });

  it('animates the mini-Kfir walk cycle deterministically inside the TV canvas bounds', () => {
    const samples = [0, 1.5, 3, 6, 9, 12].map((t) => sampleTvGameplayActor(t));
    for (const s of samples) {
      expect(s.x).toBeGreaterThanOrEqual(170);
      expect(s.x).toBeLessThanOrEqual(470);
      expect(s.y).toBeGreaterThan(215);
      expect(s.y).toBeLessThanOrEqual(285);
      expect(Math.abs(s.stride)).toBeLessThanOrEqual(1);
      expect([1, -1]).toContain(s.facing);
    }
    const a = sampleTvGameplayActor(1.5);
    const b = sampleTvGameplayActor(1.5);
    expect(a).toEqual(b);
    expect(new Set(samples.map((s) => s.facing)).size).toBe(2);
    expect(samples.some((s, i) => i > 0 && Math.abs(s.x - samples[i - 1].x) > 8)).toBe(true);
  });

  it('plays the full couch → beer → PS5 → TV gameplay → pullback → THE END sequence', () => {
    const world = makeWorld();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const kfirRig = createKfirModel(world.palette);
    const ent = getHomeEntertainment(world.root)!;
    const fadeToBlack = vi.fn();
    const fadeFromBlack = vi.fn();
    const startupSpy = vi.spyOn(sfx, 'playPs5Startup').mockImplementation(() => {});
    const clickSpy = vi.spyOn(sfx, 'playControllerClick').mockImplementation(() => {});

    let finished = 0;
    const ending = new HomeSweetHomeEnding({
      worldRoot: world.root,
      kfirRig,
      dialogue,
      phone,
      endingUI: stubEndingUI(),
      onFinished: () => {
        finished += 1;
      },
      fadeToBlack,
      fadeFromBlack,
    });

    const step = (seconds: number) => {
      const frames = Math.round(seconds * 30);
      for (let i = 0; i < frames; i++) ending.update(1 / 30);
    };
    const advanceTo = (phase: string, maxSeconds = 20) => {
      const maxFrames = Math.round(maxSeconds * 30);
      for (let i = 0; i < maxFrames && ending.getPhase() !== phase; i++) {
        if (dialogue.isActive()) dialogue.advance();
        ending.update(1 / 30);
      }
      expect(ending.getPhase()).toBe(phase);
    };

    ending.start();
    expect(ending.getPhase()).toBe('arrive');
    expect(fadeFromBlack).toHaveBeenCalledWith(0.7);

    advanceTo('dialogue');
    advanceTo('keys');
    advanceTo('kitchen');
    advanceTo('couchWalk');
    // While walking to the couch the props stay on the table.
    step(0.4);
    expect(worldPos(ent.beer).distanceTo(HOME_ENTERTAINMENT_ANCHORS.beerTable)).toBeLessThan(0.05);
    expect(worldPos(ent.controller).distanceTo(HOME_ENTERTAINMENT_ANCHORS.controllerTable)).toBeLessThan(0.05);

    advanceTo('sit');
    step(0.12);
    expect(kfirRig.root.position.x).toBeCloseTo(47.85, 2);
    expect(kfirRig.root.position.z).toBeCloseTo(105.72, 2);
    expect(kfirRig.hips.position.y).toBeLessThan(0.55);
    expect(kfirRig.leftLeg.rotation.x).toBeLessThan(-1);
    expect(kfirRig.rightLeg.rotation.x).toBeLessThan(-1);
    const shiran = world.root.getObjectByName('npc-shiran')!;
    expect(shiran.position.x).toBeCloseTo(47.85, 2);
    expect(shiran.position.z).toBeCloseTo(104.78, 2);
    const shiranHips = world.root.getObjectByName('npc-shiran-hips')!;
    expect(shiranHips.position.y).toBeLessThan(0.55);

    // Mid-sit: Kfir raises the beer from the coffee table toward his mouth.
    step(0.55);
    step(0.5);
    const heldBeer = worldPos(ent.beer);
    expect(heldBeer.distanceTo(HOME_ENTERTAINMENT_ANCHORS.beerTable)).toBeGreaterThan(0.45);
    expect(heldBeer.y).toBeGreaterThan(0.65);
    expect(heldBeer.x).toBeLessThan(48.9);
    // The bottle is tilted while drinking.
    expect(ent.beer.rotation.z).toBeGreaterThan(0.3);

    // Before the PS5 beat the beer is back on the table and the controller was untouched.
    step(0.85);
    expect(worldPos(ent.beer).distanceTo(HOME_ENTERTAINMENT_ANCHORS.beerTable)).toBeLessThan(0.05);
    expect(ent.beer.rotation.z).toBeCloseTo(0, 4);
    expect(worldPos(ent.controller).distanceTo(HOME_ENTERTAINMENT_ANCHORS.controllerTable)).toBeLessThan(0.05);

    // Spawn a smooth PS5 insert shot and verify the press event.
    advanceTo('ps5');
    const camBeforePs5 = ending.getCameraPose();
    step(PS5_PRESS_TIME - 0.08);
    expect(ent.isPoweredOn()).toBe(false);
    expect(startupSpy).not.toHaveBeenCalled();
    expect(clickSpy).not.toHaveBeenCalled();

    step(0.12);
    expect(ent.isPoweredOn()).toBe(true);
    expect(ent.getScreenState()).toBe('boot');
    expect(clickSpy).toHaveBeenCalledTimes(1);
    expect(startupSpy).toHaveBeenCalledTimes(1);

    // Controller is picked up from the table into Kfir's hands.
    step(0.35);
    const heldController = worldPos(ent.controller);
    expect(heldController.distanceTo(HOME_ENTERTAINMENT_ANCHORS.controllerTable)).toBeGreaterThan(0.7);
    expect(heldController.distanceTo(new THREE.Vector3(47.85, 0.78, 105.72))).toBeLessThan(0.55);

    // PS5 LED power-on sweep finishes blue → white while the boot card shows.
    const blueFrame = rgb(ent.getLedColorHex());
    expect(blueFrame.b).toBeGreaterThan(blueFrame.r);
    expect(ent.getTvGlowIntensity()).toBeGreaterThan(0);
    step(0.75);
    const whiteFrame = rgb(ent.getLedColorHex());
    expect(whiteFrame.r).toBeGreaterThan(200);
    expect(whiteFrame.b).toBeGreaterThan(240);

    const camDuringPs5 = ending.getCameraPose();
    expect(camDuringPs5.position.distanceTo(camBeforePs5.position)).toBeGreaterThan(0.6);
    expect(ent.isPoweredOn()).toBe(true);

    // Entering tvPlay: the TV is already showing live gameplay, the controller is held,
    // and the wide shot frames both couch characters plus the TV screen.
    advanceTo('tvPlay');
    expect(ent.getScreenState()).toBe('game');
    expect(fadeToBlack).not.toHaveBeenCalled();
    step(1.9);
    expect(ending.getPhase()).toBe('tvPlay');
    expect(ent.getScreenState()).toBe('game');
    expect(ent.getTvGlowIntensity()).toBeGreaterThan(2);
    expect(ent.getPs5GlowIntensity()).toBeGreaterThan(2);
    expect(ent.getControllerLightIntensity()).toBeGreaterThan(0.8);
    const heldInPlay = worldPos(ent.controller);
    expect(heldInPlay.distanceTo(HOME_ENTERTAINMENT_ANCHORS.controllerTable)).toBeGreaterThan(0.7);

    const pose = ending.getCameraPose();
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.2, 290);
    camera.position.copy(pose.position);
    camera.lookAt(pose.lookAt);
    camera.updateMatrixWorld(true);
    camera.updateProjectionMatrix();
    const inView = (p: THREE.Vector3) => {
      const ndc = p.clone().project(camera);
      return ndc.z < 1 && Math.abs(ndc.x) < 0.95 && Math.abs(ndc.y) < 0.95;
    };
    expect(inView(ent.getTvScreenWorldPosition())).toBe(true);
    const kfirChest = kfirRig.root.position.clone().add(new THREE.Vector3(0, 0.8, 0));
    const shiranChest = shiran.position.clone().add(new THREE.Vector3(0, 0.8, 0));
    expect(inView(kfirChest)).toBe(true);
    expect(inView(shiranChest)).toBe(true);
    // Camera has orbited/panned from the PS5 insert toward the couch+TV wide framing.
    expect(pose.position.distanceTo(camDuringPs5.position)).toBeGreaterThan(0.5);
    expect(pose.lookAt.distanceTo(camDuringPs5.lookAt)).toBeGreaterThan(1.5);

    // Fade to black is requested once in the last beat of tvPlay, then fades back in for the exterior.
    step(1.4);
    expect(fadeToBlack).toHaveBeenCalledTimes(1);
    expect(fadeToBlack).toHaveBeenCalledWith(0.34);
    advanceTo('pullback');
    expect(fadeFromBlack).toHaveBeenCalledTimes(2);
    expect(fadeFromBlack).toHaveBeenLastCalledWith(0.6);

    advanceTo('complete');
    advanceTo('call');
    // Scripted phone-call head turn survives the held-pose refresh.
    kfirRig.headGroup.rotation.y = 0.55;
    ending.applyHeldPoses();
    expect(kfirRig.hips.position.y).toBeCloseTo(0.51, 4);
    expect(kfirRig.headGroup.rotation.y).toBeCloseTo(0.55, 4);
    expect(shiranHips.position.y).toBeLessThan(0.55);

    advanceTo('hangup');
    advanceTo('end');
    expect(ending.isHoldingTheEnd()).toBe(true);
    step(3.5);
    expect(finished).toBe(1);

    ending.dismiss();
    expect(ending.isActive()).toBe(false);
    expect(ending.getPhase()).toBe('done');
    expect(ent.isPoweredOn()).toBe(false);
    expect(ent.getScreenState()).toBe('off');
    expect(kfirRig.hips.position.y).toBeCloseTo(0.78, 4);
    expect(kfirRig.leftLeg.rotation.x).toBe(0);
    expect(kfirRig.rightLeg.rotation.x).toBe(0);
    expect(kfirRig.leftArm.rotation.x).toBe(0);
    expect(kfirRig.rightArm.rotation.x).toBe(0);
    expect(kfirRig.headGroup.rotation.y).toBe(0);
    expect(shiranHips.position.y).toBeCloseTo(0.78, 4);
  });

  it('cancels the pending fade-to-black when skipping to THE END during the TV gameplay beat', () => {
    const world = makeWorld();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const kfirRig = createKfirModel(world.palette);
    const fadeToBlack = vi.fn();
    const fadeFromBlack = vi.fn();
    vi.spyOn(sfx, 'playPs5Startup').mockImplementation(() => {});
    vi.spyOn(sfx, 'playControllerClick').mockImplementation(() => {});

    const ending = new HomeSweetHomeEnding({
      worldRoot: world.root,
      kfirRig,
      dialogue,
      phone,
      endingUI: stubEndingUI(),
      onFinished: () => {},
      fadeToBlack,
      fadeFromBlack,
    });

    ending.start();
    for (let i = 0; i < 2000 && ending.getPhase() !== 'tvPlay'; i++) {
      if (dialogue.isActive()) dialogue.advance();
      ending.update(1 / 30);
    }
    expect(ending.getPhase()).toBe('tvPlay');
    expect(fadeToBlack).not.toHaveBeenCalled();
    for (let i = 0; i < 120 && fadeToBlack.mock.calls.length === 0; i++) {
      ending.update(1 / 30);
    }
    expect(fadeToBlack).toHaveBeenCalledTimes(1);

    ending.skipToEnd();
    expect(ending.getPhase()).toBe('end');
    expect(fadeFromBlack).toHaveBeenLastCalledWith(0.4);
    expect(ending.isHoldingTheEnd()).toBe(true);
  });
});
