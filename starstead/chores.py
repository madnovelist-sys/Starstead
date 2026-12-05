"""Real-world responsibilities, the reward ledger and the daily play gate.

Design rules from the design document that this module enforces:

* Rewards are fixed per completed item and credited exactly once.
* Required approval must happen before credit and before the gate opens.
* Finishing every currently active required task unlocks individual Free Play
  until the daily reset; otherwise play spends earned minutes.
* Unused earned minutes expire at the daily reset.
* Disputes revoke unspent credit only; already-spent time is never clawed back.
* Another member's chores never block your Free Play.
"""

import json
from datetime import date

from .store import ActionError, clean_text, parse_hhmm

LEASE_WINDOW = 40          # seconds a play session survives without a heartbeat

KINDS = ("required", "optional", "personal")
TIMER_MODES = ("full", "early", "partial")


# ---------------------------------------------------------------- templates

def _template(row):
    t = dict(row)
    t["schedule"] = json.loads(t["schedule"])
    t["assign"] = json.loads(t["assign"])
    sub = json.loads(t["subtasks"] or "[]")
    t["subtasks"] = sub if isinstance(sub, dict) else {"items": sub, "partial": False}
    t["verify"] = bool(t["verify"])
    t["private"] = bool(t.get("private"))
    return t


def templates(st, statuses=("active",)):
    rows = st.all("SELECT * FROM templates WHERE status IN (%s) ORDER BY id" % ",".join("?" * len(statuses)),
                  list(statuses))
    return [_template(r) for r in rows]


def template(st, tid):
    row = st.one("SELECT * FROM templates WHERE id=?", (tid,))
    if not row:
        raise ActionError("That task no longer exists.", 404)
    return _template(row)


def _validate_template(st, data, actor=None):
    title = clean_text(data.get("title"), 80, True, "Task name")
    notes = clean_text(data.get("notes"), 400)
    kind = data.get("kind", "required")
    if kind not in KINDS:
        raise ActionError("Choose required, optional or personal.")
    sched = data.get("schedule") or {"type": "daily"}
    stype = sched.get("type")
    if stype == "daily":
        schedule = {"type": "daily"}
    elif stype == "weekdays":
        days = sorted({int(d) for d in sched.get("days", []) if 0 <= int(d) <= 6})
        if not days:
            raise ActionError("Pick at least one day of the week.")
        schedule = {"type": "weekdays", "days": days}
    elif stype == "once":
        try:
            day = date.fromisoformat(sched.get("date") or st.day()).isoformat()
        except ValueError:
            raise ActionError("Pick a valid date.")
        schedule = {"type": "once", "date": day}
    else:
        raise ActionError("Unknown schedule.")
    assign = data.get("assign") or {"mode": "anyone"}
    mode = assign.get("mode")
    member_ids = {m["id"] for m in st.members()}
    if mode in ("members", "rotate"):
        ids = [int(i) for i in assign.get("ids", []) if int(i) in member_ids]
        if not ids:
            raise ActionError("Choose who this task is for.")
        assign = {"mode": mode, "ids": ids}
    elif mode == "anyone":
        assign = {"mode": "anyone"}
        if kind == "required":
            # A claimable chore cannot gate anyone's Free Play: someone else might take it.
            kind = "optional"
    else:
        raise ActionError("Unknown assignment.")
    reward = int(data.get("reward", 0))
    if not 0 <= reward <= 240:
        raise ActionError("Rewards are 0 to 240 minutes.")
    timer_min = int(data.get("timer_min", 0) or 0)
    if not 0 <= timer_min <= 240:
        raise ActionError("Timers are 0 to 240 minutes.")
    timer_mode = data.get("timer_mode", "full")
    if timer_mode not in TIMER_MODES:
        timer_mode = "full"
    items = [clean_text(s, 80) for s in (data.get("subtasks") or []) if clean_text(s, 80)][:12]
    subtasks = {"items": items, "partial": bool(data.get("subtask_partial"))}
    active_from = data.get("active_from") or ""
    if active_from:
        parse_hhmm(active_from)
    private = False
    if kind == "personal":
        # your own tracking task: never rewarded, never gates anyone, optionally private
        assign = {"mode": "members", "ids": [actor["id"]]}
        reward, private = 0, bool(data.get("private", True))
        data = {**data, "verify": False}
    return {
        "title": title, "notes": notes, "kind": kind, "schedule": json.dumps(schedule),
        "assign": json.dumps(assign), "reward": reward, "timer_min": timer_min,
        "timer_mode": timer_mode, "subtasks": json.dumps(subtasks),
        "verify": 1 if data.get("verify") else 0, "active_from": active_from, "private": 1 if private else 0,
    }


def save_template(st, actor, data):
    personal = data.get("kind") == "personal"
    proposing = not st.is_admin(actor) and not personal
    fields = _validate_template(st, data, actor)
    tid = data.get("id")
    if tid:
        old = template(st, tid)
        if old["kind"] == "personal" or personal:
            if old["created_by"] != actor["id"] or not personal:
                raise ActionError("Personal tasks can only be changed by their owner.", 403)
        elif proposing:
            raise ActionError("Only an administrator can edit tasks.", 403)
        sets = ", ".join(f"{k}=?" for k in fields)
        st.run(f"UPDATE templates SET {sets} WHERE id=?", (*fields.values(), tid))
        # Open occurrences from today onward pick up new rewards and settings.
        if not personal:
            st.log(actor["id"], "admin", f"{actor['name']} updated “{fields['title']}”.")
        return tid
    today = st.day()
    affects_today = data.get("starts_today", st.household()["settings"]["new_tasks_today"])
    start_day = today if (affects_today or proposing) else _next_day(today)
    status = "proposed" if proposing else "active"
    if personal:
        start_day = today
    cur = st.run(
        "INSERT INTO templates(title, notes, kind, schedule, assign, reward, timer_min, timer_mode, subtasks,"
        " verify, active_from, private, start_day, status, created_by, created) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
        (*fields.values(), start_day, status, actor["id"], st.now()))
    if personal:
        pass
    elif proposing:
        st.log(actor["id"], "proposal", f"{actor['name']} proposed a task: “{fields['title']}”.")
    else:
        st.log(actor["id"], "admin", f"{actor['name']} added “{fields['title']}”.")
    return cur.lastrowid


def decide_proposal(st, actor, tid, accept, reward=None):
    if not st.is_admin(actor):
        raise ActionError("Only an administrator can review proposals.", 403)
    t = template(st, tid)
    if t["status"] != "proposed":
        raise ActionError("That proposal was already reviewed.")
    if accept:
        if reward is not None:
            st.run("UPDATE templates SET reward=? WHERE id=?", (max(0, min(240, int(reward))), tid))
        st.run("UPDATE templates SET status='active', start_day=? WHERE id=?", (st.day(), tid))
        st.log(actor["id"], "admin", f"{actor['name']} approved the proposed task “{t['title']}”.")
    else:
        st.run("UPDATE templates SET status='declined' WHERE id=?", (tid,))
        st.log(actor["id"], "admin", f"{actor['name']} declined the proposed task “{t['title']}”.")


def archive_template(st, actor, tid):
    t = template(st, tid)
    own = t["kind"] == "personal" and t["created_by"] == actor["id"]
    if not own and (t["kind"] == "personal" or not st.is_admin(actor)):
        raise ActionError("Only an administrator can remove tasks.", 403)
    st.run("UPDATE templates SET status='archived' WHERE id=?", (tid,))
    # Untouched occurrences for today disappear; anything already done keeps its history.
    st.run("DELETE FROM occurrences WHERE template_id=? AND day>=? AND status='open' AND credit=0",
           (tid, st.day()))
    if not own:
        st.log(actor["id"], "admin", f"{actor['name']} removed “{t['title']}”.")


def _next_day(day):
    return date.fromordinal(date.fromisoformat(day).toordinal() + 1).isoformat()


# -------------------------------------------------------------- occurrences

def _scheduled_on(t, day):
    if t["start_day"] > day:
        return False
    s = t["schedule"]
    if s["type"] == "daily":
        return True
    if s["type"] == "weekdays":
        return date.fromisoformat(day).weekday() in s["days"]
    if s["type"] == "once":
        return s["date"] == day or (t["start_day"] == day and s["date"] < day)
    return False


def ensure_day(st, day=None):
    day = day or st.day()
    members = {m["id"] for m in st.members()}
    for t in templates(st):
        if not _scheduled_on(t, day):
            continue
        a = t["assign"]
        if a["mode"] == "anyone":
            assignees = [0]
        elif a["mode"] == "rotate":
            ids = [i for i in a["ids"] if i in members]
            assignees = [ids[date.fromisoformat(day).toordinal() % len(ids)]] if ids else []
        else:
            assignees = [i for i in a["ids"] if i in members]
        for who in assignees:
            st.run("INSERT OR IGNORE INTO occurrences(template_id, day, assignee, status) VALUES(?,?,?, 'open')",
                   (t["id"], day, who))


def _occ(row):
    o = dict(row)
    o["subtasks"] = json.loads(o["subtasks"] or "[]")
    o["timer"] = json.loads(o["timer"] or "{}")
    return o


def occurrence(st, oid):
    row = st.one("SELECT * FROM occurrences WHERE id=?", (oid,))
    if not row:
        raise ActionError("That task isn't available any more.", 404)
    return _occ(row)


def day_occurrences(st, day=None):
    day = day or st.day()
    ensure_day(st, day)
    out = []
    for row in st.all("SELECT o.* FROM occurrences o JOIN templates t ON t.id=o.template_id "
                      "WHERE o.day=? ORDER BY t.kind DESC, t.id", (day,)):
        o = _occ(row)
        o["template"] = template(st, o["template_id"])
        o["active"] = is_active(st, o)
        out.append(o)
    return out


def is_active(st, occ):
    af = parse_hhmm(occ["template"]["active_from"]) if occ["template"]["active_from"] else None
    if af is None:
        return True
    return st.now() >= st.day_time(occ["day"], af)


def activates_at(st, occ):
    af = parse_hhmm(occ["template"]["active_from"]) if occ["template"]["active_from"] else None
    return None if af is None else st.day_time(occ["day"], af)


def timer_elapsed(st, occ):
    t = occ["timer"]
    acc = float(t.get("acc", 0))
    if t.get("since"):
        acc += max(0.0, st.now() - t["since"])
    return acc


def _owner_check(st, actor, occ, claim=False):
    if occ["day"] != st.day():
        raise ActionError("That task belongs to another day.")
    if occ["assignee"] == 0:
        if occ["claimed_by"] and occ["claimed_by"] != actor["id"]:
            raise ActionError("Someone else has claimed that task.")
        if not occ["claimed_by"]:
            if not claim:
                raise ActionError("Claim the task first.")
    elif occ["assignee"] != actor["id"]:
        raise ActionError("That task is assigned to someone else.", 403)


def claim(st, actor, oid, release=False):
    occ = occurrence(st, oid)
    if occ["assignee"] != 0:
        raise ActionError("Only shared tasks can be claimed.")
    if occ["day"] != st.day():
        raise ActionError("That task belongs to another day.")
    if release:
        if occ["claimed_by"] != actor["id"] or occ["status"] != "open":
            raise ActionError("You can only release an unfinished task you claimed.")
        if occ["timer"].get("since"):
            raise ActionError("Pause the timer first.")
        st.run("UPDATE occurrences SET claimed_by=NULL, timer='{}' WHERE id=?", (oid,))
        return
    if occ["claimed_by"]:
        raise ActionError("Someone else already claimed that task." if occ["claimed_by"] != actor["id"]
                          else "You already claimed it.")
    st.run("UPDATE occurrences SET claimed_by=? WHERE id=? AND claimed_by IS NULL", (actor["id"], oid))


def set_subtask(st, actor, oid, index, done):
    occ = occurrence(st, oid)
    occ["template"] = template(st, occ["template_id"])
    _owner_check(st, actor, occ)
    if occ["status"] != "open":
        raise ActionError("That task is already submitted.")
    items = occ["template"]["subtasks"]["items"]
    if not 0 <= index < len(items):
        raise ActionError("Unknown step.")
    marks = set(occ["subtasks"])
    marks.add(index) if done else marks.discard(index)
    st.run("UPDATE occurrences SET subtasks=? WHERE id=?", (json.dumps(sorted(marks)), oid))


def timer(st, actor, oid, action):
    occ = occurrence(st, oid)
    occ["template"] = template(st, occ["template_id"])
    _owner_check(st, actor, occ)
    if occ["template"]["timer_min"] <= 0:
        raise ActionError("This task has no timer.")
    if occ["status"] != "open":
        raise ActionError("That task is already submitted.")
    if not is_active(st, occ):
        raise ActionError("This task hasn't started yet.")
    t = dict(occ["timer"])
    if action in ("start", "resume"):
        if t.get("since"):
            return
        for row in st.all("SELECT id, timer, assignee, claimed_by FROM occurrences WHERE day=? AND id<>?",
                          (occ["day"], oid)):
            mine = row["assignee"] == actor["id"] or row["claimed_by"] == actor["id"]
            if mine and json.loads(row["timer"] or "{}").get("since"):
                raise ActionError("Pause your other timed task first. One timer at a time.")
        t["since"] = st.now()
    elif action == "pause":
        if not t.get("since"):
            return
        t["acc"] = float(t.get("acc", 0)) + max(0.0, st.now() - t["since"])
        t["since"] = None
    else:
        raise ActionError("Unknown timer action.")
    st.run("UPDATE occurrences SET timer=? WHERE id=?", (json.dumps(t), oid))


def _reward_fraction(st, occ):
    t = occ["template"]
    frac = 1.0
    items = t["subtasks"]["items"]
    if items:
        done = len([i for i in occ["subtasks"] if i < len(items)])
        if done < len(items):
            if not t["subtasks"]["partial"] or done == 0:
                raise ActionError("Finish every step first.")
            frac = min(frac, done / len(items))
    if t["timer_min"] > 0:
        need = t["timer_min"] * 60
        got = timer_elapsed(st, occ)
        if got + 1 < need:
            if t["timer_mode"] == "full":
                left = int(need - got)
                raise ActionError(f"The timer still has {left // 60}:{left % 60:02d} to go.")
            if t["timer_mode"] == "partial":
                if got < 30:
                    raise ActionError("Run the timer for a little while first.")
                frac = min(frac, got / need)
    return frac


def complete(st, actor, oid):
    occ = occurrence(st, oid)
    occ["template"] = template(st, occ["template_id"])
    if occ["assignee"] == 0 and not occ["claimed_by"]:
        claim(st, actor, oid)
        occ = occurrence(st, oid)
        occ["template"] = template(st, occ["template_id"])
    _owner_check(st, actor, occ)
    if occ["status"] != "open":
        raise ActionError("That task is already done.")
    if not is_active(st, occ):
        raise ActionError("This task hasn't started yet.")
    frac = _reward_fraction(st, occ)
    t = dict(occ["timer"])
    if t.get("since"):
        t["acc"] = timer_elapsed(st, occ)
        t["since"] = None
    t["fraction"] = frac
    status = "pending" if occ["template"]["verify"] else "done"
    st.run("UPDATE occurrences SET status=?, done_by=?, done_at=?, timer=? WHERE id=?",
           (status, actor["id"], st.now(), json.dumps(t), oid))
    title = occ["template"]["title"]
    if occ["template"]["private"]:
        return status
    if status == "done":
        _credit(st, oid)
        st.log(actor["id"], "chore", f"{actor['name']} finished “{title}”.", {"occ": oid})
    else:
        st.log(actor["id"], "chore", f"{actor['name']} finished “{title}” — waiting for approval.", {"occ": oid})
    return status


def undo(st, actor, oid):
    occ = occurrence(st, oid)
    occ["template"] = template(st, occ["template_id"])
    if occ["done_by"] != actor["id"] or occ["day"] != st.day():
        raise ActionError("You can only undo your own task from today.")
    if occ["status"] not in ("done", "pending"):
        raise ActionError("That task can't be undone now.")
    _revoke(st, oid, "undo")
    st.run("UPDATE occurrences SET status='open', done_by=NULL, done_at=NULL WHERE id=?", (oid,))


def review(st, actor, oid, decision, note=""):
    occ = occurrence(st, oid)
    occ["template"] = template(st, occ["template_id"])
    title = occ["template"]["title"]
    if not st.can_verify(actor):
        raise ActionError("Only an administrator or verifier can do that.", 403)
    if decision == "approve":
        if occ["status"] not in ("pending", "disputed"):
            raise ActionError("Nothing to approve.")
        if occ["done_by"] == actor["id"] and not st.is_admin(actor):
            raise ActionError("Someone else needs to approve your own task.", 403)
        st.run("UPDATE occurrences SET status='approved', reviewed_by=?, note=? WHERE id=?",
               (actor["id"], clean_text(note, 200), oid))
        _credit(st, oid)
        who = st.member(occ["done_by"])
        st.log(actor["id"], "chore", f"{actor['name']} approved “{title}” for {who['name'] if who else 'someone'}.",
               {"occ": oid})
    elif decision == "reopen":
        if occ["status"] not in ("pending", "disputed", "done", "approved"):
            raise ActionError("That task is already open.")
        _revoke(st, oid, "reopen")
        st.run("UPDATE occurrences SET status='open', done_by=NULL, done_at=NULL, reviewed_by=?, note=? "
               "WHERE id=?", (actor["id"], clean_text(note, 200), oid))
        st.log(actor["id"], "chore", f"{actor['name']} reopened “{title}”.", {"occ": oid})
    else:
        raise ActionError("Unknown decision.")


def dispute(st, actor, oid, reason):
    occ = occurrence(st, oid)
    occ["template"] = template(st, occ["template_id"])
    if occ["status"] not in ("done", "approved", "pending"):
        raise ActionError("Only finished tasks can be questioned.")
    if occ["done_by"] == actor["id"]:
        raise ActionError("You can't dispute your own task. Use Undo instead.")
    reason = clean_text(reason, 200, True, "A reason")
    spent = _revoke(st, oid, "dispute")
    st.run("UPDATE occurrences SET status='disputed', note=? WHERE id=?", (reason, oid))
    who = st.member(occ["done_by"])
    st.log(actor["id"], "dispute",
           f"{actor['name']} questioned “{occ['template']['title']}” by {who['name'] if who else 'someone'}: {reason}",
           {"occ": oid, "kept": spent})


def excuse(st, actor, oid, on=True, note=""):
    if not st.is_admin(actor):
        raise ActionError("Only an administrator can excuse tasks.", 403)
    occ = occurrence(st, oid)
    occ["template"] = template(st, occ["template_id"])
    if on:
        if occ["status"] in ("done", "approved"):
            raise ActionError("That task is already done.")
        _revoke(st, oid, "excuse")
        st.run("UPDATE occurrences SET status='excused', note=? WHERE id=?", (clean_text(note, 200), oid))
        st.log(actor["id"], "chore", f"{actor['name']} excused “{occ['template']['title']}”.", {"occ": oid})
    else:
        if occ["status"] != "excused":
            raise ActionError("That task isn't excused.")
        st.run("UPDATE occurrences SET status='open', note='' WHERE id=?", (oid,))


# ----------------------------------------------------------------- ledger

def _credit(st, oid):
    """Credit the completer up to the task's reward. Safe to call repeatedly."""
    occ = occurrence(st, oid)
    t = template(st, occ["template_id"])
    target = round(t["reward"] * float(occ["timer"].get("fraction", 1.0)), 2)
    delta = round(target - occ["credit"], 2)
    if delta <= 0 or not occ["done_by"]:
        return 0
    seq = st.one("SELECT COUNT(*) AS n FROM ledger WHERE ref LIKE ?", (f"occ:{oid}:%",))["n"]
    st.run("INSERT INTO ledger(member_id, day, minutes, kind, ref, created) VALUES(?,?,?,?,?,?)",
           (occ["done_by"], st.day(), delta, "earn", f"occ:{oid}:{seq}", st.now()))
    st.run("UPDATE occurrences SET credit=? WHERE id=?", (target, oid))
    return delta


def _revoke(st, oid, why):
    """Remove unspent credit for a task. Returns minutes that had already been spent."""
    occ = occurrence(st, oid)
    if occ["credit"] <= 0 or not occ["done_by"]:
        return 0
    available = earned_seconds(st, occ["done_by"]) / 60.0
    take = round(min(occ["credit"], max(0.0, available)), 2)
    kept = round(occ["credit"] - take, 2)
    if take > 0:
        seq = st.one("SELECT COUNT(*) AS n FROM ledger WHERE ref LIKE ?", (f"occ:{oid}:%",))["n"]
        st.run("INSERT INTO ledger(member_id, day, minutes, kind, ref, created) VALUES(?,?,?,?,?,?)",
               (occ["done_by"], st.day(), -take, why, f"occ:{oid}:{seq}", st.now()))
    st.run("UPDATE occurrences SET credit=? WHERE id=?", (kept, oid))
    return kept


def _playday(st, member_id, day=None):
    day = day or st.day()
    row = st.one("SELECT * FROM playdays WHERE member_id=? AND day=?", (member_id, day))
    if not row:
        st.run("INSERT OR IGNORE INTO playdays(member_id, day) VALUES(?,?)", (member_id, day))
        row = st.one("SELECT * FROM playdays WHERE member_id=? AND day=?", (member_id, day))
    return row


def earned_seconds(st, member_id, day=None):
    day = day or st.day()
    minutes = st.one("SELECT COALESCE(SUM(minutes), 0) AS m FROM ledger WHERE member_id=? AND day=?",
                     (member_id, day))["m"]
    spent = st.one("SELECT earned_spent FROM playdays WHERE member_id=? AND day=?", (member_id, day))
    return max(0.0, minutes * 60 - (spent["earned_spent"] if spent else 0))


def optional_completed(st, member_id):
    """Lifetime count of finished voluntary tasks (unlocks exclusive cosmetics)."""
    return st.one("SELECT COUNT(*) AS n FROM occurrences o JOIN templates t ON t.id=o.template_id "
                  "WHERE o.done_by=? AND o.status IN ('done','approved') AND t.kind='optional'",
                  (member_id,))["n"]


# ------------------------------------------------------------------ access

def _in_quiet(st, settings):
    start, end = parse_hhmm(settings.get("quiet_start")), parse_hhmm(settings.get("quiet_end"))
    if start is None or end is None or start == end:
        return None
    local = st.local()
    now_min = local.hour * 60 + local.minute
    inside = start <= now_min < end if start < end else (now_min >= start or now_min < end)
    return settings.get("quiet_end") if inside else None


def resting(st, member):
    h = st.household()
    return bool(h["settings"]["vacation"]) or st.day() in member["settings"].get("rest_days", [])


def access(st, member):
    """Can this member play right now, and how?"""
    h = st.household()
    day = st.day()
    occs = [o for o in day_occurrences(st, day) if o["assignee"] == member["id"]
            and o["template"]["kind"] == "required"]
    rest = resting(st, member)
    active = [o for o in occs if o["active"]]
    upcoming = sorted(activates_at(st, o) for o in occs if not o["active"])
    fulfilled = [o for o in active if o["status"] in ("done", "approved", "excused") or rest]
    total_today = _playday(st, member["id"], day)["total"]
    cap = int(member["settings"].get("daily_cap") or 0)
    cap_left = max(0.0, cap * 60 - total_today) if cap else None
    earned = earned_seconds(st, member["id"], day)
    info = {
        "required": len(active), "fulfilled": len(fulfilled), "resting": rest,
        "earned": earned, "capLeft": cap_left, "playedToday": total_today,
        "nextGate": upcoming[0] if upcoming else None, "state": "blocked", "reason": "",
    }
    quiet_until = _in_quiet(st, member["settings"])
    if h["settings"]["paused"]:
        info["reason"] = "An administrator has paused gameplay for the household."
    elif quiet_until:
        info["reason"] = f"Quiet hours until {quiet_until}."
    elif cap and cap_left <= 0:
        info["reason"] = "You've reached today's play limit."
    elif len(fulfilled) == len(active):
        info["state"] = "free"
    elif earned > 0:
        info["state"] = "earned"
    else:
        left = len(active) - len(fulfilled)
        info["reason"] = f"Finish {left} more responsibilit{'y' if left == 1 else 'ies'} or earn play minutes."
    return info


# ------------------------------------------------------------ play leases

def lease(st, member_id):
    row = st.one("SELECT * FROM leases WHERE member_id=?", (member_id,))
    if row and st.now() - row["beat"] > LEASE_WINDOW:
        st.run("DELETE FROM leases WHERE member_id=?", (member_id,))
        return None
    return dict(row) if row else None


def active_leases(st):
    st.run("DELETE FROM leases WHERE beat < ?", (st.now() - LEASE_WINDOW,))
    return [dict(r) for r in st.all("SELECT * FROM leases")]


def _charge(st, member_id):
    row = lease(st, member_id)
    if not row:
        return
    now = st.now()
    elapsed = 0.0 if row["paused"] else max(0.0, min(now - row["charged"], LEASE_WINDOW))
    if elapsed:
        pd = _playday(st, member_id)
        spend = 0.0
        if row["mode"] == "earned":
            spend = min(elapsed, earned_seconds(st, member_id))
        st.run("UPDATE playdays SET total=total+?, earned_spent=earned_spent+? WHERE member_id=? AND day=?",
               (elapsed, spend, member_id, pd["day"]))
    st.run("UPDATE leases SET charged=?, beat=? WHERE member_id=?", (now, now, member_id))


def _world_time(clock, now, playing):
    elapsed = max(0.0, min(now - clock["tick"], LEASE_WINDOW)) if playing else 0.0
    return clock["t"] + elapsed


def world_time(st, world):
    """Read active planetary time between checkpoints without writing the clock."""
    now = st.now()
    playing = st.one("SELECT 1 FROM leases WHERE paused=0 AND beat>=? LIMIT 1", (now - LEASE_WINDOW,))
    return _world_time(world["clock"], now, playing)


def world_clock(st, world):
    """Advance planetary time by real active household seconds (never multiplied by players)."""
    clock = world.setdefault("clock", {"t": 0.0, "tick": st.now()})
    now = st.now()
    clock["t"] = _world_time(clock, now, any(not lease["paused"] for lease in active_leases(st)))
    clock["tick"] = now
    return clock["t"]


def play_start(st, member):
    a = access(st, member)
    if a["state"] == "blocked":
        raise ActionError(a["reason"], 403)
    existing = lease(st, member["id"])
    if existing:
        _charge(st, member["id"])
        st.run("UPDATE leases SET mode=?, paused=0, charged=?, beat=? WHERE member_id=?",
               (a["state"], st.now(), st.now(), member["id"]))
    else:
        st.run("INSERT OR REPLACE INTO leases(member_id, mode, started, beat, charged, paused) VALUES(?,?,?,?,?,0)",
               (member["id"], a["state"], st.now(), st.now(), st.now()))
    return access(st, member)


def play_beat(st, member, paused=False):
    """Charge play time and re-check the gate. Returns (access, stopped_reason)."""
    if not lease(st, member["id"]):
        a = access(st, member)
        if a["state"] == "blocked":
            return a, a["reason"]
        play_start(st, member)
    _charge(st, member["id"])
    a = access(st, member)
    if a["state"] == "blocked":
        st.run("DELETE FROM leases WHERE member_id=?", (member["id"],))
        return a, a["reason"]
    st.run("UPDATE leases SET mode=?, paused=? WHERE member_id=?", (a["state"], 1 if paused else 0, member["id"]))
    return a, None


def play_stop(st, member):
    _charge(st, member["id"])
    st.run("DELETE FROM leases WHERE member_id=?", (member["id"],))


def require_play(st, member):
    row = lease(st, member["id"])
    if not row:
        raise ActionError("Your play session has ended. Head back to Today to start again.", 409)
    return row
