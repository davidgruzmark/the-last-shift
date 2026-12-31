import * as THREE from 'three';
import { createNpcModel } from '../assets/characters/NpcModel';
import {
  createLowPolyTree,
  createSofa,
  createStreetLamp,
} from '../assets/environments/IkeaFurnitureAssets';
import type { MaterialPalette } from '../assets/materials/Palette';
import { PARKING_ROAD_EXIT } from '../config/constants';
import type { CollisionManager, SurfaceMeta } from './CollisionManager';
import { HomeEntertainment } from './HomeEntertainment';
import { WORLD_ANCHORS } from './WorldAnchors';
import { addBox, placeProp } from './WorldGeometryHelpers';

const ROAD_SURFACE: SurfaceMeta = { floor: 1, zoneId: 'Road' };
const RESIDENTIAL_SURFACE: SurfaceMeta = { floor: 1, zoneId: 'Residential' };
const HOME_SURFACE: SurfaceMeta = { floor: 1, zoneId: 'Home' };

const DISTRICT = {
  minX: 26.0,
  maxX: 76.0,
  minZ: 74.0,
  maxZ: 112.0,
  roadMinX: 45.0,
  roadMaxX: 56.0,
  streetMinZ: 90.4,
  streetMaxZ: 96.6,
  houseMinX: 45.4,
  houseMaxX: 55.6,
  houseMinZ: 100.0,
  houseMaxZ: 108.2,
  wallT: 0.28,
  wallH: 2.85,
  doorMinX: 49.7,
  doorMaxX: 51.3,
} as const;

function addVisualBox(
  parent: THREE.Group,
  name: string,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  castShadow = true,
): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  mesh.name = name;
  mesh.position.set(x, y, z);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addGroundSlab(
  parent: THREE.Group,
  collision: CollisionManager,
  id: string,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number,
  material: THREE.Material,
  surfaceMeta: SurfaceMeta,
  topY = 0,
): void {
  const w = maxX - minX;
  const d = maxZ - minZ;
  const mesh = addBox(
    parent,
    collision,
    id,
    (minX + maxX) / 2,
    topY - 0.5,
    (minZ + maxZ) / 2,
    w,
    1.0,
    d,
    material,
    { castShadow: false, surfaceMeta },
  );
  mesh.name = id;
}

function buildNeighborHouse(
  parent: THREE.Group,
  collision: CollisionManager,
  palette: MaterialPalette,
  id: string,
  x: number,
  z: number,
  wallMat: THREE.Material,
  roofMat: THREE.Material,
): void {
  addBox(parent, collision, `${id}-body`, x, 1.45, z, 7.2, 2.9, 6.4, wallMat);
  addVisualBox(parent, `${id}-roof`, x, 3.25, z, 7.8, 0.7, 7.0, roofMat);
  addVisualBox(parent, `${id}-door`, x, 1.05, z - 3.22, 1.05, 2.1, 0.08, palette.darkWood, false);
  addVisualBox(parent, `${id}-window-l`, x - 2.1, 1.7, z - 3.22, 1.15, 0.95, 0.06, palette.glass, false);
  addVisualBox(parent, `${id}-window-r`, x + 2.1, 1.7, z - 3.22, 1.15, 0.95, 0.06, palette.glass, false);
}

function buildShiranHouse(
  parent: THREE.Group,
  collision: CollisionManager,
  palette: MaterialPalette,
): void {
  const house = new THREE.Group();
  house.name = 'ShiranHome';

  const plaster = new THREE.MeshStandardMaterial({
    color: 0xe8d3b8,
    roughness: 0.88,
    flatShading: true,
  });
  const roofMat = new THREE.MeshStandardMaterial({
    color: 0x8b3f32,
    roughness: 0.82,
    flatShading: true,
  });
  const floorMat = new THREE.MeshStandardMaterial({
    color: 0xc9b496,
    roughness: 0.9,
    flatShading: true,
  });
  const trimMat = palette.darkWood;

  const { houseMinX, houseMaxX, houseMinZ, houseMaxZ, wallT, wallH, doorMinX, doorMaxX } = DISTRICT;
  const houseCx = (houseMinX + houseMaxX) / 2;
  const houseCz = (houseMinZ + houseMaxZ) / 2;
  const houseW = houseMaxX - houseMinX;
  const houseD = houseMaxZ - houseMinZ;

  addGroundSlab(
    house,
    collision,
    'home-floor',
    houseMinX,
    houseMaxX,
    houseMinZ,
    houseMaxZ,
    floorMat,
    HOME_SURFACE,
  );

  const wallY = wallH / 2;
  addBox(house, collision, 'home-wall-s', houseCx, wallY, houseMaxZ - wallT / 2, houseW, wallH, wallT, plaster);
  addBox(house, collision, 'home-wall-w', houseMinX + wallT / 2, wallY, houseCz, wallT, wallH, houseD, plaster);
  addBox(house, collision, 'home-wall-e', houseMaxX - wallT / 2, wallY, houseCz, wallT, wallH, houseD, plaster);

  const northZ = houseMinZ + wallT / 2;
  const northWestW = doorMinX - houseMinX;
  const northEastW = houseMaxX - doorMaxX;
  addBox(
    house,
    collision,
    'home-wall-n-w',
    houseMinX + northWestW / 2,
    wallY,
    northZ,
    northWestW,
    wallH,
    wallT,
    plaster,
  );
  addBox(
    house,
    collision,
    'home-wall-n-e',
    doorMaxX + northEastW / 2,
    wallY,
    northZ,
    northEastW,
    wallH,
    wallT,
    plaster,
  );
  addBox(
    house,
    collision,
    'home-door-lintel',
    (doorMinX + doorMaxX) / 2,
    2.52,
    northZ,
    doorMaxX - doorMinX,
    0.66,
    wallT,
    plaster,
  );

  addBox(
    house,
    collision,
    'home-roof',
    houseCx,
    3.22,
    houseCz,
    houseW + 0.7,
    0.55,
    houseD + 0.7,
    roofMat,
    { blocksCamera: true },
  );

  // Locked front door: solid until the final drive-home objective unlocks
  // it (MissionPropsController 'home-door-lock' progression rule toggles it).
  collision.addBox(
    'home-door-lock',
    new THREE.Vector3(doorMinX, 0, houseMinZ - 0.12),
    new THREE.Vector3(doorMaxX, 2.2, houseMinZ + wallT),
    true,
  );

  addVisualBox(
    house,
    'home-front-door',
    (doorMinX + doorMaxX) / 2,
    1.1,
    houseMinZ - 0.04,
    doorMaxX - doorMinX - 0.08,
    2.2,
    0.1,
    trimMat,
  );

  addVisualBox(house, 'home-window-w', houseMinX - 0.02, 1.7, 103.4, 0.06, 1.05, 1.3, palette.glass, false);
  addVisualBox(house, 'home-window-e', houseMaxX + 0.02, 1.7, 103.4, 0.06, 1.05, 1.3, palette.glass, false);
  addVisualBox(house, 'home-porch', houseCx, 0.04, 99.15, 3.4, 0.08, 1.5, palette.sidewalk, false);

  const living = createSofa(palette);
  placeProp(house, collision, 'home-sofa', living, 47.7, 105.15, Math.PI / 2);

  addBox(house, collision, 'home-coffee-table', 49.35, 0.28, 105.15, 0.9, 0.56, 0.9, palette.wood);
  addBox(house, collision, 'home-kitchen-counter', 54.55, 0.48, 105.55, 1.35, 0.96, 3.3, palette.white);
  addVisualBox(house, 'home-kitchen-top', 54.55, 0.99, 105.55, 1.4, 0.06, 3.34, palette.wood, false);
  addVisualBox(house, 'home-stove', 54.55, 1.04, 104.55, 0.7, 0.04, 0.62, palette.metalDark, false);

  const pan = new THREE.Mesh(
    new THREE.CylinderGeometry(0.16, 0.14, 0.05, 8),
    palette.metalDark,
  );
  pan.name = 'home-pan';
  pan.position.set(54.55, 1.08, 104.55);
  pan.castShadow = true;
  house.add(pan);

  const steak = new THREE.Mesh(
    new THREE.BoxGeometry(0.18, 0.04, 0.12),
    palette.meatballBrown,
  );
  steak.name = 'home-steak';
  steak.position.set(54.55, 1.12, 104.55);
  house.add(steak);

  const beer = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.038, 0.22, 8),
    new THREE.MeshStandardMaterial({ color: 0x1f6b3a, roughness: 0.28, flatShading: true }),
  );
  beer.name = 'home-beer';
  beer.position.set(54.35, 1.13, 106.35);
  house.add(beer);

  const keysTable = addBox(house, collision, 'home-keys-table', 52.85, 0.38, 102.55, 0.7, 0.76, 0.42, palette.wood);
  keysTable.name = 'home-keys-table';
  const keys = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.05), palette.gold);
  keys.name = 'home-keys';
  keys.position.set(52.72, 0.78, 102.55);
  house.add(keys);
  const watch = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.02, 8), palette.metalGrey);
  watch.name = 'home-watch';
  watch.position.set(52.98, 0.78, 102.55);
  house.add(watch);

  const shiran = createNpcModel(palette, {
    variant: 'female',
    casual: true,
    hoodie: true,
    hairStyle: 'ponytail',
    skinColor: 0xb88462,
    hairColor: 0x140e0c,
    shirtColor: 0x181a1f, // Black hoodie
    pantsColor: 0x2f5a8a, // Blue jeans
  });
  shiran.root.name = 'npc-shiran';
  shiran.hips.name = 'npc-shiran-hips';
  shiran.leftLeg.name = 'npc-shiran-left-leg';
  shiran.rightLeg.name = 'npc-shiran-right-leg';
  shiran.leftKnee.name = 'npc-shiran-left-knee';
  shiran.rightKnee.name = 'npc-shiran-right-knee';
  shiran.torso.name = 'npc-shiran-torso';
  shiran.leftArm.name = 'npc-shiran-left-arm';
  shiran.rightArm.name = 'npc-shiran-right-arm';
  shiran.root.position.copy(WORLD_ANCHORS.home.shiran.position);
  shiran.root.rotation.y = WORLD_ANCHORS.home.shiran.facingYaw ?? Math.PI;
  house.add(shiran.root);
  collision.addBox(
    'npc-shiran',
    new THREE.Vector3(
      WORLD_ANCHORS.home.shiran.position.x - 0.28,
      0,
      WORLD_ANCHORS.home.shiran.position.z - 0.28,
    ),
    new THREE.Vector3(
      WORLD_ANCHORS.home.shiran.position.x + 0.28,
      1.7,
      WORLD_ANCHORS.home.shiran.position.z + 0.28,
    ),
    true,
  );

  // Living-room entertainment set: TV, PS5, DualSense and couch beer.
  const entertainment = new HomeEntertainment(palette);
  house.add(entertainment);

  // Warm ceiling light keeps the living room readable during the ending at any time of day.
  const livingRoomLight = new THREE.PointLight(0xffe8cc, 1.35, 10.5, 1.4);
  livingRoomLight.name = 'home-living-room-light';
  livingRoomLight.position.set(48.6, 2.3, 104.6);
  house.add(livingRoomLight);

  // Warm porch light over the front door so the arrival/doorway greeting
  // reads at night instead of silhouetting both characters.
  const porchFixture = new THREE.Mesh(
    new THREE.BoxGeometry(0.22, 0.12, 0.12),
    new THREE.MeshStandardMaterial({
      color: 0xffd9a0,
      emissive: 0xffb45e,
      emissiveIntensity: 1.6,
      flatShading: true,
    }),
  );
  porchFixture.name = 'home-porch-light-fixture';
  porchFixture.position.set(50.5, 2.42, houseMinZ - 0.18);
  house.add(porchFixture);
  const porchLight = new THREE.PointLight(0xffc98a, 1.5, 8, 1.5);
  porchLight.name = 'home-porch-light';
  porchLight.position.set(50.5, 2.35, houseMinZ - 0.55);
  house.add(porchLight);

  parent.add(house);
}

/**
 * Compact playable road + residential street + Shiran's home south of the IKEA Parking Lot.
 * Collision and meshes are derived from the same DISTRICT records.
 */
export function buildResidentialDistrict(
  palette: MaterialPalette,
  collision: CollisionManager,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'ResidentialDistrict';

  const roadMat = new THREE.MeshStandardMaterial({
    color: 0x262b33,
    roughness: 0.88,
    flatShading: true,
  });
  const plasterWarm = new THREE.MeshStandardMaterial({
    color: 0xd7c0a4,
    roughness: 0.88,
    flatShading: true,
  });
  const plasterCool = new THREE.MeshStandardMaterial({
    color: 0xc5d0d8,
    roughness: 0.88,
    flatShading: true,
  });
  const roofWarm = new THREE.MeshStandardMaterial({
    color: 0x7a4036,
    roughness: 0.84,
    flatShading: true,
  });
  const roofCool = new THREE.MeshStandardMaterial({
    color: 0x3f5366,
    roughness: 0.84,
    flatShading: true,
  });

  addGroundSlab(
    group,
    collision,
    'district-verge',
    DISTRICT.minX,
    DISTRICT.maxX,
    DISTRICT.minZ,
    DISTRICT.maxZ,
    palette.grass,
    RESIDENTIAL_SURFACE,
    -0.04,
  );

  addGroundSlab(
    group,
    collision,
    'road-connector',
    DISTRICT.roadMinX,
    DISTRICT.roadMaxX,
    DISTRICT.minZ,
    DISTRICT.streetMinZ,
    roadMat,
    ROAD_SURFACE,
    0,
  );
  addGroundSlab(
    group,
    collision,
    'residential-street',
    DISTRICT.minX + 1.2,
    DISTRICT.maxX - 1.2,
    DISTRICT.streetMinZ,
    DISTRICT.streetMaxZ,
    roadMat,
    RESIDENTIAL_SURFACE,
    0,
  );
  // Visual road extensions past west/east boundary so residential traffic enters/exits smoothly into the horizon
  addVisualBox(
    group,
    'residential-street-ext-w',
    DISTRICT.minX - 2.4,
    -0.02,
    (DISTRICT.streetMinZ + DISTRICT.streetMaxZ) / 2,
    7.2,
    0.04,
    DISTRICT.streetMaxZ - DISTRICT.streetMinZ,
    roadMat,
    false,
  );
  addVisualBox(
    group,
    'residential-street-ext-e',
    DISTRICT.maxX + 2.4,
    -0.02,
    (DISTRICT.streetMinZ + DISTRICT.streetMaxZ) / 2,
    7.2,
    0.04,
    DISTRICT.streetMaxZ - DISTRICT.streetMinZ,
    roadMat,
    false,
  );
  addGroundSlab(
    group,
    collision,
    'home-driveway',
    47.7,
    53.3,
    DISTRICT.streetMaxZ,
    DISTRICT.houseMinZ,
    palette.sidewalk,
    RESIDENTIAL_SURFACE,
    0,
  );

  addVisualBox(
    group,
    'road-sidewalk-w',
    DISTRICT.roadMinX - 0.85,
    0.05,
    (DISTRICT.minZ + DISTRICT.streetMinZ) / 2,
    1.5,
    0.1,
    DISTRICT.streetMinZ - DISTRICT.minZ,
    palette.sidewalk,
    false,
  );
  addVisualBox(
    group,
    'road-sidewalk-e',
    DISTRICT.roadMaxX + 0.85,
    0.05,
    (DISTRICT.minZ + DISTRICT.streetMinZ) / 2,
    1.5,
    0.1,
    DISTRICT.streetMinZ - DISTRICT.minZ,
    palette.sidewalk,
    false,
  );
  const northWalkMinX = DISTRICT.minX + 1.2;
  const northWalkMaxX = DISTRICT.maxX - 1.2;
  const northWalkW = DISTRICT.roadMinX - northWalkMinX;
  const northWalkE = northWalkMaxX - DISTRICT.roadMaxX;
  addVisualBox(
    group,
    'street-sidewalk-n-w',
    northWalkMinX + northWalkW / 2,
    0.05,
    DISTRICT.streetMinZ - 0.7,
    northWalkW,
    0.1,
    1.3,
    palette.sidewalk,
    false,
  );
  addVisualBox(
    group,
    'street-sidewalk-n-e',
    DISTRICT.roadMaxX + northWalkE / 2,
    0.05,
    DISTRICT.streetMinZ - 0.7,
    northWalkE,
    0.1,
    1.3,
    palette.sidewalk,
    false,
  );
  addVisualBox(
    group,
    'street-sidewalk-s',
    (DISTRICT.minX + DISTRICT.maxX) / 2,
    0.05,
    DISTRICT.streetMaxZ + 0.7,
    DISTRICT.maxX - DISTRICT.minX - 2.4,
    0.1,
    1.3,
    palette.sidewalk,
    false,
  );

  const dashMat = palette.ikeaYellow;
  for (let i = 0; i < 4; i++) {
    addVisualBox(group, `road-dash-${i}`, PARKING_ROAD_EXIT.centerX, 0.03, 76.4 + i * 3.4, 0.16, 0.02, 1.8, dashMat, false);
  }

  buildShiranHouse(group, collision, palette);
  buildNeighborHouse(group, collision, palette, 'neighbor-w', 35.6, 104.2, plasterWarm, roofWarm);
  buildNeighborHouse(group, collision, palette, 'neighbor-e', 65.4, 104.2, plasterCool, roofCool);
  buildNeighborHouse(group, collision, palette, 'neighbor-nw', 35.6, 83.4, plasterCool, roofCool);
  buildNeighborHouse(group, collision, palette, 'neighbor-ne', 65.4, 83.4, plasterWarm, roofWarm);

  placeProp(group, collision, 'district-lamp-road-w', createStreetLamp(palette), 43.5, 80.5, Math.PI / 2);
  placeProp(group, collision, 'district-lamp-road-e', createStreetLamp(palette), 57.5, 80.5, -Math.PI / 2);
  placeProp(group, collision, 'district-lamp-street-w', createStreetLamp(palette), 40.5, 89.4, Math.PI);
  placeProp(group, collision, 'district-lamp-street-e', createStreetLamp(palette), 60.5, 89.4, Math.PI);
  placeProp(group, collision, 'district-tree-w', createLowPolyTree(palette), 30.4, 98.2, 0.4);
  placeProp(group, collision, 'district-tree-e', createLowPolyTree(palette), 71.6, 98.2, 1.1);
  placeProp(group, collision, 'district-tree-home', createLowPolyTree(palette), 43.2, 101.4, 0.2);

  const boundH = 3;
  const boundY = 1.5;
  // Leave visual road openings on west/east district walls at z [streetMinZ..streetMaxZ] while keeping solid collision
  const nWallD = DISTRICT.streetMinZ - DISTRICT.minZ;
  const sWallD = DISTRICT.maxZ - DISTRICT.streetMaxZ;
  [
    { id: 'district-bound-w', x: DISTRICT.minX - 0.25 },
    { id: 'district-bound-e', x: DISTRICT.maxX + 0.25 },
  ].forEach((edge) => {
    addVisualBox(group, `${edge.id}-n`, edge.x, boundY, DISTRICT.minZ + nWallD / 2, 0.5, boundH, nWallD, palette.metalDark);
    addVisualBox(group, `${edge.id}-s`, edge.x, boundY, DISTRICT.streetMaxZ + sWallD / 2, 0.5, boundH, sWallD, palette.metalDark);
    collision.addBox(
      edge.id,
      new THREE.Vector3(edge.x - 0.25, 0, DISTRICT.minZ),
      new THREE.Vector3(edge.x + 0.25, boundH, DISTRICT.maxZ),
      true,
    );
  });
  addBox(
    group,
    collision,
    'district-bound-s',
    (DISTRICT.minX + DISTRICT.maxX) / 2,
    boundY,
    DISTRICT.maxZ + 0.25,
    DISTRICT.maxX - DISTRICT.minX,
    boundH,
    0.5,
    palette.metalDark,
  );
  addBox(
    group,
    collision,
    'district-bound-n-w',
    (DISTRICT.minX + PARKING_ROAD_EXIT.minX) / 2,
    boundY,
    DISTRICT.minZ - 0.05,
    PARKING_ROAD_EXIT.minX - DISTRICT.minX,
    boundH,
    0.4,
    palette.metalDark,
  );
  addBox(
    group,
    collision,
    'district-bound-n-e',
    (PARKING_ROAD_EXIT.maxX + DISTRICT.maxX) / 2,
    boundY,
    DISTRICT.minZ - 0.05,
    DISTRICT.maxX - PARKING_ROAD_EXIT.maxX,
    boundH,
    0.4,
    palette.metalDark,
  );

  return group;
}
