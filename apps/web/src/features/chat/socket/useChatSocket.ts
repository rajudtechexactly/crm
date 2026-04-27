import { create } from "zustand";
import { io, type Socket } from "socket.io-client";

/**
 * Story 12.1+12.2 — singleton Socket.IO connection, bound to the auth
 * lifecycle. Components subscribe via `useChatSocket()` and call `on(event,
 * cb)` (returns an unsubscribe function suitable for useEffect cleanup).
 *
 * The store is intentionally tiny — connect/disconnect are imperative
 * actions wired to login/logout, not derived from the store's react state.
 */

export type ChatSocketStatus = "idle" | "connecting" | "connected" | "error";

type State = {
  socket: Socket | null;
  status: ChatSocketStatus;
  connect: (token: string) => void;
  disconnect: () => void;
  on: <T = unknown>(event: string, cb: (payload: T) => void) => () => void;
};

export const useChatSocket = create<State>((set, get) => ({
  socket: null,
  status: "idle",

  connect: (token: string) => {
    const existing = get().socket;
    if (existing && existing.connected) return;
    if (existing) {
      existing.disconnect();
    }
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
}));
