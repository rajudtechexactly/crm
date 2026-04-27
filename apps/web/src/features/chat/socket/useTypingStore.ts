import { create } from "zustand";

/**
 * Story 12.4 — per-conversation typing indicators.
 *
 * Pure ephemeral state (no DB, no React Query). Each WS `chat:typing:from`
 * event calls `setTyper(conversationId, userId, name, expiresAt)`. A
 * module-level 1s tick prunes expired entries. Components subscribe via
 * `useTypers(conversationId)` for the active list (sorted by name).
 *
 * Why Zustand instead of React Query: typing state lifetime is ~5s,
 * doesn't persist, doesn't paginate, doesn't refetch. React Query is for
 * server state; this is purely transient client state.
 */

interface Typer {
  userId: string;
  name: string;
  expiresAt: number; // epoch ms
}

interface State {
  // conversationId → (userId → Typer)
  byConvo: Record<string, Record<string, Typer>>;
  setTyper: (
    conversationId: string,
    userId: string,
    name: string,
    expiresAt: string,
  ) => void;
  clearExpired: () => void;
}

export const useTypingStore = create<State>((set, get) => ({
  byConvo: {},
  setTyper: (conversationId, userId, name, expiresAt) => {
    const expiresMs = new Date(expiresAt).getTime();
    set((state) => {
      const convo = { ...(state.byConvo[conversationId] ?? {}) };
      convo[userId] = { userId, name, expiresAt: expiresMs };
      return {
        byConvo: { ...state.byConvo, [conversationId]: convo },
      };
    });
  },
  clearExpired: () => {
    const now = Date.now();
    let changed = false;
    const next: Record<string, Record<string, Typer>> = {};
    for (const [convoId, typers] of Object.entries(get().byConvo)) {
      const surviving: Record<string, Typer> = {};
      for (const [userId, typer] of Object.entries(typers)) {
        if (typer.expiresAt > now) {
          surviving[userId] = typer;
        } else {
          changed = true;
        }
      }
      if (Object.keys(surviving).length > 0) {
        next[convoId] = surviving;
      } else if (Object.keys(typers).length > 0) {
        changed = true;
      }
    }
    if (changed) set({ byConvo: next });
  },
}));

// One global 1s tick prunes expired typers across all conversations.
if (typeof window !== "undefined") {
  setInterval(() => {
    useTypingStore.getState().clearExpired();
  }, 1000);
}

/** Hook — sorted list of currently-typing users in a conversation. */
export function useTypers(
  conversationId: string | null,
): Array<{ userId: string; name: string }> {
  return useTypingStore((s) => {
    if (!conversationId) return [];
    const map = s.byConvo[conversationId];
    if (!map) return [];
    return Object.values(map)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((t) => ({ userId: t.userId, name: t.name }));
  });
}
