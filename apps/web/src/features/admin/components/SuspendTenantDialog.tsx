import { useState } from "react";
import { AlertTriangle, ShieldAlert } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import type { TenantDetail } from "@crm/shared-types";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tenant: TenantDetail;
  pending?: boolean;
  onConfirm: () => void;
};

const PHRASE = "suspend";

export function SuspendTenantDialog({
  open,
  onOpenChange,
  tenant,
  pending,
  onConfirm,
}: Props) {
  const [typed, setTyped] = useState("");

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setTyped("");
        onOpenChange(next);
      }}
      title={`Suspend ${tenant.name}?`}
      description="Suspended tenants are blocked from signing in. Existing sessions remain active until their JWT expires."
    >
      <div className="space-y-4">
        <div className="flex items-start gap-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div className="text-xs text-rose-900">
            All {tenant.userCount} users in this workspace will lose access on
            their next login. Their data is preserved and reactivation is
            instant.
          </div>
        </div>

        <dl className="space-y-1 rounded-lg border border-slate-200 p-3 text-sm">
          <div className="flex justify-between text-slate-600">
            <dt>Workspace</dt>
            <dd className="font-medium text-slate-900">{tenant.name}</dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>Users</dt>
            <dd className="font-medium text-slate-900">{tenant.userCount}</dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>Invoices</dt>
            <dd className="font-medium text-slate-900">{tenant.invoiceCount}</dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>Leads</dt>
            <dd className="font-medium text-slate-900">{tenant.leadCount}</dd>
          </div>
        </dl>

        <div className="space-y-1.5">
          <p className="text-xs text-slate-600">
            Type <span className="font-mono font-semibold">{PHRASE}</span> to confirm.
          </p>
          <FieldInput
            placeholder={PHRASE}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Keep active
          </Button>
          <Button
            type="button"
            onClick={() => {
              setTyped("");
              onConfirm();
            }}
            disabled={typed !== PHRASE || pending}
            className="bg-rose-600 text-white hover:bg-rose-700"
          >
            <ShieldAlert className="mr-1.5 h-4 w-4" />
            {pending ? "Suspending…" : "Suspend tenant"}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
