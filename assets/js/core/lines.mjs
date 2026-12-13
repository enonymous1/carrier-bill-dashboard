// Positional text reconstruction. Input pages are
// { width, height, items: [{ str, x, y, w, h }] } with y measured from the
// top of the page, whether the items came from PDF.js in the browser or
// from a test fixture. A flat text dump interleaves the bills' columns, so
// every parse starts from lines rebuilt inside an x-range (a column).

/** @param {import("./types").PdfPage} page @param {number} pageNumber @param {number} xMin @param {number} xMax @returns {import("./types").TextLine[]} */
export function linesInColumn(page, pageNumber, xMin, xMax) {
  const items = page.items
    .filter((it) => it.str.trim() !== "" && it.x >= xMin && it.x < xMax)
    .sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const item of items) {
    const tol = Math.max(2.2, item.h * 0.45);
    let line = lines.length ? lines[lines.length - 1] : null;
    if (!line || Math.abs(item.y - line.y) > tol) {
      line = { page: pageNumber, y: item.y, x: item.x, items: [] };
      lines.push(line);
    }
    line.items.push(item);
    line.x = Math.min(line.x, item.x);
  }
  for (const line of lines) {
    line.items.sort((a, b) => a.x - b.x);
    let text = "";
    let prevEnd = null;
    for (const item of line.items) {
      if (prevEnd != null && item.x - prevEnd > 0.5) text += " ";
      text += item.str;
      prevEnd = item.x + item.w;
    }
    line.text = text.replace(/\s+/g, " ").trim();
  }
  return lines.filter((l) => l.text !== "");
}

/** @param {import("./types").PdfPage} page @returns {string} */
export function pageText(page) {
  return page.items.map((i) => i.str).join(" ");
}

export const PHONE_RE = /\(([0-9]{3})\) ([0-9]{3})-([0-9]{4})/;

/** @param {string} text @returns {string | null} */
export function normalizePhone(text) {
  const m = String(text).match(PHONE_RE);
  return m ? `(${m[1]}) ${m[2]}-${m[3]}` : null;
}

/** @param {string | null | undefined} phone @returns {string} */
export function maskPhone(phone) {
  if (!phone) return "—";
  const digits = phone.replace(/[^0-9]/g, "");
  return digits.length >= 4 ? `•••-${digits.slice(-4)}` : phone;
}

/** @param {string | null | undefined} account @returns {string} */
export function maskAccount(account) {
  if (!account) return "—";
  return account.length > 4 ? `••••${account.slice(-4)}` : account;
}
