# FarmRoutes — Agricultural Corridor Optimization System

**Research Author:** Marvellous Chaipa (National University of Science and Technology — NUST, Bulawayo, Zimbabwe)

FarmRoutes applies the classical **Transportation Problem** (`Northwest Corner`, `Least Cost`, `Vogel's Approximation / VAM`, and `SciPy HiGHS LP`) to optimize smallholder produce routing from Bulawayo peri-urban farming corridors (**Umguza District**, **Nyamandlovu Area**, **Esigodini**) to municipal wholesale markets (**Renkini**, **Emganwini**, **Makokoba**).

## Project Structure

- `farmroutes/` — Main Flask application (`app.py`), solver engine (`algorithms/`), scenario & GPS datasets (`data/`), templates (`templates/`), static assets & vendored Lucide icons (`static/`), and tests (`tests/`).
- `/` — Academic overview and mathematical formulation showcase.
- `/demo` — Interactive Spatial Dispatch Command Center featuring:
  - Live Bulawayo OpenStreetMap dispatch corridors with overlay comparisons (`Optimized` vs. `Habit Baseline`)
  - Seasonal scenarios (`Normal Dry Season`, `Rain Season Floods`, `High Fuel Surge`)
  - Interactive What-If Sandbox (editable freight tariffs, capacities, flooded corridor closures, undo & draft recovery)
  - 5-step Interactive System Guide & Custom Scenario Builder (`System Guide`)
  - Step-by-step Transportation Tableau Animator (`Algorithm Tableau Stepper`)
  - Level 3 WhatsApp Farmer Dispatch Alert generator, Excel CSV export, and printable A4 Official Dispatch Receipt

## Easy Double-Click Setup (Windows — No Terminal Required)

Just double-click these two files in the project folder:

1. **`1-Install-Dependencies.bat`** — Installs `flask`, `numpy`, and `scipy`, copies the AI workflow skill globally, and runs a quick health check.
2. **`2-Start-Server.bat`** — Starts the Flask server and opens `http://localhost:5000/demo` automatically in your browser.

### Or 1-Line PowerShell Installer (Optional)

Once hosted on any GitHub repository (`<owner>/<repo>`), anyone on Windows can download/update the project and install everything in one command:

```powershell
irm https://raw.githubusercontent.com/<owner>/<repo>/main/setup.ps1 | iex
```

## Manual Setup & Running

```bash
git clone https://github.com/<owner>/<repo>.git
cd <repo>/farmroutes
pip install -r requirements.txt
python app.py
```

Open `http://localhost:5000` (research showcase) or `http://localhost:5000/demo` (dispatch tool).

## Verification

```bash
cd farmroutes
python -m unittest tests.test_algorithms -v
python tests/integration_test.py
```

## AI Coding Agent Safety Skill

This repository includes a bundled workspace workflow skill ([`.agents/skills/farmroutes-safe-edit/SKILL.md`](.agents/skills/farmroutes-safe-edit/SKILL.md)) and folder pointer ([`farmroutes/AGENTS.md`](farmroutes/AGENTS.md)) so AI coding assistants preserve existing routes, protected DOM IDs, local vendored icons, print sheets, and test coverage before and after edits.

- **Auto-installed on Windows setup:** Double-clicking `1-Install-Dependencies.bat` or running `setup.ps1` copies the skill into `%USERPROFILE%\.agents\skills\farmroutes-safe-edit\`.
- **Or install via Skills CLI:** `npx skills add <owner>/<repo>@farmroutes-safe-edit -g -y`

```bash
python .agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py
```
