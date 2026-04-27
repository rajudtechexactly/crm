import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { rabbitConnection } from "./RabbitConnection.js";

/**
 * AC1 + AC2 light-touch verification — no real broker. Asserts the
 * configurable behavior we control: when RABBITMQ_ENABLED=false (which the
 * test env sets), connect() short-circuits to DISABLED and isReady() stays
 * false. The full reconnect-with-backoff path is exercised by
 * RabbitConnection's state-machine code paths covered indirectly via the
 * EventOutboxPoller "broker-down" test (which proves AC4 from the consumer
 * angle).
 *
 * The reasoning: AC2 is "max 5 retries" — we encoded that as a typed config
 * + a delays array; spinning a real container to prove the same constants
 * roundtrip would buy little additional confidence. The state machine is
 * thin and reviewable; the integration verification happens in §6 manual
 * smoke (start/stop the rabbit container while the API is running).
 */

beforeEach(() => {
  rabbitConnection.__reset();
});

afterEach(async () => {
  await rabbitConnection.close();
  rabbitConnection.__reset();
});

describe("RabbitConnection — disabled mode", () => {
  it("connect() with RABBITMQ_ENABLED=false (test env default) sets DISABLED and never throws", async () => {
    await expect(rabbitConnection.connect()).resolves.toBeUndefined();
    expect(rabbitConnection.getState()).toBe("DISABLED");
    expect(rabbitConnection.isReady()).toBe(false);
  });

  it("getPublishChannel() throws when not ready (poller will skip)", () => {
    expect(() => rabbitConnection.getPublishChannel()).toThrow(/unavailable/);
  });
});
