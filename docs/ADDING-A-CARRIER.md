# Adding a carrier (or surviving a layout change)

Playbook for two jobs that look alike: T-Mobile changes its bill
layout, or a second carrier (Verizon, AT&T, Xfinity Mobile, …)
gets support. The shell, metrics, verification, backup, and
`assets/js/ui/` helpers are carrier-agnostic; a new provider is
a parser module plus a registry entry, not a fork.
Read [ARCHITECTURE.md](ARCHITECTURE.md) first.

## Ground rules

- **Samples before code.** No parser work without real sample
  bills covering the shapes you claim to support: summary and
  detailed, at least two consecutive months (cross-bill checks
  need a chain), and ideally the ugly cases — past due, credits,
  partial payment, new/removed lines, promos, roaming.
- **Real bills stay private.** They are golden fixtures on the
  maintainer's machine only. Committed tests use fictional bills
  built from positioned text items (see `fictionalBillPages()` in
  `tests/core.test.mjs`), 555-010 numbers, invented names.
- **Warn, don't guess.** A layout you haven't sampled must warn
  or reject, not produce plausible wrong numbers.
- **The dashboard model is carrier-neutral; parsers are not.**
  `Bill`, verification, metrics, backup, and rendering should not
  need carrier branches. If they seem to, the parser is leaking.

## Layout-change triage (same carrier)

1. Import the new-layout bill. Note which checks fail — the
   verification panel is the diagnostic. Money checks failing =
   front-section change; appendix checks failing = usage change.
2. Extract the relevant lines positionally and diff against the
   shape the parser expects. Most historical breaks were one
   heading or row shape (see quirk catalog below).
3. Decide: same era with a new shape (extend the matcher), or a
   new era (new detection + era-scoped rules). Prefer extending
   matchers; add an era only when semantics changed (e.g. period
   header → issue-date header changed what "regular charges"
   means).
4. Add a fictional regression test reproducing the shape.
5. Re-import every locally held real bill: zero new fails across
   all eras before shipping.

## New carrier

1. **Audit samples first.** Confirm: born-digital text layer?
   Positional layout (columns, rails)? Summary/detailed split or
   one document? What does the header date mean? Advance or
   arrears billing? Where do payments/credits get referenced?
   Write the audit down before designing.
2. **Map to the `Bill` model.** Categories may differ (map to
   plans/equipment/services/one-time or extend the model
   deliberately — chart, exports, and verification all key off
   categories). Lines, equipment installments, savings, usage
   summary/detail, last-bill reference, AutoPay: fill what's
   printed, leave null what isn't. Never synthesize.
3. **New parser module** under `assets/js/core/parsers/`, e.g.
   `verizon-<era>.mjs`, exporting a `BillParser` object
   (`{id, carrier, era, sampledRange, detect, parse}`) whose
   `parse` returns a `Bill` or `{ok:false, reason, warnings}`.
   Reuse `lines.mjs` positional reconstruction and `money.mjs`;
   do not fork them. Shared section parsing for one carrier goes
   in a `<carrier>-shared.mjs` its era modules call.
4. **Register it** in `parsers/registry.mjs` (most specific
   detectors first). Detection sniffs stable layout markers
   (carrier name/header shape), never dates. No match → rejection
   with a reason; never try parsers until one "works". Bump the
   parser id version when its behavior changes materially; bills
   record `parserId`.
5. **Verification checks** for the new carrier's printed totals.
   Every total the bill prints should have a tie-out; that's what
   makes the dashboard trustworthy and future layout changes
   diagnosable. Carrier-specific checks live beside the parser or
   branch explicitly in `verify.mjs` on `bill.carrier` — keep them
   labeled.
6. **Fictional fixtures + tests**: a fictional bill in the new
   layout that parses and verifies clean, plus one regression
   test per quirk found in samples.
7. **Demo data** stays fictional; extend only if the new carrier
   needs demo coverage.
8. **Docs**: update README honest-limits (which carriers/eras are
   verified), CHANGELOG, and the quirk catalog below.

## T-Mobile quirk catalog (worked examples)

Each of these broke verification before it was understood. Expect
the same classes of surprise from any carrier:

- **One-time heading with period range** — "ONE-TIME CHARGES
  Jul 31 - Aug 30 $0.95" with singular subheading "OTHER ONE-TIME
  CHARGE". Heading matchers must accept heading + optional range
  + amount, and singular/plural subheadings. (Aug 2024)
- **Paid ≠ last bill total** — "Thanks for paying your last bill
  of $140" is the amount *paid*; "Your last bill was $190" and
  "2 credits/adjustments totaling $100" complete the story
  ($140 + $100 − $190 = $50 credit forward). Capture all three.
  (Feb 2024)
- **Roaming appendix rows change shape** — data rows print
  "Web Access Canada R 9.3717" instead of "Mobile Internet - - …";
  roaming texts are `RTXT`, not `TXT`/`PIC`. Dropped rows show up
  as exact shortfalls against section totals. (Dec 2024)
- **YOU USED excludes Directory Assistance** — appendix talk
  minutes exceed YOU USED by exactly the Dir Asst minutes
  (Dec 2024: 7, Feb 2025: 6). The tie-out excludes them and says
  so; the bill is not wrong.
- **Duplicate equipment agreement IDs** — two lines can print the
  same EIP agreement ID and balance. Track equipment per
  line/device; never dedupe by agreement ID. (2021–22)
- **Advance charges ≠ plans total** — mid-cycle price changes make
  next-period regular charges differ from this month's plans
  category. Keep them as separate fields. (Nov 2024)
- **Negative equipment** — promo credit can exceed the
  installment; equipment category nets negative. Don't clamp.
- **Wearables and named lines** — line types include Wearable;
  home-internet lines may be labeled by name, not number, in
  YOU USED.
- **Included taxes/fees are informational** — adding them to
  additional taxes/fees double-counts.
- **Mid-cycle change amounts are informational** — same trap in
  the detailed charges.
- **Third-party purchases split across sections** — subscriptions
  under THIRD PARTY SERVICES, one-off purchases as a one-time
  "Third-party purchases" line. The tie-out must sum both.
  (Feb 2022, Feb 2023)
- **Final-installment promo as its own line** — in the last
  installment month the promo prints as a standalone HANDSETS
  charge ("T367 2020 Apple Buy 2 P6 -$29.08") with an ID line
  lacking Balance, instead of the usual installment-with-promo
  note. Net it into the device above. (Sep 2022)
- **Split numerals** — page 1's large total-due amount is several
  text items; positional reconstruction must rejoin before
  money parsing.

## Definition of done

- New/changed layout parses with zero failing checks on every
  locally held real sample, all eras.
- Fictional regression test per new shape.
- Full gates green (see ARCHITECTURE.md release checklist),
  including staged cache-busting.
- README honest-limits and this catalog updated.
- Delivery note states what was verified and what remains
  unverified (e.g. "2026 layout sampled once; business accounts
  unverified").
