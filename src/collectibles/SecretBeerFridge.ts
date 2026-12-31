import * as THREE from 'three';
import { sfx } from '../audio/SoundEffects';
import { createBeerModel } from '../assets/collectibles/BeerModel';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from '../interaction/Interactable';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import { FLOOR3_Y } from '../world/EmergencyStairwellBuilder';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import type { BeerCollection } from './BeerCollection';
import type { CollectibleManager } from './CollectibleManager';

export const SECRET_BEER_ID = 'beer-stella-artois';
export const FRIDGE_INTERACTABLE_ID = 'f3-secret-beer-fridge';
export const FRIDGE_COLLIDER_ID = 'f3-secret-beer-fridge-body';

const FRIDGE_WIDTH = 0.96;
const FRIDGE_HEIGHT = 2.04;
const FRIDGE_DEPTH = 0.82;
const DOOR_MAX_ANGLE = -Math.PI * 0.62; // swings outward to the left (-X, +Z), clear of cabinets and walkway
const DOOR_ANIM_SPEED = 2.2;
const SHELF_MID_Y = 1.04;

export interface FridgeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Items the reusable fridge interaction can hold. */
export type FridgeItemId = 'stella' | 'lunch';
/** Stella lifecycle: carried by Kfir -> chilling in fridge -> taken home. */
export type StellaFridgeState = 'carried' | 'in-fridge' | 'taken';

export const STELLA_FRIDGE_STORAGE_KEY = 'kfir_last_shift_stella_in_fridge';
export const FRIDGE_LUNCH_INTERACTABLE_ID = 'fridge-staff-lunch';

function defaultFridgeStorage(): FridgeStorage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
    if (typeof localStorage !== 'undefined') return localStorage;
  } catch { /* storage unavailable */ }
  return null;
}

export interface SecretBeerFridgeOptions {
  position?: THREE.Vector3;
  floor?: FloorId;
  collision?: CollisionManager;
  collectibles: CollectibleManager;
  beers: BeerCollection;
  eventBus: EventBus<GameEvents>;
  /** Injectable storage for the Stella-in-fridge flag (tests). */
  storage?: FridgeStorage | null;
  /** Start with Stella already chilling (tests / restored saves). */
  stellaInFridge?: boolean;
}

/**
 * Interactive slightly worn commercial staff refrigerator in the Floor 3 Service Corridor,
 * concealing the secret fifth collectible beer behind a hinged door and cool interior lighting.
 */
export class SecretBeerFridge {
  readonly group = new THREE.Group();
  readonly doorInteractable: Interactable;
  readonly beerInteractable: Interactable;
  readonly lunchInteractable: Interactable;

  private readonly anchorPos: THREE.Vector3;
  private readonly floor: FloorId;
  private readonly doorPivot = new THREE.Group();
  private readonly beerPivot = new THREE.Group();
  private readonly beerVisualPivot = new THREE.Group();
  private readonly interiorLight: THREE.PointLight;
  private readonly lightLensMat: THREE.MeshStandardMaterial;
  private readonly doorHighlightRing: THREE.Mesh;
  private readonly beerHighlightRing: THREE.Mesh;
  private readonly beerSparkles: THREE.Object3D[];

  private readonly storage: FridgeStorage | null;
  private readonly lunchGroup = new THREE.Group();
  private lunchInFridge = true;
  private stellaInFridge: boolean;
  private targetOpen = false;
  private openProgress = 0;
  private pickupAnimTimer = -1;
  private bobTime = 0;

  constructor(options: SecretBeerFridgeOptions) {
    this.storage = options.storage !== undefined ? options.storage : defaultFridgeStorage();
    this.stellaInFridge =
      options.stellaInFridge ??
      (this.storage?.getItem(STELLA_FRIDGE_STORAGE_KEY) === '1' &&
        !options.collectibles.hasCollected(SECRET_BEER_ID));
    this.anchorPos = (options.position ?? WORLD_ANCHORS.floor3.secretFridge.position).clone();
    this.floor = options.floor ?? WORLD_ANCHORS.floor3.secretFridge.floor;
    this.group.name = 'Floor3SecretBeerFridge';
    this.group.position.copy(this.anchorPos);

    // Industrial slightly worn refrigerator materials
    const outerSteelMat = new THREE.MeshStandardMaterial({
      color: 0x8f9aa5,
      roughness: 0.44,
      metalness: 0.56,
      flatShading: true,
    });
    const wornTrimMat = new THREE.MeshStandardMaterial({
      color: 0x67727e,
      roughness: 0.55,
      metalness: 0.48,
      flatShading: true,
    });
    const ventMat = new THREE.MeshStandardMaterial({
      color: 0x262c34,
      roughness: 0.72,
      metalness: 0.35,
    });
    const interiorLinerMat = new THREE.MeshStandardMaterial({
      color: 0xd9e6f0,
      roughness: 0.45,
      metalness: 0.08,
    });
    const shelfMat = new THREE.MeshStandardMaterial({
      color: 0xbdd1de,
      roughness: 0.25,
      metalness: 0.3,
      transparent: true,
      opacity: 0.85,
    });
    const chromeMat = new THREE.MeshStandardMaterial({
      color: 0xd8e0e8,
      roughness: 0.24,
      metalness: 0.78,
    });
    const gasketMat = new THREE.MeshStandardMaterial({
      color: 0x323942,
      roughness: 0.82,
    });
    this.lightLensMat = new THREE.MeshStandardMaterial({
      color: 0xdbeafe,
      emissive: 0x7dd3fc,
      emissiveIntensity: 0,
      roughness: 0.25,
    });

    // --- 1. Cabinet Shell (hollow open-front industrial body) ---
    const wallT = 0.06;
    const baseH = 0.26;
    const cavityBottomY = baseH;
    const cavityTopY = FRIDGE_HEIGHT - 0.14;
    const cavityH = cavityTopY - cavityBottomY;

    // Bottom compressor compartment & louvered dark grille
    const baseCompressor = new THREE.Mesh(
      new THREE.BoxGeometry(FRIDGE_WIDTH, baseH, FRIDGE_DEPTH),
      wornTrimMat,
    );
    baseCompressor.position.set(0, baseH / 2, 0);
    const grille = new THREE.Mesh(
      new THREE.BoxGeometry(FRIDGE_WIDTH - 0.12, baseH - 0.08, 0.03),
      ventMat,
    );
    grille.position.set(0, baseH / 2, FRIDGE_DEPTH / 2 + 0.005);
    this.group.add(baseCompressor, grille);

    // Subtle leveling feet
    [
      [-FRIDGE_WIDTH / 2 + 0.08, -FRIDGE_DEPTH / 2 + 0.08],
      [FRIDGE_WIDTH / 2 - 0.08, -FRIDGE_DEPTH / 2 + 0.08],
      [-FRIDGE_WIDTH / 2 + 0.08, FRIDGE_DEPTH / 2 - 0.08],
      [FRIDGE_WIDTH / 2 - 0.08, FRIDGE_DEPTH / 2 - 0.08],
    ].forEach(([fx, fz]) => {
      const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.04, 8), ventMat);
      foot.position.set(fx, 0.02, fz);
      this.group.add(foot);
    });

    // Back wall (outer + cool inner liner)
    const backOuter = new THREE.Mesh(
      new THREE.BoxGeometry(FRIDGE_WIDTH, cavityH + 0.14, wallT),
      outerSteelMat,
    );
    backOuter.position.set(0, cavityBottomY + (cavityH + 0.14) / 2, -FRIDGE_DEPTH / 2 + wallT / 2);
    const backLiner = new THREE.Mesh(
      new THREE.BoxGeometry(FRIDGE_WIDTH - wallT * 2, cavityH, 0.02),
      interiorLinerMat,
    );
    backLiner.position.set(0, cavityBottomY + cavityH / 2, -FRIDGE_DEPTH / 2 + wallT + 0.01);
    this.group.add(backOuter, backLiner);

    // Left & Right side cabinet walls
    [-1, 1].forEach((side) => {
      const sideOuter = new THREE.Mesh(
        new THREE.BoxGeometry(wallT, cavityH + 0.14, FRIDGE_DEPTH - 0.04),
        outerSteelMat,
      );
      sideOuter.position.set(
        side * (FRIDGE_WIDTH / 2 - wallT / 2),
        cavityBottomY + (cavityH + 0.14) / 2,
        -0.02,
      );
      const sideLiner = new THREE.Mesh(
        new THREE.BoxGeometry(0.02, cavityH, FRIDGE_DEPTH - wallT - 0.06),
        interiorLinerMat,
      );
      sideLiner.position.set(
        side * (FRIDGE_WIDTH / 2 - wallT - 0.01),
        cavityBottomY + cavityH / 2,
        0.01,
      );
      // Subtle industrial scuff plate along lower side edge
      const scuffStrip = new THREE.Mesh(
        new THREE.BoxGeometry(0.014, 0.36, FRIDGE_DEPTH - 0.14),
        wornTrimMat,
      );
      scuffStrip.position.set(side * (FRIDGE_WIDTH / 2 + 0.005), 0.52, -0.02);
      this.group.add(sideOuter, sideLiner, scuffStrip);
    });

    // Top cabinet header & upper condenser unit + interior ceiling liner
    const topDeck = new THREE.Mesh(
      new THREE.BoxGeometry(FRIDGE_WIDTH, 0.14, FRIDGE_DEPTH - 0.04),
      outerSteelMat,
    );
    topDeck.position.set(0, FRIDGE_HEIGHT - 0.07, -0.02);
    const topUnit = new THREE.Mesh(
      new THREE.BoxGeometry(FRIDGE_WIDTH - 0.22, 0.09, FRIDGE_DEPTH - 0.28),
      wornTrimMat,
    );
    topUnit.position.set(0, FRIDGE_HEIGHT + 0.045, -0.06);
    const bottomDeckLiner = new THREE.Mesh(
      new THREE.BoxGeometry(FRIDGE_WIDTH - wallT * 2, 0.02, FRIDGE_DEPTH - wallT - 0.06),
      interiorLinerMat,
    );
    bottomDeckLiner.position.set(0, cavityBottomY + 0.01, 0.01);
    const topLiner = new THREE.Mesh(
      new THREE.BoxGeometry(FRIDGE_WIDTH - wallT * 2, 0.02, FRIDGE_DEPTH - wallT - 0.06),
      interiorLinerMat,
    );
    topLiner.position.set(0, cavityTopY - 0.01, 0.01);
    this.group.add(topDeck, topUnit, bottomDeckLiner, topLiner);

    // --- 2. Interior Shelves, Light Strip, PointLight & Subtle Staff Props ---
    const innerW = FRIDGE_WIDTH - wallT * 2 - 0.05;
    const innerD = FRIDGE_DEPTH - wallT - 0.16;
    [0.64, SHELF_MID_Y, 1.48].forEach((sy) => {
      const shelf = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.025, innerD), shelfMat);
      shelf.position.set(0, sy - 0.012, -0.01);
      const shelfLip = new THREE.Mesh(new THREE.BoxGeometry(innerW, 0.032, 0.025), chromeMat);
      shelfLip.position.set(0, sy - 0.01, innerD / 2 - 0.01);
      this.group.add(shelf, shelfLip);
    });

    // Subtle non-interactive background staff props on bottom & top shelves (keep middle shelf clear!)
    const milkCarton = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.24, 0.11),
      new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.65 }),
    );
    milkCarton.position.set(-0.24, 0.64 + 0.12, -0.08);
    const cartonBand = new THREE.Mesh(
      new THREE.BoxGeometry(0.114, 0.08, 0.114),
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.55 }),
    );
    cartonBand.position.copy(milkCarton.position);

    const lunchContainer = new THREE.Mesh(
      new THREE.BoxGeometry(0.24, 0.11, 0.18),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.5 }),
    );
    lunchContainer.position.set(0, 0.055, 0);
    const lunchLid = new THREE.Mesh(
      new THREE.BoxGeometry(0.25, 0.025, 0.19),
      new THREE.MeshStandardMaterial({ color: 0x0f766e, roughness: 0.45 }),
    );
    lunchLid.position.set(0, 0.12, 0);
    this.lunchGroup.name = 'FridgeStaffLunch';
    this.lunchGroup.position.set(0.2, 1.48, -0.06);
    this.lunchGroup.add(lunchContainer, lunchLid);
    this.group.add(milkCarton, cartonBand, this.lunchGroup);

    // Cool bluish interior light fixture & dynamic PointLight (0 intensity when closed)
    const lightStrip = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.03, 0.09), this.lightLensMat);
    lightStrip.position.set(0, cavityTopY - 0.035, 0.14);
    this.interiorLight = new THREE.PointLight(0x9bd3ff, 0, 3.4, 2);
    this.interiorLight.name = 'FridgeInteriorLight';
    this.interiorLight.position.set(0, cavityTopY - 0.18, 0.12);
    this.group.add(lightStrip, this.interiorLight);

    // --- 3. Secret Collectible Beer (Stella Artois golden-amber bottle on middle shelf, hidden until fridge opens) ---
    const beerRig = createBeerModel('stella-artois');
    beerRig.group.scale.setScalar(1.22);
    this.beerSparkles = beerRig.sparkles;
    this.beerVisualPivot.add(beerRig.group);
    this.beerPivot.name = 'SecretBeerInFridge';
    this.beerPivot.position.set(0, SHELF_MID_Y + 0.02, 0.06);
    this.beerPivot.add(this.beerVisualPivot);
    this.beerPivot.visible = false; // strictly hidden while door is closed
    this.group.add(this.beerPivot);

    // --- 4. Hinged Refrigerator Door with Hinges, Gasket, Handle & Temp Badge ---
    const doorW = FRIDGE_WIDTH - 0.04;
    const doorH = cavityH + 0.08;
    const doorThick = 0.065;
    this.doorPivot.name = 'FridgeDoorPivot';
    this.doorPivot.position.set(-doorW / 2, baseH, FRIDGE_DEPTH / 2 - 0.01);

    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(doorW, doorH, doorThick), outerSteelMat);
    doorPanel.position.set(doorW / 2, doorH / 2, doorThick / 2);

    const doorGasket = new THREE.Mesh(
      new THREE.BoxGeometry(doorW - 0.05, doorH - 0.05, 0.025),
      gasketMat,
    );
    doorGasket.position.set(doorW / 2, doorH / 2, 0.005);

    // Subtle worn horizontal mid-stripe & digital temp display badge on upper door
    const trimLine = new THREE.Mesh(new THREE.BoxGeometry(doorW + 0.006, 0.04, 0.01), wornTrimMat);
    trimLine.position.set(doorW / 2, doorH * 0.62, doorThick + 0.004);
    const gaugeHousing = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.065, 0.015), ventMat);
    gaugeHousing.position.set(doorW * 0.5, doorH - 0.14, doorThick + 0.006);
    const gaugeLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.028, 0.008),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
    );
    gaugeLed.position.set(doorW * 0.5, doorH - 0.14, doorThick + 0.014);

    // Heavy vertical commercial steel handle on right edge of door + standoffs
    const handleBar = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.56, 0.036), chromeMat);
    handleBar.position.set(doorW - 0.085, doorH * 0.52, doorThick + 0.065);
    [doorH * 0.52 + 0.22, doorH * 0.52 - 0.22].forEach((hy) => {
      const standoff = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.065), wornTrimMat);
      standoff.position.set(doorW - 0.085, hy, doorThick + 0.032);
      this.doorPivot.add(standoff);
    });

    // Visible hinge knuckles along front-left edge
    [0.12, doorH - 0.12].forEach((hy) => {
      const hingeKnuckle = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.1, 8), chromeMat);
      hingeKnuckle.position.set(-0.01, hy, 0.02);
      this.doorPivot.add(hingeKnuckle);
    });

    this.doorPivot.add(doorPanel, doorGasket, trimLine, gaugeHousing, gaugeLed, handleBar);
    this.group.add(this.doorPivot);

    // Subtle ground highlight rings (placed cleanly flush on corridor floor outside cabinet front)
    this.doorHighlightRing = new THREE.Mesh(
      new THREE.RingGeometry(0.32, 0.42, 18),
      new THREE.MeshBasicMaterial({
        color: 0x94a3b8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.7,
      }),
    );
    this.doorHighlightRing.rotation.x = -Math.PI / 2;
    this.doorHighlightRing.position.set(0, 0.024, FRIDGE_DEPTH / 2 + 0.52);
    this.doorHighlightRing.visible = false;

    this.beerHighlightRing = new THREE.Mesh(
      new THREE.RingGeometry(0.24, 0.34, 18),
      new THREE.MeshBasicMaterial({
        color: 0xeab308,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
      }),
    );
    this.beerHighlightRing.rotation.x = -Math.PI / 2;
    this.beerHighlightRing.position.set(0, SHELF_MID_Y + 0.018, 0.06);
    this.beerHighlightRing.visible = false;

    this.group.add(this.doorHighlightRing, this.beerHighlightRing);

    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    this.doorHighlightRing.castShadow = false;
    this.beerHighlightRing.castShadow = false;

    // Solid cabinet collider (leaves Floor 3 corridor navigation completely clear)
    if (options.collision) {
      const half = new THREE.Vector3(FRIDGE_WIDTH / 2, FRIDGE_HEIGHT / 2, FRIDGE_DEPTH / 2);
      const center = new THREE.Vector3(
        this.anchorPos.x,
        this.anchorPos.y + FRIDGE_HEIGHT / 2,
        this.anchorPos.z,
      );
      options.collision.addBox(
        FRIDGE_COLLIDER_ID,
        center.clone().sub(half),
        center.clone().add(half),
        true,
        { floor: this.floor, zoneId: 'Service Corridor' },
      );
    }

    const doorInteractionPos = new THREE.Vector3(
      this.anchorPos.x,
      this.anchorPos.y,
      this.anchorPos.z + FRIDGE_DEPTH / 2 + 0.36,
    );
    const beerInteractionPos = new THREE.Vector3(
      this.anchorPos.x,
      this.anchorPos.y,
      this.anchorPos.z + 0.08,
    );

    // --- 5. Interactables ---
    const isAnimating = (): boolean => this.openProgress > 0.02 && this.openProgress < 0.98;

    this.doorInteractable = {
      id: FRIDGE_INTERACTABLE_ID,
      type: 'door',
      floor: this.floor,
      radius: 2.55,
      colliderIds: [FRIDGE_COLLIDER_ID],
      getWorldPosition: () => doorInteractionPos,
      getPriority: () => 0.15,
      canInteract: () => !isAnimating(),
      getPromptText: () => (this.targetOpen ? i18n.t('prompt.fridgeClose') : i18n.t('prompt.fridgeOpen')),
      setHighlighted: (active: boolean) => {
        this.doorHighlightRing.visible = active;
      },
      onInteract: () => {
        if (isAnimating()) return;
        this.targetOpen = !this.targetOpen;
        if (this.targetOpen) {
          sfx.playDoorOpen();
        } else {
          sfx.playDoorClose();
        }
      },
      update: (dt: number) => {
        this.updateAnimation(dt, options.collectibles.hasCollected(SECRET_BEER_ID));
      },
    };

    this.beerInteractable = {
      id: SECRET_BEER_ID,
      type: 'collectible',
      floor: this.floor,
      radius: 2.65,
      colliderIds: [FRIDGE_COLLIDER_ID],
      getWorldPosition: () => beerInteractionPos,
      getPriority: () => 1.25, // takes precedence over closing door / lunch when fridge is open
      canInteract: () =>
        !options.collectibles.hasCollected(SECRET_BEER_ID) &&
        this.pickupAnimTimer < 0 &&
        this.isOpenForPickup(),
      getPromptText: () =>
        this.stellaInFridge
          ? i18n.t('prompt.fridgeTakeStella')
          : i18n.t('prompt.fridgePutStella'),
      setHighlighted: (active: boolean) => {
        this.beerHighlightRing.visible =
          active && !options.collectibles.hasCollected(SECRET_BEER_ID) && this.isOpenForPickup();
      },
      onInteract: () => {
        if (options.collectibles.hasCollected(SECRET_BEER_ID) || !this.isOpenForPickup()) return;
        if (!this.stellaInFridge) {
          // Kfir bought the Stella on his way to work; it chills here
          // for the whole shift until the final-mission pickup.
          this.putItem('stella');
          options.eventBus.emit('mission:scriptEvent', { eventId: 'fridge_stella_placed' });
          return;
        }
        this.pickupAnimTimer = 0;
        this.beerHighlightRing.visible = false;
        this.stellaInFridge = false;
        this.persistStella();
        const unlocked = options.beers.unlockBeer(SECRET_BEER_ID);
        if (unlocked) {
          options.eventBus.emit('mission:notification', {
            kind: 'completed',
            title: i18n.t('beer.secret.toastTitle'),
            subtitle: i18n.t('beer.secret.toastBody'),
          });
        }
      },
    };

    // Reusable second item: the staff lunch box can be taken out and
    // put back any number of times (same put/take plumbing as Stella).
    const lunchInteractionPos = new THREE.Vector3(
      this.anchorPos.x + 0.2,
      this.anchorPos.y,
      this.anchorPos.z + 0.08,
    );
    this.lunchInteractable = {
      id: FRIDGE_LUNCH_INTERACTABLE_ID,
      type: 'interact',
      floor: this.floor,
      radius: 2.65,
      colliderIds: [FRIDGE_COLLIDER_ID],
      getWorldPosition: () => lunchInteractionPos,
      getPriority: () => 0.9,
      canInteract: () => this.isOpenForPickup(),
      getPromptText: () =>
        this.lunchInFridge ? i18n.t('prompt.fridgeTakeLunch') : i18n.t('prompt.fridgePutLunch'),
      onInteract: () => {
        if (!this.isOpenForPickup()) return;
        if (this.lunchInFridge) this.takeItem('lunch');
        else this.putItem('lunch');
      },
    };

    // Sync initial visual state against persisted collections
    this.updateAnimation(0, options.collectibles.hasCollected(SECRET_BEER_ID));
  }

  /** Reusable fridge storage: is `item` currently inside? */
  hasItem(item: FridgeItemId): boolean {
    return item === 'stella' ? this.stellaInFridge : this.lunchInFridge;
  }

  getStellaState(alreadyCollected: boolean): StellaFridgeState {
    if (alreadyCollected) return 'taken';
    return this.stellaInFridge ? 'in-fridge' : 'carried';
  }

  /** Put an item into the fridge (visual + sound + persistence). */
  putItem(item: FridgeItemId): void {
    if (item === 'stella') {
      this.stellaInFridge = true;
      this.persistStella();
      this.beerPivot.visible = this.openProgress > 0.12;
    } else {
      this.lunchInFridge = true;
      this.lunchGroup.visible = true;
    }
    sfx.playFridgeItem();
  }

  /** Take an item out of the fridge (Stella's collect flow is separate). */
  takeItem(item: FridgeItemId): void {
    if (item === 'stella') {
      this.stellaInFridge = false;
      this.persistStella();
      this.beerPivot.visible = false;
    } else {
      this.lunchInFridge = false;
      this.lunchGroup.visible = false;
    }
    sfx.playFridgeItem();
  }

  /** Fresh shift: Stella is back in Kfir's bag, lunch back on the shelf. */
  resetItems(): void {
    this.stellaInFridge = false;
    this.persistStella();
    this.lunchInFridge = true;
    this.lunchGroup.visible = true;
    this.beerPivot.visible = false;
    this.pickupAnimTimer = -1;
  }

  private persistStella(): void {
    try {
      if (this.stellaInFridge) this.storage?.setItem(STELLA_FRIDGE_STORAGE_KEY, '1');
      else this.storage?.removeItem(STELLA_FRIDGE_STORAGE_KEY);
    } catch { /* storage unavailable */ }
  }

  isTargetOpen(): boolean {
    return this.targetOpen;
  }

  getOpenProgress(): number {
    return this.openProgress;
  }

  getDoorAngle(): number {
    return this.doorPivot.rotation.y;
  }

  isOpenForPickup(): boolean {
    return this.openProgress >= 0.72;
  }

  isBeerMeshVisible(): boolean {
    return this.beerPivot.visible;
  }

  getInteriorLightIntensity(): number {
    return this.interiorLight.intensity;
  }

  updateAnimation(dt: number, alreadyCollected: boolean): void {
    const target = this.targetOpen ? 1 : 0;
    if (this.openProgress !== target) {
      const step = Math.max(0, dt) * DOOR_ANIM_SPEED;
      if (this.openProgress < target) {
        this.openProgress = Math.min(1, this.openProgress + step);
      } else {
        this.openProgress = Math.max(0, this.openProgress - step);
      }
    }

    // Smooth cubic ease on door hinge rotation
    const eased =
      this.openProgress < 0.5
        ? 4 * this.openProgress * this.openProgress * this.openProgress
        : 1 - Math.pow(-2 * this.openProgress + 2, 3) / 2;
    this.doorPivot.rotation.y = DOOR_MAX_ANGLE * eased;

    // Cool bluish interior light turns on smoothly when the door opens
    this.interiorLight.intensity = 1.65 * eased;
    this.lightLensMat.emissiveIntensity = 1.15 * eased;

    // Secret beer pickup animation & strict closed/collected visibility guard
    if (this.pickupAnimTimer >= 0 && this.pickupAnimTimer < 0.55) {
      this.pickupAnimTimer += Math.max(0, dt);
      const p = Math.min(1, this.pickupAnimTimer / 0.55);
      this.beerVisualPivot.position.y = p * 0.42;
      this.beerVisualPivot.rotation.y += Math.max(0, dt) * 11;
      this.beerVisualPivot.scale.setScalar(Math.max(0.05, 1 - p * 0.75));
      for (let i = 0; i < this.beerSparkles.length; i++) {
        this.beerSparkles[i].scale.setScalar(1 - p * 0.85);
      }
      this.beerPivot.visible = p < 1;
      return;
    }

    const canShowBeer =
      this.stellaInFridge && !alreadyCollected && this.pickupAnimTimer < 0 && this.openProgress > 0.12;
    this.beerPivot.visible = canShowBeer;
    if (canShowBeer) {
      this.bobTime += Math.max(0, dt) * 2.2;
      this.beerVisualPivot.position.y = Math.sin(this.bobTime) * 0.025;
      this.beerVisualPivot.rotation.y += Math.max(0, dt) * 1.1;
      this.beerVisualPivot.scale.setScalar(1);
    }
  }
}

export function isFloor3Elevation(y: number): boolean {
  return y >= FLOOR3_Y - 0.5;
}
