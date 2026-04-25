import { useEffect } from "react";
import { X } from "lucide-react";
import type { AuditLogEntry } from "@crm/shared-types";
import { Button } from "@/shared/ui/Button";

type Props = {
  entry: AuditLogEntry | null;
  onClose: () => void;
};

function formatValue(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  return JSON.stringify(v, null, 2);
}

export function AuditDiffModal({ entry, onClose }: Props) {
  useEffect(() => {
    if (!entry) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [entry, onClose]);

  if (!entry) return null;

  const diff = entry.diff ?? {};
  const fields = Object.keys(diff);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4"
      onClick={onClose}
    >
      <div
        className="max-h-[80vh] w-full max-w-2xl overflow-hidden rounded-lg bg-white shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3">
          <div>
            <div className="text-sm font-semibold text-slate-900">Field changes</div>
            <div className="text-xs text-slate-500">
              {entry.action} on {entry.entityType.toLowerCase()} ·{" "}
              {new Date(entry.createdAt).toLocaleString("en-IN")}
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-5">
          {fields.length === 0 ? (
            <p className="text-sm text-slate-500">No field-level diff captured for this entry.</p>
          ) : (
            <div className="space-y-4">
              {fields.map((f) => (
                <div key={f} className="rounded-lg border border-slate-200 p-3">
                  <div className="mb-2 text-xs font-semibold text-slate-700">{f}</div>
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="mb-1 text-[10px] uppercase tracking-wide text-slate-400">From</div>
                      <pre className="whitespace-pre-wrap break-words rounded bg-rose-50 p-2 font-mono text-slate-700">
                        {formatValue(diff[f]!.from)}
                      </pre>
                    </div>
                    <div>
                      <div className="mb-1 text-[10px] uppercase tracking-wide text-slate-400">To</div>
                      <pre className="whitespace-pre-wrap break-words rounded bg-emerald-50 p-2 font-mono text-slate-700">
                        {formatValue(diff[f]!.to)}
                      </pre>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
