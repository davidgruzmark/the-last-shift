import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { createPalette } from '../src/assets/materials/Palette';
import {
  CCTV_BASE_FOV,
  CCTV_ONLY_LAYER,
  SurveillanceCameraSystem,
  cctvZoomToFov,
} from '../src/camera/SurveillanceCameraSystem';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import {
  CCTV_ZOOM_STEPS,
  ComputerInteraction,
} from '../src/interaction/ComputerInteraction';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  LIOR_REPLAY_BOTTLE_U,
  LIOR_REPLAY_PLAY_SEC,
  LIOR_REPLAY_REWIND_BACK_SEC,
  LIOR_REPLAY_REWIND_SEC,
  LiorCctvReplay,
} from '../src/missions/LiorCctvReplay';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { ParkingLotIntroSystem } from '../src/missions/ParkingLotIntroSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { formatCctvTimestamp } from '../src/ui/InteractionUI';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';

/** 14:45:00 — Lior's Loss slot on the 06:00-17:00 shift clock. */
const LIVE_TS = (14 * 60 + 45) * 60;

function makeReplay() {
  const palette = createPalette(new AssetManager());
  return new LiorCctvReplay(palette);
}

/** Step the replay in small increments (update clamps dt). */
function advance(replay: LiorCctvReplay, seconds: number): boolean {
  let finished = false;
  let remaining = seconds;
  while (remaining > 0) {
    const step = Math.min(0.05, remaining);
    if (replay.update(step)) finished = true;
    remaining -= step;
  }
  return finished;
}

function makeMissionAtCctvCheck() {
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const phone = new PhoneManager(bus, false);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
  mm.startCampaign(4); // mission-00 Lior's Loss
  dialogue.close(); // opening scene
  mm.notifyNpcTalked('friend-lior');
  dialogue.close();
  expect(mm.getActiveObjective()?.id).toBe('m0-check-cctv');
  return { bus, dialogue, mm };
}

describe('Part E — CCTV zoom controls', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('steps through zoom levels, clamps at both ends, and reports reason=zoom', () => {
    const bus = new EventBus<GameEvents>();
    const events: Array<{ open: boolean; activeCam: number; zoom: number; reason: string }> = [];
    bus.on('computer:changed', (e) => events.push({ ...e }));
    const computer = new ComputerInteraction(new THREE.Vector3(0, 0, 0), bus);

    expect(computer.getZoom()).toBe(1);
    expect(computer.canZoomOut()).toBe(false);
    computer.onInteract();
    expect(events.at(-1)).toMatchObject({ open: true, zoom: 1, reason: 'open' });

    const seen: number[] = [];
    for (let i = 0; i < CCTV_ZOOM_STEPS.length + 2; i++) {
      seen.push(computer.zoomIn());
    }
    expect(seen).toEqual([1.5, 2, 3, 4, 4, 4, 4]);
    expect(computer.canZoomIn()).toBe(false);
    expect(events.at(-1)).toMatchObject({ zoom: 4, reason: 'zoom' });

    expect(computer.zoomOut()).toBe(3);
    expect(computer.setZoom(1.4)).toBe(1.5);
    expect(computer.setZoom(99)).toBe(4);
    computer.resetZoom();
    expect(computer.getZoom()).toBe(1);

    // Zooming never masquerades as opening/selecting a camera, so it can
    // never complete a camera-inspection objective by itself.
    computer.zoomIn();
    expect(events.at(-1)?.reason).toBe('zoom');
    computer.selectCamera(1);
    expect(events.at(-1)).toMatchObject({ activeCam: 1, reason: 'camera' });
    expect(computer.getZoom()).toBe(1.5); // zoom survives camera switches

    computer.close();
    expect(events.at(-1)).toMatchObject({ open: false, zoom: 1, reason: 'close' });
    computer.onInteract();
    expect(computer.getZoom()).toBe(1); // fresh session starts unzoomed
  });

  it('maps zoom to a narrower FOV and keeps CCTV-only actors off the main camera', () => {
    expect(cctvZoomToFov(1)).toBeCloseTo(CCTV_BASE_FOV, 5);
    expect(cctvZoomToFov(2)).toBeLessThan(cctvZoomToFov(1.5));
    expect(cctvZoomToFov(4)).toBeGreaterThan(15);
    expect(cctvZoomToFov(4)).toBeLessThan(20);
    expect(cctvZoomToFov(0.2)).toBeCloseTo(CCTV_BASE_FOV, 5); // clamped

    const surveillance = new SurveillanceCameraSystem();
    const ghost = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    ghost.layers.set(CCTV_ONLY_LAYER);
    for (const cam of surveillance.getCameras()) {
      expect(cam.layers.test(ghost.layers)).toBe(true); // visible on feeds
      expect(cam.layers.isEnabled(0)).toBe(true); // and the real world too
    }
    const mainCamera = new THREE.PerspectiveCamera();
    expect(mainCamera.layers.test(ghost.layers)).toBe(false); // never in-world
    surveillance.dispose();
  });

  it('has bilingual zoom/replay hints', () => {
    for (const lang of ['en', 'he'] as const) {
      i18n.setLanguage(lang);
      expect(i18n.t('cam.zoomHint')).toContain('[+]');
      expect(i18n.t('cam.replay.skip')).toContain('[E]');
      for (const key of [
        'cam.zoomIn',
        'cam.zoomOut',
        'cam.liveFeed',
        'cam.replayTag',
        'cam.replay.caption.rewind',
        'cam.replay.caption.approach',
        'cam.replay.caption.breakin',
        'cam.replay.caption.bottle',
        'cam.replay.caption.holdup',
        'cam.replay.caption.stillThere',
      ]) {
        expect(i18n.t(key), `${lang} ${key}`).not.toBe(key);
        expect(i18n.t(key).length).toBeGreaterThan(2);
      }
    }
  });

  it('formats the feed timestamp on the shift clock, clamped to the shift', () => {
    expect(formatCctvTimestamp(LIVE_TS)).toBe('14:45:00');
    expect(formatCctvTimestamp(LIVE_TS - LIOR_REPLAY_REWIND_BACK_SEC)).toBe('14:42:30');
    expect(formatCctvTimestamp(0)).toBe('06:00:00');
    expect(formatCctvTimestamp(23 * 3600)).toBe('17:00:00');
  });
});

describe('Part E — Lior CCTV rewind/replay sequence', () => {
  it('rewinds, replays the break-in with the bottle held up zoomed, then finishes', () => {
    const replay = makeReplay();
    expect(replay.getPhase()).toBe('idle');
    expect(replay.group.visible).toBe(false);
    expect(replay.isBottleHeldVisible()).toBe(false);

    expect(replay.start(LIVE_TS)).toBe(true);
    expect(replay.start(LIVE_TS)).toBe(false); // already running
    expect(replay.getPhase()).toBe('rewinding');
    expect(replay.group.visible).toBe(true);
    expect(replay.getCaptionKey()).toBe('cam.replay.caption.rewind');
    expect(replay.getTimestampSec()).toBeCloseTo(LIVE_TS, 0);
    expect(replay.getZoom()).toBeCloseTo(1, 5);

    // Halfway through the rewind the timestamp has run backwards.
    advance(replay, LIOR_REPLAY_REWIND_SEC / 2);
    expect(replay.getPhase()).toBe('rewinding');
    expect(replay.getTimestampSec()).toBeLessThan(LIVE_TS - 40);
    expect(replay.getZoom()).toBeGreaterThan(1.4);

    advance(replay, LIOR_REPLAY_REWIND_SEC / 2 + 0.05);
    expect(replay.getPhase()).toBe('playing');
    expect(replay.getTimestampSec()).toBeCloseTo(LIVE_TS - LIOR_REPLAY_REWIND_BACK_SEC, 0);
    expect(replay.getCaptionKey()).toBe('cam.replay.caption.approach');
    expect(replay.isBottleHeldVisible()).toBe(false);

    // Break-in beat: glass event fires, bottle not yet grabbed.
    advance(replay, LIOR_REPLAY_PLAY_SEC * 0.35);
    expect(replay.getCaptionKey()).toBe('cam.replay.caption.breakin');
    expect(replay.isBottleHeldVisible()).toBe(false);
    expect(replay.consumeBeatEvents()).toContain('glass');

    // Grab + hold-up: bottle visible in hand, raised high, feed zoomed in
    // and focused on alpha by the car.
    advance(replay, LIOR_REPLAY_PLAY_SEC * 0.4);
    expect(replay.getPlayhead()).toBeGreaterThan(LIOR_REPLAY_BOTTLE_U);
    expect(replay.isBottleHeldVisible()).toBe(true);
    expect(replay.getCaptionKey()).toBe('cam.replay.caption.holdup');
    expect(replay.getZoom()).toBeGreaterThanOrEqual(4);
    const bottlePos = replay.getBottleWorldPosition();
    expect(bottlePos.y).toBeGreaterThan(1.55); // held up, not at his side
    expect(Math.hypot(bottlePos.x - 26.55, bottlePos.z - 42.35)).toBeLessThan(1.1);
    const focus = replay.getFocus();
    expect(Math.hypot(focus.x - 26.55, focus.z - 42.35)).toBeLessThan(1.2);
    expect(replay.consumeBeatEvents()).toEqual(expect.arrayContaining(['bottle', 'holdup']));

    // Runs to completion exactly once and hides the ghosts.
    expect(advance(replay, LIOR_REPLAY_PLAY_SEC)).toBe(true);
    expect(replay.getPhase()).toBe('finished');
    expect(replay.group.visible).toBe(false);
    expect(replay.isBottleHeldVisible()).toBe(false);
    expect(replay.getProgress()).toBe(1);
    expect(replay.update(0.05)).toBe(false);
  });

  it('is skippable during rewind and playback, and cancellable without softlock', () => {
    const replay = makeReplay();

    replay.start(LIVE_TS);
    advance(replay, 0.4);
    expect(replay.skip()).toBe(true);
    expect(replay.getPhase()).toBe('finished');
    expect(replay.group.visible).toBe(false);
    expect(replay.skip()).toBe(false);

    // Restart after skip, skip again mid-playback.
    expect(replay.start(LIVE_TS)).toBe(true);
    advance(replay, LIOR_REPLAY_REWIND_SEC + 2);
    expect(replay.getPhase()).toBe('playing');
    expect(replay.skip()).toBe(true);

    // Cancel (terminal closed) returns to idle and can start over cleanly.
    expect(replay.start(LIVE_TS)).toBe(true);
    advance(replay, LIOR_REPLAY_REWIND_SEC + 3);
    replay.cancel();
    expect(replay.getPhase()).toBe('idle');
    expect(replay.group.visible).toBe(false);
    expect(replay.getProgress()).toBe(0);
    expect(replay.start(LIVE_TS)).toBe(true);
    expect(advance(replay, LIOR_REPLAY_REWIND_SEC + LIOR_REPLAY_PLAY_SEC + 0.2)).toBe(true);
  });

  it('confines every ghost mesh to the CCTV-only layer with no shadows', () => {
    const replay = makeReplay();
    replay.start(LIVE_TS);
    advance(replay, LIOR_REPLAY_REWIND_SEC + LIOR_REPLAY_PLAY_SEC * 0.7);
    let meshCount = 0;
    replay.group.traverse((obj) => {
      expect(obj.layers.mask).toBe(1 << CCTV_ONLY_LAYER);
      if (obj instanceof THREE.Mesh) {
        meshCount += 1;
        expect(obj.castShadow).toBe(false);
        expect(obj.receiveShadow).toBe(false);
      }
    });
    expect(meshCount).toBeGreaterThan(30); // 3 thieves + bottle + shards
    expect(replay.bottleGroup.name).toBe('M0ReplayJimmyChoo');
    expect(replay.getGhostRoots()).toHaveLength(3);
  });
});

describe('Part E — replay vs real thieves + objective completion', () => {
  it('hides the real thieves while the replay owns the feed, reveals them after', () => {
    const palette = createPalette(new AssetManager());
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const state = { objectiveId: 'm0-check-cctv' as string | null };
    const missions = {
      getActiveMission: () => ({ id: 'mission-00' }),
      getActiveObjective: () => (state.objectiveId ? { id: state.objectiveId } : null),
      getStatus: () => 'active',
      notifyInteract: () => {},
      refreshObjectiveHud: () => {},
      hasCheckedControlRoomCctv: () => false,
      setConfrontedOutOfOrder: () => {},
    } as unknown as MissionManager;
    const intro = new ParkingLotIntroSystem({
      missions,
      dialogue,
      palette,
      interactions,
      collision,
    });
    const playerPos = new THREE.Vector3(0, 0, 2.5);

    // Terminal open on the live feed: stage-3 preview shows the thieves.
    intro.setCctvPreviewActive(true);
    intro.update(0.016, playerPos);
    expect(intro.getSuspects().every((s) => s.meshGroup.visible)).toBe(true);

    // Replay running: real thieves hide so only the ghosts are on the feed.
    intro.setCctvReplayActive(true);
    intro.update(0.016, playerPos);
    expect(intro.areThievesRevealed()).toBe(false);
    expect(intro.getSuspects().every((s) => !s.meshGroup.visible)).toBe(true);
    expect(intro.isLiorCarVisible()).toBe(true);

    // Replay done + objective advanced: thieves revealed in the lot.
    intro.setCctvReplayActive(false);
    intro.setCctvPreviewActive(false);
    state.objectiveId = 'm0-head-outside';
    intro.update(0.016, playerPos);
    expect(intro.getSuspects().every((s) => s.meshGroup.visible)).toBe(true);
  });

  it('completes m0-check-cctv only after the replay finishes or is skipped', () => {
    // Natural finish.
    const a = makeMissionAtCctvCheck();
    const replayA = makeReplay();
    replayA.start(LIVE_TS);
    // Viewing the wrong camera / zooming never advances the objective.
    a.mm.notifyCameraInspected(0);
    expect(a.mm.getActiveObjective()?.id).toBe('m0-check-cctv');
    expect(advance(replayA, LIOR_REPLAY_REWIND_SEC + LIOR_REPLAY_PLAY_SEC + 0.2)).toBe(true);
    a.mm.notifyCameraInspected(1); // GameEngine calls this on finish
    a.dialogue.close();
    expect(a.mm.hasCheckedControlRoomCctv('mission-00')).toBe(true);
    expect(a.mm.getActiveObjective()?.id).toBe('m0-head-outside');

    // Skip counts as checking the cameras.
    const b = makeMissionAtCctvCheck();
    const replayB = makeReplay();
    replayB.start(LIVE_TS);
    advance(replayB, 0.3);
    expect(replayB.skip()).toBe(true);
    b.mm.notifyCameraInspected(1);
    b.dialogue.close();
    expect(b.mm.getActiveObjective()?.id).toBe('m0-head-outside');

    // Cancel leaves the objective untouched; replaying then finishing works.
    const c = makeMissionAtCctvCheck();
    const replayC = makeReplay();
    replayC.start(LIVE_TS);
    advance(replayC, LIOR_REPLAY_REWIND_SEC + 2);
    replayC.cancel();
    expect(c.mm.getActiveObjective()?.id).toBe('m0-check-cctv');
    expect(replayC.start(LIVE_TS)).toBe(true);
    expect(replayC.skip()).toBe(true);
    c.mm.notifyCameraInspected(1);
    c.dialogue.close();
    expect(c.mm.getActiveObjective()?.id).toBe('m0-head-outside');
  });

  it('wires GameEngine to defer the objective until finish/skip (not on zoom)', () => {
    const engine = fs.readFileSync(path.resolve('src/game/GameEngine.ts'), 'utf8');
    // Zoom changes never notify a camera inspection.
    expect(engine).toContain("reason !== 'zoom'");
    // CAM 02 during the Lior check starts the replay instead of completing.
    expect(engine).toContain('handleCctvCameraViewed');
    expect(engine).toContain('this.liorCctvReplay.start(this.getShiftClockSeconds())');
    // Finish/skip completes; close/switch cancels without completing.
    expect(engine).toContain('finishLiorCctvReplay');
    expect(engine).toContain('cancelLiorCctvReplay');
    expect(engine).toContain('setCctvReplayActive(true)');
    expect(engine).toContain('setCctvReplayActive(false)');
    // Feed gets zoom/focus + shift-clock timestamp, never real time.
    expect(engine).toContain('updateSurveillanceClock(feedTimestampSec)');
    const ui = fs.readFileSync(path.resolve('src/ui/InteractionUI.ts'), 'utf8');
    expect(ui).not.toContain('new Date()');
    expect(ui).toContain('cam.zoomHint');
    expect(ui).toContain('btn-cctv-replay-skip');
  });
});
