import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import type { InvoiceLineInput } from "@crm/shared-types";
import { formatRupees, previewTotals } from "../utils/totals";

type Props = {
  value: InvoiceLineInput[];
  onChange: (next: InvoiceLineInput[]) => void;
  disabled?: boolean;
};

const EMPTY_LINE: InvoiceLineInput = {
  description: "",
  quantity: "1",
  unitPriceCents: 0,
  taxRatePercent: 18,
};

export function LineItemsEditor({ value, onChange, disabled }: Props) {
  const totals = previewTotals(value);

  function update(i: number, patch: Partial<InvoiceLineInput>) {
    const next = value.map((row, idx) => (idx === i ? { ...row, ...patch } : row));
    onChange(next);
  }
  function remove(i: number) {
    if (value.length <= 1) return;
    onChange(value.filter((_, idx) => idx !== i));
  }
  function add() {
    onChange([...value, { ...EMPTY_LINE }]);
  }

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto rounded-lg border border-slate-200">
        <table className="w-full text-sm">
          <thead className="bg-slate-50/80 text-left text-xs uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2 font-medium">Description</th>
              <th className="w-24 px-3 py-2 text-right font-medium">Qty</th>
              <th className="w-32 px-3 py-2 text-right font-medium">Unit (₹)</th>
              <th className="w-24 px-3 py-2 text-right font-medium">Tax %</th>
              <th className="w-32 px-3 py-2 text-right font-medium">Line total</th>
              <th className="w-10 px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {value.map((row, i) => (
              <tr key={i}>
                <td className="px-2 py-1.5">
                  <input
                    type="text"
                    value={row.description}
                    onChange={(e) => update(i, { description: e.target.value })}
                    disabled={disabled}
                    placeholder="What did you deliver?"
                    className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-sm outline-none transition-colors hover:border-slate-200 focus:border-brand-500 focus:ring-1 focus:ring-brand-500/40 disabled:opacity-60"
                  />
                </td>
                <td className="px-2 py-1.5">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={row.quantity}
                    onChange={(e) => update(i, { quantity: e.target.value })}
                    disabled={disabled}
                    className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-right text-sm outline-none transition-colors hover:border-slate-200 focus:border-brand-500 focus:ring-1 focus:ring-brand-500/40 disabled:opacity-60"
                  />
                </td>
                <td className="px-2 py-1.5">
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min={0}
                    value={(row.unitPriceCents / 100).toString()}
                    onChange={(e) =>
                      update(i, {
                        unitPriceCents: Math.round(Number(e.target.value || 0) * 100),
                      })
                    }
                    disabled={disabled}
                    className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-right text-sm outline-none transition-colors hover:border-slate-200 focus:border-brand-500 focus:ring-1 focus:ring-brand-500/40 disabled:opacity-60"
                  />
                </td>
                <td className="px-2 py-1.5">
                  <input
                    type="number"
                    step="0.01"
                    min={0}
                    max={100}
                    value={row.taxRatePercent}
                    onChange={(e) =>
                      update(i, { taxRatePercent: Number(e.target.value || 0) })
                    }
                    disabled={disabled}
                    className="w-full rounded border border-transparent bg-transparent px-2 py-1 text-right text-sm outline-none transition-colors hover:border-slate-200 focus:border-brand-500 focus:ring-1 focus:ring-brand-500/40 disabled:opacity-60"
                  />
                </td>
                <td className="px-3 py-1.5 text-right font-mono text-sm tabular-nums text-slate-700">
                  {formatRupees(totals.lines[i]?.lineTotalCents ?? 0)}
                </td>
                <td className="px-2 py-1.5 text-right">
                  <button
                    type="button"
                    aria-label="Remove line"
                    onClick={() => remove(i)}
                    disabled={disabled || value.length <= 1}
                    className="rounded p-1 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Button type="button" size="sm" variant="outline" onClick={add} disabled={disabled}>
        <Plus className="mr-1.5 h-4 w-4" />
        Add line item
      </Button>
    </div>
  );
}
