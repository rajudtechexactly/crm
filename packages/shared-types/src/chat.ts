// Story 12.3 — chat shared types: Conversation-as-primitive.

export type ConversationType = "DIRECT" | "GROUP";

/** Member of a conversation, with the user details denormalized for the UI. */
export interface ConversationMember {
  userId: string;
  name: string | null;
  email: string;
  joinedAt: string;
  /** Story 12.4 — when this member last opened the convo (per-member read marker). */
  lastReadAt: string | null;
}

/** Full conversation summary for the list + thread header. */
export interface ChatConversation {
  id: string;
  type: ConversationType;
  /** GROUP: the user-set name. DIRECT: derived label (other member's name) for the list. */
  title: string;
  /** Always sorted by userId for stable rendering. */
  members: ConversationMember[];
  createdById: string | null;
  /** Last message body preview; null if the convo has no messages yet. */
  lastMessage: string | null;
  lastMessageAt: string | null;
  lastMessageSenderId: string | null;
  /** Unread for me — messages newer than my member.lastReadAt. */
  unreadCount: number;
}

/** A message in a conversation. */
export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string | null;
  /** May be null if the sender has been deleted. */
  senderName: string | null;
  senderEmail: string | null;
  body: string;
  createdAt: string;
  // Story 12.5 — single optional attachment per message. All six are
  // null when the message is text-only.
  attachmentUrl: string | null;
  attachmentMimeType: string | null;
  attachmentName: string | null;
  attachmentSizeBytes: number | null;
  attachmentWidth: number | null;
  attachmentHeight: number | null;
}

/** Story 12.5 — response shape from POST /chat/uploads. */
export interface ChatAttachmentUploadResult {
  url: string;
  mimeType: string;
  name: string;
  sizeBytes: number;
  width: number | null;
  height: number | null;
}

/** Server-emitted Socket.IO event names. */
export const CHAT_EVENTS = {
  /** New message in a conversation I'm a member of. */
  MESSAGE_NEW: "chat:message:new",
  /** I was added to a new conversation; my socket should join the room. */
  CONVERSATION_ADDED: "chat:conversation:added",
  /** Story 12.4 — a member of this conversation just marked it read. */
  CONVERSATION_READ: "chat:conversation:read",
  /** Story 12.4 — client → server: typing in this conversation. */
  TYPING: "chat:typing",
  /** Story 12.4 — server → room: this user is typing (excludes the sender). */
  TYPING_FROM: "chat:typing:from",
} as const;

export type ChatEventName = (typeof CHAT_EVENTS)[keyof typeof CHAT_EVENTS];

/** Story 12.4 — payload for `chat:conversation:read`. */
export interface ConversationReadEvent {
  conversationId: string;
  userId: string;
  readAt: string;
}

/** Story 12.4 — payload for `chat:typing:from`. */
export interface TypingFromEvent {
  conversationId: string;
  userId: string;
  name: string;
  expiresAt: string;
}

// ─── Story 12.6 — Video / audio calls (WebRTC mesh, ≤4 participants) ──────

export type CallMode = "AUDIO" | "VIDEO";

export const CALL_EVENTS = {
  // client → server
  INVITE: "call:invite",
  ACCEPT: "call:accept",
  REJECT: "call:reject",
  CANCEL: "call:cancel",
  LEAVE: "call:leave",
  OFFER: "call:offer",
  ANSWER: "call:answer",
  ICE: "call:ice",
  STATE: "call:state",
  RECORDING_START: "call:recording-start",
  RECORDING_STOP: "call:recording-stop",
  // server → client
  INCOMING: "call:incoming",
  REJECTED: "call:rejected",
  PARTICIPANTS: "call:participants",
  PARTICIPANT_LEFT: "call:participant-left",
  ENDED: "call:ended",
} as const;

export type CallEventName = (typeof CALL_EVENTS)[keyof typeof CALL_EVENTS];

/** Reasons the server may end / reject a call. */
export type CallRejectReason =
  | "CALL_FULL"
  | "GROUP_TOO_LARGE"
  | "NOT_MEMBER"
  | "DECLINED"
  | "TIMEOUT"
  | "INITIATOR_LEFT";

export interface CallInvitePayload {
  conversationId: string;
  mode: CallMode;
}

export interface CallIncomingPayload {
  callId: string;
  conversationId: string;
  mode: CallMode;
  fromUserId: string;
  fromName: string;
}

export interface CallAcceptPayload {
  callId: string;
}

export interface CallRejectPayload {
  callId: string;
  reason?: CallRejectReason;
}

export interface CallCancelPayload {
  callId: string;
}

export interface CallLeavePayload {
  callId: string;
}

/** Server → all participants whenever the roster changes. */
export interface CallParticipantsPayload {
  callId: string;
  /** Stable insertion order. */
  participants: { userId: string; name: string }[];
}

export interface CallParticipantLeftPayload {
  callId: string;
  userId: string;
}

/**
 * Portable structural types for SDP / ICE payloads — avoids depending on
 * the DOM `RTCSessionDescriptionInit` / `RTCIceCandidateInit` globals on
 * the server, which only relays them as opaque blobs.
 */
export interface SdpDescription {
  type: "offer" | "answer" | "pranswer" | "rollback";
  sdp?: string;
}

export interface IceCandidate {
  candidate?: string;
  sdpMid?: string | null;
  sdpMLineIndex?: number | null;
  usernameFragment?: string | null;
}

export interface CallOfferPayload {
  callId: string;
  toUserId: string;
  /** Set on emit; server adds `fromUserId` when relaying. */
  fromUserId?: string;
  sdp: SdpDescription;
}

export interface CallAnswerPayload {
  callId: string;
  toUserId: string;
  fromUserId?: string;
  sdp: SdpDescription;
}

export interface CallIcePayload {
  callId: string;
  toUserId: string;
  fromUserId?: string;
  candidate: IceCandidate;
}

/** Mute / camera-off / screen-share / recording broadcast. */
export interface CallStatePayload {
  callId: string;
  fromUserId?: string;
  audio: boolean;
  video: boolean;
  /** Story 12.7 — peer is currently sharing their screen. */
  screenSharing?: boolean;
  /** Story 12.7 — peer is currently recording the call. */
  recording?: boolean;
}

export interface CallRejectedPayload {
  callId: string;
  reason: CallRejectReason;
}

export interface CallEndedPayload {
  callId: string;
  reason?: CallRejectReason;
}

// ─── Story 12.7 — Call history (persisted) ────────────────────────────────

export interface CallHistoryParticipant {
  userId: string;
  name: string;
  joinedAt: string;
  leftAt: string | null;
}

export interface CallHistoryEntry {
  id: string;
  conversationId: string;
  mode: CallMode;
  initiatorUserId: string;
  startedAt: string;
  endedAt: string | null;
  endedReason: string | null;
  /** Convenience: ms between started and ended; null while in-progress. */
  durationMs: number | null;
  participants: CallHistoryParticipant[];
}

export interface CallRecordingStartPayload {
  callId: string;
}
export interface CallRecordingStopPayload {
  callId: string;
}
