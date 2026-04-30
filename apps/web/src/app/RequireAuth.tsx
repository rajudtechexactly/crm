import { Navigate, useLocation } from "react-router-dom";
import type { ReactNode } from "react";
import { useAuthStore } from "@/shared/auth/store";
// Importing the chat-socket module sets up the auth-store subscription
// that connects/disconnects on login/logout. RequireAuth used to drive
// connect/disconnect from a useEffect, but StrictMode's mount-cleanup-mount
// cycle disconnected the in-flight socket mid-handshake, producing
// "WebSocket is closed before the connection is established" in dev.
// The store-level subscription survives StrictMode because it isn't part
// of React's effect cycle.
import "@/features/chat/socket/useChatSocket";
// Story 12.6 — same pattern: importing the call orchestrator wires its
// signaling listeners + ringtone subscription at module load.
import "@/features/chat/socket/useCall";
// Story 13.1+13.2 — same pattern: importing the notifications subscriber
// binds the `notification:new` handler at module load.
import "@/features/notifications/socket/notificationsSubscriber";
import { IncomingCallModal } from "@/features/chat/components/IncomingCallModal";
import { CallView } from "@/features/chat/components/CallView";

export function RequireAuth({ children }: { children: ReactNode }) {
  const token = useAuthStore((s) => s.accessToken);
  const location = useLocation();
  if (!token) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }
  return (
    <>
      {children}
      <IncomingCallModal />
      <CallView />
    </>
  );
}
