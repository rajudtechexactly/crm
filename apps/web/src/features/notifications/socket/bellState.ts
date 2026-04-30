// Story 13.1+13.2 — tiny Zustand singleton tracking the bell-popover's
// open/closed state. Used by the notification:new subscriber to decide
// whether to show a toast (closed = toast; open = silent because the
// user is already looking at the list).

import { create } from "zustand";

interface BellState {
  open: boolean;
  setOpen: (open: boolean) => void;
}

export const useBellState = create<BellState>((set) => ({
  open: false,
  setOpen: (open) => set({ open }),
}));
