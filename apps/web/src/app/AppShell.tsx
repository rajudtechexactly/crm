import { Link, NavLink, Outlet, useNavigate } from "react-router-dom";
import { LogOut, Settings, Sparkles } from "lucide-react";
import { toast } from "sonner";
import type { Role } from "@crm/shared-types";
import { useAuthStore } from "@/shared/auth/store";
import { useLogout } from "@/features/auth/api/useLogout";
import { Button } from "@/shared/ui/Button";

const ROLE_STYLES: Record<Role, string> = {
  OWNER: "bg-indigo-50 text-indigo-700 ring-indigo-200",
  ADMIN: "bg-amber-50 text-amber-700 ring-amber-200",
  MEMBER: "bg-slate-100 text-slate-600 ring-slate-200",
};

function RoleBadge({ role }: { role: string }) {
  const cls = ROLE_STYLES[role as Role] ?? ROLE_STYLES.MEMBER;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ring-inset ${cls}`}
    >
      {role}
    </span>
  );
}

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
            <NavLink
              to="/settings/tenant"
              className={({ isActive }) =>
                `inline-flex items-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors ${
                  isActive
                    ? "bg-brand-50 text-brand-700"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`
              }
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </NavLink>
            {user && (
              <div className="hidden items-center gap-2 text-xs sm:flex">
                <div className="text-right">
                  <div className="font-medium text-slate-900">{user.email}</div>
                </div>
                <RoleBadge role={user.role} />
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
