import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Plus, Receipt, Search } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Pagination } from "@/shared/ui/Pagination";
import { Select } from "@/shared/ui/Select";
import { useBranding } from "@/shared/branding/useBranding";
import { INVOICE_STATUSES, type InvoiceStatus } from "@crm/shared-types";
import { useInvoices, type InvoicesQuery } from "../api/useInvoices";
import { InvoiceStatusPill } from "../components/InvoiceStatusPill";
import { formatRupees } from "../utils/totals";

const PAGE_SIZE = 20;

const STATUS_LABEL: Record<InvoiceStatus, string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  PAID: "Paid",
  CANCELLED: "Cancelled",
  OVERDUE: "Overdue",
};

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function InvoicesListPage() {
  useBranding("Invoices");
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<InvoiceStatus | "">("");

  const query: InvoicesQuery = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      q: q.trim() || undefined,
      status: status || undefined,
      sort: "issueDate",
      order: "desc",
    }),
    [page, q, status],
  );

  const { data, isLoading, isFetching, isError } = useInvoices(query);
  const rows = data?.rows ?? [];
  const meta = data?.meta;

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
            Billing
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Invoices
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Sequential `INV-YYYY-NNNN` numbers, server-computed totals, GST-ready.
          </p>
        </div>
        <Button onClick={() => navigate("/invoices/new")}>
          <Plus className="mr-1.5 h-4 w-4" />
          New invoice
        </Button>
      </div>

      <Card className="p-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <div className="sm:max-w-xs sm:flex-1">
            <FieldInput
              type="search"
              placeholder="Search by number…"
              leadingIcon={<Search className="h-4 w-4" />}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="sm:w-44">
            <Select
              value={status}
              onChange={(e) => {
                setStatus(e.target.value as InvoiceStatus | "");
                setPage(1);
              }}
            >
              <option value="">All statuses</option>
              {INVOICE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {STATUS_LABEL[s]}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : isError ? (
          <div className="p-10 text-center text-sm text-red-600">
            Could not load invoices.
          </div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 p-12 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-50 text-brand-600">
              <Receipt className="h-7 w-7" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              No invoices yet
            </h3>
            <p className="max-w-sm text-xs text-slate-500">
              Create one — totals are computed server-side and the number is
              assigned atomically.
            </p>
            <Button onClick={() => navigate("/invoices/new")} size="sm">
              <Plus className="mr-1.5 h-4 w-4" />
              New invoice
            </Button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50/80 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Number</th>
                  <th className="px-4 py-3 font-medium">Customer</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Issue date</th>
                  <th className="px-4 py-3 font-medium">Due</th>
                  <th className="px-4 py-3 text-right font-medium">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((row) => (
                  <tr
                    key={row.id}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="px-4 py-3 font-mono text-slate-900">
                      <Link to={`/invoices/${row.id}`} className="hover:underline">
                        {row.number}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-slate-700">
                      {row.customerSnapshot.name}
                    </td>
                    <td className="px-4 py-3">
                      <InvoiceStatusPill status={row.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {formatDate(row.issueDate)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">
                      {formatDate(row.dueDate)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-900">
                      {formatRupees(row.totalCents, row.currency)}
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
    </div>
  );
}
