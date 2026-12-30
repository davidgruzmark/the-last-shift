import * as THREE from 'three';
import type { WorldZoneId } from '../config/constants';
import type { GraphicsQuality } from '../config/graphicsPresets';
import type { PlayerAnimState } from '../core/EventBus';

export type ActiveOverlay =
  | 'none'
  | 'onboarding'
  | 'dialogue'
  | 'cutscene'
  | 'computer'
  | 'phone'
  | 'collection'
  | 'settings'
  | 'steak'
  | 'mission_complete'
  | 'ending'
  | 'menu'
  | 'pause'
  | 'map'
  | 'missions';

export interface GameState {
  graphicsQuality: GraphicsQuality;
  debugVisible: boolean;
  isPointerLocked: boolean;
  fps: number;
  currentZone: WorldZoneId;
  playerFloor: 1 | 2 | 3;
  playerPosition: THREE.Vector3;
  playerVelocity: THREE.Vector3;
  playerAnimState: PlayerAnimState;
  playerGrounded: boolean;
  cameraDistance: number;
  collectedItems: string[];
  totalCollectibles: number;
  activePrompt: string | null;
  activeOverlay: ActiveOverlay;
  unreadMessages: number;
  money: number;
  activeMissionId: string | null;
  activeMissionNumber: number;
  activeCampaignOrdinal: number | null;
  activeMissionTitle: string | null;
  activeObjectiveTitle: string | null;
  completedMissions: string[];
  missionTestingMode: boolean;
  activeTestActivityId: string | null;
  hasControlRoomKey: boolean;
  hasKeycard: boolean;
  weaponDrawn: boolean;
  aimMode: 'toggle' | 'hold';
  weaponHintUnlocked: boolean;
  shiftClockText: string;
  onboardingActive: boolean;
  footballMode: 'none' | 'match' | 'freeplay';
  perfumesCollected: number;
  perfumesTotal: number;
  watchesCollected: number;
  watchesTotal: number;
  beersCollected: number;
  beersTotal: number;
  slowMoUnlocked: boolean;
  slowMoActive: boolean;
  slowMoRemaining: number;
  slowMoCooldown: number;
  inVehicle: boolean;
  vehicleSpeedKmh: number;
  vehicleGear: 'P' | 'D' | 'R';
  vehicleHeadlights: boolean;
  vehicleHandbrake: boolean;
}

export function createInitialGameState(): GameState {
  return {
    graphicsQuality: 'medium',
    debugVisible: false,
    isPointerLocked: false,
    fps: 60,
    currentZone: 'Control Room',
    playerFloor: 1,
    playerPosition: new THREE.Vector3(),
    playerVelocity: new THREE.Vector3(),
    playerAnimState: 'idle',
    playerGrounded: true,
    cameraDistance: 4.2,
    collectedItems: [],
    totalCollectibles: 0,
    activePrompt: null,
    activeOverlay: 'none',
    unreadMessages: 0,
    money: 0,
    activeMissionId: null,
    activeMissionNumber: 0,
    activeCampaignOrdinal: null,
    activeMissionTitle: null,
    activeObjectiveTitle: null,
    completedMissions: [],
    missionTestingMode: false,
    activeTestActivityId: null,
    hasControlRoomKey: true,
    hasKeycard: false,
    weaponDrawn: false,
    aimMode: 'toggle',
    weaponHintUnlocked: false,
    shiftClockText: '08:05',
    onboardingActive: false,
    footballMode: 'none',
    perfumesCollected: 0,
    perfumesTotal: 4,
    watchesCollected: 0,
    watchesTotal: 4,
    beersCollected: 0,
    beersTotal: 4,
    slowMoUnlocked: false,
    slowMoActive: false,
    slowMoRemaining: 0,
    slowMoCooldown: 0,
    inVehicle: false,
    vehicleSpeedKmh: 0,
    vehicleGear: 'P',
    vehicleHeadlights: true,
    vehicleHandbrake: false,
  };
}
