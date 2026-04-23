import { useRef, useState, type DragEvent } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from "lucide-react";
import { Button } from "@/shared/ui/Button";
import { Dialog } from "@/shared/ui/Dialog";
import { ApiClientError } from "@/shared/api/client";
import {
  LEAD_CSV_MAX_ROWS,
  LEAD_CSV_SAMPLE,
  type LeadImportResult,
  type LeadImportRowError,
} from "@crm/shared-types";
import { useImportLeads } from "../api/useImportLeads";

const MAX_BYTES = 1 * 1024 * 1024;

function bytesLabel(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(2)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function csvEscape(v: string): string {
  return /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

function downloadBlob(content: string, filename: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function downloadErrorsCsv(errors: LeadImportRowError[]): void {
  const header = "row,field,message\n";
  const body = errors
    .map((e) => `${e.row},${csvEscape(e.field ?? "")},${csvEscape(e.message)}`)
    .join("\n");
  downloadBlob(header + body, "lead-import-errors.csv", "text/csv");
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function ImportLeadsDialog({ open, onOpenChange }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const importMut = useImportLeads();
  const [file, setFile] = useState<File | null>(null);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<LeadImportResult | null>(null);

  const close = () => {
    setFile(null);
    setResult(null);
    if (inputRef.current) inputRef.current.value = "";
    onOpenChange(false);
  };

  function pick(): void {
    inputRef.current?.click();
  }

  function selectFile(f: File | undefined): void {
    if (!f) return;
    if (!/\.csv$/i.test(f.name)) {
      toast.error("File must be a .csv");
      return;
    }
    if (f.size > MAX_BYTES) {
      toast.error("CSV must be 1 MB or smaller.");
      return;
    }
    setFile(f);
    setResult(null);
  }

  async function onUpload(): Promise<void> {
    if (!file) return;
    try {
      const r = await importMut.mutateAsync(file);
      setResult(r);
      const insertedMsg = `${r.inserted} of ${r.totalRows} row${r.totalRows === 1 ? "" : "s"} imported`;
      if (r.errors.length === 0) toast.success(insertedMsg);
      else toast.info(`${insertedMsg} · ${r.errors.length} error${r.errors.length === 1 ? "" : "s"}`);
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.code === "CSV_TOO_MANY_ROWS") {
          toast.error(
            `CSV exceeds the ${LEAD_CSV_MAX_ROWS}-row limit. Split the file and try again.`,
          );
          return;
        }
        toast.error(err.message);
      } else {
        toast.error("Import failed");
      }
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>): void {
    e.preventDefault();
    setDrag(false);
    selectFile(e.dataTransfer.files?.[0]);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title="Import leads from CSV"
      description={`Up to ${LEAD_CSV_MAX_ROWS} rows · 1 MB max · valid rows are inserted, invalid rows are reported.`}
      className="max-w-xl"
    >
      <div className="space-y-4">
        {!result && (
          <>
            <div
              onDrop={onDrop}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onClick={pick}
              className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-6 text-center transition-colors ${
                drag
                  ? "border-brand-500 bg-brand-50/50"
                  : "border-slate-200 bg-slate-50/60 hover:border-slate-300"
              }`}
            >
              <FileSpreadsheet className="h-8 w-8 text-slate-400" />
              {file ? (
                <>
                  <div className="text-sm font-medium text-slate-800">
                    {file.name}
                  </div>
                  <div className="text-xs text-slate-500">
                    {bytesLabel(file.size)}
                  </div>
                </>
              ) : (
                <>
                  <div className="text-sm font-medium text-slate-700">
                    {drag ? "Drop CSV to upload" : "Drag & drop, or click to choose"}
                  </div>
                  <div className="text-xs text-slate-500">
                    Required column: <code className="font-mono">name</code>. Optional:
                    email, phone, company, source, status, assignee_email, notes.
                  </div>
                </>
              )}
              <input
                ref={inputRef}
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(e) => selectFile(e.target.files?.[0] ?? undefined)}
              />
            </div>

            <div className="flex items-center justify-between text-xs text-slate-500">
              <button
                type="button"
                onClick={() =>
                  downloadBlob(LEAD_CSV_SAMPLE, "leads-sample.csv", "text/csv")
                }
                className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
              >
                <Download className="h-3.5 w-3.5" />
                Download sample CSV
              </button>
              <span>Header row required.</span>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button type="button" variant="outline" onClick={close}>
                Cancel
              </Button>
              <Button
                type="button"
                onClick={onUpload}
                disabled={!file || importMut.isPending}
              >
                <Upload className="mr-1.5 h-4 w-4" />
                {importMut.isPending ? "Uploading…" : "Import"}
              </Button>
            </div>
          </>
        )}

        {result && (
          <>
            <div
              className={`flex items-start gap-3 rounded-lg border p-3 ${
                result.errors.length === 0
                  ? "border-emerald-200 bg-emerald-50/60"
                  : "border-amber-200 bg-amber-50/60"
              }`}
            >
              {result.errors.length === 0 ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              )}
              <div className="text-sm">
                <div className="font-semibold text-slate-900">
                  {result.inserted} of {result.totalRows} row
                  {result.totalRows === 1 ? "" : "s"} imported
                </div>
                <div className="text-xs text-slate-600">
                  {result.errors.length === 0
                    ? "No errors. Your leads are now in the pipeline."
                    : `${result.errors.length} row${result.errors.length === 1 ? "" : "s"} skipped — fix and re-upload.`}
                </div>
              </div>
            </div>

            {result.errors.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Errors
                  </h4>
                  <button
                    type="button"
                    onClick={() => downloadErrorsCsv(result.errors)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
                  >
                    <Download className="h-3.5 w-3.5" />
                    Download errors CSV
                  </button>
                </div>
                <div className="max-h-64 overflow-y-auto rounded-lg border border-slate-200">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-left text-[10px] uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-3 py-2 font-medium">Row</th>
                        <th className="px-3 py-2 font-medium">Field</th>
                        <th className="px-3 py-2 font-medium">Message</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {result.errors.map((e, i) => (
                        <tr key={`${e.row}-${i}`}>
                          <td className="px-3 py-2 font-mono text-slate-700">
                            {e.row}
                          </td>
                          <td className="px-3 py-2 text-slate-500">
                            {e.field ?? "—"}
                          </td>
                          <td className="px-3 py-2 text-slate-700">
                            {e.message}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setResult(null);
                  setFile(null);
                  if (inputRef.current) inputRef.current.value = "";
                }}
              >
                Import another
              </Button>
              <Button type="button" onClick={close}>
                Done
              </Button>
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
