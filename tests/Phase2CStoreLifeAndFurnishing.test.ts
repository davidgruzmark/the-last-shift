import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { InteractionManager } from '../src/interaction/InteractionManager';
import { CUSTOMER_DEFS, CustomerAISystem, randomBrowsingPause } from '../src/npcs/CustomerAI';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';

describe('Phase 2C: Store Life, Civilian Customers, Shopping Carts & Enriched Furnishing', () => {
  it('spawns diverse casual civilian customers and shopping carts on Floor 1 and Floor 2 cleanly without blocking walkways or NPCs', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const customerAI = new CustomerAISystem(world.palette, collision);
    expect(customerAI.getCustomerCount()).toBe(12);
    expect(customerAI.getCartCount()).toBe(6);
    expect(CUSTOMER_DEFS.every((c) => c.visual.casual === true)).toBe(true);
    for (const customer of CUSTOMER_DEFS) {
      expect(customer.speed).toBeLessThanOrEqual(1.35);
      expect(customer.pauseDuration).toBeGreaterThanOrEqual(3);
      expect(customer.pauseDuration).toBeLessThanOrEqual(8);
    }
    for (let i = 0; i < 50; i++) {
      const pause = randomBrowsingPause(4);
      expect(pause).toBeGreaterThanOrEqual(3);
      expect(pause).toBeLessThanOrEqual(8);
    }

    // All customers and their carts start on open floor tiles clear of walls & furniture
    // (Seated Restaurant customers intentionally sit inside table/chair bounds.)
    for (const st of customerAI.getCustomerStates()) {
      if (!st.seated && st.escalatorPhase === 'none') {
        expect(collision.isPositionClear(st.position, 0.34, 1.75)).toBe(true);
      }
      if (st.cartPosition) {
        expect(collision.isPositionClear(st.cartPosition, 0.34, 1.0)).toBe(true);
      }
    }

    // All key NPCs and mission anchors remain unobstructed after showroom furnishing enrichment
    for (const npc of handles.npcs) {
      const ignoreIds =
        npc.id === 'guard-avi'
          ? [...npc.colliderIds, 'ctrl-chair-b']
          : npc.id === 'npc-giant'
            ? [...npc.colliderIds, 'stair-giant-chair']
            : npc.colliderIds;
      expect(collision.isPositionClear(npc.getWorldPosition(), 0.36, 1.75, ignoreIds)).toBe(true);
    }
    const criticalAnchors = [
      WORLD_ANCHORS.controlRoom.eastDoorExit,
      WORLD_ANCHORS.showroom.malmWatchBox,
      WORLD_ANCHORS.showroom.m5EmptyDisplay,
      WORLD_ANCHORS.controlRoom.spareKeycard,
      WORLD_ANCHORS.warehouse.beerWeihenstephaner,
    ];
    for (const anchor of criticalAnchors) {
      expect(collision.isPositionClear(anchor.position, 0.34, 1.7)).toBe(true);
    }
  });

  it('moves civilian customers and carts smoothly on varied routes, pauses to browse, and yields/steers clear of Kfir', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);

    const customerAI = new CustomerAISystem(world.palette, collision);
    const initialStates = customerAI.getCustomerStates();

    // Place Kfir directly ahead of customer[0]'s path on Floor 1 West aisle
    const kfirPos = new THREE.Vector3(17.6, 0, -6.0);
    for (let i = 0; i < 360; i++) {
      customerAI.update(1 / 30, kfirPos, 1, handles.npcs);
    }

    const updated = customerAI.getCustomerStates();
    let movedCount = 0;
    for (let i = 0; i < updated.length; i++) {
      const distMoved = updated[i].position.distanceTo(initialStates[i].position);
      if (distMoved > 0.5) movedCount += 1;
      if (!updated[i].seated && updated[i].escalatorPhase === 'none') {
        expect(
          collision.isPositionClear(updated[i].position, 0.34, 1.75),
          `${updated[i].id} at ${updated[i].position.toArray().join(',')}`,
        ).toBe(true);
      }
      if (updated[i].cartPosition) {
        expect(collision.isPositionClear(updated[i].cartPosition!, 0.34, 1.0)).toBe(true);
        // Cart remains tethered in front of its pushing customer
        expect(updated[i].cartPosition!.distanceTo(updated[i].position)).toBeLessThan(1.35);
      }
      // Customers never interpenetrate Kfir on the same floor
      if (updated[i].floor === 1 && updated[i].escalatorPhase === 'none') {
        expect(updated[i].position.distanceTo(kfirPos)).toBeGreaterThan(0.55);
      }
    }
    expect(movedCount).toBeGreaterThanOrEqual(7);
  });

  it('populates Warehouse order pickup kiosks, varied flat-pack boxes, and Checkout Hall staff cashiers', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const world = new WorldManager(assets, collision, []);

    const warehouse = world.root.getObjectByName('SelfServeWarehouse');
    expect(warehouse).toBeDefined();

    // Verify 2 self-service Order Pickup Kiosks with touchscreens exist in the Warehouse
    const kiosks: THREE.Object3D[] = [];
    warehouse?.traverse((obj) => {
      if (obj.userData.isOrderPickupKiosk) {
        kiosks.push(obj);
      }
    });
    expect(kiosks.length).toBeGreaterThanOrEqual(2);
    for (const kiosk of kiosks) {
      expect(kiosk.getObjectByName('KioskTouchscreen')).toBeDefined();
    }

    // Verify varied Warehouse flat-pack & small/medium box batches
    expect(warehouse?.getObjectByName('WarehouseBoxes_Labeled')).toBeDefined();
    expect(warehouse?.getObjectByName('WarehouseBoxes_Kraft')).toBeDefined();
    expect(warehouse?.getObjectByName('WarehouseBoxes_WhiteFlatPack')).toBeDefined();
    expect(warehouse?.getObjectByName('WarehouseBoxes_IkeaBlue')).toBeDefined();

    // Verify Warehouse entrance and ball pickup zone remain unobstructed
    expect(collision.isPositionClear(WORLD_ANCHORS.warehouse.entrance.position, 0.4, 1.75)).toBe(true);
    expect(collision.isPositionClear(WORLD_ANCHORS.warehouse.ballPickup.position, 0.5, 1.0)).toBe(true);

    // Verify Checkout Hall has IKEA staff cashiers stationed behind checkout lanes
    const checkoutHall = world.root.getObjectByName('CheckoutHall');
    expect(checkoutHall).toBeDefined();
    const cashiers: THREE.Object3D[] = [];
    checkoutHall?.traverse((obj) => {
      if (obj.userData.isCheckoutCashier) {
        cashiers.push(obj);
      }
    });
    // East four lanes are staffed; the separated west pair is
    // self-service checkout with kiosks and no cashier NPCs.
    expect(cashiers.length).toBe(4);
    const selfCheckouts: THREE.Object3D[] = [];
    checkoutHall?.traverse((obj) => {
      if (obj.userData.isSelfCheckout) selfCheckouts.push(obj);
    });
    expect(selfCheckouts.length).toBe(2);
    expect(checkoutHall?.getObjectByName('SelfCheckout_OverheadSign')).toBeDefined();
  });
});
