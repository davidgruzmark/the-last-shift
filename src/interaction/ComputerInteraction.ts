import * as THREE from 'three';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from './Interactable';

export interface CameraFeedInfo {
  id: string;
  name: string;
  label: string;
  location: string;
  status: string;
  accent: string;
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

export const SECURITY_CAMERA_FEEDS: readonly CameraFeedInfo[] = [
  {
    id: 'CAM 01',
    name: 'IKEA Showroom',
    label: 'CAM 01 — IKEA SHOWROOM',
    location: 'Floor 2 Showroom, Atrium & Restaurant',
    status: 'NORMAL · SHOWROOM FLOOR CLEAR',
    accent: '#1E90FF',
    position: new THREE.Vector3(29.6, 9.6, 12.0),
    lookAt: new THREE.Vector3(15.0, 6.2, 1.5),
  },
  {
    id: 'CAM 02',
    name: 'Parking Lot',
    label: 'CAM 02 — PARKING LOT',
    location: 'Rishon LeZion Lot & 2-Lane Access Loop',
    status: 'NORMAL · PERIMETER & ROAD CLEAR',
    accent: '#FFDA1A',
    position: new THREE.Vector3(44.5, 9.2, 62.0),
    lookAt: new THREE.Vector3(20.0, 1.4, 34.0),
  },
  {
    id: 'CAM 03',
    name: 'Main Entrance',
    label: 'CAM 03 — MAIN ENTRANCE',
    location: 'Checkout Lanes & Sliding Glass Doors',
    status: 'NORMAL · ENTRANCE SENSORS ACTIVE',
    accent: '#2ECC71',
    position: new THREE.Vector3(13.5, 4.4, 15.2),
    lookAt: new THREE.Vector3(21.0, 1.4, 25.2),
  },
  {
    id: 'CAM 04',
    name: 'Warehouse',
    label: 'CAM 04 — WAREHOUSE',
    location: 'High-Bay Self-Serve Aisles & Forklifts',
    status: 'ALERT · MOTION DETECTED IN AISLE 02',
    accent: '#FF5A5F',
    position: new THREE.Vector3(16.5, 7.2, -15.2),
    lookAt: new THREE.Vector3(24.0, 2.0, -30.0),
  },
  {
    // Hall beside the Control Room, covering Dani's spot (10.6, 0, 1.4)
    // and the control-room east door from the hall's south-east corner.
    id: 'CAM 05',
    name: 'Dani Hall',
    label: 'CAM 05 — DANI HALL (CONTROL)',
    location: 'Market Hall beside Control Room · Dani',
    status: 'NORMAL · HALL CLEAR',
    accent: '#A78BFA',
    position: new THREE.Vector3(17.6, 3.7, 6.9),
    lookAt: new THREE.Vector3(10.1, 1.05, 1.1),
  },
  {
    // Mounted on the IKEA building facade, looking OUT over the lot
    // (CAM 02 is the reverse angle, from the lot back at the store).
    id: 'CAM 06',
    name: 'Parking — Building View',
    label: 'CAM 06 — PARKING (FROM IKEA)',
    location: 'IKEA Facade over Customer Parking Lot',
    status: 'NORMAL · LOT & ROAD CLEAR',
    accent: '#F59E0B',
    position: new THREE.Vector3(21.0, 7.9, 24.9),
    lookAt: new THREE.Vector3(17.5, 0.7, 44.0),
  },
] as const;

/** Discrete CCTV zoom steps (multiplier over the base 62° feed FOV). */
export const CCTV_ZOOM_STEPS: readonly number[] = [1, 1.5, 2, 3, 4];
export const CCTV_MAX_ZOOM = CCTV_ZOOM_STEPS[CCTV_ZOOM_STEPS.length - 1];

export type ComputerChangeReason = 'open' | 'camera' | 'zoom' | 'close';

/**
 * Interactive security workstation computer in the Control Room.
 * Owns the terminal UI state: open/closed, selected camera, and feed zoom.
 */
export class ComputerInteraction implements Interactable {
  readonly id = 'control-room-computer';
  readonly type = 'computer' as const;
  readonly floor = 1 as const;
  readonly radius = 2.8;

  private readonly worldPos: THREE.Vector3;
  private readonly eventBus?: EventBus<GameEvents>;
  private open = false;
  private activeCam = 0;
  private zoomIndex = 0;

  constructor(worldPos: THREE.Vector3, eventBus?: EventBus<GameEvents>) {
    this.worldPos = worldPos.clone();
    this.eventBus = eventBus;
  }

  getWorldPosition(): THREE.Vector3 {
    return this.worldPos;
  }

  isOpen(): boolean {
    return this.open;
  }

  getActiveCamera(): number {
    return this.activeCam;
  }

  /** Current feed zoom multiplier (1 = full frame). */
  getZoom(): number {
    return CCTV_ZOOM_STEPS[this.zoomIndex];
  }

  canZoomIn(): boolean {
    return this.zoomIndex < CCTV_ZOOM_STEPS.length - 1;
  }

  canZoomOut(): boolean {
    return this.zoomIndex > 0;
  }

  zoomIn(): number {
    if (this.canZoomIn()) {
      this.zoomIndex += 1;
      this.emitState('zoom');
    }
    return this.getZoom();
  }

  zoomOut(): number {
    if (this.canZoomOut()) {
      this.zoomIndex -= 1;
      this.emitState('zoom');
    }
    return this.getZoom();
  }

  /** Snap to the nearest zoom step (clamped to the supported range). */
  setZoom(zoom: number): number {
    let best = 0;
    for (let i = 0; i < CCTV_ZOOM_STEPS.length; i++) {
      if (Math.abs(CCTV_ZOOM_STEPS[i] - zoom) < Math.abs(CCTV_ZOOM_STEPS[best] - zoom)) {
        best = i;
      }
    }
    if (best !== this.zoomIndex) {
      this.zoomIndex = best;
      this.emitState('zoom');
    }
    return this.getZoom();
  }

  resetZoom(): void {
    if (this.zoomIndex !== 0) {
      this.zoomIndex = 0;
      this.emitState('zoom');
    }
  }

  canInteract(): boolean {
    return !this.open;
  }

  getPromptText(): string {
    return i18n.t('prompt.computer');
  }

  onInteract(): void {
    this.open = true;
    this.zoomIndex = 0;
    this.emitState('open');
  }

  selectCamera(index: number): void {
    if (index < 0 || index >= SECURITY_CAMERA_FEEDS.length) return;
    this.activeCam = index;
    this.emitState('camera');
  }

  close(): void {
    if (!this.open) return;
    this.open = false;
    this.zoomIndex = 0;
    this.emitState('close');
  }

  private emitState(reason: ComputerChangeReason): void {
    this.eventBus?.emit('computer:changed', {
      open: this.open,
      activeCam: this.activeCam,
      zoom: this.getZoom(),
      reason,
    });
  }
}
