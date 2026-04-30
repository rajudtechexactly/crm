import { useEffect, useRef, useState } from "react";
import { Calendar, ChevronDown } from "lucide-react";

export type Preset = "today" | "this-month" | "last-30" | "custom";

export interface DateRange {
  from: string; // YYYY-MM-DD
  to: string;
  preset: Preset;
}

interface Props {
  value: DateRange;
  onChange: (range: DateRange) => void;
}

function todayStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function startOfMonthStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`;
}

function daysAgoStr(n: number): string {
  return new Date(Date.now() - n * 24 * 3600_000)
    .toISOString()
    .slice(0, 10);
}

export function presetRange(preset: Preset, custom?: DateRange): DateRange {
  switch (preset) {
    case "today":
      return { preset, from: todayStr(), to: todayStr() };
    case "this-month":
      return { preset, from: startOfMonthStr(), to: todayStr() };
    case "last-30":
      return { preset, from: daysAgoStr(29), to: todayStr() };
    case "custom":
      return {
        preset,
        from: custom?.from ?? daysAgoStr(29),
        to: custom?.to ?? todayStr(),
      };
  }
}

const PRESET_LABELS: Record<Preset, string> = {
  today: "Today",
  "this-month": "This month",
  "last-30": "Last 30 days",
  custom: "Custom",
};

export function DateRangePicker({ value, onChange }: Props) {
  const [customOpen, setCustomOpen] = useState(false);
  const [customFrom, setCustomFrom] = useState(value.from);
  const [customTo, setCustomTo] = useState(value.to);
  const popRef = useRef<HTMLDivElement | null>(null);

  // Close the popover on outside click.
  useEffect(() => {
    if (!customOpen) return;
    function onDown(e: MouseEvent) {
      const t = e.target as Node | null;
      if (!t) return;
      if (popRef.current && !popRef.current.contains(t)) setCustomOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [customOpen]);

  function pickPreset(preset: Preset) {
    if (preset === "custom") {
      setCustomFrom(value.from);
      setCustomTo(value.to);
      setCustomOpen(true);
      return;
    }
    onChange(presetRange(preset));
  }

  function applyCustom() {
    if (customFrom > customTo) return;
    onChange({ preset: "custom", from: customFrom, to: customTo });
    setCustomOpen(false);
  }

  return (
    <div className="relative inline-flex" ref={popRef}>
      <div className="inline-flex rounded-md border border-slate-200 bg-white p-0.5 shadow-sm">
        {(["today", "this-month", "last-30"] as Preset[]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => pickPreset(p)}
            className={`rounded px-3 py-1 text-xs font-medium transition ${
              value.preset === p
                ? "bg-brand-50 text-brand-700"
                : "text-slate-600 hover:bg-slate-50"
            }`}
          >
            {PRESET_LABELS[p]}
          </button>
        ))}
        <button
          type="button"
          onClick={() => pickPreset("custom")}
          className={`flex items-center gap-1 rounded px-3 py-1 text-xs font-medium transition ${
            value.preset === "custom"
              ? "bg-brand-50 text-brand-700"
              : "text-slate-600 hover:bg-slate-50"
          }`}
        >
          <Calendar className="h-3 w-3" />
          {value.preset === "custom" ? `${value.from} → ${value.to}` : "Custom"}
          <ChevronDown className="h-3 w-3" />
        </button>
      </div>

      {customOpen && (
        <div className="absolute right-0 top-full z-30 mt-2 w-72 rounded-md border border-slate-200 bg-white p-4 shadow-lg">
          <div className="space-y-3">
            <label className="block">
              <span className="text-xs font-medium text-slate-600">From</span>
              <input
                type="date"
                value={customFrom}
                max={customTo}
                onChange={(e) => setCustomFrom(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </label>
            <label className="block">
              <span className="text-xs font-medium text-slate-600">To</span>
              <input
                type="date"
                value={customTo}
                min={customFrom}
                max={todayStr()}
                onChange={(e) => setCustomTo(e.target.value)}
                className="mt-1 w-full rounded border border-slate-200 px-2 py-1.5 text-sm focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setCustomOpen(false)}
                className="rounded px-3 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={applyCustom}
                disabled={customFrom > customTo}
                className="rounded bg-brand-600 px-3 py-1 text-xs font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
              >
                Apply
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
