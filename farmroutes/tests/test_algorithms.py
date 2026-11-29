"""Unit tests for the FarmRoutes algorithm engine."""

import unittest
import sys
import os

# Ensure the farmroutes package is importable
sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))

from algorithms.types import TransportationProblem, Solution, Step
from algorithms.balance import balance
from algorithms.northwest import northwest_corner
from algorithms.least_cost import least_cost
from algorithms.vogel import vogel
from algorithms.optimal import optimal_solve
from algorithms.solver import solve


# ---------------------------------------------------------------------------
# PDF example data
# ---------------------------------------------------------------------------
PDF_COSTS = [[4, 8, 8], [6, 6, 6], [5, 7, 5]]
PDF_SUPPLY = [120, 100, 180]
PDF_DEMAND = [150, 120, 130]


def _make_pdf_problem() -> TransportationProblem:
    return TransportationProblem(
        costs=PDF_COSTS,
        supply=list(PDF_SUPPLY),
        demand=list(PDF_DEMAND),
        farm_names=["Farm 1", "Farm 2", "Farm 3"],
        market_names=["Market A", "Market B", "Market C"],
    )


class TestBalance(unittest.TestCase):
    """Tests for algorithms.balance."""

    def test_already_balanced(self):
        p = _make_pdf_problem()
        balanced, step = balance(p)
        self.assertTrue(balanced.is_balanced)
        self.assertIn("already balanced", step.description.lower())

    def test_supply_exceeds_demand(self):
        p = TransportationProblem(
            costs=[[2, 3], [5, 1]],
            supply=[200, 200],
            demand=[150, 200],
        )
        balanced, step = balance(p)
        self.assertTrue(balanced.is_balanced)
        self.assertEqual(balanced.num_destinations, 3)
        # Dummy column should have zero costs
        for row in balanced.costs:
            self.assertEqual(row[-1], 0.0)
        self.assertIn("dummy destination", step.description.lower())

    def test_demand_exceeds_supply(self):
        p = TransportationProblem(
            costs=[[2, 3], [5, 1]],
            supply=[100, 100],
            demand=[150, 200],
        )
        balanced, step = balance(p)
        self.assertTrue(balanced.is_balanced)
        self.assertEqual(balanced.num_sources, 3)
        # Dummy row should have zero costs
        self.assertTrue(all(c == 0.0 for c in balanced.costs[-1]))
        self.assertIn("dummy source", step.description.lower())


class _MethodTestMixin:
    """Shared assertions for every heuristic method."""

    method_key: str  # "nwc", "least_cost", "vam"

    def _solve(self):
        p = _make_pdf_problem()
        return solve(p, self.method_key)

    def test_total_allocations_match_supply(self):
        sol = self._solve()
        for i, row in enumerate(sol.allocations):
            self.assertAlmostEqual(
                sum(row), PDF_SUPPLY[i], places=5,
                msg=f"Row {i} allocations don't match supply",
            )

    def test_total_allocations_match_demand(self):
        sol = self._solve()
        n = len(PDF_DEMAND)
        for j in range(n):
            col_sum = sum(sol.allocations[i][j] for i in range(len(PDF_SUPPLY)))
            self.assertAlmostEqual(
                col_sum, PDF_DEMAND[j], places=5,
                msg=f"Column {j} allocations don't match demand",
            )

    def test_positive_total_cost(self):
        sol = self._solve()
        self.assertGreater(sol.total_cost, 0)

    def test_cost_matches_sum(self):
        sol = self._solve()
        expected = sum(
            sol.allocations[i][j] * PDF_COSTS[i][j]
            for i in range(len(PDF_SUPPLY))
            for j in range(len(PDF_DEMAND))
        )
        self.assertAlmostEqual(sol.total_cost, expected, places=5)

    def test_non_empty_steps(self):
        sol = self._solve()
        self.assertGreater(len(sol.steps), 0)

    def test_all_allocations_non_negative(self):
        sol = self._solve()
        for row in sol.allocations:
            for v in row:
                self.assertGreaterEqual(v, -1e-9)


class TestNorthwestCorner(_MethodTestMixin, unittest.TestCase):
    method_key = "nwc"


class TestLeastCost(_MethodTestMixin, unittest.TestCase):
    method_key = "least_cost"


class TestVogel(_MethodTestMixin, unittest.TestCase):
    method_key = "vam"


class TestOptimalSolver(unittest.TestCase):
    """Tests for the SciPy optimal solver."""

    def test_optimal_returns_solution(self):
        p = _make_pdf_problem()
        sol = optimal_solve(p)
        self.assertIsNotNone(sol)
        self.assertGreater(sol.total_cost, 0)

    def test_optimal_cost_le_heuristics(self):
        p = _make_pdf_problem()
        opt = optimal_solve(p)
        self.assertIsNotNone(opt)
        for method in ("nwc", "least_cost", "vam"):
            sol = solve(p, method)
            self.assertLessEqual(
                opt.total_cost, sol.total_cost + 1e-5,
                msg=f"Optimal ({opt.total_cost}) > {method} ({sol.total_cost})",
            )


class TestUnbalancedViasolve(unittest.TestCase):
    """Test that the unified solver correctly handles unbalanced problems."""

    def test_unbalanced_supply_gt_demand(self):
        p = TransportationProblem(
            costs=[[4, 8, 8], [6, 6, 6], [5, 7, 5]],
            supply=[150, 120, 130],  # total 400
            demand=[150, 120, 80],   # total 350
        )
        sol = solve(p, "nwc")
        self.assertFalse(sol.was_balanced)
        self.assertIsNotNone(sol.balance_action)
        # Total allocation should equal total supply (400) since dummy absorbs
        total_alloc = sum(sum(row) for row in sol.allocations)
        self.assertAlmostEqual(total_alloc, 400, places=5)


class TestValidation(unittest.TestCase):
    """Test that validation catches bad inputs."""

    def test_negative_cost(self):
        p = TransportationProblem(
            costs=[[-1, 2], [3, 4]],
            supply=[10, 10],
            demand=[10, 10],
        )
        errors = p.validate()
        self.assertTrue(any("negative" in e.lower() for e in errors))

    def test_mismatched_dimensions(self):
        p = TransportationProblem(
            costs=[[1, 2, 3], [4, 5, 6]],
            supply=[10],  # wrong length
            demand=[5, 5, 10],
        )
        errors = p.validate()
        self.assertTrue(len(errors) > 0)

    def test_solve_raises_on_invalid(self):
        p = TransportationProblem(
            costs=[[-1, 2], [3, 4]],
            supply=[10, 10],
            demand=[10, 10],
        )
        with self.assertRaises(ValueError):
            solve(p, "nwc")

    def test_solve_raises_on_unknown_method(self):
        p = _make_pdf_problem()
        with self.assertRaises(ValueError):
            solve(p, "bogus")

    def test_nan_and_infinity_rejected(self):
        p_nan = TransportationProblem(
            costs=[[float("nan"), 2], [3, 4]],
            supply=[10, 10],
            demand=[10, 10],
        )
        self.assertTrue(any("finite" in e.lower() for e in p_nan.validate()))
        with self.assertRaises(ValueError):
            solve(p_nan, "nwc")

        p_inf = TransportationProblem(
            costs=[[1, 2], [3, 4]],
            supply=[float("inf"), 10],
            demand=[10, 10],
        )
        self.assertTrue(any("finite" in e.lower() for e in p_inf.validate()))

    def test_zero_supply_and_demand_rejected(self):
        p_zero = TransportationProblem(
            costs=[[4, 8], [6, 6]],
            supply=[0, 0],
            demand=[0, 0],
        )
        errors = p_zero.validate()
        self.assertTrue(any("zero" in e.lower() for e in errors))

    def test_excessive_value_rejected(self):
        p_huge = TransportationProblem(
            costs=[[1_500_000, 2], [3, 4]],
            supply=[10, 10],
            demand=[10, 10],
        )
        errors = p_huge.validate()
        self.assertTrue(any("maximum" in e.lower() for e in errors))

    def test_all_blocked_routes_emits_warning(self):
        p_blk = TransportationProblem(
            costs=[[999, 999, 999], [6, 6, 6], [5, 7, 5]],
            supply=[120, 100, 180],
            demand=[150, 120, 130],
            farm_names=["Umguza District", "Nyamandlovu Area", "Esigodini"],
            market_names=["Renkini Market", "Emganwini Market", "Makokoba Market"],
        )
        sol = solve(p_blk, "vam")
        self.assertTrue(any("umguza" in w.lower() for w in sol.warnings))
        self.assertEqual(sol.to_dict()["warnings"], sol.warnings)


if __name__ == "__main__":
    unittest.main()
