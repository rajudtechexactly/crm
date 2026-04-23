import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Building2, Mail, Phone, User } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Textarea } from "@/shared/ui/Textarea";
import { ApiClientError } from "@/shared/api/client";
import type { ContactCreateInput, DuplicateContactMeta } from "@crm/shared-types";
import { contactCreateSchema } from "../schema";
import { useCreateContact } from "../api/useCreateContact";
import { DuplicateContactWarningDialog } from "./DuplicateContactWarningDialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onViewExisting?: (id: string) => void;
};

export function CreateContactDialog({
  open,
  onOpenChange,
  onViewExisting,
}: Props) {
  const create = useCreateContact();
  const [dup, setDup] = useState<
    (DuplicateContactMeta & { email: string }) | null
  >(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
    getValues,
    reset,
  } = useForm<ContactCreateInput>({
    resolver: zodResolver(contactCreateSchema),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      company: "",
      notes: "",
    },
  });

  const close = () => {
    reset();
    setDup(null);
    onOpenChange(false);
  };

  async function submit(values: ContactCreateInput, force = false) {
    try {
      const c = await create.mutateAsync({ input: values, force });
      toast.success(`Contact "${c.name}" created`);
      close();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "DUPLICATE_CONTACT_EMAIL" && err.meta) {
          const meta = err.meta as DuplicateContactMeta;
          setDup({
            existingContactId: meta.existingContactId,
            existingName: meta.existingName,
            email: values.email!,
          });
          return;
        }
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof ContactCreateInput, { message: d.message });
          }
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Could not create contact");
      }
    }
  }

  const onSubmit = handleSubmit((values) => submit(values, false));

  return (
    <>
      <Dialog
        open={open && !dup}
        onOpenChange={(next) => (next ? onOpenChange(true) : close())}
        title="New contact"
        description="Capture a person — link them to a lead later if needed."
        className="max-w-lg"
      >
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <div className="space-y-1.5">
            <Label htmlFor="contact-name">Name</Label>
            <FieldInput
              id="contact-name"
              placeholder="Priya Sharma"
              leadingIcon={<User className="h-4 w-4" />}
              invalid={!!errors.name}
              {...register("name")}
            />
            {errors.name && (
              <p className="text-xs text-red-600">{errors.name.message}</p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="contact-email">
                Email <span className="text-slate-400">(optional)</span>
              </Label>
              <FieldInput
                id="contact-email"
                type="email"
                placeholder="priya@example.com"
                leadingIcon={<Mail className="h-4 w-4" />}
                invalid={!!errors.email}
                {...register("email")}
              />
              {errors.email && (
                <p className="text-xs text-red-600">{errors.email.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="contact-phone">
                Phone <span className="text-slate-400">(optional)</span>
              </Label>
              <FieldInput
                id="contact-phone"
                placeholder="+91 90000 11111"
                leadingIcon={<Phone className="h-4 w-4" />}
                invalid={!!errors.phone}
                {...register("phone")}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="contact-company">
              Company <span className="text-slate-400">(optional)</span>
            </Label>
            <FieldInput
              id="contact-company"
              placeholder="Acme Pvt Ltd"
              leadingIcon={<Building2 className="h-4 w-4" />}
              invalid={!!errors.company}
              {...register("company")}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="contact-notes">
              Notes <span className="text-slate-400">(optional)</span>
            </Label>
            <Textarea
              id="contact-notes"
              placeholder="Anything useful to remember…"
              invalid={!!errors.notes}
              {...register("notes")}
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={close}
              disabled={isSubmitting || create.isPending}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isSubmitting || create.isPending}>
              {isSubmitting || create.isPending ? "Saving…" : "Create contact"}
            </Button>
          </div>
        </form>
      </Dialog>

      {dup && (
        <DuplicateContactWarningDialog
          open={true}
          onOpenChange={(next) => {
            if (!next) setDup(null);
          }}
          email={dup.email}
          existingName={dup.existingName}
          existingId={dup.existingContactId}
          pending={create.isPending}
          onView={
            onViewExisting
              ? (id) => {
                  setDup(null);
                  close();
                  onViewExisting(id);
                }
              : undefined
          }
          onConfirm={() => {
            setDup(null);
            void submit(getValues(), true);
          }}
        />
      )}
    </>
  );
}
