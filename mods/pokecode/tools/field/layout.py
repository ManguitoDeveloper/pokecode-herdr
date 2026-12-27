import blueprint
import rules


def blueprint_numbers():
    return blueprint.available()


def plan_for(kit, cols, rows, index):
    return blueprint.Plan(kit, blueprint.read(index + 1), index, cols, rows).build()


def compose(kit, cols, rows, seed, index):
    plan = plan_for(kit, cols, rows, index)
    found = rules.verify(plan)
    if found:
        raise rules.RuleError(found)
    return plan.scene, plan.camp, plan.data["theme"]


def walk_floor(index):
    return rules.walk_share(blueprint.read(index + 1).biome)[0]


def display_name(index):
    return blueprint.read(index + 1).data["name"]


def map_numbers(count=None):
    present = blueprint_numbers()
    last = count or max(present)
    return [n for n in range(1, last + 1) if n in present]


def cross_errors(kit, cols, rows, numbers):
    plans = [plan_for(kit, cols, rows, n - 1) for n in numbers]
    return rules.distinct(plans) if len(plans) > 1 else []
