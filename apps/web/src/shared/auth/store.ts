import { create } from "zustand";
import type { CurrentUser } from "@crm/shared-types";

const KEY = "crm.auth";

type StoredAuth = { accessToken: string; user: CurrentUser };

function readStored(): StoredAuth | null {
  if (typeof window === "undefined") return null;
  try {
    const raw =
      window.localStorage.getItem(KEY) ?? window.sessionStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as StoredAuth) : null;
  } catch {
    return null;
  }
}

function writeStored(data: StoredAuth, remember: boolean): void {
  if (typeof window === "undefined") return;
  const json = JSON.stringify(data);
  if (remember) {
    window.localStorage.setItem(KEY, json);
    window.sessionStorage.removeItem(KEY);
  } else {
    window.sessionStorage.setItem(KEY, json);
    window.localStorage.removeItem(KEY);
  }
}

function clearStored(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(KEY);
  window.sessionStorage.removeItem(KEY);
}

type AuthState = {
  accessToken: string | null;
  user: CurrentUser | null;
  setSession: (accessToken: string, user: CurrentUser, remember: boolean) => void;
  patchUser: (patch: Partial<CurrentUser>) => void;
  clear: () => void;
};

const initial = readStored();

function rememberFromStorage(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(KEY) !== null;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: initial?.accessToken ?? null,
  user: initial?.user ?? null,
  setSession: (accessToken, user, remember) => {
    writeStored({ accessToken, user }, remember);
    set({ accessToken, user });
  },
  patchUser: (patch) => {
    const { accessToken, user } = get();
    if (!accessToken || !user) return;
    const next = { ...user, ...patch };
    writeStored({ accessToken, user: next }, rememberFromStorage());
    set({ user: next });
  },
  clear: () => {
    clearStored();
    set({ accessToken: null, user: null });
  },
}));
