import { useState } from "react";
import { toast } from "sonner";
import { CalendarCheck2, Phone, StickyNote, Trash2 } from "lucide-react";
import { ApiClientError } from "@/shared/api/client";
import type { LeadActivity, LeadActivityType } from "@crm/shared-types";
import { useDeleteLeadActivity } from "../api/useDeleteLeadActivity";

const TYPE_ICON: Record<LeadActivityType, typeof StickyNote> = {
  NOTE: StickyNote,
  CALL: Phone,
  MEETING: CalendarCheck2,
};

const TYPE_TINT: Record<LeadActivityType, string> = {
  NOTE: "bg-amber-50 text-amber-700 ring-amber-200",
  CALL: "bg-blue-50 text-blue-700 ring-blue-200",
  MEETING: "bg-emerald-50 text-emerald-700 ring-emerald-200",
};

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  const diffSec = Math.round((then - Date.now()) / 1000);
  const abs = Math.abs(diffSec);
  const fmt = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (abs < 60) return fmt.format(Math.round(diffSec), "second");
  if (abs < 3600) return fmt.format(Math.round(diffSec / 60), "minute");
  if (abs < 86_400) return fmt.format(Math.round(diffSec / 3600), "hour");
  if (abs < 30 * 86_400) return fmt.format(Math.round(diffSec / 86_400), "day");
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

type Props = {
  activity: LeadActivity;
  /** Caller is the row's author or has ADMIN+. Drives the inline delete button. */
  canDelete: boolean;
  leadId: string;
};

export function ActivityItem({ activity, canDelete, leadId }: Props) {
  const del = useDeleteLeadActivity();
  const [confirming, setConfirming] = useState(false);

  const Icon = TYPE_ICON[activity.type];
  const tint = TYPE_TINT[activity.type];
  const isDeleted = !!activity.deletedAt;
  const author = activity.createdBy?.name ?? activity.createdBy?.email ?? "Unknown";

  async function onDelete() {
    try {
      await del.mutateAsync({ leadId, activityId: activity.id });
      toast.success("Activity removed");
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Delete failed");
    } finally {
      setConfirming(false);
    }
  }

  return (
    <div
      className={`flex gap-3 rounded-lg border p-3 transition-opacity ${
        isDeleted
          ? "border-slate-200 bg-slate-50/50 opacity-60"
          : "border-slate-200 bg-white"
      }`}
    >
      <div
        className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-1 ring-inset ${tint}`}
      >
        <Icon className="h-4 w-4" />
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            <span className="font-medium text-slate-700">{author}</span>
            {" · "}
            <span title={new Date(activity.occurredAt).toLocaleString()}>
              {relativeTime(activity.occurredAt)}
            </span>
          </span>
          {canDelete && !isDeleted && (
            <>
              {confirming ? (
                <span className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={onDelete}
                    disabled={del.isPending}
                    className="rounded px-2 py-0.5 text-[10px] font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    {del.isPending ? "Removing…" : "Confirm"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className="rounded px-2 py-0.5 text-[10px] text-slate-500 hover:bg-slate-100"
                  >
                    Cancel
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirming(true)}
                  aria-label="Delete activity"
                  className="rounded p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </>
          )}
        </div>
        <p className="whitespace-pre-wrap text-sm text-slate-800">
          {activity.body}
        </p>
        {isDeleted && activity.deletedBy && (
          <p className="text-[10px] text-rose-700">
            Deleted by{" "}
            {activity.deletedBy.name ?? activity.deletedBy.email}
            {" · "}
            {relativeTime(activity.deletedAt!)}
          </p>
        )}
      </div>
    </div>
  );
}
