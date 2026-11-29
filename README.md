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

## Easy 1-Command Install (Windows — No Git Required)

Share this single PowerShell line with anyone on Windows (with Python 3 installed) to download/update the project, install Python packages, and install the AI safe-edit skill automatically:

```powershell
irm https://raw.githubusercontent.com/CBfrost/marve-s-project/main/setup.ps1 | iex
```

After setup finishes, they can open FarmRoutes anytime simply by **double-clicking `Start FarmRoutes.bat`** in `Desktop\FarmRoutes` (or running `python app.py` inside `farmroutes/`).

## Manual Setup & Running

```bash
git clone https://github.com/CBfrost/marve-s-project.git
cd marve-s-project/farmroutes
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

- **Auto-installed on Windows setup:** Running `setup.ps1` or double-clicking `Start FarmRoutes.bat` copies the skill into `%USERPROFILE%\.agents\skills\farmroutes-safe-edit\`.
- **Or install via Skills CLI:** `npx skills add CBfrost/marve-s-project@farmroutes-safe-edit -g -y`

```bash
python .agents/skills/farmroutes-safe-edit/scripts/verify_farmroutes.py
```
