import * as THREE from 'three';
import { createNpcModel } from '../assets/characters/NpcModel';
import {
  createAlexDrawerUnit,
  createBestaTvBench,
  createBillyBookcase,
  createCoffeeTable,
  createDiningSet,
  createFloorLamp,
  createHemnesDresser,
  createKallaxUnit,
  createKitchenDisplay,
  createLackSideTable,
  createMalmBed,
  createNightstand,
  createOfficeDesk,
  createPoangChair,
  createPottedPlant,
  createProductPlacard,
  createRestaurantCounter,
  createRestaurantTable,
  createRug,
  createSofa,
  createWardrobe,
} from '../assets/environments/IkeaFurnitureAssets';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { CollisionManager } from './CollisionManager';
import { buildRestrooms } from './RestroomBuilder';
import { addBox, addWallSegment, createCanvasSignMaterial, placeProp } from './WorldGeometryHelpers';

export const FLOOR2_Y = 5.8;
const FLOOR2_SLAB_CENTER_Y = 5.6;
const FLOOR2_SLAB_THICKNESS = 0.4;
const FLOOR2_CEILING_Y = 10.6;

/**
 * Builds the Upper Level (Floor 2, Y = 5.8m) IKEA Rishon LeZion Showroom:
 * - Perimeter floor slabs leaving Central Atrium opening x [19.8, 30.2], z [2.0, 12.6]
 * - Glass Atrium balustrades (preventing drops into F1 while keeping views open)
 * - Winding Showroom departments (Living Room, Home Office, Bedrooms, Kitchens & Dining)
 * - Upstairs IKEA Restaurant & Mezzanine lounge
 */
export function buildShowroomFloor2(
  palette: MaterialPalette,
  collision: CollisionManager,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ShowroomFloor2';

  // --- 1. Floor 2 Slabs with explicit floor: 2 SurfaceMeta ---
  // West Wing: x [7, 19.8], z [-14, 24]
  addBox(group, collision, 'f2-slab-west', 13.4, FLOOR2_SLAB_CENTER_Y, 5.0, 12.8, FLOOR2_SLAB_THICKNESS, 38.0, palette.showroomFloor, {
    castShadow: false,
    surfaceMeta: { floor: 2, zoneId: 'Showroom' },
  });
  // East-North Wing (Restaurant): x [30.2, 45], z [-14, 2.0]
  addBox(group, collision, 'f2-slab-east-n', 37.6, FLOOR2_SLAB_CENTER_Y, -6.0, 14.8, FLOOR2_SLAB_THICKNESS, 16.0, palette.showroomFloor, {
    castShadow: false,
    surfaceMeta: { floor: 2, zoneId: 'Restaurant' },
  });
  // East-South Wing (Kitchens & Dining): x [30.2, 45], z [2.0, 24]
  addBox(group, collision, 'f2-slab-east-s', 37.6, FLOOR2_SLAB_CENTER_Y, 13.0, 14.8, FLOOR2_SLAB_THICKNESS, 22.0, palette.showroomFloor, {
    castShadow: false,
    surfaceMeta: { floor: 2, zoneId: 'Showroom' },
  });
  // North Bridge / Escalator & Stair Top Landing: x [19.8, 30.2], z [-14, 2.0]
  addBox(group, collision, 'f2-slab-north', 25.0, FLOOR2_SLAB_CENTER_Y, -6.0, 10.4, FLOOR2_SLAB_THICKNESS, 16.0, palette.showroomFloor, {
    castShadow: false,
    surfaceMeta: { floor: 2, zoneId: 'Showroom' },
  });
  // South Mezzanine Bridge: x [19.8, 30.2], z [12.6, 24]
  addBox(group, collision, 'f2-slab-south', 25.0, FLOOR2_SLAB_CENTER_Y, 18.3, 10.4, FLOOR2_SLAB_THICKNESS, 11.4, palette.showroomFloor, {
    castShadow: false,
    surfaceMeta: { floor: 2, zoneId: 'Showroom' },
  });

  // --- 2. Floor 2 Ceiling & Atrium Skylight ---
  // Top sits at Y = 11.22 (0.02m cleanly below Floor 3 Service Corridor floor bottom 11.24) to prevent Z-fighting.
  addBox(group, collision, 'f2-ceiling', 26.0, FLOOR2_CEILING_Y + 0.31, 5.0, 38.0, 0.62, 38.0, palette.ceiling, {
    castShadow: false,
    receiveShadow: false,
  });

  // Cool bright skylight frame over Atrium
  const skylight = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.08, 9.6), palette.lightPanel);
  skylight.position.set(25.0, FLOOR2_CEILING_Y - 0.04, 7.3);
  group.add(skylight);

  [-8, 0, 10, 19].forEach((z) => {
    [13, 38].forEach((x) => {
      const panel = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.08, 0.7), palette.lightPanel);
      panel.position.set(x, FLOOR2_CEILING_Y - 0.04, z);
      group.add(panel);
    });
  });

  // --- 3. Atrium Glass Balustrades (Solid waist-high safety glass around cutout) ---
  const addBalustrade = (id: string, x: number, z: number, w: number, d: number): void => {
    const railH = 1.15;
    addBox(group, collision, id, x, FLOOR2_Y + railH / 2, z, w, railH, d, palette.glass, {
      castShadow: false,
      receiveShadow: false,
      blocksCamera: false,
    });
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w + 0.03, 0.06, d + 0.03), palette.metalDark);
    cap.position.set(x, FLOOR2_Y + railH + 0.03, z);
    group.add(cap);
  };

  addBalustrade('f2-atrium-rail-w', 19.86, 7.3, 0.14, 10.6);
  addBalustrade('f2-atrium-rail-e', 30.14, 7.3, 0.14, 10.6);
  addBalustrade('f2-atrium-rail-s', 25.0, 12.54, 10.18, 0.14);

  // --- 4. Winding Showroom Department Partition Walls ---
  // Low divider between Living Room (z > -2) and Home Office (z < -2), open passage East [15.5, 19.5]
  addWallSegment(group, collision, 'f2-div-living-office', 11.2, -1.6, 8.2, 0.24, 3.2, palette.wall, palette, FLOOR2_Y, false);
  // Divider between Living Room and Bedrooms (z = 12.6), open passage x [14.5, 19.5]
  addWallSegment(group, collision, 'f2-div-living-bed', 10.6, 12.6, 7.0, 0.24, 3.2, palette.wall, palette, FLOOR2_Y, false);
  // Divider between Restaurant (z < 2.0) and Kitchens (z > 2.0) with wide archway x [31, 36.5]
  addWallSegment(group, collision, 'f2-div-rest-kitchen', 40.6, 2.0, 8.6, 0.24, 3.6, palette.wall, palette, FLOOR2_Y, false);

  // Floor 2 Yellow Showroom Path Arrows
  const addF2Arrow = (x: number, z: number, rotY: number): void => {
    const arrow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), palette.floorArrow);
    arrow.rotation.x = -Math.PI / 2;
    arrow.rotation.z = rotY;
    arrow.position.set(x, FLOOR2_Y + 0.025, z);
    arrow.receiveShadow = true;
    group.add(arrow);
  };
  addF2Arrow(21.6, 0.4, Math.PI / 2); // Off up-escalator -> turn West into Living Room
  addF2Arrow(16.6, 4.2, Math.PI); // South through Living Room
  addF2Arrow(16.6, 15.2, -Math.PI / 2); // East across Mezzanine Bridge
  addF2Arrow(25.0, 18.0, -Math.PI / 2); // Toward Kitchens
  addF2Arrow(33.5, 8.0, 0); // North toward Restaurant
  addF2Arrow(32.5, -2.5, Math.PI / 2); // West toward Down Escalator & Stairs

  // --- 5. Living Room Showroom Department (West Wing, Floor 2) ---
  const livingRug = createRug(5.2, 4.2, palette.rugBeige);
  livingRug.position.set(12.2, FLOOR2_Y + 0.02, 6.2);
  group.add(livingRug);
  placeProp(group, collision, 'f2-sr-sofa', createSofa(palette), 12.2, 4.4, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-coffee', createCoffeeTable(palette), 12.2, 6.2, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-poang', createPoangChair(palette), 14.5, 6.3, -Math.PI * 0.65, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-kallax', createKallaxUnit(palette), 9.4, 6.2, Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-living-lamp', createFloorLamp(palette), 10.2, 4.4, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-living-plant', createPottedPlant(palette), 15.2, 4.2, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-living-media', createKallaxUnit(palette), 12.2, -0.7, Math.PI, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-lack', createLackSideTable(palette), 14.0, 4.5, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-besta', createBestaTvBench(palette), 11.4, 11.7, Math.PI, FLOOR2_Y);
  // Extra Living Room storage & shelves along West wall (clear of maya, mor, m5, walkways)
  placeProp(group, collision, 'f2-sr-living-billy', createBillyBookcase(palette), 8.6, 2.2, Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-living-hemnes', createHemnesDresser(palette), 8.8, 9.6, Math.PI / 2, FLOOR2_Y);

  // Lived-in Living Room tabletop props (vase, stacked books, ceramic mugs, frame, woven basket)
  addVaseProp(group, palette, 12.0, FLOOR2_Y + 0.46, 6.15);
  addBookStackProp(group, palette, 12.45, FLOOR2_Y + 0.46, 6.28);
  addMugProp(group, palette, 14.0, FLOOR2_Y + 0.47, 4.48, palette.ikeaBlue);
  addPictureFrameProp(group, palette, 8.85, FLOOR2_Y + 1.06, 9.6, Math.PI / 2);
  addWovenBasketProp(group, palette, 9.4, FLOOR2_Y, 7.35);

  const poangTag = createProductPlacard(palette, 'POÄNG');
  poangTag.position.set(15.3, FLOOR2_Y, 7.3);
  const kallaxTag = createProductPlacard(palette, 'KALLAX');
  kallaxTag.position.set(9.6, FLOOR2_Y, 8.0);
  const lackTag = createProductPlacard(palette, 'LACK');
  lackTag.position.set(14.1, FLOOR2_Y, 5.2);
  const bestaTag = createProductPlacard(palette, 'BESTÅ');
  bestaTag.position.set(12.8, FLOOR2_Y, 11.4);
  group.add(poangTag, kallaxTag, lackTag, bestaTag);

  // --- 6. North-West Study & Workspaces (Floor 2) ---
  const officeRug = createRug(5.0, 5.2, palette.rugBeige);
  officeRug.position.set(12.2, FLOOR2_Y + 0.02, -8.2);
  group.add(officeRug);
  placeProp(group, collision, 'f2-office-billy', createBillyBookcase(palette), 9.0, -8.5, Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-billy-2', createBillyBookcase(palette), 9.0, -4.4, Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-kallax', createKallaxUnit(palette), 14.5, -12.6, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-hemnes', createHemnesDresser(palette), 11.4, -13.1, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-desk-1', createOfficeDesk(palette), 11.8, -5.8, Math.PI, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-desk-2', createOfficeDesk(palette), 11.8, -10.8, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-alex', createAlexDrawerUnit(palette), 10.3, -5.8, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-alex-2', createAlexDrawerUnit(palette), 10.3, -10.8, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-lamp', createFloorLamp(palette), 9.0, -12.2, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-office-plant', createPottedPlant(palette), 16.4, -11.5, 0, FLOOR2_Y);

  // Lived-in Study props (mugs, book stacks, desk frame, basket)
  addMugProp(group, palette, 12.25, FLOOR2_Y + 0.78, -5.7, palette.ikeaYellow);
  addBookStackProp(group, palette, 11.35, FLOOR2_Y + 0.78, -10.75);
  addPictureFrameProp(group, palette, 11.4, FLOOR2_Y + 1.06, -13.05, 0);
  addWovenBasketProp(group, palette, 15.6, FLOOR2_Y, -12.6);

  const billyTag = createProductPlacard(palette, 'BILLY');
  billyTag.position.set(9.4, FLOOR2_Y, -6.5);
  const alexTag = createProductPlacard(palette, 'ALEX');
  alexTag.position.set(10.3, FLOOR2_Y, -4.9);
  const markusTag = createProductPlacard(palette, 'MARKUS');
  markusTag.position.set(12.0, FLOOR2_Y, -4.6);
  group.add(billyTag, alexTag, markusTag);

  // --- 7. South-West Bedrooms Department (Floor 2) ---
  const bedRug = createRug(5.0, 4.6, palette.ikeaBlue);
  bedRug.position.set(12.2, FLOOR2_Y + 0.02, 18.2);
  group.add(bedRug);
  placeProp(group, collision, 'f2-sr-malm-bed', createMalmBed(palette), 12.2, 18.4, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-billy', createBillyBookcase(palette), 9.0, 17.8, Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-wardrobe', createWardrobe(palette), 9.0, 21.6, Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-wardrobe-2', createWardrobe(palette), 12.2, 22.8, Math.PI, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-hemnes', createHemnesDresser(palette), 9.0, 15.6, Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-hemnes-2', createHemnesDresser(palette), 15.2, 22.8, Math.PI, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-kallax', createKallaxUnit(palette), 11.8, 13.4, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-stand-l', createNightstand(palette), 10.5, 17.3, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-stand-r', createNightstand(palette), 13.9, 17.3, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-lamp', createFloorLamp(palette), 15.0, 15.1, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-bed-plant', createPottedPlant(palette), 8.8, 14.5, 0, FLOOR2_Y);

  // Lived-in Bedroom props (nightstand mug, frame, dresser vase, books, basket)
  addMugProp(group, palette, 10.5, FLOOR2_Y + 0.56, 17.3, palette.terracotta);
  addPictureFrameProp(group, palette, 13.9, FLOOR2_Y + 0.56, 17.3, 0);
  addVaseProp(group, palette, 15.1, FLOOR2_Y + 1.06, 22.75);
  addBookStackProp(group, palette, 9.05, FLOOR2_Y + 1.06, 15.55);
  addWovenBasketProp(group, palette, 10.3, FLOOR2_Y, 22.7);

  const malmTag = createProductPlacard(palette, 'MALM');
  malmTag.position.set(14.8, FLOOR2_Y, 20.3);
  const paxTag = createProductPlacard(palette, 'PAX');
  paxTag.position.set(9.9, FLOOR2_Y, 21.4);
  const hemnesTag = createProductPlacard(palette, 'HEMNES');
  hemnesTag.position.set(9.8, FLOOR2_Y, 15.6);
  group.add(malmTag, paxTag, hemnesTag);

  // --- 8. East-South Kitchens & Dining Department (Floor 2, North of Restrooms) ---
  const diningRug = createRug(4.4, 3.6, palette.rugBeige);
  diningRug.position.set(35.0, FLOOR2_Y + 0.02, 6.2);
  group.add(diningRug);
  placeProp(group, collision, 'f2-sr-kitchen-1', createKitchenDisplay(palette), 41.2, 8.6, -Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-dining-set', createDiningSet(palette), 35.0, 6.2, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-kitchen-pantry', createBillyBookcase(palette), 39.5, 2.65, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-kitchen-plant-1', createPottedPlant(palette), 31.4, 3.2, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-kitchen-plant-2', createPottedPlant(palette), 43.2, 12.6, 0, FLOOR2_Y);

  // Lived-in Kitchen props (mugs, vase on dining table, basket)
  addVaseProp(group, palette, 35.0, FLOOR2_Y + 0.8, 6.2);
  addMugProp(group, palette, 41.1, FLOOR2_Y + 0.96, 7.6, palette.ikeaBlue);
  addMugProp(group, palette, 41.1, FLOOR2_Y + 0.96, 7.82, palette.ikeaYellow);
  addWovenBasketProp(group, palette, 41.2, FLOOR2_Y, 2.75);

  // --- 8b. Relocated Kitchen & Dining Vignette (Left of Restaurant, f2-slab-north: x [20.5..29.5], z [-13.2..-4.5]) ---
  const relocatedRug = createRug(4.2, 3.8, palette.rugBeige);
  relocatedRug.position.set(25.0, FLOOR2_Y + 0.02, -7.8);
  group.add(relocatedRug);
  placeProp(group, collision, 'f2-sr-kitchen-2', createKitchenDisplay(palette), 25.0, -12.8, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-dining-table', createRestaurantTable(palette), 25.0, -7.8, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-kitchen-kallax', createKallaxUnit(palette), 21.4, -8.5, Math.PI / 2, FLOOR2_Y);
  placeProp(group, collision, 'f2-sr-relocated-hemnes', createHemnesDresser(palette), 28.6, -9.8, -Math.PI / 2, FLOOR2_Y);
  addVaseProp(group, palette, 25.25, FLOOR2_Y + 0.8, -7.75);
  addBookStackProp(group, palette, 28.55, FLOOR2_Y + 1.06, -9.8);
  addMugProp(group, palette, 24.1, FLOOR2_Y + 0.96, -12.75, palette.terracotta);

  // --- 8c. Floor 2 Restrooms (South-East footprint x [35.0..44.6], z [13.6..20.8]) ---
  const restrooms = buildRestrooms(palette, collision);
  group.add(restrooms);

  // --- 9. IKEA Restaurant Wing (North-East, Floor 2) ---
  const restFloor = new THREE.Mesh(new THREE.BoxGeometry(13.6, 0.02, 14.4), palette.floor);
  restFloor.position.set(37.6, FLOOR2_Y + 0.022, -6.2);
  restFloor.receiveShadow = true;
  group.add(restFloor);

  const restSign = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.05, 0.14), palette.restaurantSign);
  // Mounted cleanly proud of the showroom-north-e partition wall (south face at z = -14.00)
  restSign.position.set(37.6, FLOOR2_Y + 3.8, -13.9);
  group.add(restSign);

  const menuMat = createCanvasSignMaterial(512, 128, 0x14171c, (ctx, cw, ch) => {
    ctx.fillStyle = '#14171c';
    ctx.fillRect(0, 0, cw, ch);
    ctx.strokeStyle = '#ffda1a';
    ctx.lineWidth = 4;
    ctx.strokeRect(4, 4, cw - 8, ch - 8);
    ctx.fillStyle = '#ffda1a';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('TODAY AT IKEA RESTAURANT', 18, 30);
    ctx.fillStyle = '#f4f1ea';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('• SWEDISH MEATBALLS (12) .... 29 NIS', 18, 60);
    ctx.fillText('• RIBEYE SPECIAL (MEDIUM) ... 59 NIS', 18, 84);
    ctx.fillStyle = '#7ee2a8';
    ctx.font = 'bold 14px sans-serif';
    ctx.fillText('STAFF NOTE: CHECK JAM JAR FOR LOST WATCHES', 18, 110);
  });
  const menuBoard = new THREE.Mesh(new THREE.BoxGeometry(4.6, 1.05, 0.08), menuMat);
  menuBoard.name = 'Restaurant_MenuBoard';
  menuBoard.position.set(37.6, FLOOR2_Y + 2.55, -13.62);
  group.add(menuBoard);

  placeProp(group, collision, 'f2-rest-counter', createRestaurantCounter(palette), 37.6, -12.1, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-rest-table-1', createRestaurantTable(palette), 34.0, -8.2, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-rest-table-2', createRestaurantTable(palette), 40.6, -8.2, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-rest-table-3', createRestaurantTable(palette), 34.0, -3.6, 0, FLOOR2_Y);
  placeProp(group, collision, 'f2-rest-table-4', createRestaurantTable(palette), 40.6, -3.6, 0, FLOOR2_Y);

  // Restaurant Cashier NPC behind counter (IKEA staff uniform, facing south toward customers)
  const cashierRig = createNpcModel(palette, {
    variant: 'female',
    hairStyle: 'ponytail',
    skinColor: 0xe6be9c,
    hairColor: 0x3b2618,
    shirtColor: 0xffda1a,
    pantsColor: 0x1f2b3a,
    badgeLabel: 'IKEA',
  });
  cashierRig.root.name = 'f2-rest-cashier';
  cashierRig.root.position.set(37.6, FLOOR2_Y, -13.25);
  cashierRig.root.rotation.y = 0; // Facing South (+Z) toward customers
  group.add(cashierRig.root);

  // POS Register on counter in front of cashier
  const posBase = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.12, 0.3), palette.metalDark);
  posBase.position.set(37.6, FLOOR2_Y + 1.1, -12.25);
  const posScreen = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.24, 0.04), palette.darkNavy);
  posScreen.position.set(37.6, FLOOR2_Y + 1.28, -12.3);
  posScreen.rotation.x = -0.25;
  group.add(posBase, posScreen);

  // American Soft-Serve Ice Cream Machine (מכונת גלידה אמריקאית) beside the west end of counter
  const iceCreamMachine = createSoftServeIceCreamMachine(palette);
  iceCreamMachine.position.set(34.2, FLOOR2_Y, -12.85);
  group.add(iceCreamMachine);
  collision.addBox(
    'f2-rest-ice-cream-machine',
    new THREE.Vector3(33.82, FLOOR2_Y, -13.22),
    new THREE.Vector3(34.58, FLOOR2_Y + 1.85, -12.48),
    true,
  );

  // Appetizing IKEA food displays along the restaurant counter & serving trays
  const counterTopY = FLOOR2_Y + 1.04;
  const drinkDispenser = createDrinkDispenserProp(palette);
  drinkDispenser.position.set(35.05, counterTopY, -12.18);
  group.add(drinkDispenser);

  const schnitzelCounter = createSchnitzelAndFriesTray(palette, 'f2-food-schnitzel-fries');
  schnitzelCounter.position.set(35.85, counterTopY, -12.02);
  group.add(schnitzelCounter);

  const meatballsCounter = createMeatballsLingonberryPlate(palette, 'f2-food-meatballs');
  meatballsCounter.position.set(36.75, counterTopY, -12.02);
  group.add(meatballsCounter);

  const cinnamonBunsCounter = createCinnamonBunsTray(palette, 'f2-food-cinnamon-buns');
  cinnamonBunsCounter.position.set(38.55, counterTopY, -12.02);
  group.add(cinnamonBunsCounter);

  const salmonSaladCounter = createSalmonSaladPlate(palette, 'f2-food-salmon-salad');
  salmonSaladCounter.position.set(39.45, counterTopY, -12.02);
  group.add(salmonSaladCounter);

  // Extra serving tray with schnitzel strips & fries on dining table 2
  const schnitzelTableTray = createSchnitzelAndFriesTray(palette, 'f2-table-schnitzel-fries');
  schnitzelTableTray.position.set(40.85, FLOOR2_Y + 0.8, -8.15);
  group.add(schnitzelTableTray);

  // Staff lunch table & two chairs where employees eat on Floor 2 (real tabletop + legs, matching restaurant furniture)
  const staffTableGroup = new THREE.Group();
  staffTableGroup.name = 'f2-staff-lunch-table';
  staffTableGroup.position.set(32.3, FLOOR2_Y, -1.35);
  const staffTop = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.07, 0.85), palette.wood);
  staffTop.position.y = 0.725;
  staffTop.castShadow = true;
  staffTop.receiveShadow = true;
  staffTableGroup.add(staffTop);
  [
    [-0.56, -0.32],
    [0.56, -0.32],
    [-0.56, 0.32],
    [0.56, 0.32],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.7, 0.07), palette.metalDark);
    leg.position.set(lx, 0.35, lz);
    leg.castShadow = true;
    staffTableGroup.add(leg);
  });
  group.add(staffTableGroup);
  collision.addBox(
    'f2-staff-lunch-table',
    new THREE.Vector3(32.3 - 0.675, FLOOR2_Y, -1.35 - 0.425),
    new THREE.Vector3(32.3 + 0.675, FLOOR2_Y + 0.76, -1.35 + 0.425),
    true,
  );

  const buildStaffChair = (name: string, cx: number, cz: number, backSideX: number): void => {
    const chair = new THREE.Group();
    chair.name = name;
    chair.position.set(cx, FLOOR2_Y, cz);
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), palette.ikeaBlue);
    seat.position.y = 0.45;
    seat.castShadow = true;
    seat.receiveShadow = true;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.42), palette.ikeaBlue);
    back.position.set(backSideX * 0.185, 0.68, 0);
    back.castShadow = true;
    chair.add(seat, back);
    [
      [-0.17, -0.17],
      [0.17, -0.17],
      [-0.17, 0.17],
      [0.17, 0.17],
    ].forEach(([lx, lz]) => {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.44, 0.045), palette.metalDark);
      leg.position.set(lx, 0.22, lz);
      chair.add(leg);
    });
    group.add(chair);
    collision.addBox(
      name,
      new THREE.Vector3(cx - 0.21, FLOOR2_Y, cz - 0.21),
      new THREE.Vector3(cx + 0.21, FLOOR2_Y + 0.48, cz + 0.21),
      true,
    );
  };
  buildStaffChair('f2-staff-lunch-chair', 33.4, -1.35, 1);
  buildStaffChair('f2-staff-lunch-chair-2', 31.2, -1.35, -1);

  return group;
}

// --- Lived-in Showroom Small Props (no extra collision, placed on surfaces/shelves) ---

function addVaseProp(parent: THREE.Group, palette: MaterialPalette, x: number, y: number, z: number): void {
  const vase = new THREE.Group();
  vase.name = 'f2-prop-vase';
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.085, 0.22, 8), palette.terracotta);
  body.position.y = 0.11;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 5), palette.foliage);
  stem.position.y = 0.26;
  const bloom = new THREE.Mesh(new THREE.DodecahedronGeometry(0.055, 0), palette.ikeaYellow);
  bloom.position.y = 0.34;
  vase.add(body, stem, bloom);
  vase.position.set(x, y, z);
  parent.add(vase);
}

function addBookStackProp(parent: THREE.Group, palette: MaterialPalette, x: number, y: number, z: number): void {
  const stack = new THREE.Group();
  stack.name = 'f2-prop-books';
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.17), palette.ikeaBlue);
  b1.position.y = 0.0225;
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.04, 0.15), palette.accentRed);
  b2.position.set(0.01, 0.065, -0.01);
  b2.rotation.y = 0.18;
  const b3 = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.035, 0.14), palette.white);
  b3.position.set(-0.01, 0.102, 0.01);
  b3.rotation.y = -0.14;
  stack.add(b1, b2, b3);
  stack.position.set(x, y, z);
  parent.add(stack);
}

function addMugProp(
  parent: THREE.Group,
  palette: MaterialPalette,
  x: number,
  y: number,
  z: number,
  mat: THREE.Material,
): void {
  const mug = new THREE.Group();
  mug.name = 'f2-prop-mug';
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.095, 8), mat);
  cup.position.y = 0.0475;
  const coffee = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.01, 8), palette.darkWood);
  coffee.position.y = 0.09;
  mug.add(cup, coffee);
  mug.position.set(x, y, z);
  parent.add(mug);
}

function addPictureFrameProp(
  parent: THREE.Group,
  palette: MaterialPalette,
  x: number,
  y: number,
  z: number,
  rotY: number,
): void {
  const frame = new THREE.Group();
  frame.name = 'f2-prop-frame';
  const border = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.28, 0.03), palette.darkWood);
  border.position.y = 0.14;
  border.rotation.x = -0.15;
  const art = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.034), palette.sofaBlue);
  art.position.y = 0.14;
  art.rotation.x = -0.15;
  frame.add(border, art);
  frame.position.set(x, y, z);
  frame.rotation.y = rotY;
  parent.add(frame);
}

function addWovenBasketProp(parent: THREE.Group, palette: MaterialPalette, x: number, y: number, z: number): void {
  const basket = new THREE.Group();
  basket.name = 'f2-prop-basket';
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.28, 8), palette.cardboard);
  body.position.y = 0.14;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.23, 0.04, 8), palette.wood);
  rim.position.y = 0.27;
  basket.add(body, rim);
  basket.position.set(x, y, z);
  parent.add(basket);
}

// --- Floor 2 Restaurant Upgrade Props ---

/** American soft-serve ice cream machine (מכונת גלידה אמריקאית) with twin levers & swirl cone display. */
function createSoftServeIceCreamMachine(palette: MaterialPalette): THREE.Group {
  const machine = new THREE.Group();
  machine.name = 'f2-rest-ice-cream-machine';

  const stainlessMat = new THREE.MeshStandardMaterial({
    color: 0xd8e0e8,
    roughness: 0.26,
    metalness: 0.72,
    flatShading: true,
  });
  const vanillaMat = new THREE.MeshStandardMaterial({ color: 0xfff8dc, roughness: 0.5, flatShading: true });
  const chocoMat = new THREE.MeshStandardMaterial({ color: 0x5c3a21, roughness: 0.55, flatShading: true });
  const waffleMat = new THREE.MeshStandardMaterial({ color: 0xd9a05b, roughness: 0.78, flatShading: true });

  // Main stainless cabinet
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.48, 0.66), stainlessMat);
  body.position.y = 0.74;

  // Blue/Yellow IKEA Soft-Serve header marquee
  const headerBlue = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.26, 0.68), palette.ikeaBlue);
  headerBlue.position.y = 1.61;
  const headerStripe = new THREE.Mesh(new THREE.BoxGeometry(0.72, 0.07, 0.7), palette.ikeaYellow);
  headerStripe.position.y = 1.5;

  // Dispensing recess & drip tray
  const dripTray = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.06, 0.22), palette.metalDark);
  dripTray.position.set(0, 0.86, 0.36);

  // Twin soft-serve nozzles + center swirl lever
  [-0.14, 0, 0.14].forEach((lx) => {
    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.022, 0.1, 6), palette.metalGrey);
    nozzle.position.set(lx, 1.12, 0.36);
    const lever = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.18, 0.032), palette.metalDark);
    lever.position.set(lx, 1.24, 0.4);
    lever.rotation.x = 0.35;
    const knob = new THREE.Mesh(
      new THREE.SphereGeometry(0.028, 6, 6),
      lx < 0 ? vanillaMat : lx > 0 ? chocoMat : palette.ikeaYellow,
    );
    knob.position.set(lx, 1.32, 0.43);
    machine.add(nozzle, lever, knob);
  });

  // Decorative swirl ice cream cone topper on top of machine
  const displayCone = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 8), waffleMat);
  displayCone.rotation.x = Math.PI;
  displayCone.position.set(0, 1.84, 0.18);
  const swirl1 = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.14, 8), vanillaMat);
  swirl1.position.set(0, 1.98, 0.18);
  const swirl2 = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.12, 8), chocoMat);
  swirl2.position.set(0.01, 2.08, 0.18);

  // Side cone dispenser tube
  const coneTube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.56, 8), palette.glass);
  coneTube.position.set(-0.39, 1.2, 0.14);
  const stackedCones = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.22, 7), waffleMat);
  stackedCones.rotation.x = Math.PI;
  stackedCones.position.set(-0.39, 1.05, 0.14);

  machine.add(body, headerBlue, headerStripe, dripTray, displayCone, swirl1, swirl2, coneTube, stackedCones);
  return machine;
}

/** Crispy golden schnitzel strips & french fries tray (שניצלונים וצ'יפס). */
function createSchnitzelAndFriesTray(palette: MaterialPalette, name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;

  const schnitzelMat = new THREE.MeshStandardMaterial({ color: 0xc67c2c, roughness: 0.72, flatShading: true });
  const friesMat = new THREE.MeshStandardMaterial({ color: 0xf4c430, roughness: 0.65, flatShading: true });

  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.024, 0.38), palette.ikeaYellow);
  tray.position.y = 0.012;
  const plate = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.02, 0.3), palette.white);
  plate.position.y = 0.03;

  // 4 crispy schnitzel strips on left side of plate
  [
    [-0.12, -0.06, 0.12],
    [-0.08, 0.0, -0.08],
    [-0.13, 0.06, 0.2],
    [-0.05, 0.04, -0.15],
  ].forEach(([sx, sz, rot]) => {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.026, 0.048), schnitzelMat);
    strip.position.set(sx, 0.052, sz);
    strip.rotation.y = rot;
    group.add(strip);
  });

  // Pile of golden fries on right side of plate
  for (let i = 0; i < 8; i++) {
    const fry = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.018, 0.11), friesMat);
    fry.position.set(0.07 + (i % 4) * 0.028, 0.05 + Math.floor(i / 4) * 0.018, (i % 2 === 0 ? -0.02 : 0.02));
    fry.rotation.y = (i - 3.5) * 0.16;
    fry.rotation.z = (i % 3 - 1) * 0.15;
    group.add(fry);
  }

  // Small ketchup dip cup
  const dipCup = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.022, 0.03, 6), palette.white);
  dipCup.position.set(0.18, 0.055, -0.09);
  const ketchup = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.01, 6), palette.accentRed);
  ketchup.position.set(0.18, 0.07, -0.09);

  group.add(tray, plate, dipCup, ketchup);
  return group;
}

/** Swedish meatballs with mashed potatoes & lingonberry jam plate. */
function createMeatballsLingonberryPlate(palette: MaterialPalette, name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;

  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.024, 0.36), palette.ikeaBlue);
  tray.position.y = 0.012;
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.024, 10), palette.white);
  plate.position.y = 0.032;

  // Mashed potato mound
  const mash = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 7, 5),
    new THREE.MeshStandardMaterial({ color: 0xfff5d6, roughness: 0.78, flatShading: true }),
  );
  mash.scale.set(1.1, 0.55, 0.95);
  mash.position.set(-0.05, 0.055, -0.02);

  // Swedish meatballs
  [
    [0.04, -0.03],
    [0.08, 0.02],
    [0.02, 0.05],
    [0.07, -0.06],
    [-0.01, 0.02],
  ].forEach(([bx, bz]) => {
    const ball = new THREE.Mesh(new THREE.DodecahedronGeometry(0.026, 0), palette.meatballBrown);
    ball.position.set(bx, 0.062, bz);
    group.add(ball);
  });

  // Lingonberry jam dollop
  const jam = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), palette.accentRed);
  jam.scale.set(1.1, 0.5, 1.1);
  jam.position.set(-0.06, 0.052, 0.065);

  group.add(tray, plate, mash, jam);
  return group;
}

/** IKEA Kanelbullar cinnamon buns pastry tray. */
function createCinnamonBunsTray(palette: MaterialPalette, name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;

  const bunMat = new THREE.MeshStandardMaterial({ color: 0xb5692d, roughness: 0.72, flatShading: true });
  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.024, 0.36), palette.metalGrey);
  tray.position.y = 0.012;

  [
    [-0.14, -0.07],
    [0.0, -0.07],
    [0.14, -0.07],
    [-0.14, 0.07],
    [0.0, 0.07],
    [0.14, 0.07],
  ].forEach(([bx, bz]) => {
    const bun = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.058, 0.045, 8), bunMat);
    bun.position.set(bx, 0.045, bz);
    const icing = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 0.012, 7), palette.white);
    icing.position.set(bx, 0.07, bz);
    group.add(bun, icing);
  });

  group.add(tray);
  return group;
}

/** Nordic salmon fillet & fresh garden salad plate. */
function createSalmonSaladPlate(palette: MaterialPalette, name: string): THREE.Group {
  const group = new THREE.Group();
  group.name = name;

  const salmonMat = new THREE.MeshStandardMaterial({ color: 0xf4845f, roughness: 0.55, flatShading: true });
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.12, 0.024, 10), palette.white);
  plate.position.y = 0.016;

  const salmon = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.034, 0.075), salmonMat);
  salmon.position.set(-0.03, 0.044, -0.02);
  salmon.rotation.y = 0.25;

  // Salad greens & lemon wedge
  [
    [0.06, 0.03],
    [0.04, 0.06],
    [0.08, -0.02],
  ].forEach(([lx, lz]) => {
    const leaf = new THREE.Mesh(new THREE.DodecahedronGeometry(0.03, 0), palette.foliage);
    leaf.scale.set(1.2, 0.45, 1.0);
    leaf.position.set(lx, 0.04, lz);
    group.add(leaf);
  });

  const lemon = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.012, 6), palette.ikeaYellow);
  lemon.position.set(-0.04, 0.066, 0.05);

  group.add(plate, salmon, lemon);
  return group;
}

/** Self-serve beverage fountain dispenser & stacked IKEA drink cups. */
function createDrinkDispenserProp(palette: MaterialPalette): THREE.Group {
  const group = new THREE.Group();
  group.name = 'f2-food-drink-dispenser';

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.52, 0.34), palette.metalDark);
  body.position.y = 0.26;
  const header = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.12, 0.36), palette.ikeaBlue);
  header.position.y = 0.56;

  // 3 drink flavor nozzles (Lingonberry red, Cola dark, Lemon yellow)
  [
    [-0.12, palette.accentRed],
    [0, palette.metalGrey],
    [0.12, palette.ikeaYellow],
  ].forEach(([nx, mat]) => {
    const btn = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.08, 0.04), mat as THREE.Material);
    btn.position.set(nx as number, 0.34, 0.18);
    const spout = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.012, 0.06, 6), palette.metalGrey);
    spout.position.set(nx as number, 0.24, 0.18);
    group.add(btn, spout);
  });

  // Stacked drink cups beside dispenser
  [0, 0.055, 0.11].forEach((cy, i) => {
    const cup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.042, 0.034, 0.1, 8),
      i % 2 === 0 ? palette.ikeaBlue : palette.ikeaYellow,
    );
    cup.position.set(0.32, 0.05 + cy, 0.06);
    group.add(cup);
  });

  group.add(body, header);
  return group;
}
