import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { createNpcModel } from '../src/assets/characters/NpcModel';
import { createPalette } from '../src/assets/materials/Palette';
import { EMPLOYEE_NPCS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { CollisionManager } from '../src/world/CollisionManager';

describe('Chest Name Badge Configuration (Giant & Kfir)', () => {
  it('verifies Kfir chest badge displays "KFIR" by default and is configurable', () => {
    const assets = new AssetManager();
    const palette = createPalette(assets);
    const kfirRig = createKfirModel(palette);

    // Verify badge mesh on Kfir rig
    const badge = (kfirRig.badge ?? kfirRig.root.getObjectByName('KfirBadge')) as THREE.Mesh;
    expect(badge).toBeDefined();
    expect(badge.userData.badgeLabel).toBe('KFIR');
    expect(badge.userData.badgeText).toBe('KFIR');

    // Verify material
    expect(badge.material).toBe(palette.kfirBadge);
    const mat = badge.material as THREE.MeshStandardMaterial;
    expect(mat.userData.badgeLabel).toBe('KFIR');

    // Verify configurable options
    const customRig = createKfirModel(palette, { badgeLabel: 'COMMANDER' });
    const customBadge = (customRig.badge ?? customRig.root.getObjectByName('KfirBadge')) as THREE.Mesh;
    expect(customBadge.userData.badgeLabel).toBe('COMMANDER');
    expect((customBadge.material as THREE.MeshStandardMaterial).userData.badgeLabel).toBe('COMMANDER');
  });

  it('verifies Giant chest badge displays "GIANT" and uses Giant badge material', () => {
    const assets = new AssetManager();
    const palette = createPalette(assets);
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);

    const giantDef = EMPLOYEE_NPCS.find((npc) => npc.id === 'npc-giant');
    expect(giantDef).toBeDefined();
    expect(giantDef!.visual?.badgeLabel).toBe('GIANT');

    const giantNpc = new NPCInteraction(giantDef!, palette, collision, dialogue);
    const badge = giantNpc.meshGroup.getObjectByName('NpcSecurityBadge') as THREE.Mesh | undefined;

    expect(badge).toBeDefined();
    expect(badge!.userData.badgeLabel).toBe('GIANT');
    expect(badge!.userData.badgeText).toBe('GIANT');

    // Material check: must be palette.giantBadge and distinct from palette.kfirBadge
    expect(badge!.material).toBe(palette.giantBadge);
    expect(badge!.material).not.toBe(palette.kfirBadge);

    const mat = badge!.material as THREE.MeshStandardMaterial;
    expect(mat.userData.badgeLabel).toBe('GIANT');
  });

  it('verifies createNpcModel defaults security badge to "KFIR" and supports "GIANT"', () => {
    const assets = new AssetManager();
    const palette = createPalette(assets);

    // Default security uniform -> "KFIR"
    const defaultSecRig = createNpcModel(palette, { securityUniform: true });
    expect(defaultSecRig.badge).toBeDefined();
    expect(defaultSecRig.badge!.userData.badgeLabel).toBe('KFIR');
    expect(defaultSecRig.badge!.material).toBe(palette.kfirBadge);

    // Giant security uniform -> "GIANT"
    const giantRig = createNpcModel(palette, { securityUniform: true, badgeLabel: 'GIANT' });
    expect(giantRig.badge).toBeDefined();
    expect(giantRig.badge!.userData.badgeLabel).toBe('GIANT');
    expect(giantRig.badge!.material).toBe(palette.giantBadge);
  });

  it('renders "GIANT" and "KFIR" text onto canvas texture when canvas is available', () => {
    const filledTexts: string[] = [];

    const mockCtx = new Proxy(
      {
        fillStyle: '',
        strokeStyle: '',
        lineWidth: 1,
        font: '',
        textAlign: '',
        textBaseline: '',
        fillText: vi.fn((text: string) => {
          filledTexts.push(text);
        }),
      },
      {
        get(target, prop) {
          if (prop in target) {
            return (target as Record<string, unknown>)[prop as string];
          }
          return vi.fn();
        },
      },
    );

    const mockCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => mockCtx),
    };

    const originalDocument = globalThis.document;
    try {
      // Provide mock document to trigger canvas draw callback in AssetManager
      globalThis.document = {
        createElement: vi.fn((tag: string) => {
          if (tag === 'canvas') return mockCanvas;
          return {};
        }),
      } as unknown as Document;

      const assets = new AssetManager();
      const palette = createPalette(assets);

      expect(palette.kfirBadge).toBeDefined();
      expect(palette.giantBadge).toBeDefined();

      expect(filledTexts).toContain('KFIR');
      expect(filledTexts).toContain('GIANT');
    } finally {
      globalThis.document = originalDocument;
    }
  });
});
