import { Phone, Video } from "lucide-react";
import type { ChatConversation } from "@crm/shared-types";
import { useCall } from "../socket/useCall";

interface Props {
  conversation: ChatConversation;
}

/**
 * Story 12.6 — phone + camera buttons for the chat header. Disabled when
 * a call is already in progress, or when a GROUP convo has too many
 * members for mesh (>4).
 */
export function CallButton({ conversation }: Props) {
  const status = useCall((s) => s.status);
  const start = useCall((s) => s.start);

  const inCall = status !== "idle" && status !== "ended";
  const tooLarge =
    conversation.type === "GROUP" && conversation.members.length > 4;
  const disabled = inCall || tooLarge;

  const tip = inCall
    ? "Already in a call"
    : tooLarge
      ? "Group calls are limited to 4 participants"
      : null;

  function startCall(mode: "AUDIO" | "VIDEO") {
    if (disabled) return;
    void start(conversation.id, mode);
  }

  return (
    <div className="flex items-center gap-1">
      <button
        type="button"
        onClick={() => startCall("AUDIO")}
        disabled={disabled}
        aria-label="Start voice call"
        title={tip ?? "Start voice call"}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Phone className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => startCall("VIDEO")}
        disabled={disabled}
        aria-label="Start video call"
        title={tip ?? "Start video call"}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-40"
      >
        <Video className="h-4 w-4" />
      </button>
    </div>
  );
}
