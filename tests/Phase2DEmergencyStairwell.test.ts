import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PlayerController } from '../src/player/PlayerController';
import { CollisionManager } from '../src/world/CollisionManager';
import { EmergencyStairFloor2Trigger } from '../src/world/EmergencyStairFloor2Trigger';
import { FLOOR3_Y } from '../src/world/EmergencyStairwellBuilder';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

function walkPlayerToward(
  player: PlayerController,
  target: THREE.Vector3,
  maxSteps = 420,
  stopDist = 0.35,
): boolean {
  const dt = 1 / 60;
  for (let i = 0; i < maxSteps; i++) {
    const dx = target.x - player.position.x;
    const dz = target.z - player.position.z;
    if (Math.hypot(dx, dz) <= stopDist) return true;
    const desiredDir = new THREE.Vector3(dx, 0, dz).normalize();
    player.update(
      dt,
      {
        moveX: desiredDir.x,
        moveZ: -desiredDir.z,
        sprint: true,
        jumpPressed: false,
        lookDeltaX: 0,
        lookDeltaY: 0,
      },
      0,
    );
  }
  return Math.hypot(target.x - player.position.x, target.z - player.position.z) <= stopDist;
}

describe('Phase 2D: Exterior Emergency Stairwell, Floor 2 Trigger & Floor 3 Service Corridor', () => {
  it('traverses F1 -> F1.5 -> F2 -> F3 and descends F3 -> F2 -> F1 smoothly without falling through steps', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);

    const player = new PlayerController(
      WORLD_ANCHORS.emergencyStair.baseF1.position.clone(),
      collision,
      undefined,
      1,
    );

    // Climb Flight 1A up to Floor 1.5 intermediate landing (46.55 -> North z=14.7)
    expect(walkPlayerToward(player, new THREE.Vector3(46.55, 0, 14.7), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(2.9, 1);
    expect(player.grounded).toBe(true);
    expect(player.getFloorState().onTransition).toBe(true);
    expect(world.getZoneAt(player.position, player.getFloorState().committedFloor)).toBe(
      'Emergency Stairwell',
    );

    // Cross landing to East flight 1B and climb up to Floor 2 (Y=5.8)
    expect(walkPlayerToward(player, new THREE.Vector3(48.64, 2.9, 14.7), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(48.64, 2.9, 22.8), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(5.8, 1);
    expect(player.getFloorState().committedFloor).toBe(2);

    // Verify Floor 2 exterior landing connects directly through East F2 doorway into Showroom Kitchens
    expect(walkPlayerToward(player, new THREE.Vector3(46.5, 5.8, 22.9), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(42.8, 5.8, 22.9), 220, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(5.8, 1);
    expect(player.getFloorState().committedFloor).toBe(2);

    // Step back out onto Floor 2 landing and climb Flight 2A -> F2.5 -> Flight 2B -> Floor 3 (Y=11.4)
    expect(walkPlayerToward(player, new THREE.Vector3(46.55, 5.8, 22.9), 220, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(46.55, 5.8, 14.7), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(8.6, 1);
    expect(walkPlayerToward(player, new THREE.Vector3(48.64, 8.6, 14.7), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(48.64, 8.6, 22.8), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(FLOOR3_Y, 1);
    expect(player.grounded).toBe(true);
    expect(player.getFloorState().committedFloor).toBe(3);

    // Descend cleanly back down Flight 2B -> F2.5 -> Flight 2A -> F2 -> F1.5 -> F1
    expect(walkPlayerToward(player, new THREE.Vector3(48.64, FLOOR3_Y, 14.7), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(8.6, 1);
    expect(walkPlayerToward(player, new THREE.Vector3(46.55, 8.6, 14.7), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(46.55, 8.6, 22.8), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(5.8, 1);
    expect(player.getFloorState().committedFloor).toBe(2);

    expect(walkPlayerToward(player, new THREE.Vector3(48.64, 5.8, 22.8), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(48.64, 5.8, 14.7), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(2.9, 1);
    expect(walkPlayerToward(player, new THREE.Vector3(46.55, 2.9, 14.7), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(46.55, 2.9, 23.0), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(0, 1);
    expect(player.getFloorState().committedFloor).toBe(1);
  });

  it('enforces solid staircase structural collision on perimeter, columns, spine, and under-stair bay while keeping corridor geometry non-overlapping', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    new WorldManager(assets, collision, []);

    // 1. East perimeter & beam wall blocks walking into staircase side at Y=0
    const eastProbe = new PlayerController(new THREE.Vector3(50.3, 0, 18.8), collision, undefined, 1);
    walkPlayerToward(eastProbe, new THREE.Vector3(48.0, 0, 18.8), 120, 0.25);
    expect(eastProbe.position.x).toBeGreaterThanOrEqual(49.95);

    // 2. North perimeter under Landing 1.5 blocks walking underneath from North
    const northProbe = new PlayerController(new THREE.Vector3(47.2, 0, 12.75), collision, undefined, 1);
    walkPlayerToward(northProbe, new THREE.Vector3(47.2, 0, 15.0), 120, 0.25);
    expect(northProbe.position.z).toBeLessThanOrEqual(13.15);

    // 3. South-East ground gate blocks walking under Flight 1B / Landing 2 from Parking/Apron
    const seProbe = new PlayerController(new THREE.Vector3(48.6, 0, 24.9), collision, undefined, 1);
    walkPlayerToward(seProbe, new THREE.Vector3(48.6, 0, 22.0), 120, 0.25);
    expect(seProbe.position.z).toBeGreaterThanOrEqual(24.4);

    // 4. Center spine blocks crossing laterally mid-flight
    const spineProbe = new PlayerController(new THREE.Vector3(46.7, 1.45, 18.9), collision, undefined, 1);
    walkPlayerToward(spineProbe, new THREE.Vector3(48.6, 1.45, 18.9), 90, 0.2);
    expect(spineProbe.position.x).toBeLessThanOrEqual(47.35);

    // 5. Verify Floor 2 ceiling, Floor 3 corridor floor, and South facade have clean non-overlapping gaps (zero Z-fighting)
    const colliders = collision.getColliders();
    const f2Ceiling = colliders.find((c) => c.id === 'f2-ceiling')!;
    const f3Floor = colliders.find((c) => c.id === 'f3-service-corridor-floor')!;
    const f3WallSouth = colliders.find((c) => c.id === 'f3-wall-south')!;
    expect(f2Ceiling.max.y).toBeLessThan(f3Floor.min.y);
    expect(f3Floor.max.y).toBeCloseTo(FLOOR3_Y, 4);
    expect(f3WallSouth.max.z).toBeLessThan(23.97); // clear of facadeTop (z min 23.97)
  });

  it('triggers Kfir emergency stair dialogue once ONLY when ascending from below to Floor 2 landing, never descending or walking around Floor 2, in EN and HE', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const storageKey = `test_stair_f2_${Date.now()}`;
    const store = new Map<string, string>();
    const memoryStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    };
    const trigger = new EmergencyStairFloor2Trigger(storageKey, memoryStorage);

    // Verify exact EN & HE localization copy
    i18n.setLanguage('en');
    expect(i18n.t('stair.floor2.1')).toBe('Where did I go wrong in life to end up here?');
    i18n.setLanguage('he');
    expect(i18n.t('stair.floor2.1')).toBe('איפה טעיתי בחיים שהגעתי לכאן?');
    i18n.setLanguage('en');

    // 1. Walking around Floor 2 store interior and stepping onto F2 landing MUST NOT trigger
    expect(trigger.update(new THREE.Vector3(42.5, 5.8, 22.9), 'f2-slab-east-s', dialogue)).toBe(
      false,
    );
    expect(trigger.update(new THREE.Vector3(46.8, 5.8, 22.9), 'stair-landing-2', dialogue)).toBe(
      false,
    );
    expect(dialogue.isActive()).toBe(false);

    // 2. Descending from Floor 3 / Flight 2A onto Floor 2 landing MUST NOT trigger
    expect(trigger.update(new THREE.Vector3(46.55, 7.2, 18.8), 'stair-flight-2a', dialogue)).toBe(
      false,
    );
    expect(trigger.update(new THREE.Vector3(46.8, 5.8, 22.9), 'stair-landing-2', dialogue)).toBe(
      false,
    );
    expect(dialogue.isActive()).toBe(false);

    // 3. Ascending from below (< 5.15m) onto Floor 2 landing triggers automatically ONCE
    expect(trigger.update(new THREE.Vector3(48.64, 4.2, 18.9), 'stair-flight-1b', dialogue)).toBe(
      false,
    );
    expect(trigger.update(new THREE.Vector3(48.2, 5.8, 22.9), 'stair-landing-2', dialogue)).toBe(
      true,
    );
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.textKey).toBe('stair.floor2.1');
    expect(dialogue.getCurrentLine()?.text).toBe('Where did I go wrong in life to end up here?');
    dialogue.close();

    // 4. Jitter & repeated climbs from below do NOT re-trigger
    expect(trigger.update(new THREE.Vector3(48.64, 5.78, 21.8), 'stair-flight-1b', dialogue)).toBe(
      false,
    );
    expect(trigger.update(new THREE.Vector3(48.2, 5.8, 22.9), 'stair-landing-2', dialogue)).toBe(
      false,
    );
    expect(trigger.update(new THREE.Vector3(46.8, 0.0, 23.0), 'stair-apron-f1', dialogue)).toBe(
      false,
    );
    expect(trigger.update(new THREE.Vector3(48.2, 5.8, 22.9), 'stair-landing-2', dialogue)).toBe(
      false,
    );
    expect(dialogue.isActive()).toBe(false);

    // 5. Persisted state prevents triggering after reload
    const reloaded = new EmergencyStairFloor2Trigger(storageKey, memoryStorage);
    expect(reloaded.hasTriggered()).toBe(true);
    expect(reloaded.update(new THREE.Vector3(48.64, 4.0, 18.9), 'stair-flight-1b', dialogue)).toBe(
      false,
    );
    expect(reloaded.update(new THREE.Vector3(48.2, 5.8, 22.9), 'stair-landing-2', dialogue)).toBe(
      false,
    );

    trigger.reset(true);
  });

  it('locks the Floor 3 Service Corridor door behind the existing employee keycard and unlocks corridor access after swipe', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const f3Door = handles.doors.find((d) => d.id === 'f3-service-door');
    expect(f3Door).toBeDefined();
    expect(f3Door!.floor).toBe(3);
    expect(f3Door!.getIsLocked()).toBe(true);

    // Entering the staff corridor from the stairwell still requires keycard-spare.
    f3Door!.update(1 / 60, new THREE.Vector3(48, FLOOR3_Y, 22.9));
    expect(f3Door!.getPromptText().toLowerCase()).toContain('keycard');
    f3Door!.onInteract();
    expect(f3Door!.getIsLocked()).toBe(true);
    expect(dialogue.isActive()).toBe(true);
    dialogue.close();

    // Egress from the staff corridor is always allowed without the keycard.
    f3Door!.update(1 / 60, new THREE.Vector3(44, FLOOR3_Y, 22.9));
    expect(f3Door!.getPromptText().toLowerCase()).toContain('open');
    expect(f3Door!.getPromptText().toLowerCase()).not.toContain('keycard');
    f3Door!.onInteract();
    expect(f3Door!.getIsLocked()).toBe(false);
    expect(f3Door!.getIsOpen()).toBe(true);
    expect(dialogue.isActive()).toBe(false);

    // Collect existing spare security keycard -> swipe unlocks Floor 3 door & opens corridor access
    f3Door!.resetToDefaultSecurityState(true);
    handles.collectibles.grantRewardItem('keycard-spare', 'Spare Security Keycard');
    expect(handles.collectibles.hasCollected('keycard-spare')).toBe(true);
    f3Door!.update(1 / 60, new THREE.Vector3(48, FLOOR3_Y, 22.9));
    expect(f3Door!.getPromptText().toLowerCase()).toContain('swipe');
    f3Door!.onInteract();
    for (let i = 0; i < 45; i++) {
      f3Door!.update(1 / 60, new THREE.Vector3(46.4, FLOOR3_Y, 22.9));
    }
    expect(f3Door!.getIsLocked()).toBe(false);
    expect(f3Door!.getIsOpen()).toBe(true);

    // Kfir walks from Floor 3 landing straight through opened door into Floor 3 Service Corridor
    expect(WORLD_ANCHORS.emergencyStair.giant.floor).toBe(3);
    expect(WORLD_ANCHORS.emergencyStair.giant.position.y).toBeCloseTo(FLOOR3_Y, 4);
    const player = new PlayerController(
      WORLD_ANCHORS.emergencyStair.landing3.position.clone(),
      collision,
      undefined,
      3,
    );
    expect(walkPlayerToward(player, WORLD_ANCHORS.floor3.corridorEast.position, 200, 0.45)).toBe(
      true,
    );
    expect(walkPlayerToward(player, WORLD_ANCHORS.floor3.corridorWest.position, 420, 0.5)).toBe(
      true,
    );
    expect(player.position.y).toBeCloseTo(FLOOR3_Y, 1);
    expect(player.getFloorState().committedFloor).toBe(3);
    expect(world.getZoneAt(player.position, player.getFloorState().committedFloor)).toBe(
      'Service Corridor',
    );
  });
});
