import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import bcrypt from "bcryptjs";
import request from "supertest";
import { createApp } from "../../../app.js";
import { rawPrisma } from "../../../shared/db-escape.js";
import { signAdminAccess, signAccess } from "../../../shared/jwt.js";
import { createWithOwner } from "../../tenants/repo.js";
import { rabbitConnection } from "../../../shared/events/RabbitConnection.js";
import {
  registerConsumer,
  clearRegisteredConsumers,
} from "../../../shared/events/topology.js";

const app = createApp();

async function seedPlatformToken(): Promise<string> {
  const hash = await bcrypt.hash("Admin1!Pass", 10);
  const row = await rawPrisma().platformAdmin.create({
    data: { email: "p@example.com", passwordHash: hash, name: "P" },
  });
  return signAdminAccess(row.id);
}

async function seedTenantToken(): Promise<string> {
  const t = await rawPrisma().$transaction((tx) =>
    createWithOwner(tx, {
      orgName: "Acme",
      email: "owner@example.com",
      password: "Aa1bcdefghij",
    }),
  );
  await rawPrisma().user.update({
    where: { id: t.userId },
    data: { isVerified: true, role: "OWNER" },
  });
  return signAccess({ sub: t.userId, tenantId: t.tenantId, role: "OWNER" });
}

/**
 * Stubbed channel that pretends to hold N DLQ messages. Each get() pops one
 * off until empty; nack(requeue:true) doesn't actually push them back since
 * the test just needs to assert the controller's response shape, not the
 * read-only-browse semantics (those are covered by the service contract).
 */
function makeChannelWith(messages: Array<{
  routingKey: string;
  payload: object;
  lastError: string;
  attempts: number;
}>) {
  const queue: Array<{
    fields: { routingKey: string };
    properties: { headers: Record<string, unknown>; messageId: string };
    content: Buffer;
  }> = messages.map((m, i) => ({
    fields: { routingKey: "q.audit-events.dlq" },
    properties: {
      headers: {
        "x-event-id": `evt-${i + 1}`,
        "x-attempts": String(m.attempts),
        "x-last-error": m.lastError,
        "x-original-routing-key": m.routingKey,
        "x-last-attempt-at": new Date().toISOString(),
      },
      messageId: `msg-${i + 1}`,
    },
    content: Buffer.from(JSON.stringify(m.payload)),
  }));
  return {
    get: vi.fn(async () => queue.shift() ?? false),
    nack: vi.fn(),
  };
}

beforeEach(() => {
  clearRegisteredConsumers();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearRegisteredConsumers();
});

describe("AC6 — GET /admin/dlq", () => {
  it("returns DLQ messages cross-consumer with payload + lastError", async () => {
    const token = await seedPlatformToken();
    registerConsumer("audit-events");
    vi.spyOn(rabbitConnection, "isReady").mockReturnValue(true);
    const channel = makeChannelWith([
      {
        routingKey: "invoice.sent",
        payload: { tenantId: "t1", invoiceId: "i1" },
        lastError: "DB connection lost",
        attempts: 3,
      },
      {
        routingKey: "invoice.sent",
        payload: { tenantId: "t1", invoiceId: "i2" },
        lastError: "permission denied",
        attempts: 3,
      },
    ]);
    vi.spyOn(rabbitConnection, "getConsumerChannel").mockReturnValue(
      channel as unknown as ReturnType<typeof rabbitConnection.getConsumerChannel>,
    );

    const res = await request(app)
      .get("/admin/dlq")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.total).toBe(2);
    expect(res.body.data.messages).toHaveLength(2);

    const msg = res.body.data.messages[0];
    expect(msg.consumer).toBe("audit-events");
    expect(msg.routingKey).toBe("invoice.sent");
    expect(msg.lastError).toBe("DB connection lost");
    expect(msg.attempts).toBe(3);
    expect(msg.payload.invoiceId).toBe("i1");

    // Read-only: every fetched message gets nack(requeue=true) so the queue
    // count is preserved.
    expect(channel.nack).toHaveBeenCalledTimes(2);
  });

  it("rabbit not ready → returns empty array (honest about can't-read)", async () => {
    const token = await seedPlatformToken();
    registerConsumer("audit-events");
    vi.spyOn(rabbitConnection, "isReady").mockReturnValue(false);

    const res = await request(app)
      .get("/admin/dlq")
      .set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.messages).toHaveLength(0);
  });

  it("non-platform tenant token → 401", async () => {
    const token = await seedTenantToken();
    const res = await request(app)
      .get("/admin/dlq")
      .set("Authorization", `Bearer ${token}`);
    // requirePlatformAdmin treats wrong-actor tokens as 401
    expect([401, 403]).toContain(res.status);
  });

  it("no auth → 401", async () => {
    const res = await request(app).get("/admin/dlq");
    expect(res.status).toBe(401);
  });
});
