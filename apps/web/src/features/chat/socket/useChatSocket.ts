import { create } from "zustand";
import { io, type Socket } from "socket.io-client";
import { useAuthStore } from "@/shared/auth/store";

/**
 * Story 12.1+12.2 — singleton Socket.IO connection, bound to the auth
 * store via a module-level `subscribe` (NOT a React effect). Subscribing
 * inside a useEffect made StrictMode's mount → cleanup → mount cycle
 * disconnect the in-flight socket mid-handshake, producing
 * "WebSocket is closed before the connection is established" in dev.
 * The store-level subscription runs once at module load and survives
 * StrictMode's effect double-fire because it isn't part of React's
 * reconciliation at all.
 *
 * Components subscribe to message events via `useChatSocket((s) => s.on)`
 * and call `on(event, cb)` (returns an unsubscribe function suitable for
 * useEffect cleanup).
 */

export type ChatSocketStatus = "idle" | "connecting" | "connected" | "error";

type State = {
  socket: Socket | null;
  status: ChatSocketStatus;
  connect: (token: string) => void;
  disconnect: () => void;
  on: <T = unknown>(event: string, cb: (payload: T) => void) => () => void;
  /** Story 12.4 — client → server WS emit (e.g., chat:typing). No-op if not connected. */
  emit: (event: string, payload: unknown) => void;
};

export const useChatSocket = create<State>((set, get) => ({
  socket: null,
  status: "idle",

  connect: (token: string) => {
    const existing = get().socket;
    // Idempotent — if we already have a socket (connected, connecting, or
    // about to retry) for this same auth, no-op. The auth-store subscriber
    // explicitly disconnects + reconnects on token change.
    if (existing) return;
    set({ status: "connecting" });
    // Same-origin connection — Vite proxies /socket.io to the API in dev;
    // production deploys would terminate WS at the same load balancer that
    // serves the SPA bundle.
    const sock = io({
      auth: { token },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 5,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
    });

    sock.on("connect", () => set({ status: "connected" }));
    sock.on("disconnect", () => {
      // The reconnection loop will flip status back when it succeeds.
      if (get().status === "connected") set({ status: "connecting" });
    });
    sock.on("connect_error", () => set({ status: "error" }));

    set({ socket: sock });
  },

  disconnect: () => {
    const sock = get().socket;
    if (sock) sock.disconnect();
    set({ socket: null, status: "idle" });
  },

  on: <T,>(event: string, cb: (payload: T) => void) => {
    const sock = get().socket;
    if (!sock) return () => {};
    const wrapped = (p: T) => cb(p);
    sock.on(event, wrapped);
    return () => {
      sock.off(event, wrapped);
    };
  },

  emit: (event: string, payload: unknown) => {
    const sock = get().socket;
    if (!sock || !sock.connected) return;
    sock.emit(event, payload);
  },
}));

// Module-level subscription wires the socket to auth WITHOUT React effects.
// Survives StrictMode's effect double-fire because it runs once at import
// and isn't part of any component's lifecycle.
let _lastAuthToken: string | null = null;

function syncSocketToAuth(token: string | null): void {
  if (token === _lastAuthToken) return;
  _lastAuthToken = token;
  const { connect, disconnect } = useChatSocket.getState();
  if (token) {
    // Token changed (login or rotation) — drop any old socket first.
    disconnect();
    connect(token);
  } else {
    disconnect();
  }
}

// Initial run on module load — picks up an already-stored token from
// sessionStorage / localStorage.
syncSocketToAuth(useAuthStore.getState().accessToken);

// React to subsequent login / logout / token rotation.
useAuthStore.subscribe((state) => syncSocketToAuth(state.accessToken));
