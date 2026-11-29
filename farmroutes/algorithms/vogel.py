"""Vogel's Approximation Method (VAM) for the transportation problem.

For each active row/column computes a *penalty* (the difference between the
two lowest costs in that line). The line with the highest penalty is selected
and its minimum-cost cell receives an allocation of min(supply, demand).
"""

import numpy as np
from .types import TransportationProblem, Solution, Step


def _name(names: list[str] | None, index: int, prefix: str) -> str:
    if names and index < len(names):
        return names[index]
    return f"{prefix} {index + 1}"


def _compute_penalty(costs_row: np.ndarray, active_indices: list[int]) -> float:
    """Penalty = difference between the two smallest costs in a line.

    If only one active index remains, the penalty equals that cell's cost.
    """
    vals = sorted(costs_row[active_indices])
    if len(vals) == 1:
        return float(vals[0])
    return float(vals[1] - vals[0])


def vogel(problem: TransportationProblem) -> Solution:
    """Solve *problem* using Vogel's Approximation Method.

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
        # --- Compute penalties ---
        row_penalties: dict[int, float] = {}
        for i in active_rows:
            ac = sorted(active_cols)
            row_penalties[i] = _compute_penalty(costs[i], ac)

        col_penalties: dict[int, float] = {}
        for j in active_cols:
            ar = sorted(active_rows)
            col_vals = costs[ar, j]
            col_penalties[j] = _compute_penalty(col_vals, list(range(len(ar))))

        step_num += 1
        rp_str = ", ".join(
            f"{_name(problem.farm_names, i, 'Source')}={row_penalties[i]:g}"
            for i in sorted(row_penalties)
        )
        cp_str = ", ".join(
            f"{_name(problem.market_names, j, 'Dest')}={col_penalties[j]:g}"
            for j in sorted(col_penalties)
        )
        steps.append(Step(
            number=step_num,
            description=f"Row penalties: [{rp_str}]. Column penalties: [{cp_str}].",
            action="penalty",
        ))

        # --- Select line with highest penalty ---
        max_row_pen = max(row_penalties.values()) if row_penalties else -1
        max_col_pen = max(col_penalties.values()) if col_penalties else -1

        if max_row_pen >= max_col_pen:
            # Pick the row with the highest penalty; ties → first
            best_i = max(row_penalties, key=lambda i: row_penalties[i])
            # In that row, pick the active column with the lowest cost
            ac = sorted(active_cols)
            best_j = min(ac, key=lambda j: costs[best_i][j])

            src = _name(problem.farm_names, best_i, "Source")
            step_num += 1
            steps.append(Step(
                number=step_num,
                description=(
                    f"Highest penalty is in row {src} "
                    f"(penalty = {row_penalties[best_i]:g}). "
                    f"Select lowest-cost cell in that row."
                ),
                action="select",
                row=best_i,
            ))
        else:
            best_j_pen = max(col_penalties, key=lambda j: col_penalties[j])
            best_j = best_j_pen
            # In that column, pick the active row with the lowest cost
            ar = sorted(active_rows)
            best_i = min(ar, key=lambda i: costs[i][best_j])

            dst = _name(problem.market_names, best_j, "Dest")
            step_num += 1
            steps.append(Step(
                number=step_num,
                description=(
                    f"Highest penalty is in column {dst} "
                    f"(penalty = {col_penalties[best_j]:g}). "
                    f"Select lowest-cost cell in that column."
                ),
                action="select",
                col=best_j,
            ))

        i, j = best_i, best_j
        qty = min(supply[i], demand[j])
        alloc[i][j] = qty
        supply[i] -= qty
        demand[j] -= qty

        src = _name(problem.farm_names, i, "Source")
        dst = _name(problem.market_names, j, "Dest")

        step_num += 1
        steps.append(Step(
            number=step_num,
            description=(
                f"Allocate {qty:g} units to cell ({src}, {dst}) "
                f"with cost = {costs[i][j]:g}. "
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
        description=f"Vogel's Approximation Method complete. Total cost = {total_cost:g}.",
        action="complete",
    ))

    return Solution(
        allocations=alloc.tolist(),
        total_cost=total_cost,
        steps=steps,
        method="Vogel's Approximation",
    )
