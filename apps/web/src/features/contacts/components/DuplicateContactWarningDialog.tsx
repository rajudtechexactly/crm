import { AlertTriangle } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  email: string;
  existingName: string;
  existingId: string;
  /** Submit anyway — caller calls the API with `?force=true`. */
  onConfirm: () => void;
  /** When the user wants to inspect the existing contact first. */
  onView?: (id: string) => void;
  pending?: boolean;
};

export function DuplicateContactWarningDialog({
  open,
  onOpenChange,
  email,
  existingName,
  existingId,
  onConfirm,
  onView,
  pending,
}: Props) {
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Possible duplicate contact"
      description="A contact with this email already exists in your workspace."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <div className="min-w-0">
            <div className="font-medium text-amber-900">{existingName}</div>
            <div className="truncate text-xs text-amber-700">{email}</div>
          </div>
        </div>

        <p className="text-xs text-slate-500">
          You can keep this as a separate record (e.g., the same person at a
          different role) or open the existing one to update it.
        </p>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          {onView && (
            <Button
              type="button"
              variant="outline"
              onClick={() => onView(existingId)}
              disabled={pending}
            >
              View existing
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Cancel
          </Button>
          <Button type="button" onClick={onConfirm} disabled={pending}>
            {pending ? "Creating…" : "Create anyway"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
