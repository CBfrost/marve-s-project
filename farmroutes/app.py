"""FarmRoutes — Flask Application Entry Point.

Serves the FarmRoutes Transportation Algorithm showcase website.
Provides the main page route and the JSON API for the interactive algorithm demo.

Usage:
    python app.py

Then open http://localhost:5000 in your browser.
"""

import json
import os
import traceback
from flask import Flask, render_template, request, jsonify

from algorithms import solve, TransportationProblem
from data.presets import FARMROUTES_EXAMPLE, SCENARIOS, DEFAULT_SCENARIO
from data.bulawayo import BULAWAYO_CENTER, MARKETS, FARMS, ALL_LOCATIONS, BULAWAYO_GEO

# ---------------------------------------------------------------------------
# App Initialization
# ---------------------------------------------------------------------------

app = Flask(__name__)
app.config["JSON_SORT_KEYS"] = False


@app.url_defaults
def add_static_mtime_version(endpoint, values):
    """Append file modification timestamp (?v=...) to /static/ URLs.

    Allows long-lived immutable browser caching without stale JS/CSS after edits.
    """
    if endpoint == "static" and "filename" in values and "v" not in values:
        fpath = os.path.join(app.static_folder, values["filename"])
        if os.path.isfile(fpath):
            values["v"] = int(os.stat(fpath).st_mtime)


@app.after_request
def add_cache_headers(response):
    """Set cache headers for static assets vs. dynamic HTML templates."""
    if request.path.startswith("/static/"):
        # Immutable caching is safe because every URL carries its mtime version ?v=...
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
    elif response.mimetype == "text/html":
        response.headers["Cache-Control"] = "no-cache, must-revalidate"
    return response


# ---------------------------------------------------------------------------
# Page Routes
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    """Serve the research page.

    Contains: Hero, Problem, Mathematics, Solution, Results, Roadmap,
    Impact, Data Collection, Downloads.
    """
    return render_template("index.html")


@app.route("/demo")
def demo():
    """Serve the FarmRoutes Tool page.

    Passes Bulawayo coordinates, corridor distances, and scenario metadata
    so the split-pane dispatch command center renders immediately on first load.
    """
    return render_template(
        "demo.html",
        bulawayo_geo=BULAWAYO_GEO,
        scenarios=SCENARIOS,
        default_scenario=DEFAULT_SCENARIO,
    )


# ---------------------------------------------------------------------------
# API Routes — Algorithm Demo
# ---------------------------------------------------------------------------

@app.route("/api/locations", methods=["GET"])
def get_locations():
    """Return single-source Bulawayo GPS coordinates and distance matrix."""
    return jsonify(BULAWAYO_GEO)

@app.route("/api/preset", methods=["GET"])
def get_preset():
    """Return a scenario preset for the Bulawayo transportation problem.

    Called by demo.js when the user loads a scenario.

    Query params:
        scenario (str): 'normal' (default), 'rain', or 'fuel'

    Response 200:
        {
            "name": "Normal (Dry Season)",
            "description": "Baseline transport costs...",
            "costs": [[4, 8, 8], [6, 6, 6], [5, 7, 5]],
            "supply": [120, 100, 180],
            "demand": [150, 120, 130],
            "farm_names": ["Umguza District", "Nyamandlovu Area", "Esigodini"],
            "market_names": ["Renkini Market", "Emganwini Market", "Makokoba Market"]
        }
    """
    scenario_key = request.args.get("scenario", DEFAULT_SCENARIO).strip().lower()
    if scenario_key not in SCENARIOS:
        return jsonify({
            "error": f"Unknown scenario '{scenario_key}'. "
                     f"Must be one of: {', '.join(SCENARIOS.keys())}.",
        }), 400
    return jsonify(SCENARIOS[scenario_key])


@app.route("/api/scenarios", methods=["GET"])
def list_scenarios():
    """Return metadata for all available scenarios.

    Response 200:
        {
            "scenarios": {
                "normal": {"name": "...", "description": "..."},
                "rain":   {"name": "...", "description": "..."},
                "fuel":   {"name": "...", "description": "..."}
            },
            "default": "normal"
        }
    """
    meta = {}
    for key, data in SCENARIOS.items():
        meta[key] = {
            "name": data["name"],
            "tag": data.get("tag", ""),
            "description": data["description"],
            "habit_cost": data.get("habit_cost"),
        }
    return jsonify({"scenarios": meta, "default": DEFAULT_SCENARIO})


def _to_number(value, label: str) -> float:
    """Convert a JSON scalar to a finite float, rejecting booleans/nulls/NaN/Inf."""
    if isinstance(value, bool) or value is None:
        raise ValueError(f"{label} must be a numeric value.")
    num = float(value)
    return num


def _parse_problem_from_request(data: dict, require_method: bool = False):
    """Parse and validate a transportation problem payload from request JSON."""
    if not isinstance(data, dict):
        return None, None, (jsonify({"error": "Request body must be a valid JSON object."}), 400)

    costs = data.get("costs")
    supply = data.get("supply")
    demand = data.get("demand")
    method = str(data.get("method", "")).strip().lower()
    farm_names = data.get("farm_names")
    market_names = data.get("market_names")

    missing = []
    if costs is None:
        missing.append("costs")
    if supply is None:
        missing.append("supply")
    if demand is None:
        missing.append("demand")
    if require_method and not method:
        missing.append("method")

    if missing:
        return None, None, (jsonify({
            "error": f"Missing required fields: {', '.join(missing)}.",
            "details": [f"Field '{f}' is required." for f in missing],
        }), 400)

    if not isinstance(costs, list) or not isinstance(supply, list) or not isinstance(demand, list):
        return None, None, (jsonify({
            "error": "Fields 'costs', 'supply', and 'demand' must be JSON arrays.",
        }), 400)

    if any(not isinstance(row, list) for row in costs):
        return None, None, (jsonify({
            "error": "Each row in 'costs' must be a JSON array.",
        }), 400)

    if require_method:
        valid_methods = ["nwc", "least_cost", "vam"]
        if method not in valid_methods:
            return None, None, (jsonify({
                "error": f"Invalid method '{method}'. Must be one of: {', '.join(valid_methods)}.",
            }), 400)

    try:
        costs = [
            [_to_number(c, f"cost[{i + 1}][{j + 1}]") for j, c in enumerate(row)]
            for i, row in enumerate(costs)
        ]
        supply = [_to_number(s, f"supply[{i + 1}]") for i, s in enumerate(supply)]
        demand = [_to_number(d, f"demand[{j + 1}]") for j, d in enumerate(demand)]
    except (TypeError, ValueError, OverflowError) as e:
        return None, None, (jsonify({
            "error": "All cost, supply, and demand values must be finite numbers.",
            "details": [str(e)],
        }), 400)

    problem = TransportationProblem(
        costs=costs,
        supply=supply,
        demand=demand,
        farm_names=farm_names,
        market_names=market_names,
    )

    validation_errors = problem.validate()
    if validation_errors:
        return None, None, (jsonify({
            "error": "Invalid transportation problem.",
            "details": validation_errors,
        }), 400)

    return problem, method, None


@app.route("/api/solve", methods=["POST"])
def solve_problem():
    """Run a transportation algorithm on the provided data."""
    data = request.get_json(silent=True)
    problem, method, error_response = _parse_problem_from_request(data, require_method=True)
    if error_response is not None:
        return error_response

    try:
        solution = solve(problem, method)
        return jsonify(solution.to_dict())
    except Exception as e:
        traceback.print_exc()
        return jsonify({
            "error": f"Algorithm execution failed: {str(e)}",
        }), 500


@app.route("/api/solve-all", methods=["POST"])
def solve_all_methods():
    """Run ALL three methods on the same problem for comparison."""
    data = request.get_json(silent=True)
    problem, _, error_response = _parse_problem_from_request(data, require_method=False)
    if error_response is not None:
        return error_response

    try:
        results = {}
        optimal_cost = None
        optimal_allocations = None
        warnings: list[str] = []

        for method_name in ["nwc", "least_cost", "vam"]:
            solution = solve(problem, method_name)
            results[method_name] = solution.to_dict()
            if solution.optimal_cost is not None:
                optimal_cost = solution.optimal_cost
                optimal_allocations = solution.optimal_allocations
            for w in solution.warnings:
                if w not in warnings:
                    warnings.append(w)

        return jsonify({
            "results": results,
            "optimal_cost": optimal_cost,
            "optimal_allocations": optimal_allocations,
            "warnings": warnings,
        })
    except Exception as e:
        traceback.print_exc()
        return jsonify({
            "error": f"Algorithm execution failed: {str(e)}",
        }), 500


# ---------------------------------------------------------------------------
# Error Handlers
# ---------------------------------------------------------------------------

@app.errorhandler(404)
def not_found(e):
    """Return JSON error for API 404s, redirect to home for page 404s."""
    if request.path.startswith("/api/"):
        return jsonify({"error": "Endpoint not found."}), 404
    return render_template("index.html"), 404


@app.errorhandler(405)
def method_not_allowed(e):
    """Return JSON error for wrong HTTP method."""
    return jsonify({
        "error": f"Method {request.method} not allowed on {request.path}.",
    }), 405


@app.errorhandler(500)
def internal_error(e):
    """Return JSON error for unexpected server errors."""
    if request.path.startswith("/api/"):
        return jsonify({"error": "Internal server error."}), 500
    return "Internal server error", 500


# ---------------------------------------------------------------------------
# Entry Point
# ---------------------------------------------------------------------------

if __name__ == "__main__":
    print("\n" + "=" * 60)
    print("  FarmRoutes — Transportation Algorithm Showcase")
    print("  Marvellous Chaipa | NUST, Bulawayo, Zimbabwe")
    print("=" * 60)
    print(f"\n  Open in your browser: http://localhost:5000\n")
    app.run(debug=True, host="0.0.0.0", port=5000)
