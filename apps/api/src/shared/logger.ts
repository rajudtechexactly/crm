import pino from "pino";
import { config } from "./config.js";

export const logger = pino({
  level: config.logLevel,
  // Explicit `err` serializer so any `logger.X({ err, ... })` call lands the
  // full stack trace in the JSON payload. Auto-detection works because the
  // field is named `err`, but locking it in config keeps a future rename
  // (e.g. `error: ...`) from silently dropping the stack.
  serializers: { err: pino.stdSerializers.err },
  redact: {
    paths: [
      "req.headers.authorization",
      "req.headers.cookie",
      "*.password",
      "*.password_hash",
    ],
    remove: true,
  },
  transport:
    config.env === "development"
      ? { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:HH:MM:ss" } }
      : undefined,
});
