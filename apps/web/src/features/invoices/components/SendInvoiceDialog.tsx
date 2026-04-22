import { Mail, Send } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import type { Invoice } from "@crm/shared-types";
import { formatRupees } from "../utils/totals";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice;
  pending?: boolean;
  onConfirm: () => void;
};

export function SendInvoiceDialog({
  open,
  onOpenChange,
  invoice,
  pending,
  onConfirm,
}: Props) {
  const email = invoice.customerSnapshot.email ?? null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Send ${invoice.number}`}
      description="The customer will receive an email with the PDF attached. Status will flip to Sent."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
          <Mail className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <div className="min-w-0">
            <div className="text-xs uppercase tracking-wide text-slate-500">
              To
            </div>
            <div className="font-medium text-slate-900">
              {email ?? <span className="text-rose-600">No email on customer</span>}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              {invoice.customerSnapshot.name}
            </div>
          </div>
        </div>

        <dl className="space-y-1 rounded-lg border border-slate-200 p-3 text-sm">
          <div className="flex justify-between text-slate-600">
            <dt>Invoice</dt>
            <dd className="font-mono">{invoice.number}</dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>Total</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-900">
              {formatRupees(invoice.totalCents, invoice.currency)}
            </dd>
          </div>
        </dl>

        {!email && (
          <p className="text-xs text-rose-600">
            Add an email to the customer block before sending.
          </p>
        )}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            disabled={pending || !email}
          >
            <Send className="mr-1.5 h-4 w-4" />
            {pending ? "Sending…" : "Send now"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
