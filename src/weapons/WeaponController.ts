import type { EventBus, GameEvents } from '../core/EventBus';

export type WeaponState =
  | 'holstered'
  | 'drawing'
  | 'ready'
  | 'aiming'
  | 'firing'
  | 'reloading'
  | 'holstering';

export const WEAPON_CONFIG = {
  magSize: 12,
  fireCooldownSec: 0.22,
  drawDurationSec: 0.22,
  holsterDurationSec: 0.2,
  reloadDurationSec: 1.1,
} as const;

/**
 * Option A Arcade Firearm state machine: 12-round magazine with infinite reserve,
 * smooth draw/holster/aim/fire/reload states, and HUD/EventBus notifications.
 */
export class WeaponController {
  private readonly eventBus: EventBus<GameEvents>;
  private state: WeaponState = 'holstered';
  private ammo: number = WEAPON_CONFIG.magSize;
  private stateTimer = 0;
  private fireCooldown = 0;
  private recoil = 0;
  private aimHeld = false;
  private hitMarkerTimer = 0;

  constructor(eventBus: EventBus<GameEvents>) {
    this.eventBus = eventBus;
  }

  isDrawn(): boolean {
    return this.state !== 'holstered';
  }

  isAiming(): boolean {
    return this.aimHeld && (this.state === 'aiming' || this.state === 'firing' || this.state === 'ready');
  }

  isReloading(): boolean {
    return this.state === 'reloading';
  }

  getState(): WeaponState {
    return this.state;
  }

  getAmmo(): number {
    return this.ammo;
  }

  getMagSize(): number {
    return WEAPON_CONFIG.magSize;
  }

  getRecoil(): number {
    return this.recoil;
  }

  toggleDraw(): boolean {
    if (this.state === 'holstered' || this.state === 'holstering') {
      this.state = 'drawing';
      this.stateTimer = WEAPON_CONFIG.drawDurationSec;
      this.emitState();
      return true;
    }
    this.aimHeld = false;
    this.state = 'holstering';
    this.stateTimer = WEAPON_CONFIG.holsterDurationSec;
    this.emitState();
    return false;
  }

  forceHolster(): void {
    const changed = this.state !== 'holstered' || this.aimHeld;
    this.aimHeld = false;
    this.state = 'holstered';
    this.stateTimer = 0;
    this.fireCooldown = 0;
    this.recoil = 0;
    this.hitMarkerTimer = 0;
    if (changed) {
      this.emitState();
    }
  }

  setAiming(aiming: boolean): void {
    if (this.state === 'holstered' || this.state === 'holstering') {
      this.aimHeld = false;
      return;
    }
    if (this.aimHeld === aiming) return;
    this.aimHeld = aiming;
    if (this.state === 'ready' || this.state === 'aiming') {
      this.state = aiming ? 'aiming' : 'ready';
    }
    this.emitState();
  }

  tryReload(): boolean {
    if (
      this.state === 'holstered' ||
      this.state === 'holstering' ||
      this.state === 'drawing' ||
      this.state === 'reloading'
    ) {
      return false;
    }
    if (this.ammo >= WEAPON_CONFIG.magSize) {
      return false;
    }
    this.state = 'reloading';
    this.stateTimer = WEAPON_CONFIG.reloadDurationSec;
    this.emitState();
    return true;
  }

  tryFire(): boolean {
    if (
      this.state === 'holstered' ||
      this.state === 'holstering' ||
      this.state === 'drawing' ||
      this.state === 'reloading'
    ) {
      return false;
    }
    if (this.fireCooldown > 0) {
      return false;
    }
    if (this.ammo <= 0) {
      this.tryReload();
      return false;
    }

    this.ammo -= 1;
    this.fireCooldown = WEAPON_CONFIG.fireCooldownSec;
    this.recoil = 1.0;
    this.state = 'firing';
    this.stateTimer = 0.09;

    // Auto-reload cleanly when mag runs empty (Option A infinite reserve)
    if (this.ammo === 0) {
      this.state = 'reloading';
      this.stateTimer = WEAPON_CONFIG.reloadDurationSec;
    }

    this.emitState();
    return true;
  }

  notifyHitTarget(): void {
    this.hitMarkerTimer = 0.18;
    this.emitState();
  }

  update(dt: number): void {
    if (dt <= 0) return;

    if (this.fireCooldown > 0) {
      this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    }
    if (this.recoil > 0) {
      this.recoil = Math.max(0, this.recoil - dt * 5.2);
    }

    let shouldEmit = false;
    if (this.hitMarkerTimer > 0) {
      this.hitMarkerTimer = Math.max(0, this.hitMarkerTimer - dt);
      if (this.hitMarkerTimer === 0) shouldEmit = true;
    }

    if (this.stateTimer > 0) {
      this.stateTimer = Math.max(0, this.stateTimer - dt);
      if (this.stateTimer === 0) {
        if (this.state === 'drawing' || this.state === 'firing') {
          this.state = this.aimHeld ? 'aiming' : 'ready';
          shouldEmit = true;
        } else if (this.state === 'reloading') {
          this.ammo = WEAPON_CONFIG.magSize;
          this.state = this.aimHeld ? 'aiming' : 'ready';
          shouldEmit = true;
        } else if (this.state === 'holstering') {
          this.state = 'holstered';
          this.aimHeld = false;
          shouldEmit = true;
        }
      }
    }

    if (shouldEmit) {
      this.emitState();
    }
  }

  private emitState(): void {
    this.eventBus.emit('weapon:stateChanged', {
      drawn: this.isDrawn(),
      state: this.state,
      ammo: this.ammo,
      magSize: WEAPON_CONFIG.magSize,
      reloading: this.state === 'reloading',
      aiming: this.isAiming(),
      hitMarker: this.hitMarkerTimer > 0,
    });
  }
}
