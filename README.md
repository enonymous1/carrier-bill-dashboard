# Carrier Bill Dashboard

[![CI](https://github.com/enonymous1/carrier-bill-dashboard/actions/workflows/ci.yml/badge.svg)](https://github.com/enonymous1/carrier-bill-dashboard/actions/workflows/ci.yml)
[![Pages](https://github.com/enonymous1/carrier-bill-dashboard/actions/workflows/pages.yml/badge.svg)](https://github.com/enonymous1/carrier-bill-dashboard/actions/workflows/pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

Drop in as many T-Mobile bill PDFs as you have — summary or detailed, any mix
of years — and get a verified dashboard of charges and payments over any
period, broken down by line, device, and service. **Everything parses in
your browser. Files are never uploaded**, there is no account, and the page
makes no external requests after load (enforced by a Content-Security-Policy
with `connect-src 'none'`, `form-action 'none'`, and `object-src 'none'`).

Live site: https://enonymous1.github.io/carrier-bill-dashboard/
(add `?demo=1` for the fictional demo dataset)

![Desktop, dark](screenshots/desktop-dark.png)
![Desktop, light](screenshots/desktop-light.png)

| Mobile, dark | Mobile, light |
|---|---|
| ![Mobile, dark](screenshots/mobile-dark.png) | ![Mobile, light](screenshots/mobile-light.png) |

Screenshots show fictional demo data only.

| Monthly charges | Usage heatmaps | Verification |
|---|---|---|
| ![Monthly charges by category](screenshots/section-monthly.png) | ![Usage heatmaps and top contacts](screenshots/section-usage.png) | ![Verification subsections](screenshots/section-verification.png) |

## How it works

```mermaid
flowchart LR
    A[Bill PDFs / backup JSON] --> B[SHA-256 dedupe]
    B --> C[PDF.js text extraction<br/>in your browser]
    C --> D[Parser registry<br/>layout-marker dispatch]
    D --> E[Per-bill verification<br/>tie-outs vs printed totals]
    E --> F[Merge twins / accounts]
    F --> G[Cross-bill history checks]
    G --> H[Dashboard, exports, backup]
```

No step leaves the browser: the page CSP (`connect-src 'none'`,
`form-action 'none'`, `object-src 'none'`) makes external
requests impossible after load, not just unimplemented.

## Getting your bills

Download the **detailed** bill PDF, not the summary — detailed is a
strict superset (same front section plus the talk/text/data
appendix). Web: sign in at t-mobile.com → bill / past bills → pick
a month → detailed PDF download. T-Life app: Account → View my
bills → Past bills → month → Download PDF → detailed. Online
history only goes back about 18 months, so archive the PDFs
yourself; older bills mean a Customer Care reprint. Business
accounts: Account Hub → Billing → Statements → Detailed
([T-Mobile guide](https://www.t-mobile.com/support/business/account-hub-billing)).
Menu labels move; "detailed" and "PDF" are the landmarks.

## What it does

- **Import many bills at once.** Drag-and-drop or file picker. Duplicate
  files are detected by SHA-256 hash and skipped; a summary + detailed pair
  for the same month merges into one bill (the detailed appendix wins).
  Multiple accounts are grouped separately, with an explicit
  all-accounts-combined view for cross-account totals (balances, chains,
  and verification stay per account).
- **Verifies instead of trusting.** Per bill: category rollup, per-line
  table row/column sums, section totals, detailed-item sums, YOU SAVED and
  YOU USED tie-outs, equipment installment + promo = net, third-party
  purchases vs charges, and usage-appendix totals vs parsed rows. Across
  bills: missing months, last-bill chain, installment progression and
  balance decrement, line lifecycle, and per-line price moves. Failures
  show expected vs actual.
- **Breakdowns over any range.** All history, last 12 bills, or a custom
  month range: totals/average/median, stacked monthly category chart,
  per-line and per-device tables, services/subscriptions inventory with
  annualized cost, sortable/filterable tables, and payments views built
  from the references printed on the bills (scheduled/failed AutoPay
  included; Paid by attributes a method only on an AutoPay match).
- **Usage detail (detailed bills).** Talk/text/data appendix rows parsed
  per line: expandable top contacts (masked by default), weekday/hour and
  bill-month/hour heatmaps, and tie-outs against the printed totals.
- **Exports and backup.** CSV (bills, lines, charges, equipment, payments,
  paid-by, usage) and JSON for the range on screen, redacted by default. Separately,
  **Download backup** writes one versioned JSON with every bill (all
  accounts, usage detail, file hashes); dropping it back in restores by
  merging — never replacing — so backup + newer bills combine in any order
  and re-imported PDFs still dedupe by hash. Backups are unredacted by
  necessity; redacted share exports are refused on restore. Optional
  on-device persistence of parsed bills (never the PDFs) via IndexedDB,
  with clear-all.

## Honest limits

- Current charges and total due are kept separate, so past-due or
  balance-forward months do not poison trends.
- Bills reference payments; they are not a payment ledger. Missing bill
  months mean missing payment references.
- Cost-per-GB on unlimited plans would be an allocation, not a price, so
  the dashboard shows GB and dollars side by side instead.
- "Known future changes" lists only dates printed on the bills
  (installment payoff). It is not a forecast.
- Two T-Mobile layout eras are recognized: 2021–2022 ("bill period") and
  2023–2026 ("bill issue date", wearables, advance regular charges),
  dispatched by layout markers in a versioned parser registry.
  Unknown layouts warn rather than guess. Scanned/image-only PDFs are not
  OCR'd. Not affiliated with T-Mobile.

## Privacy

Parsing uses a vendored, pinned copy of [PDF.js](https://mozilla.github.io/pdf.js/)
4.10.38 (Apache-2.0, license in `assets/vendor/`). Phone numbers are masked
by default, exports are redacted by default, and real bills must never be
committed to this repo — tests use fictional fixtures, and
`tools/check_site.py` fails if a non-fictional phone/account number appears
in shipped code.

## Development

```text
node --test tests/core.test.mjs     # parser/verify/metrics core tests
npx --yes typescript@7.0.2 -p tsconfig.json  # JSDoc type-check, no emit
python -m pytest                    # site structure tests
python tools/check_site.py          # links, CSP hash, no-real-data guard
python tools/build_site.py          # stage publishable files into _site/
python tools/capture_screenshots.py # four-shot set from demo data
```

Core logic lives in dependency-free ES modules under `assets/js/core/`
(`parsers/`, `verify`, `metrics`, `demo`, `backup`); `assets/js/app.js` is
the thin UI shell. The core is type-checked via JSDoc against
`assets/js/core/types.d.ts` (`tsc --checkJs`, strict null checks, no
emit) so the site stays zero-build vanilla JS while field-name typos
across parse/verify/metrics/backup fail CI. See `docs/ARCHITECTURE.md` for how it works,
`docs/ADDING-A-CARRIER.md` for extending to another carrier or
surviving a layout change, and `docs/workflows.md` for the
GitHub Actions setup.

## License

MIT. PDF.js is Apache-2.0; see `assets/vendor/LICENSE-pdfjs.txt`.
