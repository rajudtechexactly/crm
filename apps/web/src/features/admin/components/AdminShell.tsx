import { NavLink, Outlet, useNavigate, Link } from "react-router-dom";
import { AlertOctagon, Building2, LogOut, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/shared/ui/Button";
import { cn } from "@/shared/utils/cn";
import { useAdminAuthStore } from "../store/adminAuth";

export function AdminShell() {
  const admin = useAdminAuthStore((s) => s.admin);
  const clear = useAdminAuthStore((s) => s.clear);
  const navigate = useNavigate();

  const onLogout = () => {
    clear();
    toast.success("Signed out");
    navigate("/admin/login", { replace: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="flex">
        <aside className="sticky top-0 hidden h-screen w-60 flex-col border-r border-slate-200 bg-white shadow-sm lg:flex">
          <div className="flex h-14 items-center gap-2 border-b border-slate-200 px-4">
            <Link
              to="/admin/tenants"
              className="flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-rose-600 text-white shadow-sm">
                <ShieldAlert className="h-4 w-4" />
              </span>
              <span className="truncate">Platform Admin</span>
            </Link>
          </div>

          <nav className="flex-1 overflow-y-auto px-3 py-4">
            <div className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400">
              Manage
            </div>
            <ul className="space-y-0.5">
              <li>
                <NavLink
                  to="/admin/tenants"
                  className={({ isActive }) =>
                    cn(
                      "group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-rose-50 text-rose-700"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <Building2
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          isActive
                            ? "text-rose-600"
                            : "text-slate-400 group-hover:text-slate-600",
                        )}
                      />
                      <span>Tenants</span>
                    </>
                  )}
                </NavLink>
              </li>
              <li>
                <NavLink
                  to="/admin/dlq"
                  className={({ isActive }) =>
                    cn(
                      "group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-rose-50 text-rose-700"
                        : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                    )
                  }
                >
                  {({ isActive }) => (
                    <>
                      <AlertOctagon
                        className={cn(
                          "h-4 w-4 shrink-0 transition-colors",
                          isActive
                            ? "text-rose-600"
                            : "text-slate-400 group-hover:text-slate-600",
                        )}
                      />
                      <span>Dead-letter queue</span>
                    </>
                  )}
                </NavLink>
              </li>
            </ul>
          </nav>

          <div className="border-t border-slate-200 px-3 py-3 text-[10px] text-slate-400">
            v0.1 · Platform realm
          </div>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/80 backdrop-blur">
            <div className="flex h-14 items-center justify-between gap-3 px-4 sm:px-6">
              <div className="flex items-center gap-2 lg:hidden">
                <span className="flex h-7 w-7 items-center justify-center rounded-md bg-rose-600 text-white">
                  <ShieldAlert className="h-3.5 w-3.5" />
                </span>
                <span className="text-sm font-semibold text-slate-900">
                  Platform Admin
                </span>
              </div>
              <div className="ml-auto flex items-center gap-3">
                {admin && (
                  <div className="hidden items-center gap-2 text-xs sm:flex">
                    <div className="text-right">
                      <div className="font-medium text-slate-900">
                        {admin.name ?? admin.email}
                      </div>
                      {admin.name && (
                        <div className="text-[10px] text-slate-500">
                          {admin.email}
                        </div>
                      )}
                    </div>
                    <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700 ring-1 ring-inset ring-rose-200">
                      Super Admin
                    </span>
                  </div>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={onLogout}
                  aria-label="Sign out"
                >
                  <LogOut className="mr-1.5 h-4 w-4" />
                  Sign out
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
