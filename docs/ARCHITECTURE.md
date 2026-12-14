# Architecture

How Carrier Bill Dashboard works, for whoever maintains it next —
including future-us when T-Mobile changes the bill layout or a
second carrier is added. For the extension playbook see
[ADDING-A-CARRIER.md](ADDING-A-CARRIER.md).

## Principles

1. **Client-side only.** Bills parse in the visitor's browser.
   No upload, no account, no analytics. The page CSP sets
   `connect-src 'none'`, `form-action 'none'`, and
   `object-src 'none'` (guarded in tests and check_site.py);
   after load the page cannot make network requests at all. Any change that needs a server is a different
   product.
2. **Verification is a feature, not a test.** Every parsed bill is
   tied out against the bill's own printed totals, and the result
   is shown to the user. When the parser and the bill disagree,
   the dashboard says so instead of presenting wrong numbers
   confidently.
3. **Warn, don't guess.** Unknown layouts, conflicting twins, and
   unrecognized sections produce warnings/rejections, never
   silently invented values.
4. **Zero-build vanilla JS.** Core logic is dependency-free ES
   modules, type-checked via JSDoc + `tsc --checkJs` (no emit).
   PDF.js is vendored and pinned, never CDN-loaded.
5. **Money is integer cents.** No floats for amounts anywhere.
   (`Included` and `-` are distinct cell states and are preserved:
   bundled-at-zero vs not-applicable.)

## Import flow

```text
file(s) dropped / picked / restored from backup JSON
  -> SHA-256 of file bytes          (exact-duplicate skip)
  -> PDF.js text extraction         (vendored, in-browser)
  -> pages normalized               {width, height, items:[{str,x,y,w,h}]}
                                    y measured from page top
  -> parseBill(pages)               era detect -> section parsers
  -> verifyBill(bill)               per-bill tie-outs
  -> mergeBills(...)                twins, duplicates, conflicts
  -> verifyHistory(bills)           cross-bill findings
  -> metrics aggregates             range-scoped dashboard data
  -> render                         app.js UI shell only
```

Import UX is part of the contract: status box with progress
(reading → hashing → opening in parser → parsing page x of y →
verifying), elapsed ticker, a top-right toast (success
auto-dismisses, failures persist), and an import log inside the
Verification section that stays silent per successful bill. The PDF parser preloads at idle and a 60s
watchdog reports a wedged parser instead of hanging.

## Module map (`assets/js/core/`)

| Module | Responsibility |
| --- | --- |
| `money.mjs` | Integer-cent money parse/format, date helpers |
| `lines.mjs` | Positional line reconstruction within x-ranges; phone/account masking |
| `parsers/registry.mjs` | Versioned parser registry: dispatch by layout markers, reject unknown layouts |
| `parsers/tmobile-period.mjs` / `tmobile-issue.mjs` | Era modules: id, carrier, sampled range, detect + parse |
| `parsers/tmobile-shared.mjs` | Shared T-Mobile front-section parsers both eras use; returns a `Bill` or a rejection `{ok:false, reason, warnings}` |
| `parsers/tmobile-appendix.mjs` | T-Mobile usage-appendix rows (talk/text/data); a carrier without an appendix simply omits its equivalent |
| `verify.mjs` | `verifyBill` per-bill tie-outs; `verifyHistory` cross-bill findings |
| `metrics.mjs` | Merge/dedupe, account grouping, range filter, every aggregate, CSV/JSON export |
| `backup.mjs` | Versioned full-backup export/parse (restore merges, never replaces) |
| `demo.mjs` | Fictional demo bills (555-010 numbers) for demo + screenshots |
| `types.d.ts` | Type-only data model for JSDoc/tsc; never shipped |

`assets/js/app.js` is the UI shell (shell layout, import status,
rendering), with carrier-agnostic pieces split into
`assets/js/ui/` (`dom.mjs` helpers, `dialog.mjs` confirmation
modal, `drag-pan.mjs`) so a future provider dashboard can reuse
them. app.js is not type-checked yet; the core is.

## Parsing approach

Bills are born-digital PDFs with real text layers; OCR is out of
scope. Flat text extraction is not enough — the usage appendix is
two-column and sections flow across columns/pages, and page 1's
large numerals split into separate text items. So parsing is
**positional**:

- `linesInColumn(page, pageNumber, xMin, xMax)` rebuilds text
  lines from positioned items inside an x-range (word-join gap
  threshold 0.5pt; larger glues words together).
- Front pages: main column `x < 420`, right rail `x >= 420`
  (YOU SAVED / YOU USED). The summary table is parsed full-width
  because its Services/Total columns extend into the rail's range.
- Usage appendix: columns split at `x = 306`, read left column
  top-to-bottom, then right, page by page. Continuation headers
  (`...CONTINUED - (phone) , TALK`) re-anchor phone/section state.

**Eras.** T-Mobile has (at least) two layout eras in the wild:
2021–22 (header shows a bill *period*) and 2024–25 (header shows
*bill issue date*, regular charges billed in advance). Era is
detected from the header, and era-specific rules stay explicit in the era
modules under `parsers/`, shared section parsing in
`tmobile-shared.mjs`. Dispatch is on layout markers, never
dates; each bill records its `parserId`. Dec 2023 / Jan–Feb 2024 samples parse under the
issue-date logic. Anything outside sampled eras is unverified and
should warn rather than guess.

**Summary vs detailed.** Both share the identical front section;
detailed adds the Talk/Text/Data usage appendix. Detailed is a
strict superset — summary only fills gaps where detailed is
missing, and a totals mismatch between twins is a conflict
warning, never a silent merge.

## Data model

`Bill` (see `types.d.ts` for the authoritative shape) carries:
account, era, kind, sort/due dates, total due / current charges /
balance forward, category rollup (plans/equipment/services/
one-time), per-line summary rows with charge cells, detailed
charge items, equipment installments, savings, usage summary,
usage detail rows + section totals, last-bill reference, AutoPay
state, and source provenance (file name, SHA-256, merged files).

Key semantics:

- **Current charges vs total due are separate.** Balance forward
  (past due or credit) must not poison monthly trends; the chart
  marks total due only where it differs.
- **Payments are references, not a ledger.** Each bill references
  the previous payment ("thanks for paying…"). Missing bill
  months mean missing payment references. The UI says this.
- **Last-bill reference has three amounts**: last bill total,
  amount paid, credits/adjustments. They differ when credits
  apply (see quirks). Paid-by method attribution is only made
  when the payment matches the bill's scheduled AutoPay date or
  amount; otherwise "Not stated on bill".
- **Multiple accounts never blend.** Bills group by account
  number; the dashboard shows one account at a time.
- **Future changes are printed dates only** (equipment payoff).
  No forecasting.

## Verification

Per-bill tie-outs (`verifyBill`) check, among others: category
sums, per-line row/column sums, section totals, detailed-item
sums per category, savings parts, per-line GB, equipment
net/installment/promo relationships, third-party purchases vs
charges, appendix section totals vs parsed rows, and appendix
talk/message totals vs YOU USED.

Cross-bill findings (`verifyHistory`): month gaps, last-bill
chain (this bill's reference vs previous total due, consecutive
months only), equipment balance progression, line lifecycle,
per-line price moves.

A check that cannot be computed is omitted, not faked. Warnings
are for real-but-explainable states (e.g. two lines printing the
same equipment agreement ID — never dedupe equipment by ID).

## Merge, backup, persistence

- Exact duplicates: SHA-256 of file bytes.
- Same account + month: detailed supersedes summary twin;
  identical content collapses; different totals = conflict, first
  import kept, warning logged.
- Backup JSON is versioned, full-fidelity, and **private**
  (unredacted — restore needs real account grouping and hashes).
  Restore merges with the same rules as PDF import. Redacted
  share exports are refused on restore. Newer backup versions
  fail loudly.
- Optional IndexedDB persistence stores parsed bills only, never
  PDFs; opt-in, with clear-all.
- Range CSV/JSON exports are redacted by default (masked phones/
  account, no usage detail, no agreement IDs, no AutoPay last-4).

## Privacy invariants

- Real bills are private golden fixtures only: never commit PDFs,
  extracted text, or PII; never use them in screenshots/fixtures.
- `tools/check_site.py` guards shipped code against non-fictional
  phone numbers and possible account numbers.
- Demo data and screenshots are fictional (555-010 range).
- Phone numbers mask by default in the UI.

## Release checklist

1. Bump version everywhere it appears: `index.html`, `404.html`,
   `pyproject.toml`, `tests/test_site.py`, CHANGELOG entry.
2. Gates, unpiped (a piped gate is not a gate):
   `node --test tests/core.test.mjs`, `python -m pytest`,
   `ruff check --no-cache tools/ tests/`,
   `python tools/check_site.py`, `python tools/build_site.py`,
   `tsc -p tsconfig.json`.
3. **Cache-busting covers the whole module graph.**
   `build_site.py` rewrites every relative module import in the
   staged site to `?v=<release>`; a guard test asserts it.
   Entry-script-only busting broke v0.3.9 live for returning
   browsers (fresh `app.js`, cached core, render crash).
   Versioning imports in source instead breaks tsc resolution —
   keep source clean, rewrite at staging.
4. Re-shoot screenshots (device descriptors, manifest) when UI
   changes; axe clean desktop/mobile × dark/light.
5. Commit on `main` as the noreply identity, preset `origin`,
   zip with `.git` + explicit directory entries, verify from a
   fresh extraction (branch, origin, author, clean tree, all
   tracked files present, gates re-run).
6. Never amend a delivered commit; follow-ups are new commits.
7. GitHub Pages workflow stays split validate → build → deploy.
