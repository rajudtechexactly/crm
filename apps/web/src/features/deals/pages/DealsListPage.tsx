import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Plus, RotateCcw, Search, TrendingUp } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Pagination } from "@/shared/ui/Pagination";
import { Select } from "@/shared/ui/Select";
import { Switch } from "@/shared/ui/Switch";
import { useBranding } from "@/shared/branding/useBranding";
import { useCurrentRole } from "@/shared/auth/useRole";
import { ApiClientError } from "@/shared/api/client";
import { useDeals } from "../api/useDeals";
import { useDealStages } from "../api/useDealStages";
import { useRestoreDeal } from "../api/useRestoreDeal";
import { StagePill } from "../components/StagePill";
import { KanbanBoard } from "../components/KanbanBoard";
import { ViewToggle, type DealsView } from "../components/ViewToggle";
import { formatCents } from "../utils/formatValue";
import { DEAL_STATUSES, type DealListQuery, type DealStatus } from "../schema";

const PAGE_SIZE = 20;

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function DealsListPage() {
  useBranding("Deals");
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const view: DealsView =
    searchParams.get("view") === "board" ? "board" : "table";
  const setView = (next: DealsView) => {
    const sp = new URLSearchParams(searchParams);
    if (next === "board") sp.set("view", "board");
    else sp.delete("view");
    setSearchParams(sp, { replace: true });
  };

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [stageId, setStageId] = useState<string>("");
  const [status, setStatus] = useState<DealStatus | "">("");
  const [showDeleted, setShowDeleted] = useState(false);

  const role = useCurrentRole();
  const isAdmin = role === "OWNER" || role === "ADMIN";

  useEffect(() => {
    const id = setTimeout(() => setDebounced(search.trim()), 300);
    return () => clearTimeout(id);
  }, [search]);
  useEffect(() => setPage(1), [debounced, stageId, status, showDeleted]);

  const { data: stages } = useDealStages();
  const query: DealListQuery = useMemo(
    () => ({
      page,
      limit: PAGE_SIZE,
      ...(debounced ? { q: debounced } : {}),
      ...(stageId ? { stageId } : {}),
      ...(status ? { status: status as DealStatus } : {}),
      includeDeleted: showDeleted,
    }),
    [page, debounced, stageId, status, showDeleted],
  );
  // The table view fetches a paginated slice; the kanban view fetches its own
  // (unpaginated, capped at 100) inside <KanbanBoard>. They don't share the
  // same query key on purpose — the board ignores filters.
  const { data, isLoading, isError } = useDeals(query);
  const restore = useRestoreDeal();

  async function onRestore(id: string) {
    if (!window.confirm("Restore this deal?")) return;
    try {
      await restore.mutateAsync(id);
      toast.success("Deal restored");
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Couldn't restore deal",
      );
    }
  }

  const rows = data?.rows ?? [];
  const total = data?.meta.total ?? 0;
  const weightedPage = rows.reduce(
    (sum, r) => sum + Number(r.weightedValueCents),
    0,
  );

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
            Pipeline
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Deals
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Opportunities linked to your contacts.{" "}
            {view === "board"
              ? "Drag cards between columns to move stages."
              : "Move stages to see weighted forecast update in real time."}
          </p>
        </div>
        <div className="flex items-center gap-3">
          <ViewToggle value={view} onChange={setView} />
          <Button onClick={() => navigate("/deals/new")}>
            <Plus className="mr-1.5 h-4 w-4" />
            New deal
          </Button>
        </div>
      </div>

      {view === "board" ? (
        <KanbanBoard />
      ) : (
        <>
          {rows.length > 0 && (
            <Card className="p-4">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-50 text-emerald-700">
                  <TrendingUp className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wide text-slate-500">
                    Weighted forecast (this page)
                  </div>
                  <div className="mt-0.5 text-xl font-semibold tabular-nums text-slate-900">
                    {formatCents(String(Math.round(weightedPage)))}
                  </div>
                </div>
              </div>
            </Card>
          )}

          <Card className="p-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 sm:max-w-sm">
                <FieldInput
                  type="search"
                  placeholder="Search by title…"
                  leadingIcon={<Search className="h-4 w-4" />}
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <Select
                value={stageId}
                onChange={(e) => setStageId(e.target.value)}
                aria-label="Filter by stage"
              >
                <option value="">All stages</option>
                {stages?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
              <Select
                value={status}
                onChange={(e) => setStatus(e.target.value as DealStatus | "")}
                aria-label="Filter by status"
              >
                <option value="">All statuses</option>
                {DEAL_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </Select>
              {isAdmin && (
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-xs text-slate-500">Show deleted</span>
                  <Switch
                    checked={showDeleted}
                    onCheckedChange={setShowDeleted}
                    aria-label="Show deleted deals"
                  />
                </div>
              )}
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
                Failed to load deals. Try refreshing.
              </div>
            ) : rows.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 p-16 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
                  <TrendingUp className="h-5 w-5" />
                </div>
                <div className="text-sm font-medium text-slate-900">
                  No deals match your filters.
                </div>
                <Button variant="outline" onClick={() => navigate("/deals/new")}>
                  Create the first one
                </Button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-4 py-3 font-medium">Deal</th>
                      <th className="px-4 py-3 font-medium">Stage</th>
                      <th className="px-4 py-3 font-medium">Value</th>
                      <th className="px-4 py-3 font-medium">Weighted</th>
                      <th className="px-4 py-3 font-medium">Owner</th>
                      <th className="px-4 py-3 font-medium">Contact</th>
                      <th className="px-4 py-3 font-medium">Expected close</th>
                      {showDeleted && <th className="px-4 py-3 text-right font-medium">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {rows.map((d) => {
                      const isDeleted = d.deletedAt !== null;
                      return (
                        <tr
                          key={d.id}
                          className={`transition-colors ${
                            isDeleted ? "bg-slate-50/40 text-slate-400" : "hover:bg-slate-50"
                          }`}
                        >
                          <td className="px-4 py-3">
                            {isDeleted ? (
                              <span className="font-medium text-slate-400 line-through">
                                {d.title}
                              </span>
                            ) : (
                              <Link
                                to={`/deals/${d.id}`}
                                className="font-medium text-slate-900 hover:text-brand-700"
                              >
                                {d.title}
                              </Link>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            {isDeleted ? (
                              <span className="inline-flex rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                                Deleted
                              </span>
                            ) : (
                              <StagePill
                                stage={{
                                  name: d.stageName,
                                  position: 0,
                                  probability: d.stageProbability,
                                  isWon: d.status === "WON",
                                  isLost: d.status === "LOST",
                                }}
                              />
                            )}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-900">
                            {formatCents(d.valueCents, d.currency)}
                          </td>
                          <td className="px-4 py-3 font-mono tabular-nums text-slate-700">
                            {formatCents(d.weightedValueCents, d.currency)}
                          </td>
                          <td className="px-4 py-3 text-slate-700">
                            {d.ownerName ?? d.ownerEmail}
                          </td>
                          <td className="px-4 py-3 text-slate-700">{d.contactName}</td>
                          <td className="px-4 py-3 text-slate-600">
                            {formatDate(d.expectedCloseDate)}
                          </td>
                          {showDeleted && (
                            <td className="px-4 py-3 text-right">
                              {isDeleted && (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  onClick={() => onRestore(d.id)}
                                  disabled={restore.isPending}
                                >
                                  <RotateCcw className="mr-1 h-3.5 w-3.5" />
                                  Restore
                                </Button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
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
        </>
      )}
    </div>
  );
}
