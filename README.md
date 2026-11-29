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

1. **`1-Install-Dependencies.bat`** — Installs required Python packages (`flask`, `numpy`, and `scipy`) and runs a quick system check.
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
