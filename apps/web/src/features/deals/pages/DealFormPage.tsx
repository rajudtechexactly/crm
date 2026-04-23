import { useEffect, useMemo } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, ChevronRight, History, Receipt, Save, TrendingUp } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Card } from "@/shared/ui/Card";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Select } from "@/shared/ui/Select";
import { ApiClientError } from "@/shared/api/client";
import { useBranding } from "@/shared/branding/useBranding";
import { useContacts } from "@/features/contacts/api/useContacts";
import { useDeal } from "../api/useDeal";
import { useDealStages } from "../api/useDealStages";
import { useCreateDeal } from "../api/useCreateDeal";
import { useUpdateDeal } from "../api/useUpdateDeal";
import { useConvertDealToInvoice } from "../api/useConvertDealToInvoice";
import { dealCreateSchema, type DealCreateInput } from "../schema";
import { StagePill } from "../components/StagePill";
import { formatCents } from "../utils/formatValue";

function formatDateTime(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function DealFormPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const isEdit = !!id;
  useBranding(isEdit ? "Edit deal" : "New deal");

  const { data: stages, isLoading: stagesLoading } = useDealStages();
  const { data: contactsResp } = useContacts({
    page: 1,
    limit: 100,
    sort: "createdAt",
    order: "desc",
  });
  const { data: deal, isLoading: dealLoading } = useDeal(id);
  const createMut = useCreateDeal();
  const updateMut = useUpdateDeal();
  const convertMut = useConvertDealToInvoice();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    reset,
    watch,
  } = useForm<DealCreateInput>({
    resolver: zodResolver(dealCreateSchema),
    defaultValues: {
      title: "",
      valueCents: 0,
      currency: "INR",
      stageId: "",
      contactId: "",
    },
  });

  // Hydrate the form once the deal lands.
  useEffect(() => {
    if (!deal) return;
    reset({
      title: deal.title,
      valueCents: Number(deal.valueCents),
      currency: deal.currency,
      stageId: deal.stageId,
      contactId: deal.contactId,
      leadId: deal.leadId ?? null,
      expectedCloseDate: deal.expectedCloseDate ?? null,
    });
  }, [deal, reset]);

  const watchedStageId = watch("stageId");
  const watchedValue = watch("valueCents");
  const selectedStage = stages?.find((s) => s.id === watchedStageId);
  const previewWeighted = useMemo(() => {
    if (!selectedStage || !Number.isFinite(watchedValue)) return null;
    return Math.floor((Number(watchedValue) * selectedStage.probability) / 100);
  }, [selectedStage, watchedValue]);

  const onSubmit = handleSubmit(async (data) => {
    try {
      if (isEdit && deal) {
        // Build a partial update payload; contact/leadId stays put unless changed.
        await updateMut.mutateAsync({
          id: deal.id,
          data: {
            title: data.title,
            valueCents: data.valueCents,
            currency: data.currency,
            stageId: data.stageId,
            expectedCloseDate: data.expectedCloseDate ?? null,
          },
        });
        toast.success("Deal updated");
      } else {
        const created = await createMut.mutateAsync(data);
        toast.success("Deal created");
        navigate(`/deals/${created.id}`);
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        toast.error("Something went wrong. Please try again.");
      }
    }
  });

  if (isEdit && dealLoading) {
    return (
      <div className="mx-auto max-w-4xl space-y-5 px-6 py-8">
        <div className="h-8 w-72 animate-pulse rounded bg-slate-200" />
        <div className="h-64 animate-pulse rounded bg-slate-100" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-6 py-8">
      <Link
        to="/deals"
        className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Deals
        {isEdit && deal && (
          <>
            <ChevronRight className="h-3 w-3" />
            <span className="text-slate-900">{deal.title}</span>
          </>
        )}
      </Link>

      <div>
        <p className="text-xs font-semibold uppercase tracking-wide text-brand-600">
          {isEdit ? "Edit deal" : "New deal"}
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">
          {isEdit && deal ? deal.title : "Create a deal"}
        </h1>
      </div>

      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        <Card className="space-y-4 p-5">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2 space-y-1.5">
              <Label htmlFor="title">Title</Label>
              <FieldInput
                id="title"
                placeholder="Annual contract — Acme"
                invalid={!!errors.title}
                {...register("title")}
              />
              {errors.title && (
                <p className="text-xs text-red-600">{errors.title.message}</p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="valueCents">Value (in cents/paise)</Label>
              <FieldInput
                id="valueCents"
                type="number"
                inputMode="numeric"
                placeholder="100000"
                invalid={!!errors.valueCents}
                {...register("valueCents", { valueAsNumber: true })}
              />
              {errors.valueCents && (
                <p className="text-xs text-red-600">{errors.valueCents.message}</p>
              )}
              <p className="text-[11px] text-slate-500">
                Enter paise (e.g. 100000 = ₹1,000.00)
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="expectedCloseDate">Expected close</Label>
              <FieldInput
                id="expectedCloseDate"
                type="date"
                {...register("expectedCloseDate")}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="stageId">Stage</Label>
              <Select
                id="stageId"
                disabled={stagesLoading}
                {...register("stageId")}
              >
                <option value="">Select a stage</option>
                {stages?.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} — {s.probability}%
                  </option>
                ))}
              </Select>
              {errors.stageId && (
                <p className="text-xs text-red-600">{errors.stageId.message}</p>
              )}
              {selectedStage && (selectedStage.isWon || selectedStage.isLost) && (
                <p className="text-xs text-amber-700">
                  Saving will close this deal as <strong>{selectedStage.isWon ? "WON" : "LOST"}</strong>.
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contactId">Contact</Label>
              <Select
                id="contactId"
                disabled={isEdit}
                {...register("contactId")}
              >
                <option value="">Select a contact</option>
                {contactsResp?.rows.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
              {errors.contactId && (
                <p className="text-xs text-red-600">{errors.contactId.message}</p>
              )}
              {isEdit && (
                <p className="text-[11px] text-slate-500">
                  Contact is frozen on the deal for audit purposes.
                </p>
              )}
            </div>
          </div>

          {previewWeighted !== null && (
            <div className="flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm">
              <TrendingUp className="h-4 w-4 text-emerald-700" />
              <div>
                <span className="font-medium text-emerald-900">
                  Weighted forecast preview:
                </span>{" "}
                <span className="font-mono tabular-nums text-emerald-900">
                  {formatCents(String(previewWeighted))}
                </span>
                {selectedStage && (
                  <span className="ml-2 text-xs text-emerald-700">
                    ({selectedStage.probability}% × value)
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {isEdit && deal?.status === "WON" && (
              <Button
                type="button"
                variant="outline"
                disabled={convertMut.isPending}
                onClick={async () => {
                  try {
                    const r = await convertMut.mutateAsync(deal.id);
                    toast.success("Invoice draft created");
                    navigate(`/invoices/${r.invoiceId}`);
                  } catch (err) {
                    if (err instanceof ApiClientError) {
                      if (err.code === "TENANT_STATE_REQUIRED") {
                        toast.error(
                          "Set a GSTIN in Workspace Settings before converting.",
                        );
                        return;
                      }
                      toast.error(err.message);
                    } else {
                      toast.error("Couldn't create the invoice. Please try again.");
                    }
                  }
                }}
                className="border-emerald-200 text-emerald-700 hover:bg-emerald-50"
              >
                <Receipt className="mr-1.5 h-4 w-4" />
                {convertMut.isPending ? "Creating invoice…" : "Create invoice"}
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate("/deals")}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={isSubmitting || (isEdit && !isDirty)}
            >
              <Save className="mr-1.5 h-4 w-4" />
              {isSubmitting ? "Saving…" : isEdit ? "Save changes" : "Create deal"}
            </Button>
          </div>
        </Card>

        {isEdit && deal && (
          <Card className="p-5">
            <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-slate-900">
              <History className="h-4 w-4 text-slate-500" />
              Stage history ({deal.history.length})
            </div>
            <ol className="space-y-3">
              {deal.history.map((h) => (
                <li
                  key={h.id}
                  className="flex items-start gap-3 rounded-lg border border-slate-200 p-3 text-sm"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2 text-slate-700">
                      {h.fromStageName ? (
                        <>
                          <span className="text-slate-500">{h.fromStageName}</span>
                          <ChevronRight className="h-3 w-3 text-slate-400" />
                        </>
                      ) : (
                        <span className="text-[10px] font-medium uppercase tracking-wide text-slate-400">
                          Created at
                        </span>
                      )}
                      <StagePill
                        stage={{
                          name: h.toStageName,
                          position: 0,
                          probability: 0,
                          isWon: false,
                          isLost: false,
                        }}
                        showProbability={false}
                      />
                    </div>
                    {h.note && (
                      <div className="mt-1 text-xs italic text-slate-600">"{h.note}"</div>
                    )}
                    <div className="mt-1 text-[11px] text-slate-500">
                      {h.movedByName ?? "Someone"} · {formatDateTime(h.createdAt)}
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </Card>
        )}
      </form>
    </div>
  );
}
