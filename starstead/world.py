"""The shared planet: restoration, gathering, crafting, creatures and discoveries.

The browser runs the moment-to-moment simulation (walking, scrubbing strokes,
creature steering) and the server owns everything durable: dirt masks,
inventories, trust, bonds, discoveries and the chronicle. Every action here is
checked against an active play session first.
"""

import json
import math
import random

from . import content as C
from . import creature_care as Care
from .chores import require_play, world_clock, world_time
from .store import ActionError, clean_text

PRESENCE_TTL = 8.0
MAX_PLACED = 40
GROW_TIME = 240           # active seconds for a planter to ripen
NEW_WILD_DELAY = 150      # active seconds before a new wild sailback wanders in
MAX_CREATURES = 12

MARKINGS = ["gold", "silver", "indigo", "rose", "jade"]


# =================================================================== state

def _new_world(st):
    surfaces = {}
    for sid in C.SURFACES:
        cells = C.initial_cells(sid)
        surfaces[sid] = {"cells": C.encode_cells(cells), "init": sum(cells), "left": sum(cells),
                         "done": False, "by": {}, "v": 1}
    creatures = {}
    for cid, c in C.WILD_CREATURES.items():
        creatures[cid] = {"species": c["species"], "traits": c["traits"], "markings": c["markings"],
                          "scene": C.SPECIES[c["species"]]["home"], "x": c["pos"][0], "y": c["pos"][1],
                          "name": None, "owner": None, "cmd": None, "lastAte": 0}
    return {
        "rev": 1, "nextId": 1, "clock": {"t": 0.0, "tick": st.now()},
        "surfaces": surfaces,
        "objects": {"solar": {"powered": False}, "pump": {"repaired": False},
                    "workbench": {"restored": False}, "sideboard": {"stage": "dusty", "finish": None},
                    "floorboard": {"revealed": False, "opened": False}, "salvage": {"searches": 0}},
        "nodes": {nid: {"taken": None} for nid in C.NODES},
        "placed": [], "creatures": creatures, "found": {}, "pendingWild": [],
        "layout": C.LAYOUT_VERSION, "sites": [], "buildLog": [], "ground": {}, "theme": "homestead",
    }


def _migrate(st, w):
    """Bring an older save up to the current scene layouts without losing progress."""
    changed = False
    old_layout = w.get("layout", 1) < C.LAYOUT_VERSION
    for sid in C.SURFACES:
        x0, y0, wd, ht, cs = C.surface_grid(sid)
        s = w["surfaces"].get(sid)
        if s and len(C.decode_cells(s["cells"])) == wd * ht:
            # surfaces re-made for the 3D homestead start fresh unless they were already finished
            if not (old_layout and C.SURFACES[sid].get("view3d") and not s["done"]):
                continue
        cells = bytes(wd * ht) if (s and s["done"]) else C.initial_cells(sid)
        w["surfaces"][sid] = {"cells": C.encode_cells(cells), "init": max(1, sum(C.initial_cells(sid))),
                              "left": sum(cells), "done": bool(s and s["done"]), "by": (s or {}).get("by", {}),
                              "v": (s or {}).get("v", 0) + 1}
        changed = True
    if w.get("layout", 1) < C.LAYOUT_VERSION:
        keep = []
        for o in w["placed"]:
            if _in_walk(o["scene"], o["x"], o["y"]):
                keep.append(o)
            elif st.member(o["owner"]):
                p = player(st, o["owner"])
                p["inv"][o["kind"]] = p["inv"].get(o["kind"], 0) + 1
                save_player(st, o["owner"], p)
        w["placed"] = keep
        for c in w["creatures"].values():
            if not _in_walk(c["scene"], c["x"], c["y"]):
                c["x"], c["y"] = C.SCENES[c["scene"]]["spawn"]
        w["layout"] = C.LAYOUT_VERSION
        changed = True
    for c in w["creatures"].values():
        if c["owner"] is not None and "care" not in c:
            Care.start(c, w["clock"]["t"])
            changed = True
    return changed


def world(st):
    if getattr(st, "_world", None) is None:
        row = st.one("SELECT data FROM world WHERE id=1")
        if row:
            st._world = json.loads(row["data"])
            from .build import ensure
            changed = _migrate(st, st._world)
            if ensure(st._world) or changed:
                st.run("UPDATE world SET data=? WHERE id=1", (json.dumps(st._world),))
        else:
            st._world = _new_world(st)
            st.run("INSERT INTO world(id, data) VALUES(1, ?)", (json.dumps(st._world),))
    return st._world


def save_world(st, w, bump=True):
    if bump:
        w["rev"] += 1
    st.run("UPDATE world SET data=? WHERE id=1", (json.dumps(w, separators=(",", ":")),))


def _new_player(st, member):
    return {
        "scene": "homestead", "x": C.SCENES["homestead"]["spawn"][0], "y": C.SCENES["homestead"]["spawn"][1], "facing": 1,
        "inv": {}, "tools": list(C.STARTING_TOOLS), "xp": {k: 0 for k in C.SKILLS},
        "daily": {"day": st.day(), "counts": {}},
        "rel": {}, "seen": {}, "notes": [], "appearance": dict(C.DEFAULT_APPEARANCE),
        "background": None, "guideHidden": False, "visited": ["homestead"],
    }


def player(st, member_id):
    cache = st.__dict__.setdefault("_players", {})
    if member_id not in cache:
        row = st.one("SELECT data FROM players WHERE member_id=?", (member_id,))
        if row:
            cache[member_id] = json.loads(row["data"])
        else:
            cache[member_id] = _new_player(st, st.member(member_id))
            st.run("INSERT INTO players(member_id, data) VALUES(?, ?)", (member_id, json.dumps(cache[member_id])))
    p = cache[member_id]
    p.setdefault("coins", C.START_COINS)
    p.setdefault("goals", [])
    look = p["appearance"]
    if "makeup" in look:                    # a look saved before makeup came in parts
        for key, value in C.LEGACY_MAKEUP.get(look.pop("makeup"), {}).items():
            look.setdefault(key, value)
    if C.DEFAULT_APPEARANCE.keys() - look.keys():
        p["appearance"] = {**C.DEFAULT_APPEARANCE, **look}
    if p["daily"]["day"] != st.day():
        p["daily"] = {"day": st.day(), "counts": {}}
    return p


def save_player(st, member_id, p):
    st.run("UPDATE players SET data=? WHERE member_id=?", (json.dumps(p, separators=(",", ":")), member_id))


DAY_SECONDS = 840          # 06:00-20:00 runs at one planet minute per real second
NIGHT_SECONDS = 200        # 20:00-06:00 runs three times faster, so nights stay short
CYCLE = DAY_SECONDS + NIGHT_SECONDS
START_OFFSET = 180         # the first morning begins at 09:00


def planet_minutes(t):
    u = (t + START_OFFSET) % CYCLE
    if u < DAY_SECONDS:
        return 360 + u
    return (1200 + (u - DAY_SECONDS) * 3) % 1440


def planet_time(st, w):
    t = w["clock"]["t"]
    return {"t": t, "minutes": planet_minutes(t), "day": int((t + START_OFFSET) // CYCLE) + 1}


def is_night(t):
    m = planet_minutes(t)
    return m >= 20 * 60 or m < 6 * 60


# =================================================================== helpers

def _level(xp):
    return int((math.sqrt(1 + 8 * xp / 25) - 1) / 2) + 1


def gain(p, skill, base, key):
    counts = p["daily"]["counts"]
    n = counts.get(key, 0)
    counts[key] = n + 1
    amount = base / (1 + n / 8)        # repetitive elementary actions teach less and less
    meal = p.get("meal")
    extra = 0
    if meal:
        dish = C.MEALS.get(meal["item"])
        if dish and dish["skill"] == skill:
            left = max(0, meal["left"] - amount)
            # Round the cumulative bonus, not each stroke's contribution.
            # Even a series of tiny gains can therefore earn the full bonus.
            old_bonus = round((dish["budget"] - meal["left"]) * dish["bonus"], 2)
            new_bonus = round((dish["budget"] - left) * dish["bonus"], 2)
            extra = new_bonus - old_bonus
            if left > 1e-9:
                p["meal"] = {**meal, "left": left}
            else:
                p.pop("meal")
    rested = p.get("rested")
    if rested and rested.get("day") == p["daily"]["day"]:
        amount *= 1 + rested.get("bonus", 0)
    before = _level(p["xp"].get(skill, 0))
    earned = round(p["xp"].get(skill, 0) + amount, 2)
    p["xp"][skill] = round(earned + extra, 2)
    return _level(p["xp"][skill]) > before


def _inv_add(p, item, n=1):
    p["inv"][item] = p["inv"].get(item, 0) + n


def _inv_take(p, needs):
    missing = [f"{n - p['inv'].get(k, 0)} {C.ITEMS[k]['name'].lower()}" for k, n in needs.items()
               if p["inv"].get(k, 0) < n]
    if missing:
        raise ActionError("You still need " + ", ".join(missing) + ".")
    for k, n in needs.items():
        p["inv"][k] -= n
        if p["inv"][k] <= 0:
            del p["inv"][k]


def _near(p, x, y, dist):
    return math.hypot(p["x"] - x, p["y"] - y) <= dist


def _live_pos(st, member_id, p):
    pr = st.presence.get(member_id)
    if pr and st.now() - pr["t"] < PRESENCE_TTL and pr["scene"] == p["scene"]:
        p["x"], p["y"] = pr["x"], pr["y"]
    return p


def _find(st, w, member, key, text=None):
    """Record a household discovery once; returns True if it was new."""
    if key in w["found"]:
        return False
    w["found"][key] = {"by": member["id"], "at": st.now()}
    d = C.DISCOVERIES.get(key) or C.LORE.get(key)
    name = d.get("name") or d.get("title")
    st.log(member["id"], "discovery", text or f"{member['name']} discovered {name}.", {"key": key})
    return True


def _rel(p, cid):
    return p["rel"].setdefault(cid, {"trust": 0.0, "fam": 0.0, "hand": 0, "toss": 0, "startle": 0,
                                     "food": 0.0, "chase": 0.0, "cmd": {c: 0.0 for c in C.COMMANDS},
                                     "lastObs": 0, "lastStartle": 0, "lastGroom": 0})


def _hosts(st):
    """The scene host simulates wildlife for everyone in that scene (earliest arrival wins)."""
    hosts = {}
    for mid, pr in sorted(st.presence.items(), key=lambda kv: kv[1]["since"]):
        if st.now() - pr["t"] < PRESENCE_TTL and pr["scene"] not in hosts:
            hosts[pr["scene"]] = mid
    return hosts


def _in_walk(scene, x, y):
    s = C.SCENES[scene]
    if not C.point_in_poly(x, y, s["walk"]):
        return False
    return not any(C.point_in_poly(x, y, ob) for ob in s["obstacles"])


# =================================================================== views

def player_view(st, member):
    from .workshop import condition

    p = player(st, member["id"])
    levels = {k: _level(v) for k, v in p["xp"].items()}
    titles = []
    for skill, lv in sorted(levels.items(), key=lambda kv: -kv[1]):
        tier = 2 if lv >= 6 else 1 if lv >= 4 else 0 if lv >= 2 else -1
        if tier >= 0:
            titles.append(C.TITLES[skill][tier])
    return {
        **p, "levels": levels, "titles": titles[:2], "toolCondition": condition(p),
        "canTakeChest": bool(member["settings"].get("chest_take", True)),
    }


def world_view(st, w, known=None):
    from . import build as B
    from . import farming as F
    known = known or {}
    surfaces = {}
    for sid, s in w["surfaces"].items():
        entry = {"v": s["v"], "done": s["done"], "frac": round(s["left"] / max(1, s["init"]), 4)}
        if known.get(sid) != s["v"]:
            entry["cells"] = s["cells"]
        surfaces[sid] = entry
    return {
        "rev": w["rev"], "surfaces": surfaces, "objects": w["objects"], "nodes": w["nodes"],
        "placed": w["placed"], "creatures": {cid: {k: v for k, v in c.items() if k != "care"}
                                             for cid, c in w["creatures"].items()}, "found": w["found"],
        "companionCare": Care.view(st, w),
        "time": planet_time(st, w), "farming": F.view(w),
        "trades": [t for t in w.get("trades", []) if t["status"] == "open"],
        "contracts": [c for c in w.get("contracts", []) if c["status"] == "open"],
        "chest": w.get("chest", {}), "chestLog": w.get("chestLog", [])[-8:],
        **B.view(st, w),
    }


def live_view(st, member):
    """Fast-changing state: other colonists, creature positions, scene hosts, recent commands."""
    now = st.now()
    w = world(st)
    me = player(st, member["id"])
    others = []
    for mid, pr in st.presence.items():
        if mid == member["id"] or now - pr["t"] > PRESENCE_TTL:
            continue
        o = {"id": mid, **{k: pr.get(k) for k in
                           ("scene", "x", "y", "facing", "moving", "slow", "tool", "act", "tx", "ty", "th", "yaw",
                            "vx", "vy", "path", "at", "name", "appearance", "offer")}}
        if pr["scene"] == me["scene"]:
            rel = player(st, mid)["rel"]
            o["rel"] = {cid: {k: r.get(k) for k in ("trust", "food", "chase", "cmd")}
                        for cid, r in rel.items()
                        if w["creatures"].get(cid, {}).get("scene") == me["scene"]}
        others.append(o)
    creatures = {cid: c for cid, c in st.creature_live.items() if now - c.get("at", 0) < 3}
    care = Care.view(st, w)
    for cid, status in care.items():
        if status["napping"] and cid in creatures:
            x, y = status["position"]
            creatures[cid] = {**creatures[cid], "x": x, "y": y, "vx": 0.0, "vy": 0.0, "beh": "sleep", "why": "shelter"}
    cmds = [{"cid": cid, "by": mid, "cmd": c["cmd"], "t": c["t"]}
            for (mid, cid), c in st.__dict__.get("commands", {}).items() if now - c["t"] < 12]
    return {"others": others, "creatures": creatures, "hosts": _hosts(st), "time": planet_time(st, w),
            "companionCare": care,
            "rev": w["rev"], "cmds": cmds, "now": now}


# =================================================================== actions

def enter(st, member):
    require_play(st, member)
    w = world(st)
    p = player(st, member["id"])
    if p["scene"] not in C.SCENES:
        p["scene"] = "homestead"
    if not _in_walk(p["scene"], p["x"], p["y"]):
        p["x"], p["y"] = C.SCENES[p["scene"]]["spawn"]
    st.presence[member["id"]] = {"scene": p["scene"], "x": p["x"], "y": p["y"], "facing": p.get("facing", 1),
                                 "moving": False, "tool": "hand", "act": None, "t": st.now(),
                                 "since": st.now(), "name": member["name"], "appearance": p["appearance"]}
    _spawn_wild(st, w)
    save_world(st, w, bump=False)
    return {"world": world_view(st, w), "player": player_view(st, member), "live": live_view(st, member)}


MAX_NET_SPEED = 400.0


def _speed(v):
    """A reported velocity component, clamped to something a walker could do."""
    f = _num(v)
    return None if f is None else max(-MAX_NET_SPEED, min(MAX_NET_SPEED, f))


def _sent_at(st, at):
    """When the sender measured what it's reporting, on the server's clock; the server's own time if that's implausible."""
    now = st.now()
    f = _num(at)
    return round(f, 3) if f is not None and now - 3.0 <= f <= now + 0.5 else now


def _route(path, size):
    """The next few points of a walker's route, clamped to the scene, for other screens to follow."""
    if not isinstance(path, list):
        return None
    out = []
    for q in path[:6]:
        if not isinstance(q, (list, tuple)) or len(q) != 2:
            return None
        x, y = _num(q[0]), _num(q[1])
        if x is None or y is None:
            return None
        out.append([max(0.0, min(float(size[0]), x)), max(0.0, min(float(size[1]), y))])
    return out or None


def _num(v):
    """A finite float rounded for the wire, or None."""
    try:
        f = float(v)
    except (TypeError, ValueError):
        return None
    return round(f, 2) if math.isfinite(f) else None


def pos(st, member, data):
    """Live position update. Cheap: memory only, persisted with heartbeats."""
    require_play(st, member)
    p = player(st, member["id"])
    x, y = float(data.get("x", p["x"])), float(data.get("y", p["y"]))
    size = C.SCENES[p["scene"]].get("size", [1000, 620])
    x, y = max(0.0, min(float(size[0]), x)), max(0.0, min(float(size[1]), y))
    pr = st.presence.get(member["id"])
    if not pr or pr["scene"] != p["scene"]:
        pr = {"since": st.now()}
    tool = data.get("tool") if data.get("tool") in p["tools"] or data.get("tool") == "comb" else "hand"
    pr.update({"scene": p["scene"], "x": x, "y": y, "facing": 1 if data.get("facing", 1) >= 0 else -1,
               "moving": bool(data.get("moving")), "slow": bool(data.get("slow")), "tool": tool,
               "act": data.get("act") if data.get("act") in (None, "scrub", "gather", "offer", "pump", "wave") else None,
               "tx": _num(data.get("tx")), "ty": _num(data.get("ty")), "th": _num(data.get("th")),
               "yaw": _num(data.get("yaw")), "t": st.now(), "name": member["name"],
               "vx": _speed(data.get("vx")), "vy": _speed(data.get("vy")), "path": _route(data.get("path"), size),
               "at": _sent_at(st, data.get("at")),
               "appearance": p["appearance"]})
    offer = st.offers.get(member["id"])
    pr["offer"] = {k: offer[k] for k in ("cid", "mode", "x", "y")} if offer and offer["until"] > st.now() else None
    st.presence[member["id"]] = pr
    p["x"], p["y"], p["facing"] = x, y, pr["facing"]
    # Patient observation builds familiarity and early trust.
    if not pr["moving"]:
        _observe_nearby(st, member, p)


def persist_position(st, member):
    p = player(st, member["id"])
    save_player(st, member["id"], p)
    w = world(st)
    active_t = world_clock(st, w)
    for cid, live in st.creature_live.items():
        c = w["creatures"].get(cid)
        if c and st.now() - live.get("at", 0) < 3 and c["scene"] == live.get("scene") and not Care.nap_position(c, active_t):
            c["x"], c["y"] = live["x"], live["y"]
    _spawn_wild(st, w)
    save_world(st, w, bump=False)


def leave(st, member):
    p = player(st, member["id"])
    save_player(st, member["id"], p)
    st.presence.pop(member["id"], None)
    st.offers.pop(member["id"], None)


def travel(st, member, exit_id):
    require_play(st, member)
    ex = next((e for e in C.EXITS if e["id"] == exit_id), None)
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if not ex or ex["scene"] != p["scene"]:
        raise ActionError("You can't go that way from here.")
    x0, y0, x1, y1 = ex["rect"]
    cx, cy = max(x0, min(x1, p["x"])), max(y0, min(y1, p["y"]))
    if math.hypot(cx - p["x"], cy - p["y"]) > 90:
        raise ActionError("Walk a little closer first.")
    w = world(st)
    old = p["scene"]
    p["scene"], (p["x"], p["y"]) = ex["to"], ex["arrive"]
    st.presence[member["id"]] = {**st.presence.get(member["id"], {}), "scene": p["scene"], "x": p["x"],
                                 "y": p["y"], "since": st.now(), "t": st.now(), "moving": False,
                                 "name": member["name"], "appearance": p["appearance"]}
    st.offers.pop(member["id"], None)
    # Companions told to follow come along.
    followers = []
    world_clock(st, w)
    for cid, c in w["creatures"].items():
        if c["owner"] == member["id"] and c["cmd"] == "follow" and c["scene"] == old:
            Care.wake(w, c)
            c["scene"] = ex["to"]
            c["x"], c["y"] = ex["arrive"][0] + 40, ex["arrive"][1] - 8
            st.creature_live.pop(cid, None)
            followers.append(c["name"])
    if ex["to"] not in p["visited"]:
        p["visited"].append(ex["to"])
        gain(p, "exploration", 6, "visit:" + ex["to"])
        if ex["to"] == "fernwild":
            _find(st, w, member, "fernwild", f"{member['name']} walked into the Fernwild for the first time.")
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"scene": p["scene"], "x": p["x"], "y": p["y"], "followers": followers}


# ---------------------------------------------------------------- cleaning

def _surface_bytes(w, sid):
    return C.decode_cells(w["surfaces"][sid]["cells"])


def _workshop_open(w):
    return w["objects"]["sideboard"]["stage"] == "workshop"


def clean(st, member, data):
    from .workshop import wear

    require_play(st, member)
    sid = data.get("sid")
    tool = data.get("tool")
    spec = C.SURFACES.get(sid)
    if not spec:
        raise ActionError("Unknown surface.")
    w = world(st)
    p = player(st, member["id"])
    scene = spec["scene"]
    if scene == "workshop":
        if p["scene"] != "interior" or not _workshop_open(w):
            raise ActionError("The workshop isn't open.")
        if spec["stage"] == 3 and not w["objects"]["sideboard"]["finish"]:
            raise ActionError("Choose a finish first.")
    elif scene != p["scene"]:
        raise ActionError("That isn't here.")
    if tool != "finish" and tool not in p["tools"]:
        raise ActionError("You don't have that tool.")
    s = w["surfaces"][sid]
    if s["done"]:
        return {"done": True}
    power = C.TOOL_POWER[spec["grime"]].get(tool, 0)
    if power <= 0:
        return {"removed": 0}
    cells = _surface_bytes(w, sid)
    under = None
    if spec.get("under") and not w["surfaces"][spec["under"]]["done"]:
        under = _surface_bytes(w, spec["under"])
    removed = 0
    updates = data.get("cells") or []
    if len(updates) > 1200:
        raise ActionError("Too many changes at once.")
    for item in updates:
        try:
            i, v = int(item[0]), int(item[1])
        except (TypeError, ValueError, IndexError):
            continue
        if not 0 <= i < len(cells) or v >= cells[i]:
            continue
        if under is not None and under[i] > 40:
            continue        # work the top layer first
        v = max(0, v)
        removed += cells[i] - v
        cells[i] = v
    if not removed:
        return {"removed": 0}
    wear(p, tool, removed)
    s["cells"] = C.encode_cells(cells)
    s["left"] = sum(cells)
    s["v"] += 1
    by = s["by"]
    by[str(member["id"])] = by.get(str(member["id"]), 0) + removed
    if data.get("before") and "before" not in s and len(data["before"]) < 90_000:
        s["before"] = data["before"]
    leveled = gain(p, "restoration", removed / 255 * 0.12, "clean")
    result = {"removed": removed, "leveled": leveled}
    if s["left"] <= s["init"] * C.DONE_FRACTION:
        s["done"] = True
        result["completed"] = _complete_surface(st, w, member, sid)
    if sid == "floor_dust" and not w["objects"]["floorboard"]["revealed"]:
        _check_floorboard(st, w, member, cells)
    save_player(st, member["id"], p)
    save_world(st, w)
    return result


def _complete_surface(st, w, member, sid):
    spec = C.SURFACES[sid]
    s = w["surfaces"][sid]
    helpers = [st.member(int(m)) for m, amt in sorted(s["by"].items(), key=lambda kv: -kv[1])
               if amt > s["init"] * 0.05]
    names = [m["name"] for m in helpers if m]
    who = _names(names) or member["name"]
    text = f"{who} cleaned the {spec['label']}."
    effect = None
    objs = w["objects"]
    if sid == "solar_dust":
        objs["solar"]["powered"] = True
        text = f"{who} cleaned the solar panels. Power flows to the homestead again."
        effect = "power"
    elif sid == "pump_rust":
        text = f"{who} scraped the corrosion off the water pump. It's ready for repair."
    elif sid == "bench_grime":
        text = f"{who} scrubbed the old workbench clean. It needs a little wood to fix the legs."
    elif sid == "sideboard_dust":
        objs["sideboard"]["stage"] = "workshop"
        text = f"{who} dusted off the old sideboard. Underneath is good wood under tired varnish."
        effect = "workshop"
    elif sid == "sb_raw":
        objs["sideboard"]["stage"] = "restored"
        fin = objs["sideboard"]["finish"] or "natural"
        text = f"{who} restored the old sideboard with a {fin} finish."
        effect = "restored"
        _find(st, w, member, "carving", "Inside the sideboard drawer: carved names, “M., T., Ada & Kofi Okafor, Year 1”.")
        _find(st, w, member, "okafor3", f"{member['name']} found a logbook page tucked in the sideboard drawer.")
    elif sid in C.SURFACE_MILESTONES:
        text = f"{who}: {C.SURFACE_MILESTONES[sid]}"
    elif spec["scene"] == "workshop":
        text = None
    if text:
        data = {"surface": sid}
        if s.get("before"):
            data["before"] = s.pop("before")
        st.log(member["id"], "restoration", text, data)
        s["event"] = st.one("SELECT MAX(id) AS id FROM events")["id"]
    return {"sid": sid, "effect": effect, "text": text}


def snapshot(st, member, sid, image):
    """Attach the 'after' picture to a surface's completion entry in the chronicle."""
    w = world(st)
    s = w["surfaces"].get(sid)
    if not s or not s.get("event") or not isinstance(image, str) or len(image) > 90_000:
        return
    row = st.one("SELECT data FROM events WHERE id=?", (s["event"],))
    if row:
        data = json.loads(row["data"])
        if "after" not in data:
            data["after"] = image
            st.run("UPDATE events SET data=? WHERE id=?", (json.dumps(data), s["event"]))


def _check_floorboard(st, w, member, cells):
    x0, y0, wd, ht, cs = C.surface_grid("floor_dust")
    fx, fy = C.OBJECTS["floorboard"]["pos"]
    total = left = 0
    for j in range(ht):
        for i in range(wd):
            x, y = x0 + (i + 0.5) * cs, y0 + (j + 0.5) * cs
            if math.hypot(x - fx, y - fy) < 46:
                init = 1
                total += init
                left += 1 if cells[j * wd + i] > 60 else 0
    if total and left / total < 0.2:
        w["objects"]["floorboard"]["revealed"] = True
        st.log(member["id"], "discovery", f"{member['name']} swept the corner and noticed a loose floorboard.")


def _names(names):
    if not names:
        return ""
    if len(names) == 1:
        return names[0]
    return ", ".join(names[:-1]) + " and " + names[-1]


def choose_finish(st, member, finish):
    require_play(st, member)
    w = world(st)
    if finish not in C.FINISHES:
        raise ActionError("Unknown finish.")
    sb = w["objects"]["sideboard"]
    if sb["stage"] != "workshop" or not w["surfaces"]["sb_varnish"]["done"]:
        raise ActionError("Strip the old varnish first.")
    sb["finish"] = finish
    save_world(st, w)


# --------------------------------------------------------- repair / gather

def repair(st, member, obj):
    require_play(st, member)
    spec = C.REPAIRS.get(obj)
    if not spec:
        raise ActionError("That can't be repaired.")
    w = world(st)
    p = _live_pos(st, member["id"], player(st, member["id"]))
    anchor = C.OBJECTS[obj]["anchor"]
    if p["scene"] != C.OBJECTS[obj]["scene"] or not _near(p, *anchor, 130):
        raise ActionError("Walk over to it first.")
    state = w["objects"][obj]
    if state.get("repaired") or state.get("restored"):
        raise ActionError("It's already working.")
    if not w["surfaces"][spec["surface"]]["done"]:
        raise ActionError(f"Clean the {C.SURFACES[spec['surface']]['label']} first.")
    from .economy import take_needs
    take_needs(st, w, member, p, spec["needs"])
    if obj == "pump":
        state["repaired"] = True
        text = f"{member['name']} repaired the water pump. Fresh water for scrubbing!"
    else:
        state["restored"] = True
        text = f"{member['name']} fixed the workbench. Crafting is open to everyone."
    gain(p, "crafting", 8, "repair:" + obj)
    gain(p, "restoration", 6, "repair:" + obj)
    st.log(member["id"], "restoration", text, {"object": obj})
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"text": text}


def node_ready(w, nid):
    taken = w["nodes"][nid]["taken"]
    return taken is None or w["clock"]["t"] - taken >= C.NODES[nid]["regrow"]


def gather(st, member, nid):
    require_play(st, member)
    node = C.NODES.get(nid)
    if not node:
        raise ActionError("Nothing to gather there.")
    w = world(st)
    world_clock(st, w)
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if p["scene"] != node["scene"] or not _near(p, *node["pos"], 120):
        raise ActionError("Walk over to it first.")
    if not node_ready(w, nid):
        raise ActionError("Nothing left here for now. It will grow back.")
    got = dict(node["gives"])
    find = None
    if nid == "salvage":
        w["objects"]["salvage"]["searches"] += 1
        n = w["objects"]["salvage"]["searches"]
        find = C.SALVAGE_FINDS.get(n)
        if find == "scraper":
            if "scraper" not in p["tools"]:
                p["tools"].append("scraper")
            st.log(member["id"], "discovery",
                   f"{member['name']} found an old paint scraper in the salvage. Still sharp!")
        elif find == "okafor2":
            _find(st, w, member, "okafor2", f"{member['name']} found a logbook page among the salvage.")
        elif find == "seedtin":
            _find(st, w, member, "seedtin", f"{member['name']} found the Okafors' old seed tin in the salvage.")
            got["seed"] = got.get("seed", 0) + 3
        # Anyone in the household who searches later also gets a scraper of their own.
        if "scraper" not in p["tools"] and n > 1:
            p["tools"].append("scraper")
    elif node["kind"] == "amberbush" and random.random() < 0.3:
        got["seed"] = 1
    for k, n in got.items():
        _inv_add(p, k, n)
    w["nodes"][nid]["taken"] = w["clock"]["t"]
    leveled = gain(p, node["skill"], 4, "gather:" + node["kind"])
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"got": got, "find": find, "leveled": leveled}


def open_floorboard(st, member):
    require_play(st, member)
    w = world(st)
    fb = w["objects"]["floorboard"]
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if p["scene"] != "interior" or not _near(p, *C.OBJECTS["floorboard"]["anchor"], 120):
        raise ActionError("Walk over to it first.")
    if not fb["revealed"]:
        raise ActionError("Nothing to open there.")
    if fb["opened"]:
        raise ActionError("Someone already opened it.")
    fb["opened"] = True
    _inv_add(p, "seed", 2)
    _find(st, w, member, "floorboard", f"{member['name']} pried up the loose floorboard and found a hiding place.")
    _find(st, w, member, "okafor1", f"{member['name']} found a page from the Okafor family's logbook.")
    gain(p, "exploration", 10, "find:floorboard")
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"got": {"seed": 2}}


# ------------------------------------------------------- crafting & placing

def craft(st, member, recipe, station=None):
    from .economy import take_needs
    from .workshop import at_station

    require_play(st, member)
    if not isinstance(recipe, str) or recipe not in C.RECIPES:
        raise ActionError("Unknown recipe.")
    r = C.RECIPES[recipe]
    w = world(st)
    p = at_station(st, member, w, r.get("station", "workbench"), station)
    take_needs(st, w, member, p, r["needs"])
    if recipe == "comb":
        if "comb" not in p["tools"]:
            p["tools"].append("comb")
    else:
        _inv_add(p, recipe, r.get("makes", 1))
    first = gain(p, "crafting", 7, "craft:" + recipe)
    crafted_before = p.setdefault("crafted", [])
    if recipe not in crafted_before:
        crafted_before.append(recipe)
        st.log(member["id"], "craft", f"{member['name']} crafted their first {C.ITEMS[recipe]['name'].lower()}.")
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"item": recipe, "leveled": first}


def _placed(w, pid):
    o = next((o for o in w["placed"] if o["id"] == pid), None)
    if not o:
        raise ActionError("That isn't there any more.")
    return o


def tend(st, member, pid, action, n=1):
    """Plant, harvest and stock placed objects."""
    from .farming import occupied

    require_play(st, member)
    w = world(st)
    world_clock(st, w)
    o = _placed(w, pid)
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if o["scene"] != p["scene"] or not _near(p, o["x"], o["y"], 120):
        raise ActionError("Walk over to it first.")
    result = {}
    if o["kind"] == "planter" and action == "plant":
        if occupied(o["data"]):
            raise ActionError("Something is already growing.")
        _inv_take(p, {"seed": 1})
        o["data"]["planted"] = w["clock"]["t"]
        o["data"]["by"] = member["id"]
        gain(p, "foraging", 3, "plant")
    elif o["kind"] == "planter" and action == "harvest":
        planted = o["data"].get("planted")
        if planted is None or w["clock"]["t"] - planted < GROW_TIME:
            raise ActionError("It isn't ripe yet.")
        got = {"amberfruit": 3}
        if random.random() < 0.5:
            got["seed"] = 1
        for k, v in got.items():
            _inv_add(p, k, v)
        o["data"]["planted"] = None
        if not p.get("harvested"):
            p["harvested"] = True
            st.log(member["id"], "craft", f"{member['name']} harvested the first homegrown amberfruit.")
        gain(p, "foraging", 6, "harvest")
        result["got"] = got
    elif o["kind"] == "feeder" and action == "stock":
        room = 10 - o["data"].get("stock", 0)
        if room <= 0:
            raise ActionError("The feeder is full.")
        n = min(max(1, int(n)), room, p["inv"].get("amberfruit", 0))
        if n <= 0:
            raise ActionError("You need amberfruit to stock the feeder.")
        _inv_take(p, {"amberfruit": n})
        o["data"]["stock"] = o["data"].get("stock", 0) + n
        gain(p, "husbandry", 2, "stock")
    else:
        raise ActionError("Nothing to do with that.")
    save_player(st, member["id"], p)
    save_world(st, w)
    return result


# =================================================================== creatures

def _creature(w, cid):
    c = w["creatures"].get(cid)
    if not c:
        raise ActionError("That creature isn't here.")
    return c


def _creature_pos(st, c, cid):
    live = st.creature_live.get(cid)
    if live and st.now() - live.get("at", 0) < 3 and live.get("scene") == c["scene"]:
        return live["x"], live["y"]
    return c["x"], c["y"]


def _observe_nearby(st, member, p):
    """Standing quietly near wildlife builds familiarity, then a little trust."""
    w = world(st)
    now = st.now()
    for cid, c in w["creatures"].items():
        if c["scene"] != p["scene"]:
            continue
        cx, cy = _creature_pos(st, c, cid)
        if math.hypot(cx - p["x"], cy - p["y"]) > 330:
            continue
        r = _rel(p, cid)
        dt = min(6.0, now - r["lastObs"]) if r["lastObs"] else 0.0
        r["lastObs"] = now
        if dt <= 0:
            continue
        r["fam"] = round(r["fam"] + dt, 1)
        if r["trust"] < C.OBSERVE_TRUST_CAP:
            r["trust"] = round(min(C.OBSERVE_TRUST_CAP, r["trust"] + dt * 0.2), 2)
        key = c["species"]
        if key not in p["seen"]:
            p["seen"][key] = now
            gain(p, "exploration", 8, "observe:" + key)
            gain(p, "husbandry", 4, "observe:" + key)
            with st.tx():
                _find(st, w, member, key, f"{member['name']} observed a wild sailback for the first time.")
                save_world(st, w)
                save_player(st, member["id"], p)


def offer(st, member, data):
    require_play(st, member)
    w = world(st)
    p = _live_pos(st, member["id"], player(st, member["id"]))
    cid = data.get("cid")
    c = _creature(w, cid)
    item = data.get("item", "amberfruit")
    if item not in C.SPECIES[c["species"]]["food"]:
        raise ActionError("Sailbacks won't eat that.")
    if p["inv"].get(item, 0) < 1:
        raise ActionError(f"You don't have any {C.ITEMS[item]['name'].lower()}.")
    mode = "toss" if data.get("mode") == "toss" else "hand"
    x, y = float(data.get("x", p["x"])), float(data.get("y", p["y"]))
    if mode == "toss":
        if math.hypot(x - p["x"], y - p["y"]) > 260 or not _in_walk(p["scene"], x, y):
            raise ActionError("Toss it somewhere closer.")
        _inv_take(p, {item: 1})
    else:
        x, y = p["x"], p["y"]
    old = st.offers.get(member["id"])
    if old and old["mode"] == "toss" and not old.get("eaten"):
        _inv_add(p, old["item"])          # pick the previous tossed fruit back up
    st.offers[member["id"]] = {"cid": cid, "mode": mode, "item": item, "x": x, "y": y,
                               "until": st.now() + (10 if mode == "hand" else 30)}
    save_player(st, member["id"], p)
    return {"mode": mode}


def cancel_offer(st, member):
    o = st.offers.pop(member["id"], None)
    if o and o["mode"] == "toss":
        p = player(st, member["id"])
        _inv_add(p, o["item"])
        save_player(st, member["id"], p)


def expire_offers(st):
    now = st.now()
    for mid, o in list(st.offers.items()):
        if o["until"] < now:
            st.offers.pop(mid, None)
            if o["mode"] == "toss":
                p = player(st, mid)
                _inv_add(p, o["item"])
                save_player(st, mid, p)


def publish(st, member, data):
    """The scene host shares creature positions and reports what they did."""
    require_play(st, member)
    p = player(st, member["id"])
    scene = p["scene"]
    if _hosts(st).get(scene) != member["id"]:
        return {"host": False}
    w = world(st)
    now = st.now()
    states = (data.get("states") or [])[:MAX_CREATURES]
    active_t = world_time(st, w) if states else w["clock"]["t"]
    for s in states:
        cid = s.get("id")
        c = w["creatures"].get(cid)
        if not c or c["scene"] != scene:
            continue
        dr = s.get("dr") if isinstance(s.get("dr"), list) else None
        nap = Care.nap_position(c, active_t)
        x, y = nap or (float(s.get("x", c["x"])), float(s.get("y", c["y"])))
        st.creature_live[cid] = {
            "scene": scene, "x": x, "y": y,
            "vx": 0.0 if nap else (_speed(s.get("vx")) or 0.0), "vy": 0.0 if nap else (_speed(s.get("vy")) or 0.0),
            "facing": 1 if (s.get("facing") or 1) >= 0 else -1,
            "beh": str(s.get("beh", ""))[:16], "mood": str(s.get("mood", ""))[:12],
            "why": str(s.get("why") or "")[:16] or None,
            "lookAt": s.get("lookAt") if isinstance(s.get("lookAt"), int) else None,
            "dr": [float(v) for v in dr[:4]] if dr else None, "at": now, "sent": _sent_at(st, data.get("at"))}
    results = []
    changed = False
    for ev in (data.get("events") or [])[:20]:
        r = _creature_event(st, w, scene, ev)
        if r:
            results.append(r)
            changed = True
    if changed:
        save_world(st, w)
    return {"host": True, "results": results}


def _creature_event(st, w, scene, ev):
    cid, kind = ev.get("cid"), ev.get("type")
    try:
        by = int(ev.get("by") or 0)
    except (TypeError, ValueError):
        return None
    c = w["creatures"].get(cid)
    if not c or c["scene"] != scene:
        return None
    now = st.now()
    if kind == "ate":
        if ev.get("mode") == "feeder":
            world_clock(st, w)
            if Care.use_feeder(st, w, c, cid, ev.get("pid")):
                return {"cid": cid, "type": "ate", "mode": "feeder"}
            return None
        offer = st.offers.get(by)
        if not offer or offer["cid"] != cid or offer["until"] < now - 2:
            return None
        member = st.member(by)
        if not member:
            return None
        p = player(st, by)
        r = _rel(p, cid)
        if offer["mode"] == "hand":
            if p["inv"].get(offer["item"], 0) < 1:
                st.offers.pop(by, None)
                return None
            _inv_take(p, {offer["item"]: 1})
            gainv = 12 / (1 + r["hand"] * 0.25)
            r["hand"] += 1
            r["trust"] = round(min(100.0, r["trust"] + gainv), 2)
            r["food"] = round(min(1.0, r["food"] + 0.2), 3)
            gain(p, "husbandry", 6, "handfeed")
            if r["hand"] == 1:
                st.log(by, "creature", f"A wild sailback ate amberfruit from {member['name']}'s hand.")
        else:
            gainv = 5 / (1 + r["toss"] * 0.3)
            r["toss"] += 1
            if r["trust"] < C.TOSS_TRUST_CAP:
                r["trust"] = round(min(C.TOSS_TRUST_CAP, r["trust"] + gainv), 2)
            r["food"] = round(min(1.0, r["food"] + 0.08), 3)
            gain(p, "husbandry", 3, "tossfeed")
        offer["eaten"] = True
        st.offers.pop(by, None)
        world_clock(st, w)
        Care.feed(w, c, Care.FRUIT_FILL * C.SPECIES[c["species"]]["food"][offer["item"]])
        save_player(st, by, p)
        return {"cid": cid, "type": "ate", "by": by, "trust": r["trust"],
                "canBond": c["owner"] is None and r["trust"] >= C.TRUST_BOND and r["hand"] >= C.BOND_HAND_FEEDS}
    if kind == "startled":
        pr = st.presence.get(by)
        if c["owner"] is not None or not pr or pr["scene"] != scene or not pr.get("moving") or pr.get("slow") is not False:
            return None
        p = player(st, by)
        r = _rel(p, cid)
        if now - r["lastStartle"] < 5:
            return None
        r["lastStartle"] = now
        r["startle"] += 1
        r["trust"] = round(max(0.0, r["trust"] - 3), 2)
        r["chase"] = round(min(1.0, r["chase"] + 0.12), 3)
        save_player(st, by, p)
        return {"cid": cid, "type": "startled", "by": by}
    if kind == "complied":
        cmd = st.__dict__.setdefault("commands", {}).get((by, cid))
        if cmd and now - cmd["t"] < 12 and cmd["cmd"] == ev.get("cmd"):
            cmd["complied"] = now
            return {"cid": cid, "type": "complied", "by": by, "cmd": cmd["cmd"]}
    return None


def bond(st, member, cid, name):
    require_play(st, member)
    w = world(st)
    c = _creature(w, cid)
    p = player(st, member["id"])
    r = _rel(p, cid)
    if c["owner"] is not None:
        raise ActionError("That sailback already has a companion.")
    if r["trust"] < C.TRUST_BOND or r["hand"] < C.BOND_HAND_FEEDS:
        raise ActionError("It doesn't trust you quite enough yet.")
    name = clean_text(name, 20, True, "A name")
    if any(o["name"] and o["name"].lower() == name.lower() for o in w["creatures"].values()):
        raise ActionError("Another creature already has that name.")
    c["owner"], c["name"], c["cmd"] = member["id"], name, "follow"
    c["bondedAt"] = st.now()
    Care.start(c, world_clock(st, w))
    gain(p, "husbandry", 20, "bond")
    st.log(member["id"], "creature", f"{member['name']} bonded with a wild sailback and named it {name}.",
           {"cid": cid, "markings": c["markings"]})
    from .build import shelter_done
    w["pendingWild"].append(w["clock"]["t"] + (NEW_WILD_DELAY // 2 if shelter_done(w) else NEW_WILD_DELAY))
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"name": name}


def _spawn_wild(st, w):
    t = w["clock"]["t"]
    due = [d for d in w.get("pendingWild", []) if d <= t]
    if not due or len(w["creatures"]) >= MAX_CREATURES:
        return
    w["pendingWild"] = [d for d in w["pendingWild"] if d > t]
    for _ in due:
        cid = f"sb{w['nextId']}"
        w["nextId"] += 1
        rnd = random.Random(cid)
        w["creatures"][cid] = {
            "species": "sailback", "markings": rnd.choice(MARKINGS),
            "traits": {"curiosity": round(rnd.uniform(0.45, 0.85), 2), "boldness": round(rnd.uniform(0.25, 0.85), 2),
                       "appetite": round(rnd.uniform(0.4, 0.8), 2)},
            "scene": "fernwild", "x": 940, "y": 240, "name": None, "owner": None, "cmd": None, "lastAte": 0}
        st.log(None, "discovery", "A new wild sailback wandered into the Fernwild.")
    w["rev"] += 1


def command(st, member, cid, cmd):
    require_play(st, member)
    w = world(st)
    c = _creature(w, cid)
    if c["owner"] != member["id"]:
        raise ActionError("Only its companion can give it commands.")
    if cmd not in C.COMMANDS:
        raise ActionError("Unknown command.")
    world_clock(st, w)
    Care.wake(w, c)
    if cmd in ("follow", "stay"):
        c["cmd"] = cmd
    st.__dict__.setdefault("commands", {})[(member["id"], cid)] = {"cmd": cmd, "t": st.now()}
    save_world(st, w)
    return {"cmd": cmd}


def praise(st, member, cid, treat=False):
    """Reward a behaviour right after it happens. Training changes habits, not just a number."""
    require_play(st, member)
    w = world(st)
    c = _creature(w, cid)
    p = player(st, member["id"])
    r = _rel(p, cid)
    cmd = st.__dict__.setdefault("commands", {}).get((member["id"], cid))
    if treat:
        _inv_take(p, {"amberfruit": 1})
        world_clock(st, w)
        Care.feed(w, c, Care.FRUIT_FILL)
    learned = None
    if cmd and cmd.get("complied") and st.now() - cmd["complied"] < 8 and not cmd.get("rewarded"):
        step = 0.16 if treat else 0.09
        old = r["cmd"][cmd["cmd"]]
        r["cmd"][cmd["cmd"]] = round(min(1.0, old + step * (1.1 - old)), 3)
        cmd["rewarded"] = True
        learned = cmd["cmd"]
        gain(p, "husbandry", 5 if treat else 3, "train:" + cmd["cmd"])
        if old < 0.5 <= r["cmd"][cmd["cmd"]]:
            st.log(member["id"], "creature", f"{c['name'] or 'The sailback'} has learned “{cmd['cmd']}” from {member['name']}.")
    r["trust"] = round(min(100.0, r["trust"] + (1.5 if treat else 0.5)), 2)
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"learned": learned, "strength": r["cmd"].get(learned) if learned else None}


def groom(st, member, cid):
    require_play(st, member)
    w = world(st)
    c = _creature(w, cid)
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if "comb" not in p["tools"]:
        raise ActionError("Craft a grooming comb first.")
    r = _rel(p, cid)
    if r["trust"] < 40:
        raise ActionError("It won't let you that close yet.")
    if c["scene"] != p["scene"]:
        raise ActionError("It isn't here.")
    cx, cy = _creature_pos(st, c, cid)
    if math.hypot(cx - p["x"], cy - p["y"]) > 140:
        raise ActionError("Get a little closer.")
    if st.now() - r["lastGroom"] < 8:
        return {"trust": r["trust"]}
    r["lastGroom"] = st.now()
    r["trust"] = round(min(100.0, r["trust"] + 2.5), 2)
    gain(p, "husbandry", 3, "groom")
    save_player(st, member["id"], p)
    return {"trust": r["trust"]}


def discover_glowmoths(st, member):
    require_play(st, member)
    w = world(st)
    world_clock(st, w)
    p = player(st, member["id"])
    if p["scene"] != "fernwild" or not is_night(w["clock"]["t"] + 5):
        raise ActionError("Glowmoths only come out after dark in the Fernwild.")
    if "glowmoth" not in p["seen"]:
        p["seen"]["glowmoth"] = st.now()
        gain(p, "exploration", 10, "observe:glowmoth")
        _find(st, w, member, "glowmoth", f"{member['name']} watched glowmoths dance in the Fernwild at night.")
        save_player(st, member["id"], p)
        save_world(st, w)
    return {"ok": True}


def debug(st, member, data):
    """Test-only shortcuts, enabled with STARSTEAD_DEBUG=1."""
    w = world(st)
    p = player(st, member["id"])
    for k, v in (data.get("give") or {}).items():
        if k in C.ITEMS:
            _inv_add(p, k, int(v))
    for t in data.get("tools") or []:
        if t not in p["tools"]:
            p["tools"].append(t)
    for cid, trust in (data.get("trust") or {}).items():
        r = _rel(p, cid)
        r["trust"] = float(trust)
        r["hand"] = max(r["hand"], int(data.get("hand", r["hand"])))
    if "clock" in data:
        w["clock"]["t"] = float(data["clock"])
    for cid, spec in (data.get("creatures") or {}).items():
        if cid in w["creatures"]:
            w["creatures"][cid].update({k: v for k, v in spec.items() if k in ("scene", "x", "y", "owner", "name", "cmd")})
    if data.get("objects"):
        for k, v in data["objects"].items():
            w["objects"].setdefault(k, {}).update(v)
    for sid, spec in (data.get("sites") or {}).items():
        site = next((x for x in w.get("sites", []) if x["id"] == sid), None)
        if site:
            site.update({k: v for k, v in spec.items() if k in ("status", "stage", "work", "got", "data")})
    if "theme" in data:
        w["theme"] = data["theme"]
    for sid in data.get("clean") or []:
        s = w["surfaces"][sid]
        cells = C.decode_cells(s["cells"])
        cells = bytes(len(cells))
        s["cells"], s["left"], s["done"], s["v"] = C.encode_cells(cells), 0, True, s["v"] + 1
        _complete_surface(st, w, member, sid)
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"ok": True}


# =================================================================== journal

def note(st, member, text):
    p = player(st, member["id"])
    text = clean_text(text, 500, True, "A note")
    p["notes"].insert(0, {"ts": st.now(), "text": text})
    del p["notes"][50:]
    save_player(st, member["id"], p)


def appearance(st, member, data):
    p = player(st, member["id"])
    look = dict(p["appearance"])
    for key, options in C.APPEARANCE_OPTIONS.items():
        if data.get(key) in options:
            look[key] = data[key]
    for key in C.APPEARANCE_SLIDERS:
        value = data.get(key)
        if type(value) is int and 0 <= value <= 100:
            look[key] = value
    cos = data.get("cosmetic", look.get("cosmetic", ""))
    from .chores import optional_completed
    done = optional_completed(st, member["id"])
    allowed = {c["id"] for c in C.COSMETICS if done >= c["needs"]}
    look["cosmetic"] = cos if cos in allowed else ""
    p["appearance"] = look
    save_player(st, member["id"], p)


def choose_background(st, member, key):
    p = player(st, member["id"])
    if p.get("background"):
        raise ActionError("You've already chosen a background.")
    bg = C.BACKGROUNDS.get(key)
    if not bg:
        raise ActionError("Unknown background.")
    p["background"] = key
    for skill, xp in bg["xp"].items():
        p["xp"][skill] = p["xp"].get(skill, 0) + xp
    save_player(st, member["id"], p)
