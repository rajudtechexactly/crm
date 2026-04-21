import { Link, Outlet, useNavigate } from "react-router-dom";
import { LogOut, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { useAuthStore } from "@/shared/auth/store";
import { useLogout } from "@/features/auth/api/useLogout";
import { Button } from "@/shared/ui/Button";

export function AppShell() {
  const user = useAuthStore((s) => s.user);
  const navigate = useNavigate();
  const logout = useLogout();

  const onLogout = () => {
    logout.logout();
    toast.success("Signed out");
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
          <Link to="/" className="flex items-center gap-2 text-sm font-semibold">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-brand-600 text-white">
              <Sparkles className="h-4 w-4" />
            </span>
            CRM SaaS
          </Link>

          <div className="flex items-center gap-3">
            {user && (
              <div className="hidden text-right text-xs sm:block">
                <div className="font-medium text-slate-900">{user.email}</div>
                <div className="text-slate-500">{user.role}</div>
              </div>
            )}
            <Button
              variant="ghost"
              size="sm"
              onClick={onLogout}
              disabled={logout.isPending}
              aria-label="Sign out"
            >
              <LogOut className="mr-1.5 h-4 w-4" />
              {logout.isPending ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
    </div>
  );
}
