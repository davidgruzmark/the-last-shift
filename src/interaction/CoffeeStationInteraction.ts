import * as THREE from 'three';
import { sfx } from '../audio/SoundEffects';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from './Interactable';

export const COFFEE_INTERACTABLE_ID = 'staff-black-coffee';
/** Repeatable, but not spammable: one black coffee per cooldown window. */
export const COFFEE_COOLDOWN_SEC = 45;
/** How long Kfir carries the cup (held prop) after pouring. */
export const COFFEE_HOLD_SEC = 14;
/** Small caffeine speed boost duration. */
export const COFFEE_BOOST_SEC = 30;
export const COFFEE_BOOST_MULTIPLIER = 1.15;

export interface CoffeeStationOptions {
  /** Counter-top anchor the cup sits on (world space). */
  cupPosition?: THREE.Vector3;
  /** Interaction anchor in front of the station (world space). */
  interactPosition?: THREE.Vector3;
  /** Called on a successful pour+drink (line, boost, notices). */
  onDrink?: (cupNumber: number) => void;
  /** Called when Kfir tries again during cooldown. */
  onCooldown?: (secondsLeft: number) => void;
}

/**
 * Staff break-room black coffee: pour a cup at the espresso station,
 * carry it (held prop), sip, get a small caffeine boost and a line.
 * Repeatable after a cooldown. The cup prop + steam live on the
 * counter; while Kfir holds the cup the counter cup hides.
 */
export class CoffeeStationInteraction implements Interactable {
  readonly id = COFFEE_INTERACTABLE_ID;
  readonly type = 'interact' as const;
  readonly floor = 1 as const;
  readonly radius = 2.4;
  readonly group = new THREE.Group();

  private readonly interactPos: THREE.Vector3;
  private readonly onDrink?: (cupNumber: number) => void;
  private readonly onCooldown?: (secondsLeft: number) => void;
  private readonly counterCup: THREE.Group;
  private readonly steam: THREE.Mesh[] = [];
  private readonly highlightRing: THREE.Mesh;

  private cooldownLeft = 0;
  private holdLeft = 0;
  private cupsDrunk = 0;
  private steamTime = 0;

  constructor(options: CoffeeStationOptions = {}) {
    const cupPos = options.cupPosition ?? new THREE.Vector3(5.92, 0.925, 8.04);
    this.interactPos = options.interactPosition ?? new THREE.Vector3(5.35, 0, 8.04);
    this.onDrink = options.onDrink;
    this.onCooldown = options.onCooldown;
    this.group.name = 'StaffBlackCoffee';

    // Filled cup waiting on the counter: white mug, black coffee surface.
    this.counterCup = new THREE.Group();
    this.counterCup.name = 'CoffeeCounterCup';
    const mugMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 });
    const mug = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.038, 0.1, 12), mugMat);
    mug.position.y = 0.05;
    const coffeeSurface = new THREE.Mesh(
      new THREE.CylinderGeometry(0.04, 0.04, 0.008, 12),
      new THREE.MeshStandardMaterial({ color: 0x1a0f08, roughness: 0.25 }),
    );
    coffeeSurface.position.y = 0.096;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.028, 0.008, 6, 12), mugMat);
    handle.position.set(0.052, 0.05, 0);
    this.counterCup.add(mug, coffeeSurface, handle);
    this.counterCup.position.copy(cupPos);
    this.group.add(this.counterCup);

    // Gentle steam wisps over the fresh cup.
    const steamMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    });
    for (let i = 0; i < 3; i++) {
      const wisp = new THREE.Mesh(new THREE.SphereGeometry(0.016, 6, 5), steamMat);
      wisp.name = `CoffeeSteam_${i}`;
      wisp.position.set(cupPos.x, cupPos.y + 0.13 + i * 0.05, cupPos.z);
      this.steam.push(wisp);
      this.group.add(wisp);
    }

    this.highlightRing = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.4, 18),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.8,
      }),
    );
    this.highlightRing.rotation.x = -Math.PI / 2;
    this.highlightRing.position.set(this.interactPos.x, 0.025, this.interactPos.z);
    this.highlightRing.visible = false;
    this.group.add(this.highlightRing);

    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh && obj !== this.highlightRing) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
    for (const wisp of this.steam) wisp.castShadow = false;
  }

  getWorldPosition(): THREE.Vector3 {
    return this.interactPos;
  }

  canInteract(): boolean {
    return true;
  }

  getPromptText(): string {
    if (this.cooldownLeft > 0) {
      return i18n.t('prompt.coffeeCooldown', { sec: Math.ceil(this.cooldownLeft) });
    }
    return i18n.t('prompt.coffeeDrink');
  }

  setHighlighted(active: boolean): void {
    this.highlightRing.visible = active;
  }

  onInteract(): void {
    if (this.cooldownLeft > 0) {
      this.onCooldown?.(Math.ceil(this.cooldownLeft));
      return;
    }
    this.cupsDrunk += 1;
    this.cooldownLeft = COFFEE_COOLDOWN_SEC;
    this.holdLeft = COFFEE_HOLD_SEC;
    this.counterCup.visible = false;
    sfx.playCoffeePour();
    sfx.playCoffeeSip();
    this.onDrink?.(this.cupsDrunk);
  }

  update(dt: number): void {
    const step = Math.max(0, dt);
    if (this.cooldownLeft > 0) {
      this.cooldownLeft = Math.max(0, this.cooldownLeft - step);
      if (this.cooldownLeft === 0) this.counterCup.visible = true;
    }
    if (this.holdLeft > 0) this.holdLeft = Math.max(0, this.holdLeft - step);

    // Steam only over a fresh, waiting cup.
    this.steamTime += step;
    const steaming = this.counterCup.visible;
    this.steam.forEach((wisp, i) => {
      wisp.visible = steaming;
      if (!steaming) return;
      const phase = (this.steamTime * 0.55 + i / 3) % 1;
      wisp.position.y += step * 0.05;
      if (phase < 0.05) wisp.position.y -= 0.15;
      wisp.position.x += Math.sin(this.steamTime * 2 + i * 2.1) * step * 0.01;
      const mat = wisp.material as THREE.MeshBasicMaterial;
      mat.opacity = 0.35 * (1 - phase);
    });
  }

  /** Kfir is carrying the cup (drives the held-prop). */
  isHoldingCup(): boolean {
    return this.holdLeft > 0;
  }

  getCooldownLeft(): number {
    return this.cooldownLeft;
  }

  getCupsDrunk(): number {
    return this.cupsDrunk;
  }

  isCounterCupVisible(): boolean {
    return this.counterCup.visible;
  }
}
