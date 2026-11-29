---
name: farmroutes-safe-edit
description: >-
  Safely inspect, edit, extend, and verify the FarmRoutes codebase without breaking
  existing solver math, UI controls, printable A4 receipts, map overlays, icons, or
  tests. Use whenever the user asks to change, fix, style, debug, or add features to
  any file inside FarmRoutes (`app.py`, `algorithms/`, `data/`, `templates/`, `static/`,
  `tests/`).
---

# FarmRoutes Safe-Edit Workflow

Use this gated workflow whenever editing any file in the FarmRoutes repository so existing features (algorithms, `/demo` workspace, map corridors, System Guide, Official Dispatch Receipt print sheet, and tests) keep working cleanly.

## Reference Contracts

Read [references/architecture-contracts.md](references/architecture-contracts.md) before modifying shared IDs, API payloads, scenarios, print styles, or solver return structures.

---

## Step 1: Locate & Snapshot Baseline

1. Read only the exact modules relevant to the requested change (avoid guessing file contents).
2. Check whether existing unit & smoke tests pass **before** making edits:
   ```bash
   python .agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py --quick
   ```
3. Map what could be affected across layers (`algorithms/` -> `app.py` -> `templates/` -> `static/js/` -> `static/css/` -> `tests/`).

---

## Step 2: Follow Hard Architectural Invariants

1. **Preserve the Two-Page Split:**
   - `/` (`farmroutes/templates/index.html`) is the academic research showcase — do **not** alter it unless explicitly requested.
   - `/demo` (`farmroutes/templates/demo.html`) is the interactive spatial dispatch command center.
2. **Single Source of Truth (`data/`):**
   - Keep Bulawayo GPS coordinates and distances in `farmroutes/data/bulawayo.py` and seasonal scenarios (`normal`, `rain`, `fuel`) in `farmroutes/data/presets.py`.
   - Pass data to JS via `window.FARMROUTES_BOOTSTRAP` or `/api/*`; never duplicate scenario costs or farm/market names manually in JS files.
3. **Never Break Protected IDs or API Contracts:**
   - Do not rename or delete any DOM ID asserted in `farmroutes/tests/integration_test.py` (listed in [references/architecture-contracts.md](references/architecture-contracts.md)) unless updating both JS listeners and tests intentionally.
   - Maintain finite checks (`math.isfinite`), `warnings: list[str]` serialization in `Solution.to_dict()`, and clean HTTP `400` JSON errors in `_parse_problem_from_request()`.
4. **Static Asset Caching, Vendored Icons & Print Safety:**
   - Load all static JS/CSS/images via Flask `url_for('static', ...)` so `@app.url_defaults` appends `?v=<mtime>` automatically. Never bypass `url_for` with raw unversioned CDN `<script>` tags for core UI dependencies like Lucide.
   - Icons are served locally from `farmroutes/static/vendor/lucide.min.js`. Use verified Lucide icon names or inline SVG only — **never** add Unicode emojis in UI, code, alerts, or receipts.
   - Keep printable layout strictly inside `#printable-dispatch-receipt` while wrapping interactive page UI in `#demo-screen-shell.no-print`. Never add `break-inside: avoid` to outer `<section>` elements.
   - Close open `<dialog>` modals before invoking `window.print()` (see `printOfficialReceipt()` in `demo.js`) so Top Layer backdrops never blank print previews.
5. **Accessibility & Theme Parity:**
   - Preserve light mode + `.dark` class overrides on every new UI block, maintain WCAG AA contrast, keep touch targets `>= 44px`, and manage focus / `Escape` cleanly on `<dialog>` elements (never stack a second `<dialog>` over an already open `<dialog>`).

---

## Step 3: Edit Cleanly & Update Tests

1. Keep changes strictly scoped to the user's request; avoid drive-by edits to unrelated pages or files.
2. Avoid duplicating calculation logic — reuse shared helpers (such as `buildCorridorManifest()` and `buildFarmWhatsAppLines()` in `demo.js`, `_parse_problem_from_request()` in `app.py`).
3. If adding an API behavior, validation rule, DOM control ID, or icon name:
   - Add coverage in `farmroutes/tests/test_algorithms.py` and/or `farmroutes/tests/integration_test.py`.
   - Verify every new `data-lucide="..."` icon exists in `farmroutes/static/vendor/lucide.min.js`.

---

## Step 4: Mandatory Verification Gate (Before Replying Done)

Run the full verifier script from the repository root (`marve-s-project/` or `farmroutes/`):

```bash
python .agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py
```

If an edit modified `templates/`, `static/`, `app.py`, or `algorithms/`, ensure **every check passes with zero failures** (`UNIT_TESTS`, `FLASK_SMOKE`, `JS_SYNTAX`, `EMOJI_SCAN`, `LUCIDE_ICONS`, and `LIVE_INTEGRATION` if the Flask server is running on port 5000). Report exact counts and file paths observed cleanly to the user.
