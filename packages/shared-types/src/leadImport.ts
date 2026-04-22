/** Headers the importer reads from the CSV. Only `name` is required. */
export const LEAD_CSV_HEADERS = [
  "name",
  "email",
  "phone",
  "company",
  "source",
  "status",
  "assignee_email",
  "notes",
] as const;

export const LEAD_CSV_REQUIRED = ["name"] as const;

export const LEAD_CSV_MAX_ROWS = 1000;

/** A single row that failed validation during a bulk import. */
export type LeadImportRowError = {
  /** 1-indexed CSV row number (header is row 0). */
  row: number;
  /** Column name when the error is field-specific; omitted for whole-row failures. */
  field?: string;
  message: string;
};

export type LeadImportResult = {
  totalRows: number;
  inserted: number;
  errors: LeadImportRowError[];
};

/** Sample CSV body shipped from the FE "Sample CSV" link inside the import dialog. */
export const LEAD_CSV_SAMPLE =
  `name,email,phone,company,source,status,assignee_email,notes\n` +
  `Rahul Kumar,rahul@example.com,+91 90000 11111,Acme Pvt Ltd,Website,NEW,,Interested in annual plan\n` +
  `Priya Sharma,priya@example.com,,Init Co,Referral,CONTACTED,,Met at Sales Summit '26\n`;
