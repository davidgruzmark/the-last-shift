import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PlayerController } from '../src/player/PlayerController';
import { CollisionManager } from '../src/world/CollisionManager';
import { FLOOR3_Y } from '../src/world/EmergencyStairwellBuilder';
import { Floor15Trigger } from '../src/world/Floor15Trigger';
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

describe('Phase 2D: Exterior Emergency Stairwell, Floor 1.5 Trigger & Floor 3 Service Corridor', () => {
  it('traverses F1 -> F1.5 -> F2 -> F3 and descends F3 -> F2 smoothly without falling through steps', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);

    const player = new PlayerController(
      WORLD_ANCHORS.emergencyStair.baseF1.position.clone(),
      collision,
      undefined,
      1,
    );

    // Climb Flight 1A up to Floor 1.5 intermediate landing (46.85 -> North z=14.7)
    expect(walkPlayerToward(player, new THREE.Vector3(46.85, 0, 14.7), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(2.9, 1);
    expect(player.grounded).toBe(true);
    expect(player.getFloorState().onTransition).toBe(true);
    expect(world.getZoneAt(player.position, player.getFloorState().committedFloor)).toBe(
      'Emergency Stairwell',
    );

    // Cross landing to East flight 1B and climb up to Floor 2 (Y=5.8)
    expect(walkPlayerToward(player, new THREE.Vector3(48.65, 2.9, 14.7), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(48.65, 2.9, 22.8), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(5.8, 1);
    expect(player.getFloorState().committedFloor).toBe(2);

    // Verify Floor 2 exterior landing connects directly through East F2 doorway into Showroom Kitchens
    expect(walkPlayerToward(player, new THREE.Vector3(46.5, 5.8, 22.9), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(42.8, 5.8, 22.9), 220, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(5.8, 1);
    expect(player.getFloorState().committedFloor).toBe(2);

    // Step back out onto Floor 2 landing and climb Flight 2A -> F2.5 -> Flight 2B -> Floor 3 (Y=11.4)
    expect(walkPlayerToward(player, new THREE.Vector3(46.85, 5.8, 22.9), 220, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(46.85, 5.8, 14.7), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(8.6, 1);
    expect(walkPlayerToward(player, new THREE.Vector3(48.65, 8.6, 14.7), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(48.65, 8.6, 22.8), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(FLOOR3_Y, 1);
    expect(player.grounded).toBe(true);
    expect(player.getFloorState().committedFloor).toBe(3);

    // Descend cleanly back down Flight 2B -> F2.5 -> Flight 2A -> F2
    expect(walkPlayerToward(player, new THREE.Vector3(48.65, FLOOR3_Y, 14.7), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(8.6, 1);
    expect(walkPlayerToward(player, new THREE.Vector3(46.85, 8.6, 14.7), 180, 0.35)).toBe(true);
    expect(walkPlayerToward(player, new THREE.Vector3(46.85, 8.6, 22.8), 320, 0.4)).toBe(true);
    expect(player.position.y).toBeCloseTo(5.8, 1);
    expect(player.getFloorState().committedFloor).toBe(2);
  });

  it('triggers Floor 1.5 dialogue automatically once ONLY when ascending from below, never descending, and persists state', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const storageKey = `test_floor15_${Date.now()}`;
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
    const trigger = new Floor15Trigger(storageKey, memoryStorage);

    // Descending from F2 (above -> landing) MUST NOT trigger
    expect(trigger.update(new THREE.Vector3(47.5, 4.4, 17.5), null, dialogue)).toBe(false);
    expect(
      trigger.update(new THREE.Vector3(47.5, 2.9, 14.7), 'stair-landing-1-5', dialogue),
    ).toBe(false);
    expect(dialogue.isActive()).toBe(false);

    // Moving down below (< 2.2m) then ascending back into F1.5 landing triggers automatically once!
    expect(
      trigger.update(new THREE.Vector3(46.85, 1.0, 19.5), 'stair-flight-1a', dialogue),
    ).toBe(false);
    expect(
      trigger.update(new THREE.Vector3(47.5, 2.9, 14.7), 'stair-landing-1-5', dialogue),
    ).toBe(true);
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.textKey).toBe('stair.floor15.1');
    dialogue.close();

    // Repeated climbs do NOT re-trigger
    expect(
      trigger.update(new THREE.Vector3(46.85, 1.0, 19.5), 'stair-flight-1a', dialogue),
    ).toBe(false);
    expect(
      trigger.update(new THREE.Vector3(47.5, 2.9, 14.7), 'stair-landing-1-5', dialogue),
    ).toBe(false);
    expect(dialogue.isActive()).toBe(false);

    // Persisted state suppresses duplicate triggers on reloaded trigger instance
    const reloaded = new Floor15Trigger(storageKey, memoryStorage);
    expect(reloaded.hasTriggered()).toBe(true);
    expect(
      reloaded.update(new THREE.Vector3(46.85, 1.0, 19.5), 'stair-flight-1a', dialogue),
    ).toBe(false);
    expect(
      reloaded.update(new THREE.Vector3(47.5, 2.9, 14.7), 'stair-landing-1-5', dialogue),
    ).toBe(false);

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

    // Trying to open without keycard-spare denies entry and opens hint dialogue
    expect(f3Door!.getPromptText().toLowerCase()).toContain('keycard');
    f3Door!.onInteract();
    expect(f3Door!.getIsLocked()).toBe(true);
    expect(dialogue.isActive()).toBe(true);
    dialogue.close();

    // Collect existing spare security keycard -> swipe unlocks Floor 3 door & opens corridor access
    handles.collectibles.grantRewardItem('keycard-spare', 'Spare Security Keycard');
    expect(handles.collectibles.hasCollected('keycard-spare')).toBe(true);
    expect(f3Door!.getPromptText().toLowerCase()).toContain('swipe');
    f3Door!.onInteract();
    for (let i = 0; i < 45; i++) {
      f3Door!.update(1 / 60, new THREE.Vector3(46.4, FLOOR3_Y, 22.9));
    }
    expect(f3Door!.getIsLocked()).toBe(false);
    expect(f3Door!.getIsOpen()).toBe(true);

    // Kfir walks from Floor 3 landing straight through opened door into Floor 3 Service Corridor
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
