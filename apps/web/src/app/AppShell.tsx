import { useEffect, useState } from "react";
import { Outlet, useNavigate } from "react-router-dom";
import { LogOut, Menu } from "lucide-react";
import { toast } from "sonner";
import type { Role } from "@crm/shared-types";
import { useAuthStore } from "@/shared/auth/store";
import { useLogout } from "@/features/auth/api/useLogout";
import { Button } from "@/shared/ui/Button";
import { Sidebar } from "./Sidebar";
import { useBranding } from "@/shared/branding/useBranding";
import { NotificationBell } from "@/features/notifications/components/NotificationBell";

const COLLAPSE_KEY = "crm:nav:collapsed";

function readCollapsed(): boolean {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(COLLAPSE_KEY) === "1";
}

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
  const [navOpen, setNavOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<boolean>(readCollapsed);
  // Reflects the current tenant in document.title + favicon for every authed page.
  useBranding();

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(COLLAPSE_KEY, collapsed ? "1" : "0");
  }, [collapsed]);

  const onLogout = () => {
    logout.logout();
    toast.success("Signed out");
    navigate("/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="flex">
        <Sidebar
          open={navOpen}
          onClose={() => setNavOpen(false)}
          collapsed={collapsed}
          onToggleCollapsed={() => setCollapsed((c) => !c)}
        />

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/80 backdrop-blur">
            <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
              <button
                type="button"
                onClick={() => setNavOpen(true)}
                aria-label="Open navigation"
                className="rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:hidden"
              >
                <Menu className="h-5 w-5" />
              </button>

              <div className="ml-auto flex items-center gap-3">
                <NotificationBell />
                {user && (
                  <div className="hidden items-center gap-2 text-xs sm:flex">
                    <div className="text-right">
                      <div className="font-medium text-slate-900">
                        {user.name ?? user.email}
                      </div>
                      {user.name && (
                        <div className="text-[10px] text-slate-500">
                          {user.email}
                        </div>
                      )}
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

          <main className="min-w-0 flex-1">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
