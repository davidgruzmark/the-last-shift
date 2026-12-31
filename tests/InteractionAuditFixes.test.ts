import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { createPalette } from '../src/assets/materials/Palette';
import { ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import { EMPLOYEE_NPCS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { CinematicController } from '../src/game/CinematicController';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { ControlRoomStaffingSystem, SECURITY_ROSTER_DEFS } from '../src/npcs/ControlRoomStaffingSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { PlayerController } from '../src/player/PlayerController';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import {
  RESTROOM_CLEANER_POS,
  RESTROOM_CLEANER_YAW,
  setupRestroomInteractions,
} from '../src/world/RestroomBuilder';
import { WorldManager } from '../src/world/WorldManager';

describe('Interaction, Dialogue, Camera & Mission Audit Regression Suite', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('allows interacting with seated Avi at Station B without ctrl-chair-b blocking line of sight', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    new ControlRoomStaffingSystem({
      guards: handles.staffGuards,
      staffDoor: handles.staffDoor,
      collision,
      dialogue,
    });

    const avi = handles.staffGuards.find((g) => g.id === 'guard-avi')!;
    expect(avi.colliderIds).toContain('ctrl-chair-b');

    const behindAvi = new THREE.Vector3(1.35, 0, -1.05);
    interactions.update(0.016, behindAvi, Math.PI, true, undefined, {
      committedFloor: 1,
      onTransition: false,
      lastGroundedPos: behindAvi,
      lastGroundedFloor: 1,
      supportingSurfaceId: 'ctrl-floor',
    });

    expect(interactions.getActiveTarget()?.id).toBe('guard-avi');
  });

  it('preserves lowercase mixed-script Giant name in Hebrew prompts ("ה-giant")', () => {
    const palette = createPalette(new AssetManager());
    const collision = new CollisionManager();
    const dialogue = new DialogueManager();
    const giantDef = EMPLOYEE_NPCS.find((n) => n.id === 'npc-giant')!;
    const giant = new NPCInteraction(giantDef, palette, collision, dialogue);

    i18n.setLanguage('he');
    expect(giant.getPromptText()).toBe('לחץ E לדבר עם ה-giant');
  });

  it('assigns individual chest badges to named employees and security guards instead of KFIR', () => {
    const palette = createPalette(new AssetManager());
    const collision = new CollisionManager();
    const dialogue = new DialogueManager();

    const expected: Record<string, string> = {
      'employee-danny': 'DANNY',
      'employee-maya': 'MAYA',
      'employee-yossi': 'YOSSI',
      'npc-giant': 'GIANT',
      'employee-noa': 'CASHIER',
      'guard-avi': 'AVI',
      'guard-omer': 'OMER',
    };

    for (const def of [...EMPLOYEE_NPCS, ...SECURITY_ROSTER_DEFS]) {
      const npc = new NPCInteraction(def, palette, collision, dialogue);
      const badge =
        (npc.meshGroup.getObjectByName('NpcSecurityBadge') ??
          npc.meshGroup.getObjectByName('NpcBadge')) as THREE.Mesh | undefined;
      expect(badge).toBeDefined();
      const mat = badge!.material as THREE.MeshStandardMaterial;
      expect(mat.userData.badgeLabel).toBe(expected[def.id]);
    }
  });

  it('keeps the cashier pinned behind the restaurant counter during dialogue clearance', () => {
    const palette = createPalette(new AssetManager());
    const collision = new CollisionManager();
    const dialogue = new DialogueManager();
    const noaDef = EMPLOYEE_NPCS.find((n) => n.id === 'employee-noa')!;
    const noa = new NPCInteraction(noaDef, palette, collision, dialogue);
    const home = noa.getWorldPosition().clone();
    expect(home.z).toBeLessThan(-12.7); // behind the counter

    // A dialogue clearance zone right on top of her must not shove her out.
    noa.clearFromDialogueZone({
      floor: 2,
      centers: [home.clone(), new THREE.Vector3(37.6, 5.8, -11.4)],
      radius: 1.8,
      activeSpeakerName: 'KFIR',
    });
    noa.update(0.5, new THREE.Vector3(37.6, 5.8, -11.0), [], {
      floor: 2,
      centers: [home.clone()],
      radius: 1.8,
      activeSpeakerName: 'KFIR',
    });
    expect(noa.getWorldPosition().distanceTo(home)).toBeLessThan(0.01);
  });

  it('preserves active M07 completion dialogue (and its onClose callback) when Steak Eating Cutscene enters sit_and_eat', () => {
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const camera = new ThirdPersonCamera(16 / 9, collision);
    const player = new PlayerController(new THREE.Vector3(41.8, 5.8, -9.8), collision, bus, 2);
    const scene = new THREE.Scene();
    const kfirRig = createKfirModel(createPalette(new AssetManager()));
    const cinematic = new CinematicController({
      thirdPersonCamera: camera,
      playerController: player,
      dialogue,
      collision,
      eventBus: bus,
      scene,
      kfirRig,
    });

    let completionFired = false;
    dialogue.start(
      'KFIR',
      [
        { speaker: 'KFIR', speakerKey: 'speaker.KFIR', text: 'Line 1', textKey: 'm7.done.1' },
        { speaker: 'SHIFT MANAGER', speakerKey: 'speaker.SHIFT MANAGER', text: 'Line 2', textKey: 'm7.done.2' },
      ],
      () => {
        completionFired = true;
      },
    );

    cinematic.startSteakEatingCutscene();
    // Advance past celebrate (1.2s) -> sit_and_eat must NOT overwrite the 2-line completion dialogue!
    cinematic.update(1.3);
    expect(cinematic.getCutscenePhase()).toBe('sit_and_eat');
    expect(dialogue.getState().total).toBe(2);
    expect(completionFired).toBe(false);

    // Advance both lines -> closes dialogue and triggers M07 completion callback cleanly
    cinematic.skipOrAdvance();
    expect(dialogue.getState().index).toBe(1);
    cinematic.skipOrAdvance();
    expect(completionFired).toBe(true);
    expect(cinematic.getCutscenePhase()).toBe('stand_up');
  });

  it('does not re-emit cinematic:stateChanged on every dialogue line advance', () => {
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const camera = new ThirdPersonCamera(16 / 9, collision);
    const player = new PlayerController(new THREE.Vector3(0, 0, 0), collision, bus, 1);
    new CinematicController({
      thirdPersonCamera: camera,
      playerController: player,
      dialogue,
      collision,
      eventBus: bus,
    });

    let activeEmitCount = 0;
    bus.on('cinematic:stateChanged', ({ active }) => {
      if (active) activeEmitCount += 1;
    });

    dialogue.start('Omer', [
      { speaker: 'OMER', text: 'Line 1' },
      { speaker: 'KFIR', text: 'Line 2' },
      { speaker: 'OMER', text: 'Line 3' },
    ]);
    dialogue.advance();
    dialogue.advance();
    expect(activeEmitCount).toBe(1);
  });

  it('faces Kfir North toward the mirror during restroom hand-wash and registers Cleaner with RESTROOM_CLEANER_YAW', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus);
    const egg = setupRestroomInteractions(interactions, dialogue, bus);

    const pos = new THREE.Vector3(40.75, 5.8, 17.15);
    egg.update(pos, 2, 0.016);
    egg.toggleDoor();
    for (let i = 0; i < 60 && egg.getStallState() !== 'occupied'; i++) {
      egg.update(pos, 2, 0.05);
    }
    for (let i = 0; i < 200 && egg.isFartShockActive(); i++) egg.update(pos, 2, 0.05);
    egg.requestExit();
    for (let i = 0; i < 60 && egg.getStallState() !== 'closed'; i++) {
      egg.update(pos, 2, 0.05);
    }
    for (let i = 0; i < 100 && !dialogue.isActive(); i++) {
      egg.update(pos, 2, 0.05);
    }

    expect(egg.getPlayerFacingYaw()).toBeCloseTo(Math.PI, 4);
    expect(egg.isPostExitDialoguePhase()).toBe(true);
    const cleanerTarget = dialogue.getSpeakerTarget('RUSSIAN CLEANER');
    expect(cleanerTarget?.position.distanceTo(RESTROOM_CLEANER_POS)).toBeLessThan(0.01);
    expect(cleanerTarget?.facingYaw).toBeCloseTo(RESTROOM_CLEANER_YAW, 4);
    egg.dispose();
  });

  it('gives M07 Omer the hungry talk, then a 2-line contextual exchange', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, true);
    const collision = new CollisionManager();
    const palette = createPalette(new AssetManager());
    const omer = new NPCInteraction(
      SECURITY_ROSTER_DEFS.find((g) => g.id === 'guard-omer')!,
      palette,
      collision,
      dialogue,
    );
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone);
    mm.registerNpcs([omer]);
    mm.startCampaign(2); // mission-07

    // Hungry talk objective: 2 lines, advances to the Giant radio call
    omer.onInteract();
    expect(dialogue.getState().total).toBe(2);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.hungry.1');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-radio-giant');

    // Contextual 2-line exchange while the Wolt order is in flight
    omer.onInteract();
    expect(dialogue.getState().total).toBe(2);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.npc.omer.1');
    dialogue.advance();
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.textKey).toBe('m7.npc.omer.2');
    dialogue.advance();
    expect(dialogue.isActive()).toBe(false);
  });
});
