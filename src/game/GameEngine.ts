import * as THREE from 'three';
import { createKfirModel, type KfirRig } from '../assets/characters/KfirModel';
import { SurveillanceCameraSystem } from '../camera/SurveillanceCameraSystem';
import { ThirdPersonCamera } from '../camera/ThirdPersonCamera';
import { BeerCollection } from '../collectibles/BeerCollection';
import type { CollectibleManager } from '../collectibles/CollectibleManager';
import { PerfumeCollection } from '../collectibles/PerfumeCollection';
import { WatchCollection } from '../collectibles/WatchCollection';
import { WorldCollectionProps } from '../collectibles/WorldCollectionProps';
import {
  CONTROL_ROOM_BOUNDS,
  MAX_FRAME_DELTA,
  PHYSICS_STEP,
} from '../config/constants';
import { GRAPHICS_PRESETS, type GraphicsQuality } from '../config/graphicsPresets';
import { AssetManager } from '../core/AssetManager';
import { sfx } from '../audio/SoundEffects';
import { bindContextAwareNpcDialogues } from '../config/worldInteractions';
import { EventBus, type GameEvents } from '../core/EventBus';
import { InputManager, type InputState } from '../core/InputManager';
import { SaveManager } from '../core/SaveManager';
import { i18n } from '../i18n/LocalizationManager';
import type { ComputerInteraction } from '../interaction/ComputerInteraction';
import type { DoorInteraction } from '../interaction/DoorInteraction';
import { InteractionManager } from '../interaction/InteractionManager';
import { DialogueManager } from '../npcs/DialogueManager';
import type { NPCInteraction } from '../npcs/NPCInteraction';
import { BreachIntruderSystem } from '../missions/BreachIntruderSystem';
import {
  CAMPAIGN_MISSIONS,
  getMissionById,
  MISSION_TEST_CATALOG,
  resolveNextSkipMissionId,
} from '../missions/MissionDefinitions';
import { MissionManager } from '../missions/MissionManager';
import { MissionPropsController } from '../missions/MissionPropsController';
import { ObjectiveMarker } from '../missions/ObjectiveMarker';
import { ParkingLotIntroSystem } from '../missions/ParkingLotIntroSystem';
import { ControlRoomStaffingSystem } from '../npcs/ControlRoomStaffingSystem';
import { CustomerAISystem } from '../npcs/CustomerAI';
import { FootballMiniGame, FOOTBALL_PITCH_BOUNDS } from '../minigames/FootballMiniGame';
import { SteakMiniGame } from '../minigames/SteakMiniGame';
import { PlayerAnimation } from '../player/PlayerAnimation';
import { PlayerController } from '../player/PlayerController';
import { CollectionUI } from '../ui/CollectionUI';
import { FootballUI } from '../ui/FootballUI';
import { SteakUI } from '../ui/SteakUI';
import { InteractionUI } from '../ui/InteractionUI';
import { MissionUI } from '../ui/MissionUI';
import { OnboardingUI } from '../ui/OnboardingUI';
import { PhoneManager, type PhoneSnapshot } from '../ui/PhoneManager';
import { PrototypeHUD } from '../ui/PrototypeHUD';
import { SettingsUI } from '../ui/SettingsUI';
import { DynamicPropSystem } from '../vehicles/DynamicPropSystem';
import { VehicleManager } from '../vehicles/VehicleManager';
import { HitscanSystem } from '../weapons/HitscanSystem';
import { WeaponController } from '../weapons/WeaponController';
import { WeaponHUD } from '../weapons/WeaponHUD';
import { WeaponModel } from '../weapons/WeaponModel';
import { CollisionManager } from '../world/CollisionManager';
import { EmergencyStairFloor2Trigger } from '../world/EmergencyStairFloor2Trigger';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import { WorldManager } from '../world/WorldManager';
import { WorldProgressionManager } from '../world/WorldProgressionManager';
import { createInitialGameState, type GameState } from './GameState';
import { TimeScaleController } from './TimeScaleController';

const IDLE_INPUT: InputState = {
  moveX: 0,
  moveZ: 0,
  sprint: false,
  jumpPressed: false,
  lookDeltaX: 0,
  lookDeltaY: 0,
};

/**
 * Coordinates the Three.js renderer, scene, fixed-timestep gameplay loop,
 * camera, player, world, Phase 3 interactions, and HUD.
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly eventBus = new EventBus<GameEvents>();
  private readonly state: GameState = createInitialGameState();
  private readonly assets = new AssetManager();
  private readonly collision = new CollisionManager();

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly input: InputManager;
  private readonly thirdPersonCamera: ThirdPersonCamera;
  private readonly playerController: PlayerController;
  private readonly playerAnimation: PlayerAnimation;
  private readonly kfirRig: KfirRig;
  private readonly hud: PrototypeHUD;
  private readonly interactionUI: InteractionUI;
  private readonly missionUI: MissionUI;
  private readonly onboardingUI: OnboardingUI;
  private readonly collectionUI: CollectionUI;
  private readonly settingsUI: SettingsUI;
  private readonly footballUI: FootballUI;
  private readonly footballMiniGame: FootballMiniGame;
  private readonly steakUI: SteakUI;
  private readonly steakMiniGame: SteakMiniGame;
  private readonly perfumeCollection: PerfumeCollection;
  private readonly watchCollection: WatchCollection;
  private readonly beerCollection: BeerCollection;
  private readonly collectionProps: WorldCollectionProps;
  private readonly timeScale: TimeScaleController;
  private readonly worldProgression = new WorldProgressionManager();
  private readonly stairFloor2Trigger = new EmergencyStairFloor2Trigger();
  private readonly worldManager: WorldManager;
  private readonly interactions: InteractionManager;
  private readonly dialogue: DialogueManager;
  private readonly collectibles: CollectibleManager;
  private readonly computer: ComputerInteraction;
  private readonly controlRoomDoor: DoorInteraction;
  private readonly phone: PhoneManager;
  private readonly saveManager = new SaveManager();
  private readonly missionManager: MissionManager;
  private readonly missionProps: MissionPropsController;
  private readonly breachSystem: BreachIntruderSystem;
  private readonly parkingIntroSystem: ParkingLotIntroSystem;
  private readonly objectiveMarker = new ObjectiveMarker();
  private readonly surveillance = new SurveillanceCameraSystem();
  private readonly staffingSystem: ControlRoomStaffingSystem;
  private readonly customerAI: CustomerAISystem;
  private readonly npcs: readonly NPCInteraction[];
  private readonly vehicleManager: VehicleManager;
  private readonly dynamicProps: DynamicPropSystem;
  private readonly weaponController: WeaponController;
  private readonly weaponModel: WeaponModel;
  private readonly hitscan: HitscanSystem;
  private readonly weaponHUD: WeaponHUD;
  private readonly sunLight: THREE.DirectionalLight;

  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private fpsSamples = 0;
  private fpsTimer = 0;
  private disposed = false;
  private isQaSession = false;
  private controlRoomUnlockedOutsideTimer = 0;
  private lastDialogueKeyAdvanceMs = 0;
  private lastCompletionModalOpenMs = 0;
  private pendingFreshStartBriefing = false;
  private wasGrounded = true;
  private tutorialMoved = false;
  private tutorialLooked = false;
  private shownCctvTip = false;
  private shownSlowMoTip = false;
  private slowMoTipRemainingSec = 0;
  private lastSteakFlips = 0;
  private lastSteakButter = false;
  private lastSteakGarlic = false;
  private lastSteakRosemary = false;
  private lastSteakPhase: string = 'idle';
  private lastPhoneUnread = 0;
  private preTestWorldSnapshot: {
    playerPosition: THREE.Vector3;
    playerFacingYaw: number;
    collectedIds: Set<string>;
    m0StoppedSuspects: string[];
    m8NeutralizedIntruders: string[];
    phoneSnapshot: PhoneSnapshot;
    footballFirstWinGranted: boolean;
    stairF2Triggered: boolean;
    controlRoomDoorLocked: boolean;
  } | null = null;

  constructor(container: HTMLElement, hudRoot: HTMLElement) {
    this.container = container;
    i18n.setEventBus(this.eventBus);

    const preset = GRAPHICS_PRESETS[this.state.graphicsQuality];
    this.renderer = new THREE.WebGLRenderer({
      antialias: preset.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    container.appendChild(this.renderer.domElement);

    this.scene.background = new THREE.Color(0x9bc7f0);
    this.scene.fog = new THREE.Fog(0x9bc7f0, 78, 245);

    this.input = new InputManager(this.renderer.domElement, this.eventBus);
    this.interactions = new InteractionManager(this.eventBus, this.collision);
    this.dialogue = new DialogueManager(this.eventBus);
    this.phone = new PhoneManager(this.eventBus, true);

    // Build connected IKEA World + live GPU CCTV wall + Phase 3/2B interactables
    this.worldManager = new WorldManager(
      this.assets,
      this.collision,
      this.surveillance.getWallFeedTextures(),
    );
    this.scene.add(this.worldManager.root);
    this.sunLight = this.worldManager.sunLight;

    const handles = this.worldManager.populateInteractions(
      this.interactions,
      this.dialogue,
      this.eventBus,
      {
        lockedByDefault: true,
        unlockDurationSec: 0.85,
        onUnlockStart: () => {
          this.playerAnimation.playKeyTurnAnimation(0.85);
          sfx.playKeyInsert();
        },
        onUnlockComplete: () => {
          sfx.playKeyTurn();
        },
        onOpen: () => {
          sfx.playDoorOpen();
        },
        onClose: () => {
          sfx.playDoorClose();
        },
        onLock: () => {
          sfx.playDoorLock();
          this.missionManager?.markControlRoomDoorLocked();
          this.controlRoomUnlockedOutsideTimer = 0;
        },
      },
    );
    this.collectibles = handles.collectibles;
    this.computer = handles.computer;
    this.controlRoomDoor = handles.doors[0];
    this.npcs = handles.npcs;
    this.staffingSystem = new ControlRoomStaffingSystem({
      guards: handles.staffGuards,
      staffDoor: handles.staffDoor,
      collision: this.collision,
      dialogue: this.dialogue,
    });
    this.customerAI = new CustomerAISystem(this.worldManager.palette, this.collision);
    this.scene.add(this.customerAI.group);
    this.perfumeCollection = new PerfumeCollection(this.collectibles, this.eventBus);
    const initialPerfumes = this.perfumeCollection.getProgress();
    this.state.perfumesCollected = initialPerfumes.collected;
    this.state.perfumesTotal = initialPerfumes.total;

    this.watchCollection = new WatchCollection(this.collectibles, this.eventBus);
    const initialWatches = this.watchCollection.getProgress();
    this.state.watchesCollected = initialWatches.collected;
    this.state.watchesTotal = initialWatches.total;

    this.beerCollection = new BeerCollection(this.collectibles, this.eventBus);
    const initialBeers = this.beerCollection.getProgress();
    this.state.beersCollected = initialBeers.collected;
    this.state.beersTotal = initialBeers.total;

    this.timeScale = new TimeScaleController(this.eventBus);
    this.collectionProps = new WorldCollectionProps(
      this.worldManager.palette,
      this.interactions,
      this.collectibles,
      this.perfumeCollection,
      this.watchCollection,
      this.eventBus,
      {
        dialogue: this.dialogue,
        beers: this.beerCollection,
        collision: this.collision,
        onJimmyChooCollected: () => this.phone.deliverFriendsMilestone('jimmy-choo-found'),
      },
    );
    this.scene.add(this.collectionProps.group);

    this.dynamicProps = new DynamicPropSystem(this.collision);
    this.dynamicProps.populateParkingLotProps(this.worldManager.palette);
    this.scene.add(this.dynamicProps.group);

    // Initialize Phase 4 Mission System, 3D Markers & Scripted Mission Props
    this.missionManager = new MissionManager(
      CAMPAIGN_MISSIONS,
      this.eventBus,
      this.dialogue,
      this.phone,
      this.collectibles,
    );
    this.missionManager.registerNpcs(handles.npcs);
    bindContextAwareNpcDialogues(handles.npcs, this.missionManager);
    this.missionProps = new MissionPropsController(
      this.worldManager.palette,
      this.interactions,
      this.missionManager,
      this.collision,
      this.worldProgression,
    );
    this.breachSystem = new BreachIntruderSystem(
      this.missionManager,
      this.worldManager.palette,
      this.interactions,
      this.collision,
      () => this.persistCampaignState(),
    );
    this.parkingIntroSystem = new ParkingLotIntroSystem({
      missions: this.missionManager,
      dialogue: this.dialogue,
      palette: this.worldManager.palette,
      interactions: this.interactions,
      collision: this.collision,
      dynamicProps: this.dynamicProps,
      onNotice: (msg) => this.hud.showVehicleNotice(msg),
      onSuspectStateChange: () => this.persistCampaignState(),
    });
    this.missionManager.setDynamicMarkerResolver(
      (obj) =>
        this.parkingIntroSystem.getActiveTargetPosition(
          obj.dynamicTargetKey ?? '',
          this.playerController?.position,
        ) ??
        this.breachSystem.getActiveTargetPosition(obj.dynamicTargetKey ?? '') ??
        this.missionProps.getDynamicMarkerPosition(obj),
    );
    this.missionManager.setDynamicTravelGetter((key) =>
      this.missionProps.getDynamicTravelDistance(key),
    );
    this.missionManager.setDynamicStatusTextGetter(
      (key) =>
        this.parkingIntroSystem.getStatusText(key) ??
        this.breachSystem.getStatusText(key) ??
        this.missionProps.getDynamicStatusText(key),
    );
    this.missionManager.setOnStatePersist(() => this.persistCampaignState());
    this.scene.add(this.missionProps.group);
    this.scene.add(this.breachSystem.group);
    this.scene.add(this.parkingIntroSystem.group);
    this.scene.add(this.objectiveMarker.group);

    this.footballMiniGame = new FootballMiniGame(
      this.worldManager.palette,
      this.interactions,
      this.missionManager,
      this.eventBus,
      this.collision,
      { collectibles: this.collectibles, phone: this.phone },
    );
    this.footballMiniGame.setOnKickoff(() => {
      if (!this.vehicleManager.isInVehicle()) {
        this.playerController.position.set(
          FOOTBALL_PITCH_BOUNDS.centerX,
          0,
          FOOTBALL_PITCH_BOUNDS.kfirGoalZ - 1.8,
        );
        this.playerController.velocity.set(0, 0, 0);
        this.playerController.facingYaw = Math.PI;
      }
    });
    this.scene.add(this.footballMiniGame.group);

    this.state.totalCollectibles = this.collectibles.getTotalCount();
    this.state.unreadMessages = this.phone.getUnreadCount();

    // Build Kfir character + gameplay controller + animation
    this.kfirRig = createKfirModel(this.worldManager.palette);
    this.scene.add(this.kfirRig.root);

    this.weaponController = new WeaponController(this.eventBus);
    this.weaponModel = new WeaponModel(this.kfirRig);
    this.hitscan = new HitscanSystem(this.collision);
    this.scene.add(this.hitscan.fxGroup);

    const spawn = new THREE.Vector3(
      CONTROL_ROOM_BOUNDS.spawnX,
      CONTROL_ROOM_BOUNDS.spawnY,
      CONTROL_ROOM_BOUNDS.spawnZ,
    );
    this.playerController = new PlayerController(spawn, this.collision, this.eventBus);
    this.playerAnimation = new PlayerAnimation(this.kfirRig);

    // Phase 5: Drivable vehicle system (spawn Kfir's personal car in IKEA Parking Lot)
    this.vehicleManager = new VehicleManager(
      this.worldManager.palette,
      this.collision,
      this.interactions,
      this.eventBus,
      this.kfirRig,
      this.playerController,
    );
    const mazdaBlueMat = new THREE.MeshStandardMaterial({
      color: 0x0f2b5b,
      roughness: 0.28,
      metalness: 0.58,
      flatShading: true,
    });
    const kfirCar = this.vehicleManager.spawnVehicle({
      id: 'car-kfir',
      name: 'Mazda 3',
      position: WORLD_ANCHORS.parking.kfirCar.position.clone(),
      yaw: WORLD_ANCHORS.parking.kfirCar.facingYaw ?? 0,
      bodyMat: mazdaBlueMat,
    });
    this.scene.add(kfirCar.rig.root);

    this.thirdPersonCamera = new ThirdPersonCamera(
      container.clientWidth / Math.max(1, container.clientHeight),
      this.collision,
    );

    this.hud = new PrototypeHUD(hudRoot, this.eventBus);
    this.interactionUI = new InteractionUI(
      hudRoot,
      this.eventBus,
      this.dialogue,
      this.computer,
      this.phone,
      this.missionManager,
    );
    this.missionUI = new MissionUI(hudRoot, this.eventBus, this.missionManager);
    this.onboardingUI = new OnboardingUI(hudRoot, () => this.handleClockIn());
    this.collectionUI = new CollectionUI(
      hudRoot,
      this.perfumeCollection,
      this.watchCollection,
      this.eventBus,
      () => this.syncOverlayState(),
      this.beerCollection,
    );
    this.settingsUI = new SettingsUI(
      hudRoot,
      this.eventBus,
      this.state.graphicsQuality,
      () => this.syncOverlayState(),
    );
    this.worldManager.setTimeOfDay(this.settingsUI.getTimeOfDay(), true);
    this.weaponController.setAimMode(this.settingsUI.getAimMode());
    this.state.aimMode = this.settingsUI.getAimMode();
    this.steakMiniGame = new SteakMiniGame(
      this.interactions,
      this.missionManager,
      this.eventBus,
      this.collision,
      this.collectibles,
    );
    this.scene.add(this.steakMiniGame.group);
    this.steakUI = new SteakUI(hudRoot, this.eventBus, this.steakMiniGame);
    this.footballUI = new FootballUI(hudRoot, this.eventBus, this.footballMiniGame);
    this.weaponHUD = new WeaponHUD(hudRoot, this.eventBus);
    this.applyGraphicsQuality(this.state.graphicsQuality);

    this.bindEvents();
    window.addEventListener('resize', this.handleResize);

    // Initial sync so first frame renders properly
    this.syncVisuals(0);
  }

  private resolveShiftClockText(missionId: string | null): string {
    if (this.missionManager.getStatus() === 'campaign_complete') return '14:30';
    switch (missionId) {
      case 'mission-00':
        return '08:05';
      case 'mission-03':
        return '09:20';
      case 'mission-08':
        return '10:45';
      case 'mission-05':
        return '12:15';
      case 'mission-07':
        return '13:10';
      default:
        return '08:05';
    }
  }

  private handleClockIn(): void {
    sfx.playShiftClockIn();
    if (this.pendingFreshStartBriefing) {
      this.pendingFreshStartBriefing = false;
      this.missionManager.startCampaign(0);
      this.phone.deliverFriendsMilestone('shift-start');
    }
    this.syncOverlayState();
    this.updateContextualTutorialHint();
    this.syncVisuals(0);
  }

  start(): void {
    this.lastTime = performance.now();
    this.rafId = requestAnimationFrame(this.loop);
    const params =
      import.meta.env.DEV && typeof window !== 'undefined'
        ? new URLSearchParams(window.location.search)
        : null;
    const qaMode = params?.get('qa');
    const qaM6 = qaMode === 'm6';
    const qaStair = qaMode === 'stair';
    const qaMor = qaMode === 'mor';
    const qaDavid = qaMode === 'david';
    const qaLior = qaMode === 'lior';
    const qaSteak = qaMode === 'steak';
    const qaF3 = qaMode === 'f3';
    const qaM8 = qaMode === 'm8';
    const qaCar = qaMode === 'car';
    const qaKey = params?.get('qaKey') === '1';
    const qaMissionParam = params?.get('qaMission') ?? null;
    const qaMissionRaw = qaMissionParam !== null && qaMissionParam !== '' ? Number(qaMissionParam) : NaN;
    const qaCampaignParam = params?.get('qaCampaign') ?? null;
    const qaCampaignRaw =
      qaCampaignParam !== null && qaCampaignParam !== '' ? Number(qaCampaignParam) : NaN;
    const qaObjParam = params?.get('qaObj') ?? null;
    const qaObjRaw = qaObjParam !== null && qaObjParam !== '' ? Number(qaObjParam) : NaN;
    const startObjIdx = Number.isInteger(qaObjRaw) && qaObjRaw >= 0 ? qaObjRaw : 0;
    this.isQaSession = Boolean(
      qaMode || Number.isInteger(qaMissionRaw) || Number.isInteger(qaCampaignRaw),
    );

    const resolveQaIndex = (): number => {
      if (Number.isInteger(qaCampaignRaw) && qaCampaignRaw >= 1 && qaCampaignRaw <= CAMPAIGN_MISSIONS.length) {
        return qaCampaignRaw - 1;
      }
      if (qaM8) {
        const idx = CAMPAIGN_MISSIONS.findIndex((m) => m.id === 'mission-08');
        return idx >= 0 ? idx : 0;
      }
      if (qaSteak) {
        const idx = CAMPAIGN_MISSIONS.findIndex((m) => m.id === 'mission-07');
        return idx >= 0 ? idx : 0;
      }
      if (Number.isInteger(qaMissionRaw) && qaMissionRaw >= 0 && qaMissionRaw <= 8) {
        const targetId = `mission-0${qaMissionRaw}`;
        const idx = CAMPAIGN_MISSIONS.findIndex((m) => m.id === targetId);
        if (idx >= 0) return idx;
      }
      return 0;
    };
    const startIdx = resolveQaIndex();

    if (this.isQaSession) {
      if (qaMissionRaw === 1 || qaMissionRaw === 2) {
        this.missionManager.startCampaign(0);
        this.launchTestMissionById(`mission-0${qaMissionRaw}`);
      } else {
        this.missionManager.startCampaign(startIdx, startObjIdx);
      }
      this.phone.deliverFriendsMilestone('shift-start');
    } else {
      const saved = this.saveManager.load();
      if (saved && this.missionManager.restoreSaveState(saved)) {
        this.parkingIntroSystem.restoreStoppedIds(saved.m0StoppedSuspects ?? []);
        this.breachSystem.restoreNeutralizedIds(saved.m8NeutralizedIntruders ?? []);
        this.phone.deliverFriendsMilestone('shift-start');
        const snap = this.missionManager.getSnapshot();
        this.state.shiftClockText = this.resolveShiftClockText(snap.missionId);
        this.onboardingUI.show({
          isSavedShift: true,
          missionOrdinal: snap.campaignOrdinal,
          missionTitle: snap.title,
          shiftClockText: this.state.shiftClockText,
        });
      } else {
        this.pendingFreshStartBriefing = true;
        this.state.shiftClockText = '08:05';
        this.onboardingUI.show({
          isSavedShift: false,
          missionOrdinal: 1,
          missionTitle: null,
          shiftClockText: '08:05',
        });
      }
      this.syncOverlayState();
    }
    if (qaKey) {
      this.collectibles.grantRewardItem('keycard-spare', i18n.t('item.keycard-spare'));
    }
    if (qaM6) {
      this.playerController.position.set(
        FOOTBALL_PITCH_BOUNDS.minX - 0.9,
        0,
        FOOTBALL_PITCH_BOUNDS.centerZ,
      );
      this.playerController.facingYaw = Math.PI / 2;
    } else if (qaStair) {
      this.playerController.position.copy(WORLD_ANCHORS.emergencyStair.baseF1.position);
      this.playerController.facingYaw = WORLD_ANCHORS.emergencyStair.baseF1.facingYaw ?? Math.PI;
    } else if (qaMor) {
      this.playerController.position.set(14.0, 5.8, 12.1);
      this.playerController.facingYaw = Math.PI;
    } else if (qaDavid) {
      this.playerController.position.set(36.1, 5.8, -3.9);
      this.playerController.facingYaw = Math.PI;
    } else if (qaLior) {
      this.playerController.position.set(15.6, 0, 21.5);
      this.playerController.facingYaw = Math.PI;
    } else if (qaSteak) {
      this.playerController.position.set(41.8, 5.8, -9.8);
      this.playerController.facingYaw = Math.PI;
    } else if (qaF3) {
      this.playerController.position.copy(WORLD_ANCHORS.emergencyStair.landing3.position);
      this.playerController.facingYaw = WORLD_ANCHORS.emergencyStair.landing3.facingYaw ?? -Math.PI / 2;
    } else if (qaCar) {
      this.playerController.position.set(14.0, 0, 36.4);
      this.playerController.facingYaw = Math.PI;
    }
    this.parkingIntroSystem.update(0.016, this.playerController.position);
    if (qaM6 || qaStair || qaMor || qaDavid || qaLior || qaSteak || qaF3 || qaCar) {
      this.playerController.update(0.016, IDLE_INPUT, this.thirdPersonCamera.getYaw());
      this.thirdPersonCamera.update(10, this.playerController.position, IDLE_INPUT);
      this.syncVisuals(0);
    }
    this.updateContextualTutorialHint();
    this.syncVisuals(0);
  }

  setGraphicsQuality(quality: GraphicsQuality): void {
    this.state.graphicsQuality = quality;
    this.applyGraphicsQuality(quality);
  }

  getState(): Readonly<GameState> {
    return this.state;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.input.dispose();
    this.surveillance.dispose();
    this.weaponHUD.dispose();
    this.steakUI.dispose();
    this.footballUI.dispose();
    this.settingsUI.dispose();
    this.collectionUI.dispose();
    this.onboardingUI.dispose();
    this.missionUI.dispose();
    this.interactionUI.dispose();
    this.hud.dispose();
    this.assets.dispose();
    this.eventBus.clear();
    this.renderer.dispose();
  }

  private bindEvents(): void {
    this.eventBus.on('graphics:changed', ({ quality }) => {
      this.setGraphicsQuality(quality);
    });

    this.eventBus.on('timeOfDay:changed', ({ mode }) => {
      this.worldManager.setTimeOfDay(mode);
    });

    this.eventBus.on('aimMode:changed', ({ mode }) => {
      this.state.aimMode = mode;
      this.weaponController.setAimMode(mode);
      this.input.setLaptopAimActive(this.weaponController.isAiming());
    });

    this.eventBus.on('save:reset', () => {
      this.preTestWorldSnapshot = null;
      this.pendingFreshStartBriefing = false;
      this.tutorialMoved = false;
      this.tutorialLooked = false;
      this.shownCctvTip = false;
      this.shownSlowMoTip = false;
      this.slowMoTipRemainingSec = 0;
      this.onboardingUI.hide();
      this.beerCollection.setPersistenceEnabled(true);
      this.stairFloor2Trigger.setPersistenceEnabled(true);
      this.dialogue.close();
      this.computer.close();
      this.phone.closePhone();
      this.collectionUI.close();
      if (this.steakMiniGame.isActive()) this.steakMiniGame.leave();
      if (this.footballMiniGame.isMatchActive() || this.footballMiniGame.isMatchEnded()) {
        this.footballMiniGame.leaveMatch();
      }
      this.weaponController.forceHolster();
      this.input.clearKeys();

      const spawnPos = WORLD_ANCHORS.controlRoom.spawn.position;
      const spawnYaw = WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI;
      if (this.vehicleManager.isInVehicle()) {
        this.vehicleManager.forceExitToPosition(spawnPos, spawnYaw);
      }

      this.saveManager.clear();
      this.parkingIntroSystem.reset();
      this.breachSystem.reset();
      this.controlRoomUnlockedOutsideTimer = 0;
      this.controlRoomDoor.resetToDefaultSecurityState(true);
      this.playerController.position.copy(spawnPos);
      this.playerController.velocity.set(0, 0, 0);
      this.playerController.facingYaw = spawnYaw;
      this.missionManager.resetCampaign();
      this.missionProps.resetRuntimeState();
      this.parkingIntroSystem.update(0.016, this.playerController.position);
      this.playerController.update(0.016, IDLE_INPUT, this.thirdPersonCamera.getYaw());
      this.thirdPersonCamera.update(10, this.playerController.position, IDLE_INPUT);
      this.syncOverlayState();
      this.updateContextualTutorialHint();
      this.syncVisuals(0);
      this.hud.showVehicleNotice(i18n.t('settings.saveResetNotice'));
    });

    this.eventBus.on('debug:toggled', () => {
      this.state.debugVisible = !this.state.debugVisible;
      if (this.state.debugVisible) {
        this.input.releasePointerLock();
      }
    });

    this.eventBus.on('debug:startMission', ({ missionId }) => {
      this.launchTestMissionById(missionId);
    });

    this.eventBus.on('debug:skipMission', () => {
      this.skipCurrentMissionForTesting();
    });

    this.eventBus.on('debug:restartMission', () => {
      this.restartCurrentMissionForTesting();
    });

    this.eventBus.on('debug:exitTestingMode', () => {
      this.exitMissionTestingMode();
    });

    this.eventBus.on('pointerlock:changed', ({ locked }) => {
      this.state.isPointerLocked = locked;
    });

    this.eventBus.on('interaction:promptChanged', ({ prompt }) => {
      this.state.activePrompt = prompt;
    });

    this.eventBus.on('collectible:collected', ({ id }) => {
      this.state.collectedItems = this.collectibles.getCollectedIds();
      this.state.totalCollectibles = Math.max(
        this.state.totalCollectibles,
        this.state.collectedItems.length,
      );
      const prevSlowMo = this.state.slowMoUnlocked;
      this.syncCollectionProgress();
      const tier =
        id === 'keycard-spare'
          ? 'gear'
          : id === 'watch-rolex-daytona' || id === 'perfume-armani-code'
            ? 'legendary'
            : 'standard';
      sfx.playCollectPickup(tier);
      if (!prevSlowMo && this.state.slowMoUnlocked && !this.shownSlowMoTip) {
        this.shownSlowMoTip = true;
        this.slowMoTipRemainingSec = 8.0;
      }
    });

    this.eventBus.on('collection:changed', () => {
      this.syncCollectionProgress();
    });

    this.eventBus.on('slowmo:changed', ({ unlocked, active, remainingSec, cooldownSec, notice }) => {
      this.state.slowMoUnlocked = unlocked;
      this.state.slowMoActive = active;
      this.state.slowMoRemaining = remainingSec;
      this.state.slowMoCooldown = cooldownSec;
      if (typeof document !== 'undefined' && document.body?.classList) {
        document.body.classList.toggle('slowmo-active', active);
      }
      if (active) {
        this.slowMoTipRemainingSec = 0;
      }
      if (notice && this.state.activeOverlay === 'none') {
        this.hud.showVehicleNotice(notice);
      }
    });

    this.eventBus.on('input:slowmo', () => {
      if (this.state.activeOverlay === 'none' && !this.dialogue.isActive()) {
        this.timeScale.tryActivate();
      }
    });

    this.eventBus.on('language:changed', () => {
      this.dialogue.refreshLocale();
      const snap = this.missionManager.getSnapshot();
      this.state.activeMissionId = snap.missionId;
      this.state.activeMissionNumber = snap.missionNumber;
      this.state.activeCampaignOrdinal = snap.campaignOrdinal;
      this.state.activeMissionTitle = snap.title;
      this.state.activeObjectiveTitle = snap.objectiveTitle;
      this.state.missionTestingMode = snap.testingMode;
      this.state.activeTestActivityId = snap.testingActivityId;
      this.updateContextualTutorialHint();
    });

    this.eventBus.on('mission:scriptEvent', ({ eventId }) => {
      this.missionProps.handleScriptEvent(eventId);
      this.parkingIntroSystem.handleScriptEvent(eventId);
    });

    this.eventBus.on('mission:stateChanged', (snap) => {
      this.state.money = snap.money;
      this.state.activeMissionId = snap.missionId;
      this.state.activeMissionNumber = snap.missionNumber;
      this.state.activeCampaignOrdinal = snap.campaignOrdinal;
      this.state.activeMissionTitle = snap.title;
      this.state.activeObjectiveTitle = snap.objectiveTitle;
      this.state.completedMissions = snap.completedMissions;
      this.state.missionTestingMode = snap.testingMode;
      this.state.activeTestActivityId = snap.testingActivityId;
      this.state.shiftClockText = this.resolveShiftClockText(snap.missionId);
      const activeObjId = this.missionManager.getActiveObjective()?.id;
      if (
        (snap.missionId === 'mission-00' && activeObjId === 'm0-stop-suspects') ||
        (snap.missionId !== null && snap.missionId !== 'mission-00')
      ) {
        this.state.weaponHintUnlocked = true;
      }
      this.objectiveMarker.setTarget(this.missionManager.getCurrentMarkerPosition());
      this.syncOverlayState();
      this.updateContextualTutorialHint();
    });

    this.eventBus.on('mission:notification', ({ kind }) => {
      if (this.onboardingUI.isOpen()) return;
      if (kind === 'objective_done' || kind === 'new_objective') {
        sfx.playObjectiveComplete();
      }
    });

    this.eventBus.on('mission:completionModal', ({ open }) => {
      if (open) {
        this.lastCompletionModalOpenMs = performance.now();
        sfx.playMissionComplete();
      }
      this.syncOverlayState();
    });

    this.eventBus.on('dialogue:changed', ({ active, index, speaker }) => {
      if (active && index === 0) {
        this.lastDialogueKeyAdvanceMs = performance.now();
      }
      if (active && !this.onboardingUI.isOpen()) {
        const upper = speaker.toUpperCase();
        const isRadio =
          upper.includes('SHIFT') ||
          upper.includes('AVI') ||
          upper.includes('OMER') ||
          upper.includes('מנהל') ||
          upper.includes('אבי') ||
          upper.includes('עומר');
        sfx.playDialogueBlip(isRadio);
      }
    });

    this.eventBus.on('input:confirm', () => {
      if (this.onboardingUI.isOpen()) {
        this.onboardingUI.confirmClockIn();
        return;
      }
      if (
        this.missionManager.getStatus() === 'completed_screen' &&
        performance.now() - this.lastCompletionModalOpenMs >= 240
      ) {
        sfx.playUiTick();
        this.missionManager.continueAfterCompletion();
      }
    });

    this.eventBus.on('input:cameraDigit', ({ index }) => {
      if (this.computer.isOpen() && index >= 0 && index < 4) {
        sfx.playUiTick();
        this.computer.selectCamera(index);
      }
    });

    this.eventBus.on('input:interact', () => {
      if (this.onboardingUI.isOpen()) {
        this.onboardingUI.confirmClockIn();
        return;
      }
      if (
        this.missionManager.getStatus() === 'completed_screen' &&
        performance.now() - this.lastCompletionModalOpenMs >= 240
      ) {
        sfx.playUiTick();
        this.missionManager.continueAfterCompletion();
        return;
      }
      if (this.dialogue.isActive()) {
        const now = performance.now();
        if (now - this.lastDialogueKeyAdvanceMs < 180) return;
        this.lastDialogueKeyAdvanceMs = now;
        this.dialogue.advance();
        return;
      }
      if (this.state.activeOverlay === 'none') {
        if (this.vehicleManager.isInVehicle()) {
          this.vehicleManager.tryExit();
        } else if (this.footballMiniGame.isMatchEnded()) {
          this.footballMiniGame.restartMatch();
        } else if (this.footballMiniGame.isMatchActive()) {
          this.footballMiniGame.kick(
            this.playerController.position,
            this.thirdPersonCamera.getGazeRay().direction,
          );
          this.thirdPersonCamera.addImpulse(0.045, 0);
          sfx.playImpactThud();
        } else if (
          this.footballMiniGame.canFreeplayKick(this.playerController.position) &&
          this.interactions.getActiveTarget()?.id !== 'm6-start-match'
        ) {
          this.footballMiniGame.kick(
            this.playerController.position,
            this.thirdPersonCamera.getGazeRay().direction,
          );
          this.thirdPersonCamera.addImpulse(0.045, 0);
          sfx.playImpactThud();
        } else {
          this.interactions.interact();
        }
      }
    });

    this.eventBus.on('input:headlights', () => {
      if (this.state.activeOverlay === 'none' && this.vehicleManager.isInVehicle()) {
        this.vehicleManager.toggleHeadlights();
      }
    });

    this.eventBus.on('input:weaponToggle', () => {
      if (this.computer.isOpen() || this.onboardingUI.isOpen()) return;
      if (this.steakMiniGame.isActive()) {
        this.steakMiniGame.addButter();
        return;
      }
      if (
        this.state.activeOverlay !== 'none' ||
        this.dialogue.isActive() ||
        this.vehicleManager.isInVehicle() ||
        this.footballMiniGame.isMatchActive()
      ) {
        return;
      }
      this.weaponController.toggleDraw();
      if (this.weaponController.isDrawn()) {
        this.state.weaponHintUnlocked = true;
      }
      this.input.setLaptopAimActive(this.weaponController.isAiming());
      sfx.playHolsterClick();
    });

    this.eventBus.on('input:aimToggle', () => {
      if (
        this.state.activeOverlay !== 'none' ||
        this.dialogue.isActive() ||
        this.vehicleManager.isInVehicle() ||
        this.footballMiniGame.isMatchActive()
      ) {
        return;
      }
      if (!this.weaponController.isDrawn()) return;
      if (this.weaponController.getAimMode() === 'toggle') {
        this.weaponController.handleAimKeyToggle();
        this.input.setLaptopAimActive(this.weaponController.isAiming());
        sfx.playHolsterClick();
      }
    });

    this.eventBus.on('input:reload', () => {
      if (this.steakMiniGame.isActive()) {
        this.steakMiniGame.retry();
        return;
      }
      if (
        this.state.activeOverlay !== 'none' ||
        this.dialogue.isActive() ||
        this.vehicleManager.isInVehicle() ||
        this.footballMiniGame.isMatchActive()
      ) {
        return;
      }
      if (this.weaponController.tryReload()) {
        sfx.playReloadRack();
      }
    });

    this.eventBus.on('input:steakKey', ({ code }) => {
      if (!this.steakMiniGame.isActive()) return;
      if (code === 'Digit2') {
        this.steakMiniGame.addGarlic();
      } else if (code === 'Digit3') {
        this.steakMiniGame.addRosemary();
      } else if (code === 'Space') {
        this.steakMiniGame.serve();
      }
    });

    this.eventBus.on('input:fire', () => {
      if (this.steakMiniGame.isActive()) {
        this.steakMiniGame.flip();
        return;
      }
      if (
        this.state.activeOverlay !== 'none' ||
        this.dialogue.isActive() ||
        this.vehicleManager.isInVehicle() ||
        this.footballMiniGame.isMatchActive()
      ) {
        return;
      }
      if (!this.weaponController.isDrawn()) return;
      if (this.weaponController.tryFire()) {
        sfx.playGunshot();
        this.weaponModel.triggerMuzzleFlash();
        this.thirdPersonCamera.addImpulse(0.08, 0.015);
        const gaze = this.thirdPersonCamera.getGazeRay();
        const muzzlePos = this.weaponModel.getMuzzleWorldPosition();
        const hit = this.hitscan.fireShot(
          gaze.origin,
          gaze.direction,
          muzzlePos,
          this.npcs,
          this.dynamicProps,
          [
            ...this.missionProps.getShootableTargets(),
            ...this.breachSystem.getShootableTargets(),
            ...this.parkingIntroSystem.getShootableTargets(),
          ],
        );
        if (hit.hitType === 'target' || hit.hitType === 'npc' || hit.hitType === 'prop') {
          this.weaponController.notifyHitTarget();
          this.thirdPersonCamera.addImpulse(0.04, 0);
          sfx.playImpactThud();
          if (hit.notice) {
            this.hud.showVehicleNotice(hit.notice);
          } else if (hit.npcBark) {
            this.hud.showVehicleNotice(hit.npcBark);
          }
        } else if (hit.hitType === 'world') {
          sfx.playImpactThud();
        }
      } else if (this.weaponController.isReloading()) {
        sfx.playDryFire();
      }
    });

    this.eventBus.on('vehicle:stateChanged', (vState) => {
      this.state.inVehicle = vState.inVehicle;
      this.state.vehicleSpeedKmh = vState.speedKmh;
      this.state.vehicleGear = vState.gear;
      this.state.vehicleHandbrake = vState.handbrake;
      this.state.vehicleHeadlights = vState.headlights;
      if (vState.statusToast) {
        this.hud.showVehicleNotice(vState.statusToast);
      }
    });

    this.eventBus.on('football:stateChanged', (snap) => {
      this.state.footballMode = snap.visible ? snap.mode : 'none';
    });

    this.eventBus.on('input:phone', () => {
      if (this.onboardingUI.isOpen() || this.dialogue.isActive() || this.computer.isOpen()) return;
      this.collectionUI.close();
      this.settingsUI.close();
      this.phone.toggle();
      sfx.playUiTick();
    });

    this.eventBus.on('input:collection', () => {
      if (
        this.onboardingUI.isOpen() ||
        this.dialogue.isActive() ||
        this.computer.isOpen() ||
        this.missionManager.getStatus() === 'completed_screen'
      ) {
        return;
      }
      this.phone.closePhone();
      this.settingsUI.close();
      this.collectionUI.toggle();
      sfx.playUiTick();
    });

    this.eventBus.on('input:settings', () => {
      if (
        this.onboardingUI.isOpen() ||
        this.dialogue.isActive() ||
        this.computer.isOpen() ||
        this.missionManager.getStatus() === 'completed_screen'
      ) {
        return;
      }
      this.phone.closePhone();
      this.collectionUI.close();
      this.settingsUI.toggle();
      sfx.playUiTick();
    });

    this.eventBus.on('input:cancel', () => {
      if (this.onboardingUI.isOpen()) {
        this.onboardingUI.confirmClockIn();
      } else if (this.steakMiniGame.isActive()) {
        this.steakMiniGame.leave();
      } else if (this.dialogue.isActive()) {
        this.dialogue.close();
      } else if (this.computer.isOpen()) {
        this.computer.close();
      } else if (this.settingsUI.isOpen()) {
        this.settingsUI.close();
      } else if (this.collectionUI.isOpen()) {
        this.collectionUI.close();
      } else if (this.phone.isOpen()) {
        this.phone.closePhone();
      } else if (this.state.debugVisible) {
        this.state.debugVisible = false;
      } else if (this.state.activeOverlay === 'none') {
        sfx.playUiTick();
        this.settingsUI.openModal();
      }
    });

    this.eventBus.on('steak:stateChanged', (snap) => {
      if (snap.flips > this.lastSteakFlips) {
        sfx.playSteakFlip();
      }
      if (
        (snap.hasButter && !this.lastSteakButter) ||
        (snap.hasGarlic && !this.lastSteakGarlic) ||
        (snap.hasRosemary && !this.lastSteakRosemary)
      ) {
        sfx.playSteakSeason();
      }
      if (snap.phase === 'result' && this.lastSteakPhase !== 'result') {
        sfx.playSteakServe(Boolean(snap.won));
      }
      this.lastSteakFlips = snap.flips;
      this.lastSteakButter = snap.hasButter;
      this.lastSteakGarlic = snap.hasGarlic;
      this.lastSteakRosemary = snap.hasRosemary;
      this.lastSteakPhase = snap.phase;
      this.syncOverlayState();
    });

    this.eventBus.on('dialogue:changed', ({ active }) => {
      if (active && this.computer.isOpen()) {
        this.computer.close();
      }
      this.syncOverlayState();
    });
    this.eventBus.on('computer:changed', ({ open, activeCam }) => {
      if (open) {
        this.shownCctvTip = true;
        this.missionManager.notifyCameraInspected(activeCam);
      }
      this.syncOverlayState();
    });
    this.eventBus.on('phone:changed', ({ unreadCount }) => {
      if (unreadCount > this.lastPhoneUnread && !this.onboardingUI.isOpen()) {
        sfx.playPhonePing();
      }
      this.lastPhoneUnread = unreadCount;
      this.state.unreadMessages = unreadCount;
      this.syncOverlayState();
    });
    this.eventBus.on('phone:callChanged', () => this.syncOverlayState());
  }

  private syncCollectionProgress(): void {
    const pProgress = this.perfumeCollection.getProgress();
    this.state.perfumesCollected = pProgress.collected;
    this.state.perfumesTotal = pProgress.total;

    const wProgress = this.watchCollection.getProgress();
    this.state.watchesCollected = wProgress.collected;
    this.state.watchesTotal = wProgress.total;

    const bProgress = this.beerCollection.getProgress();
    this.state.beersCollected = bProgress.collected;
    this.state.beersTotal = bProgress.total;

    this.state.hasKeycard = this.collectibles.hasCollected('keycard-spare');

    const slowMoUnlocked = this.watchCollection.hasLegendaryWatch();
    this.timeScale.setUnlocked(slowMoUnlocked);
    this.state.slowMoUnlocked = slowMoUnlocked;
  }

  private syncOverlayState(): void {
    const onboardingOpen = this.onboardingUI.isOpen();
    this.state.onboardingActive = onboardingOpen;
    if (typeof document !== 'undefined') {
      document.body?.classList?.toggle('onboarding-active', onboardingOpen);
    }
    const nextOverlay = onboardingOpen
      ? 'onboarding'
      : this.missionManager.getStatus() === 'completed_screen'
        ? 'mission_complete'
        : this.steakMiniGame.isActive()
          ? 'steak'
          : this.dialogue.isActive()
            ? 'dialogue'
            : this.computer.isOpen()
              ? 'computer'
              : this.settingsUI.isOpen()
                ? 'settings'
                : this.collectionUI.isOpen()
                  ? 'collection'
                  : this.phone.isOpen()
                    ? 'phone'
                    : 'none';

    if (nextOverlay !== this.state.activeOverlay) {
      this.state.activeOverlay = nextOverlay;
      if (nextOverlay !== 'none') {
        this.input.clearKeys();
        this.input.releasePointerLock();
      }
      this.updateContextualTutorialHint();
    }
  }

  private applyGraphicsQuality(quality: GraphicsQuality): void {
    const preset = GRAPHICS_PRESETS[quality];
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.pixelRatioCap));
    this.renderer.shadowMap.enabled = preset.shadowsEnabled;
    this.sunLight.castShadow = preset.shadowsEnabled;

    if (
      this.sunLight.shadow.mapSize.width !== preset.shadowMapSize ||
      this.sunLight.shadow.mapSize.height !== preset.shadowMapSize
    ) {
      this.sunLight.shadow.mapSize.set(preset.shadowMapSize, preset.shadowMapSize);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
    this.renderer.shadowMap.needsUpdate = true;
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    const rawDt = Math.min((now - this.lastTime) / 1000, MAX_FRAME_DELTA);
    this.lastTime = now;

    this.fpsSamples += 1;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.4) {
      this.state.fps = this.fpsSamples / this.fpsTimer;
      this.fpsSamples = 0;
      this.fpsTimer = 0;
    }

    const controlsActive = this.state.activeOverlay === 'none';
    if (controlsActive) {
      this.timeScale.update(rawDt);
    }
    const worldScale = this.timeScale.getWorldScale();
    const playerScale = this.timeScale.getPlayerScale();

    this.accumulator += rawDt;
    let firstStep = true;
    while (this.accumulator >= PHYSICS_STEP) {
      const footControlActive =
        controlsActive && (this.vehicleManager.isInVehicle() || !this.footballMiniGame.isGoalPause());
      const inputState = footControlActive ? this.input.getInputState() : { ...IDLE_INPUT };
      if (!firstStep) {
        inputState.lookDeltaX = 0;
        inputState.lookDeltaY = 0;
        inputState.jumpPressed = false;
      }

      const worldDt = PHYSICS_STEP * worldScale;
      const playerDt = PHYSICS_STEP * playerScale;

      // Advance moving mission obstacles/colliders, M00 suspects, M08 Security Breach actors, Control Room guards & escalators
      this.missionProps.update(worldDt, this.playerController.position);
      this.breachSystem.update(worldDt, this.playerController.position);
      this.parkingIntroSystem.update(worldDt, this.playerController.position);
      this.staffingSystem.update(worldDt);
      this.worldManager.update(worldDt);
      this.footballMiniGame.update(
        worldDt,
        this.playerController.position,
        this.playerController.velocity,
        controlsActive && !this.vehicleManager.isInVehicle(),
      );
      this.steakMiniGame.update(worldDt);

      if (
        this.state.activeOverlay !== 'none' ||
        this.dialogue.isActive() ||
        this.vehicleManager.isInVehicle() ||
        this.footballMiniGame.isMatchActive() ||
        this.steakMiniGame.isActive()
      ) {
        this.weaponController.forceHolster();
      }
      this.weaponController.update(worldDt);
      this.weaponModel.update(worldDt);
      this.hitscan.update(worldDt);
      this.input.setLaptopAimActive(this.weaponController.isAiming());

      if (this.vehicleManager.isInVehicle()) {
        this.vehicleManager.updateDriving(playerDt, inputState, controlsActive);
        const activeCar = this.vehicleManager.getActiveVehicle();
        if (activeCar) {
          this.thirdPersonCamera.updateDriving(
            playerDt,
            activeCar.position,
            activeCar.yaw,
            activeCar.getSpeed(),
            inputState,
          );
        } else {
          this.thirdPersonCamera.update(
            PHYSICS_STEP,
            this.playerController.position,
            inputState,
          );
        }
      } else {
        this.weaponController.setAiming(controlsActive && Boolean(inputState.aiming));
        this.weaponController.setKeyAimHeld(controlsActive && Boolean(inputState.keyAimHeld));
        const isAiming = this.weaponController.isAiming();
        this.input.setLaptopAimActive(isAiming);
        const aimFaceYaw =
          isAiming || this.weaponController.getState() === 'firing'
            ? this.thirdPersonCamera.getYaw() + Math.PI
            : undefined;
        this.vehicleManager.updateIdle(worldDt);
        if (this.steakMiniGame.isActive()) {
          this.thirdPersonCamera.focusStation(rawDt, this.steakMiniGame.getStationPosition());
        } else {
          const isSprinting = this.playerController.animState === 'sprint';
          this.thirdPersonCamera.update(
            PHYSICS_STEP,
            this.playerController.position,
            inputState,
            isAiming,
            isSprinting,
          );
          if (
            controlsActive &&
            (Math.abs(inputState.moveX) > 0.05 || Math.abs(inputState.moveZ) > 0.05)
          ) {
            this.tutorialMoved = true;
          }
          if (
            controlsActive &&
            (Math.abs(inputState.lookDeltaX) > 2 || Math.abs(inputState.lookDeltaY) > 2)
          ) {
            this.tutorialLooked = true;
          }
          this.playerController.update(
            playerDt,
            inputState,
            this.thirdPersonCamera.getYaw(),
            aimFaceYaw,
          );
          if (!this.wasGrounded && this.playerController.grounded) {
            this.thirdPersonCamera.addImpulse(0.025, -0.008);
            sfx.playJumpLand();
          }
          this.wasGrounded = this.playerController.grounded;
        }
      }

      this.dynamicProps.update(worldDt, this.vehicleManager.getVehicles());
      this.accumulator -= PHYSICS_STEP;
      firstStep = false;
    }

    if (this.slowMoTipRemainingSec > 0 && controlsActive) {
      this.slowMoTipRemainingSec = Math.max(0, this.slowMoTipRemainingSec - rawDt);
    }

    if (firstStep && controlsActive) {
      const inputState = this.input.getInputState();
      if (inputState.lookDeltaX !== 0 || inputState.lookDeltaY !== 0) {
        this.tutorialLooked = true;
        if (this.vehicleManager.isInVehicle()) {
          const activeCar = this.vehicleManager.getActiveVehicle();
          if (activeCar) {
            this.thirdPersonCamera.updateDriving(
              rawDt,
              activeCar.position,
              activeCar.yaw,
              activeCar.getSpeed(),
              inputState,
            );
          }
        } else {
          this.thirdPersonCamera.update(
            rawDt,
            this.playerController.position,
            inputState,
            this.weaponController.isAiming(),
            this.playerController.animState === 'sprint',
          );
        }
      }
    }

    this.input.consumeFrameDeltas();

    const focusPos = this.vehicleManager.getActiveVehicle()?.position ?? this.playerController.position;
    const playerFloor = this.vehicleManager.isInVehicle()
      ? undefined
      : this.playerController.getFloorState();
    const onFootInteractActive = controlsActive && !this.vehicleManager.isInVehicle();

    this.customerAI.update(
      rawDt * worldScale,
      focusPos,
      playerFloor?.committedFloor ?? 1,
      this.npcs,
    );

    this.interactions.update(
      rawDt,
      this.playerController.position,
      this.playerController.facingYaw,
      onFootInteractActive,
      onFootInteractActive ? this.thirdPersonCamera.getGazeRay() : undefined,
      playerFloor,
    );
    if (!this.vehicleManager.isInVehicle()) {
      this.stairFloor2Trigger.update(
        this.playerController.position,
        playerFloor?.supportingSurfaceId ?? null,
        this.dialogue,
        controlsActive && !this.dialogue.isActive(),
      );
    }
    if (
      controlsActive &&
      this.missionManager.getActiveMission()?.id === 'mission-01' &&
      (this.missionManager.getActiveObjective()?.id === 'm1-reach-warehouse' ||
        this.missionManager.getActiveObjective()?.id === 'm1-investigate-clue')
    ) {
      if (this.controlRoomDoor.getIsLocked()) {
        this.missionManager.markControlRoomDoorLocked();
        this.controlRoomUnlockedOutsideTimer = 0;
      } else if (
        this.missionManager.getControlRoomLockState() === 'none' &&
        this.playerController.position.x > 8.8
      ) {
        this.controlRoomUnlockedOutsideTimer += rawDt;
        if (
          this.controlRoomUnlockedOutsideTimer >= 2.2 ||
          this.playerController.position.z < -12.0
        ) {
          this.missionManager.triggerControlRoomLockReminder();
        }
      }
    }
    this.missionManager.update(rawDt * worldScale, focusPos, playerFloor);
    this.phone.update(rawDt);
    this.objectiveMarker.setTarget(this.missionManager.getCurrentMarkerPosition());
    this.objectiveMarker.update(rawDt);
    this.missionUI.updateNavigation(
      this.state.activeOverlay !== 'none'
        ? {
            visible: false,
            offScreen: false,
            x: 0,
            y: 0,
            angleRad: 0,
            distanceMeters: 0,
            verticalHint: 'same',
          }
        : this.objectiveMarker.computeScreenNav(
            this.thirdPersonCamera.camera,
            focusPos,
            this.container.clientWidth,
            this.container.clientHeight,
          ),
    );

    this.updateContextualTutorialHint();
    this.syncVisuals(rawDt * playerScale);
    this.worldManager.updateAtmosphere(rawDt, this.state.currentZone, this.scene);

    if (this.computer.isOpen()) {
      const canvases = this.interactionUI.getSurveillanceCanvases();
      this.surveillance.update(
        rawDt,
        this.renderer,
        this.scene,
        true,
        this.computer.getActiveCamera(),
        canvases.main,
        canvases.thumbs,
      );
      this.interactionUI.updateSurveillanceClock();
    } else {
      const canvases = this.interactionUI.getSurveillanceCanvases();
      this.surveillance.update(
        rawDt,
        this.renderer,
        this.scene,
        false,
        0,
        canvases.main,
        canvases.thumbs,
      );
      this.surveillance.updateWallMonitors(
        rawDt,
        this.renderer,
        this.scene,
        this.state.currentZone === 'Control Room',
        false,
      );
    }

    this.renderer.render(this.scene, this.thirdPersonCamera.camera);
  };

  private syncVisuals(dt: number): void {
    const activeCar = this.vehicleManager.getActiveVehicle();
    const inCar = this.vehicleManager.isInVehicle();
    if (!inCar) {
      this.kfirRig.root.position.copy(this.playerController.position);
      this.kfirRig.root.rotation.y = this.playerController.facingYaw;

      this.playerAnimation.update(
        dt,
        this.playerController.animState,
        this.playerController.getHorizontalSpeed(),
        {
          drawn: this.weaponController.isDrawn(),
          state: this.weaponController.getState(),
          stateProgress: this.weaponController.getStateProgress(),
          aiming: this.weaponController.isAiming(),
          reloading: this.weaponController.isReloading(),
          recoil: this.weaponController.getRecoil(),
          pitch: this.thirdPersonCamera.getPitch(),
        },
      );
      this.weaponModel.syncPose(
        this.weaponController.getState(),
        this.weaponController.getStateProgress(),
        this.weaponController.isAiming(),
        this.weaponController.getRecoil(),
        dt,
      );
    }

    const focusPos = activeCar ? activeCar.position : this.playerController.position;
    const activeFloor = inCar ? 1 : this.playerController.getFloorState().committedFloor;
    this.state.currentZone = this.worldManager.getZoneAt(focusPos, activeFloor);
    this.state.playerFloor = activeFloor;
    this.state.weaponDrawn = this.weaponController.isDrawn();
    this.state.hasKeycard = this.collectibles.hasCollected('keycard-spare');
    this.worldManager.updateShadowTarget(focusPos);

    this.state.playerPosition.copy(focusPos);
    this.state.playerVelocity.copy(this.playerController.velocity);
    this.state.playerAnimState = this.playerController.animState;
    this.state.playerGrounded = this.playerController.grounded;
    this.state.cameraDistance = this.thirdPersonCamera.getCurrentDistance();

    this.hud.update(this.state);
  }

  private capturePreTestWorldSnapshotIfNeeded(): void {
    if (this.preTestWorldSnapshot) return;
    this.preTestWorldSnapshot = {
      playerPosition: this.playerController.position.clone(),
      playerFacingYaw: this.playerController.facingYaw,
      collectedIds: new Set(this.collectibles.getCollectedIds()),
      m0StoppedSuspects: this.parkingIntroSystem.getStoppedIds(),
      m8NeutralizedIntruders: this.breachSystem.getNeutralizedIds(),
      phoneSnapshot: this.phone.exportSnapshot(),
      footballFirstWinGranted: this.footballMiniGame.getFirstWinRewardGranted(),
      stairF2Triggered: this.stairFloor2Trigger.hasTriggered(),
      controlRoomDoorLocked: this.controlRoomDoor.getIsLocked(),
    };
    this.beerCollection.setPersistenceEnabled(false);
    this.stairFloor2Trigger.setPersistenceEnabled(false);
  }

  private resetWorldForMissionTransition(spawnPos: THREE.Vector3, spawnYaw: number): void {
    this.dialogue.close();
    this.computer.close();
    this.phone.closePhone();
    this.collectionUI.close();
    this.settingsUI.close();
    if (this.steakMiniGame.isActive()) {
      this.steakMiniGame.leave();
    }
    if (this.footballMiniGame.isMatchActive() || this.footballMiniGame.isMatchEnded()) {
      this.footballMiniGame.leaveMatch();
    }
    this.weaponController.forceHolster();
    this.input.clearKeys();

    if (this.vehicleManager.isInVehicle()) {
      this.vehicleManager.forceExitToPosition(spawnPos, spawnYaw);
    }

    this.controlRoomUnlockedOutsideTimer = 0;
    this.parkingIntroSystem.reset();
    this.breachSystem.reset();
    this.missionProps.resetRuntimeState();

    if (this.preTestWorldSnapshot) {
      this.collectibles.restoreCollectedIds(this.preTestWorldSnapshot.collectedIds);
      this.collectionProps.syncWithCollectibles(this.collectibles);
      this.footballMiniGame.setFirstWinRewardGranted(this.preTestWorldSnapshot.footballFirstWinGranted);
      this.state.collectedItems = this.collectibles.getCollectedIds();
      this.syncCollectionProgress();
      this.eventBus.emit('collection:changed', {
        collected:
          this.state.perfumesCollected + this.state.watchesCollected + this.state.beersCollected,
        total: this.state.perfumesTotal + this.state.watchesTotal + this.state.beersTotal,
      });
    }

    this.playerController.position.copy(spawnPos);
    this.playerController.velocity.set(0, 0, 0);
    this.playerController.facingYaw = spawnYaw;
    this.playerController.update(0.016, IDLE_INPUT, this.thirdPersonCamera.getYaw());
    this.thirdPersonCamera.update(10, this.playerController.position, IDLE_INPUT);
    this.syncVisuals(0);
  }

  private launchTestMissionById(missionId: string): boolean {
    const entry = MISSION_TEST_CATALOG.find((e) => e.id === missionId);
    if (!entry || !entry.playable || entry.launchKind === 'none') {
      this.hud.showVehicleNotice(i18n.t('debug.test.unplayableNotice'));
      return false;
    }

    this.capturePreTestWorldSnapshotIfNeeded();

    if (entry.launchKind === 'football') {
      const spawnPos =
        entry.spawn?.position.clone() ??
        new THREE.Vector3(FOOTBALL_PITCH_BOUNDS.minX - 0.9, 0, FOOTBALL_PITCH_BOUNDS.centerZ);
      const spawnYaw = entry.spawn?.facingYaw ?? Math.PI / 2;
      this.resetWorldForMissionTransition(spawnPos, spawnYaw);
      this.missionManager.startTestActivity('mission-06');
      this.footballMiniGame.startMatch();
      this.playerController.update(0.016, IDLE_INPUT, this.thirdPersonCamera.getYaw());
      this.thirdPersonCamera.update(10, this.playerController.position, IDLE_INPUT);
      this.syncOverlayState();
      this.updateContextualTutorialHint();
      this.syncVisuals(0);
      return true;
    }

    const def = getMissionById(missionId);
    if (!def) return false;

    const spawnPos = entry.spawn?.position.clone() ?? WORLD_ANCHORS.controlRoom.spawn.position.clone();
    const spawnYaw = entry.spawn?.facingYaw ?? WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI;
    this.resetWorldForMissionTransition(spawnPos, spawnYaw);

    if (missionId === 'mission-01') {
      this.controlRoomDoor.resetToDefaultSecurityState(true);
    } else if (missionId === 'mission-07') {
      this.controlRoomDoor.resetToDefaultSecurityState(false);
    }

    const started = this.missionManager.startTestMission(def);
    if (!started) return false;

    this.missionProps.update(0.016, this.playerController.position);
    this.breachSystem.update(0.016, this.playerController.position);
    this.parkingIntroSystem.update(0.016, this.playerController.position);
    this.playerController.update(0.016, IDLE_INPUT, this.thirdPersonCamera.getYaw());
    this.thirdPersonCamera.update(10, this.playerController.position, IDLE_INPUT);
    this.syncOverlayState();
    this.updateContextualTutorialHint();
    this.syncVisuals(0);
    return true;
  }

  private skipCurrentMissionForTesting(): void {
    const currentId =
      this.missionManager.getTestingActivityId() ??
      this.missionManager.getActiveMission()?.id ??
      this.state.activeMissionId;
    const nextId = resolveNextSkipMissionId(currentId);
    this.launchTestMissionById(nextId);
  }

  private restartCurrentMissionForTesting(): void {
    const currentId =
      this.missionManager.getTestingActivityId() ??
      this.missionManager.getActiveMission()?.id ??
      this.state.activeMissionId ??
      CAMPAIGN_MISSIONS[0]?.id ??
      'mission-00';
    this.launchTestMissionById(currentId);
  }

  private exitMissionTestingMode(): void {
    if (!this.missionManager.isTestingMode()) return;

    const snap = this.preTestWorldSnapshot;
    this.preTestWorldSnapshot = null;
    this.beerCollection.setPersistenceEnabled(true);
    this.stairFloor2Trigger.setPersistenceEnabled(true);

    const fallbackPos = snap?.playerPosition ?? WORLD_ANCHORS.controlRoom.spawn.position;
    const fallbackYaw = snap?.playerFacingYaw ?? WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI;

    this.dialogue.close();
    this.computer.close();
    this.phone.closePhone();
    this.collectionUI.close();
    this.settingsUI.close();
    if (this.steakMiniGame.isActive()) {
      this.steakMiniGame.leave();
    }
    if (this.footballMiniGame.isMatchActive() || this.footballMiniGame.isMatchEnded()) {
      this.footballMiniGame.leaveMatch();
    }
    this.weaponController.forceHolster();
    this.input.clearKeys();
    if (this.vehicleManager.isInVehicle()) {
      this.vehicleManager.forceExitToPosition(fallbackPos, fallbackYaw);
    }

    this.controlRoomUnlockedOutsideTimer = 0;
    this.parkingIntroSystem.reset();
    this.breachSystem.reset();
    this.missionProps.resetRuntimeState();

    if (snap) {
      this.collectibles.restoreCollectedIds(snap.collectedIds);
      this.collectionProps.syncWithCollectibles(this.collectibles);
      this.footballMiniGame.setFirstWinRewardGranted(snap.footballFirstWinGranted);
      this.stairFloor2Trigger.restoreTriggeredState(snap.stairF2Triggered);
      this.controlRoomDoor.resetToDefaultSecurityState(snap.controlRoomDoorLocked);
      this.phone.restoreSnapshot(snap.phoneSnapshot);
    }

    this.missionManager.exitTestingMode();
    if (snap) {
      this.parkingIntroSystem.restoreStoppedIds(snap.m0StoppedSuspects);
      this.breachSystem.restoreNeutralizedIds(snap.m8NeutralizedIntruders);
      this.playerController.position.copy(snap.playerPosition);
      this.playerController.velocity.set(0, 0, 0);
      this.playerController.facingYaw = snap.playerFacingYaw;
    }

    this.state.collectedItems = this.collectibles.getCollectedIds();
    this.syncCollectionProgress();
    this.eventBus.emit('collection:changed', {
      collected:
        this.state.perfumesCollected + this.state.watchesCollected + this.state.beersCollected,
      total: this.state.perfumesTotal + this.state.watchesTotal + this.state.beersTotal,
    });

    this.missionProps.update(0.016, this.playerController.position);
    this.breachSystem.update(0.016, this.playerController.position);
    this.parkingIntroSystem.update(0.016, this.playerController.position);
    this.playerController.update(0.016, IDLE_INPUT, this.thirdPersonCamera.getYaw());
    this.thirdPersonCamera.update(10, this.playerController.position, IDLE_INPUT);
    this.syncOverlayState();
    this.updateContextualTutorialHint();
    this.syncVisuals(0);
  }

  private updateContextualTutorialHint(): void {
    const mission = this.missionManager.getActiveMission();
    const status = this.missionManager.getStatus();
    if (status !== 'active' || this.state.activeOverlay !== 'none') {
      this.missionUI.setTutorialHint(null);
      return;
    }
    const objId = this.missionManager.getActiveObjective()?.id;

    if (mission?.id === 'mission-00') {
      if (objId === 'm0-stop-suspects') {
        this.missionUI.setTutorialHint(i18n.t('m0.tut.encounter'), {
          stepIndex: 3,
          stepTotal: 3,
        });
      } else if (objId === 'm0-question-suspects' || this.playerController.position.x >= 8.2) {
        this.missionUI.setTutorialHint(i18n.t('m0.tut.sprint'), {
          stepIndex: 2,
          stepTotal: 3,
        });
      } else if (objId === 'm0-head-outside') {
        this.missionUI.setTutorialHint(i18n.t('m0.tut.basics'), {
          stepIndex: 1,
          stepTotal: 3,
          moveDone: this.tutorialMoved,
          lookDone: this.tutorialLooked,
        });
      } else {
        this.missionUI.setTutorialHint(null);
      }
      return;
    }

    if (this.slowMoTipRemainingSec > 0 && this.state.slowMoUnlocked) {
      this.missionUI.setTutorialHint(i18n.t('tip.slowmo'));
      return;
    }

    if (
      !this.shownCctvTip &&
      this.state.currentZone === 'Control Room' &&
      (objId === 'm3-gather-clues' || objId === 'm8-cctv-sweep')
    ) {
      this.missionUI.setTutorialHint(i18n.t('tip.cctv'));
      return;
    }

    this.missionUI.setTutorialHint(null);
  }

  private persistCampaignState(): void {
    if (this.isQaSession || this.missionManager.isTestingMode()) return;
    this.saveManager.save(
      this.missionManager.exportSaveState({
        m0StoppedSuspects: this.parkingIntroSystem.getStoppedIds(),
        m8NeutralizedIntruders: this.breachSystem.getNeutralizedIds(),
      }),
    );
  }

  private handleResize = (): void => {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.thirdPersonCamera.setAspect(w / h);
  };
}
