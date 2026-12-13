// Fictional demo dataset. Every name, number, and amount here is invented;
// it exists so the dashboard is explorable before any real bill is dropped
// in, and so screenshots never show real data.

/** @returns {import("./types").Bill[]} */
export function demoBills() {
  const bills = [];
  const phones = ["(555) 010-1001", "(555) 010-1002", "(555) 010-1003"];
  let balance = 54999;
  for (let i = 0; i < 14; i++) {
    const month = new Date(Date.UTC(2024, 0 + i, 28));
    const sortDate = month.toISOString().slice(0, 10);
    const plans = i < 8 ? 14500 : 15500; // a plan price step in month 9
    const equipment = i < 11 ? 975 : -9; // second device promo outlives first
    const services = i % 5 === 4 ? 2499 : 1895;
    const oneTime = i === 6 ? 2000 : 0;
    const current = plans + equipment + services + oneTime;
    const gb = [42.5 + i * 1.7, 18.25, 3.4];
    const usageDetail = [];
    for (let d = 1; d <= 12; d++) {
      usageDetail.push({ phone: phones[0], section: "DATA", date: sortDate.slice(0, 8) + String(d).padStart(2, "0"),
        service: "Mobile Internet", mb: 900 + d * 137, costCents: 0, page: 5 });
      usageDetail.push({ phone: phones[0], section: "TALK", date: sortDate.slice(0, 8) + String(d).padStart(2, "0"),
        time: `${(d % 12) + 1}:15 PM`, direction: d % 2 ? "OUT" : "IN", who: "(555) 010-2000",
        description: "to Exampletown/VA", minutes: 3 + d, costCents: 0, page: 5 });
      usageDetail.push({ phone: phones[1], section: "TEXT", date: sortDate.slice(0, 8) + String(d).padStart(2, "0"),
        time: "9:05 AM", direction: "IN", who: "(555) 010-3000", description: "Exampletown, VA",
        type: "TXT", costCents: 0, page: 6 });
    }
    bills.push({
      ok: true, kind: "detailed", era: "issue", account: "555010999",
      periodStart: null, periodEnd: null, issueDate: sortDate, sortDate,
      dueDate: sortDate, totalDueCents: current, balanceForwardCents: 0,
      currentChargesCents: current, pastDueCents: null,
      categories: { plans, equipment, services, oneTime },
      sectionTotals: { PLANS: { cents: plans, page: 2 }, EQUIPMENT: { cents: equipment, page: 2 }, SERVICES: { cents: services, page: 3 } },
      lines: [
        { id: "Account", phone: null, label: "Account", type: "Account", status: null, page: 2,
          charges: { plans: { cents: plans - 4500 }, equipment: { cents: null }, services: { cents: 0 }, oneTime: { cents: null }, total: { cents: plans - 4500 } } },
        { id: phones[0], phone: phones[0], label: phones[0], type: "Voice", status: null, page: 2, usageGB: gb[0],
          charges: { plans: { cents: 0, flag: "included" }, equipment: { cents: i < 11 ? 984 : 0 }, services: { cents: null }, oneTime: { cents: oneTime || null }, total: { cents: (i < 11 ? 984 : 0) + oneTime } } },
        { id: phones[1], phone: phones[1], label: phones[1], type: "Voice", status: null, page: 2, usageGB: gb[1],
          charges: { plans: { cents: 2500 }, equipment: { cents: -9 }, services: { cents: services }, oneTime: { cents: null }, total: { cents: 2500 - 9 + services } } },
        { id: phones[2], phone: phones[2], label: phones[2], type: "Wearable", status: null, page: 2, usageGB: gb[2],
          charges: { plans: { cents: 2000 }, equipment: { cents: null }, services: { cents: null }, oneTime: { cents: null }, total: { cents: 2000 } } },
      ],
      chargeItems: [
        { section: "VOICE LINES", category: "plans", phone: null, account: true, label: "Example Unlimited Plus", cents: plans - 4500, includedDiscounts: [{ cents: 1000, label: "AutoPay Discount" }], page: 2 },
        { section: "VOICE LINES", category: "plans", phone: phones[1], account: false, label: "Example Unlimited AAL", cents: 2500, includedDiscounts: [], page: 2 },
        { section: "WEARABLE", category: "plans", phone: phones[2], account: false, label: "Watch data (paired)", cents: 2000, includedDiscounts: [], page: 2 },
        { section: "HANDSETS", category: "equipment", phone: phones[0], account: false, label: "Example Phone 15", cents: i < 11 ? 984 : 0, includedDiscounts: [], page: 2 },
        { section: "HANDSETS", category: "equipment", phone: phones[1], account: false, label: "Example Watch 6", cents: -9, includedDiscounts: [], page: 2 },
        { section: "PROTECTION PLAN", category: "services", phone: phones[1], account: false, label: "Protection Plan Tier 3", cents: services, includedDiscounts: [], page: 3 },
        ...(oneTime ? [{ section: "OTHER ONE-TIME CHARGES", category: "oneTime", phone: phones[0], account: false, label: "Restore From Suspend", cents: oneTime, includedDiscounts: [], page: 3 }] : []),
      ],
      equipment: [
        { phone: phones[0], device: "Example Phone 15", netCents: i < 11 ? 984 : 0,
          installmentCents: 2292, promoCreditCents: i < 11 ? -1308 : -2292, promoLabel: "Example Promo",
          agreementId: "555000111", balanceCents: Math.max(balance - 2292 * i, 0),
          installmentN: Math.min(i + 14, 24), installmentOf: 24, page: 2 },
        { phone: phones[1], device: "Example Watch 6", netCents: -9,
          installmentCents: 1575, promoCreditCents: -1584, promoLabel: "Example Watch Promo",
          agreementId: "555000222", balanceCents: Math.max(36225 - 1575 * i, 0),
          installmentN: i + 2, installmentOf: 24, page: 2 },
      ],
      savings: { totalCents: 1000 + 2000 + 699 + (i < 11 ? 1308 + 1584 : 2292 + 1584),
        parts: { autopay: 1000, service: 2000, subscription: 699, device: i < 11 ? 1308 + 1584 : 2292 + 1584 } },
      usageSummary: { totalGB: Math.round((gb[0] + gb[1] + gb[2]) * 100) / 100,
        perLine: phones.map((phone, k) => ({ phone, label: phone, gb: gb[k], page: 2 })),
        talkMinutes: usageDetail.filter((r) => r.section === "TALK").reduce((a, r) => a + r.minutes, 0),
        messages: usageDetail.filter((r) => r.section === "TEXT").length },
      usageDetail,
      usageSectionTotals: [],
      thirdParty: [],
      taxesFees: { additional: [], included: [] },
      autopay: { state: "scheduled", date: sortDate, method: "Visa", last4: "0000" },
      lastBill: i === 0 ? null : { amountCents: null, paidCents: null, paidDate: null },
      regularCharges: { category: "plans", rangeLabel: "", cents: plans, page: 2 },
      source: { fileName: "demo", pages: 18, declaredPages: 18 },
      warnings: [],
      fingerprint: `demo|${sortDate}`,
    });
    if (i > 0) {
      const prev = bills[i - 1];
      bills[i].lastBill = { amountCents: prev.totalDueCents, paidCents: prev.totalDueCents, paidDate: sortDate };
    }
  }
  return bills;
}
