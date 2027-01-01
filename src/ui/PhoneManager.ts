import { sfx } from '../audio/SoundEffects';
import { getFriendDisplayName, type FriendMemberId } from '../config/friendsProfiles';
import type { EventBus, GameEvents } from '../core/EventBus';
import { i18n } from '../i18n/LocalizationManager';

export type PhoneThreadId = 'shiran' | 'friends' | 'work';

export interface PhoneMessage {
  id: string;
  threadId: PhoneThreadId;
  sender: string;
  senderId?: FriendMemberId | 'kfir' | 'shiran' | 'manager' | 'system';
  senderKey?: string;
  senderColor?: string;
  direction: 'incoming' | 'outgoing';
  text: string;
  textKey?: string;
  time: string;
  read: boolean;
}

export interface IncomingCallOptions {
  id: string;
  callerKey: string;
  subtitleKey: string;
  onAnswer?: () => void;
  onDecline?: () => void;
  onEnd?: () => void;
}

export interface ActiveCallState {
  id: string;
  callerName: string;
  subtitle: string;
  status: 'ringing' | 'connected';
}

export const CALL_SCENARIOS = {
  ikea_security: {
    id: 'call-ikea-security',
    callerKey: 'call.ikeaSecurity.caller',
    subtitleKey: 'call.ikeaSecurity.subtitle',
  },
} as const;

export const SHIRAN_REQUIRED_REPLY_MESSAGE_KEY = 'shiran.msg.m8';
export const SHIRAN_REQUIRED_REPLY_OPTION_KEYS = [
  'shiran.reply.m8.1',
  'shiran.reply.m8.2',
  'shiran.reply.m8.3',
] as const;
export const SHIRAN_RELIEVED_REPLY_KEY = 'shiran.msg.m8.relief';
/**
 * Shiran only hears about the break-in once it is over: MissionManager
 * delivers this message when mission-08 (Security Breach, 09:30 slot)
 * completes. It is deliberately NOT in the generic milestone map below,
 * so no generic milestone call can seed it at shift start.
 */
export const SHIRAN_BREAK_IN_MILESTONE_ID = 'm8-complete';
export const SHIRAN_BREAK_IN_ARRIVAL_TIME = '09:30';
export type ShiranBreakInState = 'none' | 'pending' | 'answered';

const SHIRAN_MILESTONE_KEYS: Record<string, string> = {
  'm2-complete': 'shiran.msg.m2',
  'm4-complete': 'shiran.msg.m4',
  'm5-complete': 'shiran.msg.m5',
  'm7-complete': 'shiran.msg.m7',
  'm9-trigger': 'shiran.msg.m9',
};

export type GroupChatEventId =
  | 'shift-start'
  | 'm2-complete'
  | 'm3-daytona'
  | 'jimmy-choo-found'
  | 'm6-complete'
  | 'm7-complete'
  | 'm8-complete';

interface QueuedGroupMessage {
  remainingSec: number;
  memberId: FriendMemberId;
  textKey: string;
}

const FRIENDS_BURST_SCRIPTS: Record<
  GroupChatEventId,
  Array<{ delaySec: number; memberId: FriendMemberId; textKey: string }>
> = {
  'shift-start': [
    { delaySec: 3.5, memberId: 'david', textKey: 'friends.msg.shift1' },
    { delaySec: 7.2, memberId: 'mor', textKey: 'friends.msg.shift2' },
  ],
  'm2-complete': [
    { delaySec: 2.2, memberId: 'lior', textKey: 'friends.msg.m2_1' },
    { delaySec: 5.6, memberId: 'david', textKey: 'friends.msg.m2_2' },
  ],
  'm3-daytona': [
    { delaySec: 0, memberId: 'mor', textKey: 'friends.msg.m3_1' },
    { delaySec: 3.2, memberId: 'david', textKey: 'friends.msg.m3_2' },
    { delaySec: 6.5, memberId: 'lior', textKey: 'friends.msg.m3_3' },
  ],
  'jimmy-choo-found': [
    { delaySec: 0, memberId: 'lior', textKey: 'friends.msg.jc1' },
    { delaySec: 3.0, memberId: 'mor', textKey: 'friends.msg.jc2' },
  ],
  'm6-complete': [
    { delaySec: 0, memberId: 'david', textKey: 'friends.msg.m6_1' },
    { delaySec: 3.2, memberId: 'lior', textKey: 'friends.msg.m6_2' },
    { delaySec: 6.4, memberId: 'mor', textKey: 'friends.msg.m6_3' },
  ],
  'm7-complete': [
    { delaySec: 2.2, memberId: 'mor', textKey: 'friends.msg.m7_1' },
    { delaySec: 5.2, memberId: 'david', textKey: 'friends.msg.m7_2' },
  ],
  'm8-complete': [
    { delaySec: 2.2, memberId: 'lior', textKey: 'friends.msg.m8_1' },
    { delaySec: 5.0, memberId: 'mor', textKey: 'friends.msg.m8_2' },
    { delaySec: 7.8, memberId: 'david', textKey: 'friends.msg.m8_3' },
  ],
};

export interface PhoneSnapshot {
  messages: PhoneMessage[];
  activeThread: PhoneThreadId;
  msgCounter: number;
  sentMilestones: string[];
  sentGroupEvents: string[];
  pendingGroupQueue: Array<{ remainingSec: number; memberId: FriendMemberId; textKey: string }>;
  shiranBreakInAnswered?: boolean;
  pendingShiranReliefSec?: number | null;
}

/**
 * In-game smartphone message manager supporting separated personal ('shiran'),
 * Friends Group Chat ('friends'), and work ('work') threads, milestone-paced bursts,
 * and reusable Incoming Call UI.
 */
export class PhoneManager {
  private messages: PhoneMessage[] = [];
  private activeThread: PhoneThreadId = 'shiran';
  private open = false;
  private uiSuppressed = false;
  private msgCounter = 0;
  private readonly sentMilestones = new Set<string>();
  private readonly sentGroupEvents = new Set<string>();
  private readonly pendingGroupQueue: QueuedGroupMessage[] = [];
  private activeCallOptions: IncomingCallOptions | null = null;
  private callStatus: 'ringing' | 'connected' | null = null;
  private openedForCall = false;
  private shiranBreakInAnswered = false;
  private pendingShiranReliefSec: number | null = null;
  private readonly eventBus?: EventBus<GameEvents>;
  private clockProvider?: () => string;

  constructor(eventBus?: EventBus<GameEvents>, seedDefaultMessages = true) {
    this.eventBus = eventBus;
    if (seedDefaultMessages) {
      this.messages.push({
        id: `msg-${++this.msgCounter}`,
        threadId: 'shiran',
        sender: 'SHIRAN',
        senderKey: 'phone.contact.shiranName',
        direction: 'incoming',
        text: i18n.t('shiran.msg.seed1'),
        textKey: 'shiran.msg.seed1',
        time: '06:00',
        read: false,
      });
      this.messages.push({
        id: `msg-${++this.msgCounter}`,
        threadId: 'shiran',
        sender: 'KFIR',
        senderKey: 'speaker.KFIR',
        direction: 'outgoing',
        text: i18n.t('shiran.msg.seed2'),
        textKey: 'shiran.msg.seed2',
        time: '06:02',
        read: true,
      });
    }
  }

  isOpen(): boolean {
    return this.open;
  }

  isUiVisible(): boolean {
    return this.open && !this.uiSuppressed;
  }

  isUiSuppressed(): boolean {
    return this.uiSuppressed;
  }

  setUiSuppressed(suppressed: boolean): void {
    if (this.uiSuppressed === suppressed) return;
    this.uiSuppressed = suppressed;
    this.emitState(null);
  }

  getActiveThread(): PhoneThreadId {
    return this.activeThread;
  }

  setActiveThread(threadId: PhoneThreadId): boolean {
    // Once Kfir is looking at Shiran's break-in message he has to answer
    // it before wandering off to another thread.
    if (this.open && this.activeThread === 'shiran' && threadId !== 'shiran' && this.hasPendingShiranReply()) {
      return false;
    }
    this.activeThread = threadId;
    if (this.open) this.markThreadRead(threadId);
    this.emitState(null);
    return true;
  }

  private markThreadRead(threadId: PhoneThreadId): void {
    for (const msg of this.messages) {
      if (msg.threadId !== threadId) continue;
      // The required-reply badge clears only when Kfir actually answers.
      if (msg.textKey === SHIRAN_REQUIRED_REPLY_MESSAGE_KEY && !this.shiranBreakInAnswered) continue;
      msg.read = true;
    }
  }

  hasPendingShiranReply(): boolean {
    return (
      !this.shiranBreakInAnswered &&
      this.messages.some(
        (m) => m.threadId === 'shiran' && m.direction === 'incoming' && m.textKey === SHIRAN_REQUIRED_REPLY_MESSAGE_KEY,
      )
    );
  }

  getRequiredShiranReplyOptions(): readonly string[] {
    return this.hasPendingShiranReply() ? SHIRAN_REQUIRED_REPLY_OPTION_KEYS : [];
  }

  canClosePhone(): boolean {
    return !(this.open && this.activeThread === 'shiran' && this.hasPendingShiranReply());
  }

  getMessages(threadId?: PhoneThreadId): readonly PhoneMessage[] {
    const filtered = threadId
      ? this.messages.filter((m) => m.threadId === threadId)
      : this.messages;
    return filtered.map((m) => ({
      ...m,
      sender: m.senderId === 'david' || m.senderId === 'mor' || m.senderId === 'lior'
        ? getFriendDisplayName(m.senderId)
        : m.senderKey
          ? i18n.t(m.senderKey)
          : m.sender,
      text: m.textKey ? i18n.t(m.textKey) : m.text,
    }));
  }

  getUnreadCount(threadId?: PhoneThreadId): number {
    return this.messages.filter(
      (m) => m.direction === 'incoming' && !m.read && (!threadId || m.threadId === threadId),
    ).length;
  }

  receiveMessage(
    sender: string,
    text: string,
    time = this.formatNow(),
    notify = true,
    threadId: PhoneThreadId = sender.toUpperCase() === 'SHIRAN' ? 'shiran' : 'work',
    textKey?: string,
    senderKey?: string,
    senderId?: PhoneMessage['senderId'],
  ): PhoneMessage {
    // The break-in message may only arrive via deliverShiranBreakInMessage
    // (after mission-08 completes); a generic receive can never seed it.
    if (
      textKey === SHIRAN_REQUIRED_REPLY_MESSAGE_KEY &&
      !this.sentMilestones.has(SHIRAN_BREAK_IN_MILESTONE_ID)
    ) {
      return {
        id: `msg-${++this.msgCounter}`,
        threadId,
        sender,
        senderId,
        senderKey,
        direction: 'incoming',
        text,
        textKey,
        time,
        read: true,
      };
    }
    const msg: PhoneMessage = {
      id: `msg-${++this.msgCounter}`,
      threadId,
      sender,
      senderId,
      senderKey,
      direction: 'incoming',
      text,
      textKey,
      time,
      read:
        this.open &&
        this.activeThread === threadId &&
        !(textKey === SHIRAN_REQUIRED_REPLY_MESSAGE_KEY && !this.shiranBreakInAnswered),
    };
    this.messages.push(msg);
    const displaySender =
      senderId === 'david' || senderId === 'mor' || senderId === 'lior'
        ? getFriendDisplayName(senderId)
        : senderKey
          ? i18n.t(senderKey)
          : sender;
    const displayText = textKey ? i18n.t(textKey) : text;
    this.emitState(notify ? { sender: displaySender, text: displayText } : null);
    return { ...msg, sender: displaySender, text: displayText };
  }

  /**
   * Queues a staggered burst of Friends Group Chat banter for a story milestone,
   * delivering delaySec=0 items immediately and pacing subsequent replies via update(dt).
   */
  deliverFriendsMilestone(eventId: GroupChatEventId): void {
    const script = FRIENDS_BURST_SCRIPTS[eventId];
    if (!script || this.sentGroupEvents.has(eventId)) return;
    this.sentGroupEvents.add(eventId);

    for (const step of script) {
      if (step.delaySec <= 0) {
        this.deliverFriendLine(step.memberId, step.textKey);
      } else {
        this.pendingGroupQueue.push({
          remainingSec: step.delaySec,
          memberId: step.memberId,
          textKey: step.textKey,
        });
      }
    }
  }

  hasGroupEventSent(eventId: GroupChatEventId): boolean {
    return this.sentGroupEvents.has(eventId);
  }

  /**
   * Advances staggered group chat delivery timers cleanly in real time.
   */
  update(dt: number): void {
    if (dt <= 0) return;
    if (this.pendingShiranReliefSec !== null) {
      this.pendingShiranReliefSec -= dt;
      if (this.pendingShiranReliefSec <= 0) {
        this.pendingShiranReliefSec = null;
        this.receiveMessage(
          'SHIRAN',
          i18n.t(SHIRAN_RELIEVED_REPLY_KEY),
          this.formatNow(),
          true,
          'shiran',
          SHIRAN_RELIEVED_REPLY_KEY,
          'phone.contact.shiranName',
          'shiran',
        );
      }
    }
    if (this.pendingGroupQueue.length === 0) return;
    for (let i = this.pendingGroupQueue.length - 1; i >= 0; i--) {
      this.pendingGroupQueue[i].remainingSec -= dt;
      if (this.pendingGroupQueue[i].remainingSec <= 0) {
        const ready = this.pendingGroupQueue.splice(i, 1)[0];
        this.deliverFriendLine(ready.memberId, ready.textKey);
      }
    }
  }

  private deliverFriendLine(memberId: FriendMemberId, textKey: string): void {
    const displayName = getFriendDisplayName(memberId);
    this.receiveMessage(
      displayName,
      i18n.t(textKey),
      this.formatNow(),
      true,
      'friends',
      textKey,
      undefined,
      memberId,
    );
  }

  /**
   * Sends an understated Shiran message once per milestone key, strictly into
   * the 'shiran' conversation thread.
   */
  deliverShiranMilestone(milestoneId: string): PhoneMessage | null {
    const textKey = SHIRAN_MILESTONE_KEYS[milestoneId];
    if (!textKey || this.sentMilestones.has(milestoneId)) {
      return null;
    }
    this.sentMilestones.add(milestoneId);
    return this.receiveMessage(
      'SHIRAN',
      i18n.t(textKey),
      this.formatNow(),
      true,
      'shiran',
      textKey,
      'phone.contact.shiranName',
    );
  }

  hasMilestoneSent(milestoneId: string): boolean {
    return this.sentMilestones.has(milestoneId);
  }

  /**
   * The one and only arrival path for Shiran's break-in message: called by
   * MissionManager when the Security Breach mission completes. Timestamped
   * with the breach slot (09:30), never the shift-start clock.
   */
  deliverShiranBreakInMessage(
    time: string = SHIRAN_BREAK_IN_ARRIVAL_TIME,
  ): PhoneMessage | null {
    if (
      this.sentMilestones.has(SHIRAN_BREAK_IN_MILESTONE_ID) ||
      this.messages.some((m) => m.textKey === SHIRAN_REQUIRED_REPLY_MESSAGE_KEY)
    ) {
      return null;
    }
    this.sentMilestones.add(SHIRAN_BREAK_IN_MILESTONE_ID);
    return this.receiveMessage(
      'SHIRAN',
      i18n.t(SHIRAN_REQUIRED_REPLY_MESSAGE_KEY),
      time,
      true,
      'shiran',
      SHIRAN_REQUIRED_REPLY_MESSAGE_KEY,
      'phone.contact.shiranName',
      'shiran',
    );
  }

  getShiranBreakInState(): ShiranBreakInState {
    if (!this.sentMilestones.has(SHIRAN_BREAK_IN_MILESTONE_ID)) return 'none';
    return this.shiranBreakInAnswered ? 'answered' : 'pending';
  }

  /**
   * Reconciles the break-in thread with campaign progress on save/load:
   * 'none' (breach not completed yet) strips any seeded copy so it can
   * never appear before the break-in; 'pending'/'answered' restore the
   * message at its 09:30 arrival time after the breach.
   */
  restoreShiranBreakInState(state: ShiranBreakInState): void {
    if (state === 'none') {
      this.stripShiranBreakInMessages();
      this.sentMilestones.delete(SHIRAN_BREAK_IN_MILESTONE_ID);
      this.shiranBreakInAnswered = false;
      this.pendingShiranReliefSec = null;
    } else {
      this.sentMilestones.add(SHIRAN_BREAK_IN_MILESTONE_ID);
      this.shiranBreakInAnswered = state === 'answered';
      this.ensureShiranBreakInMessage(state === 'answered');
      if (state === 'answered') this.pendingShiranReliefSec = null;
    }
    this.emitState(null);
  }

  private stripShiranBreakInMessages(): void {
    const replyKeys: readonly string[] = SHIRAN_REQUIRED_REPLY_OPTION_KEYS;
    this.messages = this.messages.filter(
      (m) =>
        m.textKey !== SHIRAN_REQUIRED_REPLY_MESSAGE_KEY &&
        m.textKey !== SHIRAN_RELIEVED_REPLY_KEY &&
        !(m.textKey !== undefined && replyKeys.includes(m.textKey)),
    );
  }

  private ensureShiranBreakInMessage(read: boolean): void {
    const existing = this.messages.find(
      (m) => m.textKey === SHIRAN_REQUIRED_REPLY_MESSAGE_KEY,
    );
    if (existing) {
      existing.time = SHIRAN_BREAK_IN_ARRIVAL_TIME;
      existing.read = read;
      return;
    }
    this.messages.push({
      id: `msg-${++this.msgCounter}`,
      threadId: 'shiran',
      sender: 'SHIRAN',
      senderId: 'shiran',
      senderKey: 'phone.contact.shiranName',
      direction: 'incoming',
      text: i18n.t(SHIRAN_REQUIRED_REPLY_MESSAGE_KEY),
      textKey: SHIRAN_REQUIRED_REPLY_MESSAGE_KEY,
      time: SHIRAN_BREAK_IN_ARRIVAL_TIME,
      read,
    });
  }

  sendReply(text: string): PhoneMessage | null {
    const trimmed = text.trim();
    if (!trimmed) return null;
    const answersShiran = this.activeThread === 'shiran' && this.hasPendingShiranReply();
    const msg = this.addOutgoing('KFIR', trimmed, this.formatNow(), this.activeThread);
    if (answersShiran) this.completeShiranRequiredReply();
    this.emitState(null);
    return msg;
  }

  sendRequiredShiranReply(optionKey: string): PhoneMessage | null {
    if (!this.hasPendingShiranReply()) return null;
    if (!(SHIRAN_REQUIRED_REPLY_OPTION_KEYS as readonly string[]).includes(optionKey)) return null;
    const msg = this.addOutgoing('KFIR', i18n.t(optionKey), this.formatNow(), 'shiran', optionKey);
    this.completeShiranRequiredReply();
    this.emitState(null);
    return msg;
  }

  private completeShiranRequiredReply(): void {
    this.shiranBreakInAnswered = true;
    for (const msg of this.messages) {
      if (msg.textKey === SHIRAN_REQUIRED_REPLY_MESSAGE_KEY) msg.read = true;
    }
    if (this.pendingShiranReliefSec === null) this.pendingShiranReliefSec = 1.4;
  }

  // --- Reusable Incoming Call API (kept completely separate from chat history) ---

  triggerIncomingCall(options: IncomingCallOptions): void {
    this.activeCallOptions = options;
    this.callStatus = 'ringing';
    this.openedForCall = !this.open;
    this.open = true;
    sfx.playPhoneRing();
    this.emitCallChanged();
    this.emitState(null);
  }

  getActiveCall(): ActiveCallState | null {
    if (!this.activeCallOptions || !this.callStatus) return null;
    return {
      id: this.activeCallOptions.id,
      callerName: i18n.t(this.activeCallOptions.callerKey),
      subtitle: i18n.t(this.activeCallOptions.subtitleKey),
      status: this.callStatus,
    };
  }

  answerCall(): void {
    if (!this.activeCallOptions || this.callStatus !== 'ringing') return;
    this.callStatus = 'connected';
    this.activeCallOptions.onAnswer?.();
    this.emitCallChanged();
  }

  declineCall(): void {
    if (!this.activeCallOptions) return;
    const decline = this.activeCallOptions.onDecline;
    const ended = this.activeCallOptions.onEnd;
    this.activeCallOptions = null;
    this.callStatus = null;
    this.closeIfOpenedForCall();
    this.emitCallChanged();
    this.emitState(null);
    decline?.();
    ended?.();
  }

  endCall(): void {
    if (!this.activeCallOptions) return;
    const ended = this.activeCallOptions.onEnd;
    this.activeCallOptions = null;
    this.callStatus = null;
    this.closeIfOpenedForCall();
    this.emitCallChanged();
    this.emitState(null);
    ended?.();
  }

  openPhone(): void {
    this.openedForCall = false;
    this.open = true;
    // An unanswered break-in message from Shiran is the first thing he sees.
    if (this.hasPendingShiranReply()) this.activeThread = 'shiran';
    this.markThreadRead(this.activeThread);
    this.emitState(null);
  }

  closePhone(force = false): boolean {
    if (!force && !this.canClosePhone()) return false;
    if (this.activeCallOptions) {
      this.endCall();
    }
    if (!this.open) return true;
    this.open = false;
    this.openedForCall = false;
    this.emitState(null);
    return true;
  }

  private closeIfOpenedForCall(): void {
    if (!this.openedForCall) return;
    this.open = false;
    this.openedForCall = false;
  }

  toggle(): boolean {
    if (this.open) {
      this.closePhone();
    } else {
      this.openPhone();
    }
    return this.open;
  }

  private addOutgoing(
    sender: string,
    text: string,
    time: string,
    threadId: PhoneThreadId,
    textKey?: string,
  ): PhoneMessage {
    const msg: PhoneMessage = {
      id: `msg-${++this.msgCounter}`,
      threadId,
      sender,
      senderId: 'kfir',
      senderKey: 'speaker.KFIR',
      direction: 'outgoing',
      text,
      textKey,
      time,
      read: true,
    };
    this.messages.push(msg);
    return msg;
  }

  setClockProvider(provider: () => string): void {
    this.clockProvider = provider;
  }

  private formatNow(): string {
    if (this.clockProvider) {
      return this.clockProvider();
    }
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    return `${hh}:${mm}`;
  }

  exportSnapshot(): PhoneSnapshot {
    return {
      messages: this.messages.map((m) => ({ ...m })),
      activeThread: this.activeThread,
      msgCounter: this.msgCounter,
      sentMilestones: Array.from(this.sentMilestones),
      sentGroupEvents: Array.from(this.sentGroupEvents),
      pendingGroupQueue: this.pendingGroupQueue.map((q) => ({ ...q })),
      shiranBreakInAnswered: this.shiranBreakInAnswered,
      pendingShiranReliefSec: this.pendingShiranReliefSec,
    };
  }

  restoreSnapshot(snap: PhoneSnapshot): void {
    this.messages = snap.messages.map((m) => ({ ...m }));
    this.activeThread = snap.activeThread;
    this.msgCounter = snap.msgCounter;
    this.sentMilestones.clear();
    for (const id of snap.sentMilestones) this.sentMilestones.add(id);
    this.sentGroupEvents.clear();
    for (const id of snap.sentGroupEvents) this.sentGroupEvents.add(id);
    this.pendingGroupQueue.length = 0;
    for (const q of snap.pendingGroupQueue) this.pendingGroupQueue.push({ ...q });
    this.shiranBreakInAnswered =
      snap.shiranBreakInAnswered ??
      this.messages.some(
        (m) =>
          m.direction === 'outgoing' &&
          m.textKey !== undefined &&
          (SHIRAN_REQUIRED_REPLY_OPTION_KEYS as readonly string[]).includes(m.textKey),
      );
    this.pendingShiranReliefSec = snap.pendingShiranReliefSec ?? null;
    // A snapshot that never recorded the m8 milestone cannot contain the
    // break-in message: strip any seeded copy so restoring a pre-breach
    // snapshot never resurrects it. A recorded milestone restores the
    // message at its arrival time, pending until answered.
    if (!this.sentMilestones.has(SHIRAN_BREAK_IN_MILESTONE_ID)) {
      this.stripShiranBreakInMessages();
      this.shiranBreakInAnswered = false;
      this.pendingShiranReliefSec = null;
    } else {
      this.ensureShiranBreakInMessage(this.shiranBreakInAnswered);
    }
    this.activeCallOptions = null;
    this.callStatus = null;
    this.open = false;
    this.openedForCall = false;
    this.emitCallChanged();
    this.emitState(null);
  }

  private emitCallChanged(): void {
    this.eventBus?.emit('phone:callChanged', { active: this.activeCallOptions !== null });
  }

  private emitState(latestNotification: { sender: string; text: string } | null): void {
    this.eventBus?.emit('phone:changed', {
      open: this.isUiVisible(),
      unreadCount: this.getUnreadCount(),
      latestNotification: this.uiSuppressed ? null : latestNotification,
    });
  }
}
