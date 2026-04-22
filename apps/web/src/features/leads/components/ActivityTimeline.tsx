import { useState } from "react";
import { Clock } from "lucide-react";
import { useAuthStore } from "@/shared/auth/store";
import { useRole } from "@/shared/auth/useRole";
import { Checkbox } from "@/shared/ui/Checkbox";
import { ActivityComposer } from "./ActivityComposer";
import { ActivityItem } from "./ActivityItem";
import { useLeadActivities } from "../api/useLeadActivities";

type Props = { leadId: string };

export function ActivityTimeline({ leadId }: Props) {
  const isAdmin = useRole("ADMIN");
  const userId = useAuthStore((s) => s.user?.id);
  const [includeDeleted, setIncludeDeleted] = useState(false);

  const { data, isLoading } = useLeadActivities(
    leadId,
    isAdmin && includeDeleted,
  );
  const rows = data ?? [];

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
            Timeline
          </p>
          <p className="text-xs text-slate-400">
            Notes, calls, and meetings on this lead.
          </p>
        </div>
        {isAdmin && (
          <Checkbox
            id="ac-include-deleted"
            label="Show deleted"
            checked={includeDeleted}
            onChange={(e) => setIncludeDeleted(e.target.checked)}
          />
        )}
      </div>

      <ActivityComposer leadId={leadId} />

      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 2 }).map((_, i) => (
            <div key={i} className="h-16 animate-pulse rounded-lg bg-slate-100" />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50/40 p-6 text-center">
          <Clock className="h-5 w-5 text-slate-400" />
          <p className="text-xs text-slate-500">
            No activity yet — log a note above.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((a) => (
            <li key={a.id}>
              <ActivityItem
                activity={a}
                leadId={leadId}
                canDelete={isAdmin || a.createdByUserId === userId}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
