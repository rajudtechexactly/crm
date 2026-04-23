import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Link } from "react-router-dom";
import { CalendarDays, GripVertical, IndianRupee, User } from "lucide-react";
import type { DealListItem } from "@crm/shared-types";
import { cn } from "@/shared/utils/cn";
import { formatCents } from "../utils/formatValue";

type Props = {
  deal: DealListItem;
};

function initialsOf(name: string | null, email: string): string {
  const src = name?.trim() || email;
  return src
    .split(/\s+/)
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function DealCard({ deal }: Props) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({
      id: deal.id,
      data: { type: "deal", stageId: deal.stageId },
    });

  const style = {
    transform: CSS.Translate.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "group rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-sm transition-shadow hover:shadow-md",
        isDragging && "opacity-50 ring-2 ring-brand-300",
      )}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-label="Drag deal"
          className="mt-0.5 cursor-grab touch-none text-slate-300 transition-colors hover:text-slate-600 active:cursor-grabbing"
          {...attributes}
          {...listeners}
        >
          <GripVertical className="h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <Link
            to={`/deals/${deal.id}`}
            className="block truncate font-medium text-slate-900 hover:text-brand-700"
          >
            {deal.title}
          </Link>
          <div className="mt-2 flex items-center justify-between text-xs">
            <div className="flex items-center gap-1 font-mono tabular-nums text-emerald-700">
              <IndianRupee className="h-3 w-3" />
              {formatCents(deal.valueCents, deal.currency).replace(/^₹\s?/, "")}
            </div>
            <span
              className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-100 text-[10px] font-semibold text-slate-700"
              title={deal.ownerName ?? deal.ownerEmail}
            >
              {initialsOf(deal.ownerName, deal.ownerEmail)}
            </span>
          </div>
          <div className="mt-1.5 flex items-center justify-between text-[11px] text-slate-500">
            <span className="flex items-center gap-1 truncate">
              <User className="h-3 w-3 shrink-0" />
              <span className="truncate">{deal.contactName}</span>
            </span>
            {deal.expectedCloseDate && (
              <span className="flex items-center gap-1">
                <CalendarDays className="h-3 w-3" />
                {new Date(deal.expectedCloseDate).toLocaleDateString("en-IN", {
                  day: "2-digit",
                  month: "short",
                })}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
