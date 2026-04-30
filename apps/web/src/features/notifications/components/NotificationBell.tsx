import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell, BellOff } from "lucide-react";
import { toast } from "sonner";
import { ApiClientError } from "@/shared/api/client";
import { useUnreadCount } from "../api/useUnreadCount";
import { useNotifications } from "../api/useNotifications";
import { useMarkRead } from "../api/useMarkRead";
import { useMarkAllRead } from "../api/useMarkAllRead";
import { relativeTime } from "../utils/relativeTime";
import { useBellState } from "../socket/bellState";

export function NotificationBell() {
  const [open, setOpenLocal] = useState(false);
  const setOpenStore = useBellState((s) => s.setOpen);
  // Sync local state into the module-level store so the WS subscriber can
  // gate its toast on "is the popover already open?".
  useEffect(() => {
    setOpenStore(open);
  }, [open, setOpenStore]);
  const setOpen = setOpenLocal;
  const popRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  const { data: countData } = useUnreadCount();
  const unread = countData?.count ?? 0;
  const { data: items, isLoading } = useNotifications({ enabled: open });
  const markRead = useMarkRead();
  const markAllRead = useMarkAllRead();

  // Click-outside to close — checks both the trigger and the popover.
  useEffect(() => {
    if (!open) return;
    function onDocMouseDown(e: MouseEvent) {
      const target = e.target as Node | null;
      if (!target) return;
      if (popRef.current && !popRef.current.contains(target)) setOpen(false);
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [open]);

  async function onItemClick(id: string, link: string | null) {
    try {
      await markRead.mutateAsync(id);
    } catch (err) {
      if (err instanceof ApiClientError && err.status !== 404) {
        toast.error("Couldn't mark as read.");
        return;
      }
      // 404 (already cleared by another tab) is fine — fall through to navigate.
    }
    setOpen(false);
    if (link) navigate(link);
  }

  async function onMarkAll() {
    try {
      await markAllRead.mutateAsync();
    } catch {
      toast.error("Couldn't mark all as read.");
    }
  }

  return (
    <div className="relative" ref={popRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications${unread > 0 ? ` (${unread} unread)` : ""}`}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
      >
        <Bell className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -right-0.5 -top-0.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-semibold leading-tight text-white ring-2 ring-white">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-full z-30 mt-2 w-[360px] overflow-hidden rounded-lg border border-slate-200 bg-white shadow-lg">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2.5">
            <div className="text-sm font-semibold text-slate-900">
              Notifications
            </div>
            {unread > 0 && (
              <button
                type="button"
                onClick={onMarkAll}
                disabled={markAllRead.isPending}
                className="text-xs font-medium text-indigo-600 transition hover:text-indigo-700 disabled:opacity-50"
              >
                {markAllRead.isPending ? "Marking…" : "Mark all as read"}
              </button>
            )}
          </div>

          <div className="max-h-[480px] overflow-y-auto">
            {isLoading ? (
              <div className="space-y-2 p-3">
                <div className="h-12 animate-pulse rounded bg-slate-100" />
                <div className="h-12 animate-pulse rounded bg-slate-100" />
              </div>
            ) : !items || items.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 p-10 text-center text-xs text-slate-500">
                <BellOff className="h-6 w-6 text-slate-300" />
                No notifications yet.
              </div>
            ) : (
              <ul className="divide-y divide-slate-100">
                {items.map((n) => {
                  const isUnread = n.readAt === null;
                  return (
                    <li key={n.id}>
                      <button
                        type="button"
                        onClick={() => onItemClick(n.id, n.link)}
                        className={`flex w-full items-start gap-2 px-4 py-3 text-left transition hover:bg-slate-50 ${
                          isUnread ? "bg-indigo-50/40" : ""
                        }`}
                      >
                        <span
                          className={`mt-1.5 inline-block h-2 w-2 flex-shrink-0 rounded-full ${
                            isUnread ? "bg-indigo-500" : "bg-transparent"
                          }`}
                          aria-hidden
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <div className="truncate text-sm font-semibold text-slate-900">
                              {n.title}
                            </div>
                            <div className="flex-shrink-0 text-[10px] text-slate-400">
                              {relativeTime(n.createdAt)}
                            </div>
                          </div>
                          {n.body && (
                            <div className="mt-0.5 truncate text-xs text-slate-600">
                              {n.body}
                            </div>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
