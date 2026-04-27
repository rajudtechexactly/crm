import { Router } from "express";
import { validate } from "../../shared/middleware/validate.js";
import { asyncHandler } from "../../shared/middleware/asyncHandler.js";
import { requireTenant } from "../../shared/middleware/tenantContext.js";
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
