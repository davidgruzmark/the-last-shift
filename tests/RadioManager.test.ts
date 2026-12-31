import { describe, expect, it } from 'vitest';
import { CollectibleManager } from '../src/collectibles/CollectibleManager';
import { EventBus, type GameEvents } from '../src/core/EventBus';
import { ARCHIVED_M01_MISSION, CAMPAIGN_MISSIONS, getMissionById } from '../src/missions/MissionDefinitions';
import { MissionManager } from '../src/missions/MissionManager';
import { DialogueManager } from '../src/npcs/DialogueManager';
import { PhoneManager } from '../src/ui/PhoneManager';

function makeHarness() {
  const bus = new EventBus<GameEvents>();
  const dialogue = new DialogueManager(bus);
  const phone = new PhoneManager(bus, false);
  const mm = new MissionManager(CAMPAIGN_MISSIONS, bus, dialogue, phone, new CollectibleManager(bus));
  return { bus, dialogue, phone, mm };
}

function drain(dialogue: DialogueManager): string[] {
  const keys: string[] = [];
  while (dialogue.isActive()) {
    const line = dialogue.getCurrentLine();
    if (line?.textKey) keys.push(line.textKey);
    dialogue.advance();
  }
  return keys;
}

describe('manager radio routing', () => {
  it('delivers the mission-00 manager briefing once, on the radio, with no phone text', () => {
    const { mm, phone, dialogue } = makeHarness();
    mm.startCampaign(4); // mission-00 Lior's Loss
    expect(phone.getMessages('work')).toHaveLength(0);
    expect(phone.getActiveCall()).toBeNull();
    expect(dialogue.getCurrentLine()?.channel).toBe('radio');
    expect(drain(dialogue)).toEqual(['m0.open.1', 'm0.open.2', 'm0.open.3']);
  });

  it('turns a manager-only opening message into a radio scene with a Kfir ack (mission-02)', () => {
    const { mm, phone, dialogue } = makeHarness();
    mm.startTestMission(getMissionById('mission-02')!);
    expect(phone.getMessages('work')).toHaveLength(0);
    expect(dialogue.getCurrentLine()?.channel).toBe('radio');
    expect(drain(dialogue)).toEqual(['m2.phone', 'radio.ack']);
  });

  it('archived mission-05 manager briefing is one radio scene, not text + incoming call', () => {
    const { mm, phone, dialogue } = makeHarness();
    mm.startTestMission(getMissionById('mission-05')!);
    expect(phone.getActiveCall()).toBeNull();
    expect(phone.getMessages('work').some((m) => m.senderKey === 'speaker.SHIFT MANAGER')).toBe(false);
    expect(drain(dialogue)).toEqual(['m5.call.1', 'm5.call.2']);
  });

  it('mission-08 briefing is radio dialogue only: no phone text, no incoming call', () => {
    const { mm, phone, dialogue } = makeHarness();
    mm.startTestMission(getMissionById('mission-08')!);
    expect(phone.getMessages('work').some((m) => m.textKey === 'm8.phone')).toBe(false);
    expect(phone.getActiveCall()).toBeNull();
    // Opening dialogue still plays, manager line marked as radio
    const lines: Array<{ key?: string; channel?: string }> = [];
    while (dialogue.isActive()) {
      const line = dialogue.getCurrentLine();
      lines.push({ key: line?.textKey, channel: line?.channel });
      dialogue.advance();
    }
    expect(lines.find((l) => l.key === 'm8.open.2')?.channel).toBe('radio');
  });

  it('queues a radio scene behind an active dialogue instead of overwriting it', () => {
    const bus = new EventBus<GameEvents>();
    const dialogue = new DialogueManager(bus);
    const phone = new PhoneManager(bus, false);
    const mm = new MissionManager([ARCHIVED_M01_MISSION], bus, dialogue, phone);
    mm.startCampaign(0);
    drain(dialogue);
    mm.notifyCameraInspected(3);
    mm.notifyInteract('m1-radio');
    dialogue.start('KFIR', [{ speaker: 'KFIR', speakerKey: 'speaker.KFIR', text: 'Busy.', textKey: 'radio.ack' }]);
    expect(mm.triggerControlRoomLockReminder()).toBe(true);
    // Active conversation is untouched; the radio scene waits its turn
    expect(dialogue.getCurrentLine()?.speakerKey).toBe('speaker.KFIR');
    expect(drain(dialogue)).toEqual(['radio.ack', 'm1.lockDoor.call.1', 'm1.lockDoor.call.2']);
    expect(phone.getActiveCall()).toBeNull();
  });
});
