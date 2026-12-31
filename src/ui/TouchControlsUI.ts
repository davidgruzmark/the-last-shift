import type { InputManager } from '../core/InputManager';
import { i18n } from '../i18n/LocalizationManager';

/** Mobile overlay: left stick, right look pad, and action buttons. */
export class TouchControlsUI {
  private readonly root: HTMLElement;
  private readonly input: InputManager;
  private visible = false;
  private stickPointer: number | null = null;
  private lookPointer: number | null = null;
  private lastLookX = 0;
  private lastLookY = 0;
  private unsubLang: (() => void) | null = null;
  private inVehicle = false;

  constructor(hudRoot: HTMLElement, input: InputManager) {
    this.input = input;
    this.root = document.createElement('div');
    this.root.id = 'touch-controls-layer';
    this.root.className = 'touch-controls-layer hidden';
    this.root.innerHTML = `
      <div class="touch-stick" id="touch-stick">
        <div class="touch-stick-knob" id="touch-stick-knob"></div>
      </div>
      <div class="touch-look" id="touch-look"></div>
      <div class="touch-actions">
        <button type="button" class="touch-btn" id="btn-touch-sprint"></button>
        <button type="button" class="touch-btn" id="btn-touch-jump"></button>
        <button type="button" class="touch-btn" id="btn-touch-interact"></button>
        <button type="button" class="touch-btn" id="btn-touch-vehicle"></button>
        <button type="button" class="touch-btn" id="btn-touch-weapon"></button>
        <button type="button" class="touch-btn" id="btn-touch-fire"></button>
        <button type="button" class="touch-btn" id="btn-touch-pause"></button>
      </div>
    `;
    hudRoot.appendChild(this.root);
    this.bindStick();
    this.bindLook();
    this.bindButtons();
    this.refresh();
    this.unsubLang = i18n.onChange(() => this.refresh());
    this.setVisible(this.shouldShow());
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.root.classList.toggle('hidden', !visible);
    if (!visible) {
      // Hiding mid-press (overlay/dialogue) can swallow the button's
      // pointerup; never leave touch sprint/handbrake latched on.
      this.resetStick();
      this.input.setTouchSprint(false);
      this.input.setTouchHandbrake(false);
    }
  }

  setInVehicle(inVehicle: boolean): void {
    this.inVehicle = inVehicle;
  }

  isVisible(): boolean {
    return this.visible;
  }

  dispose(): void {
    this.unsubLang?.();
    this.input.setTouchSprint(false);
    this.input.setTouchHandbrake(false);
    this.input.setTouchMove(0, 0);
    this.root.remove();
  }

  private shouldShow(): boolean {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  }

  private bindStick(): void {
    const stick = this.root.querySelector<HTMLElement>('#touch-stick')!;
    const knob = this.root.querySelector<HTMLElement>('#touch-stick-knob')!;
    const update = (clientX: number, clientY: number): void => {
      const rect = stick.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const max = rect.width * 0.38;
      const len = Math.hypot(dx, dy) || 1;
      const clamped = Math.min(max, len);
      const nx = (dx / len) * (clamped / max);
      const ny = (dy / len) * (clamped / max);
      knob.style.transform = `translate(${(dx / len) * clamped}px, ${(dy / len) * clamped}px)`;
      this.input.setTouchMove(nx, -ny);
    };
    stick.addEventListener('pointerdown', (e) => {
      this.stickPointer = e.pointerId;
      stick.setPointerCapture(e.pointerId);
      update(e.clientX, e.clientY);
    });
    stick.addEventListener('pointermove', (e) => {
      if (this.stickPointer !== e.pointerId) return;
      update(e.clientX, e.clientY);
    });
    const end = (e: PointerEvent): void => {
      if (this.stickPointer !== e.pointerId) return;
      this.resetStick();
    };
    stick.addEventListener('pointerup', end);
    stick.addEventListener('pointercancel', end);
  }

  private bindLook(): void {
    const look = this.root.querySelector<HTMLElement>('#touch-look')!;
    look.addEventListener('pointerdown', (e) => {
      this.lookPointer = e.pointerId;
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
      look.setPointerCapture(e.pointerId);
    });
    look.addEventListener('pointermove', (e) => {
      if (this.lookPointer !== e.pointerId) return;
      this.input.addTouchLook(e.clientX - this.lastLookX, e.clientY - this.lastLookY);
      this.lastLookX = e.clientX;
      this.lastLookY = e.clientY;
    });
    const end = (e: PointerEvent): void => {
      if (this.lookPointer !== e.pointerId) return;
      this.lookPointer = null;
    };
    look.addEventListener('pointerup', end);
    look.addEventListener('pointercancel', end);
  }

  private bindButtons(): void {
    const sprint = this.root.querySelector<HTMLButtonElement>('#btn-touch-sprint')!;
    sprint.addEventListener('pointerdown', (e) => {
      // Capture so sliding the finger off the button still delivers the
      // release here instead of latching sprint on.
      try {
        sprint.setPointerCapture(e.pointerId);
      } catch {
        // Pointer capture is best-effort; leave/cancel handlers below cover it.
      }
      this.input.setTouchSprint(true);
    });
    sprint.addEventListener('pointerup', () => this.input.setTouchSprint(false));
    sprint.addEventListener('pointercancel', () => this.input.setTouchSprint(false));
    sprint.addEventListener('pointerleave', () => this.input.setTouchSprint(false));
    sprint.addEventListener('lostpointercapture', () => this.input.setTouchSprint(false));

    this.root.querySelector('#btn-touch-jump')!.addEventListener('pointerdown', () => {
      if (this.inVehicle) this.input.setTouchHandbrake(true);
      else this.input.queueTouchJump();
    });
    this.root.querySelector('#btn-touch-jump')!.addEventListener('pointerup', () => {
      this.input.setTouchHandbrake(false);
    });
    this.root.querySelector('#btn-touch-jump')!.addEventListener('pointercancel', () => {
      this.input.setTouchHandbrake(false);
    });
    this.root.querySelector('#btn-touch-interact')!.addEventListener('pointerdown', () => {
      this.input.emitTouchInteract();
    });
    this.root.querySelector('#btn-touch-vehicle')!.addEventListener('pointerdown', () => {
      this.input.emitTouchInteract();
    });
    this.root.querySelector('#btn-touch-weapon')!.addEventListener('pointerdown', () => {
      this.input.emitTouchWeaponToggle();
    });
    this.root.querySelector('#btn-touch-fire')!.addEventListener('pointerdown', () => {
      this.input.emitTouchFire();
    });
    this.root.querySelector('#btn-touch-pause')!.addEventListener('pointerdown', () => {
      this.input.emitTouchPause();
    });
  }

  private resetStick(): void {
    this.stickPointer = null;
    this.input.setTouchMove(0, 0);
    const knob = this.root.querySelector<HTMLElement>('#touch-stick-knob');
    if (knob) knob.style.transform = 'translate(0, 0)';
  }

  private refresh(): void {
    this.root.querySelector('#btn-touch-sprint')!.textContent = i18n.t('touch.sprint');
    this.root.querySelector('#btn-touch-jump')!.textContent = i18n.t('touch.jump');
    this.root.querySelector('#btn-touch-interact')!.textContent = i18n.t('touch.interact');
    this.root.querySelector('#btn-touch-vehicle')!.textContent = i18n.t('touch.vehicle');
    this.root.querySelector('#btn-touch-weapon')!.textContent = i18n.t('touch.weapon');
    this.root.querySelector('#btn-touch-fire')!.textContent = i18n.t('touch.fire');
    this.root.querySelector('#btn-touch-pause')!.textContent = i18n.t('touch.pause');
  }
}
