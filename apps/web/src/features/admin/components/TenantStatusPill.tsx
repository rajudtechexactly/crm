type Props = { suspendedAt: string | null };

export function TenantStatusPill({ suspendedAt }: Props) {
  if (suspendedAt) {
    return (
      <span className="inline-flex items-center rounded-full bg-rose-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-rose-700 ring-1 ring-inset ring-rose-200">
        Suspended
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 ring-1 ring-inset ring-emerald-200">
      Active
    </span>
  );
}
