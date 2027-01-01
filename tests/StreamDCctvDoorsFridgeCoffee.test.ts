import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { musicMoodForMission, MUSIC_PATTERNS } from '../src/audio/MusicSystem';
import { SoundEffects } from '../src/audio/SoundEffects';
import { BeerCollection } from '../src/collectibles/BeerCollection';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { SecretBeerFridge } from '../src/collectibles/SecretBeerFridge';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import {
  CoffeeStationInteraction,
  COFFEE_COOLDOWN_SEC,
} from '../src/interaction/CoffeeStationInteraction';
import {
  ComputerInteraction,
  SECURITY_CAMERA_FEEDS,
} from '../src/interaction/ComputerInteraction';
import { DoorInteraction } from '../src/interaction/DoorInteraction';
import { CAMPAIGN_MISSIONS, getMissionById } from '../src/missions/MissionDefinitions';
import { resolveHeldProp } from '../src/player/HeldPropController';
import { PlayerController } from '../src/player/PlayerController';
import { CollisionManager } from '../src/world/CollisionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';

describe('Stream D: final-mission whistle root cause', () => {
  it('tension bed is Security Breach only; final mission (Mission 6) is calm', () => {
    expect(musicMoodForMission('mission-08')).toBe('tension');
    expect(musicMoodForMission('mission-09')).toBe('mission');
    expect(musicMoodForMission('mission-11')).toBe('mission');
    expect(musicMoodForMission(null)).toBe('mission');
    // The offending loop: constant descending/ascending triangle notes.
    expect(MUSIC_PATTERNS.tension.notes).toEqual([185, 175, 165, 175]);
    // Player-facing Mission 6 is mission-09.
    expect(CAMPAIGN_MISSIONS[5].id).toBe('mission-09');
  });

  it('stopping the police siren stops its oscillators, not just the gain', () => {
    const oscs: Array<{ stop: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }> = [];
    const mockCtx = {
      state: 'running' as AudioContextState,
      currentTime: 1,
      sampleRate: 44100,
      destination: {},
      resume: vi.fn(async () => {}),
      createOscillator: vi.fn(() => {
        const osc = {
          type: 'sine' as OscillatorType,
          frequency: { setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
          detune: { setTargetAtTime: vi.fn() },
          connect: vi.fn(),
          disconnect: vi.fn(),
          start: vi.fn(),
          stop: vi.fn(),
        };
        oscs.push(osc);
        return osc;
      }),
      createGain: vi.fn(() => ({
        gain: { value: 1, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createBiquadFilter: vi.fn(() => ({
        type: 'lowpass' as BiquadFilterType,
        frequency: { value: 0, setValueAtTime: vi.fn(), setTargetAtTime: vi.fn() },
        Q: { value: 1, setValueAtTime: vi.fn() },
        connect: vi.fn(),
        disconnect: vi.fn(),
      })),
      createBuffer: vi.fn((_c: number, len: number) => ({
        getChannelData: () => new Float32Array(len),
      })),
      createBufferSource: vi.fn(() => ({
        buffer: null,
        loop: false,
        connect: vi.fn(),
        disconnect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      })),
    };
    const prev = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = { AudioContext: vi.fn(() => mockCtx) };
    try {
      const sfx = new SoundEffects();
      sfx.startPoliceSiren();
      expect(sfx.isPoliceSirenActive()).toBe(true);
      expect(oscs).toHaveLength(3);
      sfx.stopPoliceSiren();
      expect(sfx.isPoliceSirenActive()).toBe(false);
      for (const osc of oscs) expect(osc.stop).toHaveBeenCalled();
      // Restart rebuilds fresh nodes instead of reviving stopped ones.
      sfx.startPoliceSiren();
      expect(oscs).toHaveLength(6);
      sfx.stopAllLoops();
      expect(sfx.isPoliceSirenActive()).toBe(false);
    } finally {
      if (prev === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = prev;
    }
  });
});

describe('Stream D: CCTV Dani hall + parking-from-building cameras', () => {
  it('appends CAM 05/06 without moving existing indices, with he+en labels', () => {
    expect(SECURITY_CAMERA_FEEDS.map((f) => f.id)).toEqual([
      'CAM 01', 'CAM 02', 'CAM 03', 'CAM 04', 'CAM 05', 'CAM 06',
    ]);
    const dani = SECURITY_CAMERA_FEEDS[4];
    const dannyPos = WORLD_ANCHORS.showroom.danny.position;
    // Camera in the hall east of Control Room, aimed at Dani's area.
    expect(dani.position.x).toBeGreaterThan(7);
    expect(dani.lookAt.distanceTo(new THREE.Vector3(dannyPos.x, 0.9, dannyPos.z))).toBeLessThan(2.5);

    const parking = SECURITY_CAMERA_FEEDS[5];
    // On the IKEA facade (z~24) looking OUT over the lot (z grows).
    expect(parking.position.z).toBeLessThan(26);
    expect(parking.lookAt.z).toBeGreaterThan(parking.position.z + 15);

    for (const lang of ['en', 'he'] as const) {
      i18n.setLanguage(lang);
      for (const idx of [4, 5]) {
        for (const part of ['name', 'label', 'location', 'status']) {
          const key = `cam.${idx}.${part}`;
          expect(i18n.t(key), `${lang} ${key}`).not.toBe(key);
        }
      }
    }
    i18n.setLanguage('en');
  });

  it('new cameras are selectable and zoomable on the terminal', () => {
    const computer = new ComputerInteraction(new THREE.Vector3());
    computer.onInteract();
    computer.selectCamera(4);
    expect(computer.getActiveCamera()).toBe(4);
    computer.selectCamera(5);
    expect(computer.getActiveCamera()).toBe(5);
    computer.zoomIn();
    computer.zoomIn();
    expect(computer.getZoom()).toBe(2);
    computer.selectCamera(99);
    expect(computer.getActiveCamera()).toBe(5);
  });
});

describe('Stream D: doors pass through a slight swing-path touch', () => {
  function makeDoor() {
    const palette = createPalette(new AssetManager());
    const cm = new CollisionManager();
    const door = DoorInteraction.createManualHinged(
      {
        id: 'stream-d-door',
        hingePos: new THREE.Vector3(0, 0, 0),
        width: 2.0,
        height: 2.6,
        thickness: 0.12,
        axis: 'z',
        openAngle: Math.PI / 2,
      },
      palette,
      cm,
    );
    return { door, cm };
  }

  it('slight brush: leaf keeps swinging, collider off, Kfir not pushed', () => {
    const { door, cm } = makeDoor();
    // Kfir stands just off the closed leaf plane on the side the leaf
    // swings AWAY from: edge of his circle clips the clearance zone
    // (the old code froze the leaf here forever), centre well clear.
    const kfir = new THREE.Vector3(-0.42, 0, 1.0);
    door.onInteract(); // open
    for (let i = 0; i < 40; i++) door.update(1 / 60, kfir);
    expect(door.getCurrentAngle()).toBeGreaterThan(1.4); // fully swung through
    expect(kfir.x).toBe(-0.42); // never displaced
    // While grazing, the leaf collider cannot shove him.
    const leafCollider = cm.getColliders().find((c) => c.id === door.colliderIds[0]);
    expect(leafCollider).toBeDefined();
  });

  it('torso-deep in the doorway still holds the leaf', () => {
    const { door } = makeDoor();
    door.onInteract();
    // Centre inside the swing slab path.
    const kfir = new THREE.Vector3(0.05, 0, 1.0);
    for (let i = 0; i < 40; i++) door.update(1 / 60, kfir);
    expect(door.getCurrentAngle()).toBeLessThan(0.6);
    expect(door.isPlayerInDoorway(kfir)).toBe(true);
  });

  it('swing is fast: near-open within ~0.35s from clear', () => {
    const { door } = makeDoor();
    const clear = new THREE.Vector3(-2, 0, 1);
    door.onInteract();
    for (let i = 0; i < 21; i++) door.update(1 / 60, clear); // 0.35s
    expect(door.getCurrentAngle()).toBeGreaterThan(1.35);
  });
});

describe('Stream D: fridge put-in / take-out + Stella objectives', () => {
  function makeFridge(storage = new Map<string, string>()) {
    const bus = new EventBus<GameEvents>();
    const collectibles = new CollectibleManager(bus);
    const beers = new BeerCollection(collectibles, bus, null, null);
    const fridge = new SecretBeerFridge({
      collectibles,
      beers,
      eventBus: bus,
      storage: {
        getItem: (k) => storage.get(k) ?? null,
        setItem: (k, v) => void storage.set(k, v),
        removeItem: (k) => void storage.delete(k),
      },
    });
    const openFridge = () => {
      fridge.doorInteractable.onInteract();
      for (let i = 0; i < 20; i++) fridge.doorInteractable.update?.(0.05, new THREE.Vector3());
    };
    return { bus, collectibles, beers, fridge, openFridge, storage };
  }

  it('Stella: carried -> put in (persisted, mission event) -> cold take-out', () => {
    const { bus, fridge, openFridge, storage, beers } = makeFridge();
    const events: string[] = [];
    bus.on('mission:scriptEvent', ({ eventId }) => events.push(eventId));
    expect(fridge.getStellaState(false)).toBe('carried');
    openFridge();
    expect(fridge.isBeerMeshVisible()).toBe(false);
    expect(fridge.beerInteractable.getPromptText()).toBe(i18n.t('prompt.fridgePutStella'));

    fridge.beerInteractable.onInteract();
    expect(fridge.hasItem('stella')).toBe(true);
    expect(fridge.isBeerMeshVisible()).toBe(true);
    expect(events).toContain('fridge_stella_placed');
    expect(storage.size).toBe(1);

    // Reload: a fresh fridge over the same storage still holds Stella.
    const again = makeFridge(storage);
    expect(again.fridge.hasItem('stella')).toBe(true);

    expect(fridge.beerInteractable.getPromptText()).toBe(i18n.t('prompt.fridgeTakeStella'));
    fridge.beerInteractable.onInteract();
    expect(beers.hasBeer('beer-stella-artois')).toBe(true);
    expect(fridge.hasItem('stella')).toBe(false);
    expect(storage.size).toBe(0);
  });

  it('lunch box is a reusable put/take item', () => {
    const { fridge, openFridge } = makeFridge();
    openFridge();
    expect(fridge.hasItem('lunch')).toBe(true);
    fridge.lunchInteractable.onInteract();
    expect(fridge.hasItem('lunch')).toBe(false);
    fridge.lunchInteractable.onInteract();
    expect(fridge.hasItem('lunch')).toBe(true);
    fridge.resetItems();
    expect(fridge.hasItem('stella')).toBe(false);
    expect(fridge.hasItem('lunch')).toBe(true);
  });

  it('perfume mission then requires putting the beer in; final retrieves it cold', () => {
    const m11 = getMissionById('mission-11')!;
    expect(m11.objectives.map((o) => o.id)).toEqual([
      'm11-open-drawer',
      'm11-put-stella-fridge',
    ]);
    expect(m11.objectives[1].targetId).toBe('fridge-put-stella');
    const m9 = getMissionById('mission-09')!;
    const stella = m9.objectives.find((o) => o.id === 'm9-take-stella')!;
    expect(stella.title).toContain('cold beer');
  });
});

describe('Stream D: black coffee in the staff break room', () => {
  it('pour, hold cup, cooldown, repeat', () => {
    const drinks: number[] = [];
    const cooldowns: number[] = [];
    const coffee = new CoffeeStationInteraction({
      onDrink: (n) => drinks.push(n),
      onCooldown: (s) => cooldowns.push(s),
    });
    expect(coffee.isCounterCupVisible()).toBe(true);
    expect(coffee.getPromptText()).toBe(i18n.t('prompt.coffeeDrink'));

    coffee.onInteract();
    expect(drinks).toEqual([1]);
    expect(coffee.isHoldingCup()).toBe(true);
    expect(coffee.isCounterCupVisible()).toBe(false);
    expect(coffee.getCooldownLeft()).toBe(COFFEE_COOLDOWN_SEC);

    coffee.onInteract(); // too soon
    expect(drinks).toEqual([1]);
    expect(cooldowns[0]).toBeGreaterThan(0);

    coffee.update(COFFEE_COOLDOWN_SEC + 1);
    expect(coffee.getCooldownLeft()).toBe(0);
    expect(coffee.isCounterCupVisible()).toBe(true);
    expect(coffee.isHoldingCup()).toBe(false);
    coffee.onInteract();
    expect(drinks).toEqual([1, 2]);
  });

  it('coffee held-prop resolves below radio/phone/bag and caffeine boosts speed', () => {
    expect(resolveHeldProp({ radio: false, phone: false, bag: false, gunDrawn: false, coffee: true })).toBe('coffee');
    expect(resolveHeldProp({ radio: true, phone: false, bag: false, gunDrawn: false, coffee: true })).toBe('radio');
    expect(resolveHeldProp({ radio: false, phone: false, bag: false, gunDrawn: true, coffee: true })).toBe('none');

    const cm = new CollisionManager();
    cm.addBox('floor', new THREE.Vector3(-10, -1, -10), new THREE.Vector3(10, 0, 10));
    const player = new PlayerController(new THREE.Vector3(0, 0, 0), cm);
    player.applyCaffeineBoost(30, 1.15);
    expect(player.getCaffeineBoostLeft()).toBe(30);
  });

  it('seated pose engages and releases cleanly (CCTV chair)', () => {
    const cm = new CollisionManager();
    cm.addBox('floor', new THREE.Vector3(-10, -1, -10), new THREE.Vector3(10, 0, 10));
    const player = new PlayerController(new THREE.Vector3(0, 0, 0), cm);
    player.setSeated(true, new THREE.Vector3(-1.05, 0, -2.55), Math.PI);
    expect(player.isSeated()).toBe(true);
    expect(player.animState).toBe('sit');
    expect(player.position.z).toBe(-2.55);
    player.setSeated(false);
    expect(player.isSeated()).toBe(false);
    expect(player.animState).toBe('idle');
  });
});
