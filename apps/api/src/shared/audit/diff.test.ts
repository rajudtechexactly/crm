import { describe, expect, it } from "vitest";
import { computeDiff, jsonSafe } from "./diff.js";

describe("computeDiff", () => {
  it("returns empty diff when no listed fields changed", () => {
    expect(
      computeDiff(
        { a: 1, b: "x", c: { nested: true } },
        { a: 1, b: "x", c: { nested: true } },
        ["a", "b", "c"],
      ),
    ).toEqual({});
  });

  it("includes only fields that actually changed", () => {
    const result = computeDiff(
      { name: "Acme", email: "a@x", phone: null },
      { name: "Acme Corp", email: "a@x", phone: "+91…" },
      ["name", "email", "phone"],
    );
    expect(result).toEqual({
      name: { from: "Acme", to: "Acme Corp" },
      phone: { from: null, to: "+91…" },
    });
    expect(result.email).toBeUndefined();
  });

  it("BigInt + Date are JSON-safe (stringified / ISO) in the diff payload", () => {
    const before = { totalCents: 100_000n, sentAt: new Date("2026-04-22T00:00:00Z") };
    const after = { totalCents: 118_000n, sentAt: new Date("2026-04-23T00:00:00Z") };
    const result = computeDiff(before, after, ["totalCents", "sentAt"]);
    expect(result.totalCents).toEqual({ from: "100000", to: "118000" });
    expect(result.sentAt).toEqual({
      from: "2026-04-22T00:00:00.000Z",
      to: "2026-04-23T00:00:00.000Z",
    });
  });
});

describe("jsonSafe", () => {
  it("recursively serializes BigInt and Date inside nested structures", () => {
    expect(
      jsonSafe({ amounts: [1n, 2n], meta: { paidAt: new Date("2026-01-01T00:00:00Z") } }),
    ).toEqual({
      amounts: ["1", "2"],
      meta: { paidAt: "2026-01-01T00:00:00.000Z" },
    });
  });
});
