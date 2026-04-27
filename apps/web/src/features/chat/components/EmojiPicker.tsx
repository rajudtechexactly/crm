import { useEffect, useRef } from "react";

/**
 * Story 12.5 — small CSS-only emoji picker. 60 curated unicode chars
 * covering the most-used reactions; no `emoji-mart` dep (~150 KB saved).
 * Browser native picker (Win+. / Cmd+Ctrl+Space) keeps working — this is
 * just a friendly always-available alternative.
 */

const EMOJIS: string[] = [
  // Smileys
  "😀", "😄", "😅", "😂", "🙂", "😉", "😊", "😍", "🤩", "😘",
  "😎", "🤔", "🙃", "😴", "🥱", "😮", "😢", "😭", "😤", "😡",
  // Hands + people
  "👍", "👎", "👌", "🙌", "🙏", "👏", "💪", "🤝", "🤞", "✌️",
  "👋", "✋", "👀", "🧠", "👶", "🧑", "👩", "👨", "👵", "👴",
  // Hearts + reactions
  "❤️", "💔", "💯", "🔥", "✨", "🎉", "🎊", "🚀", "💡", "⭐",
  "✅", "❌", "❗", "❓", "⚠️", "🛑", "📌", "📎", "📝", "📞",
];

interface Props {
  open: boolean;
  onClose: () => void;
  onSelect: (emoji: string) => void;
  /** Anchor — usually the smile button. Used for outside-click detection. */
  anchorRef?: React.RefObject<HTMLElement>;
}

export function EmojiPicker({ open, onClose, onSelect, anchorRef }: Props) {
  const popoverRef = useRef<HTMLDivElement | null>(null);

  // Close on outside click + Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (popoverRef.current?.contains(t)) return;
      if (anchorRef?.current?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose, anchorRef]);

  if (!open) return null;

  return (
    <div
      ref={popoverRef}
      className="absolute bottom-12 right-0 z-20 grid w-[280px] grid-cols-10 gap-1 rounded-lg border border-slate-200 bg-white p-2 shadow-lg"
      role="dialog"
      aria-label="Emoji picker"
    >
      {EMOJIS.map((emoji) => (
        <button
          key={emoji}
          type="button"
          onClick={() => {
            onSelect(emoji);
            // Don't auto-close — lets the user pick a few in a row.
          }}
          className="flex h-7 w-7 items-center justify-center rounded text-base transition-colors hover:bg-slate-100"
        >
          {emoji}
        </button>
      ))}
    </div>
  );
}
