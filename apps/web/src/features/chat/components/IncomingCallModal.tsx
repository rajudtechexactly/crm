import { Phone, PhoneOff, Video } from "lucide-react";
import { useChatSocket } from "../socket/useChatSocket";
import { useCall } from "../socket/useCall";

/**
 * Story 12.6 — full-screen modal that rings the user's tab when someone
 * invites them to a call. Mounted once at the app shell level so it's
 * visible from any page.
 */
export function IncomingCallModal() {
  const pending = useCall((s) => s._pendingIncoming);
  const accept = useCall((s) => s.accept);

  if (!pending) return null;

  function decline() {
    if (!pending) return;
    useChatSocket
      .getState()
      .emit("call:reject", { callId: pending.callId, reason: "DECLINED" });
    useCall.getState().setPendingIncoming(null);
  }

  const initials = (pending.fromName || "?")
    .split(" ")
    .map((s) => s[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/80 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Incoming call"
    >
      <div className="w-full max-w-sm rounded-2xl bg-white shadow-2xl">
        <div className="px-6 pb-2 pt-8 text-center">
          <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
            Incoming {pending.mode === "VIDEO" ? "video" : "voice"} call
          </div>
          <div className="mx-auto mt-5 flex h-20 w-20 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-brand-700 text-2xl font-semibold text-white shadow-lg ring-4 ring-white">
            {initials}
          </div>
          <div className="mt-4 text-lg font-semibold text-slate-900">
            {pending.fromName}
          </div>
          <div className="text-sm text-slate-500">is calling…</div>
        </div>
        <div className="flex justify-center gap-6 px-6 pb-7 pt-6">
          <button
            type="button"
            onClick={decline}
            aria-label="Decline call"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-rose-600 text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
          >
            <PhoneOff className="h-6 w-6" />
          </button>
          <button
            type="button"
            onClick={() => void accept()}
            aria-label="Accept call"
            className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-600 text-white shadow-lg transition-transform hover:scale-105 active:scale-95"
          >
            {pending.mode === "VIDEO" ? (
              <Video className="h-6 w-6" />
            ) : (
              <Phone className="h-6 w-6" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
