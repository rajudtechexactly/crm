// Story 12.7 — Call history list service. Read-only — calls are written
// by the gateway, not by REST.

import type { CallHistoryEntry } from "@crm/shared-types";
import { prisma } from "../../shared/db.js";
import { rawPrisma } from "../../shared/db-escape.js";
import { Errors } from "../../shared/errors.js";

type Ctx = { userId: string; tenantId: string; role: string };

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export async function listCallsInConversation(
  ctx: Ctx,
  conversationId: string,
  page = 1,
  limit = DEFAULT_LIMIT,
): Promise<{
  rows: CallHistoryEntry[];
  meta: { page: number; limit: number; total: number };
}> {
  // Verify membership via the same path used for messages — convo lookup
  // on the tenant-scoped client + members.some(userId).
  const convo = await prisma().conversation.findFirst({
    where: {
      id: conversationId,
      members: { some: { userId: ctx.userId } },
    },
    select: { id: true },
  });
  if (!convo) throw Errors.notFound("Conversation not found");

  const safeLimit = Math.min(Math.max(limit, 1), MAX_LIMIT);
  const skip = (Math.max(page, 1) - 1) * safeLimit;

  const [rows, total] = await Promise.all([
    rawPrisma().call.findMany({
      where: { tenantId: ctx.tenantId, conversationId },
      include: {
        participants: {
          select: { userId: true, name: true, joinedAt: true, leftAt: true },
          orderBy: { joinedAt: "asc" },
        },
      },
      orderBy: { startedAt: "desc" },
      skip,
      take: safeLimit,
    }),
    rawPrisma().call.count({
      where: { tenantId: ctx.tenantId, conversationId },
    }),
  ]);

  return {
    rows: rows.map(toDto),
    meta: { page: Math.max(page, 1), limit: safeLimit, total },
  };
}

function toDto(row: {
  id: string;
  conversationId: string;
  mode: string;
  initiatorUserId: string;
  startedAt: Date;
  endedAt: Date | null;
  endedReason: string | null;
  participants: {
    userId: string;
    name: string;
    joinedAt: Date;
    leftAt: Date | null;
  }[];
}): CallHistoryEntry {
  const durationMs = row.endedAt
    ? row.endedAt.getTime() - row.startedAt.getTime()
    : null;
  return {
    id: row.id,
    conversationId: row.conversationId,
    mode: row.mode === "AUDIO" ? "AUDIO" : "VIDEO",
    initiatorUserId: row.initiatorUserId,
    startedAt: row.startedAt.toISOString(),
    endedAt: row.endedAt ? row.endedAt.toISOString() : null,
    endedReason: row.endedReason,
    durationMs,
    participants: row.participants.map((p) => ({
      userId: p.userId,
      name: p.name,
      joinedAt: p.joinedAt.toISOString(),
      leftAt: p.leftAt ? p.leftAt.toISOString() : null,
    })),
  };
}
