import type { Request, Response } from "express";
import { ok, created } from "../../shared/response.js";
import { paged } from "../../shared/paging.js";
import * as service from "./service.js";

export async function create(req: Request, res: Response): Promise<void> {
  const result = await service.create(req.context!, req.body);
  created(res, result);
}

export async function list(req: Request, res: Response): Promise<void> {
  const query = req.query as unknown as Parameters<typeof service.list>[1];
  const { rows, total } = await service.list(req.context!, query);
  paged(res, rows, total, { page: query.page, limit: query.limit });
}

export async function getOne(req: Request, res: Response): Promise<void> {
  const result = await service.byId(req.context!, req.params.id!);
  ok(res, result);
}

export async function update(req: Request, res: Response): Promise<void> {
  const result = await service.update(req.context!, req.params.id!, req.body);
  ok(res, result);
}

export async function remove(req: Request, res: Response): Promise<void> {
  await service.remove(req.context!, req.params.id!);
  res.status(204).send();
}

export async function pdf(req: Request, res: Response): Promise<void> {
  const { filename, buffer } = await service.renderPdf(req.context!, req.params.id!);
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${filename}"`);
  res.setHeader("Content-Length", buffer.length.toString());
  res.send(buffer);
}

// Story 11.4 — 202 Accepted: state transition committed, email side-effect
// queued for the EmailConsumer (renders PDF + delivers via SMTP). The DTO
// shape is unchanged; only the status code shifts to be honest about the
// async tail.
export async function send(req: Request, res: Response): Promise<void> {
  const result = await service.send(req.context!, req.params.id!);
  ok(res, result, undefined, 202);
}

export async function cancel(req: Request, res: Response): Promise<void> {
  const result = await service.cancel(req.context!, req.params.id!);
  ok(res, result);
}

// Story 8.4 — 202 Accepted because the email isn't delivered yet when we
// respond; the outbox worker takes over within ~2s.
export async function paymentReminder(req: Request, res: Response): Promise<void> {
  const result = await service.sendPaymentReminder(req.context!, req.params.id!);
  res.status(202).json({ success: true, data: result });
}
