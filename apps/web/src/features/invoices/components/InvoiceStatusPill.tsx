import { Badge, type BadgeVariant } from "@/shared/ui/Badge";
import type { InvoiceStatus } from "@crm/shared-types";

const VARIANT: Record<InvoiceStatus, BadgeVariant> = {
  DRAFT: "slate",
  SENT: "blue",
  PAID: "emerald",
  VOID: "rose",
  OVERDUE: "amber",
};

const LABEL: Record<InvoiceStatus, string> = {
  DRAFT: "Draft",
  SENT: "Sent",
  PAID: "Paid",
  VOID: "Void",
  OVERDUE: "Overdue",
};

export function InvoiceStatusPill({ status }: { status: InvoiceStatus }) {
  return <Badge variant={VARIANT[status]}>{LABEL[status]}</Badge>;
}
