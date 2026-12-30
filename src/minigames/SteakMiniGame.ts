import * as THREE from 'three';
import {
  createSteakStationModel,
  type SteakStationVisuals,
} from '../assets/collectibles/SteakStationModel';
import type { CollectibleManager } from '../collectibles/CollectibleManager';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from '../interaction/Interactable';
import type { InteractionManager } from '../interaction/InteractionManager';
import type { MissionManager } from '../missions/MissionManager';
import type { CollisionManager, FloorId } from '../world/CollisionManager';
import { WORLD_ANCHORS } from '../world/WorldAnchors';

export type SteakDonenessLevel =
  | 'raw'
  | 'rare'
  | 'medium_rare'
  | 'medium'
  | 'medium_well'
  | 'well_done'
  | 'burnt';

export type SteakTargetDoneness =
  | 'rare'
  | 'medium_rare'
  | 'medium'
  | 'medium_well'
  | 'well_done';

export type SteakGamePhase = 'idle' | 'cooking' | 'result';

export interface SteakSnapshot {
  visible: boolean;
  phase: SteakGamePhase;
  temperatureC: number;
  doneness: SteakDonenessLevel;
  targetDoneness: SteakTargetDoneness;
  activeSide: 'bottom' | 'top';
  bottomSear: number;
  topSear: number;
  flips: number;
  hasButter: boolean;
  hasGarlic: boolean;
  hasRosemary: boolean;
  elapsedSec: number;
  maxTimeSec: number;
  won: boolean | null;
  reasonKey: string | null;
}

export const STEAK_DONENESS_THRESHOLDS: ReadonlyArray<{
  level: SteakDonenessLevel;
  minTemp: number;
  maxTemp: number;
}> = [
  { level: 'raw', minTemp: 0, maxTemp: 48 },
  { level: 'rare', minTemp: 48, maxTemp: 54 },
  { level: 'medium_rare', minTemp: 54, maxTemp: 60 },
  { level: 'medium', minTemp: 60, maxTemp: 66 },
  { level: 'medium_well', minTemp: 66, maxTemp: 72 },
  { level: 'well_done', minTemp: 72, maxTemp: 78 },
  { level: 'burnt', minTemp: 78, maxTemp: 120 },
];

export function classifySteakDoneness(tempC: number): SteakDonenessLevel {
  if (tempC < 48) return 'raw';
  if (tempC < 54) return 'rare';
  if (tempC < 60) return 'medium_rare';
  if (tempC < 66) return 'medium';
  if (tempC < 72) return 'medium_well';
  if (tempC <= 78) return 'well_done';
  return 'burnt';
}

const STATION_ROTATED_TARGETS: readonly SteakTargetDoneness[] = [
  'medium',
  'medium_rare',
  'medium_well',
  'rare',
  'well_done',
];

const DEFAULT_START_TEMP = 46;
const MAX_COOK_TIME_SEC = 40;

class SteakStationInteractable implements Interactable {
  readonly id = 'm7-steak-station';
  readonly type = 'interact' as const;
  readonly radius = 2.8;
  readonly floor: FloorId = 2;
  readonly colliderIds = ['steak-station-col'];

  private readonly pos: THREE.Vector3;
  private readonly visuals: SteakStationVisuals;
  private readonly onTriggerFn: () => void;
  private readonly canInteractFn: () => boolean;

  constructor(
    pos: THREE.Vector3,
    visuals: SteakStationVisuals,
    canInteract: () => boolean,
    onTrigger: () => void,
  ) {
    this.pos = pos.clone();
    this.visuals = visuals;
    this.canInteractFn = canInteract;
    this.onTriggerFn = onTrigger;
  }

  getWorldPosition(): THREE.Vector3 {
    return this.pos;
  }

  getPromptText(): string {
    return i18n.t('steak.prompt');
  }

  canInteract(): boolean {
    return this.canInteractFn();
  }

  onInteract(): void {
    this.onTriggerFn();
  }

  setHighlighted(active: boolean): void {
    this.visuals.highlightRing.visible = active;
  }
}

/**
 * Interactive 3D Steak Master mini-game controller in Floor 2 Restaurant Kitchen:
 * - Emergency M07 steak rescue & multi-stage cooking (thermometer, timer, flip balance, aroma)
 * - Supports all 5 culinary doneness targets (`rare`, `medium_rare`, `medium`, `medium_well`, `well_done`)
 * - Awards GOLDEN STEAK and triggers `m7-steak-complete` on M07 completion
 * - Supports voluntary replay anytime after M07
 */
export class SteakMiniGame {
  readonly group = new THREE.Group();
  readonly visuals: SteakStationVisuals;

  private readonly eventBus: EventBus<GameEvents>;
  private readonly missions: MissionManager;
  private readonly collectibles?: CollectibleManager;

  private phase: SteakGamePhase = 'idle';
  private temperatureC = DEFAULT_START_TEMP;
  private targetDoneness: SteakTargetDoneness = 'medium';
  private replayIndex = 0;
  private activeSide: 'bottom' | 'top' = 'bottom';
  private bottomSear = 0.25;
  private topSear = 0;
  private flips = 0;
  private hasButter = false;
  private hasGarlic = false;
  private hasRosemary = false;
  private butterCooldown = 0;
  private elapsedSec = 0;
  private won: boolean | null = null;
  private reasonKey: string | null = null;
  private flipAnim = 0;
  private targetRollX = 0;
  private currentRollX = 0;
  private sizzleClock = 0;
  private lastEmitTime = 0;

  constructor(
    interactions: InteractionManager,
    missions: MissionManager,
    eventBus: EventBus<GameEvents>,
    collision: CollisionManager,
    collectibles?: CollectibleManager,
  ) {
    this.missions = missions;
    this.eventBus = eventBus;
    this.collectibles = collectibles;
    this.group.name = 'SteakMasterRoot';

    const pos = WORLD_ANCHORS.restaurant.steakStation.position;
    this.visuals = createSteakStationModel();
    this.visuals.root.position.copy(pos);
    this.group.add(this.visuals.root);

    collision.addBox(
      'steak-station-col',
      new THREE.Vector3(pos.x - 0.62, pos.y, pos.z - 0.48),
      new THREE.Vector3(pos.x + 0.62, pos.y + 1.15, pos.z + 0.48),
      true,
    );

    const interactable = new SteakStationInteractable(
      pos,
      this.visuals,
      () => this.canInteract(),
      () => this.startSession(),
    );
    interactions.register(interactable);
    this.syncVisuals(0);
  }

  canInteract(): boolean {
    if (this.phase !== 'idle') return false;
    const activeMission = this.missions.getActiveMission();
    const activeObj = this.missions.getActiveObjective();
    const isCookActive =
      activeMission?.id === 'mission-07' && activeObj?.id === 'm7-cook-steak';
    const isCompleted = this.missions.isMissionCompleted('mission-07');
    return isCookActive || isCompleted;
  }

  isActive(): boolean {
    return this.phase !== 'idle';
  }

  getStationPosition(): THREE.Vector3 {
    return WORLD_ANCHORS.restaurant.steakStation.position.clone();
  }

  getSnapshot(): SteakSnapshot {
    return {
      visible: this.phase !== 'idle',
      phase: this.phase,
      temperatureC: Number(this.temperatureC.toFixed(1)),
      doneness: classifySteakDoneness(this.temperatureC),
      targetDoneness: this.targetDoneness,
      activeSide: this.activeSide,
      bottomSear: Number(this.bottomSear.toFixed(2)),
      topSear: Number(this.topSear.toFixed(2)),
      flips: this.flips,
      hasButter: this.hasButter,
      hasGarlic: this.hasGarlic,
      hasRosemary: this.hasRosemary,
      elapsedSec: Number(this.elapsedSec.toFixed(1)),
      maxTimeSec: MAX_COOK_TIME_SEC,
      won: this.won,
      reasonKey: this.reasonKey,
    };
  }

  startSession(): void {
    const isM7Active = this.missions.getActiveMission()?.id === 'mission-07';
    this.targetDoneness = isM7Active
      ? 'medium'
      : STATION_ROTATED_TARGETS[this.replayIndex % STATION_ROTATED_TARGETS.length];
    if (!isM7Active) {
      this.replayIndex += 1;
    }
    this.resetPanState('cooking');
    this.emitState();
  }

  retry(): void {
    if (this.phase === 'idle') return;
    this.resetPanState('cooking');
    this.emitState();
  }

  leave(): void {
    if (this.phase === 'idle') return;
    this.phase = 'idle';
    this.emitState();
  }

  private resetPanState(nextPhase: SteakGamePhase): void {
    this.phase = nextPhase;
    // Start warm at 49°C (M07 emergency: left heating on burner!)
    this.temperatureC = 49;
    this.activeSide = 'bottom';
    this.bottomSear = 0.25;
    this.topSear = 0.0;
    this.flips = 0;
    this.hasButter = false;
    this.hasGarlic = false;
    this.hasRosemary = false;
    this.butterCooldown = 0;
    this.elapsedSec = 0;
    this.won = null;
    this.reasonKey = null;
    this.flipAnim = 0;
    this.targetRollX = 0;
    this.currentRollX = 0;
    this.visuals.steakPivot.rotation.x = 0;
    this.visuals.steakPivot.position.y = 0.095;
    this.syncVisuals(0);
  }

  flip(): boolean {
    if (this.phase !== 'cooking') return false;
    this.activeSide = this.activeSide === 'bottom' ? 'top' : 'bottom';
    this.flips += 1;
    this.flipAnim = 1;
    this.targetRollX = this.activeSide === 'top' ? Math.PI : 0;
    this.emitState();
    return true;
  }

  addButter(): boolean {
    if (this.phase !== 'cooking' || this.hasButter) return false;
    this.hasButter = true;
    this.butterCooldown = 2.6;
    this.emitState();
    return true;
  }

  addGarlic(): boolean {
    if (this.phase !== 'cooking' || this.hasGarlic) return false;
    this.hasGarlic = true;
    this.emitState();
    return true;
  }

  addRosemary(): boolean {
    if (this.phase !== 'cooking' || this.hasRosemary) return false;
    this.hasRosemary = true;
    this.emitState();
    return true;
  }

  serve(): SteakSnapshot {
    if (this.phase !== 'cooking') return this.getSnapshot();

    const actual = classifySteakDoneness(this.temperatureC);
    if (actual === 'burnt') {
      this.finishSession(false, 'steak.result.burnt');
    } else if (actual !== this.targetDoneness) {
      this.finishSession(
        false,
        this.temperatureC < 60 && this.targetDoneness !== 'rare'
          ? 'steak.result.wrongTempLow'
          : 'steak.result.wrongDoneness',
      );
    } else if (this.flips < 1 || this.topSear < 0.2 || this.bottomSear < 0.2) {
      this.finishSession(false, 'steak.result.unevenSear');
    } else {
      this.finishSession(true, 'steak.result.perfect');
    }
    return this.getSnapshot();
  }

  private finishSession(won: boolean, reasonKey: string): void {
    this.phase = 'result';
    this.won = won;
    this.reasonKey = reasonKey;
    if (won) {
      this.collectibles?.grantRewardItem('golden-steak', i18n.t('item.golden-steak'));
      this.missions.notifyInteract('m7-steak-complete');
    }
    this.emitState();
  }

  update(dt: number): void {
    if (dt <= 0) return;

    this.sizzleClock += dt;

    if (this.phase === 'cooking') {
      this.elapsedSec += dt;
      if (this.butterCooldown > 0) {
        this.butterCooldown = Math.max(0, this.butterCooldown - dt);
      }

      // Heat rate gently moderated while butter melts for controlled medium sear
      const heatRate = this.butterCooldown > 0 ? 1.55 : 2.25;
      this.temperatureC += heatRate * dt;

      const searGain = (this.hasButter ? 0.14 : 0.115) * dt;
      if (this.activeSide === 'bottom') {
        this.bottomSear = Math.min(1.25, this.bottomSear + searGain);
      } else {
        this.topSear = Math.min(1.25, this.topSear + searGain);
      }

      if (this.temperatureC >= 79) {
        this.finishSession(false, 'steak.result.burnt');
      } else if (this.elapsedSec >= MAX_COOK_TIME_SEC) {
        this.serve();
      } else {
        this.lastEmitTime += dt;
        if (this.lastEmitTime >= 0.12) {
          this.lastEmitTime = 0;
          this.emitState();
        }
      }
    }

    this.syncVisuals(dt);
  }

  private searToColor(sear: number, burnt: boolean): number {
    if (burnt) return new THREE.Color(0x1f1918).getHex();
    const raw = new THREE.Color(0xb23a3a);
    const seared = new THREE.Color(0x6e3b1e);
    const dark = new THREE.Color(0x3a2013);
    if (sear <= 0.65) {
      return raw.lerp(seared, sear / 0.65).getHex();
    }
    return seared.lerp(dark, Math.min(1, (sear - 0.65) / 0.45)).getHex();
  }

  private syncVisuals(dt: number): void {
    const v = this.visuals;
    const doneness = classifySteakDoneness(this.temperatureC);
    const isBurnt = doneness === 'burnt';

    v.steakBottomMat.color.setHex(this.searToColor(this.bottomSear, isBurnt));
    v.steakTopMat.color.setHex(this.searToColor(this.topSear, isBurnt));
    v.butterGroup.visible = this.hasButter;
    v.garlicGroup.visible = this.hasGarlic;
    v.rosemaryGroup.visible = this.hasRosemary;

    // Smooth flip arc animation
    if (this.flipAnim > 0) {
      this.flipAnim = Math.max(0, this.flipAnim - dt * 3.8);
      const lift = Math.sin(this.flipAnim * Math.PI) * 0.22;
      v.steakPivot.position.y = 0.095 + lift;
    } else {
      v.steakPivot.position.y = 0.095;
    }
    const diff = this.targetRollX - this.currentRollX;
    this.currentRollX += diff * (dt > 0 ? Math.min(1, dt * 12) : 1);
    v.steakPivot.rotation.x = this.currentRollX;

    // Burner glow pulse
    const activeCooking = this.phase === 'cooking';
    const activeObjId = this.missions.getActiveObjective()?.id;
    const emergencySmoke =
      this.missions.getActiveMission()?.id === 'mission-07' &&
      (activeObjId === 'm7-reach-kitchen' || activeObjId === 'm7-cook-steak') &&
      this.phase === 'idle';
    v.burnerMat.emissiveIntensity = activeCooking ? 1.35 + Math.sin(this.sizzleClock * 6) * 0.2 : emergencySmoke ? 1.1 : 0.45;

    // Smoke puffs & golden sizzle sparks
    const showSmoke = activeCooking || emergencySmoke;
    for (const puff of v.smokePuffs) {
      puff.mesh.visible = showSmoke;
      if (showSmoke) {
        const t = (this.sizzleClock * 0.42 + puff.phase) % 1;
        puff.mesh.position.set(
          Math.sin(t * 6 + puff.phase * 4) * 0.08,
          0.18 + t * 0.85,
          Math.cos(t * 5 + puff.phase * 3) * 0.07,
        );
        const s = 0.6 + t * 1.15;
        puff.mesh.scale.setScalar(s);
      }
    }

    const showSparks = activeCooking || this.won === true;
    for (const sp of v.sparks) {
      sp.mesh.visible = showSparks;
      if (showSparks) {
        const t = (this.sizzleClock * 1.35 + sp.phase) % 1;
        const r = 0.1 + t * 0.18;
        sp.mesh.position.set(
          Math.cos(sp.angle + this.sizzleClock * 0.7) * r,
          0.11 + Math.sin(t * Math.PI) * 0.24,
          Math.sin(sp.angle + this.sizzleClock * 0.7) * r,
        );
        sp.mesh.scale.setScalar(1 - t * 0.55);
      }
    }
  }

  private emitState(): void {
    this.eventBus.emit('steak:stateChanged', this.getSnapshot());
  }
}
