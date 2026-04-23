import type { Request, Response } from "express";
import { created, ok } from "../../shared/response.js";
import * as service from "./service.js";
import * as checkout from "./stripe/checkout.js";
import { renderReceiptPdf, receiptIdFor } from "./pdf/renderer.js";

function ctx(req: Request) {
  const c = req.context!;
  return { userId: c.userId, tenantId: c.tenantId, role: c.role };
}

export async function record(req: Request, res: Response): Promise<void> {
  const result = await service.recordManual(
    ctx(req),
    req.params.id!,
    req.body,
  );
  created(res, {
    payment: result.payment,
    invoiceStatus: result.invoiceStatus,
    alreadyApplied: result.alreadyApplied,
  });
}

export async function list(req: Request, res: Response): Promise<void> {
  const rows = await service.listForInvoice(ctx(req), req.params.id!);
  ok(res, rows);
}

export async function paymentLink(req: Request, res: Response): Promise<void> {
  const url = await checkout.createForInvoice(ctx(req), req.params.id!);
  ok(res, { url });
}

export async function receipt(req: Request, res: Response): Promise<void> {
  const data = await service.getReceiptData(ctx(req), req.params.id!);
  const buf = await renderReceiptPdf(data);
  const rcpt = receiptIdFor(data.payment.id);
  res.setHeader("content-type", "application/pdf");
  res.setHeader(
    "content-disposition",
    `attachment; filename="${rcpt}.pdf"`,
  );
  res.setHeader("content-length", String(buf.length));
  res.end(buf);
}
