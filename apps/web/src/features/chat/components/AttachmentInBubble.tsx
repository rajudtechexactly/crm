import { Download, Paperclip } from "lucide-react";
import type { ChatMessage } from "@crm/shared-types";

interface Props {
  message: ChatMessage;
  fromMe: boolean;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Story 12.5 — renders the attachment inside a MessageBubble.
 *  - Image: inline `<img>` with explicit width/height to prevent CLS,
 *    lazy-loaded, click → opens in a new tab.
 *  - Audio (voice message): native `<audio controls>` — browser handles
 *    play/pause/seek/duration UI.
 *  - PDF (or other): file card with paperclip + name + size + download
 *    icon. Click opens in a new tab; the browser's native PDF viewer
 *    handles preview.
 */
export function AttachmentInBubble({ message, fromMe }: Props) {
  if (!message.attachmentUrl || !message.attachmentMimeType) return null;
  const isImage = message.attachmentMimeType.startsWith("image/");
  const isAudio = message.attachmentMimeType.startsWith("audio/");

  if (isImage) {
    return (
      <a
        href={message.attachmentUrl}
        target="_blank"
        rel="noreferrer"
        className="mt-1.5 block overflow-hidden rounded-lg"
      >
        <img
          src={message.attachmentUrl}
          alt={message.attachmentName ?? "Attachment"}
          width={message.attachmentWidth ?? undefined}
          height={message.attachmentHeight ?? undefined}
          loading="lazy"
          className="block max-h-[360px] max-w-[360px] rounded-lg object-contain"
        />
      </a>
    );
  }

  if (isAudio) {
    // Voice message — browser native player handles play/pause/seek.
    // preload="metadata" lets duration show in the controls without
    // downloading the whole asset until the user actually plays. Fills
    // the bubble width so the controls are comfortably tappable.
    return (
      <audio
        controls
        preload="metadata"
        src={message.attachmentUrl}
        className="mt-1 block h-10 w-full rounded-md"
      />
    );
  }

  // PDF / other → file card
  return (
    <a
      href={message.attachmentUrl}
      target="_blank"
      rel="noreferrer"
      className={`mt-1.5 flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
        fromMe
          ? "border-brand-400 bg-brand-700/20 text-white hover:bg-brand-700/30"
          : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
      }`}
    >
      <Paperclip className={`h-4 w-4 shrink-0 ${fromMe ? "text-brand-100" : "text-slate-400"}`} />
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium">
          {message.attachmentName ?? "Attachment"}
        </div>
        <div className={`text-[10px] ${fromMe ? "text-brand-100" : "text-slate-500"}`}>
          {message.attachmentSizeBytes !== null
            ? formatBytes(message.attachmentSizeBytes)
            : ""}
        </div>
      </div>
      <Download className={`h-4 w-4 shrink-0 ${fromMe ? "text-brand-100" : "text-slate-400"}`} />
    </a>
  );
}
