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
          "max-w-[75%] rounded-2xl px-3.5 py-2 text-sm shadow-sm",
          fromMe
            ? "bg-brand-600 text-white rounded-tr-md"
            : "bg-slate-100 text-slate-900 rounded-tl-md",
        )}
      >
        {hasBody && (
          <div className="whitespace-pre-wrap break-words leading-relaxed">
            {message.body}
          </div>
        )}
        {hasAttachment && (
          <AttachmentInBubble message={message} fromMe={fromMe} />
        )}
        <div
          className={cn(
            "mt-1 text-right text-[10px] tabular-nums",
            fromMe ? "text-brand-100" : "text-slate-400",
          )}
        >
          {formatTime(message.createdAt)}
        </div>
      </div>
    </div>
  );
}
