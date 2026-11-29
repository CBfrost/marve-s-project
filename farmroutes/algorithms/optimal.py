"""True optimal solver for the transportation problem via SciPy LP.

Formulates the problem as a standard linear programme and uses the HiGHS
solver shipped with ``scipy.optimize.linprog``.
"""

from __future__ import annotations

import numpy as np
from scipy.optimize import linprog

from .types import TransportationProblem, Solution, Step


def optimal_solve(problem: TransportationProblem) -> Solution | None:
    """Find the minimum-cost solution using linear programming.

    Returns ``None`` when the solver fails (infeasible / unbounded).
    """
    m = problem.num_sources
    n = problem.num_destinations
    costs = np.array(problem.costs, dtype=float)

    # Decision variables: x_{ij} for i in 0..m-1, j in 0..n-1 (row-major)
    num_vars = m * n
    c = costs.flatten()  # objective coefficients

    # Equality constraints:
    #   For each source i: sum_j x_{ij} = supply[i]
    #   For each dest j:   sum_i x_{ij} = demand[j]
    A_eq = np.zeros((m + n, num_vars), dtype=float)
    b_eq = np.zeros(m + n, dtype=float)

    # Supply constraints
    for i in range(m):
        for j in range(n):
            A_eq[i, i * n + j] = 1.0
        b_eq[i] = problem.supply[i]

    # Demand constraints
    for j in range(n):
        for i in range(m):
            A_eq[m + j, i * n + j] = 1.0
        b_eq[m + j] = problem.demand[j]

    bounds = [(0, None)] * num_vars

    try:
        result = linprog(c, A_eq=A_eq, b_eq=b_eq, bounds=bounds, method="highs")
    except Exception:
        return None

    if not result.success:
        return None

    alloc = result.x.reshape((m, n))
    # Clean tiny negatives from floating-point noise
    alloc = np.maximum(alloc, 0.0)
    total_cost = float(np.sum(alloc * costs))

    step = Step(
        number=1,
        description=(
            f"Optimal solution found via HiGHS LP solver. "
            f"Minimum cost = {total_cost:g}."
        ),
        action="complete",
    )

    return Solution(
        allocations=alloc.tolist(),
        total_cost=total_cost,
        steps=[step],
        method="Optimal (LP)",
    )
