"""Least Cost Method for the transportation problem.

Repeatedly selects the cell with the lowest cost among all active (non-exhausted)
cells, allocating as much as possible. Ties are broken by choosing the cell
whose row or column has the larger remaining supply/demand.
"""

import numpy as np
from .types import TransportationProblem, Solution, Step


def _name(names: list[str] | None, index: int, prefix: str) -> str:
    if names and index < len(names):
        return names[index]
    return f"{prefix} {index + 1}"


def least_cost(problem: TransportationProblem) -> Solution:
    """Solve *problem* using the Least Cost Method.

    The problem **must** be balanced before calling this function.
    """
    m = problem.num_sources
    n = problem.num_destinations
    costs = np.array(problem.costs, dtype=float)
    supply = np.array(problem.supply, dtype=float)
    demand = np.array(problem.demand, dtype=float)
    alloc = np.zeros((m, n), dtype=float)

    active_rows = set(range(m))
    active_cols = set(range(n))

    steps: list[Step] = []
    step_num = 0

    while active_rows and active_cols:
        # Find the cell with the minimum cost among active cells
        best_cost = np.inf
        best_cell = (0, 0)
        best_max_capacity = -1.0

        for i in active_rows:
            for j in active_cols:
                c = costs[i][j]
                capacity = max(supply[i], demand[j])
                if (c < best_cost) or (c == best_cost and capacity > best_max_capacity):
                    best_cost = c
                    best_cell = (i, j)
                    best_max_capacity = capacity

        i, j = best_cell
        qty = min(supply[i], demand[j])
        alloc[i][j] = qty
        supply[i] -= qty
        demand[j] -= qty

        src = _name(problem.farm_names, i, "Source")
        dst = _name(problem.market_names, j, "Dest")

        step_num += 1
        reason = f"Lowest cost cell is ({src}, {dst}) with cost = {best_cost:g}."
        steps.append(Step(
            number=step_num,
            description=(
                f"{reason} Allocate {qty:g} units. "
                f"Remaining supply[{src}] = {supply[i]:g}, "
                f"Remaining demand[{dst}] = {demand[j]:g}."
            ),
            action="allocate",
            row=i,
            col=j,
            allocation=qty,
        ))

        if supply[i] <= 1e-9:
            active_rows.discard(i)
            step_num += 1
            steps.append(Step(
                number=step_num,
                description=f"Row {src} supply exhausted. Cross out row.",
                action="exhaust",
                row=i,
            ))
        if demand[j] <= 1e-9:
            active_cols.discard(j)
            step_num += 1
            steps.append(Step(
                number=step_num,
                description=f"Column {dst} demand satisfied. Cross out column.",
                action="exhaust",
                col=j,
            ))

    total_cost = float(np.sum(alloc * costs))

    step_num += 1
    steps.append(Step(
        number=step_num,
        description=f"Least Cost Method complete. Total cost = {total_cost:g}.",
        action="complete",
    ))

    return Solution(
        allocations=alloc.tolist(),
        total_cost=total_cost,
        steps=steps,
        method="Least Cost",
    )
