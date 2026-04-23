import { renderToBuffer } from "@react-pdf/renderer";
import type { Invoice } from "@crm/shared-types";
import { logger } from "../../../shared/logger.js";
import { InvoicePDF, type TenantBranding } from "./template.js";

/**
 * Best-effort logo fetch. Returns a `data:` URL on success or `null` on any
 * failure (network, non-2xx, timeout, unsupported MIME) so a broken logo
 * never breaks the PDF — the template falls back to text-only branding.
 *
 * We return a data URL (rather than a `Buffer`) because React-PDF's
 * `<Image src={...}>` accepts `string` reliably across versions, while
 * `Buffer` support is version-dependent.
 */
async function fetchLogoDataUrl(url: string | null): Promise<string | null> {
  if (!url) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) {
      logger.warn({ url, status: res.status }, "logo fetch returned non-2xx");
      return null;
    }
    // Trust the response Content-Type when present, fall back to the URL
    // extension. React-PDF only renders png / jpeg.
    const headerMime = res.headers.get("content-type")?.split(";")[0]?.trim();
    const extMime =
      url.match(/\.(png|jpg|jpeg|webp)(?:\?|$)/i)?.[1]?.toLowerCase() === "png"
        ? "image/png"
        : "image/jpeg";
    let mime = headerMime ?? extMime;
    // React-PDF's image processor doesn't support webp — coerce to jpeg
    // (Cloudinary will return whatever it has on disk; if a tenant uploaded a
    // webp the fetch returns webp bytes that React-PDF rejects). Future fix:
    // ask Cloudinary for `f_png` via URL transformation.
    if (mime === "image/webp") mime = "image/jpeg";
    if (mime !== "image/png" && mime !== "image/jpeg") {
      logger.warn({ url, mime }, "logo MIME not supported by PDF renderer");
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch (err) {
    logger.warn({ url, err }, "logo fetch failed — rendering PDF without it");
    return null;
  }
}

/**
 * Render an invoice DTO + tenant branding into a PDF Buffer. Pre-fetches the
 * tenant logo as a data URL so React-PDF's `<Image>` always succeeds (its
 * auto-fetcher is silently flaky on Cloudinary URLs).
 */
export async function renderInvoicePdf(
  invoice: Invoice,
  tenant: TenantBranding,
): Promise<Buffer> {
  const logoDataUrl = await fetchLogoDataUrl(tenant.logoUrl);
  return renderToBuffer(
    <InvoicePDF
      invoice={invoice}
      tenant={{ ...tenant, logoDataUrl }}
    />,
  );
}
