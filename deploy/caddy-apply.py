#!/usr/bin/env python3
"""Idempotently add an isolated /ncauu/* route to the existing Caddy site.

Safety: backs up the Caddyfile, validates before reload, and restores the
backup automatically if validation fails.
"""
from __future__ import annotations

import shutil
import subprocess
import sys
import time

CFG = "/etc/caddy/Caddyfile"
ANCHOR = "root * /var/www/wenxin"
MARKER = "handle_path /ncauu/*"

BLOCK = """
\t# --- NCAUU Brawl online relay (isolated, does not touch wenxin routes) ---
\tredir /ncauu /ncauu/ 308
\thandle_path /ncauu/* {
\t\treverse_proxy 127.0.0.1:8788
\t}
\t# --- end NCAUU Brawl ---
"""


def caddy_bin() -> str:
    return shutil.which("caddy") or "/usr/bin/caddy"


def reload_caddy() -> int:
    subprocess.run(["systemctl", "reload", "caddy"], check=False)
    return 0


def main() -> int:
    with open(CFG, "r", encoding="utf-8") as fh:
        original = fh.read()

    if MARKER in original:
        print("[caddy] /ncauu route already present, nothing to insert")
        return 0

    lines = original.splitlines(keepends=True)
    out = []
    inserted = False
    for line in lines:
        out.append(line)
        if not inserted and ANCHOR in line:
            out.append(BLOCK)
            inserted = True

    if not inserted:
        print(f"[caddy] anchor not found: {ANCHOR!r}", file=sys.stderr)
        return 3

    backup = f"{CFG}.bak-{time.strftime('%Y%m%d-%H%M%S')}"
    shutil.copy2(CFG, backup)
    print(f"[caddy] backup -> {backup}")

    with open(CFG, "w", encoding="utf-8") as fh:
        fh.write("".join(out))

    check = subprocess.run(
        [caddy_bin(), "validate", "--config", CFG],
        capture_output=True,
        text=True,
    )
    if check.returncode != 0:
        print("[caddy] validate FAILED, restoring backup", file=sys.stderr)
        print(check.stderr.strip(), file=sys.stderr)
        shutil.copy2(backup, CFG)
        return 4

    print("[caddy] validate ok, reloading")
    reload_caddy()
    print("[caddy] reloaded")
    return 0


if __name__ == "__main__":
    sys.exit(main())
