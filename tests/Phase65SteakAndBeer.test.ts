import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BeerCollection, BEER_CATALOG } from '../src/collectibles/BeerCollection';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { PerfumeCollection } from '../src/collectibles/PerfumeCollection';
import { WatchCollection } from '../src/collectibles/WatchCollection';
import { WorldCollectionProps } from '../src/collectibles/WorldCollectionProps';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  classifySteakDoneness,
  SteakMiniGame,
} from '../src/minigames/SteakMiniGame';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

describe('Phase 6.5: M07 Steak Emergency (Steak Master) & Beer Collection', () => {
  it('supports all 5 culinary doneness bands plus raw/burnt thresholds', () => {
    expect(classifySteakDoneness(44)).toBe('raw');
    expect(classifySteakDoneness(50)).toBe('rare');
    expect(classifySteakDoneness(57)).toBe('medium_rare');
    expect(classifySteakDoneness(63)).toBe('medium');
    expect(classifySteakDoneness(69)).toBe('medium_well');
    expect(classifySteakDoneness(75)).toBe('well_done');
    expect(classifySteakDoneness(80)).toBe('burnt');
  });

  it('spawns the 3 real-brand open beers (Heineken, Weihenstephaner, Goldstar) plus Stella Artois inside the Floor 3 fridge cleanly without collisions', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const perfumes = new PerfumeCollection(handles.collectibles, bus);
    const watches = new WatchCollection(handles.collectibles, bus);
    const beers = new BeerCollection(handles.collectibles, bus);
    new WorldCollectionProps(
      world.palette,
      interactions,
      handles.collectibles,
      perfumes,
      watches,
      bus,
      { dialogue, beers, collision },
    );

    expect(BEER_CATALOG).toHaveLength(4);
    expect(BEER_CATALOG.map((b) => b.id)).toEqual([
      'beer-heineken',
      'beer-weihenstephaner',
      'beer-goldstar',
      'beer-stella-artois',
    ]);
    expect('serviceBeer' in WORLD_ANCHORS.floor3).toBe(false);
    expect(beers.getProgress()).toEqual({ collected: 0, total: 4 });

    // Confirm the 3 external real beer anchors have clean clearance (4th is inside the F3 fridge)
    const beerAnchors = [
      WORLD_ANCHORS.restaurant.beerHeineken,
      WORLD_ANCHORS.warehouse.beerWeihenstephaner,
      WORLD_ANCHORS.parking.beerGoldstar,
    ];
    for (const anchor of beerAnchors) {
      expect(collision.isPositionClear(anchor.position, 0.3, 1.6)).toBe(true);
    }

    // Unlock all 4 real beers via WorldCollectionProps / BeerCollection
    for (const beer of BEER_CATALOG) {
      expect(beers.unlockBeer(beer.id)).toBe(true);
      expect(beers.hasBeer(beer.id)).toBe(true);
    }
    expect(beers.getProgress()).toEqual({ collected: 4, total: 4 });
  });

  it('places an interactive Secret Beer Fridge in Floor 3 Service Corridor with hinged door, bluish interior light, golden Stella Artois, and reload persistence', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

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

    const perfumes = new PerfumeCollection(handles.collectibles, bus);
    const watches = new WatchCollection(handles.collectibles, bus);
    const beers = new BeerCollection(handles.collectibles, bus, 'test_beers', memoryStorage);
    const props = new WorldCollectionProps(
      world.palette,
      interactions,
      handles.collectibles,
      perfumes,
      watches,
      bus,
      { dialogue, beers, collision },
    );

    const fridge = props.getSecretBeerFridge();
    expect(fridge).toBeDefined();

    // 1. Fridge leaves main Floor 3 Service Corridor path completely navigable & no external corridor beer prop exists
    expect(
      collision.isPositionClear(WORLD_ANCHORS.floor3.corridorWest.position, 0.36, 1.75),
    ).toBe(true);
    expect(
      collision.isPositionClear(WORLD_ANCHORS.floor3.corridorEast.position, 0.36, 1.75),
    ).toBe(true);
    expect(props.group.getObjectByName('CollectionProp_beer-shift-stout')).toBeUndefined();

    // 2. While closed: secret beer is hidden and cannot be collected; light is off
    expect(fridge!.isBeerMeshVisible()).toBe(false);
    expect(fridge!.getInteriorLightIntensity()).toBe(0);
    expect(fridge!.beerInteractable.canInteract()).toBe(false);
    expect(fridge!.doorInteractable.getPromptText()).toBe(i18n.t('prompt.fridgeOpen'));

    // 3. Interact to open: door rotates smoothly around hinge, spam mid-swing is ignored, light turns on
    const nearFridgePos = new THREE.Vector3(26.2, 11.4, 20.2);
    fridge!.doorInteractable.onInteract();
    expect(fridge!.isTargetOpen()).toBe(true);
    fridge!.doorInteractable.update?.(0.18, nearFridgePos);
    expect(fridge!.getOpenProgress()).toBeGreaterThan(0.05);
    expect(fridge!.getOpenProgress()).toBeLessThan(0.95);
    expect(fridge!.doorInteractable.canInteract()).toBe(false);
    fridge!.doorInteractable.onInteract(); // spam input mid-animation does NOT close or glitch
    expect(fridge!.isTargetOpen()).toBe(true);

    // Complete opening swing and verify InteractionManager prioritizes exposed Stella Artois
    for (let i = 0; i < 20; i++) fridge!.doorInteractable.update?.(0.05, nearFridgePos);
    expect(fridge!.getOpenProgress()).toBe(1);
    expect(fridge!.getDoorAngle()).toBeLessThan(-1.5);
    expect(fridge!.getInteriorLightIntensity()).toBeGreaterThan(1.0);
    expect(fridge!.isBeerMeshVisible()).toBe(true);
    expect(fridge!.beerInteractable.canInteract()).toBe(true);
    expect(fridge!.doorInteractable.getPromptText()).toBe(i18n.t('prompt.fridgeClose'));

    interactions.update(
      0.016,
      nearFridgePos,
      Math.PI,
      true,
      { origin: new THREE.Vector3(26.2, 12.9, 23.0), direction: new THREE.Vector3(0, -0.1, -1).normalize() },
      { committedFloor: 3, onTransition: false, lastGroundedPos: nearFridgePos, lastGroundedFloor: 3, supportingSurfaceId: 'f3-service-corridor-floor' },
    );
    expect(interactions.getActiveTarget()?.id).toBe('beer-stella-artois');

    // Verify golden-amber bottle material color inside fridge (not light blue)
    let foundAmberGlass = false;
    fridge!.group.getObjectByName('SecretBeerInFridge')?.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj.material instanceof THREE.MeshStandardMaterial) {
        if (obj.material.color.getHex() === 0xd99b26) foundAmberGlass = true;
      }
    });
    expect(foundAmberGlass).toBe(true);

    // 4. Collect Stella Artois -> updates progress to 1/4 & emits subtle notification
    const notifications: Array<{ title: string; subtitle: string }> = [];
    bus.on('mission:notification', (payload) => {
      notifications.push({ title: payload.title, subtitle: payload.subtitle });
    });

    fridge!.beerInteractable.onInteract();
    expect(beers.hasBeer('beer-stella-artois')).toBe(true);
    expect(beers.getProgress()).toEqual({ collected: 1, total: 4 });
    expect(notifications.some((n) => n.title === i18n.t('beer.secret.toastTitle'))).toBe(true);
    for (let i = 0; i < 20; i++) fridge!.doorInteractable.update?.(0.05, nearFridgePos);
    expect(fridge!.isBeerMeshVisible()).toBe(false);
    expect(fridge!.beerInteractable.canInteract()).toBe(false);

    // 5. Close and reopen the fridge -> beer stays gone & cannot be collected twice
    fridge!.doorInteractable.onInteract();
    for (let i = 0; i < 20; i++) fridge!.doorInteractable.update?.(0.05, nearFridgePos);
    expect(fridge!.getOpenProgress()).toBe(0);
    expect(fridge!.getInteriorLightIntensity()).toBe(0);
    fridge!.doorInteractable.onInteract();
    for (let i = 0; i < 20; i++) fridge!.doorInteractable.update?.(0.05, nearFridgePos);
    expect(fridge!.isBeerMeshVisible()).toBe(false);
    expect(fridge!.beerInteractable.canInteract()).toBe(false);
    fridge!.beerInteractable.onInteract();
    expect(beers.getProgress()).toEqual({ collected: 1, total: 4 });

    // 6. Simulated page reload restores persisted state (1/4, beer stays uncollectible/hidden)
    const collision2 = new CollisionManager();
    const bus2 = new EventBus<GameEvents>();
    const interactions2 = new InteractionManager(bus2, collision2);
    const collectibles2 = new CollectibleManager(bus2);
    const perfumes2 = new PerfumeCollection(collectibles2, bus2);
    const watches2 = new WatchCollection(collectibles2, bus2);
    const beers2 = new BeerCollection(collectibles2, bus2, 'test_beers', memoryStorage);
    const props2 = new WorldCollectionProps(
      world.palette,
      interactions2,
      collectibles2,
      perfumes2,
      watches2,
      bus2,
      { beers: beers2, collision: collision2 },
    );
    expect(beers2.getProgress()).toEqual({ collected: 1, total: 4 });
    const reloadedFridge = props2.getSecretBeerFridge()!;
    reloadedFridge.doorInteractable.onInteract();
    for (let i = 0; i < 20; i++) reloadedFridge.doorInteractable.update?.(0.05, nearFridgePos);
    expect(reloadedFridge.isBeerMeshVisible()).toBe(false);
    expect(reloadedFridge.beerInteractable.canInteract()).toBe(false);

    // Remaining beers unlock cleanly to reach 4/4 (Goldstar via the Yossi win path)
    expect(beers2.unlockBeer('beer-heineken')).toBe(true);
    expect(beers2.unlockBeer('beer-weihenstephaner')).toBe(true);
    expect(beers2.unlockBeer('beer-goldstar')).toBe(true);
    expect(beers2.getProgress()).toEqual({ collected: 4, total: 4 });

    beers.resetPersisted();
  });

  it('plays M07 Steak Emergency from Kitchen approach through Steak Master cooking, awards GOLDEN STEAK, and wires m7-complete Shiran & Friends messages', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const collectibles = new CollectibleManager(bus);
    const phone = new PhoneManager(bus, true);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
    mm.registerNpcs(world.populateInteractions(interactions, dialogue, bus).npcs);

    // Final order: Perfume Drawer, Security, Steak (M07 Mission 3), Code Brown, Lior, Last Shift
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
      'mission-09',
    ]);
    mm.startCampaign(2); // mission-07
    expect(mm.getActiveMission()?.id).toBe('mission-07');
    expect(mm.getActiveObjective()?.id).toBe('m7-return-control');

    const steak = new SteakMiniGame(interactions, mm, bus, collision, collectibles);
    expect(steak.canInteract()).toBe(false);
    // Station cannot skip objective 1 before returning to Control Room & finding stolen Wolt order
    mm.notifyInteract('m7-steak-complete');
    expect(mm.getActiveObjective()?.id).toBe('m7-return-control');

    // Return to Control Room -> Avi sends Kfir to break room
    mm.update(0.016, WORLD_ANCHORS.controlRoom.spawn.position.clone(), {
      committedFloor: 1,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.controlRoom.spawn.position.clone(),
      lastGroundedFloor: 1,
      supportingSurfaceId: 'f1-floor',
    });
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-check-wolt');

    // Check Wolt order in Staff Break Room -> decide to head upstairs to Floor 2 Restaurant
    mm.notifyInteract('m7-wolt-bag');
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');

    // Reach Floor 2 Kitchen objective -> discovers smoke & advances to m7-cook-steak
    mm.update(0.016, WORLD_ANCHORS.restaurant.steakStation.position.clone(), {
      committedFloor: 2,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.restaurant.steakStation.position.clone(),
      lastGroundedFloor: 2,
      supportingSurfaceId: 'f2-slab-east-n',
    });
    while (dialogue.isActive()) dialogue.advance();
    expect(mm.getActiveObjective()?.id).toBe('m7-cook-steak');
    expect(steak.canInteract()).toBe(true);

    // Start cooking mini-game
    steak.startSession();
    expect(steak.isActive()).toBe(true);
    expect(steak.getSnapshot().targetDoneness).toBe('medium');

    // Test failure recovery when burning before solving
    for (let i = 0; i < 160; i++) {
      steak.update(0.2);
    }
    expect(steak.getSnapshot().phase).toBe('result');
    expect(steak.getSnapshot().won).toBe(false);
    expect(mm.getActiveObjective()?.id).toBe('m7-cook-steak');

    // Retry cleanly -> add butter, garlic, rosemary, sear bottom, flip, reach Medium (60-66C), and serve!
    steak.retry();
    expect(steak.addButter()).toBe(true);
    expect(steak.addGarlic()).toBe(true);
    expect(steak.addRosemary()).toBe(true);
    for (let i = 0; i < 20; i++) steak.update(0.2);
    expect(steak.flip()).toBe(true);
    for (let i = 0; i < 18; i++) steak.update(0.2);

    const snapBeforeServe = steak.getSnapshot();
    expect(snapBeforeServe.doneness).toBe('medium');
    expect(snapBeforeServe.hasButter).toBe(true);
    expect(snapBeforeServe.hasGarlic).toBe(true);
    expect(snapBeforeServe.hasRosemary).toBe(true);

    const served = steak.serve();
    expect(served.won).toBe(true);
    expect(collectibles.hasCollected('golden-steak')).toBe(true);
    dialogue.close();

    // Verify M07 rewards & Shiran 'm7-complete' message (EN + HE)
    expect(mm.getStatus()).toBe('completed_screen');
    expect(mm.hasCompletedMission('mission-07')).toBe(true);
    expect('money' in mm.getSnapshot()).toBe(false);
    const shiranMsgs = phone.getMessages('shiran');
    expect(shiranMsgs[shiranMsgs.length - 1].textKey).toBe('shiran.msg.m7');

    i18n.setLanguage('he');
    expect(phone.getMessages('shiran')[shiranMsgs.length - 1].text).toContain('לחם');
    i18n.setLanguage('en');

    // Leaving station allows voluntary replay anytime after M07
    steak.leave();
    expect(steak.isActive()).toBe(false);
    steak.startSession();
    expect(steak.isActive()).toBe(true);
    steak.leave();
  });
});
