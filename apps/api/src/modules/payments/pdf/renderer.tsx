import { renderToBuffer } from "@react-pdf/renderer";
import { logger } from "../../../shared/logger.js";
import {
  PaymentReceiptPDF,
  type ReceiptInvoiceRef,
  type ReceiptTenantBranding,
} from "./template.js";
import type { CustomerSnapshot, PaymentDTO } from "@crm/shared-types";
import type { ReceiptData } from "../service.js";

/// Best-effort logo fetch — same shape as the invoice renderer's helper. Kept
/// duplicated rather than extracted because the two PDFs are independent and
/// shared-helper drift was bigger risk than 30 lines of repetition.
async function fetchLogoDataUrl(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      logger.warn({ url, status: res.status }, "receipt logo fetch returned non-2xx");
      return null;
    }
    const headerMime = res.headers.get("content-type")?.split(";")[0]?.trim();
    const extMime =
      url.match(/\.(png|jpg|jpeg|webp)(?:\?|$)/i)?.[1]?.toLowerCase() === "png"
        ? "image/png"
        : "image/jpeg";
    let mime = headerMime ?? extMime;
    if (mime === "image/webp") mime = "image/jpeg";
    if (mime !== "image/png" && mime !== "image/jpeg") {
      logger.warn({ url, mime }, "receipt logo MIME not supported");
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch (err) {
    logger.warn({ url, err }, "receipt logo fetch failed — rendering without it");
    return null;
  }
}

/// `RCPT-<first-8-of-payment-id>` — short hex token printed on the PDF.
/// P2 swap: per-tenant sequential `RCPT-2026-NNNN` mirroring invoice numbering.
export function receiptIdFor(paymentId: string): string {
  return `RCPT-${paymentId.replace(/-/g, "").slice(0, 8).toUpperCase()}`;
}

export async function renderReceiptPdf(data: ReceiptData): Promise<Buffer> {
  const logoDataUrl = await fetchLogoDataUrl(data.tenant.logoUrl);
  const tenant: ReceiptTenantBranding = { ...data.tenant, logoDataUrl };
  const invoice: ReceiptInvoiceRef = {
    number: data.invoice.number,
    currency: data.invoice.currency,
    customerSnapshot: data.invoice.customerSnapshot as CustomerSnapshot,
    totalCents: data.invoice.totalCents,
  };
  const payment: PaymentDTO = data.payment;
  return renderToBuffer(
    <PaymentReceiptPDF
      payment={payment}
      invoice={invoice}
      tenant={tenant}
      receiptId={receiptIdFor(payment.id)}
    />,
  );
}
