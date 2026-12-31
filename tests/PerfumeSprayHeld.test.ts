import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { createPalette } from '../src/assets/materials/Palette';
import { AssetManager } from '../src/core/AssetManager';
import {
  HeldPropController,
  PERFUME_SPRAY_TIMELINE,
  resolveHeldProp,
  type PerfumeSprayChoice,
} from '../src/player/HeldPropController';

/**
 * Regression guard for David's report: after picking a scent, no perfume
 * was visible at all — the bottle floated up inside the drawer behind the
 * dialogue camera and Kfir's hand stayed empty. The bottle must be in his
 * hand, raised to his neck, spraying visible mist, for BOTH choices.
 */
describe('perfume spray held prop', () => {
  it('perfume outranks radio, phone, bag and a drawn gun', () => {
    expect(
      resolveHeldProp({ perfume: true, radio: true, phone: true, bag: true, gunDrawn: true }),
    ).toBe('perfume');
    expect(
      resolveHeldProp({ perfume: false, radio: true, phone: true, bag: true, gunDrawn: true }),
    ).toBe('radio');
  });

  it.each(['acqua-di-gio', 'le-male-le-parfum'] as const)(
    '%s: bottle in hand, arm raised to neck, mist emitted on both presses',
    (choice: PerfumeSprayChoice) => {
      const palette = createPalette(new AssetManager());
      const rig = createKfirModel(palette);
      const held = new HeldPropController(rig);

      const dt = 1 / 60;
      let elapsed = 0;
      let peakAlive = 0;
      const step = (): void => {
        elapsed += dt;
        held.update(dt, 'perfume', false, { choice, elapsed });
        peakAlive = Math.max(peakAlive, held.getAlivePerfumeParticles());
      };

      // Reach phase: bottle already in his hand, no mist yet.
      while (elapsed < 0.5) step();
      expect(held.getCurrentProp()).toBe('perfume');
      expect(held.getPerfumeChoice()).toBe(choice);
      expect(held.isPropVisible('perfume')).toBe(true);
      expect(held.isPropVisible('radio')).toBe(false);
      expect(held.isPropVisible('phone')).toBe(false);
      expect(held.isPropVisible('bag')).toBe(false);
      expect(held.getAlivePerfumeParticles()).toBe(0);

      // Raised to the neck before the first press: right hand up beside
      // the neck/chest, out in front where the dialogue camera frames it.
      while (elapsed < PERFUME_SPRAY_TIMELINE.puffs[0] - 0.05) step();
      rig.root.updateMatrixWorld(true);
      const holder = rig.rightForearm.children.find(
        (c) => c.name === `kfir-held-perfume-${choice}`,
      );
      expect(holder).toBeDefined();
      expect(holder?.visible).toBe(true);
      const bottlePos = new THREE.Vector3();
      holder?.getWorldPosition(bottlePos);
      expect(bottlePos.y).toBeGreaterThan(1.25); // neck/chest height
      expect(bottlePos.y).toBeLessThan(1.6);
      expect(bottlePos.x).toBeLessThan(-0.25); // out to his right side
      expect(bottlePos.z).toBeGreaterThan(0.18); // in front of the chest
      expect(rig.rightArm.rotation.x).toBeLessThan(-0.6); // arm raised
      expect(rig.rightForearm.rotation.x).toBeLessThan(-1.2); // elbow folded up

      // First press emits a full mist puff.
      while (elapsed < PERFUME_SPRAY_TIMELINE.puffs[0] + 0.15) step();
      expect(held.getAlivePerfumeParticles()).toBeGreaterThan(120);

      // Second press emits another puff (fresh particles, not leftovers).
      while (elapsed < PERFUME_SPRAY_TIMELINE.puffs[1] + 0.15) step();
      expect(held.getAlivePerfumeParticles()).toBeGreaterThan(120);
      expect(peakAlive).toBeGreaterThan(150);
      expect(held.isPropVisible('perfume')).toBe(true);

      // Lowering phase: bottle still in hand until the scene ends.
      while (elapsed < PERFUME_SPRAY_TIMELINE.duration - 0.1) step();
      expect(held.isPropVisible('perfume')).toBe(true);

      // Scene over: prop released cleanly.
      held.update(dt, 'none');
      expect(held.getCurrentProp()).toBe('none');
      expect(held.isPropVisible('perfume')).toBe(false);
      expect(held.getPerfumeChoice()).toBeNull();
    },
  );
});
