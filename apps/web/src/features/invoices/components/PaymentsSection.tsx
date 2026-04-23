import { useState } from "react";
import { toast } from "sonner";
import {
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  IndianRupee,
  Mail,
  Plus,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { ApiClientError } from "@/shared/api/client";
import type { Invoice, PaymentMethod } from "@crm/shared-types";
import { usePayments } from "../api/usePayments";
import { usePaymentLink } from "../api/usePaymentLink";
import { useDownloadReceipt } from "../api/useDownloadReceipt";
import { useSendPaymentReminder } from "../api/useSendPaymentReminder";
import { RecordPaymentDialog } from "./RecordPaymentDialog";
import { formatRupees } from "../utils/totals";

const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Cash",
  CHEQUE: "Cheque",
  UPI: "UPI",
  BANK_TRANSFER: "Bank transfer",
  STRIPE: "Stripe",
};

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

type Props = {
  invoice: Invoice;
};

export function PaymentsSection({ invoice }: Props) {
  const [recordOpen, setRecordOpen] = useState(false);
  const { data: payments = [], isLoading } = usePayments(invoice.id);
  const linkMut = usePaymentLink();
  const receiptMut = useDownloadReceipt();
  const reminderMut = useSendPaymentReminder();
  // Local 5s "Sent ✓" UX cooldown — UX-only, no policy enforcement.
  const [reminderSent, setReminderSent] = useState(false);

  // Invoice's totalCents/paidCents are numbers in the existing DTO; balance is
  // the simple subtraction. Negative balance (overpayment) clamps to 0 for the
  // CTA decision.
  const balance = Math.max(0, invoice.totalCents - invoice.paidCents);
  const fullyPaid = balance === 0;

  async function generateLink() {
    try {
      const r = await linkMut.mutateAsync(invoice.id);
      // Same-tab redirect — keeps the auth context. Stripe redirects back to
      // success_url (= /invoices/:id?paid=1) when the customer pays. New-tab
      // would lose sessionStorage-backed auth and bounce to /login on return.
      window.location.assign(r.url);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "STRIPE_NOT_CONFIGURED") {
          toast.error(
            "Stripe isn't configured on this server. Add STRIPE_SECRET_KEY in env.",
          );
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Couldn't generate payment link.");
      }
    }
  }

  // Story 8.4 — manual reminder. Visible only when the invoice is unpaid and
  // the status allows it (not DRAFT/CANCELLED). FE 5s "Sent ✓" cooldown is
  // UX-only; server-side rate limiting is the IP-keyed limiter from 6.5.
  const canRemind =
    !fullyPaid &&
    (invoice.status === "SENT" || invoice.status === "OVERDUE");
  async function sendReminder() {
    try {
      await reminderMut.mutateAsync(invoice.id);
      toast.success(
        `Reminder sent to ${invoice.customerSnapshot.email ?? "customer"}`,
      );
      setReminderSent(true);
      setTimeout(() => setReminderSent(false), 5_000);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "NO_CUSTOMER_EMAIL") {
          toast.error(
            "Set a customer email on the invoice before sending a reminder.",
          );
          return;
        }
        if (err.code === "STRIPE_NOT_CONFIGURED") {
          toast.error(
            "Stripe isn't configured on this server. Add STRIPE_SECRET_KEY in env.",
          );
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Couldn't send the reminder.");
      }
    }
  }

  return (
    <>
      <Card className="p-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Wallet className="h-4 w-4 text-slate-500" />
              Payments
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              {fullyPaid
                ? "This invoice is fully paid."
                : `Outstanding balance: ${formatRupees(balance)}`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {!fullyPaid && (
              <>
                {canRemind && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={sendReminder}
                    disabled={reminderMut.isPending || reminderSent}
                  >
                    {reminderSent ? (
                      <>
                        <CheckCircle2 className="mr-1.5 h-4 w-4 text-emerald-600" />
                        Sent
                      </>
                    ) : (
                      <>
                        <Mail className="mr-1.5 h-4 w-4" />
                        {reminderMut.isPending ? "Sending…" : "Send reminder"}
                      </>
                    )}
                  </Button>
                )}
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setRecordOpen(true)}
                >
                  <Plus className="mr-1.5 h-4 w-4" />
                  Record payment
                </Button>
                <Button
                  type="button"
                  onClick={generateLink}
                  disabled={linkMut.isPending}
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  <CreditCard className="mr-1.5 h-4 w-4" />
                  {linkMut.isPending ? "Opening…" : "Stripe payment link"}
                </Button>
              </>
            )}
          </div>
        </div>

        <dl className="mt-4 grid grid-cols-3 gap-3 rounded-lg border border-slate-200 p-3 text-sm">
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-slate-500">
              Total
            </dt>
            <dd className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900">
              {formatRupees(invoice.totalCents)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-slate-500">
              Paid
            </dt>
            <dd className="mt-0.5 font-mono tabular-nums font-semibold text-emerald-700">
              {formatRupees(invoice.paidCents)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] uppercase tracking-wide text-slate-500">
              Balance
            </dt>
            <dd
              className={`mt-0.5 font-mono tabular-nums font-semibold ${
                fullyPaid ? "text-emerald-700" : "text-rose-700"
              }`}
            >
              {formatRupees(balance)}
            </dd>
          </div>
        </dl>

        <div className="mt-4">
          {isLoading ? (
            <div className="space-y-2">
              <div className="h-10 animate-pulse rounded bg-slate-100" />
              <div className="h-10 animate-pulse rounded bg-slate-100" />
            </div>
          ) : payments.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-slate-200 p-8 text-center text-xs text-slate-500">
              <IndianRupee className="h-5 w-5 text-slate-300" />
              No payments recorded yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-3 py-2 font-medium">Date</th>
                    <th className="px-3 py-2 font-medium">Method</th>
                    <th className="px-3 py-2 font-medium">Amount</th>
                    <th className="px-3 py-2 font-medium">Reference</th>
                    <th className="px-3 py-2 font-medium">Recorded by</th>
                    <th className="px-3 py-2 font-medium text-right">Receipt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2 text-slate-700">
                        {formatDateTime(p.paidAt)}
                      </td>
                      <td className="px-3 py-2">
                        <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                          {METHOD_LABEL[p.method]}
                        </span>
                      </td>
                      <td className="px-3 py-2 font-mono tabular-nums text-slate-900">
                        {formatRupees(Number(p.amountCents), p.currency)}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600">
                        {p.reference ?? "—"}
                        {p.externalProvider === "stripe" && p.externalId && (
                          <span className="ml-1 inline-flex items-center gap-0.5 text-[10px] text-slate-400">
                            <ExternalLink className="h-3 w-3" />
                            {p.externalId.slice(0, 14)}…
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-slate-600">
                        {p.recordedByUserId ? (
                          "by user"
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <ShieldCheck className="h-3 w-3" />
                            via Stripe
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={
                            receiptMut.isPending && receiptMut.variables?.paymentId === p.id
                          }
                          onClick={async () => {
                            try {
                              await receiptMut.mutateAsync({ paymentId: p.id });
                            } catch (err) {
                              if (err instanceof ApiClientError) toast.error(err.message);
                              else toast.error("Couldn't download receipt.");
                            }
                          }}
                        >
                          <Download className="mr-1 h-3.5 w-3.5" />
                          PDF
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </Card>

      <RecordPaymentDialog
        open={recordOpen}
        onOpenChange={setRecordOpen}
        invoiceId={invoice.id}
        invoiceNumber={invoice.number}
        balanceCents={balance}
      />
    </>
  );
}
