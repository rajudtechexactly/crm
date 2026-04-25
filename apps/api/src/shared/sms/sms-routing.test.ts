import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  IndianAwareSmsTransport,
  type SmsTransport,
} from "./SmsTransport.js";
import { logger } from "../logger.js";

// Story 9.3 — AC1 + AC2. The wrapper enforces E.164 input and logs `warn` on
// non-+91 numbers (international Twilio sends cost more — ops needs the
// signal). Inner transport is stubbed so this file doesn't touch real HTTP.

function stubInner(): SmsTransport & { send: ReturnType<typeof vi.fn> } {
  const send = vi.fn().mockResolvedValue({ providerId: "stub-id" });
  return { send } as SmsTransport & { send: ReturnType<typeof vi.fn> };
}

describe("IndianAwareSmsTransport — warn on non-Indian numbers", () => {
  let inner: ReturnType<typeof stubInner>;
  let wrapped: IndianAwareSmsTransport;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    inner = stubInner();
    wrapped = new IndianAwareSmsTransport(inner);
    warnSpy = vi.spyOn(logger, "warn").mockImplementation(() => logger);
  });
  afterEach(() => {
    warnSpy.mockRestore();
  });

  it("AC1: +91 number → inner transport called, no warn", async () => {
    const r = await wrapped.send("invoice-sent", "+919876543210", {
      tenantName: "Acme",
      invoiceNumber: "INV-2026-0001",
      totalFormatted: "₹100",
      paymentUrl: "https://x",
    });
    expect(inner.send).toHaveBeenCalledTimes(1);
    expect(r.providerId).toBe("stub-id");
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("AC2: non-+91 number → warn logged, inner transport still called", async () => {
    const r = await wrapped.send("invoice-sent", "+14155550123", {
      tenantName: "Acme",
      invoiceNumber: "INV-2026-0001",
      totalFormatted: "$10",
      paymentUrl: "https://x",
    });
    expect(inner.send).toHaveBeenCalledTimes(1);
    expect(r.providerId).toBe("stub-id");
    expect(warnSpy).toHaveBeenCalledTimes(1);
    const warnArg = warnSpy.mock.calls[0]![0] as { to: string };
    expect(warnArg.to).toBe("+14155550123");
  });

  it("rejects non-E.164 input — inner transport not called", async () => {
    for (const bad of ["9876543210", "+12", "", "+1-415-555-0123"]) {
      await expect(
        wrapped.send("invoice-sent", bad, {
          tenantName: "Acme",
          invoiceNumber: "INV-2026-0001",
          totalFormatted: "₹100",
          paymentUrl: "https://x",
        }),
      ).rejects.toMatchObject({ code: "INVALID_PHONE", statusCode: 400 });
    }
    expect(inner.send).not.toHaveBeenCalled();
  });

  it("propagates inner errors unchanged (worker handles retry)", async () => {
    inner.send.mockRejectedValueOnce(new Error("twilio-down"));
    await expect(
      wrapped.send("invoice-sent", "+447700900000", {
        tenantName: "Acme",
        invoiceNumber: "INV-2026-0001",
        totalFormatted: "£10",
        paymentUrl: "https://x",
      }),
    ).rejects.toThrow("twilio-down");
  });
});
