// Money is integer cents everywhere. Floats never touch amounts.

export function parseMoney(text) {
  if (text == null) return null;
  const m = String(text).trim().match(/^(-?)\$([0-9][0-9,]*)\.([0-9]{2})$/);
  if (!m) return null;
  const cents = Number(m[2].replace(/,/g, "")) * 100 + Number(m[3]);
  return m[1] === "-" ? -cents : cents;
}

export const MONEY_RE = /-?\$[0-9][0-9,]*\.[0-9]{2}/g;

export function findMoney(text) {
  const out = [];
  for (const m of String(text).matchAll(MONEY_RE)) {
    out.push({ text: m[0], cents: parseMoney(m[0]), index: m.index });
  }
  return out;
}

export function formatMoney(cents, { sign = false } = {}) {
  if (cents == null || Number.isNaN(cents)) return "—";
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const dollars = Math.floor(abs / 100).toLocaleString("en-US");
  const body = `$${dollars}.${String(abs % 100).padStart(2, "0")}`;
  if (neg) return `-${body}`;
  return sign && cents > 0 ? `+${body}` : body;
}

export function sumCents(values) {
  return values.reduce((a, v) => a + (v ?? 0), 0);
}

const MONTHS = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
};

export function parseBillDate(text) {
  // "Oct 28, 2021" -> "2021-10-28"
  const m = String(text).match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* ([0-9]{1,2}), ([0-9]{4})/);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[3]), MONTHS[m[1]], Number(m[2])));
  return d.toISOString().slice(0, 10);
}

export function parseShortDate(text, yearHint) {
  // "Sep 08" with a year hint; caller fixes Dec->Jan rollover.
  const m = String(text).match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]* ([0-9]{1,2})/);
  if (!m) return null;
  const d = new Date(Date.UTC(yearHint, MONTHS[m[1]], Number(m[2])));
  return d.toISOString().slice(0, 10);
}

export function addMonths(isoDate, months) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + months, d));
  return dt.toISOString().slice(0, 10);
}

export function monthKey(isoDate) {
  return isoDate ? isoDate.slice(0, 7) : null;
}

export function monthDiff(aKey, bKey) {
  const [ay, am] = aKey.split("-").map(Number);
  const [by, bm] = bKey.split("-").map(Number);
  return (by - ay) * 12 + (bm - am);
}

export function formatDate(isoDate) {
  if (!isoDate) return "—";
  const [y, m, d] = isoDate.split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[m - 1]} ${d}, ${y}`;
}

export function formatMonth(key) {
  if (!key) return "—";
  const [y, m] = key.split("-").map(Number);
  const names = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return `${names[m - 1]} ${y}`;
}
