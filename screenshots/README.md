# Screenshots

Standard four-shot set from the fictional demo dataset (`?demo=1`):
`desktop-dark.png`, `desktop-light.png`, `mobile-dark.png`,
`mobile-light.png`. Regenerate with `python tools/capture_screenshots.py`.
Never capture real bills.

Shots use Playwright device descriptors, not a bare width resize:
desktop is the Desktop Chrome descriptor at 1440x1000; mobile is the
Pixel 7 descriptor (412x915 CSS px, DPR 2.625, touch, mobile user
agent, overlay scrollbars). That is closer to real life than shrinking
a desktop window, but it is still emulation, not a physical phone.
`manifest.json` records exactly what produced each shot.
