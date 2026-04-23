import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Building2, Search, Users } from "lucide-react";
import { Card } from "@/shared/ui/Card";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Pagination } from "@/shared/ui/Pagination";
import { useTenants } from "../api/useTenants";
import { TenantStatusPill } from "../components/TenantStatusPill";

const PAGE_SIZE = 20;

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

function relTime(iso: string | null): string {
  if (!iso) return "No activity yet";
  const ms = Date.now() - new Date(iso).getTime();
  const d = Math.floor(ms / 86_400_000);
  if (d === 0) return "Today";
  if (d === 1) return "Yesterday";
  if (d < 30) return `${d}d ago`;
  if (d < 365) return `${Math.floor(d / 30)}mo ago`;
  return `${Math.floor(d / 365)}y ago`;
}

export function TenantsListPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");

  // Debounce search input by 300ms.
  useEffect(() => {
    const id = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);

  // Reset to page 1 when search term changes.
  useEffect(() => {
    setPage(1);
  }, [debounced]);

  const params = useMemo(
    () => ({ page, pageSize: PAGE_SIZE, q: debounced || undefined }),
    [page, debounced],
  );
  const { data, isLoading, isError } = useTenants(params);
  const items = data?.items ?? [];
  const total = data?.total ?? 0;

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-8">
      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-rose-600">
          Platform
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          Tenants
        </h1>
        <p className="mt-1 text-sm text-slate-500">
          Every workspace on the platform. Click a row to inspect or suspend.
        </p>
      </div>

      <Card className="p-3">
        <div className="sm:max-w-xs sm:flex-1">
          <FieldInput
            type="search"
            placeholder="Search by workspace name…"
            leadingIcon={<Search className="h-4 w-4" />}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </Card>

      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="space-y-2 p-4">
            {Array.from({ length: 6 }).map((_, i) => (
              <div
                key={i}
                className="h-12 animate-pulse rounded bg-slate-100"
              />
            ))}
          </div>
        ) : isError ? (
          <div className="p-12 text-center text-sm text-rose-600">
            Failed to load tenants. Try refreshing.
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 p-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
              <Building2 className="h-5 w-5" />
            </div>
            <div className="text-sm font-medium text-slate-900">
              {debounced ? "No tenants match that search." : "No tenants yet."}
            </div>
            <div className="text-xs text-slate-500">
              {debounced
                ? "Try a different name."
                : "Tenant signups will appear here."}
            </div>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Workspace</th>
                  <th className="px-4 py-3 font-medium">GSTIN</th>
                  <th className="px-4 py-3 font-medium">Users</th>
                  <th className="px-4 py-3 font-medium">Last activity</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {items.map((t) => (
                  <tr
                    key={t.id}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="px-4 py-3">
                      <Link
                        to={`/admin/tenants/${t.id}`}
                        className="font-medium text-slate-900 hover:text-rose-700"
                      >
                        {t.name}
                      </Link>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">
                      {t.gstin ?? "—"}
                    </td>
                    <td className="px-4 py-3">
                      <span className="inline-flex items-center gap-1 text-slate-700">
                        <Users className="h-3.5 w-3.5 text-slate-400" />
                        {t.userCount}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {relTime(t.lastActivityAt)}
                    </td>
                    <td className="px-4 py-3">
                      <TenantStatusPill suspendedAt={t.suspendedAt} />
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {formatDate(t.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!isLoading && total > 0 && (
          <Pagination
            page={page}
            limit={PAGE_SIZE}
            total={total}
            onPageChange={setPage}
          />
        )}
      </Card>
    </div>
  );
}
