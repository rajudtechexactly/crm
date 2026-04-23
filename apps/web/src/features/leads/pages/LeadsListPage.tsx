import { useMemo, useState } from "react";
import { Inbox, Plus, Upload } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { Pagination } from "@/shared/ui/Pagination";
import { LeadFilters } from "../components/LeadFilters";
import { CreateLeadDialog } from "../components/CreateLeadDialog";
import { ImportLeadsDialog } from "../components/ImportLeadsDialog";
import { LeadDrawer } from "../components/LeadDrawer";
import { StatusPill } from "../components/StatusPill";
import { AssigneeChip } from "../components/AssigneeChip";
import { useLeads, type LeadsQuery } from "../api/useLeads";
import { useBranding } from "@/shared/branding/useBranding";
import type { LeadStatus } from "@crm/shared-types";

const PAGE_SIZE = 20;

function formatDate(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function LeadsListPage() {
  useBranding("Leads");
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<LeadStatus | "">("");
  const [assignee, setAssignee] = useState<string | "" | "me" | "unassigned">("");
  const [createOpen, setCreateOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [openLeadId, setOpenLeadId] = useState<string | null>(null);

  const query: LeadsQuery = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      q: q.trim() || undefined,
      status: status || undefined,
      assigneeId: assignee || undefined,
      sort: "createdAt",
      order: "desc",
    }),
    [page, q, status, assignee],
  );

  const { data, isLoading, isFetching, isError } = useLeads(query);

  const rows = data?.rows ?? [];
  const meta = data?.meta;

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
            Pipeline
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Leads
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Capture, qualify, and route prospects across your team.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={() => setImportOpen(true)}>
            <Upload className="mr-1.5 h-4 w-4" />
            Import CSV
          </Button>
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="mr-1.5 h-4 w-4" />
            New lead
          </Button>
        </div>
      </div>

      <Card className="p-3">
        <LeadFilters
          q={q}
          status={status}
          assignee={assignee}
          onChange={(next) => {
            if (next.q !== undefined) setQ(next.q);
            if (next.status !== undefined) setStatus(next.status);
            if (next.assignee !== undefined) setAssignee(next.assignee);
            setPage(1);
          }}
        />
      </Card>

      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-10 animate-pulse rounded bg-slate-100"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="p-10 text-center text-sm text-red-600">
            Could not load leads.
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 p-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <Inbox className="h-7 w-7" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              No leads yet
            </h3>
            <p className="max-w-sm text-xs text-slate-500">
              Capture a prospect to start your pipeline. You can filter, search,
              and assign as your list grows.
            </p>
            <Button onClick={() => setCreateOpen(true)} size="sm">
              <Plus className="mr-1.5 h-4 w-4" />
              New lead
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/80 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Contact</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Assignee</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    onClick={() => setOpenLeadId(row.id)}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{row.name}</div>
                      {row.company && (
                        <div className="text-xs text-slate-500">
                          {row.company}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      <div className="truncate">{row.email ?? "—"}</div>
                      <div className="text-xs text-slate-400">
                        {row.phone ?? "—"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={row.status} />
                    </td>
                    <td className="px-4 py-3">
                      <AssigneeChip
                        name={row.assignee?.name ?? null}
                        email={row.assignee?.email ?? null}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {formatDate(row.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {meta && (
              <Pagination
                page={meta.page}
                limit={meta.limit}
                total={meta.total}
                onPageChange={setPage}
              />
            )}
          </div>
        )}
        {isFetching && !isLoading && (
          <div className="border-t border-slate-100 px-4 py-1.5 text-[10px] uppercase tracking-wide text-slate-400">
            Refreshing…
          </div>
        )}
      </Card>

      <CreateLeadDialog open={createOpen} onOpenChange={setCreateOpen} />
      <ImportLeadsDialog open={importOpen} onOpenChange={setImportOpen} />
      <LeadDrawer
        leadId={openLeadId}
        onClose={() => setOpenLeadId(null)}
      />
    </div>
  );
}
