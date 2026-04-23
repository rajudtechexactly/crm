import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { toast } from "sonner";
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  FileText,
  ShieldAlert,
  Users,
  Zap,
} from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { ApiClientError } from "@/shared/api/client";
import { useTenant } from "../api/useTenant";
import {
  useReactivateTenant,
  useSuspendTenant,
} from "../api/useSuspendTenant";
import { TenantStatusPill } from "../components/TenantStatusPill";
import { SuspendTenantDialog } from "../components/SuspendTenantDialog";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function StatCard({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Users;
  label: string;
  value: number | string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-100 text-slate-600">
          <Icon className="h-5 w-5" />
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide text-slate-500">
            {label}
          </div>
          <div className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">
            {value}
          </div>
        </div>
      </div>
    </Card>
  );
}

export function TenantDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: tenant, isLoading, isError } = useTenant(id);
  const suspend = useSuspendTenant();
  const reactivate = useReactivateTenant();
  const [confirmOpen, setConfirmOpen] = useState(false);

  if (isLoading) {
    return (
      <div className="mx-auto max-w-6xl space-y-5 px-6 py-8">
        <div className="h-8 w-72 animate-pulse rounded bg-slate-200" />
        <div className="grid grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-24 animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      </div>
    );
  }
  if (isError || !tenant) {
    return (
      <div className="mx-auto max-w-6xl px-6 py-16 text-center text-sm text-rose-600">
        Tenant not found.{" "}
        <Link to="/admin/tenants" className="underline">
          Back to list
        </Link>
      </div>
    );
  }

  const onSuspend = async () => {
    try {
      await suspend.mutateAsync(tenant.id);
      toast.success(`${tenant.name} suspended`);
      setConfirmOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Failed to suspend tenant.");
    }
  };

  const onReactivate = async () => {
    try {
      await reactivate.mutateAsync(tenant.id);
      toast.success(`${tenant.name} reactivated`);
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Failed to reactivate tenant.");
    }
  };

  const isSuspended = !!tenant.suspendedAt;

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-8">
      <div>
        <Link
          to="/admin/tenants"
          className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Tenants
          <ChevronRight className="h-3 w-3" />
          <span className="text-slate-900">{tenant.name}</span>
        </Link>
      </div>

      <div className="flex items-end justify-between gap-4">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-rose-600">
            Workspace
          </p>
          <div className="mt-1 flex items-center gap-3">
            <h1 className="truncate text-2xl font-semibold tracking-tight text-slate-900">
              {tenant.name}
            </h1>
            <TenantStatusPill suspendedAt={tenant.suspendedAt} />
          </div>
          <dl className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs text-slate-500">
            <div>
              <dt className="inline">GSTIN: </dt>
              <dd className="inline font-mono text-slate-700">
                {tenant.gstin ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="inline">Created: </dt>
              <dd className="inline text-slate-700">
                {formatDate(tenant.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="inline">Last activity: </dt>
              <dd className="inline text-slate-700">
                {formatDate(tenant.lastActivityAt)}
              </dd>
            </div>
            {tenant.suspendedAt && (
              <div>
                <dt className="inline">Suspended: </dt>
                <dd className="inline text-rose-700">
                  {formatDate(tenant.suspendedAt)}
                </dd>
              </div>
            )}
          </dl>
        </div>
        <div>
          {isSuspended ? (
            <Button
              type="button"
              onClick={onReactivate}
              disabled={reactivate.isPending}
              className="bg-emerald-600 text-white hover:bg-emerald-700"
            >
              <CheckCircle2 className="mr-1.5 h-4 w-4" />
              {reactivate.isPending ? "Reactivating…" : "Reactivate tenant"}
            </Button>
          ) : (
            <Button
              type="button"
              onClick={() => setConfirmOpen(true)}
              className="bg-rose-600 text-white hover:bg-rose-700"
            >
              <ShieldAlert className="mr-1.5 h-4 w-4" />
              Suspend tenant
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard icon={Users} label="Users" value={tenant.userCount} />
        <StatCard icon={FileText} label="Invoices" value={tenant.invoiceCount} />
        <StatCard icon={Zap} label="Leads" value={tenant.leadCount} />
      </div>

      <Card className="overflow-hidden p-0">
        <div className="border-b border-slate-200 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-900">Users</h2>
          <p className="text-xs text-slate-500">
            {tenant.userCount} {tenant.userCount === 1 ? "member" : "members"} of this workspace.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Verified</th>
                <th className="px-4 py-3 font-medium">Joined</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {tenant.users.map((u) => (
                <tr key={u.id}>
                  <td className="px-4 py-3 font-medium text-slate-900">
                    {u.email}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{u.name ?? "—"}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-700 ring-1 ring-inset ring-slate-200">
                      {u.role}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {u.isVerified ? "Yes" : "No"}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {formatDate(u.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <SuspendTenantDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        tenant={tenant}
        pending={suspend.isPending}
        onConfirm={onSuspend}
      />
    </div>
  );
}
