import * as THREE from 'three';
import type { KfirRig } from '../assets/characters/KfirModel';
import { sfx } from '../audio/SoundEffects';
import { i18n } from '../i18n/LocalizationManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import type { PhoneManager } from '../ui/PhoneManager';
import { CALL_SCENARIOS } from '../ui/PhoneManager';
import type { EndingUI } from '../ui/EndingUI';
import {
  getHomeEntertainment,
  HOME_ENTERTAINMENT_ANCHORS,
  type HomeEntertainment,
} from '../world/HomeEntertainment';
import { WORLD_ANCHORS } from '../world/WorldAnchors';

export type EndingPhase =
  | 'idle'
  | 'arrive'
  | 'door'
  | 'dialogue'
  | 'keys'
  | 'kitchen'
  | 'couchWalk'
  | 'sit'
  | 'ps5'
  | 'tvPlay'
  | 'pullback'
  | 'complete'
  | 'call'
  | 'hangup'
  | 'end'
  | 'done';

export interface EndingCameraPose {
  position: THREE.Vector3;
  lookAt: THREE.Vector3;
}

export interface HomeSweetHomeEndingDeps {
  worldRoot: THREE.Object3D;
  kfirRig: KfirRig;
  dialogue: DialogueManager;
  phone: PhoneManager;
  endingUI: EndingUI;
  onFinished: () => void;
  /** Optional screen fade hooks wired to CinematicController in the game. */
  fadeToBlack?: (durationSec: number) => void;
  fadeFromBlack?: (durationSec: number) => void;
}

interface LimbRig {
  hips: THREE.Object3D;
  leftLeg: THREE.Object3D;
  rightLeg: THREE.Object3D;
  leftArm: THREE.Object3D;
  rightArm: THREE.Object3D;
  torso?: THREE.Object3D;
}

interface SeatedSpec {
  leftArmX: number;
  rightArmX: number;
  leftArmZ: number;
  rightArmZ: number;
  torsoX: number;
}

interface WalkPath {
  points: THREE.Vector3[];
  cumulative: number[];
  total: number;
}

const SEATED_PHASES: ReadonlySet<EndingPhase> = new Set<EndingPhase>([
  'sit',
  'ps5',
  'tvPlay',
  'pullback',
  'complete',
  'call',
  'hangup',
  'end',
]);

const KEYS_DURATION = 1.0;
const KITCHEN_DURATION = 1.9;
const COUCH_WALK_DURATION = 2.5;
const SIT_DURATION = 2.2;
const PS5_DURATION = 1.7;
const TV_PLAY_DURATION = 3.6;
/** PS5 power button press happens this long into the `ps5` beat. */
export const PS5_PRESS_TIME = 0.28;
/** How long before the exterior pullback the screen fades to black. */
const PULLBACK_FADE_LEAD = 0.34;

const KFIR_SEAT = new THREE.Vector3(47.85, 0, 105.72);
const SHIRAN_SEAT = new THREE.Vector3(47.85, 0, 104.78);
const KFIR_STAND_Y = 0.78;
const SEATED_HIPS_Y = 0.46;

const KFIR_WALK_PATH = buildPath([
  new THREE.Vector3(53.05, 0, 105.15),
  new THREE.Vector3(52.78, 0, 103.55),
  new THREE.Vector3(49.35, 0, 103.82),
  new THREE.Vector3(48.55, 0, 104.2),
  new THREE.Vector3(48.55, 0, 105.72),
  KFIR_SEAT.clone(),
]);

const SHIRAN_WALK_PATH = buildPath([
  new THREE.Vector3(50.5, 0, 100.18),
  new THREE.Vector3(50.15, 0, 102.15),
  new THREE.Vector3(49.1, 0, 103.5),
  new THREE.Vector3(48.35, 0, 104.78),
  SHIRAN_SEAT.clone(),
]);

// --- Camera choreography keyframes ---
const KITCHEN_CAM_POS = new THREE.Vector3(51.4, 2.05, 104.2);
const KITCHEN_CAM_LOOK = new THREE.Vector3(53.6, 1.15, 105.2);
const SIT_CAM_A_POS = new THREE.Vector3(50.35, 1.42, 105.12);
const SIT_CAM_A_LOOK = new THREE.Vector3(47.98, 0.92, 105.18);
const SIT_CAM_B_POS = new THREE.Vector3(50.05, 1.34, 105.18);
const SIT_CAM_B_LOOK = new THREE.Vector3(47.98, 0.9, 105.14);
const PS5_CAM_POS = new THREE.Vector3(49.95, 1.46, 102.3);
const PS5_CAM_LOOK = new THREE.Vector3(51.55, 0.9, 104.85);
const TV_CAM_A_POS = new THREE.Vector3(49.9, 1.66, 101.85);
const TV_CAM_A_LOOK = new THREE.Vector3(49.9, 0.95, 105.12);
const TV_CAM_B_POS = new THREE.Vector3(49.62, 1.58, 101.68);
const TV_CAM_B_LOOK = new THREE.Vector3(49.85, 0.92, 105.15);

const KFIR_SIT_BEER_LAP: SeatedSpec = {
  leftArmX: -0.42,
  rightArmX: -0.72,
  leftArmZ: -0.25,
  rightArmZ: 0.12,
  torsoX: 0.03,
};
const KFIR_SIT_RELAXED: SeatedSpec = {
  leftArmX: -0.42,
  rightArmX: -0.45,
  leftArmZ: -0.25,
  rightArmZ: 0.2,
  torsoX: 0.03,
};
const KFIR_HOLD_CONTROLLER: SeatedSpec = {
  leftArmX: -0.78,
  rightArmX: -0.78,
  leftArmZ: -0.48,
  rightArmZ: 0.48,
  torsoX: 0.05,
};
const SHIRAN_SEATED: SeatedSpec = {
  leftArmX: -0.44,
  rightArmX: -0.44,
  leftArmZ: -0.2,
  rightArmZ: 0.2,
  torsoX: 0.02,
};

const CONTROLLER_YAW_QUAT = new THREE.Quaternion().setFromAxisAngle(
  new THREE.Vector3(0, 1, 0),
  Math.PI / 2,
);
const CONTROLLER_TILT_QUAT = new THREE.Quaternion()
  .setFromAxisAngle(new THREE.Vector3(0, 0, 1), 0.62)
  .multiply(CONTROLLER_YAW_QUAT);

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

function easeInOutCubic(v: number): number {
  const t = clamp01(v);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function lerpAngle(from: number, to: number, t: number): number {
  let delta = (to - from) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  if (delta < -Math.PI) delta += Math.PI * 2;
  return from + delta * t;
}

function buildPath(points: THREE.Vector3[]): WalkPath {
  const cumulative: number[] = [0];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += points[i].distanceTo(points[i - 1]);
    cumulative.push(total);
  }
  return { points, cumulative, total: Math.max(1e-5, total) };
}

function samplePath(path: WalkPath, progress: number, outPos: THREE.Vector3): number {
  const dist = clamp01(progress) * path.total;
  let idx = 0;
  while (idx < path.cumulative.length - 2 && path.cumulative[idx + 1] < dist) {
    idx += 1;
  }
  const segStart = path.cumulative[idx];
  const segEnd = path.cumulative[idx + 1];
  const segT = segEnd > segStart ? (dist - segStart) / (segEnd - segStart) : 0;
  const a = path.points[idx];
  const b = path.points[idx + 1];
  outPos.set(
    THREE.MathUtils.lerp(a.x, b.x, segT),
    0,
    THREE.MathUtils.lerp(a.z, b.z, segT),
  );
  return Math.atan2(b.x - a.x, b.z - a.z);
}

/**
 * In-engine HOME SWEET HOME cinematic: door, dialogue, kitchen beat, couch walk,
 * beer + PS5 power-on, TV gameplay reveal, complete cards, IKEA Security call,
 * then THE END.
 */
export class HomeSweetHomeEnding {
  private readonly deps: HomeSweetHomeEndingDeps;
  private readonly entertainment: HomeEntertainment | null;
  private phase: EndingPhase = 'idle';
  private elapsed = 0;
  private dialogueStarted = false;
  private stellaLineStarted = false;
  private callStarted = false;
  private finished = false;
  private ps5Powered = false;
  private blackoutRequested = false;
  private shiranRigCache: LimbRig | null = null;
  private readonly cameraPos = new THREE.Vector3();
  private readonly cameraLook = new THREE.Vector3();
  private readonly tmpVecA = new THREE.Vector3();
  private readonly tmpVecB = new THREE.Vector3();
  private readonly tmpVecC = new THREE.Vector3();
  private readonly tmpVecD = new THREE.Vector3();

  constructor(deps: HomeSweetHomeEndingDeps) {
    this.deps = deps;
    this.entertainment = getHomeEntertainment(deps.worldRoot);
  }

  isActive(): boolean {
    return this.phase !== 'idle' && this.phase !== 'done';
  }

  getPhase(): EndingPhase {
    return this.phase;
  }

  getCameraPose(): EndingCameraPose {
    return { position: this.cameraPos.clone(), lookAt: this.cameraLook.clone() };
  }

  start(): void {
    if (this.isActive()) return;
    this.phase = 'arrive';
    this.elapsed = 0;
    this.dialogueStarted = false;
    this.stellaLineStarted = false;
    this.callStarted = false;
    this.finished = false;
    this.ps5Powered = false;
    this.blackoutRequested = false;
    this.deps.endingUI.hide();
    this.entertainment?.reset();
    this.placeKfir(WORLD_ANCHORS.home.frontDoor.position, 0);
    this.restoreStandingPose();
    this.restoreShiranStandingPose();
    this.setDoorOpen(false);
    this.setKitchenLit(false);
    this.setShiranPosition(WORLD_ANCHORS.home.shiran.position, Math.PI);
    this.frameCamera(
      new THREE.Vector3(50.5, 2.4, 94.6),
      new THREE.Vector3(50.5, 1.3, 100.4),
    );
    // Smooth fade-up entrance into the home.
    this.deps.fadeFromBlack?.(0.7);
  }

  update(dt: number): void {
    if (!this.isActive()) return;
    this.elapsed += dt;
    this.entertainment?.update(dt);

    if (this.phase === 'arrive' && this.elapsed >= 1.1) {
      this.enterPhase('door');
    } else if (this.phase === 'door') {
      const t = Math.min(1, this.elapsed / 1.2);
      this.setDoorOpen(t > 0.15);
      this.setShiranPosition(
        new THREE.Vector3(
          THREE.MathUtils.lerp(48.55, 50.5, t),
          0,
          THREE.MathUtils.lerp(102.35, 100.18, t),
        ),
        Math.PI,
      );
      this.placeKfir(new THREE.Vector3(49.82, 0, 98.85), 0.47);
      this.frameCamera(
        new THREE.Vector3(51.45, 1.86, 96.45),
        new THREE.Vector3(50.22, 1.38, 99.85),
      );
      if (this.elapsed >= 1.3) this.enterPhase('dialogue');
    } else if (this.phase === 'dialogue') {
      this.setShiranPosition(new THREE.Vector3(50.5, 0, 100.18), Math.PI);
      this.placeKfir(new THREE.Vector3(49.82, 0, 98.85), 0.47);
      this.restoreStandingPose();
      this.frameCamera(
        new THREE.Vector3(51.45, 1.86, 96.45),
        new THREE.Vector3(50.22, 1.38, 99.85),
      );
      if (!this.dialogueStarted) {
        this.dialogueStarted = true;
        this.deps.dialogue.start(i18n.t('speaker.SHIRAN'), [
          {
            speaker: 'SHIRAN',
            speakerKey: 'speaker.SHIRAN',
            text: i18n.t('ending.shiran.1'),
            textKey: 'ending.shiran.1',
          },
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: i18n.t('ending.kfir.1'),
            textKey: 'ending.kfir.1',
          },
        ]);
      }
      if (this.deps.dialogue.isActive() && this.elapsed >= 2.2) {
        this.deps.dialogue.advance();
        this.elapsed = 0.35;
      }
      if (!this.deps.dialogue.isActive() && this.elapsed > 0.4) {
        this.enterPhase('keys');
      }
    } else if (this.phase === 'keys') {
      this.setDoorOpen(false);
      // Stand south of the table so Kfir is not inside the keys mesh.
      this.placeKfir(new THREE.Vector3(52.85, 0, 101.72), 0);
      this.dropKeysAndWatch();
      this.frameCamera(
        new THREE.Vector3(54.35, 1.92, 100.85),
        new THREE.Vector3(52.85, 0.95, 102.35),
      );
      if (this.elapsed >= KEYS_DURATION) this.enterPhase('kitchen');
    } else if (this.phase === 'kitchen') {
      const t = Math.min(1, this.elapsed / (KITCHEN_DURATION - 0.15));
      this.placeKfir(
        new THREE.Vector3(
          THREE.MathUtils.lerp(52.85, 53.05, t),
          0,
          THREE.MathUtils.lerp(101.72, 105.15, t),
        ),
        Math.PI / 2,
      );
      if (t > 0.45) this.setKitchenLit(true);
      if (t > 0.7) this.placeSteakAndBeer();
      this.frameCamera(KITCHEN_CAM_POS, KITCHEN_CAM_LOOK);
      if (this.elapsed >= KITCHEN_DURATION) this.enterPhase('couchWalk');
    } else if (this.phase === 'couchWalk') {
      this.setDoorOpen(false);
      this.updateCouchWalk(Math.min(1, this.elapsed / COUCH_WALK_DURATION));
      if (this.elapsed >= COUCH_WALK_DURATION) this.enterPhase('sit');
    } else if (this.phase === 'sit') {
      if (!this.stellaLineStarted && !this.deps.dialogue.isActive()) {
        this.stellaLineStarted = true;
        this.deps.dialogue.start(i18n.t('speaker.KFIR'), [
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: i18n.t('ending.kfir.stella'),
            textKey: 'ending.kfir.stella',
          },
        ]);
      }
      this.applyHeldScene();
      this.frameSitCamera(Math.min(1, this.elapsed / SIT_DURATION));
      if (this.elapsed >= SIT_DURATION) this.enterPhase('ps5');
    } else if (this.phase === 'ps5') {
      this.applyHeldScene();
      this.framePs5Camera(Math.min(1, this.elapsed / PS5_DURATION));
      if (!this.ps5Powered && this.elapsed >= PS5_PRESS_TIME) {
        this.triggerPs5PowerOn();
      }
      if (this.elapsed >= PS5_DURATION) this.enterPhase('tvPlay');
    } else if (this.phase === 'tvPlay') {
      this.applyHeldScene();
      this.frameTvPlayCamera(Math.min(1, this.elapsed / TV_PLAY_DURATION));
      if (
        !this.blackoutRequested &&
        this.elapsed >= TV_PLAY_DURATION - PULLBACK_FADE_LEAD
      ) {
        this.blackoutRequested = true;
        this.deps.fadeToBlack?.(PULLBACK_FADE_LEAD);
      }
      if (this.elapsed >= TV_PLAY_DURATION) this.enterPhase('pullback');
    } else if (this.phase === 'pullback') {
      const t = Math.min(1, this.elapsed / 1.6);
      this.setDoorOpen(false);
      this.applyHeldScene();
      // Start far enough outside that the facade, not the door slab, fills the shot.
      this.frameCamera(
        new THREE.Vector3(
          THREE.MathUtils.lerp(50.5, 50.5, t),
          THREE.MathUtils.lerp(2.45, 2.85, t),
          THREE.MathUtils.lerp(93.4, 88.8, t),
        ),
        new THREE.Vector3(50.5, 1.6, 100.2),
      );
      if (this.elapsed >= 1.7) this.enterPhase('complete');
    } else if (this.phase === 'complete') {
      this.deps.endingUI.showComplete();
      if (this.elapsed >= 2.4) this.enterPhase('call');
    } else if (this.phase === 'call') {
      this.deps.endingUI.showCall();
      if (!this.callStarted) {
        this.callStarted = true;
        this.deps.phone.triggerIncomingCall({
          ...CALL_SCENARIOS.ikea_security,
        });
      }
      this.deps.kfirRig.headGroup.rotation.y = 0.55;
      if (this.elapsed >= 1.8) this.enterPhase('hangup');
    } else if (this.phase === 'hangup') {
      const lookShiran = this.elapsed > 0.7;
      this.deps.kfirRig.headGroup.rotation.y = lookShiran ? -0.7 : 0.55;
      if (this.elapsed > 1.3) {
        if (this.deps.phone.getActiveCall()) this.deps.phone.declineCall();
        if (this.deps.phone.isOpen()) this.deps.phone.closePhone();
      }
      if (this.elapsed >= 2.0) this.enterPhase('end');
    } else if (this.phase === 'end') {
      this.deps.endingUI.showTheEnd();
      if (this.elapsed >= 3.4 && !this.finished) {
        this.finished = true;
        this.deps.onFinished();
      }
    }
  }

  isHoldingTheEnd(): boolean {
    return this.phase === 'end';
  }

  applyHeldPoses(): void {
    if (!SEATED_PHASES.has(this.phase)) return;
    this.applyHeldScene();
  }

  dismiss(): void {
    if (this.phase !== 'end' && this.phase !== 'done') return;
    this.restoreStandingPose();
    this.restoreShiranStandingPose();
    this.entertainment?.reset();
    this.blackoutRequested = false;
    this.deps.endingUI.hide();
    this.phase = 'done';
  }

  skipToEnd(): void {
    if (!this.isActive()) return;
    if (this.deps.dialogue.isActive()) this.deps.dialogue.close();
    if (this.deps.phone.getActiveCall()) this.deps.phone.declineCall();
    if (this.deps.phone.isOpen()) this.deps.phone.closePhone();
    if (this.blackoutRequested) {
      this.blackoutRequested = false;
      this.deps.fadeFromBlack?.(0.4);
    }
    this.enterPhase('end');
    this.deps.endingUI.showTheEnd();
  }

  private enterPhase(phase: EndingPhase): void {
    this.phase = phase;
    this.elapsed = 0;
    if (phase === 'pullback' && this.blackoutRequested) {
      this.blackoutRequested = false;
      this.deps.fadeFromBlack?.(0.6);
    }
  }

  private triggerPs5PowerOn(): void {
    this.ps5Powered = true;
    sfx.playControllerClick();
    this.entertainment?.powerOn();
    sfx.playPs5Startup();
  }

  // --- Character placement & poses ---

  private placeKfir(pos: THREE.Vector3, yaw: number): void {
    this.deps.kfirRig.root.position.copy(pos);
    this.deps.kfirRig.root.rotation.y = yaw;
    this.restoreStandingPose();
  }

  private restoreStandingPose(): void {
    const rig = this.deps.kfirRig;
    rig.hips.position.y = KFIR_STAND_Y;
    rig.leftLeg.rotation.x = 0;
    rig.rightLeg.rotation.x = 0;
    rig.leftArm.rotation.x = 0;
    rig.rightArm.rotation.x = 0;
    rig.leftArm.rotation.z = 0;
    rig.rightArm.rotation.z = 0;
    rig.torso.rotation.x = 0;
    rig.headGroup.rotation.x = 0;
    rig.headGroup.rotation.y = 0;
  }

  private getShiranRig(): LimbRig | null {
    if (this.shiranRigCache) return this.shiranRigCache;
    const root = this.deps.worldRoot;
    const hips = root.getObjectByName('npc-shiran-hips');
    const leftLeg = root.getObjectByName('npc-shiran-left-leg');
    const rightLeg = root.getObjectByName('npc-shiran-right-leg');
    const leftArm = root.getObjectByName('npc-shiran-left-arm');
    const rightArm = root.getObjectByName('npc-shiran-right-arm');
    if (!hips || !leftLeg || !rightLeg || !leftArm || !rightArm) return null;
    this.shiranRigCache = { hips, leftLeg, rightLeg, leftArm, rightArm };
    return this.shiranRigCache;
  }

  private restoreShiranStandingPose(): void {
    const rig = this.getShiranRig();
    if (!rig) return;
    rig.hips.position.y = KFIR_STAND_Y;
    rig.leftLeg.rotation.x = 0;
    rig.rightLeg.rotation.x = 0;
    rig.leftArm.rotation.x = 0;
    rig.rightArm.rotation.x = 0;
    rig.leftArm.rotation.z = 0;
    rig.rightArm.rotation.z = 0;
  }

  private setShiranPosition(pos: THREE.Vector3, yaw: number): void {
    const shiran = this.deps.worldRoot.getObjectByName('npc-shiran');
    if (!shiran) return;
    shiran.position.copy(pos);
    shiran.rotation.y = yaw;
  }

  private applySeatedRig(rig: LimbRig, spec: SeatedSpec): void {
    rig.hips.position.y = SEATED_HIPS_Y;
    rig.leftLeg.rotation.x = -1.2;
    rig.rightLeg.rotation.x = -1.2;
    rig.leftArm.rotation.x = spec.leftArmX;
    rig.rightArm.rotation.x = spec.rightArmX;
    rig.leftArm.rotation.z = spec.leftArmZ;
    rig.rightArm.rotation.z = spec.rightArmZ;
    if (rig.torso) rig.torso.rotation.x = spec.torsoX;
  }

  private applyWalkRig(
    rig: LimbRig,
    seated: SeatedSpec,
    phase: number,
    amp: number,
    sitBlend: number,
  ): void {
    const s = smoothstep(sitBlend);
    const swing = Math.sin(phase);
    const hipsY = KFIR_STAND_Y + Math.abs(swing) * 0.035 * amp;
    const leftLegX = swing * 0.6 * amp;
    const rightLegX = -swing * 0.6 * amp;
    const leftArmX = -swing * 0.42 * amp;
    const rightArmX = swing * 0.42 * amp;
    const leftArmZ = 0.08 * amp;
    const rightArmZ = -0.08 * amp;
    const torsoX = 0.06 * amp;

    rig.hips.position.y = THREE.MathUtils.lerp(hipsY, SEATED_HIPS_Y, s);
    rig.leftLeg.rotation.x = THREE.MathUtils.lerp(leftLegX, -1.2, s);
    rig.rightLeg.rotation.x = THREE.MathUtils.lerp(rightLegX, -1.2, s);
    rig.leftArm.rotation.x = THREE.MathUtils.lerp(leftArmX, seated.leftArmX, s);
    rig.rightArm.rotation.x = THREE.MathUtils.lerp(rightArmX, seated.rightArmX, s);
    rig.leftArm.rotation.z = THREE.MathUtils.lerp(leftArmZ, seated.leftArmZ, s);
    rig.rightArm.rotation.z = THREE.MathUtils.lerp(rightArmZ, seated.rightArmZ, s);
    if (rig.torso) rig.torso.rotation.x = THREE.MathUtils.lerp(torsoX, seated.torsoX, s);
  }

  // --- Cinematic beats ---

  private updateCouchWalk(t: number): void {
    const moveT = easeInOutCubic(Math.min(1, t / 0.9));
    const sitBlend = smoothstep(clamp01((t - 0.62) / 0.3));
    const turnBlend = smoothstep(clamp01(t / 0.5));
    const walkPhase = moveT * 15.5;
    const walkAmp = 1 - sitBlend * 0.65;

    const kfirPos = this.tmpVecA;
    const kYawRaw = samplePath(KFIR_WALK_PATH, moveT, kfirPos);
    const kYaw = lerpAngle(kYawRaw, Math.PI / 2, turnBlend);
    this.deps.kfirRig.root.position.copy(kfirPos);
    this.deps.kfirRig.root.rotation.y = kYaw;
    this.applyWalkRig(this.deps.kfirRig, KFIR_SIT_RELAXED, walkPhase, walkAmp, sitBlend);

    const shiranPos = this.tmpVecB;
    const sYawRaw = samplePath(SHIRAN_WALK_PATH, moveT, shiranPos);
    const sYaw = lerpAngle(sYawRaw, Math.PI / 2, turnBlend);
    this.setShiranPosition(shiranPos, sYaw);
    const shiranRig = this.getShiranRig();
    if (shiranRig) {
      this.applyWalkRig(shiranRig, SHIRAN_SEATED, walkPhase + 0.6, walkAmp, sitBlend);
    }

    // Keep the handheld prop on the coffee table until Kfir sits down.
    this.placeBeerOnTable();
    this.placeControllerOnTable();

    // Follow the couple toward the couch instead of sweeping the lens across the TV wall.
    const camEase = easeInOutCubic(t);
    const camPos = this.tmpVecC.copy(KITCHEN_CAM_POS).lerp(SIT_CAM_A_POS, camEase);
    camPos.y += Math.sin(Math.PI * camEase) * 0.16;
    const pairMid = this.tmpVecD
      .copy(kfirPos)
      .add(shiranPos)
      .multiplyScalar(0.5);
    pairMid.y = 1.02;
    const follow = smoothstep(clamp01(t / 0.14));
    const settle = smoothstep(clamp01((t - 0.6) / 0.4));
    const lookTarget = new THREE.Vector3().copy(KITCHEN_CAM_LOOK).lerp(pairMid, follow);
    lookTarget.lerp(SIT_CAM_A_LOOK, settle);
    this.frameCamera(camPos, lookTarget);
  }

  private applyHeldScene(): void {
    this.setShiranPosition(SHIRAN_SEAT, Math.PI / 2);
    const shiranRig = this.getShiranRig();
    if (shiranRig) this.applySeatedRig(shiranRig, SHIRAN_SEATED);

    if (this.phase === 'sit') {
      this.updateSitBeat();
      return;
    }

    if (this.phase === 'ps5') {
      this.updatePs5Beat();
      return;
    }

    this.applyFinalGameplayPose(this.phase === 'tvPlay');
  }

  private updateSitBeat(): void {
    const t = clamp01(this.elapsed / SIT_DURATION);
    const rig = this.deps.kfirRig;
    const drink =
      smoothstep(clamp01((t - 0.36) / 0.16)) *
      (1 - smoothstep(clamp01((t - 0.62) / 0.16)));
    const afterPlace = smoothstep(clamp01((t - 0.76) / 0.14));
    const reach =
      smoothstep(clamp01(t / 0.09)) *
      (1 - smoothstep(clamp01((t - 0.16) / 0.12)));
    const rightArmX = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(KFIR_SIT_BEER_LAP.rightArmX, -1.05, reach),
        -1.88,
        drink,
      ),
      KFIR_SIT_RELAXED.rightArmX,
      afterPlace,
    );
    const rightArmZ = THREE.MathUtils.lerp(
      THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(KFIR_SIT_BEER_LAP.rightArmZ, 0.55, reach),
        0.2,
        drink,
      ),
      KFIR_SIT_RELAXED.rightArmZ,
      afterPlace,
    );
    const spec: SeatedSpec = {
      leftArmX: KFIR_SIT_BEER_LAP.leftArmX,
      rightArmX,
      leftArmZ: KFIR_SIT_BEER_LAP.leftArmZ,
      rightArmZ,
      torsoX: THREE.MathUtils.lerp(0.03 + 0.2 * reach, 0.015, drink),
    };
    rig.root.position.copy(KFIR_SEAT);
    rig.root.rotation.y = Math.PI / 2;
    this.applySeatedRig(rig, spec);
    rig.headGroup.rotation.x = THREE.MathUtils.lerp(0.02, 0.16, drink);
    rig.headGroup.rotation.y = 0;

    this.placeControllerOnTable();
    this.placeBeerFromHand(t);
  }

  private updatePs5Beat(): void {
    const t = clamp01(this.elapsed / PS5_DURATION);
    const pickup = smoothstep(clamp01(t / 0.18));
    const rig = this.deps.kfirRig;
    const pressPulse = Math.exp(-Math.pow((this.elapsed - PS5_PRESS_TIME) / 0.07, 2));
    const spec: SeatedSpec = {
      leftArmX: THREE.MathUtils.lerp(KFIR_SIT_RELAXED.leftArmX, KFIR_HOLD_CONTROLLER.leftArmX, pickup),
      rightArmX:
        THREE.MathUtils.lerp(KFIR_SIT_RELAXED.rightArmX, KFIR_HOLD_CONTROLLER.rightArmX, pickup) -
        pressPulse * 0.035,
      leftArmZ: THREE.MathUtils.lerp(KFIR_SIT_RELAXED.leftArmZ, KFIR_HOLD_CONTROLLER.leftArmZ, pickup),
      rightArmZ: THREE.MathUtils.lerp(KFIR_SIT_RELAXED.rightArmZ, KFIR_HOLD_CONTROLLER.rightArmZ, pickup),
      torsoX: THREE.MathUtils.lerp(KFIR_SIT_RELAXED.torsoX, KFIR_HOLD_CONTROLLER.torsoX, pickup),
    };
    rig.root.position.copy(KFIR_SEAT);
    rig.root.rotation.y = Math.PI / 2;
    this.applySeatedRig(rig, spec);
    rig.headGroup.rotation.x = 0.05;
    rig.headGroup.rotation.y = -0.16;
    this.placeBeerOnTable();
    this.placeControllerBetweenHands(pickup);
  }

  private applyFinalGameplayPose(animate: boolean): void {
    const rig = this.deps.kfirRig;
    const phaseT = this.elapsed;
    const armWave = animate ? Math.sin(phaseT * 5.3) : 0;
    const armWave2 = animate ? Math.sin(phaseT * 6.1 + 0.7) : 0;
    const spec: SeatedSpec = {
      leftArmX: KFIR_HOLD_CONTROLLER.leftArmX + armWave * 0.03,
      rightArmX: KFIR_HOLD_CONTROLLER.rightArmX + armWave2 * 0.042,
      leftArmZ: KFIR_HOLD_CONTROLLER.leftArmZ,
      rightArmZ: KFIR_HOLD_CONTROLLER.rightArmZ,
      torsoX: KFIR_HOLD_CONTROLLER.torsoX + (animate ? Math.sin(phaseT * 1.4) * 0.008 : 0),
    };
    rig.root.position.copy(KFIR_SEAT);
    rig.root.rotation.y = Math.PI / 2;
    this.applySeatedRig(rig, spec);
    // Preserve the scripted phone-call head turn during call/hangup phases.
    if (this.phase !== 'call' && this.phase !== 'hangup') {
      rig.headGroup.rotation.x = 0.04 + (animate ? Math.sin(phaseT * 1.3) * 0.015 : 0);
      rig.headGroup.rotation.y = -0.16 + (animate ? Math.sin(phaseT * 0.7) * 0.02 : 0);
    }
    this.placeBeerOnTable();
    this.placeControllerBetweenHands(1);
  }

  // --- Prop placement ---

  private placePropWorld(obj: THREE.Object3D, worldPos: THREE.Vector3): void {
    const ent = this.entertainment;
    if (!ent) return;
    ent.updateWorldMatrix(true, false);
    const local = worldPos.clone();
    ent.worldToLocal(local);
    obj.position.copy(local);
  }

  private placeBeerOnTable(): void {
    const ent = this.entertainment;
    if (!ent) return;
    this.placePropWorld(ent.beer, HOME_ENTERTAINMENT_ANCHORS.beerTable);
    ent.beer.rotation.set(0, 0, 0);
  }

  private placeControllerOnTable(): void {
    const ent = this.entertainment;
    if (!ent) return;
    this.placePropWorld(ent.controller, HOME_ENTERTAINMENT_ANCHORS.controllerTable);
    ent.controller.quaternion.setFromAxisAngle(
      new THREE.Vector3(0, 1, 0),
      HOME_ENTERTAINMENT_ANCHORS.controllerTableYaw,
    );
  }

  private getHandWorld(arm: THREE.Object3D, out: THREE.Vector3): THREE.Vector3 {
    out.set(0, -0.44, 0.02);
    return arm.localToWorld(out);
  }

  private placeBeerFromHand(t: number): void {
    const ent = this.entertainment;
    if (!ent) return;
    const rig = this.deps.kfirRig;
    const pickup = smoothstep(clamp01(t / 0.18));
    const place = smoothstep(clamp01((t - 0.76) / 0.14));
    const handWeight = pickup * (1 - place);
    const drink =
      smoothstep(clamp01((t - 0.36) / 0.16)) *
      (1 - smoothstep(clamp01((t - 0.62) / 0.16)));

    rig.root.updateWorldMatrix(true, true);
    const hand = this.getHandWorld(rig.rightArm, this.tmpVecA);
    const tilt = 0.85 * drink;
    // Grip around the middle of the bottle while it is tilted toward Kfir's mouth.
    const upX = -Math.sin(tilt);
    const upY = Math.cos(tilt);
    const held = this.tmpVecB.set(
      hand.x - upX * 0.09,
      hand.y - upY * 0.09,
      hand.z,
    );
    const world = held.clone().lerp(HOME_ENTERTAINMENT_ANCHORS.beerTable, 1 - handWeight);
    world.y += Math.sin(Math.PI * handWeight) * 0.045;

    this.placePropWorld(ent.beer, world);
    ent.beer.rotation.set(0, 0, tilt);
  }

  private placeControllerBetweenHands(weight: number): void {
    const ent = this.entertainment;
    if (!ent) return;
    const rig = this.deps.kfirRig;
    rig.root.updateWorldMatrix(true, true);
    const leftHand = this.getHandWorld(rig.leftArm, this.tmpVecA);
    const rightHand = this.getHandWorld(rig.rightArm, this.tmpVecB);
    const held = leftHand.clone().add(rightHand).multiplyScalar(0.5);
    held.x += 0.035;
    held.y += 0.035;
    const world = HOME_ENTERTAINMENT_ANCHORS.controllerTable
      .clone()
      .lerp(held, clamp01(weight));
    world.y += Math.sin(Math.PI * clamp01(weight)) * 0.07;
    this.placePropWorld(ent.controller, world);
    if (weight > 0.02) {
      ent.controller.quaternion.copy(CONTROLLER_TILT_QUAT);
    } else {
      ent.controller.quaternion.setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        HOME_ENTERTAINMENT_ANCHORS.controllerTableYaw,
      );
    }
  }

  // --- Cameras ---

  private frameSitCamera(t: number): void {
    const e = smoothstep(t);
    this.frameCamera(
      this.tmpVecA.copy(SIT_CAM_A_POS).lerp(SIT_CAM_B_POS, e),
      this.tmpVecB.copy(SIT_CAM_A_LOOK).lerp(SIT_CAM_B_LOOK, e),
    );
  }

  private framePs5Camera(t: number): void {
    const blend = easeInOutCubic(clamp01(t / 0.4));
    const drift = smoothstep(clamp01((t - 0.4) / 0.6));
    const pos = this.tmpVecA.copy(SIT_CAM_B_POS).lerp(PS5_CAM_POS, blend);
    pos.x += drift * 0.14;
    pos.y -= drift * 0.025;
    const look = this.tmpVecB.copy(SIT_CAM_B_LOOK).lerp(PS5_CAM_LOOK, blend);
    look.z -= drift * 0.05;
    this.frameCamera(pos, look);
  }

  private frameTvPlayCamera(t: number): void {
    const intro = easeInOutCubic(clamp01(t / 0.16));
    const orbit = smoothstep(clamp01((t - 0.08) / 0.92));
    const targetPos = TV_CAM_A_POS.clone().lerp(TV_CAM_B_POS, orbit);
    const targetLook = TV_CAM_A_LOOK.clone().lerp(TV_CAM_B_LOOK, orbit);
    const fromPos = this.cameraPos.clone();
    const fromLook = this.cameraLook.clone();
    this.frameCamera(fromPos.lerp(targetPos, intro), fromLook.lerp(targetLook, intro));
  }

  private frameCamera(position: THREE.Vector3, lookAt: THREE.Vector3): void {
    this.cameraPos.copy(position);
    this.cameraLook.copy(lookAt);
  }

  // --- Scene details ---

  private setDoorOpen(open: boolean): void {
    const door = this.deps.worldRoot.getObjectByName('home-front-door');
    if (!door) return;
    if (open) {
      // Swing inward along the west jamb, clear of the north wall (z <= 100.28) and both characters.
      door.position.set(49.64, 1.1, 101.08);
      door.rotation.y = Math.PI / 2;
    } else {
      door.position.set(50.5, 1.1, 99.96);
      door.rotation.y = 0;
    }
  }

  private dropKeysAndWatch(): void {
    const keys = this.deps.worldRoot.getObjectByName('home-keys');
    const watch = this.deps.worldRoot.getObjectByName('home-watch');
    keys?.position.set(52.72, 0.78, 102.55);
    watch?.position.set(52.98, 0.78, 102.55);
  }

  private setKitchenLit(lit: boolean): void {
    const pan = this.deps.worldRoot.getObjectByName('home-pan');
    if (!(pan instanceof THREE.Mesh)) return;
    if (!(pan.material instanceof THREE.MeshStandardMaterial) || pan.userData.endingOwnedMat !== true) {
      const src = pan.material;
      pan.material =
        src instanceof THREE.MeshStandardMaterial
          ? src.clone()
          : new THREE.MeshStandardMaterial({ color: 0x394554, flatShading: true });
      pan.userData.endingOwnedMat = true;
    }
    const mat = pan.material as THREE.MeshStandardMaterial;
    mat.emissive = new THREE.Color(lit ? 0xff6a1a : 0x000000);
    mat.emissiveIntensity = lit ? 0.85 : 0;
  }

  private placeSteakAndBeer(): void {
    const steak = this.deps.worldRoot.getObjectByName('home-steak');
    const beer = this.deps.worldRoot.getObjectByName('home-beer');
    steak?.position.set(54.55, 1.12, 104.55);
    beer?.position.set(53.55, 1.13, 105.55);
  }
}
