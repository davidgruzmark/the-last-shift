import * as THREE from 'three';
import { createNpcModel, type NpcVisualConfig } from '../assets/characters/NpcModel';
import {
  createAlexDrawerUnit,
  createBestaTvBench,
  createBillyBookcase,
  createCheckoutLane,
  createCoffeeTable,
  createDiningSet,
  createFlatbedCart,
  createFloorLamp,
  createForklift,
  createHemnesDresser,
  createKallaxUnit,
  createKitchenDisplay,
  createLackSideTable,
  createLowPolyTree,
  createNightstand,
  createOfficeDesk,
  createOrderPickupKiosk,
  createSelfCheckoutLane,
  createParkedCar,
  createPoangChair,
  createPottedPlant,
  createProductPlacard,
  createRug,
  createShoppingCart,
  createSofa,
  createStreetLamp,
  createWardrobe,
  createWarehouseAisleSign,
} from '../assets/environments/IkeaFurnitureAssets';
import type { MaterialPalette } from '../assets/materials/Palette';
import { IKEA_COLORS, PARKING_ROAD_EXIT, WORLD_ZONES } from '../config/constants';
import type { CollisionManager } from './CollisionManager';
import { buildExteriorEmergencyStairwell } from './EmergencyStairwellBuilder';
import { addBox, addWallSegment, createCanvasSignMaterial, placeProp } from './WorldGeometryHelpers';
import {
  ESCALATOR_STEP_INCLINE,
  ESCALATOR_STEP_LOOP_LEN,
  escalatorStepPose,
} from './NavGraph';

const FLOOR2_HEIGHT = 5.8;
const STORE_TWO_STORY_HEIGHT = 10.6;

/**
 * Builds the connected F1 IKEA Rishon LeZion store world:
 * - F1 Market Hall (x [7..45], z [-14..14]) & Central Atrium Vertical Hub
 *   (Up Escalator, Down Escalator, Wide Staircase to Floor 2 Y = 5.8m)
 * - High-Bay Self-Serve Warehouse (9m ceiling, InstancedMesh racking, clear M01/M02/M04/M06 aisle)
 * - Checkout Hall (x [7..45], z [14..24]) & Outdoor Parking Lot
 */
export function buildStoreWorld(
  palette: MaterialPalette,
  collision: CollisionManager,
): THREE.Group {
  const worldGroup = new THREE.Group();
  worldGroup.name = 'IkeaStoreWorld';

  buildMarketHallAndAtrium(worldGroup, palette, collision);
  buildWarehouse(worldGroup, palette, collision);
  buildCheckoutHall(worldGroup, palette, collision);
  buildParkingLot(worldGroup, palette, collision);
  buildExteriorEmergencyStairwell(worldGroup, palette, collision);

  return worldGroup;
}

function createEscalatorArrowMaterial(direction: 'up' | 'down'): THREE.MeshBasicMaterial {
  const accent = direction === 'up' ? '#22c55e' : '#ef4444';
  const symbol = direction === 'up' ? '▲ UP' : '▼ DOWN';
  if (typeof document === 'undefined') {
    return new THREE.MeshBasicMaterial({ color: direction === 'up' ? 0x22c55e : 0xef4444 });
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 116);
    ctx.fillStyle = accent;
    ctx.font = 'bold 54px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(symbol, 128, 66);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: texture });
}

function buildMarketHallAndAtrium(
  root: THREE.Group,
  palette: MaterialPalette,
  collision: CollisionManager,
): void {
  const group = new THREE.Group();
  group.name = 'MarketHallAndAtrium';
  const { minX, maxX, minZ, maxZ } = WORLD_ZONES.showroom;
  const w = maxX - minX; // 38 (x [7..45])
  const d = maxZ - minZ; // 28 (z [-14..14])
  const cx = (minX + maxX) / 2; // 26
  const cz = (minZ + maxZ) / 2; // 0

  // Floor 1 Market Hall slab (Y = 0) with explicit Floor 1 SurfaceMeta
  // Note: Floor 2 slabs at Y = 5.4..5.8 form the F1 ceiling everywhere outside the Central Atrium opening.
  addBox(group, collision, 'showroom-floor', cx, -0.5, cz, w, 1.0, d, palette.showroomFloor, {
    castShadow: false,
    surfaceMeta: { floor: 1, zoneId: 'Market Hall' },
  });

  // Under-F2 F1 recessed lights (avoid Central Atrium void x [19.8..30.2], z [2..12.6])
  [-8, -1, 10].forEach((z) => {
    [13, 37].forEach((x) => {
      const light = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.08, 0.65), palette.lightPanel);
      light.position.set(x, 5.34, z);
      group.add(light);
    });
  });

  // Full two-story East exterior wall (x = 45)
  addWallSegment(
    group,
    collision,
    'showroom-wall-east',
    maxX + 0.15,
    cz,
    0.3,
    d,
    STORE_TWO_STORY_HEIGHT,
    palette.wall,
    palette,
  );

  // Full two-story West wall segments flanking Control Room & Staff Break Room (x = 7)
  // Note: Keep z in [-6.3, 6.3] open on F1 for Control Room doorway, and upper wall baseY=4.6..10.6 encloses F2 West side.
  addWallSegment(
    group,
    collision,
    'showroom-wall-west-n',
    minX - 0.15,
    -10.15,
    0.3,
    7.68,
    STORE_TWO_STORY_HEIGHT,
    palette.wall,
    palette,
  );
  addWallSegment(
    group,
    collision,
    'showroom-wall-west-s',
    minX - 0.15,
    10.15,
    0.3,
    7.68,
    STORE_TWO_STORY_HEIGHT,
    palette.wall,
    palette,
  );
  addWallSegment(
    group,
    collision,
    'showroom-wall-west-upper',
    minX - 0.15,
    0,
    0.3,
    12.6,
    STORE_TWO_STORY_HEIGHT - 4.6,
    palette.wall,
    palette,
    4.6,
    false,
  );

  // North partition (z = -14) to High-Bay Warehouse with wide passage x [17, 25]
  addWallSegment(
    group,
    collision,
    'showroom-north-w',
    12,
    minZ - 0.15,
    10,
    0.3,
    STORE_TWO_STORY_HEIGHT,
    palette.wall,
    palette,
  ); // [7..17]
  addWallSegment(
    group,
    collision,
    'showroom-north-e',
    35,
    minZ - 0.15,
    20,
    0.3,
    STORE_TWO_STORY_HEIGHT,
    palette.wall,
    palette,
  ); // [25..45]
  addWallSegment(
    group,
    collision,
    'showroom-north-lintel',
    21,
    minZ - 0.15,
    7.98,
    0.3,
    STORE_TWO_STORY_HEIGHT - 3.4,
    palette.wall,
    palette,
    3.4,
    false,
  );

  const whSign = new THREE.Mesh(new THREE.BoxGeometry(5.4, 1.0, 0.14), palette.warehouseSign);
  whSign.position.set(21, 4.1, minZ + 0.12);
  group.add(whSign);

  // South F1 partition (z = +14) to Checkout ending at F2 underside (5.4m), passage x [15.5, 26.5]
  addWallSegment(group, collision, 'showroom-south-w', 11.25, maxZ + 0.15, 8.5, 0.3, 5.4, palette.wall, palette); // [7..15.5]
  addWallSegment(group, collision, 'showroom-south-e', 35.75, maxZ + 0.15, 18.5, 0.3, 5.4, palette.wall, palette); // [26.5..45]
  addWallSegment(
    group,
    collision,
    'showroom-south-lintel',
    21,
    maxZ + 0.15,
    10.98,
    0.3,
    5.4 - 3.6,
    palette.wall,
    palette,
    3.6,
    false,
  );

  const chkSign = new THREE.Mesh(new THREE.BoxGeometry(5.2, 1.0, 0.14), palette.checkoutSign);
  chkSign.position.set(21, 4.1, maxZ - 0.12);
  group.add(chkSign);

  const srSign = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.0, 4.4), palette.showroomSign);
  srSign.position.set(minX + 0.2, 4.1, 3.6);
  group.add(srSign);

  const wayfindMat = createCanvasSignMaterial(512, 96, 0x0058a3, (ctx, cw, ch) => {
    ctx.fillStyle = '#0058a3';
    ctx.fillRect(0, 0, cw, ch);
    ctx.fillStyle = '#ffda1a';
    ctx.fillRect(0, ch - 8, cw, 8);
    ctx.font = 'bold 21px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('← PARKING / EXIT   |   ↑ F2 SHOWROOM   |   → WAREHOUSE', cw / 2, ch / 2 - 2);
  });
  const wayfindSign = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.56, 0.08), wayfindMat);
  wayfindSign.name = 'MarketHall_WayfindingSign';
  wayfindSign.position.set(14.5, 3.9, 3.6);
  wayfindSign.rotation.y = Math.PI / 2;
  group.add(wayfindSign);

  // Floor navigation arrows (F1 Market Hall flow around Central Atrium)
  const addArrow = (x: number, z: number, rotY: number): void => {
    const arrow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 1.4), palette.floorArrow);
    arrow.rotation.x = -Math.PI / 2;
    arrow.rotation.z = rotY;
    arrow.position.set(x, 0.025, z);
    arrow.receiveShadow = true;
    group.add(arrow);
  };
  addArrow(9.5, 3.6, -Math.PI / 2); // Point East out of Control Room
  addArrow(17.5, 3.6, 0); // North toward Warehouse corridor
  addArrow(21.0, -7.5, 0); // North toward Warehouse
  addArrow(18.2, 10.5, Math.PI); // South toward Checkout (clear West of Atrium)
  addArrow(33.5, 6.0, -Math.PI / 2); // East into Market Hall Lighting & Kitchens wing

  // Central Atrium Vertical Circulation Hub (Escalator Up, Escalator Down, Wide Staircase)
  buildVerticalHub(group, palette, collision, root);

  // --- Market Hall Vignettes (West side kept west of x=16, East side placed x in [32..43]) ---
  const livingRug = createRug(5.0, 4.0, palette.rugBeige);
  livingRug.position.set(11.8, 0.02, 8.6);
  group.add(livingRug);
  placeProp(group, collision, 'sr-sofa', createSofa(palette), 11.8, 6.9, 0);
  placeProp(group, collision, 'sr-coffee-table', createCoffeeTable(palette), 11.8, 8.7, 0);
  placeProp(group, collision, 'sr-poang', createPoangChair(palette), 14.0, 8.8, -Math.PI * 0.65);
  placeProp(group, collision, 'sr-kallax', createKallaxUnit(palette), 9.2, 8.7, Math.PI / 2);
  placeProp(group, collision, 'sr-living-lamp', createFloorLamp(palette), 9.2, 6.6, 0);
  placeProp(group, collision, 'sr-living-plant', createPottedPlant(palette), 15.0, 11.4, 0);
  placeProp(group, collision, 'sr-living-lack', createLackSideTable(palette), 13.8, 6.9, 0);
  placeProp(group, collision, 'sr-living-besta', createBestaTvBench(palette), 12.0, 12.1, Math.PI);
  placeProp(group, collision, 'sr-living-billy-w', createBillyBookcase(palette), 8.1, 11.4, Math.PI / 2);
  placeProp(group, collision, 'sr-living-hemnes-s', createHemnesDresser(palette), 9.5, 13.2, Math.PI);
  const poangTag = createProductPlacard(palette, 'POÄNG');
  poangTag.position.set(14.9, 0, 9.8);
  const kallaxTag = createProductPlacard(palette, 'KALLAX');
  kallaxTag.position.set(9.4, 0, 10.5);
  const f1LackTag = createProductPlacard(palette, 'LACK');
  f1LackTag.position.set(14.4, 0, 7.2);
  const f1BestaTag = createProductPlacard(palette, 'BESTÅ');
  f1BestaTag.position.set(13.4, 0, 11.8);
  group.add(poangTag, kallaxTag, f1LackTag, f1BestaTag);

  // North-West Market Hall Storage & Wardrobe Corner (single canonical MALM display stays upstairs on Floor 2)
  const storageRug = createRug(4.6, 4.0, palette.rugBeige);
  storageRug.position.set(12.2, 0.02, -8.5);
  group.add(storageRug);
  placeProp(group, collision, 'sr-market-kallax', createKallaxUnit(palette), 12.8, -9.2, 0);
  placeProp(group, collision, 'sr-billy', createBillyBookcase(palette), 9.0, -8.8, Math.PI / 2);
  placeProp(group, collision, 'sr-market-wardrobe', createWardrobe(palette), 9.0, -3.5, Math.PI / 2);
  placeProp(group, collision, 'sr-market-nightstand', createNightstand(palette), 9.0, -5.2, Math.PI / 2);
  placeProp(group, collision, 'sr-market-hemnes', createHemnesDresser(palette), 13.8, -12.2, 0);
  placeProp(group, collision, 'sr-market-nw-lamp', createFloorLamp(palette), 8.6, -12.0, 0);
  placeProp(group, collision, 'sr-market-wardrobe-n', createWardrobe(palette), 11.2, -13.1, 0);
  placeProp(group, collision, 'sr-market-hemnes-mid', createHemnesDresser(palette), 11.6, -4.6, Math.PI);
  placeProp(group, collision, 'sr-market-center-kallax', createKallaxUnit(palette), 26.8, -5.8, Math.PI / 2);
  placeProp(group, collision, 'sr-market-center-hemnes', createHemnesDresser(palette), 26.8, -8.2, -Math.PI / 2);
  const nwKallaxTag = createProductPlacard(palette, 'KALLAX');
  nwKallaxTag.position.set(14.6, 0, -7.2);
  const billyTag = createProductPlacard(palette, 'BILLY');
  billyTag.position.set(9.4, 0, -6.7);
  const paxF1Tag = createProductPlacard(palette, 'PAX');
  paxF1Tag.position.set(9.9, 0, -3.5);
  const hemnesF1Tag = createProductPlacard(palette, 'HEMNES');
  hemnesF1Tag.position.set(14.6, 0, -11.3);
  group.add(nwKallaxTag, billyTag, paxF1Tag, hemnesF1Tag);

  // East Market Hall Kitchen, Dining & Home Office Wing (x [32..43])
  const eastOfficeRug = createRug(4.4, 3.6, palette.ikeaBlue);
  eastOfficeRug.position.set(36.0, 0.02, -10.5);
  group.add(eastOfficeRug);
  placeProp(group, collision, 'sr-kitchen', createKitchenDisplay(palette), 40.5, 8.2, -Math.PI / 2);
  placeProp(group, collision, 'sr-east-dining', createDiningSet(palette), 38.0, 2.2, 0);
  placeProp(group, collision, 'sr-east-office-desk', createOfficeDesk(palette), 36.0, -10.5, 0);
  placeProp(group, collision, 'sr-east-alex', createAlexDrawerUnit(palette), 34.6, -10.5, 0);
  placeProp(group, collision, 'sr-east-kallax-1', createKallaxUnit(palette), 35.5, -5.5, 0);
  placeProp(group, collision, 'sr-east-kallax-2', createKallaxUnit(palette), 41.0, -5.5, Math.PI);
  placeProp(group, collision, 'sr-east-billy', createBillyBookcase(palette), 42.8, -1.5, -Math.PI / 2);
  placeProp(group, collision, 'sr-east-wardrobe-n', createWardrobe(palette), 40.5, -13.0, 0);
  placeProp(group, collision, 'sr-east-billy-n', createBillyBookcase(palette), 42.6, -13.1, 0);
  placeProp(group, collision, 'sr-east-hemnes-e', createHemnesDresser(palette), 43.8, -8.5, -Math.PI / 2);
  placeProp(group, collision, 'sr-east-wardrobe-e', createWardrobe(palette), 43.8, 3.8, -Math.PI / 2);
  placeProp(group, collision, 'sr-east-kallax-s', createKallaxUnit(palette), 35.6, 13.0, Math.PI);
  placeProp(group, collision, 'sr-east-besta-s', createBestaTvBench(palette), 38.5, 13.0, Math.PI);
  placeProp(group, collision, 'sr-east-billy-s', createBillyBookcase(palette), 41.2, 13.0, Math.PI);
  placeProp(group, collision, 'sr-east-plant-1', createPottedPlant(palette), 31.8, -11.2, 0);
  placeProp(group, collision, 'sr-east-plant-2', createPottedPlant(palette), 42.6, 11.4, 0);
  const f1AlexTag = createProductPlacard(palette, 'ALEX');
  f1AlexTag.position.set(34.6, 0, -9.6);
  const f1MarkusTag = createProductPlacard(palette, 'MARKUS');
  f1MarkusTag.position.set(36.9, 0, -9.6);
  group.add(f1AlexTag, f1MarkusTag);

  root.add(group);
}

function buildVerticalHub(
  parent: THREE.Group,
  palette: MaterialPalette,
  collision: CollisionManager,
  worldRoot: THREE.Group,
): void {
  const hub = new THREE.Group();
  hub.name = 'CentralAtriumVerticalHub';

  const minZ = 2.0;
  const maxZ = 12.0;
  const run = maxZ - minZ; // 10.0m
  const rise = FLOOR2_HEIGHT; // 5.8m
  const slopeAngle = Math.atan2(rise, run);
  const hyp = Math.hypot(run, rise);
  const centerZ = (minZ + maxZ) / 2; // 7.0
  const centerY = rise / 2; // 2.9
  const escalatorSpeed = 1.8;

  // Walkable slopes: Up Escalator (x 20.5..22.7), Down Escalator (x 23.3..25.5), Wide Stairs (x 26.2..29.6)
  collision.addSlope({
    id: 'atrium-escalator-up',
    minX: 20.5,
    maxX: 22.7,
    minZ,
    maxZ,
    axis: 'z',
    yLow: 0,
    yHigh: rise,
    lowSide: 'max',
    conveyorVelocity: new THREE.Vector3(0, 0, -escalatorSpeed),
    surfaceMeta: { floor: 'transition', fromFloor: 1, toFloor: 2 },
  });

  collision.addSlope({
    id: 'atrium-escalator-down',
    minX: 23.3,
    maxX: 25.5,
    minZ,
    maxZ,
    axis: 'z',
    yLow: 0,
    yHigh: rise,
    lowSide: 'max',
    conveyorVelocity: new THREE.Vector3(0, 0, escalatorSpeed),
    surfaceMeta: { floor: 'transition', fromFloor: 1, toFloor: 2 },
  });

  // Entry & exit comb plates on F1 and F2 landings so standing still smoothly transports Kfir onto/off either floor
  collision.addConveyorZone({
    id: 'comb-up-f1-entry',
    minX: 20.5,
    maxX: 22.7,
    minZ: 11.85,
    maxZ: 12.6,
    y: 0,
    conveyorVelocity: new THREE.Vector3(0, 0, -escalatorSpeed),
  });
  collision.addConveyorZone({
    id: 'comb-up-f2-exit',
    minX: 20.5,
    maxX: 22.7,
    minZ: 1.35,
    maxZ: 2.15,
    y: rise,
    conveyorVelocity: new THREE.Vector3(0, 0, -escalatorSpeed),
  });
  collision.addConveyorZone({
    id: 'comb-down-f2-entry',
    minX: 23.3,
    maxX: 25.5,
    minZ: 1.35,
    maxZ: 2.48,
    y: rise,
    conveyorVelocity: new THREE.Vector3(0, 0, escalatorSpeed),
  });
  collision.addConveyorZone({
    id: 'comb-down-f1-exit',
    minX: 23.3,
    maxX: 25.5,
    minZ: 11.85,
    maxZ: 12.6,
    y: 0,
    conveyorVelocity: new THREE.Vector3(0, 0, escalatorSpeed),
  });

  collision.addSlope({
    id: 'atrium-wide-stairs',
    minX: 26.2,
    maxX: 29.6,
    minZ,
    maxZ,
    axis: 'z',
    yLow: 0,
    yHigh: rise,
    lowSide: 'max',
    surfaceMeta: { floor: 'transition', fromFloor: 1, toFloor: 2 },
  });

  // Solid escalator/stair bodies under the low (south) half of each slope.
  // The side rails alone left the truss/soffit volume open: walking in from
  // behind (F1 north, under the elevated half) or from the side and then
  // south put Kfir *inside* the escalator body once head clearance ran out.
  // Stepped boxes fill from the F1 floor up to just under the slope surface
  // where clearance drops below standing height (surface < ~2.2m, z > 8.25),
  // while the elevated north half stays a walk-under passage. Each segment's
  // top is the slope height at its south edge minus 0.17m: a rider's circle
  // reaches the next segment while their feet are still up to a radius
  // south of it (slope drops 0.58m per metre), so the margin keeps the box
  // below foot level + step clearance and riders are never snagged by it.
  const bodySlopes: Array<{ id: string; minX: number; maxX: number }> = [
    { id: 'atrium-escalator-up-body', minX: 20.5, maxX: 22.7 },
    { id: 'atrium-escalator-down-body', minX: 23.3, maxX: 25.5 },
    { id: 'atrium-wide-stairs-body', minX: 26.2, maxX: 29.6 },
  ];
  for (const body of bodySlopes) {
    let seg = 0;
    for (let z0 = 8.25; z0 < maxZ; z0 += 0.25, seg++) {
      const z1 = Math.min(maxZ, z0 + 0.25);
      const topY = ((maxZ - z1) / run) * rise - 0.17;
      if (topY <= 0.05) continue;
      collision.addBox(
        `${body.id}-${seg}`,
        // Inset in X so the divider gap between the two escalators (x=23)
        // and the rail lines stay clear for the walk-under passage.
        new THREE.Vector3(body.minX + 0.1, 0, z0),
        new THREE.Vector3(body.maxX - 0.1, topY, z1),
        false,
      );
    }
  }

  // Open IKEA-style glass balustrades + steel skirt rails + invisible collision dividers (NO black enclosing walls)
  const railXs = [20.32, 23.0, 25.85, 29.78];
  const brushedMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.36, metalness: 0.62 });
  const rubberRailMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.65, metalness: 0.1 });
  const railSpanEdges = [2.15, 4.58, 7.0, 9.42, 11.85];

  railXs.forEach((rx, idx) => {
    // Slope-following vertical balustrade colliders protect sides while leaving full walking clearance underneath the elevated north half
    for (let s = 0; s < railSpanEdges.length - 1; s++) {
      const z0 = railSpanEdges[s];
      const z1 = railSpanEdges[s + 1];
      const yAtZ1 = ((maxZ - z1) / run) * rise;
      const yAtZ0 = ((maxZ - z0) / run) * rise;
      const minY = Math.max(0, yAtZ1 - 0.35);
      const maxY = yAtZ0 + 1.35;
      collision.addBox(
        `atrium-rail-col-${idx}-${s}`,
        new THREE.Vector3(rx - 0.12, minY, z0),
        new THREE.Vector3(rx + 0.12, maxY, z1),
        false,
      );
    }

    const skirtPanel = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.34, hyp), brushedMat);
    skirtPanel.position.set(rx, centerY + 0.06, centerZ);
    skirtPanel.rotation.x = slopeAngle;

    const glassBalustrade = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1.02, hyp), palette.glass);
    glassBalustrade.position.set(rx, centerY + 0.64, centerZ);
    glassBalustrade.rotation.x = slopeAngle;

    const capRail = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.075, hyp + 0.4), rubberRailMat);
    capRail.position.set(rx, centerY + 1.16, centerZ);
    capRail.rotation.x = slopeAngle;

    // Slim stainless end newels on Floor 1 & Floor 2 landings
    const botPost = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.1, 8), brushedMat);
    botPost.position.set(rx, 0.55, maxZ + 0.18);
    const topPost = botPost.clone();
    topPost.position.set(rx, rise + 0.55, minZ - 0.18);

    hub.add(skirtPanel, glassBalustrade, capRail, botPost, topPost);
  });

  // Animated Escalator Trusses, Moving Stepped Treads, and Clear Up/Down Directional Arrows
  const stepCount = 30;
  const upTreads: THREE.Mesh[] = [];
  const downTreads: THREE.Mesh[] = [];
  const upNoses: THREE.Mesh[] = [];
  const downNoses: THREE.Mesh[] = [];

  const upSignMat = createEscalatorArrowMaterial('up');
  const downSignMat = createEscalatorArrowMaterial('down');
  const noseMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.45 });

  [21.6, 24.4].forEach((ex, i) => {
    const isUp = i === 0;
    const truss = new THREE.Mesh(new THREE.BoxGeometry(2.12, 0.34, hyp), brushedMat);
    truss.position.set(ex, centerY - 0.22, centerZ);
    truss.rotation.x = slopeAngle;
    hub.add(truss);

    // Light metallic under-carriage panels so underside looks bright and architectural
    const soffit = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.06, hyp), palette.wall);
    soffit.position.set(ex, centerY - 0.41, centerZ);
    soffit.rotation.x = slopeAngle;
    hub.add(soffit);

    for (let s = 0; s < stepCount; s++) {
      const pose = escalatorStepPose((s / stepCount) * ESCALATOR_STEP_LOOP_LEN);
      const tread = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.12, 0.42), palette.metalGrey);
      tread.name = `EscalatorStep_${isUp ? 'Up' : 'Down'}_${s}`;
      tread.position.set(ex, pose.y - 0.06, pose.z);
      tread.visible = pose.visible;
      tread.receiveShadow = true;

      // Yellow demarcation on BOTH tread edges, both directions: the
      // down escalator previously hid its only strip on the far edge and
      // read as plain stairs from the F1 landing.
      const noses: THREE.Mesh[] = [];
      for (const edge of [0.17, -0.17]) {
        const nose = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.028, 0.07), noseMat);
        nose.name = `EscalatorNose_${isUp ? 'Up' : 'Down'}_${s}_${edge > 0 ? 'S' : 'N'}`;
        nose.position.set(ex, pose.y + 0.004, pose.z + edge);
        nose.visible = pose.visible;
        noses.push(nose);
        hub.add(nose);
      }
      hub.add(tread);
      if (isUp) {
        upTreads.push(tread);
        upNoses.push(...noses);
      } else {
        downTreads.push(tread);
        downNoses.push(...noses);
      }
    }

    // Glowing directional floor plate + legible overhead/post arrow signage on both F1 & F2
    const plateColor = isUp ? 0x22c55e : 0xef4444;
    const plateMat = new THREE.MeshStandardMaterial({
      color: plateColor,
      emissive: plateColor,
      emissiveIntensity: 0.65,
      roughness: 0.35,
    });
    const bottomPlate = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.028, 0.52), plateMat);
    bottomPlate.position.set(ex, 0.015, maxZ + 0.28);
    const topPlate = new THREE.Mesh(new THREE.BoxGeometry(1.45, 0.028, 0.52), plateMat);
    topPlate.position.set(ex, rise + 0.015, minZ - 0.28);
    hub.add(bottomPlate, topPlate);
    for (const [plateY, plateZ] of [[0.02, maxZ + 0.02], [rise + 0.02, minZ - 0.02]] as const) {
      const comb = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.03, 0.3), brushedMat);
      comb.name = `EscalatorComb_${isUp ? 'Up' : 'Down'}`;
      comb.position.set(ex, plateY, plateZ);
      hub.add(comb);
    }

    const signMat = isUp ? upSignMat : downSignMat;
    // Direction signs mount on the OUTER balustrade line, board running
    // along z (not across the walkway) and bottom edge above head height.
    // The old post at x=25.85 put the DOWN board across the stair lane at
    // head height, clipping Kfir at the escalator exit. No sign collision.
    const addArrowSign = (name: string, x: number, yBase: number, z: number) => {
      const signGroup = new THREE.Group();
      signGroup.name = name;
      const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.5), brushedMat);
      bracket.position.set(0, 2.32, 0);
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 0.86), signMat);
      board.position.y = 2.08;
      signGroup.add(bracket, board);
      signGroup.position.set(x, yBase, z);
      hub.add(signGroup);
    };

    const signX = isUp ? 20.18 : 23.0;
    addArrowSign(isUp ? 'EscalatorSign_Up_F1' : 'EscalatorSign_Down_F1', signX, 0, maxZ + 0.55);
    addArrowSign(isUp ? 'EscalatorSign_Up_F2' : 'EscalatorSign_Down_F2', signX, rise, minZ - 0.55);
  });

  // Live continuous step animation synchronized with escalatorSpeed (1.8 m/s across 10m run = 0.18/s)
  // Steps travel the full loop: flat out of the bottom plate, incline,
  // flat into the top plate, hidden return. Arc speed matches the
  // conveyor's horizontal speed on the incline.
  let stepDistance = 0;
  const arcSpeed = escalatorSpeed * (ESCALATOR_STEP_INCLINE / run);
  const placeSteps = (
    treads: THREE.Mesh[],
    noses: THREE.Mesh[],
    x: number,
    offset: number,
  ): void => {
    for (let s = 0; s < stepCount; s++) {
      const pose = escalatorStepPose(
        (s / stepCount) * ESCALATOR_STEP_LOOP_LEN + offset,
      );
      treads[s].position.set(x, pose.y - 0.06, pose.z);
      treads[s].visible = pose.visible;
      noses[s * 2].position.set(x, pose.y + 0.004, pose.z + 0.17);
      noses[s * 2].visible = pose.visible;
      noses[s * 2 + 1].position.set(x, pose.y + 0.004, pose.z - 0.17);
      noses[s * 2 + 1].visible = pose.visible;
    }
  };
  worldRoot.userData.updateEscalators = (dt: number): void => {
    stepDistance = (stepDistance + dt * arcSpeed) % ESCALATOR_STEP_LOOP_LEN;
    placeSteps(upTreads, upNoses, 21.6, stepDistance);
    placeSteps(downTreads, downNoses, 24.4, -stepDistance);
  };

  // Wide Architectural Staircase Visual Treads (x = 27.9)
  const stringer = new THREE.Mesh(new THREE.BoxGeometry(3.35, 0.32, hyp), palette.darkWood);
  stringer.position.set(27.9, centerY - 0.18, centerZ);
  stringer.rotation.x = slopeAngle;
  hub.add(stringer);

  const stairCount = 22;
  for (let s = 0; s < stairCount; s++) {
    const t = (s + 0.5) / stairCount;
    const step = new THREE.Mesh(new THREE.BoxGeometry(3.25, rise / stairCount, run / stairCount + 0.06), palette.wood);
    step.position.set(27.9, t * rise - (rise / stairCount) * 0.45, maxZ - t * run);
    step.receiveShadow = true;
    step.castShadow = true;
    hub.add(step);
  }

  parent.add(hub);
}

function buildWarehouse(
  root: THREE.Group,
  palette: MaterialPalette,
  collision: CollisionManager,
): void {
  const group = new THREE.Group();
  group.name = 'SelfServeWarehouse';
  const { minX, maxX, minZ, maxZ, height } = WORLD_ZONES.warehouse;
  const w = maxX - minX; // 38 (x [7..45])
  const d = maxZ - minZ; // 30 (z [-44..-14])
  const cx = (minX + maxX) / 2; // 26
  const cz = (minZ + maxZ) / 2; // -29

  addBox(group, collision, 'wh-floor', cx, -0.5, cz, w, 1.0, d, palette.warehouseFloor, {
    castShadow: false,
    surfaceMeta: { floor: 1, zoneId: 'Warehouse' },
  });
  // Inset south edge by 0.06m (z = -14.06) so warehouse ceiling never z-fights through the Floor 2 north / Restaurant wall
  addBox(group, collision, 'wh-ceiling', cx, height + 0.5, cz - 0.03, w, 1.0, d - 0.06, palette.ceiling, {
    castShadow: false,
    receiveShadow: false,
  });

  // High-bay luminaire grid (3 rows x 3 cols)
  [-38, -29, -20].forEach((z) => {
    [13, 22, 34].forEach((x) => {
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.14, 0.75), palette.lightPanel);
      fixture.position.set(x, height - 0.08, z);
      group.add(fixture);
    });
  });

  // Perimeter walls (South partition already shared with Market Hall/Showroom at z = -14)
  addWallSegment(group, collision, 'wh-wall-north', cx, minZ - 0.15, w - 0.02, 0.3, height, palette.wall, palette);
  addWallSegment(group, collision, 'wh-wall-west', minX - 0.15, cz, 0.3, d - 0.02, height, palette.wall, palette);
  addWallSegment(group, collision, 'wh-wall-east', maxX + 0.15, cz, 0.3, d - 0.02, height, palette.wall, palette);

  // Loading dock shutters on North wall
  [14, 28, 39].forEach((x) => {
    const shutter = new THREE.Mesh(new THREE.BoxGeometry(4.4, 4.2, 0.12), palette.metalGrey);
    shutter.position.set(x, 2.1, minZ + 0.08);
    const hazard = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.36, 0.14), palette.hazardStripe);
    hazard.position.set(x, 4.38, minZ + 0.09);
    group.add(shutter, hazard);
  });

  // Hazard stripe at Warehouse South entrance
  const entranceStripe = new THREE.Mesh(new THREE.PlaneGeometry(8.0, 0.65), palette.hazardStripe);
  entranceStripe.rotation.x = -Math.PI / 2;
  entranceStripe.position.set(21, 0.025, maxZ - 0.4);
  group.add(entranceStripe);

  // Expanded High-Bay Racks using InstancedMesh batching, leaving x in [13.5, 30.0] clear central corridor & M02/M04 lanes!
  const rackSpots: Array<{ id: string; x: number; z: number }> = [
    { id: 'wh-rack-w1', x: 10.5, z: -20.0 },
    { id: 'wh-rack-w2', x: 10.5, z: -28.0 },
    { id: 'wh-rack-w3', x: 10.5, z: -36.0 },
    { id: 'wh-rack-m1', x: 31.0, z: -20.0 },
    { id: 'wh-rack-m2', x: 31.0, z: -28.0 },
    { id: 'wh-rack-m3', x: 31.0, z: -36.0 },
    { id: 'wh-rack-e1', x: 40.5, z: -20.0 },
    { id: 'wh-rack-e2', x: 40.5, z: -28.0 },
    { id: 'wh-rack-e3', x: 40.5, z: -36.0 },
  ];

  // Register solid collision footprint for every rack bay (1.6m x 7.4m x 6.2m)
  rackSpots.forEach((r) => {
    collision.addBox(
      r.id,
      new THREE.Vector3(r.x - 0.82, 0, r.z - 3.15),
      new THREE.Vector3(r.x + 0.82, 7.2, r.z + 3.15),
      true,
    );
  });

  // 1) Instanced Rack Uprights (6 posts per rack = 54 instances)
  const dummy = new THREE.Object3D();
  const rackHeight = 6.9;
  const uprightGeo = new THREE.BoxGeometry(0.12, rackHeight, 0.12);
  const instancedUprights = new THREE.InstancedMesh(uprightGeo, palette.metalGrey, rackSpots.length * 6);
  instancedUprights.castShadow = true;
  instancedUprights.receiveShadow = true;
  let uIdx = 0;
  rackSpots.forEach((r) => {
    [-0.72, 0.72].forEach((dx) => {
      [-3.0, 0, 3.0].forEach((dz) => {
        dummy.position.set(r.x + dx, rackHeight / 2, r.z + dz);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        instancedUprights.setMatrixAt(uIdx++, dummy.matrix);
      });
    });
  });
  instancedUprights.instanceMatrix.needsUpdate = true;
  group.add(instancedUprights);

  // 2) Instanced Orange Cross-Beams (4 tiers x 2 rails per bay = 72 instances)
  const tiers = [1.46, 3.06, 4.66, 6.26];
  const beamGeo = new THREE.BoxGeometry(0.1, 0.14, 6.18);
  const instancedBeams = new THREE.InstancedMesh(beamGeo, palette.rackOrange, rackSpots.length * tiers.length * 2);
  instancedBeams.castShadow = true;
  instancedBeams.receiveShadow = true;
  let bIdx = 0;
  rackSpots.forEach((r) => {
    tiers.forEach((tierY) => {
      [-0.72, 0.72].forEach((dx) => {
        dummy.position.set(r.x + dx, tierY, r.z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        instancedBeams.setMatrixAt(bIdx++, dummy.matrix);
      });
    });
  });
  instancedBeams.instanceMatrix.needsUpdate = true;
  group.add(instancedBeams);

  // 3) Instanced Pallets & Varied Flat-Pack / Medium / Small IKEA Boxes (ground tier + 4 elevated tiers)
  const palletTiers = [0, ...tiers];
  const slotCount = rackSpots.length * palletTiers.length * 3;
  const palletGeo = new THREE.BoxGeometry(1.15, 0.12, 1.56);
  const instancedPallets = new THREE.InstancedMesh(palletGeo, palette.wood, slotCount);
  instancedPallets.castShadow = true;
  instancedPallets.receiveShadow = true;

  interface BoxPlacement {
    x: number;
    y: number;
    z: number;
    sx: number;
    sy: number;
    sz: number;
    ry?: number;
  }
  const labeledBoxes: BoxPlacement[] = [];
  const kraftBoxes: BoxPlacement[] = [];
  const whiteFlatPacks: BoxPlacement[] = [];
  const blueCartons: BoxPlacement[] = [];

  let pIdx = 0;
  rackSpots.forEach((r, rackIdx) => {
    palletTiers.forEach((tierY, tierIdx) => {
      [-1.9, 0, 1.9].forEach((dz, slotIdx) => {
        const palletTop = tierY + 0.12;
        dummy.position.set(r.x, tierY + 0.06, r.z + dz);
        dummy.scale.set(1, 1, 1);
        dummy.rotation.set(0, 0, 0);
        dummy.updateMatrix();
        instancedPallets.setMatrixAt(pIdx++, dummy.matrix);

        const pattern = (rackIdx * 7 + tierIdx * 3 + slotIdx * 5) % 5;
        const czSlot = r.z + dz;

        if (pattern === 0) {
          // Stacked large IKEA flat-pack furniture boxes (e.g. BILLY / PAX)
          labeledBoxes.push({ x: r.x, y: palletTop + 0.16, z: czSlot, sx: 1.06, sy: 0.32, sz: 1.48 });
          whiteFlatPacks.push({ x: r.x, y: palletTop + 0.44, z: czSlot, sx: 1.02, sy: 0.24, sz: 1.44 });
          kraftBoxes.push({ x: r.x, y: palletTop + 0.72, z: czSlot - 0.18, sx: 0.94, sy: 0.32, sz: 1.02 });
          blueCartons.push({ x: r.x, y: palletTop + 0.68, z: czSlot + 0.52, sx: 0.64, sy: 0.24, sz: 0.36 });
        } else if (pattern === 1) {
          // Side-by-side medium cardboard boxes + small top cartons
          kraftBoxes.push({ x: r.x, y: palletTop + 0.34, z: czSlot - 0.38, sx: 0.96, sy: 0.68, sz: 0.72 });
          labeledBoxes.push({ x: r.x, y: palletTop + 0.28, z: czSlot + 0.38, sx: 0.92, sy: 0.56, sz: 0.68 });
          whiteFlatPacks.push({ x: r.x - 0.04, y: palletTop + 0.8, z: czSlot - 0.36, sx: 0.72, sy: 0.24, sz: 0.58 });
          blueCartons.push({ x: r.x + 0.06, y: palletTop + 0.69, z: czSlot + 0.36, sx: 0.56, sy: 0.26, sz: 0.48 });
        } else if (pattern === 2) {
          // Tall white appliance/wardrobe flat-pack + small stacked accessories
          whiteFlatPacks.push({ x: r.x, y: palletTop + 0.48, z: czSlot - 0.22, sx: 1.04, sy: 0.96, sz: 0.96 });
          kraftBoxes.push({ x: r.x, y: palletTop + 0.22, z: czSlot + 0.52, sx: 0.82, sy: 0.44, sz: 0.44 });
          labeledBoxes.push({ x: r.x, y: palletTop + 0.6, z: czSlot + 0.52, sx: 0.74, sy: 0.32, sz: 0.42 });
        } else if (pattern === 3) {
          // Classic wide IKEA labeled crate + blue & kraft smaller boxes on top
          labeledBoxes.push({ x: r.x, y: palletTop + 0.32, z: czSlot, sx: 1.04, sy: 0.64, sz: 1.42 });
          blueCartons.push({ x: r.x, y: palletTop + 0.8, z: czSlot - 0.36, sx: 0.78, sy: 0.32, sz: 0.56 });
          kraftBoxes.push({ x: r.x, y: palletTop + 0.78, z: czSlot + 0.34, sx: 0.74, sy: 0.28, sz: 0.58 });
        } else {
          // Low flat-pack mattress/tabletop stack (4 thin layers)
          kraftBoxes.push({ x: r.x, y: palletTop + 0.11, z: czSlot, sx: 1.08, sy: 0.22, sz: 1.5 });
          whiteFlatPacks.push({ x: r.x, y: palletTop + 0.32, z: czSlot, sx: 1.04, sy: 0.2, sz: 1.46 });
          labeledBoxes.push({ x: r.x, y: palletTop + 0.54, z: czSlot, sx: 0.98, sy: 0.24, sz: 1.4 });
          blueCartons.push({ x: r.x, y: palletTop + 0.78, z: czSlot - 0.1, sx: 0.72, sy: 0.24, sz: 0.72 });
        }
      });
    });
  });
  instancedPallets.instanceMatrix.needsUpdate = true;

  const boxGeo = new THREE.BoxGeometry(1, 1, 1);
  const blueCartonMat = new THREE.MeshStandardMaterial({
    color: 0x3b6fa0,
    roughness: 0.84,
    metalness: 0.04,
    flatShading: true,
  });
  const whiteCartonMat = new THREE.MeshStandardMaterial({
    color: 0xe6e8ec,
    roughness: 0.82,
    metalness: 0.04,
    flatShading: true,
  });

  const buildBoxBatch = (
    items: BoxPlacement[],
    mat: THREE.MeshStandardMaterial,
    name: string,
  ): THREE.InstancedMesh => {
    const mesh = new THREE.InstancedMesh(boxGeo, mat, items.length);
    mesh.name = name;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    items.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.scale.set(b.sx, b.sy, b.sz);
      dummy.rotation.set(0, b.ry ?? 0, 0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    return mesh;
  };

  group.add(
    instancedPallets,
    buildBoxBatch(labeledBoxes, palette.boxLabel, 'WarehouseBoxes_Labeled'),
    buildBoxBatch(kraftBoxes, palette.cardboard, 'WarehouseBoxes_Kraft'),
    buildBoxBatch(whiteFlatPacks, whiteCartonMat, 'WarehouseBoxes_WhiteFlatPack'),
    buildBoxBatch(blueCartons, blueCartonMat, 'WarehouseBoxes_IkeaBlue'),
  );

  // Automatic self-service Order Pickup Kiosks (clearly outside M01/M02/M04 forklift & football lanes)
  const kiosk1 = createOrderPickupKiosk(palette);
  kiosk1.group.name = 'OrderPickupKiosk_1';
  placeProp(group, collision, 'wh-pickup-kiosk-1', kiosk1, 26.8, -14.8, Math.PI);

  const kiosk2 = createOrderPickupKiosk(palette);
  kiosk2.group.name = 'OrderPickupKiosk_2';
  placeProp(group, collision, 'wh-pickup-kiosk-2', kiosk2, 28.4, -14.8, Math.PI);

  // Overhead Warehouse aisle identification signs (BILLY / PAX / KALLAX / BESTÅ / MALM / HEMNES)
  [
    { x: 14.5, text: 'AISLE 01 · BILLY / PAX' },
    { x: 24.5, text: 'AISLE 02 · KALLAX / BESTÅ' },
    { x: 35.8, text: 'AISLE 03 · MALM / HEMNES' },
  ].forEach((bay) => {
    const baySign = createWarehouseAisleSign(palette, bay.text);
    baySign.position.set(bay.x, 6.7, -15.0);
    group.add(baySign);
  });

  // Forklifts & Flatbed carts parked clearly outside M01/M04 active lanes + SW Football storage crate
  placeProp(group, collision, 'wh-forklift-1', createForklift(palette), 15.8, -25.0, Math.PI * 0.12);
  placeProp(group, collision, 'wh-forklift-2', createForklift(palette), 35.5, -33.5, -Math.PI * 0.75);
  placeProp(group, collision, 'wh-cart-1', createFlatbedCart(palette), 15.6, -18.5, Math.PI / 3);
  placeProp(group, collision, 'wh-cart-2', createFlatbedCart(palette), 35.5, -19.5, -Math.PI / 4);
  addBox(group, collision, 'wh-sports-crate', 10.6, 0.35, -15.6, 0.9, 0.7, 0.9, palette.wood);

  root.add(group);
}

function buildCheckoutHall(
  root: THREE.Group,
  palette: MaterialPalette,
  collision: CollisionManager,
): void {
  const group = new THREE.Group();
  group.name = 'CheckoutHall';
  const { minX, maxX, minZ, maxZ } = WORLD_ZONES.checkout;
  const w = maxX - minX; // 38 (x [7..45])
  // Offset slab edges by 0.02m so it abuts showroom-floor (z=14) and parking-asphalt (z=24) without coplanar z-fighting
  const floorZMin = minZ + 0.02;
  const floorZMax = maxZ - 0.02;
  const d = floorZMax - floorZMin; // 9.96
  const cx = (minX + maxX) / 2; // 26
  const cz = (floorZMin + floorZMax) / 2; // 19

  addBox(group, collision, 'chk-floor', cx, -0.5, cz, w, 1.0, d, palette.floor, {
    castShadow: false,
    surfaceMeta: { floor: 1, zoneId: 'Checkout' },
  });

  // Lights suspended under Floor 2 slab (y = 5.4)
  [12, 21, 31, 40].forEach((x) => {
    const fixture = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.08, 0.6), palette.lightPanel);
    fixture.position.set(x, 5.34, cz);
    group.add(fixture);
  });

  // Two-story West & East enclosure walls (with Floor 2 emergency exit doorway at z=[21.9..23.8] to exterior stairs)
  addWallSegment(group, collision, 'chk-wall-west', minX - 0.15, cz, 0.3, d - 0.02, STORE_TWO_STORY_HEIGHT, palette.wall, palette);
  addWallSegment(group, collision, 'chk-wall-east-f1', maxX + 0.15, cz, 0.3, d - 0.02, 5.8, palette.wall, palette, 0, false);
  addWallSegment(group, collision, 'chk-wall-east-f2-n', maxX + 0.15, 17.95, 0.3, 7.9, STORE_TWO_STORY_HEIGHT - 5.8, palette.wall, palette, 5.8, false);
  addWallSegment(group, collision, 'chk-wall-east-f2-lintel', maxX + 0.15, 22.95, 0.3, 2.08, STORE_TWO_STORY_HEIGHT - 8.45, palette.wall, palette, 8.45, false);

  // Two-story South exterior facade (z = +24) with wide open Main Entrance x in [18, 24]
  addWallSegment(group, collision, 'chk-front-w', 12.5, maxZ + 0.15, 11, 0.3, STORE_TWO_STORY_HEIGHT, palette.ikeaBlue, palette, 0, false); // [7..18]
  addWallSegment(group, collision, 'chk-front-e', 34.5, maxZ + 0.15, 21, 0.3, STORE_TWO_STORY_HEIGHT, palette.ikeaBlue, palette, 0, false); // [24..45]
  addWallSegment(
    group,
    collision,
    'chk-front-lintel',
    21,
    maxZ + 0.15,
    5.98,
    0.3,
    STORE_TWO_STORY_HEIGHT - 3.6,
    palette.ikeaBlue,
    palette,
    3.6,
    false,
  );

  // 6 Checkout lanes spanning Checkout Hall with wide central entrance promenade [16.5, 24.5]
  const checkoutLaneXs = [10.2, 14.2, 26.8, 31.2, 35.8, 40.2];
  const cashierVisuals: NpcVisualConfig[] = [
    { variant: 'female', hairStyle: 'ponytail', skinColor: 0xf0c9b2, hairColor: 0x4a2c1a, shirtColor: IKEA_COLORS.yellow, pantsColor: 0x162436, casual: false },
    { variant: 'default', hairStyle: 'short', skinColor: 0xdfb18c, hairColor: 0x1e1a18, shirtColor: IKEA_COLORS.yellow, pantsColor: 0x162436, casual: false },
    { variant: 'female', hairStyle: 'curly', skinColor: 0xd6a17c, hairColor: 0x221712, shirtColor: IKEA_COLORS.yellow, pantsColor: 0x162436, casual: false },
    { variant: 'default', hairStyle: 'highFade', skinColor: 0xedc6a4, hairColor: 0x3b281c, shirtColor: IKEA_COLORS.yellow, pantsColor: 0x162436, casual: false },
    { variant: 'female', hairStyle: 'short', skinColor: 0xe6be9c, hairColor: 0x8b5a2b, shirtColor: IKEA_COLORS.yellow, pantsColor: 0x162436, casual: false },
    { variant: 'default', hairStyle: 'short', skinColor: 0xcf9b74, hairColor: 0x1b191d, shirtColor: IKEA_COLORS.yellow, pantsColor: 0x162436, casual: false },
  ];

  checkoutLaneXs.forEach((x, idx) => {
    // Separated west pair (10.2 / 14.2, cashiers back-to-room) is
    // self-service: kiosk lane, no cashier NPC or cashier collider.
    if (x < 16.5) {
      placeProp(group, collision, `chk-lane-${idx + 1}`, createSelfCheckoutLane(palette, idx + 1), x, 19.0, 0);
      return;
    }
    placeProp(group, collision, `chk-lane-${idx + 1}`, createCheckoutLane(palette, idx + 1), x, 19.0, 0);

    // IKEA staff cashier standing behind the register facing customers (-X)
    const cashier = createNpcModel(palette, cashierVisuals[idx % cashierVisuals.length]);
    cashier.root.name = `CheckoutCashier_${idx + 1}`;
    cashier.root.userData.isCheckoutCashier = true;
    cashier.root.position.set(x + 0.86, 0, 18.45);
    cashier.root.rotation.y = -Math.PI / 2;
    cashier.leftArm.rotation.x = -0.28;
    cashier.rightArm.rotation.x = -0.38;
    group.add(cashier.root);

    collision.addBox(
      `chk-cashier-${idx + 1}`,
      new THREE.Vector3(x + 0.58, 0, 18.18),
      new THREE.Vector3(x + 1.14, 1.75, 18.72),
      false,
    );
  });

  // Overhead self-checkout sign + green queue guide over the west pair.
  // Hardcoded canvas signage copy, matching other in-world signs.
  const selfSignMat = createCanvasSignMaterial(1024, 160, 0x0058a3, (ctx, w, h) => {
    ctx.fillStyle = '#0058A3';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#FFDA1A';
    ctx.lineWidth = 8;
    ctx.strokeRect(5, 5, w - 10, h - 10);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFDA1A';
    ctx.font = '900 64px sans-serif';
    ctx.fillText('SELF CHECKOUT · קופה עצמית', w / 2, h / 2);
  });
  const selfSign = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.72, 0.08), selfSignMat);
  selfSign.name = 'SelfCheckout_OverheadSign';
  selfSign.position.set(12.2, 3.6, 16.1);
  group.add(selfSign);
  [-1.9, 1.9].forEach((dx) => {
    const hanger = new THREE.Mesh(
      new THREE.CylinderGeometry(0.02, 0.02, 1.7, 6),
      palette.metalDark,
    );
    hanger.position.set(12.2 + dx, 4.55, 16.1);
    group.add(hanger);
  });
  const queueGuide = new THREE.Mesh(
    new THREE.BoxGeometry(5.4, 0.02, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x22c55e, roughness: 0.6 }),
  );
  queueGuide.name = 'SelfCheckout_QueueGuide';
  queueGuide.position.set(12.2, 0.02, 15.1);
  group.add(queueGuide);

  placeProp(group, collision, 'chk-cart-1', createShoppingCart(palette), 8.8, 21.5, 0.2);
  placeProp(group, collision, 'chk-cart-2', createShoppingCart(palette), 8.8, 22.6, 0.2);
  placeProp(group, collision, 'chk-cart-3', createShoppingCart(palette), 42.8, 21.5, -0.2);

  root.add(group);
}

function buildParkingLot(
  root: THREE.Group,
  palette: MaterialPalette,
  collision: CollisionManager,
): void {
  const group = new THREE.Group();
  group.name = 'OutdoorParkingLot';
  const { minX, maxX, minZ, maxZ } = WORLD_ZONES.parkingLot;
  const w = maxX - minX; // 74 (x [-18..56])
  const d = maxZ - minZ; // 50 (z [24..74])
  const cx = (minX + maxX) / 2; // 19
  const cz = (minZ + maxZ) / 2; // 49

  addBox(group, collision, 'parking-asphalt', cx, -0.5, cz, w, 1.0, d, palette.asphalt, {
    castShadow: false,
    surfaceMeta: { floor: 1, zoneId: 'Parking Lot' },
  });

  // Store sidewalk apron along z [24, 27.5]
  const sidewalk = new THREE.Mesh(new THREE.BoxGeometry(38, 0.08, 3.5), palette.sidewalk);
  sidewalk.position.set(26, 0.04, 25.75);
  sidewalk.receiveShadow = true;
  group.add(sidewalk);

  // Iconic IKEA Rishon LeZion Facade + Upper Floor 2 Glazed Curtain Windows
  const yellowBand = new THREE.Mesh(new THREE.BoxGeometry(38.6, 0.44, 0.36), palette.ikeaYellow);
  yellowBand.position.set(26, 10.82, minZ + 0.15);
  group.add(yellowBand);

  const facadeTop = new THREE.Mesh(new THREE.BoxGeometry(38.6, 2.8, 0.36), palette.ikeaBlue);
  facadeTop.position.set(26, 12.44, minZ + 0.15);
  facadeTop.castShadow = true;
  group.add(facadeTop);

  // Upper floor architectural curtain glass spans flanking entrance canopy.
  // Front wall outer face is at z = minZ + 0.30 (24.30); mount glass panes and hollow 4-bar frames
  // strictly proud of the wall with zero overlapping backing plate to eliminate z-fighting.
  const facadeWindowMat = new THREE.MeshStandardMaterial({
    color: 0x8fb8db,
    roughness: 0.2,
    metalness: 0.15,
    emissive: new THREE.Color(0xfff0c8),
    emissiveIntensity: 0.08,
  });
  [
    { x: 12.5, w: 7.4, mullions: 1 },
    { x: 34.5, w: 15.0, mullions: 3 },
  ].forEach((win) => {
    const winH = 3.1;
    const winY = 7.8;
    const barT = 0.18;
    const barD = 0.1;
    const frameZ = minZ + 0.4; // [24.35, 24.45] — clear of wall face (24.30)

    const pane = new THREE.Mesh(new THREE.BoxGeometry(win.w, winH, 0.04), facadeWindowMat);
    pane.position.set(win.x, winY, minZ + 0.36); // [24.34, 24.38] — clear of wall face (24.30)
    pane.userData.isInteriorLitWindow = true;
    group.add(pane);

    const topBar = new THREE.Mesh(new THREE.BoxGeometry(win.w + barT * 2, barT, barD), palette.metalDark);
    topBar.position.set(win.x, winY + winH / 2 + barT / 2, frameZ);
    const bottomBar = new THREE.Mesh(new THREE.BoxGeometry(win.w + barT * 2, barT, barD), palette.metalDark);
    bottomBar.position.set(win.x, winY - winH / 2 - barT / 2, frameZ);
    const leftBar = new THREE.Mesh(new THREE.BoxGeometry(barT, winH, barD), palette.metalDark);
    leftBar.position.set(win.x - win.w / 2 - barT / 2, winY, frameZ);
    const rightBar = new THREE.Mesh(new THREE.BoxGeometry(barT, winH, barD), palette.metalDark);
    rightBar.position.set(win.x + win.w / 2 + barT / 2, winY, frameZ);
    group.add(topBar, bottomBar, leftBar, rightBar);

    for (let m = 1; m <= win.mullions; m++) {
      const mx = win.x - win.w / 2 + (win.w * m) / (win.mullions + 1);
      const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.1, winH, 0.08), palette.metalDark);
      mullion.position.set(mx, winY, minZ + 0.42);
      group.add(mullion);
    }
  });

  const logoSign = new THREE.Mesh(new THREE.BoxGeometry(10.4, 2.5, 0.18), palette.ikeaFacadeLogo);
  logoSign.position.set(21, 12.4, minZ + 0.46);
  group.add(logoSign);

  // Main Entrance canopy (entrance open cleanly to both pedestrians and vehicles — no blocking entrance bollards)
  const canopy = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.28, 3.1), palette.ikeaYellow);
  canopy.position.set(21, 3.7, minZ + 1.5);
  canopy.castShadow = true;
  group.add(canopy);

  // InstancedMesh for painted parking bay lines (Row A z=33.5, Row B z=43.0, Row C z=54.5 — old pitch area restored to customer parking)
  const rowABays = [-4, 0, 4, 8, 12, 16, 28, 32, 36, 40];
  const rowBCBays = [-4, 0, 4, 8, 12, 16, 20, 24, 30, 34, 38, 42];
  const lineEntries: Array<{ x: number; z: number }> = [];
  rowABays.forEach((x) => lineEntries.push({ x, z: 33.5 }));
  rowBCBays.forEach((x) => {
    lineEntries.push({ x, z: 43.0 });
    lineEntries.push({ x, z: 54.5 });
  });

  const lineGeo = new THREE.BoxGeometry(0.16, 0.02, 5.2);
  const lineMesh = new THREE.InstancedMesh(lineGeo, palette.parkingLine, lineEntries.length);
  lineMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  lineEntries.forEach((b, i) => {
    dummy.position.set(b.x, 0.015, b.z);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    lineMesh.setMatrixAt(i, dummy.matrix);
  });
  lineMesh.instanceMatrix.needsUpdate = true;
  group.add(lineMesh);

  // Connected 2-Lane Access Road Loop (South boulevard z [62..72] extending cleanly past lot ends x [-34..94] into horizon, West lane x [-16..-9], East lane x [47..54])
  const roadMat = new THREE.MeshStandardMaterial({ color: 0x262b33, roughness: 0.88, flatShading: true });
  const southRoad = new THREE.Mesh(new THREE.BoxGeometry(128, 0.014, 10), roadMat);
  southRoad.position.set(30, 0.008, 67.0);
  southRoad.receiveShadow = true;
  const westRoad = new THREE.Mesh(new THREE.BoxGeometry(7, 0.014, 42), roadMat);
  westRoad.position.set(-12.5, 0.008, 45.0);
  westRoad.receiveShadow = true;
  const eastRoad = new THREE.Mesh(new THREE.BoxGeometry(7, 0.014, 42), roadMat);
  eastRoad.position.set(50.5, 0.008, 45.0);
  eastRoad.receiveShadow = true;
  group.add(southRoad, westRoad, eastRoad);

  // Dashed yellow centerline markings along 2-lane loop (InstancedMesh)
  const dashGeoX = new THREE.BoxGeometry(2.6, 0.02, 0.18);
  const southDashes = new THREE.InstancedMesh(dashGeoX, palette.ikeaYellow, 22);
  for (let i = 0; i < 22; i++) {
    dummy.position.set(-31 + i * 6.0, 0.02, 67.0);
    dummy.scale.set(1, 1, 1);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    southDashes.setMatrixAt(i, dummy.matrix);
  }
  southDashes.instanceMatrix.needsUpdate = true;

  const dashGeoZ = new THREE.BoxGeometry(0.18, 0.02, 2.6);
  const sideDashes = new THREE.InstancedMesh(dashGeoZ, palette.ikeaYellow, 14);
  for (let i = 0; i < 7; i++) {
    const zPos = 29.0 + i * 5.8;
    dummy.position.set(-12.5, 0.02, zPos);
    dummy.updateMatrix();
    sideDashes.setMatrixAt(i, dummy.matrix);

    dummy.position.set(50.5, 0.02, zPos);
    dummy.updateMatrix();
    sideDashes.setMatrixAt(7 + i, dummy.matrix);
  }
  sideDashes.instanceMatrix.needsUpdate = true;
  group.add(southDashes, sideDashes);

  // Concrete median islands between Parking Lot and South Access Road (wide driveways open at x [2..20.5] & [28.5..37])
  [
    { id: 'road-curb-sw', x: -2.0, w: 8.0 },
    { id: 'road-curb-sc', x: 24.5, w: 8.0 },
    { id: 'road-curb-se', x: 41.5, w: 9.0 },
  ].forEach((c) => {
    addBox(group, collision, c.id, c.x, 0.09, 61.5, c.w, 0.18, 0.7, palette.sidewalk, {
      castShadow: false,
      blocksCamera: false,
    });
  });

  // Parked Low-Poly Customer Cars (Kfir's personal car spawns at 14, 0, 33.5; central z=46..51 promenade kept open)
  placeProp(group, collision, 'car-2', createParkedCar(palette, palette.carColors[1]), 2.0, 33.5, Math.PI);
  placeProp(group, collision, 'car-3', createParkedCar(palette, palette.carColors[2]), 30.0, 33.5, 0);
  placeProp(group, collision, 'car-4', createParkedCar(palette, palette.carColors[3]), 38.0, 33.5, Math.PI);
  placeProp(group, collision, 'car-5', createParkedCar(palette, palette.carColors[4]), 2.0, 55.0, 0);
  placeProp(group, collision, 'car-6', createParkedCar(palette, palette.carColors[5]), 14.0, 55.0, Math.PI);
  placeProp(group, collision, 'car-7', createParkedCar(palette, palette.carColors[1]), 22.0, 55.0, 0);

  // Parking & Boulevard Street Lamps
  [0, 17, 34].forEach((x, i) => {
    placeProp(group, collision, `lamp-${i}`, createStreetLamp(palette), x, 38.5, 0);
  });
  [-6, 16, 40].forEach((x, i) => {
    placeProp(group, collision, `road-lamp-${i}`, createStreetLamp(palette), x, 61.5, Math.PI);
  });

  // Landscaping trees around outer verge (east border shifted to x = 76.4 past the employee yard)
  [
    [-16.8, 28.0],
    [-16.8, 46.0],
    [-16.8, 62.0],
    [76.4, 28.0],
    [76.4, 46.0],
    [76.4, 62.0],
  ].forEach(([x, z], i) => {
    placeProp(group, collision, `tree-${i}`, createLowPolyTree(palette), x, z, i * 0.7);
  });

  // --- Remote East Employee Break & Improvised Football Yard (x [56..77], z [35..57]) ---
  const yardApron = new THREE.Mesh(
    new THREE.BoxGeometry(20.5, 0.025, 22.0),
    new THREE.MeshStandardMaterial({ color: 0x2c333d, roughness: 0.94, flatShading: true }),
  );
  yardApron.position.set(66.5, 0.012, 46.0);
  yardApron.receiveShadow = true;
  group.add(yardApron);

  // Guard curbs flanking the open vehicle/foot driveway from East Access Road (open z [41..51])
  addBox(group, collision, 'emp-yard-curb-n', 55.2, 0.1, 37.2, 0.65, 0.2, 7.6, palette.sidewalk, {
    castShadow: false,
    blocksCamera: false,
  });
  addBox(group, collision, 'emp-yard-curb-s', 55.2, 0.1, 54.8, 0.65, 0.2, 7.6, palette.sidewalk, {
    castShadow: false,
    blocksCamera: false,
  });

  // Repurposed employee break props along yard sidelines (outside active pitch [61..71, 40..52])
  // Stacked wooden shipping pallets + DIY bench on West-North sideline
  const buildPalletBench = (id: string, x: number, z: number): void => {
    const g = new THREE.Group();
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.24, 2.2), palette.wood);
    base.position.y = 0.12;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.12, 2.15), palette.darkWood);
    seat.position.y = 0.34;
    g.add(base, seat);
    placeProp(group, collision, id, { group: g, colliderSize: new THREE.Vector3(1.0, 0.5, 2.25), colliderOffset: new THREE.Vector3(0, 0.25, 0) }, x, z, 0);
  };
  buildPalletBench('emp-bench-west', 58.6, 38.6);
  buildPalletBench('emp-bench-east', 73.6, 46.0);

  // Spare cardboard boxes & warehouse storage crate beside bench + floodlight poles
  addBox(group, collision, 'emp-crate-stack-1', 73.4, 0.45, 39.2, 1.3, 0.9, 1.3, palette.wood);
  addBox(group, collision, 'emp-crate-box-top', 73.3, 1.15, 39.1, 0.85, 0.5, 0.85, palette.boxLabel);
  addBox(group, collision, 'emp-cooler-box', 58.6, 0.24, 40.3, 0.65, 0.48, 0.45, palette.ikeaBlue);

  // Practical outdoor work floodlights lighting the improvised break pitch
  [
    { x: 59.2, z: 36.2, rot: -Math.PI * 0.25 },
    { x: 73.0, z: 55.6, rot: Math.PI * 0.75 },
  ].forEach((fl, i) => {
    const pole = createStreetLamp(palette);
    pole.group.name = `EmployeeYardFloodlight_${i}`;
    placeProp(group, collision, `emp-floodlight-${i}`, pole, fl.x, fl.z, fl.rot);
  });

  // Back customer lot parked car in restored bays away from pitch
  placeProp(group, collision, 'car-8', createParkedCar(palette, palette.carColors[2]), 34.0, 43.0, Math.PI);

  const exitMinX = PARKING_ROAD_EXIT.minX;
  const exitMaxX = PARKING_ROAD_EXIT.maxX;
  const grassWestW = exitMinX - minX;
  const grassEastW = maxX - exitMaxX;
  const grassWest = new THREE.Mesh(new THREE.BoxGeometry(grassWestW, 0.06, 1.8), palette.grass);
  grassWest.position.set(minX + grassWestW / 2, 0.03, maxZ - 0.9);
  grassWest.receiveShadow = true;
  const grassEast = new THREE.Mesh(new THREE.BoxGeometry(grassEastW, 0.06, 1.8), palette.grass);
  grassEast.position.set(exitMaxX + grassEastW / 2, 0.03, maxZ - 0.9);
  grassEast.receiveShadow = true;
  group.add(grassWest, grassEast);

  const southWallZ = maxZ + 0.25;
  const southWestW = exitMinX - minX;
  const southEastW = maxX - exitMaxX;
  addBox(
    group,
    collision,
    'parking-bound-s',
    minX + southWestW / 2,
    1.5,
    southWallZ,
    southWestW,
    3,
    0.5,
    palette.metalDark,
  );
  addBox(
    group,
    collision,
    'parking-bound-s-e',
    exitMaxX + southEastW / 2,
    1.5,
    southWallZ,
    southEastW,
    3,
    0.5,
    palette.metalDark,
  );
  // Keep full player/vehicle collision walls on West/East edges while leaving visual boulevard opening (z in [61.8..72.2])
  // so passing boulevard traffic drives smoothly into the horizon instead of emerging out of solid black walls.
  const lotWallNorthLen = 61.8 - minZ; // 37.8m (z [24..61.8])
  const lotWallNorthCz = minZ + lotWallNorthLen / 2;
  const lotWallSouthLen = maxZ - 72.2; // 1.8m (z [72.2..74])
  const lotWallSouthCz = 72.2 + lotWallSouthLen / 2;
  [
    { id: 'parking-bound-w', x: minX - 0.25 },
    { id: 'parking-bound-e', x: maxX + 0.25 },
  ].forEach((edge) => {
    const northVis = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, lotWallNorthLen), palette.metalDark);
    northVis.position.set(edge.x, 1.5, lotWallNorthCz);
    northVis.castShadow = true;
    northVis.receiveShadow = true;
    const southVis = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, lotWallSouthLen), palette.metalDark);
    southVis.position.set(edge.x, 1.5, lotWallSouthCz);
    southVis.receiveShadow = true;
    group.add(northVis, southVis);
    collision.addBox(
      edge.id,
      new THREE.Vector3(edge.x - 0.25, 0, minZ),
      new THREE.Vector3(edge.x + 0.25, 3, maxZ),
      true,
    );
  });
  // North boundary wings outside store building (stop west wing at x=6.68 so it never z-fights with chk-wall-west; keep x [45.0..51.4] open for Exterior Emergency Stairwell apron)
  addBox(group, collision, 'parking-bound-nw', -5.66, 1.5, minZ - 0.25, 24.68, 3, 0.5, palette.grass);
  addBox(group, collision, 'parking-bound-ne', 64.7, 1.5, minZ - 0.25, 26.6, 3, 0.5, palette.grass);

  root.add(group);
}
