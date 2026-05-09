import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { createServer, type Server as HttpServer } from "node:http";
import { type AddressInfo } from "node:net";
import { io as ioClient, type Socket as ClientSocket } from "socket.io-client";
import bcrypt from "bcryptjs";
import { rawPrisma } from "../../shared/db-escape.js";
import { createWithOwner } from "../tenants/repo.js";
import { signAccess } from "../../shared/jwt.js";
import { memoryTransport } from "../../test/setup.js";
import { createApp } from "../../app.js";
import {
  _resetGatewayForTest,
  closeGateway,
  initGateway,
} from "../../shared/chat/gateway.js";
import * as service from "./service.js";
import type { PaymentReceivedPayload } from "../../shared/events/types.js";

/**
 * Story 13.1+13.2 — direct unit tests for `dispatchInvoicePaid` (the
 * consumer's per-event handler). Bypasses the broker entirely; we call the
 * dispatcher with a synthetic payload + eventId and assert the three
 * channels (in-app row, email outbox/transport, WS push).
 */

const app = createApp();
let httpServer: HttpServer;
let baseUrl: string;

beforeEach(async () => {
  _resetGatewayForTest();
  httpServer = createServer(app);
  initGateway(httpServer);
  await new Promise<void>((resolve) => {
    httpServer.listen(0, () => {
      baseUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`;
      resolve();
    });
  });
});

afterEach(async () => {
  await closeGateway();
  await new Promise<void>((resolve) => httpServer.close(() => resolve()));
  _resetGatewayForTest();
});

async function seedTenantWithRecipients() {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: `o-${Date.now()}-${Math.random()}@a.test`,
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true, role: "OWNER", name: "Alice" },
  });
  const passwordHash = await bcrypt.hash("Aa1bcdefghij", 4);
  const admin = await rawPrisma().user.create({
    data: {
      tenantId: t.tenantId,
      email: `admin-${Date.now()}-${Math.random()}@a.test`,
      passwordHash,
      role: "ADMIN",
      isVerified: true,
      name: "Bob",
    },
  });
  return {
    tenantId: t.tenantId,
    ownerId: t.userId,
    adminId: admin.id,
    ownerToken: signAccess({
      sub: t.userId,
      tenantId: t.tenantId,
      role: "OWNER",
    }),
  };
}

function payload(opts: {
  tenantId: string;
  invoiceId?: string;
  invoiceNumber?: string;
}): PaymentReceivedPayload {
  return {
    tenantId: opts.tenantId,
    paymentId: randomUUID(),
    invoiceId: opts.invoiceId ?? randomUUID(),
    invoiceNumber: opts.invoiceNumber ?? "INV-2026-0001",
    invoiceTotalCents: "150000",
    invoiceCurrency: "INR",
    customerName: "Acme Customer",
    paidAt: new Date().toISOString(),
  };
}

describe("Story 13.1+13.2 — notification-fanout consumer", () => {
  it("AC1: dispatchInvoicePaid → in-app rows + email + WS emit per recipient", async () => {
    const { tenantId, ownerId, adminId, ownerToken } =
      await seedTenantWithRecipients();
    memoryTransport.sent = [];

    // Connect a WS client as the OWNER to capture the notification:new push.
    const client: ClientSocket = ioClient(baseUrl, {
      auth: { token: ownerToken },
      transports: ["websocket"],
      reconnection: false,
      timeout: 3000,
    });
    await new Promise<void>((resolve, reject) => {
      client.on("connect", resolve);
      client.on("connect_error", reject);
    });

    const wsReceived = new Promise<{ id: string; userId: string; title: string }>(
      (resolve, reject) => {
        client.on("notification:new", (p) => resolve(p as never));
        setTimeout(() => reject(new Error("no notification:new")), 1500);
      },
    );

    const eventId = randomUUID();
    await service.dispatchInvoicePaid(payload({ tenantId }), eventId);

    // 2 in-app rows (owner + admin) tagged with this eventId.
    const rows = await rawPrisma().notification.findMany({
      where: { tenantId, eventId },
    });
    expect(rows).toHaveLength(2);
    const ids = rows.map((r) => r.userId).sort();
    expect(ids).toEqual([ownerId, adminId].sort());

    // 2 email transports invocations (memoryTransport from SyncEmailService).
    const emails = memoryTransport.sent.filter(
      (s) => s.template === "invoice-paid",
    );
    expect(emails).toHaveLength(2);

    // WS push reached the owner's connected socket.
    const evt = await wsReceived;
    expect(evt.userId).toBe(ownerId);
    expect(evt.title).toMatch(/Invoice .* paid/);

    client.disconnect();
  });

  it("opt-out: in-app disabled → no in-app row + no WS emit; email still fires", async () => {
    const { tenantId, ownerId, ownerToken } =
      await seedTenantWithRecipients();
    memoryTransport.sent = [];
    await rawPrisma().notificationPreference.create({
      data: {
        tenantId,
        userId: ownerId,
        eventType: "INVOICE_PAID",
        inAppEnabled: false,
      },
    });

    const client: ClientSocket = ioClient(baseUrl, {
      auth: { token: ownerToken },
      transports: ["websocket"],
      reconnection: false,
      timeout: 3000,
    });
    await new Promise<void>((resolve, reject) => {
      client.on("connect", resolve);
      client.on("connect_error", reject);
    });
    let ownerGotWs = false;
    client.on("notification:new", () => {
      ownerGotWs = true;
    });

    const eventId = randomUUID();
    await service.dispatchInvoicePaid(payload({ tenantId }), eventId);

    // Owner has no in-app row (opted out); admin does.
    const ownerRows = await rawPrisma().notification.findMany({
      where: { tenantId, userId: ownerId, eventId },
    });
    expect(ownerRows).toHaveLength(0);

    // Email still fired for both (only in-app was disabled).
    const emails = memoryTransport.sent.filter(
      (s) => s.template === "invoice-paid",
    );
    expect(emails).toHaveLength(2);

    // WS push: owner shouldn't receive one (no in-app row → nothing to push).
    await new Promise((r) => setTimeout(r, 200));
    expect(ownerGotWs).toBe(false);

    client.disconnect();
  });

  it("retry idempotency: dispatching the same eventId twice → no duplicate in-app rows", async () => {
    const { tenantId } = await seedTenantWithRecipients();
    memoryTransport.sent = [];
    const eventId = randomUUID();
    await service.dispatchInvoicePaid(payload({ tenantId }), eventId);
    // Second call with the same eventId — broker replay scenario.
    await service.dispatchInvoicePaid(payload({ tenantId }), eventId);

    const rows = await rawPrisma().notification.findMany({
      where: { tenantId, eventId },
    });
    // Still 2 (owner + admin), not 4.
    expect(rows).toHaveLength(2);
  });
});
