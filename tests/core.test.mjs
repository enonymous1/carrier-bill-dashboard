import test from "node:test";
import assert from "node:assert/strict";
import { parseMoney, formatMoney, parseBillDate } from "../assets/js/core/money.mjs";
import { linesInColumn } from "../assets/js/core/lines.mjs";
import { parseBill, detectParser, PARSERS } from "../assets/js/core/parsers/registry.mjs";
import { verifyBill, verifyHistory } from "../assets/js/core/verify.mjs";
import { mergeBills, summarize, byLine, byDevice, paymentEvents, paidBy, exportCsv, exportJson } from "../assets/js/core/metrics.mjs";
import { demoBills } from "../assets/js/core/demo.mjs";
import { exportBackup, parseBackup } from "../assets/js/core/backup.mjs";

// Build a positioned-item page from [x, y, text] triples, splitting text
// into word items the way a PDF text layer presents them.
function page(rows) {
  const items = [];
  for (const [x, y, text] of rows) {
    let cx = x;
    for (const word of text.split(" ")) {
      const w = word.length * 5.2;
      items.push({ str: word, x: cx, y, w, h: 10 });
      cx += w + 1.6;
    }
  }
  return { width: 612, height: 792, items };
}

function fictionalBillPages() {
  const p1 = page([
    [395, 21, "Bill issue date Account Page"],
    [395, 30, "Jan 30, 2025 555010999 1 of 6"],
    [18, 40, "T-Mobile"],
    [18, 68, "TOTAL DUE"],
    [18, 120, "Your bill is due by Feb 21, 2025."],
    [18, 140, "Here's your bill for January."],
    [18, 160, "AutoPay is scheduled for Feb 19, 2025 using Visa ****0000."],
    [18, 180, "Thanks for paying your last bill of $190.00 on Jan 19, 2025."],
    [225, 212, "2 VOICE LINES = $110.00 | 1 WEARABLE = $12.00"],
  ]);
  // big split numeral
  p1.items.push(
    { str: "$", x: 27, y: 87, w: 14, h: 31 },
    { str: "196", x: 41, y: 86, w: 64, h: 52 },
    { str: ".91", x: 105, y: 87, w: 34, h: 31 },
  );
  const p2 = page([
    [18, 72, "THIS BILL SUMMARY"],
    [270, 94, "Line Type Plans Equipment Services Total"],
    [18, 110, "Totals $122.00 -$0.09 $0.00 $121.91"],
    [18, 125, "Account $110.00 - $0.00 $110.00"],
    [18, 141, "(555) 010-1001 Voice Included $0.00 - $0.00"],
    [18, 157, "(555) 010-1002 Voice $0.00 - $0.00 $0.00"],
    [18, 173, "(555) 010-1003 Wearable $12.00 -$0.09 - $11.91"],
    [18, 245, "DETAILED CHARGES"],
    [425, 252, "YOU SAVED"],
    [425, 276, "TOTAL $60.83"],
    [425, 294, "AutoPay discounts $15.00"],
    [425, 309, "Service discounts $20.00"],
    [425, 324, "Subscription discounts $9.99"],
    [425, 339, "Device discounts $15.84"],
    [18, 280, "PLANS $122.00"],
    [18, 310, "REGULAR CHARGES Jan 31 - Feb 28 $122.00"],
    [18, 348, "VOICE LINES"],
    [18, 361, "Account Example Unlimited $110.00"],
    [79, 372, "Includes $10.00 AutoPay Discount"],
    [18, 394, "(555) 010-1001 Example Unlimited Included"],
    [18, 408, "(555) 010-1002 Example Unlimited $0.00"],
    [425, 377, "YOU USED"],
    [425, 401, "30.00GB"],
    [425, 466, "(555) 010-1001 20.00GB"],
    [425, 505, "(555) 010-1003 10.00GB"],
    [425, 661, "300 minutes of talk &"],
    [425, 678, "400 messages."],
    [18, 493, "WEARABLE"],
    [18, 505, "(555) 010-1003 Watch data (paired) $12.00"],
    [18, 552, "EQUIPMENT -$0.09"],
    [18, 593, "HANDSETS"],
    [18, 605, "(555) 010-1001 Example Phone $0.00"],
    [18, 616, "$26.25 installment with -$26.25 Example Promo"],
    [18, 626, "ID: 555000111, Balance: $288.74, Installment 14 of 24"],
    [18, 639, "(555) 010-1003 Example Watch -$0.09"],
    [18, 650, "$15.75 installment with -$15.84 Example Watch Promo"],
    [18, 660, "ID: 555000222, Balance: $220.50, Installment 11 of 24"],
    [18, 699, "SERVICES $0.00"],
  ]);
  // equipment total must equal 0 + -9; summary above says -9, fix totals row
  const p3 = page([
    [18, 88, "T-MOBILE SUBSCRIPTIONS"],
    [18, 110, "Account Example Streaming $0.00"],
    [79, 121, "Includes $9.99 Streaming Discount"],
    [18, 180, "TAXES & FEES BREAKDOWN"],
    [18, 220, "INCLUDED TAXES & FEES"],
    [18, 240, "Example Unlimited - before taxes & fees $108.05"],
  ]);
  const legal = page([[18, 72, "APPENDIX_END WHAT YOU NEED TO KNOW"]]);
  const stub = page([[18, 72, "Please detach this portion"]]);
  return [p1, p2, p3, legal, stub, stub];
}

test("money parsing and formatting", () => {
  assert.equal(parseMoney("$1,234.56"), 123456);
  assert.equal(parseMoney("-$0.09"), -9);
  assert.equal(parseMoney("Included"), null);
  assert.equal(formatMoney(-9), "-$0.09");
  assert.equal(formatMoney(123456), "$1,234.56");
  assert.equal(parseBillDate("Feb 21, 2025"), "2025-02-21");
});

test("column line reconstruction keeps rail separate", () => {
  const [, p2] = fictionalBillPages();
  const rail = linesInColumn(p2, 2, 420, 612).map((l) => l.text);
  assert.ok(rail.includes("YOU SAVED"));
  assert.ok(!rail.some((t) => t.includes("DETAILED")));
});

test("fictional issue-era bill parses and verifies", () => {
  const bill = parseBill(fictionalBillPages(), { fileName: "fictional.pdf" });
  assert.equal(bill.ok, true);
  assert.equal(bill.kind, "summary");
  assert.equal(bill.era, "issue");
  assert.equal(bill.sortDate, "2025-01-30");
  assert.equal(bill.totalDueCents, 19691);
  assert.equal(bill.currentChargesCents, 12191);
  assert.equal(bill.balanceForwardCents, 7500);
  assert.equal(bill.lines.length, 4);
  assert.equal(bill.equipment.length, 2);
  assert.equal(bill.equipment[1].installmentN, 11);
  assert.equal(bill.usageSummary.totalGB, 30);
  assert.equal(bill.autopay.state, "scheduled");
  const checks = verifyBill(bill);
  const fails = checks.filter((c) => c.status === "fail");
  assert.deepEqual(fails, [], JSON.stringify(fails));
});

test("non-bill PDF is rejected, not guessed", () => {
  const result = parseBill([page([[18, 72, "Quarterly report"]])], {});
  assert.equal(result.ok, false);
});

test("merge collapses summary+detailed twins and exact duplicates", () => {
  const summary = parseBill(fictionalBillPages(), { fileName: "s.pdf" });
  const detailed = { ...summary, kind: "detailed", fingerprint: "x|detailed",
    source: { fileName: "d.pdf" }, usageDetail: [{ section: "TALK" }] };
  const dupe = parseBill(fictionalBillPages(), { fileName: "s2.pdf" });
  const { bills, conflicts } = mergeBills([summary, detailed, dupe]);
  assert.equal(bills.length, 1);
  assert.equal(bills[0].kind, "detailed");
  assert.equal(conflicts.length, 0);
});

test("demo dataset aggregates and exports stay fictional and redacted", () => {
  const bills = demoBills();
  const summary = summarize(bills);
  assert.equal(summary.count, 14);
  assert.ok(summary.totalCurrentCents > 0);
  assert.ok(byLine(bills).length >= 4);
  assert.ok(byDevice(bills).every((d) => d.payoffMonth));
  assert.ok(paymentEvents(bills).some((e) => e.kind === "paid"));
  const csv = exportCsv(bills, "bills");
  assert.ok(csv.includes("••••0999"));
  assert.ok(!csv.includes("555010999"));
  const json = exportJson(bills);
  assert.ok(!json.includes("(555) 010-1001"));
  const findings = verifyHistory(bills);
  assert.ok(!findings.some((f) => f.severity === "warn" && f.kind === "gap"));
  for (const bill of bills) {
    const fails = verifyBill(bill).filter((c) => c.status === "fail" && !c.id.startsWith("usage-"));
    assert.deepEqual(fails, [], `${bill.sortDate}: ${JSON.stringify(fails)}`);
  }
});

test("backup round-trip restores identical totals and merges", () => {
  const bills = demoBills();
  const text = exportBackup(bills, ["abc123"]);
  const restored = parseBackup(text);
  assert.equal(restored.ok, true);
  assert.equal(restored.bills.length, bills.length);
  assert.ok(restored.hashes.includes("abc123"));
  assert.equal(summarize(restored.bills).totalCurrentCents, summarize(bills).totalCurrentCents);
  // Restoring over existing data merges, never duplicates.
  const { bills: merged, conflicts } = mergeBills([...bills, ...restored.bills]);
  assert.equal(merged.length, bills.length);
  assert.equal(conflicts.length, 0);
  // Verification results survive the round trip.
  for (const bill of restored.bills) {
    const fails = verifyBill(bill).filter((c) => c.status === "fail" && !c.id.startsWith("usage-"));
    assert.deepEqual(fails, []);
  }
});

test("redacted and invalid backups are refused with reasons", () => {
  const redacted = exportJson(demoBills(), { redacted: true });
  const refused = parseBackup(redacted);
  assert.equal(refused.ok, false);
  assert.match(refused.reason, /redacted share export/);
  assert.equal(parseBackup("not json").ok, false);
  assert.equal(parseBackup('{"format":"other","bills":[]}').ok, false);
  assert.equal(parseBackup('{"format":"carrier-bill-dashboard-backup","version":99,"bills":[]}').ok, false);
});

test("legacy v0.1 unredacted JSON export restores as a backup", () => {
  const legacy = exportJson(demoBills(), { redacted: false });
  const restored = parseBackup(legacy);
  assert.equal(restored.ok, true);
  assert.equal(restored.bills.length, 14);
});

test("one-time heading with date range switches category (Aug 2024 shape)", () => {
  const pages = fictionalBillPages();
  const extra = page([
    [18, 140, "ONE-TIME CHARGES Jul 31 - Aug 30 $0.95"],
    [18, 155, "OTHER ONE-TIME CHARGE"],
    [18, 168, "Account Late fee for invoice due Aug 21, 2024 $0.95"],
  ]);
  pages[2].items.push(...extra.items);
  const bill = parseBill(pages, { fileName: "fictional-onetime.pdf" });
  const sum = (cat) => bill.chargeItems
    .filter((c) => c.category === cat && !c.informational)
    .reduce((a, c) => a + c.cents, 0);
  assert.equal(sum("services"), 0);
  assert.equal(sum("oneTime"), 95);
  assert.equal(bill.sectionTotals["ONE-TIME CHARGES"].cents, 95);
});

test("paidBy attributes method only on AutoPay match, credits separate", () => {
  const bills = demoBills();
  const { rows, methodTotals, totalPaidCents } = paidBy(bills);
  assert.equal(rows.length, bills.length);
  assert.ok(totalPaidCents > 0);
  assert.ok(methodTotals.length >= 1);
  // Feb-2024 shape: paid less than total, credits cover the rest.
  const jan = { sortDate: "2024-01-30", totalDueCents: 19000, balanceForwardCents: 0,
    autopay: { state: "scheduled", date: "2024-02-19", method: "Visa", last4: "0000" },
    lastBill: null };
  const feb = { sortDate: "2024-02-29", totalDueCents: 14000, balanceForwardCents: -5000,
    autopay: { state: "scheduled", date: "2024-03-21", method: "Visa", last4: "0000" },
    lastBill: { amountCents: 19000, paidCents: 14000, paidDate: "2024-02-19", creditsCents: 10000 } };
  const shaped = paidBy([jan, feb]);
  assert.equal(shaped.rows[0].status, "Settled — credit carried forward");
  assert.equal(shaped.rows[0].method, "AutoPay Visa ••••0000");
  assert.equal(shaped.totalCreditsCents, 10000);
  assert.equal(shaped.rows[1].status, "Latest bill — payment not yet referenced");
});

test("appendix roaming rows parse, Dir Asst excluded from YOU USED", () => {
  const pages = fictionalBillPages();
  const appendix = page([
    [18, 72, "APPENDIX_BEGIN USAGE DETAILS"],
    [18, 100, "(555) 010-1001"],
    [18, 120, "TALK"],
    [18, 140, "Jan 05 9:00 AM OUT 411 Dir Asst - 7 -"],
    [18, 160, "Jan 06 9:00 AM OUT (555) 010-1002 to Example/VA - 300 -"],
    [18, 180, "Totals 307 $0.00"],
    [18, 200, "TEXT"],
    [18, 220, "Jan 05 9:00 AM IN 2939 RTXT -"],
    [18, 240, "Totals $0.00"],
    [18, 260, "DATA"],
    [18, 280, "Jan 05 Mobile Internet - - 10.0000 -"],
    [18, 300, "Jan 06 Web Access Canada R 2.5000 -"],
    [18, 320, "Totals 12.5000 $0.00"],
  ]);
  pages.splice(3, 0, appendix);
  const bill = parseBill(pages, { fileName: "fictional-detailed.pdf" });
  assert.equal(bill.kind, "detailed");
  const data = bill.usageDetail.filter((r) => r.section === "DATA");
  assert.equal(data.length, 2);
  assert.equal(data[1].mb, 2.5);
  assert.equal(bill.usageDetail.filter((r) => r.section === "TEXT").length, 1);
  const talkCheck = verifyBill(bill).find((c) => c.id === "usage-talk-total");
  assert.equal(talkCheck.status, "pass");
});

test("final-installment promo line nets into device, third-party split ties", () => {
  const pages = fictionalBillPages();
  // Insert a standalone promo line under HANDSETS (Sep 2022 shape).
  pages[1].items.push(
    { str: "T000 Example Promo -$1.00", x: 18, y: 665, w: 200, h: 10 },
    { str: "ID: 555000222, Installment 24 of 24", x: 18, y: 676, w: 200, h: 10 },
  );
  const bill = parseBill(pages, { fileName: "fictional.pdf" });
  const watch = bill.equipment.find((e) => e.device.includes("Watch"));
  assert.equal(watch.promoCreditCents, -100);
  assert.equal(watch.netCents, -109);
  // Third-party purchases split: subscriptions + one-time line.
  const synthetic = {
    ...bill,
    chargeItems: [
      { section: "THIRD PARTY SERVICES", label: "Example Sub", cents: 199 },
      { section: "ONE-TIME CHARGES", label: "Third-party purchases", cents: 748 },
    ],
    thirdParty: [{ cents: 199 }, { cents: 748 }],
  };
  const check = verifyBill(synthetic).find((c) => c.id === "third-party");
  assert.equal(check.status, "pass");
});

test("parser registry dispatches by layout era, rejects unknown", () => {
  assert.deepEqual(PARSERS.map((p) => p.id), ["tmobile-period-v1", "tmobile-issue-v1"]);
  const bill = parseBill(fictionalBillPages(), { fileName: "fictional.pdf" });
  assert.equal(bill.parserId, "tmobile-issue-v1");
  assert.equal(detectParser(fictionalBillPages()).id, "tmobile-issue-v1");
  const rejected = parseBill([page([[18, 72, "Quarterly report"]])], {});
  assert.equal(rejected.ok, false);
  assert.match(rejected.reason, /no registered parser/);
});
