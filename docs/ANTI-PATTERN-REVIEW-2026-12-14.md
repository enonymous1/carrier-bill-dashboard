# Anti-pattern review — 2026-12-14

Scope: shipped JS/CSS/HTML, tools, tests, docs. Vendor PDF.js
excluded. No TODO/FIXME markers found.

## Fixed in v0.7.2

- ARCHITECTURE.md described the old sidebar import log and a
  connect-src-only CSP; updated to the Verification-section log,
  toast, and the full directive set.
- No docs index; added docs/README.md with a doc map and where
  decisions/changes get recorded.

## Checked, acceptable

- innerHTML rendering (14 sites in app.js): interpolations go
  through esc() or are numeric/internal constants; inline
  styles are computed bar heights and category swatch colors
  from internal constants, not user data.
- Version string in five places (index, 404, pyproject, tests,
  CHANGELOG): deliberate, guarded by the version-consistency
  test; cache-busting depends on it.
- Zero-build vanilla JS with JSDoc/tsc on the core; app.js UI
  shell is not type-checked (known, documented limit).

## Deferred judgment calls

- app.js is ~1,070 lines (render + shell + import UX in one
  file). Splitting render sections into modules is possible
  but churn-heavy; core logic is already separate and tested.
- tmobile-shared.mjs is ~660 lines of section parsers; split
  only when a third era/carrier forces it.
- Native <dialog> modal and confirm flows are hand-rolled;
  fine at this size, revisit if dialogs multiply.
