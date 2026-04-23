import { useMutation } from "@tanstack/react-query";
import { api, ApiClientError } from "@/shared/api/client";

type Args = { paymentId: string };

/// Download the receipt PDF through the authenticated axios client. Same
/// pattern as useDownloadInvoicePdf — `<a href>` would lose the Authorization
/// header (cookies travel, localStorage tokens don't), so we pull bytes via
/// axios + Blob + window.open.
async function downloadReceipt({ paymentId }: Args): Promise<void> {
  const res = await api.get(`/payments/${paymentId}/receipt`, {
    responseType: "blob",
  });
  const blob = new Blob([res.data as BlobPart], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const win = window.open(url, "_blank", "noopener,noreferrer");
  if (!win) {
    // Pop-up blocked — force-download via invisible anchor. Filename comes
    // from content-disposition when the server sends it; fall back to a
    // generic name otherwise.
    const cd = res.headers["content-disposition"] as string | undefined;
    const match = cd?.match(/filename="([^"]+)"/);
    const a = document.createElement("a");
    a.href = url;
    a.download = match?.[1] ?? `Receipt-${paymentId.slice(0, 8)}.pdf`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function useDownloadReceipt() {
  return useMutation<void, ApiClientError, Args>({
    mutationFn: downloadReceipt,
  });
}
