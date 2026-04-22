import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { Mail, User } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Select } from "@/shared/ui/Select";
import { ApiClientError } from "@/shared/api/client";
import { useCurrentRole } from "@/shared/auth/useRole";
import { inviteSchema, type InviteInput } from "../schema";
import { useInvite } from "../api/useInvite";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function InviteMemberDialog({ open, onOpenChange }: Props) {
  const invite = useInvite();
  const currentRole = useCurrentRole();
  const canInviteOwner = currentRole === "OWNER";

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    setError,
    reset,
  } = useForm<InviteInput>({
    resolver: zodResolver(inviteSchema),
    defaultValues: { name: "", email: "", role: "MEMBER" },
  });

  const onSubmit = handleSubmit(async (data) => {
    try {
      await invite.mutateAsync(data);
      toast.success(`Invitation sent to ${data.email}.`);
      reset({ name: "", email: "", role: "MEMBER" });
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "ALREADY_MEMBER") {
          setError("email", { message: "This email is already in your workspace" });
          return;
        }
        if (err.code === "CANNOT_INVITE_OWNER") {
          setError("role", { message: "Only an OWNER can invite another OWNER" });
          return;
        }
        if (err.code === "VALIDATION_ERROR" && err.details) {
          for (const d of err.details) {
            setError(d.field as keyof InviteInput, { message: d.message });
          }
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Something went wrong. Please try again.");
      }
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset({ name: "", email: "", role: "MEMBER" });
        onOpenChange(next);
      }}
      title="Invite a teammate"
      description="They'll get an email with a link to set a password and join your workspace."
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="invite-name">Their name</Label>
          <FieldInput
            id="invite-name"
            autoComplete="name"
            placeholder="Priya Sharma"
            leadingIcon={<User className="h-4 w-4" />}
            invalid={!!errors.name}
            {...register("name")}
          />
          {errors.name && (
            <p className="text-xs text-red-600">{errors.name.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="invite-email">Work email</Label>
          <FieldInput
            id="invite-email"
            type="email"
            autoComplete="email"
            placeholder="teammate@company.com"
            leadingIcon={<Mail className="h-4 w-4" />}
            invalid={!!errors.email}
            {...register("email")}
          />
          {errors.email && (
            <p className="text-xs text-red-600">{errors.email.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="invite-role">Role</Label>
          <Select
            id="invite-role"
            invalid={!!errors.role}
            {...register("role")}
          >
            <option value="MEMBER">Member — can see & work on records</option>
            <option value="ADMIN">Admin — can invite + edit settings</option>
            <option value="OWNER" disabled={!canInviteOwner}>
              Owner {canInviteOwner ? "— full access" : "(only OWNER can invite OWNER)"}
            </option>
          </Select>
          {errors.role && (
            <p className="text-xs text-red-600">{errors.role.message}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting || invite.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || invite.isPending}>
            {isSubmitting || invite.isPending ? "Sending…" : "Send invite"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
