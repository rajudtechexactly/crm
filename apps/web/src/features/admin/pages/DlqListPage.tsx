import { useState } from "react";
import { AlertOctagon, CheckCircle2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import type { DlqMessage } from "@crm/shared-types";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { useDlqList } from "../api/useDlqList";
import { DlqMessageModal } from "../components/DlqMessageModal";

function relTime(iso: string | null): string {
  if (!iso) return "—";
  const ms = Date.now() - new Date(iso).getTime();
  const s = Math.floor(ms / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  return `${d}d ago`;
}

function truncate(s: string | null, n: number): string {
  if (!s) return "—";
  return s.length > n ? s.slice(0, n) + "…" : s;
}

export function DlqListPage() {
  const [openMessage, setOpenMessage] = useState<DlqMessage | null>(null);
  const { data, isLoading, isError, refetch, isFetching } = useDlqList(50);
  const messages = data?.messages ?? [];
  const total = data?.total ?? 0;

  const onRefresh = async () => {
    try {
      await refetch();
      toast.success("Refreshed");
    } catch {
      toast.error("Couldn't refresh DLQ");
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-5 px-6 py-8">
      <div className="flex items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-rose-600">
            Platform · Event bus
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            Dead-letter queue
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Messages a consumer failed to process after 3 retries. Read-only —
            browsing here doesn't drain the queue.
          </p>
        </div>
        <Button variant="outline" onClick={onRefresh} disabled={isFetching}>
          <RefreshCw className={`mr-1.5 h-4 w-4 ${isFetching ? "animate-spin" : ""}`} />
          Refresh
        </Button>
      </div>

      <Card className="overflow-hidden p-0">
        {isLoading ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-12 animate-pulse rounded bg-slate-100" />
            ))}
          </div>
        ) : isError ? (
          <div className="p-12 text-center text-sm text-rose-600">
            Couldn't load DLQ messages. The broker may be unreachable.
          </div>
        ) : messages.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 p-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-50 text-emerald-600">
              <CheckCircle2 className="h-7 w-7" />
            </div>
            <h3 className="text-sm font-semibold text-slate-900">
              No dead-lettered messages
            </h3>
            <p className="max-w-sm text-xs text-slate-500">
              Your consumers are healthy. If a consumer fails 3 times for a
              given message, it'll show up here for inspection.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3 font-medium">Consumer</th>
                  <th className="px-4 py-3 font-medium">Routing key</th>
                  <th className="px-4 py-3 font-medium">Event ID</th>
                  <th className="px-4 py-3 font-medium">Last error</th>
                  <th className="px-4 py-3 text-right font-medium">Attempts</th>
                  <th className="px-4 py-3 text-right font-medium">Last attempt</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {messages.map((m, i) => (
                  <tr
                    key={`${m.consumer}-${m.eventId ?? i}`}
                    onClick={() => setOpenMessage(m)}
                    className="cursor-pointer transition-colors hover:bg-slate-50"
                  >
                    <td className="px-4 py-3">
                      <div className="inline-flex items-center gap-1.5 rounded-md bg-rose-50 px-2 py-0.5 text-xs font-medium text-rose-700 ring-1 ring-inset ring-rose-200">
                        <AlertOctagon className="h-3 w-3" />
                        {m.consumer}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-700">
                      {m.routingKey}
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-slate-500">
                      {truncate(m.eventId, 12)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {truncate(m.lastError, 60)}
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums text-slate-700">
                      {m.attempts}
                    </td>
                    <td className="px-4 py-3 text-right text-xs text-slate-500">
                      {relTime(m.lastAttemptAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="border-t border-slate-100 px-4 py-2 text-[10px] uppercase tracking-wide text-slate-400">
              Showing {messages.length} of {total} · auto-refresh every 30s
            </div>
          </div>
        )}
      </Card>

      <DlqMessageModal
        message={openMessage}
        onClose={() => setOpenMessage(null)}
      />
    </div>
  );
}
