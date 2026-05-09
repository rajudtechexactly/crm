import { NavLink, Link } from "react-router-dom";
import {
  ChevronsLeft,
  ChevronsRight,
  Contact2,
  History,
  LayoutDashboard,
  MessageSquare,
  Receipt,
  Settings,
  Sparkles,
  TrendingUp,
  UserCog,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/shared/utils/cn";
import { useTenant } from "@/features/settings/api/useTenant";
import { useCurrentRole } from "@/shared/auth/useRole";
import { useConversations } from "@/features/chat/api/useConversations";

type NavItem = {
  to: string;
  label: string;
  icon: LucideIcon;
  end?: boolean;
  /// When set, the item is hidden unless the caller's role is OWNER or ADMIN.
  /// Defense in depth — server-side requireRole still enforces on the route.
  adminOnly?: boolean;
  /// When set, the item renders an unread badge with this number.
  badge?: number;
};

const NAV: { section: string; items: NavItem[] }[] = [
  {
    section: "Workspace",
    items: [
      { to: "/", label: "Dashboard", icon: LayoutDashboard, end: true },
      { to: "/leads", label: "Leads", icon: Users },
      { to: "/contacts", label: "Contacts", icon: Contact2 },
      { to: "/deals", label: "Deals", icon: TrendingUp },
      { to: "/invoices", label: "Invoices", icon: Receipt },
      // Story 15.1 — team management. ADMIN+ only; server enforces
      // requireRole on the route.
      {
        to: "/team",
        label: "Team",
        icon: UserCog,
        adminOnly: true,
      },
    ],
  },
  {
    section: "Communicate",
    items: [
      // Story 12.1+12.2 — direct messages. Unread badge is patched in at
      // render-time from useConversations (sum of unreadCount across all
      // conversations).
      { to: "/messages", label: "Messages", icon: MessageSquare },
    ],
  },
  {
    section: "Setup",
    items: [
      { to: "/settings/tenant", label: "Settings", icon: Settings },
      // Story 10.1 — audit log is a top-level feature, not a settings page.
      // ADMIN+ only; server also enforces requireRole on the route.
      {
        to: "/audit-log",
        label: "Audit log",
        icon: History,
        adminOnly: true,
      },
    ],
  },
];

type Props = {
  open: boolean;
  onClose: () => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
};

/**
 * Layout rules:
 *   - Mobile (< lg): always renders the FULL expanded layout in a slide-in
 *     drawer. The `collapsed` flag is ignored on mobile.
 *   - Desktop (>= lg): the `collapsed` flag toggles between full (w-64) and
 *     icon-only (w-[68px]). All collapse-only styles use the `lg:` prefix so
 *     they never leak to mobile.
 */
export function Sidebar({ open, onClose, collapsed, onToggleCollapsed }: Props) {
  const { data: tenant } = useTenant();
  const role = useCurrentRole();
  const isAdmin = role === "OWNER" || role === "ADMIN";
  const brandName = tenant?.name ?? "CRM SaaS";

  // Story 12.1+12.2 — sum of unread DMs across conversations for the
  // Messages sidebar badge.
  const { data: conversations } = useConversations();
  const unreadMessages =
    conversations?.reduce((sum, c) => sum + c.unreadCount, 0) ?? 0;

  const visibleNav = NAV.map((g) => ({
    ...g,
    items: g.items
      .filter((i) => !i.adminOnly || isAdmin)
      .map((i) =>
        i.to === "/messages" && unreadMessages > 0
          ? { ...i, badge: unreadMessages }
          : i,
      ),
  })).filter((g) => g.items.length > 0);

  return (
    <>
      <div
        className={cn(
          "fixed inset-0 z-30 bg-slate-900/40 backdrop-blur-sm transition-opacity lg:hidden",
          open ? "opacity-100" : "pointer-events-none opacity-0",
        )}
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-64 flex-col border-r border-slate-200 bg-white shadow-sm transition-[width,transform] duration-200",
          "lg:sticky lg:top-0 lg:h-screen lg:translate-x-0 lg:shadow-none",
          collapsed ? "lg:w-[68px]" : "lg:w-64",
          open ? "translate-x-0" : "-translate-x-full lg:translate-x-0",
        )}
        aria-label="Primary navigation"
      >
        {/* Header — brand + close (mobile) */}
        <div
          className={cn(
            "flex h-14 items-center justify-between border-b border-slate-200 px-4",
            collapsed && "lg:justify-center lg:px-2",
          )}
        >
          <Link
            to="/"
            onClick={onClose}
            title={brandName}
            className={cn(
              "flex min-w-0 items-center gap-2 text-sm font-semibold text-slate-900",
              collapsed && "lg:gap-0",
            )}
          >
            {tenant?.logoUrl ? (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white ring-1 ring-slate-200">
                <img
                  src={tenant.logoUrl}
                  alt={`${brandName} logo`}
                  className="h-full w-full object-contain"
                />
              </span>
            ) : (
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-brand-600 text-white shadow-sm">
                <Sparkles className="h-4 w-4" />
              </span>
            )}
            <span className={cn("truncate", collapsed && "lg:hidden")}>
              {brandName}
            </span>
          </Link>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close navigation"
            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Nav */}
        <nav
          className={cn(
            "flex-1 overflow-y-auto px-3 py-4",
            collapsed && "lg:px-2",
          )}
        >
          {visibleNav.map((group) => (
            <div key={group.section} className="mb-6 last:mb-0">
              <div
                className={cn(
                  "px-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.08em] text-slate-400",
                  collapsed && "lg:hidden",
                )}
              >
                {group.section}
              </div>
              <ul className="space-y-0.5">
                {group.items.map((item) => (
                  <li key={item.to}>
                    <NavLink
                      to={item.to}
                      end={item.end}
                      onClick={onClose}
                      title={collapsed ? item.label : undefined}
                      className={({ isActive }) =>
                        cn(
                          // Base (mobile + expanded desktop)
                          "group flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors",
                          // Collapsed desktop overrides
                          collapsed && "lg:justify-center lg:gap-0 lg:px-0",
                          isActive
                            ? "bg-brand-50 text-brand-700"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900",
                        )
                      }
                    >
                      {({ isActive }) => (
                        <>
                          <item.icon
                            className={cn(
                              "h-4 w-4 shrink-0 transition-colors",
                              isActive
                                ? "text-brand-600"
                                : "text-slate-400 group-hover:text-slate-600",
                            )}
                          />
                          <span className={cn("flex-1", collapsed && "lg:hidden")}>
                            {item.label}
                          </span>
                          {item.badge !== undefined && item.badge > 0 && (
                            <span
                              className={cn(
                                "inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand-600 px-1.5 text-[10px] font-semibold text-white",
                                collapsed && "lg:hidden",
                              )}
                            >
                              {item.badge > 99 ? "99+" : item.badge}
                            </span>
                          )}
                        </>
                      )}
                    </NavLink>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        {/* Footer — collapse toggle (lg+ only) + meta */}
        <div
          className={cn(
            "border-t border-slate-200 px-3 py-3",
            collapsed && "lg:px-2 lg:py-2",
          )}
        >
          <button
            type="button"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
            title={collapsed ? "Expand navigation" : "Collapse navigation"}
            className={cn(
              "hidden w-full items-center gap-2 rounded-md px-2 py-1.5 text-xs font-medium text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:inline-flex",
              collapsed && "lg:justify-center",
            )}
          >
            {collapsed ? (
              <ChevronsRight className="h-4 w-4" />
            ) : (
              <>
                <ChevronsLeft className="h-4 w-4" />
                Collapse
              </>
            )}
          </button>
          <div
            className={cn(
              "mt-2 text-[10px] text-slate-400",
              collapsed && "lg:hidden",
            )}
          >
            v0.1 · India · INR · IST
          </div>
        </div>
      </aside>
    </>
  );
}
