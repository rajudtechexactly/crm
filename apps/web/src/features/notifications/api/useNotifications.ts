import { useQuery } from "@tanstack/react-query";
import type { Notification } from "@crm/shared-types";
import { api } from "@/shared/api/client";
import { useChatSocket } from "@/features/chat/socket/useChatSocket";

type Opts = {
  enabled?: boolean;
  unreadOnly?: boolean;
};

async function fetchNotifications(
  opts: Pick<Opts, "unreadOnly">,
): Promise<Notification[]> {
  const res = await api.get<Notification[]>("/notifications", {
    params: opts.unreadOnly ? { unreadOnly: "true" } : {},
  });
  return res.data;
}

/// Loaded on bell-popover open (caller passes `enabled: dropdownOpen`).
/// Story 13.1+13.2 — when the chat socket is connected, the
/// `notification:new` subscriber invalidates this query on push. When the
/// socket is down, we fall back to a 30s poll (AC3) but only while the
/// popover is open (it isn't worth burning bandwidth otherwise).
export function useNotifications(opts: Opts = {}) {
  const unreadOnly = !!opts.unreadOnly;
  const status = useChatSocket((s) => s.status);
  return useQuery<Notification[]>({
    queryKey: ["notifications", "list", { unreadOnly }],
    queryFn: () => fetchNotifications({ unreadOnly }),
    enabled: opts.enabled ?? true,
    refetchInterval: status === "connected" ? false : 30_000,
    refetchIntervalInBackground: false,
  });
}
