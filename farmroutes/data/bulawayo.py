"""GPS coordinates and corridor metrics for farms and markets in Bulawayo, Zimbabwe.

Used by the interactive FarmRoutes dispatch map and route efficiency metrics.

Sources:
- Renkini: geoview.info (-20.14727, 28.57353)
- Emganwini: mapcarta.com (-20.22044, 28.51211)
- Makokoba/Emkambo: estimated from Bulawayo township maps (-20.1560, 28.5750)
- Farm corridors: regional district center coordinates from OpenStreetMap
"""

import math

# Bulawayo city center (map default center point)
BULAWAYO_CENTER = {
    "lat": -20.1500,
    "lng": 28.5800,
    "zoom": 10,
}

# Markets in the Bulawayo urban area
MARKETS = [
    {
        "id": "renkini",
        "name": "Renkini Market",
        "short_name": "Renkini",
        "lat": -20.14727,
        "lng": 28.57353,
        "description": "Major multimodal transport terminal and produce market. "
                       "Handles wholesale grains, fresh produce, and regional transit.",
        "type": "market",
    },
    {
        "id": "emganwini",
        "name": "Emganwini Market",
        "short_name": "Emganwini",
        "lat": -20.22044,
        "lng": 28.51211,
        "description": "Suburban food market hub serving western and southern townships. "
                       "Part of Bulawayo City Council's market decentralization.",
        "type": "market",
    },
    {
        "id": "makokoba",
        "name": "Makokoba Market (Emkambo)",
        "short_name": "Makokoba",
        "lat": -20.1560,
        "lng": 28.5750,
        "description": "One of the oldest traditional markets for fresh greens, herbs, "
                       "and indigenous produce in the inner city.",
        "type": "market",
    },
]

# Farm corridors (district centers in the surrounding rural areas)
FARMS = [
    {
        "id": "umguza",
        "name": "Umguza District",
        "short_name": "Umguza",
        "color": "#1B5E3B",
        "lat": -20.0300,
        "lng": 28.4600,
        "corridor": "A8 North Corridor",
        "description": "Matabeleland North farming corridor. Major source of maize, "
                       "vegetables, and groundnuts for Bulawayo markets.",
        "type": "farm",
    },
    {
        "id": "nyamandlovu",
        "name": "Nyamandlovu Area",
        "short_name": "Nyamandlovu",
        "color": "#0284C7",
        "lat": -19.9800,
        "lng": 28.1500,
        "corridor": "NW Feeder Corridor",
        "description": "Commercial and smallholder farming area northwest of Bulawayo. "
                       "Known for cattle ranching and crop farming.",
        "type": "farm",
    },
    {
        "id": "esigodini",
        "name": "Esigodini (Essexvale)",
        "short_name": "Esigodini",
        "color": "#D97706",
        "lat": -20.3000,
        "lng": 29.0000,
        "corridor": "A6 SE Corridor",
        "description": "Matabeleland South agricultural hub. Source of grain, "
                       "fresh produce, and livestock for Bulawayo.",
        "type": "farm",
    },
]

# Combined list for easy iteration in Jinja2 templates
ALL_LOCATIONS = MARKETS + FARMS


def _haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Calculate direct great-circle distance in kilometers between two GPS points."""
    earth_radius_km = 6371.0
    p1 = math.radians(lat1)
    p2 = math.radians(lat2)
    dp = math.radians(lat2 - lat1)
    dl = math.radians(lng2 - lng1)
    a = math.sin(dp / 2.0) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2.0) ** 2
    return round(2.0 * earth_radius_km * math.asin(math.sqrt(a)), 1)


# Direct km matrix (3 farms x 3 markets) derived strictly from GPS coordinates above
DISTANCE_MATRIX = [
    [_haversine_km(farm["lat"], farm["lng"], market["lat"], market["lng"]) for market in MARKETS]
    for farm in FARMS
]

# Single-source geographical payload shared with frontend map & metrics
BULAWAYO_GEO = {
    "center": BULAWAYO_CENTER,
    "farms": FARMS,
    "markets": MARKETS,
    "distance_matrix": DISTANCE_MATRIX,
}
