import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { TRANSLATIONS } from '../src/i18n/translations';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { BreachIntruderSystem } from '../src/missions/BreachIntruderSystem';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import type { MissionManager } from '../src/missions/MissionManager';
import { MissionManager as RealMissionManager } from '../src/missions/MissionManager';
import {
  computePoliceCameraPose,
  M8_POLICE_LINES,
  M8_POLICE_RENDEZVOUS,
  POLICE_SECOND_TIME_LINE,
  PolicePickupSystem,
  type PoliceMissionHandle,
  type PoliceSuspectHandle,
} from '../src/missions/PolicePickupSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';

class FakeSuspect implements PoliceSuspectHandle {
  visible = true;
  constructor(
    readonly id: string,
    private readonly pos: THREE.Vector3,
  ) {}
  getWorldPosition(): THREE.Vector3 {
    return this.pos;
  }
  setVisible(visible: boolean): void {
    this.visible = visible;
  }
  walkHandsUpStep(dt: number, target: THREE.Vector3, speed = 1.55): boolean {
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
    this.pos.copy(pos);
  }
  faceToward(): void {}
}

function buildHarness(completed: string[] = []) {
  const palette = createPalette(new AssetManager());
  const collision = new CollisionManager();
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const interactions = new InteractionManager(bus, collision);

  const state = {
    missionId: 'mission-08' as string | null,
    objectiveId: 'm8-police-pickup' as string | null,
    notified: [] as string[],
    completed: new Set(completed),
    m0Custody: { prepared: 0, takenAway: 0, released: 0 },
    m8Custody: { prepared: 0, takenAway: 0, released: 0 },
  };
  const missions: PoliceMissionHandle = {
    getActiveMission: () => (state.missionId ? { id: state.missionId } : null),
    getActiveObjective: () => (state.objectiveId ? { id: state.objectiveId } : null),
    getStatus: () => 'active',
    notifyInteract: (targetId: string) => {
      state.notified.push(targetId);
      if (targetId === 'm8-police-done') state.objectiveId = 'm8-done';
      if (targetId === 'm0-police-done') state.objectiveId = 'm0-recover-perfume';
    },
    hasCompletedMission: (id: string) => state.completed.has(id),
  };
  const thieves = [
    new FakeSuspect('m0-suspect-alpha', new THREE.Vector3(20, 0, 42)),
    new FakeSuspect('m0-suspect-bravo', new THREE.Vector3(24, 0, 40)),
    new FakeSuspect('m0-suspect-charlie', new THREE.Vector3(28, 0, 43)),
  ];
  const burglars = [
    new FakeSuspect('m8-intruder-lookout', new THREE.Vector3(20.4, 0, 43.8)),
    new FakeSuspect('m8-intruder-leader', new THREE.Vector3(27.6, 0, 44.2)),
  ];
  const police = new PolicePickupSystem({
    missions,
    palette,
    dialogue,
    collision,
    interactions,
    getSuspects: () => thieves,
    prepareCustody: () => {
      state.m0Custody.prepared += 1;
    },
    markTakenAway: () => {
      state.m0Custody.takenAway += 1;
    },
    releaseCustody: () => {
      state.m0Custody.released += 1;
    },
    breachCustody: {
      getSuspects: () => burglars,
      prepareCustody: () => {
        state.m8Custody.prepared += 1;
      },
      markTakenAway: () => {
        state.m8Custody.takenAway += 1;
      },
      releaseCustody: () => {
        state.m8Custody.released += 1;
      },
    },
    sirenOn: () => {},
    sirenOff: () => {},
  });
  return { police, thieves, burglars, state, dialogue };
}

function runUntilDone(
  police: PolicePickupSystem,
  dialogue?: DialogueManager,
  maxSec = 70,
): { elapsed: number; dialogueKeys: string[] } {
  const dialogueKeys: string[] = [];
  let elapsed = 0;
  const dt = 1 / 30;
  while (police.isActive() && elapsed < maxSec) {
    police.update(dt);
    elapsed += dt;
    const key = dialogue?.getCurrentLine()?.textKey;
    if (key && dialogueKeys[dialogueKeys.length - 1] !== key) dialogueKeys.push(key);
    // Advance officer dialogue like a player would, so every line shows.
    if (dialogue?.isActive() && Math.round(elapsed * 30) % 20 === 0) dialogue.advance();
  }
  return { elapsed, dialogueKeys };
}

function gotoScene(
  h: ReturnType<typeof buildHarness>,
  scene: 'm0' | 'm8',
): void {
  h.state.missionId = scene === 'm0' ? 'mission-00' : 'mission-08';
  h.state.objectiveId = scene === 'm0' ? 'm0-police-pickup' : 'm8-police-pickup';
  h.police.handleScriptEvent(scene === 'm0' ? 'm0_police_arrive' : 'm8_police_arrive');
}

describe('Police at both break-ins — mission wiring', () => {
  it('Security Breach ends secure-loot -> police-pickup; Lior keeps its pickup', () => {
    const m8 = CAMPAIGN_MISSIONS.find((m) => m.id === 'mission-08')!;
    const ids = m8.objectives.map((o) => o.id);
    expect(ids.slice(-2)).toEqual(['m8-secure-loot', 'm8-police-pickup']);
    const policeObj = m8.objectives[m8.objectives.length - 1];
    expect(policeObj.onStartEvent).toBe('m8_police_arrive');
    expect(policeObj.targetId).toBe('m8-police-done');
    expect(policeObj.hideMarker).toBe(true);

    const m0 = CAMPAIGN_MISSIONS.find((m) => m.id === 'mission-00')!;
    const m0Police = m0.objectives.find((o) => o.id === 'm0-police-pickup')!;
    expect(m0Police.onStartEvent).toBe('m0_police_arrive');
    expect(m0Police.targetId).toBe('m0-police-done');
  });

  it('officer lines + remark exist in EN and HE', () => {
    expect(M8_POLICE_LINES.map((l) => l.textKey)).toEqual(['m8.police.1', 'm8.police.2']);
    expect(POLICE_SECOND_TIME_LINE.textKey).toBe('police.secondTime.1');
    for (const key of ['m8.police.1', 'm8.police.2', 'police.secondTime.1', 'm8.obj.police', 'm8.lootDone.2']) {
      expect(TRANSLATIONS.en[key], key).toBeTruthy();
      expect(TRANSLATIONS.he[key], key).toBeTruthy();
    }
    expect(TRANSLATIONS.en['police.secondTime.1']).toContain('Second break-in today');
    expect(TRANSLATIONS.he['police.secondTime.1']).toContain('פריצה שנייה היום');
  });

  it('m8 camera frames the north boarding side, clear of the van', () => {
    const boarding = computePoliceCameraPose(
      'boarding',
      M8_POLICE_RENDEZVOUS.clone(),
      new THREE.Vector3(24, 0, 44.5),
      0,
      0,
      'm8',
    );
    // Camera north-east of the car, looking back at car + queue.
    expect(boarding.position.z).toBeLessThan(M8_POLICE_RENDEZVOUS.z);
    expect(boarding.position.x).toBeGreaterThan(M8_POLICE_RENDEZVOUS.x);
    expect(boarding.lookAt.x).toBeLessThan(boarding.position.x);
    const arriving = computePoliceCameraPose(
      'arriving',
      new THREE.Vector3(10.2, 0, 56),
      null,
      0,
      0,
      'm8',
    );
    expect(Number.isFinite(arriving.position.x)).toBe(true);
    expect(Number.isFinite(arriving.lookAt.z)).toBe(true);
  });
});

describe('Police at both break-ins — arrival counting', () => {
  it('campaign order: Security Breach first (no remark), Lior second (remark)', () => {
    const h = buildHarness();
    gotoScene(h, 'm8');
    expect(h.police.isActive()).toBe(true);
    expect(h.police.getCurrentScene()).toBe('m8');
    expect(h.police.hasSecondTimeRemark()).toBe(false);
    const first = runUntilDone(h.police, h.dialogue);
    expect(h.police.getPhase()).toBe('done');
    expect(first.elapsed).toBeLessThan(55);
    expect(h.state.notified).toEqual(['m8-police-done']);
    expect(h.burglars.every((b) => !b.visible)).toBe(true);
    expect(h.state.m8Custody.prepared).toBe(1);
    expect(h.state.m8Custody.takenAway).toBeGreaterThanOrEqual(1);
    expect(first.dialogueKeys).toEqual(['m8.police.1', 'm8.police.2']);

    gotoScene(h, 'm0');
    expect(h.police.hasSecondTimeRemark()).toBe(true);
    const second = runUntilDone(h.police, h.dialogue);
    expect(h.state.notified).toEqual(['m8-police-done', 'm0-police-done']);
    expect(h.thieves.every((t) => !t.visible)).toBe(true);
    expect(second.dialogueKeys).toEqual(['m0.police.1', 'police.secondTime.1', 'm0.police.2']);
  });

  it('F3 reverse order: Lior first (no remark), Security Breach second (remark)', () => {
    const h = buildHarness();
    gotoScene(h, 'm0');
    expect(h.police.hasSecondTimeRemark()).toBe(false);
    const first = runUntilDone(h.police, h.dialogue);
    expect(first.dialogueKeys).toEqual(['m0.police.1', 'm0.police.2']);

    // F3 launch resets the world between missions; arrival history survives.
    h.police.reset();
    gotoScene(h, 'm8');
    expect(h.police.hasSecondTimeRemark()).toBe(true);
    const second = runUntilDone(h.police, h.dialogue);
    expect(second.dialogueKeys).toEqual(['m8.police.1', 'police.secondTime.1', 'm8.police.2']);
    expect(h.state.notified).toEqual(['m0-police-done', 'm8-police-done']);
  });

  it('save derivation: other mission already completed counts as the first arrival', () => {
    const afterBreach = buildHarness(['mission-08']);
    gotoScene(afterBreach, 'm0');
    expect(afterBreach.police.hasSecondTimeRemark()).toBe(true);
    afterBreach.police.skip();

    const afterLior = buildHarness(['mission-00']);
    gotoScene(afterLior, 'm8');
    expect(afterLior.police.hasSecondTimeRemark()).toBe(true);
    afterLior.police.skip();

    const fresh = buildHarness();
    gotoScene(fresh, 'm8');
    expect(fresh.police.hasSecondTimeRemark()).toBe(false);
    fresh.police.skip();
  });

  it('remark only on the second arrival — replays and restarts never re-trigger or lose it', () => {
    const h = buildHarness();
    gotoScene(h, 'm8');
    runUntilDone(h.police, h.dialogue);
    gotoScene(h, 'm0');
    expect(h.police.hasSecondTimeRemark()).toBe(true);
    // Mid-sequence restart (reload refire) keeps the remark.
    for (let i = 0; i < 30 * 20 && h.police.getPhase() !== 'boarding'; i++) {
      h.police.update(1 / 30);
    }
    h.police.start('m0');
    expect(h.police.getPhase()).toBe('arriving');
    expect(h.police.hasSecondTimeRemark()).toBe(true);
    runUntilDone(h.police, h.dialogue);
    expect(h.state.notified).toEqual(['m8-police-done', 'm0-police-done']);

    // Third arrival (replaying a scene this session) gets no remark.
    h.police.reset();
    gotoScene(h, 'm8');
    expect(h.police.hasSecondTimeRemark()).toBe(false);
    h.police.skip();
    h.police.reset();
    gotoScene(h, 'm0');
    expect(h.police.hasSecondTimeRemark()).toBe(false);
    h.police.skip();
  });

  it('skip during the breach pickup collects burglars and notifies exactly once', () => {
    const h = buildHarness();
    gotoScene(h, 'm8');
    h.police.update(0.5);
    h.police.skip();
    expect(h.police.getPhase()).toBe('done');
    expect(h.state.notified).toEqual(['m8-police-done']);
    expect(h.burglars.every((b) => !b.visible)).toBe(true);
    h.police.update(1);
    h.police.skip();
    expect(h.state.notified).toEqual(['m8-police-done']);
    // Late refire after the objective advanced is ignored.
    h.police.handleScriptEvent('m8_police_arrive');
    expect(h.police.getPhase()).toBe('done');
  });

  it('clearArrivalHistory (new campaign) forgets session arrivals', () => {
    const h = buildHarness();
    gotoScene(h, 'm8');
    h.police.skip();
    h.police.clearArrivalHistory();
    h.police.reset();
    gotoScene(h, 'm0');
    expect(h.police.hasSecondTimeRemark()).toBe(false);
    h.police.skip();
  });
});

describe('Police at both break-ins — real burglar custody', () => {
  it('burglars walk around the van, board, and stay gone; no softlock', () => {
    const palette = createPalette(new AssetManager());
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const state = { notified: [] as string[] };
    const missions = {
      getActiveMission: () => ({ id: 'mission-08' }),
      getActiveObjective: () => ({ id: 'm8-police-pickup' }),
      getStatus: () => 'active',
      notifyInteract: (id: string) => state.notified.push(id),
      hasCheckedControlRoomCctv: () => true,
      setConfrontedOutOfOrder: () => {},
      refreshObjectiveHud: () => {},
      hasCompletedMission: () => false,
    } as unknown as MissionManager;
    const breach = new BreachIntruderSystem(missions, palette, interactions, collision);
    // Worst-case surrender spots: south-east and north-east of the van.
    const [lookout, leader] = breach.getIntruders();
    lookout.teleportTo(new THREE.Vector3(28.0, 0, 50.5));
    leader.teleportTo(new THREE.Vector3(28.4, 0, 44.2));

    const police = new PolicePickupSystem({
      missions: missions as unknown as PoliceMissionHandle,
      palette,
      dialogue,
      collision,
      interactions,
      getSuspects: () => [],
      prepareCustody: () => {},
      markTakenAway: () => {},
      releaseCustody: () => {},
      breachCustody: {
        getSuspects: () => breach.getIntruders(),
        prepareCustody: () => breach.prepareForPolicePickup(),
        markTakenAway: () => breach.markTakenAway(),
        releaseCustody: () => breach.releaseCustody(),
      },
      sirenOn: () => {},
      sirenOff: () => {},
    });

    police.handleScriptEvent('m8_police_arrive');
    expect(breach.isCustodyMode()).toBe(true);
    const playerPos = new THREE.Vector3(24, 0, 42);
    let elapsed = 0;
    let clippedVan = false;
    while (police.isActive() && elapsed < 70) {
      breach.update(1 / 30, playerPos);
      police.update(1 / 30);
      elapsed += 1 / 30;
      for (const intruder of breach.getIntruders()) {
        if (!intruder.isVisible()) continue;
        const pos = intruder.getWorldPosition();
        // Getaway van footprint (24,48) ± (2.35,1.15), small margin.
        if (pos.x > 21.85 && pos.x < 26.15 && pos.z > 47.05 && pos.z < 48.95) {
          clippedVan = true;
        }
      }
    }
    expect(police.getPhase()).toBe('done');
    expect(elapsed).toBeLessThan(55);
    expect(clippedVan).toBe(false);
    expect(state.notified).toEqual(['m8-police-done']);
    expect(breach.isTakenAway()).toBe(true);
    expect(breach.isCustodyMode()).toBe(false);
    expect(breach.getIntruders().every((i) => !i.isVisible())).toBe(true);

    // Mission flow continues: breach update keeps them gone, van remains.
    breach.update(0.1, playerPos);
    expect(breach.getIntruders().every((i) => !i.isVisible())).toBe(true);
  });
});

describe('Police at both break-ins — campaign flow continues', () => {
  it('Security Breach completes only after police pickup, then Steak starts', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const collectibles = new CollectibleManager(bus);
    const mm = new RealMissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
    const scriptEvents: string[] = [];
    bus.on('mission:scriptEvent', ({ eventId }) => scriptEvents.push(eventId));

    mm.startCampaign(1);
    expect(mm.getActiveMission()?.id).toBe('mission-08');
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyCameraInspected(3);
    mm.notifyCameraInspected(1);
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyInteract('m8-wh-junction');
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyInteract('m8-f2-jammer');
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyInteract('m8-intruders-neutralized');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-secure-loot');

    mm.notifyInteract('m8-stolen-duffel');
    while (dialogue.isActive()) dialogue.advance();
    // Not complete yet: police still have to collect the burglars.
    expect(mm.getStatus()).toBe('active');
    expect(mm.getActiveObjective()?.id).toBe('m8-police-pickup');
    expect(scriptEvents).toContain('m8_police_arrive');
    expect(mm.hasCompletedMission('mission-08')).toBe(false);

    mm.notifyInteract('m8-police-done');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.hasCompletedMission('mission-08')).toBe(true);
    expect(collectibles.hasCollected('security-commendation')).toBe(true);
    expect(phone.hasMilestoneSent('m8-complete')).toBe(true);

    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-07');
  });
});
