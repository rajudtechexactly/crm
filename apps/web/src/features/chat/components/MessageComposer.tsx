import { useState, useRef, useEffect } from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/shared/ui/Button";
import { ApiClientError } from "@/shared/api/client";
import { useSendMessage } from "../api/useSendMessage";

interface Props {
  conversationId: string;
  conversationTitle: string;
}

export function MessageComposer({ conversationId, conversationTitle }: Props) {
  const [body, setBody] = useState("");
  const send = useSendMessage();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const lineHeight = 20;
    const maxHeight = lineHeight * 5 + 16;
    ta.style.height = Math.min(ta.scrollHeight, maxHeight) + "px";
  }, [body]);

  useEffect(() => {
    setBody("");
    textareaRef.current?.focus();
  }, [conversationId]);

  async function submit() {
    const trimmed = body.trim();
    if (!trimmed || send.isPending) return;
    try {
      await send.mutateAsync({ conversationId, body: trimmed });
      setBody("");
      textareaRef.current?.focus();
    } catch (err) {
      toast.error(
        err instanceof ApiClientError ? err.message : "Couldn't send message",
      );
    }
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      void submit();
    }
  }

  return (
    <div className="border-t border-slate-200 bg-white px-4 py-3">
      <div className="flex items-end gap-2">
        <textarea
          ref={textareaRef}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={onKeyDown}
          placeholder={`Message ${conversationTitle}…`}
          rows={1}
          maxLength={4000}
          className="flex-1 resize-none rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm leading-5 text-slate-900 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none focus:ring-2 focus:ring-brand-500/20"
        />
        <Button
          type="button"
          onClick={() => void submit()}
          disabled={!body.trim() || send.isPending}
          aria-label="Send message"
        >
          <Send className="mr-1 h-4 w-4" />
          Send
        </Button>
      </div>
      <div className="mt-1.5 flex items-center justify-between px-1 text-[10px] text-slate-400">
        <span>Enter to send · Shift+Enter for newline</span>
        <span className={body.length > 3800 ? "text-amber-600" : ""}>
          {body.length}/4000
        </span>
      </div>
    </div>
  );
}
