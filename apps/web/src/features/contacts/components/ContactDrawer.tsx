import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Building2, Link2, Mail, Phone, Trash2, X } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Textarea } from "@/shared/ui/Textarea";
import { ApiClientError } from "@/shared/api/client";
import { useRole } from "@/shared/auth/useRole";
import type { ContactUpdateInput } from "@crm/shared-types";
import { contactUpdateSchema } from "../schema";
import { useContact } from "../api/useContact";
import { useUpdateContact } from "../api/useUpdateContact";
import { useDeleteContact } from "../api/useDeleteContact";

type Props = {
  contactId: string | null;
  onClose: () => void;
};

export function ContactDrawer({ contactId, onClose }: Props) {
  const { data, isLoading } = useContact(contactId);
  const update = useUpdateContact();
  const del = useDeleteContact();
  const canDelete = useRole("ADMIN");
  const [confirmText, setConfirmText] = useState("");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
    reset,
    setError,
  } = useForm<ContactUpdateInput>({
    resolver: zodResolver(contactUpdateSchema),
    defaultValues: {},
  });

  useEffect(() => {
    if (data) {
      reset({
        name: data.name,
        email: data.email ?? "",
        phone: data.phone ?? "",
        company: data.company ?? "",
        notes: data.notes ?? "",
      });
      setConfirmText("");
    }
  }, [data, reset]);

  useEffect(() => {
    if (!contactId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [contactId, onClose]);

  if (!contactId) return null;

  const onSubmit = handleSubmit(async (values) => {
    if (!data) return;
    try {
      await update.mutateAsync({ id: data.id, input: values });
      toast.success("Contact updated");
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof ContactUpdateInput, { message: d.message });
          }
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Update failed");
      }
    }
  });

  async function onDelete() {
    if (!data) return;
    try {
      await del.mutateAsync(data.id);
      toast.success("Contact deleted");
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
      aria-label="Contact details"
    >
      <div
        className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-slate-200 bg-white shadow-2xl">
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 p-5">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-brand-600">
              Contact
            </p>
            <h2 className="mt-0.5 truncate text-lg font-semibold tracking-tight text-slate-900">
              {data?.name ?? "Loading…"}
            </h2>
            {data?.leadId && (
              <p className="mt-1 inline-flex items-center gap-1 text-xs text-slate-500">
                <Link2 className="h-3 w-3" />
                Converted from a lead
              </p>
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
            <form onSubmit={onSubmit} className="space-y-5 p-5" noValidate>
              <div className="space-y-1.5">
                <Label htmlFor="cd-name">Name</Label>
                <FieldInput
                  id="cd-name"
                  invalid={!!errors.name}
                  {...register("name")}
                />
                {errors.name && (
                  <p className="text-xs text-red-600">{errors.name.message}</p>
                )}
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="cd-email">Email</Label>
                  <FieldInput
                    id="cd-email"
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
                  <Label htmlFor="cd-phone">Phone</Label>
                  <FieldInput
                    id="cd-phone"
                    leadingIcon={<Phone className="h-4 w-4" />}
                    invalid={!!errors.phone}
                    {...register("phone")}
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cd-company">Company</Label>
                <FieldInput
                  id="cd-company"
                  leadingIcon={<Building2 className="h-4 w-4" />}
                  {...register("company")}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="cd-notes">Notes</Label>
                <Textarea id="cd-notes" rows={4} {...register("notes")} />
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
                  <p className="text-xs font-semibold text-rose-700">Danger zone</p>
                  <p className="text-xs text-rose-600">
                    Type <span className="font-mono font-semibold">delete</span> to
                    permanently remove this contact.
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
          )}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
