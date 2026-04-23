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
import type { CustomerSnapshot, PaymentDTO, PaymentMethod } from "@crm/shared-types";

// Reuse the bundled NotoSans from the invoices module — same fonts, same
// glyphs (₹, Indic). Two copies = drift risk if we ever update the font.
const FONT_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "invoices",
  "pdf",
  "fonts",
);
Font.register({
  family: "Noto Sans",
  fonts: [
    { src: path.join(FONT_DIR, "NotoSans-Regular.ttf") },
    { src: path.join(FONT_DIR, "NotoSans-Bold.ttf"), fontWeight: "bold" },
  ],
});
Font.registerHyphenationCallback((word) => [word]);

export type ReceiptTenantBranding = {
  name: string;
  gstin: string | null;
  address: string | null;
  logoUrl: string | null;
  logoDataUrl?: string | null;
};

export type ReceiptInvoiceRef = {
  number: string;
  currency: string;
  customerSnapshot: CustomerSnapshot;
  totalCents: string;
};

const METHOD_LABEL: Record<PaymentMethod, string> = {
  CASH: "Cash",
  CHEQUE: "Cheque",
  UPI: "UPI",
  BANK_TRANSFER: "Bank transfer",
  STRIPE: "Stripe",
};

function formatRupees(cents: string | number, currency = "INR"): string {
  const value = Number(cents) / 100;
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

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

const styles = StyleSheet.create({
  page: {
    padding: 36,
    fontFamily: "Noto Sans",
    fontSize: 10,
    color: "#0f172a",
  },
  headerRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    borderBottom: "1pt solid #e2e8f0",
    paddingBottom: 14,
    marginBottom: 16,
  },
  brandBlock: { flexDirection: "row", alignItems: "center", gap: 10, maxWidth: 320 },
  logo: { width: 44, height: 44, objectFit: "contain" },
  brandTextBlock: { flexDirection: "column" },
  tenantName: { fontSize: 14, fontWeight: "bold" },
  tenantMeta: { fontSize: 9, color: "#475569", marginTop: 2 },
  receiptHeader: { alignItems: "flex-end" },
  receiptEyebrow: {
    fontSize: 9,
    fontWeight: "bold",
    color: "#047857",
    letterSpacing: 1.4,
  },
  receiptId: { fontSize: 11, marginTop: 4, fontFamily: "Courier" },
  metaGrid: {
    flexDirection: "row",
    flexWrap: "wrap",
    border: "1pt solid #e2e8f0",
    borderRadius: 4,
    marginBottom: 14,
  },
  metaCell: {
    width: "50%",
    padding: 8,
    borderBottom: "1pt solid #f1f5f9",
  },
  metaLabel: {
    fontSize: 8,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.6,
  },
  metaValue: { fontSize: 10, marginTop: 3, fontWeight: "bold" },
  amountCallout: {
    backgroundColor: "#ecfdf5",
    border: "1pt solid #a7f3d0",
    borderRadius: 4,
    padding: 14,
    marginBottom: 16,
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
  },
  amountCalloutLabel: {
    fontSize: 9,
    color: "#047857",
    textTransform: "uppercase",
    letterSpacing: 0.8,
    fontWeight: "bold",
  },
  amountCalloutValue: { fontSize: 22, fontWeight: "bold", color: "#065f46" },
  customerBlock: {
    border: "1pt solid #e2e8f0",
    borderRadius: 4,
    padding: 10,
    marginBottom: 16,
  },
  customerHeading: {
    fontSize: 8,
    color: "#64748b",
    textTransform: "uppercase",
    letterSpacing: 0.6,
    marginBottom: 4,
  },
  customerName: { fontSize: 11, fontWeight: "bold" },
  customerLine: { fontSize: 9, color: "#475569", marginTop: 2 },
  footer: {
    marginTop: 24,
    fontSize: 8,
    color: "#94a3b8",
    textAlign: "center",
    lineHeight: 1.4,
  },
});

type Props = {
  payment: PaymentDTO;
  invoice: ReceiptInvoiceRef;
  tenant: ReceiptTenantBranding;
  receiptId: string;
};

export function PaymentReceiptPDF({ payment, invoice, tenant, receiptId }: Props) {
  const cust = invoice.customerSnapshot;
  return (
    <Document title={`Receipt-${receiptId}`}>
      <Page size="A4" style={styles.page}>
        <View style={styles.headerRow}>
          <View style={styles.brandBlock}>
            {tenant.logoDataUrl && <Image src={tenant.logoDataUrl} style={styles.logo} />}
            <View style={styles.brandTextBlock}>
              <Text style={styles.tenantName}>{tenant.name}</Text>
              {tenant.gstin && (
                <Text style={styles.tenantMeta}>GSTIN: {tenant.gstin}</Text>
              )}
              {tenant.address && <Text style={styles.tenantMeta}>{tenant.address}</Text>}
            </View>
          </View>
          <View style={styles.receiptHeader}>
            <Text style={styles.receiptEyebrow}>PAYMENT RECEIPT</Text>
            <Text style={styles.receiptId}>{receiptId}</Text>
          </View>
        </View>

        <View style={styles.metaGrid}>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Invoice</Text>
            <Text style={styles.metaValue}>{invoice.number}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Payment date</Text>
            <Text style={styles.metaValue}>{formatDate(payment.paidAt)}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Method</Text>
            <Text style={styles.metaValue}>{METHOD_LABEL[payment.method]}</Text>
          </View>
          <View style={styles.metaCell}>
            <Text style={styles.metaLabel}>Reference</Text>
            <Text style={styles.metaValue}>
              {payment.reference ?? payment.externalId ?? "—"}
            </Text>
          </View>
        </View>

        <View style={styles.amountCallout}>
          <Text style={styles.amountCalloutLabel}>Amount paid</Text>
          <Text style={styles.amountCalloutValue}>
            {formatRupees(payment.amountCents, payment.currency)}
          </Text>
        </View>

        <View style={styles.customerBlock}>
          <Text style={styles.customerHeading}>Received from</Text>
          <Text style={styles.customerName}>{cust.name}</Text>
          {cust.email && <Text style={styles.customerLine}>{cust.email}</Text>}
          {cust.gstin && <Text style={styles.customerLine}>GSTIN: {cust.gstin}</Text>}
          {cust.address && <Text style={styles.customerLine}>{cust.address}</Text>}
        </View>

        <Text style={styles.footer}>
          This receipt acknowledges payment received against invoice {invoice.number}.
          {"\n"}For accounting questions, contact {tenant.name}.
          {payment.recordedByUserId === null && payment.externalProvider === "stripe"
            ? "\nProcessed via Stripe."
            : ""}
        </Text>
      </Page>
    </Document>
  );
}
