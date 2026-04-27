import amqp, {
  type ChannelModel,
  type ConfirmChannel,
  type Channel,
} from "amqplib";
import { config } from "../config.js";
import { logger } from "../logger.js";
import { EVENT_EXCHANGE, RETRY_EXCHANGE } from "./topology.js";

/**
 * Story 11.1+11.2+11.3 — explicit-state-machine connection manager.
 *
 * Why not amqp-connection-manager: smaller surface, the reconnect policy stays
 * in OUR code so AC2 ("max 5 retries with backoff") is auditable. We pay
 * ~50 lines of state machine in exchange for not depending on a wrapper that
 * hides channel-pool details our tests need to assert.
 *
 * State transitions:
 *   IDLE       --connect()-->            CONNECTING
 *   CONNECTING --tcp open + topology-->  READY
 *   CONNECTING --tcp fail-->             RECONNECTING (or STOPPED if max hit)
 *   READY      --connection close-->     RECONNECTING
 *   RECONNECTING --backoff exhausted-->  STOPPED  (operator must intervene)
 *   any        --close()-->              STOPPED
 *
 * Boot does NOT throw if the broker is unreachable on the first attempt — the
 * reconnect loop kicks in, and meanwhile the EventOutboxPoller observes
 * `isReady() === false` and skips ticks. Rows accumulate as PENDING and drain
 * when the broker comes back. Coupling the API's liveness to the broker's
 * liveness would defeat the loose-coupling the bus is supposed to provide.
 */

type State =
  | "IDLE"
  | "CONNECTING"
  | "READY"
  | "RECONNECTING"
  | "STOPPED"
  | "DISABLED";

type Listener = () => void | Promise<void>;

const RECONNECT_DELAYS_MS = [1_000, 2_000, 4_000, 8_000, 16_000];

class RabbitConnectionImpl {
  private state: State = "IDLE";
  private connection: ChannelModel | null = null;
  private publishChannel: ConfirmChannel | null = null;
  private consumerChannels: Channel[] = [];
  private reconnectAttempt = 0;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private readyListeners: Listener[] = [];
  private closeListeners: Listener[] = [];

  isReady(): boolean {
    return this.state === "READY";
  }

  getState(): State {
    return this.state;
  }

  /** Resolves when topology is asserted and channels are open. */
  async connect(): Promise<void> {
    if (!config.rabbitmq.enabled) {
      this.state = "DISABLED";
      logger.info({}, "rabbitmq disabled (RABBITMQ_ENABLED=false)");
      return;
    }
    if (this.state === "READY" || this.state === "CONNECTING") return;
    this.state = "CONNECTING";
    try {
      await this.openAndAssert();
      this.state = "READY";
      this.reconnectAttempt = 0;
      logger.info(
        { url: maskUrl(config.rabbitmq.url) },
        "rabbit connected pool=" + (1 + this.consumerChannels.length),
      );
      // Re-fire ready listeners (consumer base classes re-attach their consumes)
      for (const l of this.readyListeners) {
        try {
          await l();
        } catch (err) {
          logger.error({ err }, "rabbit ready-listener threw");
        }
      }
    } catch (err) {
      logger.warn({ err }, "rabbit initial connect failed; scheduling retry");
      this.scheduleReconnect();
    }
  }

  /**
   * Open the TCP connection, assert the two exchanges (idempotent), create
   * the channel pool. Wires `error` + `close` listeners that trigger the
   * reconnect loop.
   */
  private async openAndAssert(): Promise<void> {
    const conn = await amqp.connect(config.rabbitmq.url);
    conn.on("error", (err) => {
      logger.warn({ err: err.message }, "rabbit connection error");
    });
    conn.on("close", () => {
      if (this.state === "STOPPED" || this.state === "DISABLED") return;
      logger.warn({}, "rabbit connection closed; scheduling reconnect");
      this.cleanup();
      this.scheduleReconnect();
    });

    const publishChannel = await conn.createConfirmChannel();
    await publishChannel.assertExchange(EVENT_EXCHANGE, "topic", {
      durable: true,
    });
    await publishChannel.assertExchange(RETRY_EXCHANGE, "topic", {
      durable: true,
    });

    // Pool of consumer channels (separate from the confirm one so consumer
    // ack/nack doesn't share a channel with publish-confirms).
    const consumerChannels: Channel[] = [];
    for (let i = 0; i < 3; i++) {
      consumerChannels.push(await conn.createChannel());
    }

    this.connection = conn;
    this.publishChannel = publishChannel;
    this.consumerChannels = consumerChannels;
  }

  private cleanup(): void {
    this.publishChannel = null;
    this.consumerChannels = [];
    this.connection = null;
    if (this.state === "READY") this.state = "RECONNECTING";
    for (const l of this.closeListeners) {
      try {
        void l();
      } catch (err) {
        logger.error({ err }, "rabbit close-listener threw");
      }
    }
  }

  private scheduleReconnect(): void {
    if (this.state === "STOPPED" || this.state === "DISABLED") return;
    if (this.reconnectAttempt >= config.rabbitmq.reconnectMaxAttempts) {
      this.state = "STOPPED";
      logger.error(
        { attempts: this.reconnectAttempt },
        "rabbit reconnect exhausted; manual intervention required",
      );
      return;
    }
    const delay =
      RECONNECT_DELAYS_MS[
        Math.min(this.reconnectAttempt, RECONNECT_DELAYS_MS.length - 1)
      ];
    this.state = "RECONNECTING";
    this.reconnectAttempt++;
    logger.info(
      { attempt: this.reconnectAttempt, delayMs: delay },
      "rabbit reconnect scheduled",
    );
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.state = "CONNECTING";
      this.openAndAssert()
        .then(() => {
          this.state = "READY";
          this.reconnectAttempt = 0;
          logger.info({}, "rabbit reconnected");
          for (const l of this.readyListeners) {
            try {
              void l();
            } catch (err) {
              logger.error({ err }, "rabbit ready-listener threw");
            }
          }
        })
        .catch((err) => {
          logger.warn({ err: err.message }, "rabbit reconnect attempt failed");
          this.scheduleReconnect();
        });
    }, delay);
    this.reconnectTimer.unref?.();
  }

  getPublishChannel(): ConfirmChannel {
    if (!this.publishChannel) {
      throw new Error("rabbit publish channel unavailable (state=" + this.state + ")");
    }
    return this.publishChannel;
  }

  /**
   * Round-robin one channel out of the pool. Same channel may serve multiple
   * consumers — RabbitMQ supports concurrent consumes on a single channel.
   * We rotate so the prefetch budget is roughly balanced.
   */
  private nextConsumerChannelIdx = 0;
  getConsumerChannel(): Channel {
    if (this.consumerChannels.length === 0) {
      throw new Error("rabbit consumer channels unavailable (state=" + this.state + ")");
    }
    const ch = this.consumerChannels[this.nextConsumerChannelIdx];
    this.nextConsumerChannelIdx =
      (this.nextConsumerChannelIdx + 1) % this.consumerChannels.length;
    return ch;
  }

  onReady(listener: Listener): void {
    this.readyListeners.push(listener);
  }

  onClose(listener: Listener): void {
    this.closeListeners.push(listener);
  }

  async close(): Promise<void> {
    this.state = "STOPPED";
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    const conn = this.connection;
    this.cleanup();
    if (conn) {
      try {
        await conn.close();
      } catch (err) {
        logger.warn({ err }, "rabbit close errored");
      }
    }
  }

  /** Test-only — reset the singleton between vitest cases. */
  __reset(): void {
    this.state = "IDLE";
    this.connection = null;
    this.publishChannel = null;
    this.consumerChannels = [];
    this.reconnectAttempt = 0;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.readyListeners = [];
    this.closeListeners = [];
  }
}

function maskUrl(url: string): string {
  return url.replace(/\/\/[^:]+:[^@]+@/, "//***:***@");
}

export const rabbitConnection = new RabbitConnectionImpl();
