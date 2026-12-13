// Backup export / re-import. A backup is the full-fidelity, private copy
// of every parsed bill (all accounts, usage detail, file hashes) so a
// user can move machines or add more bills later without re-parsing PDFs.
// It is deliberately distinct from the redacted share exports: a redacted
// file cannot be restored, because masked account numbers would corrupt
// account grouping and the usage rows are stripped. Restoring merges into
// existing data with the same rules as PDF import; it never replaces.

export const BACKUP_FORMAT = "carrier-bill-dashboard-backup";
export const BACKUP_VERSION = 1;

/** @param {import("./types").Bill[]} bills @param {string[]} [hashes] @returns {string} */
export function exportBackup(bills, hashes = []) {
  const allHashes = new Set(hashes);
  for (const bill of bills) {
    if (bill.source?.sha256) allHashes.add(bill.source.sha256);
  }
  return JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    bills,
    hashes: [...allHashes],
  }, null, 2);
}

function validateBill(bill, index, errors) {
  const where = `bill ${index + 1}`;
  if (!bill || typeof bill !== "object") { errors.push(`${where}: not an object`); return false; }
  if (typeof bill.account !== "string" || !/^[0-9]+$/.test(bill.account)) {
    errors.push(`${where}: account missing or masked`);
    return false;
  }
  if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(bill.sortDate ?? "")) {
    errors.push(`${where}: sortDate missing or invalid`);
    return false;
  }
  if (!["summary", "detailed"].includes(bill.kind)) {
    errors.push(`${where}: kind must be summary or detailed`);
    return false;
  }
  if (typeof bill.totalDueCents !== "number" || typeof bill.currentChargesCents !== "number") {
    errors.push(`${where}: totals missing`);
    return false;
  }
  if (!Array.isArray(bill.lines) || !bill.categories) {
    errors.push(`${where}: lines/categories missing`);
    return false;
  }
  return true;
}

/** @param {string} text @returns {{ ok: true, bills: import("./types").Bill[], hashes: string[], errors: string[], exportedAt: string | null } | { ok: false, reason: string }} */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, reason: "Not valid JSON." };
  }
  // Accept the v0.1 unredacted JSON export shape as a legacy backup.
  const isLegacy = data && data.format == null && Array.isArray(data.bills);
  if (!data || (!isLegacy && data.format !== BACKUP_FORMAT) || !Array.isArray(data.bills)) {
    return { ok: false, reason: "Not a Carrier Bill Dashboard backup file." };
  }
  if (!isLegacy && data.version > BACKUP_VERSION) {
    return { ok: false, reason: `Backup version ${data.version} is newer than this tool understands (v${BACKUP_VERSION}). Update the tool first.` };
  }
  if (data.redacted) {
    return { ok: false, reason: "That is a redacted share export, not a backup. Redacted files cannot be restored (masked accounts, usage rows stripped). Download a backup instead." };
  }
  const errors = [];
  const bills = data.bills.filter((bill, i) => validateBill(bill, i, errors));
  if (!bills.length) {
    return { ok: false, reason: `No valid bills in backup. ${errors.join("; ")}` };
  }
  const hashes = new Set(Array.isArray(data.hashes) ? data.hashes.filter((h) => typeof h === "string") : []);
  for (const bill of bills) {
    if (bill.source?.sha256) hashes.add(bill.source.sha256);
    if (!bill.fingerprint) {
      bill.fingerprint = [bill.account, bill.sortDate, bill.kind, bill.totalDueCents].join("|");
    }
    bill.usageDetail ??= [];
    bill.warnings ??= [];
  }
  return { ok: true, bills, hashes: [...hashes], errors, exportedAt: data.exportedAt ?? null };
}
