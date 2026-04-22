import { parse as parseCsv } from "csv-parse/sync";
import {
  LEAD_STATUSES,
  type LeadImportResult,
  type LeadImportRowError,
  type LeadStatus,
} from "@crm/shared-types";
import { prisma } from "../../../shared/db.js";
import { AppError } from "../../../shared/errors.js";
import { MAX_CSV_ROWS } from "../../../shared/upload.js";

type Ctx = { userId: string; tenantId: string; role: string };

const STATUS_SET = new Set<LeadStatus>(LEAD_STATUSES);

type CsvRow = Record<string, string>;

type ValidatedRow = {
  name: string;
  email: string | null;
  phone: string | null;
  company: string | null;
  source: string | null;
  status: LeadStatus;
  assigneeId: string | null;
  notes: string | null;
};

function trimOrNull(v: string | undefined): string | null {
  if (v === undefined) return null;
  const t = v.trim();
  return t === "" ? null : t;
}

export async function importCsv(
  ctx: Ctx,
  buffer: Buffer,
): Promise<LeadImportResult> {
  let records: CsvRow[];
  try {
    records = parseCsv(buffer, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    }) as CsvRow[];
  } catch (e) {
    const msg = e instanceof Error ? e.message : "CSV could not be parsed";
    throw new AppError("CSV_PARSE_FAILED", 422, msg);
  }

  if (records.length > MAX_CSV_ROWS) {
    throw new AppError(
      "CSV_TOO_MANY_ROWS",
      422,
      `CSV exceeds the ${MAX_CSV_ROWS}-row limit`,
      undefined,
      { rowCount: records.length, max: MAX_CSV_ROWS },
    );
  }

  // One-shot member directory for assignee_email resolution. Cheaper than
  // round-tripping the DB per row, and bounded by tenant size.
  const members = await prisma().user.findMany({
    where: { tenantId: ctx.tenantId },
    select: { id: true, email: true },
  });
  const memberIdByEmail = new Map(
    members.map((m) => [m.email.toLowerCase(), m.id]),
  );

  const errors: LeadImportRowError[] = [];
  const validRows: ValidatedRow[] = [];

  records.forEach((rec, i) => {
    // CSV row indexing for humans: header is row 1, first data row is row 2.
    const row = i + 2;

    const name = (rec.name ?? "").trim();
    if (!name) {
      errors.push({ row, field: "name", message: "Name is required" });
      return;
    }
    if (name.length > 120) {
      errors.push({ row, field: "name", message: "Name is at most 120 characters" });
      return;
    }

    const emailRaw = trimOrNull(rec.email)?.toLowerCase() ?? null;
    if (emailRaw && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(emailRaw)) {
      errors.push({ row, field: "email", message: "Invalid email" });
      return;
    }

    const statusRaw = trimOrNull(rec.status)?.toUpperCase();
    let status: LeadStatus = "NEW";
    if (statusRaw) {
      if (!STATUS_SET.has(statusRaw as LeadStatus)) {
        errors.push({
          row,
          field: "status",
          message: `Invalid status — must be one of ${LEAD_STATUSES.join(", ")}`,
        });
        return;
      }
      status = statusRaw as LeadStatus;
    }

    let assigneeId: string | null = null;
    const assigneeEmailRaw = trimOrNull(rec.assignee_email)?.toLowerCase();
    if (assigneeEmailRaw) {
      const found = memberIdByEmail.get(assigneeEmailRaw);
      if (!found) {
        errors.push({
          row,
          field: "assignee_email",
          message: "Assignee not found in this workspace",
        });
        return;
      }
      assigneeId = found;
    }

    validRows.push({
      name,
      email: emailRaw,
      phone: trimOrNull(rec.phone),
      company: trimOrNull(rec.company),
      source: trimOrNull(rec.source),
      status,
      assigneeId,
      notes: trimOrNull(rec.notes),
    });
  });

  if (validRows.length > 0) {
    // `tenantId` is auto-stamped by the Prisma extension via the ALS context.
    await prisma().lead.createMany({
      data: validRows.map((r) => ({
        ...r,
        createdByUserId: ctx.userId,
      })) as never,
    });
  }

  return {
    totalRows: records.length,
    inserted: validRows.length,
    errors,
  };
}
