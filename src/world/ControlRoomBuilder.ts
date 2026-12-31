import * as THREE from 'three';
import {
  createCinematicSecurityConsole,
  createExecutiveChair,
  createFireExtinguisher,
  createSecurityLocker,
  createServerRack,
  createStorageShelf,
  type PropBuildResult,
} from '../assets/environments/ControlRoomAssets';
import { createPalette, type MaterialPalette } from '../assets/materials/Palette';
import { CONTROL_ROOM_BOUNDS } from '../config/constants';
import type { AssetManager } from '../core/AssetManager';
import type { CollisionManager, SurfaceMeta } from './CollisionManager';
import { createCanvasSignMaterial } from './WorldGeometryHelpers';

export interface ControlRoomResult {
  group: THREE.Group;
  palette: MaterialPalette;
  sunLight: THREE.DirectionalLight;
}

function registerBoxCollider(
  collision: CollisionManager,
  id: string,
  center: THREE.Vector3,
  size: THREE.Vector3,
  blocksCamera = true,
  surfaceMeta?: SurfaceMeta,
): void {
  const half = size.clone().multiplyScalar(0.5);
  collision.addBox(
    id,
    center.clone().sub(half),
    center.clone().add(half),
    blocksCamera,
    surfaceMeta,
  );
}

function placeProp(
  parent: THREE.Group,
  collision: CollisionManager,
  id: string,
  prop: PropBuildResult,
  pos: THREE.Vector3,
  rotY = 0,
): void {
  prop.group.position.copy(pos);
  prop.group.rotation.y = rotY;
  parent.add(prop.group);

  if (prop.colliderSize && prop.colliderOffset) {
    const size = prop.colliderSize.clone();
    if (Math.abs(Math.sin(rotY)) > 0.707) {
      const tmp = size.x;
      size.x = size.z;
      size.z = tmp;
    }
    const worldCenter = pos.clone().add(prop.colliderOffset);
    registerBoxCollider(collision, id, worldCenter, size, true);
  }
}

/**
 * Builds the cinematic IKEA Security Control Room (14m x 12m x 4.6m) with
 * dark acoustic walls, dimmed ceiling fixtures, cool monitor-glow lighting,
 * 9-monitor live CCTV wall, dual executive operator stations, blinking server rack,
 * and connected South Staff Break & Locker Room.
 */
export function buildControlRoom(
  assets: AssetManager,
  collision: CollisionManager,
  sharedPalette?: MaterialPalette,
  wallFeedTextures: readonly THREE.Texture[] = [],
): ControlRoomResult {
  const palette = sharedPalette ?? createPalette(assets);
  const group = new THREE.Group();
  group.name = 'ControlRoom';

  const { width, depth, wallThickness } = CONTROL_ROOM_BOUNDS;
  const height = 4.6;
  const halfW = width / 2; // 7
  const halfD = depth / 2; // 6

  const darkFloorMat = new THREE.MeshStandardMaterial({
    color: 0x161c26,
    roughness: 0.78,
    metalness: 0.14,
  });
  const darkWallMat = new THREE.MeshStandardMaterial({
    color: 0x222b3a,
    roughness: 0.88,
    metalness: 0.08,
  });
  const dimFixtureMat = new THREE.MeshStandardMaterial({
    color: 0x9ec5e6,
    emissive: 0x4b8cc4,
    emissiveIntensity: 0.55,
    roughness: 0.4,
  });

  // Control Room Floor & Ceiling
  const floorMesh = new THREE.Mesh(new THREE.BoxGeometry(width, 0.2, depth), darkFloorMat);
  floorMesh.position.set(0, -0.1, 0);
  floorMesh.receiveShadow = true;
  group.add(floorMesh);
  registerBoxCollider(
    collision,
    'control-floor',
    new THREE.Vector3(0, -0.5, 0),
    new THREE.Vector3(width, 1.0, depth),
    true,
    { floor: 1, zoneId: 'Control Room' },
  );

  // Keep ceiling slightly inset from x=+7.00 so its east edge never z-fights with showroom-wall-west-upper
  const ceilingMesh = new THREE.Mesh(new THREE.BoxGeometry(width - 0.08, 0.2, depth), darkWallMat);
  ceilingMesh.position.set(-0.04, height + 0.1, 0);
  group.add(ceilingMesh);
  registerBoxCollider(
    collision,
    'control-ceiling',
    new THREE.Vector3(0, height + 0.5, 0),
    new THREE.Vector3(width, 1.0, depth),
    true,
  );

  // Dimmed recessed ceiling strips
  [-2.4, 2.2].forEach((z) => {
    [-3.2, 3.2].forEach((x) => {
      const fixture = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 0.36), dimFixtureMat);
      fixture.position.set(x, height - 0.03, z);
      group.add(fixture);
    });
  });

  const addWall = (
    id: string,
    x: number,
    z: number,
    w: number,
    d: number,
    stripeAxis: 'x' | 'z',
    wallH: number = height,
    baseY = 0,
    includeStripe = true,
    mat: THREE.Material = darkWallMat,
  ): void => {
    const centerY = baseY + wallH / 2;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(w, wallH, d), mat);
    wall.position.set(x, centerY, z);
    wall.receiveShadow = true;
    wall.castShadow = true;
    group.add(wall);

    if (includeStripe) {
      const bandW = stripeAxis === 'x' ? Math.max(0.1, w - (wallThickness + 0.06) * 2) : w + 0.024;
      const bandD = stripeAxis === 'x' ? d + 0.024 : Math.max(0.1, d - 0.06);
      const blueBand = new THREE.Mesh(new THREE.BoxGeometry(bandW, 0.88, bandD), palette.ikeaBlue);
      blueBand.position.set(x, 0.445, z);
      blueBand.receiveShadow = true;
      group.add(blueBand);

      const lineW = stripeAxis === 'x' ? Math.max(0.1, w - (wallThickness + 0.06) * 2) : w + 0.03;
      const lineD = stripeAxis === 'x' ? d + 0.03 : Math.max(0.1, d - 0.06);
      const yellowLine = new THREE.Mesh(
        new THREE.BoxGeometry(lineW, 0.08, lineD),
        palette.ikeaYellow,
      );
      yellowLine.position.set(x, 0.94, z);
      group.add(yellowLine);
    }

    registerBoxCollider(
      collision,
      id,
      new THREE.Vector3(x, centerY, z),
      new THREE.Vector3(w, wallH, d),
      true,
    );
  };

  addWall('wall-north', 0, -halfD - wallThickness / 2, width + wallThickness * 2, wallThickness, 'x');
  addWall('wall-west', -halfW - wallThickness / 2, 0, wallThickness, depth, 'z');

  // South wall split around 1.8m Staff Break Room doorway at x in [-3.9, -2.1]
  const southZ = halfD + wallThickness / 2;
  addWall('wall-south-west', -5.55, southZ, 3.2, wallThickness, 'x'); // x: [-7.15, -3.95]
  addWall('wall-south-east', 2.525, southZ, 9.25, wallThickness, 'x'); // x: [-2.1, +7.15]
  addWall('wall-south-lintel', -3.025, southZ, 1.85, wallThickness, 'x', height - 2.65, 2.65, false);

  // East wall split around 2.8m Showroom doorway at z in [2.2, 5.0]
  const eastX = halfW + wallThickness / 2;
  addWall('wall-east-north', eastX, -1.9, wallThickness, 8.2, 'z');
  addWall('wall-east-south', eastX, 5.5, wallThickness, 1.0, 'z');
  addWall('wall-east-lintel', eastX, 3.6, wallThickness, 2.8, 'z', height - 2.8, 2.8, false);

  const frameL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.79, 0.11), palette.metalDark);
  frameL.position.set(eastX, 1.395, 2.265);
  const frameR = new THREE.Mesh(new THREE.BoxGeometry(0.32, 2.79, 0.11), palette.metalDark);
  frameR.position.set(eastX, 1.395, 4.935);
  const frameTop = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.11, 2.55), palette.metalDark);
  frameTop.position.set(eastX, 2.735, 3.6);
  group.add(frameL, frameR, frameTop);

  const exitSign = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.36, 1.5), palette.exitSign);
  exitSign.position.set(halfW - 0.05, 3.15, 3.6);
  group.add(exitSign);

  // IKEA SECURITY CONTROL sign on North wall above 9-monitor CCTV wall
  const signMesh = new THREE.Mesh(new THREE.BoxGeometry(4.8, 0.72, 0.08), palette.controlSign);
  signMesh.position.set(0, 4.15, -halfD + 0.06);
  group.add(signMesh);

  // Dual-Operator Cinematic Security Console + 9-Monitor Live CCTV Wall
  placeProp(
    group,
    collision,
    'security-desk',
    createCinematicSecurityConsole(palette, wallFeedTextures),
    new THREE.Vector3(0, 0, -4.15),
    0,
  );

  // Two Executive Chairs (Station A for Kfir at x=-1.05, Station B for Rotating Guard at x=+1.35)
  placeProp(
    group,
    collision,
    'ctrl-chair-a',
    createExecutiveChair(palette),
    new THREE.Vector3(-1.05, 0, -2.55),
    Math.PI,
  );
  placeProp(
    group,
    collision,
    'ctrl-chair-b',
    createExecutiveChair(palette),
    new THREE.Vector3(1.35, 0, -2.55),
    Math.PI,
  );

  // Blinking Server Rack + Cable Floor Conduits
  placeProp(
    group,
    collision,
    'server-rack-1',
    createServerRack(palette),
    new THREE.Vector3(-6.2, 0, -4.8),
    Math.PI * 0.25,
  );
  const cableMat = new THREE.MeshStandardMaterial({ color: 0x0b0f17, roughness: 0.7 });
  const conduitMain = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.025, 1.4), cableMat);
  conduitMain.position.set(-2.6, 0.012, -4.6);
  const conduitRear = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.025, 0.16), cableMat);
  conduitRear.position.set(-4.3, 0.012, -4.8);
  group.add(conduitMain, conduitRear);

  // Security Lockers along West wall (clear of VIP Perfume pedestal at -5.2, -4.6)
  placeProp(
    group,
    collision,
    'locker-1',
    createSecurityLocker(palette),
    new THREE.Vector3(-halfW + 0.45, 0, -2.1),
    Math.PI / 2,
  );
  placeProp(
    group,
    collision,
    'locker-2',
    createSecurityLocker(palette),
    new THREE.Vector3(-halfW + 0.45, 0, -0.3),
    Math.PI / 2,
  );

  // Storage Shelves along East-North wall
  placeProp(
    group,
    collision,
    'shelf-1',
    createStorageShelf(palette),
    new THREE.Vector3(halfW - 0.5, 0, -2.2),
    -Math.PI / 2,
  );
  placeProp(
    group,
    collision,
    'shelf-2',
    createStorageShelf(palette),
    new THREE.Vector3(halfW - 0.5, 0, 0.4),
    -Math.PI / 2,
  );

  // Sample crate & Fire Extinguisher
  const crateMesh = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.65, 1.1), palette.boxLabel);
  crateMesh.position.set(4.5, 0.325, 4.6);
  crateMesh.castShadow = true;
  crateMesh.receiveShadow = true;
  group.add(crateMesh);
  registerBoxCollider(
    collision,
    'sample-crate',
    new THREE.Vector3(4.5, 0.325, 4.6),
    new THREE.Vector3(1.1, 0.65, 1.1),
    true,
  );

  const extinguisher = createFireExtinguisher(palette);
  extinguisher.position.set(halfW - 0.32, 0, 1.8);
  group.add(extinguisher);

  // Atmospheric cool cyan/blue monitor glow + soft cool-white overhead fill inside Control Room
  const monitorGlowMain = new THREE.PointLight(0x38bdf8, 2.35, 11.5, 1.4);
  monitorGlowMain.position.set(0, 2.1, -2.7);
  const monitorGlowSide = new THREE.PointLight(0x60a5fa, 1.45, 9.0, 1.5);
  monitorGlowSide.position.set(1.6, 1.9, -2.5);
  const ceilingFill = new THREE.PointLight(0xdbeafe, 1.65, 16.0, 1.35);
  ceilingFill.position.set(0, 4.15, 0.6);
  const serverAmber = new THREE.PointLight(0xf59e0b, 0.6, 4.8, 1.6);
  serverAmber.position.set(-5.6, 1.5, -4.3);
  group.add(monitorGlowMain, monitorGlowSide, ceilingFill, serverAmber);

  // Connected Staff Break & Locker Room South of Control Room (x in [-7, 7], z in [6.3, 12.0])
  const staffFloor = new THREE.Mesh(new THREE.BoxGeometry(width, 0.2, 6.0), palette.showroomFloor);
  staffFloor.position.set(0, -0.1, 9.0);
  staffFloor.receiveShadow = true;
  group.add(staffFloor);
  registerBoxCollider(
    collision,
    'staff-break-floor',
    new THREE.Vector3(0, -0.5, 9.0),
    new THREE.Vector3(width, 1.0, 6.0),
    true,
    { floor: 1, zoneId: 'Staff Break Room' },
  );
  const staffCeiling = new THREE.Mesh(new THREE.BoxGeometry(width, 0.2, 6.0), palette.ceiling);
  staffCeiling.position.set(0, height + 0.1, 9.0);
  group.add(staffCeiling);
  registerBoxCollider(
    collision,
    'staff-break-ceiling',
    new THREE.Vector3(0, height + 0.5, 9.0),
    new THREE.Vector3(width, 1.0, 6.0),
    true,
  );

  addWall('staff-wall-west', -halfW - wallThickness / 2, 9.0, wallThickness, 6.0, 'z', height, 0, true, palette.wall);
  addWall('staff-wall-east', halfW - 0.45, 9.15, wallThickness, 5.7, 'z', height, 0, true, palette.wall);
  addWall('staff-wall-south', 0, 12.0 + wallThickness / 2, width + wallThickness * 2, wallThickness, 'x', height, 0, true, palette.wall);

  // Break room table, coffee counter & lockers (clear of walking lanes around x = -3.0)
  const breakTable = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.76, 1.1), palette.wood);
  breakTable.position.set(2.2, 0.38, 9.4);
  breakTable.castShadow = true;
  group.add(breakTable);
  registerBoxCollider(collision, 'staff-break-table', new THREE.Vector3(2.2, 0.38, 9.4), new THREE.Vector3(2.2, 0.76, 1.1), true);

  placeProp(
    group,
    collision,
    'staff-locker-1',
    createSecurityLocker(palette),
    new THREE.Vector3(-halfW + 0.45, 0, 9.5),
    Math.PI / 2,
  );

  const staffLight = new THREE.PointLight(0xfff1d6, 1.1, 10, 1.5);
  staffLight.position.set(0, 3.6, 9.0);
  group.add(staffLight);

  // Environmental storytelling props (flush wall signs — zero collider impact)
  const addWallBoard = (
    name: string,
    w: number,
    h: number,
    pos: [number, number, number],
    rotY: number,
    fallback: number,
    draw: (ctx: CanvasRenderingContext2D, cw: number, ch: number) => void,
  ): void => {
    const mat = createCanvasSignMaterial(512, Math.round((512 * h) / w), fallback, draw);
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.03),
      palette.metalDark,
    );
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
    panel.position.z = 0.02;
    const g = new THREE.Group();
    g.name = name;
    g.add(frame, panel);
    g.position.set(pos[0], pos[1], pos[2]);
    g.rotation.y = rotY;
    group.add(g);
  };

  addWallBoard(
    'ControlRoom_ShiftWhiteboard',
    2.4,
    1.25,
    [-halfW + 0.04, 2.05, 2.3],
    Math.PI / 2,
    0xf4f1ea,
    (ctx, cw, ch) => {
      ctx.fillStyle = '#f4f1ea';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#0058a3';
      ctx.fillRect(0, 0, cw, 46);
      ctx.fillStyle = '#ffda1a';
      ctx.font = 'bold 24px sans-serif';
      ctx.fillText('SECTOR 01 — SHIFT BOARD', 18, 31);
      ctx.fillStyle = '#14171c';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('SUPERVISOR: KFIR (LAST SHIFT)', 18, 86);
      ctx.fillStyle = '#334155';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('• 06:00 — PARKING LOT CHECK', 18, 122);
      ctx.fillText('• LOCK DOOR ON EXIT', 18, 152);
      ctx.fillStyle = '#b91c1c';
      ctx.font = 'bold 20px monospace';
      ctx.fillText('DAYS W/O FORKLIFT INCIDENT: 0', 18, 196);
      ctx.fillStyle = '#0058a3';
      ctx.font = 'bold 17px sans-serif';
      ctx.fillText("P.S. DO NOT TOUCH KFIR'S WOLT!", 18, 236);
    },
  );

  addWallBoard(
    'ControlRoom_ExitProtocolSign',
    0.72,
    0.92,
    [halfW - 0.04, 1.75, 5.45],
    -Math.PI / 2,
    0xffda1a,
    (ctx, cw, ch) => {
      ctx.fillStyle = '#ffda1a';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = '#14171c';
      ctx.lineWidth = 14;
      ctx.strokeRect(10, 10, cw - 20, ch - 20);
      ctx.fillStyle = '#14171c';
      ctx.font = 'bold 46px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('SECURITY', cw / 2, 130);
      ctx.fillText('PROTOCOL', cw / 2, 185);
      ctx.font = 'bold 34px sans-serif';
      ctx.fillText('LOCK DOOR', cw / 2, 300);
      ctx.fillText('AFTER EXIT', cw / 2, 345);
      ctx.fillStyle = '#0058a3';
      ctx.fillRect(50, 420, cw - 100, 150);
      ctx.fillStyle = '#ffda1a';
      ctx.font = 'bold 38px monospace';
      ctx.fillText('KEY: [E]', cw / 2, 508);
    },
  );

  addWallBoard(
    'StaffBreak_NoticeBoard',
    2.5,
    1.15,
    [0, 1.98, 11.94],
    Math.PI,
    0xd6c39c,
    (ctx, cw, ch) => {
      ctx.fillStyle = '#b99b6b';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#f4f1ea';
      ctx.fillRect(22, 22, 225, 190);
      ctx.fillRect(268, 28, 220, 182);
      ctx.fillStyle = '#b91c1c';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('BREAK NOTICE', 36, 56);
      ctx.fillStyle = '#14171c';
      ctx.font = 'bold 17px sans-serif';
      ctx.fillText("STOP EATING", 36, 98);
      ctx.fillText("OTHER PEOPLE'S", 36, 124);
      ctx.fillText('WOLT ORDERS!', 36, 150);
      ctx.fillStyle = '#0058a3';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('STAFF REMINDERS', 282, 60);
      ctx.fillStyle = '#14171c';
      ctx.font = 'bold 16px sans-serif';
      ctx.fillText('• Coffee #2: BROKEN', 282, 102);
      ctx.fillText('• 1v1 Football out', 282, 134);
      ctx.fillText('  back — ask Yossi', 282, 158);
    },
  );

  // Locker nameplates (KFIR, AVI, OMER)
  const addLockerPlate = (name: string, label: string, pos: [number, number, number]): void => {
    addWallBoard(name, 0.34, 0.11, pos, Math.PI / 2, 0x0058a3, (ctx, cw, ch) => {
      ctx.fillStyle = '#0058a3';
      ctx.fillRect(0, 0, cw, ch);
      ctx.fillStyle = '#ffda1a';
      ctx.font = 'bold 84px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, cw / 2, ch / 2 + 4);
    });
  };
  addLockerPlate('LockerNameplate_KFIR', 'KFIR', [-halfW + 0.85, 1.56, -2.1]);
  addLockerPlate('LockerNameplate_AVI', 'AVI', [-halfW + 0.85, 1.56, -0.3]);
  addLockerPlate('LockerNameplate_OMER', 'OMER', [-halfW + 0.85, 1.56, 9.5]);

  // Compact Break Room Coffee Station tucked flush along East wall (clear of table & walking lane)
  const coffeeGroup = new THREE.Group();
  coffeeGroup.name = 'StaffBreak_CoffeeStation';
  const counterBase = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.88, 1.65), palette.darkWood);
  counterBase.position.y = 0.44;
  counterBase.castShadow = true;
  counterBase.receiveShadow = true;
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.05, 1.7), palette.metalGrey);
  counterTop.position.y = 0.9;
  const espresso = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.42), palette.metalDark);
  espresso.position.set(0.04, 1.11, -0.36);
  const espressoWarn = new THREE.Mesh(
    new THREE.BoxGeometry(0.02, 0.1, 0.24),
    palette.accentRed,
  );
  espressoWarn.position.set(-0.15, 1.18, -0.36);
  const cup1 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.09, 8), palette.ikeaYellow);
  cup1.position.set(-0.04, 0.97, 0.32);
  const cup2 = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.036, 0.09, 8), palette.white);
  cup2.position.set(-0.04, 0.97, 0.5);
  coffeeGroup.add(counterBase, counterTop, espresso, espressoWarn, cup1, cup2);
  coffeeGroup.position.set(6.0, 0, 8.4);
  group.add(coffeeGroup);
  registerBoxCollider(
    collision,
    'staff-coffee-station',
    new THREE.Vector3(6.0, 0.45, 8.4),
    new THREE.Vector3(0.58, 0.9, 1.7),
    true,
  );

  const sunLight = new THREE.DirectionalLight(0xfff8eb, 0);
  return { group, palette, sunLight };
}
