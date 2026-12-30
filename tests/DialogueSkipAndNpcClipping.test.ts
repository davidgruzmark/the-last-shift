import * as THREE from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import { EMPLOYEE_NPCS, FRIEND_NPCS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InputManager } from '../src/core/InputManager';
import { CinematicController } from '../src/game/CinematicController';
import { i18n } from '../src/i18n/LocalizationManager';
import { CustomerAISystem } from '../src/npcs/CustomerAI';
import {
  DEFAULT_DIALOGUE_CLEARANCE_RADIUS,
  DialogueManager,
  type DialogueClearanceZone,
} from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { PlayerController } from '../src/player/PlayerController';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

describe('Dialogue KeyE Single-Step Advancement & NPC Separation / Clearance Regression', () => {
  beforeEach(() => {
    i18n.setLanguage('en');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    i18n.setLanguage('en');
  });

  describe('1. Pressing E advances strictly one dialogue line (1/3 -> 2/3 Kfir -> 3/3 -> close)', () => {
    it('advances Lior and Danny 3-line dialogues 1/3 -> 2/3 (Kfir) -> 3/3 -> close without skipping on KeyE', () => {
      const winListeners = new Map<string, Array<(e: unknown) => void>>();
      const docListeners = new Map<string, Array<(e: unknown) => void>>();
      const elListeners = new Map<string, Array<(e: unknown) => void>>();

      const prevWindow = (globalThis as Record<string, unknown>).window;
      const prevDocument = (globalThis as Record<string, unknown>).document;
      const prevHtmlEl = (globalThis as Record<string, unknown>).HTMLElement;

      class FakeHTMLElement {
        closest() {
          return null;
        }
        isContentEditable = false;
      }

      (globalThis as Record<string, unknown>).HTMLElement = FakeHTMLElement;
      (globalThis as Record<string, unknown>).window = {
        addEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = winListeners.get(ev) ?? [];
          list.push(fn);
          winListeners.set(ev, list);
        },
        removeEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = winListeners.get(ev) ?? [];
          winListeners.set(
            ev,
            list.filter((item) => item !== fn),
          );
        },
      };
      (globalThis as Record<string, unknown>).document = {
        pointerLockElement: null,
        addEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = docListeners.get(ev) ?? [];
          list.push(fn);
          docListeners.set(ev, list);
        },
        removeEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = docListeners.get(ev) ?? [];
          docListeners.set(
            ev,
            list.filter((item) => item !== fn),
          );
        },
      };

      const mockTarget = {
        addEventListener: (ev: string, fn: (e: unknown) => void) => {
          const list = elListeners.get(ev) ?? [];
          list.push(fn);
          elListeners.set(ev, list);
        },
        removeEventListener: () => {},
      } as unknown as HTMLElement;

      let nowMs = 1000;
      vi.spyOn(performance, 'now').mockImplementation(() => nowMs);

      const bus = new EventBus<GameEvents>();
      const collision = new CollisionManager();
      collision.addBox('floor-1', new THREE.Vector3(-100, -2, -100), new THREE.Vector3(100, 0, 100));
      const dialogue = new DialogueManager(bus);
      const camera = new ThirdPersonCamera(16 / 9, collision);
      const playerController = new PlayerController(new THREE.Vector3(16, 0, 14), collision, bus, 1);

      // Instantiate CinematicController BEFORE GameEngine's input:interact handler (real startup order)
      const cinematic = new CinematicController({
        thirdPersonCamera: camera,
        playerController,
        dialogue,
        collision,
        eventBus: bus,
      });

      // Mirror GameEngine's single input:interact router & debounce
      let lastDialogueKeyAdvanceMs = 0;
      bus.on('dialogue:changed', ({ active, index }) => {
        if (active && index === 0) {
          lastDialogueKeyAdvanceMs = performance.now();
        }
      });
      bus.on('input:interact', () => {
        if (cinematic.isCutsceneActive()) {
          cinematic.skipOrAdvance();
          return;
        }
        if (dialogue.isActive()) {
          const now = performance.now();
          if (now - lastDialogueKeyAdvanceMs < 180) return;
          lastDialogueKeyAdvanceMs = now;
          if (!cinematic.skipOrAdvance()) {
            dialogue.advance();
          }
        }
      });

      const input = new InputManager(mockTarget, bus);

      const pressE = () => {
        for (const fn of winListeners.get('keydown') ?? []) {
          fn({ code: 'KeyE', repeat: false, target: null, preventDefault: () => {} });
        }
        for (const fn of winListeners.get('keyup') ?? []) {
          fn({ code: 'KeyE', repeat: false, target: null, preventDefault: () => {} });
        }
      };

      try {
        const liorDef = FRIEND_NPCS.find((n) => n.id === 'friend-lior')!;
        const dannyDef = EMPLOYEE_NPCS.find((n) => n.id === 'employee-danny')!;

        for (const npcDef of [liorDef, dannyDef]) {
          expect(npcDef.lines.length).toBeGreaterThanOrEqual(3);
          dialogue.start(npcDef.name, npcDef.lines);

          // Line 1/3: NPC opens
          expect(dialogue.isActive()).toBe(true);
          expect(dialogue.getState().index).toBe(0);
          expect(dialogue.getState().total).toBe(npcDef.lines.length);

          // Press E after reading line 1 -> MUST land on line 2/3 (Kfir), NEVER skip to 3/3!
          nowMs += 400;
          pressE();
          expect(dialogue.isActive()).toBe(true);
          expect(dialogue.getState().index).toBe(1);
          expect(dialogue.getCurrentLine()?.speaker.toUpperCase()).toContain('KFIR');

          // Press E after reading Kfir's line -> MUST land on line 3/3
          nowMs += 400;
          pressE();
          expect(dialogue.isActive()).toBe(true);
          expect(dialogue.getState().index).toBe(2);

          // Press E on final line -> closes cleanly
          nowMs += 400;
          pressE();
          expect(dialogue.isActive()).toBe(false);
        }
      } finally {
        input.dispose();
        (globalThis as Record<string, unknown>).window = prevWindow;
        (globalThis as Record<string, unknown>).document = prevDocument;
        (globalThis as Record<string, unknown>).HTMLElement = prevHtmlEl;
      }
    });
  });

  describe('2. NPC-to-NPC separation & dialogue clearance zone (~1.8m)', () => {
    it('prevents roaming shoppers from walking into or overlapping stationary Lior NPC', () => {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const bus = new EventBus<GameEvents>();
      const dialogue = new DialogueManager(bus);
      const customerAI = new CustomerAISystem(world.palette, collision);

      const liorDef = FRIEND_NPCS.find((f) => f.id === 'friend-lior')!;
      const liorNpc = new NPCInteraction(liorDef, world.palette, collision, dialogue);

      // Place Lior directly on cust-f1-west-cart's straight walkway between [17.6, -10.5] and [17.6, 2.5]
      const blockerPos = new THREE.Vector3(17.6, 0, -6.5);
      liorNpc.setPositionImmediate(blockerPos, Math.PI);

      const farKfir = new THREE.Vector3(5, 0, 5);
      let minSeenDist = Infinity;

      for (let i = 0; i < 240; i++) {
        customerAI.update(1 / 30, farKfir, 1, [liorNpc]);
        for (const cust of customerAI.getCustomerStates()) {
          if (cust.floor !== 1) continue;
          const dist = Math.hypot(
            cust.position.x - blockerPos.x,
            cust.position.z - blockerPos.z,
          );
          if (dist < minSeenDist) minSeenDist = dist;
        }
      }

      // Shopper must never clip/overlap into Lior's mesh (combined radii ~0.72m)
      expect(minSeenDist).toBeGreaterThanOrEqual(0.72);
    });

    it('clears bystander shoppers outside ~1.8m of both active speaker and Kfir on dialogue start and keeps them outside during dialogue', () => {
      const assets = new AssetManager();
      const collision = new CollisionManager();
      const world = new WorldManager(assets, collision, []);
      const bus = new EventBus<GameEvents>();
      const dialogue = new DialogueManager(bus);
      const customerAI = new CustomerAISystem(world.palette, collision);

      const liorDef = FRIEND_NPCS.find((f) => f.id === 'friend-lior')!;
      const liorNpc = new NPCInteraction(liorDef, world.palette, collision, dialogue);

      // Locate cust-f1-east-browse (starts at [32.4, 5.2], Floor 1 open walkway)
      const shopperBefore = customerAI
        .getCustomerStates()
        .find((s) => s.id === 'cust-f1-east-browse')!;
      expect(shopperBefore).toBeDefined();

      // Place Lior right on top of the shopper (0.2m away) and Kfir facing Lior (1.4m away)
      const liorPos = new THREE.Vector3(shopperBefore.position.x, 0, shopperBefore.position.z + 0.2);
      const kfirPos = new THREE.Vector3(shopperBefore.position.x, 0, shopperBefore.position.z - 1.4);
      liorNpc.setPositionImmediate(liorPos, Math.PI);

      const clearance: DialogueClearanceZone = {
        floor: 1,
        centers: [kfirPos, liorPos],
        radius: DEFAULT_DIALOGUE_CLEARANCE_RADIUS,
        activeSpeakerId: liorNpc.id,
        activeSpeakerName: liorNpc.getNpcName(),
      };

      // Dialogue starts: immediate overlap relief
      customerAI.clearBystandersFromDialogue(clearance);
      const shopperAfterStart = customerAI
        .getCustomerStates()
        .find((s) => s.id === 'cust-f1-east-browse')!;
      expect(
        Math.hypot(
          shopperAfterStart.position.x - liorPos.x,
          shopperAfterStart.position.z - liorPos.z,
        ),
      ).toBeGreaterThan(0.75);

      // Step ~1.5s while dialogue is active: bystander smoothly clears outside ~1.8m of BOTH Lior and Kfir
      for (let i = 0; i < 45; i++) {
        customerAI.update(1 / 30, kfirPos, 1, [liorNpc], clearance);
      }

      const shopperCleared = customerAI
        .getCustomerStates()
        .find((s) => s.id === 'cust-f1-east-browse')!;
      const distToLior = Math.hypot(
        shopperCleared.position.x - liorPos.x,
        shopperCleared.position.z - liorPos.z,
      );
      const distToKfir = Math.hypot(
        shopperCleared.position.x - kfirPos.x,
        shopperCleared.position.z - kfirPos.z,
      );
      expect(distToLior).toBeGreaterThanOrEqual(DEFAULT_DIALOGUE_CLEARANCE_RADIUS - 0.05);
      expect(distToKfir).toBeGreaterThanOrEqual(DEFAULT_DIALOGUE_CLEARANCE_RADIUS - 0.05);

      // Continue stepping ~4s while dialogue stays active: NO Floor 1 shopper enters the clearance zone
      for (let i = 0; i < 120; i++) {
        customerAI.update(1 / 30, kfirPos, 1, [liorNpc], clearance);
        for (const cust of customerAI.getCustomerStates()) {
          if (cust.floor !== 1 || cust.seated || cust.escalatorPhase !== 'none') continue;
          expect(
            Math.hypot(cust.position.x - liorPos.x, cust.position.z - liorPos.z),
          ).toBeGreaterThanOrEqual(DEFAULT_DIALOGUE_CLEARANCE_RADIUS - 0.05);
          expect(
            Math.hypot(cust.position.x - kfirPos.x, cust.position.z - kfirPos.z),
          ).toBeGreaterThanOrEqual(DEFAULT_DIALOGUE_CLEARANCE_RADIUS - 0.05);
        }
      }
    });

    it('clears bystander NPCInteraction out of the 1.8m dialogue zone while keeping active speaker in place', () => {
      const collision = new CollisionManager();
      collision.addBox('floor-1', new THREE.Vector3(-100, -2, -100), new THREE.Vector3(100, 0, 100));
      const palette = createPalette(new AssetManager());
      const bus = new EventBus<GameEvents>();
      const dialogue = new DialogueManager(bus);

      const liorDef = FRIEND_NPCS.find((f) => f.id === 'friend-lior')!;
      const morDef = FRIEND_NPCS.find((f) => f.id === 'friend-mor')!;

      const liorNpc = new NPCInteraction(liorDef, palette, collision, dialogue);
      const morNpc = new NPCInteraction(
        { ...morDef, floor: 1, position: new THREE.Vector3(24.2, 0, 12.2) },
        palette,
        collision,
        dialogue,
      );

      const liorPos = new THREE.Vector3(24.0, 0, 13.0);
      const kfirPos = new THREE.Vector3(24.0, 0, 11.4);
      liorNpc.setPositionImmediate(liorPos, Math.PI);

      const clearance: DialogueClearanceZone = {
        floor: 1,
        centers: [kfirPos, liorPos],
        radius: DEFAULT_DIALOGUE_CLEARANCE_RADIUS,
        activeSpeakerId: liorNpc.id,
        activeSpeakerName: liorNpc.getNpcName(),
      };

      liorNpc.clearFromDialogueZone(clearance);
      morNpc.clearFromDialogueZone(clearance);

      for (let i = 0; i < 45; i++) {
        liorNpc.update(1 / 30, kfirPos, [liorNpc, morNpc], clearance);
        morNpc.update(1 / 30, kfirPos, [liorNpc, morNpc], clearance);
      }

      // Active speaker (Lior) stays put
      expect(liorNpc.getWorldPosition().distanceTo(liorPos)).toBeLessThan(0.05);

      // Bystander (Mor) smoothly stepped outside ~1.8m of both Lior and Kfir
      const morPos = morNpc.getWorldPosition();
      expect(Math.hypot(morPos.x - liorPos.x, morPos.z - liorPos.z)).toBeGreaterThanOrEqual(
        DEFAULT_DIALOGUE_CLEARANCE_RADIUS - 0.05,
      );
      expect(Math.hypot(morPos.x - kfirPos.x, morPos.z - kfirPos.z)).toBeGreaterThanOrEqual(
        DEFAULT_DIALOGUE_CLEARANCE_RADIUS - 0.05,
      );
    });
  });
});
