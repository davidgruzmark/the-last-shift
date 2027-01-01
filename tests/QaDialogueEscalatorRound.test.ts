import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import { FRIEND_NPCS } from '../src/config/worldInteractions';
import { CinematicController } from '../src/game/CinematicController';
import { TRANSLATIONS } from '../src/i18n/translations';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { PlayerController } from '../src/player/PlayerController';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

/**
 * David's 2026-12-31 screenshot QA round:
 * - dialogue camera too close / inside walls / against Kfir's body
 * - dialogue counter reversed in Hebrew ("3 / 1")
 * - Stella dialogue line at the fridge take
 * - friend NPC freezing on the F2 escalator landing facing Kfir
 */
describe('QA round 2026-12-31: dialogue camera, counter, Stella line, escalator landing', () => {
  function makeCinematic(collision: CollisionManager) {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const camera = new ThirdPersonCamera(16 / 9, collision);
    const playerController = new PlayerController(
      new THREE.Vector3(0, 0, 0),
      collision,
      bus,
      1,
    );
    const cinematic = new CinematicController({
      thirdPersonCamera: camera,
      playerController,
      dialogue,
      collision,
      eventBus: bus,
    });
    return { bus, dialogue, playerController, cinematic };
  }

  it('NPC dialogue framing is a medium close-up and never parks against Kfir', () => {
    const collision = new CollisionManager();
    collision.addBox('floor-1', new THREE.Vector3(-100, -2, -100), new THREE.Vector3(100, 0, 100));
    const { playerController, cinematic } = makeCinematic(collision);

    // Lior at origin facing +Z; Kfir stands close in front of him (1.2m),
    // exactly the screenshot setup that put the camera on Kfir's chain.
    const liorPos = new THREE.Vector3(0, 0, 0);
    const kfirPos = new THREE.Vector3(0, 0, 1.2);
    playerController.position.copy(kfirPos);
    playerController.facingYaw = Math.PI;
    cinematic.registerSpeaker('LIOR', liorPos, 0, 1.56);

    const frame = cinematic.calculateDialogueCameraFrame('LIOR');
    // Medium close-up distance from the speaker, not inside his face.
    expect(frame.position.distanceTo(frame.lookAt)).toBeGreaterThanOrEqual(1.9);
    // Camera stays clear of Kfir's body.
    expect(
      Math.hypot(frame.position.x - kfirPos.x, frame.position.z - kfirPos.z),
    ).toBeGreaterThanOrEqual(1.8);
    // Still in front of Lior (he faces +Z).
    expect(frame.position.z).toBeGreaterThan(liorPos.z);
  });

  it('Kfir dialogue framing keeps medium close-up distance with a close partner', () => {
    const collision = new CollisionManager();
    collision.addBox('floor-1', new THREE.Vector3(-100, -2, -100), new THREE.Vector3(100, 0, 100));
    const { playerController, cinematic } = makeCinematic(collision);

    const kfirPos = new THREE.Vector3(0, 0, 0);
    const liorPos = new THREE.Vector3(0, 0, 1.2);
    playerController.position.copy(kfirPos);
    playerController.facingYaw = 0;
    cinematic.registerSpeaker('LIOR', liorPos, Math.PI, 1.56);
    cinematic.startDialogueCinematic('LIOR');

    const frame = cinematic.calculateDialogueCameraFrame('KFIR');
    expect(frame.position.distanceTo(frame.lookAt)).toBeGreaterThanOrEqual(1.9);
    expect(
      Math.hypot(frame.position.x - liorPos.x, frame.position.z - liorPos.z),
    ).toBeGreaterThanOrEqual(1.8);
  });

  it('speaker facing a close wall: camera swings aside instead of going through the wall', () => {
    const collision = new CollisionManager();
    collision.addBox('floor-1', new THREE.Vector3(-100, -2, -100), new THREE.Vector3(100, 0, 100));
    // Fridge/wall 0.45m in front of Kfir (he faces +Z into it).
    collision.addBox('fridge', new THREE.Vector3(-3, 0, 0.45), new THREE.Vector3(3, 3, 0.9));
    const { playerController, cinematic } = makeCinematic(collision);
    playerController.position.set(0, 0, 0);
    playerController.facingYaw = 0;

    const frame = cinematic.calculateDialogueCameraFrame('KFIR');
    // Not inside the wall box.
    const insideWall =
      frame.position.x > -3 &&
      frame.position.x < 3 &&
      frame.position.z > 0.45 &&
      frame.position.z < 0.9;
    expect(insideWall).toBe(false);
    // Still a usable framing distance with a clear view of Kfir.
    expect(frame.position.distanceTo(frame.lookAt)).toBeGreaterThanOrEqual(1.4);
    expect(collision.hasLineOfSight(frame.position, frame.lookAt)).toBe(true);
  });

  it('dialogue counter is forced LTR so Hebrew reads 1 / 3, not 3 / 1', () => {
    const css = fs.readFileSync(path.resolve('src/styles/main.css'), 'utf8');
    const block = css.match(/\.dialogue-progress\s*\{[^}]*\}/)?.[0] ?? '';
    expect(block).toContain('direction: ltr');
    expect(block).toContain('unicode-bidi: isolate');
    const ui = fs.readFileSync(path.resolve('src/ui/InteractionUI.ts'), 'utf8');
    expect(ui).toContain('id="dialogue-progress" dir="ltr"');
  });

  it('Jimmy Choo line keeps its final period in Hebrew and English', () => {
    expect(TRANSLATIONS.he['m0.return.2']).toBe(
      'שוב ה-Jimmy Choo הזה… אולי החלאות האלה בעצם עשו לו טובה.',
    );
    expect(TRANSLATIONS.he['m0.return.2'].endsWith('.')).toBe(true);
    expect(TRANSLATIONS.en['m0.return.2'].endsWith('.')).toBe(true);
  });

  it('no dialogue calls attention to the Stella at the fridge take', () => {
    for (const lang of ['he', 'en'] as const) {
      expect(TRANSLATIONS[lang]['m9.stella.take.1']).not.toMatch(/Stella|סטלה|beer|בירה/i);
      expect(TRANSLATIONS[lang]['m9.stella.have.1']).not.toMatch(/Stella|סטלה|beer|בירה/i);
    }
  });

  it('friend on the F2 escalator landing keeps walking instead of freezing facing Kfir', () => {
    const collision = new CollisionManager();
    const world = new WorldManager(new AssetManager(), collision, []);
    const dialogue = new DialogueManager(new EventBus<GameEvents>());
    const liorDef = FRIEND_NPCS.find((f) => f.id === 'friend-lior')!;
    const lior = new NPCInteraction(liorDef, world.palette, collision, dialogue);

    // Just rode up: standing at the top landing clear point.
    lior.setPositionImmediate(new THREE.Vector3(21.6, 5.8, 0.4), Math.PI);
    expect(lior.isInEscalatorTransit()).toBe(true);
    expect(lior.sendRoamTo('f2-living')).toBe(true);

    // Kfir stands still 1.8m away, inside the old freeze radius (2.6m).
    const player = new THREE.Vector3(21.6, 5.8, 2.2);
    let leftLandingAt = -1;
    for (let frame = 0; frame < 30 * 10; frame++) {
      lior.update(1 / 30, player, [lior]);
      if (!lior.isInEscalatorTransit()) {
        leftLandingAt = frame / 30;
        break;
      }
    }
    expect(leftLandingAt).toBeGreaterThanOrEqual(0);
    expect(leftLandingAt).toBeLessThan(8);
  });

  it('friends cannot start a chat on an escalator landing', () => {
    const collision = new CollisionManager();
    const world = new WorldManager(new AssetManager(), collision, []);
    const dialogue = new DialogueManager(new EventBus<GameEvents>());
    const friends = FRIEND_NPCS.map(
      (def) => new NPCInteraction(def, world.palette, collision, dialogue),
    );
    const [a, b] = friends;
    a.setPositionImmediate(new THREE.Vector3(21.6, 5.8, 0.4), 0);
    b.setPositionImmediate(new THREE.Vector3(24.4, 5.8, 0.4), 0);
    expect(a.tryStartFriendChat(b)).toBe(false);
  });
});

describe('QA round 2026-12-31: cafeteria chair + pistol while seated', () => {
  it('chair seat points sit on real chairs facing their tables', () => {
    const engine = fs.readFileSync(path.resolve('src/game/GameEngine.ts'), 'utf8');
    // South-east chair of restaurant table 1 (chairs at table.x +/- 0.45).
    expect(engine).toContain("position: new THREE.Vector3(34.45, 5.8, -7.52)");
    // Staff lunch chair: backrest on +x, table to the west -> face -x.
    expect(engine).toMatch(
      /chair-f2-staff-lunch',\s+position: new THREE\.Vector3\(33\.4, 5\.8, -1\.35\),\s+floor: 2,\s+facingYaw: -Math\.PI \/ 2/,
    );
    // Sitting holsters the pistol, and weapon input is blocked while seated.
    expect(engine).toContain('this.weaponController.forceHolster();\n          this.playerController.setSeated(true');
    expect(engine).toContain('this.playerController.isSeated() ||\n        this.footballMiniGame.isMatchActive()');
  });
});
