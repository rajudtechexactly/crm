import { useQuery } from "@tanstack/react-query";
import type { Notification } from "@crm/shared-types";
import { api } from "@/shared/api/client";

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

/// Loaded on bell-popover open (caller passes `enabled: dropdownOpen`). No
/// background polling — focus refetch + invalidation on mutations covers the
/// "I came back to this tab" path.
export function useNotifications(opts: Opts = {}) {
  const unreadOnly = !!opts.unreadOnly;
  return useQuery<Notification[]>({
    queryKey: ["notifications", "list", { unreadOnly }],
    queryFn: () => fetchNotifications({ unreadOnly }),
    enabled: opts.enabled ?? true,
  });
}
