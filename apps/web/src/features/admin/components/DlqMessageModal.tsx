import type { DlqMessage } from "@crm/shared-types";
import { Dialog } from "@/shared/ui/Dialog";

interface Props {
  message: DlqMessage | null;
  onClose: () => void;
}

function formatJson(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function DlqMessageModal({ message, onClose }: Props) {
  return (
    <Dialog
      open={message !== null}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={message ? `Dead-letter message — ${message.consumer}` : "Dead-letter message"}
      description={message ? message.routingKey : undefined}
      className="max-w-3xl"
    >
      {message && (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
            <div>
              <dt className="font-semibold uppercase tracking-wide text-slate-400">
                Event ID
              </dt>
              <dd className="mt-0.5 font-mono text-slate-700 break-all">
                {message.eventId ?? "—"}
              </dd>
            </div>
            <div>
              <dt className="font-semibold uppercase tracking-wide text-slate-400">
                Attempts
              </dt>
              <dd className="mt-0.5 text-slate-700">{message.attempts}</dd>
            </div>
            <div className="col-span-2">
              <dt className="font-semibold uppercase tracking-wide text-slate-400">
                Last attempt at
              </dt>
              <dd className="mt-0.5 text-slate-700">
                {formatDate(message.lastAttemptAt)}
              </dd>
            </div>
          </dl>

          {message.lastError && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-rose-700">
                Last error
              </div>
              <div className="mt-1 text-xs text-rose-900 break-words">
                {message.lastError}
              </div>
            </div>
          )}

          <div>
            <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-slate-400">
              Payload
            </div>
            <pre className="max-h-80 overflow-auto rounded-md bg-slate-900 p-3 text-[11px] leading-relaxed text-slate-100">
              {formatJson(message.payload)}
            </pre>
          </div>
        </div>
      )}
    </Dialog>
  );
}
