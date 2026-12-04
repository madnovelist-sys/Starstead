"""Household life outside the game world: the noticeboard, family work sessions and personal goals."""

import json

from .store import ActionError, clean_text

SESSION_MINUTES = (5, 120)
MAX_POSTS = 200


# =================================================================== noticeboard

def _post(row):
    d = dict(row)
    d["data"] = json.loads(d["data"] or "{}")
    return d


def posts(st, limit=30):
    return [_post(r) for r in st.all("SELECT * FROM posts ORDER BY id DESC LIMIT ?", (limit,))]


def post(st, actor, kind, text):
    if kind not in ("note", "proposal"):
        raise ActionError("Unknown kind of post.")
    text = clean_text(text, 500, True, "Message")
    data = {"replies": [], "votes": {}} if kind == "proposal" else {"replies": []}
    cur = st.run("INSERT INTO posts(ts, member_id, kind, text, data) VALUES(?,?,?,?,?)",
                 (st.now(), actor["id"], kind, text, json.dumps(data)))
    if kind == "proposal":
        st.log(actor["id"], "proposal", f"{actor['name']} proposed a family project: “{text[:80]}”.")
    # keep the board tidy
    st.run("DELETE FROM posts WHERE id <= (SELECT id FROM posts ORDER BY id DESC LIMIT 1 OFFSET ?)", (MAX_POSTS,))
    return cur.lastrowid


def _get(st, pid):
    row = st.one("SELECT * FROM posts WHERE id=?", (int(pid),))
    if not row:
        raise ActionError("That post is gone.", 404)
    return _post(row)


def _save(st, p):
    st.run("UPDATE posts SET data=?, closed=? WHERE id=?", (json.dumps(p["data"]), p["closed"], p["id"]))


def reply(st, actor, pid, text):
    p = _get(st, pid)
    text = clean_text(text, 300, True, "Reply")
    p["data"].setdefault("replies", []).append({"by": actor["id"], "ts": st.now(), "text": text})
    p["data"]["replies"] = p["data"]["replies"][-40:]
    _save(st, p)


def vote(st, actor, pid, choice):
    p = _get(st, pid)
    if p["kind"] != "proposal":
        raise ActionError("Only proposals take votes.")
    if p["closed"]:
        raise ActionError("Voting has closed on this one.")
    if choice not in ("yes", "no", None, ""):
        raise ActionError("Vote yes or no.")
    votes = p["data"].setdefault("votes", {})
    if choice:
        votes[str(actor["id"])] = choice
    else:
        votes.pop(str(actor["id"]), None)
    _save(st, p)


def close(st, actor, pid, outcome=None):
    p = _get(st, pid)
    if p["member_id"] != actor["id"] and not st.is_admin(actor):
        raise ActionError("Only the author or an administrator can close this.", 403)
    p["closed"] = 1
    if p["kind"] == "proposal":
        votes = p["data"].get("votes", {})
        yes = sum(1 for v in votes.values() if v == "yes")
        no = sum(1 for v in votes.values() if v == "no")
        p["data"]["outcome"] = outcome if outcome in ("adopted", "declined") else ("adopted" if yes > no else "declined")
        st.log(actor["id"], "proposal",
               f"The family {'adopted' if p['data']['outcome'] == 'adopted' else 'set aside'} a project: "
               f"“{p['text'][:80]}” ({yes} for, {no} against).")
    _save(st, p)


def delete(st, actor, pid):
    p = _get(st, pid)
    if p["member_id"] != actor["id"] and not st.is_admin(actor):
        raise ActionError("Only the author or an administrator can remove this.", 403)
    st.run("DELETE FROM posts WHERE id=?", (p["id"],))


def post_view(p):
    d = p["data"]
    return {"id": p["id"], "ts": p["ts"], "by": p["member_id"], "kind": p["kind"], "text": p["text"],
            "closed": bool(p["closed"]), "replies": d.get("replies", []), "votes": d.get("votes", {}),
            "outcome": d.get("outcome")}


# =================================================================== family work sessions

def _session_row(st):
    row = st.one("SELECT * FROM fsessions WHERE ended=0 ORDER BY id DESC LIMIT 1")
    if not row:
        return None
    s = json.loads(row["data"])
    s["id"] = row["id"]
    return s


def _session_save(st, s, ended=False):
    data = {k: v for k, v in s.items() if k != "id"}
    st.run("UPDATE fsessions SET data=?, ended=? WHERE id=?", (json.dumps(data), 1 if ended else 0, s["id"]))


def current_session(st):
    """The running family session, finishing it first if its time is up or everything is ticked off."""
    s = _session_row(st)
    if s and (st.now() >= s["ends"] or (s["items"] and all(i.get("done_by") for i in s["items"]))):
        _finish(st, s)
        return None
    return s


def start_session(st, actor, title, minutes, items):
    if current_session(st):
        raise ActionError("A family session is already running. Join that one!")
    title = clean_text(title, 60, True, "Session name")
    minutes = int(minutes or 0)
    if not SESSION_MINUTES[0] <= minutes <= SESSION_MINUTES[1]:
        raise ActionError("Sessions run 5 to 120 minutes.")
    items = [clean_text(t, 80) for t in (items or []) if clean_text(t, 80)][:20]
    if not items:
        raise ActionError("Add at least one thing to do together.")
    bonus = int(st.household()["settings"].get("session_bonus", 5))
    s = {"title": title, "by": actor["id"], "started": st.now(), "ends": st.now() + minutes * 60,
         "minutes": minutes, "items": [{"text": t, "done_by": None} for t in items],
         "joined": [actor["id"]], "bonus": bonus}
    cur = st.run("INSERT INTO fsessions(data, ended) VALUES(?, 0)", (json.dumps(s),))
    st.log(actor["id"], "session", f"{actor['name']} started a family session: “{title}” ({minutes} min).")
    return cur.lastrowid


def join_session(st, actor):
    s = current_session(st)
    if not s:
        raise ActionError("There's no family session running.")
    if actor["id"] not in s["joined"]:
        s["joined"].append(actor["id"])
        _session_save(st, s)


def tick_item(st, actor, index, done=True):
    s = current_session(st)
    if not s:
        raise ActionError("There's no family session running.")
    if actor["id"] not in s["joined"]:
        s["joined"].append(actor["id"])
    try:
        item = s["items"][int(index)]
    except (IndexError, ValueError):
        raise ActionError("Unknown item.")
    if done:
        item["done_by"] = item["done_by"] or actor["id"]
    elif item["done_by"] in (actor["id"],) or st.is_admin(actor):
        item["done_by"] = None
    _session_save(st, s)
    if all(i["done_by"] for i in s["items"]):
        _finish(st, s)


def end_session(st, actor):
    s = current_session(st)
    if not s:
        raise ActionError("There's no family session running.")
    if s["by"] != actor["id"] and not st.is_admin(actor):
        raise ActionError("Only whoever started it or an administrator can end it early.", 403)
    _finish(st, s, cancelled=True)


def _finish(st, s, cancelled=False):
    done = [i for i in s["items"] if i["done_by"]]
    helpers = sorted({i["done_by"] for i in done})
    complete = len(done) == len(s["items"])
    names = [m["name"] for m in st.members() if m["id"] in helpers]
    s["result"] = {"done": len(done), "of": len(s["items"]), "complete": complete, "cancelled": cancelled}
    if complete and s["bonus"] > 0 and not cancelled:
        # everyone who pitched in shares the bonus, credited once through the ledger
        for mid in helpers:
            st.run("INSERT OR IGNORE INTO ledger(member_id, day, minutes, kind, ref, created) VALUES(?,?,?,?,?,?)",
                   (mid, st.day(), s["bonus"], "session", f"fs:{s['id']}:{mid}", st.now()))
    who = ", ".join(names) if names else "nobody"
    if cancelled and not done:
        st.log(s["by"], "session", f"The family session “{s['title']}” was called off.")
    else:
        st.log(s["by"], "session",
               f"Family session “{s['title']}”: {len(done)} of {len(s['items'])} done by {who}."
               + (f" Everyone who helped earned {s['bonus']} bonus minutes." if complete and s["bonus"] and not cancelled else ""))
    _session_save(st, s, ended=True)


def session_view(s, now):
    if not s:
        return None
    return {"id": s["id"], "title": s["title"], "by": s["by"], "started": s["started"], "ends": s["ends"],
            "left": max(0, s["ends"] - now), "items": s["items"], "joined": s["joined"], "bonus": s["bonus"]}


# =================================================================== personal goals

def goals_add(st, actor, p, title, target, private):
    title = clean_text(title, 80, True, "Goal")
    target = max(1, min(999, int(target or 1)))
    goals = p.setdefault("goals", [])
    if len([g for g in goals if not g.get("done")]) >= 20:
        raise ActionError("That's a lot of goals! Finish or remove some first.")
    gid = (max([g["id"] for g in goals], default=0) + 1)
    goals.append({"id": gid, "title": title, "target": target, "progress": 0, "private": bool(private),
                  "created": st.now(), "done": False})
    return gid


def goals_step(st, actor, p, gid, delta):
    g = next((g for g in p.get("goals", []) if g["id"] == int(gid)), None)
    if not g:
        raise ActionError("Unknown goal.")
    was = g["done"]
    g["progress"] = max(0, min(g["target"], g["progress"] + int(delta)))
    g["done"] = g["progress"] >= g["target"]
    if g["done"] and not was:
        g["finished"] = st.now()
        if not g["private"]:
            st.log(actor["id"], "goal", f"{actor['name']} reached a goal: “{g['title']}”.")


def goals_remove(st, actor, p, gid):
    before = len(p.get("goals", []))
    p["goals"] = [g for g in p.get("goals", []) if g["id"] != int(gid)]
    if len(p["goals"]) == before:
        raise ActionError("Unknown goal.")
