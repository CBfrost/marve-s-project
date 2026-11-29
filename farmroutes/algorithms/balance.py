"""Auto-balancing for transportation problems.

If total supply != total demand, adds a dummy row or column with zero costs
so the problem becomes balanced before solving.
"""

import copy
from .types import TransportationProblem, Step


def balance(problem: TransportationProblem) -> tuple[TransportationProblem, Step | None]:
    """Balance a transportation problem by adding dummy supply/demand if needed.

    Args:
        problem: The (possibly unbalanced) transportation problem.

    Returns:
        A tuple of (balanced_problem, step).
        *step* is ``None`` when the problem was already balanced.
    """
    total_supply = problem.total_supply
    total_demand = problem.total_demand

    if problem.is_balanced:
        step = Step(
            number=1,
            description=(
                f"Problem is already balanced. "
                f"Total supply = {total_supply:g}, Total demand = {total_demand:g}."
            ),
            action="balance",
        )
        return problem, step

    # Deep-copy so we never mutate the caller's data
    costs = [row[:] for row in problem.costs]
    supply = list(problem.supply)
    demand = list(problem.demand)
    farm_names = list(problem.farm_names) if problem.farm_names else None
    market_names = list(problem.market_names) if problem.market_names else None

    if total_demand > total_supply:
        # Add a dummy source (row)
        diff = total_demand - total_supply
        n = len(demand)
        costs.append([0.0] * n)
        supply.append(diff)
        if farm_names is not None:
            farm_names.append("Dummy Source")
        step = Step(
            number=1,
            description=(
                f"Demand ({total_demand:g}) exceeds supply ({total_supply:g}). "
                f"Added dummy source with supply = {diff:g} and zero costs."
            ),
            action="balance",
        )
    else:
        # Add a dummy destination (column)
        diff = total_supply - total_demand
        for row in costs:
            row.append(0.0)
        demand.append(diff)
        if market_names is not None:
            market_names.append("Dummy Dest")
        step = Step(
            number=1,
            description=(
                f"Supply ({total_supply:g}) exceeds demand ({total_demand:g}). "
                f"Added dummy destination with demand = {diff:g} and zero costs."
            ),
            action="balance",
        )

    balanced = TransportationProblem(
        costs=costs,
        supply=supply,
        demand=demand,
        farm_names=farm_names,
        market_names=market_names,
    )
    return balanced, step
