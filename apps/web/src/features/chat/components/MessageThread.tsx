import { useEffect, useRef } from "react";
import { MessageSquareText } from "lucide-react";
import type { ConversationMember } from "@crm/shared-types";
import { useMessages } from "../api/useMessages";
import { MessageBubble } from "./MessageBubble";
import { SeenReceipt } from "./SeenReceipt";
import { TypingIndicator } from "./TypingIndicator";
import { useTypers } from "../socket/useTypingStore";
import { useAuthStore } from "@/shared/auth/store";

interface Props {
  conversationId: string;
  conversationTitle: string;
  isGroup: boolean;
  /** Story 12.4 — passed in from MessagesPage so SeenReceipt can render. */
  members: ConversationMember[];
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function dayKey(iso: string): string {
  return iso.slice(0, 10);
}

export function MessageThread({
  conversationId,
  conversationTitle,
  isGroup,
  members,
}: Props) {
  const me = useAuthStore((s) => s.user);
  const { data, isLoading, isError } = useMessages(conversationId, 1, 50);
  const typers = useTypers(conversationId);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const userPinnedToBottom = useRef(true);

  function onScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    userPinnedToBottom.current = distanceFromBottom < 60;
  }

  useEffect(() => {
    if (!data || !userPinnedToBottom.current) return;
    const el = scrollRef.current;
    if (!el) return;
    requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    });
  }, [data]);

  if (isLoading) {
    return (
      <div className="flex flex-1 flex-col gap-2 p-5">
        {Array.from({ length: 6 }).map((_, i) => (
          <div
            key={i}
            className={`h-10 animate-pulse rounded-2xl bg-slate-100 ${
              i % 2 ? "ml-auto w-1/3" : "w-1/2"
            }`}
          />
        ))}
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-1 items-center justify-center p-12 text-sm text-rose-600">
        Couldn't load this conversation.
      </div>
    );
  }

  const rows = (data?.rows ?? []).slice().reverse();

  if (rows.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-12 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
          <MessageSquareText className="h-7 w-7" />
        </div>
        <div className="text-sm font-medium text-slate-900">
          No messages in {conversationTitle} yet
        </div>
        <p className="max-w-sm text-xs text-slate-500">
          Send the first one below.
        </p>
      </div>
    );
  }

  let lastDay = "";
  let lastSenderId: string | null = null;
  // Story 12.4 — find the index of my LAST own-message so we can render
  // SeenReceipt under it only (Slack/iMessage convention; per-message
  // receipts are visual noise).
  const lastOwnIdx = (() => {
    for (let i = rows.length - 1; i >= 0; i--) {
      if (rows[i]!.senderId === me?.id) return i;
    }
    return -1;
  })();

  return (
    <div
      ref={scrollRef}
      onScroll={onScroll}
      className="flex-1 overflow-y-auto px-4 py-5"
    >
      <div className="flex flex-col gap-2">
        {rows.map((msg, i) => {
          const day = dayKey(msg.createdAt);
          const showDayDivider = day !== lastDay;
          if (showDayDivider) lastSenderId = null;
          lastDay = day;
          // In groups, label each new sender's run of consecutive messages.
          const showSender =
            isGroup &&
            msg.senderId !== me?.id &&
            msg.senderId !== lastSenderId;
          lastSenderId = msg.senderId;
          return (
            <div key={msg.id}>
              {showDayDivider && (
                <div className="my-3 flex items-center gap-3">
                  <div className="h-px flex-1 bg-slate-200" />
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                    {formatDate(msg.createdAt)}
                  </div>
                  <div className="h-px flex-1 bg-slate-200" />
                </div>
              )}
              <MessageBubble
                message={msg}
                fromMe={msg.senderId === me?.id}
                showSender={showSender}
              />
              {i === lastOwnIdx && me?.id && (
                <SeenReceipt
                  message={msg}
                  members={members}
                  myUserId={me.id}
                  isGroup={isGroup}
                />
              )}
            </div>
          );
        })}
        <TypingIndicator typers={typers} />
      </div>
    </div>
  );
}
