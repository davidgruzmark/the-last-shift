import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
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
import { music, musicMoodForMission, type MusicMood } from '../audio/MusicSystem';
import {
  footstepGainForDistance,
  resolveFootstepSurface,
  sfx,
  type FootstepSurface,
} from '../audio/SoundEffects';
import { bindContextAwareNpcDialogues } from '../config/worldInteractions';
import { AchievementManager } from '../core/AchievementManager';
import { EventBus, type GameEvents } from '../core/EventBus';
import { InputManager, type InputState } from '../core/InputManager';
import { SaveManager } from '../core/SaveManager';
import { i18n } from '../i18n/LocalizationManager';
import { SECURITY_CAMERA_FEEDS, type ComputerInteraction } from '../interaction/ComputerInteraction';
import {
  CoffeeStationInteraction,
  COFFEE_BOOST_MULTIPLIER,
  COFFEE_BOOST_SEC,
} from '../interaction/CoffeeStationInteraction';
import type { DoorInteraction } from '../interaction/DoorInteraction';
import { InteractionManager } from '../interaction/InteractionManager';
import {
  DEFAULT_DIALOGUE_CLEARANCE_RADIUS,
  DialogueManager,
  type DialogueClearanceZone,
} from '../npcs/DialogueManager';
import { CinematicController, isKfirSpeaker } from './CinematicController';
import type { NPCInteraction } from '../npcs/NPCInteraction';
import { HomeSweetHomeEnding } from '../missions/HomeSweetHomeEnding';
import { BreachIntruderSystem } from '../missions/BreachIntruderSystem';
import {
  CAMPAIGN_MISSIONS,
  formatShiftClock,
  getMissionById,
  getMissionClockMinutes,
  MISSION_TEST_CATALOG,
  resolveNextSkipMissionId,
  SHIFT_END_MINUTES,
  SHIFT_START_MINUTES,
} from '../missions/MissionDefinitions';
import { MissionManager } from '../missions/MissionManager';
import { MissionPropsController } from '../missions/MissionPropsController';
import { ObjectiveMarker } from '../missions/ObjectiveMarker';
import { LiorCctvReplay } from '../missions/LiorCctvReplay';
import { ParkingLotIntroSystem } from '../missions/ParkingLotIntroSystem';
import { PolicePickupSystem } from '../missions/PolicePickupSystem';
import { WoltBridgeSystem } from '../missions/WoltBridgeSystem';
import { HeldPropController, resolveHeldProp } from '../player/HeldPropController';
import { ControlRoomStaffingSystem } from '../npcs/ControlRoomStaffingSystem';
import { CustomerAISystem } from '../npcs/CustomerAI';
import { FootballMiniGame, FOOTBALL_OPPONENTS, FOOTBALL_PITCH_BOUNDS } from '../minigames/FootballMiniGame';
import { SteakMiniGame } from '../minigames/SteakMiniGame';
import { PlayerAnimation } from '../player/PlayerAnimation';
import { PlayerController } from '../player/PlayerController';
import { CollectionUI } from '../ui/CollectionUI';
import { FootballUI } from '../ui/FootballUI';
import { SteakUI } from '../ui/SteakUI';
import { InteractionUI } from '../ui/InteractionUI';
import { EndingUI } from '../ui/EndingUI';
import { MissionUI } from '../ui/MissionUI';
import { OnboardingUI } from '../ui/OnboardingUI';
import { PhoneManager, type PhoneSnapshot } from '../ui/PhoneManager';
import { PrototypeHUD } from '../ui/PrototypeHUD';
import { SettingsUI } from '../ui/SettingsUI';
import { AchievementToastUI } from '../ui/AchievementToastUI';
import { MainMenuUI } from '../ui/MainMenuUI';
import { MinimapUI, type MinimapSnapshot } from '../ui/MinimapUI';
import { MissionsPanelUI } from '../ui/MissionsPanelUI';
import { PauseMenuUI } from '../ui/PauseMenuUI';
import { TouchControlsUI } from '../ui/TouchControlsUI';
import { WorldMapUI } from '../ui/WorldMapUI';
import { DynamicPropSystem } from '../vehicles/DynamicPropSystem';
import { VehicleManager } from '../vehicles/VehicleManager';
import { HitscanSystem } from '../weapons/HitscanSystem';
import { WeaponController } from '../weapons/WeaponController';
import { WeaponHUD } from '../weapons/WeaponHUD';
import { WeaponModel } from '../weapons/WeaponModel';
import { CollisionManager, type FloorId } from '../world/CollisionManager';
import { EmergencyStairFloor2Trigger } from '../world/EmergencyStairFloor2Trigger';
import {
  setupRestroomInteractions,
  type RestroomEasterEgg,
  RESTROOM_CLEANER_POS,
  RESTROOM_CLEANER_YAW,
  FART_SHOCK_TOTAL_SEC,
  FART_ECHO_AT_SEC,
} from '../world/RestroomBuilder';
import { RoadTrafficSystem } from '../world/RoadTrafficSystem';
import { WORLD_ANCHORS } from '../world/WorldAnchors';
import { AtmosphereParticles } from '../world/AtmosphereParticles';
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

const AUTOSTART_KEY = 'kfir_last_shift_autostart';
const INDOOR_DUST_ZONES: ReadonlySet<string> = new Set([
  'Control Room',
  'Staff Break Room',
  'Market Hall',
  'Showroom',
  'Restaurant',
  'Warehouse',
  'Checkout',
  'Emergency Stairwell',
  'Service Corridor',
  'Home',
]);

const MENU_CAMERA_POS = new THREE.Vector3(14.8, 5.6, 44.2);
const MENU_CAMERA_LOOK = new THREE.Vector3(23.4, 2.2, 24.6);
const MENU_KFIR_POS = new THREE.Vector3(24.6, 0, 31.8);
const MENU_KFIR_YAW = Math.PI;

/**
 * Coordinates the Three.js renderer, scene, fixed-timestep gameplay loop,
 * camera, player, world, Phase 3 interactions, and HUD.
 */
export class GameEngine {
  private readonly container: HTMLElement;
  private readonly hudRoot: HTMLElement;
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
  private readonly endingUI: EndingUI;
  private readonly homeEnding: HomeSweetHomeEnding;
  readonly cinematicController: CinematicController;
  private readonly roadTraffic: RoadTrafficSystem;
  private readonly collectionUI: CollectionUI;
  private readonly settingsUI: SettingsUI;
  private readonly achievements: AchievementManager;
  private readonly achievementToast: AchievementToastUI;
  private readonly mainMenu: MainMenuUI;
  private readonly pauseMenu: PauseMenuUI;
  private readonly minimap: MinimapUI;
  private readonly worldMap: WorldMapUI;
  private readonly missionsPanel: MissionsPanelUI;
  private readonly touchControls: TouchControlsUI;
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
  private readonly restroomEasterEgg: RestroomEasterEgg;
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
  private readonly liorCctvReplay: LiorCctvReplay;
  /** Seconds the CCTV terminal has been open (ticks the shift-clock stamp). */
  private cctvClockElapsedSec = 0;
  private readonly policePickupSystem: PolicePickupSystem;
  private readonly woltBridge: WoltBridgeSystem;
  private readonly heldProps: HeldPropController;
  private readonly coffeeStation: CoffeeStationInteraction;
  private readonly liorNpc: NPCInteraction | null;
  private liorPinned = false;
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
  private recentWeaponFireTimer = 0;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight | null;
  private readonly atmosphereParticles = new AtmosphereParticles();
  private readonly vignetteOverlay: HTMLDivElement;
  private environmentTexture: THREE.Texture | null = null;

  private rafId = 0;
  private lastTime = 0;
  private accumulator = 0;
  private fpsSamples = 0;
  private fpsTimer = 0;
  private disposed = false;
  private isQaSession = false;
  private sessionActive = false;
  private menuSuspended = false;
  private pauseReturn = false;
  private menuReturnPose: {
    playerPosition: THREE.Vector3;
    playerFacingYaw: number;
    vehicleId: string | null;
    vehiclePosition: THREE.Vector3 | null;
    vehicleYaw: number | null;
  } | null = null;
  private lastDrivePos: THREE.Vector3 | null = null;
  private footstepPhaseLast = 0;
  /** Police-arrest cutscene mouse-look offset + edge detection for camera return. */
  private policeLookYaw = 0;
  private policeLookPitch = 0;
  private wasPolicePickupActive = false;
  /** Kfir is seated in his Station A chair while the CCTV terminal is open. */
  private cctvSeated = false;
  /** Per-intruder stride accumulation for attenuated Security Breach footsteps. */
  private readonly intruderStepTrack = new Map<string, { x: number; z: number; accum: number }>();
  private lastAudioZone = '';
  private lastHandbrake = false;
  private menuClock = 0;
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
  private lastSteakPhase: string = 'idle';
  private lastPhoneUnread = 0;
  private wasStallOccupied = false;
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
    this.hudRoot = hudRoot;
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
    this.scene.fog = new THREE.Fog(0x9bc7f0, 68, 195);

    // Image-based ambient light (the "HDRI sky" idea, generated locally by
    // RoomEnvironment — no download). Gives metals, glass, car paint and
    // polished floors something real to reflect. Strength is preset-gated
    // in applyGraphicsQuality; the procedural sky remains the visible sky.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.environmentTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.environmentTexture;
    this.scene.environmentIntensity = preset.environmentIntensity;
    pmrem.dispose();

    // Dust motes drifting around the player (preset-gated count).
    this.scene.add(this.atmosphereParticles.points);

    // Subtle vignette to finish the ACES color grade. Pure CSS, no
    // post-processing pass; opacity is preset-gated.
    this.vignetteOverlay = document.createElement('div');
    this.vignetteOverlay.className = 'graphics-vignette';
    this.vignetteOverlay.style.opacity = String(preset.vignetteOpacity);
    container.appendChild(this.vignetteOverlay);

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
    this.worldManager.dayNight.resetShift();
    this.phone.setClockProvider(() => formatShiftClock(this.worldManager.dayNight.getClockMinutes()));
    this.scene.add(this.worldManager.root);
    this.roadTraffic = new RoadTrafficSystem(this.worldManager.palette, this.collision);
    this.scene.add(this.roadTraffic.group);
    this.sunLight = this.worldManager.sunLight;
    this.hemiLight =
      this.worldManager.root.children.find(
        (child): child is THREE.HemisphereLight =>
          (child as THREE.HemisphereLight).isHemisphereLight === true,
      ) ?? null;

    const handles = this.worldManager.populateInteractions(
      this.interactions,
      this.dialogue,
      this.eventBus,
      {
        lockedByDefault: true,
        unlockDurationSec: 0.55,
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
    this.liorNpc = handles.npcs.find((npc) => npc.id === 'friend-lior') ?? null;
    const stallDoor = this.worldManager.root.getObjectByName('restroom-usable-stall-door') as THREE.Group | undefined;
    this.restroomEasterEgg = setupRestroomInteractions(
      this.interactions,
      this.dialogue,
      this.eventBus,
      this.collision,
      stallDoor,
    );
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
      this.dialogue,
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
    this.policePickupSystem = new PolicePickupSystem({
      missions: this.missionManager,
      dialogue: this.dialogue,
      palette: this.worldManager.palette,
      interactions: this.interactions,
      collision: this.collision,
      getSuspects: () => this.parkingIntroSystem.getSuspects(),
      prepareCustody: () => this.parkingIntroSystem.prepareForPolicePickup(),
      markTakenAway: () => this.parkingIntroSystem.markTakenAway(),
      releaseCustody: () => this.parkingIntroSystem.releaseCustody(),
      breachCustody: {
        getSuspects: () => this.breachSystem.getIntruders(),
        prepareCustody: () => this.breachSystem.prepareForPolicePickup(),
        markTakenAway: () => this.breachSystem.markTakenAway(),
        releaseCustody: () => this.breachSystem.releaseCustody(),
      },
      onStateChange: () => this.syncOverlayState(),
      onNotice: (msg) => this.hud.showVehicleNotice(msg),
      getListenerPosition: () => this.playerController.position,
    });
    this.missionManager.setDynamicMarkerResolver(
      (obj) =>
        this.parkingIntroSystem.getActiveTargetPosition(
          obj.dynamicTargetKey ?? '',
          this.playerController?.position,
        ) ??
        this.policePickupSystem.getActiveTargetPosition(obj.dynamicTargetKey ?? '') ??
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
    this.woltBridge = new WoltBridgeSystem({
      palette: this.worldManager.palette,
      interactions: this.interactions,
      missions: this.missionManager,
      dialogue: this.dialogue,
    });
    this.scene.add(this.woltBridge.group);
    this.scene.add(this.missionProps.group);
    this.scene.add(this.breachSystem.group);
    this.scene.add(this.parkingIntroSystem.group);
    this.liorCctvReplay = new LiorCctvReplay(this.worldManager.palette);
    this.scene.add(this.liorCctvReplay.group);
    this.scene.add(this.policePickupSystem.group);
    this.scene.add(this.objectiveMarker.group);

    this.footballMiniGame = new FootballMiniGame(
      this.worldManager.palette,
      this.interactions,
      this.missionManager,
      this.eventBus,
      this.collision,
      { collectibles: this.collectibles, phone: this.phone, beers: this.beerCollection },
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
    this.heldProps = new HeldPropController(this.kfirRig);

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
      () => this.finishLiorCctvReplay(),
    );
    this.missionUI = new MissionUI(hudRoot, this.eventBus, this.missionManager);
    this.onboardingUI = new OnboardingUI(hudRoot, () => this.handleClockIn());
    this.endingUI = new EndingUI(hudRoot, this.eventBus);
    this.homeEnding = new HomeSweetHomeEnding({
      worldRoot: this.worldManager.root,
      kfirRig: this.kfirRig,
      dialogue: this.dialogue,
      phone: this.phone,
      endingUI: this.endingUI,
      onFinished: () => {
        this.missionManager.finishHomeEnding();
        this.playerController.facingYaw = 0;
        this.thirdPersonCamera.snapBehind(0);
      },
      fadeToBlack: (durationSec) => {
        this.cinematicController.triggerFadeToBlack(durationSec);
      },
      fadeFromBlack: (durationSec) => {
        this.cinematicController.triggerFadeFromBlack(durationSec, 0.05);
      },
    });
    this.cinematicController = new CinematicController({
      thirdPersonCamera: this.thirdPersonCamera,
      playerController: this.playerController,
      playerAnimation: this.playerAnimation,
      dialogue: this.dialogue,
      collision: this.collision,
      eventBus: this.eventBus,
      scene: this.scene,
      kfirRig: this.kfirRig,
    });
    for (const npc of this.npcs) {
      const eyeH = npc.getEyeHeight();
      const seated = npc.isSeated();
      this.cinematicController.registerSpeaker(
        npc.getNpcName(),
        npc.getWorldPosition(),
        npc.getFacingYaw(),
        eyeH,
        seated,
      );
      this.cinematicController.registerSpeaker(
        npc.id,
        npc.getWorldPosition(),
        npc.getFacingYaw(),
        eyeH,
        seated,
      );
      const localized = npc.getLocalizedName();
      if (localized && localized !== npc.getNpcName()) {
        this.cinematicController.registerSpeaker(
          localized,
          npc.getWorldPosition(),
          npc.getFacingYaw(),
          eyeH,
          seated,
        );
      }
    }
    this.cinematicController.registerSpeaker('RUSSIAN CLEANER', RESTROOM_CLEANER_POS, RESTROOM_CLEANER_YAW, 1.55);
    this.cinematicController.registerSpeaker('CLEANER', RESTROOM_CLEANER_POS, RESTROOM_CLEANER_YAW, 1.55);
    this.cinematicController.registerSpeaker('מנקה', RESTROOM_CLEANER_POS, RESTROOM_CLEANER_YAW, 1.55);

    // Staff break-room black coffee (repeatable, cooldown, held cup).
    this.coffeeStation = new CoffeeStationInteraction({
      onDrink: (cupNumber) => {
        this.playerController.applyCaffeineBoost(COFFEE_BOOST_SEC, COFFEE_BOOST_MULTIPLIER);
        if (!this.dialogue.isActive()) {
          const lineIdx = ((cupNumber - 1) % 3) + 1;
          this.dialogue.start(i18n.t('speaker.KFIR'), [
            {
              speaker: 'KFIR',
              speakerKey: 'speaker.KFIR',
              text: i18n.t(`coffee.line.${lineIdx}`),
              textKey: `coffee.line.${lineIdx}`,
            },
          ]);
        }
      },
      onCooldown: (secondsLeft) => {
        this.hud.showVehicleNotice(
          i18n.t('coffee.cooldownNotice', { sec: secondsLeft }),
        );
      },
    });
    this.scene.add(this.coffeeStation.group);
    this.interactions.register(this.coffeeStation);

    const chairDefs: Array<{
      id: string;
      position: THREE.Vector3;
      floor: FloorId;
      facingYaw: number;
    }> = [
      {
        id: 'chair-f2-restaurant-1',
        position: new THREE.Vector3(34.45, 5.8, -7.52),
        floor: 2,
        facingYaw: Math.PI,
      },
      {
        id: 'chair-f2-staff-lunch',
        position: new THREE.Vector3(33.4, 5.8, -1.35),
        floor: 2,
        facingYaw: -Math.PI / 2,
      },
      {
        id: 'chair-f3-break-1',
        position: new THREE.Vector3(38.3, 11.4, 19.1),
        floor: 3,
        facingYaw: Math.PI / 2,
      },
      {
        id: 'chair-f3-break-2',
        position: new THREE.Vector3(40.7, 11.4, 19.1),
        floor: 3,
        facingYaw: -Math.PI / 2,
      },
    ];

    for (const def of chairDefs) {
      this.interactions.register({
        id: def.id,
        type: 'interact',
        radius: 2.2,
        floor: def.floor,
        getWorldPosition: () => def.position.clone(),
        getPromptText: () => i18n.t('prompt.sitChair'),
        canInteract: () =>
          !this.playerController.isSeated() &&
          !this.dialogue.isActive() &&
          !this.cinematicController.isCutsceneActive() &&
          !this.vehicleManager.isInVehicle(),
        onInteract: () => {
          // No sitting with the pistol out.
          this.weaponController.forceHolster();
          this.playerController.setSeated(true, def.position, def.facingYaw);
        },
      });
    }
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
    this.worldManager.setShiftClockMinutes(SHIFT_START_MINUTES, true);
    this.weaponController.setAimMode(this.settingsUI.getAimMode());
    this.state.aimMode = this.settingsUI.getAimMode();
    this.applyAudioSettings(this.settingsUI.getAudioState());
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
    this.achievements = new AchievementManager(this.eventBus);
    this.achievementToast = new AchievementToastUI(hudRoot, this.eventBus);
    this.minimap = new MinimapUI(hudRoot);
    this.worldMap = new WorldMapUI(hudRoot, () => this.closeMapPanel());
    this.missionsPanel = new MissionsPanelUI(hudRoot, this.missionManager, () => this.closeMissionsPanel());
    this.touchControls = new TouchControlsUI(hudRoot, this.input);
    this.mainMenu = new MainMenuUI(hudRoot, {
      onNewGame: () => this.startNewGame(),
      onContinue: () => this.continueFromMenu(),
      onMissions: () => this.openMissionsPanel(),
      onCollection: () => this.openInventory(),
      onSettings: () => {
        this.suspendMenuForOverlay();
        this.settingsUI.openModal();
        this.syncOverlayState();
      },
    });
    this.pauseMenu = new PauseMenuUI(hudRoot, {
      onResume: () => this.closePauseMenu(),
      onMissions: () => this.openMissionsPanel(),
      onInventory: () => this.openInventory(),
      onMap: () => this.openMapPanel(),
      onSettings: () => {
        this.pauseReturn = true;
        this.pauseMenu.hide();
        this.settingsUI.openModal();
        this.syncOverlayState();
      },
      onMainMenu: () => this.returnToMainMenu(),
    });
    this.applyGraphicsQuality(this.state.graphicsQuality);

    this.bindEvents();
    window.addEventListener('resize', this.handleResize);
    window.addEventListener('pagehide', this.handlePageHide);
    window.addEventListener('pointerdown', this.handleAudioUnlock);
    window.addEventListener('click', this.handleAudioUnlock);
    window.addEventListener('keydown', this.handleAudioUnlock);
    window.addEventListener('touchstart', this.handleAudioUnlock);

    // Initial sync so first frame renders properly
    this.syncVisuals(0);
  }

  /**
   * Tie the HUD clock and daylight to the mission's shift-clock slot
   * (06:00-17:00; dusk only from 16:30). Never elapsed real minutes.
   */
  private applyShiftClock(missionId: string | null, immediate = false): void {
    const minutes = getMissionClockMinutes(missionId, this.missionManager.getStatus());
    this.state.shiftClockText = formatShiftClock(minutes);
    this.worldManager.setShiftClockMinutes(minutes, immediate);
  }

  private handleClockIn(): void {
    this.handleAudioUnlock();
    sfx.playShiftClockIn();
    if (this.pendingFreshStartBriefing) {
      this.pendingFreshStartBriefing = false;
      this.sessionActive = true;
      this.missionManager.startCampaign(0);
      this.phone.deliverFriendsMilestone('shift-start');
      this.persistCampaignState();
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
    this.achievements.setPersistenceEnabled(!this.isQaSession);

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
      if (Number.isInteger(qaMissionRaw) && qaMissionRaw >= 0 && qaMissionRaw <= 9) {
        const targetId = `mission-0${qaMissionRaw}`;
        const idx = CAMPAIGN_MISSIONS.findIndex((m) => m.id === targetId);
        if (idx >= 0) return idx;
      }
      return 0;
    };
    const startIdx = resolveQaIndex();

    const autoStart =
      typeof sessionStorage !== 'undefined' && sessionStorage.getItem(AUTOSTART_KEY) === '1';
    if (autoStart) {
      sessionStorage.removeItem(AUTOSTART_KEY);
    }

    if (this.isQaSession) {
      this.sessionActive = true;
      if (qaMissionRaw === 1 || qaMissionRaw === 2) {
        this.missionManager.startCampaign(0);
        this.launchTestMissionById(`mission-0${qaMissionRaw}`);
      } else {
        this.missionManager.startCampaign(startIdx, startObjIdx);
        if (this.missionManager.getActiveMission()?.id === 'mission-09') {
          const m9Spawn = MISSION_TEST_CATALOG.find((e) => e.id === 'mission-09')?.spawn;
          if (m9Spawn) {
            this.playerController.position.copy(m9Spawn.position);
            this.playerController.facingYaw = m9Spawn.facingYaw;
          }
        }
      }
      this.phone.deliverFriendsMilestone('shift-start');
    } else if (autoStart) {
      // Fresh shift from Main Menu NEW GAME: show diegetic Shift Punch-Card before starting Mission 1.
      this.sessionActive = true;
      this.pendingFreshStartBriefing = true;
      this.applyShiftClock(null, true);
      this.onboardingUI.show({
        isSavedShift: false,
        missionOrdinal: 1,
        missionTitle: null,
        shiftClockText: formatShiftClock(SHIFT_START_MINUTES),
      });
    } else {
      this.sessionActive = false;
      const saved = this.saveManager.load();
      if (saved && this.missionManager.restoreSaveState(saved)) {
        this.parkingIntroSystem.restoreStoppedIds(
          (saved.campaignRevision ?? 1) < 2 && saved.activeMissionId === 'mission-00'
            ? []
            : (saved.m0StoppedSuspects ?? []),
        );
        this.breachSystem.restoreNeutralizedIds(saved.m8NeutralizedIntruders ?? []);
        const snap = this.missionManager.getSnapshot();
        this.applyShiftClock(snap.missionId, true);
        // World pickups (perfumes, watches, keycard, ...) used to vanish on
        // reload — only mission rewards and beers were persisted. Restore
        // the full collected set and hide the world props again. Old saves
        // have no collectedIds; their reward items were already granted by
        // restoreSaveState, so leave those untouched.
        if (saved.collectedIds) {
          this.collectibles.restoreCollectedIds(saved.collectedIds);
          this.collectionProps.syncWithCollectibles(this.collectibles);
          this.state.collectedItems = this.collectibles.getCollectedIds();
          this.syncCollectionProgress();
        }
      }
      this.mainMenu.show(Boolean(saved));
      this.stageMenuKfir();
      this.worldManager.setTimeOfDay('night', true);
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
    if (
      qaM6 ||
      qaStair ||
      qaMor ||
      qaDavid ||
      qaLior ||
      qaSteak ||
      qaF3 ||
      qaCar ||
      this.missionManager.getActiveMission()?.id === 'mission-09'
    ) {
      this.playerController.update(0.016, IDLE_INPUT, this.thirdPersonCamera.getYaw());
      this.thirdPersonCamera.update(10, this.playerController.position, IDLE_INPUT);
      this.syncVisuals(0);
    }
    this.updateContextualTutorialHint();
    if (this.sessionActive) {
      this.phone.deliverFriendsMilestone('shift-start');
    }
    if (this.sessionActive && this.missionManager.getStatus() === 'ending') {
      this.beginHomeSweetHomeEnding();
    }
    this.syncOverlayState();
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
    window.removeEventListener('pagehide', this.handlePageHide);
    window.removeEventListener('pointerdown', this.handleAudioUnlock);
    window.removeEventListener('click', this.handleAudioUnlock);
    window.removeEventListener('keydown', this.handleAudioUnlock);
    window.removeEventListener('touchstart', this.handleAudioUnlock);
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
    this.achievementToast.dispose();
    this.mainMenu.dispose();
    this.pauseMenu.dispose();
    this.minimap.dispose();
    this.worldMap.dispose();
    this.missionsPanel.dispose();
    this.touchControls.dispose();
    this.assets.dispose();
    this.atmosphereParticles.dispose();
    this.vignetteOverlay.remove();
    this.environmentTexture?.dispose();
    this.eventBus.clear();
    this.renderer.dispose();
  }

  private bindEvents(): void {
    this.eventBus.on('graphics:changed', ({ quality }) => {
      this.setGraphicsQuality(quality);
    });

    this.eventBus.on('aimMode:changed', ({ mode }) => {
      this.state.aimMode = mode;
      this.weaponController.setAimMode(mode);
      this.input.setLaptopAimActive(this.weaponController.isAiming());
    });

    this.eventBus.on('audio:changed', (state) => {
      this.applyAudioSettings(state);
      this.handleAudioUnlock();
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
      this.cinematicController.stopAll();
      this.dialogue.close();
      this.computer.close();
      this.phone.closePhone(true);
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
      this.policePickupSystem.clearArrivalHistory();
      this.collectionProps.resetFridgeItems();
      this.policePickupSystem.reset();
      this.parkingIntroSystem.reset();
      this.breachSystem.reset();
      this.controlRoomUnlockedOutsideTimer = 0;
      this.controlRoomDoor.resetToDefaultSecurityState(true);
      this.playerController.setSeated(false);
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
      this.collectionProps.syncWithCollectibles(this.collectibles);
      const tier =
        id === 'keycard-spare'
          ? 'gear'
          : id === 'perfume-armani-code'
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
      this.evaluateAchievements();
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
      if (this.state.activeOverlay === 'none' && !this.isGameplayShortcutBlocked()) {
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
      this.policePickupSystem.handleScriptEvent(eventId);
      if (eventId === 'fridge_stella_placed') {
        this.missionManager.notifyInteract('fridge-put-stella');
      }
      if (eventId === 'm9_start_ending') {
        if (!this.sessionActive) return;
        this.cinematicController.triggerFadeFromBlack(0.45, 0.1);
        this.beginHomeSweetHomeEnding();
      }
    });

    this.eventBus.on('mission:stateChanged', (snap) => {
      this.state.activeMissionId = snap.missionId;
      this.state.activeMissionNumber = snap.missionNumber;
      this.state.activeCampaignOrdinal = snap.campaignOrdinal;
      this.state.activeMissionTitle = snap.title;
      this.state.activeObjectiveTitle = snap.objectiveTitle;
      this.state.completedMissions = snap.completedMissions;
      this.state.missionTestingMode = snap.testingMode;
      this.state.activeTestActivityId = snap.testingActivityId;
      this.applyShiftClock(snap.missionId);
      const activeObjId = this.missionManager.getActiveObjective()?.id;
      if (
        (snap.missionId === 'mission-00' && activeObjId === 'm0-stop-suspects') ||
        (snap.missionId !== null && snap.missionId !== 'mission-00')
      ) {
        this.state.weaponHintUnlocked = true;
      }
      this.collectionProps.syncWithCollectibles(this.collectibles);
      // Stella put in the fridge before the objective came up still counts.
      if (
        activeObjId === 'm11-put-stella-fridge' &&
        this.collectionProps.getSecretBeerFridge()?.hasItem('stella')
      ) {
        this.missionManager.notifyInteract('fridge-put-stella');
      }
      this.objectiveMarker.setTarget(this.missionManager.getCurrentMarkerPosition());
      this.syncLiorPin();
      this.syncOverlayState();
      this.updateContextualTutorialHint();
      this.evaluateAchievements();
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

    this.eventBus.on('dialogue:changed', ({ active, index, speaker, channel }) => {
      if (active && index === 0) {
        this.lastDialogueKeyAdvanceMs = performance.now();
        this.playerController.velocity.set(0, 0, 0);
        this.playerController.setScriptedHorizontalSpeed(0);
        if (!this.playerController.isSeated()) {
          this.playerController.animState = 'idle';
        }
        const clearance = this.getActiveDialogueClearance();
        if (clearance) {
          this.customerAI.clearBystandersFromDialogue(clearance);
          for (const npc of this.npcs) {
            npc.clearFromDialogueZone(clearance);
          }
        }
      }
      if (active && !this.onboardingUI.isOpen()) {
        void speaker;
        sfx.playDialogueBlip(channel === 'radio');
      }
    });

    this.eventBus.on('input:confirm', () => {
      if (this.computer.isOpen() && this.liorCctvReplay.isActive()) {
        this.finishLiorCctvReplay();
        return;
      }
      if (this.phone.getActiveCall()) return;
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
      if (this.footballMiniGame.isChoosingOpponent()) {
        const opponent = FOOTBALL_OPPONENTS[index];
        if (opponent) {
          sfx.playUiTick();
          this.footballMiniGame.startMatch(opponent.id);
        }
        return;
      }
      const choices = this.dialogue.getCurrentLine()?.choices;
      if (choices?.length && choices[index]) {
        sfx.playUiTick();
        this.dialogue.choose(choices[index].id);
        return;
      }
      if (this.computer.isOpen() && index >= 0 && index < SECURITY_CAMERA_FEEDS.length) {
        sfx.playUiTick();
        this.computer.selectCamera(index);
      }
    });

    this.eventBus.on('input:cctvZoomIn', () => {
      if (this.computer.isOpen()) {
        this.computer.zoomIn();
      }
    });

    this.eventBus.on('input:cctvZoomOut', () => {
      if (this.computer.isOpen()) {
        this.computer.zoomOut();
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
      if (this.restroomEasterEgg.getStallState() === 'occupied') {
        this.restroomEasterEgg.requestExit();
        return;
      }
      if (this.cinematicController.isCutsceneActive()) {
        this.cinematicController.skipOrAdvance();
        return;
      }
      if (this.policePickupSystem.isActive() && !this.dialogue.isActive()) {
        this.policePickupSystem.skip();
        return;
      }
      if (this.computer.isOpen() && this.liorCctvReplay.isActive()) {
        this.finishLiorCctvReplay();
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
          if (
            this.footballMiniGame.kick(
              this.playerController.position,
              this.thirdPersonCamera.getGazeRay().direction,
            )
          ) {
            this.thirdPersonCamera.addImpulse(0.045, 0);
            sfx.playBallKick();
          }
        } else if (
          this.footballMiniGame.canFreeplayKick(this.playerController.position) &&
          this.interactions.getActiveTarget()?.id !== 'm6-start-match'
        ) {
          if (
            this.footballMiniGame.kick(
              this.playerController.position,
              this.thirdPersonCamera.getGazeRay().direction,
            )
          ) {
            this.thirdPersonCamera.addImpulse(0.045, 0);
            sfx.playBallKick();
          }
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
      if (this.steakMiniGame.isActive() || this.footballMiniGame.isChoosingOpponent()) {
        return;
      }
      if (
        this.state.activeOverlay !== 'none' ||
        this.dialogue.isActive() ||
        this.vehicleManager.isInVehicle() ||
        this.playerController.isSeated() ||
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
        this.playerController.isSeated() ||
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

    this.eventBus.on('input:shoulderSwap', () => {
      if (
        this.state.activeOverlay !== 'none' ||
        this.dialogue.isActive() ||
        this.vehicleManager.isInVehicle() ||
        this.playerController.isSeated() ||
        this.footballMiniGame.isMatchActive()
      ) {
        return;
      }
      if (!this.weaponController.isDrawn()) return;
      this.thirdPersonCamera.toggleShoulderSide();
      sfx.playUiTick();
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
        this.playerController.isSeated() ||
        this.footballMiniGame.isMatchActive()
      ) {
        return;
      }
      if (this.weaponController.tryReload()) {
        sfx.playReloadRack();
      }
    });

    this.eventBus.on('input:steakKey', ({ code }) => {
      if (
        code === 'Space' &&
        this.restroomEasterEgg.getStallState() === 'occupied'
      ) {
        this.restroomEasterEgg.requestExit();
        return;
      }
      if (!this.steakMiniGame.isActive()) return;
      if (code === 'Space') {
        this.steakMiniGame.removeFromHeat();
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
        this.playerController.isSeated() ||
        this.footballMiniGame.isMatchActive()
      ) {
        return;
      }
      if (!this.weaponController.isDrawn()) return;
      if (this.weaponController.tryFire()) {
        this.recentWeaponFireTimer = 0.55;
        sfx.playGunshot();
        this.weaponModel.triggerMuzzleFlash();
        this.thirdPersonCamera.addImpulse(0.08, 0.015);
        const gaze = this.thirdPersonCamera.getGazeRay();
        const muzzlePos = this.weaponModel.getMuzzleWorldPosition();
        const playerRef = this.playerController.position
          .clone()
          .setY(this.playerController.position.y + 1.35);
        const minHitDist = Math.max(
          0.25,
          playerRef.sub(gaze.origin).dot(gaze.direction) - 0.15,
        );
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
          55,
          minHitDist,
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
      if (this.onboardingUI.isOpen() || this.isGameplayShortcutBlocked()) return;
      this.collectionUI.close();
      this.settingsUI.close();
      this.phone.toggle();
      sfx.playUiTick();
    });

    this.eventBus.on('input:phoneAnswer', () => {
      const call = this.phone.getActiveCall();
      if (!call) return;
      if (call.status === 'ringing') this.phone.answerCall();
      else this.phone.endCall();
    });

    this.eventBus.on('input:phoneDecline', () => {
      if (this.phone.getActiveCall()?.status === 'ringing') {
        this.phone.declineCall();
      }
    });

    this.eventBus.on('input:collection', () => {
      if (this.onboardingUI.isOpen() || this.isGameplayShortcutBlocked()) {
        return;
      }
      this.phone.closePhone();
      this.settingsUI.close();
      this.collectionUI.toggle();
      sfx.playUiTick();
    });

    this.eventBus.on('input:settings', () => {
      if (this.onboardingUI.isOpen() || this.isGameplayShortcutBlocked()) {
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
        return;
      }
      if (this.restroomEasterEgg.getStallState() === 'occupied') {
        this.restroomEasterEgg.requestExit();
        return;
      }
      if (this.restroomEasterEgg.isStallCameraActive() || this.restroomEasterEgg.isPostExitSequenceActive()) {
        if (this.dialogue.isActive()) {
          this.dialogue.close();
        }
        return;
      }
      if (this.cinematicController.isCutsceneActive()) {
        this.cinematicController.skipOrAdvance();
        return;
      }
      if (this.policePickupSystem.isActive() && !this.dialogue.isActive()) {
        this.policePickupSystem.skip();
        return;
      }
      if (this.homeEnding.isActive()) {
        if (
          this.homeEnding.isHoldingTheEnd() &&
          this.missionManager.getStatus() === 'campaign_complete'
        ) {
          this.homeEnding.dismiss();
          this.returnToMainMenu();
        }
        return;
      } else if (this.steakMiniGame.isActive()) {
        this.steakMiniGame.leave();
      } else if (this.footballMiniGame.isChoosingOpponent()) {
        this.footballMiniGame.cancelOpponentChoice();
      } else if (this.dialogue.isActive()) {
        this.dialogue.close();
      } else if (this.computer.isOpen()) {
        this.computer.close();
      } else if (this.settingsUI.isOpen()) {
        this.settingsUI.close();
      } else if (this.collectionUI.isOpen()) {
        this.collectionUI.close();
      } else if (this.worldMap.isOpen()) {
        this.closeMapPanel();
      } else if (this.missionsPanel.isOpen()) {
        this.closeMissionsPanel();
      } else if (this.phone.isOpen()) {
        this.phone.closePhone();
      } else if (this.state.debugVisible) {
        this.state.debugVisible = false;
      } else if (this.pauseMenu.isVisible()) {
        this.closePauseMenu();
      } else if (this.sessionActive && !this.mainMenu.isVisible()) {
        sfx.playUiTick();
        this.openPauseMenu();
      }
    });

    this.eventBus.on('input:pause', () => {
      if (
        !this.sessionActive ||
        this.mainMenu.isVisible() ||
        this.onboardingUI.isOpen() ||
        this.isGameplayShortcutBlocked()
      ) {
        return;
      }
      if (this.pauseMenu.isVisible()) this.closePauseMenu();
      else this.openPauseMenu();
    });

    this.eventBus.on('input:map', () => {
      if (
        !this.sessionActive ||
        this.mainMenu.isVisible() ||
        this.onboardingUI.isOpen() ||
        this.isGameplayShortcutBlocked()
      ) {
        return;
      }
      if (this.worldMap.isOpen()) this.closeMapPanel();
      else this.openMapPanel();
    });

    this.eventBus.on('input:inventory', () => {
      if (!this.sessionActive || this.onboardingUI.isOpen() || this.isGameplayShortcutBlocked()) {
        return;
      }
      if (this.collectionUI.isOpen()) {
        this.collectionUI.close();
        this.syncOverlayState();
        return;
      }
      this.openInventory();
    });

    this.eventBus.on('football:stateChanged', (snap) => {
      this.achievements.noteFootballGoals(snap.kfirScore);
    });

    this.eventBus.on('steak:stateChanged', (snap) => {
      if (snap.flips > this.lastSteakFlips) {
        sfx.playSteakFlip();
      }
      if (snap.phase === 'result' && this.lastSteakPhase !== 'result') {
        sfx.playSteakServe(Boolean(snap.won));
      }
      this.lastSteakFlips = snap.flips;
      this.lastSteakPhase = snap.phase;
      this.achievements.noteSteakResult(snap.won, snap.reasonKey);
      if (snap.won && !this.cinematicController.isCutsceneActive()) {
        this.cinematicController.startSteakEatingCutscene(undefined, () => {
          if (this.steakMiniGame.isActive()) {
            this.steakMiniGame.leave();
          }
          this.syncOverlayState();
        });
      } else if (!snap.visible && !this.cinematicController.isCutsceneActive()) {
        this.thirdPersonCamera.beginSmoothReturn(undefined, 0.55);
      }
      this.syncOverlayState();
    });

    this.eventBus.on('cinematic:stateChanged', () => {
      this.syncOverlayState();
    });

    this.eventBus.on('restroom:autoWashHands', () => {
      if (!this.restroomEasterEgg.isPlayerMoving()) {
        this.playerController.facingYaw = Math.PI;
        this.playerController.velocity.set(0, 0, 0);
        sfx.playWaterWash();
      }
      this.syncOverlayState();
    });

    this.eventBus.on('restroom:stallEntered', () => {
      sfx.playQuickReverbFart();
      this.syncOverlayState();
    });
    this.eventBus.on('restroom:fartEcho', () => {
      // Camera is on the store POV now: the fart echoes back from afar
      // and everyone stops and turns their head toward the restrooms.
      sfx.playDistantFartEcho();
      this.customerAI.triggerFartShock(FART_SHOCK_TOTAL_SEC - FART_ECHO_AT_SEC + 0.4);
      this.syncOverlayState();
    });
    this.eventBus.on('restroom:stallExited', () => this.syncOverlayState());
    this.eventBus.on('restroom:postExitFresheningComplete', () => this.syncOverlayState());

    this.eventBus.on('dialogue:changed', ({ active }) => {
      if (active && this.computer.isOpen()) {
        this.computer.close();
      }
      this.syncOverlayState();
    });
    this.eventBus.on('computer:changed', ({ open, activeCam, reason }) => {
      // Thieves are hidden in the lot until the CCTV check, but visible on
      // the camera feed itself while the terminal is open.
      this.parkingIntroSystem.setCctvPreviewActive(open);
      if (open && reason === 'open') {
        this.seatKfirAtCctv();
      } else if (!open) {
        this.standKfirFromCctv();
      }
      if (!open) {
        // Closing mid-replay cancels it without completing the objective;
        // reopening CAM 02 simply rewinds and plays it again.
        this.cancelLiorCctvReplay();
      } else if (reason !== 'zoom') {
        this.shownCctvTip = true;
        this.handleCctvCameraViewed(activeCam);
      }
      this.syncOverlayState();
    });
    this.eventBus.on('phone:changed', ({ unreadCount }) => {
      if (unreadCount > this.lastPhoneUnread && !this.onboardingUI.isOpen()) {
        sfx.playPhonePing();
      }
      this.lastPhoneUnread = unreadCount;
      this.state.unreadMessages = unreadCount;
      // Persist phone-driven story state (e.g. answering Shiran) promptly.
      this.persistCampaignState();
      this.syncOverlayState();
    });
    this.eventBus.on('phone:callChanged', () => this.syncOverlayState());
  }

  private isGameplayShortcutBlocked(): boolean {
    return (
      this.dialogue.isActive() ||
      this.computer.isOpen() ||
      this.cinematicController.isCutsceneActive() ||
      this.policePickupSystem.isActive() ||
      this.steakMiniGame.isActive() ||
      this.restroomEasterEgg.isStallCameraActive() ||
      this.restroomEasterEgg.isPostExitSequenceActive() ||
      this.homeEnding.isActive() ||
      this.missionManager.getStatus() === 'completed_screen'
    );
  }

  /** Sit Kfir in his Station A executive chair facing the CCTV wall. */
  private seatKfirAtCctv(): void {
    if (this.cctvSeated || this.vehicleManager.isInVehicle()) return;
    this.cctvSeated = true;
    this.collision.setColliderEnabled('ctrl-chair-a', false);
    this.playerController.setSeated(true, new THREE.Vector3(-1.05, 0, -2.55), Math.PI);
    this.thirdPersonCamera.snapBehind(Math.PI);
  }

  /** Stand back up behind the chair when the terminal closes. */
  private standKfirFromCctv(): void {
    if (!this.cctvSeated) return;
    this.cctvSeated = false;
    this.playerController.setSeated(false);
    // Step clear of the chair before its collider comes back, so the
    // chair never shoves Kfir on exit.
    this.playerController.position.set(-1.05, 0, -1.45);
    this.playerController.facingYaw = Math.PI;
    this.playerController.velocity.set(0, 0, 0);
    this.collision.setColliderEnabled('ctrl-chair-a', true);
  }

  /**
   * A camera feed was opened/selected on the terminal. Normally that counts
   * as inspecting it immediately — except CAM 02 during Lior's CCTV check,
   * which first rewinds and replays the break-in; the objective completes
   * when the replay finishes or is skipped.
   */
  private handleCctvCameraViewed(activeCam: number): void {
    const isLiorCctvCheck =
      this.missionManager.getActiveMission()?.id === 'mission-00' &&
      this.missionManager.getStatus() === 'active' &&
      this.missionManager.getActiveObjective()?.id === 'm0-check-cctv' &&
      activeCam === 1;
    if (isLiorCctvCheck) {
      if (!this.liorCctvReplay.isActive()) {
        this.computer.resetZoom();
        this.parkingIntroSystem.setCctvReplayActive(true);
        this.liorCctvReplay.start(this.getShiftClockSeconds());
        sfx.playCctvRewind();
        this.syncLiorCctvReplayUi();
      }
      return;
    }
    // Switching away mid-replay cancels it (no completion, no softlock).
    if (this.liorCctvReplay.isActive()) {
      this.cancelLiorCctvReplay();
    }
    this.missionManager.notifyCameraInspected(activeCam);
  }

  /** Replay finished or was skipped: now the CCTV check counts. */
  private finishLiorCctvReplay(): void {
    if (!this.liorCctvReplay.isActive()) return;
    this.liorCctvReplay.skip();
    this.parkingIntroSystem.setCctvReplayActive(false);
    this.interactionUI.setCctvReplayUi(null);
    this.missionManager.notifyCameraInspected(1);
  }

  private cancelLiorCctvReplay(): void {
    if (!this.liorCctvReplay.isActive()) return;
    this.liorCctvReplay.cancel();
    this.parkingIntroSystem.setCctvReplayActive(false);
    this.interactionUI.setCctvReplayUi(null);
  }

  private syncLiorCctvReplayUi(): void {
    const phase = this.liorCctvReplay.getPhase();
    if (phase !== 'rewinding' && phase !== 'playing') {
      this.interactionUI.setCctvReplayUi(null);
      return;
    }
    this.interactionUI.setCctvReplayUi({
      phase,
      progress: this.liorCctvReplay.getProgress(),
      captionKey: this.liorCctvReplay.getCaptionKey(),
      zoom: this.liorCctvReplay.getZoom(),
    });
  }

  /** Current shift-clock time in seconds (06:00-17:00 mission schedule). */
  private getShiftClockSeconds(): number {
    const minutes = getMissionClockMinutes(
      this.missionManager.getActiveMission()?.id ?? this.missionManager.getSnapshot().missionId,
      this.missionManager.getStatus(),
    );
    return Math.min(SHIFT_END_MINUTES * 60, minutes * 60 + this.cctvClockElapsedSec);
  }

  private getActiveDialogueClearance(): DialogueClearanceZone | null {
    if (!this.dialogue.isActive()) return null;
    const state = this.dialogue.getState();
    const playerFloor = this.playerController.getFloorState().committedFloor;
    const playerPos = this.playerController.position.clone();
    const centers: THREE.Vector3[] = [playerPos];

    const targetKey = state.npcName.trim().toUpperCase();
    let activeSpeakerId: string | undefined;
    let activeSpeakerName: string | undefined;

    if (targetKey) {
      const matchedNpc = this.npcs.find(
        (npc) =>
          npc.getNpcName().toUpperCase() === targetKey ||
          npc.id.toUpperCase() === targetKey ||
          npc.getLocalizedName().toUpperCase() === targetKey,
      );
      if (matchedNpc) {
        activeSpeakerId = matchedNpc.id;
        activeSpeakerName = matchedNpc.getNpcName();
        if (matchedNpc.floor === playerFloor) {
          centers.push(matchedNpc.getWorldPosition().clone());
        }
      } else {
        const speakerTarget = this.dialogue.getSpeakerTarget(state.npcName);
        if (
          speakerTarget &&
          Math.abs(speakerTarget.position.y - playerPos.y) < 1.8 &&
          Math.hypot(
            speakerTarget.position.x - playerPos.x,
            speakerTarget.position.z - playerPos.z,
          ) < 10
        ) {
          activeSpeakerName = state.npcName;
          centers.push(speakerTarget.position.clone());
        }
      }
    }

    return {
      floor: playerFloor,
      centers,
      radius: DEFAULT_DIALOGUE_CLEARANCE_RADIUS,
      activeSpeakerId,
      activeSpeakerName,
    };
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
    this.restoreMenuIfNeeded();
    this.restorePauseIfNeeded();
    const onboardingOpen = this.onboardingUI.isOpen();
    this.state.onboardingActive = onboardingOpen;
    if (typeof document !== 'undefined') {
      document.body?.classList?.toggle('onboarding-active', onboardingOpen);
    }
    const endingActive = this.homeEnding.isActive() || this.missionManager.getStatus() === 'ending';
    this.phone.setUiSuppressed(endingActive);
    const nextOverlay =
      endingActive
        ? 'ending'
        : this.mainMenu.isVisible()
          ? this.settingsUI.isOpen()
            ? 'settings'
            : this.collectionUI.isOpen()
              ? 'collection'
              : this.missionsPanel.isOpen()
                ? 'missions'
                : 'menu'
          : onboardingOpen
            ? 'onboarding'
            : this.settingsUI.isOpen()
              ? 'settings'
              : this.collectionUI.isOpen()
                ? 'collection'
                : this.worldMap.isOpen()
                  ? 'map'
                  : this.missionsPanel.isOpen()
                    ? 'missions'
                    : this.pauseMenu.isVisible()
                      ? 'pause'
                      : this.missionManager.getStatus() === 'completed_screen'
                        ? 'mission_complete'
                        : this.cinematicController.isCutsceneActive() ||
                            this.policePickupSystem.isActive()
                          ? 'cutscene'
                          : this.steakMiniGame.isActive()
                            ? 'steak'
                            : this.dialogue.isActive()
                              ? 'dialogue'
                              : this.restroomEasterEgg.isStallCameraActive() ||
                                  this.restroomEasterEgg.isPostExitSequenceActive()
                                ? 'cutscene'
                                : this.computer.isOpen()
                                  ? 'computer'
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

    const playHudVisible =
      this.sessionActive &&
      nextOverlay !== 'ending' &&
      nextOverlay !== 'menu' &&
      nextOverlay !== 'pause';
    this.hud.setPlayHudVisible(playHudVisible || nextOverlay === 'pause');
    this.missionUI.setHudVisible(this.sessionActive && nextOverlay !== 'ending' && nextOverlay !== 'menu');
    this.minimap.setVisible(this.sessionActive && nextOverlay === 'none');
    this.touchControls.setVisible(
      this.sessionActive && nextOverlay === 'none' && this.touchControls.isVisible()
        ? true
        : this.sessionActive && nextOverlay === 'none' && this.shouldShowTouchControls(),
    );
    this.touchControls.setInVehicle(this.vehicleManager.isInVehicle());
    this.hudRoot.classList.toggle('cinematic-ending', nextOverlay === 'ending');
    this.hudRoot.classList.toggle('menu-open', nextOverlay === 'menu' || this.mainMenu.isVisible());
    this.hudRoot.classList.toggle('touch-active', this.touchControls.isVisible());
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
    this.atmosphereParticles.setCount(preset.atmosphereParticles);
    this.scene.environmentIntensity = preset.environmentIntensity;
    this.vignetteOverlay.style.opacity = String(preset.vignetteOpacity);
  }

  private loop = (now: number): void => {
    if (this.disposed) return;
    this.rafId = requestAnimationFrame(this.loop);

    // Clamp both ways: a first-frame rAF timestamp behind performance.now()
    // would otherwise feed a large negative dt into every damp/accumulator.
    const rawDt = Math.max(0, Math.min((now - this.lastTime) / 1000, MAX_FRAME_DELTA));
    this.lastTime = now;

    this.fpsSamples += 1;
    this.fpsTimer += rawDt;
    if (this.fpsTimer >= 0.4) {
      this.state.fps = this.fpsSamples / this.fpsTimer;
      this.fpsSamples = 0;
      this.fpsTimer = 0;
    }

    const controlsActive = this.sessionActive && this.state.activeOverlay === 'none';
    const worldFrozen = this.isWorldFrozen();
    if (controlsActive) {
      this.timeScale.update(rawDt);
    }
    const worldScale = worldFrozen ? 0 : this.timeScale.getWorldScale();
    const playerScale = worldFrozen ? 0 : this.timeScale.getPlayerScale();

    if (!worldFrozen) {
      this.accumulator += rawDt;
    }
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
      if (this.sessionActive && !this.mainMenu.isVisible()) {
        this.policePickupSystem.update(worldDt);
      }
      this.roadTraffic.update(
        worldDt,
        this.vehicleManager.getActiveVehicle()?.position ?? this.playerController.position,
        this.worldManager.dayNight.getNightFactor(),
      );
      // Omer stays put while Kfir comes to talk lunch (mission-07 opener).
      this.staffingSystem.setPaused(
        this.missionManager.getActiveMission()?.id === 'mission-07' &&
          this.missionManager.getActiveObjective()?.id === 'm7-hungry-omer',
      );
      this.staffingSystem.update(worldDt);
      this.woltBridge.update(
        worldDt,
        this.playerController.position,
        this.thirdPersonCamera.getYaw(),
      );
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
        this.playerController.isSeated() ||
        this.footballMiniGame.isMatchActive() ||
        this.steakMiniGame.isActive()
      ) {
        this.weaponController.forceHolster();
      }
      this.weaponController.update(worldDt);
      this.weaponModel.update(worldDt);
      this.hitscan.update(worldDt);
      if (this.recentWeaponFireTimer > 0) {
        this.recentWeaponFireTimer = Math.max(0, this.recentWeaponFireTimer - worldDt);
      }
      this.input.setLaptopAimActive(this.weaponController.isAiming());

      if (this.cinematicController.isCutsceneActive()) {
        this.cinematicController.update(worldDt);
      } else {
        // Keep fade-to-black curtain running smoothly even after a cutscene ends
        if (this.cinematicController.isFadeActive()) { // never gate fade on dialogue: froze ending black
          this.cinematicController.updateFade(worldDt);
        }
        if (this.homeEnding.isActive()) {
          this.homeEnding.update(worldDt);
          this.playerAnimation.update(worldDt, 'idle', 0, {
            drawn: false,
            aiming: false,
            reloading: false,
            recoil: 0,
            pitch: 0,
          });
          this.homeEnding.applyHeldPoses();
          const pose = this.homeEnding.getCameraPose();
          this.thirdPersonCamera.applyCinematic(pose.position, pose.lookAt);
        } else if (!this.sessionActive || this.mainMenu.isVisible()) {
          this.applyMenuCamera();
        } else if (this.vehicleManager.isInVehicle()) {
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
          const weaponDrawn = this.weaponController.isDrawn();
          const aimFaceYaw =
            isAiming ||
            this.weaponController.getState() === 'firing' ||
            (weaponDrawn && this.recentWeaponFireTimer > 0)
              ? this.thirdPersonCamera.getYaw() + Math.PI
              : undefined;
          this.vehicleManager.updateIdle(worldDt);
          if (this.steakMiniGame.isActive()) {
            this.thirdPersonCamera.focusStation(rawDt, this.steakMiniGame.getStationPosition());
          } else if (this.restroomEasterEgg.isStallCameraActive()) {
            if (this.restroomEasterEgg.isStallCameraReturning()) {
              this.thirdPersonCamera.smoothToFollow(
                playerDt,
                this.playerController.position,
                IDLE_INPUT,
              );
            } else {
              const pose = this.restroomEasterEgg.getStallCameraPose();
              this.thirdPersonCamera.smoothCinematic(playerDt, pose.position, pose.lookAt);
            }
            this.playerController.velocity.set(0, 0, 0);
            this.playerController.facingYaw = this.restroomEasterEgg.getPlayerFacingYaw();
            this.playerController.animState = this.restroomEasterEgg.isPlayerMoving() ? 'walk' : 'idle';
          } else if (this.restroomEasterEgg.isPostExitSequenceActive()) {
            this.playerController.velocity.set(0, 0, 0);
            this.playerController.facingYaw = this.restroomEasterEgg.getPlayerFacingYaw();
            this.playerController.animState = this.restroomEasterEgg.isPlayerMoving() ? 'walk' : 'idle';
            if (this.restroomEasterEgg.isPostExitDialoguePhase() && this.dialogue.isActive()) {
              const curLine = this.dialogue.getCurrentLine();
              if (curLine && isKfirSpeaker(curLine.speaker, curLine.speakerKey)) {
                const pose = this.restroomEasterEgg.getPostExitCameraPose();
                this.thirdPersonCamera.smoothCinematic(playerDt, pose.position, pose.lookAt);
                this.dialogue.update(worldDt);
              } else {
                this.cinematicController.update(worldDt);
              }
            } else {
              const pose = this.restroomEasterEgg.getPostExitCameraPose();
              this.thirdPersonCamera.smoothCinematic(playerDt, pose.position, pose.lookAt);
            }
          } else if (this.policePickupSystem.isActive()) {
            // Arrest cutscene camera: anchor-framed on the police car /
            // officer / thieves (not locked on Kfir's back), with a clamped
            // mouse-drag look offset. Officer dialogue still advances, but
            // its per-speaker camera does not fight the cutscene framing.
            this.playerController.velocity.set(0, 0, 0);
            if (firstStep) {
              const look = this.input.getInputState();
              this.policeLookYaw = THREE.MathUtils.clamp(
                this.policeLookYaw - look.lookDeltaX * 0.0035,
                -0.55,
                0.55,
              );
              this.policeLookPitch = THREE.MathUtils.clamp(
                this.policeLookPitch - look.lookDeltaY * 0.0035,
                -0.3,
                0.3,
              );
            }
            if (this.dialogue.isActive()) this.dialogue.update(worldDt);
            const pose = this.policePickupSystem.getCameraPose(
              this.policeLookYaw,
              this.policeLookPitch,
            );
            this.thirdPersonCamera.smoothCinematic(worldDt, pose.position, pose.lookAt, 2.4);
          } else if (this.dialogue.isActive()) {
            this.cinematicController.update(worldDt);
          } else {
            // Apply look input before player movement so aimFaceYaw & wish direction use this frame's yaw
            this.thirdPersonCamera.applyLookDelta(inputState.lookDeltaX, inputState.lookDeltaY);
            const resolvedAimYaw =
              isAiming ||
              this.weaponController.getState() === 'firing' ||
              (weaponDrawn && this.recentWeaponFireTimer > 0)
                ? this.thirdPersonCamera.getYaw() + Math.PI
                : aimFaceYaw;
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
              resolvedAimYaw,
              isAiming,
            );
            if (!this.wasGrounded && this.playerController.grounded) {
              this.thirdPersonCamera.addImpulse(0.025, -0.008);
              sfx.playJumpLand();
            }
            this.wasGrounded = this.playerController.grounded;
            const isSprinting = this.playerController.animState === 'sprint';
            this.thirdPersonCamera.update(
              PHYSICS_STEP,
              this.playerController.position,
              { ...inputState, lookDeltaX: 0, lookDeltaY: 0 },
              isAiming,
              isSprinting,
              weaponDrawn,
            );
          }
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
            this.weaponController.isDrawn(),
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

    const policeActiveNow = this.policePickupSystem.isActive();
    if (this.wasPolicePickupActive && !policeActiveNow && this.sessionActive) {
      // Cutscene ended/skipped: glide back behind Kfir instead of snapping.
      this.policeLookYaw = 0;
      this.policeLookPitch = 0;
      if (!this.dialogue.isActive()) {
        this.thirdPersonCamera.beginSmoothReturn(this.playerController.facingYaw, 0.7);
      }
    }
    this.wasPolicePickupActive = policeActiveNow;

    const npcDt = worldFrozen ? 0 : rawDt * worldScale;
    this.syncLiorPin();
    const dialogueClearance = this.getActiveDialogueClearance();
    for (const npc of this.npcs) {
      npc.update(npcDt, this.playerController.position, this.npcs, dialogueClearance);
    }

    this.customerAI.update(
      npcDt,
      focusPos,
      playerFloor?.committedFloor ?? 1,
      this.npcs,
      dialogueClearance,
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
      const prevStallCamera =
        this.restroomEasterEgg.isStallCameraActive() ||
        this.restroomEasterEgg.isPostExitSequenceActive();
      this.restroomEasterEgg.update(
        this.playerController.position,
        playerFloor?.committedFloor ?? 1,
        rawDt,
      );
      const nextStallCamera =
        this.restroomEasterEgg.isStallCameraActive() ||
        this.restroomEasterEgg.isPostExitSequenceActive();
      if (prevStallCamera !== nextStallCamera) {
        this.syncOverlayState();
      }
      // No exit prompt during the shock cutaway: exit is held until it lands.
      const isStallOccupied =
        this.restroomEasterEgg.getStallState() === 'occupied' &&
        !this.restroomEasterEgg.isFartShockActive();
      if (isStallOccupied) {
        this.eventBus.emit('interaction:promptChanged', {
          prompt: i18n.getLanguage() === 'he'
            ? '[E] צא מהתא'
            : '[E] Exit stall',
          targetId: 'restroom-usable-stall-door',
        });
      } else if (this.wasStallOccupied) {
        this.eventBus.emit('interaction:promptChanged', {
          prompt: null,
          targetId: null,
        });
      }
      this.wasStallOccupied = isStallOccupied;
      if (this.restroomEasterEgg.isStallCameraActive()) {
        this.playerController.facingYaw = this.restroomEasterEgg.getPlayerFacingYaw();
        this.playerController.animState = this.restroomEasterEgg.isPlayerMoving() ? 'walk' : 'idle';
        this.playerController.setScriptedHorizontalSpeed(
          this.restroomEasterEgg.getPlayerMotionSpeed(),
        );
      }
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
    if (this.vehicleManager.getActiveVehicle()?.id === 'car-kfir') {
      this.missionManager.notifyVehicleEntered('car-kfir');
    }
    this.missionManager.update(worldFrozen ? 0 : rawDt * worldScale, focusPos, playerFloor);
    this.phone.update(worldFrozen || this.homeEnding.isActive() ? 0 : rawDt);
    const hideWorldMarker =
      this.cinematicController.isCutsceneActive() ||
      this.restroomEasterEgg.isStallCameraActive() ||
      this.restroomEasterEgg.isPostExitSequenceActive() ||
      this.dialogue.isActive();
    this.objectiveMarker.setTarget(
      hideWorldMarker ? null : this.missionManager.getCurrentMarkerPosition(),
    );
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
        : this.clampTouchNavigation(
            this.objectiveMarker.computeScreenNav(
              this.thirdPersonCamera.camera,
              focusPos,
              this.container.clientWidth,
              this.container.clientHeight,
            ),
          ),
    );

    this.updateContextualTutorialHint();
    this.syncVisuals(worldFrozen ? 0 : rawDt * playerScale);
    this.worldManager.updateAtmosphere(worldFrozen ? 0 : rawDt, this.state.currentZone, this.scene);

    const cctvLights = this.hemiLight ? { hemi: this.hemiLight, sun: this.sunLight } : undefined;
    const isNight = this.worldManager.getTimeOfDay() === 'night';

    if (this.computer.isOpen()) {
      this.cctvClockElapsedSec += rawDt;
      let viewZoom = this.computer.getZoom();
      let viewFocus: THREE.Vector3 | null = null;
      let feedTimestampSec = this.getShiftClockSeconds();
      if (this.liorCctvReplay.isActive()) {
        // Watchdog: if the mission moved on underneath the replay (debug
        // restart, restore), drop it rather than leaking ghost thieves.
        const stillLiorCctvCheck =
          this.missionManager.getActiveMission()?.id === 'mission-00' &&
          this.missionManager.getActiveObjective()?.id === 'm0-check-cctv';
        if (!stillLiorCctvCheck) {
          this.cancelLiorCctvReplay();
        } else if (this.liorCctvReplay.update(rawDt)) {
          // Natural finish: completes the objective (dialogue closes the
          // terminal, handled by the isOpen re-check below).
          this.parkingIntroSystem.setCctvReplayActive(false);
          this.interactionUI.setCctvReplayUi(null);
          this.missionManager.notifyCameraInspected(1);
        } else {
          for (const beat of this.liorCctvReplay.consumeBeatEvents()) {
            if (beat === 'glass') sfx.playGlassSmash();
            else if (beat === 'bottle') sfx.playCollectPickup('standard');
            else sfx.playSecurityAlert();
          }
          this.syncLiorCctvReplayUi();
          // Auto-zoom onto the car/bottle; the player's own zoom multiplies.
          viewZoom = Math.min(6, this.liorCctvReplay.getZoom() * this.computer.getZoom());
          viewFocus = this.liorCctvReplay.getFocus();
          feedTimestampSec = this.liorCctvReplay.getTimestampSec();
        }
      }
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
          cctvLights,
          isNight,
          { zoom: viewZoom, focus: viewFocus },
        );
        this.interactionUI.updateSurveillanceClock(feedTimestampSec);
      }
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
        cctvLights,
        isNight,
      );
      this.surveillance.updateWallMonitors(
        rawDt,
        this.renderer,
        this.scene,
        this.state.currentZone === 'Control Room',
        false,
        cctvLights,
        isNight,
      );
    }

    this.updateMusicMood();
    music.update();
    this.updateGameplayAudio();

    // Dust reads best indoors and at night; keep bright daylight clean.
    const dustIntensity = INDOOR_DUST_ZONES.has(this.state.currentZone)
      ? 1
      : isNight
        ? 0.55
        : 0.15;
    this.atmosphereParticles.update(
      worldFrozen ? 0 : rawDt,
      this.playerController.position,
      dustIntensity,
    );

    this.renderer.render(this.scene, this.thirdPersonCamera.camera);
  };

  private syncVisuals(dt: number): void {
    const activeCar = this.vehicleManager.getActiveVehicle();
    const inCar = this.vehicleManager.isInVehicle();
    if (this.homeEnding.isActive()) {
      // Cinematic ending owns Kfir's pose until THE END; no held props
      // (a radio from the last dialogue scene must not leak onto the couch).
      this.heldProps.hideAll();
    } else if (!inCar) {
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
      this.syncHeldProp(dt);
    } else {
      this.heldProps.update(dt, 'none');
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
    const mapSnap = this.buildMinimapSnapshot();
    this.minimap.update(mapSnap);
    this.worldMap.update(mapSnap);
    this.trackDriveDistance();
    this.evaluateAchievements();
  }

  /**
   * Kfir's held prop for this frame: the perfume bottle while he sprays
   * (top priority — nothing may replace it in his hand mid-scene),
   * walkie-talkie during any radio dialogue scene (manager, Giant, ...),
   * phone while ordering Wolt, Wolt bag from the courier handover until
   * he reaches the saleswoman.
   */
  private syncHeldProp(dt: number): void {
    const missionId = this.missionManager.getActiveMission()?.id;
    const objectiveId = this.missionManager.getActiveObjective()?.id;
    const dialogueActive = this.dialogue.isActive();
    const currentLine = this.dialogue.getCurrentLine();
    const speaking =
      dialogueActive &&
      (currentLine?.speakerKey === 'speaker.KFIR' || isKfirSpeaker(currentLine?.speaker ?? ''));
    const perfume = this.missionProps.getPerfumeSprayState();
    const prop = resolveHeldProp({
      perfume: perfume !== null,
      radio: dialogueActive && this.dialogue.hasRadioLines(),
      phone: dialogueActive && missionId === 'mission-07' && objectiveId === 'm7-order-wolt',
      bag:
        missionId === 'mission-07' &&
        ((objectiveId === 'm7-meet-courier' && this.woltBridge.isBagTaken()) ||
          objectiveId === 'm7-reach-kitchen'),
      gunDrawn: this.weaponController.isDrawn(),
      coffee: this.coffeeStation.isHoldingCup() && !this.vehicleManager.isInVehicle(),
    });
    // The beer bought on the way to work rides in a supermarket bag from
    // spawn until it goes in the staff fridge (then the fridge/take-home
    // flow owns it). Seated or gun drawn, the bag is set down out of
    // frame and comes back when he stands / holsters.
    const fridge = this.collectionProps.getSecretBeerFridge();
    const groceryBag =
      fridge?.getStellaState(this.collectibles.hasCollected('beer-stella-artois')) ===
        'carried' &&
      !this.playerController.isSeated() &&
      !this.weaponController.isDrawn();
    this.heldProps.update(dt, prop, speaking, perfume, groceryBag);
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
    this.achievements.setPersistenceEnabled(false);
  }

  private resetWorldForMissionTransition(spawnPos: THREE.Vector3, spawnYaw: number): void {
    this.missionManager.cancelWoltScenes();
    this.woltBridge.reset();
    this.cinematicController.stopAll();
    this.dialogue.close();
    this.computer.close();
    this.phone.closePhone(true);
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
    this.policePickupSystem.reset();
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

    this.playerController.setSeated(false);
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
    this.achievements.setPersistenceEnabled(!this.isQaSession);

    const fallbackPos = snap?.playerPosition ?? WORLD_ANCHORS.controlRoom.spawn.position;
    const fallbackYaw = snap?.playerFacingYaw ?? WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI;

    this.missionManager.cancelWoltScenes();
    this.woltBridge.reset();
    this.cinematicController.stopAll();
    this.dialogue.close();
    this.computer.close();
    this.phone.closePhone(true);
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
    this.policePickupSystem.reset();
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
      const restoredObjId = this.missionManager.getActiveObjective()?.id;
      if (restoredObjId === 'm0-police-pickup' || restoredObjId === 'm8-police-pickup') {
        this.policePickupSystem.start();
      }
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

  /**
   * Lior placement during mission-00: at the talk objective he RUNS to Kfir
   * (MissionManager drives the path; here we only keep patrol off), and at
   * the return objective he waits pinned by Checkout. Patrol resumes for
   * the middle objectives and after the mission.
   */
  private syncLiorPin(): void {
    const lior = this.liorNpc;
    if (!lior) return;
    const objId =
      this.missionManager.getActiveMission()?.id === 'mission-00'
        ? this.missionManager.getActiveObjective()?.id
        : undefined;
    if (objId === 'm0-talk-lior') {
      this.liorPinned = true;
      lior.setPatrolEnabled(false);
      return;
    }
    const shouldPin = objId === 'm0-return-lior';
    if (shouldPin) {
      if (!this.liorPinned) {
        this.liorPinned = true;
        lior.setPatrolEnabled(false);
        lior.setControlRoomAuthorized(false);
      }
      const pin = WORLD_ANCHORS.friends.lior.position;
      const driftSq = lior.getWorldPosition().distanceToSquared(pin);
      if (driftSq > 0.09 || (driftSq > 0.0009 && !this.dialogue.isActive())) {
        lior.setPositionImmediate(
          pin.clone(),
          WORLD_ANCHORS.friends.lior.facingYaw ?? Math.PI * 0.85,
        );
      }
    } else if (this.liorPinned) {
      this.liorPinned = false;
      lior.setControlRoomAuthorized(false);
      lior.setPatrolEnabled(true);
    }
  }

  private updateContextualTutorialHint(): void {
    const mission = this.missionManager.getActiveMission();
    const status = this.missionManager.getStatus();
    if (status !== 'active' || this.state.activeOverlay !== 'none') {
      this.missionUI.setTutorialHint(null);
      return;
    }
    const objId = this.missionManager.getActiveObjective()?.id;
    const touch = this.touchControls.isVisible();
    if (mission?.id === 'mission-00') {
      if (objId === 'm0-stop-suspects') {
        this.missionUI.setTutorialHint(i18n.t(touch ? 'm0.tut.encounterTouch' : 'm0.tut.encounter'), {
          stepIndex: 3,
          stepTotal: 3,
        });
      } else if (objId === 'm0-question-suspects') {
        this.missionUI.setTutorialHint(i18n.t(touch ? 'm0.tut.sprintTouch' : 'm0.tut.sprint'), {
          stepIndex: 2,
          stepTotal: 3,
        });
      } else if (objId === 'm0-head-outside') {
        this.missionUI.setTutorialHint(i18n.t(touch ? 'm0.tut.basicsTouch' : 'm0.tut.basics'), {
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

  private clampTouchNavigation(nav: {
    visible: boolean;
    offScreen: boolean;
    x: number;
    y: number;
    angleRad: number;
    distanceMeters: number;
    verticalHint: 'same' | 'up' | 'down';
  }) {
    if (!nav.visible || !this.touchControls.isVisible()) return nav;
    const width = this.container.clientWidth;
    const height = this.container.clientHeight;
    const left = 136;
    const right = Math.max(left, width - 156);
    const top = height < 500 ? 100 : 168;
    const bottom = Math.max(top, height - 176);
    return {
      ...nav,
      x: Math.min(Math.max(nav.x, left), right),
      y: Math.min(Math.max(nav.y, top), bottom),
    };
  }

  private shouldShowTouchControls(): boolean {
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  }

  private buildMinimapSnapshot(): MinimapSnapshot {
    // The police siren belongs to mission-00 only: if it is somehow
    // still flagged active in any other mission, kill it outright
    // instead of letting a faint hi-lo loop ride along.
    if (
      sfx.isPoliceSirenActive() &&
      this.missionManager.getActiveMission()?.id !== 'mission-00'
    ) {
      sfx.stopPoliceSiren();
    }

    const car = this.vehicleManager.getActiveVehicle();
    return {
      player: (car?.position ?? this.playerController.position).clone(),
      yaw: car ? car.yaw : this.playerController.facingYaw,
      objective: this.missionManager.getCurrentMarkerPosition(),
    };
  }

  private trackDriveDistance(): void {
    const car = this.vehicleManager.getActiveVehicle();
    if (!car || !this.vehicleManager.isInVehicle() || !this.sessionActive) {
      this.lastDrivePos = null;
      return;
    }
    if (this.isQaSession || this.missionManager.isTestingMode()) {
      this.lastDrivePos = car.position.clone();
      return;
    }
    if (this.lastDrivePos) {
      const delta = car.position.distanceTo(this.lastDrivePos);
      if (delta < 8) this.achievements.noteDriveDistance(delta);
    }
    this.lastDrivePos = car.position.clone();
  }

  private evaluateAchievements(): void {
    if (this.isQaSession || this.missionManager.isTestingMode()) return;
    const completed = this.missionManager.getSnapshot().completedMissions.filter((id) =>
      CAMPAIGN_MISSIONS.some((m) => m.id === id),
    );
    if (completed.length > 0) {
      this.achievements.noteMissionCompleted(completed[completed.length - 1] ?? '', completed.length);
    }
    this.achievements.noteCollections(
      this.state.perfumesCollected,
      this.state.perfumesTotal,
    );
    if (this.homeEnding.isActive() || this.missionManager.getStatus() === 'ending') {
      this.achievements.noteReachedShiran();
    }
    if (this.missionManager.getStatus() === 'campaign_complete') {
      this.achievements.noteCampaignComplete();
    }
  }

  private startNewGame(): void {
    this.saveManager.clear();
    this.beerCollection.resetPersisted();
    this.collectionProps.resetFridgeItems();
    this.stairFloor2Trigger.reset(true);
    try {
      sessionStorage.setItem(AUTOSTART_KEY, '1');
    } catch {
      // Ignore storage errors and fall through to reload.
    }
    window.location.reload();
  }

  private continueFromMenu(): void {
    this.handleAudioUnlock();
    if (this.sessionActive) {
      this.mainMenu.hide();
      this.missionsPanel.hide();
      this.collectionUI.close();
      this.settingsUI.close();
      this.applyShiftClock(this.missionManager.getSnapshot().missionId);
      this.restoreGameplayPose(this.menuReturnPose);
      this.menuReturnPose = null;
      this.syncOverlayState();
      return;
    }
    const saved = this.saveManager.load();
    this.sessionActive = true;
    if (saved && this.missionManager.getStatus() === 'idle') {
      if (this.missionManager.restoreSaveState(saved)) {
        this.parkingIntroSystem.restoreStoppedIds(
          (saved.campaignRevision ?? 1) < 2 && saved.activeMissionId === 'mission-00'
            ? []
            : (saved.m0StoppedSuspects ?? []),
        );
        this.breachSystem.restoreNeutralizedIds(saved.m8NeutralizedIntruders ?? []);
      } else {
        this.missionManager.startCampaign(0);
      }
    } else if (!saved && this.missionManager.getStatus() === 'idle') {
      this.missionManager.startCampaign(0);
    }
    this.mainMenu.hide();
    this.applyShiftClock(this.missionManager.getSnapshot().missionId);
    this.phone.deliverFriendsMilestone('shift-start');
    const continueObjId = this.missionManager.getActiveObjective()?.id;
    if (
      (continueObjId === 'm0-police-pickup' || continueObjId === 'm8-police-pickup') &&
      !this.policePickupSystem.isActive()
    ) {
      this.policePickupSystem.start();
    }
    this.syncLiorPin();
    if (this.missionManager.getStatus() === 'ending') {
      this.beginHomeSweetHomeEnding();
    } else if (!this.restoreSavedPose(saved)) {
      this.playerController.position.copy(WORLD_ANCHORS.controlRoom.spawn.position);
      this.playerController.facingYaw = WORLD_ANCHORS.controlRoom.spawn.facingYaw ?? Math.PI;
      this.playerController.velocity.set(0, 0, 0);
      this.thirdPersonCamera.snapBehind(this.playerController.facingYaw);
    }
    this.persistCampaignState();
    this.syncOverlayState();
    this.updateContextualTutorialHint();
  }

  private returnToMainMenu(): void {
    if (this.sessionActive) {
      this.menuReturnPose = this.captureGameplayPose();
    }
    this.persistCampaignState();
    this.pauseReturn = false;
    this.pauseMenu.hide();
    this.worldMap.hide();
    this.missionsPanel.hide();
    this.collectionUI.close();
    this.settingsUI.close();
    this.phone.closePhone(true);
    this.mainMenu.show(this.sessionActive || Boolean(this.saveManager.load()));
    this.stageMenuKfir();
    this.worldManager.setTimeOfDay('night');
    this.syncOverlayState();
  }

  private openPauseMenu(): void {
    if (!this.sessionActive || this.homeEnding.isActive()) return;
    this.pauseReturn = false;
    this.phone.closePhone();
    this.collectionUI.close();
    this.settingsUI.close();
    this.worldMap.hide();
    this.missionsPanel.hide();
    this.pauseMenu.show();
    this.syncOverlayState();
  }

  private closePauseMenu(): void {
    this.pauseReturn = false;
    this.pauseMenu.hide();
    this.worldMap.hide();
    this.missionsPanel.hide();
    this.syncOverlayState();
  }

  private openMapPanel(): void {
    if (this.pauseMenu.isVisible() || this.pauseReturn) this.pauseReturn = true;
    this.pauseMenu.hide();
    this.missionsPanel.hide();
    this.worldMap.show(this.buildMinimapSnapshot());
    this.syncOverlayState();
  }

  private closeMapPanel(): void {
    this.worldMap.hide();
    this.syncOverlayState();
  }

  private suspendMenuForOverlay(): void {
    if (!this.mainMenu.isVisible()) return;
    this.menuSuspended = true;
    this.mainMenu.hide();
  }

  private restoreMenuIfNeeded(): void {
    if (!this.menuSuspended) return;
    if (this.settingsUI.isOpen() || this.collectionUI.isOpen() || this.missionsPanel.isOpen()) return;
    this.menuSuspended = false;
    this.mainMenu.show(this.sessionActive || Boolean(this.saveManager.load()));
  }

  private openMissionsPanel(): void {
    this.suspendMenuForOverlay();
    if (this.pauseMenu.isVisible() || this.pauseReturn) this.pauseReturn = true;
    this.pauseMenu.hide();
    this.worldMap.hide();
    this.missionsPanel.show();
    this.syncOverlayState();
  }

  private closeMissionsPanel(): void {
    this.missionsPanel.hide();
    this.syncOverlayState();
  }

  private openInventory(): void {
    this.suspendMenuForOverlay();
    if (this.pauseMenu.isVisible() || this.pauseReturn) this.pauseReturn = true;
    this.pauseMenu.hide();
    this.phone.closePhone();
    this.settingsUI.close();
    this.collectionUI.openModal();
    this.syncOverlayState();
  }

  private restorePauseIfNeeded(): void {
    if (!this.pauseReturn) return;
    if (
      this.settingsUI.isOpen() ||
      this.collectionUI.isOpen() ||
      this.worldMap.isOpen() ||
      this.missionsPanel.isOpen()
    ) {
      return;
    }
    this.pauseReturn = false;
    if (this.sessionActive && !this.mainMenu.isVisible() && !this.homeEnding.isActive()) {
      this.pauseMenu.show();
    }
  }

  private isWorldFrozen(): boolean {
    if (!this.sessionActive) return false;
    const overlay = this.state.activeOverlay;
    return (
      overlay === 'pause' ||
      overlay === 'map' ||
      overlay === 'missions' ||
      ((overlay === 'settings' || overlay === 'collection') && this.pauseReturn)
    );
  }

  private beginHomeSweetHomeEnding(): void {
    if (this.vehicleManager.isInVehicle()) {
      this.vehicleManager.forceExitToPosition(
        WORLD_ANCHORS.home.frontDoor.position.clone(),
        0,
      );
    }
    this.playerController.position.copy(WORLD_ANCHORS.home.frontDoor.position);
    this.playerController.facingYaw = 0;
    this.vehicleManager.parkVehicle(
      'car-kfir',
      WORLD_ANCHORS.home.parkedCar.position.clone(),
      WORLD_ANCHORS.home.parkedCar.facingYaw ?? Math.PI / 2,
    );
    // No leftover dialogue/phone UI may sit over the cinematic.
    if (this.dialogue.isActive()) this.dialogue.close();
    if (this.phone.isOpen()) this.phone.closePhone(true);
    this.heldProps.hideAll();
    this.homeEnding.start();
    this.syncOverlayState();
  }

  private stageMenuKfir(): void {
    if (this.vehicleManager.isInVehicle()) {
      this.vehicleManager.forceExitToPosition(MENU_KFIR_POS, MENU_KFIR_YAW);
    }
    this.playerController.setSeated(false);
    this.playerController.position.copy(MENU_KFIR_POS);
    this.playerController.facingYaw = MENU_KFIR_YAW;
    this.playerController.velocity.set(0, 0, 0);
    this.kfirRig.root.position.copy(MENU_KFIR_POS);
    this.kfirRig.root.rotation.y = MENU_KFIR_YAW;
    this.kfirRig.hips.position.y = 0.78;
    this.kfirRig.leftLeg.rotation.x = 0;
    this.kfirRig.rightLeg.rotation.x = 0;
    this.kfirRig.leftKnee.rotation.x = 0;
    this.kfirRig.rightKnee.rotation.x = 0;
    this.kfirRig.leftArm.rotation.x = 0;
    this.kfirRig.rightArm.rotation.x = 0;
    this.weaponController.forceHolster();
  }

  private captureGameplayPose(): {
    playerPosition: THREE.Vector3;
    playerFacingYaw: number;
    vehicleId: string | null;
    vehiclePosition: THREE.Vector3 | null;
    vehicleYaw: number | null;
  } {
    const vehicle = this.vehicleManager.getActiveVehicle();
    const driving = this.vehicleManager.isDriving() && vehicle !== null;
    return {
      playerPosition: this.playerController.position.clone(),
      playerFacingYaw: this.playerController.facingYaw,
      vehicleId: driving ? vehicle.id : null,
      vehiclePosition: driving ? vehicle.position.clone() : null,
      vehicleYaw: driving ? vehicle.yaw : null,
    };
  }

  private restoreGameplayPose(
    pose: {
      playerPosition: THREE.Vector3;
      playerFacingYaw: number;
      vehicleId: string | null;
      vehiclePosition: THREE.Vector3 | null;
      vehicleYaw: number | null;
    } | null,
  ): void {
    if (!pose) return;
    if (pose.vehicleId && pose.vehiclePosition && pose.vehicleYaw !== null) {
      const vehicle = this.vehicleManager.getVehicles().find((entry) => entry.id === pose.vehicleId);
      vehicle?.teleport(pose.vehiclePosition, pose.vehicleYaw);
      if (this.vehicleManager.forceEnterDriving(pose.vehicleId)) {
        this.thirdPersonCamera.snapBehind(pose.vehicleYaw);
        return;
      }
    }
    if (this.vehicleManager.isInVehicle()) {
      this.vehicleManager.forceExitToPosition(pose.playerPosition, pose.playerFacingYaw);
    }
    this.playerController.position.copy(pose.playerPosition);
    this.playerController.facingYaw = pose.playerFacingYaw;
    this.playerController.velocity.set(0, 0, 0);
    this.kfirRig.root.position.copy(pose.playerPosition);
    this.kfirRig.root.rotation.y = pose.playerFacingYaw;
    this.thirdPersonCamera.snapBehind(pose.playerFacingYaw);
  }

  private restoreSavedPose(saved: ReturnType<SaveManager['load']>): boolean {
    if (
      !saved ||
      saved.playerX === undefined ||
      saved.playerY === undefined ||
      saved.playerZ === undefined ||
      saved.playerFacingYaw === undefined
    ) {
      return false;
    }
    this.restoreGameplayPose({
      playerPosition: new THREE.Vector3(saved.playerX, saved.playerY, saved.playerZ),
      playerFacingYaw: saved.playerFacingYaw,
      vehicleId: saved.vehicleId ?? null,
      vehiclePosition:
        saved.vehicleX !== undefined && saved.vehicleY !== undefined && saved.vehicleZ !== undefined
          ? new THREE.Vector3(saved.vehicleX, saved.vehicleY, saved.vehicleZ)
          : null,
      vehicleYaw: saved.vehicleYaw ?? null,
    });
    return true;
  }

  private applyMenuCamera(): void {
    this.menuClock += PHYSICS_STEP;
    const t = this.menuClock;
    const pos = MENU_CAMERA_POS.clone();
    pos.x += Math.sin(t * 0.18) * 1.35;
    pos.y += Math.sin(t * 0.22) * 0.22;
    pos.z += Math.cos(t * 0.15) * 1.05;
    const look = MENU_CAMERA_LOOK.clone();
    look.x += Math.sin(t * 0.12) * 0.55;
    look.y += Math.sin(t * 0.16) * 0.12;
    this.thirdPersonCamera.applyCinematic(pos, look);
    this.kfirRig.root.position.copy(this.playerController.position);
    this.kfirRig.root.rotation.y = this.playerController.facingYaw;
    this.playerAnimation.update(PHYSICS_STEP, 'idle', 0, {
      drawn: false,
      aiming: false,
      reloading: false,
      recoil: 0,
      pitch: 0,
    });
  }

  private updateGameplayAudio(): void {
    if (!this.sessionActive || this.mainMenu.isVisible() || this.homeEnding.isActive()) {
      // Every loop, siren included: returning to the menu or entering
      // the ending mid-siren/engine/sizzle must not orphan it there.
      sfx.stopAllLoops();
      this.footstepPhaseLast = this.playerAnimation.getCycleTime();
      this.lastHandbrake = false;
      return;
    }

    const car = this.vehicleManager.getActiveVehicle();
    if (this.vehicleManager.isInVehicle() && car) {
      sfx.setEngine(true, car.getSpeed());
      const handbrake = car.isHandbrakeActive();
      if (handbrake && !this.lastHandbrake && Math.abs(car.getSpeed()) > 4) {
        sfx.playTireScreech();
      }
      this.lastHandbrake = handbrake;
    } else {
      sfx.setEngine(false, 0);
      this.lastHandbrake = false;
      const floorState = this.playerController.getFloorState();
      // Escalator/comb plates: riding, no footsteps. Stairs are walked,
      // so they keep (metal) footsteps via getFootstepSurface(); the
      // surface is resolved per step from the current support id, so
      // it resets to the floor surface the moment Kfir leaves them.
      const supportId = floorState.supportingSurfaceId ?? '';
      const onEscalator = supportId.includes('escalator') || supportId.startsWith('comb-');
      const canPlayStride =
        this.playerController.grounded &&
        !this.playerController.isSeated() &&
        !onEscalator &&
        !this.dialogue.isActive() &&
        !this.cinematicController.isCutsceneActive() &&
        this.state.activeOverlay === 'none' &&
        (this.playerController.animState === 'walk' ||
          this.playerController.animState === 'run' ||
          this.playerController.animState === 'sprint');
      const cycleTime = this.playerAnimation.getCycleTime();

      if (canPlayStride) {
        const previous = this.footstepPhaseLast;
        let crossedPlant = false;
        const halfQuarter = Math.PI / 2;
        const first = Math.floor(previous / halfQuarter) + 1;
        const last = Math.floor(cycleTime / halfQuarter);
        for (let boundary = first; boundary <= last; boundary += 1) {
          if (boundary % 2 === 1) {
            crossedPlant = true;
            break;
          }
        }
        if (crossedPlant) {
          const running =
            this.playerController.animState === 'run' ||
            this.playerController.animState === 'sprint';
          sfx.playFootstep(this.getFootstepSurface(), running);
        }
      }
      this.footstepPhaseLast = cycleTime;
      this.updateIntruderFootsteps();
    }

    const zone = this.state.currentZone;
    if (zone !== this.lastAudioZone) {
      this.lastAudioZone = zone;
      sfx.setAmbience('none');
    }

    sfx.setSizzle(this.steakMiniGame.isActive());
  }

  /**
   * Security Breach intruder footsteps: same single-source step sound as
   * Kfir's, distance-attenuated, one per ~1.85m of intruder travel. No
   * other mission spawns NPC footsteps, so there is never a second
   * full-volume footstep track layered over the player's.
   */
  private updateIntruderFootsteps(): void {
    if (this.missionManager.getActiveMission()?.id !== 'mission-08') {
      this.intruderStepTrack.clear();
      return;
    }
    if (this.dialogue.isActive() || this.cinematicController.isCutsceneActive()) return;
    const playerPos = this.playerController.position;
    let playedStepThisFrame = false;
    for (const intruder of this.breachSystem.getIntruders()) {
      const pos = intruder.getWorldPosition();
      const track = this.intruderStepTrack.get(intruder.id);
      if (!track) {
        this.intruderStepTrack.set(intruder.id, { x: pos.x, z: pos.z, accum: 0 });
        continue;
      }
      const moved = Math.hypot(pos.x - track.x, pos.z - track.z);
      track.x = pos.x;
      track.z = pos.z;
      if (!intruder.isVisible() || intruder.isNeutralized() || moved > 3) {
        track.accum = 0;
        continue;
      }
      track.accum += moved;
      if (track.accum >= 1.85) {
        track.accum = 0;
        if (
          !playedStepThisFrame &&
          Math.abs(pos.y - playerPos.y) < 2.5 &&
          this.state.activeOverlay === 'none'
        ) {
          const dist = Math.hypot(pos.x - playerPos.x, pos.z - playerPos.z);
          const gain = footstepGainForDistance(dist);
          // At most one intruder step per frame: two intruders crossing
          // their stride threshold together must not stack into a
          // double footstep on top of Kfir's own.
          if (gain > 0.02) {
            sfx.playFootstep('tile', false, gain);
            playedStepThisFrame = true;
          }
        }
      }
    }
  }

  private applyAudioSettings(state: {
    musicVolume: number;
    sfxVolume: number;
    musicMuted: boolean;
    sfxMuted: boolean;
  }): void {
    music.setVolume(state.musicVolume);
    music.setMuted(state.musicMuted);
    sfx.setVolume(state.sfxVolume);
    sfx.setMuted(state.sfxMuted);
  }

  private updateMusicMood(): void {
    let mood: MusicMood = 'mission';
    if (!this.sessionActive || this.mainMenu.isVisible()) mood = 'menu';
    else if (this.homeEnding.isActive() || this.missionManager.getStatus() === 'ending') mood = 'ending';
    else if (this.footballMiniGame.isMatchActive() || this.steakMiniGame.isActive()) mood = 'minigame';
    else {
      // Tension bed is Security Breach only; the final mission
      // (mission-09) is a calm clock-out, not an alarm loop.
      mood = musicMoodForMission(this.missionManager.getActiveMission()?.id);
    }
    music.setMood(mood);
    music.setDucked(
      this.dialogue.isActive() ||
        this.cinematicController.isCutsceneActive() ||
        this.restroomEasterEgg.isFartShockActive() ||
        this.pauseMenu.isVisible(),
    );
  }

  private persistCampaignState(): void {
    if (!this.sessionActive || this.isQaSession || this.missionManager.isTestingMode()) return;
    const pose =
      this.mainMenu.isVisible() && this.menuReturnPose
        ? this.menuReturnPose
        : this.captureGameplayPose();
    this.saveManager.save({
      ...this.missionManager.exportSaveState({
        m0StoppedSuspects: this.parkingIntroSystem.getStoppedIds(),
        m8NeutralizedIntruders: this.breachSystem.getNeutralizedIds(),
      }),
      collectedIds: this.collectibles.getCollectedIds(),
      playerX: pose.playerPosition.x,
      playerY: pose.playerPosition.y,
      playerZ: pose.playerPosition.z,
      playerFacingYaw: pose.playerFacingYaw,
      vehicleId: pose.vehicleId ?? undefined,
      vehicleX: pose.vehiclePosition?.x,
      vehicleY: pose.vehiclePosition?.y,
      vehicleZ: pose.vehiclePosition?.z,
      vehicleYaw: pose.vehicleYaw ?? undefined,
    });
  }

  private handlePageHide = (): void => {
    this.persistCampaignState();
  };

  private getFootstepSurface(): FootstepSurface {
    return resolveFootstepSurface({
      supportingSurfaceId: this.playerController.getFloorState().supportingSurfaceId,
      zone: this.state.currentZone,
      footballActive: this.footballMiniGame.isMatchActive(),
    });
  }

  private handleAudioUnlock = (): void => {
    music.start();
    sfx.unlock();
  };

  private handleResize = (): void => {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.thirdPersonCamera.setAspect(w / h);
  };
}
