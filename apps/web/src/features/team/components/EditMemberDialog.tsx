import { useEffect } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "sonner";
import { User } from "lucide-react";
import type { MemberDTO } from "@crm/shared-types";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { Select } from "@/shared/ui/Select";
import { ApiClientError } from "@/shared/api/client";
import { useAuthStore } from "@/shared/auth/store";
import { useCurrentRole } from "@/shared/auth/useRole";
import {
  updateMemberSchema,
  type UpdateMemberFormInput,
} from "../schema";
import { useUpdateMember } from "../api/useUpdateMember";

interface Props {
  open: boolean;
  member: MemberDTO | null;
  onOpenChange: (open: boolean) => void;
}

export function EditMemberDialog({ open, member, onOpenChange }: Props) {
  const update = useUpdateMember();
  const myRole = useCurrentRole();
  const myId = useAuthStore((s) => s.user?.id);
  const isSelf = member !== null && member.id === myId;
  const canEditOwnerRoles = myRole === "OWNER";

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset,
    setError,
  } = useForm<UpdateMemberFormInput>({
    resolver: zodResolver(updateMemberSchema),
    defaultValues: { name: "", role: "MEMBER" },
  });

  // Re-seed the form whenever the target member changes.
  useEffect(() => {
    if (member) {
      reset({ name: member.name ?? "", role: member.role });
    }
  }, [member, reset]);

  const onSubmit = handleSubmit(async (data) => {
    if (!member) return;
    const input: { name?: string; role?: typeof data.role } = {};
    if (data.name !== (member.name ?? "")) input.name = data.name;
    if (data.role !== member.role) input.role = data.role;
    if (input.name === undefined && input.role === undefined) {
      toast.message("Nothing changed.");
      onOpenChange(false);
      return;
    }
    try {
      await update.mutateAsync({ id: member.id, input });
      toast.success("Member updated.");
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "CANNOT_INVITE_OWNER") {
          setError("role", {
            message: "Only an OWNER can promote to or demote from OWNER",
          });
          return;
        }
        if (err.code === "LAST_OWNER_PROTECTED") {
          setError("role", {
            message:
              "Can't demote the last OWNER. Promote someone else to OWNER first.",
          });
          return;
        }
        if (err.code === "CANNOT_EDIT_SELF_ROLE") {
          setError("role", {
            message: "You can't change your own role.",
          });
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Something went wrong. Please try again.");
      }
    }
  });

  if (!member) return null;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={`Edit ${member.email}`}
      description="Change this teammate's name or role."
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        <div className="space-y-1.5">
          <Label htmlFor="edit-name">Name</Label>
          <FieldInput
            id="edit-name"
            autoComplete="name"
            leadingIcon={<User className="h-4 w-4" />}
            invalid={!!errors.name}
            {...register("name")}
          />
          {errors.name && (
            <p className="text-xs text-red-600">{errors.name.message}</p>
          )}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="edit-role">Role</Label>
          <Select
            id="edit-role"
            disabled={isSelf}
            invalid={!!errors.role}
            {...register("role")}
          >
            <option value="MEMBER">Member — can see & work on records</option>
            <option value="ADMIN">Admin — can invite + edit settings</option>
            <option
              value="OWNER"
              disabled={
                !canEditOwnerRoles && member.role !== "OWNER"
              }
            >
              Owner {canEditOwnerRoles ? "— full access" : "(only OWNER can promote)"}
            </option>
          </Select>
          {isSelf && (
            <p className="text-xs text-slate-500">
              You can't change your own role. Ask another OWNER to do it.
            </p>
          )}
          {!isSelf && !canEditOwnerRoles && member.role === "OWNER" && (
            <p className="text-xs text-slate-500">
              Only an OWNER can demote another OWNER.
            </p>
          )}
          {errors.role && (
            <p className="text-xs text-red-600">{errors.role.message}</p>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={isSubmitting || update.isPending}
          >
            Cancel
          </Button>
          <Button type="submit" disabled={isSubmitting || update.isPending}>
            {isSubmitting || update.isPending ? "Saving…" : "Save"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
