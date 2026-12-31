import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { PLAYER_CONFIG } from '../src/config/constants';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import type { InputState } from '../src/core/InputManager';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { TRANSLATIONS } from '../src/i18n/translations';
import { PlayerController } from '../src/player/PlayerController';
import { VehicleManager } from '../src/vehicles/VehicleManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { RoadTrafficSystem } from '../src/world/RoadTrafficSystem';
import { resolveFloorRegion, WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

function makeInput(overrides: Partial<InputState> = {}): InputState {
  return {
    moveX: 0,
    moveZ: 0,
    sprint: false,
    jumpPressed: false,
    handbrake: false,
    lookDeltaX: 0,
    lookDeltaY: 0,
    ...overrides,
  };
}

describe('Residential district, road, and Shiran home', () => {
  it('exposes the new road and home anchors on floor 1', () => {
    expect(WORLD_ANCHORS.road.lotExit.id).toBe('road.lotExit');
    expect(WORLD_ANCHORS.road.midRoute.id).toBe('road.midRoute');
    expect(WORLD_ANCHORS.home.driveway.id).toBe('home.driveway');
    expect(WORLD_ANCHORS.home.parkedCar.id).toBe('home.parkedCar');
    expect(WORLD_ANCHORS.home.frontDoor.id).toBe('home.frontDoor');
    expect(WORLD_ANCHORS.home.interior.id).toBe('home.interior');
    expect(WORLD_ANCHORS.home.shiran.id).toBe('home.shiran');
    expect(WORLD_ANCHORS.home.kitchen.id).toBe('home.kitchen');

    expect(WORLD_ANCHORS.road.lotExit.position.toArray()).toEqual([50.5, 0, 75.6]);
    expect(WORLD_ANCHORS.road.midRoute.position.toArray()).toEqual([50.5, 0, 84.0]);
    expect(WORLD_ANCHORS.home.driveway.position.toArray()).toEqual([50.5, 0, 96.8]);
    expect(WORLD_ANCHORS.home.parkedCar.position.toArray()).toEqual([43.8, 0, 93.2]);
    expect(WORLD_ANCHORS.home.frontDoor.position.toArray()).toEqual([50.5, 0, 99.55]);
    expect(WORLD_ANCHORS.home.interior.position.toArray()).toEqual([50.5, 0, 102.3]);
    expect(WORLD_ANCHORS.home.shiran.position.toArray()).toEqual([48.55, 0, 102.35]);
    expect(WORLD_ANCHORS.home.kitchen.position.toArray()).toEqual([53.05, 0, 105.35]);

    for (const anchor of [
      WORLD_ANCHORS.road.lotExit,
      WORLD_ANCHORS.road.midRoute,
      WORLD_ANCHORS.home.driveway,
      WORLD_ANCHORS.home.parkedCar,
      WORLD_ANCHORS.home.frontDoor,
      WORLD_ANCHORS.home.interior,
      WORLD_ANCHORS.home.shiran,
      WORLD_ANCHORS.home.kitchen,
    ]) {
      expect(anchor.floor).toBe(1);
    }
  });

  it('resolves floor regions and HUD zones across the new district in English and Hebrew', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision);

    expect(resolveFloorRegion(WORLD_ANCHORS.road.lotExit.position)?.id).toBe('reg-road');
    expect(resolveFloorRegion(WORLD_ANCHORS.road.midRoute.position)?.zone).toBe('Road');
    expect(resolveFloorRegion(WORLD_ANCHORS.home.driveway.position)?.zone).toBe('Residential');
    expect(resolveFloorRegion(WORLD_ANCHORS.home.frontDoor.position)?.zone).toBe('Home');
    expect(resolveFloorRegion(WORLD_ANCHORS.home.interior.position)?.id).toBe('reg-home');
    expect(world.getZoneAt(WORLD_ANCHORS.parking.kfirCar.position, 1)).toBe('Parking Lot');
    expect(world.getZoneAt(WORLD_ANCHORS.road.midRoute.position, 1)).toBe('Road');
    expect(world.getZoneAt(WORLD_ANCHORS.home.driveway.position, 1)).toBe('Residential');
    expect(world.getZoneAt(WORLD_ANCHORS.home.kitchen.position, 1)).toBe('Home');

    expect(TRANSLATIONS.en['zone.Road']).toBe('Road');
    expect(TRANSLATIONS.en['zone.Residential']).toBe('Residential Street');
    expect(TRANSLATIONS.en['zone.Home']).toBe('Home');
    expect(TRANSLATIONS.he['zone.Road']).toBe('כביש');
    expect(TRANSLATIONS.he['zone.Residential']).toBe('רחוב מגורים');
    expect(TRANSLATIONS.he['zone.Home']).toBe('הבית');
  });

  it('keeps the lot-to-home route clear for walking and driving, and reaches the door and kitchen', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision);

    expect(world.root.getObjectByName('ResidentialDistrict')).toBeDefined();
    expect(world.root.getObjectByName('ShiranHome')).toBeDefined();
    const shiran = world.root.getObjectByName('npc-shiran')!;
    expect(shiran).toBeDefined();
    expect(shiran.getObjectByName('FemalePonytail')).toBeDefined();
    expect(shiran.getObjectByName('FemaleCurlyHair')).toBeUndefined();
    const shiranHead = shiran.getObjectByName('NpcHead') as THREE.Mesh;
    expect((shiranHead.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xb88462);
    expect(world.root.getObjectByName('home-front-door')).toBeDefined();
    expect(world.root.getObjectByName('home-pan')).toBeDefined();
    expect(world.root.getObjectByName('home-steak')).toBeDefined();
    expect(world.root.getObjectByName('home-beer')).toBeDefined();
    expect(world.root.getObjectByName('home-keys')).toBeDefined();
    expect(world.root.getObjectByName('home-watch')).toBeDefined();
    const verge = world.root.getObjectByName('district-verge')!;
    const road = world.root.getObjectByName('road-connector')!;
    const street = world.root.getObjectByName('residential-street')!;
    const driveway = world.root.getObjectByName('home-driveway')!;
    const homeFloor = world.root.getObjectByName('home-floor')!;
    expect(verge.position.y).toBeLessThan(road.position.y);
    expect(verge.position.y).toBeLessThan(street.position.y);
    expect(verge.position.y).toBeLessThan(driveway.position.y);
    expect(verge.position.y).toBeLessThan(homeFloor.position.y);
    expect(collision.getColliders().find((c) => c.id === 'parking-bound-s')).toBeDefined();
    expect(collision.getColliders().find((c) => c.id === 'home-front-door')).toBeUndefined();
    // Front door is locked until the final drive-home objective.
    const doorLock = collision.getColliders().find((c) => c.id === 'home-door-lock');
    expect(doorLock?.enabled).toBe(true);
    expect(
      collision.isPositionClear(WORLD_ANCHORS.home.frontDoor.position, PLAYER_CONFIG.radius, PLAYER_CONFIG.height),
    ).toBe(false);
    collision.setColliderEnabled('home-door-lock', false);

    const route = [
      new THREE.Vector3(50.5, 0, 70.0),
      WORLD_ANCHORS.road.lotExit.position,
      WORLD_ANCHORS.road.midRoute.position,
      new THREE.Vector3(50.5, 0, 92.0),
      WORLD_ANCHORS.home.driveway.position,
      WORLD_ANCHORS.home.frontDoor.position,
      WORLD_ANCHORS.home.interior.position,
      WORLD_ANCHORS.home.kitchen.position,
    ];
    for (const point of route) {
      expect(collision.isPositionClear(point, PLAYER_CONFIG.radius, PLAYER_CONFIG.height)).toBe(true);
    }
    expect(
      collision.isPositionClear(WORLD_ANCHORS.home.driveway.position, 1.05, 1.6),
    ).toBe(true);

    const walker = new PlayerController(new THREE.Vector3(50.5, 0, 70.0), collision);
    for (let i = 0; i < 280; i++) {
      walker.update(1 / 60, makeInput({ moveZ: 1, sprint: true }), Math.PI);
      if (walker.position.z >= WORLD_ANCHORS.home.frontDoor.position.z) break;
    }
    expect(walker.position.z).toBeGreaterThanOrEqual(WORLD_ANCHORS.home.frontDoor.position.z - 0.05);
    expect(world.getZoneAt(walker.position, walker.getFloorState().committedFloor)).toBe('Home');

    for (let i = 0; i < 80; i++) {
      walker.update(1 / 60, makeInput({ moveZ: 1, sprint: true }), Math.PI);
      if (walker.position.z >= WORLD_ANCHORS.home.interior.position.z) break;
    }
    expect(walker.position.z).toBeGreaterThanOrEqual(WORLD_ANCHORS.home.interior.position.z - 0.1);

    const bus = new EventBus<GameEvents>();
    const interactions = new InteractionManager(bus, collision);
    const kfirRig = createKfirModel(world.palette);
    const driver = new PlayerController(new THREE.Vector3(52.1, 0, 70.0), collision, bus);
    const vehicles = new VehicleManager(world.palette, collision, interactions, bus, kfirRig, driver);
    const car = vehicles.spawnVehicle({
      id: 'car-kfir',
      name: 'Car',
      position: new THREE.Vector3(50.5, 0, 70.0),
      yaw: 0,
      bodyMat: world.palette.carColors[0],
    });
    vehicles.enterVehicle(car);
    const traffic = new RoadTrafficSystem(world.palette, collision);
    for (let i = 0; i < 20; i++) {
      traffic.update(1 / 60, car.position);
      vehicles.updateDriving(1 / 60, makeInput(), true);
    }
    for (let i = 0; i < 260; i++) {
      traffic.update(1 / 60, car.position);
      vehicles.updateDriving(1 / 60, makeInput({ moveZ: 1, sprint: true }), true);
      if (car.position.z >= WORLD_ANCHORS.home.driveway.position.z) break;
    }
    expect(car.position.z).toBeGreaterThan(WORLD_ANCHORS.road.lotExit.position.z);
    expect(car.position.z).toBeGreaterThanOrEqual(WORLD_ANCHORS.home.driveway.position.z - 0.4);
    expect(car.position.y).toBe(0);
  });

  it('places the Giant on the outdoor Floor 3 landing and the Wolt bag on the upstairs staff table', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision);
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    expect(world.root.getObjectByName('f2-staff-lunch-table')).toBeDefined();
    expect(world.root.getObjectByName('f2-staff-lunch-chair')).toBeDefined();
    const giantChair = world.root.getObjectByName('stair-giant-chair');
    expect(giantChair).toBeDefined();
    expect(giantChair!.position.y).toBeCloseTo(11.4 + 0.24, 4);
    const giant = handles.npcs.find((n) => n.id === 'npc-giant');
    expect(giant).toBeDefined();
    expect(giant!.floor).toBe(3);
    expect(giant!.getWorldPosition().y).toBeCloseTo(11.4, 4);
    expect(giant!.isSeated()).toBe(true);
    expect(giant!.meshGroup.getObjectByName('giant-smoke')).toBeDefined();
    const giantHead = giant!.meshGroup.getObjectByName('NpcHead') as THREE.Mesh;
    expect((giantHead.material as THREE.MeshStandardMaterial).color.getHex()).toBe(0xf0c9b2);
    expect(WORLD_ANCHORS.restaurantF2.woltOrder.floor).toBe(2);
    expect(WORLD_ANCHORS.restaurantF2.woltOrder.position.y).toBeCloseTo(5.8, 5);
  });

  it('lets road traffic leave instead of wrapping the same two cars forever', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision);
    const traffic = new RoadTrafficSystem(world.palette, collision);
    const start = traffic.getCars();
    expect(start.length).toBeGreaterThanOrEqual(2);
    const watched = start[0];
    let leftRoad = false;
    for (let i = 0; i < 240; i++) {
      traffic.update(1 / 20, new THREE.Vector3(50.5, 0, 70));
      const still = traffic.getCars().find((c) => c.id === watched.id);
      if (!still) {
        leftRoad = true;
        break;
      }
    }
    expect(leftRoad).toBe(true);
  });
});
