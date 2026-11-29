---
name: farmroutes-safe-edit
description: >-
  Master engineering S.O.P. and safe-edit workflow for FarmRoutes. Enforces total context
  engineering, zero-placeholder complete fixes, rural Zimbabwe 2G/WhatsApp resilience,
  UX/accessibility parity, NUST Operations Research rigor, and mandatory test verification
  whenever editing or extending FarmRoutes (`app.py`, `algorithms/`, `data/`, `templates/`,
  `static/`, `tests/`).
---

# FarmRoutes Master Workflow Skill (Safe-Edit S.O.P.)

Maintain and extend FarmRoutes without breaking working solver math, spatial map corridors, `/demo` controls, System Guide flows, printable A4 manifests, or test suites.

**Partner Stance:** Act as a frank, rigorous senior full-stack engineer and academic researcher. Push back directly if a requested change breaks mathematical correctness, rural low-bandwidth usability, accessibility, or existing features. Fix root causes cleanly — never apply superficial patches or partial snippets.

## Reference Guides (Load on Demand)

- **System Architecture & Protected Contracts:** [references/architecture-contracts.md](references/architecture-contracts.md)
- **UX, Rural Zimbabwe & NUST Academic Standards:** [references/ux-and-academic-laws.md](references/ux-and-academic-laws.md)

---

## Phase 0: Total Context Engineering (Mandatory Before Any Edit)

No blind edits. Complete these checks before modifying a single line:

1. **Check Repo State:** Run `git status` and `git log -n 5` (if `.git` is present) so you do not undo recent fixes.
2. **Trace the Full Wire:** Inspect every file connected to the change across all layers (`data/` -> `algorithms/` -> `app.py` JSON -> `templates/` DOM -> `static/js/` listeners -> `static/css/` styles -> `tests/`). Read full functions, never guess IDs, routes, or signatures.
3. **Run Baseline Health Check:**
   ```bash
   python .agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py --quick
   ```
4. **Clarify Ambiguities Early:** If a requirement conflicts with existing solver behavior or another page, stop and confirm intent with the user instead of assuming.

---

## Phase 1: Non-Negotiable Coding Laws

1. **No Guessing or Fabricating:** Confirm exact symbol names, JSON keys, DOM IDs, and test outputs directly in code and command results.
2. **No Placeholders or Lazy Truncation:** Never leave `TODO`, `// rest unchanged`, stubbed handlers, or fake/mock route arrays overriding live `/api/solve-all` responses.
3. **Root-Cause Fixes Only:** Never mask a backend validation or solver bug in frontend UI copy; fix the Python contract cleanly and handle errors gracefully on both ends.
4. **Preserve Scope & Two-Page Separation:**
   - `/` (`farmroutes/templates/index.html`) is the academic paper & showcase page (including `UN SDG 1`, `UN SDG 2`, `UN SDG 9` badges). Leave it untouched unless explicitly asked.
   - `/demo` (`farmroutes/templates/demo.html`) is the interactive Spatial Dispatch Command Center.
5. **Single Source of Truth (`farmroutes/data/`):**
   - Coordinates, distances (`DISTANCE_MATRIX`), and seasonal tariffs (`NORMAL_COSTS`, `RAIN_COSTS`, `FUEL_COSTS`, `SCENARIOS`) live exclusively in `data/bulawayo.py` and `data/presets.py`, injected via `window.FARMROUTES_BOOTSTRAP` and `/api/*`. Never duplicate scenario arrays in JavaScript.
6. **Zero Logic Duplication:** Reuse existing helpers (`_parse_problem_from_request()`, `buildCorridorManifest()`, `buildFarmWhatsAppLines()`, `showToast()`, `showConfirmDialog()`).

---

## Phase 2: Architecture, UX & Academic Constraints

When modifying code, enforce all rules from [references/architecture-contracts.md](references/architecture-contracts.md) and [references/ux-and-academic-laws.md](references/ux-and-academic-laws.md):

- **Math & NUST Precision:** Preserve balanced + auto-Dummy handling (`balance()`), step logging order, SciPy HiGHS LP optimality benchmark, `math.isfinite()` validation (`NaN`/`Inf` rejected cleanly with HTTP `400`), zero-total rejection, and `warnings: list[str]`.
- **Protected IDs & APIs:** Do not break any protected DOM ID or API contract checked by `farmroutes/tests/integration_test.py`.
- **Rural 2G / Low-RAM Resilience:** Keep `/static/` `?v=<mtime>` versioning (`@app.url_defaults`), vendored `static/vendor/lucide.min.js` icons (zero CDN dependencies for core icons, **zero emojis**), `AbortController` timeouts + retry toasts, debounced Leaflet `tileerror` banners, Chart.js offline fallback, `>= 44x44px` tap targets, and concise WhatsApp Level 3 dispatch text.
- **UX, Dialog & Print Parity:** Support Light + `.dark` parity, WCAG AA `4.5:1` contrast, keyboard/focus management on `<dialog>` modals (never stack modals on modals), and isolate printing strictly to `#printable-dispatch-receipt` via `@media print` (close open `<dialog>` Top Layer before `window.print()`, never put `break-inside: avoid` on outer `<section>` tags).

---

## Phase 3: Implementation & Verification Gate

1. **Update Tests Alongside Code:** Any new backend validation, endpoint, DOM ID, or Lucide icon must be added to `farmroutes/tests/test_algorithms.py` and/or `farmroutes/tests/integration_test.py`.
2. **Mandatory Pre-Reply Verification Gate:** After your **final edit**, run:
   ```bash
   python .agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py
   ```
   All stages (`UNIT_TESTS`, `FLASK_SMOKE`, `JS_SYNTAX`, `EMOJI_AUDIT`, `LUCIDE_ICONS`, and `LIVE_INTEGRATION` when localhost:5000 is running) must report `PASS` with zero failures. Only cite file paths, symbols, behaviors, and exact counts actually observed after your final edit.
