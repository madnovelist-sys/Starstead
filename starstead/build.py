"""Building and decorating: placing, moving, rotating and painting things,
outbuildings raised in stages, landscaping, room themes and comfort,
saved layouts, approvals and undo.

Footprints are rectangles rotated about their centre, in the same frame the
3D view uses (a group at (x, 0, y) turned by ``rot`` about the vertical axis).
"""

import math
import random

from . import content as C
from . import farming as F
from .chores import require_play, world_clock
from .store import ActionError, clean_text
from .world import (_find, _in_walk, _inv_add, _inv_take, _live_pos, gain, player, save_player,
                    save_world, world)

LOG_KEEP = 40
WORK_GAP = 1.8          # seconds between two pieces of work by the same person
GREENHOUSE_GROW = 0.6   # fraction of the planter's growing time
REACH = 90              # how close you must be to a building's edge to work on it


# =================================================================== geometry

def _rot_pt(x, y, lx, lz, rot):
    c, s = math.cos(rot), math.sin(rot)
    return (x + lx * c + lz * s, y - lx * s + lz * c)


def rect(x, y, w, d, rot=0.0):
    hw, hd = w / 2, d / 2
    return [_rot_pt(x, y, lx, lz, rot) for lx, lz in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]


def _axes(poly):
    out = []
    for i in range(len(poly)):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % len(poly)]
        out.append((y1 - y2, x2 - x1))
    return out


def overlap(a, b, margin=0.0):
    """Separating-axis test for two convex polygons (margin > 0 keeps them that far apart)."""
    for ax, ay in _axes(a) + _axes(b):
        n = math.hypot(ax, ay) or 1.0
        ax, ay = ax / n, ay / n
        pa = [px * ax + py * ay for px, py in a]
        pb = [px * ax + py * ay for px, py in b]
        if max(pa) + margin <= min(pb) or max(pb) + margin <= min(pa):
            return False
    return True


def _dist_pt_poly(px, py, poly):
    if C.point_in_poly(px, py, poly):
        return 0.0
    best = 1e9
    for i in range(len(poly)):
        x1, y1 = poly[i]
        x2, y2 = poly[(i + 1) % len(poly)]
        dx, dy = x2 - x1, y2 - y1
        t = max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / ((dx * dx + dy * dy) or 1.0)))
        best = min(best, math.hypot(px - x1 - t * dx, py - y1 - t * dy))
    return best


def footprint(kind):
    f = C.FOOTPRINTS.get(kind, [30, 30])
    return f[0], f[1], len(f) > 2 and f[2] == "flat"


def item_poly(o):
    w, d, _ = footprint(o["kind"])
    return rect(o["x"], o["y"], w, d, o.get("rot", 0.0))


def site_poly(s):
    w, d = C.BLUEPRINTS[s["bp"]]["size"]
    return rect(s["x"], s["y"], w, d, s.get("rot", 0.0))


def _inside_area(scene, poly):
    sc = C.SCENES[scene]
    room = sc.get("room")
    if room:
        return all(room["x0"] <= x <= room["x1"] and room["z0"] <= y <= room["z1"] for x, y in poly)
    return all(C.point_in_poly(x, y, sc["walk"]) for x, y in poly)


def _keep_clear(scene):
    """Spots that must stay reachable: where people stand to use things, and doorways."""
    spots = [(e["anchor"][0], e["anchor"][1], 52) for e in C.EXITS if e["scene"] == scene]
    spots += [(o["anchor"][0], o["anchor"][1], 30) for o in C.OBJECTS.values() if o["scene"] == scene]
    spots += [(n["pos"][0], n["pos"][1], 30) for n in C.NODES.values() if n["scene"] == scene]
    return spots


def _overlaps_plot(w, scene, poly):
    size = C.GROUND_CELL
    return scene == "homestead" and any(overlap(poly, rect(*F.plot_coords(int(cell)), size, size))
                                        for cell in w.get("plots", {}))


def check_spot(w, scene, poly, flat=False, ignore=(), is_site=False):
    """Why a footprint can't go here, or None if it can."""
    if not _inside_area(scene, poly):
        return "There's no room there."
    if _overlaps_plot(w, scene, poly):
        return "Keep the garden square clear."
    sc = C.SCENES[scene]
    for ob in sc["obstacles"]:
        if overlap(poly, ob, 2):
            return "Something is already there."
    for x, y, r in _keep_clear(scene):
        if _dist_pt_poly(x, y, poly) < r and not (flat and r < 52):
            return "Keep that spot clear so people can reach it."
    for s in w.get("sites", []):
        if s["id"] in ignore or s["scene"] != scene:
            continue
        if overlap(poly, site_poly(s), 10 if is_site else 2):
            return "That's where a building goes."
    if not is_site:
        for o in w["placed"]:
            if o["id"] in ignore or o["scene"] != scene:
                continue
            ow, od, oflat = footprint(o["kind"])
            if flat != oflat:
                continue          # rugs sit under things
            if overlap(poly, item_poly(o), 1):
                return "Too close to something else."
    else:
        for o in w["placed"]:
            if o["scene"] == scene and overlap(poly, item_poly(o), 6):
                return "Move the things in the way first."
    return None


# =================================================================== state & permissions

def ensure(w):
    """Fill in fields that older saves don't have yet."""
    changed = False
    for o in w["placed"]:
        if "rot" not in o:
            o["rot"], o["color"], o["share"] = 0.0, None, "owner"
            changed = True
    for k, v in (("sites", []), ("buildLog", []), ("ground", {}), ("theme", "homestead")):
        if k not in w:
            w[k] = v
            changed = True
    return changed


def can_build(st, member):
    return st.is_admin(member) or member["settings"].get("build", True)


def _need_build(st, member):
    if not can_build(st, member):
        raise ActionError("Ask an administrator about building and rearranging.", 403)


def can_edit(st, member, o):
    if st.is_admin(member) or o["owner"] == member["id"]:
        return True
    return o.get("share") == "family" and can_build(st, member)


def _need_edit(st, member, o):
    if not can_edit(st, member, o):
        raise ActionError("That belongs to someone else. They can share it with the family.", 403)


def _placed(w, pid):
    o = next((o for o in w["placed"] if o["id"] == pid), None)
    if not o:
        raise ActionError("That isn't there any more.")
    return o


def _site(w, sid):
    s = next((s for s in w.get("sites", []) if s["id"] == sid), None)
    if not s:
        raise ActionError("That building isn't there any more.")
    return s


def _rot(v):
    try:
        v = float(v or 0)
    except (TypeError, ValueError):
        v = 0.0
    return round(math.atan2(math.sin(v), math.cos(v)), 3)


def _xy(x, y):
    try:
        return round(float(x), 1), round(float(y), 1)
    except (TypeError, ValueError):
        raise ActionError("Where?")


def _log(st, w, member, op, label, **data):
    log = w.setdefault("buildLog", [])
    entry = {"id": w["nextId"], "ts": st.now(), "by": member["id"], "op": op, "label": label, "undone": False, **data}
    w["nextId"] += 1
    log.append(entry)
    w["buildLog"] = log[-LOG_KEEP:]
    return entry


def _owner_player(st, o, fallback):
    oid = o["owner"] if st.member(o["owner"]) else fallback
    return oid, player(st, oid)


def _name(kind):
    return C.ITEMS.get(kind, {}).get("name", kind).lower()


# =================================================================== placing things

def place(st, member, item, x, y, rot=0.0):
    require_play(st, member)
    _need_build(st, member)
    if not C.ITEMS.get(item, {}).get("placeable"):
        raise ActionError("That can't be placed.")
    w = world(st)
    ensure(w)
    p = player(st, member["id"])
    if p["inv"].get(item, 0) < 1:
        raise ActionError("You don't have one to place.")
    scene = p["scene"]
    if scene == "fernwild":
        raise ActionError("Keep the Fernwild wild. Build at the homestead or in the cottage.")
    allowed = C.PLACE_SCENES.get(item)
    if allowed and scene not in allowed:
        raise ActionError("That belongs indoors." if allowed == ["interior"] else "That belongs outdoors.")
    x, y = _xy(x, y)
    rot = _rot(rot)
    wd, dp, flat = footprint(item)
    why = check_spot(w, scene, rect(x, y, wd, dp, rot), flat)
    if why:
        raise ActionError(why)
    if len(w["placed"]) >= 80:
        raise ActionError("The homestead is full for now.")
    _inv_take(p, {item: 1})
    oid = f"p{w['nextId']}"
    w["nextId"] += 1
    o = {"id": oid, "kind": item, "scene": scene, "x": x, "y": y, "rot": rot, "color": None,
         "share": "owner", "owner": member["id"], "data": {}}
    w["placed"].append(o)
    if item == "lantern" and not any(q["kind"] == "lantern" for q in w["placed"][:-1]):
        st.log(member["id"], "craft", f"{member['name']} hung the first lantern at the homestead.")
    _log(st, w, member, "place", f"placed a {_name(item)}", pid=oid)
    gain(p, "building", 2, "place")
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"id": oid}


def move(st, member, pid, x, y, rot=None):
    require_play(st, member)
    _need_build(st, member)
    w = world(st)
    ensure(w)
    o = _placed(w, pid)
    _need_edit(st, member, o)
    p = player(st, member["id"])
    if p["scene"] != o["scene"]:
        raise ActionError("Go to it first.")
    x, y = _xy(x, y)
    rot = o.get("rot", 0.0) if rot is None else _rot(rot)
    wd, dp, flat = footprint(o["kind"])
    why = check_spot(w, o["scene"], rect(x, y, wd, dp, rot), flat, ignore={pid})
    if why:
        raise ActionError(why)
    before = {"x": o["x"], "y": o["y"], "rot": o.get("rot", 0.0)}
    o["x"], o["y"], o["rot"] = x, y, rot
    _log(st, w, member, "move", f"moved a {_name(o['kind'])}", pid=pid, before=before)
    gain(p, "building", 1, "move")
    save_player(st, member["id"], p)
    save_world(st, w)


def paint(st, member, pid, color):
    require_play(st, member)
    _need_build(st, member)
    w = world(st)
    ensure(w)
    o = _placed(w, pid)
    _need_edit(st, member, o)
    if o["kind"] not in C.PAINTABLE:
        raise ActionError("That can't be painted.")
    if color is not None and color not in C.PAINT_COLORS:
        raise ActionError("Pick a colour.")
    if o.get("color") == color:
        return
    p = player(st, member["id"])
    if color is not None:
        if p["inv"].get("paint", 0) < 1:
            raise ActionError("You need paint. Make some at the workbench from amberfruit and fiber.")
        _inv_take(p, {"paint": 1})
    before = o.get("color")
    o["color"] = color
    _log(st, w, member, "paint", f"{'painted' if color else 'stripped back'} a {_name(o['kind'])}", pid=pid, before=before)
    gain(p, "building", 2, "paint")
    save_player(st, member["id"], p)
    save_world(st, w)


def share(st, member, pid, mode):
    require_play(st, member)
    w = world(st)
    ensure(w)
    o = _placed(w, pid)
    if o["owner"] != member["id"] and not st.is_admin(member):
        raise ActionError("Only the person who made it can change that.", 403)
    if mode not in ("owner", "family"):
        raise ActionError("Shared with whom?")
    o["share"] = mode
    save_world(st, w)


def pickup(st, member, pid):
    require_play(st, member)
    w = world(st)
    ensure(w)
    o = _placed(w, pid)
    if not can_edit(st, member, o):
        raise ActionError("Only the person who built it (or an administrator) can move it.", 403)
    owner_id, owner = _owner_player(st, o, member["id"])
    if o["kind"] == "planter" and F.occupied(o["data"]):
        raise ActionError("Harvest or wait for the planter first.")
    if o["kind"] == "stall" and o["data"].get("goods"):
        raise ActionError("Take the goods off the stall first.")
    if o["kind"] == "feeder" and o["data"].get("stock"):
        _inv_add(owner, "amberfruit", o["data"]["stock"])
        o["data"]["stock"] = 0
    w["placed"].remove(o)
    _inv_add(owner, o["kind"])
    _log(st, w, member, "pickup", f"picked up a {_name(o['kind'])}", item=dict(o))
    save_player(st, owner_id, owner)
    save_world(st, w)


# =================================================================== room themes & comfort

def theme(st, member, key):
    require_play(st, member)
    _need_build(st, member)
    if key not in C.THEMES:
        raise ActionError("Pick a theme.")
    w = world(st)
    ensure(w)
    p = player(st, member["id"])
    if p["scene"] != "interior":
        raise ActionError("Go inside the cottage first.")
    if w.get("theme", "homestead") == key:
        return
    if key != "homestead":
        need = dict(C.THEME_COST)
        for k, n in need.items():
            if p["inv"].get(k, 0) < n:
                raise ActionError(f"A new theme takes {n} paint.")
        _inv_take(p, need)
    before = w.get("theme", "homestead")
    w["theme"] = key
    _log(st, w, member, "theme", f"redecorated the cottage ({C.THEMES[key]['name']})", before=before)
    if key != "homestead" and not w["found"].get("theme"):
        _find(st, w, member, "theme", f"{member['name']} redecorated the cottage in the {C.THEMES[key]['name']} style.")
    gain(p, "building", 6, "theme")
    save_player(st, member["id"], p)
    save_world(st, w)


def comfort(w, scene="interior"):
    """How homely a room feels, and what it can be used for."""
    score = 0.0
    counts = {}
    colors = set()
    for o in w["placed"]:
        if o["scene"] != scene:
            continue
        n = counts.get(o["kind"], 0)
        counts[o["kind"]] = n + 1
        score += C.COMFORT.get(o["kind"], 0) / (2 ** n)
        if o.get("color"):
            colors.add(o["color"])
    if w.get("theme", "homestead") != "homestead":
        score += 2
    if len(colors) >= 3:
        score += 2
    dirty = sum(1 for sid, s in w["surfaces"].items()
                if C.SURFACES.get(sid, {}).get("scene") == scene and not s["done"])
    score -= dirty
    score = max(0.0, round(score, 1))
    tier = C.COMFORT_TIERS[0]
    for t in C.COMFORT_TIERS:
        if score >= t[0]:
            tier = t
    caps = set()
    if scene == "interior":
        caps.update(["Cooking", "Storage", "Shared storage"])
    for k in counts:
        if k in C.CAPABILITIES:
            caps.add(C.CAPABILITIES[k])
    return {"score": score, "tier": tier[1], "bonus": tier[2], "caps": sorted(caps), "dirty": dirty}


def rest(st, member, pid):
    require_play(st, member)
    w = world(st)
    o = _placed(w, pid)
    if o["kind"] != "bed":
        raise ActionError("Find a bed to rest in.")
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if p["scene"] != o["scene"] or _dist_pt_poly(p["x"], p["y"], item_poly(o)) > 60:
        raise ActionError("Walk over to the bed first.")
    r = p.get("rested") or {}
    if r.get("day") == st.day():
        raise ActionError("You've already rested today. Come back tomorrow.")
    cf = comfort(w, o["scene"])
    p["rested"] = {"day": st.day(), "bonus": cf["bonus"]}
    save_player(st, member["id"], p)
    return {"bonus": cf["bonus"], "tier": cf["tier"]}


# =================================================================== landscaping

def _grid(scene):
    sw, sh = C.SCENES[scene]["size"]
    return sw // C.GROUND_CELL, sh // C.GROUND_CELL


def ground_cells(w, scene):
    gw, gh = _grid(scene)
    g = w.setdefault("ground", {}).get(scene)
    if not g:
        return bytearray(gw * gh)
    cells = C.decode_cells(g["cells"])
    return cells if len(cells) == gw * gh else bytearray(gw * gh)


def _cell_ok(w, scene, i, j):
    cs = C.GROUND_CELL
    x, y = (i + 0.5) * cs, (j + 0.5) * cs
    if not _in_walk(scene, x, y):
        return False
    for s in w.get("sites", []):
        if s["scene"] == scene and C.point_in_poly(x, y, site_poly(s)):
            return False
    return True


def landscape(st, member, kind, cells):
    require_play(st, member)
    _need_build(st, member)
    try:
        kind = int(kind)
    except (TypeError, ValueError):
        raise ActionError("Pick a kind of ground.")
    if kind != 0 and kind not in C.GROUND:
        raise ActionError("Pick a kind of ground.")
    w = world(st)
    ensure(w)
    p = player(st, member["id"])
    scene = p["scene"]
    if scene != "homestead":
        raise ActionError("Landscaping is for the homestead grounds.")
    gw, gh = _grid(scene)
    grid = ground_cells(w, scene)
    if not isinstance(cells, list):
        raise ActionError("Where?")
    credit = p.setdefault("groundCredit", {})
    before = {}
    short = None
    for c in cells[:80]:
        try:
            idx = int(c)
        except (TypeError, ValueError):
            continue
        if idx < 0 or idx >= gw * gh or grid[idx] == kind:
            continue
        if str(idx) in w.get("plots", {}):
            continue
        i, j = idx % gw, idx // gw
        if not _cell_ok(w, scene, i, j):
            continue
        cost = C.GROUND[kind]["cost"] if kind else None
        if cost:
            item, per = cost
            key = str(kind)
            if credit.get(key, 0) <= 0:
                if p["inv"].get(item, 0) < 1:
                    short = C.ITEMS[item]["name"].lower()
                    break
                _inv_take(p, {item: 1})
                credit[key] = credit.get(key, 0) + per
            credit[key] -= 1
        before[str(idx)] = grid[idx]
        grid[idx] = kind
    if before:
        g = w["ground"].setdefault(scene, {"cells": "", "v": 0})
        g["cells"] = C.encode_cells(bytes(grid))
        g["v"] = g.get("v", 0) + 1
        label = "cleared some ground" if kind == 0 else f"laid {C.GROUND[kind]['name'].lower()}"
        last = w["buildLog"][-1] if w.get("buildLog") else None
        if (last and last["op"] == "ground" and last["by"] == member["id"] and last.get("kind") == kind
                and not last["undone"] and st.now() - last["ts"] < 12 and last.get("scene") == scene):
            for k, v in before.items():
                last["before"].setdefault(k, v)
            last["ts"] = st.now()
        else:
            _log(st, w, member, "ground", label, kind=kind, scene=scene, before=before)
        gain(p, "building", 1, "ground")
        save_player(st, member["id"], p)
        save_world(st, w)
    out = {"changed": len(before)}
    if short:
        out["short"] = short
    return out


# =================================================================== outbuildings

def plan(st, member, bp, x, y, rot=0.0):
    require_play(st, member)
    _need_build(st, member)
    spec = C.BLUEPRINTS.get(bp)
    if not spec:
        raise ActionError("Pick a blueprint.")
    w = world(st)
    ensure(w)
    p = player(st, member["id"])
    if p["scene"] != "homestead":
        raise ActionError("Outbuildings go on the homestead grounds.")
    if len([s for s in w["sites"] if s["status"] != "done"]) >= 3:
        raise ActionError("Finish one of the buildings you've started first.")
    x, y = _xy(x, y)
    rot = _rot(rot)
    wd, dp = spec["size"]
    why = check_spot(w, "homestead", rect(x, y, wd, dp, rot), is_site=True)
    if why:
        raise ActionError(why)
    approve = st.household()["settings"].get("approve_builds", True) and not st.is_admin(member)
    sid = f"s{w['nextId']}"
    w["nextId"] += 1
    s = {"id": sid, "bp": bp, "scene": "homestead", "x": x, "y": y, "rot": rot, "owner": member["id"],
         "status": "planned" if approve else "building", "stage": 0, "got": {}, "work": 0, "by": {},
         "given": {}, "data": {}, "ts": st.now()}
    w["sites"].append(s)
    if approve:
        st.log(member["id"], "build", f"{member['name']} drew up plans for a {spec['name'].lower()}. It's waiting for an administrator to approve.")
    else:
        st.log(member["id"], "build", f"{member['name']} marked out the ground for a {spec['name'].lower()}.")
    save_world(st, w)
    return {"id": sid, "planned": approve}


def approve(st, member, sid, yes=True):
    if not st.is_admin(member):
        raise ActionError("Only an administrator can approve plans.", 403)
    w = world(st)
    ensure(w)
    s = _site(w, sid)
    if s["status"] != "planned":
        raise ActionError("That plan has already been decided.")
    name = C.BLUEPRINTS[s["bp"]]["name"].lower()
    if yes:
        s["status"] = "building"
        s["approvedBy"] = member["id"]
        st.log(member["id"], "build", f"{member['name']} approved the plans for a {name}. Time to gather materials!")
    else:
        w["sites"].remove(s)
        st.log(member["id"], "build", f"{member['name']} set aside the plans for a {name}.")
    save_world(st, w)


def _near_site(st, member, s):
    p = _live_pos(st, member["id"], player(st, member["id"]))
    if p["scene"] != s["scene"] or _dist_pt_poly(p["x"], p["y"], site_poly(s)) > REACH:
        raise ActionError("Walk over to it first.")
    return p


def _stage(s):
    return C.BLUEPRINTS[s["bp"]]["stages"][s["stage"]]


def _stage_ready(s):
    return all(s["got"].get(k, 0) >= n for k, n in _stage(s)["needs"].items())


def give(st, member, sid, item, n=1):
    require_play(st, member)
    w = world(st)
    ensure(w)
    s = _site(w, sid)
    if s["status"] == "planned":
        raise ActionError("This plan is waiting for an administrator to approve it.")
    if s["status"] != "building":
        raise ActionError("It's already finished.")
    p = _near_site(st, member, s)
    need = _stage(s)["needs"].get(item, 0) - s["got"].get(item, 0)
    if need <= 0:
        raise ActionError("It doesn't need any more of that right now.")
    n = max(1, min(int(n or 1), need, p["inv"].get(item, 0)))
    if p["inv"].get(item, 0) < 1:
        raise ActionError(f"You don't have any {C.ITEMS[item]['name'].lower()}.")
    _inv_take(p, {item: n})
    s["got"][item] = s["got"].get(item, 0) + n
    mid = str(member["id"])
    s["given"].setdefault(mid, {})
    s["given"][mid][item] = s["given"][mid].get(item, 0) + n
    s["by"][mid] = s["by"].get(mid, 0) + n
    gain(p, "building", 2 * n, "give")
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"given": n, "ready": _stage_ready(s)}


def work(st, member, sid):
    require_play(st, member)
    w = world(st)
    ensure(w)
    s = _site(w, sid)
    if s["status"] == "planned":
        raise ActionError("This plan is waiting for an administrator to approve it.")
    if s["status"] != "building":
        raise ActionError("It's already finished.")
    p = _near_site(st, member, s)
    stage = _stage(s)
    if not _stage_ready(s):
        raise ActionError("Bring the materials for this stage first.")
    if stage.get("requires") == "pump" and not w["objects"]["pump"]["repaired"]:
        raise ActionError("The pump needs fixing before you can fill it.")
    now = st.now()
    if now - p.get("lastWork", 0) < WORK_GAP:
        raise ActionError("Steady on.")
    p["lastWork"] = now
    s["work"] += 1
    mid = str(member["id"])
    s["by"][mid] = s["by"].get(mid, 0) + 1
    gain(p, "building", 4, "work:" + s["bp"])
    out = {"stageDone": False, "done": False}
    if s["work"] >= stage["work"]:
        s["stage"] += 1
        s["work"] = 0
        s["got"] = {}
        out["stageDone"] = True
        spec = C.BLUEPRINTS[s["bp"]]
        if s["stage"] >= len(spec["stages"]):
            s["status"] = "done"
            s["doneAt"] = now
            if s["bp"] == "greenhouse":
                s["data"]["beds"] = [{"planted": None, "by": None} for _ in range(C.GREENHOUSE_BEDS)]
            if s["bp"] == "shed":
                s["data"]["store"] = {}
                s["data"]["access"] = "family"
            helpers = [st.member(int(k)) for k in s["by"]]
            names = [m["name"] for m in helpers if m]
            who = names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1] if names else member["name"]
            st.log(member["id"], "build", f"{who} finished building the {spec['name'].lower()}!", {"site": s["id"]})
            if not w["found"].get("firstbuild"):
                _find(st, w, member, "firstbuild", f"The family raised its first outbuilding: a {spec['name'].lower()}.")
            gain(p, "building", 12, "finish:" + s["bp"])
            out["done"] = True
    save_player(st, member["id"], p)
    save_world(st, w)
    return out


def _refund(st, s, factor=1.0, to_owner=False):
    if to_owner:
        oid = s["owner"] if st.member(s["owner"]) else None
        if oid is None:
            return
        p = player(st, oid)
        total = {}
        for g in s["given"].values():
            for k, n in g.items():
                total[k] = total.get(k, 0) + n
        for k, n in total.items():
            back = int(n * factor)
            if back:
                _inv_add(p, k, back)
        save_player(st, oid, p)
        return
    for mid, g in s["given"].items():
        if not st.member(int(mid)):
            continue
        p = player(st, int(mid))
        for k, n in g.items():
            _inv_add(p, k, n)
        save_player(st, int(mid), p)


def cancel(st, member, sid):
    w = world(st)
    ensure(w)
    s = _site(w, sid)
    if s["owner"] != member["id"] and not st.is_admin(member):
        raise ActionError("Only the person who planned it (or an administrator) can call it off.", 403)
    if s["status"] == "done":
        raise ActionError("It's finished. An administrator can take it down instead.")
    _refund(st, s)
    w["sites"].remove(s)
    st.log(member["id"], "build", f"{member['name']} called off the {C.BLUEPRINTS[s['bp']]['name'].lower()}. Materials went back to whoever gave them.")
    save_world(st, w)


def demolish(st, member, sid):
    require_play(st, member)
    w = world(st)
    ensure(w)
    s = _site(w, sid)
    if s["owner"] != member["id"] and not st.is_admin(member):
        raise ActionError("Only the person who planned it (or an administrator) can take it down.", 403)
    if s["status"] != "done":
        return cancel(st, member, sid)
    if any(F.occupied(b) for b in s["data"].get("beds", [])):
        raise ActionError("Harvest the beds first.")
    if s["data"].get("store"):
        oid = s["owner"] if st.member(s["owner"]) else member["id"]
        p = player(st, oid)
        for k, n in s["data"]["store"].items():
            _inv_add(p, k, n)
        save_player(st, oid, p)
    _refund(st, s, 0.5, to_owner=True)
    if s["bp"] == "shelter":
        from .creature_care import wake

        world_clock(st, w)
        for c in w["creatures"].values():
            if c.get("care", {}).get("napSite") == sid:
                wake(w, c)
    w["sites"].remove(s)
    st.log(member["id"], "build", f"{member['name']} took down the {C.BLUEPRINTS[s['bp']]['name'].lower()} and saved half the materials.")
    save_world(st, w)


def store(st, member, sid, mode, item, n=1):
    """The tool shed's shelves."""
    require_play(st, member)
    w = world(st)
    s = _site(w, sid)
    if s["bp"] != "shed" or s["status"] != "done":
        raise ActionError("That isn't a finished shed.")
    if s["data"].get("access") == "owner" and s["owner"] != member["id"]:
        raise ActionError("This shed is kept private.", 403)
    p = _near_site(st, member, s)
    box = s["data"].setdefault("store", {})
    n = max(1, int(n or 1))
    if item not in C.ITEMS or C.ITEMS[item].get("tool"):
        raise ActionError("That doesn't go on the shelves.")
    if mode == "put":
        if p["inv"].get(item, 0) < n:
            raise ActionError("You don't have that many.")
        if item not in box and len(box) >= C.SHED_SLOTS:
            raise ActionError("The shelves are full.")
        _inv_take(p, {item: n})
        box[item] = box.get(item, 0) + n
    elif mode == "take":
        if box.get(item, 0) < n:
            raise ActionError("There aren't that many.")
        box[item] -= n
        if not box[item]:
            del box[item]
        _inv_add(p, item, n)
    else:
        raise ActionError("Put or take?")
    save_player(st, member["id"], p)
    save_world(st, w)


def access(st, member, sid, mode):
    w = world(st)
    s = _site(w, sid)
    if s["owner"] != member["id"] and not st.is_admin(member):
        raise ActionError("Only the person who built it can change that.", 403)
    if mode not in ("owner", "family"):
        raise ActionError("Shared with whom?")
    s["data"]["access"] = mode
    save_world(st, w)


def bed(st, member, sid, idx, action):
    """Plant and harvest in the greenhouse beds."""
    require_play(st, member)
    w = world(st)
    world_clock(st, w)
    s = _site(w, sid)
    if s["bp"] != "greenhouse" or s["status"] != "done":
        raise ActionError("That isn't a finished greenhouse.")
    p = _near_site(st, member, s)
    b = F.bed_data(s, idx)
    from .world import GROW_TIME
    result = {}
    if action == "plant":
        if F.occupied(b):
            raise ActionError("Something is already growing there.")
        _inv_take(p, {"seed": 1})
        b["planted"], b["by"] = w["clock"]["t"], member["id"]
        gain(p, "foraging", 3, "plant")
    elif action == "harvest":
        if b.get("planted") is None or w["clock"]["t"] - b["planted"] < GROW_TIME * GREENHOUSE_GROW:
            raise ActionError("It isn't ripe yet.")
        got = {"amberfruit": 4}
        if random.random() < 0.6:
            got["seed"] = 1
        for k, v in got.items():
            _inv_add(p, k, v)
        b["planted"], b["by"] = None, None
        gain(p, "foraging", 6, "harvest")
        result["got"] = got
    else:
        raise ActionError("Plant or harvest?")
    save_player(st, member["id"], p)
    save_world(st, w)
    return result


def shelter_done(w):
    return any(s["bp"] == "shelter" and s["status"] == "done" for s in w.get("sites", []))


# =================================================================== undo

def undo(st, member, entry_id):
    require_play(st, member)
    w = world(st)
    ensure(w)
    e = next((e for e in w["buildLog"] if e["id"] == entry_id), None)
    if not e or e["undone"]:
        raise ActionError("Nothing to undo there.")
    if e["by"] != member["id"] and not st.is_admin(member):
        raise ActionError("Only an administrator can undo someone else's change.", 403)
    op = e["op"]
    if op == "place":
        o = next((o for o in w["placed"] if o["id"] == e["pid"]), None)
        if not o:
            raise ActionError("It has already been moved or picked up.")
        if o["kind"] == "planter" and F.occupied(o["data"]):
            raise ActionError("Something is growing in it now.")
        if o["kind"] == "stall" and o["data"].get("goods"):
            raise ActionError("There are goods on the stall.")
        w["placed"].remove(o)
        oid, owner = _owner_player(st, o, member["id"])
        _inv_add(owner, o["kind"])
        if o["kind"] == "feeder" and o["data"].get("stock"):
            _inv_add(owner, "amberfruit", o["data"]["stock"])
        save_player(st, oid, owner)
    elif op in ("move", "paint"):
        o = next((o for o in w["placed"] if o["id"] == e["pid"]), None)
        if not o:
            raise ActionError("It isn't there any more.")
        if op == "move":
            original = {**o, **e["before"]}
            if _overlaps_plot(w, o["scene"], item_poly(original)):
                raise ActionError("Keep the garden square clear.")
            o["x"], o["y"], o["rot"] = e["before"]["x"], e["before"]["y"], e["before"]["rot"]
        else:
            o["color"] = e["before"]
    elif op == "pickup":
        o = e["item"]
        oid = o["owner"] if st.member(o["owner"]) else member["id"]
        owner = player(st, oid)
        if owner["inv"].get(o["kind"], 0) < 1:
            raise ActionError("It has been used or given away since.")
        if any(q["id"] == o["id"] for q in w["placed"]):
            raise ActionError("It's already back.")
        if _overlaps_plot(w, o["scene"], item_poly(o)):
            raise ActionError("Keep the garden square clear.")
        _inv_take(owner, {o["kind"]: 1})
        restored = dict(o)
        restored["data"] = {}
        if o["kind"] == "planter" and "farm" in o["data"]:
            restored["data"]["farm"] = dict(o["data"]["farm"])
        w["placed"].append(restored)
        save_player(st, oid, owner)
    elif op == "theme":
        w["theme"] = e["before"]
    elif op == "ground":
        scene = e.get("scene", "homestead")
        grid = ground_cells(w, scene)
        for k, v in e["before"].items():
            if grid[int(k)] == e["kind"] and k not in w.get("plots", {}):
                grid[int(k)] = v
        g = w["ground"].setdefault(scene, {"cells": "", "v": 0})
        g["cells"] = C.encode_cells(bytes(grid))
        g["v"] = g.get("v", 0) + 1
    elif op == "layout":
        for b in e["before"]:
            o = next((o for o in w["placed"] if o["id"] == b["pid"]), None)
            if o:
                original = {**o, **b}
                if _overlaps_plot(w, o["scene"], item_poly(original)):
                    raise ActionError("Keep the garden square clear.")
                o["x"], o["y"], o["rot"] = b["x"], b["y"], b["rot"]
        for pid in e.get("placedIds", []):
            o = next((o for o in w["placed"] if o["id"] == pid), None)
            if o:
                if o["kind"] == "planter" and F.occupied(o["data"]):
                    raise ActionError("Something is growing in the planter now.")
                w["placed"].remove(o)
                oid, owner = _owner_player(st, o, member["id"])
                _inv_add(owner, o["kind"])
                save_player(st, oid, owner)
    else:
        raise ActionError("That can't be undone.")
    e["undone"] = True
    e["undoneBy"] = member["id"]
    save_world(st, w)


# =================================================================== saved layouts

def layout_save(st, member, name):
    require_play(st, member)
    name = clean_text(name, 40)
    if not name:
        raise ActionError("Give the layout a name.")
    w = world(st)
    ensure(w)
    p = player(st, member["id"])
    scene = p["scene"]
    items = [{"kind": o["kind"], "x": o["x"], "y": o["y"], "rot": o.get("rot", 0.0), "color": o.get("color")}
             for o in w["placed"] if o["scene"] == scene and can_edit(st, member, o)]
    if not items:
        raise ActionError("There's nothing of yours to save here yet.")
    layouts = p.setdefault("layouts", [])
    layouts = [l for l in layouts if not (l["name"] == name and l["scene"] == scene)]
    layouts.append({"name": name, "scene": scene, "items": items, "ts": st.now()})
    p["layouts"] = layouts[-6:]
    save_player(st, member["id"], p)
    return {"count": len(items)}


def layout_delete(st, member, idx):
    p = player(st, member["id"])
    layouts = p.get("layouts", [])
    try:
        layouts.pop(int(idx))
    except (TypeError, ValueError, IndexError):
        raise ActionError("Which layout?")
    save_player(st, member["id"], p)


def layout_apply(st, member, idx):
    require_play(st, member)
    _need_build(st, member)
    w = world(st)
    ensure(w)
    p = player(st, member["id"])
    try:
        lay = p.get("layouts", [])[int(idx)]
    except (TypeError, ValueError, IndexError):
        raise ActionError("Which layout?")
    scene = lay["scene"]
    if p["scene"] != scene:
        raise ActionError("Go to " + C.SCENES[scene]["name"].lower() + " first.")
    pool = [o for o in w["placed"] if o["scene"] == scene and can_edit(st, member, o)]
    assigned = []
    used = set()
    for ent in lay["items"]:
        cands = [o for o in pool if o["kind"] == ent["kind"] and o["id"] not in used]
        if cands:
            o = min(cands, key=lambda o: math.hypot(o["x"] - ent["x"], o["y"] - ent["y"]))
            used.add(o["id"])
            assigned.append((ent, o))
        else:
            assigned.append((ent, None))
    before = [{"pid": o["id"], "x": o["x"], "y": o["y"], "rot": o.get("rot", 0.0)} for _, o in assigned if o]
    moving = {o["id"]: o for _, o in assigned if o}
    # lift everything that moves, then set each down in turn
    for o in moving.values():
        w["placed"].remove(o)
    placed_ids, missing, blocked = [], [], 0
    painted = 0
    for ent, o in assigned:
        wd, dp, flat = footprint(ent["kind"])
        poly = rect(ent["x"], ent["y"], wd, dp, ent["rot"])
        if o is None:
            if p["inv"].get(ent["kind"], 0) < 1:
                missing.append(ent["kind"])
                continue
            if check_spot(w, scene, poly, flat):
                blocked += 1
                continue
            _inv_take(p, {ent["kind"]: 1})
            o = {"id": f"p{w['nextId']}", "kind": ent["kind"], "scene": scene, "x": ent["x"], "y": ent["y"],
                 "rot": ent["rot"], "color": None, "share": "owner", "owner": member["id"], "data": {}}
            w["nextId"] += 1
            placed_ids.append(o["id"])
        elif check_spot(w, scene, poly, flat):
            blocked += 1
            w["placed"].append(o)
            continue
        else:
            o["x"], o["y"], o["rot"] = ent["x"], ent["y"], ent["rot"]
        if ent.get("color") and o.get("color") != ent["color"] and p["inv"].get("paint", 0) > 0:
            _inv_take(p, {"paint": 1})
            o["color"] = ent["color"]
            painted += 1
        w["placed"].append(o)
    _log(st, w, member, "layout", f"arranged things as “{lay['name']}”", before=before, placedIds=placed_ids)
    save_player(st, member["id"], p)
    save_world(st, w)
    return {"missing": missing, "blocked": blocked, "placed": len(placed_ids), "painted": painted}


# =================================================================== view

def view(st, w):
    ensure(w)
    log = []
    for e in w["buildLog"][-20:]:
        log.append({k: e[k] for k in ("id", "ts", "by", "op", "label", "undone")})
    return {"sites": w["sites"], "ground": w["ground"], "theme": w.get("theme", "homestead"),
            "buildLog": log, "comfort": comfort(w)}


def pending_plans(st):
    w = world(st)
    ensure(w)
    return [{"id": s["id"], "bp": s["bp"], "name": C.BLUEPRINTS[s["bp"]]["name"], "owner": s["owner"], "ts": s["ts"]}
            for s in w["sites"] if s["status"] == "planned"]
