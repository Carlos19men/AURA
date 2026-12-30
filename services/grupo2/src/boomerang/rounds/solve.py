"""BM-06. One anonymised round on stdin, selected option indices on stdout.

Python 3.12, ortools==9.14.6206. The caller orders options by stable ID.
"""

import json
import sys
from collections import Counter, defaultdict
from time import monotonic

from ortools.sat.python import cp_model


def components(people, options):
    """Only schedules sharing a person or exchange key can constrain one another."""
    parent = list(range(len(people)))

    def root(p):
        while p != parent[p]:
            parent[p] = parent[parent[p]]
            p = parent[p]
        return p

    owner = {}
    for option in options:
        members = option["members"]
        participants = [m["person"] for m in members]
        if len(members) not in (2, 3) or len(set(participants)) != len(members):
            raise ValueError("Invalid exchange")
        if any(type(p) is not int or not 0 <= p < len(people) for p in participants):
            raise ValueError("Invalid participant")
        first = owner.setdefault(option["key"], participants[0])
        for p in participants:
            parent[root(p)] = root(first)
    groups = defaultdict(list)
    for i, option in enumerate(options):
        groups[root(owner[option["key"]])].append(i)
    return groups.values()


def avoid_conflicts(model, chosen, events):
    """Every simultaneous set of fixed sessions permits at most one option."""
    active = set()
    growing = False
    previous = ()
    # End (-1) precedes start (+1) so touching sessions remain compatible.
    for _, direction, i in sorted(events):
        if direction > 0:
            active.add(i)
            growing = True
        else:
            # A shrinking set is already covered by its last maximal clique.
            if growing and len(active) > 1:
                clique = tuple(sorted(active))
                if clique != previous:
                    model.add_at_most_one([chosen[j] for j in clique])
                    previous = clique
            active.remove(i)
            growing = False


def build(people, options, indices):
    model = cp_model.CpModel()
    chosen = {i: model.new_bool_var("") for i in indices}
    exchanges = defaultdict(list)
    participants = defaultdict(list)
    weekly = defaultdict(list)
    occupied = defaultdict(list)
    for i, take in chosen.items():
        option = options[i]
        exchanges[option["key"]].append(take)
        for member in option["members"]:
            p = member["person"]
            participants[p].append(take)
            if not member["weeks"] or not member["slots"]:
                raise ValueError("Missing schedule")
            for week in sorted(set(member["weeks"])):
                if type(week) is not int or not 0 <= week < len(people[p]["remaining"]):
                    raise ValueError("Invalid week")
                weekly[p, week].append(take)
            # A single decision includes every leg of the option.
            for start, end in member["slots"]:
                occupied[p].extend(((start, 1, i), (end, -1, i)))
    for alternatives in exchanges.values():
        model.add_at_most_one(alternatives)
    for (p, week), choices in weekly.items():
        model.add(sum(choices) <= people[p]["remaining"][week])
    for events in occupied.values():
        avoid_conflicts(model, chosen, events)
    covered = []
    priority = []
    for p, choices in participants.items():
        present = model.new_bool_var("")
        model.add_max_equality(present, choices)
        covered.append(present)
        if people[p]["priority"]:
            priority.append(present)
    # Matching one more person outweighs every possible priority gain.
    coverage = (1 + len(priority)) * sum(covered) + sum(priority)
    quality = sum(options[i]["quality"] * take for i, take in chosen.items())
    return model, chosen, coverage, quality


def objectives(chosen, coverage, quality):
    yield coverage
    yield quality
    # Prefer a selected earlier ID at the first differing bit. Each block
    # fits exactly in CP-SAT's integer objective and in a double.
    variables = list(chosen.values())
    for start in range(0, len(variables), 48):
        block = variables[start:start + 48]
        yield sum((1 << j) * x for j, x in enumerate(reversed(block)))


def optimise(people, options, indices, deadline):
    model, chosen, coverage, quality = build(people, options, indices)
    solver = cp_model.CpSolver()
    solver.parameters.num_search_workers = 1
    solver.parameters.random_seed = 0
    best = []
    for objective in objectives(chosen, coverage, quality):
        model.maximize(objective)
        remaining = deadline - monotonic()
        if remaining <= 0:
            return best, False
        solver.parameters.max_time_in_seconds = remaining
        status = solver.solve(model)
        if status == cp_model.UNKNOWN:
            return best, False
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            # Selecting nothing is always feasible before objectives are fixed.
            raise ValueError("Invalid round model")
        best = [i for i, take in chosen.items() if solver.value(take)]
        if status != cp_model.OPTIMAL:
            return best, False
        model.add(objective == solver.value(objective))
    return best, True


def greedy(people, options, indices, deadline):
    """One feasible starting point per group, in the caller's stable ID order."""
    used = set()
    occupied = defaultdict(list)
    charges = Counter()
    selected = []
    for i in indices:
        if monotonic() >= deadline:
            break
        option = options[i]
        if option["key"] in used:
            continue
        places = {(m["person"], w) for m in option["members"] for w in m["weeks"]}
        if any(charges[p, w] >= people[p]["remaining"][w] for p, w in places):
            continue
        if any(a < end and start < b for m in option["members"]
               for start, end in m["slots"] for a, b in occupied[m["person"]]):
            continue
        selected.append(i)
        used.add(option["key"])
        charges.update(places)
        for member in option["members"]:
            occupied[member["person"]].extend(member["slots"])
    return selected


def rank(people, options, selected):
    covered = {m["person"] for i in selected for m in options[i]["members"]}
    return (-len(covered), -sum(people[p]["priority"] for p in covered),
            -sum(options[i]["quality"] for i in selected), selected)


def solve(data):
    budget = data["budgetMs"]
    if type(budget) is not int or not 0 < budget <= 600_000:
        raise ValueError("Invalid round budget")
    deadline = monotonic() + budget / 1000
    people, options = data["people"], data["options"]
    if len(people) > 500 or any(
        type(o["quality"]) is not int or not 0 <= o["quality"] <= 1000 for o in options
    ):
        raise ValueError("Invalid round limits")
    selected = []
    solution = "optimal"
    groups = sorted(components(people, options), key=len)
    # Reserve a feasible assignment for every independent group before the
    # first expensive search. A solver can overrun its slice during presolve.
    seeds = [greedy(people, options, group, deadline) for group in groups]
    for i, indices in enumerate(groups):
        now = monotonic()
        best, proven = [], False
        if now < deadline:
            # Unused time goes to the remaining groups. Never restart the global clock.
            group_deadline = now + (deadline - now) / (len(groups) - i)
            best, proven = optimise(people, options, indices, group_deadline)
        if not proven:
            solution = "feasible_time_limit"
            if rank(people, options, seeds[i]) < rank(people, options, best):
                best = seeds[i]
        selected.extend(best)
    selected.sort()
    # The shorter list wins prefix ties. Trim only after combining components,
    # since a zero-score option may precede a required ID in another group.
    occurrences = Counter(m["person"] for i in selected for m in options[i]["members"])
    while selected and options[selected[-1]]["quality"] == 0:
        members = options[selected[-1]]["members"]
        if any(occurrences[m["person"]] == 1 for m in members):
            break
        occurrences.subtract(m["person"] for m in members)
        selected.pop()
    return {"selected": selected, "solution": solution}


if __name__ == "__main__":
    json.dump(solve(json.load(sys.stdin)), sys.stdout)
