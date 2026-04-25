import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Eye, FileText, ShieldCheck } from "lucide-react";
import type { AuditAction, AuditEntity, AuditLogEntry } from "@crm/shared-types";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { Pagination } from "@/shared/ui/Pagination";
import { useBranding } from "@/shared/branding/useBranding";
import {
  type AuditFilters,
  useAuditLog,
} from "../api/useAuditLog";
import { useAuditActors } from "../api/useAuditActors";
import { AuditDiffModal } from "./AuditDiffModal";

const ACTION_STYLE: Record<AuditAction, string> = {
  UPDATED: "bg-slate-100 text-slate-700",
  SENT: "bg-indigo-100 text-indigo-700",
  CANCELLED: "bg-amber-100 text-amber-700",
  DELETED: "bg-rose-100 text-rose-700",
  RECORDED: "bg-emerald-100 text-emerald-700",
  ROLE_CHANGED: "bg-violet-100 text-violet-700",
};

function ActionChip({ action }: { action: AuditAction }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${ACTION_STYLE[action]}`}
    >
      {action.toLowerCase().replace("_", " ")}
    </span>
  );
}

function ActorCell({ entry }: { entry: AuditLogEntry }) {
  if (entry.actor) {
    return (
      <div>
        <div className="text-sm font-medium text-slate-900">
          {entry.actor.name ?? entry.actor.email}
        </div>
        {entry.actorRole && (
          <div className="text-[10px] uppercase tracking-wide text-slate-400">
            {entry.actorRole}
          </div>
        )}
      </div>
    );
  }
  // No actor — system-fired (Stripe webhook). Render with a hint icon.
  return (
    <div className="flex items-center gap-1.5 text-sm text-slate-600">
      <ShieldCheck className="h-3.5 w-3.5 text-slate-400" />
      Stripe (webhook)
    </div>
  );
}

function EntityCell({ entry }: { entry: AuditLogEntry }) {
  if (entry.entityType === "INVOICE") {
    return (
      <Link
        to={`/invoices/${entry.entityId}`}
        className="inline-flex items-center gap-1 text-sm text-indigo-600 hover:text-indigo-700"
      >
        <FileText className="h-3.5 w-3.5" />
        Invoice
      </Link>
    );
  }
  return <span className="text-sm text-slate-600">{entry.entityType.toLowerCase()}</span>;
}

export function AuditLogPage() {
  useBranding("Audit log");

  const [filters, setFilters] = useState<AuditFilters>({
    page: 1,
    limit: 25,
  });
  const [diffEntry, setDiffEntry] = useState<AuditLogEntry | null>(null);

  const { data, isLoading, isError } = useAuditLog(filters);
  const { data: actors } = useAuditActors();

  const rows = data?.rows ?? [];
  const meta = useMemo(
    () => data?.meta ?? { page: 1, limit: 25, total: 0 },
    [data?.meta],
  );

  function onActorChange(value: string) {
    setFilters((f) => ({
      ...f,
      page: 1,
      actorUserId: value || undefined,
    }));
  }

  function onEntityTypeChange(value: string) {
    setFilters((f) => ({
      ...f,
      page: 1,
      entityType: value ? (value as AuditEntity) : undefined,
    }));
  }

  function onReset() {
    setFilters({ page: 1, limit: 25 });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-6 py-10">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
          Activity
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Audit log
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Who did what across invoices and payments. Visible to admins only.
        </p>
      </div>

      <Card className="p-0">
        <div className="flex flex-wrap items-end gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Actor
            </label>
            <select
              value={filters.actorUserId ?? ""}
              onChange={(e) => onActorChange(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700"
            >
              <option value="">All actors</option>
              {actors?.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name ?? a.email}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-col gap-1">
            <label className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
              Entity
            </label>
            <select
              value={filters.entityType ?? ""}
              onChange={(e) => onEntityTypeChange(e.target.value)}
              className="rounded border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-700"
            >
              <option value="">All</option>
              <option value="INVOICE">Invoice</option>
              <option value="PAYMENT">Payment</option>
            </select>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onReset}
            disabled={!filters.actorUserId && !filters.entityType}
          >
            Reset
          </Button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-2 font-medium">When</th>
                <th className="px-4 py-2 font-medium">Actor</th>
                <th className="px-4 py-2 font-medium">Action</th>
                <th className="px-4 py-2 font-medium">Entity</th>
                <th className="px-4 py-2 font-medium text-right">Diff</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6">
                    <div className="space-y-2">
                      <div className="h-8 animate-pulse rounded bg-slate-100" />
                      <div className="h-8 animate-pulse rounded bg-slate-100" />
                      <div className="h-8 animate-pulse rounded bg-slate-100" />
                    </div>
                  </td>
                </tr>
              ) : isError ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-sm text-rose-600">
                    Could not load audit log.
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-sm text-slate-500">
                    No audit entries match the current filters.
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const hasDiff = r.diff && Object.keys(r.diff).length > 0;
                  return (
                    <tr key={r.id}>
                      <td className="px-4 py-2 text-xs text-slate-500">
                        {new Date(r.createdAt).toLocaleString("en-IN")}
                      </td>
                      <td className="px-4 py-2">
                        <ActorCell entry={r} />
                      </td>
                      <td className="px-4 py-2">
                        <ActionChip action={r.action} />
                      </td>
                      <td className="px-4 py-2">
                        <EntityCell entry={r} />
                      </td>
                      <td className="px-4 py-2 text-right">
                        {hasDiff ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setDiffEntry(r)}
                          >
                            <Eye className="mr-1 h-3.5 w-3.5" />
                            View diff
                          </Button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={meta.page}
          limit={meta.limit}
          total={meta.total}
          onPageChange={(p) => setFilters((f) => ({ ...f, page: p }))}
        />
      </Card>

      <AuditDiffModal entry={diffEntry} onClose={() => setDiffEntry(null)} />
    </div>
  );
}
