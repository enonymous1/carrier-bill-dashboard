// T-Mobile issue-era parser: header shows a bill issue date,
// regular charges billed in advance. Sampled range 2023-2025
// (Dec 2023 - Feb 2025 bills verified).
import { detectTmobileEra, parseTmobileBill } from "./tmobile-shared.mjs";

/** @type {import("../types").BillParser} */
export const tmobileIssueParser = {
  id: "tmobile-issue-v1",
  carrier: "T-Mobile",
  era: "issue",
  sampledRange: "2023-2025",
  detect: (pages) => detectTmobileEra(pages) === "issue",
  parse: (pages, source) => parseTmobileBill(pages, source, "tmobile-issue-v1"),
};
