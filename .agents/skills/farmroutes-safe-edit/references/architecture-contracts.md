# FarmRoutes Architecture & Safety Contracts

## 1. Layer Map & Ownership

- `farmroutes/algorithms/`
  - `types.py`: `Step`, `TransportationProblem` (enforces `math.isfinite`, `MAX_MATRIX_DIM=12`, `MAX_NUMERIC_VALUE=1_000_000.0`, non-negative, non-zero-total), `Solution` (`warnings: list[str]`, `.to_dict()`).
  - `balance.py`, `northwest.py`, `least_cost.py`, `vogel.py`, `optimal.py`, `solver.py`: Solver engine entry point `solve(problem, method)` (`"nwc"`, `"least_cost"`, `"vam"`).
- `farmroutes/data/`
  - `bulawayo.py`: Canonical GPS coordinates & Haversine distance matrix (`Umguza District`, `Nyamandlovu Area`, `Esigodini` -> `Renkini Market`, `Emganwini Market`, `Makokoba Market`).
  - `presets.py`: `NORMAL_COSTS`, `RAIN_COSTS`, `FUEL_COSTS`, `SCENARIOS`, `DEFAULT_SCENARIO`.
- `farmroutes/app.py`
  - Pages: `GET /` (`index.html`), `GET /demo` (`demo.html`).
  - APIs: `GET /api/locations`, `GET /api/scenarios`, `GET /api/preset?scenario=...`, `POST /api/solve`, `POST /api/solve-all`.
  - Caching: `@app.url_defaults` (`add_static_mtime_version` appends `?v=<mtime>`), `@app.after_request` (`immutable` on `/static/`, `no-cache, must-revalidate` on HTML).
- `farmroutes/templates/` & `farmroutes/static/`
  - `base.html`: Shared layout, Tailwind Play CDN config, KaTeX, AOS, vendored `static/vendor/lucide.min.js`.
  - `index.html`: Academic paper & showcase page (SDG pills `UN SDG 1`, `UN SDG 2`, `UN SDG 9`).
  - `demo.html` + `js/demo.js` + `js/map.js` + `js/charts.js` + `css/main.css`: Spatial Command Center.

## 2. Protected DOM IDs in `demo.html`

Keep these IDs intact (relied on by `demo.js`, `map.js`, `charts.js`, and `tests/integration_test.py`):

- **KPIs & Header Actions:** `kpi-optimal-cost`, `kpi-savings`, `kpi-tonnes`, `kpi-efficiency`, `open-wizard-btn`, `toggle-sandbox-btn`, `print-dispatch-btn`, `open-shortcuts-btn`, `active-scenario-badge`
- **Controls & Matrix:** `reset-scenario-btn`, `cost-matrix-container`, `balance-status-pill`, `undo-sandbox-btn`, `solve-custom-btn`, `sandbox-validation-banner`
- **Map & Charts:** `demo-map`, `map-focus-bar`, `map-tile-warning`, `comparison-panel`, `cost-chart`, `chart-fallback-notice`
- **Tabs & Dispatch Panels:** `tab-btn-dispatch`, `tab-btn-stepper`, `tab-btn-benchmark`, `farmer-advice`, `savings-comparison`, `result-allocation-table`, `wa-preview-box`, `wa-copy-btn`, `wa-print-btn`, `solver-warnings-banner`
- **Stepper:** `step-reset-btn`, `step-prev-btn`, `step-play-btn`, `step-next-btn`, `step-end-btn`, `stepper-tableau`, `result-step-log`
- **Resilience, Modals & Print:** `offline-banner`, `toast-stack`, `confirm-modal`, `dispatch-wizard-modal`, `wizard-mode-tour-btn`, `wizard-mode-setup-btn`, `wizard-tour-stepper`, `wizard-tour-wrapper`, `wizard-setup-wrapper`, `dispatch-receipt-modal`, `shortcuts-modal`, `printable-dispatch-receipt`, `FARMROUTES_BOOTSTRAP`

## 3. Print Sheet Rules (`@media print` in `main.css`)

- On screen: `#printable-dispatch-receipt` (`display: none`).
- In print: `#demo-screen-shell`, `<nav>`, `<footer>`, `dialog`, `#toast-stack`, `#offline-banner`, `#map-tile-warning` are hidden (`display: none !important`). `#printable-dispatch-receipt` switches to `display: block !important; visibility: visible !important;` on white paper margins (`@page { size: A4 portrait; margin: 12mm; }`).
- Print table rows inside `.receipt-table` keep `thead { display: table-header-group; }`; use `.receipt-keep-together` only on compact sign-off/verification grids.
