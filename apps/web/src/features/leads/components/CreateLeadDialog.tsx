import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Building2, Mail, Phone, Sparkles, User } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Select } from "@/shared/ui/Select";
import { Textarea } from "@/shared/ui/Textarea";
import { ApiClientError } from "@/shared/api/client";
import { useRole } from "@/shared/auth/useRole";
import { LEAD_STATUSES, type LeadCreateInput } from "@crm/shared-types";
import { leadCreateSchema } from "../schema";
import { useCreateLead } from "../api/useCreateLead";
import { AssigneePicker } from "./AssigneePicker";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CreateLeadDialog({ open, onOpenChange }: Props) {
  const create = useCreateLead();
  const canAssign = useRole("ADMIN");

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setValue,
    watch,
    setError,
    reset,
  } = useForm<LeadCreateInput>({
    resolver: zodResolver(leadCreateSchema),
    defaultValues: {
      name: "",
      email: "",
      phone: "",
      company: "",
      source: "",
      status: "NEW",
      assigneeId: null,
      notes: "",
    },
  });

  const assigneeId = watch("assigneeId") ?? null;

  const close = () => {
    reset();
    onOpenChange(false);
  };

  const onSubmit = handleSubmit(async (values) => {
    try {
      const created = await create.mutateAsync(values);
      toast.success(`Lead "${created.name}" created`);
      close();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof LeadCreateInput, { message: d.message });
          }
          return;
        }
        if (err.code === "ASSIGNEE_NOT_IN_TENANT") {
          setError("assigneeId", { message: err.message });
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Could not create lead");
      }
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title="New lead"
      description="Capture a prospect — you can fill in more details later."
      className="max-w-lg"
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="lead-name">Name</Label>
          <FieldInput
            id="lead-name"
            placeholder="Rahul Kumar"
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
            <Label htmlFor="lead-email">
              Email <span className="text-slate-400">(optional)</span>
            </Label>
            <FieldInput
              id="lead-email"
              type="email"
              placeholder="rahul@example.com"
              leadingIcon={<Mail className="h-4 w-4" />}
              invalid={!!errors.email}
              {...register("email")}
            />
            {errors.email && (
              <p className="text-xs text-red-600">{errors.email.message}</p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-phone">
              Phone <span className="text-slate-400">(optional)</span>
            </Label>
            <FieldInput
              id="lead-phone"
              placeholder="+91 90000 11111"
              leadingIcon={<Phone className="h-4 w-4" />}
              invalid={!!errors.phone}
              {...register("phone")}
            />
            {errors.phone && (
              <p className="text-xs text-red-600">{errors.phone.message}</p>
            )}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="lead-company">
              Company <span className="text-slate-400">(optional)</span>
            </Label>
            <FieldInput
              id="lead-company"
              placeholder="Acme Pvt Ltd"
              leadingIcon={<Building2 className="h-4 w-4" />}
              invalid={!!errors.company}
              {...register("company")}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-source">
              Source <span className="text-slate-400">(optional)</span>
            </Label>
            <FieldInput
              id="lead-source"
              placeholder="Website, Referral, …"
              leadingIcon={<Sparkles className="h-4 w-4" />}
              invalid={!!errors.source}
              {...register("source")}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="lead-status">Status</Label>
            <Select id="lead-status" {...register("status")}>
              {LEAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s.charAt(0) + s.slice(1).toLowerCase()}
                </option>
              ))}
            </Select>
          </div>
          {canAssign && (
            <div className="space-y-1.5">
              <Label htmlFor="lead-assignee">Assignee</Label>
              <AssigneePicker
                id="lead-assignee"
                value={assigneeId}
                onChange={(v) =>
                  setValue("assigneeId", v, { shouldDirty: true })
                }
              />
              {errors.assigneeId && (
                <p className="text-xs text-red-600">{errors.assigneeId.message}</p>
              )}
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="lead-notes">
            Notes <span className="text-slate-400">(optional)</span>
          </Label>
          <Textarea
            id="lead-notes"
            placeholder="What did you learn about this lead?"
            invalid={!!errors.notes}
            {...register("notes")}
          />
          {errors.notes && (
            <p className="text-xs text-red-600">{errors.notes.message}</p>
          )}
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
            {isSubmitting || create.isPending ? "Saving…" : "Create lead"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
