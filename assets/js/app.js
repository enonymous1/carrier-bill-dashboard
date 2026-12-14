import { parseBill } from "./core/parsers/registry.mjs";
import { verifyBill, verifyHistory } from "./core/verify.mjs";
import {
  mergeBills, groupByAccount, filterRange, summarize, byLine, byDevice,
  byService, paymentEvents, paidBy, usageAggregates, knownFutureChanges,
  exportCsv, exportJson,
} from "./core/metrics.mjs";
import { demoBills } from "./core/demo.mjs";
import { exportBackup, parseBackup } from "./core/backup.mjs";
import { formatMoney, formatMonth, formatDate, monthKey } from "./core/money.mjs";
import { maskPhone, maskAccount } from "./core/lines.mjs";

const $ = (id) => document.getElementById(id);
const state = {
  bills: [], // merged, all accounts
  hashes: new Set(),
  account: null,
  from: null,
  to: null,
  demo: false,
};

function esc(text) {
  return String(text ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}
function money(cents) {
  if (cents == null) return "—";
  return cents < 0 ? `<span class="neg">${formatMoney(cents)}</span>` : formatMoney(cents);
}
function phoneLabel(phone) {
  if (!phone) return "Account";
  return $("mask-toggle").checked ? maskPhone(phone) : phone;
}

let importStartedAt = 0;
let importTimer = null;
let importStatusBase = "";
let importToastTimer = null;
function setImportStatus(text, fraction, stateClass) {
  const box = $("import-status");
  box.hidden = false;
  box.className = `import-status toast${stateClass ? ` ${stateClass}` : ""}`;
  clearTimeout(importToastTimer);
  // Toast behavior: success auto-dismisses, failures stay until
  // dismissed so the message is not missed.
  if (stateClass === "done") {
    importToastTimer = setTimeout(() => { box.hidden = true; }, 6000);
  }
  importStatusBase = text;
  const elapsed = importStartedAt ? Math.floor((Date.now() - importStartedAt) / 1000) : 0;
  $("import-status-text").textContent = elapsed >= 3 ? `${text} (${elapsed}s)` : text;
  const bar = $("import-progress");
  if (fraction == null) bar.removeAttribute("value");
  else bar.value = Math.round(Math.max(0, Math.min(1, fraction)) * 100);
}

function logImport(kind, text) {
  const div = document.createElement("div");
  div.className = `entry ${kind}`;
  div.innerHTML = text;
  $("import-log").prepend(div);
  $("import-log-heading").hidden = false;
  // Log lives in Verification; make sure it is reachable even
  // when an import produced no bills (all failed/rejected).
  if (!state.bills.length) $("dashboard").hidden = false;
}

async function sha256Hex(buffer) {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

let pdfjsPromise = null;
async function loadPdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = import("../vendor/pdf.min.mjs").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = new URL("../vendor/pdf.worker.min.mjs", import.meta.url).href;
      return pdfjs;
    });
  }
  return pdfjsPromise;
}

async function pdfToPages(buffer, onPage) {
  const pdfjs = await loadPdfjs();
  const doc = await Promise.race([
    pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise,
    new Promise((_, reject) => setTimeout(
      () => reject(new Error("PDF parser did not respond within 60 seconds")), 60000)),
  ]);
  const pages = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = [];
    for (const item of content.items) {
      if (!("str" in item)) continue;
      const [, , , , e, f] = item.transform;
      items.push({
        str: item.str,
        x: e,
        y: viewport.height - f - item.height,
        w: item.width,
        h: item.height || Math.abs(item.transform[3]) || 10,
      });
    }
    pages.push({ width: viewport.width, height: viewport.height, items });
    if (onPage) onPage(p, doc.numPages);
  }
  await doc.destroy();
  return pages;
}

async function importFiles(files) {
  const all = [...files];
  if (!all.length) return;
  // Immediate feedback: the log sits below the fold in the sidebar,
  // so progress/success goes in the status box at the top.
  if (document.body.dataset.sidebar === "collapsed") $("sidebar-toggle").click();
  $("drop-zone").classList.add("busy");
  importStartedAt = Date.now();
  clearInterval(importTimer);
  importTimer = setInterval(() => {
    const elapsed = Math.floor((Date.now() - importStartedAt) / 1000);
    if (elapsed >= 3) $("import-status-text").textContent = `${importStatusBase} (${elapsed}s)`;
  }, 1000);
  setImportStatus(`Received ${all.length} file(s) — starting import…`, 0);
  let imported = 0;
  let skipped = 0;
  const skippedNames = [];
  let mergedAway = 0;
  let lastImported = null;
  let failed = 0;
  try {
    const backups = all.filter((f) => /\.json$/i.test(f.name) || f.type === "application/json");
    for (const file of backups) {
      setImportStatus(`Restoring backup ${file.name}…`, null);
      await importBackupFile(file);
      imported += 1;
    }
    const pdfs = all.filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    const csvs = all.filter((f) => /\.csv$/i.test(f.name) || f.type === "text/csv");
    if (csvs.length) {
      failed += csvs.length;
      logImport("warn", `${csvs.length} CSV file(s) ignored — CSV exports are redacted, range-scoped reports, not restorable bills. Drop the backup JSON (or the PDFs) to restore.`);
    }
    const other = all.length - backups.length - pdfs.length - csvs.length;
    if (other > 0) {
      failed += other;
      logImport("warn", `${other} file(s) ignored — only bill PDFs and backup JSON are accepted.`);
    }
    if (!pdfs.length) {
      if (!backups.length) {
        setImportStatus("No PDF or backup JSON files in that selection.", 1, "failed");
        logImport("warn", "No PDF or backup JSON files in that drop.");
      } else {
        setImportStatus("Backup restore finished — see the import log below.", 1, "done");
      }
      return;
    }
    if (state.demo) {
      state.bills = [];
      state.hashes = new Set();
      state.demo = false;
      state.account = null;
    }
    let added = 0;
    let checkIssueBills = 0;
    for (const [index, file] of pdfs.entries()) {
      const base = index / pdfs.length;
      const span = 1 / pdfs.length;
      try {
        setImportStatus(`File ${index + 1} of ${pdfs.length}: reading ${file.name}…`, base);
        const buffer = await file.arrayBuffer();
        setImportStatus(`File ${index + 1} of ${pdfs.length}: hashing ${file.name}…`, base + span * 0.1);
        const hash = await sha256Hex(buffer);
        if (state.hashes.has(hash)) {
          skipped += 1;
          skippedNames.push(file.name);
          setImportStatus(`File ${index + 1} of ${pdfs.length}: ${file.name} already imported, skipped.`, base + span);
          continue;
        }
        setImportStatus(`File ${index + 1} of ${pdfs.length}: opening ${file.name} in the PDF parser…`, base + span * 0.15);
        const pages = await pdfToPages(buffer, (page, total) => {
          setImportStatus(
            `File ${index + 1} of ${pdfs.length}: parsing ${file.name} — page ${page} of ${total}…`,
            base + span * (0.15 + 0.7 * (page / total)));
        });
        setImportStatus(`File ${index + 1} of ${pdfs.length}: verifying ${file.name}…`, base + span * 0.9);
        const bill = parseBill(pages, { fileName: file.name, sha256: hash });
        if (!bill.ok) {
          failed += 1;
          logImport("bad", `<strong>${esc(file.name)}</strong> — ${esc(bill.reason)}`);
          continue;
        }
        state.hashes.add(hash);
        const beforeCount = state.bills.length;
        const { bills, conflicts } = mergeBills([...state.bills, bill]);
        if (bills.length === beforeCount && !conflicts.length) mergedAway += 1;
        state.bills = bills;
        state.demo = false;
        const checks = verifyBill(bill);
        const fails = checks.filter((c) => c.status === "fail").length;
        const warns = checks.filter((c) => c.status === "warn").length;
        // No sidebar entry per successful bill: the Done status
        // covers it, and detail lives in the dashboard. Check
        // failures/warnings aggregate into one link at the end.
        if (fails || warns) checkIssueBills += 1;
        if (bill.warnings.length) {
          logImport("warn", `<strong>${esc(file.name)}</strong> — ${esc(bill.warnings.join(" "))}`);
        }
        for (const conflict of conflicts) {
          logImport("warn", `Conflicting bill for ${esc(conflict.key)} with a different total was not merged; the first import was kept.`);
        }
        added += 1;
        imported += 1;
        if (!lastImported || bill.sortDate > lastImported.sortDate) lastImported = bill;
      } catch (error) {
        failed += 1;
        logImport("bad", `<strong>${esc(file.name)}</strong> — could not parse: ${esc(error.message)}`);
      }
    }
    if (added) {
      // Show what was just imported: bills on a different account
      // otherwise land invisibly behind the account selector.
      if (lastImported && lastImported.account !== state.account) {
        state.account = lastImported.account;
        const groups = groupByAccount(state.bills);
        if (groups.size > 1) {
          logImport("ok",
            `Showing account ${esc(maskAccount(lastImported.account))} (${groups.get(lastImported.account)?.length ?? 0} bills) — switch accounts in the Dashboard header to see the other ${groups.size - 1}.`);
        }
      }
      syncAccountSelect();
      render();
      maybePersist();
      $("dashboard").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (skippedNames.length) {
      logImport("warn",
        `Skipped as exact duplicates (identical file bytes already imported): ${skippedNames.map(esc).join(", ")}.`);
    }
    if (mergedAway) {
      logImport("warn",
        `${mergedAway} bill(s) merged into an existing month (summary/detailed twin or same content under another name) — no new month added.`);
    }
    if (checkIssueBills) {
      logImport("warn",
        `${checkIssueBills} bill(s) have verification warnings or failures — ` +
        `<a href="#verification">check the Verification section</a>.`);
    }
    const parts = [];
    if (imported) parts.push(`${imported} imported`);
    if (skipped) parts.push(`${skipped} duplicate(s) skipped`);
    if (failed) parts.push(`${failed} failed/ignored — see import log`);
    setImportStatus(
      parts.length ? `Done: ${parts.join(", ")}.` : "Nothing was imported — see the import log below.",
      1, failed && !imported ? "failed" : "done");
  } finally {
    clearInterval(importTimer);
    importStartedAt = 0;
    $("drop-zone").classList.remove("busy");
  }
}

// Optional on-device persistence of parsed bills (never the PDFs).
const DB_NAME = "carrier-bill-dashboard";
function idb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore("kv");
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbSet(key, value) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction("kv", "readwrite");
    tx.objectStore("kv").put(value, key);
    tx.oncomplete = resolve;
    tx.onerror = () => reject(tx.error);
  });
}
async function idbGet(key) {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const req = db.transaction("kv").objectStore("kv").get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function maybePersist() {
  if (!$("remember-toggle").checked || state.demo) return;
  try {
    await idbSet("bills", JSON.stringify({ bills: state.bills, hashes: [...state.hashes] }));
  } catch { /* persistence is best-effort */ }
}
async function restorePersisted() {
  try {
    const raw = await idbGet("bills");
    if (!raw) return;
    const { bills, hashes } = JSON.parse(raw);
    if (bills?.length) {
      state.bills = bills;
      state.hashes = new Set(hashes ?? []);
      $("remember-toggle").checked = true;
      logImport("ok", `Restored ${bills.length} parsed bill(s) remembered on this device.`);
      syncAccountSelect();
      render();
    }
  } catch { /* fresh start */ }
}

const ALL_ACCOUNTS = "__all__";

function accountBills() {
  if (state.account === ALL_ACCOUNTS) {
    return [...state.bills].sort((a, b) => ((a.sortDate ?? "") < (b.sortDate ?? "") ? -1 : 1));
  }
  return groupByAccount(state.bills).get(state.account) ?? [];
}

function syncAccountSelect() {
  const groups = groupByAccount(state.bills);
  const select = $("account-select");
  select.innerHTML = "";
  if (groups.size > 1) {
    const opt = document.createElement("option");
    opt.value = ALL_ACCOUNTS;
    opt.textContent = `All accounts combined (${state.bills.length} bills)`;
    select.append(opt);
  }
  for (const [account, bills] of groups) {
    const opt = document.createElement("option");
    opt.value = account;
    opt.textContent = `${maskAccount(account)} (${bills.length} bills)`;
    select.append(opt);
  }
  if (state.account !== ALL_ACCOUNTS && !groups.has(state.account)) {
    state.account = [...groups.keys()][0] ?? null;
  }
  select.value = state.account ?? "";
  const bills = accountBills();
  if (bills.length) {
    $("range-from").value = monthKey(bills[0].sortDate);
    $("range-to").value = monthKey(bills[bills.length - 1].sortDate);
    state.from = $("range-from").value;
    state.to = $("range-to").value;
  }
}

function currentBills() {
  return filterRange(accountBills(), state.from, state.to);
}

function table(el, headers, rows, footer = null, options = {}) {
  const { sortable = false, filter = false } = options;
  el.innerHTML =
    `<thead><tr>${headers.map((h, i) => sortable
      ? `<th aria-sort="none"><button type="button" class="sort-button" data-sort-col="${i}">${esc(h)} <span aria-hidden="true">↕</span></button></th>`
      : `<th>${esc(h)}</th>`).join("")}</tr></thead>` +
    `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody>` +
    (footer ? `<tfoot><tr>${footer.map((c) => `<td>${c}</td>`).join("")}</tr></tfoot>` : "");
  if (sortable) {
    const sortValue = (text) => {
      const cleaned = text.replace(/[$,%]/g, "").trim();
      const num = Number(cleaned);
      if (cleaned !== "" && Number.isFinite(num)) return { num, text };
      const date = Date.parse(text);
      if (Number.isFinite(date)) return { num: date, text };
      return { num: null, text: text.toLowerCase() };
    };
    for (const button of el.querySelectorAll("[data-sort-col]")) {
      button.addEventListener("click", () => {
        const col = Number(button.dataset.sortCol);
        const th = button.closest("th");
        const ascending = th.getAttribute("aria-sort") !== "ascending";
        for (const other of el.querySelectorAll("th[aria-sort]")) {
          other.setAttribute("aria-sort", "none");
          other.querySelector("span").textContent = "↕";
        }
        th.setAttribute("aria-sort", ascending ? "ascending" : "descending");
        button.querySelector("span").textContent = ascending ? "↑" : "↓";
        const tbody = el.querySelector("tbody");
        const sorted = [...tbody.rows].sort((a, b) => {
          const av = sortValue(a.cells[col].textContent);
          const bv = sortValue(b.cells[col].textContent);
          const cmp = av.num != null && bv.num != null
            ? av.num - bv.num
            : av.text.localeCompare(bv.text);
          return ascending ? cmp : -cmp;
        });
        tbody.append(...sorted);
      });
    }
  }
  if (filter) {
    const wrap = el.closest(".table-wrap");
    let input = wrap?.parentElement.querySelector(`[data-filter-for="${el.id}"]`);
    if (wrap && !input) {
      input = document.createElement("input");
      input.type = "search";
      input.placeholder = "Filter rows…";
      input.setAttribute("aria-label", `Filter ${el.id.replace("-table", "")} rows`);
      input.dataset.filterFor = el.id;
      input.className = "table-filter";
      wrap.before(input);
      input.addEventListener("input", () => {
        const needle = input.value.trim().toLowerCase();
        for (const row of el.querySelectorAll("tbody tr")) {
          row.hidden = needle !== "" && !row.textContent.toLowerCase().includes(needle);
        }
      });
    }
  }
}

const CATEGORY_COLORS = { plans: "#2563eb", equipment: "#d97706", services: "#2f7d32", oneTime: "#b91c1c" };

function renderTrend(bills) {
  const max = Math.max(...bills.map((b) => Math.max(b.currentChargesCents ?? 0, 1)), 1);
  // Fit the container: bars shrink (to a floor) instead of forcing
  // horizontal scroll; value/month labels thin out when crowded.
  const available = Math.max(($("trend-chart").clientWidth || 960) - 8, 320);
  const slot = Math.max(available / Math.max(bills.length, 1), 14);
  const barW = Math.min(34, Math.max(slot * 0.72, 8));
  const gap = slot - barW;
  const height = 220;
  const width = bills.length * slot + gap;
  const labelEvery = slot >= 44 ? 1 : slot >= 30 ? 2 : slot >= 20 ? 3 : 6;
  let x = gap / 2;
  let svg = `<svg width="${width}" height="${height + 34}" viewBox="0 0 ${width} ${height + 34}" role="presentation">`;
  bills.forEach((bill, index) => {
    let y = height;
    for (const cat of ["plans", "equipment", "services", "oneTime"]) {
      const cents = bill.categories?.[cat] ?? 0;
      const h = Math.max((Math.abs(cents) / max) * (height - 16), cents ? 2 : 0);
      y -= h;
      svg += `<rect x="${x}" y="${y}" width="${barW}" height="${h}" fill="${CATEGORY_COLORS[cat]}" opacity="${cents < 0 ? 0.45 : 0.9}"><title>${esc(formatMonth(monthKey(bill.sortDate)))} ${cat}: ${formatMoney(cents)}</title></rect>`;
    }
    if (bill.balanceForwardCents) {
      const dy = height - ((bill.totalDueCents ?? 0) / max) * (height - 16);
      svg += `<circle cx="${x + barW / 2}" cy="${dy}" r="3.5" fill="var(--text)"><title>Total due ${formatMoney(bill.totalDueCents)} (includes balance forward ${formatMoney(bill.balanceForwardCents)})</title></circle>`;
    }
    if (index % labelEvery === 0 || index === bills.length - 1) {
      svg += `<text x="${x + barW / 2}" y="${height + 16}" text-anchor="middle" font-size="10" fill="var(--muted)">${esc(monthKey(bill.sortDate).slice(2))}</text>`;
      if (slot >= 30) {
        svg += `<text x="${x + barW / 2}" y="${Math.max(y - 5, 10)}" text-anchor="middle" font-size="10" fill="var(--text)">${esc(formatMoney(bill.currentChargesCents).replace(".00", ""))}</text>`;
      }
    }
    x += slot;
  });
  svg += "</svg>";
  $("trend-chart").innerHTML = svg;
  $("trend-legend").innerHTML = Object.entries(CATEGORY_COLORS)
    .map(([cat, color]) => `<span><span class="swatch" style="background:${color}"></span>${esc(cat === "oneTime" ? "One-time" : cat[0].toUpperCase() + cat.slice(1))}</span>`)
    .join("") + `<span>● total due when it differs from current charges</span>`;
}

function renderHeatmap(el, heat, labels, labelWidth = 40) {
  const max = Math.max(...heat.flat(), 1);
  const cell = 17;
  let svg = `<svg width="${24 * cell + labelWidth + 4}" height="${heat.length * cell + 24}" viewBox="0 0 ${24 * cell + labelWidth + 4} ${heat.length * cell + 24}" role="presentation">`;
  for (let d = 0; d < heat.length; d++) {
    svg += `<text x="0" y="${d * cell + 13}" font-size="10" fill="var(--muted)">${esc(labels[d])}</text>`;
    for (let h = 0; h < 24; h++) {
      const v = heat[d][h];
      const opacity = v ? 0.15 + 0.85 * (v / max) : 0.04;
      svg += `<rect x="${labelWidth + h * cell}" y="${d * cell + 2}" width="${cell - 2}" height="${cell - 2}" rx="2" fill="var(--accent)" opacity="${opacity}"><title>${esc(labels[d])} ${h}:00 — ${v} calls/messages</title></rect>`;
    }
  }
  for (let h = 0; h < 24; h += 3) {
    svg += `<text x="${labelWidth + h * cell}" y="${heat.length * cell + 16}" font-size="10" fill="var(--muted)">${h}</text>`;
  }
  svg += "</svg>";
  el.innerHTML = svg;
}

function render() {
  const bills = currentBills();
  $("dashboard").hidden = bills.length === 0;
  $("clear-button").hidden = state.bills.length === 0;
  if (!bills.length) return;
  const s = summarize(bills);
  const paid = paymentEvents(bills).filter((e) => e.kind === "paid");
  const paidTotal = paid.reduce((a, e) => a + (e.cents ?? 0), 0);
  const cards = [
    ["Bills in range", String(s.count), `${formatMonth(monthKey(s.from))} – ${formatMonth(monthKey(s.to))}${state.demo ? " · demo data" : ""}`],
    ["Total current charges", formatMoney(s.totalCurrentCents), `avg ${formatMoney(s.averageCurrentCents)}/mo · median ${formatMoney(s.medianCurrentCents)}`],
    ["Range", `${formatMoney(s.minCurrentCents)} – ${formatMoney(s.maxCurrentCents)}`, "monthly current charges"],
    ["Observed payments", formatMoney(paidTotal), `${paid.length} payment reference(s) on bills`],
    ["Savings captured", formatMoney(s.savingsCents), "YOU SAVED totals across range"],
    ["Data used", `${s.dataGB.toLocaleString()} GB`, `${s.talkMinutes.toLocaleString()} talk min · ${s.messages.toLocaleString()} messages`],
    ["Plans share", s.totalCurrentCents ? `${Math.round((s.categories.plans / s.totalCurrentCents) * 100)}%` : "—",
      `equipment ${formatMoney(s.categories.equipment)} · services ${formatMoney(s.categories.services)} · one-time ${formatMoney(s.categories.oneTime)}`],
  ];
  $("summary-cards").innerHTML = cards.map(([label, value, sub]) =>
    `<div class="stat-card"><div class="label">${esc(label)}</div><div class="value">${esc(value)}</div><div class="sub">${esc(sub)}</div></div>`).join("");

  renderTrend(bills);

  const combined = state.account === ALL_ACCOUNTS;
  $("combined-note").hidden = !combined;
  table($("bills-table"),
    ["Bill month", ...(combined ? ["Account"] : []), "Kind", "Due", "Total due", "Current charges", "Balance fwd", "Plans", "Equipment", "Services", "One-time", "Saved", "Data"],
    bills.map((b) => [esc(formatMonth(monthKey(b.sortDate))), ...(combined ? [esc(maskAccount(b.account))] : []), esc(b.kind), esc(formatDate(b.dueDate)),
      money(b.totalDueCents), money(b.currentChargesCents), money(b.balanceForwardCents),
      money(b.categories?.plans), money(b.categories?.equipment), money(b.categories?.services),
      money(b.categories?.oneTime), money(b.savings?.totalCents),
      b.usageSummary?.totalGB != null ? `${b.usageSummary.totalGB.toLocaleString()} GB` : "—"]),
    ["Total", ...(combined ? [""] : []), "", "", money(s.totalDueCents), money(s.totalCurrentCents), "",
      money(s.categories.plans), money(s.categories.equipment), money(s.categories.services),
      money(s.categories.oneTime), money(s.savingsCents), `${s.dataGB.toLocaleString()} GB`],
    { sortable: true, filter: true });

  const lines = byLine(bills);
  table($("lines-table"),
    ["Line", "Type", "Months", "Plans", "Equipment", "Services", "One-time", "Total", "Avg/mo", "Data", "Share"],
    lines.map((l) => [esc(l.phone ? phoneLabel(l.phone) : l.label) + (l.statuses.length ? ` <span class="badge warn">${esc(l.statuses.join(", "))}</span>` : ""),
      esc(l.type), String(l.months), money(l.plans), money(l.equipment), money(l.services),
      money(l.oneTime), money(l.total), money(l.avgMonthlyCents),
      l.dataGB ? `${l.dataGB.toLocaleString()} GB` : "—",
      s.totalCurrentCents ? `${Math.round((l.total / s.totalCurrentCents) * 100)}%` : "—"]),
    null, { sortable: true });

  const devices = byDevice(bills);
  table($("devices-table"),
    ["Device", "Line", "Months", "Net paid in range", "Installments", "Promo credits", "Monthly net (latest)", "Balance (latest)", "Payments left", "Payoff"],
    devices.map((d) => [esc(d.device), esc(phoneLabel(d.phone)), String(d.months), money(d.netCents),
      money(d.installmentCents), money(d.promoCreditCents), money(d.monthlyNetCents),
      money(d.balanceCents), d.remainingPayments ?? "—", d.payoffMonth ? esc(formatMonth(d.payoffMonth)) : "—"]),
    null, { sortable: true });
  const future = knownFutureChanges(bills);
  $("future-changes").innerHTML = future.length
    ? `<p><strong>Known future changes</strong> (dates printed on the bills, not a forecast):</p><ul>${
        future.map((f) => `<li>${esc(formatMonth(f.month))}: ${esc(f.text)}</li>`).join("")}</ul>`
    : "";

  const services = byService(bills);
  table($("services-table"),
    ["Service", "Section", "Months seen", "Total in range", "Avg/mo", "Annualized", "Amounts seen", "First – last"],
    services.map((r) => [esc(r.label), esc(r.section), String(r.months), money(r.totalCents),
      money(r.avgMonthlyCents), money(r.avgMonthlyCents * 12),
      r.amounts.map((a) => formatMoney(a)).join(", "),
      `${esc(formatMonth(monthKey(r.firstSeen)))} – ${esc(formatMonth(monthKey(r.lastSeen)))}`]),
    null, { sortable: true, filter: true });

  const events = paymentEvents(bills);
  table($("payments-table"),
    ["Date", "Kind", "Amount", "Detail"],
    events.map((e) => [esc(formatDate(e.date)), esc(e.kind), money(e.cents), esc(e.detail)]),
    null, { sortable: true, filter: true });

  const paidByData = paidBy(bills);
  table($("paidby-table"),
    ["Invoice", ...(combined ? ["Account"] : []), "Total due", "Paid", "Paid date", "Credits/adjustments", "Balance carried", "Method", "Status"],
    paidByData.rows.map((r) => [esc(formatMonth(r.month)), ...(combined ? [esc(maskAccount(r.account))] : []), money(r.totalDueCents),
      r.paidCents == null ? "—" : money(r.paidCents),
      r.paidDate ? esc(formatDate(r.paidDate)) : "—",
      r.creditsCents == null ? "—" : money(r.creditsCents),
      r.balanceForwardCents == null ? "—" : money(r.balanceForwardCents),
      esc(r.method ?? "—"), esc(r.status)]),
    ["Total in range", ...(combined ? [""] : []), "", money(paidByData.totalPaidCents), "",
     money(paidByData.totalCreditsCents), "", "", ""],
    { sortable: true });
  table($("method-table"),
    ["Payment method", "Payments", "Total paid"],
    paidByData.methodTotals.map((m) => [esc(m.method), String(m.payments), money(m.totalCents)]));

  const usage = usageAggregates(bills);
  $("usage-summary").innerHTML = usage.rowCount
    ? `<p>${usage.rowCount.toLocaleString()} appendix rows parsed (${usage.talkRows.toLocaleString()} talk,
       ${usage.textRows.toLocaleString()} text, ${usage.dataRows.toLocaleString()} data) from detailed bills in range.
       Heatmap shows calls + messages by weekday and hour (bill-local times as printed).</p>`
    : `<p class="muted">No detailed-bill usage appendix in this range. Summary bills carry monthly
       GB/minutes/messages totals only; import detailed bills for per-event analysis.</p>`;
  renderHeatmap($("usage-heatmap"), usage.heat, ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]);
  renderHeatmap($("month-heatmap"), (usage.monthHeat ?? []).map((m) => m.hours),
    (usage.monthHeat ?? []).map((m) => formatMonth(m.month)), 64);
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  $("contacts-list").innerHTML = usage.topContacts.map((c) => {
    const label = phoneLabel(c.who) === "Account" ? c.who : phoneLabel(c.who);
    const maxMonth = Math.max(...c.byMonth.map((m) => m.talkMinutes + m.messages), 1);
    const monthBars = c.byMonth.map((m) =>
      `<span class="month-bar" title="${esc(formatMonth(m.month))}: ${m.talkMinutes} talk min, ${m.messages} messages">` +
      `<span style="height:${Math.max(8, Math.round(((m.talkMinutes + m.messages) / maxMonth) * 100))}%"></span></span>`).join("");
    const lineRows = c.byLine.map((l) =>
      `<tr><td>${esc(phoneLabel(l.phone))}</td><td>${l.talkMinutes}</td><td>${l.calls}</td><td>${l.messages}</td></tr>`).join("");
    return `<details class="contact-detail"><summary><span class="contact-name">${esc(label)}</span>` +
      `<span class="contact-stats">${c.talkMinutes.toLocaleString()} talk min · ${c.calls.toLocaleString()} calls · ${c.messages.toLocaleString()} messages</span></summary>` +
      `<div class="contact-body">` +
      `<p>Calls in/out: ${c.inCalls}/${c.outCalls} · Messages in/out: ${c.inMessages}/${c.outMessages}` +
      ` · Avg call ${c.avgCallMinutes} min · Longest ${c.longestCall} min` +
      (c.firstSeen ? ` · First ${esc(formatDate(c.firstSeen))} · Last ${esc(formatDate(c.lastSeen))}` : "") +
      (c.peak.count ? ` · Peak ${days[c.peak.weekday]} ${c.peak.hour}:00 (${c.peak.count})` : "") + `</p>` +
      (c.types.length ? `<p class="muted">Types: ${c.types.map((t) => `${esc(t.name)} ${t.count}`).join(" · ")}</p>` : "") +
      `<div class="month-bars" role="img" aria-label="Monthly activity trend">${monthBars}</div>` +
      `<div class="table-wrap" tabindex="0" role="region" aria-label="Per-line breakdown"><table>` +
      `<thead><tr><th>Your line</th><th>Talk minutes</th><th>Calls</th><th>Messages</th></tr></thead>` +
      `<tbody>${lineRows}</tbody></table></div></div></details>`;
  }).join("");

  // History checks are per account even in combined view.
  const findings = [...groupByAccount(bills).values()]
    .flatMap((accountBillsInRange) => verifyHistory(accountBillsInRange));
  const billChecks = bills.map((bill) => ({ bill, checks: verifyBill(bill) }));
  const totalFails = billChecks.reduce((a, x) => a + x.checks.filter((c) => c.status === "fail").length, 0);
  $("verification-body").innerHTML =
    `<p>${billChecks.length} bill(s) checked, ${totalFails} failing check(s) in range. ` +
    `History findings: ${findings.filter((f) => f.severity === "warn").length} warning(s), ` +
    `${findings.filter((f) => f.severity === "info").length} change note(s).</p>` +
    (findings.length ? `<h4>History findings</h4><ul class="check-list">${findings.map((f) =>
      `<li><span class="badge ${f.severity === "pass" ? "pass" : f.severity === "warn" ? "warn" : ""}">${esc(f.severity)}</span> ${esc(formatMonth(monthKey(f.bill.sortDate)))} — ${esc(f.text)}</li>`).join("")}</ul>` : "") +
    (billChecks.length ? `<h4>Per-bill checks</h4>` : "") +
    billChecks.map(({ bill, checks }) => {
      const bad = checks.filter((c) => c.status !== "pass");
      const fails = bad.filter((c) => c.status === "fail").length;
      const warns = bad.length - fails;
      const stateClass = fails ? "has-fail" : warns ? "has-warn" : "all-pass";
      const stateBadge = fails
        ? `<span class="badge fail">${fails} fail</span> `
        : warns ? `<span class="badge warn">${warns} warn</span> ` : "";
      return `<details class="bill-checks ${stateClass}"><summary>${stateBadge}${esc(formatMonth(monthKey(bill.sortDate)))} ${esc(bill.kind)} — ` +
        `${checks.length - bad.length}/${checks.length} checks pass</summary>` +
        (bad.length
          ? `<ul class="check-list">${bad.map((c) => `<li><span class="badge ${c.status}">${esc(c.status)}</span> ${esc(c.label)}` +
              `${c.expected != null ? ` — expected ${esc(c.expected)}, got ${esc(c.actual)}` : ""}${c.detail ? ` (${esc(c.detail)})` : ""}</li>`).join("")}</ul>`
          : `<p class="muted">All checks pass.</p>`) +
        `</details>`;
    }).join("");

  $("export-buttons").innerHTML = ["bills", "lines", "charges", "equipment", "payments", "paidby", "usage", "json"]
    .map((kind) => `<button type="button" class="button button-secondary" data-export="${kind}">${kind === "json" ? "JSON" : `${kind === "paidby" ? "Paid by" : kind[0].toUpperCase() + kind.slice(1)} CSV`}</button>`)
    .join(" ");
  for (const button of document.querySelectorAll("[data-export]")) {
    button.addEventListener("click", () => downloadExport(button.dataset.export));
  }
}

function downloadExport(kind) {
  const bills = currentBills();
  const redacted = $("redact-toggle").checked;
  const isJson = kind === "json";
  const content = isJson ? exportJson(bills, { redacted }) : exportCsv(bills, kind, { redacted });
  const blob = new Blob([content], { type: isJson ? "application/json" : "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `carrier-bills-${kind}${redacted ? "-redacted" : ""}.${isJson ? "json" : "csv"}`;
  a.click();
  URL.revokeObjectURL(url);
}

async function importBackupFile(file) {
  try {
    const result = parseBackup(await file.text());
    if (!result.ok) {
      logImport("bad", `<strong>${esc(file.name)}</strong> — ${esc(result.reason)}`);
      return;
    }
    if (state.demo) {
      state.bills = [];
      state.hashes = new Set();
      state.demo = false;
      state.account = null;
    }
    const before = state.bills.length;
    const { bills, conflicts } = mergeBills([...state.bills, ...result.bills]);
    state.bills = bills;
    for (const hash of result.hashes) state.hashes.add(hash);
    logImport("ok",
      `<strong>${esc(file.name)}</strong> — backup restored: ${result.bills.length} bill(s) in file, ` +
      `${bills.length - before} new, ${result.bills.length - (bills.length - before)} already present/merged` +
      `${result.exportedAt ? ` (exported ${esc(result.exportedAt.slice(0, 10))})` : ""}.` +
      (result.errors.length ? ` Skipped: ${esc(result.errors.join("; "))}` : ""));
    for (const conflict of conflicts) {
      logImport("warn", `Conflicting bill for ${esc(conflict.key)} with a different total was not merged; the existing bill was kept.`);
    }
    syncAccountSelect();
    render();
    maybePersist();
  } catch (error) {
    logImport("bad", `<strong>${esc(file.name)}</strong> — could not restore: ${esc(error.message)}`);
  }
}

function downloadBackup() {
  if (!state.bills.length) {
    logImport("warn", "Nothing to back up yet — import bills or load the demo first.");
    return;
  }
  const blob = new Blob([exportBackup(state.bills, [...state.hashes])], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `carrier-bill-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
  logImport("ok", `Backup downloaded (${state.bills.length} bill(s), all accounts). It is unredacted — keep it private.`);
}

// Wiring
const dropZone = $("drop-zone");
const fileInput = $("file-input");
dropZone.addEventListener("click", () => fileInput.click());
dropZone.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.key === " ") { event.preventDefault(); fileInput.click(); }
});
for (const eventName of ["dragenter", "dragover"]) {
  dropZone.addEventListener(eventName, (event) => { event.preventDefault(); dropZone.classList.add("dragging"); });
}
for (const eventName of ["dragleave", "drop"]) {
  dropZone.addEventListener(eventName, (event) => { event.preventDefault(); dropZone.classList.remove("dragging"); });
}
dropZone.addEventListener("drop", (event) => importFiles(event.dataTransfer.files));
window.addEventListener("dragover", (event) => event.preventDefault());
window.addEventListener("drop", (event) => {
  event.preventDefault();
  if (!dropZone.contains(event.target)) importFiles(event.dataTransfer.files);
});
fileInput.addEventListener("change", () => { importFiles(fileInput.files); fileInput.value = ""; });


// Styled confirmation modal (AdminLTE/Bootstrap pattern in own
// CSS): header + close, body, footer Cancel/confirm. Resolves
// true only on the confirm button; Esc/backdrop/X/Cancel = false.
function confirmDialog({ title, paragraphs, confirmLabel, danger }) {
  const dialog = $("confirm-dialog");
  $("confirm-title").textContent = title;
  $("confirm-body").innerHTML = paragraphs.map((text) => `<p>${esc(text)}</p>`).join("");
  const ok = $("confirm-ok");
  ok.textContent = confirmLabel;
  ok.classList.toggle("button-danger", Boolean(danger));
  return new Promise((resolve) => {
    const done = (value) => {
      ok.removeEventListener("click", onOk);
      $("confirm-cancel").removeEventListener("click", onCancel);
      $("confirm-close").removeEventListener("click", onCancel);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("click", onBackdrop);
      if (dialog.open) dialog.close();
      resolve(value);
    };
    const onOk = () => done(true);
    const onCancel = () => done(false);
    const onBackdrop = (event) => { if (event.target === dialog) done(false); };
    ok.addEventListener("click", onOk);
    $("confirm-cancel").addEventListener("click", onCancel);
    $("confirm-close").addEventListener("click", onCancel);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("click", onBackdrop);
    dialog.showModal();
    // Danger dialogs focus Cancel so a reflexive Enter/Space
    // cannot blow through a destructive confirmation.
    (danger ? $("confirm-cancel") : ok).focus();
  });
}

$("demo-button").addEventListener("click", async () => {
  if (!$("demo-button").dataset.auto) {
    const proceed = await confirmDialog({
      title: "Load fictional demo data?",
      paragraphs: [
        "This loads 14 invented bills (fake account, fake numbers) so you can explore the dashboard without importing anything.",
        "Nothing is uploaded. Importing real PDFs or restoring a backup replaces the demo data.",
      ],
      confirmLabel: "Load demo data",
    });
    if (!proceed) return;
    if (state.bills.length && !state.demo) {
      const overwrite = await confirmDialog({
        title: "Replace imported bills?",
        paragraphs: [
          `Your ${state.bills.length} imported bill(s) will be cleared from this session` +
            ($("remember-toggle").checked ? " and from this device's remembered data." : "."),
          "Download a backup first if you want to keep them.",
        ],
        confirmLabel: "Replace with demo data",
        danger: true,
      });
      if (!overwrite) return;
    }
  }
  state.bills = demoBills();
  state.hashes = new Set();
  state.demo = true;
  state.account = null;
  syncAccountSelect();
  logImport("ok", "Loaded fictional demo data (14 invented bills). Import real PDFs to replace it.");
  render();
});
$("clear-button").addEventListener("click", async () => {
  if (state.bills.length) {
    const proceed = await confirmDialog({
      title: "Clear all bills?",
      paragraphs: [
        `This removes ${state.bills.length} bill(s) from this session and from this device's remembered data.`,
        "Download a backup first if you want to keep them.",
      ],
      confirmLabel: "Clear all",
      danger: true,
    });
    if (!proceed) return;
  }
  state.bills = [];
  state.hashes = new Set();
  state.demo = false;
  $("import-log").innerHTML = "";
  $("import-log-heading").hidden = true;
  try { await idbSet("bills", ""); } catch { /* ignore */ }
  render();
});
$("mask-toggle").addEventListener("change", render);
$("backup-button").addEventListener("click", async () => {
  if (!state.bills.length) {
    setImportStatus("Nothing to back up yet — import bills or load the demo first.", 0, "failed");
    return;
  }
  const proceed = await confirmDialog({
    title: "Download backup?",
    paragraphs: [
      `One private JSON file with all ${state.bills.length} bill(s) across every account, including usage rows and file hashes. Restoring it later merges with whatever is loaded — it never replaces — and re-imported PDFs are still deduped.`,
      "It is NOT redacted: full numbers and account details are inside. Keep it somewhere private, like the PDFs themselves.",
      "Want spreadsheets instead? The Export section has redacted CSV/JSON for the account and months on screen.",
    ],
    confirmLabel: "Download backup JSON",
  });
  if (proceed) downloadBackup();
});
$("remember-toggle").addEventListener("change", async (event) => {
  if (event.target.checked) maybePersist();
  else { try { await idbSet("bills", ""); } catch { /* ignore */ } }
});
$("account-select").addEventListener("change", (event) => {
  state.account = event.target.value;
  syncAccountSelect();
  render();
});
for (const [id, key] of [["range-from", "from"], ["range-to", "to"]]) {
  $(id).addEventListener("change", (event) => { state[key] = event.target.value || null; render(); });
}
$("range-all").addEventListener("click", () => { syncAccountSelect(); render(); });
$("range-12").addEventListener("click", () => {
  const bills = accountBills();
  if (bills.length) {
    state.from = monthKey(bills[Math.max(0, bills.length - 12)].sortDate);
    state.to = monthKey(bills[bills.length - 1].sortDate);
    $("range-from").value = state.from;
    $("range-to").value = state.to;
    render();
  }
});

let trendResizeTimer = null;
window.addEventListener("resize", () => {
  clearTimeout(trendResizeTimer);
  trendResizeTimer = setTimeout(() => {
    const bills = currentBills();
    if (bills.length) renderTrend(bills);
  }, 150);
});

$("import-status-close").addEventListener("click", () => {
  clearTimeout(importToastTimer);
  $("import-status").hidden = true;
});

// On narrow screens the section nav relocates to <body> so the
// hamburger dropdown is independent of the (hidden) sidebar;
// toggling it must not reflow the import card.
const sectionNav = document.querySelector(".section-nav");
const sidebarEl = $("sidebar");
const narrowQuery = window.matchMedia("(max-width: 900px)");
const placeNav = () => {
  if (narrowQuery.matches) document.body.append(sectionNav);
  else sidebarEl.append(sectionNav);
};
placeNav();
narrowQuery.addEventListener("change", placeNav);

$("nav-toggle").addEventListener("click", () => {
  const open = document.body.dataset.nav !== "open";
  document.body.dataset.nav = open ? "open" : "closed";
  $("nav-toggle").setAttribute("aria-expanded", open ? "true" : "false");
});
document.querySelector(".section-nav").addEventListener("click", (event) => {
  if (event.target.closest("a")) {
    document.body.dataset.nav = "closed";
    $("nav-toggle").setAttribute("aria-expanded", "false");
  }
});

restorePersisted().then(() => {
  if (new URLSearchParams(location.search).has("demo") && state.bills.length === 0) {
    $("demo-button").dataset.auto = "1";
    $("demo-button").click();
    delete $("demo-button").dataset.auto;
  }
});

// Drag-to-pan horizontal scrollers (tables, charts): mouse
// drag scrolls sideways; touch keeps native scrolling. A drag
// past a few px suppresses the click it would otherwise fire
// (sortable headers stay safe).
document.addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "mouse" || event.button !== 0) return;
  const scroller = event.target.closest(".table-wrap, .chart");
  if (!scroller || scroller.scrollWidth <= scroller.clientWidth) return;
  const startX = event.clientX;
  const startScroll = scroller.scrollLeft;
  let dragged = false;
  const move = (e) => {
    const dx = e.clientX - startX;
    if (Math.abs(dx) > 4) { dragged = true; scroller.classList.add("dragging"); }
    if (dragged) scroller.scrollLeft = startScroll - dx;
  };
  const up = () => {
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", up);
    scroller.classList.remove("dragging");
    if (dragged) {
      const suppress = (e) => { e.stopPropagation(); e.preventDefault(); };
      document.addEventListener("click", suppress, { capture: true, once: true });
      // Disarm if no click follows, so it cannot swallow a
      // later unrelated click.
      setTimeout(() => document.removeEventListener("click", suppress, { capture: true }), 350);
    }
  };
  document.addEventListener("pointermove", move);
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", up);
});

// Sidebar collapse (persisted) + section scrollspy.
(function initShell() {
  const toggle = $("sidebar-toggle");
  const apply = (collapsed) => {
    document.body.dataset.sidebar = collapsed ? "collapsed" : "expanded";
    toggle.setAttribute("aria-expanded", collapsed ? "false" : "true");
    toggle.setAttribute("aria-label", collapsed ? "Expand sidebar" : "Collapse sidebar");
  };
  let collapsed = false;
  try {
    const saved = localStorage.getItem("carrier-bill-dashboard-sidebar");
    // No saved choice: start hidden behind the hamburger on
    // narrow screens instead of stacking over the content.
    collapsed = saved ? saved === "collapsed" : window.innerWidth <= 900;
  } catch { collapsed = window.innerWidth <= 900; }
  apply(collapsed);
  let manualOverride = false;
  let autoCollapsed = false;
  toggle.addEventListener("click", () => {
    collapsed = document.body.dataset.sidebar !== "collapsed";
    manualOverride = true;
    autoCollapsed = false;
    apply(collapsed);
    try { localStorage.setItem("carrier-bill-dashboard-sidebar", collapsed ? "collapsed" : "expanded"); } catch { /* storage unavailable */ }
  });

  // Narrow screens: the import card sits above the content and
  // eats viewport height, so auto-collapse it once the reader
  // scrolls into the dashboard and reopen at the top. A manual
  // toggle wins until the next return to the top; auto changes
  // are not persisted.
  const mainEl = document.querySelector("main");
  mainEl.addEventListener("scroll", () => {
    if (window.innerWidth > 900) return;
    const y = mainEl.scrollTop;
    if (y < 40) {
      manualOverride = false;
      if (autoCollapsed) { autoCollapsed = false; apply(false); }
    } else if (y > 160 && !manualOverride && document.body.dataset.sidebar !== "collapsed") {
      autoCollapsed = true;
      apply(true);
    }
  }, { passive: true });

  // Section accordions: wrap each dashboard h3 + its content in a
  // details element. All expanded by default; collapse state is
  // remembered; nav clicks auto-expand the target section.
  const accordions = new Map();
  let savedSections = {};
  try { savedSections = JSON.parse(localStorage.getItem("carrier-bill-dashboard-sections") ?? "{}"); } catch { /* storage unavailable */ }
  const saveSections = () => {
    const state = {};
    for (const [id, details] of accordions) state[id] = details.open;
    try { localStorage.setItem("carrier-bill-dashboard-sections", JSON.stringify(state)); } catch { /* storage unavailable */ }
  };
  for (const heading of document.querySelectorAll("#dashboard h3[id]")) {
    const details = document.createElement("details");
    details.className = "section-accordion";
    details.open = savedSections[heading.id] !== false;
    const summary = document.createElement("summary");
    heading.before(details);
    summary.append(heading);
    details.append(summary);
    let node = details.nextSibling;
    while (node && !(node.nodeType === 1 && node.tagName === "H3")) {
      const next = node.nextSibling;
      details.append(node);
      node = next;
    }
    accordions.set(heading.id, details);
    details.addEventListener("toggle", saveSections);
  }
  $("expand-all").addEventListener("click", () => {
    for (const details of accordions.values()) details.open = true;
    saveSections();
  });
  $("collapse-all").addEventListener("click", () => {
    for (const details of accordions.values()) details.open = false;
    saveSections();
  });

  const main = $("main");
  const links = new Map(
    [...document.querySelectorAll("[data-section-link]")].map((a) => [a.dataset.sectionLink, a]));
  const setCurrent = (id) => {
    for (const [key, link] of links) {
      if (key === id) link.setAttribute("aria-current", "true");
      else link.removeAttribute("aria-current");
    }
  };
  // Scrollspy from scroll position, not IntersectionObserver: with a
  // short section the next heading enters the observer band and the
  // highlight bounces one item past the clicked section. Current =
  // last section whose heading has passed the offset line.
  const sections = [...links.keys()]
    .map((id) => document.getElementById(id))
    .filter(Boolean);
  let spyLockedUntil = 0;
  const updateSpy = () => {
    if (Date.now() < spyLockedUntil) return;
    const line = main.getBoundingClientRect().top + 120;
    let current = sections[0];
    for (const section of sections) {
      if (section.getBoundingClientRect().top <= line) current = section;
    }
    if (current) setCurrent(current.id);
  };
  let spyQueued = false;
  main.addEventListener("scroll", () => {
    if (spyQueued) return;
    spyQueued = true;
    requestAnimationFrame(() => { spyQueued = false; updateSpy(); });
  }, { passive: true });
  for (const [id, link] of links) {
    link.addEventListener("click", () => {
      const details = accordions.get(id);
      if (details && !details.open) { details.open = true; saveSections(); }
      // Highlight the clicked section immediately and hold it while
      // the smooth scroll passes intermediate headings.
      setCurrent(id);
      spyLockedUntil = Date.now() + 1500;
    });
  }
  updateSpy();
})();

// Warm the vendored PDF parser during idle time; first import then
// starts parsing immediately instead of downloading ~2.5 MB first.
if ("requestIdleCallback" in window) requestIdleCallback(() => loadPdfjs(), { timeout: 4000 });
else setTimeout(() => loadPdfjs(), 1500);
