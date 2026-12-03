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

  it('spawns all 4 fictional cosmetic beers cleanly across F1, F2, F3 & Yard without collisions', () => {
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
      { dialogue, beers },
    );

    expect(BEER_CATALOG).toHaveLength(4);
    expect(beers.getProgress()).toEqual({ collected: 0, total: 4 });

    // Confirm Beer anchors & Steak Station clearance
    const beerAnchors = [
      WORLD_ANCHORS.restaurant.beerNordic,
      WORLD_ANCHORS.warehouse.beerMalm,
      WORLD_ANCHORS.floor3.serviceBeer,
      WORLD_ANCHORS.parking.beerKallax,
    ];
    for (const anchor of beerAnchors) {
      expect(collision.isPositionClear(anchor.position, 0.3, 1.6)).toBe(true);
    }

    // Unlock all 4 fictional beers via WorldCollectionProps / BeerCollection
    for (const beer of BEER_CATALOG) {
      expect(beers.unlockBeer(beer.id)).toBe(true);
      expect(beers.hasBeer(beer.id)).toBe(true);
    }
    expect(beers.getProgress()).toEqual({ collected: 4, total: 4 });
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

    // Campaign ends with Mission 07 (6th campaign entry at index 5)
    expect(CAMPAIGN_MISSIONS[CAMPAIGN_MISSIONS.length - 1].id).toBe('mission-07');
    mm.startCampaign(5);
    expect(mm.getActiveMission()?.id).toBe('mission-07');
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');

    const steak = new SteakMiniGame(interactions, mm, bus, collision, collectibles);
    // Station cannot skip objective 1 before reaching Kitchen
    mm.notifyInteract('m7-steak-complete');
    expect(mm.getActiveObjective()?.id).toBe('m7-reach-kitchen');

    // Reach Floor 2 Kitchen objective -> advances to m7-cook-steak
    mm.update(0.016, WORLD_ANCHORS.restaurant.steakStation.position.clone(), {
      committedFloor: 2,
      onTransition: false,
      lastGroundedPos: WORLD_ANCHORS.restaurant.steakStation.position.clone(),
      lastGroundedFloor: 2,
      supportingSurfaceId: 'f2-slab-east-n',
    });
    expect(mm.getActiveObjective()?.id).toBe('m7-cook-steak');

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
    expect(mm.getSnapshot().money).toBe(700);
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
