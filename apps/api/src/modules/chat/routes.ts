import { Router, type NextFunction, type Request, type Response } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
import {
  chatAttachmentUpload,
  mapChatAttachmentMulterError,
} from "../../shared/upload.js";
import {
  addMemberBodySchema,
  conversationIdParamSchema,
  createConversationBodySchema,
  memberParamSchema,
  messageListQuerySchema,
  sendMessageBodySchema,
} from "./schema.js";
import * as controller from "./controller.js";

export const chatRouter = Router();

chatRouter.use(...requireTenant);

// Story 12.5 — wraps multer.single() so size-limit / bad-mime errors surface
// as our standard AppError envelope (413 for too-large per AC2; 422 for bad
// mime). Without this, multer's MulterError propagates raw → 500.
function chatAttachmentMiddleware(
  req: Request,
  res: Response,
  next: NextFunction,
): void {
  chatAttachmentUpload.single("file")(req, res, (err: unknown) => {
    if (err) return next(mapChatAttachmentMulterError(err));
    next();
  });
}

// Conversations
chatRouter.post(
  "/conversations",
  validate(createConversationBodySchema, "body"),
  asyncHandler(controller.createConversation),
);
chatRouter.get(
  "/conversations",
  asyncHandler(controller.listConversations),
);
chatRouter.get(
  "/conversations/:id",
  validate(conversationIdParamSchema, "params"),
  asyncHandler(controller.getConversation),
);

// Messages within a conversation
chatRouter.get(
  "/conversations/:id/messages",
  validate(conversationIdParamSchema, "params"),
  validate(messageListQuerySchema, "query"),
  asyncHandler(controller.listMessages),
);
chatRouter.post(
  "/conversations/:id/messages",
  validate(conversationIdParamSchema, "params"),
  validate(sendMessageBodySchema, "body"),
  asyncHandler(controller.send),
);
chatRouter.post(
  "/conversations/:id/read",
  validate(conversationIdParamSchema, "params"),
  asyncHandler(controller.markRead),
);

// Story 12.5 — chat attachment upload (multipart). Two-step flow: client
// uploads → receives the URL + metadata → embeds those in a subsequent
// /messages POST. Decouples upload latency from message persistence.
chatRouter.post(
  "/uploads",
  chatAttachmentMiddleware,
  asyncHandler(controller.uploadAttachment),
);

// Story 12.7 — call history
chatRouter.get(
  "/conversations/:id/calls",
  validate(conversationIdParamSchema, "params"),
  asyncHandler(controller.listCallsInConversation),
);

// Group membership
chatRouter.post(
  "/conversations/:id/members",
  validate(conversationIdParamSchema, "params"),
  validate(addMemberBodySchema, "body"),
  asyncHandler(controller.addMember),
);
chatRouter.delete(
  "/conversations/:id/members/:userId",
  validate(memberParamSchema, "params"),
  asyncHandler(controller.removeMember),
);
