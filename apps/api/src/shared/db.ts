import { PrismaClient } from "@crm/db";
import { config } from "./config.js";

let _prisma: PrismaClient | null = null;

export function prisma(): PrismaClient {
  if (_prisma) return _prisma;
  _prisma = new PrismaClient({
    log:
      config.env === "development"
        ? [{ emit: "event", level: "query" }, "warn", "error"]
        : ["error"],
    datasources: { db: { url: config.databaseUrl } },
  });
  return _prisma;
}

export async function closeDb(): Promise<void> {
  if (_prisma) {
    await _prisma.$disconnect();
    _prisma = null;
  }
}

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
