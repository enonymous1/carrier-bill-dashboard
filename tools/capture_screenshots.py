"""Capture the standard four-shot set (desktop/mobile x dark/light)
from the fictional demo data. Never capture real bills.

Requires Playwright + Chromium:
    pip install playwright && playwright install chromium
    python tools/capture_screenshots.py
"""

from __future__ import annotations

import functools
import http.server
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SHOTS = [
    ("desktop-dark.png", {"width": 1440, "height": 1000}, "dark", False),
    ("desktop-light.png", {"width": 1440, "height": 1000}, "light", False),
    ("mobile-dark.png", {"width": 390, "height": 844}, "dark", True),
    ("mobile-light.png", {"width": 390, "height": 844}, "light", True),
]


def main() -> int:
    from playwright.sync_api import sync_playwright

    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=ROOT)
    server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    port = server.server_address[1]
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    out = ROOT / "screenshots"
    out.mkdir(exist_ok=True)
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for name, viewport, scheme, mobile in SHOTS:
                context = browser.new_context(
                    viewport=viewport,
                    color_scheme=scheme,
                    is_mobile=mobile,
                    has_touch=mobile,
                    device_scale_factor=2 if mobile else 1,
                )
                page = context.new_page()
                page.goto(f"http://127.0.0.1:{port}/?demo=1", wait_until="networkidle")
                page.wait_for_selector("#summary-cards .stat-card")
                page.screenshot(path=out / name)
                context.close()
                print(f"captured screenshots/{name}")
            browser.close()
    finally:
        server.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
