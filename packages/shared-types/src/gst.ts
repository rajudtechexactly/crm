import { gstinRegex } from "./tenant.js";

/**
 * Indian GST state codes (first two characters of the 15-char GSTIN).
 * Source: https://www.gstcouncil.gov.in (state-code list maintained by GSTN).
 * Used purely for display; the integer code is the source of truth.
 */
export const INDIAN_STATE_CODES: Record<string, string> = {
  "01": "Jammu & Kashmir",
  "02": "Himachal Pradesh",
  "03": "Punjab",
  "04": "Chandigarh",
  "05": "Uttarakhand",
  "06": "Haryana",
  "07": "Delhi",
  "08": "Rajasthan",
  "09": "Uttar Pradesh",
  "10": "Bihar",
  "11": "Sikkim",
  "12": "Arunachal Pradesh",
  "13": "Nagaland",
  "14": "Manipur",
  "15": "Mizoram",
  "16": "Tripura",
  "17": "Meghalaya",
  "18": "Assam",
  "19": "West Bengal",
  "20": "Jharkhand",
  "21": "Odisha",
  "22": "Chhattisgarh",
  "23": "Madhya Pradesh",
  "24": "Gujarat",
  "25": "Daman & Diu",
  "26": "Dadra & Nagar Haveli",
  "27": "Maharashtra",
  "28": "Andhra Pradesh (Old)",
  "29": "Karnataka",
  "30": "Goa",
  "31": "Lakshadweep",
  "32": "Kerala",
  "33": "Tamil Nadu",
  "34": "Puducherry",
  "35": "Andaman & Nicobar",
  "36": "Telangana",
  "37": "Andhra Pradesh (New)",
  "38": "Ladakh",
  "97": "Other Territory",
  "99": "Centre Jurisdiction",
};

/**
 * Returns the 2-digit state code from a GSTIN, or `null` if the input is
 * absent / malformed. Driven by the same regex the tenant settings use, so
 * a string that round-tripped through `tenantUpdateSchema` always parses.
 */
export function gstStateCodeOf(gstin: string | null | undefined): string | null {
  if (!gstin) return null;
  const trimmed = gstin.trim().toUpperCase();
  if (!gstinRegex.test(trimmed)) return null;
  return trimmed.slice(0, 2);
}

export function stateNameForCode(code: string | null | undefined): string | null {
  if (!code) return null;
  return INDIAN_STATE_CODES[code] ?? null;
}
