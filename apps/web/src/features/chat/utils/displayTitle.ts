import type { ChatConversation } from "@crm/shared-types";

/**
 * Story 12.3 — present GROUP titles with a leading `#` (channel-style),
 * idempotent so a user-typed `#general` doesn't become `##general`. Storage
 * is unchanged — the prefix is presentation-only. DIRECT titles pass
 * through untouched (they're a person's name, not a channel).
 */
export function displayConversationTitle(c: {
  type: ChatConversation["type"];
  title: string;
}): string {
  if (c.type !== "GROUP") return c.title;
  const trimmed = c.title.trim();
  if (trimmed.length === 0) return "#group";
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}
