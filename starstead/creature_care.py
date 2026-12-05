"""Persistent needs and shelter naps for bonded creatures."""

import math

from . import content as C
from . import world as W
from .chores import require_play, world_clock, world_time
from .store import ActionError

NAP_SECONDS = 20
NAP_RECOVERY = 0.6
REST_DECAY = 1 / 780
FOOD_DECAY = 1 / 500
FRUIT_FILL = 0.55


def start(creature, now):
    return creature.setdefault("care", {"fullness": 0.8, "fedAt": now, "rest": 1.0, "restAt": now})


def _fullness(creature, now):
    care = creature["care"]
    return max(0.0, care["fullness"] - max(0, now - care["fedAt"]) * FOOD_DECAY)


def _rest(creature, now):
    care = creature["care"]
    elapsed = max(0, now - care["restAt"])
    if "napSite" in care:
        recovered = min(elapsed, NAP_SECONDS) * NAP_RECOVERY / NAP_SECONDS
        return max(0.0, min(1.0, care["rest"] + recovered) - max(0, elapsed - NAP_SECONDS) * REST_DECAY)
    return max(0.0, care["rest"] - elapsed * REST_DECAY)


def _napping(creature, now):
    care = creature.get("care", {})
    return "napSite" in care and now < care["restAt"] + NAP_SECONDS


def nap_position(creature, now):
    return (creature["x"], creature["y"]) if _napping(creature, now) else None


def _status(creature, now):
    pos = nap_position(creature, now)
    status = {"fullness": round(_fullness(creature, now), 4), "rest": round(_rest(creature, now), 4),
              "napping": pos is not None}
    if pos is not None:
        status["position"] = pos
    return status


def view(st, w):
    companions = [(cid, c) for cid, c in w["creatures"].items() if c["owner"] is not None and "care" in c]
    if not companions:
        return {}
    now = world_time(st, w)
    return {cid: _status(c, now) for cid, c in companions}


def feed(w, creature, amount):
    now = w["clock"]["t"]
    creature["lastAte"] = now
    if creature["owner"] is not None:
        care = start(creature, now)
        care.update(fullness=min(1.0, _fullness(creature, now) + amount), fedAt=now)


def use_feeder(st, w, creature, cid, pid):
    if creature["owner"] is None:
        return False
    feeder = next((o for o in w["placed"] if o["id"] == pid and o["kind"] == "feeder"
                   and o["scene"] == creature["scene"]), None)
    if not feeder or feeder["data"].get("stock", 0) <= 0:
        return False
    now = w["clock"]["t"]
    x, y = W._creature_pos(st, creature, cid)
    start(creature, now)
    if not W._near({"x": x, "y": y}, feeder["x"], feeder["y"], C.COMPANION_CARE["feederReach"]):
        return False
    if _napping(creature, now) or _fullness(creature, now) > C.COMPANION_CARE["feederFullness"]:
        return False
    feeder["data"]["stock"] -= 1
    feed(w, creature, FRUIT_FILL)
    return True


def wake(w, creature):
    care = creature.get("care")
    if care and "napSite" in care:
        now = w["clock"]["t"]
        care.update(rest=_rest(creature, now), restAt=now)
        del care["napSite"]


def _nap(w, creature, p, x, y):
    now = w["clock"]["t"]
    if _napping(creature, now):
        raise ActionError("Your companion is already napping.")
    reach = C.COMPANION_CARE
    shelter = next((s for s in w.get("sites", []) if s["bp"] == "shelter" and s["status"] == "done"
                    and s["scene"] == p["scene"] and W._near(p, s["x"], s["y"], reach["shelterReach"])
                    and math.hypot(s["x"] - x, s["y"] - y) <= reach["restReach"]), None)
    if not shelter:
        raise ActionError("Bring your companion beside a finished shelter.")
    if _rest(creature, now) >= reach["napBelow"]:
        raise ActionError("Your companion is already well rested.")
    creature["x"], creature["y"] = x, y
    creature["care"].update(rest=_rest(creature, now), restAt=now, napSite=shelter["id"])


def act(st, member, cid, action):
    require_play(st, member)
    if action not in ("feed", "nap"):
        raise ActionError("Choose how to care for your companion.")
    w = W.world(st)
    creature = W._creature(w, cid)
    if creature["owner"] != member["id"]:
        raise ActionError("Only its companion can do that.")
    p = W._live_pos(st, member["id"], W.player(st, member["id"]))
    x, y = W._creature_pos(st, creature, cid)
    if p["scene"] != creature["scene"] or not W._near(p, x, y, C.COMPANION_CARE["reach"]):
        raise ActionError("Get a little closer to your companion.")
    now = world_clock(st, w)
    start(creature, now)
    if action == "feed":
        if _napping(creature, now):
            raise ActionError("Let your companion finish its nap first.")
        if _fullness(creature, now) >= C.COMPANION_CARE["feedBelow"]:
            raise ActionError("Your companion is already full.")
        W._inv_take(p, {"amberfruit": 1})
        feed(w, creature, FRUIT_FILL)
        W.gain(p, "husbandry", 3, "companion_feed")
        W.save_player(st, member["id"], p)
    else:
        _nap(w, creature, p, x, y)
    W.save_world(st, w)
    return {"care": _status(creature, now)}
