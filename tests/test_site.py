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
    for palette in ("slate", "ocean", "forest", "ember", "plum"):
        assert f'data-palette-option="{palette}"' in text
    css = read("assets/css/app.css")
    assert "scrollbar-gutter: stable" in css
    assert "::-webkit-scrollbar" in css
    assert ".theme-picker-button { border: none" in css


def test_csp_blocks_external_requests():
    for name in ("index.html", "404.html"):
        text = read(name)
        assert "connect-src 'none'" in text
        assert "default-src 'self'" in text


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


def test_readme_screenshots_exist():
    readme = read("README.md")
    shots = re.findall(r"screenshots/([a-z0-9-]+\.png)", readme)
    assert len(shots) == 4
    for shot in shots:
        assert (ROOT / "screenshots" / shot).exists(), shot


def test_version_consistent():
    assert 'version = "0.2.0"' in read("pyproject.toml")
    assert "v0.2.0" in read("index.html")
    assert "## 0.2.0" in read("CHANGELOG.md")
