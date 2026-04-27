import type { ChatMessage } from "@crm/shared-types";
import { cn } from "@/shared/utils/cn";
import { AttachmentInBubble } from "./AttachmentInBubble";

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("en-IN", {
    hour: "2-digit",
    minute: "2-digit",
  });
}

interface Props {
  message: ChatMessage;
  fromMe: boolean;
  /** Show sender label above the bubble (groups). */
  showSender: boolean;
}

export function MessageBubble({ message, fromMe, showSender }: Props) {
  const hasBody = message.body.length > 0;
  const hasAttachment = message.attachmentUrl !== null;
  const mime = message.attachmentMimeType ?? "";
  const isAudio = hasAttachment && mime.startsWith("audio/");
  const isImage = hasAttachment && mime.startsWith("image/");
  return (
    <div
      className={cn(
        "flex w-full flex-col",
        fromMe ? "items-end" : "items-start",
      )}
    >
      {showSender && !fromMe && (
        <div className="mb-0.5 px-1 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
          {message.senderName ?? message.senderEmail ?? "Unknown"}
        </div>
      )}
      <div
        className={cn(
          // Bubble shape — short text gets a sensible min-width so it
          // doesn't visually shrink. Audio + image bubbles drop horizontal
          // padding so the player / image fills the bubble cleanly.
          "rounded-2xl text-sm shadow-sm",
          isAudio
            ? "w-full max-w-[380px] p-1.5"
            : isImage
              ? "max-w-[420px] p-1.5"
              : "min-w-[88px] max-w-[75%] px-4 py-2.5",
          fromMe
            ? "bg-brand-600 text-white rounded-tr-md"
            : "bg-slate-100 text-slate-900 rounded-tl-md",
        )}
      >
        {hasBody && (
          <div
            className={cn(
              "whitespace-pre-wrap break-words leading-relaxed",
              (isAudio || isImage) && "px-2.5 pt-1.5",
            )}
          >
            {message.body}
          </div>
        )}
        {hasAttachment && (
          <AttachmentInBubble message={message} fromMe={fromMe} />
        )}
        <div
          className={cn(
            "mt-1 text-right text-[10px] tabular-nums",
            (isAudio || isImage) && "px-2 pb-0.5",
            fromMe ? "text-brand-100/90" : "text-slate-400",
          )}
        >
          {formatTime(message.createdAt)}
        </div>
      </div>
    </div>
  );
}
