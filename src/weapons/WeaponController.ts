import type { EventBus, GameEvents } from '../core/EventBus';

export type WeaponState =
  | 'holstered'
  | 'drawing'
  | 'ready'
  | 'aiming'
  | 'firing'
  | 'reloading'
  | 'holstering';

export type AimControlMode = 'toggle' | 'hold';

export const WEAPON_CONFIG = {
  magSize: 12,
  fireCooldownSec: 0.22,
  drawDurationSec: 0.24,
  holsterDurationSec: 0.22,
  reloadDurationSec: 1.1,
} as const;

/**
 * Option A Arcade Firearm state machine: 12-round magazine with infinite reserve,
 * smooth draw/holster/low-ready/aim/fire/reload states, laptop-friendly keyboard
 * aim toggle (`V`) + preserved momentary `RMB` hold-to-aim, and HUD notifications.
 */
export class WeaponController {
  private readonly eventBus: EventBus<GameEvents>;
  private state: WeaponState = 'holstered';
  private ammo: number = WEAPON_CONFIG.magSize;
  private stateTimer = 0;
  private stateDuration = 0;
  private fireCooldown = 0;
  private recoil = 0;
  private rmbAimHeld = false;
  private keyAimToggled = false;
  private keyAimHeld = false;
  private aimMode: AimControlMode = 'toggle';
  private hitMarkerTimer = 0;

  constructor(eventBus: EventBus<GameEvents>) {
    this.eventBus = eventBus;
  }

  setAimMode(mode: AimControlMode): void {
    this.aimMode = mode;
    if (mode === 'hold') {
      this.keyAimToggled = false;
      this.syncAimState();
    }
  }

  getAimMode(): AimControlMode {
    return this.aimMode;
  }

  isDrawn(): boolean {
    return this.state !== 'holstered';
  }

  private isWantingAim(): boolean {
    if (this.aimMode === 'toggle') {
      return this.rmbAimHeld || this.keyAimToggled;
    }
    return this.rmbAimHeld || this.keyAimHeld;
  }

  isAiming(): boolean {
    return (
      this.isWantingAim() &&
      (this.state === 'aiming' || this.state === 'firing' || this.state === 'ready')
    );
  }

  isReloading(): boolean {
    return this.state === 'reloading';
  }

  getState(): WeaponState {
    return this.state;
  }

  /** Normalized 0..1 progress through active timed transition (drawing / holstering / reloading / firing). */
  getStateProgress(): number {
    if (this.stateDuration <= 0) return 1;
    return Math.min(1, Math.max(0, 1 - this.stateTimer / this.stateDuration));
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
      this.stateDuration = WEAPON_CONFIG.drawDurationSec;
      this.stateTimer = WEAPON_CONFIG.drawDurationSec;
      this.emitState();
      return true;
    }
    this.rmbAimHeld = false;
    this.keyAimToggled = false;
    this.keyAimHeld = false;
    this.state = 'holstering';
    this.stateDuration = WEAPON_CONFIG.holsterDurationSec;
    this.stateTimer = WEAPON_CONFIG.holsterDurationSec;
    this.emitState();
    return false;
  }

  forceHolster(): void {
    const changed =
      this.state !== 'holstered' || this.rmbAimHeld || this.keyAimToggled || this.keyAimHeld;
    this.rmbAimHeld = false;
    this.keyAimToggled = false;
    this.keyAimHeld = false;
    this.state = 'holstered';
    this.stateTimer = 0;
    this.stateDuration = 0;
    this.fireCooldown = 0;
    this.recoil = 0;
    this.hitMarkerTimer = 0;
    if (changed) {
      this.emitState();
    }
  }

  /** Momentary mouse right-button aim (preserved alongside keyboard aim). */
  setAiming(rmbHeld: boolean): void {
    if (this.state === 'holstered' || this.state === 'holstering') {
      this.rmbAimHeld = false;
      return;
    }
    if (this.rmbAimHeld === rmbHeld) return;
    this.rmbAimHeld = rmbHeld;
    this.syncAimState();
  }

  /** Laptop-friendly keyboard aim key (`V`): toggles aim in 'toggle' mode or tracks key hold in 'hold' mode. */
  handleAimKeyToggle(): boolean {
    if (this.state === 'holstered' || this.state === 'holstering') {
      return false;
    }
    if (this.aimMode === 'toggle') {
      this.keyAimToggled = !this.keyAimToggled;
      this.syncAimState();
      return this.keyAimToggled;
    }
    return this.isAiming();
  }

  setKeyAimHeld(held: boolean): void {
    if (this.state === 'holstered' || this.state === 'holstering') {
      this.keyAimHeld = false;
      return;
    }
    if (this.keyAimHeld === held) return;
    this.keyAimHeld = held;
    if (this.aimMode === 'hold') {
      this.syncAimState();
    }
  }

  private syncAimState(): void {
    const wantAim = this.isWantingAim();
    if (this.state === 'ready' || this.state === 'aiming') {
      this.state = wantAim ? 'aiming' : 'ready';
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
    this.stateDuration = WEAPON_CONFIG.reloadDurationSec;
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
    this.stateDuration = 0.09;
    this.stateTimer = 0.09;

    // Auto-reload cleanly when mag runs empty (Option A infinite reserve)
    if (this.ammo === 0) {
      this.state = 'reloading';
      this.stateDuration = WEAPON_CONFIG.reloadDurationSec;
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
        this.stateDuration = 0;
        const wantAim = this.isWantingAim();
        if (this.state === 'drawing' || this.state === 'firing') {
          this.state = wantAim ? 'aiming' : 'ready';
          shouldEmit = true;
        } else if (this.state === 'reloading') {
          this.ammo = WEAPON_CONFIG.magSize;
          this.state = wantAim ? 'aiming' : 'ready';
          shouldEmit = true;
        } else if (this.state === 'holstering') {
          this.state = 'holstered';
          this.rmbAimHeld = false;
          this.keyAimToggled = false;
          this.keyAimHeld = false;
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
