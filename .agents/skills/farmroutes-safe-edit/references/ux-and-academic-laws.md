# UX, Rural Zimbabwe & NUST Academic Laws for FarmRoutes

Adopted from mobile-first design standards, rural Zimbabwe agricultural UX constraints, and NUST Operations Research academic rigor.

---

## 1. UX / UI Priority Rules (Checklist Order)

1. **Accessibility (CRITICAL):**
   - Maintain `>= 4.5:1` body text contrast (`>= 3:1` large text) in both light (`#F8FAF9` / `#FFFFFF` / `#0F1715`) and dark (`.dark` `#0a0f14` / `#141c24` / `#F1F5F9`) themes.
   - Preserve visible focus rings, `aria-label` on icon-only buttons (`#open-shortcuts-btn`, step buttons, close buttons), `role="radiogroup"` / `aria-checked`, and sequential headings (`h1` -> `h2` -> `h3`).
   - Native `<dialog>` rules: use `.showModal()`, restore focus on close, close cleanly on `Escape` and backdrop click, and never open a second stacked modal inside another modal (render inline confirmation banners inside the active modal instead, e.g. `#wizard-dirty-guard`).
   - Preserve `@media (prefers-reduced-motion: reduce)` fallbacks.
2. **Touch & Mobile Usability (CRITICAL):**
   - Minimum `44x44px` tap targets (`min-h-[44px]`) with comfortable spacing across buttons, matrix inputs, scenario cards, and modal controls.
   - Mobile inputs `>= 14px–16px` where appropriate; tables scroll inside `overflow-x-auto` containers so the page never overflows horizontally on `360px` screens.
   - Every async solve or action shows loading state (`#solve-btn-spinner`), inline field feedback (`#sandbox-validation-banner`), typed toasts (`#toast-stack`), and destructive confirmation (`#confirm-modal`).
3. **Icons & Visual Style:**
   - **Zero Unicode emojis** anywhere in Python, HTML, JS, CSS, SVG, WhatsApp alerts, or printed receipts.
   - Always use vendored Lucide SVG icons (`farmroutes/static/vendor/lucide.min.js`) or bespoke inline SVG graphics. Verify every new `data-lucide="..."` icon exists in `lucide.min.js`.

---

## 2. Rural Zimbabwe 2G / Low-Bandwidth Resilience

1. **Local First & Offline Tolerance:**
   - Core icons (`static/vendor/lucide.min.js`), Bulawayo geo data (`window.FARMROUTES_BOOTSTRAP`), and client `/api/solve-all` results cache work even if internet drops.
   - Keep external CDN usage (`Leaflet`, `Chart.js`) guarded with fallback UI (`#map-tile-warning` + Retry Tiles; `#chart-fallback-notice`). Never build instant infinite tile-retry loops.
2. **Network Safety & Draft Survival:**
   - API calls use explicit timeout (`AbortController`, `8s`) + single transient retry + visible `#offline-banner` + **"Retry"** toast actions.
   - Unsaved What-If Sandbox changes persist in `localStorage` (`farmroutes_sandbox_draft_v1`) with undo history (`#undo-sandbox-btn`) and discard-draft confirmation.
3. **WhatsApp Level 3 Alert Discipline:**
   - Farm alert outputs (`buildFarmWhatsAppLines()`) stay concise, scannable, monospace/SMS-safe, zero emojis, showing exact origin hub, tonnage -> destination market, tariff `$/t`, distance `km`, and total corridor spend.

---

## 3. NUST Academic & Mathematical Integrity

1. **Exact Operations Research Semantics:**
   - Keep classical Transportation Algorithm fidelity (`Northwest Corner`, `Least Cost`, `Vogel's Approximation / VAM`, and exact `SciPy HiGHS LP` optimum benchmark).
   - Never alter balanced vs. unbalanced Dummy Source/Destination rules silently; log balancing clearly in `steps` and `balance_action`.
2. **Meaningful Economic Interpretation:**
   - Always pair raw totals with farmer/cooperative savings vs. Habit Baseline (preset scenarios) or LP Optimal optimization gap (`selectedCost - optimalCost` in Sandbox + NWC mode — never show misleading `$0` when a cheaper optimal route exists).
   - Express logistics metrics cleanly (`tonnes`, `$/t`, `tonne-km`, `avg km/tonne`) grounded in verified Bulawayo hubs (`Umguza District`, `Nyamandlovu Area`, `Esigodini` -> `Renkini Market`, `Emganwini Market`, `Makokoba Market`).
3. **Honest Reporting & Humanized Copy:**
   - Never fabricate citations, timings, or test pass counts. Re-verify tests after every final edit.
   - Keep UI headings, System Guide steps, and README documentation crisp, direct, and free of inflated AI marketing prose.
