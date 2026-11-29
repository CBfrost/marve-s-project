"""Preset transportation problem data from the FarmRoutes project PDF.

Marvellous Chaipa's project draft models a 3x3 Bulawayo produce network:
  3 farm corridors (Umguza, Nyamandlovu, Esigodini) supplying
  3 markets (Renkini, Emganwini, Makokoba).

Three scenarios model real operational conditions and produce distinct optimal routes:
  - normal: Exact PDF Slide 3 baseline ($2,020 optimal vs $2,440 farmer habit baseline)
  - rain:   Flooded NW/northern feeder access shifts optimal routes ($2,570 vs $3,410 dry-habit)
  - fuel:   Diesel price spike shifts corridors AND demonstrates VAM ($3,360) outperforming
            Least Cost ($3,480) and NWC ($3,900)

Source: PROJECT DRAFT_261123_061606.pdf, Slides 2-5
"""

from .bulawayo import DISTANCE_MATRIX, FARMS, MARKETS

# Real Bulawayo farm and market names
FARM_NAMES = ["Umguza District", "Nyamandlovu Area", "Esigodini"]
MARKET_NAMES = ["Renkini Market", "Emganwini Market", "Makokoba Market"]

# Supply and demand are consistent across baseline scenarios (tonnes)
SUPPLY = [120, 100, 180]
DEMAND = [150, 120, 130]

# Verification: Total supply = 120 + 100 + 180 = 400
#               Total demand = 150 + 120 + 130 = 400
#               Balanced: YES


# ---- Scenario: Normal (Dry Season / Exact PDF Benchmark) ----
# Exact costs from PDF Slide 3
NORMAL_COSTS = [
    [4, 8, 8],   # Umguza      -> Renkini, Emganwini, Makokoba
    [6, 6, 6],   # Nyamandlovu -> Renkini, Emganwini, Makokoba
    [5, 7, 5],   # Esigodini   -> Renkini, Emganwini, Makokoba
]

# Unguided habit pattern: fragmented single-market habit & uncoordinated middleman drops
NORMAL_HABIT = [
    [20, 50, 50],   # 120t total
    [60, 40,  0],   # 100t total
    [70, 30, 80],   # 180t total
]  # Cost = $2,440 vs Optimal $2,020 -> $420 saved (17.2% reduction)


# ---- Scenario: Rain Season (Flooded Feeder Roads) ----
# Heavy rains wash out Umguza->Renkini culvert & Makokoba NW gravel link;
# Esigodini->Renkini stays passable on A6 tarmac, Umguza detours cleanly to Makokoba.
RAIN_COSTS = [
    [10,  9,  6],  # Umguza      -> Makokoba cheapest detour
    [ 9,  8, 12],  # Nyamandlovu -> Emganwini western bypass
    [ 5, 11,  8],  # Esigodini   -> Renkini A6 tarmac stays fast
]

# What happens when farmers stick to their dry-season allocation in the rains:
RAIN_HABIT = [
    [120,   0,   0],
    [  0, 100,   0],
    [ 30,  20, 130],
]  # Dry-season habit costs $3,410 during rain vs Rain Optimal $2,570 -> $840 saved (24.6%)


# ---- Scenario: High Fuel Surge ----
# Fuel hike hits long detours hardest. Shows VAM ($3,360) beating Least Cost ($3,480)
# and NWC ($3,900), shifting Nyamandlovu -> Makokoba and Esigodini -> Emganwini.
FUEL_COSTS = [
    [6, 12, 13],  # Umguza      -> Renkini closest hub ($6)
    [7, 10,  9],  # Nyamandlovu -> Fuel penalty on western detour
    [8,  9, 14],  # Esigodini   -> High cost to Makokoba peak congestion
]

FUEL_HABIT = [
    [120,   0,   0],
    [  0, 100,   0],
    [ 30,  20, 130],
]  # Unadjusted routing costs $3,960 under fuel surge vs Fuel Optimal $3,360 -> $600 saved (15.2%)


def _compute_cost(costs: list[list[float]], alloc: list[list[float]]) -> float:
    return float(
        sum(
            costs[i][j] * alloc[i][j]
            for i in range(len(costs))
            for j in range(len(costs[0]))
        )
    )


# ---- Scenario metadata ----
SCENARIOS = {
    "normal": {
        "id": "normal",
        "name": "Normal (Dry Season)",
        "tag": "PDF Benchmark",
        "description": "Baseline transport costs under dry-season road conditions (exact PDF Slide 3 matrix).",
        "costs": NORMAL_COSTS,
        "supply": SUPPLY,
        "demand": DEMAND,
        "farm_names": FARM_NAMES,
        "market_names": MARKET_NAMES,
        "habit_allocations": NORMAL_HABIT,
        "habit_cost": _compute_cost(NORMAL_COSTS, NORMAL_HABIT),
        "habit_label": "Habitual Unguided Routing",
        "baseline_note": "Farmers choose habitual trips without optimization ($2,440 vs $2,020 optimal).",
        "distance_matrix": DISTANCE_MATRIX,
        "farms": FARMS,
        "markets": MARKETS,
    },
    "rain": {
        "id": "rain",
        "name": "Rain Season",
        "tag": "Flood Reroute",
        "description": "Wet-season flooding pushes Umguza-to-Renkini costs up and shifts main tonnage via Esigodini-Renkini and Umguza-Makokoba.",
        "costs": RAIN_COSTS,
        "supply": SUPPLY,
        "demand": DEMAND,
        "farm_names": FARM_NAMES,
        "market_names": MARKET_NAMES,
        "habit_allocations": RAIN_HABIT,
        "habit_cost": _compute_cost(RAIN_COSTS, RAIN_HABIT),
        "habit_label": "Dry-Season Habit in Rain",
        "baseline_note": "Sticking to dry-season routes on flooded roads costs $3,410 vs $2,570 re-optimized.",
        "distance_matrix": DISTANCE_MATRIX,
        "farms": FARMS,
        "markets": MARKETS,
    },
    "fuel": {
        "id": "fuel",
        "name": "High Fuel Prices",
        "tag": "VAM Advantage",
        "description": "Fuel price surge penalizes long cross-city trips and proves Vogel's Method ($3,360) outperforming Least Cost ($3,480) and NWC ($3,900).",
        "costs": FUEL_COSTS,
        "supply": SUPPLY,
        "demand": DEMAND,
        "farm_names": FARM_NAMES,
        "market_names": MARKET_NAMES,
        "habit_allocations": FUEL_HABIT,
        "habit_cost": _compute_cost(FUEL_COSTS, FUEL_HABIT),
        "habit_label": "Unadjusted Fuel Routing",
        "baseline_note": "Failing to re-balance corridors after diesel hikes costs $3,960 vs $3,360 optimal.",
        "distance_matrix": DISTANCE_MATRIX,
        "farms": FARMS,
        "markets": MARKETS,
    },
}

# Default scenario
DEFAULT_SCENARIO = "normal"

# Legacy compatibility: FARMROUTES_EXAMPLE still works for existing unit tests
FARMROUTES_EXAMPLE = SCENARIOS["normal"].copy()
