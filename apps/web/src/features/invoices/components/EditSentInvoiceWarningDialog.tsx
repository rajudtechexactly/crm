import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoiceNumber: string;
  pending?: boolean;
  /** Submit-with-confirmation. Caller proceeds with the actual update. */
  onConfirm: () => void;
};

const CONFIRM_PHRASE = "edit";

export function EditSentInvoiceWarningDialog({
  open,
  onOpenChange,
  invoiceNumber,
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
      title="Edit a sent invoice?"
      description={`${invoiceNumber} has already been sent to the customer.`}
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="text-xs text-amber-900">
            Edits to a sent invoice are recorded in the audit trail with your
            user ID and a diff of what changed. The invoice number stays the
            same.
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="text-xs text-slate-600">
            Type <span className="font-mono font-semibold">{CONFIRM_PHRASE}</span> to confirm.
          </p>
          <FieldInput
            placeholder={CONFIRM_PHRASE}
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
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              setTyped("");
              onConfirm();
            }}
            disabled={typed !== CONFIRM_PHRASE || pending}
          >
            {pending ? "Saving…" : "Save & log change"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
