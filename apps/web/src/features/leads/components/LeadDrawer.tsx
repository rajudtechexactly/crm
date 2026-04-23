import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import {
  ArrowRightCircle,
  Building2,
  Link2,
  Mail,
  Phone,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Select } from "@/shared/ui/Select";
import { Textarea } from "@/shared/ui/Textarea";
import { ApiClientError } from "@/shared/api/client";
import { useRole } from "@/shared/auth/useRole";
import { LEAD_STATUSES, type LeadUpdateInput } from "@crm/shared-types";
import { leadUpdateSchema } from "../schema";
import { useLead } from "../api/useLead";
import { useUpdateLead } from "../api/useUpdateLead";
import { useDeleteLead } from "../api/useDeleteLead";
import { useAssignLead } from "../api/useAssignLead";
import { useConvertLead } from "../api/useConvertLead";
import { ActivityTimeline } from "./ActivityTimeline";
import { AssigneePicker } from "./AssigneePicker";
import { StatusPill } from "./StatusPill";

type Props = {
  leadId: string | null;
  onClose: () => void;
};

export function LeadDrawer({ leadId, onClose }: Props) {
  const navigate = useNavigate();
  const { data, isLoading } = useLead(leadId);
  const update = useUpdateLead();
  const assign = useAssignLead();
  const del = useDeleteLead();
  const convert = useConvertLead();
  const canAssign = useRole("ADMIN");
  const canDelete = useRole("ADMIN");
  const [confirmText, setConfirmText] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    reset,
    setError,
  } = useForm<LeadUpdateInput>({
    resolver: zodResolver(leadUpdateSchema),
    defaultValues: {},
  });

  useEffect(() => {
    if (data) {
      reset({
        name: data.name,
        email: data.email ?? "",
        phone: data.phone ?? "",
        company: data.company ?? "",
        source: data.source ?? "",
        status: data.status,
        notes: data.notes ?? "",
      });
      setConfirmText("");
    }
  }, [data, reset]);

  useEffect(() => {
    if (!leadId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [leadId, onClose]);

  if (!leadId) return null;

  const onSubmit = handleSubmit(async (values) => {
    if (!data) return;
    try {
      await update.mutateAsync({ id: data.id, input: values });
      toast.success("Lead updated");
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof LeadUpdateInput, { message: d.message });
          }
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Update failed");
      }
    }
  });

  async function onAssign(next: string | null) {
    if (!data) return;
    try {
      await assign.mutateAsync({ id: data.id, input: { assigneeId: next } });
      toast.success(next ? "Assignee updated" : "Lead unassigned");
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Could not assign lead");
    }
  }

  async function onConvert() {
    if (!data) return;
    try {
      const result = await convert.mutateAsync(data.id);
      toast.success(`Converted to contact "${result.contact.name}"`);
      onClose();
      navigate(`/contacts`);
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Conversion failed");
    }
  }

  async function onDelete() {
    if (!data) return;
    try {
      await del.mutateAsync(data.id);
      toast.success("Lead deleted");
      onClose();
    } catch (err) {
      if (err instanceof ApiClientError) toast.error(err.message);
      else toast.error("Delete failed");
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-40 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Lead details"
    >
      <div
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-600">
              Lead
            </p>
            <h2 className="mt-0.5 truncate text-lg font-semibold tracking-tight text-slate-900">
              {data?.name ?? "Loading…"}
            </h2>
            {data && (
              <div className="mt-1.5 flex items-center gap-2">
                <StatusPill status={data.status} />
                {data.assignee ? (
                  <span className="text-xs text-slate-500">
                    Assigned to {data.assignee.name ?? data.assignee.email}
                  </span>
                ) : (
                  <span className="text-xs text-slate-400">Unassigned</span>
                )}
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          {isLoading || !data ? (
            <div className="space-y-3 p-5">
              <div className="h-8 animate-pulse rounded bg-slate-100" />
              <div className="h-8 animate-pulse rounded bg-slate-100" />
              <div className="h-8 animate-pulse rounded bg-slate-100" />
            </div>
          ) : (
            <div className="space-y-5 p-5">
              {/* Pre-form blocks. These can NOT live inside the lead's <form>
                  below — ActivityTimeline renders its own composer <form>, and
                  HTML doesn't allow nested forms (the inner one is silently
                  unwrapped, and clicking its submit ends up submitting the
                  outer form via GET → page reload). */}
              {canAssign && (
                <div className="space-y-1.5">
                  <Label htmlFor="d-assignee">Assignee</Label>
                  <AssigneePicker
                    id="d-assignee"
                    value={data.assigneeId}
                    onChange={onAssign}
                    disabled={assign.isPending}
                  />
                </div>
              )}

              {data.convertedContactId ? (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 p-3 text-xs text-emerald-800">
                  <Link2 className="h-4 w-4 shrink-0" />
                  <span>
                    Already converted to a contact.{" "}
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        navigate(`/contacts`);
                      }}
                      className="font-medium underline hover:no-underline"
                    >
                      Open contacts →
                    </button>
                  </span>
                </div>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  onClick={onConvert}
                  disabled={convert.isPending}
                  className="w-full justify-center"
                >
                  <ArrowRightCircle className="mr-1.5 h-4 w-4" />
                  {convert.isPending ? "Converting…" : "Convert to contact"}
                </Button>
              )}

              <ActivityTimeline leadId={data.id} />

            <form onSubmit={onSubmit} className="space-y-5" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="d-name">Name</Label>
                <FieldInput
                  id="d-name"
                  invalid={!!errors.name}
                  {...register("name")}
                />
                {errors.name && (
                  <p className="text-xs text-red-600">{errors.name.message}</p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="d-email">Email</Label>
                  <FieldInput
                    id="d-email"
                    type="email"
                    leadingIcon={<Mail className="h-4 w-4" />}
                    invalid={!!errors.email}
                    {...register("email")}
                  />
                  {errors.email && (
                    <p className="text-xs text-red-600">{errors.email.message}</p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="d-phone">Phone</Label>
                  <FieldInput
                    id="d-phone"
                    leadingIcon={<Phone className="h-4 w-4" />}
                    invalid={!!errors.phone}
                    {...register("phone")}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="d-company">Company</Label>
                  <FieldInput
                    id="d-company"
                    leadingIcon={<Building2 className="h-4 w-4" />}
                    {...register("company")}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="d-source">Source</Label>
                  <FieldInput
                    id="d-source"
                    leadingIcon={<Sparkles className="h-4 w-4" />}
                    {...register("source")}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="d-status">Status</Label>
                <Select id="d-status" {...register("status")}>
                  {LEAD_STATUSES.map((s) => (
                    <option key={s} value={s}>
                      {s.charAt(0) + s.slice(1).toLowerCase()}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="d-notes">Notes</Label>
                <Textarea id="d-notes" rows={4} {...register("notes")} />
              </div>

              <div className="flex items-center justify-end gap-2 border-t border-slate-200 pt-4">
                <Button
                  type="submit"
                  disabled={!isDirty || isSubmitting || update.isPending}
                >
                  {isSubmitting || update.isPending ? "Saving…" : "Save changes"}
                </Button>
              </div>

              {canDelete && (
                <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50/50 p-4">
                  <p className="text-xs font-semibold text-rose-700">
                    Danger zone
                  </p>
                  <p className="text-xs text-rose-600">
                    Type <span className="font-mono font-semibold">delete</span>{" "}
                    to permanently remove this lead.
                  </p>
                  <div className="flex items-center gap-2">
                    <FieldInput
                      placeholder="delete"
                      value={confirmText}
                      onChange={(e) => setConfirmText(e.target.value)}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={onDelete}
                      disabled={confirmText !== "delete" || del.isPending}
                      className="border-rose-300 text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="mr-1.5 h-4 w-4" />
                      {del.isPending ? "Deleting…" : "Delete"}
                    </Button>
                  </div>
                </div>
              )}
            </form>
            </div>
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
