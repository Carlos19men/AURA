"""BM-06. Exercise component timeouts without depending on machine speed."""

import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "src/boomerang/rounds"))
import solve as solver


def exchange(key, pair, start=0, quality=1):
    return {"key": key, "quality": quality, "members": [
        {"person": p, "weeks": [0], "slots": [[start, start + 60]]} for p in pair
    ]}


def round_data(*options):
    return {"budgetMs": 10_000, "options": options,
            "people": [{"priority": False, "remaining": [2]} for _ in range(8)]}


class Budgets(unittest.TestCase):
    def test_first_group_times_out_but_second_still_gets_its_turn(self):
        data = round_data(exchange(0, [0, 1]), exchange(1, [2, 3]))
        now = 100
        calls = []

        def search(people, options, indices, deadline):
            nonlocal now
            calls.append((indices, deadline))
            now = deadline
            return indices, len(calls) == 2

        with patch.object(solver, "monotonic", lambda: now), patch.object(solver, "optimise", search):
            result = solver.solve(data)
        self.assertEqual(calls, [([0], 105), ([1], 110)])
        self.assertEqual(result, {"selected": [0, 1], "solution": "feasible_time_limit"})

    def test_smaller_group_first_and_unused_time_goes_to_the_next(self):
        data = round_data(exchange(0, [0, 1]), exchange(1, [2, 3]), exchange(0, [0, 1], 60))
        now = 100
        calls = []

        def search(people, options, indices, deadline):
            nonlocal now
            calls.append((indices, deadline))
            now += 1
            return [indices[0]], True

        with patch.object(solver, "monotonic", lambda: now), patch.object(solver, "optimise", search):
            result = solver.solve(data)
        self.assertEqual(calls, [([1], 105), ([0, 2], 110)])
        self.assertEqual(result, {"selected": [0, 1], "solution": "optimal"})

    def test_without_a_proof_keep_the_better_feasible_assignment(self):
        data = round_data(exchange(0, [0, 1]), exchange(1, [1, 2], 60),
                          exchange(2, [0, 2], 30), exchange(3, [3, 4]))
        # CP-SAT has no incumbent for the small group and a worse one for the large group.

        def search(people, options, indices, deadline):
            return ([2] if 2 in indices else []), False

        with patch.object(solver, "optimise", search):
            result = solver.solve(data)
        self.assertEqual(result, {"selected": [0, 1, 3], "solution": "feasible_time_limit"})

    def test_equal_coverage_uses_priority_then_quality_then_stable_order(self):
        data = round_data(exchange(0, [0, 1], quality=1), exchange(0, [0, 2], quality=2))
        with patch.object(solver, "optimise", return_value=([1], False)):
            self.assertEqual(solver.solve(data)["selected"], [1])
            data["people"][1]["priority"] = True
            self.assertEqual(solver.solve(data)["selected"], [0])
            data["people"][2]["priority"] = True
            data["options"][0]["quality"] = 2
            self.assertEqual(solver.solve(data)["selected"], [0])

    def test_fallback_obeys_keys_weeks_and_occupied_slots(self):
        data = round_data(exchange(0, [0, 1]), exchange(0, [2, 3], 60),
                          exchange(1, [1, 4], 59), exchange(2, [1, 5], 60),
                          exchange(3, [1, 6], 120), exchange(4, [0, 7], 120))
        data["people"][0]["remaining"].append(0)
        data["options"][-1]["members"][0]["weeks"] = [0, 1]
        with patch.object(solver, "optimise", return_value=([], False)):
            result = solver.solve(data)
        self.assertEqual(result, {"selected": [0, 3], "solution": "feasible_time_limit"})

    def test_overrun_keeps_unvisited_groups_without_starting_a_late_search(self):
        data = round_data(exchange(0, [0, 1]), exchange(1, [2, 3]))
        now = 100

        def search(people, options, indices, deadline):
            nonlocal now
            self.assertEqual(indices, [0])
            now = 111
            return [], False

        with patch.object(solver, "monotonic", lambda: now), patch.object(solver, "optimise", search):
            result = solver.solve(data)
        self.assertEqual(result, {"selected": [0, 1], "solution": "feasible_time_limit"})


if __name__ == "__main__":
    unittest.main()
