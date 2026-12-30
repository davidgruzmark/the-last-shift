import type { EventBus, GameEvents } from './EventBus';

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

  private readonly targetElement: HTMLElement;
  private readonly eventBus: EventBus<GameEvents>;

  constructor(targetElement: HTMLElement, eventBus: EventBus<GameEvents>) {
    this.targetElement = targetElement;
    this.eventBus = eventBus;

    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleWindowBlur);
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
  }

  getInputState(): InputState {
    let moveX = 0;
    let moveZ = 0;

    if (this.pressedKeys.has('KeyW') || this.pressedKeys.has('ArrowUp')) moveZ += 1;
    if (this.pressedKeys.has('KeyS') || this.pressedKeys.has('ArrowDown')) moveZ -= 1;
    if (this.pressedKeys.has('KeyD') || this.pressedKeys.has('ArrowRight')) moveX += 1;
    if (this.pressedKeys.has('KeyA') || this.pressedKeys.has('ArrowLeft')) moveX -= 1;

    // Normalize diagonal input so diagonal movement isn't faster.
    const length = Math.hypot(moveX, moveZ);
    if (length > 1) {
      moveX /= length;
      moveZ /= length;
    }

    const sprint =
      this.pressedKeys.has('ShiftLeft') || this.pressedKeys.has('ShiftRight');

    return {
      moveX,
      moveZ,
      sprint,
      jumpPressed: this.jumpQueued,
      handbrake: this.pressedKeys.has('Space'),
      aiming: this.isAimingHeld,
      keyAimHeld: this.pressedKeys.has('KeyV'),
      lookDeltaX: this.lookDeltaX,
      lookDeltaY: this.lookDeltaY,
    };
  }

  consumeFrameDeltas(): void {
    this.jumpQueued = false;
    this.lookDeltaX = 0;
    this.lookDeltaY = 0;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleWindowBlur);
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
    const activeEl =
      typeof document !== 'undefined' ? document.activeElement : null;
    const isTextField =
      (event.target instanceof HTMLElement &&
        (event.target.tagName === 'INPUT' ||
          event.target.tagName === 'TEXTAREA' ||
          event.target.tagName === 'SELECT')) ||
      (activeEl instanceof HTMLElement &&
        (activeEl.tagName === 'INPUT' ||
          activeEl.tagName === 'TEXTAREA' ||
          activeEl.tagName === 'SELECT'));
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
        event.code === 'Digit4') &&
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
    if (event.code === 'KeyP' && isFreshPress) {
      this.eventBus.emit('input:phone', {});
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
    if (event.code === 'KeyF' && isFreshPress) {
      this.eventBus.emit('input:fire', {});
    }
    if (event.code === 'KeyR' && isFreshPress) {
      this.eventBus.emit('input:reload', {});
    }
    if (event.code === 'Escape' && isFreshPress) {
      this.eventBus.emit('input:cancel', {});
    }
    if (event.code === 'F3' && isFreshPress) {
      event.preventDefault();
      this.eventBus.emit('debug:toggled', { visible: true });
    }
    this.pressedKeys.add(event.code);
  };

  private handleKeyUp = (event: KeyboardEvent): void => {
    this.pressedKeys.delete(event.code);
  };

  private handleWindowBlur = (): void => {
    this.pressedKeys.clear();
    this.isDragging = false;
    this.isAimingHeld = false;
    this.jumpQueued = false;
  };

  private handlePointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.targetElement;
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
    if (this.pointerLocked || this.isDragging) {
      this.lookDeltaX += event.movementX;
      this.lookDeltaY += event.movementY;
    }
  };
}
