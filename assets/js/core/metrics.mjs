// Merging, dedupe, range filtering, and every aggregate the dashboard
// shows. Pure functions over parsed bills; the UI renders, this computes.

import { sumCents, monthKey, addMonths, monthDiff } from "./money.mjs";
import { maskPhone, maskAccount } from "./lines.mjs";

/** @param {import("./types").Bill[]} bills @returns {{ bills: import("./types").Bill[], conflicts: { key: string, kept: import("./types").Bill, rejected: import("./types").Bill }[] }} */
export function mergeBills(bills) {
  // Same account + sort month: a Detailed bill supersedes its Summary twin
  // (same front section, plus the usage appendix). Exact duplicates by
  // content fingerprint collapse. Different totals for the same month are
  // kept apart and flagged by the caller via `conflicts`.
  const byKey = new Map();
  const conflicts = [];
  for (const bill of bills) {
    const key = `${bill.account}|${monthKey(bill.sortDate)}`;
    const existing = byKey.get(key);
    if (!existing) { byKey.set(key, bill); continue; }
    if (existing.fingerprint === bill.fingerprint) {
      existing.source.mergedFiles = [...(existing.source.mergedFiles ?? []), bill.source?.fileName];
      continue;
    }
    if (existing.totalDueCents === bill.totalDueCents && existing.kind !== bill.kind) {
      const detailed = existing.kind === "detailed" ? existing : bill;
      const summary = existing.kind === "detailed" ? bill : existing;
      detailed.source.mergedFiles = [...(detailed.source.mergedFiles ?? []), summary.source?.fileName];
      byKey.set(key, detailed);
      continue;
    }
    conflicts.push({ key, kept: existing, rejected: bill });
  }
  const merged = [...byKey.values()].sort((a, b) => (a.sortDate < b.sortDate ? -1 : 1));
  return { bills: merged, conflicts };
}

/** @param {import("./types").Bill[]} bills @returns {Map<string, import("./types").Bill[]>} */
export function groupByAccount(bills) {
  const groups = new Map();
  for (const bill of bills) {
    if (!groups.has(bill.account)) groups.set(bill.account, []);
    groups.get(bill.account).push(bill);
  }
  return groups;
}

/** @param {import("./types").Bill[]} bills @param {string | null} fromKey @param {string | null} toKey @returns {import("./types").Bill[]} */
export function filterRange(bills, fromKey, toKey) {
  return bills.filter((b) => {
    const k = monthKey(b.sortDate) ?? "";
    return (!fromKey || k >= fromKey) && (!toKey || k <= toKey);
  });
}

/** @param {import("./types").Bill[]} bills */
export function summarize(bills) {
  const currents = bills.map((b) => b.currentChargesCents).filter((v) => v != null);
  const sorted = [...currents].sort((a, b) => a - b);
  const median = sorted.length
    ? (sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2)
    : null;
  return {
    count: bills.length,
    from: bills[0]?.sortDate ?? null,
    to: bills[bills.length - 1]?.sortDate ?? null,
    totalCurrentCents: sumCents(currents),
    totalDueCents: sumCents(bills.map((b) => b.totalDueCents)),
    averageCurrentCents: currents.length ? Math.round(sumCents(currents) / currents.length) : null,
    medianCurrentCents: median,
    minCurrentCents: sorted[0] ?? null,
    maxCurrentCents: sorted[sorted.length - 1] ?? null,
    categories: {
      plans: sumCents(bills.map((b) => b.categories?.plans)),
      equipment: sumCents(bills.map((b) => b.categories?.equipment)),
      services: sumCents(bills.map((b) => b.categories?.services)),
      oneTime: sumCents(bills.map((b) => b.categories?.oneTime)),
    },
    savingsCents: sumCents(bills.map((b) => b.savings?.totalCents)),
    dataGB: Math.round(bills.reduce((a, b) => a + (b.usageSummary?.totalGB ?? 0), 0) * 100) / 100,
    talkMinutes: sumCents(bills.map((b) => b.usageSummary?.talkMinutes)),
    messages: sumCents(bills.map((b) => b.usageSummary?.messages)),
  };
}

/** @param {import("./types").Bill[]} bills */
export function byLine(bills) {
  const map = new Map();
  for (const bill of bills) {
    for (const line of bill.lines ?? []) {
      const key = line.phone ?? line.label;
      if (!map.has(key)) {
        map.set(key, { key, phone: line.phone, label: line.label, type: line.type, months: 0,
          plans: 0, equipment: 0, services: 0, oneTime: 0, total: 0, dataGB: 0, statuses: new Set() });
      }
      const row = map.get(key);
      row.months += 1;
      row.type = line.type;
      for (const col of ["plans", "equipment", "services", "oneTime", "total"]) {
        row[col] += line.charges[col]?.cents ?? 0;
      }
      row.dataGB += line.usageGB ?? 0;
      if (line.status) row.statuses.add(line.status);
    }
  }
  return [...map.values()]
    .map((r) => ({ ...r, statuses: [...r.statuses], dataGB: Math.round(r.dataGB * 100) / 100,
      avgMonthlyCents: r.months ? Math.round(r.total / r.months) : 0 }))
    .sort((a, b) => b.total - a.total);
}

/** @param {import("./types").Bill[]} bills */
export function byDevice(bills) {
  const map = new Map();
  for (const bill of bills) {
    for (const e of bill.equipment ?? []) {
      const key = `${e.phone}|${e.device}`;
      if (!map.has(key)) {
        map.set(key, { key, phone: e.phone, device: e.device, months: 0, netCents: 0,
          installmentCents: 0, promoCreditCents: 0, latest: null, latestBill: null });
      }
      const row = map.get(key);
      row.months += 1;
      row.netCents += e.netCents ?? 0;
      row.installmentCents += e.installmentCents ?? 0;
      row.promoCreditCents += e.promoCreditCents ?? 0;
      if (!row.latestBill || (bill.sortDate ?? "") >= row.latestBill) { row.latest = e; row.latestBill = bill.sortDate; }
    }
  }
  return [...map.values()].map((r) => {
    const e = r.latest;
    const remaining = e && e.installmentOf != null && e.installmentN != null
      ? e.installmentOf - e.installmentN : null;
    return { ...r, remainingPayments: remaining,
      payoffMonth: remaining != null && r.latestBill ? monthKey(addMonths(r.latestBill, remaining)) : null,
      balanceCents: e?.balanceCents ?? null,
      monthlyNetCents: e?.netCents ?? null };
  }).sort((a, b) => b.netCents - a.netCents);
}

/** @param {import("./types").Bill[]} bills */
export function byService(bills) {
  // Recurring service/subscription inventory from detailed charge items.
  const map = new Map();
  for (const bill of bills) {
    for (const item of bill.chargeItems ?? []) {
      if (item.category !== "services" || item.informational) continue;
      const key = item.label.replace(/\s*\([^)]*value\)\s*$/, "").trim();
      if (!map.has(key)) {
        map.set(key, { key, label: key, section: item.section, months: 0, totalCents: 0,
          firstSeen: bill.sortDate, lastSeen: bill.sortDate, amounts: new Set(), phone: item.phone });
      }
      const row = map.get(key);
      row.months += 1;
      row.totalCents += item.cents;
      row.lastSeen = bill.sortDate;
      row.amounts.add(item.cents);
    }
  }
  return [...map.values()]
    .map((r) => ({ ...r, amounts: [...r.amounts].sort((a, b) => a - b),
      avgMonthlyCents: r.months ? Math.round(r.totalCents / r.months) : 0 }))
    .sort((a, b) => b.totalCents - a.totalCents);
}

/** @param {import("./types").Bill[]} bills */
export function paymentEvents(bills) {
  // Bills only reference payments; they are not a payment ledger. Each
  // "thanks for paying your last bill of $X on <date>" is one observed
  // payment, deduped across bills. Scheduled/failed AutoPay are events
  // of their own kind. Gaps in the bill set mean missing payments.
  const seen = new Set();
  const events = [];
  const push = (event) => {
    const key = `${event.kind}|${event.date}|${event.cents}`;
    if (seen.has(key)) return;
    seen.add(key);
    events.push(event);
  };
  for (const bill of bills) {
    if (bill.lastBill?.paidCents != null && bill.lastBill?.paidDate) {
      push({ kind: "paid", date: bill.lastBill.paidDate, cents: bill.lastBill.paidCents,
        detail: `Referenced on ${monthKey(bill.sortDate)} bill` });
    }
    if (bill.autopay?.state === "scheduled") {
      push({ kind: "scheduled", date: bill.autopay.date, cents: bill.totalDueCents,
        detail: `AutoPay ${bill.autopay.method ?? ""} ••••${bill.autopay.last4 ?? ""}`.trim() });
    }
    if (bill.autopay?.state === "failed") {
      push({ kind: "failed", date: bill.sortDate, cents: bill.pastDueCents,
        detail: `AutoPay unsuccessful (${monthKey(bill.sortDate)} bill)` });
    }
    if ((bill.balanceForwardCents ?? 0) !== 0) {
      push({ kind: "balance-forward", date: bill.sortDate, cents: bill.balanceForwardCents,
        detail: (bill.balanceForwardCents ?? 0) > 0 ? "Past due carried into this bill" : "Credit carried into this bill" });
    }
  }
  return events.sort((a, b) => (a.date < b.date ? -1 : 1));
}

/**
 * Paid-by breakdown: one row per invoice, payment facts taken from the
 * NEXT bill's last-bill reference (paid amount/date, credits), method
 * attributed only when the payment matches this bill's scheduled
 * AutoPay date or amount. Bills state the scheduled method, not the
 * method a past payment used, so anything else is "Not stated".
 * @param {import("./types").Bill[]} bills
 */
export function paidBy(bills) {
  const sorted = [...bills].sort((a, b) => ((a.sortDate ?? "") < (b.sortDate ?? "") ? -1 : 1));
  const rows = sorted.map((bill, i) => {
    // Next bill on the SAME account (combined view mixes accounts).
    const next = sorted.slice(i + 1).find((b) => b.account === bill.account);
    const consecutive = Boolean(next) && monthDiff(monthKey(bill.sortDate) ?? "", monthKey(next?.sortDate) ?? "") === 1;
    const ref = consecutive && next ? next.lastBill : null;
    const paidCents = ref?.paidCents ?? null;
    const creditsCents = ref?.creditsCents ?? null;
    const applied = (paidCents ?? 0) + (creditsCents ?? 0);
    /** @type {string | null} */
    let method = null;
    if (paidCents != null && bill.autopay?.state === "scheduled"
        && (ref?.paidDate === bill.autopay.date || paidCents === bill.totalDueCents)) {
      method = `AutoPay ${bill.autopay.method ?? ""} ••••${bill.autopay.last4 ?? ""}`.trim();
    }
    let status;
    if (!next) status = "Latest bill — payment not yet referenced";
    else if (!consecutive) status = "Next bill missing — payment unknown";
    else if (paidCents == null && creditsCents == null) status = "No payment referenced";
    else if (applied > (bill.totalDueCents ?? 0)) status = "Settled — credit carried forward";
    else if (applied === bill.totalDueCents) status = creditsCents ? "Settled — paid + credits" : "Paid in full";
    else status = "Partial — remainder carried forward";
    return {
      month: monthKey(bill.sortDate) ?? "",
      account: bill.account,
      totalDueCents: bill.totalDueCents,
      paidCents,
      paidDate: ref?.paidDate ?? null,
      creditsCents,
      balanceForwardCents: consecutive ? (next?.balanceForwardCents ?? null) : null,
      method: paidCents == null ? null : (method ?? "Not stated on bill"),
      status,
    };
  });
  const byMethod = new Map();
  for (const row of rows) {
    if (row.paidCents == null) continue;
    const entry = byMethod.get(row.method) ?? { method: row.method, payments: 0, totalCents: 0 };
    entry.payments += 1;
    entry.totalCents += row.paidCents;
    byMethod.set(row.method, entry);
  }
  return {
    rows,
    methodTotals: [...byMethod.values()].sort((a, b) => b.totalCents - a.totalCents),
    totalPaidCents: rows.reduce((a, r) => a + (r.paidCents ?? 0), 0),
    totalCreditsCents: rows.reduce((a, r) => a + (r.creditsCents ?? 0), 0),
  };
}

/** @param {import("./types").Bill[]} bills */
export function usageAggregates(bills) {
  const rows = bills.flatMap((b) => (b.usageDetail ?? []).map((r) => ({ ...r, billMonth: monthKey(b.sortDate) ?? "" })));
  const contacts = new Map();
  const heat = Array.from({ length: 7 }, () => Array(24).fill(0));
  const monthHeat = [...bills]
    .sort((a, b) => ((a.sortDate ?? "") < (b.sortDate ?? "") ? -1 : 1))
    .filter((b) => (b.usageDetail ?? []).length)
    .map((b) => ({ month: monthKey(b.sortDate) ?? "", hours: Array(24).fill(0) }));
  const monthHeatByMonth = new Map(monthHeat.map((m) => [m.month, m.hours]));
  const dataByDay = new Map();
  for (const row of rows) {
    if (row.section === "TALK" || row.section === "TEXT") {
      const key = row.who;
      if (!contacts.has(key)) contacts.set(key, {
        who: key, talkMinutes: 0, calls: 0, messages: 0,
        inCalls: 0, outCalls: 0, inMessages: 0, outMessages: 0,
        longestCall: 0, firstSeen: null, lastSeen: null,
        byLine: new Map(), byMonth: new Map(), types: new Map(),
        weekdayHour: Array.from({ length: 7 }, () => Array(24).fill(0)),
      });
      const c = contacts.get(key);
      const lineEntry = c.byLine.get(row.phone) ?? { phone: row.phone, talkMinutes: 0, calls: 0, messages: 0 };
      const monthEntry = c.byMonth.get(row.billMonth) ?? { month: row.billMonth, talkMinutes: 0, messages: 0 };
      if (row.section === "TALK") {
        c.talkMinutes += row.minutes; c.calls += 1;
        if (row.direction === "IN") c.inCalls += 1; else c.outCalls += 1;
        c.longestCall = Math.max(c.longestCall, row.minutes ?? 0);
        lineEntry.talkMinutes += row.minutes; lineEntry.calls += 1;
        monthEntry.talkMinutes += row.minutes;
        const typeMatch = (row.description ?? "").match(/ (F|W|R|A|-)$/);
        const typeName = { F: "Mobile2Mobile", W: "Wi-Fi", R: "Roaming", A: "Call waiting", "-": "Standard" }[typeMatch?.[1] ?? "-"];
        c.types.set(typeName, (c.types.get(typeName) ?? 0) + 1);
      } else {
        c.messages += 1;
        if (row.direction === "IN") c.inMessages += 1; else c.outMessages += 1;
        lineEntry.messages += 1;
        monthEntry.messages += 1;
        if (row.type) c.types.set(row.type, (c.types.get(row.type) ?? 0) + 1);
      }
      c.byLine.set(row.phone, lineEntry);
      c.byMonth.set(row.billMonth, monthEntry);
      if (row.date) {
        if (!c.firstSeen || row.date < c.firstSeen) c.firstSeen = row.date;
        if (!c.lastSeen || row.date > c.lastSeen) c.lastSeen = row.date;
      }
      if (row.date && row.time) {
        const [y, m, d] = row.date.split("-").map(Number);
        const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
        const tm = row.time.match(/([0-9]{1,2}):[0-9]{2} ([AP]M)/);
        if (tm) {
          let hour = Number(tm[1]) % 12;
          if (tm[2] === "PM") hour += 12;
          heat[weekday][hour] += 1;
          const mh = monthHeatByMonth.get(row.billMonth);
          if (mh) mh[hour] += 1;
          c.weekdayHour[weekday][hour] += 1;
        }
      }
    }
    if (row.section === "DATA" && row.date) {
      dataByDay.set(row.date, (dataByDay.get(row.date) ?? 0) + row.mb);
    }
  }
  return {
    rowCount: rows.length,
    talkRows: rows.filter((r) => r.section === "TALK").length,
    textRows: rows.filter((r) => r.section === "TEXT").length,
    dataRows: rows.filter((r) => r.section === "DATA").length,
    topContacts: [...contacts.values()]
      .sort((a, b) => (b.talkMinutes + b.messages) - (a.talkMinutes + a.messages)).slice(0, 15)
      .map((c) => {
        let peak = { weekday: 0, hour: 0, count: 0 };
        c.weekdayHour.forEach((hours, weekday) => hours.forEach((count, hour) => {
          if (count > peak.count) peak = { weekday, hour, count };
        }));
        return {
          ...c,
          byLine: [...c.byLine.values()].sort((a, b) => (b.talkMinutes + b.messages) - (a.talkMinutes + a.messages)),
          byMonth: [...c.byMonth.values()].sort((a, b) => (a.month < b.month ? -1 : 1)),
          types: [...c.types.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
          peak,
          avgCallMinutes: c.calls ? Math.round((c.talkMinutes / c.calls) * 10) / 10 : 0,
        };
      }),
    heat,
    monthHeat,
    dataByDay: [...dataByDay.entries()].sort().map(([date, mb]) => ({ date, mb: Math.round(mb * 10) / 10 })),
  };
}

/** @param {import("./types").Bill[]} bills */
export function knownFutureChanges(bills) {
  // Only changes whose dates are printed on the bills: equipment payoff /
  // promo end. Anything else would be a forecast, and is not claimed.
  const changes = [];
  for (const device of byDevice(bills)) {
    if (device.remainingPayments != null && device.remainingPayments > 0) {
      changes.push({
        month: device.payoffMonth,
        text: `${device.device} (${maskPhone(device.phone)}) final installment; net ${device.monthlyNetCents} cents/mo ends, balance ${device.balanceCents} cents.`,
        deltaCents: -(device.monthlyNetCents ?? 0),
      });
    }
  }
  return changes.sort((a, b) => (a.month < b.month ? -1 : 1));
}

function csvEscape(value) {
  const s = String(value ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
function toCsv(headers, rows) {
  return [headers.join(","), ...rows.map((r) => r.map(csvEscape).join(","))].join("\n") + "\n";
}

/** @param {import("./types").Bill[]} bills @param {string} kind @param {{ redacted?: boolean }} [options] @returns {string} */
export function exportCsv(bills, kind, { redacted = true } = {}) {
  const phone = (p) => (redacted ? maskPhone(p) : p ?? "");
  if (kind === "bills") {
    return toCsv(
      ["account", "bill_month", "kind", "due_date", "total_due_cents", "current_charges_cents", "balance_forward_cents", "plans_cents", "equipment_cents", "services_cents", "one_time_cents", "savings_cents", "data_gb", "talk_minutes", "messages"],
      bills.map((b) => [redacted ? maskAccount(b.account) : b.account, monthKey(b.sortDate), b.kind, b.dueDate,
        b.totalDueCents, b.currentChargesCents, b.balanceForwardCents, b.categories?.plans, b.categories?.equipment,
        b.categories?.services, b.categories?.oneTime, b.savings?.totalCents, b.usageSummary?.totalGB,
        b.usageSummary?.talkMinutes, b.usageSummary?.messages]),
    );
  }
  if (kind === "lines") {
    return toCsv(
      ["bill_month", "line", "type", "status", "plans_cents", "equipment_cents", "services_cents", "one_time_cents", "total_cents", "data_gb"],
      bills.flatMap((b) => (b.lines ?? []).map((l) => [monthKey(b.sortDate), phone(l.phone) || l.label, l.type, l.status ?? "",
        l.charges.plans?.cents, l.charges.equipment?.cents, l.charges.services?.cents,
        l.charges.oneTime?.cents, l.charges.total?.cents, l.usageGB ?? ""])),
    );
  }
  if (kind === "charges") {
    return toCsv(
      ["bill_month", "category", "section", "line", "label", "cents", "page"],
      bills.flatMap((b) => (b.chargeItems ?? []).filter((i) => !i.informational)
        .map((i) => [monthKey(b.sortDate), i.category, i.section, phone(i.phone), i.label, i.cents, i.page])),
    );
  }
  if (kind === "equipment") {
    return toCsv(
      ["bill_month", "line", "device", "net_cents", "installment_cents", "promo_credit_cents", "balance_cents", "installment_n", "installment_of"],
      bills.flatMap((b) => (b.equipment ?? []).map((e) => [monthKey(b.sortDate), phone(e.phone), e.device,
        e.netCents, e.installmentCents, e.promoCreditCents, e.balanceCents, e.installmentN, e.installmentOf])),
    );
  }
  if (kind === "payments") {
    return toCsv(["kind", "date", "cents", "detail"],
      paymentEvents(bills).map((e) => [e.kind, e.date, e.cents, e.detail]));
  }
  if (kind === "paidby") {
    return toCsv(
      ["bill_month", "total_due_cents", "paid_cents", "paid_date", "credits_cents", "balance_forward_cents", "method", "status"],
      paidBy(bills).rows.map((r) => [r.month, r.totalDueCents, r.paidCents ?? "", r.paidDate ?? "",
        r.creditsCents ?? "", r.balanceForwardCents ?? "",
        redacted && r.method ? r.method.replace(/•+\d+/, "••••") : r.method ?? "", r.status]));
  }
  if (kind === "usage") {
    return toCsv(
      ["date", "line", "section", "time", "direction", "who", "description", "minutes", "mb", "cost_cents"],
      bills.flatMap((b) => (b.usageDetail ?? []).map((r) => [r.date ?? "", phone(r.phone), r.section,
        r.time ?? "", r.direction ?? "", redacted ? maskPhone(r.who) : r.who ?? "",
        r.description ?? r.service ?? "", r.minutes ?? "", r.mb ?? "", r.costCents])),
    );
  }
  throw new Error(`Unknown export kind: ${kind}`);
}

/** @param {import("./types").Bill[]} bills @param {{ redacted?: boolean }} [options] @returns {string} */
export function exportJson(bills, { redacted = true } = {}) {
  const clone = JSON.parse(JSON.stringify(bills));
  if (redacted) {
    for (const bill of clone) {
      bill.account = maskAccount(bill.account);
      for (const line of bill.lines ?? []) if (line.phone) { line.phone = maskPhone(line.phone); line.id = line.phone; line.label = line.phone; }
      for (const item of bill.chargeItems ?? []) if (item.phone) item.phone = maskPhone(item.phone);
      for (const e of bill.equipment ?? []) { e.phone = maskPhone(e.phone); e.agreementId = null; }
      for (const entry of bill.usageSummary?.perLine ?? []) if (entry.phone) { entry.phone = maskPhone(entry.phone); entry.label = entry.phone; }
      bill.usageDetail = [];
      bill.fingerprint = null;
      if (bill.autopay) bill.autopay.last4 = null;
    }
  }
  return JSON.stringify({ exportedAt: new Date().toISOString(), redacted, bills: clone }, null, 2);
}
