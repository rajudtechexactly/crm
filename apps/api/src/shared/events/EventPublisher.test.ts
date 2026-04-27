import { describe, it, expect } from "vitest";
import { rawPrisma } from "../db-escape.js";
import { eventPublisher } from "./EventPublisher.js";

describe("EventPublisher — transactional outbox", () => {
  it("publish() inside a tx writes one event_outbox row with the right routing key + payload", async () => {
    const db = rawPrisma();
    await db.$transaction(async (tx) => {
      const out = await eventPublisher().publish(
        "invoice.sent",
        {
          tenantId: "00000000-0000-0000-0000-000000000001",
          invoiceId: "00000000-0000-0000-0000-000000000099",
          invoiceNumber: "INV-2026-0001",
        },
        { client: tx as never },
      );
      expect(out.id).toBeTruthy();
    });

    const rows = await db.eventOutbox.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.routingKey).toBe("invoice.sent");
    expect(rows[0]!.status).toBe("PENDING");
    const payload = rows[0]!.payload as Record<string, unknown>;
    expect(payload.invoiceId).toBe("00000000-0000-0000-0000-000000000099");
    expect(payload.invoiceNumber).toBe("INV-2026-0001");
  });

  it("rolls back the outbox row when the surrounding tx throws (atomicity)", async () => {
    const db = rawPrisma();
    await expect(
      db.$transaction(async (tx) => {
        await eventPublisher().publish(
          "invoice.sent",
          { tenantId: "00000000-0000-0000-0000-000000000001", invoiceId: "x" },
          { client: tx as never },
        );
        throw new Error("force rollback");
      }),
    ).rejects.toThrow("force rollback");

    const rows = await db.eventOutbox.findMany();
    expect(rows).toHaveLength(0);
  });

  it("falls back to rawPrisma() when no client is provided", async () => {
    await eventPublisher().publish("invoice.sent", { tenantId: "t", invoiceId: "i" });
    const rows = await rawPrisma().eventOutbox.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]!.routingKey).toBe("invoice.sent");
  });
});
