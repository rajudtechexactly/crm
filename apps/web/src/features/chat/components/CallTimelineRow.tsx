import { Phone, Video } from "lucide-react";
import type { CallHistoryEntry } from "@crm/shared-types";

interface Props {
  call: CallHistoryEntry;
  /** Current viewer's userId — to color "you started this" subtly. */
  meId: string | null | undefined;
}

function formatDuration(ms: number | null): string {
  if (ms === null || ms < 0) return "in progress";
  const total = Math.max(0, Math.floor(ms / 1000));
  const mm = Math.floor(total / 60);
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

/**
 * Story 12.7 — system-message-style row that renders inline in the thread,
 * one per call started in the conversation.
 */
export function CallTimelineRow({ call, meId }: Props) {
  const Icon = call.mode === "VIDEO" ? Video : Phone;
  const label = call.mode === "VIDEO" ? "Video call" : "Voice call";
  const duration = formatDuration(call.durationMs);
  const inProgress = call.endedAt === null;
  const initiator = call.participants.find(
    (p) => p.userId === call.initiatorUserId,
  );
  const otherNames = call.participants
    .filter((p) => p.userId !== meId)
    .map((p) => p.name);

  return (
    <div className="my-2 flex justify-center">
      <div
        className={`inline-flex max-w-[80%] items-center gap-2 rounded-full px-3.5 py-1.5 text-xs ring-1 ${
          inProgress
            ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
            : "bg-slate-100 text-slate-600 ring-slate-200"
        }`}
        title={
          initiator
            ? `Started by ${initiator.name} · ${new Date(call.startedAt).toLocaleString()}`
            : new Date(call.startedAt).toLocaleString()
        }
      >
        <Icon className="h-3.5 w-3.5 shrink-0" />
        <span className="font-medium">{label}</span>
        <span aria-hidden>·</span>
        <span className="tabular-nums">{duration}</span>
        {otherNames.length > 0 && (
          <>
            <span aria-hidden>·</span>
            <span className="truncate">
              {otherNames.slice(0, 3).join(", ")}
              {otherNames.length > 3 && " …"}
            </span>
          </>
        )}
        {inProgress && (
          <span className="ml-1 h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
        )}
      </div>
    </div>
  );
}
