# Changelog

## 0.7.10 — 2026-12-15

- Monthly chart scrolls instead of squeezing: minimum slot
  width gives every bar its month + value labels at any
  history length, drag-to-pan/scroll to traverse, dollar axis
  pinned while scrolling.

## 0.7.9 — 2026-12-15

- Chart label collisions fixed: gap count now sits vertically
  inside its slot (was "+823-11" against the next month label),
  and first/last value labels anchor inward instead of clipping.

## 0.7.8 — 2026-12-15

- Monthly chart detail restored at full-history scale: dollar
  y-axis with gridlines, missing months shown as labeled gap
  slots (+N) instead of compressed away, peak/trough/latest
  value labels always shown, first/last month labels no longer
  clipped.

## 0.7.7 — 2026-12-14

- Aug 2025+ bills drop the minus sign on equipment promo
  credits ("installment with $26.25 promo"); parser now
  normalizes promo credits to negative either way
  (`tmobile-issue-v2`). Verified against Aug 2025 and
  Nov 2026 detailed bills: all checks pass.
- Per-repo AGENTS.md added.

## 0.7.6 — 2026-12-14

- "Getting your bills from T-Mobile" guidance in How it works
  and the README: detailed-over-summary, web and T-Life steps,
  ~18-month online history, archive-your-own-PDFs, business
  Account Hub path. Era label corrected to 2023-2025.

## 0.7.5 — 2026-12-14

- README visuals: monthly/usage/verification section
  screenshots (capture tool + manifest extended, guards
  updated to seven shots) and a Mermaid import-flow diagram.

## 0.7.4 — 2026-12-14

- Cache-busting now covers the PDF.js dynamic import and
  worker URL, guarded by the staged-import test.
- Frozen section headers get an accent edge + shadow so a
  stuck header reads as intentionally pinned.

## 0.7.3 — 2026-12-14

- Refactor for future carriers: usage-appendix parser split
  into parsers/tmobile-appendix.mjs; carrier-agnostic UI pieces
  split into assets/js/ui/ (dom, dialog, drag-pan). No behavior
  change; a new provider (Verizon/AT&T/Xfinity) is a parser
  module + registry entry.

## 0.7.2 — 2026-12-14

- Anti-pattern + documentation pass: ARCHITECTURE.md brought
  current (Verification-section log, toast, full CSP), docs
  index added, dated audit record in
  docs/ANTI-PATTERN-REVIEW-2026-12-14.md.

## 0.7.1 — 2026-12-14

- README truth pass (live site, combined accounts, Paid by,
  heatmaps, paid-by CSV, 2023-2025 era, CSP directives) and
  fresh four-shot screenshots.

## 0.7.0 — 2026-12-14

- All five UX-review judgment calls: summary cards rebalance
  4+3 at desktop (no lone card), mobile hero detail sentence
  hidden, checkbox labels get padded hit areas with larger
  boxes, header links padded, section accordion headers stick
  while scrolling.

## 0.6.9 — 2026-12-14

- UI/UX review (docs/UX-REVIEW-2026-12-14.md): sortable
  header buttons and table filters enlarged to >=32px tap
  targets.

## 0.6.8 — 2026-12-14

- Danger confirmation dialogs focus Cancel, not the
  destructive button.
- Drag-pan handles pointercancel and disarms its click
  suppressor after 350ms if no click follows.
- Manual sidebar toggle clears the auto-collapse state, so
  returning to the top no longer overrides a manual choice.

## 0.6.7 — 2026-12-14

- Drag-to-pan on horizontally scrolling tables and charts
  (mouse grab/grabbing cursor; touch keeps native scrolling;
  a real drag suppresses the trailing click so sortable
  headers are safe).

## 0.6.6 — 2026-12-14

- Narrow screens: import card auto-collapses when scrolling
  into the dashboard and reopens back at the top (hysteresis
  160/40px). Manual toggle wins until the next return to the
  top; auto changes are not persisted.

## 0.6.5 — 2026-12-14

- Verification split into labeled subsections: Import log,
  History findings, Per-bill checks (headings only when the
  subsection has content).

## 0.6.4 — 2026-12-14

- Restore backup button removed: the drop zone / file picker
  already accepts backup JSON alongside PDFs. Dropped CSVs get
  a specific explanation (redacted range reports, not
  restorable bills) instead of the generic ignored message.

## 0.6.3 — 2026-12-14

- CSP hardened on both pages: form-action 'none' and
  object-src 'none' added (form-action does not fall back to
  default-src; object-src inherited 'self'), guarded in the
  site tests and check_site.py.

## 0.6.2 — 2026-12-14

- Download backup opens the styled modal first: what the
  private unredacted JSON contains, merge-on-restore, and
  where the redacted CSV/JSON range exports live. Sidebar
  button shortened to "Download backup".

## 0.6.1 — 2026-12-14

- Confirmations are a styled modal (AdminLTE/Bootstrap pattern
  in own CSS: header + close, body, footer Cancel/confirm,
  danger variant) instead of system dialogs. Demo load keeps
  its explanation + overwrite second confirmation; Clear all
  now confirms too.

## 0.6.0 — 2026-12-13

- Load fictional demo data asks first: explanation dialog, plus
  a second overwrite confirmation when real bills are loaded
  (naming the count and remembered-data clearing). The ?demo=1
  deep link still loads directly.

## 0.5.9 — 2026-12-13

- Expand/Collapse segmented control anchored top-right directly
  above the first section accordion (Monthly charges), out of
  the Dashboard toolbar.

## 0.5.8 — 2026-12-13

- Hamburger dropdown no longer reflows the import card: the
  section nav relocates to <body> on narrow screens instead of
  display:contents on the sidebar.

## 0.5.7 — 2026-12-13

- Narrow screens: section nav lives in a hamburger menu at the
  top right (by the theme picker) instead of a scrollable chip
  row; closes on selection.
- Expand/Collapse all are a small segmented control in the
  Dashboard toolbar instead of full buttons.
- Fixed stray closing span in the How it works header link.

## 0.5.6 — 2026-12-13

- Import log moved from the sidebar into the Verification
  section, with the checks it refers to. Dashboard unhides for
  log-only outcomes (all files failed/rejected).

## 0.5.5 — 2026-12-13

- Expand all / Collapse all moved from the sidebar into the
  Dashboard toolbar, with the content they control.
- Narrow screens start with the sidebar hidden behind the
  header toggle (hamburger) when no saved preference exists;
  dashboard toolbar wraps instead of squishing.

## 0.5.4 — 2026-12-13

- Import status is a toast (top-right, after AdminLTE toasts)
  instead of a permanent sidebar box: progress shows while
  importing, success auto-dismisses after 6s, failures stay
  until dismissed. Close button included; aria-live kept.

## 0.5.3 — 2026-12-13

- Monthly chart fits its container: bars shrink to a floor
  instead of horizontal scrolling, month/value labels thin out
  when crowded, re-renders on window resize. Tooltips keep
  exact values.
- Accordion body top padding matches the other sides.

## 0.5.2 — 2026-12-13

- Combined view explains itself: charges/payments/method totals
  span accounts as a presentation choice, not a claim accounts
  are linked or that a repeated payment method is the same
  underlying card/bank account. Paid by gains an Account column
  in combined view.

## 0.5.1 — 2026-12-13

- tsc null-guard fix in paidBy same-account matching.

## 0.5.0 — 2026-12-13

- All accounts combined view in the Account selector (shown
  when more than one account is loaded): every panel, range,
  and export spans accounts; Bills table gains an Account
  column. History verification and Paid by next-bill matching
  stay per account.

## 0.4.4 — 2026-12-13

- After import, switch the dashboard to the account of the most
  recent imported bill (with a log note when multiple accounts
  exist). Newer bills on a different account previously imported
  invisibly behind the account selector.

## 0.4.3 — 2026-12-13

- Duplicate-skip diagnostics: skipped files are named in one
  import-log entry (exact byte duplicates only), and bills that
  merge into an existing month are reported separately instead
  of counting silently as imported.

## 0.4.2 — 2026-12-13

- FAQ-style accordion cards (after AdminLTE 4 FAQ) for dashboard
  sections, top contacts, and per-bill verification: bordered
  card, padded summary row, rotating chevron, hover/focus states.
  Expandable rows now read as expandable from afar.

## 0.4.1 — 2026-12-13

- Versioned parser registry: parsers/tmobile-period.mjs
  (tmobile-period-v1, sampled 2021-2022) and
  parsers/tmobile-issue.mjs (tmobile-issue-v1, sampled
  2023-2025) over shared tmobile-shared.mjs section parsers.
  Dispatch on layout markers, never dates; unknown layouts are
  rejected; bills record parserId. Behavior unchanged.

## 0.4.0 — 2026-12-13

- Sortable table headers (numeric/date aware, aria-sort) on
  Bills, Lines, Devices, Services, Payments, Paid by; text
  filter on Bills, Services, Payments.
- Dashboard sections are accordions: all expanded by default,
  collapse state remembered, nav click auto-expands, Expand
  all / Collapse all in the sidebar.
- Fixed duplicate id="verification" (heading + container): the
  checks rendered inside the heading. Container is now
  verification-body.
- Old-era parser fixes: final-installment promo printed as its
  own HANDSETS line nets into the device (Sep 2022); ID lines
  without Balance parse; third-party tie-out includes the
  one-time "Third-party purchases" line (Feb 2022, Feb 2023).

## 0.3.12 — 2026-12-13

- Maintainer docs: docs/ARCHITECTURE.md (import flow, module
  map, parsing approach, data model, verification, privacy,
  release checklist) and docs/ADDING-A-CARRIER.md (layout-change
  triage, new-carrier playbook, T-Mobile quirk catalog).

## 0.3.11 — 2026-12-13

- Top contacts are expandable: per-line breakdown, in/out split,
  first/last seen, monthly activity bars, peak weekday/hour,
  average/longest call, and type mix (Wi-Fi, Mobile2Mobile,
  roaming, TXT/PIC/RTXT).

## 0.3.10 — 2026-12-13

- Cache-bust every core module import with the release version.
  v0.3.9's app.js was versioned but its core imports were not, so
  a browser holding cached v0.3.8 metrics crashed render (demo
  and import appeared dead) against the new month heatmap.

## 0.3.9 — 2026-12-13

- Bill-month x hour heatmap under the weekday heatmap: one row
  per detailed bill, calls+messages by hour, showing drift over
  time. Same scale/tooltips as the weekday heatmap.

## 0.3.8 — 2026-12-13

- Usage appendix roaming rows parse: data "Web Access Canada R"
  rows and RTXT roaming texts were dropped (Dec 2024: 4 fails).
- Talk tie-out excludes Directory Assistance minutes, which the
  YOU USED total does not count (Dec 2024: 7, Feb 2025: 6).

## 0.3.7 — 2026-12-13

- Verification rows are color-coded at a glance: red left border +
  "N fail" badge, amber + "N warn", green border with muted text
  when all checks pass.
- Footer text right-aligned.
- tsc gate fixes for the Paid by code (v0.3.6 shipped with type
  errors in the new metrics; runtime behavior unchanged).

## 0.3.6 — 2026-12-13

- Paid by section: per-invoice total due / paid amount + date /
  credits-adjustments / balance carried / method / status, plus
  totals by payment method over the selected range and a Paid by
  CSV export. Method attributed only when the payment matches the
  bill's scheduled AutoPay date or amount; otherwise "Not stated
  on bill". Credits are never counted as payments.
- Parser: "thanks for paying your last bill of $x" is the amount
  paid, not the last bill total. Both amounts plus
  credits/adjustments are now captured (Feb 2024: last bill $190,
  paid $140, $100 credits, -$50 forward), so the cross-bill chain
  ties instead of warning.

## 0.3.5 — 2026-12-13

- Cross-bill last-bill warning now shows both amounts and the
  difference, so a mismatch is diagnosable from the Verification
  section alone.

## 0.3.4 — 2026-12-13

- Sidebar import log: no entry per successful bill and no entry
  per duplicate (the Done status counts both). Verification
  failures/warnings aggregate into a single entry linking to the
  Verification section. Parse errors, rejections, and conflicts
  still get file-specific entries. Keeps the sidebar from
  scrolling on desktop after a bulk import.

## 0.3.3 — 2026-12-13

- Sidebar import log slimmed: no per-bill check pass/fail counts
  (detail lives in the Verification section). Entries show file,
  month, kind, total due; a "view verification" link appears only
  when checks fail or warn.

## 0.3.2 — 2026-12-13

- Parser: "ONE-TIME CHARGES <period range> $x" heading (Aug 2024
  detailed) now switches category, and the singular
  "OTHER ONE-TIME CHARGE" subheading is recognized. Before, a
  $0.95 late fee was counted twice under Services against a $0.00
  services category (33/34 checks, 1 fail); now 34/34.
  Fictional regression test added.
- Scrollspy no longer bounces one item past the clicked section:
  position-based spy (last heading past the offset line) instead of
  IntersectionObserver, clicked section highlights immediately and
  holds during the smooth scroll.

## 0.3.1 — 2026-12-13

- Section nav gets inline SVG icons (overview grid, monthly bars,
  bills file, lines phone, devices phone-outline, services layers,
  payments card, usage pulse, verification shield-check, export
  download, how-it-works help). Expanded sidebar shows icon +
  label; the collapsed rail shows icons only with title tooltips,
  replacing the two-letter monograms.
- Import status honesty: the "hashing" label no longer covers
  parser load/open (new "opening … in the PDF parser" stage),
  elapsed seconds tick in the status after 3s so a slow import
  never looks hung, the vendored parser preloads at idle, and a
  60s watchdog reports a wedged parser instead of hanging.

## 0.3.0 — 2026-12-13

- AdminLTE-style shell (adapted in own CSS, no framework import):
  frozen header/footer, always-expanded sidebar holding Import
  bills plus section nav links with scrollspy, main content scrolls
  independently. Sidebar collapses to a monogram rail (persisted);
  mobile stacks it on top with the nav as a horizontal chip row and
  collapse hides it. Import now reports progress: status box with
  progress bar at the top of the sidebar (reading / hashing /
  parsing page x of y / verifying), a Done summary with
  imported/duplicate/failed counts, dashboard scrolled into view on
  success, and dropping files anywhere on the page imports instead
  of navigating away.

## 0.2.4 — 2026-12-13

- External links open in a new tab (`target="_blank"` +
  `rel="noopener noreferrer"`), guarded by a site test. Standing
  rule for all projects going forward.

## 0.2.3 — 2026-12-13

- JSDoc types + `tsc --checkJs` gate (strict null checks, pinned
  TypeScript in CI, no emit, no build step). Core data model lives
  in `assets/js/core/types.d.ts` (CI-only, excluded from the staged
  site); exported core functions are annotated. The gate caught real
  shape mismatches on first run (findMoney return shape, nullable
  bill fields, parseBill rejection union, usage-section amount).

## 0.2.2 — 2026-12-13

- Simplified to Slate-only, picker-only Light/Dark/Auto. The
  five-palette picker belongs to the template repos (preview before
  choosing); real projects carry one chosen palette. Stored palette
  choices from earlier builds are cleaned up on load.

## 0.2.1 — 2026-12-13

- Pre-push standards pass: screenshots manifest + guard test, computed
  WCAG AA contrast test for all five palettes (ember light accent
  darkened to pass on surface), axe 0 violations desktop/mobile x
  dark/light (drop-zone accessible name, keyboard-focusable scroll
  regions), license badge, og:image + canonical, pytest pinned in CI,
  Python 3.13 leg.
- Screenshot capture now uses Playwright device descriptors (Desktop
  Chrome 1440x1000; Pixel 7 with DPR/touch/mobile UA) instead of a
  bare width resize, writes screenshots/manifest.json recording what
  produced each shot, and was proven end-to-end. Still emulation, not
  a physical phone, and labeled as such.

## 0.2.0 — 2026-12-13

- Backup export + re-import: "Download backup" writes one versioned JSON
  with every bill (all accounts, usage detail, SHA-256 hashes); dropping
  it back in (or Restore backup) merges into existing data with the same
  dedupe/merge/conflict rules as PDF import, never replacing. Redacted
  share exports are refused on restore with an explanation; the v0.1
  unredacted JSON export shape is accepted as a legacy backup.

## 0.1.0 — 2026-12-13

- Initial release: client-side import of T-Mobile summary/detailed bill
  PDFs (2021–2022 and 2024–2025 layout eras), SHA-256 duplicate detection,
  summary+detailed merge, per-bill and cross-bill verification, range
  breakdowns by category/line/device/service, payments view, usage
  appendix analysis, redacted CSV/JSON exports, fictional demo dataset.
