"""Shared plots and crops. Time is measured by the active household clock."""

import math

from . import content as C
from . import world as W
from .chores import require_play, world_clock
from .store import ActionError

MAX_PLOTS = 48
REACH = 104
WATER = {"plot": 160, "planter": 200, "bed": 240}
GREENHOUSE_RATE = 0.6
RAIN_PERIOD = 3 * W.CYCLE
# Same day and hours as the diorama's rain schedule: day 2, 13:00–15:30.
FIRST_RAIN = W.CYCLE - W.START_OFFSET + (13 - 6) * 60
RAIN_DURATION = 150
SEEDS = {crop["seed"]: key for key, crop in C.CROPS.items()}


def occupied(data):
    return data.get("planted") is not None or bool(data.get("farm", {}).get("crop"))


def plot_coords(cell):
    size = C.GROUND_CELL
    wide = C.SCENES["homestead"]["size"][0] // size
    return ((cell % wide + 0.5) * size, (cell // wide + 0.5) * size)


def _new(now):
    return {"crop": None, "fertility": 2, "water": 0, "growth": 0, "dry": 0, "at": now}


def _rain_intervals(start, stop, capacity):
    length = RAIN_DURATION + capacity
    n = max(0, math.floor((start - FIRST_RAIN - length) / RAIN_PERIOD) + 1)
    rain = FIRST_RAIN + n * RAIN_PERIOD
    while rain < stop:
        yield max(start, rain), min(stop, rain + length)
        rain += RAIN_PERIOD


def _advance(data, now, target):
    """Project a saved plot onto the current clock without mutating the save."""
    state = dict(data) if data else _new(now)
    crop = C.CROPS.get(state["crop"])
    capacity = WATER[target]
    start = state["at"]
    wet_until = start + state["water"]
    outdoors = target != "bed"
    if crop:
        goal = crop["seconds"] * (GREENHOUSE_RATE if target == "bed" else 1)
        remaining = max(0, goal - state["growth"])
        cursor = min(now, wet_until)
        manual = min(remaining, max(0, cursor - start))
        remaining -= manual
        dry = 0
        if remaining and outdoors:
            for rain_start, rain_end in _rain_intervals(start, now, capacity):
                if rain_end <= cursor:
                    continue
                dry += max(0, rain_start - cursor)
                remaining -= min(remaining, rain_end - max(cursor, rain_start))
                cursor = rain_end
                if not remaining:
                    break
        if remaining:
            dry += max(0, now - cursor)
        state["growth"] = goal - remaining
        state["dry"] += dry
    if outdoors and now >= FIRST_RAIN:
        rain = FIRST_RAIN + math.floor((now - FIRST_RAIN) / RAIN_PERIOD) * RAIN_PERIOD
        wet_until = max(wet_until, min(now, rain + RAIN_DURATION) + capacity)
    state["water"] = max(0, wet_until - now)
    state["at"] = now
    return state


def _status(soil, data, now, target):
    state = _advance(soil, now, target)
    crop = state["crop"]
    planted = data.get("planted")
    speed = GREENHOUSE_RATE if target == "bed" else 1
    if crop:
        progress = state["growth"] / (C.CROPS[crop]["seconds"] * speed)
    elif planted is not None:
        crop = "amberfruit"
        progress = max(0, min(1, (now - planted) / (W.GROW_TIME * speed)))
    else:
        progress = 0
    pests = bool(crop and crop not in ("amberfruit", "emberpepper") and target != "bed" and state["dry"] >= 35)
    return {"crop": crop, "progress": round(progress, 4), "ready": bool(crop and progress >= 1),
            "moisture": math.ceil(100 * state["water"] / WATER[target]),
            "fertility": state["fertility"], "pests": pests, "legacy": planted is not None}


def view(w):
    now = w["clock"]["t"]
    plots = {key: dict(_status(soil, {}, now, "plot"), x=plot_coords(int(key))[0], y=plot_coords(int(key))[1])
             for key, soil in w.get("plots", {}).items()}
    planters = {p["id"]: _status(p["data"].get("farm"), p["data"], now, "planter")
                for p in w["placed"] if p["kind"] == "planter"}
    beds = {s["id"]: [_status(b.get("farm"), b, now, "bed") for b in _beds(s)]
            for s in w.get("sites", []) if s["bp"] == "greenhouse" and s["status"] == "done"}
    return {"plots": plots, "planters": planters, "beds": beds}


def _index(value, limit, message):
    if isinstance(value, str) and value.isascii() and value.isdigit() and len(value) <= 6:
        value = int(value)
    if type(value) is not int or not 0 <= value < limit:
        raise ActionError(message)
    return value


def _garden_cell(value):
    width, height = C.SCENES["homestead"]["size"]
    size = C.GROUND_CELL
    return _index(value, (width // size) * (height // size), "Choose a garden square.")


def _near(st, member, x, y):
    p = W._live_pos(st, member["id"], W.player(st, member["id"]))
    if p["scene"] != "homestead" or not W._near(p, x, y, REACH):
        raise ActionError("Walk over to it first.")
    return p


def _beds(site):
    return site["data"].get("beds", [{"planted": None, "by": None} for _ in range(C.GREENHOUSE_BEDS)])


def bed_data(site, idx):
    beds = _beds(site)
    index = _index(idx, len(beds), "Choose a greenhouse bed.")
    site["data"]["beds"] = beds
    return beds[index]


def till(st, member, cell):
    from . import build as B

    require_play(st, member)
    B._need_build(st, member)
    cell = _garden_cell(cell)
    x, y = plot_coords(cell)
    p = _near(st, member, x, y)
    w = W.world(st)
    plots = w.setdefault("plots", {})
    if str(cell) in plots:
        raise ActionError("That square is already tilled.")
    if len(plots) >= MAX_PLOTS:
        raise ActionError("The household garden is full. Clear an empty square first.")
    size = C.GROUND_CELL
    reason = B.check_spot(w, "homestead", B.rect(x, y, size, size), is_site=True)
    if reason or B.ground_cells(w, "homestead")[cell]:
        raise ActionError("Choose an open square of grass.")
    plots[str(cell)] = _new(world_clock(st, w))
    W.gain(p, "foraging", 2, "till")
    W.save_player(st, member["id"], p)
    W.save_world(st, w)
    return {"cell": cell}


def tend(st, member, target, ident, action, seed=None, idx=None):
    from . import build as B

    require_play(st, member)
    w = W.world(st)
    if target == "plot":
        cell = _garden_cell(ident)
        p = _near(st, member, *plot_coords(cell))
        container, key = w.get("plots", {}), str(cell)
        if key not in container:
            raise ActionError("Till that square first.")
    elif target == "planter":
        o = B._placed(w, ident)
        if o["kind"] != "planter":
            raise ActionError("That isn't a planter.")
        p = _near(st, member, o["x"], o["y"])
        container, key = o["data"], "farm"
    elif target == "bed":
        s = B._site(w, ident)
        if s["bp"] != "greenhouse" or s["status"] != "done":
            raise ActionError("That isn't a finished greenhouse.")
        p = B._near_site(st, member, s)
        container, key = bed_data(s, idx), "farm"
    else:
        raise ActionError("Choose a garden, planter or greenhouse bed.")
    now = world_clock(st, w)
    state = _advance(container.get(key), now, target)
    crop_id = state["crop"]
    result = {}
    legacy = container.get("planted") is not None
    if action == "plant":
        if crop_id or legacy:
            raise ActionError("Something is already growing there.")
        if not isinstance(seed, str) or seed not in SEEDS:
            raise ActionError("Choose a garden seed.")
        W._inv_take(p, {seed: 1})
        state.update(crop=SEEDS[seed], growth=0, dry=0)
        W.gain(p, "foraging", 3, "plant")
    elif action == "water":
        if legacy:
            raise ActionError("Amberfruit already has the water it needs.")
        state["water"] = WATER[target]
    elif action == "compost":
        if legacy or state["fertility"] >= 3:
            raise ActionError("This soil doesn't need compost.")
        if not isinstance(seed, str) or (seed != "amberfruit" and seed not in C.CROPS):
            raise ActionError("Choose two units of produce to compost.")
        W._inv_take(p, {seed: 2})
        state["fertility"] += 1
    elif action == "harvest":
        info = _status(state, {}, now, target)
        if not info["ready"]:
            raise ActionError("It isn't ripe yet.")
        crop = C.CROPS[crop_id]
        fertility = state["fertility"]
        soil_bonus = (1 if crop_id == "sunroot" and fertility == 3 else 0) - (1 if fertility <= 1 else 0)
        amount = max(1, crop["yield"] + soil_bonus + (target == "bed") - info["pests"])
        result["got"] = {crop_id: amount, crop["seed"]: 1}
        for item, amount in result["got"].items():
            W._inv_add(p, item, amount)
        change = 1 if crop_id == "glassbean" else -1
        state.update(crop=None, growth=0, dry=0, fertility=max(0, min(3, fertility + change)))
        W.gain(p, "foraging", 6, "harvest")
        first = p.setdefault("harvestedCrops", [])
        if crop_id not in first:
            first.append(crop_id)
            st.log(member["id"], "craft", f"{member['name']} harvested their first {crop['name'].lower()}.")
    elif action == "clear" and target == "plot":
        B._need_build(st, member)
        if crop_id:
            raise ActionError("Harvest the crop before clearing its square.")
        del container[key]
        W.save_world(st, w)
        return result
    else:
        raise ActionError("Choose a gardening action.")
    container[key] = state
    W.save_player(st, member["id"], p)
    W.save_world(st, w)
    return result
