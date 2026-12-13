/**
 * Shared data model for the bill dashboard core.
 *
 * Type-only: this file is never loaded by the browser. Core modules
 * reference these types from JSDoc (`import("./types").Bill`) and
 * `tsc --checkJs` verifies them in CI, so the shipped site stays
 * zero-build vanilla JS while field-name typos across
 * parse -> verify -> metrics -> backup fail the gate.
 *
 * Money is always integer cents. Dates are ISO `YYYY-MM-DD` strings
 * unless named otherwise. `null` means "not printed / not
 * applicable" and is distinct from 0.
 */

export type BillKind = "summary" | "detailed";
export type BillEra = "period" | "issue";
export type Category = "plans" | "equipment" | "services" | "oneTime";
export type UsageSection = "TALK" | "TEXT" | "DATA";

export interface CategoryTotals {
  plans: number | null;
  equipment: number | null;
  services: number | null;
  oneTime: number | null;
}

/** One cell of the per-line summary table. */
export interface ChargeCell {
  /** null = dash (not applicable); 0 with flag = included. */
  cents: number | null;
  flag?: string;
}

export interface BillLine {
  id: string;
  phone: string | null;
  label: string;
  type: string;
  status: string | null;
  page: number;
  usageGB?: number;
  charges: Record<Category | "total", ChargeCell>;
}

export interface IncludedDiscount {
  cents: number;
  label: string;
}

export interface ChargeItem {
  section: string;
  category: Category;
  phone: string | null;
  account: boolean;
  label: string;
  cents: number;
  includedDiscounts: IncludedDiscount[];
  page: number;
  /** Heading-only amount; excluded from sums to avoid double-counting. */
  informational?: boolean;
}

export interface EquipmentItem {
  phone: string | null;
  device: string;
  netCents: number;
  installmentCents: number;
  promoCreditCents: number;
  promoLabel: string | null;
  agreementId: string | null;
  balanceCents: number | null;
  installmentN: number | null;
  installmentOf: number | null;
  page: number;
  inferred?: boolean;
}

export interface UsageRow {
  phone: string | null;
  section: UsageSection;
  date: string | null;
  time?: string;
  direction?: string;
  who?: string;
  description?: string;
  type?: string;
  service?: string;
  minutes?: number;
  mb?: number;
  costCents: number;
  page: number;
}

export interface UsageSectionTotal {
  /** Printed section amount (minutes, messages, or MB by section). */
  amount?: number;
  phone: string | null;
  section: UsageSection;
  minutes?: number;
  messages?: number;
  mb?: number;
  costCents?: number;
  page?: number;
}

export interface ThirdPartyPurchase {
  phone: string | null;
  label: string;
  cents: number;
  date?: string | null;
  page?: number;
}

export interface TaxFeeItem {
  label: string;
  cents: number;
  phone?: string | null;
  page?: number;
}

export interface BillSource {
  fileName?: string;
  pages?: number;
  declaredPages?: number | null;
  sha256?: string;
  mergedFiles?: (string | undefined)[];
}

export interface Bill {
  ok: boolean;
  kind: BillKind;
  era: BillEra | null;
  parserId?: string;
  account: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  issueDate: string | null;
  sortDate: string | null;
  dueDate: string | null;
  totalDueCents: number | null;
  balanceForwardCents: number | null;
  currentChargesCents: number | null;
  pastDueCents: number | null;
  currentChargesNarrativeCents?: number | null;
  categories: CategoryTotals;
  sectionTotals: Record<string, { cents: number; page: number }>;
  lines: BillLine[];
  chargeItems: ChargeItem[];
  equipment: EquipmentItem[];
  savings: {
    totalCents: number | null;
    parts: Record<string, number>;
  } | null;
  usageSummary: {
    totalGB: number | null;
    perLine: { phone: string | null; label: string; gb: number; page: number }[];
    talkMinutes: number | null;
    messages: number | null;
  };
  usageDetail: UsageRow[];
  usageSectionTotals: UsageSectionTotal[];
  thirdParty: ThirdPartyPurchase[];
  taxesFees: { additional: TaxFeeItem[]; included: TaxFeeItem[] };
  autopay: {
    state: string;
    date: string | null;
    method: string | null;
    last4: string | null;
  } | null;
  lastBill: {
    amountCents: number | null;
    paidCents: number | null;
    paidDate: string | null;
    creditsCents?: number | null;
  } | null;
  regularCharges: {
    category: Category;
    rangeLabel: string;
    cents: number;
    page: number;
  } | null;
  source: BillSource;
  warnings: string[];
  fingerprint: string;
}

/** A PDF page normalized from PDF.js: y measured from page top. */
export interface PdfTextItem {
  str: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfPage {
  width: number;
  height: number;
  items: PdfTextItem[];
}

/** One reconstructed text line inside a column. */
export interface TextLine {
  text: string;
  x: number;
  y: number;
  page: number;
}

export interface Check {
  id: string;
  label: string;
  status: "pass" | "warn" | "fail";
  expected?: unknown;
  actual?: unknown;
  detail?: string;
}

/** parseBill result: a Bill, or a rejection with a reason. */
export type ParseResult =
  | Bill
  | { ok: false; reason: string; warnings: string[] };


/** A versioned carrier/era parser registered in parsers/registry.mjs. */
export interface BillParser {
  id: string;
  carrier: string;
  era: string;
  /** Date range actually sampled/verified; metadata, not dispatch. */
  sampledRange: string;
  detect: (pages: PdfPage[]) => boolean;
  parse: (pages: PdfPage[], source?: BillSource) => ParseResult;
}
