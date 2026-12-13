// T-Mobile period-era parser: header shows a bill period.
// Sampled range 2021-2022 (Sep 2021 - Apr 2022 bills verified,
// plus the full 2021-2022 run imported by the maintainer).
import { detectTmobileEra, parseTmobileBill } from "./tmobile-shared.mjs";

/** @type {import("../types").BillParser} */
export const tmobilePeriodParser = {
  id: "tmobile-period-v1",
  carrier: "T-Mobile",
  era: "period",
  sampledRange: "2021-2022",
  detect: (pages) => detectTmobileEra(pages) === "period",
  parse: (pages, source) => parseTmobileBill(pages, source, "tmobile-period-v1"),
};
