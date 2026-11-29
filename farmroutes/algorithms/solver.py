"""Unified solver entry-point for the FarmRoutes algorithm engine.

Usage::

    from algorithms import solve, TransportationProblem

    problem = TransportationProblem(costs=..., supply=..., demand=...)
    solution = solve(problem, method="vam")
"""

from __future__ import annotations

from .types import TransportationProblem, Solution
from .balance import balance
from .northwest import northwest_corner
from .least_cost import least_cost
from .vogel import vogel
from .optimal import optimal_solve


_METHODS = {
    "nwc": ("Northwest Corner", northwest_corner),
    "least_cost": ("Least Cost", least_cost),
    "vam": ("Vogel's Approximation", vogel),
}


def solve(problem: TransportationProblem, method: str) -> Solution:
    """Solve a transportation problem.

    Args:
        problem: The transportation problem to solve.
        method: One of ``"nwc"``, ``"least_cost"``, ``"vam"``.

    Returns:
        A :class:`Solution` that also carries the optimal cost/allocations
        for comparison.

    Raises:
        ValueError: If the problem fails validation or *method* is unknown.
    """
    # --- Validate --------------------------------------------------------
    errors = problem.validate()
    if errors:
        raise ValueError("Invalid problem: " + "; ".join(errors))

    if method not in _METHODS:
        raise ValueError(
            f"Unknown method '{method}'. Choose from: {', '.join(_METHODS)}"
        )

    # --- Balance ---------------------------------------------------------
    balanced, balance_step = balance(problem)
    was_balanced = problem.is_balanced

    # --- Solve with the chosen heuristic ---------------------------------
    _, solver_fn = _METHODS[method]
    solution = solver_fn(balanced)

    # Prepend the balance step if something was done
    if balance_step is not None:
        # Re-number the solver steps
        for s in solution.steps:
            s.number += 1
        solution.steps.insert(0, balance_step)

    solution.was_balanced = was_balanced
    if not was_balanced and balance_step:
        solution.balance_action = balance_step.description

    solution.costs_used = balanced.costs
    solution.supply_used = balanced.supply
    solution.demand_used = balanced.demand

    # --- Always compute the optimal for comparison -----------------------
    warnings: list[str] = []
    opt = optimal_solve(balanced)
    if opt is not None:
        solution.optimal_cost = opt.total_cost
        solution.optimal_allocations = opt.allocations
    else:
        warnings.append(
            "LP optimal reference solver could not find a solution; showing heuristic output only."
        )

    # Operational warnings for extreme penalty / zero-side scenarios
    farm_labels = problem.farm_names or [f"Farm {i + 1}" for i in range(problem.num_sources)]
    for i, row in enumerate(problem.costs):
        if problem.supply[i] > 0 and row and all(c >= 999 for c in row):
            label = farm_labels[i] if i < len(farm_labels) else f"Farm {i + 1}"
            warnings.append(
                f"All market routes out of {label} carry emergency closure penalties (>= $999/t); dispatch costs reflect forced emergency routing."
            )

    if problem.total_supply == 0 and problem.total_demand > 0:
        warnings.append(
            "All farm supplies are zero; market demand is covered solely by the zero-cost Dummy Source."
        )
    elif problem.total_demand == 0 and problem.total_supply > 0:
        warnings.append(
            "All market demands are zero; farm harvest is absorbed solely by the zero-cost Dummy Destination."
        )

    solution.warnings = warnings
    return solution
