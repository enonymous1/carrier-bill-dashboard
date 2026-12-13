# Contributing

- Never commit real bills, extracted bill text, or screenshots of real
  data. Parser fixtures must be fictional (555-010 numbers).
- Run `node --test tests/core.test.mjs`, `python -m pytest`, and
  `python tools/check_site.py` before opening a PR.
- New layout eras need a fictional fixture reproducing the layout traps
  (split numerals, two columns, Included/dash) plus verification rules
  that tie the new fields out.
