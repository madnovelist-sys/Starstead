"""Persistence, household identity, clock and the chronicle.

All writes go through ``Store.tx()``, which holds one process-wide lock and
one SQLite transaction. A household game server sees very little traffic, so
serialising writes is the simplest way to guarantee that rewards are credited
once and items are never duplicated.
"""

import hashlib
import hmac
import json
import os
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone

try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover - Python < 3.9
    ZoneInfo = None

SCHEMA_VERSION = 1

SCHEMA = """
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS household(
    id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT NOT NULL, tz TEXT NOT NULL,
    reset_hour INTEGER NOT NULL DEFAULT 4, settings TEXT NOT NULL DEFAULT '{}', created REAL);
CREATE TABLE IF NOT EXISTS members(
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, role TEXT NOT NULL, pin_hash TEXT NOT NULL,
    color TEXT NOT NULL, settings TEXT NOT NULL DEFAULT '{}', created REAL,
    archived INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS sessions(
    token TEXT PRIMARY KEY, member_id INTEGER NOT NULL, created REAL, seen REAL);
CREATE TABLE IF NOT EXISTS templates(
    id INTEGER PRIMARY KEY, title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '',
    kind TEXT NOT NULL, schedule TEXT NOT NULL, assign TEXT NOT NULL, reward INTEGER NOT NULL,
    timer_min INTEGER NOT NULL DEFAULT 0, timer_mode TEXT NOT NULL DEFAULT 'full',
    subtasks TEXT NOT NULL DEFAULT '[]', verify INTEGER NOT NULL DEFAULT 0,
    active_from TEXT NOT NULL DEFAULT '', start_day TEXT NOT NULL, status TEXT NOT NULL,
    created_by INTEGER, created REAL);
CREATE TABLE IF NOT EXISTS occurrences(
    id INTEGER PRIMARY KEY, template_id INTEGER NOT NULL, day TEXT NOT NULL,
    assignee INTEGER NOT NULL, status TEXT NOT NULL, claimed_by INTEGER,
    done_by INTEGER, done_at REAL, subtasks TEXT NOT NULL DEFAULT '[]',
    timer TEXT NOT NULL DEFAULT '{}', credit REAL NOT NULL DEFAULT 0,
    reviewed_by INTEGER, note TEXT NOT NULL DEFAULT '',
    UNIQUE(template_id, day, assignee));
CREATE TABLE IF NOT EXISTS ledger(
    id INTEGER PRIMARY KEY, member_id INTEGER NOT NULL, day TEXT NOT NULL,
    minutes REAL NOT NULL, kind TEXT NOT NULL, ref TEXT NOT NULL UNIQUE, created REAL);
CREATE TABLE IF NOT EXISTS playdays(
    member_id INTEGER NOT NULL, day TEXT NOT NULL, earned_spent REAL NOT NULL DEFAULT 0,
    total REAL NOT NULL DEFAULT 0, PRIMARY KEY(member_id, day));
CREATE TABLE IF NOT EXISTS leases(
    member_id INTEGER PRIMARY KEY, mode TEXT NOT NULL, started REAL, beat REAL, charged REAL,
    paused INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS events(
    id INTEGER PRIMARY KEY, ts REAL NOT NULL, day TEXT NOT NULL, member_id INTEGER,
    kind TEXT NOT NULL, text TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}');
CREATE TABLE IF NOT EXISTS world(id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS players(member_id INTEGER PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS posts(
    id INTEGER PRIMARY KEY, ts REAL NOT NULL, member_id INTEGER NOT NULL, kind TEXT NOT NULL,
    text TEXT NOT NULL, data TEXT NOT NULL DEFAULT '{}', closed INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS fsessions(id INTEGER PRIMARY KEY, data TEXT NOT NULL, ended INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS occ_day ON occurrences(day);
CREATE INDEX IF NOT EXISTS ledger_member_day ON ledger(member_id, day);
CREATE INDEX IF NOT EXISTS events_ts ON events(ts);
"""

MEMBER_COLORS = ["#d49a4a", "#4f7f86", "#8a6aa8", "#6f8f5c", "#b5545a", "#c9764a", "#3d6b8a", "#9a8a3a"]

DEFAULT_HOUSEHOLD_SETTINGS = {
    "paused": False,              # manual control: blocks all gameplay
    "vacation": False,            # household rest: required chores are excused
    "new_tasks_today": True,      # do newly created chores count toward today's gate?
    "session_bonus": 5,           # bonus minutes each helper earns when a family session gets everything done
    "approve_builds": True,       # outbuildings planned by non-administrators wait for approval
}

DEFAULT_MEMBER_SETTINGS = {
    "daily_cap": 0,               # minutes of total play per day, 0 = no cap
    "quiet_start": "",            # "21:00" style local times; blank = none
    "quiet_end": "",
    "rest_days": [],              # household days where required chores are excused
    "difficulty": "normal",
    "simple": False,              # simplified panels for younger players
    "verifier": False,            # may approve other members' tasks
    "chest_take": True,           # may take things out of the family chest
    "build": True,                # may place, move, paint and landscape
}

PBKDF2_ROUNDS = 120_000


class ActionError(Exception):
    def __init__(self, message, status=400):
        super().__init__(message)
        self.message = message
        self.status = status


def hash_pin(pin, salt=None):
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), PBKDF2_ROUNDS).hex()
    return f"pbkdf2${PBKDF2_ROUNDS}${salt}${digest}"


def check_pin(pin, stored):
    try:
        _, rounds, salt, digest = stored.split("$")
        test = hashlib.pbkdf2_hmac("sha256", pin.encode(), bytes.fromhex(salt), int(rounds)).hex()
        return hmac.compare_digest(test, digest)
    except (ValueError, TypeError):
        return False


def clean_text(value, limit=120, required=False, label="Text"):
    text = " ".join(str(value or "").split())[:limit]
    if required and not text:
        raise ActionError(f"{label} is required.")
    return text


def parse_hhmm(value):
    value = (value or "").strip()
    if not value:
        return None
    try:
        h, m = value.split(":")
        h, m = int(h), int(m)
    except ValueError:
        raise ActionError("Times look like 18:30.")
    if not (0 <= h < 24 and 0 <= m < 60):
        raise ActionError("Times look like 18:30.")
    return h * 60 + m


class Store:
    def __init__(self, path, clock=time.time):
        self.path = path
        self.clock = clock
        self.lock = threading.RLock()
        self.db = sqlite3.connect(path, check_same_thread=False, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("PRAGMA foreign_keys=ON")
        self.db.executescript(SCHEMA)
        self._migrate()
        self._tx_depth = 0
        self.login_failures = {}
        self.presence = {}        # member_id -> live position (not persisted every frame)
        self.creature_live = {}   # creature id -> last state published by the scene host
        self.offers = {}          # member_id -> pending food offer for a creature
        with self.tx():
            if self.one("SELECT value FROM meta WHERE key='schema'") is None:
                self.db.execute("INSERT INTO meta VALUES('schema', ?)", (str(SCHEMA_VERSION),))
            # A surviving lease is resumable, but no browser was active while the server was down.
            self.db.execute("UPDATE leases SET paused=1 WHERE paused=0")

    def _migrate(self):
        """Add columns introduced after a save was first created."""
        cols = {r["name"] for r in self.db.execute("PRAGMA table_info(templates)")}
        if "private" not in cols:
            self.db.execute("ALTER TABLE templates ADD COLUMN private INTEGER NOT NULL DEFAULT 0")

    # ------------------------------------------------------------------ basics
    def now(self):
        return float(self.clock())

    @contextmanager
    def tx(self):
        with self.lock:
            outer = self._tx_depth == 0
            if outer:
                self.db.execute("BEGIN IMMEDIATE")
            self._tx_depth += 1
            try:
                yield
            except BaseException:
                self._tx_depth -= 1
                if outer:
                    self.db.execute("ROLLBACK")
                raise
            else:
                self._tx_depth -= 1
                if outer:
                    self.db.execute("COMMIT")

    def one(self, sql, args=()):
        return self.db.execute(sql, args).fetchone()

    def all(self, sql, args=()):
        return self.db.execute(sql, args).fetchall()

    def run(self, sql, args=()):
        return self.db.execute(sql, args)

    # --------------------------------------------------------------- household
    def household(self):
        row = self.one("SELECT * FROM household WHERE id=1")
        if not row:
            return None
        h = dict(row)
        h["settings"] = {**DEFAULT_HOUSEHOLD_SETTINGS, **json.loads(h["settings"] or "{}")}
        return h

    def save_household_settings(self, settings):
        self.run("UPDATE household SET settings=? WHERE id=1", (json.dumps(settings),))

    def tzinfo(self):
        h = self.household()
        name = h["tz"] if h else "UTC"
        if ZoneInfo:
            try:
                return ZoneInfo(name)
            except Exception:
                pass
        return timezone.utc

    def local(self, ts=None):
        return datetime.fromtimestamp(self.now() if ts is None else ts, self.tzinfo())

    def reset_hour(self):
        h = self.household()
        return h["reset_hour"] if h else 4

    def day(self, ts=None):
        """The household day: local date, rolling over at the reset hour."""
        return (self.local(ts) - timedelta(hours=self.reset_hour())).date().isoformat()

    def day_start(self, day):
        """Timestamp when a household day begins."""
        d = datetime.fromisoformat(day)
        start = datetime(d.year, d.month, d.day, self.reset_hour(), tzinfo=self.tzinfo())
        return start.timestamp()

    def day_time(self, day, minutes):
        """Timestamp for a local clock time (minutes after midnight) within a household day."""
        d = datetime.fromisoformat(day).date()
        if minutes < self.reset_hour() * 60:
            d = d + timedelta(days=1)
        dt = datetime(d.year, d.month, d.day, minutes // 60, minutes % 60, tzinfo=self.tzinfo())
        return dt.timestamp()

    # ----------------------------------------------------------------- members
    def member(self, member_id):
        row = self.one("SELECT * FROM members WHERE id=? AND archived=0", (member_id,))
        if not row:
            return None
        m = dict(row)
        m["settings"] = {**DEFAULT_MEMBER_SETTINGS, **json.loads(m["settings"] or "{}")}
        return m

    def members(self, include_archived=False):
        sql = "SELECT id FROM members" + ("" if include_archived else " WHERE archived=0") + " ORDER BY id"
        found = (self.member(r["id"]) for r in self.all(sql))
        return [m for m in found if m]

    def is_admin(self, member):
        return member and member["role"] == "admin"

    def can_verify(self, member):
        return member and (member["role"] == "admin" or member["settings"].get("verifier"))

    def add_member(self, name, pin, role="member", settings=None):
        name = clean_text(name, 40, True, "Name")
        if not (str(pin).isdigit() and 4 <= len(str(pin)) <= 8):
            raise ActionError("PINs are 4 to 8 digits.")
        if self.one("SELECT id FROM members WHERE lower(name)=lower(?) AND archived=0", (name,)):
            raise ActionError("Someone in the household already has that name.")
        count = self.one("SELECT COUNT(*) AS n FROM members")["n"]
        color = MEMBER_COLORS[count % len(MEMBER_COLORS)]
        cur = self.run(
            "INSERT INTO members(name, role, pin_hash, color, settings, created) VALUES(?,?,?,?,?,?)",
            (name, role, hash_pin(str(pin)), color, json.dumps({**DEFAULT_MEMBER_SETTINGS, **(settings or {})}),
             self.now()))
        return cur.lastrowid

    def save_member_settings(self, member_id, settings):
        self.run("UPDATE members SET settings=? WHERE id=?", (json.dumps(settings), member_id))

    # ---------------------------------------------------------------- sessions
    def login(self, member_id, pin, client_key="local"):
        key = (client_key, member_id)
        fails = [t for t in self.login_failures.get(key, []) if self.now() - t < 300]
        if len(fails) >= 6:
            raise ActionError("Too many tries. Wait a few minutes and try again.", 429)
        row = self.one("SELECT pin_hash FROM members WHERE id=? AND archived=0", (member_id,))
        if not row or not check_pin(str(pin), row["pin_hash"]):
            fails.append(self.now())
            self.login_failures[key] = fails
            raise ActionError("That PIN didn't match.", 403)
        self.login_failures.pop(key, None)
        token = secrets.token_urlsafe(24)
        self.run("INSERT INTO sessions VALUES(?,?,?,?)", (token, member_id, self.now(), self.now()))
        return token

    def session_member(self, token):
        if not token:
            return None
        row = self.one("SELECT member_id, seen FROM sessions WHERE token=?", (token,))
        if not row:
            return None
        if self.now() - row["seen"] > 60 * 60 * 24 * 30:
            self.run("DELETE FROM sessions WHERE token=?", (token,))
            return None
        if self.now() - row["seen"] > 60:
            self.run("UPDATE sessions SET seen=? WHERE token=?", (self.now(), token))
        return self.member(row["member_id"])

    def logout(self, token):
        self.run("DELETE FROM sessions WHERE token=?", (token,))

    # --------------------------------------------------------------- chronicle
    def log(self, member_id, kind, text, data=None, ts=None):
        ts = self.now() if ts is None else ts
        self.run("INSERT INTO events(ts, day, member_id, kind, text, data) VALUES(?,?,?,?,?,?)",
                 (ts, self.day(ts), member_id, kind, text, json.dumps(data or {})))

    def events(self, limit=80, before=None, kinds=None):
        sql, args = "SELECT * FROM events", []
        where = []
        if before:
            where.append("id < ?")
            args.append(before)
        if kinds:
            where.append("kind IN (%s)" % ",".join("?" * len(kinds)))
            args += kinds
        if where:
            sql += " WHERE " + " AND ".join(where)
        sql += " ORDER BY id DESC LIMIT ?"
        args.append(limit)
        out = []
        for r in self.all(sql, args):
            e = dict(r)
            e["data"] = json.loads(e["data"] or "{}")
            out.append(e)
        return out


def open_store(path=None, clock=time.time):
    path = path or os.environ.get("STARSTEAD_DB") or os.path.join(os.getcwd(), "starstead.sqlite3")
    return Store(path, clock)
