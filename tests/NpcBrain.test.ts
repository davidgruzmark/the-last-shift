import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { FRIEND_NPCS } from '../src/config/worldInteractions';
import { DialogueManager } from '../src/npcs/DialogueManager';
import {
  NPC_STATE_MAX_SEC,
  NpcBrain,
  PoiReservations,
  pickNextActivity,
  seededRng,
} from '../src/npcs/NpcBrain';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { CollisionManager } from '../src/world/CollisionManager';
import { WorldManager } from '../src/world/WorldManager';

describe('NPC brain (scaled-down big-game architecture)', () => {
  it('every ambient state has a finite max duration', () => {
    for (const [state, max] of Object.entries(NPC_STATE_MAX_SEC)) {
      if (state === 'scripted' || state === 'dialogue-with-player') continue;
      expect(Number.isFinite(max), state).toBe(true);
      const brain = new NpcBrain('x', 'friend', new PoiReservations());
      brain.enter(state as never);
      expect(brain.tick(max + 0.1)).toBe(true);
    }
  });

  it('scheduler varies activities, avoids repeats, boosts cafeteria at lunch', () => {
    const rng = seededRng(42);
    const picks = new Set<string>();
    let last: string | null = null;
    for (let i = 0; i < 60; i++) {
      const pick = pickNextActivity('friend', 12.25, last, rng, 0.8);
      expect(pick.poiId).not.toBe(last);
      picks.add(pick.poiId);
      last = pick.poiId;
    }
    expect(picks.size).toBeGreaterThanOrEqual(4);
  });

  it('POI reservations enforce capacity and release on interrupt', () => {
    const reservations = new PoiReservations(new Map([['chair-1', 1]]));
    const a = new NpcBrain('a', 'customer', reservations);
    const b = new NpcBrain('b', 'customer', reservations);
    expect(a.enter('sit-eat', 'chair-1')).toBe(true);
    expect(b.enter('sit-eat', 'chair-1')).toBe(false);
    a.interrupt('react');
    expect(reservations.holderCount('chair-1')).toBe(0);
    expect(b.enter('sit-eat', 'chair-1')).toBe(true);
  });

  it('watchdog replans a stuck NPC, resets on real progress', () => {
    const brain = new NpcBrain('a', 'friend', new PoiReservations());
    brain.enter('walk-to');
    expect(brain.watchdog(0, 0, 0.1)).toBe('ok');
    let sawReplan = false;
    for (let i = 0; i < 40; i++) {
      if (brain.watchdog(0.05, 0.02, 0.1) === 'replan') sawReplan = true;
    }
    expect(sawReplan).toBe(true);
    expect(brain.replans).toBe(1);
    expect(brain.watchdog(3, 0, 0.1)).toBe('ok');
  });

  it('reported freeze: talking to one friend releases the others to roam', () => {
    const originalRandom = Math.random;
    Math.random = seededRng(7);
    try {
    const collision = new CollisionManager();
    const world = new WorldManager(new AssetManager(), collision, []);
    const dialogue = new DialogueManager(new EventBus<GameEvents>());
    const friends = FRIEND_NPCS.map(
      (def) => new NPCInteraction(def, world.palette, collision, dialogue),
    );
    const [david, mor, lior] = friends;
    david.setPositionImmediate(new THREE.Vector3(17.8, 0, 4.0));
    mor.setPositionImmediate(new THREE.Vector3(19.3, 0, 4.0));
    lior.setPositionImmediate(new THREE.Vector3(18.5, 0, 5.6));
    expect(david.tryStartFriendChat(mor, 6)).toBe(true);

    // Kfir stands right by the group and talks to David, then leaves
    // with him (scripted path). Mor must not stay frozen.
    const player = new THREE.Vector3(18.4, 0, 3.2);
    david.update(0.016, player, friends);
    david.onInteract();
    expect(dialogue.isActive()).toBe(true);
    expect(mor.getRoamState().chattingWith).toBeNull();
    david.setPath([new THREE.Vector3(24, 0, 16)]);
    dialogue.close();

    const morStart = mor.getWorldPosition().clone();
    const liorStart = lior.getWorldPosition().clone();
    for (let frame = 0; frame < 30 * 12; frame++) {
      for (const friend of friends) friend.update(1 / 30, player, friends);
    }
    const morMoved = mor.getWorldPosition().distanceTo(morStart);
    const liorMoved = lior.getWorldPosition().distanceTo(liorStart);
    expect(Math.max(morMoved, liorMoved)).toBeGreaterThan(1.5);
    expect(mor.getRoamState().chattingWith).toBeNull();
    } finally {
      Math.random = originalRandom;
    }
  });
});
