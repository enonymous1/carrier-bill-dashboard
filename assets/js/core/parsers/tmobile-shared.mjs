// Shared T-Mobile section parsers. Era modules (tmobile-period.mjs,
// tmobile-issue.mjs) own detection + metadata and call
// parseTmobileBill; everything layout-shaped that both eras share
// lives here so a quirk fix lands once. Era semantics:
//   "period" (sampled 2021-2022): header shows a bill period,
//            regular charges are for the period starting at period end.
//   "issue"  (sampled 2023-2025): header shows a bill issue date,
//            regular charges are charged in advance, Wearable line
//            type exists, equipment can net negative.
// Nothing here invents a number it did not read. Every field that
// matters keeps the page it came from.

import { findMoney, parseMoney, parseBillDate, parseShortDate, addMonths } from "../money.mjs";
import { linesInColumn, pageText, normalizePhone, PHONE_RE } from "../lines.mjs";

const RAIL_X = 420; // right rail (YOU SAVED / YOU USED) starts here
const APPENDIX_SPLIT_X = 306; // usage appendix is two equal columns

const SECTION_HEADINGS = [
  "PLANS", "VOICE LINES", "CONNECTED DEVICE", "CONNECTED DEVICES",
  "WEARABLE", "WEARABLES", "EQUIPMENT", "HANDSETS", "SERVICES",
  "PROTECTION PLAN", "T-MOBILE SUBSCRIPTION", "T-MOBILE SUBSCRIPTIONS",
  "THIRD PARTY SERVICES", "TAXES & FEES", "ONE-TIME CHARGES",
  "OTHER ONE-TIME CHARGES", "OTHER ONE-TIME CHARGE", "USAGE CHARGE DETAILS",
  "THIRD PARTY SERVICES AND PURCHASES", "TAXES & FEES BREAKDOWN",
];

function headingOf(text) {
  // A heading line is the heading alone, or heading + one trailing amount,
  // or "...CONTINUED - EQUIPMENT - HANDSETS".
  const cont = text.match(/^\.\.\.CONTINUED - (.+)$/);
  const body = cont ? cont[1] : text;
  for (const h of SECTION_HEADINGS) {
    if (body === h) return { heading: h, amountCents: null, continued: Boolean(cont) };
    if (body.startsWith(`${h} `) || body.startsWith(`${h} - `)) {
      const rest = body.slice(h.length).replace(/^ - /, " ").trim();
      const money = findMoney(rest);
      if (money.length === 1 && rest === money[0].text) {
        return { heading: h, amountCents: money[0].cents, continued: Boolean(cont) };
      }
      // Heading + bill-period range + amount, e.g.
      // "ONE-TIME CHARGES Jul 31 - Aug 30 $0.95" (Aug 2024 detailed).
      const ranged = rest.match(/^[A-Z][a-z]{2} [0-9]{1,2} - [A-Z][a-z]{2} [0-9]{1,2} (-?\$[0-9,]+\.[0-9]{2})$/);
      if (ranged) {
        return { heading: h, amountCents: parseMoney(ranged[1]), continued: Boolean(cont) };
      }
      if (cont && SECTION_HEADINGS.includes(rest)) {
        return { heading: rest, amountCents: null, continued: true };
      }
    }
  }
  return null;
}

function trailingAmount(text) {
  const money = findMoney(text);
  if (!money.length) return null;
  const last = money[money.length - 1];
  if (text.slice(last.index + last.text.length).trim() !== "") return null;
  return { cents: last.cents, label: text.slice(0, last.index).trim() };
}

/** @param {import("../types").PdfPage[]} pages @returns {import("../types").BillKind | null} */
export function detectKind(pages) {
  const all = pages.map(pageText).join("\n");
  if (!/T-Mobile/.test(all) || !/TOTAL DUE/.test(all)) return null;
  return /USAGE DETAILS/.test(all) ? "detailed" : "summary";
}

function frontPageCount(pages) {
  for (let i = 0; i < pages.length; i++) {
    const t = pageText(pages[i]);
    if (/APPENDIX_BEGIN|WHAT YOU NEED TO KNOW/.test(t) && i > 0) return i;
  }
  return Math.min(pages.length, 4);
}

function parseHeader(pages, warnings) {
  const lines = linesInColumn(pages[0], 1, 360, 612);
  /** @type {{ era: import("../types").BillEra | null, account: string | null, periodStart: string | null, periodEnd: string | null, issueDate: string | null, pageCount: number | null }} */
  const header = { era: null, account: null, periodStart: null, periodEnd: null, issueDate: null, pageCount: null };
  for (const line of lines) {
    const range = line.text.match(/([A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4}) - ([A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4})/);
    if (range) {
      header.era = "period";
      header.periodStart = parseBillDate(range[1]);
      header.periodEnd = parseBillDate(range[2]);
    }
    const single = line.text.match(/^([A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4})\b/);
    if (single && !range) {
      header.era = "issue";
      header.issueDate = parseBillDate(single[1]);
    }
    const acct = line.text.match(/\b([0-9]{9})\b/);
    if (acct && !header.account) header.account = acct[1];
    const pg = line.text.match(/([0-9]+) of ([0-9]+)$/);
    if (pg) header.pageCount = Number(pg[2]);
  }
  if (!header.era) warnings.push("Unrecognized bill header; dates may be missing.");
  if (!header.account) warnings.push("Account number not found in header.");
  return header;
}

function parseTotalDue(page) {
  // The big numeral is split into items: "$", "187", ".23".
  const items = page.items
    .filter((i) => i.x < 220 && i.y > 55 && i.y < 160 && i.h > 18)
    .sort((a, b) => a.x - b.x);
  const joined = items.map((i) => i.str).join("").replace(/\s+/g, "");
  const m = joined.match(/\$?([0-9][0-9,]*\.[0-9]{2})/);
  return m ? parseMoney(`$${m[1]}`) : null;
}

function parsePageOne(pages, bill) {
  const lines = linesInColumn(pages[0], 1, 0, 612);
  const text = lines.map((l) => l.text).join("\n");
  bill.totalDueCents = parseTotalDue(pages[0]);
  const due = text.match(/due by ([A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4})/);
  if (due) bill.dueDate = parseBillDate(due[1]);
  const month = text.match(/Here's your bill for ([A-Z][a-z]+)\./);
  if (month) bill.billMonthName = month[1];

  const sched = text.match(/AutoPay is scheduled for ([A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4})/);
  if (sched) {
    const method = text.match(/\b(Visa|MasterCard|American Express|Discover)\b/);
    const last4 = text.match(/\*{4}([0-9]{4})/);
    bill.autopay = { state: "scheduled", date: parseBillDate(sched[1]), method: method?.[1] ?? null, last4: last4?.[1] ?? null };
  } else if (/AutoPay was unsuccessful/.test(text)) {
    bill.autopay = { state: "failed", date: null, method: null, last4: null };
  } else if (/Sign up for AutoPay/.test(text)) {
    bill.autopay = { state: "none", date: null, method: null, last4: null };
  } else {
    bill.autopay = { state: "unknown", date: null, method: null, last4: null };
  }

  const paid = text.match(/Thanks for paying your last bill of (-?\$[0-9,]+\.[0-9]{2})/);
  const lastWas = text.match(/Your last bill was (-?\$[0-9,]+\.[0-9]{2})/);
  const youPaid = text.match(/You paid (-?\$[0-9,]+\.[0-9]{2}) on ([A-Z][a-z]{2} [0-9]{1,2})/);
  const credits = text.match(/credits\/adjustments totaling (-?\$[0-9,]+\.[0-9]{2})/);
  if (paid || lastWas) {
    // "Thanks for paying your last bill of $140" is the amount PAID,
    // which differs from the last bill total when credits applied
    // (Feb 2024: last bill $190, paid $140, $100 credits, -$50
    // balance forward). Keep both, plus credits, so the chain ties.
    const after = paid ? text.slice(paid.index ?? 0, (paid.index ?? 0) + 220) : "";
    const paidOn = after.match(/\bon ([A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4})/);
    bill.lastBill = {
      amountCents: lastWas ? parseMoney(lastWas[1]) : (paid ? parseMoney(paid[1]) : null),
      paidCents: paid ? parseMoney(paid[1]) : (youPaid ? parseMoney(youPaid[1]) : null),
      paidDate: paidOn ? parseBillDate(paidOn[1]) : null,
      creditsCents: credits ? parseMoney(credits[1]) : null,
    };
  }
  const unpaid = text.match(/unpaid balance of (-?\$[0-9,]+\.[0-9]{2})/);
  if (unpaid) bill.pastDueCents = parseMoney(unpaid[1]);
  const regular = text.match(/regular charges of (-?\$[0-9,]+\.[0-9]{2}) are due by ([A-Z][a-z]{2} [0-9]{1,2}, [0-9]{4})/);
  if (regular) {
    bill.currentChargesNarrativeCents = parseMoney(regular[1]);
    if (!bill.dueDate) bill.dueDate = parseBillDate(regular[2]);
  }

  // Category breakdowns, e.g. "4 VOICE LINES = $50.00 | 1 CONNECTED DEVICE = $20.00"
  bill.pageOneBreakdown = [];
  for (const line of lines) {
    if (!line.text.includes(" = $") && !line.text.includes(" = -$")) continue;
    for (const part of line.text.split("|")) {
      const m = part.trim().match(/^([0-9]+) ([A-Z][A-Z -]+?) = (-?\$[0-9,]+\.[0-9]{2})$/);
      if (m) bill.pageOneBreakdown.push({ count: Number(m[1]), label: m[2].trim(), cents: parseMoney(m[3]), page: 1 });
    }
  }
  const cancelled = text.match(/\(([0-9]{3})\) ([0-9]{3})-([0-9]{4}) was cancelled/);
  if (cancelled) bill.cancelledLine = `(${cancelled[1]}) ${cancelled[2]}-${cancelled[3]}`;
}

const SUMMARY_TYPES = ["Mobile Internet", "Voice", "Wearable", "Connected Device", "Tablet", "Data"];

function parseSummaryTable(mainLines, bill, warnings) {
  const start = mainLines.findIndex((l) => l.text === "THIS BILL SUMMARY");
  if (start < 0) {
    warnings.push("Bill summary table not found.");
    return;
  }
  let columns = ["plans", "equipment", "services", "total"];
  bill.lines = [];
  for (let i = start + 1; i < mainLines.length; i++) {
    const line = mainLines[i];
    if (/^Line Type/.test(line.text)) {
      columns = ["plans", "equipment", "services"];
      if (/One-time charges/.test(line.text)) columns.push("oneTime");
      columns.push("total");
      continue;
    }
    if (line.text.startsWith("DETAILED CHARGES")) break;
    const tokens = line.text.split(" ");
    const values = [];
    let j = tokens.length - 1;
    while (j >= 0 && values.length < columns.length) {
      const tok = tokens[j];
      if (/^-?\$[0-9,]+\.[0-9]{2}$/.test(tok)) values.unshift({ cents: parseMoney(tok), flag: null });
      else if (tok === "Included") values.unshift({ cents: 0, flag: "included" });
      else if (tok === "-") values.unshift({ cents: null, flag: "na" });
      else break;
      j--;
    }
    if (values.length !== columns.length) continue;
    const labelPart = tokens.slice(0, j + 1).join(" ");
    const charges = {};
    columns.forEach((col, k) => { charges[col] = values[k]; });
    if (labelPart === "Totals") {
      bill.summaryTotals = charges;
      continue;
    }
    /** @type {string | null} */
    let type = null;
    let label = labelPart;
    for (const t of SUMMARY_TYPES) {
      if (labelPart.endsWith(` ${t}`)) {
        type = t;
        label = labelPart.slice(0, -t.length).trim();
        break;
      }
    }
    const phone = normalizePhone(label);
    const status = label.match(/ - (Suspended|Removed|New number|Old number|Cancelled)$/);
    bill.lines.push({
      id: phone ?? label,
      phone,
      label: phone ? phone : label,
      type: type ?? (label === "Account" ? "Account" : "Unknown"),
      status: status ? status[1] : null,
      charges,
      page: line.page,
    });
  }
  if (!bill.summaryTotals) warnings.push("Summary totals row not found.");
}

function parseDetailedCharges(mainLines, bill) {
  const start = mainLines.findIndex((l) => l.text.startsWith("DETAILED CHARGES"));
  bill.chargeItems = [];
  bill.sectionTotals = {};
  bill.equipment = [];
  bill.thirdParty = [];
  bill.taxesFees = { additional: [], included: [] };
  if (start < 0) return;

  /** @type {string | null} */
  let section = null;
  /** @type {import("../types").Category | null} */
  let category = null;
  /** @type {any} */
  let lastItem = null;
  /** @type {any} */
  let lastEquipment = null;
  let inTaxBreakdown = false;
  /** @type {"included" | "additional" | null} */
  let taxBucket = null;

  const CATEGORY_OF = {
    PLANS: "plans", "VOICE LINES": "plans", "CONNECTED DEVICE": "plans",
    "CONNECTED DEVICES": "plans", WEARABLE: "plans", WEARABLES: "plans",
    EQUIPMENT: "equipment", HANDSETS: "equipment",
    SERVICES: "services", "PROTECTION PLAN": "services",
    "T-MOBILE SUBSCRIPTION": "services", "T-MOBILE SUBSCRIPTIONS": "services",
    "THIRD PARTY SERVICES": "services", "TAXES & FEES": "services",
    "ONE-TIME CHARGES": "oneTime", "OTHER ONE-TIME CHARGES": "oneTime",
    "OTHER ONE-TIME CHARGE": "oneTime",
  };

  for (let i = start + 1; i < mainLines.length; i++) {
    const line = mainLines[i];
    const text = line.text;

    if (text === "TAXES & FEES BREAKDOWN") { inTaxBreakdown = true; section = text; continue; }
    if (inTaxBreakdown) {
      if (/^INCLUDED TAXES/.test(text)) { taxBucket = "included"; continue; }
      if (/^ADDITIONAL/.test(text)) { taxBucket = "additional"; continue; }
      if (/^(PLANS|EQUIPMENT|SERVICES|ONE-TIME CHARGES)$/.test(text)) {
        // sub-group label inside the breakdown, e.g. "SERVICES $0.95"
        continue;
      }
      const amt = trailingAmount(text);
      if (amt && taxBucket) {
        bill.taxesFees[taxBucket].push({ label: amt.label, cents: amt.cents, page: line.page });
      }
      continue;
    }

    const head = headingOf(text);
    if (head) {
      section = head.heading;
      category = section === "TAXES & FEES" && category === "oneTime" ? "oneTime" : (CATEGORY_OF[section ?? ""] ?? category);
      if (head.amountCents != null && ["PLANS", "EQUIPMENT", "SERVICES", "ONE-TIME CHARGES"].includes(section ?? "")) {
        bill.sectionTotals[section ?? ""] = { cents: head.amountCents, page: line.page };
      }
      lastItem = null;
      continue;
    }

    const regular = text.match(/^REGULAR CHARGES ([A-Z][a-z]{2} [0-9]{1,2}) - ([A-Z][a-z]{2} [0-9]{1,2}) (-?\$[0-9,]+\.[0-9]{2})$/);
    if (regular) {
      const entry = {
        category,
        rangeLabel: `${regular[1]} - ${regular[2]}`,
        cents: parseMoney(regular[3]),
        page: line.page,
      };
      (bill.regularChargesList ??= []).push(entry);
      if (!bill.regularCharges) bill.regularCharges = entry;
      continue;
    }
    const advance = text.match(/Charged in advance for bill period ([A-Z][a-z]{2} [0-9]{1,2}) - ([A-Z][a-z]{2} [0-9]{1,2})/);
    if (advance && bill.regularCharges) {
      bill.regularCharges.advanceRangeLabel = `${advance[1]} - ${advance[2]}`;
      continue;
    }

    const includes = text.match(/^Includes (-?\$[0-9,]+\.[0-9]{2}) (.+)$/);
    if (includes && lastItem) {
      lastItem.includedDiscounts.push({ cents: parseMoney(includes[1]), label: includes[2].trim() });
      continue;
    }
    const installment = text.match(/^(-?\$[0-9,]+\.[0-9]{2}) installment with (-?\$[0-9,]+\.[0-9]{2}) (.+)$/);
    if (installment && lastEquipment) {
      lastEquipment.installmentCents = parseMoney(installment[1]);
      lastEquipment.promoCreditCents = parseMoney(installment[2]);
      lastEquipment.promoLabel = installment[3].trim();
      continue;
    }
    const eip = text.match(/^ID: ([0-9]+), (?:Balance: (-?\$[0-9,]+\.[0-9]{2}), )?Installment ([0-9]+) of ([0-9]+)$/);
    if (eip && lastEquipment) {
      lastEquipment.agreementId = eip[1];
      if (eip[2]) lastEquipment.balanceCents = parseMoney(eip[2]);
      lastEquipment.installmentN = Number(eip[3]);
      lastEquipment.installmentOf = Number(eip[4]);
      continue;
    }

    if (section === "THIRD PARTY SERVICES AND PURCHASES") {
      const tp = text.match(/^(?:([A-Z][a-z]{2} [0-9]{1,2}) )?([0-9]{1,2}:[0-9]{2} [AP]M) (.+?) (-?\$[0-9,]+\.[0-9]{2})$/);
      if (tp) {
        const prev = bill.thirdParty[bill.thirdParty.length - 1];
        bill.thirdParty.push({ dateLabel: tp[1] ?? prev?.dateLabel ?? null, time: tp[2], label: tp[3].trim(), cents: parseMoney(tp[4]), page: line.page });
        continue;
      }
      if (/^Totals /.test(text)) continue;
    }
    if (section === "USAGE CHARGE DETAILS") continue;

    let amt = trailingAmount(text);
    let includedFlag = false;
    if (!amt && / Included$/.test(text)) {
      amt = { cents: 0, label: text.replace(/ Included$/, "").trim() };
      includedFlag = true;
    }
    if (!amt || !section) continue;
    let label = amt.label;
    let phone = normalizePhone(label);
    if (phone) label = label.replace(PHONE_RE, "").trim();
    let account = false;
    if (/^Account\b/.test(label)) { account = true; label = label.replace(/^Account\s*/, "").trim(); }
    const range = label.match(/^(.*?) ([A-Z][a-z]{2} [0-9]{1,2} - [A-Z][a-z]{2} [0-9]{1,2})$/);
    const item = {
      section,
      category,
      phone,
      account,
      label: range ? range[1].trim() : label,
      rangeLabel: range ? range[2] : null,
      cents: amt.cents,
      includedFlag,
      informational: /^MID-CYCLE CHANGES/.test(amt.label),
      includedDiscounts: [],
      page: line.page,
    };
    bill.chargeItems.push(item);
    lastItem = item;
    if (section === "HANDSETS" && !phone && amt.cents < 0 && lastEquipment) {
      // Final-installment promo printed as its own line ("T367 2020
      // Apple Buy 2 P6 -$29.08", Sep 2022) instead of the usual
      // "$x installment with -$y promo" note. It belongs to the
      // device above: net it in so device nets tie to the category.
      lastEquipment.installmentCents = lastEquipment.netCents;
      lastEquipment.promoCreditCents = amt.cents;
      lastEquipment.promoLabel = item.label;
      lastEquipment.netCents += amt.cents;
    }
    if (section === "HANDSETS" && phone) {
      lastEquipment = {
        phone, device: item.label, netCents: item.cents,
        installmentCents: null, promoCreditCents: null, promoLabel: null,
        agreementId: null, balanceCents: null, installmentN: null, installmentOf: null,
        page: line.page,
      };
      bill.equipment.push(lastEquipment);
    }
  }
}

function parseRail(railLines, bill) {
  bill.savings = { totalCents: null, parts: {} };
  bill.usageSummary = { totalGB: null, perLine: [], talkMinutes: null, messages: null };
  /** @type {string | null} */
  let mode = null;
  const SAVING_LABELS = {
    "AutoPay discounts": "autopay",
    "Service discounts": "service",
    "Subscription discounts": "subscription",
    "Device discounts": "device",
  };
  for (let i = 0; i < railLines.length; i++) {
    const text = railLines[i].text;
    if (text === "YOU SAVED") { mode = "saved"; continue; }
    if (text === "YOU USED") { mode = "used"; continue; }
    if (mode === "saved") {
      const total = text.match(/^TOTAL (-?\$[0-9,]+\.[0-9]{2})$/);
      if (total) { bill.savings.totalCents = parseMoney(total[1]); continue; }
      for (const [label, key] of Object.entries(SAVING_LABELS)) {
        if (text === label || text.startsWith(`${label} `)) {
          const money = findMoney(text);
          if (money.length) bill.savings.parts[key] = money[money.length - 1].cents;
          else {
            // amount may sit on a following line among description text
            for (let k = i + 1; k < Math.min(i + 4, railLines.length); k++) {
              const m2 = railLines[k].text.match(/^(-?\$[0-9,]+\.[0-9]{2})$/);
              if (m2) { bill.savings.parts[key] = parseMoney(m2[1]); break; }
              if (Object.keys(SAVING_LABELS).some((l) => railLines[k].text.startsWith(l))) break;
            }
          }
        }
      }
    }
    if (mode === "used") {
      const totalGB = text.match(/^([0-9,]+\.[0-9]{2})GB$/);
      if (totalGB && bill.usageSummary.totalGB == null) {
        bill.usageSummary.totalGB = Number(totalGB[1].replace(/,/g, ""));
        continue;
      }
      const perLine = text.match(/^(.*?) ?([0-9,]+\.[0-9]{2})GB$/);
      if (perLine && perLine[1] && !/^of /.test(text)) {
        const label = perLine[1].trim();
        bill.usageSummary.perLine.push({
          phone: normalizePhone(label),
          label,
          gb: Number(perLine[2].replace(/,/g, "")),
          page: railLines[i].page,
        });
        continue;
      }
      const talk = text.match(/^([0-9,]+) minutes of talk/);
      if (talk) bill.usageSummary.talkMinutes = Number(talk[1].replace(/,/g, ""));
      const msgs = text.match(/^([0-9,]+) messages\./);
      if (msgs) bill.usageSummary.messages = Number(msgs[1].replace(/,/g, ""));
    }
  }
}

const TALK_RE = /^(?:([A-Z][a-z]{2} [0-9]{1,2}) )?([0-9]{1,2}:[0-9]{2} [AP]M) (IN|OUT) (.+?) ([0-9]+) (-|-?\$[0-9,]+\.[0-9]{2})$/;
const TEXT_RE = /^(?:([A-Z][a-z]{2} [0-9]{1,2}) )?([0-9]{1,2}:[0-9]{2} [AP]M) (IN|OUT) (.+?) (TXT|PIC|RTXT)(?: (-|-?\$[0-9,]+\.[0-9]{2}))?$/;
// Data rows: "Dec 07 Mobile Internet - - 12.1625 -" domestic, and
// roaming "Dec 26 Web Access Canada R 9.3717 -" (service, place, R).
const DATA_RE = /^(?:([A-Z][a-z]{2} [0-9]{1,2}) )?(.+?) (?:- -|[A-Z][A-Za-z ]* R) ([0-9,]+\.[0-9]{4}) (-|-?\$[0-9,]+\.[0-9]{2})$/;

function parseUsageAppendix(pages, frontCount, bill) {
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

function resolveUsageDates(bill) {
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
export function detectTmobileEra(pages) {
  if (!detectKind(pages)) return null;
  const warnings = [];
  return parseHeader(pages, warnings).era;
}

/**
 * @param {import("../types").PdfPage[]} pages
 * @param {import("../types").BillSource} [source]
 * @param {string} [parserId] registry id recorded on the bill
 * @returns {import("../types").ParseResult}
 */
export function parseTmobileBill(pages, source = {}, parserId = "tmobile-unknown") {
  const warnings = [];
  const kind = detectKind(pages);
  if (!kind) return { ok: false, reason: "Not recognized as a T-Mobile bill (no TOTAL DUE anchor).", warnings };
  const header = parseHeader(pages, warnings);
  /** @type {any} Mutable builder; shape is import("../types").Bill when returned. */
  const bill = {
    ok: true,
    kind,
    era: header.era,
    parserId,
    account: header.account,
    periodStart: header.periodStart,
    periodEnd: header.periodEnd,
    issueDate: header.issueDate,
    sortDate: header.periodEnd ?? header.issueDate,
    dueDate: null,
    totalDueCents: null,
    pastDueCents: null,
    lastBill: null,
    autopay: null,
    source: { ...source, pages: pages.length, declaredPages: header.pageCount },
    warnings,
  };
  parsePageOne(pages, bill);
  const front = frontPageCount(pages);
  const mainLines = [];
  const railLines = [];
  for (let p = 1; p < front; p++) {
    mainLines.push(...linesInColumn(pages[p], p + 1, 0, RAIL_X));
    railLines.push(...linesInColumn(pages[p], p + 1, RAIL_X, 612));
  }
  const summaryLines = [];
  for (let p = 1; p < front; p++) summaryLines.push(...linesInColumn(pages[p], p + 1, 0, 612));
  parseSummaryTable(summaryLines, bill, warnings);
  parseDetailedCharges(mainLines, bill);
  parseRail(railLines, bill);
  if (kind === "detailed") parseUsageAppendix(pages, front, bill);
  else { bill.usageDetail = []; bill.usageSectionTotals = []; }

  const totals = bill.summaryTotals ?? {};
  bill.categories = {
    plans: totals.plans?.cents ?? null,
    equipment: totals.equipment?.cents ?? null,
    services: totals.services?.cents ?? null,
    oneTime: totals.oneTime?.cents ?? 0,
  };
  bill.currentChargesCents = totals.total?.cents ?? bill.currentChargesNarrativeCents ?? null;
  if (bill.totalDueCents != null && bill.currentChargesCents != null) {
    bill.balanceForwardCents = bill.totalDueCents - bill.currentChargesCents;
  } else {
    bill.balanceForwardCents = null;
    warnings.push("Total due or current charges missing; balance forward unknown.");
  }
  for (const e of bill.equipment ?? []) {
    if (e.installmentCents == null && e.agreementId) {
      e.installmentCents = e.netCents;
      e.promoCreditCents = 0;
      e.installmentInferred = true;
    }
  }
  // Attach rail usage to lines where the label is a phone number.
  for (const entry of bill.usageSummary?.perLine ?? []) {
    const line = bill.lines?.find((l) => l.phone && entry.phone === l.phone);
    if (line) line.usageGB = entry.gb;
  }
  resolveUsageDates(bill);
  bill.fingerprint = [bill.account, bill.sortDate, bill.kind, bill.totalDueCents].join("|");
  return bill;
}
