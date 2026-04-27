import { useState, useRef, useEffect } from "react";
import { Mic, Paperclip, Send, Smile, Square } from "lucide-react";
import { toast } from "sonner";
import type { ChatAttachmentUploadResult } from "@crm/shared-types";
import { Button } from "@/shared/ui/Button";
import { ApiClientError } from "@/shared/api/client";
import { useSendMessage } from "../api/useSendMessage";
import { useUploadAttachment } from "../api/useUploadAttachment";
import { useChatSocket } from "../socket/useChatSocket";
import { useVoiceRecorder } from "../socket/useVoiceRecorder";
import { AttachmentChip } from "./AttachmentChip";
import { EmojiPicker } from "./EmojiPicker";

interface Props {
  conversationId: string;
  conversationTitle: string;
}

function formatElapsed(ms: number): string {
  const total = Math.floor(ms / 1000);
  const mm = Math.floor(total / 60);
  const ss = String(total % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export function MessageComposer({ conversationId, conversationTitle }: Props) {
  const [body, setBody] = useState("");
  const [pickedFile, setPickedFile] = useState<File | null>(null);
  const [uploadResult, setUploadResult] =
    useState<ChatAttachmentUploadResult | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const send = useSendMessage();
  const uploadMutation = useUploadAttachment();
  const emit = useChatSocket((s) => s.emit);
  const recorder = useVoiceRecorder();
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const smileButtonRef = useRef<HTMLButtonElement | null>(null);
  // Story 12.4 — throttle chat:typing emits to 1 per 2s while the user
  // keeps typing. Server's TTL is 5s so this comfortably keeps the
  // indicator alive without per-keystroke chatter.
  const lastTypingEmitRef = useRef(0);

  function maybeEmitTyping() {
    const now = Date.now();
    if (now - lastTypingEmitRef.current < 2_000) return;
    lastTypingEmitRef.current = now;
    emit("chat:typing", { conversationId });
  }

  useEffect(() => {
    const ta = textareaRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    const lineHeight = 20;
    const maxHeight = lineHeight * 5 + 16;
    ta.style.height = Math.min(ta.scrollHeight, maxHeight) + "px";
  }, [body]);

  // Reset everything when switching conversations.
  useEffect(() => {
    setBody("");
    setPickedFile(null);
    setUploadResult(null);
    textareaRef.current?.focus();
  }, [conversationId]);

  async function onPickFile(file: File) {
    setPickedFile(file);
    setUploadResult(null);
    try {
      const result = await uploadMutation.mutateAsync(file);
      setUploadResult(result);
    } catch (err) {
      setPickedFile(null);
      toast.error(
        err instanceof ApiClientError
          ? err.message
          : "Couldn't upload the attachment",
      );
    }
  }

  function onFileInputChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) void onPickFile(file);
    // Reset so picking the same file twice in a row still fires onChange.
    e.target.value = "";
  }

  // Mic press toggles recording. On stop, the produced File flows through
  // the same upload pipeline as paperclip-picked files.
  async function onMicClick() {
    if (recorder.status === "recording") {
      const file = await recorder.stop();
      if (file) await onPickFile(file);
    } else {
      await recorder.start();
    }
  }

  // Surface mic-permission denial as a toast.
  useEffect(() => {
    if (recorder.status === "error" && recorder.error) {
      toast.error(recorder.error);
    }
  }, [recorder.status, recorder.error]);

  function insertEmoji(emoji: string) {
    const ta = textareaRef.current;
    if (!ta) {
      setBody((b) => b + emoji);
      return;
    }
    const start = ta.selectionStart ?? body.length;
    const end = ta.selectionEnd ?? body.length;
    const next = body.slice(0, start) + emoji + body.slice(end);
    setBody(next);
    // Restore caret to right after the inserted emoji.
    requestAnimationFrame(() => {
      ta.focus();
      const pos = start + emoji.length;
      ta.setSelectionRange(pos, pos);
    });
  }

  const canSend =
    !send.isPending &&
    !uploadMutation.isPending &&
    (body.trim().length > 0 || uploadResult !== null);

  async function submit() {
    if (!canSend) return;
    try {
      await send.mutateAsync({
        conversationId,
        body: body.trim(),
        attachment: uploadResult ?? undefined,
      });
      setBody("");
      setPickedFile(null);
      setUploadResult(null);
      // Reset throttle so an immediate post-send keystroke fires a fresh
      // typing event (otherwise the user could type, send, then resume
      // typing in the dead 2s window with no indicator on the recipient).
      lastTypingEmitRef.current = 0;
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
      {pickedFile && (
        <AttachmentChip
          file={pickedFile}
          uploading={uploadMutation.isPending}
          result={uploadResult}
          onRemove={() => {
            setPickedFile(null);
            setUploadResult(null);
          }}
        />
      )}
      <div className="relative">
        {recorder.status === "recording" ? (
          <div className="flex w-full items-center gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 shadow-sm">
            <span className="relative flex h-3 w-3">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
              <span className="relative inline-flex h-3 w-3 rounded-full bg-rose-600" />
            </span>
            <span className="text-sm font-semibold text-rose-700">Recording</span>
            <span className="text-sm tabular-nums text-rose-600">
              {formatElapsed(recorder.elapsedMs)}
            </span>
            <div className="ml-auto flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => recorder.cancel()}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => void onMicClick()}
                aria-label="Stop recording"
              >
                <Square className="mr-1 h-3.5 w-3.5" />
                Stop
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex items-end gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-sm transition-colors focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,application/pdf"
              onChange={onFileInputChange}
              className="hidden"
            />
            {/* Toolbar — paperclip + smile + mic grouped to the left */}
            <div className="flex items-center gap-0.5 pb-0.5 pl-1">
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach a file"
                title="Attach a file (PNG, JPG, WebP, GIF, or PDF · max 10 MB)"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
                disabled={uploadMutation.isPending}
              >
                <Paperclip className="h-4 w-4" />
              </button>
              <button
                ref={smileButtonRef}
                type="button"
                onClick={() => setEmojiOpen((v) => !v)}
                aria-label="Insert emoji"
                title="Insert emoji"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
              >
                <Smile className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => void onMicClick()}
                aria-label="Record voice message"
                title="Record a voice message (max 5 min)"
                disabled={uploadMutation.isPending || recorder.status === "permission"}
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
              >
                <Mic className="h-4 w-4" />
              </button>
            </div>
            <textarea
              ref={textareaRef}
              value={body}
              onChange={(e) => {
                setBody(e.target.value);
                if (e.target.value.length > 0) maybeEmitTyping();
              }}
              onKeyDown={onKeyDown}
              placeholder={`Message ${conversationTitle}…`}
              rows={1}
              maxLength={4000}
              // Inline overflow:hidden defeats the browser's auto-scrollbar
              // arrows that were leaking through the auto-grow logic;
              // resize:none belt-and-suspenders against drag handles.
              style={{ resize: "none", overflow: "hidden" }}
              className="flex-1 self-stretch border-0 bg-transparent px-2 py-1.5 text-sm leading-5 text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-0"
            />
            <Button
              type="button"
              onClick={() => void submit()}
              disabled={!canSend}
              aria-label="Send message"
              className="shrink-0"
            >
              <Send className="mr-1 h-4 w-4" />
              Send
            </Button>
            <EmojiPicker
              open={emojiOpen}
              onClose={() => setEmojiOpen(false)}
              onSelect={insertEmoji}
              anchorRef={smileButtonRef}
            />
          </div>
        )}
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
