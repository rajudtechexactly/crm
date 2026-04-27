import { Link, useParams } from "react-router-dom";
import { MessageSquare, Users } from "lucide-react";
import type { ChatConversation } from "@crm/shared-types";
import { useAuthStore } from "@/shared/auth/store";
import { cn } from "@/shared/utils/cn";
import { useConversations } from "../api/useConversations";
import { displayConversationTitle } from "../utils/displayTitle";

function relTime(iso: string | null): string {
  if (!iso) return "";
  const ms = Date.now() - new Date(iso).getTime();
  const m = Math.floor(ms / 60_000);
  if (m < 1) return "Now";
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
  });
}

function initials(label: string): string {
  return label
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + "…" : s;
}

interface ItemProps {
  conv: ChatConversation;
  active: boolean;
  myUserId: string | undefined;
}

function Row({ conv, active, myUserId }: ItemProps) {
  const isGroup = conv.type === "GROUP";
  const lastFromMe = conv.lastMessageSenderId === myUserId;
  const displayTitle = displayConversationTitle(conv);
  return (
    <Link
      to={`/messages/${conv.id}`}
      className={cn(
        "flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors",
        active ? "bg-brand-50" : "hover:bg-slate-50",
      )}
    >
      <div
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold text-white",
          isGroup ? "bg-emerald-600" : "bg-brand-600",
        )}
      >
        {isGroup ? <Users className="h-4 w-4" /> : initials(displayTitle)}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <div
            className={cn(
              "truncate text-sm font-medium",
              active ? "text-brand-700" : "text-slate-900",
            )}
          >
            {displayTitle}
            {isGroup && (
              <span className="ml-1.5 text-[10px] font-normal text-slate-400">
                · {conv.members.length}
              </span>
            )}
          </div>
          <div className="shrink-0 text-[10px] tabular-nums text-slate-400">
            {relTime(conv.lastMessageAt)}
          </div>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div
            className={cn(
              "truncate text-xs",
              conv.unreadCount > 0
                ? "font-semibold text-slate-700"
                : "text-slate-500",
            )}
          >
            {conv.lastMessage ? (
              <>
                {lastFromMe && <span className="text-slate-400">You: </span>}
                {truncate(conv.lastMessage, 60)}
              </>
            ) : (
              <span className="italic text-slate-400">No messages yet</span>
            )}
          </div>
          {conv.unreadCount > 0 && (
            <span className="inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold text-white">
              {conv.unreadCount > 99 ? "99+" : conv.unreadCount}
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}

export function ConversationList() {
  const { conversationId } = useParams<{ conversationId: string }>();
  const me = useAuthStore((s) => s.user);
  const { data, isLoading, isError } = useConversations();
  const conversations = data ?? [];

  if (isLoading) {
    return (
      <div className="space-y-2 p-3">
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="h-14 animate-pulse rounded-lg bg-slate-100" />
        ))}
      </div>
    );
  }
  if (isError) {
    return (
      <div className="p-4 text-center text-xs text-rose-600">
        Couldn't load conversations.
      </div>
    );
  }
  if (conversations.length === 0) {
    return (
      <div className="flex flex-col items-center gap-2 p-8 text-center">
        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-slate-400">
          <MessageSquare className="h-5 w-5" />
        </div>
        <div className="text-xs font-medium text-slate-700">
          No conversations yet
        </div>
        <p className="text-[11px] text-slate-500">
          Use the New button above to start one with a teammate.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-0.5 p-2">
      {conversations.map((c) => (
        <Row
          key={c.id}
          conv={c}
          active={c.id === conversationId}
          myUserId={me?.id}
        />
      ))}
    </div>
  );
}
