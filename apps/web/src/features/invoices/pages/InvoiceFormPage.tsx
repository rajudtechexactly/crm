import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Save } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Textarea } from "@/shared/ui/Textarea";
import { ApiClientError } from "@/shared/api/client";
import { useBranding } from "@/shared/branding/useBranding";
import type {
  CustomerSnapshot,
  InvoiceCreateInput,
  InvoiceLineInput,
  InvoiceUpdateInput,
} from "@crm/shared-types";
import { useInvoice } from "../api/useInvoice";
import { useCreateInvoice } from "../api/useCreateInvoice";
import { useUpdateInvoice } from "../api/useUpdateInvoice";
import { LineItemsEditor } from "../components/LineItemsEditor";
import { EditSentInvoiceWarningDialog } from "../components/EditSentInvoiceWarningDialog";
import { InvoiceStatusPill } from "../components/InvoiceStatusPill";
import { formatRupees, previewTotals } from "../utils/totals";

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

  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [warningOpen, setWarningOpen] = useState(false);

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

  const totals = previewTotals(form.lines);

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

  return (
    <form onSubmit={onSubmit} noValidate className="mx-auto max-w-6xl space-y-6 px-6 py-8 pb-28">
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
            <h2 className="text-sm font-semibold text-slate-900">Totals</h2>
            <p className="text-xs text-slate-500">
              Live preview. Server is authoritative.
            </p>
            <dl className="mt-3 space-y-1.5 text-sm">
              <div className="flex justify-between text-slate-600">
                <dt>Subtotal</dt>
                <dd className="font-mono tabular-nums">
                  {formatRupees(totals.subtotalCents)}
                </dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>Tax</dt>
                <dd className="font-mono tabular-nums">
                  {formatRupees(totals.taxCents)}
                </dd>
              </div>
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

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200 bg-white/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-end gap-2 px-6 py-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate("/invoices")}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={pending}>
            <Save className="mr-1.5 h-4 w-4" />
            {pending ? "Saving…" : isEdit ? "Save changes" : "Create invoice"}
          </Button>
        </div>
      </div>

      {existing && (
        <EditSentInvoiceWarningDialog
          open={warningOpen}
          onOpenChange={setWarningOpen}
          invoiceNumber={existing.number}
          pending={update.isPending}
          onConfirm={() => void doSave()}
        />
      )}
    </form>
  );
}
