import { Badge, type BadgeVariant } from "@/shared/ui/Badge";
import type { InvoiceStatus } from "@crm/shared-types";

const VARIANT: Record<InvoiceStatus, BadgeVariant> = {
  DRAFT: "slate",
  SENT: "blue",
  PAID: "emerald",
  CANCELLED: "rose",
  OVERDUE: "amber",
};

const LABEL: Record<InvoiceStatus, string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  PAID: "Paid",
  CANCELLED: "Cancelled",
  OVERDUE: "Overdue",
};

export function InvoiceStatusPill({ status }: { status: InvoiceStatus }) {
  return <Badge variant={VARIANT[status]}>{LABEL[status]}</Badge>;
}
