"""Northwest Corner Method for the transportation problem.

Starts at cell (0, 0) and allocates as much as possible, moving right when
demand is satisfied and down when supply is exhausted.
"""

import numpy as np
from .types import TransportationProblem, Solution, Step


def _name(names: list[str] | None, index: int, prefix: str) -> str:
    """Human-readable 1-based name for a source or destination."""
    if names and index < len(names):
        return names[index]
    return f"{prefix} {index + 1}"


def northwest_corner(problem: TransportationProblem) -> Solution:
    """Solve *problem* using the Northwest Corner Method.

    The problem **must** be balanced before calling this function.
    """
    m = problem.num_sources
    n = problem.num_destinations
    costs = np.array(problem.costs, dtype=float)
    supply = np.array(problem.supply, dtype=float)
    demand = np.array(problem.demand, dtype=float)
    alloc = np.zeros((m, n), dtype=float)

    steps: list[Step] = []
    step_num = 0

    i, j = 0, 0
    while i < m and j < n:
        qty = min(supply[i], demand[j])
        alloc[i][j] = qty
        supply[i] -= qty
        demand[j] -= qty

        src = _name(problem.farm_names, i, "Source")
        dst = _name(problem.market_names, j, "Dest")

        step_num += 1
        desc = (
            f"Allocate {qty:g} units to cell ({src}, {dst}). "
            f"Remaining supply[{src}] = {supply[i]:g}, "
            f"Remaining demand[{dst}] = {demand[j]:g}."
        )
        steps.append(Step(
            number=step_num,
            description=desc,
            action="allocate",
            row=i,
            col=j,
            allocation=qty,
        ))

        if supply[i] <= 1e-9 and demand[j] <= 1e-9:
            # Both exhausted — move diagonally (but log exhaustion)
            step_num += 1
            steps.append(Step(
                number=step_num,
                description=f"Row {src} supply exhausted and column {dst} demand satisfied.",
                action="exhaust",
                row=i,
                col=j,
            ))
            i += 1
            j += 1
        elif supply[i] <= 1e-9:
            step_num += 1
            steps.append(Step(
                number=step_num,
                description=f"Row {src} supply exhausted. Move to next row.",
                action="exhaust",
                row=i,
                col=j,
            ))
            i += 1
        else:
            step_num += 1
            steps.append(Step(
                number=step_num,
                description=f"Column {dst} demand satisfied. Move to next column.",
                action="exhaust",
                row=i,
                col=j,
            ))
            j += 1

    total_cost = float(np.sum(alloc * costs))

    step_num += 1
    steps.append(Step(
        number=step_num,
        description=f"Northwest Corner Method complete. Total cost = {total_cost:g}.",
        action="complete",
    ))

    return Solution(
        allocations=alloc.tolist(),
        total_cost=total_cost,
        steps=steps,
        method="Northwest Corner",
    )
