import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import {
  FOOTBALL_AI_BALANCE,
  FOOTBALL_MATCH_DURATION,
  FOOTBALL_PITCH_BOUNDS,
  FOOTBALL_WIN_GOALS,
  FootballMiniGame,
} from '../src/minigames/FootballMiniGame';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { MissionUI } from '../src/ui/MissionUI';
import { PhoneManager } from '../src/ui/PhoneManager';

function setupFootballTest() {
  const assets = new AssetManager();
  const palette = createPalette(assets);
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const phone = new PhoneManager(bus, false);
  const collectibles = new CollectibleManager(bus);
  const interactions = new InteractionManager(bus);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);

  const football = new FootballMiniGame(palette, interactions, mm, bus, undefined, {
    collectibles,
    phone,
  });
  return { bus, dialogue, phone, collectibles, interactions, mm, football };
}

describe('Improvised Employee Football Minigame (Optional, Relocated, Goal Resets, E Controls)', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('plays voluntarily at relocated employee yard without blocking M01-M05 campaign, resets both players after every goal, and unlocks Personal Football on win', () => {
    const { collectibles, phone, mm, football } = setupFootballTest();
    mm.startCampaign(0); // Opening Mission 1 active (optional football must still be playable immediately!)
    expect(FOOTBALL_PITCH_BOUNDS.centerX).toBe(66);
    expect(FOOTBALL_PITCH_BOUNDS.centerZ).toBe(46);

    const resetCalls: number[] = [];
    const kfirSimPos = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.centerX,
      0,
      FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 1.8,
    );
    football.setOnKickoff(() => {
      resetCalls.push(1);
      kfirSimPos.set(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 1.8);
    });

    // Optional warehouse pickup works without affecting campaign
    football.update(0.016, WORLD_ANCHORS.warehouse.ballPickup.position.clone(), new THREE.Vector3());
    expect(football.group.getObjectByName('FootballProp_m6-warehouse-ball')!.visible).toBe(true);
    expect((football as unknown as { pass?: unknown }).pass).toBeUndefined();

    // Start 1v1 match voluntarily regardless of mission progress
    football.startMatch();
    expect(football.isMatchActive()).toBe(true);
    expect(football.getSnapshot().kfirScore).toBe(0);
    expect(football.getSnapshot().opponentScore).toBe(0);
    expect(resetCalls.length).toBe(1);

    // 1. Score as Yossi first -> verifies post-goal reset fires even when opponent scores
    kfirSimPos.set(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 1.0); // Kfir deep in opponent half
    football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 0.8);
    football.ballVelocity.set(0, 0, 12.0);
    for (let t = 0; t < 20; t++) {
      football.update(0.04, kfirSimPos, new THREE.Vector3());
      if (football.getSnapshot().opponentScore === 1) break;
    }
    expect(football.getSnapshot().opponentScore).toBe(1);
    expect(football.isGoalPause()).toBe(true);
    // Both players & ball reset to own sides immediately upon goal!
    expect(kfirSimPos.z).toBeCloseTo(FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 1.8, 2);
    expect(football.opponentPosition.z).toBeCloseTo(FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 1.6, 2);
    expect(football.ballPosition.x).toBeCloseTo(FOOTBALL_PITCH_BOUNDS.centerX, 2);
    expect(football.ballPosition.z).toBeCloseTo(FOOTBALL_PITCH_BOUNDS.centerZ, 2);
    expect(football.ballVelocity.length()).toBe(0);

    // Clear goal pause -> resumes active cleanly
    for (let t = 0; t < 35; t++) {
      football.update(0.05, kfirSimPos, new THREE.Vector3());
    }
    expect(football.getSnapshot().phase).toBe('active');

    // 2. Score 3 goals as Kfir -> resets after goals 1 & 2, wins match on goal 3 & grants reward
    for (let goal = 1; goal <= FOOTBALL_WIN_GOALS; goal++) {
      if (football.getSnapshot().phase === 'goal_pause') {
        for (let t = 0; t < 35; t++) {
          football.update(0.05, kfirSimPos, new THREE.Vector3());
        }
      }
      // Put Kfir right near opponent goal, then score -> reset must pull Kfir back to own goal side!
      football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.minZ + 2.2);
      football.opponentPosition.set(FOOTBALL_PITCH_BOUNDS.minX + 1.0, 0, FOOTBALL_PITCH_BOUNDS.centerZ);
      kfirSimPos.set(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.minZ + 3.2);
      expect(football.kick(kfirSimPos, new THREE.Vector3(0, 0, -1))).toBe(true);

      for (let t = 0; t < 30; t++) {
        football.update(0.04, kfirSimPos, new THREE.Vector3());
        if (football.getSnapshot().kfirScore === goal) break;
      }
      expect(football.getSnapshot().kfirScore).toBe(goal);
      expect(kfirSimPos.z).toBeCloseTo(FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 1.8, 2);
      expect(football.opponentPosition.z).toBeCloseTo(FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 1.6, 2);
    }

    // Match won -> ended screen shown (replayable with E), Personal Football & Friends burst granted, Mission 1 still unblocked!
    expect(football.getSnapshot().winner).toBe('kfir');
    expect(football.isMatchEnded()).toBe(true);
    expect(mm.getActiveMission()?.id).toBe('mission-11');
    expect(mm.getSnapshot().campaignOrdinal).toBe(1);
    expect(collectibles.hasCollected('personal-football')).toBe(true);
    expect(phone.hasGroupEventSent('m6-complete')).toBe(true);

    // Leaving match returns smoothly to casual free-play without blocking campaign
    football.leaveMatch();
    expect(football.getSnapshot().mode).toBe('freeplay');
    expect(football.canFreeplayKick(new THREE.Vector3(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.centerZ + 1.0))).toBe(true);
  });

  it('supports ball dribbling, sideline wall rebound, leaveMatch, and E rematch recovery on win/draw/loss', () => {
    const { mm, football } = setupFootballTest();
    mm.startCampaign(0);
    football.startMatch();

    // Touchball dribble pushes ball forward cleanly
    const startZ = football.ballPosition.z;
    football.update(
      0.1,
      new THREE.Vector3(football.ballPosition.x, 0, football.ballPosition.z + 0.4),
      new THREE.Vector3(0, 0, -4.5),
    );
    expect(football.ballVelocity.z).toBeLessThan(-2);
    expect(football.ballPosition.z).toBeLessThan(startZ);

    // Kick sideways toward East wall -> rebounds safely inside pitch boundaries
    football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.maxX - 0.5, 0.24, FOOTBALL_PITCH_BOUNDS.centerZ);
    football.kick(
      new THREE.Vector3(FOOTBALL_PITCH_BOUNDS.maxX - 1.2, 0, FOOTBALL_PITCH_BOUNDS.centerZ),
      new THREE.Vector3(1, 0, 0),
    );
    for (let i = 0; i < 20; i++) {
      football.update(0.03, new THREE.Vector3(FOOTBALL_PITCH_BOUNDS.centerX - 3, 0, FOOTBALL_PITCH_BOUNDS.centerZ), new THREE.Vector3());
    }
    expect(football.ballPosition.x).toBeLessThanOrEqual(FOOTBALL_PITCH_BOUNDS.maxX);
    expect(football.ballVelocity.x).toBeLessThan(0);

    // Run match timer down cleanly to 0 -> draw ends match without softlocking, restartMatch resets cleanly
    football.opponentPosition.set(FOOTBALL_PITCH_BOUNDS.minX + 1.5, 0, FOOTBALL_PITCH_BOUNDS.minZ + 2.0);
    football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.minX + 1.5, 0.24, FOOTBALL_PITCH_BOUNDS.maxZ - 2.0);
    football.ballVelocity.set(0, 0, 0);
    for (let i = 0; i < FOOTBALL_MATCH_DURATION + 8; i++) {
      football.update(
        1.0,
        new THREE.Vector3(FOOTBALL_PITCH_BOUNDS.minX + 1.5, 0, FOOTBALL_PITCH_BOUNDS.minZ + 2.0),
        new THREE.Vector3(),
      );
    }
    expect(football.getSnapshot().phase).toBe('ended');
    expect(football.getSnapshot().winner).not.toBe('kfir');
    expect(mm.getStatus()).toBe('active');

    football.restartMatch();
    expect(football.getSnapshot().phase).toBe('active');
    expect(football.getSnapshot().timeRemaining).toBe(FOOTBALL_MATCH_DURATION);
    expect(football.getSnapshot().kfirScore).toBe(0);
    expect(football.getSnapshot().opponentScore).toBe(0);
    void vi;
  });

  it('deflects kicked balls off Yossi body without tunneling and runs active intercept/shoot AI', () => {
    const { mm, football } = setupFootballTest();
    mm.startCampaign(0);
    football.startMatch();

    // Position Yossi directly between Kfir and North goal, then kick straight through Yossi
    football.opponentPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 2.2);
    football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 3.6);
    const kickerPos = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.centerX,
      0,
      FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 4.6,
    );
    expect(football.kick(kickerPos, new THREE.Vector3(0, 0, -1))).toBe(true);

    for (let i = 0; i < 18; i++) {
      football.update(0.025, kickerPos, new THREE.Vector3());
    }
    expect(football.getOpponentDeflections()).toBeGreaterThan(0);
    expect(football.getSnapshot().kfirScore).toBe(0);
    expect(football.ballVelocity.z).toBeGreaterThan(0);

    // Restart match, verify defend state when ball moves into South half, then place ball near Yossi -> shoots South (+Z)
    football.restartMatch();
    const kfirCenter = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.centerX + 1.0,
      0,
      FOOTBALL_PITCH_BOUNDS.centerZ + 4.0,
    );
    for (let i = 0; i < 24; i++) {
      football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.maxX - 1.2, 0.24, FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 2.0);
      football.ballVelocity.set(0, 0, 3.2);
      football.update(0.05, kfirCenter, new THREE.Vector3());
    }
    expect(football.getOpponentAIState()).toBe('defend');

    football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 2.6);
    football.ballVelocity.set(0, 0, 0);
    football.opponentPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 2.0);
    football.update(0.016, kfirCenter, new THREE.Vector3());
    expect(football.getOpponentAIState()).toBe('shoot');
    expect(football.ballVelocity.z).toBeGreaterThan(6);

    // Verify Yossi recovers and clears stationary balls in ALL FOUR corners (NE, NW, SE, SW) without stalling
    const corners = [
      { name: 'NE', x: FOOTBALL_PITCH_BOUNDS.maxX - 0.28, z: FOOTBALL_PITCH_BOUNDS.minZ + 0.28 },
      { name: 'NW', x: FOOTBALL_PITCH_BOUNDS.minX + 0.28, z: FOOTBALL_PITCH_BOUNDS.minZ + 0.28 },
      { name: 'SE', x: FOOTBALL_PITCH_BOUNDS.maxX - 0.28, z: FOOTBALL_PITCH_BOUNDS.maxZ - 0.28 },
      { name: 'SW', x: FOOTBALL_PITCH_BOUNDS.minX + 0.28, z: FOOTBALL_PITCH_BOUNDS.maxZ - 0.28 },
    ];
    const idleKfir = new THREE.Vector3(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.centerZ);
    for (const c of corners) {
      football.restartMatch();
      for (let i = 0; i < 24; i++) {
        football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 2.0);
        football.ballVelocity.set(0, 0, 3.2);
        football.update(0.05, idleKfir, new THREE.Vector3());
      }
      football.ballPosition.set(c.x, 0.24, c.z);
      football.ballVelocity.set(0, 0, 0);

      let kicked = false;
      for (let i = 0; i < 70; i++) {
        football.update(0.05, idleKfir, new THREE.Vector3());
        if (football.getOpponentAIState() === 'shoot') {
          kicked = true;
        }
        if (kicked && i > 10) {
          const clearedDist = Math.hypot(football.ballPosition.x - c.x, football.ballPosition.z - c.z);
          if (clearedDist > 1.2) break;
        }
      }
      const distCleared = Math.hypot(football.ballPosition.x - c.x, football.ballPosition.z - c.z);
      expect(kicked, `Yossi should kick stationary ball out of ${c.name} corner`).toBe(true);
      expect(distCleared, `Ball in ${c.name} corner should clear into play`).toBeGreaterThan(1.2);
    }
  });

  it('suppresses objective_done and new_objective banners on MissionUI during live football match kickoff', () => {
    const createMockEl = () => {
      const classes = new Set<string>(['hidden']);
      let cls = '';
      const children = new Map<string, ReturnType<typeof createMockEl>>();
      const el = {
        id: '',
        innerHTML: '',
        textContent: '',
        style: {} as Record<string, string>,
        classList: {
          add: (c: string) => classes.add(c),
          remove: (c: string) => classes.delete(c),
          toggle: (c: string, force?: boolean) => {
            if (force === undefined ? !classes.has(c) : force) classes.add(c);
            else classes.delete(c);
          },
          contains: (c: string) => classes.has(c),
        },
        set className(val: string) {
          cls = val;
          classes.clear();
          val.split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
        },
        get className() {
          return cls;
        },
        appendChild: () => {},
        addEventListener: () => {},
        remove: () => {},
        querySelector: (selector: string) => {
          if (!children.has(selector)) children.set(selector, createMockEl());
          return children.get(selector)!;
        },
      };
      return el;
    };

    const prevDoc = (globalThis as Record<string, unknown>).document;
    const prevWin = (globalThis as Record<string, unknown>).window;
    const hudRoot = createMockEl();
    (globalThis as Record<string, unknown>).document = {
      createElement: () => createMockEl(),
      documentElement: { lang: 'en', dir: 'ltr' },
    };
    (globalThis as Record<string, unknown>).window = {
      setTimeout: () => 1,
      clearTimeout: () => {},
    };

    try {
      const bus = new EventBus<GameEvents>();
      const dialogue = new DialogueManager(bus);
      const phone = new PhoneManager(bus, false);
      const collectibles = new CollectibleManager(bus);
      const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
      const ui = new MissionUI(hudRoot as unknown as HTMLElement, bus, mm);
      const bannerEl = (ui as unknown as { bannerEl: ReturnType<typeof createMockEl> }).bannerEl;

      // 1. Outside match: objective_done banner displays normally
      bus.emit('mission:notification', {
        kind: 'objective_done',
        title: 'OBJECTIVE COMPLETED',
        subtitle: 'Normal toast',
      });
      expect(bannerEl.classList.contains('hidden')).toBe(false);

      // 2. Kickoff transition: football match becomes visible -> hides active kickoff banner and suppresses new objective banners
      bus.emit('football:stateChanged', {
        visible: true,
        phase: 'active',
        opponentId: 'yossi',
        mode: 'match',
        kfirScore: 0,
        opponentScore: 0,
        timeRemaining: 60,
        winner: null,
        lastScorer: null,
        ballInRange: true,
      });
      expect(bannerEl.classList.contains('hidden')).toBe(true);

      bus.emit('mission:notification', {
        kind: 'objective_done',
        title: 'OBJECTIVE COMPLETED',
        subtitle: 'Should be suppressed during kickoff',
      });
      expect(bannerEl.classList.contains('hidden')).toBe(true);

      // 3. Freeplay after match restores normal objective banner behavior
      bus.emit('football:stateChanged', {
        visible: false,
        phase: 'active',
        opponentId: 'yossi',
        mode: 'freeplay',
        kfirScore: 3,
        opponentScore: 0,
        timeRemaining: 30,
        winner: 'kfir',
        lastScorer: 'kfir',
        ballInRange: false,
      });
      bus.emit('mission:notification', {
        kind: 'objective_done',
        title: 'OBJECTIVE COMPLETED',
        subtitle: 'Restored outside match',
      });
      expect(bannerEl.classList.contains('hidden')).toBe(false);
      ui.dispose();
    } finally {
      if (prevDoc === undefined) delete (globalThis as Record<string, unknown>).document;
      else (globalThis as Record<string, unknown>).document = prevDoc;
      if (prevWin === undefined) delete (globalThis as Record<string, unknown>).window;
      else (globalThis as Record<string, unknown>).window = prevWin;
    }
  });

  it('gives Kfir a contest grace window, lets angled shots beat Yossi, yet keeps Yossi dangerous enough to win if unguarded', () => {
    const { mm, football } = setupFootballTest();
    mm.startCampaign(0);
    football.startMatch();

    // Clear initial kickoff cooldown cleanly before setting up contest spot
    football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.maxZ - 2.0);
    football.ballVelocity.set(0, 0, 0);
    for (let i = 0; i < 25; i++) {
      football.update(
        0.05,
        new THREE.Vector3(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.maxZ - 1.0),
        new THREE.Vector3(),
      );
    }

    // 1. Contest window: when Kfir is right on the ball (<2.2m), Yossi does not instant-steal in first frames
    football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.centerZ);
    football.ballVelocity.set(0, 0, 0);
    football.opponentPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.centerZ - 0.65);
    const closeKfir = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.centerX + 0.85,
      0,
      FOOTBALL_PITCH_BOUNDS.centerZ + 0.75,
    );
    football.update(0.05, closeKfir, new THREE.Vector3());
    expect(football.getOpponentAIState()).not.toBe('shoot');

    // After holding inside tackle range beyond contestDelaySec, Yossi commits to the challenge
    let yossiShot = false;
    for (let i = 0; i < 10; i++) {
      football.update(0.05, closeKfir, new THREE.Vector3());
      if (football.getOpponentAIState() === 'shoot') yossiShot = true;
    }
    expect(yossiShot).toBe(true);
    expect(football.ballVelocity.z).toBeGreaterThan(FOOTBALL_AI_BALANCE.shootSpeed * 0.65);

    // 2. Angled shot from mid-pitch beats Yossi into the far corner when Yossi guards near post
    football.restartMatch();
    const attackerPos = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.centerX + 2.4,
      0,
      FOOTBALL_PITCH_BOUNDS.centerZ + 0.9,
    );
    football.ballPosition.set(
      FOOTBALL_PITCH_BOUNDS.centerX + 2.2,
      0.24,
      FOOTBALL_PITCH_BOUNDS.centerZ + 0.2,
    );
    football.opponentPosition.set(
      FOOTBALL_PITCH_BOUNDS.centerX + 1.15,
      0,
      FOOTBALL_PITCH_BOUNDS.opponentGoalZ + 2.0,
    );
    const cornerAim = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.centerX - 1.25 - football.ballPosition.x,
      0,
      FOOTBALL_PITCH_BOUNDS.opponentGoalZ - football.ballPosition.z,
    ).normalize();
    expect(football.kick(attackerPos, cornerAim)).toBe(true);
    for (let i = 0; i < 35; i++) {
      football.update(0.03, attackerPos, new THREE.Vector3());
    }
    expect(football.getSnapshot().kfirScore).toBe(1);

    // 3. Uncontested Yossi shots have credible speed (between 6.5 and 9.6), realistic spread, and >=2.0s cooldown
    const shotVxValues: number[] = [];
    const farKfir = new THREE.Vector3(FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.maxZ - 0.8);
    for (let s = 0; s < 12; s++) {
      football.restartMatch();
      for (let i = 0; i < 25; i++) {
        football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.maxZ - 1.5);
        football.ballVelocity.set(0, 0, 0);
        football.update(0.05, farKfir, new THREE.Vector3());
      }
      football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.centerZ);
      football.ballVelocity.set(0, 0, 0);
      football.opponentPosition.set(
        FOOTBALL_PITCH_BOUNDS.centerX,
        0,
        FOOTBALL_PITCH_BOUNDS.centerZ - 0.8,
      );
      football.update(0.016, farKfir, new THREE.Vector3());
      expect(football.getOpponentAIState()).toBe('shoot');
      const horizSpeed = Math.hypot(football.ballVelocity.x, football.ballVelocity.z);
      expect(horizSpeed).toBeGreaterThanOrEqual(6.5);
      expect(horizSpeed).toBeLessThanOrEqual(9.6);
      shotVxValues.push(Number(football.ballVelocity.x.toFixed(2)));

      if (s === 0) {
        // Cooldown prevents instant double-shoot within 1.9s
        football.ballPosition.set(FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.centerZ);
        football.ballVelocity.set(0, 0, 0);
        football.opponentPosition.set(
          FOOTBALL_PITCH_BOUNDS.centerX,
          0,
          FOOTBALL_PITCH_BOUNDS.centerZ - 0.8,
        );
        football.update(0.016, farKfir, new THREE.Vector3());
        expect(football.getOpponentAIState()).not.toBe('shoot');
      }
    }
    expect(new Set(shotVxValues).size).toBeGreaterThanOrEqual(4);

    // 4. Leaving Kfir's goal unguarded allows Yossi to score and win, and restartMatch resets cleanly
    football.restartMatch();
    const sidelineSpectator = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.minX + 0.8,
      0,
      FOOTBALL_PITCH_BOUNDS.centerZ,
    );
    for (let step = 0; step < 1240; step++) {
      football.update(0.05, sidelineSpectator, new THREE.Vector3());
      if (football.getSnapshot().phase === 'ended') break;
    }
    expect(football.getSnapshot().opponentScore).toBeGreaterThan(0);
    expect(football.getSnapshot().phase).toBe('ended');
    expect(football.getSnapshot().winner).toBe('opponent');

    football.restartMatch();
    expect(football.getSnapshot().phase).toBe('active');
    expect(football.getSnapshot().kfirScore).toBe(0);
    expect(football.getSnapshot().opponentScore).toBe(0);
    expect(football.getSnapshot().timeRemaining).toBe(FOOTBALL_MATCH_DURATION);
  });
});
