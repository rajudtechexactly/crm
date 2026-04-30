// Story 14.1 — Sales KPIs dashboard payloads.
//
// One endpoint, four metrics. The MRR card is a "trailing-30-day paid
// invoice revenue" proxy because the schema doesn't model subscriptions
// yet — see plan.md §2.3 / §7. The other three honor the user's date
// range filter; MRR has its own fixed window echoed back as `mrr.window`.

export interface KpiRange {
  /** YYYY-MM-DD, IST-anchored. */
  from: string;
  /** YYYY-MM-DD, IST-anchored, inclusive. */
  to: string;
}

export interface SalesKpisQuery {
  from?: string;
  to?: string;
}

export interface SalesKpisResponse {
  /** Echoed user filter (defaults applied if omitted on the request). */
  range: KpiRange;
  /** Tenant's primary currency — mode of OPEN deals' currency, default INR. */
  currency: string;
  /** True when the tenant has deals in more than one currency — UI shows a
   *  small caveat tooltip on the cards. */
  mixedCurrencies: boolean;
  /** Recurring-revenue proxy. ALWAYS trailing-30 from "now"; ignores the
   *  `range` filter. `window` is echoed for clarity. */
  mrr: {
    window: KpiRange;
    revenueCents: string; // BigInt → string
    paidInvoiceCount: number;
  };
  /** Snapshot of all OPEN deals — not windowed by the filter. */
  pipelineValue: {
    openDealCount: number;
    valueCents: string;
  };
  /** Won deals whose actualCloseDate falls inside `range`. */
  won: {
    dealCount: number;
    valueCents: string;
  };
  /** Lost deals whose actualCloseDate falls inside `range`. */
  lost: {
    dealCount: number;
    valueCents: string;
  };
}
