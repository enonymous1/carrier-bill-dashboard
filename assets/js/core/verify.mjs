// Verification: every check reports expected vs actual so a failure is a
// finding about the bill (or the parser), never a silent wrong number.

import { sumCents, monthKey, monthDiff, formatMoney } from "./money.mjs";

function check(id, label, status, expected, actual, detail = "") {
  return { id, label, status, expected, actual, detail };
}
function moneyCheck(id, label, expected, actual, detail = "") {
  if (expected == null || actual == null) {
    return check(id, label, "warn", expected, actual, detail || "Missing value; cannot verify.");
  }
  return check(id, label, expected === actual ? "pass" : "fail", expected, actual, detail);
}

/** @param {import("./types").Bill} bill @returns {import("./types").Check[]} */
export function verifyBill(bill) {
  const checks = [];
  const cats = bill.categories ?? {};
  checks.push(moneyCheck(
    "categories-sum", "Plans + Equipment + Services + One-time = current charges",
    bill.currentChargesCents,
    sumCents([cats.plans, cats.equipment, cats.services, cats.oneTime]),
  ));
  for (const [section, key] of [["PLANS", "plans"], ["EQUIPMENT", "equipment"], ["SERVICES", "services"], ["ONE-TIME CHARGES", "oneTime"]]) {
    const st = bill.sectionTotals?.[section];
    if (st) checks.push(moneyCheck(`section-${key}`, `${section} section total matches summary`, cats[key], st.cents, `p.${st.page}`));
  }
  const lines = bill.lines ?? [];
  checks.push(moneyCheck(
    "lines-total", "Per-line totals sum to current charges",
    bill.currentChargesCents,
    sumCents(lines.map((l) => l.charges.total?.cents)),
  ));
  for (const col of ["plans", "equipment", "services", "oneTime"]) {
    if (cats[col] == null) continue;
    checks.push(moneyCheck(
      `lines-${col}`, `Per-line ${col} column sums to category`,
      cats[col],
      sumCents(lines.map((l) => l.charges[col]?.cents)),
    ));
  }
  if (bill.pastDueCents != null) {
    checks.push(moneyCheck("past-due", "Past-due narrative matches balance forward", bill.pastDueCents, bill.balanceForwardCents));
  }
  if (bill.currentChargesNarrativeCents != null) {
    checks.push(moneyCheck("current-narrative", "Regular-charges narrative matches current charges", bill.currentChargesNarrativeCents, bill.currentChargesCents));
  }
  const savings = bill.savings ?? { totalCents: null, parts: {} };
  if (savings.totalCents != null) {
    checks.push(moneyCheck("savings-sum", "YOU SAVED parts sum to savings total", savings.totalCents, sumCents(Object.values(savings.parts ?? {}))));
  }
  const usage = bill.usageSummary ?? { totalGB: null, perLine: [], talkMinutes: null, messages: null };
  if (usage.totalGB != null && usage.perLine?.length) {
    const sum = usage.perLine.reduce((a, p) => a + p.gb, 0);
    checks.push(check("gb-sum", "Per-line GB sums to YOU USED total",
      Math.abs(sum - usage.totalGB) < 0.015 ? "pass" : "fail",
      usage.totalGB, Math.round(sum * 100) / 100));
  }
  for (const cat of ["plans", "equipment", "services", "oneTime"]) {
    const items = (bill.chargeItems ?? []).filter((i) => i.category === cat && !i.informational);
    if (!items.length || cats[cat] == null) continue;
    checks.push(moneyCheck(`items-${cat}`, `Detailed ${cat} items sum to category`, cats[cat], sumCents(items.map((i) => i.cents))));
  }
  const equip = bill.equipment ?? [];
  if (equip.length) {
    checks.push(moneyCheck("equipment-net", "Device nets sum to equipment category", cats.equipment, sumCents(equip.map((e) => e.netCents))));
    for (const e of equip) {
      if (e.installmentCents != null && e.promoCreditCents != null) {
        checks.push(moneyCheck(`eip-net-${e.phone}`, `${e.device}: installment + promo = net`, e.netCents, e.installmentCents + e.promoCreditCents));
      }
    }
    const ids = equip.map((e) => e.agreementId).filter(Boolean);
    const dup = ids.find((id, i) => ids.indexOf(id) !== i);
    if (dup) {
      checks.push(check("eip-duplicate-id", "Duplicate equipment agreement ID across lines", "warn", null, null,
        "The bill prints the same agreement ID/balance on two lines; tracked per line, not deduped."));
    }
  }
  // Purchases split across two charge lines: subscriptions under
  // THIRD PARTY SERVICES, one-off purchases under ONE-TIME CHARGES
  // as "Third-party purchases" (Feb 2022, Feb 2023).
  const tpItems = (bill.chargeItems ?? []).filter((i) =>
    i.section === "THIRD PARTY SERVICES"
    || (i.section === "ONE-TIME CHARGES" && i.label === "Third-party purchases"));
  if (tpItems.length && bill.thirdParty?.length) {
    checks.push(moneyCheck("third-party", "Third-party purchases tie to third-party charges",
      sumCents(tpItems.map((i) => i.cents)), sumCents(bill.thirdParty.map((t) => t.cents))));
  }
  if (bill.source?.declaredPages && bill.source.declaredPages !== bill.source.pages) {
    checks.push(check("page-count", "PDF page count matches bill footer", "warn", bill.source.declaredPages, bill.source.pages));
  }
  // Usage appendix tie-outs
  const rows = bill.usageDetail ?? [];
  for (const total of bill.usageSectionTotals ?? []) {
    const mine = rows.filter((r) => r.phone === total.phone && r.section === total.section);
    if (total.section === "TALK" && total.amount != null) {
      checks.push(check(`usage-talk-${total.phone}`, `Talk minutes tie out (${total.phone})`,
        mine.reduce((a, r) => a + (r.minutes ?? 0), 0) === total.amount ? "pass" : "fail",
        total.amount, mine.reduce((a, r) => a + (r.minutes ?? 0), 0)));
    }
    if (total.section === "DATA" && total.amount != null) {
      const mb = mine.reduce((a, r) => a + (r.mb ?? 0), 0);
      checks.push(check(`usage-data-${total.phone}`, `Data MB ties out (${total.phone})`,
        Math.abs(mb - total.amount) < 0.01 ? "pass" : "fail",
        total.amount, Math.round(mb * 10000) / 10000));
    }
    if (total.section === "TEXT") {
      checks.push(check(`usage-text-${total.phone}`, `Text rows counted (${total.phone})`, "pass", null, mine.length,
        "Bill prints no message-count total per line; count is from parsed rows."));
    }
  }
  if (rows.length && usage.talkMinutes != null) {
    const talk = rows.filter((r) => r.section === "TALK");
    const mins = talk.reduce((a, r) => a + (r.minutes ?? 0), 0);
    // YOU USED excludes Directory Assistance minutes (Dec 2024: 7,
    // Feb 2025: 6 — exactly the gap both times).
    const dirAsst = talk.filter((r) => /^Dir Asst/.test(r.description ?? ""))
      .reduce((a, r) => a + (r.minutes ?? 0), 0);
    checks.push(check("usage-talk-total", "Appendix talk minutes match YOU USED",
      mins - dirAsst === usage.talkMinutes ? "pass" : "fail", usage.talkMinutes, mins - dirAsst,
      dirAsst ? `Excludes ${dirAsst} Directory Assistance minutes, which YOU USED does not count.` : undefined));
  }
  if (rows.length && usage.messages != null) {
    const msgs = rows.filter((r) => r.section === "TEXT").length;
    checks.push(check("usage-text-total", "Appendix messages match YOU USED", msgs === usage.messages ? "pass" : "fail", usage.messages, msgs));
  }
  return checks;
}

/** @param {import("./types").Bill[]} bills @returns {import("./types").Check[]} */
export function verifyHistory(bills) {
  // bills: one account, sorted by sortDate, merged summary+detailed.
  const findings = [];
  for (let i = 1; i < bills.length; i++) {
    const prev = bills[i - 1];
    const cur = bills[i];
    const gap = monthDiff(monthKey(prev.sortDate) ?? "", monthKey(cur.sortDate) ?? "");
    if (gap > 1) {
      findings.push({ kind: "gap", severity: "warn", bill: cur,
        text: `${gap - 1} missing bill month(s) between ${monthKey(prev.sortDate)} and ${monthKey(cur.sortDate)}.` });
    }
    if (gap === 1 && cur.lastBill?.amountCents != null && prev.totalDueCents != null) {
      const ok = cur.lastBill.amountCents === prev.totalDueCents
        || cur.lastBill.paidCents === prev.totalDueCents;
      findings.push({ kind: "chain", severity: ok ? "pass" : "warn", bill: cur,
        text: ok
          ? `Last-bill reference ties to ${monthKey(prev.sortDate)} total due.`
          : `Last-bill reference ${formatMoney(cur.lastBill.amountCents)} does not match ` +
            `${monthKey(prev.sortDate)} total due ${formatMoney(prev.totalDueCents)} ` +
            `(difference ${formatMoney(cur.lastBill.amountCents - prev.totalDueCents)}; ` +
            `partial payment, credit, or a charge/credit between bills).` });
    }
    // Equipment progression
    for (const e of cur.equipment ?? []) {
      const before = (prev.equipment ?? []).find((x) => x.phone === e.phone && x.device === e.device);
      if (!before || e.installmentN == null || before.installmentN == null) continue;
      const dn = e.installmentN - before.installmentN;
      if (dn !== gap) {
        findings.push({ kind: "eip-progress", severity: "warn", bill: cur,
          text: `${e.device}: installment advanced ${dn} over ${gap} month(s).` });
      } else if (e.balanceCents != null && before.balanceCents != null && e.installmentCents != null) {
        const expected = before.balanceCents - e.installmentCents * gap;
        if (expected !== e.balanceCents) {
          findings.push({ kind: "eip-balance", severity: "warn", bill: cur,
            text: `${e.device}: balance did not decrement by exactly the installment.` });
        }
      }
    }
    // Line lifecycle + price moves
    const prevLines = new Map((prev.lines ?? []).filter((l) => l.phone).map((l) => [l.phone, l]));
    const curLines = new Map((cur.lines ?? []).filter((l) => l.phone).map((l) => [l.phone, l]));
    for (const [phone, line] of curLines) {
      if (!prevLines.has(phone)) {
        findings.push({ kind: "line-added", severity: "info", bill: cur, text: `Line ${phone} (${line.type}) first appears.` });
      } else {
        const before = prevLines.get(phone);
        if (!before) continue;
        if (line.status && line.status !== before.status) {
          findings.push({ kind: "line-status", severity: "info", bill: cur, text: `Line ${phone} status: ${line.status}.` });
        }
        const delta = (line.charges.total?.cents ?? 0) - (before.charges.total?.cents ?? 0);
        if (gap === 1 && delta !== 0) {
          findings.push({ kind: "line-price", severity: "info", bill: cur, deltaCents: delta,
            text: `Line ${phone} total moved ${delta > 0 ? "+" : ""}${delta} cents vs prior bill.` });
        }
      }
    }
    for (const phone of prevLines.keys()) {
      if (!curLines.has(phone)) {
        findings.push({ kind: "line-removed", severity: "info", bill: cur, text: `Line ${phone} no longer appears.` });
      }
    }
  }
  return findings;
}
