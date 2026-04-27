import type { Prisma } from "@crm/db";
import type {
  ChatConversation,
  ChatMessage,
  ConversationMember as ConversationMemberDTO,
  ConversationType,
} from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { AppError, Errors } from "../../shared/errors.js";
import type {
  AddMemberBody,
  CreateConversationBody,
  MessageListQuery,
  SendMessageBody,
} from "./schema.js";

type Ctx = { userId: string; tenantId: string; role: string };

const MESSAGE_SELECT = {
  id: true,
  tenantId: true,
  conversationId: true,
  senderId: true,
  body: true,
  createdAt: true,
  // Story 12.5 — attachment fields (all nullable on the row).
  attachmentUrl: true,
  attachmentMimeType: true,
  attachmentName: true,
  attachmentSizeBytes: true,
  attachmentWidth: true,
  attachmentHeight: true,
  sender: { select: { id: true, name: true, email: true } },
} satisfies Prisma.MessageSelect;

type MessageRow = Prisma.MessageGetPayload<{ select: typeof MESSAGE_SELECT }>;

function toMessageDto(row: MessageRow): ChatMessage {
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    senderName: row.sender?.name ?? null,
    senderEmail: row.sender?.email ?? null,
    body: row.body,
    createdAt: row.createdAt.toISOString(),
    attachmentUrl: row.attachmentUrl,
    attachmentMimeType: row.attachmentMimeType,
    attachmentName: row.attachmentName,
    attachmentSizeBytes: row.attachmentSizeBytes,
    attachmentWidth: row.attachmentWidth,
    attachmentHeight: row.attachmentHeight,
  };
}

/**
 * Title rule:
 *  - GROUP: the explicit name set at creation.
 *  - DIRECT: the other member's name (or email fallback) — derived per-caller
 *    so each side sees the counterpart's label, not their own.
 */
function deriveTitle(
  type: ConversationType,
  name: string | null,
  members: ConversationMemberDTO[],
  forUserId: string,
): string {
  if (type === "GROUP") return name ?? "Untitled group";
  const other = members.find((m) => m.userId !== forUserId);
  if (!other) return "Direct message";
  return other.name ?? other.email;
}

async function loadConversationOrThrow(
  ctx: Ctx,
  conversationId: string,
): Promise<{
  id: string;
  type: ConversationType;
  name: string | null;
  createdById: string | null;
}> {
  const convo = await prisma().conversation.findFirst({
    where: { id: conversationId, members: { some: { userId: ctx.userId } } },
    select: { id: true, type: true, name: true, createdById: true },
  });
  if (!convo) throw Errors.notFound("Conversation not found");
  return convo;
}

async function loadMembers(
  conversationId: string,
): Promise<ConversationMemberDTO[]> {
  // ConversationMember isn't tenant-scoped — its tenant is the parent
  // conversation's. We've already established access via
  // loadConversationOrThrow, so reading members here is fine.
  const rows = await rawPrisma().conversationMember.findMany({
    where: { conversationId },
    select: {
      userId: true,
      joinedAt: true,
      lastReadAt: true,
      user: { select: { id: true, name: true, email: true } },
    },
    orderBy: { userId: "asc" },
  });
  return rows.map((r) => ({
    userId: r.userId,
    name: r.user?.name ?? null,
    email: r.user?.email ?? "",
    joinedAt: r.joinedAt.toISOString(),
    // Story 12.4 — read receipt. The FE compares to message.createdAt to
    // decide whether to render "Seen at" under your last own-message.
    lastReadAt: r.lastReadAt ? r.lastReadAt.toISOString() : null,
  }));
}

/**
 * Find-or-create the DIRECT conversation between two users in the same tenant.
 * Idempotent — calling twice returns the same conversation.
 */
async function findOrCreateDirect(
  ctx: Ctx,
  otherUserId: string,
): Promise<string> {
  if (otherUserId === ctx.userId) {
    throw new AppError(
      "RECIPIENT_INVALID",
      422,
      "You can't start a direct message with yourself",
    );
  }
  // Recipient must be in same tenant. User isn't tenant-scoped → explicit
  // check; 404 (not 403) avoids leaking existence of users in other tenants.
  const other = await rawPrisma().user.findFirst({
    where: { id: otherUserId, tenantId: ctx.tenantId },
    select: { id: true },
  });
  if (!other) throw Errors.notFound("User not found");

  // Look for an existing DIRECT convo where BOTH users are members.
  const existing = await prisma().conversation.findFirst({
    where: {
      type: "DIRECT",
      AND: [
        { members: { some: { userId: ctx.userId } } },
        { members: { some: { userId: otherUserId } } },
      ],
    },
    select: { id: true },
  });
  if (existing) return existing.id;

  const created = await prisma().conversation.create({
    data: {
      type: "DIRECT",
      createdById: ctx.userId,
      members: {
        create: [
          { userId: ctx.userId, addedById: ctx.userId },
          { userId: otherUserId, addedById: ctx.userId },
        ],
      },
    },
    select: { id: true },
  });
  return created.id;
}

async function createGroupConvo(
  ctx: Ctx,
  name: string,
  memberIds: string[],
): Promise<string> {
  // Dedup + drop self (creator is added explicitly below).
  const unique = Array.from(new Set(memberIds.filter((id) => id !== ctx.userId)));
  if (unique.length === 0) {
    throw new AppError(
      "GROUP_NO_MEMBERS",
      422,
      "A group needs at least one other member",
    );
  }
  // All members must be in the same tenant.
  const members = await rawPrisma().user.findMany({
    where: { id: { in: unique }, tenantId: ctx.tenantId },
    select: { id: true },
  });
  if (members.length !== unique.length) {
    throw Errors.notFound("One or more members not found in this tenant");
  }

  const created = await prisma().conversation.create({
    data: {
      type: "GROUP",
      name,
      createdById: ctx.userId,
      members: {
        create: [
          { userId: ctx.userId, addedById: ctx.userId },
          ...unique.map((id) => ({ userId: id, addedById: ctx.userId })),
        ],
      },
    },
    select: { id: true },
  });
  return created.id;
}

export async function createConversation(
  ctx: Ctx,
  input: CreateConversationBody,
): Promise<ChatConversation> {
  const id =
    input.type === "DIRECT"
      ? await findOrCreateDirect(ctx, input.otherUserId)
      : await createGroupConvo(ctx, input.name, input.memberIds);
  return getConversation(ctx, id);
}

export async function getConversation(
  ctx: Ctx,
  id: string,
): Promise<ChatConversation> {
  const convo = await loadConversationOrThrow(ctx, id);
  const members = await loadMembers(id);
  // Last message + my unread count.
  const last = await prisma().message.findFirst({
    where: { conversationId: id },
    orderBy: { createdAt: "desc" },
    select: { body: true, createdAt: true, senderId: true },
  });
  const myMember = await rawPrisma().conversationMember.findUnique({
    where: { conversationId_userId: { conversationId: id, userId: ctx.userId } },
    select: { lastReadAt: true },
  });
  const unreadCount = await prisma().message.count({
    where: {
      conversationId: id,
      ...(myMember?.lastReadAt
        ? { createdAt: { gt: myMember.lastReadAt } }
        : {}),
      // Don't count my own messages.
      NOT: { senderId: ctx.userId },
    },
  });
  return {
    id: convo.id,
    type: convo.type,
    title: deriveTitle(convo.type, convo.name, members, ctx.userId),
    members,
    createdById: convo.createdById,
    lastMessage: last?.body ?? null,
    lastMessageAt: last?.createdAt.toISOString() ?? null,
    lastMessageSenderId: last?.senderId ?? null,
    unreadCount,
  };
}

export async function listConversations(
  ctx: Ctx,
): Promise<ChatConversation[]> {
  // All convos I'm a member of, ordered by latest activity.
  const convos = await prisma().conversation.findMany({
    where: { members: { some: { userId: ctx.userId } } },
    orderBy: { updatedAt: "desc" },
    select: { id: true },
    take: 100,
  });
  // N+1 in shape but bounded at 100 + each is a couple of cheap queries.
  // Optimize when we feel pain.
  return Promise.all(convos.map((c) => getConversation(ctx, c.id)));
}

export async function listMessages(
  ctx: Ctx,
  conversationId: string,
  query: MessageListQuery,
): Promise<{
  rows: ChatMessage[];
  meta: { page: number; limit: number; total: number };
}> {
  await loadConversationOrThrow(ctx, conversationId);
  const skip = (query.page - 1) * query.limit;
  const where: Prisma.MessageWhereInput = { conversationId };
  const [rows, total] = await Promise.all([
    prisma().message.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip,
      take: query.limit,
      select: MESSAGE_SELECT,
    }),
    prisma().message.count({ where }),
  ]);
  return {
    rows: rows.map(toMessageDto),
    meta: { page: query.page, limit: query.limit, total },
  };
}

export async function send(
  ctx: Ctx,
  conversationId: string,
  input: SendMessageBody,
): Promise<{ message: ChatMessage; memberIds: string[] }> {
  // Story 12.3 AC2 — non-member POST → 403, not 404. Reads + management
  // routes still 404 (defense against enumeration); send is the path the
  // AC names explicitly. Two-step check: convo-exists-in-my-tenant → 404
  // miss; exists-but-not-a-member → 403.
  const convo = await prisma().conversation.findFirst({
    where: { id: conversationId },
    select: {
      id: true,
      members: { where: { userId: ctx.userId }, select: { userId: true } },
    },
  });
  if (!convo) throw Errors.notFound("Conversation not found");
  if (convo.members.length === 0) {
    throw Errors.forbidden("Not a member of this conversation");
  }

  const result = await prisma().$transaction(async (tx) => {
    const row = await tx.message.create({
      data: {
        tenantId: ctx.tenantId,
        conversationId,
        senderId: ctx.userId,
        body: input.body,
        // Story 12.5 — attachment fields are optional; Zod refine
        // ensures (body || attachment) is present.
        attachmentUrl: input.attachmentUrl ?? null,
        attachmentMimeType: input.attachmentMimeType ?? null,
        attachmentName: input.attachmentName ?? null,
        attachmentSizeBytes: input.attachmentSizeBytes ?? null,
        attachmentWidth: input.attachmentWidth ?? null,
        attachmentHeight: input.attachmentHeight ?? null,
      },
      select: MESSAGE_SELECT,
    });
    // Bump updatedAt on the parent so list ordering is fresh.
    await tx.conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
    return row;
  });

  // Member ids needed by the controller for the gateway emit. ConversationMember
  // not tenant-scoped → rawPrisma; we already authorized via load above.
  const memberRows = await rawPrisma().conversationMember.findMany({
    where: { conversationId },
    select: { userId: true },
  });
  return {
    message: toMessageDto(result),
    memberIds: memberRows.map((r) => r.userId),
  };
}

export async function markRead(
  ctx: Ctx,
  conversationId: string,
): Promise<{ readAt: Date }> {
  await loadConversationOrThrow(ctx, conversationId);
  const readAt = new Date();
  await rawPrisma().conversationMember.update({
    where: {
      conversationId_userId: { conversationId, userId: ctx.userId },
    },
    data: { lastReadAt: readAt },
  });
  return { readAt };
}

export async function addMember(
  ctx: Ctx,
  conversationId: string,
  input: AddMemberBody,
): Promise<{ conversation: ChatConversation; addedUserId: string }> {
  const convo = await loadConversationOrThrow(ctx, conversationId);
  if (convo.type !== "GROUP") {
    throw new AppError(
      "ADD_MEMBER_NOT_GROUP",
      422,
      "Members can only be added to group conversations",
    );
  }
  // Defense-in-depth: target must be in same tenant.
  const target = await rawPrisma().user.findFirst({
    where: { id: input.userId, tenantId: ctx.tenantId },
    select: { id: true },
  });
  if (!target) throw Errors.notFound("User not found");

  // Idempotent — if already a member, return without error.
  const existing = await rawPrisma().conversationMember.findUnique({
    where: {
      conversationId_userId: { conversationId, userId: input.userId },
    },
    select: { userId: true },
  });
  if (!existing) {
    await rawPrisma().conversationMember.create({
      data: {
        conversationId,
        userId: input.userId,
        addedById: ctx.userId,
      },
    });
    await prisma().conversation.update({
      where: { id: conversationId },
      data: { updatedAt: new Date() },
    });
  }

  return {
    conversation: await getConversation(ctx, conversationId),
    addedUserId: input.userId,
  };
}

export async function removeMember(
  ctx: Ctx,
  conversationId: string,
  userIdToRemove: string,
): Promise<{ removedUserId: string }> {
  const convo = await loadConversationOrThrow(ctx, conversationId);
  if (convo.type !== "GROUP") {
    throw new AppError(
      "REMOVE_MEMBER_NOT_GROUP",
      422,
      "Members can only be removed from group conversations",
    );
  }
  // Only the creator can remove other members; anyone can remove themselves.
  if (userIdToRemove !== ctx.userId && convo.createdById !== ctx.userId) {
    throw Errors.forbidden(
      "Only the group creator can remove other members",
    );
  }
  await rawPrisma().conversationMember.deleteMany({
    where: { conversationId, userId: userIdToRemove },
  });
  await prisma().conversation.update({
    where: { id: conversationId },
    data: { updatedAt: new Date() },
  });
  // Don't reload the conversation — if the caller removed themselves they
  // no longer have access. Controller returns 204 + emits a refetch hint
  // to the room so remaining members + the kicked user's other tabs
  // refresh their lists.
  return { removedUserId: userIdToRemove };
}
