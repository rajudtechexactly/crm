import { useEffect, type ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAdminAuthStore } from "../store/adminAuth";
import { useAdminMe } from "../api/useAdminMe";

type Props = { children: ReactNode };

export function RequireAdminAuth({ children }: Props) {
  const token = useAdminAuthStore((s) => s.accessToken);
  const clear = useAdminAuthStore((s) => s.clear);
  const location = useLocation();
  const me = useAdminMe();

  // If the token validates but the row is gone (or deactivated), bounce.
  useEffect(() => {
    if (me.isError) clear();
  }, [me.isError, clear]);

  if (!token) {
    return <Navigate to="/admin/login" replace state={{ from: location.pathname }} />;
  }
  return <>{children}</>;
}
