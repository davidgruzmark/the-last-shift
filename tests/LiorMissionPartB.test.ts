import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { sfx } from '../src/audio/SoundEffects';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InteractionManager } from '../src/interaction/InteractionManager';
import type { MissionManager } from '../src/missions/MissionManager';
import {
  M0_CONFRONT_LINES,
  M0_CONFRONT_LINES_OUT_OF_ORDER,
  M0_LIOR_CAR_COLLIDER_ID,
  M0_LIOR_CAR_POSITION,
  ParkingLotIntroSystem,
} from '../src/missions/ParkingLotIntroSystem';
import {
  isM0PerfumeCollectable,
  M0_PERFUME_DROP_POSITION,
  M0_POLICE_LINES,
  M0_POLICE_PHASE_CAPS,
  PolicePickupSystem,
  type PoliceMissionHandle,
  type PoliceSuspectHandle,
} from '../src/missions/PolicePickupSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { CollisionManager } from '../src/world/CollisionManager';

class FakeSuspect implements PoliceSuspectHandle {
  visible = true;
  teleported = false;
  constructor(
    readonly id: string,
    private readonly pos: THREE.Vector3,
    private readonly stuck = false,
  ) {}
  getWorldPosition(): THREE.Vector3 {
    return this.pos;
  }
  setVisible(visible: boolean): void {
    this.visible = visible;
  }
  walkHandsUpStep(dt: number, target: THREE.Vector3, speed = 1.55): boolean {
    if (this.stuck) return false;
    const dx = target.x - this.pos.x;
    const dz = target.z - this.pos.z;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.38) return true;
    const step = Math.min(dist, speed * dt);
    this.pos.x += (dx / dist) * step;
    this.pos.z += (dz / dist) * step;
    return dist - step <= 0.38;
  }
  teleportTo(pos: THREE.Vector3): void {
    this.teleported = true;
    this.pos.copy(pos);
  }
  faceToward(): void {}
}

function buildPoliceHarness(options: { stuckThief?: boolean } = {}) {
  const palette = createPalette(new AssetManager());
  const collision = new CollisionManager();
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const interactions = new InteractionManager(bus, collision);

  const state = {
    missionId: 'mission-00' as string | null,
    objectiveId: 'm0-police-pickup' as string | null,
    notified: [] as string[],
    custodyPrepared: 0,
    takenAway: 0,
    custodyReleased: 0,
    sirenOn: 0,
    sirenOff: 0,
    activeChanges: [] as boolean[],
  };
  const missions: PoliceMissionHandle = {
    getActiveMission: () => (state.missionId ? { id: state.missionId } : null),
    getActiveObjective: () => (state.objectiveId ? { id: state.objectiveId } : null),
    getStatus: () => 'active',
    notifyInteract: (targetId: string) => {
      state.notified.push(targetId);
      if (targetId === 'm0-police-done') state.objectiveId = 'm0-recover-perfume';
      if (targetId === 'm0-jimmy-choo-bottle') state.objectiveId = 'm0-return-lior';
    },
  };
  const suspects = [
    new FakeSuspect('m0-suspect-alpha', new THREE.Vector3(18, 0, 40)),
    new FakeSuspect('m0-suspect-bravo', new THREE.Vector3(38, 0, 55), options.stuckThief),
    new FakeSuspect('m0-suspect-charlie', new THREE.Vector3(10, 0, 60)),
  ];
  const police = new PolicePickupSystem({
    missions,
    palette,
    dialogue,
    collision,
    interactions,
    getSuspects: () => suspects,
    prepareCustody: () => {
      state.custodyPrepared += 1;
    },
    markTakenAway: () => {
      state.takenAway += 1;
    },
    releaseCustody: () => {
      state.custodyReleased += 1;
    },
    onStateChange: (active) => state.activeChanges.push(active),
    sirenOn: () => {
      state.sirenOn += 1;
    },
    sirenOff: () => {
      state.sirenOff += 1;
    },
  });
  return { police, suspects, state, dialogue, collision, interactions };
}

function runUntilDone(police: PolicePickupSystem, maxSec = 70): { elapsed: number; phases: string[] } {
  const phases: string[] = [];
  let elapsed = 0;
  const dt = 1 / 30;
  while (police.isActive() && elapsed < maxSec) {
    police.update(dt);
    elapsed += dt;
    if (phases[phases.length - 1] !== police.getPhase()) phases.push(police.getPhase());
  }
  return { elapsed, phases };
}

describe('Lior mission part B — police pickup sequence', () => {
  it('drives in, boards all three thieves hands-up, departs, and notifies exactly once', () => {
    const { police, suspects, state } = buildPoliceHarness();
    police.handleScriptEvent('m0_police_arrive');
    expect(police.isActive()).toBe(true);
    expect(state.custodyPrepared).toBe(1);
    expect(state.sirenOn).toBeGreaterThanOrEqual(1);

    const { elapsed, phases } = runUntilDone(police);
    expect(police.getPhase()).toBe('done');
    expect(elapsed).toBeLessThan(55);
    expect(phases).toEqual(
      expect.arrayContaining(['arriving', 'officer-out', 'boarding', 'officer-in', 'departing', 'done']),
    );
    expect(state.notified).toEqual(['m0-police-done']);
    expect(suspects.every((s) => !s.visible)).toBe(true);
    expect(state.takenAway).toBeGreaterThanOrEqual(1);
    expect(state.custodyReleased).toBeGreaterThanOrEqual(1);
    expect(state.sirenOff).toBeGreaterThanOrEqual(1);
    expect(state.activeChanges).toEqual([true, false]);

    // Further updates / skips never re-notify.
    police.update(1);
    police.skip();
    expect(state.notified).toEqual(['m0-police-done']);
  });

  it('skip snaps to final state and notifies exactly once; late restart after completion is ignored', () => {
    const { police, suspects, state } = buildPoliceHarness();
    police.start();
    police.update(0.5);
    police.skip();
    expect(police.getPhase()).toBe('done');
    expect(state.notified).toEqual(['m0-police-done']);
    expect(suspects.every((s) => !s.visible)).toBe(true);

    // Objective already advanced to recover: a refired event must not replay.
    police.handleScriptEvent('m0_police_arrive');
    expect(police.getPhase()).toBe('done');
    expect(state.notified).toEqual(['m0-police-done']);
  });

  it('restart is idempotent mid-sequence (mid-police reload refires onStartEvent)', () => {
    const { police, suspects, state } = buildPoliceHarness();
    police.start();
    for (let i = 0; i < 30 * 20 && police.getPhase() !== 'boarding'; i++) police.update(1 / 30);
    expect(police.getPhase()).toBe('boarding');
    // Simulate reload: objective is still police-pickup, event refires.
    police.start();
    expect(police.getPhase()).toBe('arriving');
    expect(suspects.every((s) => s.visible)).toBe(true);
    runUntilDone(police);
    expect(state.notified).toEqual(['m0-police-done']);
  });

  it('watchdog teleports a stuck thief into the car so boarding cannot softlock', () => {
    const { police, suspects, state } = buildPoliceHarness({ stuckThief: true });
    police.start();
    const { elapsed } = runUntilDone(police);
    expect(police.getPhase()).toBe('done');
    expect(suspects[1].teleported).toBe(true);
    expect(elapsed).toBeLessThan(60);
    expect(state.notified).toEqual(['m0-police-done']);
  });

  it('phase hard caps snap every phase to its end state', () => {
    const { police, state } = buildPoliceHarness();
    police.start();
    const capTotal = Object.values(M0_POLICE_PHASE_CAPS).reduce((a, b) => a + b, 0);
    let steps = 0;
    while (police.isActive() && steps < 10) {
      police.update(capTotal); // one giant step per phase
      steps += 1;
    }
    expect(police.getPhase()).toBe('done');
    expect(steps).toBeLessThanOrEqual(6);
    expect(state.notified).toEqual(['m0-police-done']);
  });

  it('reset hides everything, silences the siren, and releases custody', () => {
    const { police, state } = buildPoliceHarness();
    police.start();
    police.update(1);
    police.reset();
    expect(police.getPhase()).toBe('idle');
    expect(police.isActive()).toBe(false);
    expect(state.sirenOff).toBeGreaterThanOrEqual(1);
    expect(state.custodyReleased).toBeGreaterThanOrEqual(1);
    expect(state.notified).toEqual([]);
  });

  it('officer dialogue plays during boarding without blocking the sequence', () => {
    const { police, dialogue, state } = buildPoliceHarness();
    police.start();
    let sawOfficerLine = false;
    for (let i = 0; i < 30 * 60 && police.isActive(); i++) {
      police.update(1 / 30);
      const key = dialogue.getCurrentLine()?.textKey;
      if (key === 'm0.police.1' || key === 'm0.police.2') sawOfficerLine = true;
      // Never advance the dialogue: sequence must still complete and close it.
    }
    expect(sawOfficerLine).toBe(true);
    expect(police.getPhase()).toBe('done');
    expect(state.notified).toEqual(['m0-police-done']);
  });
});

describe('Lior mission part B — Jimmy Choo bottle recovery', () => {
  it('eligibility is strictly mission-00 + m0-recover-perfume + not collected', () => {
    expect(isM0PerfumeCollectable('mission-00', 'm0-recover-perfume', false)).toBe(true);
    expect(isM0PerfumeCollectable('mission-00', 'm0-police-pickup', false)).toBe(false);
    expect(isM0PerfumeCollectable('mission-00', 'm0-return-lior', false)).toBe(false);
    expect(isM0PerfumeCollectable('mission-00', 'm0-recover-perfume', true)).toBe(false);
    expect(isM0PerfumeCollectable('mission-03', 'm0-recover-perfume', false)).toBe(false);
    expect(isM0PerfumeCollectable(null, null, false)).toBe(false);
  });

  it('bottle appears after police pickup, collects once via [E], and drives the m0_perfume marker', () => {
    const { police, state } = buildPoliceHarness();
    const bottle = police.getBottleInteractable();
    expect(bottle.id).toBe('m0-jimmy-choo-bottle');
    expect(bottle.canInteract()).toBe(false);
    expect(police.getActiveTargetPosition('m0_perfume')).toBeNull();

    police.start();
    police.skip(); // objective -> m0-recover-perfume
    police.update(0.016);
    expect(police.isBottleVisible()).toBe(true);
    expect(bottle.canInteract()).toBe(true);
    const marker = police.getActiveTargetPosition('m0_perfume');
    expect(marker).not.toBeNull();
    expect(marker!.x).toBeCloseTo(M0_PERFUME_DROP_POSITION.x);
    expect(marker!.z).toBeCloseTo(M0_PERFUME_DROP_POSITION.z);
    expect(police.getActiveTargetPosition('m0_suspects')).toBeNull();

    bottle.onInteract();
    expect(state.notified).toEqual(['m0-police-done', 'm0-jimmy-choo-bottle']);
    expect(police.isBottleVisible()).toBe(false);
    expect(bottle.canInteract()).toBe(false);
    bottle.onInteract(); // second press is a no-op
    expect(state.notified).toHaveLength(2);
  });

  it('bottle restores on reload during recover and resets when rewound', () => {
    const { police, state } = buildPoliceHarness();
    state.objectiveId = 'm0-recover-perfume'; // fresh load mid-recover
    police.update(0.016);
    expect(police.isBottleVisible()).toBe(true);
    expect(police.isBottleCollectable()).toBe(true);

    police.getBottleInteractable().onInteract();
    expect(police.isBottleVisible()).toBe(false);

    state.objectiveId = 'm0-police-pickup'; // test-launch rewind
    police.update(0.016);
    expect(police.isBottleVisible()).toBe(false);
    state.objectiveId = 'm0-recover-perfume';
    police.update(0.016);
    expect(police.isBottleCollectable()).toBe(true);
  });
});

describe('Lior mission part B — dialogue keys', () => {
  it('confront dialogue uses m0.confront.1-5 and tells the Jimmy Choo story', () => {
    expect(M0_CONFRONT_LINES.map((l) => l.textKey)).toEqual([
      'm0.confront.1',
      'm0.confront.2',
      'm0.confront.3',
      'm0.confront.4',
      'm0.confront.5',
    ]);
    const joined = M0_CONFRONT_LINES.map((l) => l.text).join(' ');
    expect(joined).toContain('Jimmy Choo');
    expect(joined.toLowerCase()).toContain('car');
    expect(M0_CONFRONT_LINES_OUT_OF_ORDER.map((l) => l.textKey)).toEqual([
      'm0.confront.1',
      'm0.confront.outOfOrder',
      'm0.confront.3',
      'm0.confront.4',
      'm0.confront.5',
    ]);
  });

  it('officer dialogue uses m0.police.1-2', () => {
    expect(M0_POLICE_LINES.map((l) => l.textKey)).toEqual(['m0.police.1', 'm0.police.2']);
    expect(M0_POLICE_LINES.every((l) => l.speaker === 'POLICE OFFICER')).toBe(true);
  });
});

describe('Lior mission part B — thieves + Lior car in the lot', () => {
  function buildIntroHarness() {
    const palette = createPalette(new AssetManager());
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const state = {
      missionId: 'mission-00' as string | null,
      objectiveId: 'm0-talk-lior' as string | null,
      notified: [] as string[],
      cctvChecked: false,
    };
    const missions = {
      getActiveMission: () => (state.missionId ? { id: state.missionId } : null),
      getActiveObjective: () => (state.objectiveId ? { id: state.objectiveId } : null),
      getStatus: () => 'active',
      notifyInteract: (id: string) => state.notified.push(id),
      refreshObjectiveHud: () => {},
      hasCheckedControlRoomCctv: () => state.cctvChecked,
      setConfrontedOutOfOrder: () => {},
    } as unknown as MissionManager;
    collision.addBox(
      'test-lot-floor',
      new THREE.Vector3(-30, -0.1, 20),
      new THREE.Vector3(60, 0, 75),
      false,
    );
    const intro = new ParkingLotIntroSystem({
      missions,
      dialogue,
      palette,
      interactions,
      collision,
    });
    return { intro, state, dialogue, collision };
  }

  it('thieves stay hidden before the CCTV check, show on the CCTV feed, then reveal after it', () => {
    const { intro, state, collision } = buildIntroHarness();
    for (const obj of ['m0-talk-lior', 'm0-check-cctv']) {
      state.objectiveId = obj;
      intro.update(0.016, new THREE.Vector3(0, 0, 2.5));
      expect(intro.isLiorCarVisible()).toBe(true);
      const collider = collision.getColliders().find((c) => c.id === M0_LIOR_CAR_COLLIDER_ID);
      expect(collider?.enabled).toBe(true);
      for (const suspect of intro.getSuspects()) {
        // Hidden in the lot while Lior talks / before the CCTV check.
        expect(suspect.meshGroup.visible).toBe(false);
        expect(suspect.getWorldPosition().distanceTo(M0_LIOR_CAR_POSITION)).toBeLessThan(3.6);
        expect(collision.isPositionClear(suspect.getWorldPosition(), 0.36, 1.75)).toBe(true);
        expect(suspect.canInteract()).toBe(false);
      }
    }
    // On the CCTV terminal feed they are visible; closing it hides them again.
    intro.setCctvPreviewActive(true);
    intro.update(0.016, new THREE.Vector3(0, 0, 2.5));
    expect(intro.getSuspects().every((s) => s.meshGroup.visible)).toBe(true);
    intro.setCctvPreviewActive(false);
    intro.update(0.016, new THREE.Vector3(0, 0, 2.5));
    expect(intro.getSuspects().every((s) => !s.meshGroup.visible)).toBe(true);
    // After the CCTV check (head outside) they are revealed for confrontation.
    state.objectiveId = 'm0-head-outside';
    intro.update(0.016, new THREE.Vector3(0, 0, 2.5));
    expect(intro.getSuspects().every((s) => s.meshGroup.visible)).toBe(true);
  });

  it('questioning during head-outside/question plays 5 lines then flees', () => {
    const { intro, state, dialogue } = buildIntroHarness();
    state.objectiveId = 'm0-question-suspects';
    state.cctvChecked = true;
    intro.update(0.016, new THREE.Vector3(25.9, 0, 39.6));
    const alpha = intro.getSuspects()[0];
    expect(alpha.canInteract()).toBe(true);
    alpha.onInteract();
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getState().total).toBe(5);
    const keys: Array<string | undefined> = [];
    while (dialogue.isActive()) {
      keys.push(dialogue.getCurrentLine()?.textKey);
      dialogue.advance();
    }
    expect(keys).toEqual([
      'm0.confront.1',
      'm0.confront.2',
      'm0.confront.3',
      'm0.confront.4',
      'm0.confront.5',
    ]);
    expect(intro.getPhase()).toBe('fleeing');
    expect(state.notified).toEqual(['m0-suspects-question']);
  });

  it('custody + taken-away keep thieves hidden after pickup while the car remains', () => {
    const { intro, state, collision } = buildIntroHarness();
    state.objectiveId = 'm0-police-pickup';
    intro.restoreStoppedIds(['m0-suspect-alpha', 'm0-suspect-bravo', 'm0-suspect-charlie']);
    intro.prepareForPolicePickup();
    intro.update(0.016, new THREE.Vector3(24, 0, 38));
    expect(intro.isCustodyMode()).toBe(true);
    expect(intro.getSuspects().every((s) => s.meshGroup.visible)).toBe(true);

    intro.markTakenAway();
    intro.releaseCustody();
    state.objectiveId = 'm0-recover-perfume';
    intro.update(0.016, new THREE.Vector3(24, 0, 38));
    expect(intro.getSuspects().every((s) => !s.meshGroup.visible)).toBe(true);
    expect(intro.isLiorCarVisible()).toBe(true);

    state.objectiveId = 'm0-return-lior';
    intro.update(0.016, new THREE.Vector3(24, 0, 38));
    expect(intro.getSuspects().every((s) => !s.meshGroup.visible)).toBe(true);

    // Mission over: car + collider switch off so the lot never softlocks.
    state.missionId = 'mission-03';
    state.objectiveId = 'm3-gather-clues';
    intro.update(0.016, new THREE.Vector3(24, 0, 38));
    expect(intro.isLiorCarVisible()).toBe(false);
    const collider = collision.getColliders().find((c) => c.id === M0_LIOR_CAR_COLLIDER_ID);
    expect(collider?.enabled).toBe(false);
  });

  it('restore during recover hides thieves; reset rewinds to the hidden huddle', () => {
    const { intro, state } = buildIntroHarness();
    state.objectiveId = 'm0-recover-perfume';
    intro.restoreStoppedIds(['m0-suspect-alpha', 'm0-suspect-bravo', 'm0-suspect-charlie']);
    intro.update(0.016, new THREE.Vector3(24, 0, 38));
    expect(intro.isTakenAway()).toBe(true);
    expect(intro.getSuspects().every((s) => !s.meshGroup.visible)).toBe(true);

    intro.reset();
    state.objectiveId = 'm0-talk-lior';
    intro.update(0.016, new THREE.Vector3(24, 0, 38));
    expect(intro.getPhase()).toBe('huddle');
    // Rewound to mission start: thieves hidden again until the CCTV check.
    expect(intro.getSuspects().every((s) => !s.meshGroup.visible && !s.isStopped())).toBe(true);
    state.objectiveId = 'm0-head-outside';
    intro.update(0.016, new THREE.Vector3(24, 0, 38));
    expect(intro.getSuspects().every((s) => s.meshGroup.visible && !s.isStopped())).toBe(true);
  });
});

describe('Lior mission part B — NPC patrol toggle + siren', () => {
  it('setPatrolEnabled(false) pins an NPC in place; re-enabling resumes patrol', () => {
    const palette = createPalette(new AssetManager());
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    collision.addBox(
      'test-checkout-floor',
      new THREE.Vector3(0, -0.1, 0),
      new THREE.Vector3(45, 0, 30),
      false,
    );
    const npc = new NPCInteraction(
      {
        id: 'friend-lior',
        name: 'Lior',
        position: new THREE.Vector3(16.8, 0, 19.6),
        floor: 1,
        facingYaw: Math.PI * 0.85,
        lines: [],
        patrolPoints: [new THREE.Vector3(16.8, 0, 19.6), new THREE.Vector3(24.8, 0, 15.2)],
        patrolSpeed: 1.1,
      },
      palette,
      collision,
      dialogue,
    );
    npc.setPatrolEnabled(false);
    expect(npc.isPatrolEnabled()).toBe(false);
    const pinned = npc.getWorldPosition().clone();
    for (let i = 0; i < 120; i++) {
      npc.update(1 / 30, new THREE.Vector3(0, 0, 0), [npc], null);
    }
    expect(npc.getWorldPosition().distanceTo(pinned)).toBeLessThan(0.01);

    npc.setPatrolEnabled(true);
    expect(npc.isPatrolEnabled()).toBe(true);
    for (let i = 0; i < 300; i++) {
      npc.update(1 / 30, new THREE.Vector3(0, 0, 0), [npc], null);
    }
    expect(npc.getWorldPosition().distanceTo(pinned)).toBeGreaterThan(0.5);
  });

  it('police siren start/stop is idempotent and headless-safe', () => {
    sfx.stopPoliceSiren();
    expect(sfx.isPoliceSirenActive()).toBe(false);
    sfx.startPoliceSiren();
    sfx.startPoliceSiren();
    expect(sfx.isPoliceSirenActive()).toBe(true);
    sfx.stopPoliceSiren();
    sfx.stopPoliceSiren();
    expect(sfx.isPoliceSirenActive()).toBe(false);
  });
});
