import { useState } from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { FieldInput } from "@/shared/ui/FieldInput";
import type { DealListItem, DealStageDTO } from "@crm/shared-types";
import { formatCents } from "../utils/formatValue";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  deal: DealListItem | null;
  targetStage: DealStageDTO | null;
  pending?: boolean;
  onConfirm: () => void;
};

const PHRASE = "close";

export function ConfirmCloseDialog({
  open,
  onOpenChange,
  deal,
  targetStage,
  pending,
  onConfirm,
}: Props) {
  const [typed, setTyped] = useState("");
  if (!deal || !targetStage) return null;

  const isWon = targetStage.isWon;
  const accentBg = isWon ? "bg-emerald-50" : "bg-rose-50";
  const accentText = isWon ? "text-emerald-900" : "text-rose-900";
  const accentRing = isWon ? "border-emerald-200" : "border-rose-200";
  const accentIconColor = isWon ? "text-emerald-600" : "text-rose-600";
  const Icon = isWon ? CheckCircle2 : XCircle;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setTyped("");
        onOpenChange(next);
      }}
      title={`Close ${deal.title} as ${targetStage.name}?`}
      description="Closing the deal stamps actualCloseDate to today. The closure event lives in the audit trail forever — even if you reopen the deal later."
    >
      <div className="space-y-4">
        <div
          className={`flex items-start gap-3 rounded-lg border ${accentRing} ${accentBg} p-3 text-sm`}
        >
          <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${accentIconColor}`} />
          <div className={`text-xs ${accentText}`}>
            {isWon ? (
              <>
                Marking <strong>{deal.title}</strong> as <strong>WON</strong> sets
                its weighted forecast to 100% of value. Use this only when the
                deal is signed.
              </>
            ) : (
              <>
                Marking <strong>{deal.title}</strong> as <strong>LOST</strong>{" "}
                drops it from the open pipeline. Use this for declined / dead
                deals.
              </>
            )}
          </div>
        </div>

        <dl className="space-y-1 rounded-lg border border-slate-200 p-3 text-sm">
          <div className="flex justify-between text-slate-600">
            <dt>Value</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-900">
              {formatCents(deal.valueCents, deal.currency)}
            </dd>
          </div>
          <div className="flex justify-between text-slate-600">
            <dt>Contact</dt>
            <dd className="text-slate-900">{deal.contactName}</dd>
          </div>
        </dl>

        <div className="space-y-1.5">
          <p className="text-xs text-slate-600">
            Type{" "}
            <span className="font-mono font-semibold">{PHRASE}</span> to confirm.
          </p>
          <FieldInput
            placeholder={PHRASE}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoFocus
          />
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Keep open
          </Button>
          <Button
            type="button"
            onClick={() => {
              setTyped("");
              onConfirm();
            }}
            disabled={typed !== PHRASE || pending}
            className={
              isWon
                ? "bg-emerald-600 text-white hover:bg-emerald-700"
                : "bg-rose-600 text-white hover:bg-rose-700"
            }
          >
            <AlertTriangle className="mr-1.5 h-4 w-4" />
            {pending ? "Closing…" : `Close as ${targetStage.name}`}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
