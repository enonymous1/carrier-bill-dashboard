// Versioned parser registry. Dispatch is on layout markers the
// document itself declares (carrier + era), never on dates.
// No match = rejection with a reason; parsers are never tried
// until one "works". Add a carrier/era by adding a module here;
// existing parsers stay untouched and regression-tested.
import { tmobilePeriodParser } from "./tmobile-period.mjs";
import { tmobileIssueParser } from "./tmobile-issue.mjs";

/** Most specific detectors first. @type {import("../types").BillParser[]} */
export const PARSERS = [tmobilePeriodParser, tmobileIssueParser];

/**
 * @param {import("../types").PdfPage[]} pages
 * @returns {import("../types").BillParser | null}
 */
export function detectParser(pages) {
  return PARSERS.find((parser) => parser.detect(pages)) ?? null;
}

/**
 * @param {import("../types").PdfPage[]} pages
 * @param {import("../types").BillSource} [source]
 * @returns {import("../types").ParseResult}
 */
export function parseBill(pages, source = {}) {
  const parser = detectParser(pages);
  if (!parser) {
    return {
      ok: false,
      reason: "Not recognized as a supported bill layout (no registered parser matched).",
      warnings: [],
    };
  }
  return parser.parse(pages, source);
}
