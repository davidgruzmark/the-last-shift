import * as THREE from 'three';
import { createNpcModel, type NpcModelResult } from '../assets/characters/NpcModel';
import { createPerfumeBottle } from '../assets/collectibles/PerfumeBottleModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import { CCTV_ONLY_LAYER } from '../camera/SurveillanceCameraSystem';
import { M0_LIOR_CAR_POSITION, M0_THIEF_VISUALS } from './ParkingLotIntroSystem';

/**
 * Lior's Loss CCTV rewind/replay (part E).
 *
 * When Kfir opens CAM 02 during `m0-check-cctv`, the terminal rewinds the
 * parking feed and replays the break-in: three ghost thieves approach Lior's
 * car in row B, smash the window, reach in, and hold the Jimmy Choo bottle
 * up to the camera (the feed auto-zooms onto it).
 *
 * The ghosts live solely on {@link CCTV_ONLY_LAYER}, which only the
 * surveillance cameras render — they can never leak into the real world
 * view, cast shadows, or be interacted with. The real thieves stay hidden
 * for the whole replay (ParkingLotIntroSystem.setCctvReplayActive) and are
 * revealed only after the objective completes, exactly as before.
 *
 * The sequence is a pure function of its playhead, so rewind is simply the
 * timeline played backwards. It is skippable at any moment and cancelling
 * (closing the terminal / switching camera) leaves the objective untouched,
 * so it can never softlock the mission.
 */

export type LiorCctvReplayPhase = 'idle' | 'rewinding' | 'playing' | 'finished';

export const LIOR_REPLAY_REWIND_SEC = 1.6;
export const LIOR_REPLAY_PLAY_SEC = 8.5;
/** How far back the terminal rewinds from the live shift-clock time. */
export const LIOR_REPLAY_REWIND_BACK_SEC = 150;
/** Playhead (0..1) at which the bottle appears in alpha's hand. */
export const LIOR_REPLAY_BOTTLE_U = 0.52;

export type LiorCctvReplayBeat = 'glass' | 'bottle' | 'holdup';

interface ActorKey {
  u: number;
  x: number;
  z: number;
  yaw: number;
  pitch?: number;
  armR?: number;
  armL?: number;
  crouch?: number;
}

interface GhostActor {
  rig: NpcModelResult;
  keys: readonly ActorKey[];
  seed: number;
  walkPhase: number;
  prevX: number;
  prevZ: number;
}

/**
 * Choreography around Lior's car (24, 0, 43; east/camera side faces CAM 02).
 * Alpha smashes the window and grabs the bottle, bravo keeps lookout,
 * charlie works the rear door. Everyone ends on the real huddle spots so
 * the replay hands over cleanly to the live feed.
 */
const ALPHA_KEYS: readonly ActorKey[] = [
  { u: 0, x: 30.6, z: 39.2, yaw: -1.08 },
  { u: 0.18, x: 26.1, z: 41.7, yaw: -0.95 },
  { u: 0.26, x: 25.75, z: 42.35, yaw: -0.85, pitch: 0.18, armR: -2.1 },
  { u: 0.31, x: 25.75, z: 42.35, yaw: -0.85, pitch: 0.34, armR: -0.75 },
  { u: 0.36, x: 25.75, z: 42.35, yaw: -0.85, pitch: 0.22, armR: -1.9 },
  { u: 0.4, x: 25.7, z: 42.45, yaw: -0.85, pitch: 0.38, armR: -0.6 },
  { u: 0.48, x: 25.65, z: 42.5, yaw: -0.85, pitch: 0.48, armR: -1.35, armL: -0.5 },
  { u: 0.56, x: 26.0, z: 42.45, yaw: -0.2, pitch: 0.12, armR: -1.7, armL: -0.3 },
  { u: 0.66, x: 26.55, z: 42.35, yaw: 0.74, pitch: -0.04, armR: -2.75, armL: -0.35 },
  { u: 0.82, x: 26.55, z: 42.35, yaw: 0.74, pitch: -0.04, armR: -2.85, armL: -0.5 },
  { u: 0.92, x: 26.2, z: 41.8, yaw: -0.4, armR: -1.15 },
  { u: 1, x: 25.9, z: 41.4, yaw: -1.25, armR: -0.85 },
];

const BRAVO_KEYS: readonly ActorKey[] = [
  { u: 0, x: 31.8, z: 44.8, yaw: -1.66 },
  { u: 0.18, x: 26.6, z: 44.3, yaw: 0.9 },
  { u: 0.38, x: 26.45, z: 44.15, yaw: 1.25, armL: -0.4 },
  { u: 0.58, x: 26.4, z: 44.0, yaw: -0.7, armR: -0.5 },
  { u: 0.66, x: 26.35, z: 43.95, yaw: 0.55, armR: -2.4, armL: -2.2 },
  { u: 0.82, x: 26.35, z: 43.95, yaw: 0.55, armR: -2.6, armL: -2.4 },
  { u: 1, x: 26.2, z: 43.6, yaw: -1.85, armR: -0.2, armL: -0.2 },
];

const CHARLIE_KEYS: readonly ActorKey[] = [
  { u: 0, x: 30.8, z: 48.6, yaw: -2.13 },
  { u: 0.18, x: 26.2, z: 45.9, yaw: -1.15 },
  { u: 0.3, x: 25.85, z: 45.55, yaw: -1.35, pitch: 0.3, crouch: -0.14, armR: -1.2, armL: -1.0 },
  { u: 0.45, x: 25.85, z: 45.55, yaw: -1.35, pitch: 0.42, crouch: -0.2, armR: -1.5, armL: -1.3 },
  { u: 0.58, x: 26.1, z: 45.7, yaw: -0.5, pitch: 0.1, armR: -0.4, armL: -0.4 },
  { u: 0.66, x: 26.15, z: 45.65, yaw: 0.65, armR: -0.6, armL: -2.5 },
  { u: 0.82, x: 26.15, z: 45.65, yaw: 0.65, armR: -0.8, armL: -2.7 },
  { u: 1, x: 25.6, z: 45.4, yaw: -2.45, armR: -0.15, armL: -0.15 },
];

const ZOOM_KEYS: ReadonlyArray<{ u: number; zoom: number }> = [
  { u: 0, zoom: 2.4 },
  { u: 0.38, zoom: 2.8 },
  { u: 0.58, zoom: 3.4 },
  { u: 0.72, zoom: 4.2 },
  { u: 0.85, zoom: 4.2 },
  { u: 1, zoom: 3.0 },
];

const FOCUS_KEYS: ReadonlyArray<{ u: number; pos: THREE.Vector3 }> = [
  { u: 0, pos: new THREE.Vector3(26.2, 1.1, 43.4) },
  { u: 0.4, pos: new THREE.Vector3(25.8, 1.15, 43.1) },
  { u: 0.66, pos: new THREE.Vector3(26.45, 1.45, 42.4) },
  { u: 0.85, pos: new THREE.Vector3(26.45, 1.45, 42.4) },
  { u: 1, pos: new THREE.Vector3(26.0, 1.1, 43.4) },
];

/** CAM 02's resting lookAt — the rewind zoom starts from the live framing. */
const LIVE_FOCUS = new THREE.Vector3(20.0, 1.4, 34.0);

const BEAT_THRESHOLDS: ReadonlyArray<{ u: number; beat: LiorCctvReplayBeat }> = [
  { u: 0.305, beat: 'glass' },
  { u: LIOR_REPLAY_BOTTLE_U, beat: 'bottle' },
  { u: 0.66, beat: 'holdup' },
];

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(v: number): number {
  const t = clamp01(v);
  return t * t * (3 - 2 * t);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpYaw(a: number, b: number, t: number): number {
  let diff = b - a;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function sampleKeys<T extends { u: number }>(keys: readonly T[], u: number): { a: T; b: T; t: number } {
  if (u <= keys[0].u) return { a: keys[0], b: keys[0], t: 0 };
  for (let i = 1; i < keys.length; i++) {
    if (u <= keys[i].u) {
      const a = keys[i - 1];
      const b = keys[i];
      return { a, b, t: smoothstep((u - a.u) / Math.max(0.0001, b.u - a.u)) };
    }
  }
  const last = keys[keys.length - 1];
  return { a: last, b: last, t: 0 };
}

export class LiorCctvReplay {
  readonly group = new THREE.Group();
  readonly bottleGroup: THREE.Group;

  private readonly actors: GhostActor[];
  private readonly bottleSparkles: THREE.Object3D[];
  private readonly shards: THREE.Mesh[] = [];
  private readonly shardSeeds: Array<{ vx: number; vy: number; vz: number; rot: number }> = [];
  private readonly alarmGlow: THREE.Mesh;

  private phase: LiorCctvReplayPhase = 'idle';
  private phaseT = 0;
  private playhead = 0;
  private liveTimestampSec = 0;
  private lastBeatU = 0;
  private beatQueue: LiorCctvReplayBeat[] = [];
  private readonly focus = LIVE_FOCUS.clone();

  constructor(palette: MaterialPalette) {
    this.group.name = 'LiorCctvReplayGhosts';
    this.group.layers.set(CCTV_ONLY_LAYER);
    this.group.visible = false;

    const keySets = [ALPHA_KEYS, BRAVO_KEYS, CHARLIE_KEYS];
    this.actors = keySets.map((keys, i) => {
      const rig = createNpcModel(palette, M0_THIEF_VISUALS[i]);
      rig.root.name = `M0ReplayGhost_${i}`;
      this.attachAccessory(rig, i);
      this.ghostify(rig.root);
      this.group.add(rig.root);
      return {
        rig,
        keys,
        seed: i * 1.7,
        walkPhase: 0,
        prevX: keys[0].x,
        prevZ: keys[0].z,
      };
    });

    // The Jimmy Choo bottle, oversized in alpha's raised hand so it reads
    // clearly on the zoomed feed. Counter-rotated against the arm each pose
    // so it stays upright like a trophy.
    const bottle = createPerfumeBottle('jimmy-choo-man');
    this.bottleGroup = bottle.group;
    this.bottleGroup.name = 'M0ReplayJimmyChoo';
    this.bottleGroup.scale.setScalar(1.4);
    this.bottleGroup.position.set(0, -0.58, 0.04);
    this.bottleGroup.visible = false;
    this.bottleSparkles = bottle.sparkles;
    this.ghostify(this.bottleGroup);
    this.actors[0].rig.rightArm.add(this.bottleGroup);

    // Glass burst at the smashed window (world 24.85, 1.18, 43.35).
    const shardMat = new THREE.MeshBasicMaterial({
      color: 0xd8f2ff,
      transparent: true,
      opacity: 0.9,
    });
    for (let i = 0; i < 12; i++) {
      const shard = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16, 3), shardMat);
      shard.name = 'M0ReplayGlassShard';
      shard.visible = false;
      shard.layers.set(CCTV_ONLY_LAYER);
      shard.castShadow = false;
      shard.receiveShadow = false;
      this.shards.push(shard);
      this.shardSeeds.push({
        vx: 0.6 + ((i * 37) % 10) / 6,
        vy: 0.8 + ((i * 53) % 10) / 7,
        vz: (((i * 29) % 10) - 5) / 5,
        rot: i * 1.31,
      });
      this.group.add(shard);
    }

    // Alarm glow pulsing on the dash after the smash (the real car's beacon
    // blinks too; this just sells it on the grainy feed).
    this.alarmGlow = new THREE.Mesh(
      new THREE.SphereGeometry(0.16, 10, 8),
      new THREE.MeshBasicMaterial({ color: 0xff3b30, transparent: true, opacity: 0 }),
    );
    this.alarmGlow.name = 'M0ReplayAlarmGlow';
    this.alarmGlow.position.set(
      M0_LIOR_CAR_POSITION.x,
      1.58,
      M0_LIOR_CAR_POSITION.z + 0.55,
    );
    this.alarmGlow.layers.set(CCTV_ONLY_LAYER);
    this.alarmGlow.castShadow = false;
    this.alarmGlow.receiveShadow = false;
    this.group.add(this.alarmGlow);

    this.applyPose(0, 0);
  }

  // ------------------------------------------------------------------ state

  isActive(): boolean {
    return this.phase === 'rewinding' || this.phase === 'playing';
  }

  getPhase(): LiorCctvReplayPhase {
    return this.phase;
  }

  /** Overall 0..1 progress across rewind + replay (for the UI bar). */
  getProgress(): number {
    if (this.phase === 'rewinding') return 0.15 * clamp01(this.phaseT / LIOR_REPLAY_REWIND_SEC);
    if (this.phase === 'playing') return 0.15 + 0.85 * this.playhead;
    return this.phase === 'finished' ? 1 : 0;
  }

  getPlayhead(): number {
    return this.playhead;
  }

  /** Begin rewinding from the live shift-clock timestamp (seconds). */
  start(liveTimestampSec: number): boolean {
    if (this.isActive()) return false;
    this.phase = 'rewinding';
    this.phaseT = 0;
    this.playhead = 1;
    this.liveTimestampSec = liveTimestampSec;
    this.lastBeatU = 0;
    this.beatQueue = [];
    this.group.visible = true;
    for (const actor of this.actors) {
      actor.prevX = actor.keys[actor.keys.length - 1].x;
      actor.prevZ = actor.keys[actor.keys.length - 1].z;
    }
    this.applyPose(1, 0);
    return true;
  }

  /**
   * Advance the sequence. Returns true on the frame the replay finishes
   * naturally (the caller then completes the CCTV objective).
   */
  update(dt: number): boolean {
    if (!this.isActive() || dt <= 0) return false;
    const step = Math.min(dt, 0.1);
    this.phaseT += step;

    if (this.phase === 'rewinding') {
      const k = clamp01(this.phaseT / LIOR_REPLAY_REWIND_SEC);
      this.playhead = 1 - smoothstep(k);
      this.applyPose(this.playhead, step);
      if (k >= 1) {
        this.phase = 'playing';
        this.phaseT = 0;
        this.playhead = 0;
        this.lastBeatU = 0;
        this.applyPose(0, 0);
      }
      return false;
    }

    this.playhead = clamp01(this.phaseT / LIOR_REPLAY_PLAY_SEC);
    for (const { u, beat } of BEAT_THRESHOLDS) {
      if (this.lastBeatU < u && this.playhead >= u) {
        this.beatQueue.push(beat);
      }
    }
    this.lastBeatU = this.playhead;
    this.applyPose(this.playhead, step);
    if (this.playhead >= 1) {
      this.phase = 'finished';
      this.group.visible = false;
      return true;
    }
    return false;
  }

  /** Skip straight to the end (counts as having checked the cameras). */
  skip(): boolean {
    if (!this.isActive()) return false;
    this.phase = 'finished';
    this.playhead = 1;
    this.group.visible = false;
    return true;
  }

  /** Abort without completing (terminal closed / camera switched). */
  cancel(): void {
    this.phase = 'idle';
    this.phaseT = 0;
    this.playhead = 0;
    this.beatQueue = [];
    this.group.visible = false;
  }

  consumeBeatEvents(): LiorCctvReplayBeat[] {
    const beats = this.beatQueue;
    this.beatQueue = [];
    return beats;
  }

  // ------------------------------------------------------------- feed view

  /** Shift-clock timestamp (seconds) the feed should display. */
  getTimestampSec(): number {
    if (this.phase === 'rewinding') {
      const k = smoothstep(clamp01(this.phaseT / LIOR_REPLAY_REWIND_SEC));
      return this.liveTimestampSec - LIOR_REPLAY_REWIND_BACK_SEC * k;
    }
    if (this.phase === 'playing' || this.phase === 'finished') {
      return this.liveTimestampSec - LIOR_REPLAY_REWIND_BACK_SEC + this.phaseT;
    }
    return this.liveTimestampSec;
  }

  /** Auto-zoom multiplier for the main feed while the replay runs. */
  getZoom(): number {
    if (this.phase === 'rewinding') {
      const k = smoothstep(clamp01(this.phaseT / LIOR_REPLAY_REWIND_SEC));
      return lerp(1, ZOOM_KEYS[0].zoom, k);
    }
    if (this.phase === 'playing') {
      const { a, b, t } = sampleKeys(ZOOM_KEYS, this.playhead);
      return lerp(a.zoom, b.zoom, t);
    }
    return 1;
  }

  /** World point the main feed should aim at while the replay runs. */
  getFocus(): THREE.Vector3 {
    if (this.phase === 'rewinding') {
      const k = smoothstep(clamp01(this.phaseT / LIOR_REPLAY_REWIND_SEC));
      this.focus.copy(LIVE_FOCUS).lerp(FOCUS_KEYS[0].pos, k);
    } else if (this.phase === 'playing') {
      const { a, b, t } = sampleKeys(FOCUS_KEYS, this.playhead);
      this.focus.copy(a.pos).lerp(b.pos, t);
    }
    return this.focus;
  }

  getCaptionKey(): string {
    if (this.phase === 'rewinding') return 'cam.replay.caption.rewind';
    const u = this.playhead;
    if (u < 0.18) return 'cam.replay.caption.approach';
    if (u < 0.4) return 'cam.replay.caption.breakin';
    if (u < 0.62) return 'cam.replay.caption.bottle';
    if (u < 0.85) return 'cam.replay.caption.holdup';
    return 'cam.replay.caption.stillThere';
  }

  isBottleHeldVisible(): boolean {
    return this.group.visible && this.bottleGroup.visible;
  }

  getBottleWorldPosition(): THREE.Vector3 {
    this.bottleGroup.updateWorldMatrix(true, false);
    return this.bottleGroup.getWorldPosition(new THREE.Vector3());
  }

  getGhostRoots(): readonly THREE.Object3D[] {
    return this.actors.map((a) => a.rig.root);
  }

  // ---------------------------------------------------------------- posing

  private applyPose(u: number, dt: number): void {
    for (let i = 0; i < this.actors.length; i++) {
      const actor = this.actors[i];
      const { a, b, t } = sampleKeys(actor.keys, u);
      const x = lerp(a.x, b.x, t);
      const z = lerp(a.z, b.z, t);
      const yaw = lerpYaw(a.yaw, b.yaw, t);
      const pitch = lerp(a.pitch ?? 0, b.pitch ?? 0, t);
      const crouch = lerp(a.crouch ?? 0, b.crouch ?? 0, t);
      let armR = lerp(a.armR ?? 0, b.armR ?? 0, t);
      let armL = lerp(a.armL ?? 0, b.armL ?? 0, t);

      const speed = dt > 0 ? Math.hypot(x - actor.prevX, z - actor.prevZ) / dt : 0;
      actor.prevX = x;
      actor.prevZ = z;
      actor.walkPhase += Math.min(speed, 3) * dt * 3.4;
      const walkAmp = Math.min(1, speed / 1.6);
      const swing = Math.sin(actor.walkPhase) * 0.5 * walkAmp;

      const rig = actor.rig;
      rig.root.position.set(x, 0, z);
      rig.root.rotation.y = yaw;
      rig.torso.rotation.x = pitch;
      const celebrate =
        u >= 0.66 && u <= 0.85 ? Math.abs(Math.sin(u * 46 + actor.seed)) * 0.035 : 0;
      rig.hips.position.y = 0.78 * rig.heightScale + crouch + celebrate;
      rig.leftLeg.rotation.x = swing;
      rig.rightLeg.rotation.x = -swing;
      // Arm swing only fades in when the choreography leaves the arm free.
      armR += -swing * 0.7 * (1 - Math.min(1, Math.abs(armR) / 1.2));
      armL += swing * 0.7 * (1 - Math.min(1, Math.abs(armL) / 1.2));
      rig.rightArm.rotation.x = armR;
      rig.leftArm.rotation.x = armL;

      // Bravo scans the lot while on lookout.
      rig.headGroup.rotation.y =
        i === 1 && u >= 0.18 && u <= 0.58 ? Math.sin((u - 0.18) * 24) * 0.55 : 0;
      rig.headGroup.rotation.x = pitch * 0.5;

      if (i === 0) {
        // Keep the bottle upright in the raised hand.
        this.bottleGroup.visible = u >= LIOR_REPLAY_BOTTLE_U;
        this.bottleGroup.rotation.x = -armR;
        const holdup = u >= 0.62 && u <= 0.85;
        this.bottleGroup.scale.setScalar(holdup ? 1.5 : 1.4);
        for (const sparkle of this.bottleSparkles) {
          sparkle.visible = holdup;
          if (holdup) {
            const pulse = 0.8 + Math.sin(u * 90) * 0.35;
            sparkle.scale.setScalar(pulse);
          }
        }
      }
    }

    // Glass burst right after the first smash lands.
    const shardAge = (u - 0.305) * LIOR_REPLAY_PLAY_SEC;
    const shardsLive = shardAge >= 0 && shardAge <= 0.9;
    for (let i = 0; i < this.shards.length; i++) {
      const shard = this.shards[i];
      shard.visible = shardsLive;
      if (!shardsLive) continue;
      const seed = this.shardSeeds[i];
      shard.position.set(
        M0_LIOR_CAR_POSITION.x + 0.9 + seed.vx * shardAge,
        1.18 + seed.vy * shardAge - 2.6 * shardAge * shardAge,
        M0_LIOR_CAR_POSITION.z + 0.35 + seed.vz * shardAge,
      );
      shard.rotation.set(seed.rot + shardAge * 6, seed.rot, 0);
    }

    const alarmMat = this.alarmGlow.material as THREE.MeshBasicMaterial;
    alarmMat.opacity = u >= 0.31 ? 0.35 + Math.sin(u * 140) * 0.3 : 0;
  }

  private attachAccessory(rig: NpcModelResult, index: number): void {
    const dark = new THREE.MeshStandardMaterial({
      color: 0x111318,
      roughness: 0.86,
      flatShading: true,
    });
    if (index === 0) {
      const hood = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.3), dark);
      hood.position.set(0, 0.24, -0.05);
      const shades = new THREE.Mesh(
        new THREE.BoxGeometry(0.27, 0.07, 0.03),
        new THREE.MeshStandardMaterial({ color: 0x05070b, roughness: 0.2, metalness: 0.65 }),
      );
      shades.position.set(0, 0.19, 0.165);
      rig.headGroup.add(hood, shades);
    } else if (index === 1) {
      const beanie = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.14, 0.33), dark);
      beanie.position.set(0, 0.34, -0.01);
      rig.headGroup.add(beanie);
    } else {
      const crown = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.33), dark);
      crown.position.set(0, 0.33, -0.01);
      const brim = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.035, 0.16), dark);
      brim.position.set(0, 0.28, 0.2);
      rig.headGroup.add(crown, brim);
    }
  }

  /**
   * Confine a subtree to the CCTV-only layer with a faint blue recording
   * tint. Materials are cloned first so shared palette materials (badges)
   * are never mutated.
   */
  private ghostify(root: THREE.Object3D): void {
    root.traverse((obj) => {
      obj.layers.set(CCTV_ONLY_LAYER);
      if (obj instanceof THREE.Mesh) {
        obj.castShadow = false;
        obj.receiveShadow = false;
        const cloneMat = (mat: THREE.Material): THREE.Material => {
          const cloned = mat.clone();
          cloned.transparent = true;
          cloned.opacity = Math.min(cloned.opacity, 0.97);
          const std = cloned as THREE.MeshStandardMaterial;
          if (std.emissive) {
            std.emissive.lerp(new THREE.Color(0x1c3a5e), 0.45);
            std.emissiveIntensity = Math.max(std.emissiveIntensity, 0.32);
          }
          return cloned;
        };
        obj.material = Array.isArray(obj.material)
          ? obj.material.map(cloneMat)
          : cloneMat(obj.material);
      }
    });
  }
}
