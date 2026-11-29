"""FarmRoutes Integration Test — Full Two-Page + Dispatch System Verification."""

import json
import sys
import urllib.error
import urllib.request

base = "http://localhost:5000"
errors = []
passes = []


def get(path):
    r = urllib.request.urlopen(base + path)
    return r.status, r.read().decode("utf-8"), r.headers


def post_json(path, data):
    body = json.dumps(data).encode("utf-8")
    req = urllib.request.Request(
        base + path,
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        r = urllib.request.urlopen(req)
        return r.status, json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read().decode("utf-8"))


# T1: Research page loads cleanly without demo placeholder
status, html_home, _ = get("/")
if status == 200:
    passes.append("T1: Research page / loads (200 OK)")
else:
    errors.append(f"T1: Research page returned {status}")

for sid in ["hero", "problem", "mathematics", "solution", "results", "roadmap", "impact", "data", "downloads"]:
    if f'id="{sid}"' in html_home:
        passes.append(f"T2: Research section #{sid} present")
    else:
        errors.append(f"T2: MISSING research section #{sid}")

if "Run the algorithm demo above" not in html_home and "$$" in html_home and "\\min Z" in html_home and "UN SDG 1" in html_home and "UN SDG 2" in html_home and "UN SDG 9" in html_home:
    passes.append("T3: Research page static results, KaTeX equations & UN SDG badges intact")
else:
    errors.append("T3: Research page results/KaTeX/SDG check failed")

# T4: Demo command center loads cleanly
status, html_demo, _ = get("/demo")
if status == 200:
    passes.append("T4: Demo page /demo loads (200 OK)")
else:
    errors.append(f"T4: Demo page returned {status}")

demo_ids = [
    "kpi-optimal-cost", "kpi-savings", "kpi-tonnes", "kpi-efficiency",
    "toggle-sandbox-btn", "print-dispatch-btn", "reset-scenario-btn",
    "cost-matrix-container", "balance-status-pill", "solve-custom-btn",
    "demo-map", "map-focus-bar",
    "tab-btn-dispatch", "tab-btn-stepper", "tab-btn-benchmark",
    "farmer-advice", "savings-comparison", "result-allocation-table",
    "wa-preview-box", "wa-copy-btn", "wa-print-btn",
    "step-reset-btn", "step-prev-btn", "step-play-btn", "step-next-btn", "step-end-btn",
    "stepper-tableau", "result-step-log",
    "comparison-panel", "cost-chart", "FARMROUTES_BOOTSTRAP",
    "open-wizard-btn", "open-shortcuts-btn", "offline-banner", "toast-stack",
    "confirm-modal", "dispatch-wizard-modal", "dispatch-receipt-modal", "shortcuts-modal",
    "printable-dispatch-receipt", "undo-sandbox-btn", "map-tile-warning",
    "chart-fallback-notice", "solver-warnings-banner",
    "System Guide", "wizard-mode-tour-btn", "wizard-mode-setup-btn",
    "wizard-tour-stepper", "wizard-tour-wrapper", "wizard-setup-wrapper",
    "vendor/lucide.min.js",
]
for did in demo_ids:
    if did in html_demo:
        passes.append(f"T5: Demo element {did} present")
    else:
        errors.append(f"T5: MISSING demo element {did}")

for sc in ["normal", "rain", "fuel"]:
    if f'data-scenario="{sc}"' in html_demo:
        passes.append(f"T6: Scenario card {sc} present")
    else:
        errors.append(f"T6: MISSING scenario card {sc}")

for m in ["vam", "least_cost", "nwc"]:
    if f'data-method="{m}"' in html_demo:
        passes.append(f"T7: Method pill {m} present")
    else:
        errors.append(f"T7: MISSING method pill {m}")

if r"\$" not in html_demo and r"\$" not in html_home:
    passes.append("T8: No stray escaped dollar signs in HTML")
else:
    errors.append("T8: Stray backslash-dollar found in HTML")

# T9: API /api/locations
status, body, _ = get("/api/locations")
loc_data = json.loads(body)
if status == 200 and len(loc_data.get("farms", [])) == 3 and len(loc_data.get("markets", [])) == 3 and len(loc_data.get("distance_matrix", [])) == 3:
    passes.append("T9: /api/locations returns Bulawayo geo + 3x3 distance matrix")
else:
    errors.append("T9: /api/locations payload invalid")

# T10: API /api/scenarios & /api/preset for all 3 scenarios
status, body, _ = get("/api/scenarios")
scenarios_meta = json.loads(body)
if status == 200 and set(scenarios_meta.get("scenarios", {}).keys()) == {"normal", "rain", "fuel"}:
    passes.append("T10: /api/scenarios returns normal, rain, fuel")
else:
    errors.append("T10: /api/scenarios incomplete")

scenario_allocs = {}
for sc in ["normal", "rain", "fuel"]:
    st, pbody, _ = get(f"/api/preset?scenario={sc}")
    pdata = json.loads(pbody)
    st_s, sres = post_json("/api/solve-all", {
        "costs": pdata["costs"],
        "supply": pdata["supply"],
        "demand": pdata["demand"],
        "farm_names": pdata["farm_names"],
        "market_names": pdata["market_names"],
    })
    if st_s == 200 and "results" in sres and sres.get("optimal_cost") is not None:
        vam_cost = sres["results"]["vam"]["total_cost"]
        lc_cost = sres["results"]["least_cost"]["total_cost"]
        nwc_cost = sres["results"]["nwc"]["total_cost"]
        scenario_allocs[sc] = sres["results"]["vam"]["allocations"]
        passes.append(f"T11 ({sc}): /api/solve-all OK (Habit=${pdata['habit_cost']}, NWC=${nwc_cost}, LC=${lc_cost}, VAM=${vam_cost})")
    else:
        errors.append(f"T11 ({sc}): /api/solve-all failed")

# Verify distinct optimal route allocations across the 3 scenarios
if len({json.dumps(v) for v in scenario_allocs.values()}) == 3:
    passes.append("T12: Normal, Rain, and High Fuel produce 3 distinct optimal route networks")
else:
    errors.append(f"T12: Scenarios did not produce distinct routes: {scenario_allocs}")

# T13: Unbalanced sandbox case (dummy balancing)
st_u, ures = post_json("/api/solve", {
    "costs": [[4, 8, 8], [6, 6, 6], [5, 7, 5]],
    "supply": [150, 100, 180],
    "demand": [150, 120, 130],
    "method": "vam",
    "farm_names": ["Umguza District", "Nyamandlovu Area", "Esigodini"],
    "market_names": ["Renkini Market", "Emganwini Market", "Makokoba Market"],
})
if st_u == 200 and ures.get("was_balanced") is False and len(ures["allocations"][0]) == 4:
    passes.append("T13: Unbalanced problem auto-adds dummy market cleanly")
else:
    errors.append(f"T13: Unbalanced problem failed: {ures}")

# T14: Error handling 400 checks
st_b1, _ = post_json("/api/solve", {"costs": [[1]], "supply": [1], "demand": [1], "method": "invalid"})
st_b2, _ = post_json("/api/solve-all", {})
if st_b1 == 400 and st_b2 == 400:
    passes.append("T14: Validation returns 400 cleanly for bad payloads")
else:
    errors.append(f"T14: Bad validation status: {st_b1}, {st_b2}")

# T15: Static assets + Cache headers + PDF + SVG patterns
for asset, check_str in [
    ("/static/css/main.css", "FarmRoutes"),
    ("/static/js/demo.js", "FarmRoutesDemo"),
    ("/static/js/map.js", "FarmRoutesMap"),
    ("/static/js/charts.js", "resultsReady"),
]:
    st_a, body_a, hdrs = get(asset)
    cc = hdrs.get("Cache-Control", "")
    if st_a == 200 and check_str in body_a and "max-age=31536000" in cc:
        passes.append(f"T15: {asset} served + immutable cached")
    else:
        errors.append(f"T15: {asset} failed or missing cache header ({cc})")

for bin_asset in ["/static/images/logo-nav.jpg", "/static/images/route-pattern.svg", "/static/images/field-pattern.svg", "/static/downloads/farmroutes-slides.pdf", "/static/vendor/lucide.min.js"]:
    r = urllib.request.urlopen(base + bin_asset)
    raw = r.read()
    if r.status == 200 and len(raw) > 200:
        passes.append(f"T16: {bin_asset} served ({len(raw):,} bytes)")
    else:
        errors.append(f"T16: {bin_asset} failed")

# T20: Static assets carry mtime cache-busting query string + no-cache HTML
if "main.css?v=" in html_demo and "demo.js?v=" in html_demo and "lucide.min.js?v=" in html_demo:
    passes.append("T20: Static assets versioned with mtime ?v= to prevent stale browser cache")
else:
    errors.append("T20: Missing ?v= cache-busting query strings in rendered HTML")

# T17: Clean 404 on unknown route
try:
    urllib.request.urlopen(base + "/does-not-exist")
    errors.append("T17: Unknown route did not return 404")
except urllib.error.HTTPError as e:
    if e.code == 404:
        passes.append("T17: Unknown route returns 404")
    else:
        errors.append(f"T17: Unknown route returned {e.code}")

# T18: Hardened validation rejects booleans, NaN strings, zero-total, and negative values
bad_cases = [
    ("zero_total", {"costs": [[4, 8], [6, 6]], "supply": [0, 0], "demand": [0, 0]}),
    ("bool_cost", {"costs": [[True, 8], [6, 6]], "supply": [10, 10], "demand": [10, 10]}),
    ("nan_str", {"costs": [["NaN", 8], [6, 6]], "supply": [10, 10], "demand": [10, 10]}),
    ("neg_supply", {"costs": [[4, 8], [6, 6]], "supply": [-5, 10], "demand": [5, 0]}),
]
for cname, payload in bad_cases:
    st_bad, body_bad = post_json("/api/solve-all", payload)
    if st_bad == 400 and body_bad.get("error"):
        passes.append(f"T18 ({cname}): Validation rejected cleanly with 400")
    else:
        errors.append(f"T18 ({cname}): Expected 400, got {st_bad} ({body_bad})")

# T19: All-blocked corridor warning returned on /api/solve-all
st_w, wres = post_json("/api/solve-all", {
    "costs": [[999, 999, 999], [6, 6, 6], [5, 7, 5]],
    "supply": [120, 100, 180],
    "demand": [150, 120, 130],
    "farm_names": ["Umguza District", "Nyamandlovu Area", "Esigodini"],
    "market_names": ["Renkini Market", "Emganwini Market", "Makokoba Market"],
})
if st_w == 200 and wres.get("warnings") and any("umguza" in w.lower() for w in wres["warnings"]):
    passes.append("T19: All-blocked corridor emits structured API warning")
else:
    errors.append(f"T19: Expected warning for blocked corridor, got status={st_w} warnings={wres.get('warnings')}")

print("=" * 60)
print("  FARMROUTES INTEGRATION TEST RESULTS")
print(f"  Passed: {len(passes)} | Failed: {len(errors)}")
print("=" * 60)
if errors:
    print("\nFAILURES:")
    for e in errors:
        print(f"  FAIL: {e}")
print("\nPASSES:")
for p in passes:
    print(f"  PASS: {p}")

sys.exit(1 if errors else 0)
