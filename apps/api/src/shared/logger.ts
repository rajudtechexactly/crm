import pino from "pino";
import { config } from "./config.js";

export const logger = pino({
  level: config.env === "production" ? "info" : "debug",
  redact: { paths: ["req.headers.authorization", "req.headers.cookie", "*.password", "*.password_hash"], remove: true },
  transport:
    config.env === "development"
      ? { target: "pino-pretty", options: { colorize: true, translateTime: "SYS:HH:MM:ss" } }
      : undefined,
});
