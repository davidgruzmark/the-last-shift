import * as THREE from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { createPalette } from '../src/assets/materials/Palette';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { FRIENDS_GROUP_CONFIG, getFriendDisplayName } from '../src/config/friendsProfiles';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { SAVE_VERSION, type CampaignSaveData } from '../src/core/SaveManager';
import { i18n } from '../src/i18n/LocalizationManager';
import { TRANSLATIONS } from '../src/i18n/translations';
import { DoorInteraction } from '../src/interaction/DoorInteraction';
import { InteractionManager } from '../src/interaction/InteractionManager';
import {
  CAMPAIGN_MISSIONS,
  formatShiftClock,
  getCampaignOrdinal,
  getMissionById,
  getMissionClockMinutes,
  MISSION_TEST_CATALOG,
} from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { MissionPropsController } from '../src/missions/MissionPropsController';
import { ControlRoomStaffingSystem, SECURITY_ROSTER_DEFS } from '../src/npcs/ControlRoomStaffingSystem';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { NPCInteraction } from '../src/npcs/NPCInteraction';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollisionManager } from '../src/world/CollisionManager';
import { buildControlRoom } from '../src/world/ControlRoomBuilder';
import { HomeEntertainment } from '../src/world/HomeEntertainment';
import { WORLD_ANCHORS } from '../src/world/WorldAnchors';
import { WorldManager } from '../src/world/WorldManager';
import { WorldProgressionManager } from '../src/world/WorldProgressionManager';

function makeHarness() {
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const phone = new PhoneManager(bus, true);
  const collectibles = new CollectibleManager(bus);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
  return { bus, dialogue, phone, collectibles, mm };
}

function legacySave(overrides: Partial<CampaignSaveData>): CampaignSaveData {
  return {
    version: SAVE_VERSION,
    campaignRevision: 2,
    missionIndex: 0,
    activeMissionId: 'mission-00',
    objectiveIndex: 0,
    status: 'active',
    money: 0,
    completedMissions: [],
    completedSubTargets: [],
    rewardItemIds: [],
    savedAt: Date.now(),
    ...overrides,
  };
}

function drainDialogue(dialogue: DialogueManager): string[] {
  const keys: string[] = [];
  let guard = 0;
  while (dialogue.isActive() && guard++ < 50) {
    const key = dialogue.getCurrentLine()?.textKey;
    if (key) keys.push(key);
    if (dialogue.getCurrentLine()?.choices?.length) break;
    dialogue.advance();
  }
  return keys;
}

describe('Part D — final mission order, perfume drawer, Lior rewrite, house lock, Stella', () => {
  afterEach(() => i18n.setLanguage('en'));

  it('runs the final order with ordinals, clock times, and F3 catalog in sequence', () => {
    expect(CAMPAIGN_MISSIONS.map((m) => m.id)).toEqual([
      'mission-11',
      'mission-08',
      'mission-07',
      'mission-10',
      'mission-00',
      'mission-09',
    ]);
    expect(CAMPAIGN_MISSIONS.map((m) => getCampaignOrdinal(m.id))).toEqual([1, 2, 3, 4, 5, 6]);
    expect(CAMPAIGN_MISSIONS.map((m) => formatShiftClock(getMissionClockMinutes(m.id)))).toEqual([
      '06:00',
      '09:30',
      '12:15',
      '13:00',
      '14:45',
      '16:45',
    ]);
    expect(MISSION_TEST_CATALOG.slice(0, 6).map((e) => e.id)).toEqual(
      CAMPAIGN_MISSIONS.map((m) => m.id),
    );
  });

  it.each([
    ['acqua-di-gio', 'Acqua di Giò'],
    ['le-male-le-parfum', 'Le Male Le Parfum'],
  ] as const)('perfume drawer choice %s stores, sprays, and completes into Security', (choice, label) => {
    const { bus, dialogue, mm } = makeHarness();
    const scriptEvents: string[] = [];
    bus.on('mission:scriptEvent', ({ eventId }) => scriptEvents.push(eventId));

    mm.startCampaign(0);
    expect(mm.getActiveMission()?.id).toBe('mission-11');
    expect(mm.getActiveObjective()?.id).toBe('m11-open-drawer');
    // Manager speaks via radio at shift start.
    expect(dialogue.getCurrentLine()?.channel).toBe('radio');
    drainDialogue(dialogue);

    mm.notifyInteract('m11-perfume-drawer');
    // The choice dialogue waits while the drawer slides open and shows
    // both bottles; it only starts after that beat.
    expect(dialogue.isActive()).toBe(false);
    mm.update(1.6, new THREE.Vector3(-5.15, 0, 4.6));
    expect(dialogue.isActive()).toBe(true);
    dialogue.advance();
    const choiceLine = dialogue.getCurrentLine();
    expect(choiceLine?.choices?.map((c) => c.id)).toEqual(['acqua-di-gio', 'le-male-le-parfum']);
    expect(choiceLine?.choices?.find((c) => c.id === choice)?.text).toBe(label);
    // The choice cannot be skipped with advance/auto-advance.
    dialogue.advance();
    expect(dialogue.getCurrentLine()?.choices).toBeDefined();

    expect(dialogue.choose(choice)).toBe(true);
    expect(mm.getPerfumeChoice()).toBe(choice);
    expect(scriptEvents).toContain(`m11_perfume_spray:${choice}`);

    const keys = drainDialogue(dialogue);
    expect(keys).toContain('m11.done.1');
    expect(TRANSLATIONS.he['m11.done.1']).toContain('הסטלה שקניתי בדרך לכאן');
    expect(TRANSLATIONS.en['m11.done.1']).toContain('Stella I bought on the way here');
    // Right after perfume, Stella goes into the staff fridge to chill.
    expect(mm.getActiveObjective()?.id).toBe('m11-put-stella-fridge');
    mm.notifyInteract('fridge-put-stella');
    drainDialogue(dialogue);
    expect(mm.getStatus()).toBe('completed_screen');

    // Choice persists through export/restore.
    const saved = mm.exportSaveState();
    expect(saved.perfumeChoice).toBe(choice);
    const restored = makeHarness();
    expect(restored.mm.restoreSaveState({ ...saved, version: SAVE_VERSION, savedAt: Date.now() })).toBe(true);
    expect(restored.mm.getPerfumeChoice()).toBe(choice);

    mm.continueAfterCompletion();
    expect(mm.getActiveMission()?.id).toBe('mission-08');
  });

  it('migrates old saves without softlock: untouched, mid-Lior, mid-Security, completed flags', () => {
    // Untouched old start -> new Mission 1.
    const fresh = makeHarness();
    fresh.mm.restoreSaveState(legacySave({}));
    expect(fresh.mm.getActiveMission()?.id).toBe('mission-11');
    expect(fresh.mm.hasCompletedMission('mission-11')).toBe(false);

    // Mid-Lior (old Mission 1, objective 3): same objective, perfume credited,
    // and after Lior the campaign wraps to Security instead of skipping it.
    const midLior = makeHarness();
    midLior.mm.restoreSaveState(
      legacySave({ activeMissionId: 'mission-00', objectiveIndex: 3, missionIndex: 0 }),
    );
    expect(midLior.mm.getActiveMission()?.id).toBe('mission-00');
    expect(midLior.mm.getActiveObjective()?.id).toBe('m0-question-suspects');
    expect(midLior.mm.hasCompletedMission('mission-11')).toBe(true);
    midLior.dialogue.close();
    midLior.mm.notifyInteract('m0-suspects-question');
    midLior.dialogue.close();
    midLior.mm.notifyInteract('m0-suspects-stopped');
    midLior.dialogue.close();
    midLior.mm.notifyInteract('m0-police-done');
    midLior.dialogue.close();
    midLior.mm.notifyInteract('m0-jimmy-choo-bottle');
    midLior.dialogue.close();
    midLior.mm.notifyNpcTalked('friend-lior');
    midLior.dialogue.close();
    expect(midLior.mm.getStatus()).toBe('completed_screen');
    midLior.mm.continueAfterCompletion();
    // Next uncompleted after Lior in final order is the finale; remaining
    // earlier missions are picked up by wrap-around, never lost.
    expect(midLior.mm.getActiveMission()?.id).toBe('mission-09');
    expect(midLior.mm.hasCompletedMission('mission-00')).toBe(true);

    // Mid-Security (old Mission 4) with Lior/Steak/Code Brown completed:
    // Security resumes in place, then only the finale remains.
    const midSec = makeHarness();
    midSec.mm.restoreSaveState(
      legacySave({
        activeMissionId: 'mission-08',
        objectiveIndex: 1,
        missionIndex: 3,
        completedMissions: ['mission-00', 'mission-07', 'mission-10'],
      }),
    );
    expect(midSec.mm.getActiveMission()?.id).toBe('mission-08');
    expect(midSec.mm.getActiveObjective()?.id).toBe('m8-warehouse-breach');
    for (const id of ['mission-00', 'mission-07', 'mission-10', 'mission-11']) {
      expect(midSec.mm.hasCompletedMission(id)).toBe(true);
    }
    midSec.dialogue.close();
    midSec.mm.notifyInteract('m8-wh-junction');
    midSec.dialogue.close();
    midSec.mm.notifyInteract('m8-f2-jammer');
    midSec.dialogue.close();
    midSec.mm.notifyInteract('m8-intruders-neutralized');
    midSec.dialogue.close();
    midSec.mm.notifyInteract('m8-stolen-duffel');
    midSec.dialogue.close();
    midSec.mm.notifyInteract('m8-police-done');
    midSec.dialogue.close();
    expect(midSec.mm.getStatus()).toBe('completed_screen');
    midSec.mm.continueAfterCompletion();
    expect(midSec.mm.getActiveMission()?.id).toBe('mission-09');
  });

  it('Lior runs to Kfir, starts the talk dialogue on arrival, and references the chosen scent', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);
    const phone = new PhoneManager(bus, true);
    const collectibles = new CollectibleManager(bus);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, collectibles);
    mm.registerNpcs(handles.npcs);
    const lior = handles.npcs.find((n) => n.id === 'friend-lior')!;
    expect(lior).toBeDefined();

    mm.restoreSaveState(
      legacySave({
        campaignRevision: 3,
        activeMissionId: 'mission-00',
        missionIndex: 4,
        objectiveIndex: 0,
        completedMissions: ['mission-11', 'mission-08', 'mission-07', 'mission-10'],
        perfumeChoice: 'acqua-di-gio',
      }),
    );
    expect(mm.getActiveObjective()?.id).toBe('m0-talk-lior');
    expect(i18n.t('m0.obj.talk')).toContain('running to you');
    drainDialogue(dialogue); // manager radio

    // Kfir waits far from Lior's checkout spot; Lior must come to him.
    const kfirPos = new THREE.Vector3(-2, 0, 6);
    const startDist = lior.getWorldPosition().distanceTo(kfirPos);
    let talked = false;
    for (let step = 0; step < 60 * 30 && !talked; step++) {
      mm.update(1 / 30, kfirPos);
      lior.update(1 / 30, kfirPos, handles.npcs);
      if (dialogue.isActive()) talked = true;
    }
    expect(talked).toBe(true);
    expect(lior.getWorldPosition().distanceTo(kfirPos)).toBeLessThan(startDist);
    expect(lior.getWorldPosition().distanceTo(kfirPos)).toBeLessThan(3.2);

    const keys = drainDialogue(dialogue);
    expect(keys).toContain('m0.lior.scent.acqua');
    expect(mm.getActiveObjective()?.id).toBe('m0-check-cctv');
  });

  it('Lior dialogue has no Bukharian/king/prince jokes except title and final mutter', () => {
    const m0 = getMissionById('mission-00')!;
    const allLines = [
      ...(m0.openingDialogue?.lines ?? []),
      ...m0.objectives.flatMap((o) => [
        ...(o.completionDialogue?.lines ?? []),
        ...Object.values(o.npcDialogues ?? {}).flat(),
      ]),
    ];
    const keys = allLines.map((l) => l.textKey).filter(Boolean) as string[];
    for (const lang of ['en', 'he'] as const) {
      for (const key of keys) {
        const text = TRANSLATIONS[lang][key] ?? '';
        if (key === 'm0.return.7') continue;
        expect(text.toLowerCase(), `${lang} ${key}`).not.toMatch(/bukharian|בוכרי|מלך|נסיך|\bking\b|\bprince\b/);
      }
    }
    expect(TRANSLATIONS.he['m0.title']).toBe('האבידה של הבוכרי');
    expect(TRANSLATIONS.he['m0.return.7']).toBe('הבוכרי הזה.');
    expect(TRANSLATIONS.he['m0.perfumeDone.1']).toBe(
      'שוב ה-jimmy Choo הזה… אולי החלאות האלה בעצם עשו לו טובה.',
    );
    expect(TRANSLATIONS.en['m0.perfumeDone.1']).toContain('Jimmy Choo');
  });

  it('group chat names are Sez/Balestra/Gruz in EN and Hebrew', () => {
    const byId = Object.fromEntries(FRIENDS_GROUP_CONFIG.members.map((m) => [m.id, m]));
    expect(byId.lior.nameEn).toBe('Sez');
    expect(byId.mor.nameEn).toBe('Balestra');
    expect(byId.david.nameEn).toBe('Gruz');
    expect(byId.lior.nameHe).toBe('סז');
    expect(byId.mor.nameHe).toBe('בלסטרה');
    expect(byId.david.nameHe).toBe('גרוז');
    i18n.setLanguage('he');
    expect(getFriendDisplayName('lior')).toBe('סז');
    i18n.setLanguage('en');
    expect(getFriendDisplayName('david')).toBe('Gruz');
  });

  it('stair line uses the new wording in both languages', () => {
    expect(TRANSLATIONS.he['stair.floor2.1']).toBe('איפה טעיתי בחיים שהגעתי לכאן?');
    expect(TRANSLATIONS.en['stair.floor2.1']).toBe('Where did I go wrong in life to end up here?');
  });

  it('control-room guards never overlap during a full rotation swap', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const palette = createPalette(assets);
    const dialogue = new DialogueManager();
    buildControlRoom(assets, collision, palette);
    const staffDoor = DoorInteraction.createManualHinged(
      {
        id: 'staff-break-door',
        hingePos: new THREE.Vector3(-3.95, 0, 6.15),
        width: 1.85,
        height: 3.1,
        thickness: 0.14,
        axis: 'x',
        openAngle: -Math.PI * 0.48,
      },
      palette,
      collision,
    );
    const guards = SECURITY_ROSTER_DEFS.map(
      (def) => new NPCInteraction(def, palette, collision, dialogue),
    );
    const staffing = new ControlRoomStaffingSystem({
      guards,
      staffDoor,
      collision,
      dialogue,
      shiftDurationSec: 2,
    });
    let minDist = Infinity;
    let sawSwap = false;
    const firstActive = staffing.getActiveGuard()?.id;
    const farPlayer = new THREE.Vector3(25, 0, 25);
    for (let step = 0; step < 2400; step++) {
      staffing.update(0.05);
      staffDoor.update(0.05, farPlayer);
      for (const guard of guards) guard.update(0.05, farPlayer);
      const [a, b] = guards;
      minDist = Math.min(minDist, a.getWorldPosition().distanceTo(b.getWorldPosition()));
      if (staffing.getActiveGuard()?.id !== firstActive) sawSwap = true;
      if (sawSwap && staffing.getPhase() === 'staffed' && step > 200) break;
    }
    expect(sawSwap).toBe(true);
    expect(minDist).toBeGreaterThan(0.7);
  });

  it.each(['acqua-di-gio', 'le-male-le-parfum'] as const)(
    'spray scene for %s takes the bottle out of the drawer and runs the held-spray timeline',
    (choice) => {
      const { bus, dialogue, mm } = makeHarness();
      const interactions = new InteractionManager(bus);
      const props = new MissionPropsController(
        createPalette(new AssetManager()),
        interactions,
        mm,
        new CollisionManager(),
        new WorldProgressionManager(),
      );
      mm.startCampaign(0);
      const other = choice === 'acqua-di-gio' ? 'le-male-le-parfum' : 'acqua-di-gio';
      expect(props.isDrawerBottleVisible(choice)).toBe(true);
      props.handleScriptEvent(`m11_perfume_spray:${choice}`);
      expect(props.getSprayChoice()).toBe(choice);
      // Chosen bottle leaves the tray (it is in Kfir's hand now); the
      // other scent stays standing in the open drawer.
      expect(props.isDrawerBottleVisible(choice)).toBe(false);
      expect(props.isDrawerBottleVisible(other)).toBe(true);
      expect(props.getPerfumeSprayState()).toEqual({ choice, elapsed: 0 });
      // Drawer pushes shut while he sprays so the open tray cannot hide
      // him from the dialogue camera, then reopens for the put-back.
      for (let i = 0; i < 90; i++) props.update(1 / 60);
      expect(props.isPerfumeDrawerOpen()).toBe(false);
      // Timeline runs long enough to raise, spray twice, and lower.
      for (let i = 0; i < 90; i++) props.update(1 / 60);
      expect(props.getPerfumeSprayState()?.elapsed).toBeGreaterThan(2.9);
      // Scene ends cleanly: bottle back in the tray, drawer left open.
      for (let i = 0; i < 60; i++) props.update(1 / 60);
      expect(props.getPerfumeSprayState()).toBeNull();
      expect(props.isDrawerBottleVisible(choice)).toBe(true);
      expect(props.isPerfumeDrawerOpen()).toBe(true);
      void dialogue;
    },
  );

  it('house door is locked with feedback until the drive-home objective', () => {
    const assets = new AssetManager();
    const collision = new CollisionManager();
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const interactions = new InteractionManager(bus, collision);
    const world = new WorldManager(assets, collision, []);
    const handles = world.populateInteractions(interactions, dialogue, bus);
    const phone = new PhoneManager(bus, true);
    const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, handles.collectibles);
    mm.registerNpcs(handles.npcs);
    const props = new MissionPropsController(
      world.palette,
      interactions,
      mm,
      collision,
      new WorldProgressionManager(),
    );
    const lockCollider = () => collision.getColliders().find((c) => c.id === 'home-door-lock');

    mm.startCampaign(0);
    props.update(0.016);
    expect(lockCollider()?.enabled).toBe(true);
    drainDialogue(dialogue);
    mm.notifyInteract('home-front-door-lock');
    expect(dialogue.isActive()).toBe(true);
    expect(dialogue.getCurrentLine()?.textKey).toBe('home.locked.1');
    expect(TRANSLATIONS.he['home.locked.1']).toContain('קודם לסיים משמרת');
    drainDialogue(dialogue);
    expect(mm.getActiveMission()?.id).toBe('mission-11');

    // Still locked during the Stella objective; unlocked at drive-home.
    mm.restoreSaveState(
      legacySave({
        campaignRevision: 3,
        activeMissionId: 'mission-09',
        missionIndex: 5,
        objectiveIndex: 1, // m9-take-stella
        completedMissions: ['mission-11', 'mission-08', 'mission-07', 'mission-10', 'mission-00'],
      }),
    );
    props.update(0.016);
    expect(mm.getActiveObjective()?.id).toBe('m9-take-stella');
    expect(lockCollider()?.enabled).toBe(true);
    mm.restoreSaveState(
      legacySave({
        campaignRevision: 3,
        activeMissionId: 'mission-09',
        missionIndex: 5,
        objectiveIndex: 4, // m9-drive-home
        completedMissions: ['mission-11', 'mission-08', 'mission-07', 'mission-10', 'mission-00'],
        stellaTakenHome: true,
      }),
    );
    props.update(0.016);
    expect(mm.getActiveObjective()?.id).toBe('m9-drive-home');
    expect(lockCollider()?.enabled).toBe(false);
  });

  it('Stella objective gates driving home and already-collected saves auto-acknowledge', () => {
    // Not collected: objective points at the Floor 3 fridge and gates home.
    const a = makeHarness();
    a.mm.startCampaign(5);
    drainDialogue(a.dialogue);
    expect(a.mm.getActiveObjective()?.id).toBe('m9-take-stella');
    const obj = a.mm.getActiveObjective()!;
    expect(obj.targetId).toBe('beer-stella-artois');
    expect(obj.targetPos?.distanceTo(WORLD_ANCHORS.floor3.secretFridge.position)).toBeLessThan(0.01);
    a.mm.notifyVehicleEntered('car-kfir');
    a.mm.update(0.016, WORLD_ANCHORS.home.frontDoor.position.clone());
    expect(a.mm.getStatus()).toBe('active');
    expect(a.mm.hasStellaTakenHome()).toBe(false);

    a.bus.emit('collectible:collected', { id: 'beer-stella-artois', name: 'Stella Artois', collectedCount: 1, totalCount: 8 });
    const keys = drainDialogue(a.dialogue);
    expect(keys).toContain('m9.stella.take.1');
    expect(a.mm.hasStellaTakenHome()).toBe(true);
    expect(a.mm.getActiveObjective()?.id).toBe('m9-leave-store');
    expect(a.mm.exportSaveState().stellaTakenHome).toBe(true);

    // Already collected earlier: acknowledged, no trip back to the fridge.
    const b = makeHarness();
    b.collectibles.restoreCollectedIds(['beer-stella-artois']);
    b.mm.startCampaign(5);
    const keysB = [...drainDialogue(b.dialogue), ...drainDialogue(b.dialogue)];
    expect(keysB).toContain('m9.stella.have.1');
    expect(b.mm.hasStellaTakenHome()).toBe(true);
    expect(b.mm.getActiveObjective()?.id).toBe('m9-leave-store');
  });

  it('ending couch beer is the Stella Artois with a readable label (silent sit, no dialogue line)', () => {
    const assets = new AssetManager();
    const palette = createPalette(assets);
    const entertainment = new HomeEntertainment(palette);
    const beer = entertainment.getObjectByName('home-couch-beer');
    expect(beer).toBeDefined();
    expect(beer?.userData.variant).toBe('stella-artois');
    expect(entertainment.getObjectByName('home-couch-beer-stella-label')).toBeDefined();
  });

  it('dialogue sentences end with punctuation (David ambient lines)', () => {
    expect(TRANSLATIONS.en['ambient.david.2']).toBe("Sorry, I didn't have time.");
    expect(TRANSLATIONS.en['ambient.david.3']).toBe('Yet you have time for soft-serve ice cream.');
    expect(TRANSLATIONS.he['ambient.david.2']).toBe('סורי לא היה לי זמן.');
    expect(TRANSLATIONS.he['ambient.david.3']).toBe('אבל זמן לגלידה אמריקאית יש לך.');
  });
});
