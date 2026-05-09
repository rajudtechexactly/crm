import { useEffect, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle } from "lucide-react";
import type { MemberDTO } from "@crm/shared-types";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import { Label } from "@/shared/ui/Label";
import { ApiClientError } from "@/shared/api/client";
import { useSoftDeleteMember } from "../api/useSoftDeleteMember";

interface Props {
  open: boolean;
  member: MemberDTO | null;
  onOpenChange: (open: boolean) => void;
}

export function RemoveMemberDialog({ open, member, onOpenChange }: Props) {
  const remove = useSoftDeleteMember();
  const [confirmText, setConfirmText] = useState("");

  // Reset the confirm input every time we open / switch target.
  useEffect(() => {
    if (open) setConfirmText("");
  }, [open, member?.id]);

  if (!member) return null;
  const matches = confirmText.trim().toLowerCase() === member.email.toLowerCase();

  async function onConfirm() {
    if (!member || !matches) return;
    try {
      await remove.mutateAsync({ id: member.id });
      toast.success(`${member.email} removed from workspace.`);
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        toast.error("Couldn't remove member.");
      }
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Remove from workspace"
      description="This is reversible — you can restore them from the Removed tab."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-md border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div className="space-y-1">
            <p className="font-medium">
              {member.name ?? member.email} will be signed out and lose access.
            </p>
            <p className="text-xs">
              Their existing deals, invoices, and audit history stay attributed
              to them.
            </p>
          </div>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="remove-confirm">
            Type <span className="font-mono">{member.email}</span> to confirm
          </Label>
          <FieldInput
            id="remove-confirm"
            autoComplete="off"
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={member.email}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={remove.isPending}
          >
            Cancel
          </Button>
          <Button
            type="button"
            onClick={onConfirm}
            disabled={!matches || remove.isPending}
            className="bg-rose-600 text-white hover:bg-rose-700"
          >
            {remove.isPending ? "Removing…" : "Remove"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
