import { rawPrisma } from "../../shared/db-escape.js";

/**
 * Atomically allocate the next invoice number for `(tenantId, year)`.
 *
 * Single SQL statement — `INSERT ... ON CONFLICT DO UPDATE ... RETURNING` —
 * gives us collision-free generation without a row lock or a serializable tx:
 * the counter row is created on first use (`last_seq = 1`) and bumped in place
 * on subsequent calls. Postgres serializes these per-key, so 25 concurrent
 * inserters get 25 distinct sequence numbers without any application-level
 * coordination.
 *
 * Format: `INV-YYYY-NNNN` (4-digit zero-pad). Counter is per-tenant-per-year
 * so 2027 starts back at 0001 cleanly without us having to reset anything.
 */
export async function nextInvoiceNumber(
  tenantId: string,
  year: number,
): Promise<{ number: string; seq: number }> {
  const rows = await rawPrisma().$queryRaw<Array<{ last_seq: number }>>`
    INSERT INTO invoice_counters (tenant_id, year, last_seq, updated_at)
    VALUES (${tenantId}::uuid, ${year}, 1, NOW())
    ON CONFLICT (tenant_id, year)
    DO UPDATE SET
      last_seq = invoice_counters.last_seq + 1,
      updated_at = NOW()
    RETURNING last_seq
  `;
  const seq = rows[0]!.last_seq;
  const number = `INV-${year}-${String(seq).padStart(4, "0")}`;
  return { number, seq };
}
