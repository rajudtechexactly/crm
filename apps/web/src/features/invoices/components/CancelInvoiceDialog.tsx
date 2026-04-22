import { useState } from "react";
import { AlertTriangle, Ban } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import type { Invoice } from "@crm/shared-types";
import { formatRupees } from "../utils/totals";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice;
  pending?: boolean;
  onConfirm: () => void;
};

const PHRASE = "cancel";

export function CancelInvoiceDialog({
  open,
  onOpenChange,
  invoice,
  pending,
  onConfirm,
}: Props) {
  const [typed, setTyped] = useState("");

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setTyped("");
        onOpenChange(next);
      }}
      title={`Cancel ${invoice.number}?`}
      description="Cancelling locks the invoice — you won't be able to edit, send, or pay it."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div className="text-xs text-rose-900">
            The invoice number stays the same and the row is preserved for the
            audit trail. To start over, create a new invoice.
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

        <div className="space-y-1.5">
          <p className="text-xs text-slate-600">
            Type <span className="font-mono font-semibold">{PHRASE}</span> to confirm.
          </p>
          <FieldInput
            placeholder={PHRASE}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Keep open
          </Button>
          <Button
            type="button"
            onClick={() => {
              setTyped("");
              onConfirm();
            }}
            disabled={typed !== PHRASE || pending}
            className="bg-rose-600 text-white hover:bg-rose-700"
          >
            <Ban className="mr-1.5 h-4 w-4" />
            {pending ? "Cancelling…" : "Cancel invoice"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
