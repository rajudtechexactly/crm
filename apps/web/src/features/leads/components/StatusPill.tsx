import { Badge, type BadgeVariant } from "@/shared/ui/Badge";
import type { LeadStatus } from "@crm/shared-types";

const STATUS_LABELS: Record<LeadStatus, string> = {
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  LOST: "Lost",
};

const STATUS_VARIANTS: Record<LeadStatus, BadgeVariant> = {
  NEW: "slate",
  CONTACTED: "blue",
  QUALIFIED: "emerald",
  LOST: "rose",
};

export function StatusPill({ status }: { status: LeadStatus }) {
  return <Badge variant={STATUS_VARIANTS[status]}>{STATUS_LABELS[status]}</Badge>;
}
