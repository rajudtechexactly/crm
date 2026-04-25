import { NavLink } from "react-router-dom";
import { cn } from "@/shared/utils/cn";

const TABS = [
  { to: "/settings/tenant", label: "Workspace" },
  { to: "/settings/notifications", label: "Notifications" },
] as const;

/**
 * Top-of-page tab strip shared by every settings page. Plain NavLinks — no
 * Radix tabs primitive needed since each "tab" is a real route. Active link
 * gets the brand-colored underline.
 */
export function SettingsTabs() {
  return (
    <div className="border-b border-slate-200">
      <nav className="-mb-px flex gap-6" aria-label="Settings">
        {TABS.map((t) => (
          <NavLink
            key={t.to}
            to={t.to}
            className={({ isActive }) =>
              cn(
                "border-b-2 px-1 py-2.5 text-sm font-medium transition-colors",
                isActive
                  ? "border-brand-600 text-brand-700"
                  : "border-transparent text-slate-500 hover:border-slate-300 hover:text-slate-700",
              )
            }
          >
            {t.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
