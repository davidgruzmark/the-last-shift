/// <reference types="vite/client" />
import * as THREE from 'three';
import { createPalette, type MaterialPalette } from '../assets/materials/Palette';
import { COLLECTIBLE_DEFS, EMPLOYEE_NPCS, FRIEND_NPCS } from '../config/worldInteractions';
import { CONTROL_ROOM_BOUNDS, WORLD_ZONES, type WorldZoneId } from '../config/constants';
import { CollectibleManager } from '../collectibles/CollectibleManager';
import type { AssetManager } from '../core/AssetManager';
import type { EventBus, GameEvents } from '../core/EventBus';
import { ComputerInteraction } from '../interaction/ComputerInteraction';
import { DoorInteraction, type DoorKeySecurityConfig } from '../interaction/DoorInteraction';
import type { InteractionManager } from '../interaction/InteractionManager';
import { SECURITY_ROSTER_DEFS } from '../npcs/ControlRoomStaffingSystem';
import type { DialogueManager } from '../npcs/DialogueManager';
import { NPCInteraction } from '../npcs/NPCInteraction';
import { i18n } from '../i18n/LocalizationManager';
import { sfx } from '../audio/SoundEffects';
import type { CollisionManager, FloorId } from './CollisionManager';
import { FLOOR3_Y } from './EmergencyStairwellBuilder';
import { buildControlRoom } from './ControlRoomBuilder';
import { DayNightSystem, type TimeOfDay } from './DayNightSystem';
import { buildDistantHorizon, type DistantHorizonHandle } from './DistantHorizonBuilder';
import { buildStoreWorld } from './EnvironmentBuilder';
import { buildResidentialDistrict } from './ResidentialDistrictBuilder';
import { buildShowroomFloor2 } from './ShowroomFloor2Builder';
import { resolveFloorRegion, WORLD_ANCHORS } from './WorldAnchors';

export interface InteractiveWorldHandles {
  collectibles: CollectibleManager;
  computer: ComputerInteraction;
  doors: DoorInteraction[];
  npcs: NPCInteraction[];
  staffDoor: DoorInteraction;
  staffGuards: NPCInteraction[];
}

/**
 * Coordinates all connected Phase 2/3/2B world zones, unified sky/shadow lighting,
 * dark interior Control Room atmosphere transitions, interactive objects, and live zone detection.
 */
export class WorldManager {
  readonly root = new THREE.Group();
  readonly palette: MaterialPalette;
  readonly sunLight: THREE.DirectionalLight;
  readonly dayNight: DayNightSystem;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly collision: CollisionManager;
  private giantSmoke: THREE.Group | null = null;
  private giantSmokeTime = 0;
  private readonly sunOffset = new THREE.Vector3(14, 24, 16);
  private readonly storeWorld: THREE.Group;
  private readonly distantHorizon: DistantHorizonHandle;

  constructor(
    assets: AssetManager,
    collision: CollisionManager,
    wallFeedTextures: readonly THREE.Texture[] = [],
  ) {
    this.root.name = 'WorldRoot';
    this.collision = collision;
    this.palette = createPalette(assets);

    const controlRoom = buildControlRoom(assets, collision, this.palette, wallFeedTextures);
    this.root.add(controlRoom.group);

    const storeWorld = buildStoreWorld(this.palette, collision);
    this.storeWorld = storeWorld;
    this.root.add(storeWorld);

    const floor2Showroom = buildShowroomFloor2(this.palette, collision);
    this.root.add(floor2Showroom);

    const residentialDistrict = buildResidentialDistrict(this.palette, collision);
    this.root.add(residentialDistrict);

    this.hemiLight = new THREE.HemisphereLight(0xdceeff, 0x7d746b, 0.92);
    this.hemiLight.position.set(15, 25, 0);
    this.root.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xfff6e8, 1.25);
    this.sunLight.position.copy(this.sunOffset);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 65;
    this.sunLight.shadow.camera.left = -22;
    this.sunLight.shadow.camera.right = 22;
    this.sunLight.shadow.camera.top = 22;
    this.sunLight.shadow.camera.bottom = -22;
    this.sunLight.shadow.bias = -0.0008;
    this.sunLight.shadow.normalBias = 0.035;

    this.root.add(this.sunLight);
    this.root.add(this.sunLight.target);

    this.dayNight = new DayNightSystem();
    this.root.add(this.dayNight.skyGroup);
    this.dayNight.registerOutdoorLampRoot(this.root);

    this.distantHorizon = buildDistantHorizon();
    this.root.add(this.distantHorizon.group);
  }

  /** Populates Phase 3 doors, NPCs, collectibles, and Control Room security computer. */
  populateInteractions(
    interactions: InteractionManager,
    dialogue: DialogueManager,
    eventBus: EventBus<GameEvents>,
    controlRoomSecurity: DoorKeySecurityConfig = { lockedByDefault: true },
  ): InteractiveWorldHandles {
    const eastWallX = CONTROL_ROOM_BOUNDS.width / 2 + CONTROL_ROOM_BOUNDS.wallThickness / 2;

    // 1. Functional Doors (Secured Key-Locked Control Room Door + Automatic Main Entrance Sliding Doors)
    const controlRoomDoor = DoorInteraction.createDoubleHinged(
      {
        id: 'control-room-exit',
        centerPos: new THREE.Vector3(eastWallX, 0, 3.6),
        totalWidth: 2.56,
        height: 2.68,
        thickness: 0.12,
        axis: 'z',
        outwardSign: 1,
        securedByKey: controlRoomSecurity,
      },
      this.palette,
      this.collision,
    );

    const entranceAutoDoors = DoorInteraction.createAutoSliding(
      {
        id: 'main-entrance-sliding',
        centerPos: new THREE.Vector3(21, 0, WORLD_ZONES.checkout.maxZ - 0.18),
        totalWidth: 6.0,
        height: 3.55,
        thickness: 0.14,
        triggerRadius: 8.0,
      },
      this.palette,
      this.collision,
    );

    const southDoorZ = CONTROL_ROOM_BOUNDS.depth / 2 + CONTROL_ROOM_BOUNDS.wallThickness / 2;
    const staffDoor = DoorInteraction.createManualHinged(
      {
        id: 'staff-break-door',
        hingePos: new THREE.Vector3(-3.95, 0, southDoorZ),
        width: 1.85,
        height: 2.65,
        thickness: 0.12,
        axis: 'x',
        openAngle: -Math.PI * 0.48,
      },
      this.palette,
      this.collision,
    );

    // 3. Collectibles (initialized before Floor 3 keycard door so canUnlock reads live keycard state)
    const collectibles = new CollectibleManager(eventBus);
    for (const def of COLLECTIBLE_DEFS) {
      const item = collectibles.addCollectible(def);
      interactions.register(item);
    }
    this.root.add(collectibles.group);

    // Phase 2D: Floor 3 Emergency Service Corridor Access Door (gated by existing keycard-spare)
    const f3ServiceDoorX = 45.15;
    const f3ServiceDoor = DoorInteraction.createManualHinged(
      {
        id: 'f3-service-door',
        hingePos: new THREE.Vector3(f3ServiceDoorX, FLOOR3_Y, 21.96),
        width: 1.86,
        height: 2.65,
        thickness: 0.12,
        axis: 'z',
        openAngle: -Math.PI * 0.48,
        floor: 3,
        securedByKey: {
          lockedByDefault: true,
          unlockDurationSec: 0.5,
          keycardReader: true,
          canUnlock: () => collectibles.hasCollected('keycard-spare'),
          canExitWithoutKeycard: (playerPos) => playerPos.x < f3ServiceDoorX,
          lockedNoKeyPromptKey: 'prompt.doorLockedKeycard',
          onUnlockStart: () => {
            sfx.playCardReader();
          },
          onOpen: () => {
            sfx.playEmergencyDoor();
          },
          onDenied: () => {
            dialogue.start(i18n.t('speaker.KFIR'), [
              {
                speaker: i18n.t('speaker.KFIR'),
                speakerKey: 'speaker.KFIR',
                text: i18n.t('door.f3.needKeycard'),
                textKey: 'door.f3.needKeycard',
              },
            ]);
          },
        },
      },
      this.palette,
      this.collision,
    );

    const doors = [controlRoomDoor, staffDoor, entranceAutoDoors, f3ServiceDoor];
    for (const door of doors) {
      this.root.add(door.meshGroup);
      interactions.register(door);
    }

    // 2. IKEA Employee NPCs + Rotating Control Room Security Roster
    const qaYossiOverlap =
      import.meta.env.DEV &&
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).get('qa') === 'yossi-overlap';

    const storyNpcs = [...EMPLOYEE_NPCS, ...FRIEND_NPCS].map((def) => {
      const effectiveDef =
        qaYossiOverlap && def.id === 'employee-yossi'
          ? {
              ...def,
              position: new THREE.Vector3(18.5, 0, -21.0),
              patrolPoints: undefined,
            }
          : def;
      const npc = new NPCInteraction(effectiveDef, this.palette, this.collision, dialogue);
      this.root.add(npc.meshGroup);
      interactions.register(npc);
      if (effectiveDef.id === 'npc-giant') {
        this.attachGiantSmoke(npc.meshGroup);
      }
      return npc;
    });

    const staffGuards = SECURITY_ROSTER_DEFS.map((def) => {
      const guard = new NPCInteraction(def, this.palette, this.collision, dialogue);
      this.root.add(guard.meshGroup);
      interactions.register(guard);
      return guard;
    });

    const npcs = [...storyNpcs, ...staffGuards];

    // 4. Control Room Security Computer (anchored at Station A desk)
    const computer = new ComputerInteraction(WORLD_ANCHORS.controlRoom.computer.position.clone(), eventBus);
    interactions.register(computer);

    return { collectibles, computer, doors, npcs, staffDoor, staffGuards };
  }

  /** Advances animated world mechanisms (escalator steps). */
  update(dt: number): void {
    const updater = this.storeWorld.userData.updateEscalators as ((stepDt: number) => void) | undefined;
    updater?.(dt);
    this.updateGiantSmoke(dt);
  }

  private attachGiantSmoke(host: THREE.Group): void {
    const hand = host.getObjectByName('NpcRightArm') ?? host;
    const smoke = new THREE.Group();
    smoke.name = 'giant-smoke';
    const cig = new THREE.Mesh(
      new THREE.CylinderGeometry(0.012, 0.012, 0.09, 6),
      new THREE.MeshStandardMaterial({ color: 0xf2efe6, roughness: 0.7 }),
    );
    cig.rotation.z = Math.PI / 2;
    cig.position.set(0.02, -0.46, 0.08);
    const ember = new THREE.Mesh(
      new THREE.BoxGeometry(0.018, 0.018, 0.018),
      new THREE.MeshStandardMaterial({ color: 0xff6a2a, emissive: 0xff4a12, emissiveIntensity: 0.8 }),
    );
    ember.position.set(0.07, -0.46, 0.08);
    smoke.add(cig, ember);
    for (let i = 0; i < 4; i++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.035, 6, 6),
        new THREE.MeshStandardMaterial({
          color: 0xc5c8cc,
          transparent: true,
          opacity: 0.38,
          roughness: 1,
        }),
      );
      puff.name = `giant-smoke-puff-${i}`;
      puff.position.set(0.08, -0.4 + i * 0.06, 0.08);
      smoke.add(puff);
    }
    hand.add(smoke);
    this.giantSmoke = smoke;
  }

  private updateGiantSmoke(dt: number): void {
    if (!this.giantSmoke) return;
    this.giantSmokeTime += dt;
    for (let i = 0; i < 4; i++) {
      const puff = this.giantSmoke.getObjectByName(`giant-smoke-puff-${i}`);
      if (!puff) continue;
      const cycle = (this.giantSmokeTime * 0.55 + i * 0.22) % 1;
      puff.position.y = -0.4 + cycle * 0.42;
      puff.position.x = 0.08 + Math.sin(this.giantSmokeTime * 1.7 + i) * 0.03;
      puff.scale.setScalar(0.7 + cycle * 1.1);
      const mat = (puff as THREE.Mesh).material as THREE.MeshStandardMaterial;
      mat.opacity = 0.42 * (1 - cycle);
    }
  }

  setTimeOfDay(mode: TimeOfDay, immediate = false, isManual = false): void {
    this.dayNight.setMode(mode, immediate, isManual);
  }

  /** Tie gameplay lighting to the shift clock (06:00-17:00, dusk from 16:30). */
  setShiftClockMinutes(clockMinutes: number, immediate = false): void {
    this.dayNight.setClockMinutes(clockMinutes, immediate);
  }

  getTimeOfDay(): TimeOfDay {
    return this.dayNight.getMode();
  }

  /** Smoothly shifts sky, outdoor lamps, Control Room dark ops, and indoor lighting. */
  updateAtmosphere(dt: number, zone: WorldZoneId, scene?: THREE.Scene): void {
    this.dayNight.update(
      dt,
      zone,
      { hemi: this.hemiLight, sun: this.sunLight },
      scene,
      this.storeWorld,
    );
    this.distantHorizon.updateTimeOfDay(this.dayNight.getNightFactor());
  }

  /** Keeps directional shadows crisp around Kfir across the entire connected map. */
  updateShadowTarget(playerPos: THREE.Vector3): void {
    const snappedX = Math.round(playerPos.x * 2) * 0.5;
    const snappedZ = Math.round(playerPos.z * 2) * 0.5;
    this.sunLight.target.position.set(snappedX, playerPos.y, snappedZ);
    this.sunLight.position.set(
      snappedX + this.sunOffset.x,
      playerPos.y + this.sunOffset.y,
      snappedZ + this.sunOffset.z,
    );
  }

  getZoneAt(pos: THREE.Vector3, committedFloor?: FloorId): WorldZoneId {
    if (pos.x >= 45.0 && pos.x <= 52.5 && pos.z >= 12.0 && pos.z <= 24.6) {
      return 'Emergency Stairwell';
    }
    const region = resolveFloorRegion(pos, undefined, committedFloor);
    if (region) return region.zone;
    if (pos.y >= 11.0) return 'Service Corridor';
    if (pos.y >= 5.3) return 'Showroom';
    return 'Market Hall';
  }
}
