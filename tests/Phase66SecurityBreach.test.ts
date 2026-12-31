import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SaveManager, SAVE_VERSION, type SaveStorage } from '../src/core/SaveManager';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { i18n } from '../src/i18n/LocalizationManager';
import { SECURITY_CAMERA_FEEDS } from '../src/interaction/ComputerInteraction';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { BreachIntruderSystem } from '../src/missions/BreachIntruderSystem';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';
import { HitscanSystem } from '../src/weapons/HitscanSystem';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

function createMemoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function setupM8Harness() {
  i18n.setLanguage('en');
  const assets = new AssetManager();
  const collision = new CollisionManager();
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const interactions = new InteractionManager(bus, collision);
  const world = new WorldManager(assets, collision, []);
  const handles = world.populateInteractions(interactions, dialogue, bus);
  const collectibles = new CollectibleManager(bus);
  const phone = new PhoneManager(bus, true);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
  mm.registerNpcs(handles.npcs);
  const breach = new BreachIntruderSystem(mm, world.palette, interactions, collision);
  mm.setDynamicMarkerResolver((obj) =>
    breach.getActiveTargetPosition(obj.dynamicTargetKey ?? ''),
  );
  mm.setDynamicStatusTextGetter((key) => breach.getStatusText(key));
  const hitscan = new HitscanSystem(collision);
  return {
    collision,
    bus,
    dialogue,
    interactions,
    handles,
    collectibles,
    phone,
    mm,
    breach,
    hitscan,
  };
}

describe('Phase 6.6 — M08: Security Breach & Versioned SaveManager', () => {
  it('activates M08 seamlessly after the Perfume Drawer with radio-only briefing, CCTV breach sweep (CAM 04 + CAM 02), and contextual NPC warnings', () => {
    const { mm, phone, dialogue, breach, handles } = setupM8Harness();
    expect(CAMPAIGN_MISSIONS[1].id).toBe('mission-08');

    // Start from Perfume Drawer (index 0) -> continue directly into M08 (index 1)
    mm.startCampaign(0);
    expect(mm.getActiveMission()?.id).toBe('mission-11');
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyInteract('m11-perfume-drawer');
    mm.update(1.6, new THREE.Vector3(-5.15, 0, 4.6)); // drawer slides open first
    dialogue.advance();
    expect(dialogue.choose('le-male-le-parfum')).toBe(true);
    while (dialogue.isActive()) dialogue.advance();
    // Stella goes in the staff fridge before the shift proper starts
    expect(mm.getActiveObjective()?.id).toBe('m11-put-stella-fridge');
    mm.notifyInteract('fridge-put-stella');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getStatus()).toBe('completed_screen');

    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-08');
    expect(mm.getActiveObjective()?.id).toBe('m8-cctv-sweep');

    // Single channel: radio dialogue only — no phone text, no incoming call
    expect(phone.getMessages('work').some((m) => m.textKey === 'm8.phone')).toBe(false);
    expect(phone.getActiveCall()).toBeNull();
    while (dialogue.isActive()) dialogue.advance();

    // Update breach system so intruders patrol in live CAM 04 (Warehouse) and CAM 02 (Parking Lot) fields
    breach.update(0.1, new THREE.Vector3(0, 0, 2.5));
    const [lookout, leader] = breach.getIntruders();
    expect(lookout.getWorldPosition().z).toBeLessThan(-18);
    expect(leader.getWorldPosition().z).toBeGreaterThan(40);
    expect(SECURITY_CAMERA_FEEDS[3].id).toBe('CAM 04');
    expect(SECURITY_CAMERA_FEEDS[1].id).toBe('CAM 02');

    // Unrelated cameras do not advance M08 sweep
    mm.notifyCameraInspected(0);
    mm.notifyCameraInspected(2);
    expect(mm.getActiveObjective()?.id).toBe('m8-cctv-sweep');

    // Inspect CAM 02 first -> 1/2, then CAM 04 -> 2/2 and complete
    mm.notifyCameraInspected(1);
    expect(mm.getSnapshot().progressText).toBe('1/2');
    expect(mm.getActiveObjective()?.id).toBe('m8-cctv-sweep');

    mm.notifyCameraInspected(3);
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-warehouse-breach');

    // Contextual employee dialogue overrides active during M08
    const yossi = handles.npcs.find((n) => n.id === 'employee-yossi')!;
    yossi.onInteract();
    expect(dialogue.getCurrentLine()?.textKey).toBe('m8.npc.yossi.1');
    while (dialogue.isActive()) dialogue.advance();
  });

  it('supports Warehouse + Floor 2 jammer interactions (ranged shot & [E]), collision-safe intruder movement, hitscan wall blocking, 3-hit surrender, loot recovery, and cleanup', () => {
    const { mm, dialogue, breach, hitscan, collision, handles, collectibles, phone } =
      setupM8Harness();
    mm.startCampaign(1);
    while (dialogue.isActive()) dialogue.advance();
    mm.notifyCameraInspected(3);
    mm.notifyCameraInspected(1);
    while (dialogue.isActive()) dialogue.advance();

    // Advance into Warehouse & verify junction box can be shot at clear line of sight
    breach.update(0.1, new THREE.Vector3(22.5, 0, -20.0));
    const junctionPos = new THREE.Vector3(22.5, 1.0, -25.0);
    const shotWh = hitscan.fireShot(
      new THREE.Vector3(22.5, 1.4, -20.5),
      junctionPos.clone().sub(new THREE.Vector3(22.5, 1.4, -20.5)).normalize(),
      new THREE.Vector3(22.5, 1.3, -20.5),
      handles.npcs,
      undefined,
      breach.getShootableTargets(),
    );
    expect(shotWh.hitType).toBe('target');
    expect(shotWh.targetId).toBe('m8-wh-junction');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-f2-trace');

    // Disable Floor 2 jammer via [E] interactable
    breach.update(0.1, new THREE.Vector3(33.6, 5.8, 3.0));
    const jammer = breach.getShootableTargets().find((t) => t.id === 'm8-f2-jammer') as unknown as {
      onInteract: () => void;
    };
    jammer.onInteract();
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-confront-intruders');

    // Simulate intruder patrol & evasion over 90 frames ensuring solid collision clearance
    const kfirParking = new THREE.Vector3(16.0, 0, 44.0);
    for (let i = 0; i < 90; i++) {
      breach.update(1 / 30, kfirParking);
    }
    const [lookout, leader] = breach.getIntruders();
    expect(collision.isPositionClear(lookout.getWorldPosition(), 0.36, 1.75)).toBe(true);
    expect(collision.isPositionClear(leader.getWorldPosition(), 0.36, 1.75)).toBe(true);

    // Wall occlusion test: shooting from inside Control Room toward Leader outside must hit wall first
    const wallShot = hitscan.fireShot(
      new THREE.Vector3(0, 1.4, 2.5),
      leader.getWorldCenter().clone().sub(new THREE.Vector3(0, 1.4, 2.5)).normalize(),
      new THREE.Vector3(0, 1.3, 2.5),
      handles.npcs,
      undefined,
      breach.getShootableTargets(),
      120,
    );
    expect(wallShot.hitType).toBe('world');
    expect(leader.isNeutralized()).toBe(false);

    // Shoot Lookout 3 times at clear range in Parking Lot -> surrenders (1/2)
    for (let h = 0; h < 3; h++) {
      const origin = lookout.getWorldPosition().clone().add(new THREE.Vector3(0, 1.4, -4.5));
      const dir = lookout.getWorldCenter().clone().sub(origin).normalize();
      const shot = hitscan.fireShot(
        origin,
        dir,
        origin,
        handles.npcs,
        undefined,
        breach.getShootableTargets(),
      );
      expect(shot.hitType).toBe('target');
      expect(shot.targetId).toBe('m8-intruder-lookout');
    }
    expect(lookout.isNeutralized()).toBe(true);
    expect(mm.getSnapshot().progressText).toBe('1/2');

    // Apprehend Leader up close with [E] alternative -> surrenders (2/2) -> advances to m8-secure-loot
    leader.onInteract();
    expect(leader.isNeutralized()).toBe(true);
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-secure-loot');

    // Collect stolen hardware duffel -> police pickup objective
    breach.update(0.1, new THREE.Vector3(24.2, 0, 45.2));
    mm.notifyInteract('m8-stolen-duffel');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m8-police-pickup');
    // Police collect both burglars -> completes M08 cleanly
    mm.notifyInteract('m8-police-done');
    while (dialogue.isActive()) dialogue.advance();

    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.hasCompletedMission('mission-08')).toBe(true);
    expect('money' in mm.getSnapshot()).toBe(false);
    expect(collectibles.hasCollected('security-commendation')).toBe(true);
    expect(phone.getMessages('shiran').some((m) => m.textKey === 'shiran.msg.m8')).toBe(true);

    // After closing completion screen, M08 intruders & van collider clean up completely
    mm.continueAfterCompletion();
    breach.update(0.1, kfirParking);
    expect(lookout.meshGroup.visible).toBe(false);
    expect(leader.meshGroup.visible).toBe(false);
    expect(collision.isPositionClear(new THREE.Vector3(24.0, 0, 48.0), 0.4, 1.7)).toBe(true);

    // Hebrew translation parity check
    i18n.setLanguage('he');
    expect(i18n.t('m8.title')).toBe('פריצת אבטחה');
    expect(i18n.t('item.security-commendation')).toBe('תג האבטחה הראשי של איקאה');
    i18n.setLanguage('en');
  });

  it('persists M08 progress, sub-targets, rewards, and intruder neutralizations safely across reloads without duplicating rewards', () => {
    const storage = createMemoryStorage();
    const saveManager = new SaveManager(storage);

    // Session 1: complete through M08 objective 4 with Lookout already surrendered
    const s1 = setupM8Harness();
    s1.mm.startCampaign(1); // Security Breach, Mission 2
    while (s1.dialogue.isActive()) s1.dialogue.advance();
    s1.mm.notifyCameraInspected(3);
    saveManager.save(
      s1.mm.exportSaveState({ m8NeutralizedIntruders: s1.breach.getNeutralizedIds() }),
    );

    const midSave = saveManager.load();
    expect(midSave).not.toBeNull();
    expect(midSave!.completedSubTargets).toContain('cam-3');

    // Session 2: reload from mid-CCTV sweep -> CAM 04 stays verified so only CAM 02 is needed
    const s2 = setupM8Harness();
    expect(s2.mm.restoreSaveState(midSave!)).toBe(true);
    expect(s2.mm.getActiveMission()?.id).toBe('mission-08');
    expect(s2.mm.getActiveObjective()?.id).toBe('m8-cctv-sweep');
    expect(s2.mm.getSnapshot().progressText).toBe('1/2');
    s2.mm.notifyCameraInspected(1);
    while (s2.dialogue.isActive()) s2.dialogue.advance();
    expect(s2.mm.getActiveObjective()?.id).toBe('m8-warehouse-breach');

    // Jump to confront, neutralize Lookout, complete M08, save, reload, and verify NO duplicate reward
    s2.mm.notifyInteract('m8-wh-junction');
    while (s2.dialogue.isActive()) s2.dialogue.advance();
    s2.mm.notifyInteract('m8-f2-jammer');
    while (s2.dialogue.isActive()) s2.dialogue.advance();
    s2.breach.update(0.1, new THREE.Vector3(24, 0, 44));
    s2.breach.getIntruders()[0].onInteract();
    expect(s2.breach.getNeutralizedIds()).toEqual(['m8-intruder-lookout']);

    saveManager.save(
      s2.mm.exportSaveState({ m8NeutralizedIntruders: s2.breach.getNeutralizedIds() }),
    );
    const confrontSave = saveManager.load()!;

    // Session 3: reload mid-confrontation restores surrendered Lookout
    const s3 = setupM8Harness();
    s3.mm.restoreSaveState(confrontSave);
    s3.breach.restoreNeutralizedIds(confrontSave.m8NeutralizedIntruders ?? []);
    expect(s3.breach.getStatusText('m8_intruders')).toBe('1/2');
    s3.breach.update(0.1, new THREE.Vector3(24, 0, 44));
    s3.breach.getIntruders()[1].onInteract();
    while (s3.dialogue.isActive()) s3.dialogue.advance();
    s3.mm.notifyInteract('m8-stolen-duffel');
    while (s3.dialogue.isActive()) s3.dialogue.advance();
    s3.mm.notifyInteract('m8-police-done');
    while (s3.dialogue.isActive()) s3.dialogue.advance();

    expect('money' in s3.mm.getSnapshot()).toBe(false);
    expect(s3.collectibles.hasCollected('security-commendation')).toBe(true);
    saveManager.save(s3.mm.exportSaveState());

    // Session 4: reload completed M08 state -> transitions cleanly into M07 Steak active without duplicating reward
    const s4 = setupM8Harness();
    s4.mm.restoreSaveState(saveManager.load()!);
    expect(s4.mm.getStatus()).toBe('active');
    expect(s4.mm.getActiveMission()?.id).toBe('mission-07');
    expect('money' in s4.mm.getSnapshot()).toBe(false);
    expect(s4.collectibles.hasCollected('security-commendation')).toBe(true);

    // Corrupt / incompatible version handling & clean Reset Campaign
    storage.setItem('kfir_last_shift_save_v1', JSON.stringify({ version: SAVE_VERSION + 99 }));
    expect(saveManager.load()).toBeNull();

    saveManager.clear();
    s4.mm.resetCampaign();
    expect(s4.mm.getActiveMission()?.id).toBe('mission-11');
    expect('money' in s4.mm.getSnapshot()).toBe(false);
    expect(s4.collectibles.hasCollected('security-commendation')).toBe(false);
  });
});
