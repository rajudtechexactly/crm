import { z } from "zod";

/**
 * Story 12.3 — chat zod schemas.
 *
 * Conversation creation is one endpoint with a discriminated body so DMs
 * and groups don't sprout parallel routes:
 *   { type: "DIRECT", otherUserId } → idempotent find-or-create
 *   { type: "GROUP",  name, memberIds } → always creates new
 */

const directConversationSchema = z.object({
  type: z.literal("DIRECT"),
  otherUserId: z.string().uuid(),
});

const groupConversationSchema = z.object({
  type: z.literal("GROUP"),
  name: z.string().trim().min(1).max(100),
  memberIds: z.array(z.string().uuid()).min(1).max(50),
});

export const createConversationBodySchema = z.discriminatedUnion("type", [
  directConversationSchema,
  groupConversationSchema,
]);
export type CreateConversationBody = z.infer<typeof createConversationBodySchema>;

export const sendMessageBodySchema = z.object({
  body: z.string().trim().min(1).max(4000),
});
export type SendMessageBody = z.infer<typeof sendMessageBodySchema>;

export const messageListQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(200).default(50),
});
export type MessageListQuery = z.infer<typeof messageListQuerySchema>;

export const addMemberBodySchema = z.object({
  userId: z.string().uuid(),
});
export type AddMemberBody = z.infer<typeof addMemberBodySchema>;

export const conversationIdParamSchema = z.object({
  id: z.string().uuid(),
});

export const memberParamSchema = z.object({
  id: z.string().uuid(),
  userId: z.string().uuid(),
});
