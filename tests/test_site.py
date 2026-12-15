"""Site structure tests: pages, theme standard, CSP, build allowlist."""

from __future__ import annotations

import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools"))

import build_site  # noqa: E402
import check_site  # noqa: E402


def read(name: str) -> str:
    return (ROOT / name).read_text(encoding="utf-8")


def test_pages_exist_and_have_no_placeholders():
    for name in ("index.html", "404.html"):
        text = read(name)
        assert "__" not in text
        assert 'data-theme-mode="auto"' in text
        assert 'content="light dark"' in text


def test_theme_picker_standard():
    text = read("index.html")
    for option in ("light", "dark", "auto"):
        assert f'data-theme-option="{option}"' in text
    # Picker-only: one palette (Slate) per project; the five-palette
    # picker lives in the template repos.
    assert "data-palette-option" not in text
    assert "data-palette=" not in text
    css = read("assets/css/app.css")
    assert "scrollbar-gutter: stable" in css
    assert "::-webkit-scrollbar" in css
    assert ".theme-picker-button { border: none" in css


def test_csp_blocks_external_requests():
    for name in ("index.html", "404.html"):
        text = read(name)
        assert "connect-src 'none'" in text
        assert "default-src 'self'" in text
        # form-action does not fall back to default-src, and
        # object-src would inherit 'self': both pinned to 'none'
        # so no form/plugin egress can appear later unnoticed.
        assert "form-action 'none'" in text
        assert "object-src 'none'" in text


def test_check_site_passes():
    errors: list[str] = []
    for name in check_site.PAGES:
        check_site.check_page(name, errors)
    check_site.check_no_real_data(errors)
    assert errors == []


def test_build_allowlist(tmp_path):
    staged = build_site.build(ROOT, tmp_path / "_site")
    names = {p.as_posix() for p in staged}
    assert "index.html" in names
    assert "assets/vendor/pdf.min.mjs" in names
    assert "assets/vendor/pdf.worker.min.mjs" in names
    assert not any(name.startswith(("tools/", "tests/", ".github/")) for name in names)
    assert not any(name.endswith(".d.ts") for name in names)  # types are CI-only


def test_readme_screenshots_exist():
    readme = read("README.md")
    shots = re.findall(r"screenshots/([a-z0-9-]+\.png)", readme)
    assert len(shots) == 7
    for shot in shots:
        assert (ROOT / "screenshots" / shot).exists(), shot


def test_version_consistent():
    assert 'version = "0.7.10"' in read("pyproject.toml")
    assert "v0.7.10" in read("index.html")
    assert "## 0.7.10" in read("CHANGELOG.md")


def test_screenshots_manifest_matches_files():
    import json

    manifest = json.loads(read("screenshots/manifest.json"))
    assert "demo" in manifest["source"]
    files = {shot["file"] for shot in manifest["shots"]}
    assert files == {
        "desktop-dark.png", "desktop-light.png",
        "mobile-dark.png", "mobile-light.png",
        "section-monthly.png", "section-usage.png",
        "section-verification.png",
    }
    for shot in manifest["shots"]:
        assert (ROOT / "screenshots" / shot["file"]).exists()
        # Mobile shots must come from a device descriptor (touch +
        # mobile UA), not a bare width resize of a desktop window.
        if shot["file"].startswith("mobile"):
            assert shot["is_mobile"] and shot["has_touch"]
            assert "Mobile" in shot["user_agent"]


def test_slate_contrast_meets_wcag_aa():
    import re

    css = read("assets/css/app.css")

    def luminance(hex_color):
        channels = [int(hex_color[i:i + 2], 16) / 255 for i in (1, 3, 5)]
        linear = [
            c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
            for c in channels
        ]
        return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2]

    def ratio(a, b):
        la, lb = luminance(a), luminance(b)
        return (max(la, lb) + 0.05) / (min(la, lb) + 0.05)

    blocks = re.findall(
        r'html\[data-theme="(\w+)"\] \{([^}]+)\}', css)
    assert len(blocks) == 2  # Slate light + dark
    pairs = [("text", "bg"), ("text", "surface"), ("muted", "bg"),
             ("muted", "surface"), ("accent", "bg"), ("accent", "surface"),
             ("accent-text", "accent")]
    for theme, body in blocks:
        tokens = dict(re.findall(r"(--[\w-]+):\s*(#[0-9a-f]{6})", body))
        for fg, bg in pairs:
            value = ratio(tokens[f"--{fg}"], tokens[f"--{bg}"])
            assert value >= 4.5, f"slate/{theme} {fg} on {bg}: {value:.2f}"


def test_external_links_open_new_tab():
    # Standing rule: any link that leaves the page opens a new tab.
    for name in ("index.html", "404.html"):
        for tag in re.findall(r"<a [^>]*>", read(name)):
            if 'href="http' in tag:
                assert 'target="_blank"' in tag, (name, tag)
                assert 'rel="noopener noreferrer"' in tag, (name, tag)


def test_shell_layout():
    text = read("index.html")
    assert 'class="shell"' in text
    assert 'class="sidebar"' in text
    # Import lives in the sidebar, before main content.
    sidebar_at = text.index('class="sidebar"')
    import_at = text.index('id="import-heading"')
    assert sidebar_at < import_at < text.index('<main id="main">')
    # Every section nav link targets an existing id.
    for target in re.findall(r'data-section-link="([a-z]+)"', text):
        assert f'id="{target}"' in text, target


def test_section_nav_icons():
    text = read("index.html")
    assert text.count('class="nav-icon"') == 12
    assert "data-short" not in text


def test_staged_module_imports_cache_busted(tmp_path):
    # v0.3.9 live break: fresh app.js + cached core module crashed
    # render. build_site must version every module import it ships.
    import re
    import sys
    sys.path.insert(0, str(ROOT / "tools"))
    import build_site
    staged = build_site.build(ROOT, tmp_path / "_site")
    version = re.search(r'version = "([0-9.]+)"', read("pyproject.toml")).group(1)
    checked = 0
    for rel in staged:
        if rel.suffix in (".js", ".mjs"):
            for spec in re.findall(r'(?:from |import\(|new URL\()"([^"]+\.mjs[^"]*)"',
                                   (tmp_path / "_site" / rel).read_text()):
                assert spec.endswith(f"?v={version}"), f"{rel}: unversioned import {spec}"
                checked += 1
    assert checked >= 10
