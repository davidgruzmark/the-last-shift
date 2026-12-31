import * as THREE from 'three';
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { BeerCollection } from '../src/collectibles/BeerCollection';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import { TRANSLATIONS } from '../src/i18n/translations';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { DoorInteraction } from '../src/interaction/DoorInteraction';
import {
  FOOTBALL_OPPONENTS,
  FOOTBALL_PITCH_BOUNDS,
  FootballMiniGame,
  type FootballOpponentId,
} from '../src/minigames/FootballMiniGame';
import { SteakMiniGame } from '../src/minigames/SteakMiniGame';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { buildCourierLines, buildGiantRadioLines, buildWoltOrderLines } from '../src/missions/WoltBridge';
import {
  ControlRoomStaffingSystem,
  guardAmbientLines,
  SECURITY_ROSTER_DEFS,
} from '../src/npcs/ControlRoomStaffingSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { PhoneManager } from '../src/ui/PhoneManager';
import { buildControlRoom } from '../src/world/ControlRoomBuilder';
import { CollisionManager } from '../src/world/CollisionManager';

describe('Stream C — content, collectibles, minigames', () => {
  afterEach(() => i18n.setLanguage('en'));

  it('Maya & Dani dialogues no longer mention meatballs (EN+HE)', () => {
    for (const key of ['ambient.maya.3', 'ambient.danny.m3.1']) {
      expect(TRANSLATIONS.en[key].toLowerCase()).not.toContain('meatball');
      expect(TRANSLATIONS.he[key]).not.toContain('כדורי בשר');
    }
    expect(TRANSLATIONS.en['ambient.maya.3']).toContain('coffee cups');
    expect(TRANSLATIONS.he['ambient.danny.m3.1']).toContain('דלפק המסעדה');
  });

  it('ending says aura, not כבוד/RESPECT, and the final call card has no urgent-line subtitle', () => {
    expect(TRANSLATIONS.en['ending.respect']).toBe('AURA +1000');
    expect(TRANSLATIONS.he['ending.respect']).toBe('aura +1000');
    const endingUi = fs.readFileSync('src/ui/EndingUI.ts', 'utf8');
    expect(endingUi).not.toContain("i18n.t('call.ikeaSecurity.subtitle')");
  });

  it('Giant closes the Wolt radio beat with the Australia line (exact HE)', () => {
    const lines = buildGiantRadioLines();
    const last = lines[lines.length - 1];
    expect(last.textKey).toBe('m7.radioGiant.4');
    expect(last.speaker).toBe('THE GIANT');
    expect(last.channel).toBe('radio');
    expect(TRANSLATIONS.he['m7.radioGiant.4']).toBe('אם זה ממשיך ככה, אני עובר לאוסטרליה.');
    expect(TRANSLATIONS.en['m7.radioGiant.4']).toContain('Australia');
  });

  it('Wolt ordering flow is short and the shawarma is from הנכד של אברהם', () => {
    // Hungry 2 + radio 4 + order 3 (+1 choice response) + courier 4 clicks.
    expect(buildGiantRadioLines()).toHaveLength(4);
    expect(buildWoltOrderLines()).toHaveLength(3);
    expect(buildCourierLines()).toHaveLength(4);
    for (const key of ['m7.hungry.2', 'm7.radioGiant.1', 'm7.order.1']) {
      expect(TRANSLATIONS.he[key]).toContain('הנכד של אברהם');
      expect(TRANSLATIONS.en[key]).toContain('HaNekhed shel Avraham');
    }
    // The joke that lands stays, in both languages.
    expect(TRANSLATIONS.he['m7.radioGiant.2']).toContain('שווארמה כפולה, הרבה שום, בלי חמוצים');
    expect(TRANSLATIONS.en['m7.radioGiant.2']).toContain('Double shawarma, extra garlic, no pickles');
    // Trimmed lines are gone.
    for (const key of ['m7.hungry.3', 'm7.hungry.4', 'm7.order.done', 'm7.courier.5']) {
      expect(TRANSLATIONS.en[key]).toBeUndefined();
      expect(TRANSLATIONS.he[key]).toBeUndefined();
    }
  });

  it('Yossi ambient dialogue is about Barça, not forklifts', () => {
    const keys = [
      'ambient.yossi.1', 'ambient.yossi.2', 'ambient.yossi.3',
      'ambient.yossi.m2.1', 'ambient.yossi.m2.2',
      'ambient.yossi.m4.1', 'ambient.yossi.m4.2', 'ambient.yossi.m4.3',
    ];
    for (const key of keys) {
      expect(TRANSLATIONS.en[key].toLowerCase()).not.toContain('forklift');
      expect(TRANSLATIONS.he[key]).not.toContain('מלגז');
    }
    expect(TRANSLATIONS.en['ambient.yossi.1']).toContain('Barça');
    expect(TRANSLATIONS.he['ambient.yossi.1']).toContain('בארסה');
  });

  it('Omer/Avi lines swap with whoever is at Station B vs on break', () => {
    expect(guardAmbientLines('guard-avi', true)[0].textKey).toBe('ambient.avi.1');
    expect(guardAmbientLines('guard-avi', false)[0].textKey).toBe('ambient.avi.break.1');
    expect(guardAmbientLines('guard-omer', true)[0].textKey).toBe('ambient.omer.station.1');
    expect(guardAmbientLines('guard-omer', false)[0].textKey).toBe('ambient.omer.1');
    for (const key of [
      'ambient.avi.break.1', 'ambient.avi.break.2',
      'ambient.omer.station.1', 'ambient.omer.station.2',
    ]) {
      expect(TRANSLATIONS.en[key]).toBeTruthy();
      expect(TRANSLATIONS.he[key]).toBeTruthy();
    }

    // Integration: Avi starts seated at Station B, Omer on break; after a
    // physical rotation their spoken lines follow their new posts.
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const palette = createPalette(assets);
    const dialogue = new DialogueManager();
    buildControlRoom(assets, collision, palette);
    const staffDoor = DoorInteraction.createManualHinged(
      {
        id: 'staff-break-door',
        hingePos: new THREE.Vector3(-3.95, 0, 6.15),
        width: 1.85, height: 3.1, thickness: 0.14, axis: 'x',
        openAngle: -Math.PI * 0.48,
      },
      palette,
      collision,
    );
    const guards = SECURITY_ROSTER_DEFS.map(
      (def) => new NPCInteraction(def, palette, collision, dialogue),
    );
    const staffing = new ControlRoomStaffingSystem({
      guards, staffDoor, collision, dialogue, shiftDurationSec: 5,
    });
    const [avi, omer] = guards;
    avi.onInteract();
    expect(dialogue.getCurrentLine()?.textKey).toBe('ambient.avi.1');
    dialogue.close();
    omer.onInteract();
    expect(dialogue.getCurrentLine()?.textKey).toBe('ambient.omer.1');
    dialogue.close();

    staffing.triggerShiftChangeNow();
    const farPlayer = new THREE.Vector3(25, 0, 25);
    for (let step = 0; step < 900; step++) {
      staffing.update(0.05);
      staffDoor.update(0.05, farPlayer);
      guards.forEach((g) => g.update(0.05, farPlayer));
      if (staffing.getPhase() === 'staffed' && staffing.getActiveGuard()?.id === 'guard-omer') break;
    }
    expect(staffing.getActiveGuard()?.id).toBe('guard-omer');
    omer.onInteract();
    expect(dialogue.getCurrentLine()?.textKey).toBe('ambient.omer.station.1');
    dialogue.close();
    avi.onInteract();
    expect(dialogue.getCurrentLine()?.textKey).toBe('ambient.avi.break.1');
    dialogue.close();
  });

  it('football: opponent choice vs David/Mor/Lior; Goldstar only for beating Yossi', () => {
    expect(FOOTBALL_OPPONENTS.map((o) => o.id)).toEqual(['yossi', 'david', 'mor', 'lior']);

    const setup = () => {
      const palette = createPalette(new AssetManager());
      const bus = new EventBus<GameEvents>();
      const dialogue = new DialogueManager(bus);
      const phone = new PhoneManager(bus, false);
      const collectibles = new CollectibleManager(bus);
      const beers = new BeerCollection(collectibles, bus, null, null);
      const interactions = new InteractionManager(bus);
      const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
      const football = new FootballMiniGame(palette, interactions, mm, bus, undefined, {
        collectibles, phone, beers,
      });
      return { football, beers, collectibles };
    };
    const playerPos = new THREE.Vector3(
      FOOTBALL_PITCH_BOUNDS.centerX, 0, FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 1.8,
    );
    const winMatch = (football: FootballMiniGame, opponent: FootballOpponentId) => {
      football.openOpponentChoice();
      expect(football.isChoosingOpponent()).toBe(true);
      expect(football.getSnapshot().phase).toBe('choosing');
      football.startMatch(opponent);
      expect(football.getSnapshot().opponentId).toBe(opponent);
      expect(football.group.getObjectByName(`FootballOpponent_${opponent}`)!.visible).toBe(true);
      for (const other of FOOTBALL_OPPONENTS) {
        if (other.id !== opponent) {
          expect(football.group.getObjectByName(`FootballOpponent_${other.id}`)!.visible).toBe(false);
        }
      }
      for (let goal = 0; goal < 3; goal++) {
        football.ballPosition.set(
          FOOTBALL_PITCH_BOUNDS.centerX, 0.24, FOOTBALL_PITCH_BOUNDS.opponentGoalZ - 0.05,
        );
        football.ballVelocity.set(0, 0, -5);
        football.update(0.05, playerPos, new THREE.Vector3());
        if (football.getSnapshot().phase === 'goal_pause') {
          football.update(1.6, playerPos, new THREE.Vector3());
        }
      }
      expect(football.getSnapshot().phase).toBe('ended');
      expect(football.getSnapshot().winner).toBe('kfir');
    };

    for (const opponent of ['david', 'mor', 'lior'] as const) {
      const { football, beers } = setup();
      winMatch(football, opponent);
      expect(beers.hasBeer('beer-goldstar')).toBe(false);
    }

    const { football, beers, collectibles } = setup();
    // Cancelling the picker returns to freeplay without a match.
    football.openOpponentChoice();
    football.cancelOpponentChoice();
    expect(football.isChoosingOpponent()).toBe(false);
    expect(football.getSnapshot().mode).toBe('freeplay');

    winMatch(football, 'yossi');
    expect(beers.hasBeer('beer-goldstar')).toBe(true);
    expect(collectibles.hasCollected('personal-football')).toBe(true);
    // Rematch keeps the same opponent.
    football.restartMatch();
    expect(football.getSnapshot().opponentId).toBe('yossi');
  });

  it('steak: only flip + remove-from-heat timing scores the result', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const collectibles = new CollectibleManager(bus);
    const interactions = new InteractionManager(bus);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
    const steak = new SteakMiniGame(interactions, mm, bus, new CollisionManager(), collectibles);

    // No seasoning actions exist anymore.
    const asRecord = steak as unknown as Record<string, unknown>;
    expect(asRecord.addButter).toBeUndefined();
    expect(asRecord.addGarlic).toBeUndefined();
    expect(asRecord.addRosemary).toBeUndefined();
    const ui = fs.readFileSync('src/ui/SteakUI.ts', 'utf8');
    expect(ui).not.toContain('btn-steak-butter');
    expect(ui).not.toContain('btn-steak-garlic');
    expect(ui).not.toContain('btn-steak-rosemary');
    expect(ui).toContain('btn-steak-flip');
    expect(ui).toContain('btn-steak-serve');

    // Perfect: flip once, remove at Medium.
    steak.startSession();
    expect(steak.getSnapshot().targetDoneness).toBe('medium');
    for (let i = 0; i < 15; i++) steak.update(0.2);
    expect(steak.flip()).toBe(true);
    for (let i = 0; i < 12; i++) steak.update(0.2);
    expect(steak.removeFromHeat().won).toBe(true);

    // No flip at all loses even at the right temperature.
    steak.retry();
    for (let i = 0; i < 27; i++) steak.update(0.2);
    const noFlip = steak.removeFromHeat();
    expect(noFlip.doneness).toBe('medium');
    expect(noFlip.won).toBe(false);
    expect(noFlip.reasonKey).toBe('steak.result.unevenSear');

    // Too early loses on doneness.
    steak.retry();
    steak.flip();
    const early = steak.removeFromHeat();
    expect(early.won).toBe(false);
  });
});
