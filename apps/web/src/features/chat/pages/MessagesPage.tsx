import { useEffect, useState } from "react";
import { useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Bell, BellOff, MessageSquare, Plus, Users } from "lucide-react";
import { toast } from "sonner";
import type {
  ChatConversation,
  ChatMessage,
  ConversationReadEvent,
  TypingFromEvent,
} from "@crm/shared-types";
import { Button } from "@/shared/ui/Button";
import { useBranding } from "@/shared/branding/useBranding";
import { useAuthStore } from "@/shared/auth/store";
import { ConversationList } from "../components/ConversationList";
import { MessageThread } from "../components/MessageThread";
import { MessageComposer } from "../components/MessageComposer";
import { CreateConversationDialog } from "../components/CreateConversationDialog";
import { CallButton } from "../components/CallButton";
import { useChatSocket } from "../socket/useChatSocket";
import { useConversations } from "../api/useConversations";
import { useMarkConversationRead } from "../api/useMarkMessageRead";
import { useTypingStore } from "../socket/useTypingStore";
import { useMuteStore } from "../utils/muteStore";
import { playMessageChime } from "../utils/sound";
import { displayConversationTitle } from "../utils/displayTitle";

function EmptyChatPane({ onNew }: { onNew: () => void }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-12 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
        <MessageSquare className="h-7 w-7" />
      </div>
      <h2 className="text-base font-semibold text-slate-900">
        Pick a conversation
      </h2>
      <p className="max-w-sm text-sm text-slate-500">
        Select one on the left, or start a new direct or group chat.
      </p>
      <Button onClick={onNew} variant="outline">
        <Plus className="mr-1.5 h-4 w-4" />
        New conversation
      </Button>
    </div>
  );
}

export function MessagesPage() {
  useBranding("Messages");
  const { conversationId } = useParams<{ conversationId: string }>();
  const me = useAuthStore((s) => s.user);
  const status = useChatSocket((s) => s.status);
  const onSocket = useChatSocket((s) => s.on);
  const qc = useQueryClient();
  const { data: conversations } = useConversations();
  const markRead = useMarkConversationRead();
  const muted = useMuteStore((s) => s.muted);
  const toggleMute = useMuteStore((s) => s.toggle);
  const setTyper = useTypingStore((s) => s.setTyper);
  const [createOpen, setCreateOpen] = useState(false);

  // Subscribe to chat:* events whenever the socket flips to connected.
  useEffect(() => {
    if (status !== "connected") return;
    const offMsg = onSocket<ChatMessage>("chat:message:new", (msg) => {
      qc.setQueryData(
        ["chat", "messages", msg.conversationId, 1, 50],
        (
          old:
            | {
                rows: ChatMessage[];
                meta: { page: number; limit: number; total: number };
              }
            | undefined,
        ) => {
          if (!old) return old;
          if (old.rows.some((m) => m.id === msg.id)) return old;
          return {
            ...old,
            rows: [msg, ...old.rows],
            meta: { ...old.meta, total: old.meta.total + 1 },
          };
        },
      );
      qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
      // Story 12.4 — chime on every incoming message that isn't mine and
      // isn't muted. We deliberately DON'T also gate on focused/in-convo —
      // the original "looking-at-it" suppression made the feature feel
      // broken when testing, and Slack/iMessage/WhatsApp Web all chime
      // unconditionally. Mute the bell if you don't want sound.
      const isMine = msg.senderId === me?.id;
      // eslint-disable-next-line no-console
      console.debug("[chat] message arrived", {
        from: msg.senderName ?? msg.senderEmail,
        isMine,
        muted,
        willChime: !isMine && !muted,
      });
      if (!isMine && !muted) {
        playMessageChime();
      }
    });
    const offAdded = onSocket<ChatConversation>(
      "chat:conversation:added",
      () => {
        qc.invalidateQueries({ queryKey: ["chat", "conversations"] });
      },
    );
    // Story 12.4 — read receipts. Patch the conversations cache so the
    // member's lastReadAt bumps live; SeenReceipt re-renders under the
    // sender's last own-message.
    const offRead = onSocket<ConversationReadEvent>(
      "chat:conversation:read",
      (evt) => {
        qc.setQueryData<ChatConversation[] | undefined>(
          ["chat", "conversations"],
          (old) => {
            if (!old) return old;
            return old.map((c) =>
              c.id !== evt.conversationId
                ? c
                : {
                    ...c,
                    members: c.members.map((m) =>
                      m.userId === evt.userId
                        ? { ...m, lastReadAt: evt.readAt }
                        : m,
                    ),
                  },
            );
          },
        );
      },
    );
    // Story 12.4 — typing indicators. Feed the per-convo typing store;
    // 1s tick prunes expired entries.
    const offTyping = onSocket<TypingFromEvent>("chat:typing:from", (evt) => {
      setTyper(evt.conversationId, evt.userId, evt.name, evt.expiresAt);
    });
    return () => {
      offMsg();
      offAdded();
      offRead();
      offTyping();
    };
  }, [status, onSocket, qc, me?.id, conversationId, muted, setTyper]);

  const activeConversation = conversations?.find(
    (c) => c.id === conversationId,
  );

  // Auto-mark-as-read when opening a conversation with unread messages.
  useEffect(() => {
    if (!activeConversation || activeConversation.unreadCount === 0) return;
    void markRead.mutateAsync(activeConversation.id).catch(() => {
      // Silent — failure surfaces naturally on next render via stale unread count.
    });
  }, [activeConversation?.id, activeConversation?.unreadCount]);

  return (
    <div className="flex h-[calc(100vh-3.5rem)] flex-col">
      <div className="border-b border-slate-200 bg-white px-6 py-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
          Communicate
        </p>
        <div className="mt-1 flex items-baseline justify-between gap-4">
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Messages
          </h1>
          <div className="flex items-center gap-2">
            {/* Story 12.4 — bell toggle mutes the chime page-wide;
                persisted in localStorage. */}
            <button
              type="button"
              onClick={() => {
                const wasMuted = muted;
                toggleMute();
                toast.success(
                  wasMuted ? "Notification sound on" : "Notification sound muted",
                );
                // Preview the chime when unmuting so the user can confirm
                // it actually plays in their browser. The button click is
                // a trusted gesture, so the AudioContext is unlocked.
                if (wasMuted) playMessageChime();
              }}
              aria-label={muted ? "Unmute chat sound" : "Mute chat sound"}
              title={muted ? "Unmute chat sound" : "Mute chat sound"}
              className={`inline-flex h-7 w-7 items-center justify-center rounded-md transition-colors ${
                muted
                  ? "bg-slate-100 text-slate-500 hover:bg-slate-200"
                  : "text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              }`}
            >
              {muted ? (
                <BellOff className="h-3.5 w-3.5" />
              ) : (
                <Bell className="h-3.5 w-3.5" />
              )}
            </button>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium ${
                status === "connected"
                  ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200"
                  : status === "connecting"
                    ? "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200"
                    : "bg-slate-100 text-slate-500 ring-1 ring-inset ring-slate-200"
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  status === "connected"
                    ? "bg-emerald-500"
                    : status === "connecting"
                      ? "bg-amber-500"
                      : "bg-slate-400"
                }`}
              />
              {status === "connected"
                ? "Live"
                : status === "connecting"
                  ? "Connecting…"
                  : status === "error"
                    ? "Offline"
                    : "Idle"}
            </span>
          </div>
        </div>
      </div>

      <div className="flex flex-1 overflow-hidden">
        <aside className="hidden w-80 shrink-0 flex-col border-r border-slate-200 bg-white sm:flex">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              Conversations
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setCreateOpen(true)}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              New
            </Button>
          </div>
          <div className="flex-1 overflow-y-auto">
            <ConversationList />
          </div>
        </aside>

        <main
          className="flex flex-1 flex-col"
          style={{
            // Subtle dot grid — fills the empty space so the conversation
            // doesn't feel like it's floating in a vacuum.
            backgroundColor: "#f8fafc",
            backgroundImage:
              "radial-gradient(circle, rgba(148, 163, 184, 0.18) 1px, transparent 1px)",
            backgroundSize: "20px 20px",
          }}
        >
          {conversationId && activeConversation ? (
            <>
              <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-5 py-3.5 shadow-[0_1px_0_rgba(0,0,0,0.02)]">
                <div className="relative">
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-full text-sm font-semibold text-white shadow-sm ring-2 ring-white ${
                      activeConversation.type === "GROUP"
                        ? "bg-gradient-to-br from-emerald-500 to-emerald-700"
                        : "bg-gradient-to-br from-brand-500 to-brand-700"
                    }`}
                  >
                    {activeConversation.type === "GROUP" ? (
                      <Users className="h-4 w-4" />
                    ) : (
                      activeConversation.title.slice(0, 2).toUpperCase()
                    )}
                  </div>
                  {/* Online dot — pure cosmetic for now (no real presence
                      service). Future enhancement to wire to actual status. */}
                  <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-white" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[15px] font-semibold text-slate-900">
                    {displayConversationTitle(activeConversation)}
                  </div>
                  <div className="truncate text-xs text-slate-500">
                    {activeConversation.type === "GROUP" ? (
                      <>
                        {activeConversation.members.length} members ·{" "}
                        {activeConversation.members
                          .filter((m) => m.userId !== me?.id)
                          .map((m) => m.name ?? m.email)
                          .slice(0, 4)
                          .join(", ")}
                        {activeConversation.members.length > 5 && " …"}
                      </>
                    ) : (
                      activeConversation.members.find(
                        (m) => m.userId !== me?.id,
                      )?.email ?? ""
                    )}
                  </div>
                </div>
                <CallButton conversation={activeConversation} />
              </div>
              <MessageThread
                conversationId={conversationId}
                conversationTitle={displayConversationTitle(activeConversation)}
                isGroup={activeConversation.type === "GROUP"}
                members={activeConversation.members}
              />
              <MessageComposer
                conversationId={conversationId}
                conversationTitle={displayConversationTitle(activeConversation)}
              />
            </>
          ) : (
            <EmptyChatPane onNew={() => setCreateOpen(true)} />
          )}
        </main>
      </div>

      <CreateConversationDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
      />
    </div>
  );
}
