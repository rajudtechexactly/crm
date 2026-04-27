import { Check, CheckCheck } from "lucide-react";
import type { ChatMessage, ConversationMember } from "@crm/shared-types";

interface Props {
  message: ChatMessage;
  members: ConversationMember[];
  myUserId: string;
  isGroup: boolean;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Story 12.4 — "Seen at HH:MM" (DM) or "Seen by N" (group) under my last
 * own-message. Returns null if it's not my message OR no one's seen it
 * yet (absence is the right tell — no UI clutter for unseen messages).
 */
export function SeenReceipt({ message, members, myUserId, isGroup }: Props) {
  if (message.senderId !== myUserId) return null;

  const others = members.filter((m) => m.userId !== myUserId);
  const seenByOthers = others.filter(
    (m) => m.lastReadAt !== null && m.lastReadAt >= message.createdAt,
  );

  if (seenByOthers.length === 0) return null;

  if (!isGroup) {
    // DM: there's exactly one other member. Show their seen timestamp.
    const seenAt = seenByOthers[0]!.lastReadAt!;
    return (
      <div className="mt-0.5 flex items-center justify-end gap-1 px-1 text-[10px] text-slate-500">
        <CheckCheck className="h-3 w-3 text-brand-600" />
        Seen {formatTime(seenAt)}
      </div>
    );
  }

  // Group: count of other members who have seen this message.
  return (
    <div className="mt-0.5 flex items-center justify-end gap-1 px-1 text-[10px] text-slate-500">
      <Check className="h-3 w-3 text-brand-600" />
      Seen by {seenByOthers.length}
      {others.length > 1 && ` of ${others.length}`}
    </div>
  );
}
