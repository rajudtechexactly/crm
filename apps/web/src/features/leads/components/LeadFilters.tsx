import { Search } from "lucide-react";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Select } from "@/shared/ui/Select";
import { useMembers } from "@/features/team/api/useMembers";
import { LEAD_STATUSES, type LeadStatus } from "@crm/shared-types";

const STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  LOST: "Lost",
};

type Props = {
  q: string;
  status: LeadStatus | "";
  assignee: string | "" | "me" | "unassigned";
  onChange: (next: {
    q?: string;
    status?: LeadStatus | "";
    assignee?: string | "" | "me" | "unassigned";
  }) => void;
};

export function LeadFilters({ q, status, assignee, onChange }: Props) {
  const { data: members } = useMembers();

  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <div className="sm:max-w-xs sm:flex-1">
        <FieldInput
          type="search"
          placeholder="Search by name, email, or phone…"
          leadingIcon={<Search className="h-4 w-4" />}
          value={q}
          onChange={(e) => onChange({ q: e.target.value })}
        />
      </div>
      <div className="sm:w-44">
        <Select
          value={status}
          onChange={(e) => onChange({ status: e.target.value as LeadStatus | "" })}
        >
          <option value="">All statuses</option>
          {LEAD_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STATUS_LABELS[s]}
            </option>
          ))}
        </Select>
      </div>
      <div className="sm:w-56">
        <Select
          value={assignee}
          onChange={(e) =>
            onChange({
              assignee: e.target.value as Props["assignee"],
            })
          }
        >
          <option value="">Anyone</option>
          <option value="me">Assigned to me</option>
          <option value="unassigned">Unassigned</option>
          {(members ?? []).map((m) => (
            <option key={m.id} value={m.id}>
              {m.name ?? m.email}
            </option>
          ))}
        </Select>
      </div>
    </div>
  );
}
