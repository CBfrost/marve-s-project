"""Shared data structures for the FarmRoutes algorithm engine.

These types define the contract between the Flask API, the algorithm
implementations, and the frontend JavaScript. Any change here must be
reflected in demo.js (request/response parsing) and app.py (serialization).
"""

import math
from dataclasses import dataclass, field
from typing import Optional

MAX_MATRIX_DIM = 12
MAX_NUMERIC_VALUE = 1_000_000.0


@dataclass
class Step:
    """A single step in the algorithm's execution log.

    Attributes:
        number: Step index (1-based).
        description: Human-readable explanation of what happened.
        action: Short machine-readable action type for frontend styling.
            One of: "penalty", "select", "allocate", "exhaust", "balance", "complete".
        row: Row index involved (0-based), or None.
        col: Column index involved (0-based), or None.
        allocation: Amount allocated in this step, or None.
    """
    number: int
    description: str
    action: str
    row: Optional[int] = None
    col: Optional[int] = None
    allocation: Optional[float] = None

    def to_dict(self) -> dict:
        return {
            "number": self.number,
            "description": self.description,
            "action": self.action,
            "row": self.row,
            "col": self.col,
            "allocation": self.allocation,
        }


@dataclass
class TransportationProblem:
    """Input data for a transportation problem.

    Attributes:
        costs: m x n cost matrix. costs[i][j] = cost to ship one unit
               from source i to destination j.
        supply: Length-m list of supply capacities per source.
        demand: Length-n list of demand requirements per destination.
        farm_names: Optional display names for sources (rows).
        market_names: Optional display names for destinations (columns).
    """
    costs: list[list[float]]
    supply: list[float]
    demand: list[float]
    farm_names: Optional[list[str]] = None
    market_names: Optional[list[str]] = None

    @property
    def num_sources(self) -> int:
        return len(self.supply)

    @property
    def num_destinations(self) -> int:
        return len(self.demand)

    @property
    def total_supply(self) -> float:
        return sum(self.supply)

    @property
    def total_demand(self) -> float:
        return sum(self.demand)

    @property
    def is_balanced(self) -> bool:
        return abs(self.total_supply - self.total_demand) < 1e-9

    def validate(self) -> list[str]:
        """Return a list of validation errors (empty if valid)."""
        errors = []
        m = len(self.costs)
        if m == 0:
            errors.append("Cost matrix cannot be empty.")
            return errors

        n = len(self.costs[0])
        if n == 0:
            errors.append("Cost matrix must have at least one column.")
            return errors

        for i, row in enumerate(self.costs):
            if len(row) != n:
                errors.append(
                    f"Cost matrix row {i + 1} has {len(row)} columns, expected {n}."
                )

        if len(self.supply) != m:
            errors.append(
                f"Supply has {len(self.supply)} entries, expected {m} (one per row)."
            )

        if len(self.demand) != n:
            errors.append(
                f"Demand has {len(self.demand)} entries, expected {n} (one per column)."
            )

        for i, s in enumerate(self.supply):
            if not math.isfinite(s):
                errors.append(
                    f"Supply for source {i + 1} must be a finite number (NaN and Infinity are not allowed)."
                )
            elif s < 0:
                errors.append(f"Supply for source {i + 1} cannot be negative.")
            elif s > MAX_NUMERIC_VALUE:
                errors.append(
                    f"Supply for source {i + 1} exceeds maximum limit ({int(MAX_NUMERIC_VALUE):,})."
                )

        for j, d in enumerate(self.demand):
            if not math.isfinite(d):
                errors.append(
                    f"Demand for destination {j + 1} must be a finite number (NaN and Infinity are not allowed)."
                )
            elif d < 0:
                errors.append(f"Demand for destination {j + 1} cannot be negative.")
            elif d > MAX_NUMERIC_VALUE:
                errors.append(
                    f"Demand for destination {j + 1} exceeds maximum limit ({int(MAX_NUMERIC_VALUE):,})."
                )

        if m > MAX_MATRIX_DIM or n > MAX_MATRIX_DIM:
            errors.append(
                f"Problem dimensions ({m}x{n}) exceed maximum supported size ({MAX_MATRIX_DIM}x{MAX_MATRIX_DIM})."
            )

        for i, row in enumerate(self.costs):
            for j, c in enumerate(row):
                if not math.isfinite(c):
                    errors.append(
                        f"Cost at ({i + 1}, {j + 1}) must be a finite number (NaN and Infinity are not allowed)."
                    )
                elif c < 0:
                    errors.append(
                        f"Cost at ({i + 1}, {j + 1}) cannot be negative."
                    )
                elif c > MAX_NUMERIC_VALUE:
                    errors.append(
                        f"Cost at ({i + 1}, {j + 1}) exceeds maximum limit ({int(MAX_NUMERIC_VALUE):,})."
                    )

        if not errors and self.total_supply <= 0 and self.total_demand <= 0:
            errors.append(
                "Total supply and total demand cannot both be zero; enter at least one positive tonnage."
            )

        return errors


@dataclass
class Solution:
    """Result of solving a transportation problem.

    Attributes:
        allocations: m x n allocation matrix. allocations[i][j] = units shipped
                     from source i to destination j.
        total_cost: Total transportation cost of this solution.
        steps: Ordered list of Step objects describing the solving process.
        method: Name of the method used ("Northwest Corner", "Least Cost", "Vogel's Approximation").
        was_balanced: Whether the original problem was balanced.
        balance_action: Description of the balancing action taken, or None.
        optimal_cost: The true mathematical optimum (from SciPy), for comparison.
        optimal_allocations: The optimal allocation matrix (from SciPy).
        costs_used: The cost matrix that was actually used (after balancing).
        supply_used: The supply vector that was actually used (after balancing).
        demand_used: The demand vector that was actually used (after balancing).
        warnings: Non-fatal engineering or operational warnings for UI display.
    """
    allocations: list[list[float]]
    total_cost: float
    steps: list[Step] = field(default_factory=list)
    method: str = ""
    was_balanced: bool = True
    balance_action: Optional[str] = None
    optimal_cost: Optional[float] = None
    optimal_allocations: Optional[list[list[float]]] = None
    costs_used: Optional[list[list[float]]] = None
    supply_used: Optional[list[float]] = None
    demand_used: Optional[list[float]] = None
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return {
            "allocations": self.allocations,
            "total_cost": self.total_cost,
            "steps": [s.to_dict() for s in self.steps],
            "method": self.method,
            "was_balanced": self.was_balanced,
            "balance_action": self.balance_action,
            "optimal_cost": self.optimal_cost,
            "optimal_allocations": self.optimal_allocations,
            "costs_used": self.costs_used,
            "supply_used": self.supply_used,
            "demand_used": self.demand_used,
            "warnings": self.warnings,
        }
