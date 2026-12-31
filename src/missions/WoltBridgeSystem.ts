import * as THREE from 'three';
import { createNpcModel, type NpcModelResult } from '../assets/characters/NpcModel';
import type { MaterialPalette } from '../assets/materials/Palette';
import { i18n } from '../i18n/LocalizationManager';
import type { Interactable } from '../interaction/Interactable';
import type { InteractionManager } from '../interaction/InteractionManager';
import type { DialogueManager } from '../npcs/DialogueManager';
import { buildWoltBag } from '../player/HeldPropController';
import type { MissionManager } from './MissionManager';
import {
  WOLT_COURIER_INTERACT_ID,
  WOLT_ORDER_INTERACT_ID,
  WOLT_RADIO_INTERACT_ID,
} from './WoltBridge';

export type CourierState = 'hidden' | 'riding_in' | 'waiting' | 'departing';

/** Curb outside the main entrance where the courier stops. */
export const COURIER_STOP_POS = new THREE.Vector3(21.0, 0, 27.6);
const COURIER_RIDE_IN_PATH = [
  new THREE.Vector3(52.0, 0, 58.0),
  new THREE.Vector3(38.0, 0, 42.0),
  new THREE.Vector3(27.0, 0, 31.5),
  COURIER_STOP_POS.clone(),
];
const COURIER_RIDE_SPEED = 6.5;
/** Hard fallback: the courier can never take longer than this to arrive. */
export const COURIER_ARRIVAL_TIMEOUT_SEC = 18;

function mat(color: number, roughness = 0.7): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ color, roughness, flatShading: true });
}

function buildScooter(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'wolt-scooter';
  const blue = mat(0x009de0, 0.55);
  const dark = mat(0x1c2128, 0.8);
  // Floorboard + leg shield + seat (forward is +Z).
  const floor = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.09, 0.85), dark);
  floor.position.set(0, 0.28, 0.05);
  const shield = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.62, 0.12), blue);
  shield.position.set(0, 0.62, 0.48);
  shield.rotation.x = -0.18;
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.34, 0.72), blue);
  body.position.set(0, 0.52, -0.28);
  const seat = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.11, 0.62), dark);
  seat.position.set(0, 0.74, -0.22);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.42, 6), dark);
  stem.position.set(0, 0.95, 0.44);
  stem.rotation.x = 0.25;
  const bars = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.045, 0.045), dark);
  bars.position.set(0, 1.14, 0.38);
  const headlamp = new THREE.Mesh(
    new THREE.BoxGeometry(0.14, 0.1, 0.05),
    new THREE.MeshStandardMaterial({
      color: 0xfff2c4,
      emissive: 0xffdf8a,
      emissiveIntensity: 0.7,
      roughness: 0.3,
    }),
  );
  headlamp.position.set(0, 0.92, 0.56);
  // Big blue Wolt delivery box behind the seat with a white stripe.
  const topBox = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.52, 0.52), blue);
  topBox.position.set(0, 1.02, -0.78);
  const topStripe = new THREE.Mesh(new THREE.BoxGeometry(0.53, 0.13, 0.53), mat(0xffffff, 0.6));
  topStripe.position.set(0, 1.02, -0.78);
  group.add(floor, shield, body, seat, stem, bars, headlamp, topBox, topStripe);
  const wheelGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.09, 12);
  for (const z of [0.52, -0.55]) {
    const wheel = new THREE.Mesh(wheelGeo, dark);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(0, 0.24, z);
    wheel.name = 'wolt-scooter-wheel';
    group.add(wheel);
  }
  group.traverse((child) => {
    if (child instanceof THREE.Mesh) child.castShadow = true;
  });
  return group;
}

/** Invisible self-action prompt that floats in front of Kfir (radio / phone). */
class SelfActionInteractable implements Interactable {
  readonly type = 'interact' as const;
  readonly radius = 2.4;
  private readonly pos = new THREE.Vector3(0, -10, 0);

  constructor(
    readonly id: string,
    private readonly promptKey: string,
    private readonly isEligible: () => boolean,
    private readonly onTrigger: () => void,
  ) {}

  setPosition(pos: THREE.Vector3): void {
    this.pos.copy(pos);
  }

  getWorldPosition(): THREE.Vector3 {
    return this.pos;
  }

  getPromptText(): string {
    return i18n.t(this.promptKey);
  }

  getPriority(): number {
    return 2.5;
  }

  canInteract(): boolean {
    return this.isEligible();
  }

  onInteract(): void {
    if (this.canInteract()) this.onTrigger();
  }
}

class CourierInteractable implements Interactable {
  readonly id = WOLT_COURIER_INTERACT_ID;
  readonly type = 'interact' as const;
  readonly radius = 3.0;
  readonly floor = 1 as const;

  constructor(
    private readonly system: WoltBridgeSystem,
    private readonly isEligible: () => boolean,
    private readonly onTrigger: () => void,
  ) {}

  getWorldPosition(): THREE.Vector3 {
    return this.system.getCourierPosition();
  }

  getPromptText(): string {
    return i18n.t('prompt.m7CourierBag');
  }

  getPriority(): number {
    return 2.2;
  }

  canInteract(): boolean {
    return this.isEligible();
  }

  onInteract(): void {
    if (this.canInteract()) this.onTrigger();
  }
}

/**
 * World side of the Wolt bridge: the courier NPC on his scooter, the bag
 * handover at the main entrance, and the floating [E] self-action prompts
 * for keying the radio / opening the Wolt app. Driven purely by the active
 * mission-07 objective, so saves, F3 testing and restarts all resync.
 */
export class WoltBridgeSystem {
  readonly group = new THREE.Group();
  private readonly missions: MissionManager;
  private readonly dialogue: DialogueManager;
  private readonly courierRig: NpcModelResult;
  private readonly scooter: THREE.Group;
  private readonly courierBag: THREE.Group;
  private readonly radioAction: SelfActionInteractable;
  private readonly orderAction: SelfActionInteractable;

  private state: CourierState = 'hidden';
  private path: THREE.Vector3[] = [];
  private pathIdx = 0;
  private rideTimer = 0;
  private bagTaken = false;
  private idleTime = 0;
  private readonly courierPos = COURIER_STOP_POS.clone();
  private courierYaw = Math.PI;

  constructor(options: {
    palette: MaterialPalette;
    interactions: InteractionManager;
    missions: MissionManager;
    dialogue: DialogueManager;
  }) {
    this.missions = options.missions;
    this.dialogue = options.dialogue;
    this.group.name = 'WoltBridgeGroup';

    this.courierRig = createNpcModel(options.palette, {
      skinColor: 0xd9a886,
      hairColor: 0x1b1410,
      shirtColor: 0x009de0,
      pantsColor: 0x1f2b3a,
      casual: true,
      badgeLabel: 'WOLT',
    });
    this.courierRig.root.name = 'NPC_wolt-courier';
    this.courierRig.highlightRing.visible = false;
    // Helmet so he reads as a courier at a glance.
    const helmet = new THREE.Mesh(
      new THREE.SphereGeometry(0.21, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.55),
      mat(0x009de0, 0.45),
    );
    helmet.name = 'wolt-courier-helmet';
    helmet.position.y = 0.3;
    helmet.castShadow = true;
    this.courierRig.headGroup.add(helmet);
    this.group.add(this.courierRig.root);

    this.scooter = buildScooter();
    this.group.add(this.scooter);

    // The bag he hands over (hidden once Kfir carries it himself).
    this.courierBag = buildWoltBag(0.92);
    this.courierBag.position.set(0, -0.5, 0.02);
    this.courierRig.rightArm.add(this.courierBag);

    this.radioAction = new SelfActionInteractable(
      WOLT_RADIO_INTERACT_ID,
      'prompt.m7RadioGiant',
      () => this.isObjective('m7-radio-giant') && !this.dialogue.isActive(),
      () => this.missions.notifyInteract(WOLT_RADIO_INTERACT_ID),
    );
    this.orderAction = new SelfActionInteractable(
      WOLT_ORDER_INTERACT_ID,
      'prompt.m7OrderWolt',
      () => this.isObjective('m7-order-wolt') && !this.dialogue.isActive(),
      () => this.missions.notifyInteract(WOLT_ORDER_INTERACT_ID),
    );
    const courierAction = new CourierInteractable(
      this,
      () =>
        this.isObjective('m7-meet-courier') &&
        this.state === 'waiting' &&
        !this.bagTaken &&
        !this.dialogue.isActive(),
      () => {
        this.bagTaken = true;
        this.courierBag.visible = false;
        this.missions.notifyInteract(WOLT_COURIER_INTERACT_ID);
      },
    );
    options.interactions.register(this.radioAction);
    options.interactions.register(this.orderAction);
    options.interactions.register(courierAction);

    this.syncVisuals();
  }

  private isObjective(objectiveId: string): boolean {
    return (
      this.missions.getActiveMission()?.id === 'mission-07' &&
      this.missions.getActiveObjective()?.id === objectiveId
    );
  }

  getCourierState(): CourierState {
    return this.state;
  }

  isBagTaken(): boolean {
    return this.bagTaken;
  }

  getCourierPosition(): THREE.Vector3 {
    return this.courierPos;
  }

  reset(): void {
    this.state = 'hidden';
    this.path = [];
    this.pathIdx = 0;
    this.rideTimer = 0;
    this.bagTaken = false;
    this.courierBag.visible = true;
    this.syncVisuals();
  }

  private startRideIn(): void {
    this.state = 'riding_in';
    this.path = COURIER_RIDE_IN_PATH.map((p) => p.clone());
    this.pathIdx = 1;
    this.rideTimer = 0;
    this.bagTaken = false;
    this.courierBag.visible = true;
    this.courierPos.copy(this.path[0]);
    this.syncVisuals();
  }

  private startDepart(): void {
    this.state = 'departing';
    this.path = [...COURIER_RIDE_IN_PATH].reverse().map((p) => p.clone());
    this.pathIdx = 1;
    this.rideTimer = 0;
    this.syncVisuals();
  }

  private arriveAtCurb(): void {
    this.state = 'waiting';
    this.courierPos.copy(COURIER_STOP_POS);
    // Face the entrance doors (north, -Z) so he meets Kfir coming out.
    this.courierYaw = Math.PI;
    this.syncVisuals();
  }

  /**
   * @param cameraYaw third-person camera yaw; the self-action prompts sit
   * in front of Kfir along the camera forward so [E] is always offered.
   */
  update(dt: number, playerPos: THREE.Vector3, cameraYaw: number): void {
    const objectiveId =
      this.missions.getActiveMission()?.id === 'mission-07'
        ? this.missions.getActiveObjective()?.id
        : undefined;

    // Objective-driven state sync (save restore / F3 / restart safe).
    if (objectiveId === 'm7-meet-courier') {
      if (this.state === 'hidden' || this.state === 'departing') this.startRideIn();
    } else if (objectiveId === 'm7-reach-kitchen' || objectiveId === 'm7-cook-steak') {
      if (this.state === 'waiting' || this.state === 'riding_in') {
        // Bag already handed over in the story; ride away.
        this.bagTaken = true;
        this.courierBag.visible = false;
        if (this.state === 'riding_in') this.arriveAtCurb();
        this.startDepart();
      }
    } else if (this.state === 'waiting' || this.state === 'riding_in') {
      this.reset();
    }

    // Self-action prompts float just in front of Kfir.
    const fwdX = -Math.sin(cameraYaw);
    const fwdZ = -Math.cos(cameraYaw);
    const promptPos = new THREE.Vector3(
      playerPos.x + fwdX * 1.3,
      playerPos.y,
      playerPos.z + fwdZ * 1.3,
    );
    this.radioAction.setPosition(promptPos);
    this.orderAction.setPosition(promptPos);

    if (this.state === 'riding_in' || this.state === 'departing') {
      this.rideTimer += dt;
      const target = this.path[this.pathIdx];
      if (target) {
        const dx = target.x - this.courierPos.x;
        const dz = target.z - this.courierPos.z;
        const dist = Math.hypot(dx, dz);
        const step = COURIER_RIDE_SPEED * dt;
        if (dist <= Math.max(step, 0.05)) {
          this.courierPos.copy(target);
          this.pathIdx += 1;
        } else {
          this.courierPos.x += (dx / dist) * step;
          this.courierPos.z += (dz / dist) * step;
          this.courierYaw = Math.atan2(dx, dz);
        }
      }
      const pathDone = this.pathIdx >= this.path.length;
      if (this.state === 'riding_in' && (pathDone || this.rideTimer >= COURIER_ARRIVAL_TIMEOUT_SEC)) {
        // Arrival fallback: never leave the player waiting on a stuck courier.
        this.arriveAtCurb();
      } else if (this.state === 'departing' && (pathDone || this.rideTimer >= COURIER_ARRIVAL_TIMEOUT_SEC)) {
        this.state = 'hidden';
        this.syncVisuals();
        return;
      }
      this.syncVisuals();
      return;
    }

    if (this.state === 'waiting') {
      this.idleTime += dt;
      // Face Kfir when he is close so the handover reads naturally.
      const dx = playerPos.x - this.courierPos.x;
      const dz = playerPos.z - this.courierPos.z;
      if (!this.dialogue.isActive() && Math.hypot(dx, dz) < 6) {
        this.courierYaw = Math.atan2(dx, dz);
      }
      this.syncVisuals();
      // Keep the dialogue camera speaker target glued to the courier.
      this.dialogue.registerSpeaker('WOLT COURIER', this.courierPos, this.courierYaw, 1.56);
      const localized = i18n.t('speaker.WOLT COURIER');
      if (localized !== 'WOLT COURIER') {
        this.dialogue.registerSpeaker(localized, this.courierPos, this.courierYaw, 1.56);
      }
    }
  }

  private syncVisuals(): void {
    const visible = this.state !== 'hidden';
    this.courierRig.root.visible = visible;
    this.scooter.visible = visible;
    if (!visible) return;

    const riding = this.state === 'riding_in' || this.state === 'departing';
    if (riding) {
      this.scooter.position.copy(this.courierPos);
      this.scooter.rotation.y = this.courierYaw;
      // Seated on the scooter, hands on the bars.
      const seatOffset = new THREE.Vector3(
        Math.sin(this.courierYaw) * -0.18,
        0.42,
        Math.cos(this.courierYaw) * -0.18,
      );
      this.courierRig.root.position.copy(this.courierPos).add(seatOffset);
      this.courierRig.root.rotation.y = this.courierYaw;
      this.courierRig.hips.position.y = 0.62;
      this.courierRig.leftLeg.rotation.x = -1.15;
      this.courierRig.rightLeg.rotation.x = -1.15;
      this.courierRig.leftKnee.rotation.x = 1.1;
      this.courierRig.rightKnee.rotation.x = 1.1;
      this.courierRig.leftArm.rotation.set(-0.95, 0, 0.28);
      this.courierRig.rightArm.rotation.set(-0.95, 0, -0.28);
      this.courierBag.visible = false;
    } else {
      // Standing beside the parked scooter, bag in his right hand.
      this.scooter.position.set(
        this.courierPos.x + 0.85,
        0,
        this.courierPos.z + 0.4,
      );
      this.scooter.rotation.y = Math.PI * 0.85;
      this.courierRig.root.position.copy(this.courierPos);
      this.courierRig.root.rotation.y = this.courierYaw;
      const breath = Math.sin(this.idleTime * 2.2) * 0.012;
      this.courierRig.hips.position.y = 0.78 + breath;
      this.courierRig.leftLeg.rotation.x = 0;
      this.courierRig.rightLeg.rotation.x = 0;
      this.courierRig.leftKnee.rotation.x = 0;
      this.courierRig.rightKnee.rotation.x = 0;
      this.courierRig.leftArm.rotation.set(0.04, 0, 0.11);
      this.courierRig.rightArm.rotation.set(-0.52, 0, -0.14);
      this.courierBag.visible = !this.bagTaken;
    }
  }
}
