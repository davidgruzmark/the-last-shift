import * as THREE from 'three';
import type { PropBuildResult } from './ControlRoomAssets';
import type { MaterialPalette, ProductName } from '../materials/Palette';
import {
  createCarWheel,
  createGreenhouseShape,
  createLowerBodyShape,
  createRoundedBoxGeometry,
  createTintedWindowMaterial,
  createWheelArchTrim,
  createWheelWell,
  extrudeCarProfile,
} from '../vehicles/CarBodyKit';

function setShadows(obj: THREE.Object3D, cast = true, receive = true): void {
  obj.traverse((child) => {
    if (child instanceof THREE.Mesh) {
      child.castShadow = cast;
      child.receiveShadow = receive;
    }
  });
}

export function createProductPlacard(
  palette: MaterialPalette,
  product: ProductName,
): THREE.Group {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.35, 6), palette.metalDark);
  pole.position.y = 0.675;
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.85, 0.52, 0.04), palette.productSigns[product]);
  board.position.y = 1.45;
  group.add(pole, board);
  setShadows(group);
  return group;
}

/** Stylized Low-Poly 3-seater IKEA sofa. */
export function createSofa(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.34, 0.92), palette.sofaBlue);
  base.position.y = 0.25;
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.56, 0.22), palette.sofaBlue);
  back.position.set(0, 0.64, -0.35);
  const leftArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 0.92), palette.sofaBlue);
  leftArm.position.set(-1.04, 0.46, 0);
  const rightArm = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 0.92), palette.sofaBlue);
  rightArm.position.set(1.04, 0.46, 0);

  // Throw pillow (IKEA yellow accent)
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.32, 0.14), palette.ikeaYellow);
  pillow.position.set(-0.68, 0.58, -0.14);
  pillow.rotation.z = 0.18;

  group.add(base, back, leftArm, rightArm, pillow);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(2.35, 0.95, 0.95),
    colliderOffset: new THREE.Vector3(0, 0.47, 0),
  };
}

/** Iconic POÄNG bentwood armchair. */
export function createPoangChair(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.65, 0.78), palette.wood);
  frameL.position.set(-0.34, 0.34, 0);
  const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.65, 0.78), palette.wood);
  frameR.position.set(0.34, 0.34, 0);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.12, 0.66), palette.terracotta);
  seat.position.set(0, 0.38, 0.04);
  seat.rotation.x = -0.12;
  const back = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.68, 0.12), palette.terracotta);
  back.position.set(0, 0.72, -0.26);
  back.rotation.x = -0.22;

  group.add(frameL, frameR, seat, back);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.8, 1.05, 0.82),
    colliderOffset: new THREE.Vector3(0, 0.52, 0),
  };
}

/** Helper to build a small low-poly potted succulent (fits on shelves & tables). */
function createMiniSucculent(
  palette: MaterialPalette,
  potMat: THREE.MeshStandardMaterial = palette.terracotta,
): THREE.Group {
  const g = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.05, 0.1, 7), potMat);
  pot.position.y = 0.05;
  const leafMain = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.12, 6), palette.foliage);
  leafMain.position.y = 0.14;
  const leafSide = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.09, 6), palette.grass);
  leafSide.position.set(0.03, 0.13, 0.02);
  leafSide.rotation.z = -0.28;
  g.add(pot, leafMain, leafSide);
  return g;
}

/** Helper to build a small framed picture prop. */
function createMiniPictureFrame(
  palette: MaterialPalette,
  frameMat: THREE.MeshStandardMaterial = palette.darkWood,
  artMat: THREE.MeshStandardMaterial = palette.ikeaBlue,
): THREE.Group {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.022), frameMat);
  outer.position.y = 0.11;
  const matBoard = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.18, 0.008), palette.white);
  matBoard.position.set(0, 0.11, 0.012);
  const art = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.008), artMat);
  art.position.set(0, 0.11, 0.018);
  g.add(outer, matBoard, art);
  g.rotation.x = -0.14;
  return g;
}

/** Helper to build a small ceramic vase. */
function createMiniVase(
  palette: MaterialPalette,
  mat: THREE.MeshStandardMaterial = palette.white,
): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.16, 8), mat);
  body.position.y = 0.08;
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.045, 0.07, 8), mat);
  neck.position.y = 0.19;
  g.add(body, neck);
  return g;
}

/** Helper to build a small ceramic mug. */
function createMiniMug(
  palette: MaterialPalette,
  mat: THREE.MeshStandardMaterial = palette.white,
): THREE.Group {
  const g = new THREE.Group();
  const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.042, 0.095, 8), mat);
  cup.position.y = 0.0475;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.016), mat);
  handle.position.set(0.05, 0.05, 0);
  const coffee = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.008, 8), palette.darkWood);
  coffee.position.y = 0.092;
  g.add(cup, handle, coffee);
  return g;
}

/** Low-poly LACK coffee table with magazines, mug, bowl & mini succulent. */
export function createCoffeeTable(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.08, 0.75), palette.wood);
  top.position.y = 0.42;
  const legGeo = new THREE.BoxGeometry(0.08, 0.4, 0.08);
  [
    [-0.56, -0.3],
    [0.56, -0.3],
    [-0.56, 0.3],
    [0.56, 0.3],
  ].forEach(([x, z]) => {
    const leg = new THREE.Mesh(legGeo, palette.wood);
    leg.position.set(x, 0.2, z);
    group.add(leg);
  });

  // Folded magazines / IKEA catalog stack
  const mag1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.024, 0.24), palette.ikeaBlue);
  mag1.position.set(-0.34, 0.472, 0.06);
  mag1.rotation.y = 0.08;
  const mag2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.02, 0.21), palette.white);
  mag2.position.set(-0.33, 0.494, 0.05);
  mag2.rotation.y = -0.06;
  const mag3 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.018, 0.18), palette.ikeaYellow);
  mag3.position.set(-0.34, 0.513, 0.06);
  mag3.rotation.y = 0.14;

  // Ceramic mug, decorative bowl & mini succulent
  const mug = createMiniMug(palette, palette.white);
  mug.position.set(0.14, 0.46, -0.1);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.075, 0.065, 8), palette.terracotta);
  bowl.position.set(0.4, 0.4925, 0.1);
  const succulent = createMiniSucculent(palette, palette.white);
  succulent.position.set(0.42, 0.46, -0.18);

  group.add(top, mag1, mag2, mag3, mug, bowl, succulent);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.3, 0.5, 0.75),
    colliderOffset: new THREE.Vector3(0, 0.25, 0),
  };
}

/** Flat decorative rug (no collision). */
export function createRug(width: number, depth: number, material: THREE.MeshStandardMaterial): THREE.Mesh {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.02, depth), material);
  mesh.position.y = 0.01;
  mesh.receiveShadow = true;
  return mesh;
}

/** MALM bed with headboard, mattress & IKEA pillows. */
export function createMalmBed(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.32, 2.35), palette.darkWood);
  frame.position.y = 0.16;
  const headboard = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.05, 0.14), palette.darkWood);
  headboard.position.set(0, 0.525, -1.1);
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.22, 2.15), palette.white);
  mattress.position.set(0, 0.38, 0.02);
  const duvet = new THREE.Mesh(new THREE.BoxGeometry(1.98, 0.12, 1.45), palette.ikeaBlue);
  duvet.position.set(0, 0.46, 0.38);
  const pillowL = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.42), palette.ikeaYellow);
  pillowL.position.set(-0.5, 0.54, -0.78);
  const pillowR = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.14, 0.42), palette.ikeaYellow);
  pillowR.position.set(0.5, 0.54, -0.78);

  group.add(frame, headboard, mattress, duvet, pillowL, pillowR);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(2.12, 1.05, 2.38),
    colliderOffset: new THREE.Vector3(0, 0.52, 0),
  };
}

/** Tall BILLY bookcase with colorful low-poly books, storage baskets, frames & decor. */
export function createBillyBookcase(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const back = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.1, 0.06), palette.white);
  back.position.set(0, 1.05, -0.16);
  const sideL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.1, 0.36), palette.white);
  sideL.position.set(-0.72, 1.05, 0);
  const sideR = new THREE.Mesh(new THREE.BoxGeometry(0.06, 2.1, 0.36), palette.white);
  sideR.position.set(0.72, 1.05, 0);
  group.add(back, sideL, sideR);

  [0.06, 0.58, 1.1, 1.6, 2.07].forEach((y) => {
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(1.42, 0.05, 0.35), palette.white);
    shelf.position.set(0, y, 0);
    group.add(shelf);
  });

  // Bottom shelf (top y = 0.085): woven storage baskets + horizontal art book stack
  const basketL = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.28), palette.rugBeige);
  basketL.position.set(-0.44, 0.225, 0.02);
  const basketLHandle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.02), palette.darkWood);
  basketLHandle.position.set(-0.44, 0.27, 0.165);
  const basketR = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.28, 0.28), palette.ikeaBlue);
  basketR.position.set(0.44, 0.225, 0.02);
  const basketRHandle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.02), palette.ikeaYellow);
  basketRHandle.position.set(0.44, 0.27, 0.165);
  const artBook1 = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 0.24), palette.darkNavy);
  artBook1.position.set(0, 0.11, 0.02);
  const artBook2 = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.22), palette.terracotta);
  artBook2.position.set(0.01, 0.158, 0.02);
  group.add(basketL, basketLHandle, basketR, basketRHandle, artBook1, artBook2);

  // Shelf 2 (top y = 0.605): row of colorful vertical books + leaning book + ceramic vase
  const row2Books: Array<[number, number, number, THREE.MeshStandardMaterial]> = [
    [-0.58, 0.07, 0.28, palette.ikeaBlue],
    [-0.5, 0.06, 0.24, palette.accentRed],
    [-0.43, 0.07, 0.3, palette.ikeaYellow],
    [-0.35, 0.06, 0.26, palette.foliage],
    [-0.28, 0.07, 0.29, palette.darkNavy],
  ];
  row2Books.forEach(([bx, bw, bh, bmat]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.22), bmat);
    b.position.set(bx, 0.605 + bh / 2, 0.02);
    group.add(b);
  });
  const leaningBook = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.25, 0.21), palette.terracotta);
  leaningBook.position.set(-0.16, 0.72, 0.02);
  leaningBook.rotation.z = 0.26;
  const vase = createMiniVase(palette, palette.terracotta);
  vase.position.set(0.42, 0.605, 0.02);
  const bowlS2 = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.07, 0.06, 8), palette.white);
  bowlS2.position.set(0.14, 0.635, 0.03);
  group.add(leaningBook, vase, bowlS2);

  // Shelf 3 (top y = 1.125): framed photo, vertical books & potted succulent
  const frame = createMiniPictureFrame(palette, palette.wood, palette.ikeaBlue);
  frame.position.set(-0.42, 1.125, 0.0);
  const row3Books: Array<[number, number, number, THREE.MeshStandardMaterial]> = [
    [0.05, 0.065, 0.3, palette.accentRed],
    [0.13, 0.065, 0.27, palette.ikeaBlue],
    [0.21, 0.06, 0.32, palette.ikeaYellow],
    [0.29, 0.07, 0.25, palette.wood],
  ];
  row3Books.forEach(([bx, bw, bh, bmat]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw, bh, 0.22), bmat);
    b.position.set(bx, 1.125 + bh / 2, 0.02);
    group.add(b);
  });
  const succS3 = createMiniSucculent(palette, palette.terracotta);
  succS3.position.set(0.52, 1.125, 0.03);
  group.add(frame, succS3);

  // Shelf 4 (top y = 1.625): yellow storage box, ceramic vase & horizontal book stack
  const storageBox = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.26), palette.ikeaYellow);
  storageBox.position.set(-0.38, 1.745, 0.02);
  const stackA = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.045, 0.21), palette.ikeaBlue);
  stackA.position.set(0.16, 1.648, 0.02);
  const stackB = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.04, 0.19), palette.white);
  stackB.position.set(0.15, 1.69, 0.02);
  const topVase = createMiniVase(palette, palette.sofaBlue);
  topVase.position.set(0.5, 1.625, 0.02);
  group.add(storageBox, stackA, stackB, topVase);

  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.52, 2.1, 0.42),
    colliderOffset: new THREE.Vector3(0, 1.05, 0),
  };
}

/** 4x4 KALLAX cube shelf unit with DRÖNA inserts, books, vases, frames & succulents. */
export function createKallaxUnit(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const outerW = 1.6;
  const outerH = 1.6;
  const depth = 0.42;

  // Frame
  const top = new THREE.Mesh(new THREE.BoxGeometry(outerW, 0.07, depth), palette.wood);
  top.position.y = outerH - 0.035;
  const bottom = new THREE.Mesh(new THREE.BoxGeometry(outerW, 0.07, depth), palette.wood);
  bottom.position.y = 0.035;
  const left = new THREE.Mesh(new THREE.BoxGeometry(0.07, outerH, depth), palette.wood);
  left.position.set(-outerW / 2 + 0.035, outerH / 2, 0);
  const right = new THREE.Mesh(new THREE.BoxGeometry(0.07, outerH, depth), palette.wood);
  right.position.set(outerW / 2 - 0.035, outerH / 2, 0);
  group.add(top, bottom, left, right);

  // Inner grid dividers
  [-0.38, 0, 0.38].forEach((offset) => {
    const vDiv = new THREE.Mesh(new THREE.BoxGeometry(0.035, outerH - 0.08, depth - 0.02), palette.wood);
    vDiv.position.set(offset, outerH / 2, 0);
    const hDiv = new THREE.Mesh(new THREE.BoxGeometry(outerW - 0.08, 0.035, depth - 0.02), palette.wood);
    hDiv.position.set(0, outerH / 2 + offset, 0);
    group.add(vDiv, hDiv);
  });

  // Colored DRÖNA storage inserts with front pull-tab accents
  const inserts: Array<[number, number, THREE.MeshStandardMaterial]> = [
    [-0.57, 0.24, palette.ikeaBlue],
    [0.19, 0.61, palette.ikeaYellow],
    [0.57, 1.0, palette.terracotta],
    [-0.57, 1.0, palette.rugBeige],
  ];
  inserts.forEach(([ix, iy, imat]) => {
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.36), imat);
    box.position.set(ix, iy, 0);
    const pull = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.03, 0.015), palette.metalDark);
    pull.position.set(ix, iy + 0.04, 0.185);
    group.add(box, pull);
  });

  // Row 0 (bottom y = 0.07): folded magazines in slot x = 0.19
  const kMag1 = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.03, 0.22), palette.white);
  kMag1.position.set(0.19, 0.085, 0.01);
  const kMag2 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.028, 0.2), palette.ikeaYellow);
  kMag2.position.set(0.19, 0.114, 0.01);
  kMag2.rotation.y = 0.1;

  // Row 1 (y = 0.438): small vertical books at x = -0.57, ceramic vase at x = 0.57
  [
    [-0.64, 0.055, 0.22, palette.accentRed],
    [-0.58, 0.055, 0.26, palette.ikeaBlue],
    [-0.52, 0.055, 0.2, palette.white],
  ].forEach(([bx, bw, bh, bmat]) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(bw as number, bh as number, 0.22), bmat as THREE.MeshStandardMaterial);
    b.position.set(bx as number, 0.438 + (bh as number) / 2, 0.02);
    group.add(b);
  });
  const kVase = createMiniVase(palette, palette.white);
  kVase.position.set(0.57, 0.438, 0.02);

  // Row 2 (y = 0.818): potted succulent at x = -0.19
  const kSucc = createMiniSucculent(palette, palette.terracotta);
  kSucc.position.set(-0.19, 0.818, 0.02);

  // Row 3 (y = 1.198): framed picture at x = 0.19, decorative bowl at x = -0.57
  const kFrame = createMiniPictureFrame(palette, palette.darkWood, palette.ikeaYellow);
  kFrame.position.set(0.19, 1.198, 0.0);
  const kBowl = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.065, 0.055, 8), palette.terracotta);
  kBowl.position.set(-0.57, 1.226, 0.02);

  // Top surface (y = 1.6): small succulent + book stack & mug
  const topSucc = createMiniSucculent(palette, palette.white);
  topSucc.position.set(-0.54, 1.6, 0.0);
  const topBook = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.2), palette.ikeaBlue);
  topBook.position.set(0.42, 1.62, 0.0);
  const topMug = createMiniMug(palette, palette.ikeaYellow);
  topMug.position.set(0.44, 1.64, 0.0);

  group.add(kMag1, kMag2, kVase, kSucc, kFrame, kBowl, topSucc, topBook, topMug);

  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(outerW, outerH, depth),
    colliderOffset: new THREE.Vector3(0, outerH / 2, 0),
  };
}

/** Showroom kitchen vignette with stove + skillet (future Steak Emergency anchor). */
export function createKitchenDisplay(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const baseCab = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.9, 0.85), palette.white);
  baseCab.position.y = 0.45;
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(3.24, 0.06, 0.9), palette.wood);
  counterTop.position.y = 0.93;
  const stoveTop = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.03, 0.65), palette.metalDark);
  stoveTop.position.set(0.5, 0.97, 0);
  const pan = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.06, 8), palette.metalDark);
  pan.position.set(0.45, 1.01, 0.05);
  const panHandle = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.04), palette.metalGrey);
  panHandle.position.set(0.7, 1.02, 0.05);

  const upperCab = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.75, 0.45), palette.ikeaBlue);
  upperCab.position.set(0, 2.0, -0.2);

  group.add(baseCab, counterTop, stoveTop, pan, panHandle, upperCab);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(3.24, 2.35, 0.92),
    colliderOffset: new THREE.Vector3(0, 1.15, 0),
  };
}

/** IKEA Restaurant table with 4 chairs and Swedish meatball trays! */
export function createRestaurantTable(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.07, 1.0), palette.wood);
  top.position.y = 0.76;
  const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.74, 0.14), palette.metalDark);
  leg.position.y = 0.37;
  group.add(top, leg);

  // Chairs
  [
    [-0.45, -0.68],
    [0.45, -0.68],
    [-0.45, 0.68],
    [0.45, 0.68],
  ].forEach(([x, z]) => {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), palette.ikeaBlue);
    seat.position.set(x, 0.45, z);
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.42, 0.06), palette.ikeaBlue);
    back.position.set(x, 0.68, z + (z > 0 ? 0.18 : -0.18));
    group.add(seat, back);
  });

  // Food tray with Swedish meatballs
  const tray = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.02, 0.32), palette.ikeaYellow);
  tray.position.set(-0.25, 0.81, 0);
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.02, 8), palette.white);
  plate.position.set(-0.25, 0.83, 0);
  const ball1 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.032, 0), palette.meatballBrown);
  ball1.position.set(-0.28, 0.86, -0.02);
  const ball2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.032, 0), palette.meatballBrown);
  ball2.position.set(-0.22, 0.86, 0.02);
  group.add(tray, plate, ball1, ball2);

  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.65, 1.0, 1.65),
    colliderOffset: new THREE.Vector3(0, 0.5, 0),
  };
}

/** Restaurant serving counter. */
export function createRestaurantCounter(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.96, 1.05), palette.ikeaBlue);
  base.position.y = 0.48;
  const top = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.08, 1.12), palette.wood);
  top.position.y = 1.0;
  const sneezeGuard = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.45, 0.04), palette.glass);
  sneezeGuard.position.set(0, 1.26, 0.35);
  group.add(base, top, sneezeGuard);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(5.7, 1.5, 1.15),
    colliderOffset: new THREE.Vector3(0, 0.75, 0),
  };
}

/** Helper to create a crisp IKEA checkout lane number sign texture. */
function createCheckoutLaneSignMaterial(
  palette: MaterialPalette,
  laneNumber: number,
): THREE.MeshBasicMaterial | THREE.MeshStandardMaterial {
  if (typeof document === 'undefined') {
    return laneNumber % 2 === 0 ? palette.ikeaYellow : palette.ikeaBlue;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0058A3';
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = '#FFDA1A';
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, 244, 180);
    ctx.fillStyle = '#FFDA1A';
    ctx.font = 'bold 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CHECKOUT', 128, 36);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '900 84px sans-serif';
    ctx.fillText(String(laneNumber).padStart(2, '0'), 128, 106);
    ctx.fillStyle = '#22C55E';
    ctx.fillRect(28, 152, 200, 24);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 16px sans-serif';
    ctx.fillText('OPEN', 128, 165);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex });
}

/** Authentic IKEA checkout lane with conveyor belt, POS terminal, scanner, FRAKTA bag rack & impulse shelf. */
export function createCheckoutLane(palette: MaterialPalette, laneNumber: number): PropBuildResult {
  const group = new THREE.Group();
  group.name = `CheckoutLane_${laneNumber}`;

  // Main IKEA blue counter cabinet + dark kickplate + yellow top edge trim
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.84, 2.76), palette.ikeaBlue);
  body.position.y = 0.46;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.08, 2.72), palette.metalDark);
  plinth.position.y = 0.04;
  const trimTop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, 2.8), palette.ikeaYellow);
  trimTop.position.y = 0.88;
  group.add(body, plinth, trimTop);

  // Conveyor belt with dark belt surface, metal side rails & yellow divider bar
  const belt = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 2.15), palette.metalDark);
  belt.position.set(-0.08, 0.915, 0.22);
  const railL = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 2.18), palette.metalGrey);
  railL.position.set(-0.38, 0.92, 0.22);
  const railR = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.05, 2.18), palette.metalGrey);
  railR.position.set(0.22, 0.92, 0.22);
  const dividerBar = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.045, 0.055), palette.ikeaYellow);
  dividerBar.position.set(-0.08, 0.955, 0.55);
  group.add(belt, railL, railR, dividerBar);

  // Cashier POS terminal: cash drawer, monitor on stand, handheld barcode scanner & card reader pedestal
  const registerBase = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.36), palette.metalGrey);
  registerBase.position.set(0.24, 0.97, -0.58);
  const monStem = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.05), palette.metalDark);
  monStem.position.set(0.24, 1.13, -0.62);
  const posMonitor = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.26, 0.34), palette.metalDark);
  posMonitor.position.set(0.24, 1.28, -0.62);
  posMonitor.rotation.z = -0.18;
  const posScreen = new THREE.Mesh(
    new THREE.BoxGeometry(0.015, 0.2, 0.28),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.3,
    }),
  );
  posScreen.position.set(0.275, 1.28, -0.62);
  posScreen.rotation.z = -0.18;

  // Handheld barcode scanner in cradle
  const scannerHandle = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.11, 0.04), palette.metalDark);
  scannerHandle.position.set(0.32, 1.07, -0.34);
  scannerHandle.rotation.x = 0.25;
  const scannerHead = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.09), palette.accentRed);
  scannerHead.position.set(0.32, 1.13, -0.31);

  // Customer-side card reader pedestal
  const cardPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.22, 6), palette.metalDark);
  cardPole.position.set(-0.34, 1.01, -0.68);
  const cardPad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.16), palette.metalDark);
  cardPad.position.set(-0.34, 1.14, -0.68);
  cardPad.rotation.z = 0.32;
  const cardScreen = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.012, 0.06), palette.lightPanel);
  cardScreen.position.set(-0.35, 1.16, -0.66);
  cardScreen.rotation.z = 0.32;
  group.add(registerBase, monStem, posMonitor, posScreen, scannerHandle, scannerHead, cardPole, cardPad, cardScreen);

  // Overhead IKEA lane number sign pole
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 1.56, 8), palette.metalGrey);
  pole.position.set(-0.35, 1.66, -0.92);
  const signMat = createCheckoutLaneSignMaterial(palette, laneNumber);
  const numBox = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.42, 0.1), signMat);
  numBox.position.set(-0.35, 2.48, -0.92);
  group.add(pole, numBox);

  // Blue IKEA FRAKTA shopping bag rack & hanging bags at bagging end (z = -1.25)
  const bagBar = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.03, 0.03), palette.metalGrey);
  bagBar.position.set(-0.08, 0.72, -1.4);
  group.add(bagBar);
  [-0.22, -0.08, 0.06].forEach((bx) => {
    const fraktaBag = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.32, 0.04), palette.ikeaBlue);
    fraktaBag.position.set(bx, 0.54, -1.4);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.05, 0.045), palette.ikeaYellow);
    strap.position.set(bx, 0.7, -1.4);
    group.add(fraktaBag, strap);
  });

  // Impulse-buy snack & battery mini shelf on the customer side (-X face)
  const shelfFrame = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.58, 1.12), palette.metalGrey);
  shelfFrame.position.set(-0.46, 0.56, 0.52);
  group.add(shelfFrame);
  const snackColors = [palette.ikeaYellow, palette.accentRed, palette.ikeaBlue, palette.terracotta];
  [0.44, 0.68].forEach((sy, rowIdx) => {
    for (let s = 0; s < 4; s++) {
      const pack = new THREE.Mesh(
        new THREE.BoxGeometry(0.05, 0.14, 0.2),
        snackColors[(s + rowIdx) % snackColors.length],
      );
      pack.position.set(-0.485, sy, 0.14 + s * 0.25);
      group.add(pack);
    }
  });

  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.0, 1.3, 2.85),
    colliderOffset: new THREE.Vector3(0, 0.65, 0),
  };
}


function createSelfCheckoutSignMaterial(
  palette: MaterialPalette,
  laneNumber: number,
): THREE.MeshBasicMaterial | THREE.MeshStandardMaterial {
  if (typeof document === 'undefined') return palette.ikeaBlue;
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0058A3';
    ctx.fillRect(0, 0, 384, 192);
    ctx.strokeStyle = '#FFDA1A';
    ctx.lineWidth = 10;
    ctx.strokeRect(6, 6, 372, 180);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#FFDA1A';
    ctx.font = '900 44px sans-serif';
    ctx.fillText('SELF CHECKOUT', 192, 48);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 40px sans-serif';
    ctx.fillText('קופה עצמית', 192, 102);
    ctx.fillStyle = '#22C55E';
    ctx.fillRect(52, 140, 280, 34);
    ctx.fillStyle = '#0F172A';
    ctx.font = 'bold 24px sans-serif';
    ctx.fillText(`OPEN · ${laneNumber}`, 192, 158);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshBasicMaterial({ map: tex });
}

/**
 * Self-service checkout lane: scanner arch + customer touchscreen +
 * bagging shelf, no cashier position. Same footprint/collider as a
 * staffed lane so queue slots and navigation are unchanged.
 * Signage text is hardcoded canvas copy (like other in-world signs);
 * no i18n keys are added.
 */
export function createSelfCheckoutLane(
  palette: MaterialPalette,
  laneNumber: number,
): PropBuildResult {
  const group = new THREE.Group();
  group.name = `SelfCheckoutLane_${laneNumber}`;
  group.userData.isSelfCheckout = true;

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.84, 2.76), palette.ikeaBlue);
  body.position.y = 0.46;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.08, 2.72), palette.metalDark);
  plinth.position.y = 0.04;
  const trimTop = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.04, 2.8), palette.ikeaYellow);
  trimTop.position.y = 0.88;
  group.add(body, plinth, trimTop);

  // Bagging shelf with FRAKTA bags
  const shelf = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.04, 1.1), palette.metalGrey);
  shelf.position.set(0, 0.92, 0.75);
  group.add(shelf);
  [-0.18, 0.14].forEach((bx) => {
    const bag = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.34, 0.3), palette.ikeaBlue);
    bag.position.set(bx, 1.11, 0.8);
    const strap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, 0.05), palette.ikeaYellow);
    strap.position.set(bx, 1.3, 0.8);
    group.add(bag, strap);
  });

  // Scanner arch with glowing red scan light + glass plate
  const archL = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.62, 0.06), palette.metalDark);
  archL.position.set(-0.34, 1.21, -0.35);
  const archR = archL.clone();
  archR.position.x = 0.34;
  const archTop = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.07, 0.12), palette.metalDark);
  archTop.position.set(0, 1.54, -0.35);
  const scanLight = new THREE.Mesh(
    new THREE.BoxGeometry(0.6, 0.025, 0.05),
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 1.6,
      roughness: 0.3,
    }),
  );
  scanLight.position.set(0, 1.5, -0.35);
  const scanPlate = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.02, 0.42),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      emissive: 0x0369a1,
      emissiveIntensity: 0.35,
      roughness: 0.2,
    }),
  );
  scanPlate.position.set(0, 0.915, -0.35);
  group.add(archL, archR, archTop, scanLight, scanPlate);

  // Customer touchscreen on a pole, tilted toward the shopper (-X side)
  const screenPole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.025, 0.03, 0.55, 6),
    palette.metalDark,
  );
  screenPole.position.set(-0.3, 1.16, -0.85);
  const screenBody = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.42, 0.56), palette.metalDark);
  screenBody.position.set(-0.32, 1.52, -0.85);
  screenBody.rotation.z = 0.28;
  const screenFace = new THREE.Mesh(
    new THREE.BoxGeometry(0.015, 0.36, 0.5),
    new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.7,
      roughness: 0.25,
    }),
  );
  screenFace.position.set(-0.355, 1.53, -0.85);
  screenFace.rotation.z = 0.28;
  group.add(screenPole, screenBody, screenFace);

  // Card reader + receipt printer
  const cardPole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 0.22, 6), palette.metalDark);
  cardPole.position.set(-0.34, 1.01, -0.62);
  const cardPad = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.04, 0.16), palette.metalDark);
  cardPad.position.set(-0.34, 1.14, -0.62);
  cardPad.rotation.z = 0.32;
  const printer = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.16, 0.24), palette.metalGrey);
  printer.position.set(0.22, 0.98, -0.95);
  const receipt = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.16, 0.01), palette.lightPanel);
  receipt.position.set(0.22, 1.12, -0.95);
  receipt.rotation.x = -0.3;
  group.add(cardPole, cardPad, printer, receipt);

  // Overhead self-checkout sign + green open light
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.036, 1.56, 8), palette.metalGrey);
  pole.position.set(-0.35, 1.66, -1.05);
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.52, 1.05),
    createSelfCheckoutSignMaterial(palette, laneNumber),
  );
  sign.name = `SelfCheckoutSign_${laneNumber}`;
  sign.position.set(-0.35, 2.56, -1.05);
  const openLight = new THREE.Mesh(
    new THREE.SphereGeometry(0.07, 10, 8),
    new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 1.4,
      roughness: 0.3,
    }),
  );
  openLight.position.set(-0.35, 2.92, -1.05);
  group.add(pole, sign, openLight);

  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.0, 1.3, 2.85),
    colliderOffset: new THREE.Vector3(0, 0.65, 0),
  };
}

/** Stylized Low-Poly IKEA shopping cart with blue FRAKTA bag. */
export function createShoppingCart(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const frame = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.1, 0.95), palette.metalGrey);
  frame.position.y = 0.18;
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.44, 0.82), palette.metalGrey);
  basket.position.set(0, 0.64, 0.04);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.06, 0.06), palette.ikeaYellow);
  handle.position.set(0, 0.95, -0.42);
  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.35, 0.55), palette.ikeaBlue);
  bag.position.set(0, 0.68, 0.06);
  group.add(frame, basket, handle, bag);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.68, 1.0, 1.0),
    colliderOffset: new THREE.Vector3(0, 0.5, 0),
  };
}

/** Tall 5.2m IKEA Warehouse rack (blue uprights + orange crossbeams, 3 tiers). */
export function createWarehouseRack(palette: MaterialPalette, length = 6.4): PropBuildResult {
  const group = new THREE.Group();
  const depth = 1.4;
  const height = 5.2;

  const postGeo = new THREE.BoxGeometry(0.14, height, 0.14);
  const halfL = length / 2 - 0.1;
  const halfD = depth / 2 - 0.1;
  [
    [-halfL, -halfD],
    [halfL, -halfD],
    [-halfL, halfD],
    [halfL, halfD],
    [0, -halfD],
    [0, halfD],
  ].forEach(([x, z]) => {
    const post = new THREE.Mesh(postGeo, palette.ikeaBlue);
    post.position.set(x, height / 2, z);
    group.add(post);
  });

  const beamGeo = new THREE.BoxGeometry(length, 0.14, 0.08);
  const deckGeo = new THREE.BoxGeometry(length - 0.15, 0.05, depth - 0.15);
  [1.4, 3.0, 4.6].forEach((y) => {
    const frontBeam = new THREE.Mesh(beamGeo, palette.rackOrange);
    frontBeam.position.set(0, y, halfD);
    const backBeam = new THREE.Mesh(beamGeo, palette.rackOrange);
    backBeam.position.set(0, y, -halfD);
    const deck = new THREE.Mesh(deckGeo, palette.metalGrey);
    deck.position.set(0, y + 0.06, 0);
    group.add(frontBeam, backBeam, deck);
  });

  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(length, height, depth),
    colliderOffset: new THREE.Vector3(0, height / 2, 0),
  };
}

/** Stylized Low-Poly Forklift (static warehouse prop in Phase 2). */
export function createForklift(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.3, 0.85, 2.0), palette.forkliftYellow);
  body.position.set(0, 0.62, -0.15);
  const counterweight = new THREE.Mesh(new THREE.BoxGeometry(1.32, 0.68, 0.5), palette.metalDark);
  counterweight.position.set(0, 0.64, -1.05);
  const cage = new THREE.Mesh(new THREE.BoxGeometry(1.15, 1.05, 1.1), palette.metalDark);
  cage.position.set(0, 1.55, -0.2);

  // Mast & Forks
  const mastL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.3, 0.14), palette.metalDark);
  mastL.position.set(-0.36, 1.25, 0.95);
  const mastR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 2.3, 0.14), palette.metalDark);
  mastR.position.set(0.36, 1.25, 0.95);
  const forkL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 1.1), palette.metalGrey);
  forkL.position.set(-0.32, 0.16, 1.52);
  const forkR = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.06, 1.1), palette.metalGrey);
  forkR.position.set(0.32, 0.16, 1.52);

  // Wheels
  const wheelGeo = new THREE.CylinderGeometry(0.28, 0.28, 0.2, 8);
  wheelGeo.rotateZ(Math.PI / 2);
  [
    [-0.68, 0.28, 0.65],
    [0.68, 0.28, 0.65],
    [-0.68, 0.28, -0.82],
    [0.68, 0.28, -0.82],
  ].forEach(([x, y, z]) => {
    const wheel = new THREE.Mesh(wheelGeo, palette.metalDark);
    wheel.position.set(x, y, z);
    group.add(wheel);
  });

  group.add(body, counterweight, cage, mastL, mastR, forkL, forkR);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.5, 2.2, 2.7),
    colliderOffset: new THREE.Vector3(0, 1.1, 0.2),
  };
}

/** Warehouse flatbed cart. */
export function createFlatbedCart(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const deck = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 1.8), palette.ikeaBlue);
  deck.position.y = 0.28;
  const handle = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.95, 0.08), palette.metalGrey);
  handle.position.set(0, 0.72, -0.85);
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.55, 1.2), palette.boxLabel);
  box.position.set(0, 0.6, 0.1);
  group.add(deck, handle, box);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.15, 1.15, 1.85),
    colliderOffset: new THREE.Vector3(0, 0.58, 0),
  };
}

/**
 * Parked sedan for the parking lot: rounded profile-extruded body with wheel
 * arches, opaque dark tinted windows (no empty cabin on show), alloy wheels,
 * mirrors, door seams/handles, plates and proper light clusters.
 */
export function createParkedCar(
  palette: MaterialPalette,
  colorMat: THREE.MeshStandardMaterial,
): PropBuildResult {
  const group = new THREE.Group();
  group.name = 'parked-car';

  const blackTrimMat = new THREE.MeshStandardMaterial({
    color: 0x0b0f17,
    roughness: 0.6,
    metalness: 0.25,
  });
  const chromeMat = new THREE.MeshStandardMaterial({
    color: 0xdbe4ee,
    roughness: 0.22,
    metalness: 0.88,
  });
  const tintedGlassMat = createTintedWindowMaterial();

  const add = (mesh: THREE.Mesh, name: string, x: number, y: number, z: number) => {
    mesh.name = name;
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };

  const body = new THREE.Mesh(
    extrudeCarProfile(createLowerBodyShape({ beltY: 0.88, deckY: 0.9 }), 1.9, 0.08, 12, 'body-parked'),
    colorMat,
  );
  add(body, 'car-body', 0, 0, 0);

  const greenhouse = new THREE.Mesh(
    extrudeCarProfile(createGreenhouseShape(false), 1.56, 0.08, 12, 'cabin-sedan'),
    tintedGlassMat,
  );
  greenhouse.name = 'car-window-greenhouse';
  greenhouse.userData.tintedWindow = true;
  group.add(greenhouse);

  const roof = new THREE.Mesh(createRoundedBoxGeometry(1.48, 0.08, 1.12, 0.04), colorMat);
  add(roof, 'car-roof', 0, 1.5, -0.26);

  for (const side of [1, -1] as const) {
    const pillar = new THREE.Mesh(createRoundedBoxGeometry(0.03, 0.56, 0.09, 0.012), blackTrimMat);
    add(pillar, 'car-b-pillar', side * 0.785, 1.17, -0.22);
    for (const wz of [1.28, -1.28]) {
      const trim = createWheelArchTrim(blackTrimMat);
      trim.position.set(side * 0.93, 0.33, wz);
      group.add(trim);
      const well = createWheelWell(side);
      well.position.set(side * 0.78, 0.33, wz);
      group.add(well);
    }
    const mirror = new THREE.Mesh(createRoundedBoxGeometry(0.09, 0.15, 0.24, 0.035), colorMat);
    add(mirror, 'car-mirror', side * 0.97, 1.03, 0.66);
    const mirrorGlass = new THREE.Mesh(
      createRoundedBoxGeometry(0.02, 0.12, 0.2, 0.008),
      tintedGlassMat,
    );
    mirrorGlass.userData.tintedWindow = true;
    add(mirrorGlass, 'car-mirror-glass', side * 0.97, 1.03, 0.535);
    for (const seamZ of [0.54, -0.4]) {
      const seam = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.54, 0.02), blackTrimMat);
      add(seam, 'car-door-seam', side * 0.945, 0.59, seamZ);
    }
    for (const handleZ of [0.4, -0.54]) {
      const handle = new THREE.Mesh(createRoundedBoxGeometry(0.03, 0.04, 0.17, 0.015), chromeMat);
      add(handle, 'car-door-handle', side * 0.95, 0.79, handleZ);
    }
    const skirt = new THREE.Mesh(createRoundedBoxGeometry(0.07, 0.15, 1.68, 0.03), blackTrimMat);
    add(skirt, 'car-side-skirt', side * 0.92, 0.27, 0);
  }

  // Grille, lights, bumpers, plates, exhaust.
  const grille = new THREE.Mesh(createRoundedBoxGeometry(1.02, 0.26, 0.09, 0.05), blackTrimMat);
  add(grille, 'car-grille', 0, 0.57, 2.05);
  grille.rotation.x = 0.1;
  for (let i = 0; i < 2; i += 1) {
    const slat = new THREE.Mesh(createRoundedBoxGeometry(0.94, 0.035, 0.03, 0.012), chromeMat);
    add(slat, 'car-grille-slat', 0, 0.51 + i * 0.12, 2.1);
  }

  const headLensMat = new THREE.MeshStandardMaterial({
    color: 0xe8eef5,
    emissive: 0xfff2c4,
    emissiveIntensity: 0.12,
    roughness: 0.2,
    metalness: 0.3,
  });
  const tailLensMat = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    emissive: 0xdc2626,
    emissiveIntensity: 0.18,
    roughness: 0.25,
  });
  for (const side of [1, -1] as const) {
    const housing = new THREE.Mesh(createRoundedBoxGeometry(0.42, 0.13, 0.12, 0.045), blackTrimMat);
    add(housing, 'car-headlight-housing', side * 0.66, 0.71, 2.0);
    housing.rotation.y = side * -0.22;
    const lens = new THREE.Mesh(createRoundedBoxGeometry(0.36, 0.085, 0.06, 0.03), headLensMat);
    add(lens, 'car-headlight', side * 0.67, 0.71, 2.05);
    lens.rotation.y = side * -0.22;
    const tailHousing = new THREE.Mesh(
      createRoundedBoxGeometry(0.44, 0.15, 0.1, 0.045),
      blackTrimMat,
    );
    add(tailHousing, 'car-taillight-housing', side * 0.63, 0.75, -2.03);
    tailHousing.rotation.y = side * 0.18;
    const tail = new THREE.Mesh(createRoundedBoxGeometry(0.38, 0.1, 0.06, 0.03), tailLensMat);
    add(tail, 'car-taillight', side * 0.64, 0.75, -2.07);
    tail.rotation.y = side * 0.18;
  }

  const frontBumper = new THREE.Mesh(createRoundedBoxGeometry(1.84, 0.28, 0.24, 0.09), blackTrimMat);
  add(frontBumper, 'car-front-bumper', 0, 0.33, 1.99);
  const rearBumper = new THREE.Mesh(createRoundedBoxGeometry(1.84, 0.3, 0.24, 0.09), blackTrimMat);
  add(rearBumper, 'car-rear-bumper', 0, 0.35, -1.99);

  const plateMat = palette.white;
  const frontPlate = new THREE.Mesh(createRoundedBoxGeometry(0.46, 0.13, 0.03, 0.015), plateMat);
  add(frontPlate, 'car-license-plate-front', 0, 0.36, 2.12);
  const rearPlate = new THREE.Mesh(createRoundedBoxGeometry(0.46, 0.13, 0.03, 0.015), plateMat);
  add(rearPlate, 'car-license-plate-rear', 0, 0.58, -2.1);

  const exhaustGeo = new THREE.CylinderGeometry(0.052, 0.058, 0.14, 14);
  exhaustGeo.rotateX(Math.PI / 2);
  const exhaust = new THREE.Mesh(exhaustGeo, chromeMat);
  add(exhaust, 'car-exhaust', 0.58, 0.25, -2.1);

  const deckLip = new THREE.Mesh(createRoundedBoxGeometry(1.46, 0.05, 0.18, 0.022), colorMat);
  add(deckLip, 'car-rear-spoiler', 0, 0.94, -2.0);
  deckLip.rotation.x = 0.08;

  for (const side of [1, -1] as const) {
    for (const wz of [1.28, -1.28]) {
      const wheel = createCarWheel('alloy', side);
      wheel.position.set(side * 0.92, 0.33, wz);
      group.add(wheel);
    }
  }

  setShadows(group);
  // Tinted glass should not cast a solid cabin shadow blob.
  greenhouse.castShadow = false;
  return {
    group,
    colliderSize: new THREE.Vector3(1.96, 1.5, 4.2),
    colliderOffset: new THREE.Vector3(0, 0.75, 0),
  };
}

/** Parking lot streetlight. */
export function createStreetLamp(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.11, 5.2, 6), palette.metalDark);
  pole.position.y = 2.6;
  const arm = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.1, 0.12), palette.metalDark);
  arm.position.set(0.45, 5.15, 0);
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    emissive: 0xf8fafc,
    emissiveIntensity: 0.25,
    roughness: 0.3,
  });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.08, 0.24), lampMat);
  lamp.userData.isOutdoorLampHead = true;
  lamp.position.set(0.85, 5.06, 0);
  group.add(pole, arm, lamp);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.3, 5.2, 0.3),
    colliderOffset: new THREE.Vector3(0, 2.6, 0),
  };
}

/** Low-poly stylized tree for parking perimeter. */
export function createLowPolyTree(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.28, 1.6, 6), palette.darkWood);
  trunk.position.y = 0.8;
  const crown1 = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.1, 6), palette.foliage);
  crown1.position.y = 2.4;
  const crown2 = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.6, 6), palette.grass);
  crown2.position.y = 3.4;
  group.add(trunk, crown1, crown2);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.7, 3.5, 0.7),
    colliderOffset: new THREE.Vector3(0, 1.75, 0),
  };
}

/** Stylized Low-Poly PAX double-door wardrobe. */
export function createWardrobe(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.45, 2.15, 0.62), palette.white);
  body.position.y = 1.075;
  const plinth = new THREE.Mesh(new THREE.BoxGeometry(1.43, 0.08, 0.58), palette.wood);
  plinth.position.y = 0.04;
  const doorL = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.98, 0.03), palette.wood);
  doorL.position.set(-0.36, 1.08, 0.315);
  const doorR = new THREE.Mesh(new THREE.BoxGeometry(0.68, 1.98, 0.03), palette.wood);
  doorR.position.set(0.36, 1.08, 0.315);
  [-0.08, 0.08].forEach((hx) => {
    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.26, 0.04), palette.metalDark);
    handle.position.set(hx, 1.12, 0.34);
    group.add(handle);
  });
  group.add(body, plinth, doorL, doorR);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.5, 2.15, 0.68),
    colliderOffset: new THREE.Vector3(0, 1.075, 0),
  };
}

/** Stylized Low-Poly MALM bedside nightstand with mini accent lamp, alarm clock & book. */
export function createNightstand(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.56, 0.48), palette.wood);
  body.position.y = 0.28;
  [0.16, 0.4].forEach((dy) => {
    const drawer = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.18, 0.03), palette.white);
    drawer.position.set(0, dy, 0.245);
    group.add(drawer);
  });
  // Bedside lamp slightly left to make room for alarm clock & book
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, 0.12, 8), palette.metalGrey);
  lampBase.position.set(-0.11, 0.62, -0.06);
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.14, 0.18, 8), palette.lightPanel);
  shade.position.set(-0.11, 0.76, -0.06);

  // Compact digital/retro alarm clock
  const clockBody = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.06), palette.metalDark);
  clockBody.position.set(0.14, 0.605, -0.06);
  const clockFace = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.055, 0.01), palette.lightPanel);
  clockFace.position.set(0.14, 0.61, -0.028);
  const clockBtn = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.018, 0.025), palette.ikeaYellow);
  clockBtn.position.set(0.14, 0.658, -0.06);

  // Bedside paperback + mug
  const book = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.028, 0.12), palette.ikeaBlue);
  book.position.set(0.1, 0.574, 0.12);
  book.rotation.y = 0.16;
  const mug = createMiniMug(palette, palette.white);
  mug.position.set(-0.12, 0.56, 0.13);

  group.add(body, lampBase, shade, clockBody, clockFace, clockBtn, book, mug);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.6, 0.9, 0.52),
    colliderOffset: new THREE.Vector3(0, 0.45, 0),
  };
}

/** Stylized Low-Poly IKEA Home Office desk with monitor, desk lamp, notebooks, mug & succulent. */
export function createOfficeDesk(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.08, 0.78), palette.wood);
  top.position.y = 0.74;
  [
    [-0.7, -0.32],
    [0.7, -0.32],
    [-0.7, 0.32],
    [0.7, 0.32],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.72, 0.06), palette.metalDark);
    leg.position.set(lx, 0.36, lz);
    group.add(leg);
  });
  const monStand = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.08), palette.metalDark);
  monStand.position.set(0, 0.85, -0.18);
  const monitor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.38, 0.05), palette.darkNavy);
  monitor.position.set(0, 1.06, -0.18);
  const keyboard = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.02, 0.14), palette.metalGrey);
  keyboard.position.set(0, 0.79, 0.1);
  const mouse = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.024, 0.1), palette.metalDark);
  mouse.position.set(0.28, 0.792, 0.11);

  // Articulated desk lamp on left
  const dLampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.025, 8), palette.metalDark);
  dLampBase.position.set(-0.56, 0.792, -0.18);
  const dLampArm = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.34, 0.028), palette.metalGrey);
  dLampArm.position.set(-0.54, 0.95, -0.18);
  dLampArm.rotation.z = -0.2;
  const dLampHead = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.12, 8), palette.ikeaYellow);
  dLampHead.position.set(-0.46, 1.08, -0.16);
  dLampHead.rotation.z = 0.5;

  // Notebooks, pen cup, mug & succulent
  const note1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.024, 0.18), palette.ikeaBlue);
  note1.position.set(-0.48, 0.792, 0.15);
  note1.rotation.y = -0.12;
  const note2 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.02, 0.16), palette.white);
  note2.position.set(-0.47, 0.814, 0.14);
  note2.rotation.y = 0.08;
  const penCup = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.095, 7), palette.metalGrey);
  penCup.position.set(-0.28, 0.828, -0.18);
  const mug = createMiniMug(palette, palette.ikeaYellow);
  mug.position.set(0.52, 0.78, 0.12);
  const deskSucc = createMiniSucculent(palette, palette.white);
  deskSucc.position.set(0.56, 0.78, -0.18);

  // Tucked office chair
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.44), palette.ikeaBlue);
  seat.position.set(0, 0.46, 0.52);
  const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.48, 0.07), palette.ikeaBlue);
  chairBack.position.set(0, 0.72, 0.72);
  const chairStem = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.18, 0.42, 6), palette.metalDark);
  chairStem.position.set(0, 0.21, 0.52);
  group.add(
    top,
    monStand,
    monitor,
    keyboard,
    mouse,
    dLampBase,
    dLampArm,
    dLampHead,
    note1,
    note2,
    penCup,
    mug,
    deskSucc,
    seat,
    chairBack,
    chairStem,
  );
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.6, 1.3, 1.25),
    colliderOffset: new THREE.Vector3(0, 0.65, 0.18),
  };
}

/** Minimalist Scandinavian standing floor lamp. */
export function createFloorLamp(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.05, 10), palette.metalDark);
  base.position.y = 0.025;
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.48, 8), palette.metalGrey);
  stem.position.y = 0.76;
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.24, 0.34, 10), palette.lightPanel);
  shade.position.y = 1.62;
  group.add(base, stem, shade);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.42, 1.8, 0.42),
    colliderOffset: new THREE.Vector3(0, 0.9, 0),
  };
}

/** Stylized FEJKA indoor potted plant display. */
export function createPottedPlant(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.16, 0.36, 8), palette.terracotta);
  pot.position.y = 0.18;
  const leaf1 = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.58, 6), palette.foliage);
  leaf1.position.set(0, 0.62, 0);
  const leaf2 = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.44, 6), palette.grass);
  leaf2.position.set(0.08, 0.78, -0.05);
  leaf2.rotation.z = -0.2;
  const leaf3 = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.4, 6), palette.grass);
  leaf3.position.set(-0.08, 0.72, 0.06);
  leaf3.rotation.z = 0.22;
  group.add(pot, leaf1, leaf2, leaf3);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.48, 1.0, 0.48),
    colliderOffset: new THREE.Vector3(0, 0.5, 0),
  };
}

/** Stylized Low-Poly Showroom dining set (table + 4 chairs). */
export function createDiningSet(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.08, 1.05), palette.wood);
  top.position.y = 0.76;
  [
    [-0.75, -0.42],
    [0.75, -0.42],
    [-0.75, 0.42],
    [0.75, 0.42],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.74, 0.07), palette.darkWood);
    leg.position.set(lx, 0.37, lz);
    group.add(leg);
  });
  [
    [0, -0.72, 0],
    [0, 0.72, Math.PI],
    [-1.08, 0, Math.PI / 2],
    [1.08, 0, -Math.PI / 2],
  ].forEach(([cx, cz, rot]) => {
    const chair = new THREE.Group();
    chair.position.set(cx, 0, cz);
    chair.rotation.y = rot;
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.06, 0.42), palette.ikeaBlue);
    seat.position.y = 0.45;
    const back = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.44, 0.06), palette.ikeaBlue);
    back.position.set(0, 0.69, -0.18);
    const stem = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.42, 0.08), palette.darkWood);
    stem.position.y = 0.21;
    chair.add(seat, back, stem);
    group.add(chair);
  });
  group.add(top);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(2.35, 1.0, 1.75),
    colliderOffset: new THREE.Vector3(0, 0.5, 0),
  };
}

/** Stylized Low-Poly HEMNES 3-drawer chest / dresser with table lamp, picture frame, bowl & vase. */
export function createHemnesDresser(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.96, 0.52), palette.white);
  body.position.y = 0.52;
  const topCap = new THREE.Mesh(new THREE.BoxGeometry(1.26, 0.06, 0.56), palette.wood);
  topCap.position.y = 1.03;
  [0.24, 0.52, 0.8].forEach((dy) => {
    const drawer = new THREE.Mesh(new THREE.BoxGeometry(1.06, 0.22, 0.04), palette.rugBeige);
    drawer.position.set(0, dy, 0.27);
    [-0.22, 0.22].forEach((kx) => {
      const knob = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, 0.05), palette.metalDark);
      knob.position.set(kx, dy, 0.3);
      group.add(knob);
    });
    group.add(drawer);
  });

  // Tabletop decor (top surface y = 1.06)
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.075, 0.14, 8), palette.metalGrey);
  lampBase.position.set(-0.4, 1.13, -0.04);
  const lampShade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.16, 8), palette.lightPanel);
  lampShade.position.set(-0.4, 1.26, -0.04);
  const frame = createMiniPictureFrame(palette, palette.darkWood, palette.ikeaBlue);
  frame.position.set(-0.08, 1.06, -0.1);
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.065, 0.055, 8), palette.terracotta);
  bowl.position.set(0.18, 1.088, 0.06);
  const vase = createMiniVase(palette, palette.white);
  vase.position.set(0.44, 1.06, -0.06);

  group.add(body, topCap, lampBase, lampShade, frame, bowl, vase);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.28, 1.08, 0.6),
    colliderOffset: new THREE.Vector3(0, 0.54, 0),
  };
}

/** Stylized Low-Poly BESTA low media / TV bench with flat-screen display, soundbar, succulent & books. */
export function createBestaTvBench(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const cabinet = new THREE.Mesh(new THREE.BoxGeometry(1.85, 0.48, 0.46), palette.darkWood);
  cabinet.position.y = 0.28;
  [-0.58, 0, 0.58].forEach((dx) => {
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.4, 0.03), palette.white);
    door.position.set(dx, 0.28, 0.24);
    group.add(door);
  });
  const tvStand = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.1), palette.metalDark);
  tvStand.position.set(0, 0.59, -0.02);
  const tvScreen = new THREE.Mesh(new THREE.BoxGeometry(1.12, 0.64, 0.05), palette.darkNavy);
  tvScreen.position.set(0, 0.96, -0.02);

  // Media props & small decor on cabinet top (y = 0.52)
  const soundbar = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.055, 0.065), palette.metalDark);
  soundbar.position.set(0, 0.548, 0.14);
  const remote = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.015, 0.13), palette.metalGrey);
  remote.position.set(0.48, 0.528, 0.14);
  const succulent = createMiniSucculent(palette, palette.terracotta);
  succulent.position.set(-0.74, 0.52, 0.02);
  const bookA = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.03, 0.18), palette.ikeaYellow);
  bookA.position.set(0.72, 0.535, -0.02);
  const bookB = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.026, 0.16), palette.white);
  bookB.position.set(0.72, 0.563, -0.02);
  bookB.rotation.y = 0.12;
  const vase = createMiniVase(palette, palette.sofaBlue);
  vase.position.set(0.72, 0.576, -0.02);

  group.add(cabinet, tvStand, tvScreen, soundbar, remote, succulent, bookA, bookB, vase);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(1.9, 1.28, 0.52),
    colliderOffset: new THREE.Vector3(0, 0.64, 0),
  };
}

/** Iconic square LACK side table in birch wood finish. */
export function createLackSideTable(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.06, 0.58), palette.wood);
  top.position.y = 0.44;
  [
    [-0.24, -0.24],
    [0.24, -0.24],
    [-0.24, 0.24],
    [0.24, 0.24],
  ].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.42, 0.065), palette.wood);
    leg.position.set(lx, 0.21, lz);
    group.add(leg);
  });
  group.add(top);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.62, 0.5, 0.62),
    colliderOffset: new THREE.Vector3(0, 0.25, 0),
  };
}

/** Stylized ALEX multi-drawer home office unit. */
export function createAlexDrawerUnit(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.72, 0.58), palette.white);
  body.position.y = 0.36;
  for (let i = 0; i < 5; i++) {
    const drawer = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.11, 0.03), palette.rugBeige);
    drawer.position.set(0, 0.11 + i * 0.13, 0.3);
    group.add(drawer);
  }
  group.add(body);
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.46, 0.75, 0.62),
    colliderOffset: new THREE.Vector3(0, 0.375, 0),
  };
}

/** Warehouse rack aisle bay identifier placard (e.g., AISLE 01 · BILLY / PAX). */
export function createWarehouseAisleSign(palette: MaterialPalette, text: string): THREE.Group {
  const g = new THREE.Group();
  let mat: THREE.MeshBasicMaterial | THREE.MeshStandardMaterial = palette.ikeaBlue;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#003e7e';
      ctx.fillRect(0, 0, 512, 128);
      ctx.strokeStyle = '#ffda1a';
      ctx.lineWidth = 8;
      ctx.strokeRect(5, 5, 502, 118);
      ctx.fillStyle = '#ffda1a';
      ctx.font = 'bold 34px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, 256, 66);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    mat = new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide });
  }
  const board = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.75, 0.1), mat);
  g.add(board);
  return g;
}

/**
 * Automatic IKEA self-service Order Pickup Kiosk (non-playable decorative prop)
 * featuring IKEA blue & yellow housing, tilted glowing touchscreen UI, receipt slot & pedestal base.
 */
export function createOrderPickupKiosk(palette: MaterialPalette): PropBuildResult {
  const group = new THREE.Group();
  group.name = 'OrderPickupKiosk';
  group.userData.isOrderPickupKiosk = true;

  // Weighted pedestal base with yellow perimeter accent
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.08, 0.62), palette.metalDark);
  base.position.y = 0.04;
  const baseTrim = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.03, 0.56), palette.ikeaYellow);
  baseTrim.position.y = 0.095;

  // Tall IKEA blue kiosk body + yellow side stripe accents
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 1.56, 0.34), palette.ikeaBlue);
  body.position.y = 0.89;
  const stripeL = new THREE.Mesh(new THREE.BoxGeometry(0.035, 1.48, 0.28), palette.ikeaYellow);
  stripeL.position.set(-0.285, 0.89, 0);
  const stripeR = new THREE.Mesh(new THREE.BoxGeometry(0.035, 1.48, 0.28), palette.ikeaYellow);
  stripeR.position.set(0.285, 0.89, 0);

  // Header marquee cap
  const header = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.2, 0.38), palette.ikeaBlue);
  header.position.y = 1.75;
  const headerBar = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.05, 0.03), palette.ikeaYellow);
  headerBar.position.set(0, 1.75, 0.195);

  // Tilted touchscreen bezel + glowing canvas UI texture
  const screenBezel = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.68, 0.05), palette.metalDark);
  screenBezel.position.set(0, 1.24, 0.19);
  screenBezel.rotation.x = -0.18;

  let screenMat: THREE.MeshStandardMaterial;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 384;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0F172A';
      ctx.fillRect(0, 0, 256, 384);
      // IKEA header
      ctx.fillStyle = '#0058A3';
      ctx.fillRect(0, 0, 256, 68);
      ctx.fillStyle = '#FFDA1A';
      ctx.font = '900 28px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('IKEA PICKUP', 128, 34);
      // Order ready banner
      ctx.fillStyle = '#1E293B';
      ctx.fillRect(18, 86, 220, 82);
      ctx.fillStyle = '#22C55E';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('ORDER READY', 128, 112);
      ctx.fillStyle = '#F8FAFC';
      ctx.font = 'bold 30px monospace';
      ctx.fillText('#A-402', 128, 146);
      // Action buttons
      ctx.fillStyle = '#FFDA1A';
      ctx.fillRect(24, 192, 208, 54);
      ctx.fillStyle = '#0058A3';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('SCAN RECEIPT', 128, 220);
      ctx.fillStyle = '#0058A3';
      ctx.fillRect(24, 264, 208, 48);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('ENTER ORDER ID', 128, 289);
      // Footer hint
      ctx.fillStyle = '#94A3B8';
      ctx.font = '14px sans-serif';
      ctx.fillText('SELF-SERVE WAREHOUSE', 128, 352);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    screenMat = new THREE.MeshStandardMaterial({
      map: tex,
      emissive: 0x38bdf8,
      emissiveMap: tex,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
  } else {
    screenMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.45,
      roughness: 0.25,
    });
  }
  const screenMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.62), screenMat);
  screenMesh.name = 'KioskTouchscreen';
  screenMesh.position.set(0, 1.24, 0.218);
  screenMesh.rotation.x = -0.18;

  // Lower service panel: receipt printer slot + protruding white slip + scanner window
  const slotPlate = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.2, 0.04), palette.metalGrey);
  slotPlate.position.set(0, 0.72, 0.18);
  const receiptSlot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.022, 0.02), palette.metalDark);
  receiptSlot.position.set(-0.1, 0.75, 0.2);
  const receiptSlip = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.06, 0.008), palette.white);
  receiptSlip.position.set(-0.1, 0.715, 0.215);
  receiptSlip.rotation.x = 0.25;
  const scannerWindow = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.08, 0.02),
    new THREE.MeshStandardMaterial({
      color: 0x0f172a,
      emissive: 0xef4444,
      emissiveIntensity: 0.35,
      roughness: 0.2,
    }),
  );
  scannerWindow.position.set(0.11, 0.73, 0.2);

  group.add(
    base,
    baseTrim,
    body,
    stripeL,
    stripeR,
    header,
    headerBar,
    screenBezel,
    screenMesh,
    slotPlate,
    receiptSlot,
    receiptSlip,
    scannerWindow,
  );
  setShadows(group);
  return {
    group,
    colliderSize: new THREE.Vector3(0.72, 1.85, 0.68),
    colliderOffset: new THREE.Vector3(0, 0.925, 0),
  };
}
