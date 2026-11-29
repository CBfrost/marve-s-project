"""FarmRoutes Transportation Algorithm Engine.

Provides three initial feasible solution methods:
- Northwest Corner Method (NWC)
- Least Cost Method
- Vogel's Approximation Method (VAM)

Plus a true optimal solver via SciPy linear programming.
"""

from .solver import solve
from .types import TransportationProblem, Solution, Step

__all__ = ["solve", "TransportationProblem", "Solution", "Step"]
