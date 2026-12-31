import * as THREE from 'three';
import { createNpcModel, type NpcModelResult } from '../assets/characters/NpcModel';
import { createPerfumeBottle } from '../assets/collectibles/PerfumeBottleModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import {
  createRoundedBoxGeometry,
  createTintedWindowMaterial,
} from '../assets/vehicles/CarBodyKit';
import { createDrivableCarModel, type DrivableCarRig } from '../assets/vehicles/DrivableCarModel';
import { sfx } from '../audio/SoundEffects';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from '../interaction/Interactable';
import type { DialogueLine } from '../npcs/DialogueManager';
import type { CollisionManager } from '../world/CollisionManager';

export type PolicePickupPhase =
  | 'idle'
  | 'arriving'
  | 'officer-out'
  | 'boarding'
  | 'officer-in'
  | 'departing'
  | 'done';

/** Minimal suspect surface the sequence drives (ParkingLotSuspectActor satisfies it). */
export interface PoliceSuspectHandle {
  readonly id: string;
  getWorldPosition(): THREE.Vector3;
  setVisible(visible: boolean): void;
  walkHandsUpStep(dt: number, target: THREE.Vector3, speed?: number): boolean;
  teleportTo(pos: THREE.Vector3, facingYaw?: number): void;
  faceToward(target: THREE.Vector3): void;
}

/** Minimal mission surface (MissionManager satisfies it structurally). */
export interface PoliceMissionHandle {
  getActiveMission(): { id: string } | null;
  getActiveObjective(): { id: string } | null;
  getStatus(): string;
  notifyInteract(targetId: string): void;
  /** Optional: lets arrival counting derive a prior break-in from the save. */
  hasCompletedMission?(missionId: string): boolean;
}

/** The two break-ins the police collect suspects from. */
export type PoliceSceneId = 'm0' | 'm8';

/** Custody callbacks for one scene's suspects. */
export interface PoliceCustodyHandle {
  getSuspects: () => readonly PoliceSuspectHandle[];
  prepareCustody: () => void;
  markTakenAway: () => void;
  releaseCustody: () => void;
}

export interface PoliceDialogueHandle {
  isActive(): boolean;
  start(npcName: string, lines: DialogueLine[], onClose?: () => void): void;
  close(): void;
  getCurrentLine(): DialogueLine | null;
  registerSpeaker(
    name: string,
    position: THREE.Vector3,
    facingYaw: number,
    eyeHeight?: number,
    seated?: boolean,
  ): void;
}

/** Officer lines during boarding (EN fallback; translations via m0.police.1-2). */
export const M0_POLICE_LINES: DialogueLine[] = [
  {
    speaker: 'POLICE OFFICER',
    speakerKey: 'speaker.POLICE OFFICER',
    text: 'Police! Nobody move. Kfir, we will take it from here—three suspects, one broken window, and a lot of explaining to do.',
    textKey: 'm0.police.1',
  },
  {
    speaker: 'POLICE OFFICER',
    speakerKey: 'speaker.POLICE OFFICER',
    text: 'You three picked the wrong parking lot, and definitely the wrong shift.',
    textKey: 'm0.police.2',
  },
];

/** Officer lines for the Security Breach burglars (translations via m8.police.1-2). */
export const M8_POLICE_LINES: DialogueLine[] = [
  {
    speaker: 'POLICE OFFICER',
    speakerKey: 'speaker.POLICE OFFICER',
    text: 'Police! Hands where I can see them. Kfir, two burglars and a van full of stolen hardware—we will take it from here.',
    textKey: 'm8.police.1',
  },
  {
    speaker: 'POLICE OFFICER',
    speakerKey: 'speaker.POLICE OFFICER',
    text: 'You two picked the wrong store, and definitely the wrong security guard.',
    textKey: 'm8.police.2',
  },
];

/**
 * Thrown in only on the SECOND police arrival of the shift, whichever
 * break-in that turns out to be (campaign order, F3 test launches, or a
 * save restored after the first pickup).
 */
export const POLICE_SECOND_TIME_LINE: DialogueLine = {
  speaker: 'POLICE OFFICER',
  speakerKey: 'speaker.POLICE OFFICER',
  text: 'Wait—Kfir? Second break-in today. At this rate we are putting your parking lot on our patrol route.',
  textKey: 'police.secondTime.1',
};

/** Rendezvous on the open promenade lane, south of Lior's car, facing west. */
export const M0_POLICE_RENDEZVOUS = new THREE.Vector3(24.0, 0, 47.6);
export const M0_POLICE_RENDEZVOUS_YAW = -Math.PI / 2;
/** Where the leader drops the Jimmy Choo bottle while boarding. Fixed so a
 *  reload during m0-recover-perfume restores it deterministically. */
export const M0_PERFUME_DROP_POSITION = new THREE.Vector3(25.6, 0, 50.3);
export const M0_POLICE_COLLIDER_ID = 'm0-police-car';

interface PathPoint {
  pos: THREE.Vector3;
  speed: number;
}

/** Boulevard (south road) -> east driveway (curb gap x 28.5..37) -> promenade. */
export const M0_POLICE_ARRIVE_PATH: readonly PathPoint[] = [
  { pos: new THREE.Vector3(40.0, 0, 67.0), speed: 9.0 },
  { pos: new THREE.Vector3(34.5, 0, 66.0), speed: 6.0 },
  { pos: new THREE.Vector3(33.0, 0, 60.0), speed: 5.0 },
  { pos: new THREE.Vector3(33.0, 0, 53.0), speed: 4.5 },
  { pos: new THREE.Vector3(30.5, 0, 48.2), speed: 3.5 },
  { pos: new THREE.Vector3(26.5, 0, 47.6), speed: 2.5 },
  { pos: M0_POLICE_RENDEZVOUS.clone(), speed: 0 },
];
const ARRIVE_START = new THREE.Vector3(64.0, 0, 67.0);

/** West along promenade -> west driveway (curb gap x 2..20.5) -> boulevard exit. */
export const M0_POLICE_DEPART_PATH: readonly PathPoint[] = [
  { pos: new THREE.Vector3(17.0, 0, 47.6), speed: 5.0 },
  { pos: new THREE.Vector3(12.5, 0, 49.8), speed: 4.5 },
  { pos: new THREE.Vector3(10.2, 0, 56.0), speed: 5.0 },
  { pos: new THREE.Vector3(10.2, 0, 64.0), speed: 6.0 },
  { pos: new THREE.Vector3(7.0, 0, 67.0), speed: 8.0 },
  { pos: new THREE.Vector3(-14.0, 0, 67.0), speed: 10.0 },
  { pos: new THREE.Vector3(-36.0, 0, 67.0), speed: 10.0 },
];

/** Hard caps (seconds) per phase; on expiry the phase snaps to its end state. */
export const M0_POLICE_PHASE_CAPS: Record<Exclude<PolicePickupPhase, 'idle' | 'done'>, number> = {
  arriving: 16,
  'officer-out': 3.5,
  boarding: 18,
  'officer-in': 3.5,
  departing: 16,
};
const THIEF_BOARD_WATCHDOG_SEC = 12;

const DRIVER_DOOR = new THREE.Vector3(23.65, 0, 48.55);
const OFFICER_STAND = new THREE.Vector3(22.9, 0, 49.5);
const REAR_DOOR_POINT = new THREE.Vector3(24.75, 0, 49.3);
const QUEUE_SLOTS: readonly THREE.Vector3[] = [
  new THREE.Vector3(26.2, 0, 49.8),
  new THREE.Vector3(27.6, 0, 50.0),
  new THREE.Vector3(29.0, 0, 49.8),
];

/**
 * Security Breach rendezvous: west of the burglars' getaway van
 * (24, 0, 48 — exactly where the m0 car stops, so m8 cannot reuse that
 * spot), facing east with the boarding side north. The car arrives via
 * the west driveway and departs east, swinging south around the van.
 */
export const M8_POLICE_RENDEZVOUS = new THREE.Vector3(17.0, 0, 47.6);
export const M8_POLICE_RENDEZVOUS_YAW = Math.PI / 2;
const M8_ARRIVE_START = new THREE.Vector3(-36.0, 0, 67.0);

/** Boulevard (west) -> west driveway (curb gap x 2..20.5) -> promenade. */
export const M8_POLICE_ARRIVE_PATH: readonly PathPoint[] = [
  { pos: new THREE.Vector3(-14.0, 0, 67.0), speed: 9.0 },
  { pos: new THREE.Vector3(7.0, 0, 67.0), speed: 8.0 },
  { pos: new THREE.Vector3(10.2, 0, 64.0), speed: 6.0 },
  { pos: new THREE.Vector3(10.2, 0, 56.0), speed: 5.0 },
  { pos: new THREE.Vector3(12.5, 0, 49.8), speed: 4.5 },
  { pos: new THREE.Vector3(15.0, 0, 47.8), speed: 2.5 },
  { pos: M8_POLICE_RENDEZVOUS.clone(), speed: 0 },
];

/** East along the promenade, south around the van, out the east driveway. */
export const M8_POLICE_DEPART_PATH: readonly PathPoint[] = [
  { pos: new THREE.Vector3(20.0, 0, 51.6), speed: 4.5 },
  { pos: new THREE.Vector3(29.0, 0, 51.6), speed: 5.5 },
  { pos: new THREE.Vector3(33.0, 0, 54.0), speed: 5.0 },
  { pos: new THREE.Vector3(33.0, 0, 60.0), speed: 5.5 },
  { pos: new THREE.Vector3(34.5, 0, 66.0), speed: 7.0 },
  { pos: new THREE.Vector3(44.0, 0, 67.0), speed: 9.0 },
  { pos: new THREE.Vector3(68.0, 0, 67.0), speed: 10.0 },
];

interface PoliceSceneGeometry {
  missionId: string;
  objectiveId: string;
  doneTargetId: string;
  eventId: string;
  rendezvous: THREE.Vector3;
  rendezvousYaw: number;
  arriveStart: THREE.Vector3;
  arriveStartYaw: number;
  arrivePath: readonly PathPoint[];
  departPath: readonly PathPoint[];
  driverDoor: THREE.Vector3;
  officerStand: THREE.Vector3;
  officerStandYaw: number;
  rearDoorPoint: THREE.Vector3;
  queueSlots: readonly THREE.Vector3[];
  /** Facing yaw for the boarding watchdog teleport (toward the car). */
  boardedYaw: number;
  lines: DialogueLine[];
  // Cutscene camera framing (see computePoliceCameraPose).
  boardingCamOffset: THREE.Vector3;
  boardingAnchor: THREE.Vector3;
  centroidClamp: { minX: number; maxX: number; minZ: number; maxZ: number };
  arrivingCamOffset: THREE.Vector3;
  arrivingSubjectMinX: number;
  arrivingSubjectMaxX: number;
  departingCamPos: THREE.Vector3;
  departingLookMinX: number;
  departingLookMaxX: number;
}

const POLICE_SCENES: Record<PoliceSceneId, PoliceSceneGeometry> = {
  m0: {
    missionId: 'mission-00',
    objectiveId: 'm0-police-pickup',
    doneTargetId: 'm0-police-done',
    eventId: 'm0_police_arrive',
    rendezvous: M0_POLICE_RENDEZVOUS,
    rendezvousYaw: M0_POLICE_RENDEZVOUS_YAW,
    arriveStart: ARRIVE_START,
    arriveStartYaw: -Math.PI / 2,
    arrivePath: M0_POLICE_ARRIVE_PATH,
    departPath: M0_POLICE_DEPART_PATH,
    driverDoor: DRIVER_DOOR,
    officerStand: OFFICER_STAND,
    officerStandYaw: Math.PI / 2,
    rearDoorPoint: REAR_DOOR_POINT,
    queueSlots: QUEUE_SLOTS,
    boardedYaw: -Math.PI / 2,
    lines: M0_POLICE_LINES,
    boardingCamOffset: new THREE.Vector3(8.6, 3.7, 8.8),
    boardingAnchor: new THREE.Vector3(25.4, 1.05, 48.9),
    centroidClamp: { minX: 19, maxX: 32, minZ: 44, maxZ: 54 },
    arrivingCamOffset: new THREE.Vector3(6.5, 4.4, -9.5),
    arrivingSubjectMinX: -Infinity,
    arrivingSubjectMaxX: 44,
    departingCamPos: new THREE.Vector3(15.5, 4.3, 38.5),
    departingLookMinX: -18,
    departingLookMaxX: Infinity,
  },
  m8: {
    missionId: 'mission-08',
    objectiveId: 'm8-police-pickup',
    doneTargetId: 'm8-police-done',
    eventId: 'm8_police_arrive',
    rendezvous: M8_POLICE_RENDEZVOUS,
    rendezvousYaw: M8_POLICE_RENDEZVOUS_YAW,
    arriveStart: M8_ARRIVE_START,
    arriveStartYaw: Math.PI / 2,
    arrivePath: M8_POLICE_ARRIVE_PATH,
    departPath: M8_POLICE_DEPART_PATH,
    driverDoor: new THREE.Vector3(17.35, 0, 46.65),
    officerStand: new THREE.Vector3(18.1, 0, 45.7),
    officerStandYaw: -Math.PI / 2,
    rearDoorPoint: new THREE.Vector3(16.25, 0, 45.9),
    queueSlots: [
      new THREE.Vector3(14.8, 0, 45.4),
      new THREE.Vector3(13.4, 0, 45.2),
    ],
    boardedYaw: 0,
    lines: M8_POLICE_LINES,
    boardingCamOffset: new THREE.Vector3(8.6, 3.7, -8.8),
    boardingAnchor: new THREE.Vector3(16.4, 1.05, 46.2),
    centroidClamp: { minX: 12, maxX: 29, minZ: 42, maxZ: 50 },
    // West approach: camera stays west/north of the car so the south
    // parking row never blocks the shot.
    arrivingCamOffset: new THREE.Vector3(-2.0, 4.6, -8.0),
    arrivingSubjectMinX: -3,
    arrivingSubjectMaxX: Infinity,
    departingCamPos: new THREE.Vector3(15.5, 4.3, 38.5),
    departingLookMinX: -18,
    departingLookMaxX: 42,
  },
};

const M0_OBJECTIVE_ORDER: readonly string[] = [
  'm0-talk-lior',
  'm0-check-cctv',
  'm0-head-outside',
  'm0-question-suspects',
  'm0-stop-suspects',
  'm0-police-pickup',
  'm0-recover-perfume',
  'm0-return-lior',
];

/** Pure bottle-eligibility rule, unit-tested directly. */
export function isM0PerfumeCollectable(
  missionId: string | null | undefined,
  objectiveId: string | null | undefined,
  alreadyCollected: boolean,
): boolean {
  return missionId === 'mission-00' && objectiveId === 'm0-recover-perfume' && !alreadyCollected;
}

type ThiefBoardState = 'to-queue' | 'to-door' | 'boarded';

export interface PoliceCameraPose {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

/**
 * Cutscene camera for the arrest, computed purely from scene anchors
 * (rendezvous, queue slots, officer stand, live car position, thief
 * centroid) — never from Kfir, wherever he happened to stop. The old
 * framing was the normal follow camera locked on Kfir's back, with the
 * arrest happening on the other side of him.
 *
 * - arriving: tracking shot north-east of the car looking south-west, so
 *   the car drives into frame toward the rendezvous beyond it.
 * - officer-out / boarding / officer-in: south-east vantage on the
 *   boarding side (queue/officer/rear door are south of the car), wide
 *   enough for car + officer + all three thieves; lookAt blends the
 *   rendezvous with the thieves' centroid (clamped) so thieves who
 *   stopped far away are still framed as they walk in.
 * - departing: fixed north-west vantage watching the car leave.
 *
 * `lookYawOffset`/`lookPitchOffset` (radians, clamped) let the player
 * glance around the shot with the mouse without losing the subject.
 */
export function computePoliceCameraPose(
  phase: PolicePickupPhase,
  carPos: THREE.Vector3,
  thiefCentroid: THREE.Vector3 | null,
  lookYawOffset = 0,
  lookPitchOffset = 0,
  sceneId: PoliceSceneId = 'm0',
): PoliceCameraPose {
  const scene = POLICE_SCENES[sceneId];
  const rendezvous = scene.rendezvous;
  let position: THREE.Vector3;
  let lookAt: THREE.Vector3;
  if (phase === 'arriving') {
    const subject = new THREE.Vector3(
      THREE.MathUtils.clamp(carPos.x, scene.arrivingSubjectMinX, scene.arrivingSubjectMaxX),
      0,
      Math.min(carPos.z, 65),
    );
    position = subject.clone().add(scene.arrivingCamOffset);
    lookAt = subject
      .clone()
      .multiplyScalar(0.62)
      .add(rendezvous.clone().multiplyScalar(0.38))
      .add(new THREE.Vector3(0, 1.0, 0));
  } else if (phase === 'departing' || phase === 'done') {
    position = scene.departingCamPos.clone();
    lookAt = new THREE.Vector3(
      THREE.MathUtils.clamp(carPos.x, scene.departingLookMinX, scene.departingLookMaxX),
      1.0,
      Math.min(carPos.z, 66),
    );
  } else {
    position = rendezvous.clone().add(scene.boardingCamOffset);
    const anchor = scene.boardingAnchor.clone();
    if (thiefCentroid) {
      const clamp = scene.centroidClamp;
      const clamped = new THREE.Vector3(
        THREE.MathUtils.clamp(thiefCentroid.x, clamp.minX, clamp.maxX),
        1.05,
        THREE.MathUtils.clamp(thiefCentroid.z, clamp.minZ, clamp.maxZ),
      );
      lookAt = anchor.multiplyScalar(0.75).add(clamped.multiplyScalar(0.25));
    } else {
      lookAt = anchor;
    }
  }
  const yawOff = THREE.MathUtils.clamp(lookYawOffset, -0.55, 0.55);
  const pitchOff = THREE.MathUtils.clamp(lookPitchOffset, -0.3, 0.3);
  if (yawOff !== 0 || pitchOff !== 0) {
    const dir = lookAt.clone().sub(position);
    const dist = dir.length();
    dir.normalize();
    const yaw = Math.atan2(dir.x, dir.z) + yawOff;
    const pitch = Math.asin(THREE.MathUtils.clamp(dir.y, -1, 1)) + pitchOff;
    const cosPitch = Math.cos(pitch);
    lookAt = position
      .clone()
      .add(
        new THREE.Vector3(
          Math.sin(yaw) * cosPitch,
          Math.sin(pitch),
          Math.cos(yaw) * cosPitch,
        ).multiplyScalar(dist),
      );
  }
  return { position, lookAt };
}

interface ThiefCustody {
  handle: PoliceSuspectHandle;
  state: ThiefBoardState;
  timer: number;
}

/** Lettering on the patrol car itself: English only, by design. */
export const POLICE_LIVERY_TEXT = 'POLICE';

function createPoliceLiveryTexture(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 224;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  // White door panel, deep-blue band along the bottom, gold pinstripe above it.
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  grad.addColorStop(0, '#ffffff');
  grad.addColorStop(1, '#e2e8f0');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#1e40af';
  ctx.fillRect(0, 168, canvas.width, 56);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(0, 158, canvas.width, 6);
  // Shield badge with a star, ahead of the lettering.
  ctx.save();
  ctx.translate(118, 82);
  ctx.beginPath();
  ctx.moveTo(-44, -58);
  ctx.lineTo(44, -58);
  ctx.lineTo(44, 6);
  ctx.quadraticCurveTo(44, 44, 0, 66);
  ctx.quadraticCurveTo(-44, 44, -44, 6);
  ctx.closePath();
  ctx.fillStyle = '#172554';
  ctx.fill();
  ctx.lineWidth = 6;
  ctx.strokeStyle = '#facc15';
  ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 10; i += 1) {
    const angle = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const r = i % 2 === 0 ? 30 : 13;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r - 2;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#facc15';
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = '#172554';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 118px Arial, sans-serif';
  ctx.fillText(POLICE_LIVERY_TEXT, 600, 84);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Police pickup cutscene for both break-ins + Jimmy Choo bottle prop.
 *
 * Triggered by the `m0_police_arrive` / `m8_police_arrive` script events
 * (the police-pickup objectives' onStartEvents, which refire on restore).
 * A marked police car drives in from the boulevard, an officer steps out,
 * the stopped suspects walk hands-up and board, and the car departs —
 * then `notifyInteract('<scene>-police-done')` fires exactly once. Every
 * phase has a hard time cap with snap-to-end, [E]/Esc skips via skip(),
 * and start() is idempotent so a mid-sequence reload simply restarts it.
 *
 * Arrival counting: the officer throws the "second break-in today" remark
 * only on the second distinct arrival — derived from the other mission
 * already being completed (campaign/save) or from this session having
 * already run the other scene (F3 test launches in either order).
 *
 * The perfume bottle is mission-scoped (not part of the collectible
 * catalog): it appears at the boarding drop point and is collectable only
 * during m0-recover-perfume, reporting `m0-jimmy-choo-bottle`.
 */
export class PolicePickupSystem {
  readonly group = new THREE.Group();
  private readonly missions: PoliceMissionHandle;
  private readonly dialogue?: PoliceDialogueHandle;
  private readonly collision?: CollisionManager;
  private readonly custodyByScene: Record<PoliceSceneId, PoliceCustodyHandle>;
  private readonly onStateChange?: (active: boolean) => void;
  private readonly onNotice?: (msg: string) => void;
  private readonly sirenOn: () => void;
  private readonly sirenOff: () => void;
  private readonly sirenUpdate: (distanceM: number, radialVelocityMps: number) => void;
  private readonly getListenerPosition?: () => THREE.Vector3;

  private readonly carRig: DrivableCarRig;
  private readonly lightRedMat: THREE.MeshStandardMaterial;
  private readonly lightBlueMat: THREE.MeshStandardMaterial;
  private readonly lightBarGlow: THREE.PointLight;
  private readonly rearDoor: THREE.Mesh;
  private readonly officerRig: NpcModelResult;
  private readonly bottleGroup: THREE.Group;
  private readonly bottleSparkles: THREE.Object3D[];
  private readonly bottleInteractable: Interactable;

  private phase: PolicePickupPhase = 'idle';
  private phaseTimer = 0;
  private notified = false;
  private dialogueStartedByUs = false;
  private dialogueLineKeys: readonly string[] = [];
  private currentScene: PoliceSceneId = 'm0';
  /** Scenes whose police have already arrived this session (F3-aware). */
  private readonly arrivedScenes = new Set<PoliceSceneId>();
  private remarkThisArrival = false;

  private carPos = ARRIVE_START.clone();
  private carYaw = -Math.PI / 2;
  private carSpeed = 0;
  private pathIdx = 0;
  private lightTimer = 0;

  private officerPos = DRIVER_DOOR.clone();
  private officerYaw = Math.PI / 2;
  private officerWalkCycle = 0;

  private thieves: ThiefCustody[] = [];
  private bottleCollected = false;
  private bottleTimer = 0;

  constructor(options: {
    missions: PoliceMissionHandle;
    palette: MaterialPalette;
    getSuspects: () => readonly PoliceSuspectHandle[];
    prepareCustody: () => void;
    markTakenAway: () => void;
    releaseCustody: () => void;
    /** Security Breach burglar custody; absent = m8 scene boards nobody. */
    breachCustody?: PoliceCustodyHandle;
    dialogue?: PoliceDialogueHandle;
    collision?: CollisionManager;
    interactions?: { register: (interactable: Interactable) => void };
    onStateChange?: (active: boolean) => void;
    onNotice?: (msg: string) => void;
    sirenOn?: () => void;
    sirenOff?: () => void;
    sirenUpdate?: (distanceM: number, radialVelocityMps: number) => void;
    getListenerPosition?: () => THREE.Vector3;
  }) {
    this.group.name = 'PolicePickupSystemRoot';
    this.missions = options.missions;
    this.dialogue = options.dialogue;
    this.collision = options.collision;
    this.custodyByScene = {
      m0: {
        getSuspects: options.getSuspects,
        prepareCustody: options.prepareCustody,
        markTakenAway: options.markTakenAway,
        releaseCustody: options.releaseCustody,
      },
      m8: options.breachCustody ?? {
        getSuspects: () => [],
        prepareCustody: () => {},
        markTakenAway: () => {},
        releaseCustody: () => {},
      },
    };
    this.onStateChange = options.onStateChange;
    this.onNotice = options.onNotice;
    this.sirenOn = options.sirenOn ?? (() => sfx.startPoliceSiren());
    this.sirenOff = options.sirenOff ?? (() => sfx.stopPoliceSiren());
    this.sirenUpdate =
      options.sirenUpdate ?? ((d, v) => sfx.updatePoliceSiren(d, v));
    this.getListenerPosition = options.getListenerPosition;

    // --- Police car: drivable-car base, white + blue stripe + light bar ---
    const whiteMat = new THREE.MeshStandardMaterial({
      color: 0xf1f5f9,
      roughness: 0.28,
      metalness: 0.35,
      flatShading: true,
    });
    this.carRig = createDrivableCarModel(options.palette, whiteMat, { variant: 'police' });
    this.carRig.root.name = 'M0PoliceCar';
    const blueMat = new THREE.MeshStandardMaterial({
      color: 0x1d4ed8,
      roughness: 0.35,
      metalness: 0.3,
      flatShading: true,
    });
    const liveryTex = createPoliceLiveryTexture();
    for (const side of [-1, 1]) {
      // Rocker stripe + door panel flush with the flank, under the beltline.
      const stripe = new THREE.Mesh(
        createRoundedBoxGeometry(0.04, 0.16, 3.7, 0.03),
        blueMat,
      );
      stripe.name = 'police-rocker-stripe';
      stripe.position.set(side * 0.95, 0.3, 0);
      this.carRig.root.add(stripe);
      const panel = new THREE.Mesh(
        new THREE.PlaneGeometry(2.35, 0.51),
        liveryTex
          ? new THREE.MeshStandardMaterial({ map: liveryTex, roughness: 0.35 })
          : blueMat,
      );
      panel.name = 'police-livery-panel';
      panel.userData.liveryText = POLICE_LIVERY_TEXT;
      panel.position.set(side * 0.958, 0.63, -0.05);
      panel.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      this.carRig.root.add(panel);
    }
    // Twin blue stripes over the hood and trunk lid.
    for (const sx of [-0.22, 0.22]) {
      const hoodStripe = new THREE.Mesh(
        createRoundedBoxGeometry(0.3, 0.018, 1.05, 0.008),
        blueMat,
      );
      hoodStripe.name = 'police-hood-stripe';
      hoodStripe.position.set(sx, 0.925, 1.42);
      hoodStripe.rotation.x = 0.055;
      this.carRig.root.add(hoodStripe);
      const trunkStripe = new THREE.Mesh(
        createRoundedBoxGeometry(0.3, 0.018, 0.72, 0.008),
        blueMat,
      );
      trunkStripe.name = 'police-trunk-stripe';
      trunkStripe.position.set(sx, 0.955, -1.66);
      this.carRig.root.add(trunkStripe);
    }
    // Push bumper + A-pillar spotlight + whip antenna.
    const pushMat = new THREE.MeshStandardMaterial({
      color: 0x111827,
      roughness: 0.45,
      metalness: 0.6,
    });
    for (const sx of [-0.45, 0.45]) {
      const upright = new THREE.Mesh(createRoundedBoxGeometry(0.09, 0.52, 0.07, 0.03), pushMat);
      upright.name = 'police-push-bumper';
      upright.position.set(sx, 0.48, 2.16);
      this.carRig.root.add(upright);
    }
    for (const by of [0.62, 0.36]) {
      const bar = new THREE.Mesh(createRoundedBoxGeometry(1.05, 0.08, 0.06, 0.03), pushMat);
      bar.name = 'police-push-bumper-bar';
      bar.position.set(0, by, 2.17);
      this.carRig.root.add(bar);
    }
    const spotBase = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 10), pushMat);
    spotBase.name = 'police-spotlight';
    spotBase.position.set(0.86, 1.08, 0.72);
    const spotLens = new THREE.Mesh(
      new THREE.CircleGeometry(0.055, 14),
      new THREE.MeshStandardMaterial({
        color: 0xfef9c3,
        emissive: 0xfde68a,
        emissiveIntensity: 0.7,
        roughness: 0.2,
      }),
    );
    spotLens.position.set(0.86, 1.08, 0.795);
    const antennaGeo = new THREE.CylinderGeometry(0.006, 0.01, 0.62, 6);
    const antenna = new THREE.Mesh(antennaGeo, pushMat);
    antenna.name = 'police-antenna';
    antenna.position.set(-0.82, 1.2, -1.78);
    antenna.rotation.z = 0.06;
    this.carRig.root.add(spotBase, spotLens, antenna);
    // Flashing light bar.
    const barBase = new THREE.Mesh(
      createRoundedBoxGeometry(1.24, 0.09, 0.38, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.5 }),
    );
    barBase.name = 'police-light-bar-base';
    barBase.position.set(0, 1.57, -0.18);
    this.lightRedMat = new THREE.MeshStandardMaterial({
      color: 0x7f1d1d,
      emissive: 0xef4444,
      emissiveIntensity: 0.2,
      roughness: 0.25,
      flatShading: true,
    });
    this.lightBlueMat = new THREE.MeshStandardMaterial({
      color: 0x1e3a8a,
      emissive: 0x3b82f6,
      emissiveIntensity: 0.2,
      roughness: 0.25,
      flatShading: true,
    });
    const redLamp = new THREE.Mesh(
      createRoundedBoxGeometry(0.52, 0.17, 0.32, 0.06),
      this.lightRedMat,
    );
    redLamp.name = 'police-light-red';
    redLamp.position.set(-0.33, 1.69, -0.18);
    const blueLamp = new THREE.Mesh(
      createRoundedBoxGeometry(0.52, 0.17, 0.32, 0.06),
      this.lightBlueMat,
    );
    blueLamp.name = 'police-light-blue';
    blueLamp.position.set(0.33, 1.69, -0.18);
    const centerLamp = new THREE.Mesh(
      createRoundedBoxGeometry(0.14, 0.15, 0.3, 0.05),
      new THREE.MeshStandardMaterial({
        color: 0xf8fafc,
        emissive: 0xf8fafc,
        emissiveIntensity: 0.45,
        roughness: 0.25,
      }),
    );
    centerLamp.name = 'police-light-center';
    centerLamp.position.set(0, 1.68, -0.18);
    this.lightBarGlow = new THREE.PointLight(0x3b82f6, 0, 14, 1.6);
    this.lightBarGlow.position.set(0, 2.1, -0.18);
    this.carRig.root.add(barBase, redLamp, blueLamp, centerLamp, this.lightBarGlow);
    // Open rear door on the boarding (local +X) side, shown while boarding.
    this.rearDoor = new THREE.Mesh(
      createRoundedBoxGeometry(0.06, 0.95, 0.95, 0.025),
      whiteMat,
    );
    this.rearDoor.name = 'police-rear-door';
    const doorWindow = new THREE.Mesh(
      createRoundedBoxGeometry(0.03, 0.34, 0.8, 0.012),
      createTintedWindowMaterial(),
    );
    doorWindow.name = 'car-window-police-door';
    doorWindow.userData.tintedWindow = true;
    doorWindow.position.set(0.035, 0.27, 0);
    const doorStripe = new THREE.Mesh(
      createRoundedBoxGeometry(0.03, 0.2, 0.9, 0.012),
      blueMat,
    );
    doorStripe.name = 'police-door-stripe';
    doorStripe.position.set(0.035, -0.22, 0);
    this.rearDoor.add(doorWindow, doorStripe);
    this.rearDoor.position.set(1.28, 0.8, -0.72);
    this.rearDoor.rotation.y = 0.95;
    this.rearDoor.castShadow = true;
    this.rearDoor.visible = false;
    this.carRig.root.add(this.rearDoor);
    this.carRig.headlightBeams.visible = true;
    this.carRig.root.visible = false;
    this.group.add(this.carRig.root);

    if (this.collision) {
      this.collision.addOrientedBox(
        M0_POLICE_COLLIDER_ID,
        new THREE.Vector3(this.carPos.x, 0.75, this.carPos.z),
        new THREE.Vector3(0.97, 0.75, 2.1),
        this.carYaw,
        true,
      );
      this.collision.setColliderEnabled(M0_POLICE_COLLIDER_ID, false);
    }

    // --- Officer NPC ---
    this.officerRig = createNpcModel(options.palette, {
      variant: 'default',
      casual: false,
      hairStyle: 'short',
      hairColor: 0x1f2937,
      skinColor: 0xd9a97e,
      shirtColor: 0x1e3a8a,
      jacketColor: 0x172554,
      pantsColor: 0x1e293b,
      buildScale: { width: 1.05, depth: 1.02, height: 1.02 },
    });
    this.officerRig.root.name = 'M0PoliceOfficer';
    const capMat = new THREE.MeshStandardMaterial({
      color: 0x172554,
      roughness: 0.6,
      flatShading: true,
    });
    const capCrown = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.13, 0.34), capMat);
    capCrown.position.set(0, 0.34, -0.01);
    const capBrim = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.035, 0.17), capMat);
    capBrim.position.set(0, 0.29, 0.21);
    const badge = new THREE.Mesh(
      new THREE.BoxGeometry(0.09, 0.11, 0.03),
      new THREE.MeshStandardMaterial({
        color: 0xfacc15,
        emissive: 0xfacc15,
        emissiveIntensity: 0.35,
        roughness: 0.3,
        metalness: 0.7,
        flatShading: true,
      }),
    );
    badge.position.set(0.14, 0.32, 0.17);
    this.officerRig.headGroup.add(capCrown, capBrim);
    this.officerRig.torso.add(badge);
    this.officerRig.root.visible = false;
    this.group.add(this.officerRig.root);

    // --- Jimmy Choo bottle recovery prop (mission-scoped, not a collectible) ---
    const bottle = createPerfumeBottle('jimmy-choo-man');
    this.bottleSparkles = bottle.sparkles;
    this.bottleGroup = new THREE.Group();
    this.bottleGroup.name = 'M0JimmyChooBottle';
    bottle.group.scale.setScalar(1.7);
    const bottleRing = new THREE.Mesh(
      new THREE.RingGeometry(0.34, 0.46, 20),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.9,
      }),
    );
    bottleRing.rotation.x = -Math.PI / 2;
    bottleRing.position.y = 0.03;
    this.bottleGroup.add(bottle.group, bottleRing);
    this.bottleGroup.position.copy(M0_PERFUME_DROP_POSITION);
    this.bottleGroup.visible = false;
    this.group.add(this.bottleGroup);

    this.bottleInteractable = {
      id: 'm0-jimmy-choo-bottle',
      type: 'collect',
      radius: 2.6,
      floor: 1,
      getWorldPosition: () => M0_PERFUME_DROP_POSITION.clone(),
      getPromptText: () => {
        const translated = i18n.t('mprop.m0-recover-perfume');
        if (translated !== 'mprop.m0-recover-perfume') return translated;
        return i18n.getLanguage() === 'he'
          ? '[E] הרם את הבושם Jimmy Choo Man'
          : '[E] Pick up the Jimmy Choo Man';
      },
      getPriority: () => 2.0,
      canInteract: () => this.isBottleCollectable(),
      onInteract: () => this.collectBottle(),
      setHighlighted: (active: boolean) => {
        bottleRing.scale.setScalar(active ? 1.25 : 1.0);
      },
    };
    options.interactions?.register(this.bottleInteractable);
  }

  getPhase(): PolicePickupPhase {
    return this.phase;
  }

  isActive(): boolean {
    return this.phase !== 'idle' && this.phase !== 'done';
  }

  /** Live car position (camera framing / siren distance). */
  getCarPosition(): THREE.Vector3 {
    return this.carPos.clone();
  }

  /**
   * Anchor-based cutscene camera pose for the current phase, with optional
   * mouse look offset. Independent of where Kfir/thieves stopped.
   */
  getCameraPose(lookYawOffset = 0, lookPitchOffset = 0): PoliceCameraPose {
    let centroid: THREE.Vector3 | null = null;
    const visible = this.thieves.filter((t) => t.state !== 'boarded');
    if (visible.length > 0) {
      centroid = new THREE.Vector3();
      for (const thief of visible) centroid.add(thief.handle.getWorldPosition());
      centroid.multiplyScalar(1 / visible.length);
    }
    return computePoliceCameraPose(
      this.phase,
      this.carPos,
      centroid,
      lookYawOffset,
      lookPitchOffset,
      this.currentScene,
    );
  }

  isBottleCollectable(): boolean {
    return isM0PerfumeCollectable(
      this.missions.getActiveMission()?.id,
      this.missions.getActiveObjective()?.id,
      this.bottleCollected,
    );
  }

  isBottleVisible(): boolean {
    return this.bottleGroup.visible;
  }

  getBottleInteractable(): Interactable {
    return this.bottleInteractable;
  }

  /** Dynamic marker position for the m0_perfume objective. */
  getActiveTargetPosition(dynamicKey: string): THREE.Vector3 | null {
    if (dynamicKey !== 'm0_perfume') return null;
    if (!this.isBottleCollectable()) return null;
    return M0_PERFUME_DROP_POSITION.clone().add(new THREE.Vector3(0, 0.6, 0));
  }

  handleScriptEvent(eventId: string): void {
    if (eventId === POLICE_SCENES.m0.eventId) {
      this.start('m0');
    } else if (eventId === POLICE_SCENES.m8.eventId) {
      this.start('m8');
    }
  }

  getCurrentScene(): PoliceSceneId {
    return this.currentScene;
  }

  /** True when this arrival is the second break-in (officer remark plays). */
  hasSecondTimeRemark(): boolean {
    return this.remarkThisArrival;
  }

  /** New campaign: forget session arrivals (reset() alone must not, F3). */
  clearArrivalHistory(): void {
    this.arrivedScenes.clear();
    this.remarkThisArrival = false;
  }

  /**
   * Starts (or safely restarts) the pickup sequence. Idempotent: a refired
   * onStartEvent after a mid-sequence reload restarts from the boulevard
   * with the suspects back in custody; a late refire after completion (the
   * objective already advanced) is ignored. Without an explicit scene the
   * active mission decides (restore checks).
   */
  start(sceneId?: PoliceSceneId): void {
    const missionId = this.missions.getActiveMission()?.id;
    const scene: PoliceSceneId =
      sceneId ??
      (missionId === POLICE_SCENES.m8.missionId
        ? 'm8'
        : missionId === POLICE_SCENES.m0.missionId
          ? 'm0'
          : this.currentScene);
    const geo = POLICE_SCENES[scene];
    if (missionId !== undefined && missionId !== null && missionId !== geo.missionId) return;
    const objId = this.missions.getActiveObjective()?.id;
    if (this.phase === 'done' && objId !== geo.objectiveId) return;

    const isRestart = this.isActive() && scene === this.currentScene;
    if (!isRestart) {
      // Remark only on the second distinct arrival: the other break-in's
      // police already came this session (F3 either order) or in the
      // campaign/save (other mission completed). A replay of a scene that
      // already arrived this session never re-triggers it.
      const other: PoliceSceneId = scene === 'm0' ? 'm8' : 'm0';
      this.remarkThisArrival =
        !this.arrivedScenes.has(scene) &&
        (this.arrivedScenes.has(other) ||
          (this.missions.hasCompletedMission?.(POLICE_SCENES[other].missionId) ?? false));
      this.arrivedScenes.add(scene);
    }
    this.currentScene = scene;

    const custody = this.custodyByScene[scene];
    this.notified = false;
    this.dialogueStartedByUs = false;
    if (scene === 'm0') this.bottleCollected = false;
    custody.prepareCustody();
    this.thieves = custody.getSuspects().map((handle) => ({
      handle,
      state: 'to-queue' as ThiefBoardState,
      timer: 0,
    }));
    for (const thief of this.thieves) {
      thief.handle.setVisible(true);
    }
    this.carPos.copy(geo.arriveStart);
    this.carYaw = geo.arriveStartYaw;
    this.carSpeed = 0;
    this.pathIdx = 0;
    this.carRig.root.visible = true;
    this.rearDoor.visible = false;
    this.officerRig.root.visible = false;
    this.officerPos.copy(geo.driverDoor);
    this.syncCarTransform();
    this.setColliderEnabled(true);
    this.sirenOn();
    this.setPhase('arriving');
    const skipHint = i18n.t('m0.police.skipHint');
    this.onNotice?.(
      skipHint !== 'm0.police.skipHint'
        ? skipHint
        : i18n.getLanguage() === 'he'
          ? '[E] דלג על איסוף המשטרה'
          : '[E] Skip police pickup',
    );
  }

  /** Snap to the final state (skip key, phase cap, or watchdog). */
  skip(): void {
    if (!this.isActive()) return;
    this.finishSequence();
  }

  /** Full reset for mission reset / test launch / save reset. */
  reset(): void {
    const wasActive = this.isActive();
    this.phase = 'idle';
    this.phaseTimer = 0;
    this.notified = false;
    this.bottleCollected = false;
    this.thieves = [];
    this.sirenOff();
    this.carRig.root.visible = false;
    this.officerRig.root.visible = false;
    this.rearDoor.visible = false;
    this.bottleGroup.visible = false;
    this.lightBarGlow.intensity = 0;
    this.setColliderEnabled(false);
    this.closeOwnDialogue();
    // Arrival history deliberately survives reset(): F3 test launches reset
    // the world between missions, and the second-arrival remark must still
    // know the other break-in already happened. clearArrivalHistory() is
    // the new-campaign path.
    this.custodyByScene.m0.releaseCustody();
    this.custodyByScene.m8.releaseCustody();
    if (wasActive) this.onStateChange?.(false);
  }

  update(dt: number): void {
    this.syncBottle(dt);
    if (!this.isActive() || dt <= 0) return;
    this.phaseTimer += dt;
    this.updateLightBar(dt);
    this.updateSirenPosition();

    const geo = POLICE_SCENES[this.currentScene];
    switch (this.phase) {
      case 'arriving': {
        const arrived = this.drivePath(dt, geo.arrivePath);
        if (arrived || this.phaseTimer >= M0_POLICE_PHASE_CAPS.arriving) {
          this.carPos.copy(geo.rendezvous);
          this.carYaw = geo.rendezvousYaw;
          this.carSpeed = 0;
          this.syncCarTransform();
          this.sirenOff();
          this.officerPos.copy(geo.driverDoor);
          this.officerRig.root.visible = true;
          this.syncOfficerTransform();
          this.setPhase('officer-out');
        }
        break;
      }
      case 'officer-out': {
        const done = this.walkOfficer(dt, geo.officerStand, 1.7);
        if (done || this.phaseTimer >= M0_POLICE_PHASE_CAPS['officer-out']) {
          this.officerPos.copy(geo.officerStand);
          this.officerYaw = geo.officerStandYaw;
          this.syncOfficerTransform();
          this.rearDoor.visible = true;
          this.startOfficerDialogue();
          this.setPhase('boarding');
        }
        break;
      }
      case 'boarding': {
        if (this.stepBoarding(dt) || this.phaseTimer >= M0_POLICE_PHASE_CAPS.boarding) {
          for (const thief of this.thieves) {
            thief.state = 'boarded';
            thief.handle.setVisible(false);
          }
          this.custodyByScene[this.currentScene].markTakenAway();
          this.rearDoor.visible = false;
          this.setPhase('officer-in');
        }
        break;
      }
      case 'officer-in': {
        const done = this.walkOfficer(dt, geo.driverDoor, 1.9);
        if (done || this.phaseTimer >= M0_POLICE_PHASE_CAPS['officer-in']) {
          this.officerRig.root.visible = false;
          this.pathIdx = 0;
          this.carSpeed = 0;
          this.sirenOn();
          this.setPhase('departing');
        }
        break;
      }
      case 'departing': {
        const gone = this.drivePath(dt, geo.departPath);
        if (gone || this.phaseTimer >= M0_POLICE_PHASE_CAPS.departing) {
          this.finishSequence();
        }
        break;
      }
      default:
        break;
    }
  }

  /** Distance attenuation + doppler for the siren while the car drives. */
  private updateSirenPosition(): void {
    if (this.phase !== 'arriving' && this.phase !== 'departing') return;
    const listener =
      this.getListenerPosition?.() ?? POLICE_SCENES[this.currentScene].rendezvous;
    const dx = listener.x - this.carPos.x;
    const dz = listener.z - this.carPos.z;
    const distance = Math.hypot(dx, dz);
    // Radial velocity: component of car velocity toward the listener.
    const radial =
      distance > 0.01
        ? (Math.sin(this.carYaw) * dx + Math.cos(this.carYaw) * dz) /
          distance *
          this.carSpeed
        : 0;
    this.sirenUpdate(distance, radial);
  }

  private setPhase(phase: PolicePickupPhase): void {
    const wasActive = this.isActive();
    this.phase = phase;
    this.phaseTimer = 0;
    const nowActive = this.isActive();
    if (wasActive !== nowActive) {
      this.onStateChange?.(nowActive);
    }
  }

  private finishSequence(): void {
    if (this.phase === 'done') return;
    this.sirenOff();
    this.closeOwnDialogue();
    for (const thief of this.thieves) {
      thief.state = 'boarded';
      thief.handle.setVisible(false);
    }
    const custody = this.custodyByScene[this.currentScene];
    custody.markTakenAway();
    custody.releaseCustody();
    this.carRig.root.visible = false;
    this.officerRig.root.visible = false;
    this.rearDoor.visible = false;
    this.lightBarGlow.intensity = 0;
    this.setColliderEnabled(false);
    this.setPhase('done');
    if (!this.notified) {
      this.notified = true;
      this.missions.notifyInteract(POLICE_SCENES[this.currentScene].doneTargetId);
    }
  }

  private collectBottle(): void {
    if (!this.isBottleCollectable()) return;
    this.bottleCollected = true;
    this.bottleGroup.visible = false;
    sfx.playPickup();
    this.missions.notifyInteract('m0-jimmy-choo-bottle');
  }

  private syncBottle(dt: number): void {
    const objId = this.missions.getActiveObjective()?.id;
    const objIdx = objId ? M0_OBJECTIVE_ORDER.indexOf(objId) : -1;
    const recoverIdx = M0_OBJECTIVE_ORDER.indexOf('m0-recover-perfume');
    if (this.missions.getActiveMission()?.id === 'mission-00' && objIdx >= 0 && objIdx < recoverIdx) {
      // Rewound before the recovery stage: the bottle is un-collected again.
      this.bottleCollected = false;
    }
    const visible = this.isBottleCollectable();
    this.bottleGroup.visible = visible;
    if (!visible) return;
    this.bottleTimer += dt;
    this.bottleGroup.position.set(
      M0_PERFUME_DROP_POSITION.x,
      0.45 + Math.sin(this.bottleTimer * 2.4) * 0.07,
      M0_PERFUME_DROP_POSITION.z,
    );
    this.bottleGroup.rotation.y += dt * 1.6;
    for (const sparkle of this.bottleSparkles) {
      sparkle.rotation.y -= dt * 3.0;
    }
  }

  private startOfficerDialogue(): void {
    if (!this.dialogue || this.dialogue.isActive()) return;
    this.dialogueStartedByUs = true;
    const speakerPos = this.officerPos.clone();
    this.dialogue.registerSpeaker('POLICE OFFICER', speakerPos, this.officerYaw, 1.58, false);
    const localized = i18n.t('speaker.POLICE OFFICER');
    if (localized && localized !== 'speaker.POLICE OFFICER') {
      this.dialogue.registerSpeaker(localized, speakerPos, this.officerYaw, 1.58, false);
    }
    const sceneLines = POLICE_SCENES[this.currentScene].lines;
    const lines = this.remarkThisArrival
      ? [sceneLines[0], POLICE_SECOND_TIME_LINE, ...sceneLines.slice(1)]
      : sceneLines;
    this.dialogueLineKeys = lines
      .map((line) => line.textKey)
      .filter((key): key is string => typeof key === 'string');
    this.dialogue.start('POLICE OFFICER', lines, () => {
      this.dialogueStartedByUs = false;
    });
  }

  private closeOwnDialogue(): void {
    if (!this.dialogue || !this.dialogueStartedByUs) return;
    this.dialogueStartedByUs = false;
    if (!this.dialogue.isActive()) return;
    // Only close if the active dialogue is still ours — never stomp a
    // completion/other dialogue that replaced it.
    const key = this.dialogue.getCurrentLine()?.textKey;
    if (key !== undefined && this.dialogueLineKeys.includes(key)) {
      this.dialogue.close();
    }
  }

  /** Returns true when every thief has boarded. */
  private stepBoarding(dt: number): boolean {
    const geo = POLICE_SCENES[this.currentScene];
    let allBoarded = true;
    for (let i = 0; i < this.thieves.length; i++) {
      const thief = this.thieves[i];
      if (thief.state === 'boarded') continue;
      allBoarded = false;
      thief.timer += dt;
      if (thief.timer >= THIEF_BOARD_WATCHDOG_SEC) {
        // Watchdog: fade-teleport a stuck thief straight into the car.
        thief.handle.teleportTo(geo.rearDoorPoint, geo.boardedYaw);
        thief.handle.setVisible(false);
        thief.state = 'boarded';
        continue;
      }
      if (thief.state === 'to-queue') {
        const slot = geo.queueSlots[Math.min(i, geo.queueSlots.length - 1)];
        if (thief.handle.walkHandsUpStep(dt, slot, 2.15)) {
          thief.handle.faceToward(geo.rearDoorPoint);
          thief.state = 'to-door';
        }
      } else {
        // Board one at a time, in queue order.
        const aheadBoarded = this.thieves.slice(0, i).every((t) => t.state === 'boarded');
        if (aheadBoarded && thief.handle.walkHandsUpStep(dt, geo.rearDoorPoint, 1.6)) {
          thief.handle.setVisible(false);
          thief.state = 'boarded';
        }
      }
    }
    return allBoarded || this.thieves.every((t) => t.state === 'boarded');
  }

  /** Waypoint steering with turn-rate + speed profiling. True at path end. */
  private drivePath(dt: number, path: readonly PathPoint[]): boolean {
    const target = path[Math.min(this.pathIdx, path.length - 1)];
    const dx = target.pos.x - this.carPos.x;
    const dz = target.pos.z - this.carPos.z;
    const dist = Math.hypot(dx, dz);
    const isFinal = this.pathIdx >= path.length - 1;

    if (!isFinal && dist < Math.max(1.4, this.carSpeed * 0.4)) {
      this.pathIdx += 1;
      return false;
    }
    if (isFinal && dist < 0.55) {
      return true;
    }

    const desiredYaw = Math.atan2(dx, dz);
    let yawErr = desiredYaw - this.carYaw;
    while (yawErr > Math.PI) yawErr -= Math.PI * 2;
    while (yawErr < -Math.PI) yawErr += Math.PI * 2;
    const turnRate = 1.15;
    const yawStep = THREE.MathUtils.clamp(yawErr, -turnRate * dt, turnRate * dt);
    this.carYaw += yawStep;

    const turnSlow = THREE.MathUtils.clamp(1 - Math.abs(yawErr) / 1.15, 0.22, 1);
    let targetSpeed = Math.max(target.speed, 2.2) * turnSlow;
    if (isFinal) {
      targetSpeed = Math.min(targetSpeed, Math.max(0.9, dist * 0.85));
    }
    const accel = targetSpeed > this.carSpeed ? 5.5 : 9.0;
    this.carSpeed += THREE.MathUtils.clamp(targetSpeed - this.carSpeed, -accel * dt, accel * dt);

    this.carPos.x += Math.sin(this.carYaw) * this.carSpeed * dt;
    this.carPos.z += Math.cos(this.carYaw) * this.carSpeed * dt;
    this.carPos.y = 0;
    this.syncCarTransform();

    const steer = THREE.MathUtils.clamp(yawErr * 0.55, -0.5, 0.5);
    this.carRig.frontLeftSteerPivot.rotation.y = steer;
    this.carRig.frontRightSteerPivot.rotation.y = steer;
    for (const wheel of this.carRig.wheels) {
      wheel.rotation.x += (this.carSpeed * dt) / 0.33;
    }
    return false;
  }

  private syncCarTransform(): void {
    this.carRig.root.position.copy(this.carPos);
    this.carRig.root.rotation.y = this.carYaw;
    this.collision?.updateOrientedBox(
      M0_POLICE_COLLIDER_ID,
      new THREE.Vector3(this.carPos.x, 0.75, this.carPos.z),
      new THREE.Vector3(0.97, 0.75, 2.1),
      this.carYaw,
    );
  }

  private setColliderEnabled(enabled: boolean): void {
    this.collision?.setColliderEnabled(M0_POLICE_COLLIDER_ID, enabled);
  }

  private updateLightBar(dt: number): void {
    this.lightTimer += dt;
    const redPhase = Math.sin(this.lightTimer * 11.0) > 0;
    this.lightRedMat.emissiveIntensity = redPhase ? 3.2 : 0.15;
    this.lightBlueMat.emissiveIntensity = redPhase ? 0.15 : 3.2;
    this.lightBarGlow.color.setHex(redPhase ? 0xef4444 : 0x3b82f6);
    this.lightBarGlow.intensity = 9.0;
  }

  /** Walks the officer toward target with a simple articulated gait. */
  private walkOfficer(dt: number, target: THREE.Vector3, speed: number): boolean {
    const dx = target.x - this.officerPos.x;
    const dz = target.z - this.officerPos.z;
    const dist = Math.hypot(dx, dz);
    const rig = this.officerRig;
    if (dist <= 0.12) {
      const k = 1 - Math.exp(-14 * dt);
      rig.hips.position.y += (0.78 * rig.heightScale - rig.hips.position.y) * k;
      rig.leftLeg.rotation.x += (0 - rig.leftLeg.rotation.x) * k;
      rig.rightLeg.rotation.x += (0 - rig.rightLeg.rotation.x) * k;
      rig.leftArm.rotation.x += (0.04 - rig.leftArm.rotation.x) * k;
      rig.rightArm.rotation.x += (-0.04 - rig.rightArm.rotation.x) * k;
      this.syncOfficerTransform();
      return true;
    }
    const step = Math.min(dist, speed * dt);
    this.officerPos.x += (dx / dist) * step;
    this.officerPos.z += (dz / dist) * step;
    this.officerYaw = Math.atan2(dx, dz);
    this.officerWalkCycle += speed * dt * 3.6;
    const swing = Math.sin(this.officerWalkCycle) * 0.52;
    rig.hips.position.y =
      (0.78 + Math.abs(Math.cos(this.officerWalkCycle)) * 0.035) * rig.heightScale;
    rig.leftLeg.rotation.x = swing;
    rig.rightLeg.rotation.x = -swing;
    rig.leftArm.rotation.x = -swing * 0.5;
    rig.rightArm.rotation.x = swing * 0.5;
    this.syncOfficerTransform();
    return dist - step <= 0.12;
  }

  private syncOfficerTransform(): void {
    this.officerRig.root.position.copy(this.officerPos);
    this.officerRig.root.rotation.y = this.officerYaw;
  }
}
