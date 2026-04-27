import { create } from "zustand";

/**
 * Story 12.4 — page-wide mute toggle for the chat chime. Persisted in
 * localStorage so it survives reloads. Per-conversation mute is a future
 * enhancement (slot it into NotificationPreference when chatter from
 * specific channels starts hurting).
 */

const KEY = "crm.chat.muted";

function readInitial(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(KEY) === "true";
  } catch {
    return false;
  }
}

function persist(muted: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, muted ? "true" : "false");
  } catch {
    // ignore quota/private-mode errors
  }
}

interface State {
  muted: boolean;
  toggle: () => void;
}

export const useMuteStore = create<State>((set, get) => ({
  muted: readInitial(),
  toggle: () => {
    const next = !get().muted;
    persist(next);
    set({ muted: next });
  },
}));
