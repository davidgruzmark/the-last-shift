import * as THREE from 'three';
import { createPitchConeMesh } from '../assets/collectibles/FootballModel';
import { createNpcModel, type NpcModelResult } from '../assets/characters/NpcModel';
import {
  createJpgLeMaleBottle,
  createPerfumeBottle,
  type PerfumeBottleRig,
} from '../assets/collectibles/PerfumeBottleModel';
import { sfx } from '../audio/SoundEffects';
import { createWatchModel } from '../assets/collectibles/WatchModel';
import { createFlatbedCart, createForklift } from '../assets/environments/IkeaFurnitureAssets';
import type { MaterialPalette } from '../assets/materials/Palette';
import { WAREHOUSE_BALL_PICKUP_ZONE } from '../config/constants';
import type { Interactable, InteractableType } from '../interaction/Interactable';
import type { InteractionManager } from '../interaction/InteractionManager';
import { i18n } from '../i18n/LocalizationManager';
import type { ShootableTarget } from '../weapons/HitscanSystem';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import {
  WorldProgressionManager,
  type WorldProgressionState,
} from '../world/WorldProgressionManager';
import type { MissionManager } from './MissionManager';
import type { MissionObjectiveDef } from './MissionObjectives';

class SimpleMissionProp implements Interactable {
  readonly id: string;
  readonly type: InteractableType;
  readonly radius: number;
  readonly floor: FloorId;
  readonly colliderIds?: readonly string[];
  readonly meshGroup = new THREE.Group();

  private readonly worldPos: THREE.Vector3;
  private readonly promptText: string;
  private readonly isEligible: () => boolean;
  private readonly onTrigger: () => void;
  private readonly priority: number;
  private readonly ring: THREE.Mesh;
  private active = false;
  private passiveDisplay = false;

  constructor(options: {
    id: string;
    type: InteractableType;
    position: THREE.Vector3;
    floor?: FloorId;
    promptText: string;
    radius?: number;
    priority?: number;
    ringY?: number;
    colliderIds?: readonly string[];
    mesh: THREE.Object3D;
    isEligible: () => boolean;
    onTrigger: () => void;
  }) {
    this.id = options.id;
    this.type = options.type;
    this.radius = options.radius ?? 2.6;
    this.priority = options.priority ?? 1.2;
    this.floor = options.floor ?? (options.position.y >= 5.3 ? 2 : 1);
    this.colliderIds = options.colliderIds;
    this.worldPos = options.position.clone();
    this.promptText = options.promptText;
    this.isEligible = options.isEligible;
    this.onTrigger = options.onTrigger;

    this.meshGroup.name = `MissionProp_${options.id}`;
    this.meshGroup.position.copy(options.position);
    this.meshGroup.add(options.mesh);

    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.36, 0.48, 16),
      new THREE.MeshBasicMaterial({
        color: 0xffda1a,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8,
      }),
    );
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = options.ringY ?? 0.03;
    this.meshGroup.add(this.ring);
  }

  setVisible(visible: boolean): void {
    this.active = visible;
    this.passiveDisplay = false;
    this.ring.visible = visible;
    this.meshGroup.visible = visible;
  }

  /** Shows decorative prop geometry without allowing interaction or showing selection ring. */
  setPassiveDisplay(visible: boolean): void {
    this.active = false;
    this.passiveDisplay = visible;
    this.ring.visible = false;
    this.meshGroup.visible = visible;
  }

  setPosition(pos: THREE.Vector3): void {
    this.worldPos.copy(pos);
    this.meshGroup.position.copy(pos);
  }

  getWorldPosition(): THREE.Vector3 {
    return this.worldPos;
  }

  canInteract(): boolean {
    return this.active && !this.passiveDisplay && this.isEligible();
  }

  getPromptText(): string {
    const key = `mprop.${this.id}`;
    const translated = i18n.t(key);
    return translated === key ? this.promptText : translated;
  }

  getPriority(): number {
    return this.priority;
  }

  setHighlighted(highlighted: boolean): void {
    const mat = this.ring.material as THREE.MeshBasicMaterial;
    mat.color.setHex(highlighted ? 0x2ecc71 : 0xffda1a);
    this.ring.scale.setScalar(highlighted ? 1.25 : 1.0);
  }

  onInteract(): void {
    if (!this.canInteract()) return;
    this.onTrigger();
  }
}

interface TippingBox {
  colliderId: string;
  mesh: THREE.Mesh;
  triggerX: number;
  triggerZ: number;
  tipped: boolean;
  animProgress: number;
  fallDirX: number;
  fallDirZ: number;
}

const M1_ACTIVITY_START = new THREE.Vector3(22.8, 0, -19.2);
const M1_ACTIVITY_END = new THREE.Vector3(22.8, 0, -25.8);
const CART_LOOP_SPEED = 5.6;
const CART_BRAKE_DECEL = 7.2;
const CART_HALF_EXTENTS = new THREE.Vector3(0.72, 0.72, 0.98);
const CART_COLLISION_IGNORE_IDS = [
  'm2-cart-col',
  'm2-tipbox-0',
  'm2-tipbox-1',
  'm2-tipbox-2',
  'm2-tipbox-3',
] as const;
const FORKLIFT_LOOP_SPEED = 6.8;
const FORKLIFT_BRAKE_DECEL = 5.8;

/**
 * Manages all scripted 3D props, live CAM 04 Warehouse motion, physical moving cart/forklift
 * colliders, tipping warehouse boxes, and mission-scoped interactables for Missions 01-04.
 */
export class MissionPropsController {
  readonly group = new THREE.Group();
  private readonly missions: MissionManager;
  private readonly collision: CollisionManager;
  private readonly progression: WorldProgressionManager;
  private lastProgressionSig = '';

  // M01 props + live Aisle 02 rolling anomaly visible on CAM 04
  private readonly radioProp: SimpleMissionProp;
  private readonly warehouseClueProp: SimpleMissionProp;
  private readonly m1ActivityGroup: THREE.Group;
  private readonly m1BeaconMat: THREE.MeshStandardMaterial;
  private m1ActivityForward = true;
  private m1ActivityHalted = false;
  private m1ActivityCleared = false;
  private readonly shootableTargets: ShootableTarget[] = [];
  private readonly m4Cones: Array<{ mesh: THREE.Group; basePos: THREE.Vector3; tipped: boolean; tilt: number }> = [];

  // M02 scripted cart & tipping boxes (routed along clear Warehouse aisles between racks & forklifts)
  private readonly runawayCartProp: SimpleMissionProp;
  private readonly cartClipboardProp: SimpleMissionProp;
  private readonly cartWaypoints = [
    new THREE.Vector3(18.5, 0, -16.8),
    new THREE.Vector3(18.5, 0, -36.2),
    new THREE.Vector3(28.6, 0, -36.2),
    new THREE.Vector3(28.6, 0, -16.8),
  ];
  private cartWaypointIdx = 1;
  private cartState: 'idle' | 'moving' | 'braking' | 'halted' = 'idle';
  private cartSpeed = 0;
  private cartHeading = new THREE.Vector3(0, 0, -1);
  private cartTravelDist = 0;
  private readonly tippingBoxes: TippingBox[] = [];

  // M03 props
  private readonly watchBoxClueProp: SimpleMissionProp;
  private readonly missingWatchProp: SimpleMissionProp;

  // M04 scripted forklift & emergency switch
  private readonly forkliftGroup: THREE.Group;
  private readonly forkliftBeaconMat: THREE.MeshStandardMaterial;
  private readonly forkliftInspectProp: SimpleMissionProp;
  private readonly emergencySwitchProp: SimpleMissionProp;
  private readonly forkliftLoop = [
    new THREE.Vector3(13.8, 0, -16.8),
    new THREE.Vector3(13.8, 0, -35.5),
    new THREE.Vector3(24.4, 0, -35.5),
    new THREE.Vector3(24.4, 0, -16.8),
  ];
  private forkliftWpIdx = 1;
  private forkliftState: 'idle' | 'running' | 'braking' | 'stopped' = 'idle';
  private forkliftSpeed = 0;
  private forkliftHeading = new THREE.Vector3(0, 0, -1);
  private forkliftTravelDist = 0;
  private beaconTimer = 0;

  // M05 Perfume Heist props, live Yellow-Hoodie Cologne Suspect tail & JPG Le Male pickup animation
  private readonly m5EmptyDisplayProp: SimpleMissionProp;
  private readonly m5TippedCard: THREE.Mesh;
  private readonly m5ScentMotes: THREE.Mesh[] = [];
  private readonly m5ClueBagProp: SimpleMissionProp;
  private readonly m5SuspectRig: NpcModelResult;
  private readonly m5SuspectBag: THREE.Group;
  private readonly m5SuspectConfrontProp: SimpleMissionProp;
  private readonly m5SuspectWaypoints = [
    new THREE.Vector3(18.2, 0, 5.5),
    new THREE.Vector3(18.2, 0, 12.8),
    new THREE.Vector3(19.5, 0, 16.5),
    new THREE.Vector3(23.5, 0, 21.4),
    new THREE.Vector3(28.2, 0, 21.6),
  ];
  private m5SuspectWpIdx = 1;
  private m5SuspectState: 'hidden' | 'tailing' | 'cornered' | 'surrendered' = 'hidden';
  private m5SuspectTravelDist = 0;
  private m5SuspectTooClose = false;
  private m5SuspectWalkPhase = 0;
  private m5BagDropped = false;
  private readonly m5PerfumeBottleProp: SimpleMissionProp;
  private readonly m5BottleRig: PerfumeBottleRig;
  private m5BottleCollected = false;
  private m5PickupAnim = -1;

  // M07 Lunch Break: Stolen Wolt delivery order on the Staff Break Room table
  private readonly m7WoltBagProp: SimpleMissionProp;
  private m7WoltBagChecked = false;

  // M11 Perfume Drawer: permanent control-room dresser, sliding drawer with
  // both emergency bottles, and the spray-scene particle burst.
  private readonly perfumeDrawerProp: SimpleMissionProp;
  private readonly perfumeDrawerSlide: THREE.Group;
  private readonly acquaBottle: THREE.Group;
  private readonly leMaleBottle: THREE.Group;
  private readonly sprayPoints: THREE.Points;
  private readonly sprayVelocities: Float32Array;
  private drawerOpenAmount = 0;
  private drawerOpenTarget = 0;
  private sprayTimer = -1;
  private sprayChoice: 'acqua-di-gio' | 'le-male-le-parfum' | null = null;

  // Kfir's house front door stays locked until the final mission.
  private readonly homeDoorLockProp: SimpleMissionProp;

  constructor(
    palette: MaterialPalette,
    interactions: InteractionManager,
    missions: MissionManager,
    collision: CollisionManager,
    progression?: WorldProgressionManager,
  ) {
    this.group.name = 'MissionPropsGroup';
    this.missions = missions;
    this.collision = collision;
    this.progression = progression ?? new WorldProgressionManager();

    // --- M01: Security Radio on Control Room desk/side ---
    const radioVisual = new THREE.Group();
    const stand = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.72, 0.55), palette.darkNavy);
    stand.position.y = 0.36;
    const radioBody = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.28, 0.1), palette.metalDark);
    radioBody.position.set(0, 0.86, 0);
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.02, 0.24, 6), palette.ikeaYellow);
    antenna.position.set(0.04, 1.08, 0);
    radioVisual.add(stand, radioBody, antenna);

    this.radioProp = new SimpleMissionProp({
      id: 'm1-radio',
      type: 'interact',
      position: WORLD_ANCHORS.controlRoom.m1Radio.position,
      floor: WORLD_ANCHORS.controlRoom.m1Radio.floor,
      promptText: 'PRESS E TO PICK UP RADIO',
      mesh: radioVisual,
      isEligible: () => this.missions.getActiveObjective()?.id === 'm1-pickup-radio',
      onTrigger: () => {
        this.radioProp.setVisible(false);
        this.missions.notifyInteract('m1-radio');
      },
    });

    // --- M01: Warehouse Aisle 02 Clue ---
    const clueVisual = new THREE.Group();
    const boxA = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.45, 0.6), palette.boxLabel);
    boxA.position.set(-0.2, 0.225, 0);
    boxA.rotation.y = 0.35;
    const boxB = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.35, 0.55), palette.cardboard);
    boxB.position.set(0.32, 0.175, 0.15);
    boxB.rotation.z = 0.2;
    clueVisual.add(boxA, boxB);

    this.warehouseClueProp = new SimpleMissionProp({
      id: 'm1-warehouse-clue',
      type: 'interact',
      position: WORLD_ANCHORS.warehouse.m1Clue.position,
      floor: WORLD_ANCHORS.warehouse.m1Clue.floor,
      promptText: 'PRESS E TO INVESTIGATE SCATTERED BOXES',
      mesh: clueVisual,
      isEligible: () => this.missions.getActiveObjective()?.id === 'm1-investigate-clue',
      onTrigger: () => {
        this.m1ActivityCleared = true;
        this.m1ActivityGroup.visible = false;
        this.warehouseClueProp.setVisible(false);
        this.missions.notifyInteract('m1-warehouse-clue');
      },
    });

    // Live rolling Aisle 02 anomaly visible on CAM 04 throughout Mission 01
    this.m1ActivityGroup = createFlatbedCart(palette).group;
    this.m1ActivityGroup.scale.setScalar(1.15);
    this.m1ActivityGroup.position.copy(M1_ACTIVITY_START);
    const strayCargo = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.72, 0.9), palette.ikeaBlue);
    strayCargo.position.set(0, 1.05, 0);
    this.m1BeaconMat = new THREE.MeshStandardMaterial({
      color: 0xffaa00,
      emissive: 0xff8800,
      emissiveIntensity: 1.1,
      roughness: 0.3,
    });
    const m1Beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.13, 0.2, 8),
      this.m1BeaconMat,
    );
    m1Beacon.position.set(0, 1.52, 0);
    this.m1ActivityGroup.add(strayCargo, m1Beacon);
    this.group.add(this.m1ActivityGroup);
    this.collision.addOrientedBox(
      'm1-cart-col',
      new THREE.Vector3(M1_ACTIVITY_START.x, 0.7, M1_ACTIVITY_START.z),
      new THREE.Vector3(0.68, 0.7, 0.92),
      0,
      false,
    );
    this.collision.setColliderEnabled('m1-cart-col', false);

    // --- M02: Runaway Furniture Cart + Orange Shootable Wheel-Brake Latch + Tipping Boxes + Clipboard ---
    const cartMesh = createFlatbedCart(palette).group;
    cartMesh.scale.setScalar(1.35);
    const extraBox = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.55, 0.8), palette.ikeaBlue);
    extraBox.position.set(0, 1.15, 0.08);
    const brakeLatchMat = new THREE.MeshStandardMaterial({
      color: 0xff6b00,
      emissive: 0xff4500,
      emissiveIntensity: 0.75,
      roughness: 0.35,
    });
    const brakeLatch = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.26), brakeLatchMat);
    brakeLatch.position.set(0, 0.42, -0.78);
    cartMesh.add(extraBox, brakeLatch);

    this.collision.addOrientedBox(
      'm2-cart-col',
      new THREE.Vector3(this.cartWaypoints[0].x, 0.72, this.cartWaypoints[0].z),
      new THREE.Vector3(0.75, 0.72, 1.05),
      0,
      false,
    );
    this.collision.setColliderEnabled('m2-cart-col', false);

    this.runawayCartProp = new SimpleMissionProp({
      id: 'm2-runaway-cart',
      type: 'interact',
      position: this.cartWaypoints[0],
      promptText: 'PRESS E TO STOP RUNAWAY CART',
      radius: 3.6,
      colliderIds: ['m2-cart-col'],
      mesh: cartMesh,
      isEligible: () =>
        this.missions.getActiveObjective()?.id === 'm2-stop-cart' &&
        this.cartState === 'moving',
      onTrigger: () => {
        if (this.cartState === 'moving') {
          this.cartState = 'braking';
        }
      },
    });

    const clipMesh = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.04, 0.42), palette.wood);
    board.position.y = 0.35;
    const paper = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.32), palette.white);
    paper.position.y = 0.36;
    clipMesh.add(board, paper);

    this.cartClipboardProp = new SimpleMissionProp({
      id: 'm2-cart-clipboard',
      type: 'interact',
      position: new THREE.Vector3(24.8, 0, -19.5),
      promptText: 'PRESS E TO INSPECT CART CLIPBOARD',
      radius: 3.4,
      colliderIds: ['m2-cart-col'],
      mesh: clipMesh,
      isEligible: () => this.missions.getActiveObjective()?.id === 'm2-investigate-cause',
      onTrigger: () => {
        this.cartClipboardProp.setVisible(false);
        this.missions.notifyInteract('m2-cart-clipboard');
      },
    });

    // 4 Tipping boxes placed beside the clear M02 cart aisle loop with live physical colliders
    const tipConfigs = [
      { x: 17.4, z: -23.0, fx: 0.7, fz: 0.2 },
      { x: 17.4, z: -30.5, fx: 0.7, fz: -0.2 },
      { x: 23.5, z: -35.0, fx: 0.2, fz: -0.7 },
      { x: 29.7, z: -26.0, fx: 0.7, fz: 0.2 },
    ];
    tipConfigs.forEach((cfg, idx) => {
      const colliderId = `m2-tipbox-${idx}`;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.75, 0.75), palette.boxLabel);
      mesh.position.set(cfg.x, 0.375, cfg.z);
      mesh.castShadow = true;
      mesh.visible = false;
      this.group.add(mesh);
      this.collision.addBox(
        colliderId,
        new THREE.Vector3(cfg.x - 0.38, 0, cfg.z - 0.38),
        new THREE.Vector3(cfg.x + 0.38, 0.78, cfg.z + 0.38),
        false,
      );
      this.collision.setColliderEnabled(colliderId, false);
      this.tippingBoxes.push({
        colliderId,
        mesh,
        triggerX: cfg.x,
        triggerZ: cfg.z,
        tipped: false,
        animProgress: 0,
        fallDirX: cfg.fx,
        fallDirZ: cfg.fz,
      });
    });

    // --- M03: Empty Watch Box & Missing Watch ---
    const watchBoxVisual = new THREE.Group();
    const boxBase = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.14, 0.32), palette.darkNavy);
    boxBase.position.y = 0.52;
    const velvet = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.15, 0.24), palette.accentRed);
    velvet.position.y = 0.54;
    watchBoxVisual.add(boxBase, velvet);

    this.watchBoxClueProp = new SimpleMissionProp({
      id: 'm3-watch-box-clue',
      type: 'interact',
      position: WORLD_ANCHORS.showroom.malmWatchBox.position,
      floor: WORLD_ANCHORS.showroom.malmWatchBox.floor,
      promptText: 'PRESS E TO INSPECT EMPTY WATCH BOX',
      mesh: watchBoxVisual,
      isEligible: () => {
        const objId = this.missions.getActiveObjective()?.id;
        return objId === 'm3-gather-clues' || objId === 'm3-inspect-watch-box';
      },
      onTrigger: () => {
        this.watchBoxClueProp.setVisible(false);
        this.missions.notifyInteract('m3-watch-box-clue');
      },
    });

    // Grounded Restaurant tray stand + Swedish meatball napkin beside the 18k Gold Rolex Daytona
    const watchStage = new THREE.Group();
    const trayPedestal = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.76, 0.52), palette.wood);
    trayPedestal.position.y = 0.38;
    const blueTray = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.04, 0.4), palette.ikeaBlue);
    blueTray.position.y = 0.78;
    const napkin = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.015, 0.16), palette.white);
    napkin.position.set(-0.14, 0.805, 0.04);
    const jamCup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.04, 0.05, 8), palette.accentRed);
    jamCup.position.set(-0.14, 0.825, -0.08);
    const watchVisual = createWatchModel('Legendary').group;
    watchVisual.name = 'm3-daytona-spin-group';
    watchVisual.position.set(0.1, 0.9, 0.02);
    watchVisual.scale.setScalar(1.25);
    watchStage.add(trayPedestal, blueTray, napkin, jamCup, watchVisual);

    this.missingWatchProp = new SimpleMissionProp({
      id: 'm3-missing-watch',
      type: 'collect',
      position: WORLD_ANCHORS.restaurant.missingWatch.position,
      floor: WORLD_ANCHORS.restaurant.missingWatch.floor,
      promptText: 'PRESS E TO COLLECT GOLD ROLEX DAYTONA',
      mesh: watchStage,
      isEligible: () => {
        const objId = this.missions.getActiveObjective()?.id;
        return (
          objId === 'm3-gather-clues' ||
          objId === 'm3-inspect-watch-box' ||
          objId === 'm3-find-watch'
        );
      },
      onTrigger: () => {
        this.missingWatchProp.setVisible(false);
        this.missions.notifyInteract('m3-missing-watch');
      },
    });

    // --- M04: Runaway Forklift + Red Emergency Stop Switch ---
    this.forkliftGroup = createForklift(palette).group;
    this.forkliftGroup.position.copy(this.forkliftLoop[0]);
    this.forkliftGroup.visible = false;

    this.collision.addOrientedBox(
      'm4-forklift-col',
      new THREE.Vector3(this.forkliftLoop[0].x, 1.05, this.forkliftLoop[0].z),
      new THREE.Vector3(0.82, 1.05, 1.25),
      0,
      false,
    );
    this.collision.setColliderEnabled('m4-forklift-col', false);

    this.forkliftBeaconMat = new THREE.MeshStandardMaterial({
      color: 0xff3b30,
      emissive: 0xff3b30,
      emissiveIntensity: 1.2,
      roughness: 0.3,
    });
    const beacon = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.14, 0.22, 8),
      this.forkliftBeaconMat,
    );
    beacon.position.set(0, 2.22, -0.2);
    this.forkliftGroup.add(beacon);
    this.group.add(this.forkliftGroup);

    const switchVisual = new THREE.Group();
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.36, 1.5, 0.28), palette.ikeaYellow);
    pillar.position.y = 0.75;
    const redButton = new THREE.Mesh(
      new THREE.CylinderGeometry(0.12, 0.12, 0.12, 10),
      palette.accentRed,
    );
    redButton.rotation.x = Math.PI / 2;
    redButton.position.set(0, 1.25, 0.16);
    const fuseBoxMat = new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 0.9,
      roughness: 0.3,
    });
    const fuseBox = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.24), fuseBoxMat);
    fuseBox.position.set(0, 1.72, 0.06);
    switchVisual.add(pillar, redButton, fuseBox);

    // 3 Warehouse caution cones along Forklift #2's loop corners for extra visual chase feedback
    [
      new THREE.Vector3(14.6, 0, -24.5),
      new THREE.Vector3(19.0, 0, -34.7),
      new THREE.Vector3(23.6, 0, -25.5),
    ].forEach((cp) => {
      const cone = createPitchConeMesh();
      cone.position.copy(cp);
      cone.visible = false;
      this.group.add(cone);
      this.m4Cones.push({ mesh: cone, basePos: cp.clone(), tipped: false, tilt: 0 });
    });

    this.emergencySwitchProp = new SimpleMissionProp({
      id: 'm4-emergency-switch',
      type: 'activate_switch',
      position: WORLD_ANCHORS.warehouse.m4EmergencySwitch.position,
      floor: WORLD_ANCHORS.warehouse.m4EmergencySwitch.floor,
      promptText: 'PRESS E TO ACTIVATE EMERGENCY STOP',
      radius: 3.0,
      mesh: switchVisual,
      isEligible: () => this.missions.getActiveObjective()?.id === 'm4-pull-emergency-switch',
      onTrigger: () => {
        this.missions.notifyInteract('m4-emergency-switch');
      },
    });

    const inspectMarkerVisual = new THREE.Mesh(
      new THREE.BoxGeometry(0.4, 0.4, 0.4),
      new THREE.MeshStandardMaterial({
        color: 0x2ecc71,
        emissive: 0x2ecc71,
        emissiveIntensity: 0.5,
      }),
    );
    inspectMarkerVisual.position.y = 1.6;
    inspectMarkerVisual.visible = false;

    this.forkliftInspectProp = new SimpleMissionProp({
      id: 'm4-forklift-inspect',
      type: 'interact',
      position: new THREE.Vector3(13.8, 0, -31.5),
      promptText: 'PRESS E TO CONFIRM FORKLIFT STOPPED',
      radius: 3.8,
      colliderIds: ['m4-forklift-col'],
      mesh: inspectMarkerVisual,
      isEligible: () =>
        this.missions.getActiveObjective()?.id === 'm4-confirm-stopped' &&
        this.forkliftState === 'stopped',
      onTrigger: () => {
        this.forkliftInspectProp.setVisible(false);
        this.missions.notifyInteract('m4-forklift-inspect');
      },
    });

    // --- M05: The Perfume Heist (Empty Display, Clue Bag, JPG Le Male Le Parfum) ---
    const displayVisual = new THREE.Group();
    const pedBase = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.0, 0.9), palette.darkNavy);
    pedBase.position.y = 0.5;
    const goldTrim = new THREE.Mesh(new THREE.BoxGeometry(0.94, 0.08, 0.94), palette.gold);
    goldTrim.position.y = 1.02;
    const velvetPad = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 0.36), palette.accentRed);
    velvetPad.position.y = 1.07;
    const tippedCard = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.02, 0.16), palette.white);
    tippedCard.position.set(0.28, 1.07, 0.18);
    tippedCard.rotation.y = 0.45;
    this.m5TippedCard = tippedCard;
    displayVisual.add(pedBase, goldTrim, velvetPad, tippedCard);

    const moteMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.62,
    });
    for (let i = 0; i < 6; i++) {
      const mote = new THREE.Mesh(new THREE.OctahedronGeometry(0.045, 0), moteMat);
      mote.position.set(Math.cos(i * 1.05) * 0.22, 1.2 + (i % 3) * 0.18, Math.sin(i * 1.05) * 0.22);
      displayVisual.add(mote);
      this.m5ScentMotes.push(mote);
    }

    this.m5EmptyDisplayProp = new SimpleMissionProp({
      id: 'm5-empty-display',
      type: 'interact',
      position: WORLD_ANCHORS.showroom.m5EmptyDisplay.position,
      floor: WORLD_ANCHORS.showroom.m5EmptyDisplay.floor,
      promptText: 'PRESS E TO INSPECT EMPTY DISPLAY',
      radius: 2.8,
      mesh: displayVisual,
      isEligible: () => this.missions.getActiveObjective()?.id === 'm5-inspect-display',
      onTrigger: () => {
        this.missions.notifyInteract('m5-empty-display');
      },
    });

    const bagVisual = new THREE.Group();
    const bagBody = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.48, 0.34), palette.ikeaBlue);
    bagBody.position.y = 0.24;
    const bagStrap = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.06, 0.06), palette.ikeaYellow);
    bagStrap.position.set(0, 0.5, 0.14);
    const clueNote = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.02, 0.2), palette.white);
    clueNote.position.set(0.32, 0.02, 0.24);
    clueNote.rotation.y = -0.35;
    bagVisual.add(bagBody, bagStrap, clueNote);

    this.m5ClueBagProp = new SimpleMissionProp({
      id: 'm5-clue-bag',
      type: 'interact',
      position: WORLD_ANCHORS.checkout.bagClue.position,
      floor: WORLD_ANCHORS.checkout.bagClue.floor,
      promptText: 'PRESS E TO INSPECT IKEA BAG',
      radius: 2.8,
      mesh: bagVisual,
      isEligible: () => {
        const objId = this.missions.getActiveObjective()?.id;
        return objId === 'm5-tail-suspect' || objId === 'm5-inspect-bag-clue';
      },
      onTrigger: () => {
        this.m5ClueBagProp.setVisible(false);
        this.missions.notifyInteract('m5-clue-bag');
      },
    });

    // Articulated Yellow-Hoodie Cologne Suspect for live discreet Floor 1 tailing & confrontation
    this.m5SuspectRig = createNpcModel(palette, {
      skinColor: 0xe5b899,
      hairColor: 0x1c1917,
      shirtColor: 0xfacc15,
      pantsColor: 0x1e293b,
      casual: true,
    });
    this.m5SuspectBag = new THREE.Group();
    const miniBag = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.28, 0.18), palette.ikeaBlue);
    miniBag.position.set(0, -0.52, 0.06);
    this.m5SuspectBag.add(miniBag);
    this.m5SuspectRig.leftArm.add(this.m5SuspectBag);

    this.m5SuspectConfrontProp = new SimpleMissionProp({
      id: 'm5-suspect-confront',
      type: 'interact',
      position: this.m5SuspectWaypoints[0],
      floor: 1,
      promptText: 'PRESS E TO CONFRONT COLOGNE SUSPECT',
      radius: 3.1,
      mesh: this.m5SuspectRig.root,
      isEligible: () =>
        this.m5SuspectState === 'cornered' &&
        this.missions.getActiveObjective()?.id === 'm5-inspect-bag-clue',
      onTrigger: () => {
        this.m5SuspectState = 'surrendered';
        this.m5SuspectConfrontProp.setPassiveDisplay(true);
        this.missions.notifyInteract('m5-suspect-confront');
      },
    });

    const bottleStage = new THREE.Group();
    const stashCrate = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.46, 0.65), palette.wood);
    stashCrate.position.y = 0.23;
    this.m5BottleRig = createJpgLeMaleBottle();
    this.m5BottleRig.group.position.y = 0.52;
    this.m5BottleRig.group.scale.setScalar(1.25);
    bottleStage.add(stashCrate, this.m5BottleRig.group);

    this.m5PerfumeBottleProp = new SimpleMissionProp({
      id: 'm5-jpg-le-male-bottle',
      type: 'collect',
      position: WORLD_ANCHORS.checkout.jpgLeMale.position,
      floor: WORLD_ANCHORS.checkout.jpgLeMale.floor,
      promptText: 'PRESS E TO COLLECT JPG LE MALE LE PARFUM',
      radius: 2.9,
      mesh: bottleStage,
      isEligible: () =>
        !this.m5BottleCollected &&
        this.missions.getActiveObjective()?.id === 'm5-recover-perfume',
      onTrigger: () => {
        if (this.m5BottleCollected) return;
        this.m5BottleCollected = true;
        this.m5PickupAnim = 0;
        this.missions.notifyInteract('m5-jpg-le-male-bottle');
      },
    });

    // --- M07 Lunch Break: Stolen Wolt Order on the upstairs staff break table ---
    // WORLD_ANCHORS.floor3.woltOrder sits at tabletop height (12.15), so keep prop flush on top.
    const woltStage = new THREE.Group();
    const woltGroup = new THREE.Group();
    woltGroup.position.y = 0.005;

    const woltBlueMat = new THREE.MeshStandardMaterial({ color: 0x009de0, roughness: 0.65 });
    const woltDarkBlueMat = new THREE.MeshStandardMaterial({ color: 0x007ab8, roughness: 0.75 });
    const boxCreamMat = new THREE.MeshStandardMaterial({ color: 0xf4efe4, roughness: 0.8 });
    const darkInteriorMat = new THREE.MeshStandardMaterial({ color: 0x3b2f28, roughness: 0.9 });
    const fryGoldMat = new THREE.MeshStandardMaterial({ color: 0xe8b84b, roughness: 0.6 });
    const dipSauceMat = new THREE.MeshStandardMaterial({ color: 0xd9483b, roughness: 0.55 });

    // Light-blue Wolt delivery bag with open crumpled cuff & "KFIR" white receipt strip
    const woltBagGroup = new THREE.Group();
    woltBagGroup.position.set(-0.2, 0, -0.02);
    woltBagGroup.rotation.y = 0.24;
    const woltBagBody = new THREE.Mesh(new THREE.BoxGeometry(0.30, 0.30, 0.19), woltBlueMat);
    woltBagBody.position.y = 0.15;
    const woltBagInterior = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.04, 0.14),
      woltDarkBlueMat,
    );
    woltBagInterior.position.y = 0.295;
    const bagCuffL = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.04, 0.03), woltBlueMat);
    bagCuffL.position.set(0, 0.31, 0.095);
    bagCuffL.rotation.x = 0.35;
    const bagCuffR = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.04, 0.03), woltBlueMat);
    bagCuffR.position.set(0, 0.31, -0.095);
    bagCuffR.rotation.x = -0.35;
    const receiptSlip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.012), palette.white);
    receiptSlip.position.set(0.02, 0.17, 0.098);
    receiptSlip.rotation.z = -0.06;
    const inkStripe1 = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.014, 0.006), darkInteriorMat);
    inkStripe1.position.set(0.02, 0.20, 0.104);
    const inkStripe2 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.010, 0.006), woltDarkBlueMat);
    inkStripe2.position.set(0.01, 0.17, 0.104);
    woltBagGroup.add(
      woltBagBody,
      woltBagInterior,
      bagCuffL,
      bagCuffR,
      receiptSlip,
      inkStripe1,
      inkStripe2,
    );

    // Opened empty takeout box with three leftover cold fries
    const takeoutGroup = new THREE.Group();
    takeoutGroup.position.set(0.22, 0, 0.08);
    takeoutGroup.rotation.y = -0.32;
    const woltBoxBase = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.065, 0.20), boxCreamMat);
    woltBoxBase.position.y = 0.0325;
    const boxHollow = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.015, 0.16), darkInteriorMat);
    boxHollow.position.y = 0.062;
    const boxLid = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.016, 0.20), boxCreamMat);
    boxLid.position.set(0, 0.14, -0.14);
    boxLid.rotation.x = -Math.PI * 0.42;
    const fry1 = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.016, 0.016), fryGoldMat);
    fry1.position.set(-0.04, 0.074, 0.02);
    fry1.rotation.y = 0.4;
    const fry2 = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.016, 0.016), fryGoldMat);
    fry2.position.set(0.05, 0.074, -0.02);
    fry2.rotation.y = -0.5;
    const fry3 = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.016, 0.016), fryGoldMat);
    fry3.position.set(0.11, 0.008, 0.13);
    fry3.rotation.y = 0.85;
    takeoutGroup.add(woltBoxBase, boxHollow, boxLid, fry1, fry2, fry3);

    // Crumpled white napkin & tipped dip cup
    const woltNapkin = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.024, 0.10), palette.white);
    woltNapkin.position.set(0.03, 0.012, -0.16);
    woltNapkin.rotation.y = 0.6;
    const dipCup = new THREE.Mesh(
      new THREE.CylinderGeometry(0.032, 0.026, 0.045, 8),
      palette.white,
    );
    dipCup.position.set(0.25, 0.028, -0.15);
    dipCup.rotation.z = Math.PI * 0.48;
    const dipSmudge = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.006, 0.05), dipSauceMat);
    dipSmudge.position.set(0.30, 0.003, -0.15);

    woltGroup.add(woltBagGroup, takeoutGroup, woltNapkin, dipCup, dipSmudge);
    woltStage.add(woltGroup);

    this.m7WoltBagProp = new SimpleMissionProp({
      id: 'm7-wolt-bag',
      type: 'interact',
      position: WORLD_ANCHORS.floor3.woltOrder.position,
      floor: WORLD_ANCHORS.floor3.woltOrder.floor,
      promptText: 'PRESS E TO CHECK YOUR WOLT ORDER',
      radius: 2.9,
      priority: 1.8,
      ringY: 0.015,
      colliderIds: ['f3-break-table'],
      mesh: woltStage,
      isEligible: () => {
        const objId = this.missions.getActiveObjective()?.id;
        return (
          this.missions.getActiveMission()?.id === 'mission-07' &&
          !this.m7WoltBagChecked &&
          (objId === 'm7-return-control' || objId === 'm7-check-wolt')
        );
      },
      onTrigger: () => {
        if (this.m7WoltBagChecked) return;
        this.m7WoltBagChecked = true;
        this.m7WoltBagProp.setPassiveDisplay(true);
        this.missions.notifyInteract('m7-wolt-bag');
      },
    });


    // --- M11: Perfume dresser against the control-room west wall ---
    const dresser = new THREE.Group();
    dresser.name = 'PerfumeDresser';
    const dresserBody = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.02, 1.5), palette.wood);
    dresserBody.position.set(-0.55, 0.51, 0);
    dresserBody.castShadow = true;
    dresserBody.receiveShadow = true;
    const dresserTop = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.05, 1.58), palette.darkWood);
    dresserTop.position.set(-0.55, 1.045, 0);
    dresserTop.castShadow = true;
    // Two fixed drawer fronts below the perfume drawer.
    for (const fy of [0.24, 0.52]) {
      const front = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.24, 1.36), palette.darkWood);
      front.position.set(-0.26, fy, 0);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), palette.metalDark);
      knob.position.set(-0.22, fy, 0);
      dresser.add(front, knob);
    }
    dresser.add(dresserBody, dresserTop);

    // Sliding top drawer: front panel + tray + both emergency bottles.
    this.perfumeDrawerSlide = new THREE.Group();
    this.perfumeDrawerSlide.name = 'PerfumeDrawerSlide';
    const drawerFront = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.26, 1.36), palette.darkWood);
    drawerFront.position.set(-0.26, 0.82, 0);
    const drawerKnob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 6), palette.metalDark);
    drawerKnob.position.set(-0.215, 0.82, 0);
    const drawerTray = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.04, 1.3), palette.wood);
    drawerTray.position.set(-0.5, 0.7, 0);
    const drawerBack = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.2, 1.3), palette.wood);
    drawerBack.position.set(-0.72, 0.8, 0);
    this.perfumeDrawerSlide.add(drawerFront, drawerKnob, drawerTray, drawerBack);

    const acquaRig = createPerfumeBottle('acqua-di-gio');
    this.acquaBottle = acquaRig.group;
    this.acquaBottle.scale.setScalar(0.62);
    this.acquaBottle.position.set(-0.5, 0.72, -0.34);
    this.acquaBottle.rotation.y = Math.PI / 2;
    const leMaleRig = createPerfumeBottle('jpg-le-male');
    this.leMaleBottle = leMaleRig.group;
    this.leMaleBottle.scale.setScalar(0.62);
    this.leMaleBottle.position.set(-0.5, 0.72, 0.34);
    this.leMaleBottle.rotation.y = Math.PI / 2;
    this.perfumeDrawerSlide.add(this.acquaBottle, this.leMaleBottle);
    dresser.add(this.perfumeDrawerSlide);

    // Spray burst particles (hidden until a scent is chosen).
    const sprayCount = 90;
    const sprayPositions = new Float32Array(sprayCount * 3);
    this.sprayVelocities = new Float32Array(sprayCount * 3);
    const sprayGeo = new THREE.BufferGeometry();
    sprayGeo.setAttribute('position', new THREE.BufferAttribute(sprayPositions, 3));
    this.sprayPoints = new THREE.Points(
      sprayGeo,
      new THREE.PointsMaterial({
        color: 0xbfefff,
        size: 0.045,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      }),
    );
    this.sprayPoints.visible = false;
    dresser.add(this.sprayPoints);

    this.collision.addBox(
      'perfume-dresser',
      new THREE.Vector3(-6.95, 0, 3.85),
      new THREE.Vector3(-6.35, 1.07, 5.35),
      true,
    );

    this.perfumeDrawerProp = new SimpleMissionProp({
      id: 'm11-perfume-drawer',
      type: 'interact',
      position: WORLD_ANCHORS.controlRoom.perfumeDrawer.position,
      floor: WORLD_ANCHORS.controlRoom.perfumeDrawer.floor,
      promptText: '[E] Open the perfume drawer',
      radius: 2.6,
      priority: 1.8,
      ringY: 0.03,
      colliderIds: ['perfume-dresser'],
      mesh: dresser,
      isEligible: () =>
        this.missions.getActiveMission()?.id === 'mission-11' &&
        this.missions.getActiveObjective()?.id === 'm11-open-drawer',
      onTrigger: () => {
        this.drawerOpenTarget = 1;
        this.missions.notifyInteract('m11-perfume-drawer');
      },
    });

    // --- Home front door lock (entry only in the final mission/ending) ---
    this.homeDoorLockProp = new SimpleMissionProp({
      id: 'home-front-door-lock',
      type: 'interact',
      position: WORLD_ANCHORS.home.frontDoor.position,
      floor: 1,
      promptText: '[E] Try the front door',
      radius: 2.4,
      priority: 1.6,
      ringY: 0.1,
      mesh: new THREE.Group(),
      isEligible: () => this.missions.getActiveMission()?.id !== 'mission-09',
      onTrigger: () => {
        sfx.playDoorLock();
        this.missions.notifyInteract('home-front-door-lock');
      },
    });

    const allProps = [
      this.radioProp,
      this.warehouseClueProp,
      this.runawayCartProp,
      this.cartClipboardProp,
      this.watchBoxClueProp,
      this.missingWatchProp,
      this.emergencySwitchProp,
      this.forkliftInspectProp,
      this.m5EmptyDisplayProp,
      this.m5ClueBagProp,
      this.m5SuspectConfrontProp,
      this.m5PerfumeBottleProp,
      this.m7WoltBagProp,
      this.perfumeDrawerProp,
      this.homeDoorLockProp,
    ];
    for (const prop of allProps) {
      prop.setVisible(false);
      this.group.add(prop.meshGroup);
      interactions.register(prop);
    }

    this.registerProgressionRules();
    this.registerShootableTargets();
  }

  getShootableTargets(): readonly ShootableTarget[] {
    return this.shootableTargets;
  }

  private registerShootableTargets(): void {
    // 1. M01 stray rolling pallet cart wheel chock in Aisle 02
    this.shootableTargets.push({
      id: 'm1-stray-cart-chock',
      radius: 0.95,
      height: 1.4,
      isShootable: () =>
        this.m1ActivityGroup.visible && !this.m1ActivityHalted && !this.m1ActivityCleared,
      getWorldCenter: () =>
        new THREE.Vector3(
          this.m1ActivityGroup.position.x,
          0.7,
          this.m1ActivityGroup.position.z,
        ),
      onShotHit: () => {
        this.m1ActivityHalted = true;
        this.m1BeaconMat.color.setHex(0x2ecc71);
        this.m1BeaconMat.emissive.setHex(0x2ecc71);
        this.warehouseClueProp.setPosition(
          new THREE.Vector3(
            this.m1ActivityGroup.position.x,
            0,
            this.m1ActivityGroup.position.z + 0.85,
          ),
        );
        return { notice: i18n.t('m1.shotChock') };
      },
    });

    // 2. M02 runaway furniture cart jammed orange brake latch
    this.shootableTargets.push({
      id: 'm2-runaway-cart-latch',
      radius: 1.05,
      height: 1.45,
      isShootable: () => {
        const objId = this.missions.getActiveObjective()?.id;
        return (
          this.cartState === 'moving' &&
          (objId === 'm2-follow-cart' || objId === 'm2-stop-cart')
        );
      },
      getWorldCenter: () => {
        const p = this.runawayCartProp.getWorldPosition();
        return new THREE.Vector3(p.x, 0.72, p.z);
      },
      onShotHit: () => {
        this.cartState = 'braking';
        this.missions.notifyRangedTargetHit('m2-runaway-cart');
        return { notice: i18n.t('m2.shotLatch') };
      },
    });

    // 3. M04 North Wall red emergency power cut-off fuse box
    this.shootableTargets.push({
      id: 'm4-emergency-cutoff',
      radius: 0.68,
      height: 1.9,
      isShootable: () => {
        const objId = this.missions.getActiveObjective()?.id;
        return (
          this.forkliftState === 'running' &&
          (objId === 'm4-follow-forklift' || objId === 'm4-pull-emergency-switch')
        );
      },
      getWorldCenter: () => {
        const p = WORLD_ANCHORS.warehouse.m4EmergencySwitch.position;
        return new THREE.Vector3(p.x, 0.95, p.z);
      },
      onShotHit: () => {
        this.missions.notifyRangedTargetHit('m4-emergency-switch');
        return { notice: i18n.t('m4.shotCutoff') };
      },
    });

    // 4. M05 Yellow-Hoodie Cologne Suspect non-lethal firearm warning / apprehension
    this.shootableTargets.push({
      id: 'm5-suspect-target',
      radius: 0.55,
      height: 1.75,
      isShootable: () =>
        this.m5SuspectState === 'tailing' || this.m5SuspectState === 'cornered',
      getWorldCenter: () => {
        const p = this.m5SuspectConfrontProp.getWorldPosition();
        return new THREE.Vector3(p.x, 0.88, p.z);
      },
      onShotHit: () => {
        this.m5SuspectState = 'surrendered';
        this.m5BagDropped = true;
        this.m5SuspectBag.visible = false;
        this.m5SuspectConfrontProp.setPassiveDisplay(true);
        this.missions.notifyRangedTargetHit('m5-suspect-confront');
        return { notice: i18n.t('m5.shotSurrender') };
      },
    });
  }

  getProgression(): WorldProgressionManager {
    return this.progression;
  }

  /** Resets all mutable prop/actor/collider states so direct test launches or restarts never carry stale state. */
  resetRuntimeState(): void {
    this.m1ActivityForward = true;
    this.m1ActivityHalted = false;
    this.m1ActivityCleared = false;
    this.m1ActivityGroup.position.copy(M1_ACTIVITY_START);
    this.m1ActivityGroup.rotation.set(0, 0, 0);
    this.m1BeaconMat.color.setHex(0xffaa00);
    this.m1BeaconMat.emissive.setHex(0xff8800);
    this.m1BeaconMat.emissiveIntensity = 1.1;
    this.collision.setColliderEnabled('m1-cart-col', false);
    this.warehouseClueProp.setPosition(WORLD_ANCHORS.warehouse.m1Clue.position);

    this.cartState = 'idle';
    this.cartSpeed = 0;
    this.cartWaypointIdx = 1;
    this.cartTravelDist = 0;
    this.cartHeading.set(0, 0, -1);
    this.runawayCartProp.setPosition(this.cartWaypoints[0]);
    this.runawayCartProp.meshGroup.rotation.set(0, 0, 0);
    this.collision.setColliderEnabled('m2-cart-col', false);
    for (const tb of this.tippingBoxes) {
      tb.tipped = false;
      tb.animProgress = 0;
      tb.mesh.position.set(tb.triggerX, 0.375, tb.triggerZ);
      tb.mesh.rotation.set(0, 0, 0);
      tb.mesh.visible = false;
      this.collision.setColliderEnabled(tb.colliderId, false);
    }

    this.forkliftState = 'idle';
    this.forkliftSpeed = 0;
    this.forkliftWpIdx = 1;
    this.forkliftTravelDist = 0;
    this.forkliftHeading.set(0, 0, -1);
    this.forkliftGroup.position.copy(this.forkliftLoop[0]);
    this.forkliftGroup.rotation.set(0, 0, 0);
    this.forkliftGroup.visible = false;
    this.forkliftBeaconMat.color.setHex(0xff3b30);
    this.forkliftBeaconMat.emissive.setHex(0xff3b30);
    this.forkliftBeaconMat.emissiveIntensity = 1.2;
    this.collision.setColliderEnabled('m4-forklift-col', false);
    for (const c of this.m4Cones) {
      c.tipped = false;
      c.tilt = 0;
      c.mesh.position.copy(c.basePos);
      c.mesh.rotation.set(0, 0, 0);
      c.mesh.visible = false;
    }

    this.m5SuspectState = 'hidden';
    this.m5SuspectWpIdx = 1;
    this.m5SuspectTravelDist = 0;
    this.m5SuspectTooClose = false;
    this.m5SuspectWalkPhase = 0;
    this.m5BagDropped = false;
    this.m5BottleCollected = false;
    this.m5PickupAnim = -1;
    this.m5SuspectBag.visible = true;
    this.m5SuspectConfrontProp.setPosition(this.m5SuspectWaypoints[0]);
    this.m5SuspectRig.root.rotation.set(0, 0, 0);
    this.m5SuspectRig.hips.position.y = 0.78;
    this.m5SuspectRig.leftArm.rotation.set(0, 0, 0);
    this.m5SuspectRig.rightArm.rotation.set(0, 0, 0);
    this.m5SuspectRig.leftLeg.rotation.set(0, 0, 0);
    this.m5SuspectRig.rightLeg.rotation.set(0, 0, 0);
    this.m5SuspectRig.headGroup.rotation.set(0, 0, 0);
    this.m5BottleRig.group.position.set(0, 0.52, 0);
    this.m5BottleRig.group.rotation.set(0, 0, 0);
    this.m5BottleRig.group.scale.setScalar(1.25);
    this.m7WoltBagChecked = false;
    this.drawerOpenAmount = 0;
    this.drawerOpenTarget = 0;
    this.sprayTimer = -1;
    this.sprayChoice = null;
    this.sprayPoints.visible = false;
    this.perfumeDrawerSlide.position.x = 0;
    this.acquaBottle.position.set(-0.5, 0.72, -0.34);
    this.acquaBottle.rotation.set(0, Math.PI / 2, 0);
    this.leMaleBottle.position.set(-0.5, 0.72, 0.34);
    this.leMaleBottle.rotation.set(0, Math.PI / 2, 0);

    this.lastProgressionSig = '';
    this.progression.clearFlags();
    this.update(0);
  }

  private registerProgressionRules(): void {
    this.progression.registerRule('m1-props', (state: WorldProgressionState) => {
      const m1 = state.activeMissionId === 'mission-01';
      this.radioProp.setVisible(m1 && state.activeObjectiveId === 'm1-pickup-radio');
      this.warehouseClueProp.setVisible(m1 && state.activeObjectiveId === 'm1-investigate-clue');
      const showM1Cart = m1 && !this.m1ActivityCleared;
      this.m1ActivityGroup.visible = showM1Cart;
      this.collision.setColliderEnabled('m1-cart-col', showM1Cart);
    });

    this.progression.registerRule('m2-props', (state: WorldProgressionState) => {
      if (state.activeMissionId !== 'mission-02') {
        this.runawayCartProp.setVisible(false);
        this.cartClipboardProp.setVisible(false);
        this.collision.setColliderEnabled('m2-cart-col', false);
        for (const tb of this.tippingBoxes) {
          tb.mesh.visible = false;
          this.collision.setColliderEnabled(tb.colliderId, false);
        }
      } else {
        this.cartClipboardProp.setVisible(state.activeObjectiveId === 'm2-investigate-cause');
      }
    });

    this.progression.registerRule('m3-props', (state: WorldProgressionState) => {
      const m3 = state.activeMissionId === 'mission-03';
      const objId = state.activeObjectiveId;
      this.watchBoxClueProp.setVisible(
        m3 && (objId === 'm3-gather-clues' || objId === 'm3-inspect-watch-box'),
      );
      this.missingWatchProp.setVisible(
        m3 &&
          (objId === 'm3-gather-clues' ||
            objId === 'm3-inspect-watch-box' ||
            objId === 'm3-find-watch'),
      );
    });

    this.progression.registerRule('m4-forklift', (state: WorldProgressionState) => {
      const m4 = state.activeMissionId === 'mission-04';
      const m4Done = state.completedMissions.has('mission-04');
      for (const c of this.m4Cones) {
        c.mesh.visible = m4;
      }
      if (m4) {
        this.emergencySwitchProp.setVisible(true);
      } else if (m4Done) {
        // Emergency stop switch and deactivated Forklift #2 remain visibly secured in the Warehouse
        this.emergencySwitchProp.setPassiveDisplay(true);
        this.forkliftInspectProp.setVisible(false);
        if (this.isInsideBallNoStopZone(this.forkliftGroup.position)) {
          this.forkliftState = 'braking';
          this.forkliftSpeed = Math.max(this.forkliftSpeed, 2.8);
          if (this.forkliftHeading.lengthSq() < 0.01) {
            this.forkliftHeading.set(-1, 0, 0);
          }
        } else {
          this.forkliftState = 'stopped';
        }
        this.forkliftBeaconMat.color.setHex(0x2ecc71);
        this.forkliftBeaconMat.emissive.setHex(0x2ecc71);
        this.forkliftBeaconMat.emissiveIntensity = 0.8;
        this.forkliftGroup.visible = true;
        this.collision.setColliderEnabled('m4-forklift-col', true);
      } else {
        this.emergencySwitchProp.setVisible(false);
        this.forkliftGroup.visible = false;
        this.forkliftInspectProp.setVisible(false);
        this.collision.setColliderEnabled('m4-forklift-col', false);
      }
    });

    this.progression.registerRule('m5-perfume-heist', (state: WorldProgressionState) => {
      const m5 = state.activeMissionId === 'mission-05';
      const m5Done = state.completedMissions.has('mission-05');
      const objId = state.activeObjectiveId;

      if (m5) {
        this.m5TippedCard.visible = true;
        this.m5EmptyDisplayProp.setVisible(
          objId === 'm5-reach-display' ||
            objId === 'm5-inspect-display' ||
            objId === 'm5-interview-witnesses',
        );
      } else if (m5Done) {
        // Display pedestal remains cleanly restored after M05 completes
        this.m5TippedCard.visible = false;
        this.m5EmptyDisplayProp.setPassiveDisplay(true);
      } else {
        this.m5EmptyDisplayProp.setVisible(false);
      }

      this.m5ClueBagProp.setVisible(
        m5 &&
          (objId === 'm5-inspect-bag-clue' ||
            (objId === 'm5-tail-suspect' && this.m5BagDropped)),
      );

      if (!m5) {
        this.m5SuspectState = 'hidden';
        this.m5SuspectConfrontProp.setVisible(false);
      } else if (objId === 'm5-tail-suspect') {
        if (this.m5SuspectState === 'hidden') {
          this.startM5SuspectTail();
        }
        this.m5SuspectConfrontProp.setPassiveDisplay(true);
      } else if (objId === 'm5-inspect-bag-clue') {
        if (this.m5SuspectState !== 'surrendered') {
          this.m5SuspectState = 'cornered';
          this.m5SuspectConfrontProp.setPosition(
            this.m5SuspectWaypoints[this.m5SuspectWaypoints.length - 1],
          );
          this.m5SuspectConfrontProp.setVisible(true);
        } else {
          this.m5SuspectConfrontProp.setPassiveDisplay(true);
        }
      } else if (objId === 'm5-recover-perfume' || objId === 'm5-report-back') {
        if (this.m5SuspectState === 'surrendered' || this.m5SuspectState === 'cornered') {
          this.m5SuspectState = 'surrendered';
          this.m5SuspectConfrontProp.setPassiveDisplay(true);
        }
      }
    });

    this.progression.registerRule('m7-lunch-wolt', (state: WorldProgressionState) => {
      const m7 = state.activeMissionId === 'mission-07';
      const objId = state.activeObjectiveId;
      if (
        m7 &&
        !this.m7WoltBagChecked &&
        (objId === 'm7-return-control' || objId === 'm7-check-wolt')
      ) {
        this.m7WoltBagProp.setVisible(true);
      } else if (
        m7 &&
        (this.m7WoltBagChecked || objId === 'm7-reach-kitchen' || objId === 'm7-cook-steak')
      ) {
        this.m7WoltBagProp.setPassiveDisplay(true);
      } else {
        this.m7WoltBagProp.setVisible(false);
      }
    });

    this.progression.registerRule('m11-perfume-drawer', (state: WorldProgressionState) => {
      // The dresser is permanent furniture: interactive only during its
      // objective, passive display otherwise (drawer stays as left).
      if (
        state.activeMissionId === 'mission-11' &&
        state.activeObjectiveId === 'm11-open-drawer'
      ) {
        this.perfumeDrawerProp.setVisible(true);
      } else {
        this.perfumeDrawerProp.setPassiveDisplay(true);
      }
    });

    this.progression.registerRule('home-door-lock', (state: WorldProgressionState) => {
      // Kfir's house cannot be entered before the end: the front door is
      // locked until he is actually driving home in the final mission
      // (or the campaign is complete).
      const unlocked =
        state.completedMissions.has('mission-09') ||
        (state.activeMissionId === 'mission-09' &&
          state.activeObjectiveId === 'm9-drive-home');
      this.collision.setColliderEnabled('home-door-lock', !unlocked);
      this.homeDoorLockProp.setVisible(!unlocked);
    });
  }

  /** Test/inspection helper: is the perfume drawer currently open? */
  isPerfumeDrawerOpen(): boolean {
    return this.drawerOpenAmount > 0.5;
  }

  /** Test/inspection helper: which scent is spraying / was sprayed. */
  getSprayChoice(): 'acqua-di-gio' | 'le-male-le-parfum' | null {
    return this.sprayChoice;
  }

  getDynamicMarkerPosition(obj: MissionObjectiveDef): THREE.Vector3 | null {
    switch (obj.dynamicTargetKey) {
      case 'm2_cart':
        return this.runawayCartProp.getWorldPosition().clone();
      case 'm2_clipboard':
        return this.cartClipboardProp.getWorldPosition().clone();
      case 'm4_forklift':
        return this.forkliftGroup.position.clone();
      case 'm5_suspect':
        return this.m5SuspectConfrontProp.getWorldPosition().clone();
      default:
        return obj.targetPos ?? null;
    }
  }

  getDynamicTravelDistance(key: string): number {
    if (key === 'm2_cart') return this.cartTravelDist;
    if (key === 'm4_forklift') return this.forkliftTravelDist;
    if (key === 'm5_suspect') return this.m5SuspectTravelDist;
    return 0;
  }

  getDynamicStatusText(key: string): string | null {
    if (key !== 'm5_suspect') return null;
    if (this.m5SuspectTooClose) {
      return i18n.t('m5.tailTooClose');
    }
    const pct = Math.min(100, Math.round((this.m5SuspectTravelDist / 10.5) * 100));
    return `${pct}%`;
  }

  private startM5SuspectTail(): void {
    this.m5SuspectState = 'tailing';
    this.m5SuspectWpIdx = 1;
    this.m5SuspectTravelDist = 0;
    this.m5SuspectTooClose = false;
    this.m5BagDropped = false;
    this.m5SuspectBag.visible = true;
    this.m5SuspectConfrontProp.setPosition(this.m5SuspectWaypoints[0]);
    this.m5SuspectConfrontProp.setPassiveDisplay(true);
  }

  handleScriptEvent(eventId: string): void {
    if (eventId.startsWith('m11_perfume_spray:')) {
      const choice = eventId.slice('m11_perfume_spray:'.length);
      if (choice === 'acqua-di-gio' || choice === 'le-male-le-parfum') {
        this.startPerfumeSpray(choice);
      }
      return;
    }
    if (eventId === 'm7_wolt_bag_cutscene') {
      this.m7WoltBagChecked = true;
      this.m7WoltBagProp.setPassiveDisplay(true);
      return;
    }
    if (eventId === 'm2_start_cart') {
      this.cartState = 'moving';
      this.cartSpeed = CART_LOOP_SPEED;
      this.cartTravelDist = 0;
      this.cartWaypointIdx = 1;
      this.runawayCartProp.setPosition(this.cartWaypoints[0]);
      this.runawayCartProp.setVisible(true);
      this.collision.setColliderEnabled('m2-cart-col', true);
      this.collision.updateOrientedBox(
        'm2-cart-col',
        new THREE.Vector3(this.cartWaypoints[0].x, 0.72, this.cartWaypoints[0].z),
        new THREE.Vector3(0.75, 0.72, 1.05),
        0,
      );
      for (const tb of this.tippingBoxes) {
        tb.tipped = false;
        tb.animProgress = 0;
        tb.mesh.position.set(tb.triggerX, 0.375, tb.triggerZ);
        tb.mesh.rotation.set(0, 0, 0);
        tb.mesh.visible = true;
        this.collision.setColliderEnabled(tb.colliderId, true);
        this.collision.updateBox(
          tb.colliderId,
          new THREE.Vector3(tb.triggerX - 0.38, 0, tb.triggerZ - 0.38),
          new THREE.Vector3(tb.triggerX + 0.38, 0.78, tb.triggerZ + 0.38),
        );
      }
      return;
    }

    if (eventId === 'm4_start_forklift') {
      this.forkliftState = 'running';
      this.forkliftSpeed = FORKLIFT_LOOP_SPEED;
      this.forkliftTravelDist = 0;
      this.forkliftWpIdx = 1;
      this.forkliftGroup.position.copy(this.forkliftLoop[0]);
      this.forkliftGroup.visible = true;
      this.forkliftBeaconMat.color.setHex(0xff3b30);
      this.forkliftBeaconMat.emissive.setHex(0xff3b30);
      this.collision.setColliderEnabled('m4-forklift-col', true);
      this.collision.updateOrientedBox(
        'm4-forklift-col',
        new THREE.Vector3(this.forkliftLoop[0].x, 1.05, this.forkliftLoop[0].z),
        new THREE.Vector3(0.82, 1.05, 1.25),
        0,
      );
      for (const c of this.m4Cones) {
        c.tipped = false;
        c.tilt = 0;
        c.mesh.position.copy(c.basePos);
        c.mesh.rotation.set(0, 0, 0);
        c.mesh.visible = true;
      }
      this.progression.setFlag('m4_start_forklift', true);
      return;
    }

    if (eventId === 'm4_stop_forklift') {
      // Decelerate smoothly from current world position instead of teleporting
      if (this.forkliftState === 'running') {
        this.forkliftState = 'braking';
      }
      this.forkliftBeaconMat.color.setHex(0x2ecc71);
      this.forkliftBeaconMat.emissive.setHex(0x2ecc71);
      this.forkliftBeaconMat.emissiveIntensity = 1.0;
      this.progression.setFlag('m4_stop_forklift', true);
      return;
    }

    if (eventId === 'm5_start_tail') {
      this.startM5SuspectTail();
    }
  }

  private startPerfumeSpray(choice: 'acqua-di-gio' | 'le-male-le-parfum'): void {
    this.sprayChoice = choice;
    this.drawerOpenTarget = 1;
    this.sprayTimer = 0;
    sfx.playPerfumeSpray();
    const bottle = choice === 'acqua-di-gio' ? this.acquaBottle : this.leMaleBottle;
    const origin = new THREE.Vector3(
      bottle.position.x + 0.05,
      bottle.position.y + 0.38,
      bottle.position.z,
    );
    const positions = this.sprayPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < positions.count; i++) {
      positions.setXYZ(i, origin.x, origin.y, origin.z);
      const spread = 0.55;
      this.sprayVelocities[i * 3] = 0.9 + Math.random() * 0.9;
      this.sprayVelocities[i * 3 + 1] = (Math.random() - 0.25) * spread;
      this.sprayVelocities[i * 3 + 2] = (Math.random() - 0.5) * spread;
    }
    positions.needsUpdate = true;
    (this.sprayPoints.material as THREE.PointsMaterial).color.setHex(
      choice === 'acqua-di-gio' ? 0x9be8e0 : 0xffd98a,
    );
    this.sprayPoints.visible = true;
  }

  private updatePerfumeDrawer(dt: number): void {
    // Drawer slide easing.
    const diff = this.drawerOpenTarget - this.drawerOpenAmount;
    if (Math.abs(diff) > 0.001) {
      this.drawerOpenAmount += diff * Math.min(1, dt * 5);
      this.perfumeDrawerSlide.position.x = this.drawerOpenAmount * 0.38;
    }
    if (this.sprayTimer < 0) return;
    this.sprayTimer += dt;
    const t = this.sprayTimer;
    const bottle =
      this.sprayChoice === 'acqua-di-gio' ? this.acquaBottle : this.leMaleBottle;
    if (bottle) {
      const lift = Math.sin(Math.min(1, t / 1.4) * Math.PI);
      bottle.position.y = 0.72 + lift * 0.34;
      bottle.rotation.z = -lift * 0.5;
    }
    const positions = this.sprayPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < positions.count; i++) {
      positions.setXYZ(
        i,
        positions.getX(i) + this.sprayVelocities[i * 3] * dt,
        positions.getY(i) + this.sprayVelocities[i * 3 + 1] * dt,
        positions.getZ(i) + this.sprayVelocities[i * 3 + 2] * dt,
      );
    }
    positions.needsUpdate = true;
    (this.sprayPoints.material as THREE.PointsMaterial).opacity = Math.max(
      0,
      0.85 * (1 - t / 1.4),
    );
    if (t >= 1.4) {
      this.sprayTimer = -1;
      this.sprayPoints.visible = false;
      if (bottle) {
        bottle.position.y = 0.72;
        bottle.rotation.z = 0;
      }
    }
  }

  update(dt: number, playerPos?: THREE.Vector3): void {
    const activeMission = this.missions.getActiveMission();
    const activeObj = this.missions.getActiveObjective();
    const snap = this.missions.getSnapshot();
    const mId = activeMission?.id ?? null;
    const objId = activeObj?.id ?? null;

    const sig = `${mId ?? ''}|${objId ?? ''}|${snap.completedMissions.join(',')}|${this.m1ActivityCleared}`;
    if (sig !== this.lastProgressionSig) {
      this.lastProgressionSig = sig;
      this.progression.sync(mId, objId, snap.completedMissions);
    }
    this.updatePerfumeDrawer(dt);

    if (this.m1ActivityGroup.visible && !this.m1ActivityHalted) {
      const target = this.m1ActivityForward ? M1_ACTIVITY_END : M1_ACTIVITY_START;
      const pos = this.m1ActivityGroup.position;
      const dx = target.x - pos.x;
      const dz = target.z - pos.z;
      const dist = Math.hypot(dx, dz);
      const step = 2.6 * dt;
      if (dist <= step) {
        pos.copy(target);
        this.m1ActivityForward = !this.m1ActivityForward;
      } else {
        const delta = new THREE.Vector3((dx / dist) * step, 0, (dz / dist) * step);
        this.collision.setColliderEnabled('m1-cart-col', false);
        const resolved = this.collision.resolvePlayerMovement(pos, delta, 0.72, 1.4);
        this.collision.setColliderEnabled('m1-cart-col', true);
        pos.set(resolved.position.x, 0, resolved.position.z);
        this.m1ActivityGroup.rotation.y = Math.atan2(dx, dz);
        if (resolved.hitWall) {
          this.m1ActivityForward = !this.m1ActivityForward;
        }
      }
      this.collision.updateOrientedBox(
        'm1-cart-col',
        new THREE.Vector3(pos.x, 0.7, pos.z),
        new THREE.Vector3(0.68, 0.7, 0.92),
        this.m1ActivityGroup.rotation.y,
      );
      this.beaconTimer += dt * 7;
      this.m1BeaconMat.emissiveIntensity = 0.4 + Math.abs(Math.sin(this.beaconTimer)) * 1.1;
    }

    if (this.missingWatchProp.meshGroup.visible) {
      const spinObj = this.missingWatchProp.meshGroup.getObjectByName('m3-daytona-spin-group');
      if (spinObj) {
        spinObj.rotation.y += dt * 2.0;
      }
    }

    if (this.m5EmptyDisplayProp.meshGroup.visible && mId === 'mission-05') {
      const tNow = this.beaconTimer + dt * 2.4;
      this.beaconTimer = tNow;
      this.m5ScentMotes.forEach((mote, idx) => {
        const ang = tNow * 1.5 + idx * 1.05;
        mote.position.set(
          Math.cos(ang) * 0.25,
          1.16 + ((tNow * 0.35 + idx * 0.16) % 0.55),
          Math.sin(ang) * 0.25,
        );
      });
    }

    // Live M05 Yellow-Hoodie Cologne Suspect discreet tail & surrender animation
    if (mId === 'mission-05' && this.m5SuspectState !== 'hidden') {
      const sPos = this.m5SuspectConfrontProp.getWorldPosition().clone();
      if (this.m5SuspectState === 'surrendered') {
        const k = 1 - Math.exp(-14 * dt);
        this.m5SuspectRig.hips.position.y += (0.68 - this.m5SuspectRig.hips.position.y) * k;
        this.m5SuspectRig.leftArm.rotation.x += (-2.65 - this.m5SuspectRig.leftArm.rotation.x) * k;
        this.m5SuspectRig.rightArm.rotation.x += (-2.65 - this.m5SuspectRig.rightArm.rotation.x) * k;
        this.m5SuspectRig.leftLeg.rotation.x += (0 - this.m5SuspectRig.leftLeg.rotation.x) * k;
        this.m5SuspectRig.rightLeg.rotation.x += (0 - this.m5SuspectRig.rightLeg.rotation.x) * k;
      } else if (this.m5SuspectState === 'tailing' && playerPos) {
        const onFloor1 = playerPos.y < 3.0;
        const dist = Math.hypot(playerPos.x - sPos.x, playerPos.z - sPos.z);
        this.m5SuspectTooClose = onFloor1 && dist < 2.35;

        if (onFloor1 && dist >= 2.35 && dist <= 16.5) {
          const wp = this.m5SuspectWaypoints[
            Math.min(this.m5SuspectWpIdx, this.m5SuspectWaypoints.length - 1)
          ];
          const dx = wp.x - sPos.x;
          const dz = wp.z - sPos.z;
          const segDist = Math.hypot(dx, dz);
          const speed = 2.65;
          const step = speed * dt;
          if (segDist <= step + 0.05) {
            this.m5SuspectTravelDist += segDist;
            sPos.copy(wp);
            if (this.m5SuspectWpIdx === 2 && !this.m5BagDropped) {
              this.m5BagDropped = true;
              this.m5SuspectBag.visible = false;
              this.m5ClueBagProp.setVisible(true);
            }
            if (this.m5SuspectWpIdx + 1 < this.m5SuspectWaypoints.length) {
              this.m5SuspectWpIdx += 1;
            }
          } else {
            sPos.x += (dx / segDist) * step;
            sPos.z += (dz / segDist) * step;
            this.m5SuspectTravelDist += step;
            this.m5SuspectRig.root.rotation.y = Math.atan2(dx, dz);
          }
          this.m5SuspectConfrontProp.setPosition(sPos);

          this.m5SuspectWalkPhase += speed * dt * 4.4;
          const sw = Math.sin(this.m5SuspectWalkPhase);
          this.m5SuspectRig.hips.position.y = 0.78 + Math.abs(Math.cos(this.m5SuspectWalkPhase)) * 0.04;
          this.m5SuspectRig.leftLeg.rotation.x = sw * 0.58;
          this.m5SuspectRig.rightLeg.rotation.x = -sw * 0.58;
          this.m5SuspectRig.leftArm.rotation.x = -0.35 - sw * 0.2;
          this.m5SuspectRig.rightArm.rotation.x = sw * 0.45;
          this.m5SuspectRig.headGroup.rotation.y = Math.sin(this.m5SuspectWalkPhase * 0.65) * 0.45;
        } else {
          // Freeze & look innocent if Kfir gets too close or hasn't reached Floor 1 yet
          this.m5SuspectWalkPhase += dt * 2.5;
          this.m5SuspectRig.leftLeg.rotation.x = 0;
          this.m5SuspectRig.rightLeg.rotation.x = 0;
          this.m5SuspectRig.leftArm.rotation.x = this.m5SuspectTooClose ? 0.35 : -0.25;
          this.m5SuspectRig.rightArm.rotation.x = 0.05;
          this.m5SuspectRig.headGroup.rotation.y = Math.sin(this.m5SuspectWalkPhase) * 0.55;
        }
      } else if (this.m5SuspectState === 'cornered') {
        this.m5SuspectWalkPhase += dt * 3.0;
        this.m5SuspectRig.leftLeg.rotation.x = 0;
        this.m5SuspectRig.rightLeg.rotation.x = 0;
        this.m5SuspectRig.leftArm.rotation.x = -0.45;
        this.m5SuspectRig.rightArm.rotation.x = -0.45;
        this.m5SuspectRig.headGroup.rotation.y = Math.sin(this.m5SuspectWalkPhase) * 0.4;
      }
    }

    const showBottle =
      mId === 'mission-05' &&
      ((objId === 'm5-recover-perfume' && !this.m5BottleCollected) ||
        (this.m5PickupAnim >= 0 && this.m5PickupAnim < 0.65));
    this.m5PerfumeBottleProp.setVisible(showBottle);
    if (showBottle) {
      if (this.m5PickupAnim >= 0 && this.m5PickupAnim < 0.65) {
        this.m5PickupAnim += dt;
        const p = Math.min(1, this.m5PickupAnim / 0.65);
        this.m5BottleRig.group.position.y = 0.52 + p * 0.95;
        this.m5BottleRig.group.rotation.y += dt * 11;
        this.m5BottleRig.group.scale.setScalar(1.25 * (1 + p * 0.35));
        for (let i = 0; i < this.m5BottleRig.sparkles.length; i++) {
          const sp = this.m5BottleRig.sparkles[i];
          const ang = (i * Math.PI) / 2 + p * 4;
          sp.position.set(Math.cos(ang) * (0.25 + p * 0.55), 0.35 + p * 0.7, Math.sin(ang) * (0.25 + p * 0.55));
          sp.scale.setScalar(1 - p * 0.8);
        }
      } else {
        this.m5BottleRig.group.rotation.y += dt * 1.4;
        this.m5BottleRig.group.position.y = 0.54 + Math.sin(performance.now() * 0.003) * 0.04;
      }
    }

    // Update M02 runaway cart (resolved against real Warehouse collision geometry + smooth braking)
    if (mId === 'mission-02' && (this.cartState === 'moving' || this.cartState === 'braking')) {
      const pos = this.runawayCartProp.getWorldPosition().clone();
      if (this.cartState === 'moving') {
        const target = this.cartWaypoints[this.cartWaypointIdx];
        const dx = target.x - pos.x;
        const dz = target.z - pos.z;
        const dist = Math.hypot(dx, dz);
        const step = this.cartSpeed * dt;

        if (dist <= step) {
          const desiredDelta = new THREE.Vector3(dx, 0, dz);
          const res = this.collision.resolveVehicleMovement(
            pos,
            desiredDelta,
            CART_HALF_EXTENTS,
            this.runawayCartProp.meshGroup.rotation.y,
            CART_COLLISION_IGNORE_IDS,
          );
          this.cartTravelDist += Math.hypot(res.position.x - pos.x, res.position.z - pos.z);
          pos.copy(res.position);
          this.cartWaypointIdx = (this.cartWaypointIdx + 1) % this.cartWaypoints.length;
        } else {
          this.cartHeading.set(dx / dist, 0, dz / dist);
          const yaw = Math.atan2(dx, dz);
          this.runawayCartProp.meshGroup.rotation.y = yaw;
          const desiredDelta = new THREE.Vector3(
            this.cartHeading.x * step,
            0,
            this.cartHeading.z * step,
          );
          const res = this.collision.resolveVehicleMovement(
            pos,
            desiredDelta,
            CART_HALF_EXTENTS,
            yaw,
            CART_COLLISION_IGNORE_IDS,
          );
          const moved = Math.hypot(res.position.x - pos.x, res.position.z - pos.z);
          this.cartTravelDist += moved;
          pos.copy(res.position);

          // If blocked by an obstacle/wall along current segment, redirect smoothly to next waypoint
          if (res.hitWall && moved < step * 0.25) {
            this.cartWaypointIdx = (this.cartWaypointIdx + 1) % this.cartWaypoints.length;
          }
        }
      } else {
        this.cartSpeed = Math.max(0, this.cartSpeed - CART_BRAKE_DECEL * dt);
        const step = this.cartSpeed * dt;
        const desiredDelta = new THREE.Vector3(
          this.cartHeading.x * step,
          0,
          this.cartHeading.z * step,
        );
        const res = this.collision.resolveVehicleMovement(
          pos,
          desiredDelta,
          CART_HALF_EXTENTS,
          this.runawayCartProp.meshGroup.rotation.y,
          CART_COLLISION_IGNORE_IDS,
        );
        pos.copy(res.position);
        if (res.hitWall) {
          this.cartSpeed = 0;
        }

        if (this.cartSpeed <= 0.05) {
          this.cartSpeed = 0;
          this.cartState = 'halted';
          // Drop clipboard in open floor space verified clear against Warehouse colliders
          const offset = 1.95;
          const candidates = [
            new THREE.Vector3(pos.x - this.cartHeading.z * offset, 0, pos.z + this.cartHeading.x * offset),
            new THREE.Vector3(pos.x + this.cartHeading.z * offset, 0, pos.z - this.cartHeading.x * offset),
            new THREE.Vector3(pos.x - this.cartHeading.x * offset, 0, pos.z - this.cartHeading.z * offset),
            new THREE.Vector3(pos.x + this.cartHeading.x * offset, 0, pos.z + this.cartHeading.z * offset),
          ];
          const zeroDelta = new THREE.Vector3();
          let bestClip = pos.clone();
          let bestScore = -Infinity;
          for (const c of candidates) {
            c.x = THREE.MathUtils.clamp(c.x, 8.4, 33.6);
            c.z = THREE.MathUtils.clamp(c.z, -36.8, -15.4);
            const clearCheck = this.collision.resolvePlayerMovement(c, zeroDelta, 0.45, 1.0);
            const distFromCart = Math.hypot(clearCheck.position.x - pos.x, clearCheck.position.z - pos.z);
            const score = distFromCart - (clearCheck.hitWall ? 5.0 : 0);
            if (score > bestScore) {
              bestScore = score;
              bestClip = clearCheck.position.clone();
            }
          }
          bestClip.y = 0;
          this.cartClipboardProp.setPosition(bestClip);
          this.missions.notifyInteract('m2-runaway-cart');
        }
      }

      this.runawayCartProp.setPosition(pos);
      this.collision.updateOrientedBox(
        'm2-cart-col',
        new THREE.Vector3(pos.x, 0.72, pos.z),
        new THREE.Vector3(0.75, 0.72, 1.05),
        this.runawayCartProp.meshGroup.rotation.y,
      );

      // Tip boxes when cart passes nearby
      for (const tb of this.tippingBoxes) {
        if (!tb.tipped && Math.hypot(pos.x - tb.triggerX, pos.z - tb.triggerZ) < 2.2) {
          tb.tipped = true;
        }
      }
    }

    if (mId === 'mission-02') {
      for (const tb of this.tippingBoxes) {
        if (tb.tipped && tb.animProgress < 1) {
          tb.animProgress = Math.min(1, tb.animProgress + dt * 3.5);
          tb.mesh.position.x = tb.triggerX + tb.fallDirX * tb.animProgress;
          tb.mesh.position.z = tb.triggerZ + tb.fallDirZ * tb.animProgress;
          tb.mesh.rotation.z = tb.animProgress * 1.3;
          this.collision.updateBox(
            tb.colliderId,
            new THREE.Vector3(tb.mesh.position.x - 0.38, 0, tb.mesh.position.z - 0.38),
            new THREE.Vector3(tb.mesh.position.x + 0.38, 0.78, tb.mesh.position.z + 0.38),
          );
        }
      }
    }

    // Update M04 runaway forklift (live OBB collider, reserved ball pickup no-stop zone & smooth braking)
    const activeForkliftMotion =
      (mId === 'mission-04' && (this.forkliftState === 'running' || this.forkliftState === 'braking')) ||
      (this.forkliftState === 'braking' && this.forkliftGroup.visible);

    if (activeForkliftMotion) {
      const pos = this.forkliftGroup.position;
      if (this.forkliftState === 'running') {
        const target = this.forkliftLoop[this.forkliftWpIdx];
        const dx = target.x - pos.x;
        const dz = target.z - pos.z;
        const dist = Math.hypot(dx, dz);
        const step = this.forkliftSpeed * dt;

        if (dist <= step) {
          pos.copy(target);
          this.forkliftTravelDist += dist;
          this.forkliftWpIdx = (this.forkliftWpIdx + 1) % this.forkliftLoop.length;
        } else {
          this.forkliftHeading.set(dx / dist, 0, dz / dist);
          pos.x += this.forkliftHeading.x * step;
          pos.z += this.forkliftHeading.z * step;
          this.forkliftTravelDist += step;
          this.forkliftGroup.rotation.y = Math.atan2(dx, dz);
        }

        this.beaconTimer += dt * 8;
        this.forkliftBeaconMat.emissiveIntensity =
          0.5 + Math.abs(Math.sin(this.beaconTimer)) * 1.4;

        for (const c of this.m4Cones) {
          if (!c.tipped && Math.hypot(pos.x - c.basePos.x, pos.z - c.basePos.z) < 2.2) {
            c.tipped = true;
          }
          if (c.tipped && c.tilt < 1.25) {
            c.tilt = Math.min(1.25, c.tilt + dt * 5.0);
            c.mesh.rotation.z = c.tilt;
            c.mesh.position.x = c.basePos.x + (c.tilt / 1.25) * 0.45;
          }
        }
      } else {
        const insideReservedZone = this.isInsideBallNoStopZone(pos);
        if (insideReservedZone) {
          // Keep rolling along the aisle loop until cleanly outside the Warehouse ball pickup zone
          this.forkliftSpeed = Math.max(this.forkliftSpeed, 2.8);
          if (this.forkliftHeading.lengthSq() < 0.01) {
            this.forkliftHeading.set(-1, 0, 0);
          }
          // Steer onto the next loop segment if braking reaches a loop boundary inside the zone
          if (
            (pos.x <= 14.0 && this.forkliftHeading.x < -0.2) ||
            (pos.x >= 24.2 && this.forkliftHeading.x > 0.2) ||
            (pos.z <= -35.2 && this.forkliftHeading.z < -0.2) ||
            (pos.z >= -17.0 && this.forkliftHeading.z > 0.2)
          ) {
            const nextWp = this.forkliftLoop[this.forkliftWpIdx];
            const wx = nextWp.x - pos.x;
            const wz = nextWp.z - pos.z;
            const wDist = Math.hypot(wx, wz);
            if (wDist > 0.1) {
              this.forkliftHeading.set(wx / wDist, 0, wz / wDist);
              this.forkliftGroup.rotation.y = Math.atan2(wx, wz);
            } else {
              this.forkliftWpIdx = (this.forkliftWpIdx + 1) % this.forkliftLoop.length;
            }
          }
        } else {
          this.forkliftSpeed = Math.max(0, this.forkliftSpeed - FORKLIFT_BRAKE_DECEL * dt);
        }

        const step = this.forkliftSpeed * dt;
        pos.x = THREE.MathUtils.clamp(pos.x + this.forkliftHeading.x * step, 13.6, 24.6);
        pos.z = THREE.MathUtils.clamp(pos.z + this.forkliftHeading.z * step, -35.6, -16.6);

        if (this.forkliftSpeed <= 0.05 && !this.isInsideBallNoStopZone(pos)) {
          this.forkliftSpeed = 0;
          this.forkliftState = 'stopped';
          if (mId === 'mission-04') {
            this.forkliftInspectProp.setPosition(pos.clone());
            this.forkliftInspectProp.setVisible(true);
          }
        }
      }

      this.collision.updateOrientedBox(
        'm4-forklift-col',
        new THREE.Vector3(pos.x, 1.05, pos.z),
        new THREE.Vector3(0.82, 1.05, 1.25),
        this.forkliftGroup.rotation.y,
      );
    }

    // Recovery safeguard: if stopped Forklift #2 is ever inside the reserved ball zone, roll it clear
    if (
      this.forkliftState === 'stopped' &&
      this.forkliftGroup.visible &&
      this.isInsideBallNoStopZone(this.forkliftGroup.position)
    ) {
      this.forkliftState = 'braking';
      this.forkliftSpeed = 2.8;
      this.forkliftHeading.set(-1, 0, 0);
      this.forkliftGroup.rotation.y = Math.atan2(-1, 0);
      this.forkliftInspectProp.setVisible(false);
    }
  }

  private isInsideBallNoStopZone(pos: THREE.Vector3): boolean {
    return (
      Math.hypot(pos.x - WAREHOUSE_BALL_PICKUP_ZONE.x, pos.z - WAREHOUSE_BALL_PICKUP_ZONE.z) <
      WAREHOUSE_BALL_PICKUP_ZONE.noStopRadius
    );
  }

  getForkliftPosition(): THREE.Vector3 {
    return this.forkliftGroup.position.clone();
  }

  getForkliftState(): 'idle' | 'running' | 'braking' | 'stopped' {
    return this.forkliftState;
  }
}
