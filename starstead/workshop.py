"""Workbench and station access, research, and personal tools."""

from . import content as C
from . import world as W
from .chores import require_play
from .economy import take_needs
from .store import ActionError

TOOL_QUALITY = {"standard": (300_000, 1.0), "reinforced": (480_000, 1.2)}


def _at_bench(st, member, w):
    if not w["objects"]["workbench"]["restored"]:
        raise ActionError("The workbench needs restoring first.")
    p = W._live_pos(st, member["id"], W.player(st, member["id"]))
    if p["scene"] != "homestead" or not W._near(p, *C.OBJECTS["workbench"]["anchor"], 140):
        raise ActionError("Walk over to the workbench first.")
    return p


def at_station(st, member, w, kind, pid):
    if kind == "workbench":
        if pid is not None:
            raise ActionError("Use the workbench for that recipe.")
        return _at_bench(st, member, w)
    model = next((o for o in w["placed"] if o["id"] == pid and o["kind"] == kind), None)
    if not model:
        raise ActionError(f"Use a {C.ITEMS[kind]['name'].lower()} for that recipe.")
    p = W._live_pos(st, member["id"], W.player(st, member["id"]))
    if p["scene"] != model["scene"] or not W._near(p, model["x"], model["y"], 110):
        raise ActionError(f"Walk over to the {C.ITEMS[kind]['name'].lower()} first.")
    return p


def _record(p, tool):
    return p.get("toolWear", {}).get(tool, {"quality": "standard", "used": 0})


def wear(p, tool, removed):
    if tool not in C.SERVICE_TOOLS or removed <= 0:
        return
    rec = _record(p, tool)
    capacity, _ = TOOL_QUALITY[rec["quality"]]
    p.setdefault("toolWear", {})[tool] = {**rec, "used": min(capacity, rec["used"] + removed)}


def condition(p):
    out = {}
    for tool in C.SERVICE_TOOLS:
        if tool not in p["tools"]:
            continue
        rec = _record(p, tool)
        capacity, full_power = TOOL_QUALITY[rec["quality"]]
        remaining = 1 - rec["used"] / capacity
        out[tool] = {"quality": rec["quality"], "percent": round(100 * remaining, 2),
                     "power": round(full_power * (0.6 + 0.4 * remaining), 4)}
    return out


def research(st, member):
    require_play(st, member)
    w = W.world(st)
    p = _at_bench(st, member, w)
    if p.get("reinforcedTools"):
        raise ActionError("You've already learned to reinforce tools.")
    take_needs(st, w, member, p, C.TOOL_SERVICE["research"])
    p["reinforcedTools"] = True
    W.gain(p, "crafting", 8, "research:reinforced_tools")
    st.log(member["id"], "craft", f"{member['name']} learned to reinforce restoration tools.")
    W.save_player(st, member["id"], p)
    W.save_world(st, w)
    return {"reinforcedTools": True}


def service(st, member, tool, action):
    require_play(st, member)
    if action not in ("repair", "reinforce"):
        raise ActionError("Choose repair or reinforce.")
    w = W.world(st)
    p = _at_bench(st, member, w)
    if tool not in C.SERVICE_TOOLS or tool not in p["tools"]:
        raise ActionError("Choose a cleaning tool you own.")
    rec = _record(p, tool)
    if action == "repair" and not rec["used"]:
        raise ActionError("That tool is already in good condition.")
    if action == "reinforce":
        if not p.get("reinforcedTools"):
            raise ActionError("Research reinforced tools at the workbench first.")
        if rec["quality"] == "reinforced":
            raise ActionError("That tool is already reinforced.")
    take_needs(st, w, member, p, C.TOOL_SERVICE[action])
    quality = "reinforced" if action == "reinforce" else rec["quality"]
    p.setdefault("toolWear", {})[tool] = {"quality": quality, "used": 0}
    if action == "reinforce":
        name = C.TOOLS[tool]["name"].lower()
        st.log(member["id"], "craft", f"{member['name']} reinforced their {name}.")
    W.save_player(st, member["id"], p)
    W.save_world(st, w)
    return {"tool": tool, **condition(p)[tool]}
