import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Ban, Download, Save, Send } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Badge } from "@/shared/ui/Badge";
import { Card } from "@/shared/ui/Card";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Textarea } from "@/shared/ui/Textarea";
import { ApiClientError } from "@/shared/api/client";
import { useBranding } from "@/shared/branding/useBranding";
import { useTenant } from "@/features/settings/api/useTenant";
import {
  gstStateCodeOf,
  stateNameForCode,
  type CustomerSnapshot,
  type InvoiceCreateInput,
  type InvoiceLineInput,
  type InvoiceUpdateInput,
  type TaxType,
} from "@crm/shared-types";
import { useInvoice } from "../api/useInvoice";
import { useCreateInvoice } from "../api/useCreateInvoice";
import { useUpdateInvoice } from "../api/useUpdateInvoice";
import { useSendInvoice } from "../api/useSendInvoice";
import { useDownloadInvoicePdf } from "../api/useDownloadInvoicePdf";
import { useCancelInvoice } from "../api/useCancelInvoice";
import { PaymentsSection } from "../components/PaymentsSection";
import { LineItemsEditor } from "../components/LineItemsEditor";
import { EditSentInvoiceWarningDialog } from "../components/EditSentInvoiceWarningDialog";
import { SendInvoiceDialog } from "../components/SendInvoiceDialog";
import { CancelInvoiceDialog } from "../components/CancelInvoiceDialog";
import { InvoiceStatusPill } from "../components/InvoiceStatusPill";
import { formatRupees, previewTotals } from "../utils/totals";

function pickTaxType(
  tenantStateCode: string | null,
  customerStateCode: string | null,
): TaxType {
  if (!customerStateCode) return "INTRA_STATE";
  if (!tenantStateCode) return "INTRA_STATE";
  return customerStateCode === tenantStateCode ? "INTRA_STATE" : "INTER_STATE";
}

const TODAY_ISO = new Date().toISOString().slice(0, 10);

const EMPTY_LINE: InvoiceLineInput = {
  description: "",
  quantity: "1",
  unitPriceCents: 0,
  taxRatePercent: 18,
};

type FormState = {
  customer: CustomerSnapshot;
  issueDate: string;
  dueDate: string;
  notes: string;
  lines: InvoiceLineInput[];
};

const EMPTY_FORM: FormState = {
  customer: { name: "" },
  issueDate: TODAY_ISO,
  dueDate: "",
  notes: "",
  lines: [{ ...EMPTY_LINE }],
};

export function InvoiceFormPage() {
  const { id } = useParams<{ id: string }>();
  const isEdit = !!id;
  const navigate = useNavigate();

  useBranding(isEdit ? "Edit invoice" : "New invoice");

  const { data: existing, isLoading } = useInvoice(id ?? null);
  const create = useCreateInvoice();
  const update = useUpdateInvoice();
  const sendInvoice = useSendInvoice();
  const downloadPdf = useDownloadInvoicePdf();
  const cancelInvoice = useCancelInvoice();

  async function doDownload(): Promise<void> {
    if (!existing) return;
    try {
      await downloadPdf.mutateAsync({ id: existing.id, number: existing.number });
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Could not download PDF");
    }
  }

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [warningOpen, setWarningOpen] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);

  async function doSend(): Promise<void> {
    if (!existing) return;
    try {
      const result = await sendInvoice.mutateAsync(existing.id);
      toast.success(`${result.number} sent to ${result.customerSnapshot.email}`);
      setSendOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Send failed");
    }
  }

  async function doCancel(): Promise<void> {
    if (!existing) return;
    try {
      const result = await cancelInvoice.mutateAsync(existing.id);
      toast.success(`${result.number} cancelled`);
      setCancelOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Could not cancel invoice");
    }
  }

  // Story 4.5 — CANCELLED is read-only end-to-end. The flag short-circuits
  // every editable input + hides Save / Send / Cancel.
  const isCancelled = existing?.status === "CANCELLED";
  const canCancel =
    !!existing && !isCancelled && existing.status !== "PAID";

  useEffect(() => {
    if (existing) {
      setForm({
        customer: existing.customerSnapshot,
        issueDate: existing.issueDate,
        dueDate: existing.dueDate ?? "",
        notes: existing.notes ?? "",
        lines: existing.lines.map((l) => ({
          description: l.description,
          quantity: l.quantity,
          unitPriceCents: l.unitPriceCents,
          taxRatePercent: Number(l.taxRatePercent),
        })),
      });
    }
  }, [existing]);

  // Live GST preview. For an existing invoice we trust the snapshotted server
  // values (those are frozen at issue time anyway); for new + edits we derive
  // from the tenant + form GSTINs so the totals card responds to user typing.
  const { data: tenant } = useTenant();
  const tenantStateCode = useMemo(
    () => existing?.tenantStateCode ?? gstStateCodeOf(tenant?.gstin ?? null),
    [existing?.tenantStateCode, tenant?.gstin],
  );
  const customerStateCode = useMemo(
    () => gstStateCodeOf(form.customer.gstin ?? null),
    [form.customer.gstin],
  );
  const taxType: TaxType = pickTaxType(tenantStateCode, customerStateCode);
  const totals = previewTotals(form.lines, taxType);
  const tenantGstinMissing = !tenantStateCode;

  function buildPayload(): InvoiceCreateInput {
    return {
      customerSnapshot: form.customer,
      issueDate: form.issueDate,
      dueDate: form.dueDate || null,
      currency: existing?.currency ?? "INR",
      notes: form.notes || undefined,
      lines: form.lines,
    };
  }

  async function doSave(): Promise<void> {
    try {
      if (isEdit && existing) {
        const payload: InvoiceUpdateInput = buildPayload();
        const updated = await update.mutateAsync({
          id: existing.id,
          input: payload,
        });
        toast.success(`Invoice ${updated.number} saved`);
      } else {
        const created = await create.mutateAsync(buildPayload());
        toast.success(`Invoice ${created.number} created`);
        navigate(`/invoices/${created.id}`);
      }
      setWarningOpen(false);
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Save failed");
    }
  }

  function onSubmit(e: React.FormEvent): void {
    e.preventDefault();
    if (!form.customer.name.trim()) {
      toast.error("Customer name is required");
      return;
    }
    if (form.lines.length === 0) {
      toast.error("Add at least one line item");
      return;
    }
    if (isEdit && existing && existing.status === "SENT") {
      setWarningOpen(true);
      return;
    }
    void doSave();
  }

  if (isEdit && isLoading) {
    return (
      <div className="mx-auto max-w-6xl space-y-4 px-6 py-8">
        <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
        <Card className="space-y-3">
          <div className="h-9 animate-pulse rounded bg-slate-100" />
          <div className="h-9 animate-pulse rounded bg-slate-100" />
          <div className="h-32 animate-pulse rounded bg-slate-100" />
        </Card>
      </div>
    );
  }

  const pending = create.isPending || update.isPending;

  // PaymentsSection contains its own <form> (RecordPaymentDialog), which would
  // be HTML-invalid nested inside the main invoice form. Render the whole page
  // inside a wrapper div and keep the main form as a sibling of PaymentsSection.
  const showPayments =
    !!existing && existing.status !== "DRAFT" && existing.status !== "CANCELLED";

  return (
    <div className="mx-auto max-w-6xl space-y-6 px-6 py-8 pb-28">
    <form onSubmit={onSubmit} noValidate className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <button
            type="button"
            onClick={() => navigate("/invoices")}
            className="mb-2 inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-900"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All invoices
          </button>
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
            Invoice
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
            {existing?.number ?? "New invoice"}
          </h1>
          {existing && (
            <div className="mt-2">
              <InvoiceStatusPill status={existing.status} />
            </div>
          )}
        </div>
      </div>

      {isCancelled && (
        <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm">
          <Ban className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div className="text-xs text-rose-900">
            <strong>This invoice was cancelled</strong>
            {existing?.updatedAt
              ? ` on ${new Date(existing.updatedAt).toLocaleString("en-IN", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}.`
              : "."}{" "}
            All fields are read-only. You can still download the PDF for the
            audit trail.
          </div>
        </div>
      )}

      <fieldset
        disabled={isCancelled}
        className="contents disabled:opacity-90"
      >
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          <Card>
            <h2 className="text-sm font-semibold text-slate-900">Line items</h2>
            <p className="mt-1 text-xs text-slate-500">
              Server recomputes every total from these rows. The grid on the
              right is a live preview.
            </p>
            <div className="mt-4">
              <LineItemsEditor
                value={form.lines}
                onChange={(lines) => setForm((s) => ({ ...s, lines }))}
              />
            </div>
          </Card>

          <Card>
            <h2 className="text-sm font-semibold text-slate-900">Notes</h2>
            <p className="mt-1 text-xs text-slate-500">
              Optional. Shown to the customer on the rendered invoice.
            </p>
            <div className="mt-3">
              <Textarea
                rows={3}
                value={form.notes}
                onChange={(e) => setForm((s) => ({ ...s, notes: e.target.value }))}
                placeholder="Payment terms, project reference, anything they should know."
              />
            </div>
          </Card>
        </div>

        <aside className="space-y-6">
          <Card className="space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Bill to</h2>
            <div className="space-y-1.5">
              <Label htmlFor="cust-name">Customer name</Label>
              <FieldInput
                id="cust-name"
                value={form.customer.name}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    customer: { ...s.customer, name: e.target.value },
                  }))
                }
                placeholder="Acme Pvt Ltd"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-email">
                Email <span className="text-slate-400">(optional)</span>
              </Label>
              <FieldInput
                id="cust-email"
                type="email"
                value={form.customer.email ?? ""}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    customer: { ...s.customer, email: e.target.value },
                  }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-gstin">
                GSTIN <span className="text-slate-400">(optional)</span>
              </Label>
              <FieldInput
                id="cust-gstin"
                value={form.customer.gstin ?? ""}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    customer: { ...s.customer, gstin: e.target.value.toUpperCase() },
                  }))
                }
                placeholder="27ABCDE1234F1Z5"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="cust-addr">
                Address <span className="text-slate-400">(optional)</span>
              </Label>
              <Textarea
                id="cust-addr"
                rows={3}
                value={form.customer.address ?? ""}
                onChange={(e) =>
                  setForm((s) => ({
                    ...s,
                    customer: { ...s.customer, address: e.target.value },
                  }))
                }
              />
            </div>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-sm font-semibold text-slate-900">Dates</h2>
            <div className="space-y-1.5">
              <Label htmlFor="issue-date">Issue date</Label>
              <input
                id="issue-date"
                type="date"
                value={form.issueDate}
                onChange={(e) => setForm((s) => ({ ...s, issueDate: e.target.value }))}
                className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm shadow-sm transition-shadow hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="due-date">
                Due date <span className="text-slate-400">(optional)</span>
              </Label>
              <input
                id="due-date"
                type="date"
                value={form.dueDate}
                onChange={(e) => setForm((s) => ({ ...s, dueDate: e.target.value }))}
                className="h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-sm shadow-sm transition-shadow hover:border-slate-300 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
              />
            </div>
          </Card>

          <Card className="space-y-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Totals</h2>
                <p className="text-xs text-slate-500">
                  Live preview. Server is authoritative.
                </p>
              </div>
              {!tenantGstinMissing && (
                <Badge variant={taxType === "INTRA_STATE" ? "slate" : "indigo"}>
                  {taxType === "INTRA_STATE" ? "Intra-state" : "Inter-state"}
                </Badge>
              )}
            </div>

            {tenantGstinMissing ? (
              <div className="mt-3 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <div className="text-amber-900">
                  Set your <strong>workspace GSTIN</strong> before issuing — we
                  derive CGST/SGST vs IGST from your state code.{" "}
                  <Link
                    to="/settings/tenant"
                    className="font-medium underline hover:no-underline"
                  >
                    Open settings →
                  </Link>
                </div>
              </div>
            ) : (
              <p className="mt-2 text-[11px] text-slate-500">
                {taxType === "INTRA_STATE"
                  ? `Same state as your workspace (${stateNameForCode(tenantStateCode) ?? tenantStateCode}) — CGST + SGST.`
                  : `Different state from your workspace (${stateNameForCode(tenantStateCode) ?? tenantStateCode} → ${stateNameForCode(customerStateCode) ?? customerStateCode}) — IGST.`}
              </p>
            )}

            <dl className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums">
                  {formatRupees(totals.subtotalCents)}
                </dd>
              </div>
              {taxType === "INTRA_STATE" ? (
                <>
                  <div className="flex justify-between text-slate-600">
                    <dt>CGST</dt>
                    <dd className="font-mono tabular-nums">
                      {formatRupees(totals.cgstCents)}
                    </dd>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <dt>SGST</dt>
                    <dd className="font-mono tabular-nums">
                      {formatRupees(totals.sgstCents)}
                    </dd>
                  </div>
                </>
              ) : (
                <div className="flex justify-between text-slate-600">
                  <dt>IGST</dt>
                  <dd className="font-mono tabular-nums">
                    {formatRupees(totals.igstCents)}
                  </dd>
                </div>
              )}
              <div className="mt-2 flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
                <dt>Total</dt>
                <dd className="font-mono tabular-nums">
                  {formatRupees(totals.totalCents)}
                </dd>
              </div>
            </dl>
          </Card>
        </aside>
      </div>
      </fieldset>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-end gap-2 px-6 py-3">
          {existing && (
            <>
              <Button
                type="button"
                variant="outline"
                onClick={doDownload}
                disabled={downloadPdf.isPending}
              >
                <Download className="mr-1.5 h-4 w-4" />
                {downloadPdf.isPending ? "Preparing…" : "Download PDF"}
              </Button>
              {existing.status === "DRAFT" && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setSendOpen(true)}
                  disabled={pending || sendInvoice.isPending}
                >
                  <Send className="mr-1.5 h-4 w-4" />
                  {sendInvoice.isPending ? "Sending…" : "Send"}
                </Button>
              )}
              {canCancel && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setCancelOpen(true)}
                  disabled={pending || cancelInvoice.isPending}
                  className="border-rose-300 text-rose-700 hover:bg-rose-50"
                >
                  <Ban className="mr-1.5 h-4 w-4" />
                  {cancelInvoice.isPending ? "Cancelling…" : "Cancel invoice"}
                </Button>
              )}
            </>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/invoices")}
            disabled={pending}
          >
            {isCancelled ? "Back to invoices" : "Cancel"}
          </Button>
          {!isCancelled && (
            <Button type="submit" disabled={pending}>
              <Save className="mr-1.5 h-4 w-4" />
              {pending ? "Saving…" : isEdit ? "Save changes" : "Create invoice"}
            </Button>
          )}
        </div>
      </div>

      {existing && (
        <>
          <EditSentInvoiceWarningDialog
            open={warningOpen}
            onOpenChange={setWarningOpen}
            invoiceNumber={existing.number}
            pending={update.isPending}
            onConfirm={() => void doSave()}
          />
          <SendInvoiceDialog
            open={sendOpen}
            onOpenChange={setSendOpen}
            invoice={existing}
            pending={sendInvoice.isPending}
            onConfirm={() => void doSend()}
          />
          <CancelInvoiceDialog
            open={cancelOpen}
            onOpenChange={setCancelOpen}
            invoice={existing}
            pending={cancelInvoice.isPending}
            onConfirm={() => void doCancel()}
          />
        </>
      )}
    </form>
    {showPayments && existing && <PaymentsSection invoice={existing} />}
    </div>
  );
}
