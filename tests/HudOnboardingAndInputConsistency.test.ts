import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { sfx } from '../src/audio/SoundEffects';
import { ThirdPersonCamera } from '../src/camera/ThirdPersonCamera';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { PerfumeCollection } from '../src/collectibles/PerfumeCollection';
import { WATCH_CATALOG, WatchCollection } from '../src/collectibles/WatchCollection';
import { WorldCollectionProps } from '../src/collectibles/WorldCollectionProps';
import { COLLECTIBLE_DEFS } from '../src/config/worldInteractions';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import {
  CONTROL_REFERENCE_ROWS,
  formatKeycapsHtml,
  getContextualControlHints,
  parseInteractionPrompt,
} from '../src/core/InputBindings';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { OnboardingUI } from '../src/ui/OnboardingUI';
import { CollisionManager } from '../src/world/CollisionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

function createOnboardingMockDom() {
  let lastInnerHtml = '';
  const langListeners = new Map<string, () => void>();
  let clockInListener: ((e: unknown) => void) | undefined;

  const overlayClassSet = new Set<string>();
  const overlayEl = {
    classList: {
      add: (c: string) => overlayClassSet.add(c),
      remove: (c: string) => overlayClassSet.delete(c),
      contains: (c: string) => overlayClassSet.has(c),
    },
  };

  const makeContainer = () => {
    const el = {
      id: '',
      get innerHTML() {
        return lastInnerHtml;
      },
      set innerHTML(html: string) {
        lastInnerHtml = html;
        if (/id="onboarding-overlay"\s+class="onboarding-overlay\s+hidden"/.test(html)) {
          overlayClassSet.add('hidden');
        } else {
          overlayClassSet.delete('hidden');
        }
        langListeners.clear();
        clockInListener = undefined;
      },
      appendChild: () => {},
      remove: () => {},
      querySelector: (sel: string) => {
        if (sel === '#onboarding-overlay') return overlayEl;
        if (sel === '#btn-clock-in') {
          return {
            addEventListener: (_ev: string, fn: (e: unknown) => void) => {
              clockInListener = fn;
            },
            blur: () => {},
          };
        }
        return null;
      },
      querySelectorAll: (sel: string) => {
        if (sel === '[data-onboard-lang]') {
          return ['en', 'he'].map((code) => ({
            dataset: { onboardLang: code },
            addEventListener: (_ev: string, fn: (e: unknown) => void) => {
              langListeners.set(code, () => fn({ currentTarget: { blur: () => {} } }));
            },
          }));
        }
        return [];
      },
    };
    return el;
  };

  const createdContainers: ReturnType<typeof makeContainer>[] = [];
  const origDocument = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    createElement: () => {
      const c = makeContainer();
      createdContainers.push(c);
      return c;
    },
  };

  const hudRoot = makeContainer() as unknown as HTMLElement;
  return {
    hudRoot,
    getHtml: () => lastInnerHtml,
    isOverlayHidden: () => overlayClassSet.has('hidden'),
    clickLang: (code: 'en' | 'he') => langListeners.get(code)?.(),
    clickClockIn: () => clockInListener?.({ currentTarget: { blur: () => {} } }),
    restore: () => {
      if (origDocument === undefined) {
        delete (globalThis as { document?: unknown }).document;
      } else {
        (globalThis as { document?: unknown }).document = origDocument;
      }
    },
  };
}

describe('HUD, Onboarding, Contextual Inputs, Storytelling & Game Juice', () => {
  afterEach(() => {
    i18n.setLanguage('en');
  });

  it('removes unused prototype pickups while preserving keycard-spare, legacy restore safety, and no obtainable watch', () => {
    const defIds = COLLECTIBLE_DEFS.map((d) => d.id);
    expect(defIds).toContain('keycard-spare');
    expect(defIds).not.toContain('flashlight-led');
    expect(defIds).not.toContain('radio-battery');
    expect(defIds).not.toContain('watch-gshock');

    const anchorJson = JSON.stringify(WORLD_ANCHORS);
    expect(anchorJson).not.toContain('flashlight');
    expect(anchorJson).not.toContain('radioBattery');

    const eventBus = new EventBus<GameEvents>();
    const collectibles = new CollectibleManager(eventBus);
    for (const def of COLLECTIBLE_DEFS) {
      collectibles.addCollectible(def);
    }

    collectibles.restoreCollectedIds([
      'keycard-spare',
      'flashlight-led',
      'radio-battery',
      'perfume-jpg-le-male',
      'watch-gshock',
      'watch-omega-seamaster',
      'watch-rolex-daytona',
      'beer-maccabi',
    ]);
    expect(collectibles.hasCollected('keycard-spare')).toBe(true);
    expect(collectibles.hasCollected('flashlight-led')).toBe(false);
    expect(collectibles.hasCollected('radio-battery')).toBe(false);
    expect(collectibles.hasCollected('perfume-jpg-le-male')).toBe(false);
    expect(collectibles.hasCollected('watch-gshock')).toBe(false);
    expect(collectibles.hasCollected('watch-omega-seamaster')).toBe(false);
    expect(collectibles.hasCollected('watch-rolex-daytona')).toBe(false);
    // Maccabi progress migrates to Goldstar.
    expect(collectibles.hasCollected('beer-goldstar')).toBe(true);
    expect(collectibles.getCollectedIds()).toEqual(['keycard-spare', 'beer-goldstar']);

    expect(WATCH_CATALOG).toHaveLength(1); // hidden Rolex data only
    for (const watch of WATCH_CATALOG) {
      expect(watch.accentColor.toLowerCase()).not.toBe('#c084fc');
    }

    const palette = createPalette(new AssetManager());
    const interactions = new InteractionManager(eventBus);
    const perfumes = new PerfumeCollection(collectibles, eventBus);
    const watches = new WatchCollection(collectibles, eventBus);
    const worldProps = new WorldCollectionProps(
      palette,
      interactions,
      collectibles,
      perfumes,
      watches,
      eventBus,
    );

    const meshNames: string[] = [];
    worldProps.group.traverse((obj) => {
      if (obj.name) meshNames.push(obj.name);
    });
    expect(meshNames).not.toContain('CollectionProp_watch-gshock');
    expect(meshNames).not.toContain('CollectionProp_watch-tag-carrera');
    expect(meshNames).not.toContain('CollectionProp_watch-omega-seamaster');
    expect(meshNames).not.toContain('CollectionProp_watch-rolex-daytona');
    expect(meshNames).not.toContain('CollectionProp_perfume-jpg-le-male');
  });

  it('provides authoritative contextual input hints, keycap formatting, and EN/HE prompt parsing', () => {
    const basicOnFoot = getContextualControlHints({ mode: 'on_foot' });
    expect(basicOnFoot.map((c) => c.key)).toEqual(['WASD', 'Shift', 'E']);
    expect(basicOnFoot.find((c) => c.key === 'E')?.emphasis).toBe(false);

    const fullOnFoot = getContextualControlHints({
      mode: 'on_foot',
      hasInteractPrompt: true,
      weaponHintUnlocked: true,
      slowMoUnlocked: true,
    });
    expect(fullOnFoot.map((c) => c.key)).toEqual(['WASD', 'Shift', 'E', '1', 'Q']);
    expect(fullOnFoot.find((c) => c.key === 'E')?.emphasis).toBe(true);

    const weaponToggle = getContextualControlHints({ mode: 'weapon_drawn', aimMode: 'toggle' });
    const weaponHold = getContextualControlHints({ mode: 'weapon_drawn', aimMode: 'hold' });
    expect(weaponToggle.map((c) => c.key)).toEqual(['RMB / V', 'LMB / F', 'R', '1']);
    expect(weaponToggle[0].label).not.toBe(weaponHold[0].label);

    expect(getContextualControlHints({ mode: 'driving' }).map((c) => c.key)).toContain('E');
    expect(getContextualControlHints({ mode: 'football' }).map((c) => c.key)).toEqual(['WASD', 'Shift', 'E']);
    expect(getContextualControlHints({ mode: 'computer' }).map((c) => c.key)).toEqual(['1-6', 'Esc']);
    expect(getContextualControlHints({ mode: 'dialogue' })).toEqual([]);
    expect(getContextualControlHints({ mode: 'steak' })).toEqual([]);
    expect(getContextualControlHints({ mode: 'mission_complete' })).toEqual([]);
    expect(getContextualControlHints({ mode: 'onboarding' })).toEqual([]);

    const categories = new Set(CONTROL_REFERENCE_ROWS.map((r) => r.category));
    expect(categories).toEqual(new Set(['movement', 'actions', 'tools']));

    const formatted = formatKeycapsHtml('WASD move, press [E] or [Shift], cams [1-4], <script>');
    expect(formatted).toContain('<kbd class="kbd-cap">WASD</kbd>');
    expect(formatted).toContain('<kbd class="kbd-cap">E</kbd>');
    expect(formatted).toContain('<kbd class="kbd-cap">Shift</kbd>');
    expect(formatted).toContain('<kbd class="kbd-cap">1-4</kbd>');
    expect(formatted).toContain('&lt;script&gt;');
    expect(formatted).not.toContain('<script>');

    expect(parseInteractionPrompt('PRESS E TO TALK TO AVI')).toEqual({
      key: 'E',
      action: 'TALK TO AVI',
      tone: 'action',
    });
    expect(parseInteractionPrompt('לחץ E לפתיחת דלת')).toEqual({
      key: 'E',
      action: 'לפתיחת דלת',
      tone: 'action',
    });
    expect(parseInteractionPrompt('LOCKED — KEYCARD REQUIRED')).toEqual({
      key: null,
      action: 'LOCKED — KEYCARD REQUIRED',
      tone: 'warning',
    });
  });

  it('renders OnboardingUI Shift Punch-Card in EN/HE and fires onClockIn once', () => {
    const dom = createOnboardingMockDom();
    try {
      const onClockIn = vi.fn();
      const ui = new OnboardingUI(dom.hudRoot, onClockIn);
      expect(ui.isOpen()).toBe(false);

      ui.show({
        isSavedShift: false,
        missionOrdinal: 1,
        missionTitle: null,
        shiftClockText: '06:00',
      });
      expect(ui.isOpen()).toBe(true);
      expect(dom.getHtml()).toContain('06:00');
      expect(dom.getHtml()).toContain('id="btn-clock-in"');
      expect(dom.getHtml()).toContain('CLOCK IN');

      dom.clickLang('he');
      expect(i18n.getLanguage()).toBe('he');
      expect(dom.getHtml()).toContain(i18n.t('onboarding.clockInBtn'));

      dom.clickClockIn();
      expect(ui.isOpen()).toBe(false);
      expect(dom.isOverlayHidden()).toBe(true);
      expect(onClockIn).toHaveBeenCalledTimes(1);

      expect(ui.confirmClockIn()).toBe(false);
      expect(onClockIn).toHaveBeenCalledTimes(1);

      ui.dispose();
    } finally {
      dom.restore();
    }
  });

  it('handles ThirdPersonCamera impulse + sprint FOV and SoundEffects cues safely in Node', () => {
    const collision = new CollisionManager();
    const cam = new ThirdPersonCamera(16 / 9, collision);
    const playerPos = new THREE.Vector3(0, 0, 0);
    const idleInput = {
      moveX: 0,
      moveZ: 0,
      sprint: false,
      jumpPressed: false,
      lookDeltaX: 0,
      lookDeltaY: 0,
    };

    cam.addImpulse(0.12, 0.04);
    for (let i = 0; i < 20; i++) {
      cam.update(1 / 60, playerPos, idleInput, false, true);
    }
    expect(Number.isFinite(cam.camera.position.x)).toBe(true);
    expect(Number.isFinite(cam.camera.position.y)).toBe(true);
    expect(Number.isFinite(cam.camera.position.z)).toBe(true);
    expect(cam.camera.fov).toBeGreaterThan(60);

    for (let i = 0; i < 40; i++) {
      cam.update(1 / 60, playerPos, idleInput, false, false);
    }
    expect(cam.camera.fov).toBeLessThan(61);

    expect(() => {
      sfx.playShiftClockIn();
      sfx.playUiTick();
      sfx.playDialogueBlip(false);
      sfx.playDialogueBlip(true);
      sfx.playPhonePing();
      sfx.playCollectPickup('gear');
      sfx.playCollectPickup('standard');
      sfx.playCollectPickup('legendary');
      sfx.playObjectiveComplete();
      sfx.playMissionComplete();
      sfx.playJumpLand();
      sfx.playSteakFlip();
      sfx.playSteakSeason();
      sfx.playSteakServe(true);
      sfx.playSteakServe(false);
    }).not.toThrow();
  });

  it('enforces anti-cliche CSS invariants and clean icon usage in PrototypeHUD / MissionUI', () => {
    const css = fs.readFileSync(path.resolve('src/styles/main.css'), 'utf8');
    expect(css).not.toMatch(/backdrop-filter/i);
    expect(css).not.toMatch(/#?c084fc/i);
    expect(css).not.toMatch(/radial-gradient/i);
    // Allow repeating-linear-gradient strictly for CRT scanlines; forbid generic linear-gradient fills.
    expect(css).not.toMatch(/(?<!repeating-)linear-gradient\(/i);

    const prototypeHudSrc = fs.readFileSync(path.resolve('src/ui/PrototypeHUD.ts'), 'utf8');
    const missionUiSrc = fs.readFileSync(path.resolve('src/ui/MissionUI.ts'), 'utf8');
    expect(prototypeHudSrc).not.toMatch(/[⚙➤]/);
    expect(missionUiSrc).not.toMatch(/[⚙➤]/);
  });

  it('builds environmental storytelling signage and lived-in props in WorldManager', () => {
    const collision = new CollisionManager();
    const world = new WorldManager(new AssetManager(), collision);
    const names = new Set<string>();
    world.root.traverse((obj: THREE.Object3D) => {
      if (obj.name) names.add(obj.name);
    });

    for (const expectedName of [
      'ControlRoom_ShiftWhiteboard',
      'ControlRoom_ExitProtocolSign',
      'StaffBreak_NoticeBoard',
      'StaffBreak_CoffeeStation',
      'LockerNameplate_KFIR',
      'Restaurant_MenuBoard',
      'MarketHall_WayfindingSign',
    ]) {
      expect(names.has(expectedName), `Missing storytelling prop ${expectedName}`).toBe(true);
    }
  });
});
