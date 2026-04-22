import { useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import { ImagePlus, Trash2, UploadCloud } from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { ApiClientError } from "@/shared/api/client";
import { useUploadLogo } from "../api/useUploadLogo";
import { useDeleteLogo } from "../api/useDeleteLogo";

type Props = {
  logoUrl: string | null;
  disabled?: boolean;
};

const ACCEPT = ["image/png", "image/jpeg", "image/webp"];
const MAX_BYTES = 2 * 1024 * 1024;

export function LogoDropzone({ logoUrl, disabled = false }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const upload = useUploadLogo();
  const del = useDeleteLogo();
  const [pct, setPct] = useState(0);
  const [drag, setDrag] = useState(false);

  const busy = upload.isPending || del.isPending;

  function pickFile() {
    if (disabled) return;
    inputRef.current?.click();
  }

  async function handleFiles(files: FileList | null) {
    const file = files?.[0];
    if (!file) return;

    if (!ACCEPT.includes(file.type)) {
      toast.error("Logo must be a PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > MAX_BYTES) {
      toast.error("Logo must be 2 MB or smaller.");
      return;
    }
    try {
      setPct(0);
      await upload.mutateAsync({ file, onProgress: setPct });
      toast.success("Logo updated");
    } catch (err) {
      if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        toast.error("Upload failed");
      }
    } finally {
      setPct(0);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDrag(false);
    if (disabled) return;
    void handleFiles(e.dataTransfer.files);
  }

  async function onDelete() {
    if (!confirm("Remove the workspace logo?")) return;
    try {
      await del.mutateAsync();
      toast.success("Logo removed");
    } catch (err) {
      if (err instanceof ApiClientError) {
        toast.error(err.message);
      } else {
        toast.error("Could not remove logo");
      }
    }
  }

  return (
    <div
      onDrop={onDrop}
      onDragOver={(e) => {
        e.preventDefault();
        if (!disabled) setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      className={`relative flex flex-col items-center justify-center gap-3 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
        drag
          ? "border-brand-500 bg-brand-50/40"
          : "border-slate-200 bg-slate-50/60"
      } ${disabled ? "opacity-60" : ""}`}
    >
      {logoUrl ? (
        <img
          src={logoUrl}
          alt="Workspace logo"
          className="h-16 w-16 rounded-md bg-white object-contain ring-1 ring-slate-200"
        />
      ) : (
        <div className="flex h-16 w-16 items-center justify-center rounded-md bg-white text-slate-400 ring-1 ring-slate-200">
          <ImagePlus className="h-7 w-7" />
        </div>
      )}

      <div>
        <div className="text-sm font-medium text-slate-700">
          {drag ? "Drop to upload" : "Drag & drop, or click to choose"}
        </div>
        <div className="mt-0.5 text-xs text-slate-500">
          PNG, JPG, or WebP · 2 MB max
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={pickFile}
          disabled={disabled || busy}
        >
          <UploadCloud className="mr-1.5 h-4 w-4" />
          {upload.isPending
            ? `Uploading… ${pct}%`
            : logoUrl
              ? "Replace"
              : "Upload"}
        </Button>
        {logoUrl && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onDelete}
            disabled={disabled || busy}
          >
            <Trash2 className="mr-1.5 h-4 w-4" />
            {del.isPending ? "Removing…" : "Remove"}
          </Button>
        )}
      </div>

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPT.join(",")}
        className="hidden"
        onChange={(e) => void handleFiles(e.target.files)}
      />

      {upload.isPending && (
        <div className="absolute inset-x-6 bottom-2 h-1 overflow-hidden rounded-full bg-slate-200">
          <div
            className="h-full rounded-full bg-brand-500 transition-all"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}
    </div>
  );
}
