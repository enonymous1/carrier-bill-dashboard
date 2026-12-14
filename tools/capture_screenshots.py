"""Capture the standard four-shot set (desktop/mobile x dark/light)
plus desktop-dark section shots, from the fictional demo data.
Never capture real bills.

Shots use Playwright device descriptors, not a bare width resize:
the mobile shots run with a real phone descriptor (viewport, device
pixel ratio, touch, mobile user agent, overlay scrollbars), and the
desktop shots with a desktop descriptor at 1440x1000. That is closer
to real life than shrinking a desktop window, but it is still
emulation, not a physical device; screenshots/manifest.json records
exactly what produced each shot so comparisons stay honest.

Requires Playwright + Chromium:
    pip install playwright && playwright install chromium
    python tools/capture_screenshots.py

Optional environment:
    CBD_CHROMIUM_PATH  use an existing Chromium binary
    CBD_CHROME_ARGS    extra Chromium args, space-separated
"""

from __future__ import annotations

import functools
import http.server
import json
import os
import threading
from datetime import date
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# (filename, device descriptor, color scheme, viewport override or None)
# (filename, section heading id to scroll to) — desktop dark.
SECTION_SHOTS = [
    ("section-monthly.png", "monthly"),
    ("section-usage.png", "usage"),
    ("section-verification.png", "verification"),
]
SHOTS = [
    ("desktop-dark.png", "Desktop Chrome", "dark", {"width": 1440, "height": 1000}),
    ("desktop-light.png", "Desktop Chrome", "light", {"width": 1440, "height": 1000}),
    ("mobile-dark.png", "Pixel 7", "dark", None),
    ("mobile-light.png", "Pixel 7", "light", None),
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
    manifest_shots = []
    try:
        with sync_playwright() as pw:
            launch_kwargs = {}
            if os.environ.get("CBD_CHROMIUM_PATH"):
                launch_kwargs["executable_path"] = os.environ["CBD_CHROMIUM_PATH"]
            if os.environ.get("CBD_CHROME_ARGS"):
                launch_kwargs["args"] = os.environ["CBD_CHROME_ARGS"].split()
            browser = pw.chromium.launch(**launch_kwargs)
            for name, device, scheme, viewport in SHOTS:
                descriptor = dict(pw.devices[device])
                if viewport:
                    descriptor["viewport"] = viewport
                context = browser.new_context(**descriptor, color_scheme=scheme)
                page = context.new_page()
                page.goto(f"http://127.0.0.1:{port}/?demo=1", wait_until="networkidle")
                page.wait_for_selector("#summary-cards .stat-card")
                page.screenshot(path=out / name)
                manifest_shots.append({
                    "file": name,
                    "device": device,
                    "emulated": True,
                    "color_scheme": scheme,
                    "viewport": descriptor["viewport"],
                    "device_scale_factor": descriptor.get("device_scale_factor", 1),
                    "is_mobile": descriptor.get("is_mobile", False),
                    "has_touch": descriptor.get("has_touch", False),
                    "user_agent": descriptor.get("user_agent", ""),
                })
                context.close()
                print(f"captured screenshots/{name} ({device}, {scheme})")
            descriptor = dict(pw.devices["Desktop Chrome"])
            descriptor["viewport"] = {"width": 1440, "height": 1000}
            context = browser.new_context(**descriptor, color_scheme="dark")
            page = context.new_page()
            page.goto(f"http://127.0.0.1:{port}/?demo=1", wait_until="networkidle")
            page.wait_for_selector("#summary-cards .stat-card")
            for name, section in SECTION_SHOTS:
                page.evaluate(
                    "document.getElementById(%r).scrollIntoView()" % section)
                page.wait_for_timeout(700)
                page.screenshot(path=out / name)
                manifest_shots.append({
                    "file": name,
                    "device": "Desktop Chrome",
                    "emulated": True,
                    "color_scheme": "dark",
                    "viewport": descriptor["viewport"],
                    "device_scale_factor": descriptor.get("device_scale_factor", 1),
                    "is_mobile": False,
                    "has_touch": False,
                    "user_agent": descriptor.get("user_agent", ""),
                    "section": section,
                })
                print(f"captured screenshots/{name} (section {section})")
            context.close()
            browser.close()
    finally:
        server.shutdown()
    manifest = {
        "source": "fictional demo data (?demo=1); never real bills",
        "captured": date.today().isoformat(),
        "tool": "tools/capture_screenshots.py (Playwright device descriptors)",
        "note": "Mobile shots are device emulation (viewport, DPR, touch, "
                "mobile UA), not a physical phone.",
        "shots": manifest_shots,
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    print("wrote screenshots/manifest.json")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
