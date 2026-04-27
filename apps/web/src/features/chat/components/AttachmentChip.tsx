import { Loader2, Paperclip, X } from "lucide-react";
import type { ChatAttachmentUploadResult } from "@crm/shared-types";

interface Props {
  file: File;
  uploading: boolean;
  result: ChatAttachmentUploadResult | null;
  onRemove: () => void;
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Story 12.5 — preview chip in the composer for the picked file. Shows a
 * thumbnail (image) or icon (PDF) + filename + status (uploading or ready)
 * + a remove button. Sits above the textarea.
 */
export function AttachmentChip({ file, uploading, result, onRemove }: Props) {
  const isImage = file.type.startsWith("image/");
  const isAudio = file.type.startsWith("audio/");
  const previewUrl = isImage || isAudio ? URL.createObjectURL(file) : null;

  // Voice messages get a richer chip — inline native player so the user
  // can hear what they recorded before sending.
  if (isAudio && previewUrl) {
    return (
      <div className="mb-2 flex max-w-md items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs">
        <audio controls src={previewUrl} className="h-8 min-w-0 flex-1" />
        <div className="flex flex-col items-end text-[10px] text-slate-500">
          <span>{formatBytes(file.size)}</span>
          {uploading && <span>uploading…</span>}
          {!uploading && result && (
            <span className="text-emerald-600">ready</span>
          )}
        </div>
        {uploading && (
          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand-500" />
        )}
        <button
          type="button"
          onClick={onRemove}
          aria-label="Remove voice message"
          className="rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="mb-2 inline-flex max-w-full items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs">
      {previewUrl ? (
        <img
          src={previewUrl}
          alt={file.name}
          className="h-8 w-8 shrink-0 rounded object-cover"
          onLoad={() => URL.revokeObjectURL(previewUrl)}
        />
      ) : (
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded bg-slate-200 text-slate-500">
          <Paperclip className="h-4 w-4" />
        </div>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate font-medium text-slate-900">{file.name}</div>
        <div className="text-[10px] text-slate-500">
          {formatBytes(file.size)}
          {uploading && " · uploading…"}
          {!uploading && result && " · ready"}
        </div>
      </div>
      {uploading && <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-brand-500" />}
      <button
        type="button"
        onClick={onRemove}
        aria-label="Remove attachment"
        className="rounded p-0.5 text-slate-400 transition-colors hover:bg-slate-200 hover:text-slate-700"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}
