"""Prepare meals at the cottage stove and eat them from a personal bag."""

from . import content as C
from . import world as W
from .chores import require_play
from .economy import _at
from .store import ActionError


def cook(st, member, recipe):
    require_play(st, member)
    if not isinstance(recipe, str) or recipe not in C.MEALS:
        raise ActionError("Choose a stove recipe.")
    p = _at(st, member, "stove", dist=105)
    if not W.world(st)["objects"]["solar"]["powered"]:
        raise ActionError("Clean the solar panels to power the stove.")
    meal = C.MEALS[recipe]
    W._inv_take(p, meal["needs"])
    W._inv_add(p, recipe)
    leveled = W.gain(p, "crafting", 4, "cook:" + recipe)
    cooked = p.setdefault("cooked", [])
    if recipe not in cooked:
        cooked.append(recipe)
        st.log(member["id"], "craft", f"{member['name']} cooked their first {meal['name'].lower()}.")
    W.save_player(st, member["id"], p)
    return {"item": recipe, "leveled": leveled}


def eat(st, member, item):
    require_play(st, member)
    if not isinstance(item, str) or item not in C.MEALS:
        raise ActionError("Choose a cooked meal.")
    p = W.player(st, member["id"])
    if p.get("meal"):
        raise ActionError("Use up your current meal bonus first.")
    W._inv_take(p, {item: 1})
    meal = {"item": item, "left": C.MEALS[item]["budget"]}
    p["meal"] = meal
    W.save_player(st, member["id"], p)
    return {"meal": meal}
