// T-Mobile usage-appendix parser (talk/text/data detail rows).
// Split from tmobile-shared.mjs so a future carrier's appendix
// (or lack of one) does not tangle with front-section parsing.

import { parseMoney, parseShortDate, addMonths } from "../money.mjs";
import { linesInColumn, pageText, normalizePhone, PHONE_RE } from "../lines.mjs";

const APPENDIX_SPLIT_X = 306; // usage appendix is two equal columns

const TALK_RE = /^(?:([A-Z][a-z]{2} [0-9]{1,2}) )?([0-9]{1,2}:[0-9]{2} [AP]M) (IN|OUT) (.+?) ([0-9]+) (-|-?\$[0-9,]+\.[0-9]{2})$/;
const TEXT_RE = /^(?:([A-Z][a-z]{2} [0-9]{1,2}) )?([0-9]{1,2}:[0-9]{2} [AP]M) (IN|OUT) (.+?) (TXT|PIC|RTXT)(?: (-|-?\$[0-9,]+\.[0-9]{2}))?$/;
// Data rows: "Dec 07 Mobile Internet - - 12.1625 -" domestic, and
// roaming "Dec 26 Web Access Canada R 9.3717 -" (service, place, R).
const DATA_RE = /^(?:([A-Z][a-z]{2} [0-9]{1,2}) )?(.+?) (?:- -|[A-Z][A-Za-z ]* R) ([0-9,]+\.[0-9]{4}) (-|-?\$[0-9,]+\.[0-9]{2})$/;

export function parseUsageAppendix(pages, frontCount, bill) {
  bill.usageDetail = [];
  bill.usageSectionTotals = [];
  let currentPhone = null;
  let currentSection = null;
  let currentDateLabel = null;

  const columnLines = [];
  for (let p = frontCount; p < pages.length; p++) {
    if (/WHAT YOU NEED TO KNOW/.test(pageText(pages[p]))) break;
    columnLines.push(...linesInColumn(pages[p], p + 1, 0, APPENDIX_SPLIT_X));
    columnLines.push(...linesInColumn(pages[p], p + 1, APPENDIX_SPLIT_X, 612));
  }

  for (const line of columnLines) {
    const text = line.text;
    if (/^(APPENDIX_BEGIN|USAGE DETAILS|For information only|Bill issue date|Bill period)/.test(text)) continue;
    if (/^[A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4} [0-9]{9}/.test(text)) continue;
    if (/^The date and time|^WHO:|^TYPE:/.test(text)) continue;
    if (/^When (Who|Service)/.test(text)) continue;

    const cont = text.match(/^\.\.\.CONTINUED - (\([0-9]{3}\) [0-9]{3}-[0-9]{4}) , (TALK|TEXT|DATA)$/);
    if (cont) { currentPhone = cont[1]; currentSection = cont[2]; continue; }
    const phoneOnly = text.match(/^(\([0-9]{3}\) [0-9]{3}-[0-9]{4})(?: ([A-Z][a-z]{2} [0-9]{1,2} - [A-Z][a-z]{2} [0-9]{1,2}))?$/);
    if (phoneOnly) {
      currentPhone = phoneOnly[1];
      if (phoneOnly[2]) bill.usageRangeLabel = phoneOnly[2];
      continue;
    }
    if (/^(TALK|TEXT|DATA)$/.test(text)) { currentSection = text; currentDateLabel = null; continue; }

    const totals = text.match(/^Totals (?:([0-9,]+(?:\.[0-9]{4})?) )?(-?\$[0-9,]+\.[0-9]{2})$/);
    if (totals && currentSection) {
      bill.usageSectionTotals.push({
        phone: currentPhone,
        section: currentSection,
        amount: totals[1] ? Number(totals[1].replace(/,/g, "")) : null,
        costCents: parseMoney(totals[2]),
        page: line.page,
      });
      continue;
    }
    if (!currentPhone || !currentSection) continue;

    if (currentSection === "TALK") {
      const m = text.match(TALK_RE);
      if (m) {
        if (m[1]) currentDateLabel = m[1];
        const rest = m[4].trim();
        const whoMatch = rest.match(/^(\([0-9]{3}\) [0-9]{3}-[0-9]{4}|[0-9]{3,6}|[0-9] [0-9]{4}) ?(.*)$/);
        bill.usageDetail.push({
          phone: currentPhone, section: "TALK", dateLabel: currentDateLabel,
          time: m[2], direction: m[3],
          who: whoMatch ? whoMatch[1] : rest,
          description: whoMatch ? whoMatch[2].trim() : "",
          minutes: Number(m[5]),
          costCents: m[6] === "-" ? 0 : parseMoney(m[6]),
          page: line.page,
        });
      }
    } else if (currentSection === "TEXT") {
      const m = text.match(TEXT_RE);
      if (m) {
        if (m[1]) currentDateLabel = m[1];
        const rest = m[4].trim();
        const whoMatch = rest.match(/^(\([0-9]{3}\) [0-9]{3}-[0-9]{4}|[0-9]{3,6}|[0-9]{1,2} [0-9]{4}) ?(.*)$/);
        bill.usageDetail.push({
          phone: currentPhone, section: "TEXT", dateLabel: currentDateLabel,
          time: m[2], direction: m[3],
          who: whoMatch ? whoMatch[1] : rest,
          description: whoMatch ? whoMatch[2].trim() : "",
          type: m[5],
          costCents: !m[6] || m[6] === "-" ? 0 : parseMoney(m[6]),
          page: line.page,
        });
      }
    } else if (currentSection === "DATA") {
      const m = text.match(DATA_RE);
      if (m) {
        if (m[1]) currentDateLabel = m[1];
        bill.usageDetail.push({
          phone: currentPhone, section: "DATA", dateLabel: currentDateLabel,
          service: m[2].trim(),
          mb: Number(m[3].replace(/,/g, "")),
          costCents: m[4] === "-" ? 0 : parseMoney(m[4]),
          page: line.page,
        });
      }
    }
  }
}

export function resolveUsageDates(bill) {
  // Anchor short dates ("Dec 31", "Jan 02") to the bill's sort date: usage
  // ends on/before the period end (era period) or issue date (era issue).
  const anchor = bill.sortDate;
  if (!anchor) return;
  const year = Number(anchor.slice(0, 4));
  for (const row of bill.usageDetail ?? []) {
    if (!row.dateLabel) continue;
    let iso = parseShortDate(row.dateLabel, year);
    if (iso && iso > addMonths(anchor, 1)) iso = parseShortDate(row.dateLabel, year - 1);
    row.date = iso;
  }
  for (const tp of bill.thirdParty ?? []) {
    let iso = parseShortDate(tp.dateLabel, year);
    if (iso && iso > addMonths(anchor, 1)) iso = parseShortDate(tp.dateLabel, year - 1);
    tp.date = iso;
  }
}

/**
 * Which T-Mobile era does this document's header declare?
 * Dispatch is on layout markers, never on dates: a Dec 2023 bill
 * parses under issue-era logic, and reissued bills keep their era.
 * @param {import("../types").PdfPage[]} pages
 * @returns {import("../types").BillEra | null}
 */
