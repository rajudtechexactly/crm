import { useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Inbox, Receipt, UserPlus, Users } from "lucide-react";
import type { Role } from "@crm/shared-types";
import { Card } from "@/shared/ui/Card";
import { Button } from "@/shared/ui/Button";
import { useAuthStore } from "@/shared/auth/store";
import { useRole } from "@/shared/auth/useRole";
import { InviteMemberDialog } from "@/features/team/components/InviteMemberDialog";
import { RoleGate } from "@/shared/ui/RoleGate";
import { useBranding } from "@/shared/branding/useBranding";
import {
  DateRangePicker,
  presetRange,
  type DateRange,
} from "../components/DateRangePicker";
import { SalesKpiGrid } from "../components/SalesKpiGrid";

type QuickAction = {
  to: string;
  label: string;
  icon: typeof Users;
  desc: string;
  disabled: boolean;
  minRole?: Role;
};

const quickActions: QuickAction[] = [
  { to: "/leads", label: "Leads", icon: Users, desc: "Pipeline & assignment", disabled: false },
  { to: "/contacts", label: "Contacts", icon: Inbox, desc: "People & companies", disabled: false },
  { to: "/invoices", label: "Invoices", icon: Receipt, desc: "Draft, send, track", disabled: false },
  { to: "/settings/tenant", label: "Organization", icon: Building2, desc: "GSTIN, logo, team", disabled: false, minRole: "ADMIN" },
];

export function DashboardPage() {
  useBranding("Dashboard");
  const user = useAuthStore((s) => s.user);
  // Prefer the display name; fall back to the email's local part so legacy
  // accounts (created before the name field landed) still get a friendly greeting.
  const firstName =
    user?.name?.trim().split(/\s+/)[0] ??
    user?.email.split("@")[0] ??
    "there";
  const isAdmin = useRole("ADMIN");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [range, setRange] = useState<DateRange>(() => presetRange("this-month"));
  const visibleActions = quickActions.filter(
    (a) => !a.minRole || (a.minRole === "ADMIN" ? isAdmin : true),
  );

  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <header className="mb-8 flex items-start justify-between gap-4">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-brand-600">
            Workspace
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Hello, {firstName} 👋
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Your dashboard will light up as you add leads and invoices.
          </p>
        </div>
        <RoleGate minRole="ADMIN">
          <Button onClick={() => setInviteOpen(true)} className="shrink-0">
            <UserPlus className="mr-1.5 h-4 w-4" />
            Invite teammate
          </Button>
        </RoleGate>
      </header>

      <InviteMemberDialog open={inviteOpen} onOpenChange={setInviteOpen} />

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {visibleActions.map((a) => (
          <Link
            key={a.to}
            to={a.to}
            onClick={(e) => a.disabled && e.preventDefault()}
            className={
              a.disabled
                ? "pointer-events-none opacity-60"
                : "transition-transform hover:-translate-y-0.5"
            }
          >
            <Card className="h-full p-5">
              <div className="flex items-center gap-3">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-50 text-brand-600">
                  <a.icon className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-medium">{a.label}</div>
                  <div className="text-xs text-slate-500">{a.desc}</div>
                </div>
              </div>
              {a.disabled && (
                <div className="mt-4 text-xs font-medium text-slate-400">
                  Coming soon
                </div>
              )}
            </Card>
          </Link>
        ))}
      </section>

      <section className="mt-10">
        <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <p className="text-xs font-medium uppercase tracking-wide text-brand-600">
              Performance
            </p>
            <h2 className="mt-1 text-lg font-semibold tracking-tight text-slate-900">
              Sales KPIs
            </h2>
          </div>
          <DateRangePicker value={range} onChange={setRange} />
        </div>
        <SalesKpiGrid range={range} />
      </section>
    </div>
  );
}
