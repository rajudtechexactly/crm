import { Navigate, useLocation } from "react-router-dom";
import { useEffect, type ReactNode } from "react";
import { useAuthStore } from "@/shared/auth/store";
import { useChatSocket } from "@/features/chat/socket/useChatSocket";

export function RequireAuth({ children }: { children: ReactNode }) {
  const token = useAuthStore((s) => s.accessToken);
  const location = useLocation();
  const connect = useChatSocket((s) => s.connect);
  const disconnect = useChatSocket((s) => s.disconnect);

  // Story 12.1+12.2 — connect the singleton socket on mount when authed;
  // disconnect on logout (token becomes null). The socket lives for the
  // duration of the authed session.
  useEffect(() => {
    if (token) {
      connect(token);
      return () => disconnect();
    }
    return undefined;
  }, [token, connect, disconnect]);

  if (!token) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
