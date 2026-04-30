import { randomUUID } from "node:crypto";
import type { Request, Response } from "express";
import { ok, created } from "../../shared/response.js";
import { paged } from "../../shared/paging.js";
import {
  emitToConversation,
  emitToUser,
  joinUserToConversation,
} from "../../shared/chat/gateway.js";
import { fileStorage } from "../../shared/storage/FileStorage.js";
import { AppError } from "../../shared/errors.js";
import * as service from "./service.js";
import * as callsHistory from "./calls-history.service.js";

export async function createConversation(
  req: Request,
  res: Response,
): Promise<void> {
  const dto = await service.createConversation(req.context!, req.body);
  // Pull all member sockets into the new conversation room so they get
  // real-time messages without reconnecting. Then notify each member that
  // the conversation exists (FE listens to refetch the list).
  for (const m of dto.members) {
    joinUserToConversation(m.userId, dto.id);
    emitToUser(m.userId, "chat:conversation:added", dto);
  }
  created(res, dto);
}

export async function listConversations(
  req: Request,
  res: Response,
): Promise<void> {
  const rows = await service.listConversations(req.context!);
  ok(res, rows);
}

export async function getConversation(
  req: Request,
  res: Response,
): Promise<void> {
  const dto = await service.getConversation(req.context!, req.params.id!);
  ok(res, dto);
}

export async function listMessages(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as Parameters<
    typeof service.listMessages
  >[2];
  const { rows, meta } = await service.listMessages(
    req.context!,
    req.params.id!,
    query,
  );
  paged(res, rows, meta.total, { page: meta.page, limit: meta.limit });
}

export async function send(req: Request, res: Response): Promise<void> {
  const { message, memberIds } = await service.send(
    req.context!,
    req.params.id!,
    req.body,
  );
  // Fan-out to every member's socket via the per-conversation room.
  // Fall through silently if the gateway isn't initialized (e.g. unit
  // tests) — the message is persisted; clients see it on next history fetch.
  emitToConversation(message.conversationId, "chat:message:new", message);
  void memberIds;
  created(res, message);
}

export async function markRead(req: Request, res: Response): Promise<void> {
  const { readAt } = await service.markRead(req.context!, req.params.id!);
  // Story 12.4 — broadcast the read marker to the room so the other side
  // can render "Seen at HH:MM" without polling. Reader's own tabs also
  // get it (live-update of unread badges across devices).
  emitToConversation(req.params.id!, "chat:conversation:read", {
    conversationId: req.params.id!,
    userId: req.context!.userId,
    readAt: readAt.toISOString(),
  });
  res.status(204).send();
}

// Story 12.7 — Call history.
export async function listCallsInConversation(
  req: Request,
  res: Response,
): Promise<void> {
  const page = Number(req.query.page ?? 1) || 1;
  const limit = Number(req.query.limit ?? 50) || 50;
  const { rows, meta } = await callsHistory.listCallsInConversation(
    req.context!,
    req.params.id!,
    page,
    limit,
  );
  paged(res, rows, meta.total, { page: meta.page, limit: meta.limit });
}

export async function addMember(req: Request, res: Response): Promise<void> {
  const { conversation, addedUserId } = await service.addMember(
    req.context!,
    req.params.id!,
    req.body,
  );
  joinUserToConversation(addedUserId, conversation.id);
  emitToUser(addedUserId, "chat:conversation:added", conversation);
  emitToConversation(
    conversation.id,
    "chat:conversation:added",
    conversation,
  );
  ok(res, conversation);
}

/**
 * Story 12.5 — POST /chat/uploads (multipart). Multer middleware in routes.ts
 * has already validated the mime + size cap; this handler just hands the
 * buffer to FileStorage and returns the result the FE then embeds in a
 * subsequent /chat/conversations/:id/messages call.
 */
export async function uploadAttachment(
  req: Request,
  res: Response,
): Promise<void> {
  const file = req.file;
  if (!file) throw new AppError("ATTACHMENT_REQUIRED", 400, "File required");
  const result = await fileStorage().uploadChatAttachment({
    buffer: file.buffer,
    mimeType: file.mimetype,
    tenantId: req.context!.tenantId,
    uploadId: randomUUID(),
  });
  ok(res, {
    url: result.url,
    mimeType: file.mimetype,
    name: file.originalname,
    sizeBytes: result.bytes,
    width: result.width,
    height: result.height,
  });
}

export async function removeMember(
  req: Request,
  res: Response,
): Promise<void> {
  // 204 because if the caller removed themselves, they no longer have
  // access to the convo to render — FE refetches the conversations list
  // either way. Notify remaining members so their lists drop the row.
  await service.removeMember(
    req.context!,
    req.params.id!,
    req.params.userId!,
  );
  emitToConversation(req.params.id!, "chat:conversation:added", {
    id: req.params.id!,
    /* refetch hint */
  });
  res.status(204).send();
}
