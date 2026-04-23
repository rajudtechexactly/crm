import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  Document,
  Font,
  Image,
  Page,
  StyleSheet,
  Text,
  View,
} from "@react-pdf/renderer";
import { stateNameForCode } from "@crm/shared-types";
import type { CustomerSnapshot, Invoice } from "@crm/shared-types";

// Default PDF fonts (Helvetica/Times/Courier) only ship Latin-1 glyphs — they
// can't render `₹` and other Indic characters. Bundle a Unicode-aware font
// (Noto Sans, ships in this directory as a TTF) so currency + names render.
const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "fonts");
Font.register({
  family: "Noto Sans",
  fonts: [
    { src: path.join(FONT_DIR, "NotoSans-Regular.ttf") },
    { src: path.join(FONT_DIR, "NotoSans-Bold.ttf"), fontWeight: "bold" },
  ],
});
// React-PDF's default hyphenation can break long words (URLs, GSTINs)
// awkwardly across lines — disable globally.
Font.registerHyphenationCallback((word) => [word]);

/**
 * Tenant fields the PDF needs. Kept as a narrow shape so the renderer can
 * pass either a Prisma row or a hand-built fixture in tests without coupling
 * to the full Tenant model. `logoDataUrl` is the pre-fetched logo bytes
 * encoded as a `data:` URL — we resolve it in the renderer rather than
 * relying on React-PDF's `<Image src=URL>` auto-fetch, which is silently
 * flaky behind some Cloudinary/CDN configurations.
 */
export type TenantBranding = {
  name: string;
  gstin: string | null;
  address: string | null;
  logoUrl: string | null;
  logoDataUrl?: string | null;
};

const STATUS_COLORS: Record<string, string> = {
  DRAFT: "#475569",
  SENT: "#1d4ed8",
  PAID: "#047857",
  CANCELLED: "#be123c",
  OVERDUE: "#b45309",
};

function formatRupees(cents: number, currency = "INR"): string {
  const value = cents / 100;
  try {
    return new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency,
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

const styles = StyleSheet.create({
  page: { padding: 40, fontSize: 10, fontFamily: "Noto Sans", color: "#0f172a" },
  header: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 24,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
  },
  brandBlock: { flexDirection: "row", gap: 12, alignItems: "center" },
  logo: { width: 48, height: 48, objectFit: "contain" },
  tenantName: { fontSize: 14, fontWeight: "bold", color: "#0f172a" },
  muted: { color: "#64748b", fontSize: 9 },
  invoiceMeta: { alignItems: "flex-end" },
  invoiceTitle: { fontSize: 22, fontWeight: "bold", color: "#0f172a", marginBottom: 4 },
  invoiceNumber: { fontSize: 11, fontWeight: "bold", color: "#1e293b" },
  statusPill: {
    marginTop: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
    fontSize: 9,
    fontWeight: "bold",
    color: "#ffffff",
    borderRadius: 4,
    textTransform: "uppercase",
  },
  twoCol: { flexDirection: "row", justifyContent: "space-between", marginBottom: 24 },
  col: { flex: 1, paddingRight: 16 },
  label: {
    fontSize: 8,
    fontWeight: "bold",
    textTransform: "uppercase",
    color: "#64748b",
    marginBottom: 4,
    letterSpacing: 0.5,
  },
  value: { fontSize: 10, color: "#0f172a", marginBottom: 2 },
  table: { borderWidth: 1, borderColor: "#e2e8f0", borderRadius: 4, marginBottom: 16 },
  tableHeader: {
    flexDirection: "row",
    backgroundColor: "#f8fafc",
    borderBottomWidth: 1,
    borderBottomColor: "#e2e8f0",
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  tableRow: {
    flexDirection: "row",
    borderBottomWidth: 1,
    borderBottomColor: "#f1f5f9",
    paddingVertical: 6,
    paddingHorizontal: 8,
  },
  th: { fontSize: 8, fontWeight: "bold", color: "#475569", textTransform: "uppercase" },
  td: { fontSize: 9, color: "#0f172a" },
  colDesc: { flex: 4 },
  colQty: { flex: 1, textAlign: "right" },
  colUnit: { flex: 1.5, textAlign: "right" },
  colTax: { flex: 1, textAlign: "right" },
  colTotal: { flex: 1.5, textAlign: "right" },
  totalsBox: {
    alignSelf: "flex-end",
    width: 240,
    marginTop: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: "#e2e8f0",
    borderRadius: 4,
  },
  totalsRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 2,
    fontSize: 10,
    color: "#475569",
  },
  totalsGrand: {
    flexDirection: "row",
    justifyContent: "space-between",
    paddingTop: 8,
    marginTop: 4,
    borderTopWidth: 1,
    borderTopColor: "#cbd5e1",
    fontSize: 12,
    fontWeight: "bold",
    color: "#0f172a",
  },
  footer: { marginTop: 24, fontSize: 9, color: "#64748b", lineHeight: 1.4 },
  taxTypeBadge: {
    marginTop: 6,
    paddingHorizontal: 6,
    paddingVertical: 2,
    fontSize: 7,
    color: "#475569",
    backgroundColor: "#f1f5f9",
    borderRadius: 3,
    alignSelf: "flex-start",
    textTransform: "uppercase",
  },
});

type Props = { invoice: Invoice; tenant: TenantBranding };

export function InvoicePDF({ invoice, tenant }: Props) {
  const customer = invoice.customerSnapshot as CustomerSnapshot;
  const statusColor = STATUS_COLORS[invoice.status] ?? "#475569";
  const isIntra = invoice.taxType === "INTRA_STATE";
  const customerStateName =
    stateNameForCode(invoice.customerStateCode) ?? invoice.customerStateCode ?? "—";
  const tenantStateName =
    stateNameForCode(invoice.tenantStateCode) ?? invoice.tenantStateCode;

  return (
    <Document title={`Invoice ${invoice.number}`}>
      <Page size="A4" style={styles.page}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.brandBlock}>
            {tenant.logoDataUrl ? (
              <Image src={tenant.logoDataUrl} style={styles.logo} />
            ) : null}
            <View>
              <Text style={styles.tenantName}>{tenant.name}</Text>
              {tenant.gstin ? (
                <Text style={styles.muted}>GSTIN: {tenant.gstin}</Text>
              ) : null}
              {tenant.address ? (
                <Text style={styles.muted}>{tenant.address}</Text>
              ) : null}
            </View>
          </View>
          <View style={styles.invoiceMeta}>
            <Text style={styles.invoiceTitle}>INVOICE</Text>
            <Text style={styles.invoiceNumber}>{invoice.number}</Text>
            <Text
              style={{ ...styles.statusPill, backgroundColor: statusColor }}
            >
              {invoice.status}
            </Text>
          </View>
        </View>

        {/* Customer + dates */}
        <View style={styles.twoCol}>
          <View style={styles.col}>
            <Text style={styles.label}>Bill to</Text>
            <Text style={{ ...styles.value, fontWeight: "bold" }}>
              {customer.name}
            </Text>
            {customer.address ? (
              <Text style={styles.value}>{customer.address}</Text>
            ) : null}
            {customer.email ? (
              <Text style={styles.muted}>{customer.email}</Text>
            ) : null}
            {customer.gstin ? (
              <Text style={styles.muted}>GSTIN: {customer.gstin}</Text>
            ) : null}
            <Text style={styles.taxTypeBadge}>
              {isIntra
                ? `Intra-state · ${tenantStateName}`
                : `Inter-state · ${tenantStateName} → ${customerStateName}`}
            </Text>
          </View>
          <View style={styles.col}>
            <Text style={styles.label}>Issue date</Text>
            <Text style={styles.value}>{formatDate(invoice.issueDate)}</Text>
            <Text style={{ ...styles.label, marginTop: 8 }}>Due date</Text>
            <Text style={styles.value}>{formatDate(invoice.dueDate)}</Text>
          </View>
        </View>

        {/* Lines */}
        <View style={styles.table}>
          <View style={styles.tableHeader}>
            <Text style={{ ...styles.th, ...styles.colDesc }}>Description</Text>
            <Text style={{ ...styles.th, ...styles.colQty }}>Qty</Text>
            <Text style={{ ...styles.th, ...styles.colUnit }}>Unit</Text>
            <Text style={{ ...styles.th, ...styles.colTax }}>Tax %</Text>
            <Text style={{ ...styles.th, ...styles.colTotal }}>Line total</Text>
          </View>
          {invoice.lines.map((l) => (
            <View key={l.id} style={styles.tableRow}>
              <Text style={{ ...styles.td, ...styles.colDesc }}>{l.description}</Text>
              <Text style={{ ...styles.td, ...styles.colQty }}>{l.quantity}</Text>
              <Text style={{ ...styles.td, ...styles.colUnit }}>
                {formatRupees(l.unitPriceCents, invoice.currency)}
              </Text>
              <Text style={{ ...styles.td, ...styles.colTax }}>
                {l.taxRatePercent}%
              </Text>
              <Text style={{ ...styles.td, ...styles.colTotal }}>
                {formatRupees(l.lineTotalCents, invoice.currency)}
              </Text>
            </View>
          ))}
        </View>

        {/* Totals */}
        <View style={styles.totalsBox}>
          <View style={styles.totalsRow}>
            <Text>Subtotal</Text>
            <Text>{formatRupees(invoice.subtotalCents, invoice.currency)}</Text>
          </View>
          {isIntra ? (
            <>
              <View style={styles.totalsRow}>
                <Text>CGST</Text>
                <Text>{formatRupees(invoice.cgstCents, invoice.currency)}</Text>
              </View>
              <View style={styles.totalsRow}>
                <Text>SGST</Text>
                <Text>{formatRupees(invoice.sgstCents, invoice.currency)}</Text>
              </View>
            </>
          ) : (
            <View style={styles.totalsRow}>
              <Text>IGST</Text>
              <Text>{formatRupees(invoice.igstCents, invoice.currency)}</Text>
            </View>
          )}
          <View style={styles.totalsGrand}>
            <Text>Total</Text>
            <Text>{formatRupees(invoice.totalCents, invoice.currency)}</Text>
          </View>
        </View>

        {/* Notes / footer */}
        {invoice.notes ? (
          <View style={styles.footer}>
            <Text style={styles.label}>Notes</Text>
            <Text>{invoice.notes}</Text>
          </View>
        ) : null}
      </Page>
    </Document>
  );
}
