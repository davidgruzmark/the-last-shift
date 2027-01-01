import * as THREE from 'three';
import type { KfirRig } from '../assets/characters/KfirModel';
import type { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { DialogueManager, SpeakerTarget } from '../npcs/DialogueManager';
import type { PlayerAnimation } from '../player/PlayerAnimation';
import type { PlayerController } from '../player/PlayerController';
import type { CollisionManager } from '../world/CollisionManager';

export type CinematicMode = 'idle' | 'dialogue' | 'steak_eating';

export type FadePhase = 'idle' | 'fading_in' | 'holding' | 'fading_out';

export interface FadeCurtainState {
  phase: FadePhase;
  opacity: number;
  durationSec: number;
}

export interface FadeTransitionOptions {
  fadeInSec?: number;
  holdSec?: number;
  fadeOutSec?: number;
  onComplete?: () => void;
}

function easeInOutCubic(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

/**
 * Character models in this codebase face local +Z, so world forward for a Y rotation
 * `yaw` is (+sin(yaw), 0, +cos(yaw)).
 */
function forwardFromYaw(yaw: number): THREE.Vector3 {
  return new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
}

/**
 * Detects whether a dialogue speaker label or translation key refers to Kfir
 * in either English ('Kfir', 'KFIR', 'Kfir (Security)') or Hebrew ('כפיר', 'כפיר (אבטחה)').
 */
export function isKfirSpeaker(speakerName: string, speakerKey?: string): boolean {
  if (speakerKey) {
    const keyUpper = speakerKey.trim().toUpperCase();
    if (keyUpper === 'SPEAKER.KFIR' || keyUpper === 'NPC.KFIR') {
      return true;
    }
  }
  const trimmed = speakerName.trim();
  if (!trimmed) return false;
  const upper = trimmed.toUpperCase();
  if (upper === 'KFIR' || upper.includes('KFIR')) return true;
  if (trimmed.includes('כפיר')) return true;
  const localizedSpeaker = i18n.t('speaker.KFIR').trim();
  if (localizedSpeaker && trimmed.includes(localizedSpeaker)) return true;
  const localizedNpc = i18n.t('npc.Kfir').trim();
  if (localizedNpc && trimmed.includes(localizedNpc)) return true;
  return false;
}

export type SteakCutscenePhase =
  | 'idle'
  | 'celebrate'
  | 'sit_and_eat'
  | 'stand_up'
  | 'done';

export interface CinematicControllerDeps {
  thirdPersonCamera: ThirdPersonCamera;
  playerController: PlayerController;
  playerAnimation?: PlayerAnimation;
  dialogue: DialogueManager;
  collision?: CollisionManager;
  eventBus?: EventBus<GameEvents>;
  scene?: THREE.Scene;
  kfirRig?: KfirRig;
}

/**
 * Creates a cooked golden ribeye steak plate prop to place on the dining table.
 */
export function createSteakPlateMesh(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'cinematic-steak-plate';

  // White porcelain dinner plate
  const plateMat = new THREE.MeshStandardMaterial({
    color: 0xf5f5f7,
    roughness: 0.25,
    metalness: 0.05,
  });
  const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.024, 24), plateMat);
  plate.position.y = 0.012;
  group.add(plate);

  // Golden seared ribeye steak
  const steakMat = new THREE.MeshStandardMaterial({ color: 0x4a2810, roughness: 0.65 });
  const steak = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.032, 0.12), steakMat);
  steak.position.set(-0.02, 0.038, 0);
  steak.rotation.y = 0.2;
  group.add(steak);

  // Melted garlic butter pat on top
  const butterMat = new THREE.MeshStandardMaterial({ color: 0xf2e272, roughness: 0.3 });
  const butter = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.012, 0.04), butterMat);
  butter.position.set(-0.02, 0.058, 0);
  group.add(butter);

  // Fresh green rosemary sprig
  const herbMat = new THREE.MeshStandardMaterial({ color: 0x2e5c1e, roughness: 0.8 });
  const rosemary = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.008, 0.08), herbMat);
  rosemary.position.set(0.03, 0.056, 0.02);
  rosemary.rotation.y = -0.4;
  group.add(rosemary);

  // Cutlery (fork on left, knife on right)
  const metalMat = new THREE.MeshStandardMaterial({
    color: 0xd0d4dc,
    roughness: 0.2,
    metalness: 0.85,
  });
  const fork = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.008, 0.22), metalMat);
  fork.position.set(-0.25, 0.018, 0);
  const knife = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.008, 0.22), metalMat);
  knife.position.set(0.25, 0.018, 0);
  group.add(fork, knife);

  return group;
}

/**
 * Orchestrates all Stream D cinematic experiences:
 * - Per-speaker camera framing for character dialogues
 * - Steak completion celebration & restaurant dining cutscene (M07 finish)
 */
export class CinematicController {
  private readonly deps: CinematicControllerDeps;
  private mode: CinematicMode = 'idle';

  // Dialogue cinematic state
  private dialogueActive = false;
  private currentNpcName = '';
  private lastSpeaker = '';
  private readonly camPos = new THREE.Vector3();
  private readonly camLookAt = new THREE.Vector3();
  private readonly dialogueStartPos = new THREE.Vector3();
  private readonly dialogueStartLookAt = new THREE.Vector3();
  private dialogueBlendElapsed = 0;
  private dialogueBlendDuration = 0.72;
  private dialogueCamInitialized = false;
  // Soft key light that rides with the dialogue camera so the speaker's face
  // stays readable in dark corners (fridge corridor, break room at night).
  private readonly dialogueFillLight: THREE.PointLight | null = null;

  // Fade-to-black curtain state
  private fadePhase: FadePhase = 'idle';
  private fadeOpacity = 0;
  private fadeElapsed = 0;
  private fadeInSec = 0.38;
  private fadeHoldSec = 0.08;
  private fadeOutSec = 0.42;
  private fadeStartOpacity = 0;
  private fadeHoldOnly = false;
  private fadeOnBlackout: (() => void) | null = null;
  private fadeOnComplete: (() => void) | null = null;

  // Steak eating cutscene state
  private steakPhase: SteakCutscenePhase = 'idle';
  private steakElapsed = 0;
  private steakMidFadeTriggered = false;
  private steakOrbitAngle = 0;
  private steakTablePos = new THREE.Vector3();
  private steakSeatPos = new THREE.Vector3();
  private steakSeatYaw = Math.PI;
  private steakPlateMesh: THREE.Group | null = null;
  private steakOnComplete: (() => void) | null = null;

  constructor(deps: CinematicControllerDeps) {
    this.deps = deps;

    if (deps.scene) {
      const fill = new THREE.PointLight(0xfff1d6, 0, 8, 1.6);
      fill.name = 'dialogue-fill-light';
      deps.scene.add(fill);
      this.dialogueFillLight = fill;
    }

    // Register player as default 'KFIR' speaker
    this.deps.dialogue.registerSpeaker(
      'KFIR',
      this.deps.playerController.position,
      this.deps.playerController.facingYaw,
      1.62,
    );

    // Watch dialogue state changes
    this.deps.eventBus?.on('dialogue:changed', ({ active, npcName }) => {
      if (this.mode === 'steak_eating') {
        // Cutscenes manage their own dialogue flow
        return;
      }
      if (active) {
        if (this.mode !== 'dialogue') {
          this.startDialogueCinematic(npcName);
        } else if (npcName) {
          this.currentNpcName = npcName;
        }
      } else if (this.mode === 'dialogue') {
        this.endDialogueCinematic();
      }
    });
  }

  // --- Speaker Target Registration ---

  registerSpeaker(
    speaker: string,
    position: THREE.Vector3,
    facingYaw = 0,
    eyeHeight = 1.6,
    seated = false,
  ): void {
    this.deps.dialogue.registerSpeaker(speaker, position, facingYaw, eyeHeight, seated);
  }

  setSpeakerTarget(speaker: string, target: SpeakerTarget): void {
    this.deps.dialogue.setSpeakerTarget(speaker, target);
  }

  getSpeakerTarget(speaker: string): SpeakerTarget | null {
    return this.deps.dialogue.getSpeakerTarget(speaker);
  }

  clearSpeakers(): void {
    this.deps.dialogue.clearSpeakers();
    // Re-register Kfir
    this.deps.dialogue.registerSpeaker(
      'KFIR',
      this.deps.playerController.position,
      this.deps.playerController.facingYaw,
      1.62,
    );
  }

  // --- General Status ---

  isDialogueCinematicActive(): boolean {
    return this.mode === 'dialogue' && this.dialogueActive;
  }

  getMode(): CinematicMode {
    return this.mode;
  }

  isCinematicActive(): boolean {
    return this.mode !== 'idle';
  }

  isCutsceneActive(): boolean {
    return this.mode === 'steak_eating';
  }

  getCutscenePhase(): string {
    if (this.mode === 'steak_eating') return this.steakPhase;
    return this.mode;
  }

  // --- Fade-to-Black Curtain Transitions ---

  getFadeState(): FadeCurtainState {
    return {
      phase: this.fadePhase,
      opacity: this.fadeOpacity,
      durationSec:
        this.fadePhase === 'fading_in'
          ? this.fadeInSec
          : this.fadePhase === 'fading_out'
            ? this.fadeOutSec
            : 0,
    };
  }

  isFadeActive(): boolean {
    return this.fadePhase !== 'idle' || this.fadeOpacity > 0.001;
  }

  /**
   * Runs a full AAA fade-to-black curtain: fade in to black -> brief hold & run `onBlackout`
   * (where scene/camera/player repositioning happens unseen) -> fade back out to gameplay.
   */
  triggerFadeTransition(onBlackout?: () => void, options?: FadeTransitionOptions): void {
    this.fadeInSec = Math.max(0.05, options?.fadeInSec ?? 0.38);
    this.fadeHoldSec = Math.max(0, options?.holdSec ?? 0.08);
    this.fadeOutSec = Math.max(0.05, options?.fadeOutSec ?? 0.42);
    this.fadeStartOpacity = this.fadeOpacity;
    this.fadeElapsed = 0;
    this.fadeHoldOnly = false;
    this.fadeOnBlackout = onBlackout ?? null;
    this.fadeOnComplete = options?.onComplete ?? null;
    this.fadePhase = 'fading_in';
    this.emitFade(0.04);
  }

  /**
   * Immediately raises the black curtain (masking a synchronous scene/camera cut)
   * and smoothly fades out from black back into the scene.
   */
  triggerFadeFromBlack(fadeOutSec = 0.42, holdSec = 0.08, onComplete?: () => void): void {
    this.fadeOutSec = Math.max(0.05, fadeOutSec);
    this.fadeHoldSec = Math.max(0, holdSec);
    this.fadeOpacity = 1;
    this.fadeStartOpacity = 1;
    this.fadeElapsed = 0;
    this.fadeHoldOnly = false;
    this.fadeOnBlackout = null;
    this.fadeOnComplete = onComplete ?? null;
    this.fadePhase = this.fadeHoldSec > 0 ? 'holding' : 'fading_out';
    this.emitFade(0);
  }

  /**
   * Smoothly fades the screen to black and holds until `triggerFadeFromBlack` is called.
   */
  triggerFadeToBlack(fadeInSec = 0.38, onBlackout?: () => void): void {
    this.fadeInSec = Math.max(0.05, fadeInSec);
    this.fadeHoldSec = 0;
    this.fadeStartOpacity = this.fadeOpacity;
    this.fadeElapsed = 0;
    this.fadeHoldOnly = true;
    this.fadeOnBlackout = onBlackout ?? null;
    this.fadeOnComplete = null;
    this.fadePhase = 'fading_in';
    this.emitFade(0.04);
  }

  /** Advances the fade curtain state machine by `dt` seconds. */
  updateFade(dt: number): void {
    if (this.fadePhase === 'idle' || dt <= 0) return;

    this.fadeElapsed += dt;

    if (this.fadePhase === 'fading_in') {
      const t = Math.min(1, this.fadeElapsed / this.fadeInSec);
      const eased = easeInOutCubic(t);
      this.fadeOpacity = this.fadeStartOpacity + (1 - this.fadeStartOpacity) * eased;
      this.emitFade(0.04);

      if (t >= 1) {
        this.fadeOpacity = 1;
        this.fadeElapsed = 0;
        this.fadePhase = 'holding';
        const cb = this.fadeOnBlackout;
        this.fadeOnBlackout = null;
        cb?.();
        this.emitFade(0);
      }
      return;
    }

    if (this.fadePhase === 'holding') {
      this.fadeOpacity = 1;
      if (this.fadeHoldOnly) return;

      if (this.fadeElapsed >= this.fadeHoldSec) {
        this.fadeElapsed = 0;
        this.fadePhase = 'fading_out';
        this.emitFade(0.04);
      }
      return;
    }

    if (this.fadePhase === 'fading_out') {
      const t = Math.min(1, this.fadeElapsed / this.fadeOutSec);
      const eased = easeInOutCubic(t);
      this.fadeOpacity = 1 - eased;
      this.emitFade(0.04);

      if (t >= 1) {
        this.fadeOpacity = 0;
        this.fadeElapsed = 0;
        this.fadePhase = 'idle';
        this.emitFade(0);
        const cb = this.fadeOnComplete;
        this.fadeOnComplete = null;
        cb?.();
      }
    }
  }

  private emitFade(durationSec: number): void {
    this.deps.eventBus?.emit('cinematic:fadeChanged', {
      opacity: this.fadeOpacity,
      durationSec,
      phase: this.fadePhase,
    });
  }

  // --- Dialogue Cinematic Framing ---

  startDialogueCinematic(npcName?: string, npcPos?: THREE.Vector3, npcFacingYaw?: number): void {
    this.mode = 'dialogue';
    this.dialogueActive = true;
    this.currentNpcName = npcName ?? '';
    this.lastSpeaker = '';

    // Capture the camera's exact live third-person pose so we glide smoothly into dialogue framing
    const currentPose = this.deps.thirdPersonCamera.getCurrentPose();
    this.dialogueStartPos.copy(currentPose.position);
    this.dialogueStartLookAt.copy(currentPose.lookAt);
    this.camPos.copy(currentPose.position);
    this.camLookAt.copy(currentPose.lookAt);
    this.dialogueBlendElapsed = 0;
    this.dialogueBlendDuration = 0.72;
    this.dialogueCamInitialized = true;

    // Update Kfir's speaker position
    this.deps.dialogue.registerSpeaker(
      'KFIR',
      this.deps.playerController.position,
      this.deps.playerController.facingYaw,
      1.62,
    );

    if (npcName && npcPos) {
      this.deps.dialogue.registerSpeaker(npcName, npcPos, npcFacingYaw ?? 0, 1.6);
    }

    // Turn standing Kfir toward the active nearby conversation partner so his face is visible when replying
    const activePartner = this.resolveConversationPartner();
    if (activePartner && !this.deps.playerController.isSeated()) {
      const dx = activePartner.position.x - this.deps.playerController.position.x;
      const dz = activePartner.position.z - this.deps.playerController.position.z;
      if (Math.hypot(dx, dz) > 0.05) {
        this.deps.playerController.facingYaw = Math.atan2(dx, dz);
      }
    }

    this.deps.eventBus?.emit('cinematic:stateChanged', { active: true, mode: 'dialogue' });
  }

  endDialogueCinematic(): void {
    if (this.dialogueFillLight) this.dialogueFillLight.intensity = 0;
    if (this.mode === 'dialogue') {
      this.mode = 'idle';
      this.dialogueActive = false;
      this.dialogueCamInitialized = false;
      this.deps.eventBus?.emit('cinematic:stateChanged', { active: false, mode: 'idle' });
      // Smoothly glide camera back to the player's normal follow camera instead of snapping
      this.deps.thirdPersonCamera.beginSmoothReturn(undefined, 0.6);
    }
  }

  private getCollision(): CollisionManager | null {
    return this.deps.collision ?? this.deps.thirdPersonCamera.getCollision() ?? null;
  }

  private lookupSpeakerTarget(nameOrKey?: string): SpeakerTarget | null {
    if (!nameOrKey) return null;
    const trimmed = nameOrKey.trim();
    if (!trimmed) return null;
    const direct = this.deps.dialogue.getSpeakerTarget(trimmed);
    if (direct) return direct;
    // Strip role suffix like "MAYA (LIVING ROOM)" or "מאיה (סלון)"
    const parenIdx = trimmed.indexOf('(');
    if (parenIdx > 0) {
      const base = trimmed.slice(0, parenIdx).trim();
      if (base) {
        const byBase = this.deps.dialogue.getSpeakerTarget(base);
        if (byBase) return byBase;
      }
    }
    return null;
  }

  private isTargetNearby(target: SpeakerTarget, maxHorizDist = 6.5, maxVertDist = 2.2): boolean {
    const kfirPos = this.deps.playerController.position;
    if (Math.abs(target.position.y - kfirPos.y) > maxVertDist) return false;
    const horizDist = Math.hypot(target.position.x - kfirPos.x, target.position.z - kfirPos.z);
    return horizDist <= maxHorizDist;
  }

  /**
   * Returns the closest non-Kfir registered speaker actually standing near Kfir
   * on the same floor. Never returns a distant NPC across the map (e.g. Danny).
   */
  private findNearbySpeakerTarget(maxHorizDist = 5.5, maxVertDist = 2.2): SpeakerTarget | null {
    const kfirPos = this.deps.playerController.position;
    let closest: SpeakerTarget | null = null;
    let closestDistSq = Infinity;

    for (const [key, target] of this.deps.dialogue.getSpeakerTargets()) {
      if (isKfirSpeaker(key)) continue;
      if (Math.abs(target.position.y - kfirPos.y) > maxVertDist) continue;
      const dx = target.position.x - kfirPos.x;
      const dz = target.position.z - kfirPos.z;
      const distSq = dx * dx + dz * dz;
      if (distSq <= maxHorizDist * maxHorizDist && distSq < closestDistSq) {
        closestDistSq = distSq;
        closest = target;
      }
    }
    return closest;
  }

  private resolveConversationPartner(): SpeakerTarget | null {
    if (this.currentNpcName && !isKfirSpeaker(this.currentNpcName)) {
      const explicit = this.lookupSpeakerTarget(this.currentNpcName);
      if (explicit && this.isTargetNearby(explicit, 8.0, 2.5)) {
        return explicit;
      }
      return null;
    }
    return this.findNearbySpeakerTarget(5.5, 2.2);
  }

  /**
   * Picks an unobstructed camera position strictly in front of the speaker's face
   * using CollisionManager raycast clearance so the camera never clips into walls,
   * desks, monitors, or the back of the speaker's head.
   */
  private resolveUnobstructedCameraPosition(
    lookAt: THREE.Vector3,
    forward: THREE.Vector3,
    right: THREE.Vector3,
    idealDist: number,
    idealSideOffset: number,
    camY: number,
    avoidPos?: THREE.Vector3 | null,
  ): THREE.Vector3 {
    // Candidate placements, best first: the preferred over-the-shoulder spot,
    // its mirror, dead-center, then progressively wider angles around the
    // speaker. The wide angles matter when the speaker faces a wall/fridge
    // at close range (e.g. Kfir at the staff fridge): every forward spot is
    // inside the geometry, so the camera swings to a 3/4 side view instead
    // of ending up inside the wall staring at darkness.
    const candidates: THREE.Vector3[] = [];
    const buildPos = (dist: number, side: number): THREE.Vector3 =>
      new THREE.Vector3(
        lookAt.x + forward.x * dist + right.x * side,
        camY,
        lookAt.z + forward.z * dist + right.z * side,
      );
    const buildAngled = (dist: number, angleDeg: number): THREE.Vector3 => {
      const a = (angleDeg * Math.PI) / 180;
      const dirX = forward.x * Math.cos(a) + right.x * Math.sin(a);
      const dirZ = forward.z * Math.cos(a) + right.z * Math.sin(a);
      return new THREE.Vector3(lookAt.x + dirX * dist, camY, lookAt.z + dirZ * dist);
    };
    const sideSign = idealSideOffset < 0 ? -1 : 1;
    candidates.push(
      buildPos(idealDist, idealSideOffset),
      buildPos(idealDist, -idealSideOffset),
      buildPos(idealDist, 0),
      buildAngled(idealDist, 32 * sideSign),
      buildAngled(idealDist, -32 * sideSign),
      buildAngled(idealDist * 0.92, 52 * sideSign),
      buildAngled(idealDist * 0.92, -52 * sideSign),
      buildAngled(idealDist * 0.88, 72 * sideSign),
      buildAngled(idealDist * 0.88, -72 * sideSign),
      buildAngled(idealDist * 0.95, 90 * sideSign),
      buildAngled(idealDist * 0.95, -90 * sideSign),
      buildPos(Math.max(1.55, idealDist * 0.78), idealSideOffset * 0.8),
      buildPos(Math.max(1.55, idealDist * 0.78), -idealSideOffset * 0.8),
    );

    // Never park the camera inside/against the other character's body —
    // that is what put Kfir's gold chain gigantic in frame when Lior spoke.
    // 1.8m (not just body clearance) also keeps the non-speaker's head from
    // looming huge in the foreground when the pair stands ~1.2m apart: the
    // straight over-shoulder candidates are rejected and a wider 3/4 angle
    // around the speaker wins instead.
    const tooCloseToOther = (pos: THREE.Vector3): boolean =>
      avoidPos != null &&
      Math.abs(pos.y - avoidPos.y) < 2.2 &&
      Math.hypot(pos.x - avoidPos.x, pos.z - avoidPos.z) < 1.8;

    const collision = this.getCollision();
    if (!collision) {
      return candidates.find((c) => !tooCloseToOther(c)) ?? candidates[0];
    }

    // Score by how much of the speaker's frame is actually visible, not
    // just the centre ray: at the perfume drawer the centre ray grazed
    // the cabinet corner while the cabinet slab filled the screen and
    // hid Kfir. Sample head/chest/shoulder points around the lookAt.
    const frameSamples = [
      lookAt.clone(),
      lookAt.clone().addScaledVector(right, 0.42),
      lookAt.clone().addScaledVector(right, -0.42),
      lookAt.clone().add(new THREE.Vector3(0, 0.28, 0)),
      lookAt.clone().add(new THREE.Vector3(0, -0.5, 0)),
    ];
    const visibleFraction = (pos: THREE.Vector3): number => {
      let clear = 0;
      for (const sample of frameSamples) {
        if (collision.hasLineOfSight(pos, sample)) clear++;
      }
      return clear / frameSamples.length;
    };

    let bestClamped: THREE.Vector3 | null = null;
    let bestScore = -1;

    for (const desired of candidates) {
      if (tooCloseToOther(desired)) continue;
      // minDistance stays small on purpose: the old 0.65 floor pushed the
      // camera THROUGH a wall that was closer than 0.65m to the speaker,
      // leaving it inside the geometry. Clamping before the wall and
      // scoring by clearance lets a wider-angle candidate win instead.
      const clamped = collision.raycastCamera(lookAt, desired, 0.22, 0.3);
      if (tooCloseToOther(clamped)) continue;
      const clearance = clamped.distanceTo(lookAt);
      const visible = visibleFraction(clamped);
      const unobstructed = clamped.distanceTo(desired) < 0.025;
      // Frontness: a pure side profile (Maya regression) must not beat a
      // slightly closer 3/4-front view just because it is fully clear.
      const frontness =
        clearance > 0.01
          ? ((clamped.x - lookAt.x) * forward.x + (clamped.z - lookAt.z) * forward.z) /
            clearance
          : 0;
      // First fully-clear, usable-distance, front-facing candidate in
      // preference order wins; occluded/side ones never short-circuit.
      if (unobstructed && visible >= 1 && clearance >= 1.35 && frontness > 0.42) {
        return clamped;
      }
      const score = visible * 20 + Math.min(clearance, 2.6) * 1.5 + frontness * 0.8;
      if (score > bestScore) {
        bestScore = score;
        bestClamped = clamped;
      }
    }

    return bestClamped ?? candidates[0];
  }

  /**
   * Computes per-speaker camera framing for dialogue:
   * Over-the-shoulder / medium close-up facing Kfir's front face when Kfir speaks
   * (in English or Hebrew), and facing the NPC's front face when the NPC speaks.
   */
  calculateDialogueCameraFrame(
    speakerName: string,
    speakerKey?: string,
  ): {
    position: THREE.Vector3;
    lookAt: THREE.Vector3;
  } {
    const kfirPos = this.deps.playerController.position;
    const kfirYaw = this.deps.playerController.facingYaw;
    const isRadioLine = this.deps.dialogue.getCurrentLine()?.channel === 'radio';
    const npcTarget = isRadioLine ? null : this.resolveConversationPartner();

    if (isKfirSpeaker(speakerName, speakerKey) || isRadioLine) {
      // Medium close-up: aim at chest/neck height from ~2.3m so the head
      // sits in the upper third instead of filling the whole frame.
      const headY = kfirPos.y + 1.54;
      const lookAt = new THREE.Vector3(kfirPos.x, kfirPos.y + 1.52, kfirPos.z);
      const camY = headY + 0.02;

      if (npcTarget) {
        const toNpc = npcTarget.position.clone().sub(kfirPos).setY(0);
        const distToNpc = toNpc.length();
        const dirToNpc =
          distToNpc > 0.05 ? toNpc.divideScalar(distToNpc) : forwardFromYaw(kfirYaw);
        const right = new THREE.Vector3(-dirToNpc.z, 0, dirToNpc.x);
        // Keep the full medium-close-up distance even when the partner
        // stands close; the wide side offset keeps the partner's shoulder
        // at the frame edge instead of shrinking into Kfir's face.
        const position = this.resolveUnobstructedCameraPosition(
          lookAt,
          dirToNpc,
          right,
          2.6,
          0.8,
          camY,
          npcTarget.position,
        );
        return { position, lookAt };
      }

      // Solo / radio fallback: directly in front of Kfir's face (+sin, +cos)
      const forward = forwardFromYaw(kfirYaw);
      const right = new THREE.Vector3(-forward.z, 0, forward.x);
      const position = this.resolveUnobstructedCameraPosition(
        lookAt,
        forward,
        right,
        2.35,
        0.45,
        camY,
      );
      return { position, lookAt };
    }

    // NPC is speaking: resolve exact speaker target (never blindly grabbing a distant NPC like Danny)
    const target =
      this.lookupSpeakerTarget(speakerKey) ??
      this.lookupSpeakerTarget(speakerName) ??
      npcTarget;

    if (target) {
      const npcPos = target.position;
      const eyeH = target.eyeHeight ?? (target.seated ? 1.36 : 1.56);
      const headY = npcPos.y + eyeH * 0.96;
      const lookAt = new THREE.Vector3(npcPos.x, headY - 0.04, npcPos.z);
      const camY = headY + 0.02;

      // Always frame in front of the NPC's actual facing direction (+sin, +cos)
      const npcForward =
        target.facingYaw !== undefined
          ? forwardFromYaw(target.facingYaw)
          : kfirPos.clone().sub(npcPos).setY(0).normalize();
      if (npcForward.lengthSq() < 0.01) {
        npcForward.set(0, 0, 1);
      }
      const right = new THREE.Vector3(-npcForward.z, 0, npcForward.x);

      // Avoid placing the camera behind Kfir's body when Kfir stands close in front of the NPC
      const toKfir = kfirPos.clone().sub(npcPos).setY(0);
      const kfirAlongForward = toKfir.dot(npcForward);
      const kfirLateral = toKfir.dot(right);
      let idealDist = 2.55;
      let sideOffset = -0.55;
      if (target.seated && kfirAlongForward < 0.15) {
        // Seated operator facing a console/desk (e.g. Avi at Station B): frame cleanly from 3/4 side-front
        sideOffset = kfirLateral >= 0 ? 0.85 : -0.85;
        idealDist = 1.95;
      } else if (kfirAlongForward > 0.4 && kfirAlongForward < 2.2 && Math.abs(kfirLateral) < 0.9) {
        // Kfir stands close in front of the NPC: swing wide to the opposite
        // shoulder at full distance. The old behaviour shrank the distance
        // to just in front of Kfir, parking the camera against his body
        // (giant gold chain in frame) and inside the NPC's face.
        sideOffset = kfirLateral >= 0 ? -0.95 : 0.95;
      }

      const position = this.resolveUnobstructedCameraPosition(
        lookAt,
        npcForward,
        right,
        idealDist,
        sideOffset,
        camY,
        kfirPos,
      );
      return { position, lookAt };
    }

    // Unregistered / remote speaker (e.g. Shift Manager radio call): frame Kfir's front face
    const headY = kfirPos.y + 1.54;
    const lookAt = new THREE.Vector3(kfirPos.x, kfirPos.y + 1.52, kfirPos.z);
    const forward = forwardFromYaw(kfirYaw);
    const right = new THREE.Vector3(-forward.z, 0, forward.x);
    const position = this.resolveUnobstructedCameraPosition(
      lookAt,
      forward,
      right,
      2.35,
      0.45,
      headY + 0.02,
    );
    return { position, lookAt };
  }

  updateDialogueCamera(dt: number): void {
    if (!this.deps.dialogue.isActive()) {
      if (this.mode === 'dialogue') {
        this.endDialogueCinematic();
      }
      return;
    }

    // Keep standing Kfir smoothly facing his nearby conversation partner
    const partner = this.resolveConversationPartner();
    if (partner && !this.deps.playerController.isSeated()) {
      const dx = partner.position.x - this.deps.playerController.position.x;
      const dz = partner.position.z - this.deps.playerController.position.z;
      if (Math.hypot(dx, dz) > 0.05) {
        const desiredYaw = Math.atan2(dx, dz);
        let diff = desiredYaw - this.deps.playerController.facingYaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.deps.playerController.facingYaw += diff * Math.min(1, Math.max(0.001, dt) * 10);
      }
    }

    const currentLine = this.deps.dialogue.getCurrentLine();
    const speaker = currentLine?.speaker ?? this.currentNpcName;
    const speakerKey = currentLine?.speakerKey;
    const targetFrame = this.calculateDialogueCameraFrame(speaker, speakerKey);

    if (!this.dialogueCamInitialized) {
      const currentPose = this.deps.thirdPersonCamera.getCurrentPose();
      this.dialogueStartPos.copy(currentPose.position);
      this.dialogueStartLookAt.copy(currentPose.lookAt);
      this.camPos.copy(currentPose.position);
      this.camLookAt.copy(currentPose.lookAt);
      this.dialogueBlendElapsed = 0;
      this.dialogueBlendDuration = 0.72;
      this.dialogueCamInitialized = true;
      this.lastSpeaker = speaker;
    } else if (speaker !== this.lastSpeaker) {
      // Smoothly pan/dolly from current interpolated pose when speaker switches mid-dialogue
      if (this.lastSpeaker !== '') {
        this.dialogueStartPos.copy(this.camPos);
        this.dialogueStartLookAt.copy(this.camLookAt);
        this.dialogueBlendElapsed = 0;
        this.dialogueBlendDuration = 0.58;
      }
      this.lastSpeaker = speaker;
    }

    const stepDt = Math.max(0.001, dt);
    if (this.dialogueBlendElapsed < this.dialogueBlendDuration) {
      this.dialogueBlendElapsed = Math.min(
        this.dialogueBlendDuration,
        this.dialogueBlendElapsed + stepDt,
      );
      const alpha = easeInOutCubic(this.dialogueBlendElapsed / this.dialogueBlendDuration);
      this.camPos.lerpVectors(this.dialogueStartPos, targetFrame.position, alpha);
      this.camLookAt.lerpVectors(this.dialogueStartLookAt, targetFrame.lookAt, alpha);
    } else {
      // Gentle damped follow once settled on speaker
      const blend = 1 - Math.exp(-5.5 * stepDt);
      this.camPos.lerp(targetFrame.position, blend);
      this.camLookAt.lerp(targetFrame.lookAt, blend);
    }

    // Never let the blend path carry the camera through geometry (the
    // perfume-cabinet slab filled the frame mid-glide): clamp the live
    // position against colliders from the lookAt point every frame.
    const blendCollision = this.getCollision();
    if (blendCollision) {
      this.camPos.copy(
        blendCollision.raycastCamera(this.camLookAt, this.camPos, 0.22, 0.3),
      );
    }
    this.deps.thirdPersonCamera.applyCinematic(this.camPos, this.camLookAt);

    // Ride the fill light with the camera so the speaker stays lit even
    // against a dark wall / in the fridge corridor.
    if (this.dialogueFillLight) {
      this.dialogueFillLight.position.set(this.camPos.x, this.camPos.y + 0.4, this.camPos.z);
      this.dialogueFillLight.intensity = 3.2;
    }
  }

  // --- Steak Completion Eating Cutscene (Task 3) ---

  /**
   * Starts the steak completion celebration & dining cutscene.
   * Kfir celebrates, sits at restaurant table f2-rest-table-1 with steak plate, eats, then stands up.
   */
  startSteakEatingCutscene(tablePos?: THREE.Vector3, onComplete?: () => void): void {
    this.mode = 'steak_eating';
    this.steakPhase = 'celebrate';
    this.steakElapsed = 0;
    this.steakMidFadeTriggered = false;
    // Start in front-3/4 East of seated Kfir (who faces Math.PI / North) so his face & plate are clearly visible without clipping neighboring diners
    this.steakOrbitAngle = Math.PI + 0.85;
    this.steakOnComplete = onComplete ?? null;

    // Restaurant dining table f2-rest-table-1 (or nearest open table)
    const baseTable = tablePos ?? new THREE.Vector3(34.0, 5.8, -8.2);
    this.steakTablePos.copy(baseTable);

    // South chair of the restaurant table
    // South-east chair of the table (chairs sit at table.x +/- 0.45).
    this.steakSeatPos.set(this.steakTablePos.x + 0.45, this.steakTablePos.y, this.steakTablePos.z + 0.68);
    this.steakSeatYaw = Math.PI; // Facing north toward the table

    this.deps.eventBus?.emit('cinematic:stateChanged', { active: true, mode: 'steak_eating' });
  }

  private updateSteakCutscene(dt: number): void {
    this.steakElapsed += dt;

    if (this.steakPhase === 'celebrate') {
      this.deps.playerController.velocity.set(0, 0, 0);
      this.deps.playerController.animState = 'idle';

      // Shot 1: Smoothly glide from the skillet camera into the celebration framing
      const kfirPos = this.deps.playerController.position;
      const camPos = new THREE.Vector3(kfirPos.x + 0.85, kfirPos.y + 1.85, kfirPos.z + 1.65);
      const camLook = new THREE.Vector3(kfirPos.x, kfirPos.y + 1.52, kfirPos.z);
      this.deps.thirdPersonCamera.smoothCinematic(dt, camPos, camLook, 4.5);

      // Begin fading to black just before cutting to the dining table
      if (!this.steakMidFadeTriggered && this.steakElapsed >= 0.82) {
        this.steakMidFadeTriggered = true;
        this.triggerFadeToBlack(0.38);
      }

      if (this.steakElapsed >= 1.2) {
        this.enterSteakPhase('sit_and_eat');
      }
    } else if (this.steakPhase === 'sit_and_eat') {
      // Orbiting camera around Kfir seated at the table eating
      this.steakOrbitAngle += dt * 0.42;
      const lookTarget = new THREE.Vector3(
        this.steakSeatPos.x,
        this.steakSeatPos.y + 1.22,
        this.steakSeatPos.z - 0.22,
      );
      const camPos = new THREE.Vector3(
        this.steakSeatPos.x + Math.sin(this.steakOrbitAngle) * 1.82,
        this.steakSeatPos.y + 1.48,
        this.steakSeatPos.z + Math.cos(this.steakOrbitAngle) * 1.82,
      );
      this.deps.thirdPersonCamera.applyCinematic(camPos, lookTarget);

      // Transition to stand up once dialogue closes (or safety timeout if auto-advance is disabled)
      if (!this.deps.dialogue.isActive() || this.steakElapsed >= 12.0) {
        this.enterSteakPhase('stand_up');
      }
    } else if (this.steakPhase === 'stand_up') {
      if (this.steakElapsed >= 0.7) {
        this.finishSteakCutscene();
      }
    } else if (this.steakPhase === 'done') {
      this.finishSteakCutscene();
    }
  }

  private enterSteakPhase(next: SteakCutscenePhase): void {
    this.steakPhase = next;
    this.steakElapsed = 0;

    if (next === 'sit_and_eat') {
      // Seat Kfir on restaurant chair under the black curtain, then fade back in
      this.deps.playerController.setSeated(true, this.steakSeatPos, this.steakSeatYaw);
      this.deps.playerController.animState = 'eat';

      // Place cooked steak plate cleanly on top of the table in front of Kfir (tabletop surface = +0.80)
      if (!this.steakPlateMesh && this.deps.scene) {
        this.steakPlateMesh = createSteakPlateMesh();
        const tableTopY = this.steakTablePos.y + 0.805;
        this.steakPlateMesh.position.set(
          this.steakSeatPos.x,
          tableTopY,
          this.steakSeatPos.z - 0.36,
        );
        this.deps.scene.add(this.steakPlateMesh);
      }

      const lookTarget = new THREE.Vector3(
        this.steakSeatPos.x,
        this.steakSeatPos.y + 1.22,
        this.steakSeatPos.z - 0.22,
      );
      const camPos = new THREE.Vector3(
        this.steakSeatPos.x + Math.sin(this.steakOrbitAngle) * 1.82,
        this.steakSeatPos.y + 1.48,
        this.steakSeatPos.z + Math.cos(this.steakOrbitAngle) * 1.82,
      );
      this.deps.thirdPersonCamera.applyCinematic(camPos, lookTarget);
      this.triggerFadeFromBlack(0.42, 0.08);

      // Start satisfied line only if M07 completion dialogue is not already active (preserving its onClose callback!)
      if (!this.deps.dialogue.isActive()) {
        this.deps.dialogue.start(i18n.t('speaker.KFIR'), [
          {
            speaker: 'KFIR',
            speakerKey: 'speaker.KFIR',
            text: i18n.t('m7.done.1'),
            textKey: 'm7.done.1',
          },
        ]);
      } else {
        this.deps.dialogue.resetAutoAdvanceTimer();
      }
    } else if (next === 'stand_up') {
      this.deps.dialogue.close();
      this.deps.playerController.setSeated(false);
      this.deps.playerController.position.set(
        this.steakSeatPos.x,
        this.steakSeatPos.y,
        this.steakSeatPos.z + 0.42,
      );
      this.deps.playerController.facingYaw = Math.PI;

      // Clean up plate mesh
      if (this.steakPlateMesh) {
        this.steakPlateMesh.removeFromParent();
        this.steakPlateMesh = null;
      }

      this.triggerFadeFromBlack(0.38, 0.06);
      this.deps.thirdPersonCamera.beginSmoothReturn(Math.PI, 0.6);
    }
  }

  private finishSteakCutscene(): void {
    this.mode = 'idle';
    this.steakPhase = 'done';
    this.deps.dialogue.close();
    if (this.deps.playerController.isSeated()) {
      this.deps.playerController.setSeated(false);
    }
    if (this.steakPlateMesh) {
      this.steakPlateMesh.removeFromParent();
      this.steakPlateMesh = null;
    }
    if (!this.deps.thirdPersonCamera.isReturning()) {
      this.deps.thirdPersonCamera.beginSmoothReturn(this.deps.playerController.facingYaw, 0.55);
    }
    this.deps.eventBus?.emit('cinematic:stateChanged', { active: false, mode: 'idle' });

    const cb = this.steakOnComplete;
    this.steakOnComplete = null;
    cb?.();
  }

  // --- Cutscene Interaction / Skip ---

  /**
   * Advances dialogue or skips cutscene beat when E is pressed.
   */
  skipOrAdvance(): boolean {
    if (this.mode === 'steak_eating') {
      if (this.steakPhase === 'sit_and_eat') {
        if (this.deps.dialogue.isActive()) {
          const hasMore = this.deps.dialogue.advance();
          if (!hasMore) {
            this.enterSteakPhase('stand_up');
          }
          return true;
        }
        this.enterSteakPhase('stand_up');
        return true;
      }
      if (this.steakPhase === 'celebrate') {
        this.enterSteakPhase('sit_and_eat');
        return true;
      }
      if (this.steakPhase === 'stand_up') {
        this.finishSteakCutscene();
        return true;
      }
      return false;
    }

    if (this.mode === 'dialogue' || this.deps.dialogue.isActive()) {
      return this.deps.dialogue.advance();
    }

    return false;
  }

  stopAll(): void {
    if (this.mode === 'steak_eating') {
      this.finishSteakCutscene();
    } else if (this.mode === 'dialogue') {
      this.endDialogueCinematic();
    }
  }

  // --- Per-Frame Update Loop ---

  update(dt: number): void {
    // 0. Advance fade-to-black curtain
    this.updateFade(dt);

    // 1. Advance dialogue timer if dialogue is active (pause during steak celebrate transition beat)
    if (
      this.deps.dialogue.isActive() &&
      !(this.mode === 'steak_eating' && this.steakPhase === 'celebrate')
    ) {
      this.deps.dialogue.update(dt);
    }

    // 2. Handle cutscenes or dialogue camera framing
    if (this.mode === 'steak_eating') {
      this.updateSteakCutscene(dt);
    } else if (this.mode === 'dialogue' || this.deps.dialogue.isActive()) {
      this.updateDialogueCamera(dt);
    }
  }
}
