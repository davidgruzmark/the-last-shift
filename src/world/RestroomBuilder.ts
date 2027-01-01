import * as THREE from 'three';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { createNpcModel } from '../assets/characters/NpcModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from '../interaction/Interactable';
import type { InteractionManager } from '../interaction/InteractionManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import type { CollisionManager } from './CollisionManager';
import { addBox } from './WorldGeometryHelpers';

export const RESTROOM_FLOOR_Y = 5.8;

/** Outer footprint of the Floor 2 Restrooms: x [35.0..44.6], z [13.6..20.8]. */
export const RESTROOM_BOUNDS = {
  minX: 35.0,
  maxX: 44.6,
  minZ: 13.6,
  maxZ: 20.8,
  entranceMinZ: 16.0,
  entranceMaxZ: 18.4,
  wallHeight: 3.6,
} as const;

/** Walk-in trigger zone for the usable middle restroom stall (Stall 2). */
export const RESTROOM_USABLE_STALL_BOUNDS = {
  minX: 41.6,
  maxX: 44.5,
  minZ: 16.0,
  maxZ: 18.3,
} as const;

/** World position for the Sink & Mirror interactable on the North restroom wall. */
export const RESTROOM_SINK_MIRROR_POS = new THREE.Vector3(38.4, RESTROOM_FLOOR_Y, 14.35);

/** World position for the Russian Cleaner NPC watching the sinks from inside the entrance. */
export const RESTROOM_CLEANER_POS = new THREE.Vector3(36.4, RESTROOM_FLOOR_Y, 19.2);
/** Default facing yaw of the Restroom Cleaner (facing North-East toward the sinks & entrance). */
export const RESTROOM_CLEANER_YAW = Math.PI * 0.86;

export interface RestroomEasterEgg {
  /** Updates stall entry/exit tracking, door animation, and cinematic camera timers. */
  update(playerPos: THREE.Vector3, playerFloor: number, dt?: number): void;
  getStallState(): 'closed' | 'entering' | 'occupied' | 'exiting';
  isPlayerMoving(): boolean;
  getPlayerMotionSpeed(): number;
  getPlayerFacingYaw(): number;
  isStallCameraReturning(): boolean;
  /** Returns true while Kfir is currently inside the usable stall zone. */
  isInStall(): boolean;
  /** Returns true after Kfir has entered and exited the stall, priming the Easter egg. */
  hasExitedStall(): boolean;
  /** Returns true if the usable stall door is currently closed. */
  isDoorClosed(): boolean;
  /** Starts the entry or exit sequence from the current closed/occupied state. */
  toggleDoor(): boolean;
  /** Starts an exit immediately when Kfir is occupied in the stall. */
  requestExit(): boolean;
  /** Returns true while the stall entering cinematic or exterior holding camera is active. */
  isStallCameraActive(): boolean;
  /** True during the post-fart zoom-out to the shocked customers and back. */
  isFartShockActive(): boolean;
  /** Returns true during the automatic post-exit walk, wash, and mirror sequence. */
  isPostExitSequenceActive(): boolean;
  /** Returns true specifically while the post-exit mirror/cleaner dialogue is active. */
  isPostExitDialoguePhase(): boolean;
  /** Returns a framing pose for the post-exit sink and mirror shot. */
  getPostExitCameraPose(): { position: THREE.Vector3; lookAt: THREE.Vector3 };
  /** Returns the active camera pose while inside the stall. */
  getStallCameraPose(): { position: THREE.Vector3; lookAt: THREE.Vector3 };
  readonly sinkInteractable: Interactable;
  readonly cleanerInteractable: Interactable;
  readonly stallDoorInteractable?: Interactable;
  /** Unregisters restroom interactables from InteractionManager. */
  dispose(): void;
}

function createRestroomSignMaterial(palette: MaterialPalette): THREE.Material {
  if (typeof document === 'undefined') {
    return palette.ikeaBlue;
  }
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return palette.ikeaBlue;

  ctx.fillStyle = '#0058A3';
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = '#FFFFFF';
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, 496, 112);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 46px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('WC  |  RESTROOMS', 256, 52);
  ctx.fillStyle = '#FFDA1A';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('שירותים', 256, 94);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.45 });
}

function createCeramicTileFloorMaterial(): THREE.MeshStandardMaterial {
  if (typeof document === 'undefined') {
    return new THREE.MeshStandardMaterial({
      color: 0xe6eef4,
      roughness: 0.52,
      metalness: 0.08,
    });
  }
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#E8F0F6';
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = '#B8C8D8';
    ctx.lineWidth = 4;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath();
      ctx.moveTo(i, 0);
      ctx.lineTo(i, 256);
      ctx.moveTo(0, i);
      ctx.lineTo(256, i);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgba(255,255,255,0.28)';
    for (let x = 0; x < 256; x += 128) {
      for (let y = 0; y < 256; y += 128) {
        ctx.fillRect(x + 4, y + 4, 56, 56);
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 4);
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.45,
    metalness: 0.08,
  });
}

function createToiletProp(palette: MaterialPalette, name: string): THREE.Group {
  const toilet = new THREE.Group();
  toilet.name = name;

  const porcelainMat = new THREE.MeshStandardMaterial({
    color: 0xf6f9fc,
    roughness: 0.25,
    metalness: 0.06,
    flatShading: true,
  });

  // Back cistern tank
  const tank = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.56, 0.46), porcelainMat);
  tank.position.set(0.24, 0.72, 0);

  // Flush button on top of tank
  const flushBtn = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.03, 8), palette.metalGrey);
  flushBtn.position.set(0.24, 1.01, 0);

  // Pedestal base
  const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.36, 8), porcelainMat);
  pedestal.position.set(-0.04, 0.18, 0);

  // Bowl & seat
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.23, 0.17, 0.18, 10), porcelainMat);
  bowl.position.set(-0.06, 0.42, 0);

  const seat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.04, 10), palette.white);
  seat.position.set(-0.06, 0.52, 0);

  // Toilet paper roll on side
  const tpHolder = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.16), palette.metalGrey);
  tpHolder.position.set(0.02, 0.72, -0.52);
  const tpRoll = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.11, 8), palette.white);
  tpRoll.rotation.x = Math.PI / 2;
  tpRoll.position.set(-0.02, 0.72, -0.52);

  toilet.add(tank, flushBtn, pedestal, bowl, seat, tpHolder, tpRoll);
  return toilet;
}

function createMopAndBucketProp(palette: MaterialPalette): THREE.Group {
  const group = new THREE.Group();
  group.name = 'restroom-mop-bucket';

  // Yellow wringer cleaning bucket
  const bucketBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.38, 0.36),
    palette.forkliftYellow,
  );
  bucketBody.position.y = 0.24;

  const waterSurface = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.03, 0.3),
    new THREE.MeshStandardMaterial({
      color: 0x7dd3fc,
      roughness: 0.2,
      transparent: true,
      opacity: 0.78,
    }),
  );
  waterSurface.position.y = 0.36;

  const wringer = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.34), palette.metalDark);
  wringer.position.set(0.14, 0.46, 0);

  // Small caster wheels
  const wheelGeo = new THREE.CylinderGeometry(0.04, 0.04, 0.04, 6);
  wheelGeo.rotateZ(Math.PI / 2);
  [
    [-0.16, 0.04, -0.14],
    [0.16, 0.04, -0.14],
    [-0.16, 0.04, 0.14],
    [0.16, 0.04, 0.14],
  ].forEach(([wx, wy, wz]) => {
    const wheel = new THREE.Mesh(wheelGeo, palette.metalDark);
    wheel.position.set(wx, wy, wz);
    group.add(wheel);
  });

  // Mop handle & cotton mop head leaning out of the bucket
  const mopGroup = new THREE.Group();
  mopGroup.position.set(-0.04, 0.3, 0);
  mopGroup.rotation.z = 0.18;
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1.42, 6), palette.wood);
  handle.position.y = 0.68;
  const mopHead = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.15, 0.18, 8),
    palette.white,
  );
  mopHead.position.y = -0.02;
  mopGroup.add(handle, mopHead);

  group.add(bucketBody, waterSurface, wringer, mopGroup);
  return group;
}

function createWetFloorSign(palette: MaterialPalette): THREE.Group {
  const group = new THREE.Group();
  group.name = 'restroom-wet-floor-sign';

  const panelA = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.03), palette.ikeaYellow);
  panelA.position.set(0, 0.27, 0.08);
  panelA.rotation.x = -0.22;

  const panelB = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.56, 0.03), palette.ikeaYellow);
  panelB.position.set(0, 0.27, -0.08);
  panelB.rotation.x = 0.22;

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.04), palette.accentRed);
  stripe.position.set(0, 0.34, 0.09);
  stripe.rotation.x = -0.22;

  group.add(panelA, panelB, stripe);
  return group;
}

/**
 * Builds the Floor 2 Restrooms room, stalls (with walkable Stall 2), ceramic tile floor,
 * vanity with 3 sinks & reflective mirror, WC/RESTROOMS sign, Russian Cleaner NPC, and mop bucket.
 */
export function buildRestrooms(
  palette: MaterialPalette,
  collision: CollisionManager,
): THREE.Group {
  const group = new THREE.Group();
  group.name = 'Floor2Restrooms';

  const { minX, maxX, minZ, maxZ, entranceMinZ, entranceMaxZ, wallHeight } = RESTROOM_BOUNDS;
  const widthX = maxX - minX; // 9.6m
  const depthZ = maxZ - minZ; // 7.2m
  const centerX = (minX + maxX) / 2; // 39.8
  const centerZ = (minZ + maxZ) / 2; // 17.2
  const wallT = 0.18;

  // --- 1. Ceramic Tile Floor ---
  const tileFloorMat = createCeramicTileFloorMaterial();
  const tileFloor = new THREE.Mesh(new THREE.BoxGeometry(widthX, 0.024, depthZ), tileFloorMat);
  tileFloor.name = 'restroom-floor-tiles';
  tileFloor.position.set(centerX, RESTROOM_FLOOR_Y + 0.014, centerZ);
  tileFloor.receiveShadow = true;
  group.add(tileFloor);

  // --- 2. Perimeter Partition Walls (West Entrance Open at z [16.0..18.4]) ---
  const wallMat = new THREE.MeshStandardMaterial({
    color: 0xeef3f8,
    roughness: 0.72,
    metalness: 0.05,
    flatShading: true,
  });

  // North wall (z = 13.6)
  addBox(
    group,
    collision,
    'f2-restroom-wall-n',
    centerX,
    RESTROOM_FLOOR_Y + wallHeight / 2,
    minZ,
    widthX,
    wallHeight,
    wallT,
    wallMat,
  );
  // South wall (z = 20.8) — leaves z [21.4..23.8] emergency stairwell corridor completely clear
  addBox(
    group,
    collision,
    'f2-restroom-wall-s',
    centerX,
    RESTROOM_FLOOR_Y + wallHeight / 2,
    maxZ,
    widthX,
    wallHeight,
    wallT,
    wallMat,
  );
  // East backing wall (x = 44.6)
  addBox(
    group,
    collision,
    'f2-restroom-wall-e',
    maxX,
    RESTROOM_FLOOR_Y + wallHeight / 2,
    centerZ,
    wallT,
    wallHeight,
    depthZ,
    wallMat,
  );

  // West wall North segment: z [13.6..16.0]
  const westNLen = entranceMinZ - minZ;
  addBox(
    group,
    collision,
    'f2-restroom-wall-w-n',
    minX,
    RESTROOM_FLOOR_Y + wallHeight / 2,
    minZ + westNLen / 2,
    wallT,
    wallHeight,
    westNLen,
    wallMat,
  );
  // West wall South segment: z [18.4..20.8]
  const westSLen = maxZ - entranceMaxZ;
  addBox(
    group,
    collision,
    'f2-restroom-wall-w-s',
    minX,
    RESTROOM_FLOOR_Y + wallHeight / 2,
    entranceMaxZ + westSLen / 2,
    wallT,
    wallHeight,
    westSLen,
    wallMat,
  );
  // West entrance lintel header above doorway (y = 2.7..3.6, clear headroom for Kfir)
  const entranceW = entranceMaxZ - entranceMinZ;
  const headerH = wallHeight - 2.7;
  addBox(
    group,
    collision,
    'f2-restroom-wall-w-header',
    minX,
    RESTROOM_FLOOR_Y + 2.7 + headerH / 2,
    (entranceMinZ + entranceMaxZ) / 2,
    wallT,
    headerH,
    entranceW,
    wallMat,
  );

  // Bright blue/white WC / RESTROOMS sign mounted on outer West entrance face
  const signMat = createRestroomSignMaterial(palette);
  const signBoard = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.72, 2.35), signMat);
  signBoard.name = 'restroom-wc-sign';
  signBoard.position.set(minX - 0.14, RESTROOM_FLOOR_Y + 3.12, (entranceMinZ + entranceMaxZ) / 2);
  group.add(signBoard);

  // Interior ceiling light strip inside restroom
  const restroomLight = new THREE.Mesh(new THREE.BoxGeometry(4.6, 0.08, 0.55), palette.lightPanel);
  restroomLight.position.set(centerX - 0.4, RESTROOM_FLOOR_Y + 3.52, centerZ);
  group.add(restroomLight);

  // --- 3. Three Restroom Stalls along East Wall (x ≈ 41.8..44.4) ---
  const partitionMat = new THREE.MeshStandardMaterial({
    color: 0x1677c8,
    roughness: 0.52,
    metalness: 0.08,
    flatShading: true,
  });
  const latchMat = new THREE.MeshStandardMaterial({
    color: 0xd4dde6,
    roughness: 0.22,
    metalness: 0.82,
  });
  const stallFrontX = 41.8;
  const stallDepth = 2.65;
  const stallCenterX = stallFrontX + stallDepth / 2; // 43.125
  const partH = 2.1;
  const partCenterY = RESTROOM_FLOOR_Y + 0.18 + partH / 2;

  // Divider between Stall 1 (North) and Stall 2 (Middle, usable) at z = 16.0
  addBox(
    group,
    collision,
    'f2-restroom-stall-div-1',
    stallCenterX,
    partCenterY,
    16.0,
    stallDepth,
    partH,
    0.08,
    partitionMat,
  );
  // Divider between Stall 2 (Middle, usable) and Stall 3 (South) at z = 18.3
  addBox(
    group,
    collision,
    'f2-restroom-stall-div-2',
    stallCenterX,
    partCenterY,
    18.3,
    stallDepth,
    partH,
    0.08,
    partitionMat,
  );

  const doorWidth = 2.15;
  const createStallDoor = (name: string, z: number): THREE.Group => {
    const door = new THREE.Group();
    door.name = name;
    door.position.set(stallFrontX, RESTROOM_FLOOR_Y + 0.18, z - doorWidth / 2);
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.08, partH, doorWidth), partitionMat);
    panel.name = `${name}-panel`;
    panel.position.set(0, partH / 2, doorWidth / 2);
    const latch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.04), latchMat);
    latch.name = `${name}-latch`;
    latch.position.set(-0.055, 1.0, doorWidth * 0.72);
    door.add(panel, latch);
    return door;
  };

  // Matching closed panels and latches make the usable stall indistinguishable at rest.
  group.add(createStallDoor('f2-restroom-stall-door-1', 14.85));
  group.add(createStallDoor('f2-restroom-stall-door-3', 19.5));
  collision.addBox(
    'f2-restroom-stall-door-1',
    new THREE.Vector3(stallFrontX - 0.06, RESTROOM_FLOOR_Y + 0.18, 14.85 - doorWidth / 2),
    new THREE.Vector3(stallFrontX + 0.06, RESTROOM_FLOOR_Y + 0.18 + partH, 14.85 + doorWidth / 2),
    true,
  );
  collision.addBox(
    'f2-restroom-stall-door-3',
    new THREE.Vector3(stallFrontX - 0.06, RESTROOM_FLOOR_Y + 0.18, 19.5 - doorWidth / 2),
    new THREE.Vector3(stallFrontX + 0.06, RESTROOM_FLOOR_Y + 0.18 + partH, 19.5 + doorWidth / 2),
    true,
  );

  const usableDoorPivot = new THREE.Group();
  usableDoorPivot.name = 'restroom-usable-stall-door';
  usableDoorPivot.position.set(stallFrontX, RESTROOM_FLOOR_Y + 0.18, 16.1);
  usableDoorPivot.rotation.y = 0;
  const usableDoorPanel = new THREE.Mesh(new THREE.BoxGeometry(0.08, partH, doorWidth), partitionMat);
  usableDoorPanel.name = 'restroom-usable-stall-door-panel';
  usableDoorPanel.position.set(0, partH / 2, doorWidth / 2);
  const doorLatch = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.12, 0.04), latchMat);
  doorLatch.name = 'restroom-usable-stall-door-latch';
  doorLatch.position.set(-0.055, 1.0, doorWidth * 0.72);
  usableDoorPivot.add(usableDoorPanel, doorLatch);
  group.add(usableDoorPivot);

  // The door is closed and collidable from the moment the restroom is built.
  collision.addBox(
    'f2-restroom-stall-door-2',
    new THREE.Vector3(stallFrontX - 0.06, RESTROOM_FLOOR_Y + 0.18, 16.1),
    new THREE.Vector3(stallFrontX + 0.06, RESTROOM_FLOOR_Y + 0.18 + partH, 16.1 + doorWidth),
    true,
  );

  // Toilets inside all 3 stalls (facing West toward stall door)
  const stallCentersZ = [14.85, 17.15, 19.5];
  stallCentersZ.forEach((sz, idx) => {
    const toilet = createToiletProp(palette, `restroom-toilet-${idx + 1}`);
    toilet.position.set(43.95, RESTROOM_FLOOR_Y, sz);
    group.add(toilet);
  });

  // --- 4. Vanity Counter, 3 Sinks, Soap Dispensers, Hand Dryer & Reflective Mirror ---
  const vanityGroup = new THREE.Group();
  vanityGroup.name = 'restroom-mirror-sink';

  addBox(
    group,
    collision,
    'f2-restroom-vanity',
    38.4,
    RESTROOM_FLOOR_Y + 0.43,
    14.15,
    4.0,
    0.86,
    0.72,
    palette.white,
  );
  const counterTop = new THREE.Mesh(new THREE.BoxGeometry(4.06, 0.06, 0.78), palette.wood);
  counterTop.position.set(38.4, RESTROOM_FLOOR_Y + 0.89, 14.15);
  vanityGroup.add(counterTop);

  const basinMat = new THREE.MeshStandardMaterial({
    color: 0xdbe7f2,
    roughness: 0.2,
    metalness: 0.12,
  });
  const faucetMat = new THREE.MeshStandardMaterial({
    color: 0xd4dde6,
    roughness: 0.22,
    metalness: 0.82,
  });

  [37.1, 38.4, 39.7].forEach((sx, idx) => {
    const sink = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.19, 0.07, 10), basinMat);
    sink.name = `restroom-sink-${idx + 1}`;
    sink.position.set(sx, RESTROOM_FLOOR_Y + 0.91, 14.18);

    const faucetStem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.024, 0.2, 6), faucetMat);
    faucetStem.position.set(sx, RESTROOM_FLOOR_Y + 1.0, 13.94);

    const faucetSpout = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.03, 0.16), faucetMat);
    faucetSpout.position.set(sx, RESTROOM_FLOOR_Y + 1.09, 14.02);

    const soapBottle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.045, 0.14, 6),
      palette.ikeaBlue,
    );
    soapBottle.position.set(sx + 0.26, RESTROOM_FLOOR_Y + 0.99, 14.0);

    vanityGroup.add(sink, faucetStem, faucetSpout, soapBottle);
  });

  // Large Truly Reflective Mirror above vanity on North wall
  const mirrorFrame = new THREE.Mesh(new THREE.BoxGeometry(3.86, 1.18, 0.05), palette.metalGrey);
  mirrorFrame.position.set(38.4, RESTROOM_FLOOR_Y + 1.72, 13.73);

  let mirrorGlass: THREE.Mesh | Reflector;
  try {
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
      mirrorGlass = new Reflector(new THREE.PlaneGeometry(3.74, 1.06), {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        color: 0x8a9ba8,
      });
    } else {
      throw new Error('Headless Vitest environment');
    }
  } catch {
    // Graceful fallback for headless/non-WebGL Vitest environments so unit tests never crash
    mirrorGlass = new THREE.Mesh(
      new THREE.BoxGeometry(3.74, 1.06, 0.03),
      new THREE.MeshStandardMaterial({
        color: 0xdbeafe,
        roughness: 0.06,
        metalness: 0.92,
        emissive: 0x1e3a5f,
        emissiveIntensity: 0.16,
      }),
    );
  }
  mirrorGlass.name = 'restroom-mirror-glass';
  mirrorGlass.position.set(38.4, RESTROOM_FLOOR_Y + 1.72, 13.76);
  vanityGroup.add(mirrorFrame, mirrorGlass);

  // Wall-mounted electric hand dryer + trash bin to the right of vanity
  const handDryer = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.34, 0.2), palette.white);
  handDryer.name = 'restroom-hand-dryer';
  handDryer.position.set(40.9, RESTROOM_FLOOR_Y + 1.32, 13.82);
  const trashBin = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.15, 0.48, 8), palette.metalDark);
  trashBin.position.set(40.9, RESTROOM_FLOOR_Y + 0.24, 14.05);
  vanityGroup.add(handDryer, trashBin);

  group.add(vanityGroup);

  // --- 5. Russian Cleaner NPC + Mop & Yellow Bucket + Wet Floor Sign ---
  const cleanerRig = createNpcModel(palette, {
    variant: 'female',
    hairStyle: 'short',
    skinColor: 0xead0be,
    hairColor: 0x9ca3af, // Salt-and-pepper / silver-gray mature hair
    shirtColor: 0x2b7cb3,
    pantsColor: 0x1e293b,
    casual: true,
    glasses: 'round',
    glassesScale: 1.05,
    glassesColor: 0xc4c7cc,
    glassesMetalness: 0.82,
    glassesRoughness: 0.28,
    mature: true,
    buildScale: { width: 1.04, depth: 1.06, height: 0.94 },
  });
  cleanerRig.root.name = 'npc-restroom-cleaner';
  cleanerRig.root.position.copy(RESTROOM_CLEANER_POS);
  cleanerRig.root.rotation.y = RESTROOM_CLEANER_YAW; // Facing North-East toward the sinks & entrance

  // Add cleaner apron over torso
  const apron = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.44, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.85, flatShading: true }),
  );
  apron.name = 'restroom-cleaner-apron';
  apron.position.set(0, 0.14, 0.125);
  const apronPocket = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.12, 0.02), palette.ikeaBlue);
  apronPocket.position.set(0, 0.06, 0.148);
  cleanerRig.torso.add(apron, apronPocket);
  group.add(cleanerRig.root);

  // Register light NPC collider for Russian Cleaner
  collision.addBox(
    'npc-col-restroom-cleaner',
    new THREE.Vector3(RESTROOM_CLEANER_POS.x - 0.34, RESTROOM_FLOOR_Y, RESTROOM_CLEANER_POS.z - 0.34),
    new THREE.Vector3(RESTROOM_CLEANER_POS.x + 0.34, RESTROOM_FLOOR_Y + 1.8, RESTROOM_CLEANER_POS.z + 0.34),
    false,
  );

  // Mop & yellow cleaning bucket next to cleaner
  const mopBucket = createMopAndBucketProp(palette);
  mopBucket.position.set(37.45, RESTROOM_FLOOR_Y, 19.55);
  group.add(mopBucket);

  // Wet floor caution sign beside entrance north wall (clear of walkway z [16.0..18.4])
  const wetFloorSign = createWetFloorSign(palette);
  wetFloorSign.position.set(35.85, RESTROOM_FLOOR_Y, 15.45);
  wetFloorSign.rotation.y = 0.35;
  group.add(wetFloorSign);

  return group;
}

const DOOR_OPEN_YAW = Math.PI * 0.44;
const DOOR_CLOSED_YAW = 0;
const DOOR_ANIMATION_DURATION = 0.4;
const STALL_CAMERA_POSITION = new THREE.Vector3(39.2, RESTROOM_FLOOR_Y + 1.65, 17.15);
const STALL_CAMERA_LOOK_AT = new THREE.Vector3(41.8, RESTROOM_FLOOR_Y + 1.25, 17.15);

/**
 * Post-fart shock cutaway: a beat on the stall door, then the camera pulls
 * west out through the restroom entrance and arcs south for a wide shot of
 * the customers frozen in shock outside, holds, and returns the same way.
 */
export const FART_SHOCK_BEAT_SEC = 0.65;
export const FART_SHOCK_ZOOM_OUT_SEC = 1.5;
export const FART_SHOCK_HOLD_SEC = 2.4;
export const FART_SHOCK_ZOOM_BACK_SEC = 1.3;
export const FART_SHOCK_TOTAL_SEC =
  FART_SHOCK_BEAT_SEC + FART_SHOCK_ZOOM_OUT_SEC + FART_SHOCK_HOLD_SEC + FART_SHOCK_ZOOM_BACK_SEC;
/** When the camera reaches the store POV: the fart echoes back across
 * the store (distant, muffled) and everyone stops and turns their head
 * toward the restrooms. Not at the stall fart itself. */
export const FART_ECHO_AT_SEC = FART_SHOCK_BEAT_SEC + FART_SHOCK_ZOOM_OUT_SEC;
// Framing stays tight on the shocked customers and the restroom entrance:
// pulling further south/higher exposed the blue escalator, WC sign and
// restaurant band plus a wall of grey (player report, PR #12 follow-up).
const FART_SHOCK_WAYPOINT = new THREE.Vector3(30.6, RESTROOM_FLOOR_Y + 2.4, 17.15);
const FART_SHOCK_WIDE_POSITION = new THREE.Vector3(28.6, RESTROOM_FLOOR_Y + 2.4, 21.6);
const FART_SHOCK_WIDE_LOOK_AT = new THREE.Vector3(32.6, RESTROOM_FLOOR_Y + 1.05, 17.4);

type StallState = 'closed' | 'entering' | 'occupied' | 'exiting';
type StallSequencePhase = 'camera' | 'open' | 'step' | 'close' | 'return';

const STALL_PHASE_DURATIONS: Record<StallSequencePhase, number> = {
  camera: 0.55,
  open: DOOR_ANIMATION_DURATION,
  step: 0.55,
  close: DOOR_ANIMATION_DURATION,
  return: 0.65,
};

/**
 * Wires interactive Floor 2 Restroom behaviors (usable stall tracking, Sink/Mirror
 * Russian Cleaner Moscow intellectual Easter egg, direct Russian Cleaner dialogue,
 * and interactive stall door with exterior camera).
 */
export function setupRestroomInteractions(
  interactions: InteractionManager,
  dialogue: DialogueManager,
  eventBus?: EventBus<GameEvents>,
  collision?: CollisionManager,
  doorPivot?: THREE.Group,
): RestroomEasterEgg {
  let inStall = false;
  let exitedStall = false;
  let doorClosed = true;
  let state: StallState = 'closed';
  let phase: StallSequencePhase = 'camera';
  let phaseElapsed = 0;
  let stallRattleTime = 0;
  let playerStart = new THREE.Vector3();
  const playerInside = new THREE.Vector3(42.35, RESTROOM_FLOOR_Y, 17.15);
  const playerOutside = new THREE.Vector3(40.75, RESTROOM_FLOOR_Y, 17.15);
  const sinkPosition = new THREE.Vector3(38.4, RESTROOM_FLOOR_Y, 15.15);
  let postExitPhase: 'idle' | 'walking' | 'washing' | 'dialogue' | 'done' = 'idle';
  let postExitElapsed = 0;
  let postExitWalkStart = new THREE.Vector3();
  let playerMoving = false;
  let playerMotionSpeed = 0;
  let playerFacingYaw = -Math.PI / 2;
  const lastPlayerPosition = new THREE.Vector3(40.75, RESTROOM_FLOOR_Y, 17.15);
  let doorStartYaw = DOOR_CLOSED_YAW;
  let doorTargetYaw = DOOR_CLOSED_YAW;
  // Seconds since the stall door closed on Kfir (fart + shock cutaway clock).
  let shockElapsed = Number.POSITIVE_INFINITY;
  let fartEchoEmitted = false;
  const isFartShockActive = (): boolean =>
    state === 'occupied' && shockElapsed < FART_SHOCK_TOTAL_SEC;
  const doorBasePosition = doorPivot?.position.clone() ?? new THREE.Vector3(41.8, RESTROOM_FLOOR_Y + 0.18, 16.1);

  const setPhase = (nextPhase: StallSequencePhase): void => {
    phase = nextPhase;
    phaseElapsed = 0;
    if (nextPhase === 'open') {
      doorStartYaw = doorPivot?.rotation.y ?? DOOR_CLOSED_YAW;
      doorTargetYaw = DOOR_OPEN_YAW;
      doorClosed = false;
      collision?.setColliderEnabled('f2-restroom-stall-door-2', false);
    } else if (nextPhase === 'close') {
      doorStartYaw = doorPivot?.rotation.y ?? DOOR_OPEN_YAW;
      doorTargetYaw = DOOR_CLOSED_YAW;
    }
  };

  const beginSequence = (nextState: 'entering' | 'exiting', playerPos: THREE.Vector3): void => {
    state = nextState;
    playerStart.copy(playerPos);
    playerMoving = false;
    setPhase(nextState === 'entering' ? 'camera' : 'open');
  };

  const toggleDoor = (): boolean => {
    if (state === 'closed') {
      beginSequence('entering', lastPlayerPosition);
      return true;
    }
    if (state === 'occupied') {
      // Let the shock cutaway land before the door can open again.
      if (isFartShockActive()) return false;
      beginSequence('exiting', lastPlayerPosition);
      return false;
    }
    return false;
  };
  const requestExit = (): boolean => {
    if (state !== 'occupied' || isFartShockActive()) return false;
    beginSequence('exiting', lastPlayerPosition);
    return true;
  };

  const stallDoorInteractable: Interactable = {
    id: 'restroom-usable-stall-door',
    type: 'interact',
    radius: 3.8,
    floor: 2,
    colliderIds: ['f2-restroom-stall-door-2', 'f2-restroom-stall-div-1'],
    getWorldPosition: () => new THREE.Vector3(41.8, RESTROOM_FLOOR_Y + 1.0, 16.56),
    getPromptText: () =>
      state === 'occupied'
        ? i18n.getLanguage() === 'he'
          ? '[E] צא מהתא'
          : '[E] Exit stall'
        : i18n.getLanguage() === 'he'
          ? '[E] היכנס לתא'
          : '[E] Enter stall',
    canInteract: () =>
      !dialogue.isActive() &&
      (state === 'closed' || (state === 'occupied' && !isFartShockActive())),
    onInteract: () => {
      toggleDoor();
    },
  };

  const sinkInteractable: Interactable = {
    id: 'restroom-sink-mirror',
    type: 'interact',
    radius: 2.6,
    floor: 2,
    colliderIds: ['f2-restroom-vanity'],
    getWorldPosition: () => RESTROOM_SINK_MIRROR_POS.clone(),
    getPromptText: () => i18n.t('prompt.restroomSinkMirror'),
    canInteract: () =>
      !dialogue.isActive() &&
      postExitPhase !== 'walking' &&
      postExitPhase !== 'washing' &&
      postExitPhase !== 'dialogue',
    onInteract: () => {
      if (exitedStall) {
        exitedStall = false;
        dialogue.start(i18n.t('npc.RussianCleaner'), [
          {
            speaker: i18n.t('speaker.RUSSIAN CLEANER'),
            speakerKey: 'speaker.RUSSIAN CLEANER',
            text: i18n.t('restroom.cleaner.moscow'),
            textKey: 'restroom.cleaner.moscow',
          },
        ]);
      } else {
        dialogue.start(i18n.t('npc.Kfir'), [
          {
            speaker: i18n.t('speaker.KFIR'),
            speakerKey: 'speaker.KFIR',
            text: i18n.t('restroom.kfir.freshenUp'),
            textKey: 'restroom.kfir.freshenUp',
          },
        ]);
      }
    },
  };

  const cleanerInteractable: Interactable = {
    id: 'npc-restroom-cleaner',
    type: 'npc',
    radius: 2.6,
    floor: 2,
    colliderIds: ['npc-col-restroom-cleaner'],
    getWorldPosition: () => RESTROOM_CLEANER_POS.clone(),
    getPromptText: () => i18n.t('prompt.talkNpc', { name: i18n.t('npc.RussianCleaner') }),
    canInteract: () => !dialogue.isActive(),
    onInteract: () => {
      const cleanerPos = RESTROOM_CLEANER_POS.clone();
      dialogue.registerSpeaker('RUSSIAN CLEANER', cleanerPos, RESTROOM_CLEANER_YAW, 1.55);
      dialogue.registerSpeaker('CLEANER', cleanerPos, RESTROOM_CLEANER_YAW, 1.55);
      dialogue.registerSpeaker(i18n.t('npc.RussianCleaner'), cleanerPos, RESTROOM_CLEANER_YAW, 1.55);
      dialogue.registerSpeaker(i18n.t('speaker.RUSSIAN CLEANER'), cleanerPos, RESTROOM_CLEANER_YAW, 1.55);
      dialogue.start(i18n.t('npc.RussianCleaner'), [
        {
          speaker: i18n.t('speaker.RUSSIAN CLEANER'),
          speakerKey: 'speaker.RUSSIAN CLEANER',
          text: i18n.t('restroom.cleaner.ambient'),
          textKey: 'restroom.cleaner.ambient',
        },
      ]);
    },
  };

  interactions.register(sinkInteractable);
  interactions.register(cleanerInteractable);
  interactions.register(stallDoorInteractable);

  const restroomUnsubscribers: Array<() => void> = [];
  if (eventBus) {
    const exitFromStall = (): void => {
      if (state === 'occupied') requestExit();
    };
    restroomUnsubscribers.push(eventBus.on('input:interact', exitFromStall));
    restroomUnsubscribers.push(
      eventBus.on('input:cancel', exitFromStall),
    );
    restroomUnsubscribers.push(
      eventBus.on('input:steakKey', ({ code }) => {
        if (code === 'Space') exitFromStall();
      }),
    );
  }

  return {
    update(playerPos: THREE.Vector3, playerFloor: number, dt = 0.016): void {
      if (postExitPhase !== 'idle' && postExitPhase !== 'done') {
        postExitElapsed += Math.max(0, dt);
        playerMoving = postExitPhase === 'walking';
        playerMotionSpeed = 0;

        if (postExitPhase === 'walking') {
          const progress = THREE.MathUtils.clamp(postExitElapsed / 1.25, 0, 1);
          const previousPlayerPos = playerPos.clone();
          playerPos.lerpVectors(
            postExitWalkStart,
            sinkPosition,
            THREE.MathUtils.smoothstep(progress, 0, 1),
          );
          playerMotionSpeed =
            dt > 0 ? previousPlayerPos.distanceTo(playerPos) / dt : 0;
          // Turn smoothly from exiting West (-PI/2) toward North (PI) facing the sink & mirror
          playerFacingYaw = THREE.MathUtils.lerp(-Math.PI / 2, -Math.PI, progress);
          if (progress >= 1) {
            postExitPhase = 'washing';
            postExitElapsed = 0;
            playerMoving = false;
            playerMotionSpeed = 0;
            playerFacingYaw = Math.PI;
            playerPos.copy(sinkPosition);
            eventBus?.emit('restroom:autoWashHands', {});
          }
        } else if (postExitPhase === 'washing') {
          playerFacingYaw = Math.PI;
          if (postExitElapsed >= 2) {
            postExitPhase = 'dialogue';
            postExitElapsed = 0;
            const cleanerPos = RESTROOM_CLEANER_POS.clone();
            dialogue.registerSpeaker('RUSSIAN CLEANER', cleanerPos, RESTROOM_CLEANER_YAW, 1.55);
            dialogue.registerSpeaker('CLEANER', cleanerPos, RESTROOM_CLEANER_YAW, 1.55);
            dialogue.registerSpeaker(i18n.t('speaker.RUSSIAN CLEANER'), cleanerPos, RESTROOM_CLEANER_YAW, 1.55);
            dialogue.start(i18n.t('npc.Kfir'), [
              {
                speaker: i18n.t('speaker.KFIR'),
                speakerKey: 'speaker.KFIR',
                text: i18n.t('restroom.kfir.freshenUp'),
                textKey: 'restroom.kfir.freshenUp',
              },
              {
                speaker: i18n.t('speaker.RUSSIAN CLEANER'),
                speakerKey: 'speaker.RUSSIAN CLEANER',
                text: i18n.t('restroom.cleaner.moscow'),
                textKey: 'restroom.cleaner.moscow',
              },
            ], () => {
              postExitPhase = 'done';
              postExitElapsed = 0;
              exitedStall = false;
              eventBus?.emit('restroom:postExitFresheningComplete', {});
            });
          }
        } else if (postExitPhase === 'dialogue') {
          playerFacingYaw = Math.PI;
        }
        lastPlayerPosition.copy(playerPos);
        return;
      }

      if (state === 'closed' || (playerFloor !== 2 && state === 'entering')) {
        lastPlayerPosition.copy(playerPos);
        return;
      }

      phaseElapsed += Math.max(0, dt);
      playerMoving = false;
      playerMotionSpeed = 0;
      const duration = STALL_PHASE_DURATIONS[phase];
      const progress = THREE.MathUtils.clamp(phaseElapsed / duration, 0, 1);

      if (doorPivot) {
        doorPivot.position.copy(doorBasePosition);
        if (phase === 'open' || phase === 'close') {
          doorPivot.rotation.y = THREE.MathUtils.lerp(
            doorStartYaw,
            doorTargetYaw,
            THREE.MathUtils.smoothstep(progress, 0, 1),
          );
        } else if (state === 'occupied') {
          stallRattleTime += Math.max(0, dt);
          doorPivot.position.x += Math.sin(stallRattleTime * 31) * 0.007;
          doorPivot.rotation.y = DOOR_CLOSED_YAW + Math.sin(stallRattleTime * 37) * 0.012;
        } else if (phase === 'camera' || phase === 'return') {
          doorPivot.rotation.y = DOOR_CLOSED_YAW;
        }
      }

      if (phase === 'step') {
        const previousPlayerPos = playerPos.clone();
        playerMoving = progress < 1;
        const destination = state === 'entering' ? playerInside : playerOutside;
        playerPos.lerpVectors(playerStart, destination, THREE.MathUtils.smoothstep(progress, 0, 1));
        playerMotionSpeed =
          dt > 0 ? previousPlayerPos.distanceTo(playerPos) / dt : 0;
        playerFacingYaw = state === 'entering' ? Math.PI / 2 : -Math.PI / 2;
      } else if (state === 'entering' && phase !== 'camera') {
        playerFacingYaw = phase === 'close' ? -Math.PI / 2 : Math.PI / 2;
      } else if (state === 'exiting') {
        playerFacingYaw = -Math.PI / 2;
      }

      if (phaseElapsed >= duration) {
        if (state === 'entering') {
          if (phase === 'camera') setPhase('open');
          else if (phase === 'open') setPhase('step');
          else if (phase === 'step') setPhase('close');
          else if (phase === 'close') {
            if (doorPivot) {
              doorPivot.rotation.y = DOOR_CLOSED_YAW;
              doorPivot.position.copy(doorBasePosition);
            }
            doorClosed = true;
            collision?.setColliderEnabled('f2-restroom-stall-door-2', true);
            inStall = true;
            state = 'occupied';
            shockElapsed = 0;
            fartEchoEmitted = false;
            eventBus?.emit('restroom:stallEntered', {});
            eventBus?.emit('restroom:stallClosed', {});
          }
        } else if (state === 'exiting') {
          if (phase === 'open') setPhase('step');
          else if (phase === 'step') setPhase('close');
          else if (phase === 'close') {
            if (doorPivot) {
              doorPivot.rotation.y = DOOR_CLOSED_YAW;
              doorPivot.position.copy(doorBasePosition);
            }
            doorClosed = true;
            collision?.setColliderEnabled('f2-restroom-stall-door-2', true);
            setPhase('return');
          } else if (phase === 'return') {
            state = 'closed';
            inStall = false;
            exitedStall = true;
            playerPos.copy(playerOutside);
            postExitPhase = 'walking';
            postExitElapsed = 0;
            postExitWalkStart.copy(playerOutside);
            playerMoving = true;
            eventBus?.emit('restroom:stallExited', {});
          }
        }
      }
      if (state === 'occupied') {
        shockElapsed += Math.max(0, dt);
        if (!fartEchoEmitted && shockElapsed >= FART_ECHO_AT_SEC) {
          fartEchoEmitted = true;
          eventBus?.emit('restroom:fartEcho', {});
        }
        playerFacingYaw = -Math.PI / 2;
        if (doorClosed && doorPivot) {
          stallRattleTime += Math.max(0, dt);
          doorPivot.position.x = doorBasePosition.x + Math.sin(stallRattleTime * 31) * 0.007;
          doorPivot.rotation.y = Math.sin(stallRattleTime * 37) * 0.012;
        }
      }
      lastPlayerPosition.copy(playerPos);
    },
    isInStall: () => inStall,
    hasExitedStall: () => exitedStall,
    isDoorClosed: () => doorClosed,
    getStallState: () => state,
    isPlayerMoving: () => playerMoving,
    getPlayerMotionSpeed: () => playerMotionSpeed,
    getPlayerFacingYaw: () => playerFacingYaw,
    isPostExitSequenceActive: () =>
      postExitPhase === 'walking' ||
      postExitPhase === 'washing' ||
      postExitPhase === 'dialogue',
    isPostExitDialoguePhase: () => postExitPhase === 'dialogue',
    getPostExitCameraPose: () => ({
      position: new THREE.Vector3(39.65, 7.25, 16.05),
      lookAt: new THREE.Vector3(38.35, 7.15, 14.35),
    }),
    toggleDoor,
    requestExit,
    isStallCameraActive: () => state !== 'closed',
    isStallCameraReturning: () => state === 'exiting' && phase === 'return',
    isFartShockActive,
    getStallCameraPose: () => {
      if (!isFartShockActive()) {
        return {
          position: STALL_CAMERA_POSITION.clone(),
          lookAt: STALL_CAMERA_LOOK_AT.clone(),
        };
      }
      // 0 = stall door framing, 1 = wide shot of the shocked customers.
      const t = shockElapsed;
      const zoomOutEnd = FART_SHOCK_BEAT_SEC + FART_SHOCK_ZOOM_OUT_SEC;
      const holdEnd = zoomOutEnd + FART_SHOCK_HOLD_SEC;
      let blend: number;
      if (t < FART_SHOCK_BEAT_SEC) blend = 0;
      else if (t < zoomOutEnd) blend = (t - FART_SHOCK_BEAT_SEC) / FART_SHOCK_ZOOM_OUT_SEC;
      else if (t < holdEnd) blend = 1;
      else blend = 1 - (t - holdEnd) / FART_SHOCK_ZOOM_BACK_SEC;
      const eased = THREE.MathUtils.smoothstep(THREE.MathUtils.clamp(blend, 0, 1), 0, 1);
      // Two-segment path: west through the entrance first, then arc south,
      // so the camera never clips the restroom walls.
      const position =
        eased < 0.45
          ? STALL_CAMERA_POSITION.clone().lerp(FART_SHOCK_WAYPOINT, eased / 0.45)
          : FART_SHOCK_WAYPOINT.clone().lerp(
              FART_SHOCK_WIDE_POSITION,
              (eased - 0.45) / 0.55,
            );
      return {
        position,
        lookAt: STALL_CAMERA_LOOK_AT.clone().lerp(FART_SHOCK_WIDE_LOOK_AT, eased),
      };
    },
    sinkInteractable,
    cleanerInteractable,
    stallDoorInteractable,
    dispose(): void {
      for (const unsubscribe of restroomUnsubscribers) unsubscribe();
      interactions.unregister(sinkInteractable.id);
      interactions.unregister(cleanerInteractable.id);
      interactions.unregister(stallDoorInteractable.id);
    },
  };
}
