import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { CheckCircle2, IndianRupee } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Select } from "@/shared/ui/Select";
import { Textarea } from "@/shared/ui/Textarea";
import { ApiClientError } from "@/shared/api/client";
import {
  paymentRecordSchema,
  type PaymentRecordInput,
  type PaymentMethod,
} from "@crm/shared-types";
import { useRecordPayment } from "../api/useRecordPayment";
import { formatRupees } from "../utils/totals";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoiceId: string;
  invoiceNumber: string;
  balanceCents: number;
};

const METHOD_LABELS: Record<Exclude<PaymentMethod, "STRIPE">, string> = {
  CASH: "Cash",
  CHEQUE: "Cheque",
  UPI: "UPI",
  BANK_TRANSFER: "Bank transfer",
};

function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function RecordPaymentDialog({
  open,
  onOpenChange,
  invoiceId,
  invoiceNumber,
  balanceCents,
}: Props) {
  const recordMut = useRecordPayment(invoiceId);
  const [amountRupees, setAmountRupees] = useState<string>(
    (balanceCents / 100).toFixed(2),
  );
  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
    reset,
  } = useForm<PaymentRecordInput>({
    resolver: zodResolver(paymentRecordSchema),
    defaultValues: {
      amountCents: balanceCents,
      method: "UPI",
      paidAt: todayISO(),
      reference: undefined,
      note: undefined,
    },
  });

  // Re-sync the amount field when the dialog reopens for a different balance.
  useEffect(() => {
    if (open) {
      const v = (balanceCents / 100).toFixed(2);
      setAmountRupees(v);
      setValue("amountCents", balanceCents);
    }
  }, [open, balanceCents, setValue]);

  const onSubmit = handleSubmit(async (data) => {
    try {
      const result = await recordMut.mutateAsync({
        ...data,
        // Form-level paidAt is YYYY-MM-DD; backend wants an ISO datetime. The
        // schema accepts any parseable date string — append a fixed mid-day
        // time so it round-trips cleanly across timezones.
        paidAt: new Date(`${data.paidAt}T12:00:00.000Z`).toISOString(),
      });
      const flipped = result.invoiceStatus === "PAID";
      toast.success(
        flipped
          ? `Payment recorded — invoice ${invoiceNumber} fully paid`
          : `Payment recorded`,
      );
      reset();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "VALIDATION_ERROR") {
          toast.error("Check the highlighted fields.");
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Couldn't record the payment.");
      }
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Record payment for ${invoiceNumber}`}
      description={`Outstanding balance: ${formatRupees(balanceCents)}`}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="amount">Amount</Label>
          <FieldInput
            id="amount"
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            leadingIcon={<IndianRupee className="h-4 w-4" />}
            value={amountRupees}
            onChange={(e) => {
              const v = e.target.value;
              setAmountRupees(v);
              const cents = Math.round(Number(v) * 100);
              setValue("amountCents", Number.isFinite(cents) ? cents : 0, {
                shouldValidate: true,
              });
            }}
            invalid={!!errors.amountCents}
          />
          {errors.amountCents && (
            <p className="text-xs text-red-600">{errors.amountCents.message}</p>
          )}
          <p className="text-[11px] text-slate-500">
            Recording more than the balance flips the invoice to PAID with a
            small overpayment recorded — useful for forex/fee adjustments.
          </p>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="method">Method</Label>
            <Select id="method" {...register("method")}>
              {(Object.keys(METHOD_LABELS) as Array<keyof typeof METHOD_LABELS>).map(
                (k) => (
                  <option key={k} value={k}>
                    {METHOD_LABELS[k]}
                  </option>
                ),
              )}
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="paidAt">Paid on</Label>
            <FieldInput id="paidAt" type="date" {...register("paidAt")} />
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="reference">Reference (optional)</Label>
          <FieldInput
            id="reference"
            placeholder="UPI txn id, cheque #, bank ref…"
            {...register("reference")}
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="note">Note (optional)</Label>
          <Textarea id="note" rows={2} {...register("note")} />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || recordMut.isPending}>
            <CheckCircle2 className="mr-1.5 h-4 w-4" />
            {isSubmitting || recordMut.isPending ? "Recording…" : "Record payment"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
