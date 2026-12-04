import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from starstead import web  # noqa: E402
from starstead.store import ActionError, open_store  # noqa: E402

# 2026-12-03 15:00 in Indianapolis (UTC-5) -> household day 2026-12-03
BASE = 1796328000.0


class Clock:
    def __init__(self, t=BASE):
        self.t = t

    def __call__(self):
        return self.t

    def advance(self, seconds):
        self.t += seconds


class Household:
    """Drive the server exactly like the browser does, without HTTP."""

    def __init__(self):
        self.dir = tempfile.TemporaryDirectory()
        self.clock = Clock()
        self.st = open_store(os.path.join(self.dir.name, "t.sqlite3"), self.clock)
        self.tokens = {}

    def act(self, who, op, **data):
        st = self.st
        try:
            with st.tx():
                me = st.session_member(self.tokens.get(who))
                body, token = web.act(st, me, op, {"op": op, **data}, "test")
                if token:
                    self.tokens[who] = token
                return body
        except Exception:
            st._world = None
            st.__dict__["_players"] = {}
            raise

    def state(self, who):
        with self.st.tx():
            return web.state(self.st, self.st.session_member(self.tokens.get(who)))

    def setup(self, admin="Pete", pin="1234"):
        self.act(admin, "setup", household="Test Homestead", tz="America/Indiana/Indianapolis",
                 name=admin, pin=pin)
        return self.state(admin)["me"]["id"]

    def add(self, name, pin="2222", by="Pete"):
        self.act(by, "member_add", name=name, pin=pin)
        mid = next(m["id"] for m in self.state(by)["members"] if m["name"] == name)
        self.act(name, "login", member_id=mid, pin=pin)
        return mid

    def task(self, by="Pete", **kw):
        data = {"title": "Make bed", "kind": "required", "reward": 5, "assign": {"mode": "anyone"}}
        data.update(kw)
        self.act(by, "task_save", **data)
        s = self.state(by)
        return next(o for o in reversed(s["today"]) if o["title"] == data["title"])

    def occs(self, who, title):
        return [o for o in self.state(who)["today"] if o["title"] == title]

    def close(self):
        self.st.db.close()
        self.dir.cleanup()


__all__ = ["Household", "ActionError", "BASE"]
