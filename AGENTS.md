# AGENTS.md

Client-side-only GitHub Pages dashboard that parses T-Mobile bill
PDFs in the browser (vendored PDF.js), verifies each bill's
arithmetic, and breaks down charges/payments/lines/devices/usage.
The defining claim: nothing is uploaded — the CSP
(`connect-src 'none'`, `form-action 'none'`, `object-src 'none'`)
makes external requests impossible after load, not just absent.

## Commands

- Install: none for the site; Python gates need
  `pip install pytest==9.2.0 ruff==0.17.6`
- Run: serve the repo root statically, open `/?demo=1` for the
  fictional demo
- Test: `node --test tests/core.test.mjs` and `python -m pytest`
- Lint/typecheck/build: `ruff check --no-cache tools/ tests/`,
  `npx --yes typescript@7.0.2 --project tsconfig.json`,
  `python tools/check_site.py`, `python tools/build_site.py`

Done means: node + pytest + ruff + tsc + check_site + build pass
and are reported with real numbers. Version lives in five places
(index.html, 404.html, pyproject.toml, tests/test_site.py,
CHANGELOG.md) and is guard-tested.

## Boundaries

Always:
- Real bills are private golden fixtures only: never commit PDFs,
  extracted text, or PII; tests/screenshots use fictional data
  (555-010 numbers) from the demo.
- Parser registry dispatches on layout markers, never dates;
  unknown layouts reject with a reason, never try-until-works.
  Material parser behavior change bumps the parser id version.
- Money is integer cents; detailed bills are a strict superset of
  summaries; never dedupe equipment by agreement ID.
- New carrier/era only with real sample bills first
  (`docs/ADDING-A-CARRIER.md`); fictional fixtures in tests.

Ask first:
- Adding a dependency (PDF.js is vendored and pinned), changing
  the backup format version, weakening the CSP.

Never:
- Edit `_site/` (build output; `tools/build_site.py` stages it and
  rewrites module imports, dynamic import, and worker URL to
  `?v=<release>` — cache-busting is guard-tested).
- Weaken verification checks or site guards to go green; a failing
  tie-out on a real bill is a parser finding, not a test to relax.
- Ship type declarations (`*.d.ts` are CI-only, excluded by build).

## Further context

- `README.md` — user-facing truth; keep current when behavior changes.
- `docs/ARCHITECTURE.md` — read before structural changes.
- `docs/ADDING-A-CARRIER.md` — read before parser work.
- `docs/workflows.md` — Actions inventory; Pages stays split
  validate/build/deploy, never upload+deploy in one job.
