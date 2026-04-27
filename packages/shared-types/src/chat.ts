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
