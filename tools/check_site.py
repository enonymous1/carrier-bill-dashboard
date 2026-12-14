"""Static checks for the site: placeholders, local links, CSP hash,
external requests, and a guard against real bill data entering the repo.

Usage (single line, PowerShell-safe):
    python tools/check_site.py
"""

from __future__ import annotations

import base64
import hashlib
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGES = ["index.html", "404.html"]
# Fictional demo numbers use the 555-010 range; anything that looks like a
# real phone number or a 9-digit account number outside that range in
# shipped text is treated as leaked bill data.
PHONE_RE = re.compile(r"\(([0-9]{3})\) ([0-9]{3})-([0-9]{4})")
ACCOUNT_RE = re.compile(r"\b[0-9]{9}\b")


def check_page(name: str, errors: list[str]) -> None:
    text = (ROOT / name).read_text(encoding="utf-8")
    if "__" in text:
        errors.append(f"{name}: template placeholder survived")
    for href in re.findall(r'(?:href|src)="([^"]+)"', text):
        if href.startswith(("http://", "https://", "#", "mailto:")):
            continue
        target = href.split("?")[0].split("#")[0]
        if target and target != "./" and not (ROOT / target).exists():
            errors.append(f"{name}: missing local target {href}")
    inline = re.search(r"<script>(.*?)</script>", text, re.S)
    csp = re.search(r"script-src 'self' 'sha256-([^']+)'", text)
    if inline and csp:
        digest = base64.b64encode(
            hashlib.sha256(inline.group(1).encode()).digest()
        ).decode()
        if digest != csp.group(1):
            errors.append(f"{name}: CSP inline-script hash is stale")
    elif inline:
        errors.append(f"{name}: inline script without CSP hash")
    if "connect-src 'none'" not in text:
        errors.append(f"{name}: CSP must keep connect-src 'none'")
    if "form-action 'none'" not in text:
        errors.append(f"{name}: CSP must keep form-action 'none'")
    if "object-src 'none'" not in text:
        errors.append(f"{name}: CSP must keep object-src 'none'")


def check_no_real_data(errors: list[str]) -> None:
    shipped = list(ROOT.glob("*.html")) + list((ROOT / "assets" / "js").rglob("*.mjs"))
    shipped += list((ROOT / "assets" / "js").rglob("*.js"))
    for path in shipped:
        text = path.read_text(encoding="utf-8", errors="ignore")
        for match in PHONE_RE.finditer(text):
            if match.group(1) != "555":
                errors.append(f"{path.relative_to(ROOT)}: non-fictional phone number")
        for match in ACCOUNT_RE.finditer(text):
            if not match.group(0).startswith("555"):
                errors.append(f"{path.relative_to(ROOT)}: possible account number")


def main() -> int:
    errors: list[str] = []
    for name in PAGES:
        check_page(name, errors)
    check_no_real_data(errors)
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    for shot in re.findall(r"screenshots/([a-z0-9-]+\.png)", readme):
        if not (ROOT / "screenshots" / shot).exists():
            errors.append(f"README: missing screenshot {shot}")
    if errors:
        for error in errors:
            print(f"check_site: {error}", file=sys.stderr)
        return 1
    print("check_site: ok")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
