import { create } from "zustand";
import type { PlatformAdminMe } from "@crm/shared-types";

const KEY = "crm.admin.auth";

type Stored = { accessToken: string; admin: PlatformAdminMe };

function readStored(): Stored | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function writeStored(data: Stored): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, JSON.stringify(data));
}

function clearStored(): void {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(KEY);
}

type State = {
  accessToken: string | null;
  admin: PlatformAdminMe | null;
  setSession: (accessToken: string, admin: PlatformAdminMe) => void;
  patchAdmin: (patch: Partial<PlatformAdminMe>) => void;
  clear: () => void;
};

const initial = readStored();

export const useAdminAuthStore = create<State>((set, get) => ({
  accessToken: initial?.accessToken ?? null,
  admin: initial?.admin ?? null,
  setSession: (accessToken, admin) => {
    writeStored({ accessToken, admin });
    set({ accessToken, admin });
  },
  patchAdmin: (patch) => {
    const { accessToken, admin } = get();
    if (!accessToken || !admin) return;
    const next = { ...admin, ...patch };
    writeStored({ accessToken, admin: next });
    set({ admin: next });
  },
  clear: () => {
    clearStored();
    set({ accessToken: null, admin: null });
  },
}));
