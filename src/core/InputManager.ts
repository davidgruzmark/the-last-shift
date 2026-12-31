import type { EventBus, GameEvents } from './EventBus';

function THREE_CLAMP(value: number): number {
  return Math.max(-1, Math.min(1, value));
}

export interface InputState {
  moveX: number;
  moveZ: number;
  sprint: boolean;
  jumpPressed: boolean;
  handbrake?: boolean;
  aiming?: boolean;
  keyAimHeld?: boolean;
  lookDeltaX: number;
  lookDeltaY: number;
}

/**
 * Action-oriented input manager supporting keyboard + pointer lock + drag fallback.
 * Designed so mobile touch controls can feed the same InputState in later phases.
 */
export class InputManager {
  private pressedKeys = new Set<string>();
  private jumpQueued = false;
  private lookDeltaX = 0;
  private lookDeltaY = 0;
  private isDragging = false;
  private isAimingHeld = false;
  private laptopAimLatched = false;
  private pointerLocked = false;
  private touchMoveX = 0;
  private touchMoveZ = 0;
  private touchSprint = false;
  private touchJumpQueued = false;
  private touchHandbrake = false;

  private readonly targetElement: HTMLElement;
  private readonly eventBus: EventBus<GameEvents>;

  constructor(targetElement: HTMLElement, eventBus: EventBus<GameEvents>) {
    this.targetElement = targetElement;
    this.eventBus = eventBus;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
    window.addEventListener('pagehide', this.handleWindowBlur);
    document.addEventListener('visibilitychange', this.handleVisibilityChange);
    document.addEventListener('pointerlockchange', this.handlePointerLockChange);
    document.addEventListener('mousemove', this.handleMouseMove);
    this.targetElement.addEventListener('mousedown', this.handleMouseDown);
    this.targetElement.addEventListener('contextmenu', this.handleContextMenu);
    window.addEventListener('mouseup', this.handleMouseUp);
  }

  isPointerLocked(): boolean {
    return this.pointerLocked;
  }

  requestPointerLock(): void {
    if (document.pointerLockElement !== this.targetElement && this.targetElement.requestPointerLock) {
      try {
        const result = this.targetElement.requestPointerLock() as unknown;
        if (result && typeof (result as Promise<void>).catch === 'function') {
          (result as Promise<void>).catch(() => {
            // Pointer lock may be blocked in automated/headless contexts; drag fallback still works.
          });
        }
      } catch {
        // Ignore pointer lock rejection.
      }
    }
  }

  releasePointerLock(): void {
    if (document.pointerLockElement && document.exitPointerLock) {
      try {
        document.exitPointerLock();
      } catch {
        // Ignore pointer lock exit errors.
      }
    }
  }

  setLaptopAimActive(active: boolean): void {
    this.laptopAimLatched = active;
  }

  clearKeys(): void {
    this.pressedKeys.clear();
    this.jumpQueued = false;
    this.isDragging = false;
    this.isAimingHeld = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
    this.touchMoveX = 0;
    this.touchMoveZ = 0;
    this.touchSprint = false;
    this.touchJumpQueued = false;
    this.touchHandbrake = false;
  }

  setTouchMove(x: number, z: number): void {
    this.touchMoveX = THREE_CLAMP(x);
    this.touchMoveZ = THREE_CLAMP(z);
  }

  addTouchLook(dx: number, dy: number): void {
    this.lookDeltaX += dx;
    this.lookDeltaY += dy;
  }

  setTouchSprint(active: boolean): void {
    this.touchSprint = active;
  }

  queueTouchJump(): void {
    this.touchJumpQueued = true;
    this.jumpQueued = true;
  }

  setTouchHandbrake(active: boolean): void {
    this.touchHandbrake = active;
  }

  emitTouchInteract(): void {
    this.eventBus.emit('input:interact', {});
  }

  emitTouchWeaponToggle(): void {
    this.eventBus.emit('input:weaponToggle', {});
  }

  emitTouchFire(): void {
    this.eventBus.emit('input:fire', {});
  }

  emitTouchPause(): void {
    this.eventBus.emit('input:pause', {});
  }

  getInputState(): InputState {
    let moveX = 0;
    let moveZ = 0;

    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) moveZ += 1;
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) moveZ -= 1;
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) moveX += 1;
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) moveX -= 1;

    moveX += this.touchMoveX;
    moveZ += this.touchMoveZ;

    // Normalize diagonal input so diagonal movement isn't faster.
    const length = Math.hypot(moveX, moveZ);
    if (length > 1) {
      moveX /= length;
      moveZ /= length;
    }

    const sprint =
      this.pressedKeys.has('ShiftLeft') ||
      this.pressedKeys.has('ShiftRight') ||
      this.touchSprint;

    return {
      moveX,
      moveZ,
      sprint,
      jumpPressed: this.jumpQueued || this.touchJumpQueued,
      handbrake: this.pressedKeys.has('Space') || this.touchHandbrake,
      aiming: this.isAimingHeld,
      keyAimHeld: this.pressedKeys.has('KeyV'),
      lookDeltaX: this.lookDeltaX,
      lookDeltaY: this.lookDeltaY,
    };
  }

  consumeFrameDeltas(): void {
    this.jumpQueued = false;
    this.touchJumpQueued = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
    window.removeEventListener('pagehide', this.handleWindowBlur);
    document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    document.removeEventListener('pointerlockchange', this.handlePointerLockChange);
    document.removeEventListener('mousemove', this.handleMouseMove);
    this.targetElement.removeEventListener('mousedown', this.handleMouseDown);
    this.targetElement.removeEventListener('contextmenu', this.handleContextMenu);
    window.removeEventListener('mouseup', this.handleMouseUp);
  }

  private handleKeyDown = (event: KeyboardEvent): void => {
    if (
      event.target instanceof HTMLElement &&
      event.target.closest('#debug-panel') &&
      event.code !== 'F3' &&
      event.code !== 'Escape'
    ) {
      return;
    }
    // Typing in a text field (phone chat) must not fire game shortcuts —
    // P/C/M/I etc. would close the phone or open overlays mid-message.
    // Escape still passes so overlays can be dismissed.
    const activeEl =
      typeof document !== 'undefined' ? document.activeElement : null;
    const isTextField =
      (event.target instanceof HTMLElement &&
        (event.target.tagName === 'INPUT' ||
          event.target.tagName === 'TEXTAREA' ||
          event.target.tagName === 'SELECT' ||
          event.target.closest('input, textarea, select') !== null ||
          event.target.isContentEditable)) ||
      (activeEl instanceof HTMLElement &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT' ||
          activeEl.isContentEditable));
    if (isTextField && event.code !== 'Escape') {
      return;
    }
    const isFreshPress = !event.repeat && !this.pressedKeys.has(event.code);
    if (event.code === 'Space' && isFreshPress) {
      this.jumpQueued = true;
      this.eventBus.emit('input:steakKey', { code: event.code });
    }
    if (event.code === 'Enter' && isFreshPress) {
      this.eventBus.emit('input:confirm', {});
    }
    if (
      (event.code === 'Digit1' ||
        event.code === 'Digit2' ||
        event.code === 'Digit3' ||
        event.code === 'Digit4' ||
        event.code === 'Digit5' ||
        event.code === 'Digit6') &&
      isFreshPress
    ) {
      const idx = Number(event.code.replace('Digit', '')) - 1;
      this.eventBus.emit('input:cameraDigit', { index: idx });
    }
    if ((event.code === 'Digit2' || event.code === 'Digit3') && isFreshPress) {
      this.eventBus.emit('input:steakKey', { code: event.code });
    }
    if (event.code === 'KeyE' && isFreshPress) {
      this.eventBus.emit('input:interact', {});
    }
    // CCTV feed zoom (holding the key keeps stepping through zoom levels).
    if (event.code === 'Equal' || event.code === 'NumpadAdd') {
      this.eventBus.emit('input:cctvZoomIn', {});
    }
    if (event.code === 'Minus' || event.code === 'NumpadSubtract') {
      this.eventBus.emit('input:cctvZoomOut', {});
    }
    if (event.code === 'KeyP' && isFreshPress) {
      this.eventBus.emit('input:phone', {});
    }
    if (event.code === 'Enter' && isFreshPress) {
      this.eventBus.emit('input:phoneAnswer', {});
    }
    if (event.code === 'Backspace' && isFreshPress) {
      this.eventBus.emit('input:phoneDecline', {});
    }
    if (event.code === 'KeyC' && isFreshPress) {
      this.eventBus.emit('input:collection', {});
    }
    if (event.code === 'KeyQ' && isFreshPress) {
      this.eventBus.emit('input:slowmo', {});
    }
    if (event.code === 'KeyH' && isFreshPress) {
      this.eventBus.emit('input:headlights', {});
    }
    if ((event.code === 'Digit1' || event.code === 'Tab') && isFreshPress) {
      event.preventDefault();
      this.eventBus.emit('input:weaponToggle', {});
    }
    if (event.code === 'KeyV' && isFreshPress) {
      this.eventBus.emit('input:aimToggle', {});
    }
    if (event.code === 'KeyX' && isFreshPress) {
      this.eventBus.emit('input:shoulderSwap', {});
    }
    if (event.code === 'KeyF' && isFreshPress) {
      this.eventBus.emit('input:fire', {});
    }
    if (event.code === 'KeyR' && isFreshPress) {
      this.eventBus.emit('input:reload', {});
    }
    if (event.code === 'Escape' && isFreshPress) {
      this.eventBus.emit('input:cancel', {});
    }
    if (event.code === 'KeyM' && isFreshPress) {
      this.eventBus.emit('input:map', {});
    }
    if (event.code === 'KeyI' && isFreshPress) {
      this.eventBus.emit('input:inventory', {});
    }
    if (event.code === 'F3' && isFreshPress) {
      event.preventDefault();
      this.eventBus.emit('debug:toggled', { visible: true });
    }
    // Only a fresh press registers as held. OS key-repeat must not re-add a
    // key after clearKeys() (overlay open, blur, dialogue): the player may
    // release Shift while the overlay is up and the repeat stream would
    // otherwise latch sprint on with no matching keyup.
    if (!event.repeat) {
      this.pressedKeys.add(event.code);
    }
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private handleWindowBlur = (): void => {
    // Focus loss can swallow keyup/pointerup: clear *everything*, touch
    // sprint/move included, so sprint can never latch across it.
    this.clearKeys();
  };

  private handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.clearKeys();
    }
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.targetElement;
    if (!this.pointerLocked) {
      // Esc / browser-chrome exit: a Shift released outside the page would
      // never deliver keyup here, so drop held keys on lock loss.
      this.clearKeys();
    }
    this.eventBus.emit('pointerlock:changed', { locked: this.pointerLocked });
  };

  private handleContextMenu = (event: MouseEvent): void => {
    event.preventDefault();
  };

  private handleMouseDown = (event: MouseEvent): void => {
    if (event.button === 2) {
      event.preventDefault();
      this.isAimingHeld = true;
      return;
    }
    if (event.button !== 0) return;
    const wasUnlocked = !this.pointerLocked;
    this.isDragging = true;
    if (wasUnlocked) {
      this.requestPointerLock();
      if (this.isAimingHeld || this.laptopAimLatched) {
        this.eventBus.emit('input:fire', {});
      }
      return;
    }
    this.eventBus.emit('input:fire', {});
  };

  private handleMouseUp = (event: MouseEvent): void => {
    if (event.button === 2) {
      this.isAimingHeld = false;
      return;
    }
    if (event.button === 0) {
      this.isDragging = false;
    }
  };

  private handleMouseMove = (event: MouseEvent): void => {
    if (this.pointerLocked || this.isDragging || this.isAimingHeld) {
      this.lookDeltaX += event.movementX;
      this.lookDeltaY += event.movementY;
    }
  };
}
