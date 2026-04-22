import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";

type Args = { id: string; number: string };

/**
 * Download the invoice PDF through the authenticated axios client. We can't
 * use a plain `<a href="/api/invoices/:id/pdf">` because that's a browser
 * navigation — cookies travel, the JWT in localStorage doesn't, and the API
 * 401s. Pull the bytes via axios (which attaches the bearer), wrap in a
 * Blob, open in a new tab.
 */
async function downloadPdf({ id, number }: Args): Promise<void> {
  const res = await api.get(`/invoices/${id}/pdf`, { responseType: "blob" });
  const blob = new Blob([res.data as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  // Open in a new tab. Browsers with built-in PDF viewers (Chrome, Edge,
  // Safari) render inline; Firefox prompts to download — either way the user
  // gets the file. Revoke after a short delay so the new tab can finish loading.
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) {
    // Pop-up blocked — fall back to a forced download via an invisible anchor.
    const a = document.createElement("a");
    a.href = url;
    a.download = `${number}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function useDownloadInvoicePdf() {
  return useMutation<void, ApiClientError, Args>({
    mutationFn: downloadPdf,
  });
}
