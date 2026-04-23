import { LayoutGrid, Table2 } from "lucide-react";
import { cn } from "@/shared/utils/cn";

export type DealsView = "table" | "board";

type Props = {
  value: DealsView;
  onChange: (view: DealsView) => void;
};

export function ViewToggle({ value, onChange }: Props) {
  return (
    <div
      role="tablist"
      aria-label="Deals view"
      className="inline-flex items-center rounded-lg border border-slate-200 bg-white p-0.5 text-xs"
    >
      <button
        type="button"
        role="tab"
        aria-selected={value === "table"}
        onClick={() => onChange("table")}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors",
          value === "table"
            ? "bg-slate-900 text-white"
            : "text-slate-600 hover:bg-slate-100",
        )}
      >
        <Table2 className="h-3.5 w-3.5" />
        Table
      </button>
      <button
        type="button"
        role="tab"
        aria-selected={value === "board"}
        onClick={() => onChange("board")}
        className={cn(
          "inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-medium transition-colors",
          value === "board"
            ? "bg-slate-900 text-white"
            : "text-slate-600 hover:bg-slate-100",
        )}
      >
        <LayoutGrid className="h-3.5 w-3.5" />
        Board
      </button>
    </div>
  );
}
