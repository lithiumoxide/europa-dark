#!/usr/bin/env python3
"""
ZERO TOLERANCE // EUROPA-1 — single-file build.

Inlines css/style.css and every <script src="..."> referenced by index.html
into one self-contained HTML file at dist/play.html. The modular source stays
the source of truth; this is only a packaging convenience for sharing.

Usage:  python3 tools/build.py
"""
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "index.html"
OUT = ROOT / "dist" / "play.html"

LINK_RE = re.compile(r'[ \t]*<link rel="stylesheet" href="([^"]+)">\s*')
SCRIPT_RE = re.compile(r'[ \t]*<script src="([^"]+)"></script>\s*')


def read(rel: str) -> str:
    path = (ROOT / rel).resolve()
    if ROOT not in path.parents:
        raise SystemExit(f"refusing to inline path outside project: {rel}")
    return path.read_text(encoding="utf-8")


def main() -> int:
    html = SRC.read_text(encoding="utf-8")
    inlined = []

    def link_sub(m):
        rel = m.group(1)
        css = read(rel)
        inlined.append(rel)
        return f"<style>\n/* ==== {rel} ==== */\n{css}\n</style>\n"

    def script_sub(m):
        rel = m.group(1)
        js = read(rel)
        if "</script" in js.lower():
            raise SystemExit(f"{rel} contains a closing script tag; cannot inline safely")
        inlined.append(rel)
        return f"<script>\n/* ==== {rel} ==== */\n{js}\n</script>\n"

    html = LINK_RE.sub(link_sub, html, count=1)
    html = SCRIPT_RE.sub(script_sub, html)

    # Anything still pointing at a local file in the HTML skeleton would break
    # the single-file build. Ignore script/style bodies (they contain JS/HTML
    # template strings that merely look like attributes).
    skeleton = re.sub(r"<(script|style)\b[^>]*>.*?</\1>", "", html, flags=re.S | re.I)
    leftovers = re.findall(r'(?:src|href)="(?!data:|https?:|#)([^"]+)"', skeleton)
    if leftovers:
        raise SystemExit("unresolved local references in build: " + ", ".join(leftovers))

    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(html, encoding="utf-8")
    print(f"built {OUT.relative_to(ROOT)}  ({len(inlined)} files inlined, {len(html) / 1024:.0f} KB)")
    for rel in inlined:
        print(f"  + {rel}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
