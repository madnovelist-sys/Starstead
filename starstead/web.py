"""HTTP server: static files, the state snapshot and one action endpoint."""

import argparse
import errno
import json
import mimetypes
import os
import socket
import sys
import traceback
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

from . import VERSION
from . import chores as K
from . import content as C
from . import economy as E
from . import cooking as Cook
from . import creature_care as Care
from . import farming as F
from . import social as S
from . import world as W
from . import workshop as Shop
from . import build as B
from .store import ActionError, clean_text, open_store, parse_hhmm

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC = os.path.join(ROOT, "static")
COOKIE = "starstead"

mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/svg+xml", ".svg")
mimetypes.add_type("model/gltf-binary", ".glb")


# ===================================================================== views

def public_member(st, m, full=False):
    p = W.player(st, m["id"])
    out = {"id": m["id"], "name": m["name"], "role": m["role"], "color": m["color"],
           "appearance": p["appearance"]}
    if full:
        out["settings"] = m["settings"]
    return out


def occ_view(st, o):
    t = o["template"]
    return {
        "id": o["id"], "tid": t["id"], "title": t["title"], "notes": t["notes"], "kind": t["kind"],
        "reward": t["reward"], "timerMin": t["timer_min"], "timerMode": t["timer_mode"],
        "subtasks": t["subtasks"]["items"], "subtaskPartial": t["subtasks"]["partial"],
        "verify": t["verify"], "assignee": o["assignee"], "claimedBy": o["claimed_by"],
        "status": o["status"], "doneBy": o["done_by"], "doneAt": o["done_at"], "marks": o["subtasks"],
        "timer": {"elapsed": K.timer_elapsed(st, o), "running": bool(o["timer"].get("since"))},
        "credit": o["credit"], "note": o["note"], "active": o["active"],
        "activatesAt": K.activates_at(st, o), "assignMode": t["assign"]["mode"], "private": t["private"],
    }


def template_view(t):
    return {"id": t["id"], "title": t["title"], "notes": t["notes"], "kind": t["kind"],
            "schedule": t["schedule"], "assign": t["assign"], "reward": t["reward"],
            "timer_min": t["timer_min"], "timer_mode": t["timer_mode"], "subtasks": t["subtasks"]["items"],
            "subtask_partial": t["subtasks"]["partial"], "verify": t["verify"],
            "active_from": t["active_from"], "status": t["status"], "created_by": t["created_by"],
            "private": t["private"]}


def state(st, me):
    h = st.household()
    if not h:
        return {"setup": True, "version": VERSION, "serverTime": st.now()}
    if not me:
        return {"login": True, "version": VERSION, "household": {"name": h["name"]},
                "members": [public_member(st, m) for m in st.members()], "serverTime": st.now()}
    admin = st.is_admin(me)
    # personal tasks are their owner's business; private ones are never shown to anyone else
    occs = [o for o in K.day_occurrences(st) if not (o["template"]["private"] and o["assignee"] != me["id"])]
    members = st.members()
    statuses = ("active", "proposed") if admin else ("active",)
    temps = [template_view(t) for t in K.templates(st, statuses)
             if t["kind"] != "personal" or t["created_by"] == me["id"]]
    if not admin:
        temps += [template_view(t) for t in K.templates(st, ("proposed",)) if t["created_by"] == me["id"]]
    pending = []
    if st.can_verify(me):
        rows = st.all("SELECT id FROM occurrences WHERE status IN ('pending','disputed') ORDER BY done_at")
        for r in rows:
            o = K.occurrence(st, r["id"])
            o["template"] = K.template(st, o["template_id"])
            o["active"] = True
            v = occ_view(st, o)
            v["day"] = o["day"]
            pending.append(v)
    access = K.access(st, me)
    family = {}
    if admin:
        for m in members:
            family[m["id"]] = K.access(st, m)
    done_optional = K.optional_completed(st, me["id"])
    pv = W.player_view(st, me)
    events = st.events(40)
    return {
        "version": VERSION, "serverTime": st.now(),
        "household": {"name": h["name"], "tz": h["tz"], "resetHour": h["reset_hour"],
                      "settings": h["settings"], "day": st.day()},
        "me": {**public_member(st, me, True), "verifier": bool(st.can_verify(me)),
               "player": {k: pv[k] for k in ("appearance", "levels", "titles", "background", "guideHidden",
                                             "xp", "inv", "tools", "seen", "visited")},
               "optionalDone": done_optional},
        "members": [public_member(st, m, admin) for m in members],
        "today": [occ_view(st, o) for o in occs],
        "access": access, "playing": bool(K.lease(st, me["id"])), "family": family,
        "templates": temps, "approvals": pending,
        "events": [_event_view(e) for e in events],
        "worldFound": W.world(st)["found"],
        "posts": [S.post_view(p) for p in S.posts(st)],
        "session": S.session_view(S.current_session(st), st.now()),
        "goals": _goals(st, me),
        "coins": W.player(st, me["id"])["coins"],
        "worldObjects": W.world(st)["objects"],
        "appearanceOptions": C.APPEARANCE_OPTIONS,
        "appearanceSliders": C.APPEARANCE_SLIDERS,
        "plans": B.pending_plans(st),
    }


def _goals(st, me):
    """My goals, plus everyone else's shared ones."""
    out = []
    for m in st.members():
        for g in W.player(st, m["id"]).get("goals", []):
            if m["id"] == me["id"] or not g.get("private"):
                out.append({**g, "owner": m["id"]})
    return out


def _event_view(e, images=False):
    d = e["data"]
    out = {"id": e["id"], "ts": e["ts"], "day": e["day"], "member": e["member_id"], "kind": e["kind"],
           "text": e["text"], "key": d.get("key"), "pics": bool(d.get("before") or d.get("after"))}
    if images:
        out["before"], out["after"] = d.get("before"), d.get("after")
    return out


# ===================================================================== actions

def _member_update(st, me, data):
    target = st.member(int(data.get("id", me["id"])))
    if not target:
        raise ActionError("Unknown member.", 404)
    admin = st.is_admin(me)
    if target["id"] != me["id"] and not admin:
        raise ActionError("Only an administrator can change other profiles.", 403)
    if "name" in data and admin:
        name = clean_text(data["name"], 40, True, "Name")
        st.run("UPDATE members SET name=? WHERE id=?", (name, target["id"]))
    if "role" in data and admin:
        role = "admin" if data["role"] == "admin" else "member"
        if role == "member" and target["role"] == "admin":
            admins = [m for m in st.members() if m["role"] == "admin"]
            if len(admins) <= 1:
                raise ActionError("The household needs at least one administrator.")
        st.run("UPDATE members SET role=? WHERE id=?", (role, target["id"]))
    if data.get("pin"):
        pin = str(data["pin"])
        if not (pin.isdigit() and 4 <= len(pin) <= 8):
            raise ActionError("PINs are 4 to 8 digits.")
        if not admin:
            from .store import check_pin
            row = st.one("SELECT pin_hash FROM members WHERE id=?", (me["id"],))
            if not check_pin(str(data.get("old_pin", "")), row["pin_hash"]):
                raise ActionError("Your current PIN didn't match.", 403)
        from .store import hash_pin
        st.run("UPDATE members SET pin_hash=? WHERE id=?", (hash_pin(pin), target["id"]))
    settings = dict(target["settings"])
    if admin:
        if "daily_cap" in data:
            settings["daily_cap"] = max(0, min(600, int(data["daily_cap"] or 0)))
        for key in ("quiet_start", "quiet_end"):
            if key in data:
                parse_hhmm(data[key])
                settings[key] = (data[key] or "").strip()
        if "verifier" in data:
            settings["verifier"] = bool(data["verifier"])
        if "chest_take" in data:
            settings["chest_take"] = bool(data["chest_take"])
        if "build" in data:
            settings["build"] = bool(data["build"])
        if "difficulty" in data and data["difficulty"] in ("relaxed", "normal", "challenge"):
            settings["difficulty"] = data["difficulty"]
        if "rest_today" in data:
            days = set(settings.get("rest_days", []))
            days.discard(st.day()) if not data["rest_today"] else days.add(st.day())
            settings["rest_days"] = sorted(d for d in days if d >= st.day())[-30:]
    if "simple" in data:
        settings["simple"] = bool(data["simple"])
    st.save_member_settings(target["id"], settings)


def _household_update(st, me, data):
    if not st.is_admin(me):
        raise ActionError("Only an administrator can change household settings.", 403)
    h = st.household()
    if "name" in data:
        st.run("UPDATE household SET name=? WHERE id=1", (clean_text(data["name"], 60, True, "Household name"),))
    if "tz" in data:
        from .store import ZoneInfo
        try:
            ZoneInfo(data["tz"])
        except Exception:
            raise ActionError("Unknown time zone.")
        st.run("UPDATE household SET tz=? WHERE id=1", (data["tz"],))
    if "reset_hour" in data:
        st.run("UPDATE household SET reset_hour=? WHERE id=1", (max(0, min(11, int(data["reset_hour"]))),))
    s = dict(h["settings"])
    if "session_bonus" in data:
        s["session_bonus"] = max(0, min(30, int(data["session_bonus"] or 0)))
    for key in ("paused", "vacation", "new_tasks_today", "approve_builds"):
        if key in data:
            s[key] = bool(data[key])
            if key == "paused":
                st.log(me["id"], "admin", f"{me['name']} {'paused' if s[key] else 'resumed'} household gameplay.")
            if key == "vacation":
                st.log(me["id"], "admin", f"{me['name']} {'started' if s[key] else 'ended'} household rest mode.")
    st.save_household_settings(s)


def setup(st, data):
    if st.household():
        raise ActionError("This household is already set up.")
    name = clean_text(data.get("household"), 60, True, "Household name")
    tz = data.get("tz") or "UTC"
    from .store import ZoneInfo
    try:
        ZoneInfo(tz)
    except Exception:
        tz = "UTC"
    st.run("INSERT INTO household(id, name, tz, reset_hour, settings, created) VALUES(1,?,?,4,'{}',?)",
           (name, tz, st.now()))
    mid = st.add_member(data.get("name"), data.get("pin"), "admin")
    st.log(mid, "world", f"{st.member(mid)['name']} arrived at an abandoned homestead on a new world.")
    return mid


def act(st, me, op, data, client_key):
    """Run one action. Returns (payload, new_cookie_token or None)."""
    if op == "setup":
        mid = setup(st, data)
        return {"ok": True}, st.login(mid, str(data.get("pin")), client_key)
    if op == "login":
        token = st.login(int(data.get("member_id", 0)), str(data.get("pin", "")), client_key)
        return {"ok": True}, token
    if not me:
        raise ActionError("Please sign in.", 401)
    admin = st.is_admin(me)
    g = lambda k, d=None: data.get(k, d)
    oid = lambda: int(g("id", 0))
    # ---------------- household
    if op == "logout":
        if K.lease(st, me["id"]):
            K.play_stop(st, me)
            W.leave(st, me)
        return {"ok": True, "logout": True}, None
    if op == "member_add":
        if not admin:
            raise ActionError("Only an administrator can add profiles.", 403)
        mid = st.add_member(g("name"), g("pin"), "admin" if g("role") == "admin" else "member")
        st.log(me["id"], "admin", f"{st.member(mid)['name']} joined the household.")
    elif op == "member_update":
        _member_update(st, me, data)
    elif op == "member_archive":
        if not admin:
            raise ActionError("Only an administrator can remove profiles.", 403)
        target = st.member(oid())
        if not target or target["id"] == me["id"]:
            raise ActionError("You can't remove that profile.")
        st.run("UPDATE members SET archived=1 WHERE id=?", (target["id"],))
        st.run("DELETE FROM sessions WHERE member_id=?", (target["id"],))
    elif op == "household_update":
        _household_update(st, me, data)
    elif op == "task_save":
        K.save_template(st, me, data)
    elif op == "task_archive":
        K.archive_template(st, me, oid())
    elif op == "proposal":
        K.decide_proposal(st, me, oid(), bool(g("accept")), g("reward"))
    elif op == "occ_complete":
        K.complete(st, me, oid())
    elif op == "occ_undo":
        K.undo(st, me, oid())
    elif op == "occ_subtask":
        K.set_subtask(st, me, oid(), int(g("index", -1)), bool(g("done")))
    elif op == "occ_claim":
        K.claim(st, me, oid(), release=bool(g("release")))
    elif op == "occ_timer":
        K.timer(st, me, oid(), g("action"))
    elif op == "occ_review":
        K.review(st, me, oid(), g("decision"), g("note", ""))
    elif op == "occ_dispute":
        K.dispute(st, me, oid(), g("reason"))
    elif op == "occ_excuse":
        K.excuse(st, me, oid(), bool(g("on", True)), g("note", ""))
    elif op == "appearance":
        if g("member_id", me["id"]) != me["id"]:
            raise ActionError("The active profile changed. Open Appearance again to edit this profile.", 409)
        W.appearance(st, me, data)
    elif op == "background":
        W.choose_background(st, me, g("key"))
    elif op == "guide":
        p = W.player(st, me["id"])
        p["guideHidden"] = bool(g("hidden"))
        W.save_player(st, me["id"], p)
    # ---------------- noticeboard, family sessions, goals
    elif op == "post":
        S.post(st, me, g("kind", "note"), g("text"))
    elif op == "post_reply":
        S.reply(st, me, oid(), g("text"))
    elif op == "post_vote":
        S.vote(st, me, oid(), g("choice"))
    elif op == "post_close":
        S.close(st, me, oid(), g("outcome"))
    elif op == "post_delete":
        S.delete(st, me, oid())
    elif op == "session_start":
        S.start_session(st, me, g("title"), g("minutes"), g("items"))
    elif op == "session_join":
        S.join_session(st, me)
    elif op == "session_tick":
        S.tick_item(st, me, g("index"), bool(g("done", True)))
    elif op == "session_end":
        S.end_session(st, me)
    elif op in ("goal_add", "goal_step", "goal_remove"):
        p = W.player(st, me["id"])
        if op == "goal_add":
            S.goals_add(st, me, p, g("title"), g("target", 1), g("private"))
        elif op == "goal_step":
            S.goals_step(st, me, p, g("id"), g("delta", 1))
        else:
            S.goals_remove(st, me, p, g("id"))
        W.save_player(st, me["id"], p)
    elif op == "events":
        return {"events": [_event_view(e, True) for e in st.events(40, before=g("before"))]}, None
    elif op == "plan_decide":
        B.approve(st, me, g("sid"), bool(g("yes", True)))
    # ---------------- play session
    elif op == "play_start":
        # Checkpoint the clock before opening a lease, so offline time stays offline.
        K.world_clock(st, W.world(st))
        a = K.play_start(st, me)
        return {"access": a, "enter": W.enter(st, me), "content": C.client_content(),
                "serverTime": st.now()}, None
    elif op == "play_beat":
        w = W.world(st)
        K.world_clock(st, w)
        a, stopped = K.play_beat(st, me, paused=bool(g("paused")))
        if stopped:
            W.leave(st, me)
            W.save_world(st, w, bump=False)
        else:
            W.persist_position(st, me)
        return {"access": a, "stopped": stopped, "serverTime": st.now()}, None
    elif op == "play_stop":
        if K.lease(st, me["id"]):
            W.persist_position(st, me)
        K.play_stop(st, me)
        W.leave(st, me)
    # ---------------- world
    elif op.startswith("g_"):
        return {"result": _game(st, me, op, data), "player": W.player_view(st, me)}, None
    else:
        raise ActionError("Unknown action.", 404)
    return {"state": state(st, me)}, None


def _game(st, me, op, data):
    g = lambda k, d=None: data.get(k, d)
    if op == "g_pos":
        W.pos(st, me, data)
        W.expire_offers(st)
        w = W.world(st)
        out = {"live": W.live_view(st, me)}
        if g("rev") != w["rev"]:
            out["world"] = W.world_view(st, w, g("known") or {})
        elif g("farmTime") != w["clock"]["t"]:
            out["live"]["farming"] = F.view(w)
        return out
    if op == "g_world":
        return {"world": W.world_view(st, W.world(st), g("known") or {})}
    table = {
        "g_travel": lambda: W.travel(st, me, g("exit")),
        "g_clean": lambda: W.clean(st, me, data),
        "g_snap": lambda: W.snapshot(st, me, g("sid"), g("image")),
        "g_finish": lambda: W.choose_finish(st, me, g("finish")),
        "g_repair": lambda: W.repair(st, me, g("object")),
        "g_gather": lambda: W.gather(st, me, g("node")),
        "g_floorboard": lambda: W.open_floorboard(st, me),
        "g_craft": lambda: W.craft(st, me, g("recipe"), g("station")),
        "g_tool_research": lambda: Shop.research(st, me),
        "g_tool_service": lambda: Shop.service(st, me, g("tool"), g("action")),
        "g_cook": lambda: Cook.cook(st, me, g("recipe")),
        "g_eat": lambda: Cook.eat(st, me, g("item")),
        "g_place": lambda: B.place(st, me, g("item"), g("x", 0), g("y", 0), g("rot", 0)),
        "g_pickup": lambda: B.pickup(st, me, g("pid")),
        "g_move": lambda: B.move(st, me, g("pid"), g("x", 0), g("y", 0), g("rot")),
        "g_paint": lambda: B.paint(st, me, g("pid"), g("color")),
        "g_share": lambda: B.share(st, me, g("pid"), g("share")),
        "g_theme": lambda: B.theme(st, me, g("theme")),
        "g_rest": lambda: B.rest(st, me, g("pid")),
        "g_ground": lambda: B.landscape(st, me, g("kind"), g("cells")),
        "g_plan": lambda: B.plan(st, me, g("bp"), g("x", 0), g("y", 0), g("rot", 0)),
        "g_site_give": lambda: B.give(st, me, g("sid"), g("item"), g("n", 1)),
        "g_site_work": lambda: B.work(st, me, g("sid")),
        "g_site_cancel": lambda: B.cancel(st, me, g("sid")),
        "g_site_demolish": lambda: B.demolish(st, me, g("sid")),
        "g_site_store": lambda: B.store(st, me, g("sid"), g("mode"), g("item"), g("n", 1)),
        "g_site_access": lambda: B.access(st, me, g("sid"), g("access")),
        "g_site_bed": lambda: B.bed(st, me, g("sid"), g("idx"), g("action")),
        "g_approve": lambda: B.approve(st, me, g("sid"), bool(g("yes", True))),
        "g_undo": lambda: B.undo(st, me, g("entry")),
        "g_layout_save": lambda: B.layout_save(st, me, g("name")),
        "g_layout_apply": lambda: B.layout_apply(st, me, g("idx")),
        "g_layout_delete": lambda: B.layout_delete(st, me, g("idx")),
        "g_tend": lambda: W.tend(st, me, g("pid"), g("action"), g("n", 1)),
        "g_till": lambda: F.till(st, me, g("cell")),
        "g_farm": lambda: F.tend(st, me, g("target"), g("id"), g("action"), g("seed"), g("idx")),
        "g_offer": lambda: W.offer(st, me, data),
        "g_cancel_offer": lambda: W.cancel_offer(st, me),
        "g_publish": lambda: W.publish(st, me, data),
        "g_bond": lambda: W.bond(st, me, g("cid"), g("name")),
        "g_companion_care": lambda: Care.act(st, me, g("cid"), g("action")),
        "g_command": lambda: W.command(st, me, g("cid"), g("cmd")),
        "g_praise": lambda: W.praise(st, me, g("cid"), bool(g("treat"))),
        "g_groom": lambda: W.groom(st, me, g("cid")),
        "g_note": lambda: W.note(st, me, g("text")),
        "g_glowmoth": lambda: W.discover_glowmoths(st, me),
        "g_sell": lambda: E.sell(st, me, g("item"), g("n", 1)),
        "g_buy": lambda: E.buy(st, me, g("item"), g("n", 1)),
        "g_gift": lambda: E.gift(st, me, g("to"), g("items"), g("coins", 0)),
        "g_trade": lambda: E.trade_offer(st, me, g("to"), g("give"), g("want"), g("giveCoins", 0), g("wantCoins", 0)),
        "g_trade_answer": lambda: E.trade_answer(st, me, g("id"), bool(g("accept"))),
        "g_trade_cancel": lambda: E.trade_cancel(st, me, g("id")),
        "g_chest": lambda: E.chest(st, me, g("mode"), g("item"), g("n", 1)),
        "g_stall_list": lambda: E.stall_list(st, me, g("pid"), g("item"), g("n", 1), g("price", 1)),
        "g_stall_unlist": lambda: E.stall_unlist(st, me, g("pid"), g("idx")),
        "g_stall_buy": lambda: E.stall_buy(st, me, g("pid"), g("idx"), g("n", 1)),
        "g_contract": lambda: E.contract_post(st, me, g("want"), g("reward"), g("note", "")),
        "g_contract_fill": lambda: E.contract_fill(st, me, g("id")),
        "g_contract_cancel": lambda: E.contract_cancel(st, me, g("id")),
    }
    if op == "g_debug" and os.environ.get("STARSTEAD_DEBUG") == "1":
        table["g_debug"] = lambda: W.debug(st, me, data)
    fn = table.get(op)
    if not fn:
        raise ActionError("Unknown action.", 404)
    return fn()


# ===================================================================== HTTP

class Handler(BaseHTTPRequestHandler):
    server_version = "Starstead/" + VERSION
    st = None

    def log_message(self, fmt, *args):
        if os.environ.get("STARSTEAD_VERBOSE"):
            super().log_message(fmt, *args)

    def _token(self):
        c = SimpleCookie(self.headers.get("Cookie", ""))
        return c[COOKIE].value if COOKIE in c else None

    def _send(self, status, body, ctype="application/json", headers=None):
        data = body if isinstance(body, bytes) else json.dumps(body, separators=(",", ":")).encode()
        self.send_response(status)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("X-Content-Type-Options", "nosniff")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/state":
            st = self.st
            try:
                with st.tx():
                    me = st.session_member(self._token())
                    body = state(st, me)
            except Exception:
                self._reset_caches()
                traceback.print_exc()
                return self._send(500, {"error": "Something went wrong on the server."})
            return self._send(200, body)
        if path == "/api/content":
            return self._send(200, C.client_content())
        if path in ("/", "/index.html"):
            path = "/index.html"
        file = os.path.normpath(os.path.join(STATIC, path.lstrip("/")))
        if not file.startswith(STATIC) or not os.path.isfile(file):
            return self._send(404, b"Not found", "text/plain")
        ctype = mimetypes.guess_type(file)[0] or "application/octet-stream"
        with open(file, "rb") as f:
            self._send(200, f.read(), ctype)

    def do_POST(self):
        if urlparse(self.path).path != "/api/act":
            return self._send(404, {"error": "Not found"})
        length = int(self.headers.get("Content-Length") or 0)
        if length > 400_000:
            return self._send(413, {"error": "That request is too large."})
        try:
            data = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(data, dict):
                raise ValueError
        except ValueError:
            return self._send(400, {"error": "Bad request."})
        st = self.st
        headers = {}
        try:
            with st.tx():
                token = self._token()
                me = st.session_member(token)
                op = str(data.get("op", ""))
                body, new_token = act(st, me, op, data, self.client_address[0])
                if op == "logout" and token:
                    st.logout(token)
                    headers["Set-Cookie"] = f"{COOKIE}=; Path=/; Max-Age=0; SameSite=Lax; HttpOnly"
                if new_token:
                    headers["Set-Cookie"] = (f"{COOKIE}={new_token}; Path=/; Max-Age=2592000; "
                                             f"SameSite=Lax; HttpOnly")
                    me = st.session_member(new_token)
                    if "state" not in body:
                        body["state"] = state(st, me)
        except ActionError as e:
            self._reset_caches()
            return self._send(e.status, {"error": e.message})
        except Exception:
            self._reset_caches()
            traceback.print_exc()
            return self._send(500, {"error": "Something went wrong on the server."})
        self._send(200, body, headers=headers)

    def _reset_caches(self):
        # A failed action rolled back its transaction; reload cached game state from disk.
        self.st._world = None
        self.st.__dict__["_players"] = {}


def lan_address():
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        s.close()
        return ip
    except OSError:
        return None


def main(argv=None):
    ap = argparse.ArgumentParser(description="Run the Starstead household server.")
    ap.add_argument("--host", default="127.0.0.1", help="Use 0.0.0.0 to let other devices on your Wi-Fi join.")
    ap.add_argument("--port", type=int, default=8766)
    ap.add_argument("--db", default=None, help="Path to the save file (default: starstead.sqlite3 here).")
    args = ap.parse_args(argv)
    db = args.db or os.environ.get("STARSTEAD_DB") or os.path.join(ROOT, "starstead.sqlite3")
    st = open_store(db)
    Handler.st = st
    try:
        httpd = ThreadingHTTPServer((args.host, args.port), Handler)
    except OSError as e:
        if e.errno in (errno.EADDRINUSE, getattr(errno, "WSAEADDRINUSE", -1)):
            print(f"\n  Port {args.port} is already in use, probably by another Starstead that's still running."
                  f"\n  Close its Terminal window (or press Ctrl+C in it) and start again,"
                  f"\n  or run this one on another port:  python3 server.py --port {args.port + 1}\n")
            sys.stdout.flush()
            return 2
        raise
    httpd.daemon_threads = True
    print(f"\n  Starstead {VERSION} is running.")
    print(f"  Open  http://localhost:{args.port}  in your browser.")
    if args.host == "0.0.0.0":
        ip = lan_address()
        if ip:
            print(f"  Other devices on your Wi-Fi:  http://{ip}:{args.port}")
    else:
        print("  (Only this computer can connect. Run with --host 0.0.0.0 for other devices on your Wi-Fi.)")
    print(f"  Save file: {db}")
    print("  Press Ctrl+C to stop.\n")
    sys.stdout.flush()
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n  Starstead stopped. Your household is saved.")
    finally:
        httpd.server_close()
