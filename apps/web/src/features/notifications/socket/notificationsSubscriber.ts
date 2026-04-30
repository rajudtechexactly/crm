// Story 13.1+13.2 — module-level subscriber that listens for the server's
// `notification:new` push and updates React Query state + (optionally)
// fires a sonner toast.
//
// Same pattern as the chat-feature subscribers (useCall.ts / useChatSocket.ts):
// binds at import time, survives StrictMode's mount-cleanup-mount cycle, and
// rebinds whenever the chat socket flips between connected / disconnected.

import { toast } from "sonner";
import type { Notification } from "@crm/shared-types";
import { useChatSocket } from "@/features/chat/socket/useChatSocket";
import { queryClient } from "@/app/providers";
import { useBellState } from "./bellState";

let _bound: (() => void) | null = null;

function bind(): () => void {
  const onSocket = useChatSocket.getState().on;
  return onSocket<Notification>("notification:new", (n) => {
    queryClient.invalidateQueries({
      queryKey: ["notifications", "unread-count"],
    });
    queryClient.invalidateQueries({
      queryKey: ["notifications", "list"],
    });
    // If the user already has the bell open, they'll see the new entry
    // appear in the list — a toast on top would be noise. Otherwise pop a
    // toast so the update is visible from any page.
    if (!useBellState.getState().open) {
      toast(n.title, { description: n.body ?? undefined });
    }
  });
}

useChatSocket.subscribe((s) => {
  if (s.status === "connected" && !_bound) {
    _bound = bind();
  } else if (s.status !== "connected" && _bound) {
    _bound();
    _bound = null;
  }
});

// Rebind if the socket is already connected at module load.
if (useChatSocket.getState().status === "connected" && !_bound) {
  _bound = bind();
}
