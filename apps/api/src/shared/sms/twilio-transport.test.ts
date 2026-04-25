import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TwilioTransport } from "./SmsTransport.js";
import { config } from "../config.js";

// Story 9.3 — TwilioTransport HTTP shape. Stubs `globalThis.fetch`.

const ORIG_SID = config.sms.twilio.accountSid;
const ORIG_TOK = config.sms.twilio.authToken;
const ORIG_FROM = config.sms.twilio.fromNumber;

beforeEach(() => {
  (config.sms.twilio as { accountSid: string }).accountSid = "ACxxxx";
  (config.sms.twilio as { authToken: string }).authToken = "twilio-secret";
  (config.sms.twilio as { fromNumber: string }).fromNumber = "+15555550100";
});
afterEach(() => {
  (config.sms.twilio as { accountSid: string }).accountSid = ORIG_SID;
  (config.sms.twilio as { authToken: string }).authToken = ORIG_TOK;
  (config.sms.twilio as { fromNumber: string }).fromNumber = ORIG_FROM;
  vi.unstubAllGlobals();
});

describe("TwilioTransport.send", () => {
  it("posts to the Messages resource with basic auth and form body", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ sid: "SM-msg-id" }), { status: 201 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const t = new TwilioTransport();
    const r = await t.send("invoice-sent", "+14155550123", {
      tenantName: "Acme",
      invoiceNumber: "INV-2026-0001",
      totalFormatted: "$10.00",
      paymentUrl: "https://stripe.test/cs_xxx",
    });

    expect(r.providerId).toBe("SM-msg-id");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]! as [string, RequestInit];
    expect(url).toBe(
      "https://api.twilio.com/2010-04-01/Accounts/ACxxxx/Messages.json",
    );
    expect(init.method).toBe("POST");
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(
      `Basic ${Buffer.from("ACxxxx:twilio-secret").toString("base64")}`,
    );
    expect(headers["Content-Type"]).toBe("application/x-www-form-urlencoded");
    const body = new URLSearchParams(init.body as string);
    expect(body.get("To")).toBe("+14155550123");
    expect(body.get("From")).toBe("+15555550100");
    expect(body.get("Body")).toContain("Acme:");
    expect(body.get("Body")).toContain("INV-2026-0001");
    expect(body.get("Body")).toContain("https://stripe.test/cs_xxx");
  });

  it("throws when Twilio returns non-2xx", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response("invalid 'To'", { status: 400 }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const t = new TwilioTransport();
    await expect(
      t.send("invoice-sent", "+1XXX", {
        tenantName: "Acme",
        invoiceNumber: "INV-2026-0001",
        totalFormatted: "$10",
        paymentUrl: "https://x",
      }),
    ).rejects.toThrow(/Twilio send failed: HTTP 400 invalid 'To'/);
  });
});
