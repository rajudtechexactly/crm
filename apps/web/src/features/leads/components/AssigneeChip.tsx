import { UserCircle2 } from "lucide-react";

type Props = {
  name: string | null;
  email: string | null;
};

function initials(label: string | null): string {
  if (!label) return "?";
  const parts = label.trim().split(/[\s.@]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0]![0]! + parts[1]![0]!).toUpperCase();
  return label.slice(0, 2).toUpperCase();
}

export function AssigneeChip({ name, email }: Props) {
  const display = name ?? email;
  if (!display) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-slate-400">
        <UserCircle2 className="h-4 w-4" />
        Unassigned
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-slate-700">
      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-100 text-[10px] font-semibold uppercase text-brand-700">
        {initials(name ?? email)}
      </span>
      <span className="truncate" title={email ?? undefined}>{display}</span>
    </span>
  );
}
