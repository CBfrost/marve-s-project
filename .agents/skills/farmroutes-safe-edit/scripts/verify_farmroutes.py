#!/usr/bin/env python3
"""Self-contained FarmRoutes safety verification runner.

Runs offline checks without requiring external test tools:
  1. Algorithm unit tests (`tests.test_algorithms`)
  2. Flask in-process smoke suite via `app.test_client()` (routes, APIs, ?v= assets, validation, print/guide DOM IDs)
  3. JavaScript syntax checks (when Node.js is available)
  4. Zero-emoji audit across source, templates, JS, CSS, SVG
  5. Vendored Lucide icon existence audit against `static/vendor/lucide.min.js`
  6. Optional live server integration check (`tests/integration_test.py`) if localhost:5000 is reachable

Usage:
  python .agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py
  python .agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py --quick
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import unittest
import urllib.request


def _find_farmroutes_dir() -> str:
    """Resolve the farmroutes/ directory from CWD, ancestors, or script location."""
    cwd = os.path.abspath(os.getcwd())
    candidates = [
        cwd,
        os.path.join(cwd, "farmroutes"),
        os.path.abspath(os.path.join(cwd, "..")),
        os.path.abspath(os.path.join(cwd, "..", "farmroutes")),
        os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "..", "farmroutes")),
    ]
    for path in candidates:
        if os.path.isfile(os.path.join(path, "app.py")) and os.path.isdir(os.path.join(path, "algorithms")):
            return path
    return candidates[-1]


FARMROUTES_DIR = _find_farmroutes_dir()


def run_unit_tests() -> tuple[bool, str]:
    sys.path.insert(0, FARMROUTES_DIR)
    loader = unittest.TestLoader()
    suite = loader.discover(os.path.join(FARMROUTES_DIR, "tests"), pattern="test_*.py")
    runner = unittest.TextTestRunner(verbosity=1)
    result = runner.run(suite)
    ok = result.wasSuccessful()
    return ok, f"ran={result.testsRun}, failures={len(result.failures)}, errors={len(result.errors)}"


def run_flask_smoke() -> tuple[bool, list[str]]:
    sys.path.insert(0, FARMROUTES_DIR)
    from app import app  # noqa: E402

    issues: list[str] = []
    client = app.test_client()

    r_home = client.get("/")
    html_home = r_home.get_data(as_text=True)
    if r_home.status_code != 200:
        issues.append(f"GET / returned {r_home.status_code}")
    for marker in ("UN SDG 1", "UN SDG 2", "UN SDG 9", "farmroutes-slides.pdf"):
        if marker not in html_home:
            issues.append(f"GET / missing expected marker: {marker}")

    r_demo = client.get("/demo")
    html_demo = r_demo.get_data(as_text=True)
    if r_demo.status_code != 200:
        issues.append(f"GET /demo returned {r_demo.status_code}")
    for marker in (
        "main.css?v=",
        "demo.js?v=",
        "lucide.min.js?v=",
        "open-wizard-btn",
        "dispatch-wizard-modal",
        "dispatch-receipt-modal",
        "printable-dispatch-receipt",
        "confirm-modal",
        "toast-stack",
        "offline-banner",
    ):
        if marker not in html_demo:
            issues.append(f"GET /demo missing marker: {marker}")

    for sc in ("normal", "rain", "fuel"):
        rp = client.get(f"/api/preset?scenario={sc}")
        if rp.status_code != 200:
            issues.append(f"GET /api/preset?scenario={sc} returned {rp.status_code}")
            continue
        pdata = rp.get_json()
        rs = client.post("/api/solve-all", json={
            "costs": pdata["costs"],
            "supply": pdata["supply"],
            "demand": pdata["demand"],
            "farm_names": pdata["farm_names"],
            "market_names": pdata["market_names"],
        })
        if rs.status_code != 200 or "results" not in (rs.get_json() or {}):
            issues.append(f"POST /api/solve-all ({sc}) failed: {rs.status_code}")

    for bad_payload in (
        {"costs": [[4, 8], [6, 6]], "supply": [0, 0], "demand": [0, 0]},
        {"costs": [[True, 8], [6, 6]], "supply": [10, 10], "demand": [10, 10]},
        {"costs": [["NaN", 8], [6, 6]], "supply": [10, 10], "demand": [10, 10]},
    ):
        rb = client.post("/api/solve-all", json=bad_payload)
        if rb.status_code != 400:
            issues.append(f"Invalid payload {bad_payload} returned {rb.status_code} (expected 400)")

    r_warn = client.post("/api/solve-all", json={
        "costs": [[999, 999, 999], [6, 6, 6], [5, 7, 5]],
        "supply": [120, 100, 180],
        "demand": [150, 120, 130],
    })
    wjson = r_warn.get_json() or {}
    if r_warn.status_code != 200 or not wjson.get("warnings"):
        issues.append("Blocked-corridor solve did not emit operational warning")

    r_js = client.get("/static/vendor/lucide.min.js")
    if r_js.status_code != 200 or len(r_js.get_data()) < 10000:
        issues.append(f"/static/vendor/lucide.min.js invalid: {r_js.status_code}")

    return len(issues) == 0, issues


def run_emoji_audit() -> tuple[bool, list[str]]:
    pat = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]")
    hits: list[str] = []
    for folder in ("templates", "static", "data", "algorithms"):
        base = os.path.join(FARMROUTES_DIR, folder)
        for root, _, files in os.walk(base):
            if "vendor" in root.split(os.sep):
                continue
            for fn in files:
                if fn.endswith((".html", ".js", ".css", ".py", ".svg")):
                    fpath = os.path.join(root, fn)
                    text = open(fpath, encoding="utf-8").read()
                    if pat.search(text):
                        hits.append(os.path.relpath(fpath, FARMROUTES_DIR))
    return len(hits) == 0, hits


def run_lucide_audit() -> tuple[bool, list[str]]:
    lucide_path = os.path.join(FARMROUTES_DIR, "static", "vendor", "lucide.min.js")
    if not os.path.isfile(lucide_path):
        return False, ["Missing static/vendor/lucide.min.js"]
    bundle = open(lucide_path, encoding="utf-8").read()
    src = ""
    for rel in (
        os.path.join("templates", "base.html"),
        os.path.join("templates", "index.html"),
        os.path.join("templates", "demo.html"),
        os.path.join("static", "js", "demo.js"),
        os.path.join("static", "js", "map.js"),
    ):
        p = os.path.join(FARMROUTES_DIR, rel)
        if os.path.isfile(p):
            src += open(p, encoding="utf-8").read()
    icons = sorted(set(re.findall(r'data-lucide=["\']([a-z0-9-]+)["\']', src)))
    missing = [
        i for i in icons
        if not re.search(r"\b" + "".join(p.capitalize() for p in i.split("-")) + r"\b", bundle)
    ]
    return len(missing) == 0, missing


def find_node_exe() -> str | None:
    found = shutil.which("node")
    if found:
        return found
    win_default = r"C:\Program Files\nodejs\node.exe"
    return win_default if os.path.isfile(win_default) else None


def run_js_syntax_check() -> tuple[bool, str]:
    node = find_node_exe()
    if not node:
        return True, "SKIPPED (node not found on PATH)"
    js_files = [
        os.path.join(FARMROUTES_DIR, "static", "js", name)
        for name in ("demo.js", "map.js", "charts.js", "theme.js", "animations.js")
    ]
    proc = subprocess.run([node, "--check", *js_files], capture_output=True, text=True)
    if proc.returncode == 0:
        return True, f"checked {len(js_files)} files cleanly"
    return False, proc.stderr.strip() or proc.stdout.strip()


def run_live_integration_if_up() -> tuple[bool, str]:
    try:
        urllib.request.urlopen("http://localhost:5000/", timeout=1.5)
    except Exception:
        return True, "SKIPPED (no server running at localhost:5000; in-process Flask smoke already passed)"
    proc = subprocess.run(
        [sys.executable, os.path.join(FARMROUTES_DIR, "tests", "integration_test.py")],
        cwd=FARMROUTES_DIR,
        capture_output=True,
        text=True,
    )
    summary_line = next(
        (ln.strip() for ln in proc.stdout.splitlines() if "Passed:" in ln),
        f"exit={proc.returncode}",
    )
    if proc.returncode != 0:
        return False, f"{summary_line}\n{proc.stdout}\n{proc.stderr}".strip()
    return True, summary_line


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify FarmRoutes project health safely.")
    parser.add_argument("--quick", action="store_true", help="Skip live HTTP check even if port 5000 is running.")
    args = parser.parse_args()

    all_ok = True

    u_ok, u_msg = run_unit_tests()
    print(f"[{'PASS' if u_ok else 'FAIL'}] UNIT_TESTS: {u_msg}")
    all_ok &= u_ok

    s_ok, s_issues = run_flask_smoke()
    print(f"[{'PASS' if s_ok else 'FAIL'}] FLASK_SMOKE: {s_issues if s_issues else 'all routes, APIs, ?v= & modals OK'}")
    all_ok &= s_ok

    j_ok, j_msg = run_js_syntax_check()
    print(f"[{'PASS' if j_ok else 'FAIL'}] JS_SYNTAX: {j_msg}")
    all_ok &= j_ok

    e_ok, e_hits = run_emoji_audit()
    print(f"[{'PASS' if e_ok else 'FAIL'}] EMOJI_AUDIT: {e_hits if e_hits else '0 hits'}")
    all_ok &= e_ok

    l_ok, l_missing = run_lucide_audit()
    print(f"[{'PASS' if l_ok else 'FAIL'}] LUCIDE_ICONS: {l_missing if l_missing else 'all referenced icons exist locally'}")
    all_ok &= l_ok

    if not args.quick:
        i_ok, i_msg = run_live_integration_if_up()
        print(f"[{'PASS' if i_ok else 'FAIL'}] LIVE_INTEGRATION: {i_msg}")
        all_ok &= i_ok

    return 0 if all_ok else 1


if __name__ == "__main__":
    raise SystemExit(main())
