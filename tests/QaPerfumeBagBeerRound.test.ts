import fs from 'node:fs';
const { readFileSync } = fs;
import { describe, expect, it } from 'vitest';
import { createKfirModel } from '../src/assets/characters/KfirModel';
import { createPalette } from '../src/assets/materials/Palette';
import { AssetManager } from '../src/core/AssetManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { i18n } from '../src/i18n/LocalizationManager';
import { clampMarkerToPlayArea, MARKER_HUD_RECTS } from '../src/missions/ObjectiveMarker';
import {
  HeldPropController,
  resolveGroceryBagHand,
} from '../src/player/HeldPropController';
import { PhoneManager } from '../src/ui/PhoneManager';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { SaveManager, type CampaignSaveData } from '../src/core/SaveManager';
import { CAMPAIGN_MISSIONS } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import {
  FART_ECHO_AT_SEC,
  FART_SHOCK_BEAT_SEC,
  FART_SHOCK_ZOOM_OUT_SEC,
} from '../src/world/RestroomBuilder';
import { FART_ECHO_GAIN, FART_ECHO_LOWPASS_HZ, FART_ECHO_TAPS } from '../src/audio/SoundEffects';
import {
  ESCALATOR_STEP_LOOP_LEN,
  escalatorStepPose,
  escalatorSurfaceY,
} from '../src/world/NavGraph';

const read = (path: string): string => readFileSync(path, 'utf8');

describe('QA round 2027-01-01: perfume camera, beer bag, wording, ending, marker, Shiran', () => {
  it('supermarket bag rides the free hand and leaves after deposit/hide', () => {
    expect(resolveGroceryBagHand('radio')).toBe('right');
    for (const prop of ['none', 'phone', 'perfume', 'coffee', 'bag'] as const) {
      expect(resolveGroceryBagHand(prop)).toBe('left');
    }
    const rig = createKfirModel(createPalette(new AssetManager()));
    const held = new HeldPropController(rig);
    held.update(0.016, 'none', false, null, true);
    expect(held.isGroceryBagVisible()).toBe(true);
    expect(held.getGroceryBagHand()).toBe('left');
    held.update(0.016, 'radio', false, null, true);
    expect(held.getGroceryBagHand()).toBe('right');
    held.update(0.016, 'perfume', false, { choice: 'acqua-di-gio', elapsed: 0.2 }, true);
    expect(held.getGroceryBagHand()).toBe('left');
    expect(held.isPropVisible('perfume')).toBe(true);
    // Fridge deposit: GameEngine stops requesting the bag.
    held.update(0.016, 'none', false, null, false);
    expect(held.isGroceryBagVisible()).toBe(false);
    expect(held.getGroceryBagHand()).toBeNull();
    held.update(0.016, 'none', false, null, true);
    held.hideAll();
    expect(held.isGroceryBagVisible()).toBe(false);
  });

  it('dialogue camera scoring rejects partially occluded cabinet views', () => {
    const src = read('src/game/CinematicController.ts');
    expect(src).toContain('visibleFraction');
    expect(src).toContain('visible >= 1');
    expect(src).toContain('clearance >= 1.35');
    expect(src).toContain('raycastCamera');
  });

  it('fart echo lands at store POV, quiet/muffled, with no exclamation marks', () => {
    expect(FART_ECHO_AT_SEC).toBeCloseTo(FART_SHOCK_BEAT_SEC + FART_SHOCK_ZOOM_OUT_SEC);
    expect(FART_ECHO_GAIN).toBeLessThan(0.5);
    expect(FART_ECHO_LOWPASS_HZ).toBeLessThanOrEqual(800);
    expect(FART_ECHO_TAPS.length).toBeGreaterThanOrEqual(2);
    const customers = read('src/npcs/CustomerAI.ts');
    expect(customers).not.toContain('FartShockMark');
    expect(customers).toContain('headYawToRestroom');
    const engine = read('src/game/GameEngine.ts');
    expect(engine).toContain("restroom:fartEcho");
    expect(engine).toContain('playDistantFartEcho');
  });

  it('no player-facing Stella or service-pistol wording remains', () => {
    for (const path of ['src/i18n/translations.ts', 'content/dialogue.csv', 'src/missions/MissionDefinitions.ts']) {
      const text = read(path);
      expect(text, path).not.toMatch(/סטלה|Stella Artois|THE STELLA|COLD STELLA|אקדח השירות|אקדח שירות|SERVICE PISTOL|service pistol/);
    }
    const home = read('src/world/HomeEntertainment.ts');
    expect(home).not.toContain('STELLA');
    expect(home).toContain('בירה');
    expect(home).toContain('beer.scale.setScalar(0.62)');
  });

  it('ending has no incoming IKEA-security call phase', () => {
    const ending = read('src/missions/HomeSweetHomeEnding.ts');
    expect(ending).not.toContain('triggerIncomingCall');
    expect(ending).not.toContain('showCall');
    expect(ending).not.toContain('ikea_security');
    expect(ending).not.toContain("'hangup'");
    expect(read('src/ui/EndingUI.ts')).not.toContain('showCall');
  });

  it('objective marker clamps out of every HUD panel at wide aspect', () => {
    const W = 1600;
    const H = 900;
    const probes: Array<[number, number]> = [
      [1500, 90], [100, 60], [800, 80], [1500, 800], [1000, 870], [200, 850],
      [1599, 10], [10, 10], [1599, 899], [10, 899], [800, 450],
    ];
    for (const [x, y] of probes) {
      const p = clampMarkerToPlayArea(x, y, W, H);
      for (const r of MARKER_HUD_RECTS) {
        const inside = p.x > r.x0 * W && p.x < r.x1 * W && p.y > r.y0 * H && p.y < r.y1 * H;
        expect(inside, `probe ${x},${y} -> ${p.x},${p.y}`).toBe(false);
      }
    }
  });

  it('fresh start: no Shiran break-in message before the break-in happens', () => {
    i18n.setLanguage('he');
    const phone = new PhoneManager(new EventBus<GameEvents>(), true);
    phone.setClockProvider(() => '06:00');
    // Only the shift-start exchange is seeded.
    expect(phone.getMessages('shiran').map((m) => m.textKey)).toEqual([
      'shiran.msg.seed1',
      'shiran.msg.seed2',
    ]);
    expect(phone.hasPendingShiranReply()).toBe(false);
    expect(phone.getRequiredShiranReplyOptions()).toEqual([]);
    expect(phone.getShiranBreakInState()).toBe('none');
    // Generic milestone / generic receive paths cannot seed it early.
    expect(phone.deliverShiranMilestone('m8-complete')).toBeNull();
    phone.receiveMessage(
      'SHIRAN',
      i18n.t('shiran.msg.m8'),
      '06:00',
      true,
      'shiran',
      'shiran.msg.m8',
      'phone.contact.shiranName',
      'shiran',
    );
    expect(phone.getMessages('shiran').some((m) => m.textKey === 'shiran.msg.m8')).toBe(false);
    expect(phone.hasPendingShiranReply()).toBe(false);
    // Phone opens and closes freely at 06:00.
    phone.openPhone();
    expect(phone.canClosePhone()).toBe(true);
    expect(phone.setActiveThread('friends')).toBe(true);
    expect(phone.closePhone()).toBe(true);
    i18n.setLanguage('en');
  });

  it('Shiran break-in message arrives after the breach at 09:30 and requires a reply; badge clears only after answering', () => {
    i18n.setLanguage('he');
    expect(i18n.t('shiran.msg.m8')).toBe('רגע, הייתה פריצה בחנות?! תגיד לי שאתה בסדר ושזה נגמר.');
    const phone = new PhoneManager(new EventBus<GameEvents>(), true);
    phone.setClockProvider(() => '06:00');
    const arrived = phone.deliverShiranBreakInMessage();
    expect(arrived?.time).toBe('09:30');
    expect(phone.deliverShiranBreakInMessage()).toBeNull(); // once only
    expect(phone.hasPendingShiranReply()).toBe(true);
    expect(phone.getRequiredShiranReplyOptions()).toHaveLength(3);
    phone.openPhone();
    expect(phone.getActiveThread()).toBe('shiran');
    expect(phone.getUnreadCount('shiran')).toBeGreaterThan(0);
    expect(phone.canClosePhone()).toBe(false);
    expect(phone.closePhone()).toBe(false);
    expect(phone.isOpen()).toBe(true);
    expect(phone.setActiveThread('friends')).toBe(false);

    const snap = phone.exportSnapshot();
    const restored = new PhoneManager(new EventBus<GameEvents>(), false);
    restored.restoreSnapshot(snap);
    expect(restored.hasPendingShiranReply()).toBe(true);

    const option = phone.getRequiredShiranReplyOptions()[0];
    expect(phone.sendRequiredShiranReply(option)).not.toBeNull();
    expect(phone.hasPendingShiranReply()).toBe(false);
    expect(phone.canClosePhone()).toBe(true);
    expect(phone.getMessages('shiran').some((m) => m.direction === 'outgoing' && m.textKey === option)).toBe(true);
    phone.update(2);
    expect(phone.getMessages('shiran').at(-1)?.textKey).toBe('shiran.msg.m8.relief');
    expect(phone.closePhone()).toBe(true);

    const answeredSnap = phone.exportSnapshot();
    const restoredAnswered = new PhoneManager(new EventBus<GameEvents>(), false);
    restoredAnswered.restoreSnapshot(answeredSnap);
    expect(restoredAnswered.hasPendingShiranReply()).toBe(false);
    i18n.setLanguage('en');
  });

  it('save/load: pre-breach save never resurrects the message; post-breach pending survives reload', () => {
    const makeManager = () => {
      const bus = new EventBus<GameEvents>();
      const phone = new PhoneManager(bus, true);
      const dialogue = new DialogueManager(bus);
      const mm = new MissionManager(
        CAMPAIGN_MISSIONS,
        bus,
        dialogue,
        phone,
        new CollectibleManager(bus),
      );
      return { phone, mm, dialogue };
    };
    const baseSave = (over: Partial<CampaignSaveData>): CampaignSaveData => ({
      version: 1,
      campaignRevision: 4,
      missionIndex: 0,
      activeMissionId: 'mission-11',
      objectiveIndex: 0,
      status: 'active',
      completedMissions: [],
      completedSubTargets: [],
      rewardItemIds: [],
      savedAt: 0,
      ...over,
    });

    // Even a save claiming 'pending' cannot seed it before mission-08.
    const early = makeManager();
    early.phone.deliverShiranBreakInMessage();
    expect(early.phone.hasPendingShiranReply()).toBe(true);
    expect(
      early.mm.restoreSaveState(baseSave({ shiranBreakInState: 'pending' })),
    ).toBe(true);
    expect(early.phone.hasPendingShiranReply()).toBe(false);
    expect(
      early.phone.getMessages('shiran').some((m) => m.textKey === 'shiran.msg.m8'),
    ).toBe(false);
    expect(early.phone.getShiranBreakInState()).toBe('none');

    // After the breach, pending persists through export -> SaveManager -> load.
    const after = makeManager();
    after.mm.startCampaign(1); // mission-08, prior marked completed
    const dialogue = after.dialogue;
    dialogue.close();
    after.mm.notifyCameraInspected(3);
    after.mm.notifyCameraInspected(1);
    dialogue.close();
    after.mm.notifyInteract('m8-wh-junction');
    dialogue.close();
    after.mm.notifyInteract('m8-f2-jammer');
    dialogue.close();
    after.mm.notifyInteract('m8-intruders-neutralized');
    dialogue.close();
    after.mm.notifyInteract('m8-stolen-duffel');
    dialogue.close();
    after.mm.notifyInteract('m8-police-done');
    dialogue.close();
    const arrivedMsg = after.phone
      .getMessages('shiran')
      .find((m) => m.textKey === 'shiran.msg.m8');
    expect(arrivedMsg?.time).toBe('09:30');
    expect(after.phone.hasPendingShiranReply()).toBe(true);

    const storage = new Map<string, string>();
    const saveManager = new SaveManager({
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => void storage.set(k, v),
      removeItem: (k) => void storage.delete(k),
    });
    saveManager.save(after.mm.exportSaveState());
    const loaded = saveManager.load();
    expect(loaded?.shiranBreakInState).toBe('pending');

    const reloaded = makeManager();
    expect(reloaded.mm.restoreSaveState(loaded!)).toBe(true);
    expect(reloaded.phone.hasPendingShiranReply()).toBe(true);
    expect(
      reloaded.phone.getMessages('shiran').find((m) => m.textKey === 'shiran.msg.m8')?.time,
    ).toBe('09:30');
    reloaded.phone.openPhone();
    expect(reloaded.phone.canClosePhone()).toBe(false);
    const option = reloaded.phone.getRequiredShiranReplyOptions()[0];
    expect(reloaded.phone.sendRequiredShiranReply(option)).not.toBeNull();
    expect(reloaded.phone.hasPendingShiranReply()).toBe(false);

    saveManager.save(reloaded.mm.exportSaveState());
    expect(saveManager.load()?.shiranBreakInState).toBe('answered');
    const answeredReload = makeManager();
    expect(answeredReload.mm.restoreSaveState(saveManager.load()!)).toBe(true);
    expect(answeredReload.phone.hasPendingShiranReply()).toBe(false);
    expect(answeredReload.phone.getShiranBreakInState()).toBe('answered');
  });

  it('friends group chat is הגיסים / the brothers-in-law everywhere player-facing', () => {
    for (const path of [
      'src/i18n/translations.ts',
      'content/dialogue.csv',
      'content/friends-profiles.json',
    ]) {
      const text = read(path);
      expect(text, path).not.toContain('החבר׳ה');
      expect(text, path).toContain('הגיסים');
    }
    i18n.setLanguage('he');
    expect(i18n.t('phone.tab.friends')).toBe('הגיסים');
    expect(i18n.t('phone.contact.friendsName')).toBe('הגיסים');
    i18n.setLanguage('en');
    expect(i18n.t('phone.tab.friends')).toBe('Brothers-in-Law');
    expect(i18n.t('phone.contact.friendsName')).toBe('THE BROTHERS-IN-LAW');
  });
});


describe('escalator step loop + rider anchoring', () => {
  it('visible steps never sink below landing level and flatten at both ends', () => {
    let sawBottomFlat = false;
    let sawTopFlat = false;
    let sawHidden = false;
    for (let d = 0; d < ESCALATOR_STEP_LOOP_LEN; d += 0.02) {
      const pose = escalatorStepPose(d);
      if (!pose.visible) { sawHidden = true; continue; }
      expect(pose.y).toBeGreaterThanOrEqual(0);
      expect(pose.y).toBeLessThanOrEqual(5.8);
      if (pose.z > 12) { sawBottomFlat = true; expect(pose.y).toBe(0); }
      if (pose.z < 2) { sawTopFlat = true; expect(pose.y).toBe(5.8); }
      // Step top matches rider surface on the incline.
      if (pose.z <= 12 && pose.z >= 2) {
        expect(Math.abs(pose.y - escalatorSurfaceY(pose.z))).toBeLessThan(0.02);
      }
    }
    expect(sawBottomFlat && sawTopFlat && sawHidden).toBe(true);
  });

  it('rider feet match step surface along the whole incline', () => {
    for (let z = 1.2; z <= 12.8; z += 0.1) {
      const y = escalatorSurfaceY(z);
      if (z >= 12) expect(y).toBe(0);
      else if (z <= 2) expect(y).toBe(5.8);
      else expect(y).toBeCloseTo(((12 - z) / 10) * 5.8, 6);
    }
  });
});
