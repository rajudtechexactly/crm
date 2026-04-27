interface Typer {
  userId: string;
  name: string;
}

interface Props {
  typers: Typer[];
}

function compose(typers: Typer[]): string {
  if (typers.length === 1) return `${typers[0]!.name} is typing`;
  if (typers.length === 2)
    return `${typers[0]!.name} and ${typers[1]!.name} are typing`;
  return `${typers[0]!.name}, ${typers[1]!.name}, and ${typers.length - 2} others are typing`;
}

/**
 * Story 12.4 — "<X> is typing…" with animated pulsing dots. Returns null
 * when no one is typing so the parent can render unconditionally.
 */
export function TypingIndicator({ typers }: Props) {
  if (typers.length === 0) return null;
  return (
    <div className="flex items-center gap-1.5 px-1 py-2 text-xs text-slate-500">
      <span>{compose(typers)}</span>
      <span className="inline-flex gap-0.5">
        <span className="h-1 w-1 animate-pulse rounded-full bg-slate-400 [animation-delay:0ms]" />
        <span className="h-1 w-1 animate-pulse rounded-full bg-slate-400 [animation-delay:150ms]" />
        <span className="h-1 w-1 animate-pulse rounded-full bg-slate-400 [animation-delay:300ms]" />
      </span>
    </div>
  );
}
