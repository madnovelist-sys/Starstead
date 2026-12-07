// Starstead game client: a full-screen illustrated world on one canvas.
import { api } from "../api.js";
import * as D from "./draw.js";
import { NavGrid, depthScale, pointInPoly, polyBounds } from "./nav.js";
import { Surface, BRUSH } from "./grime.js";
import { CreatureSim } from "./creature.js";
import { Particles, Lighting, Rain, daylight, weatherAt, clockText } from "./fx.js";
import { Audio } from "./audio.js";
import { Hud } from "./hud.js";
import { View3D } from "./view3d.js";
import * as G from "./buildgeo.js";
import { BuildMode } from "./buildmode.js";
import { netSample, netFollow, routeAhead } from "./netsmooth.js";
import { strideDistancePerRadian } from "./colonist_stride.js";

const WORKSHOP_ART = "/art/illustrated-workshop.jpg";

const CLEAN_TOOLS = ["broom", "scrub", "cloth", "scraper"];
const DAY_SECONDS = 840, NIGHT_SECONDS = 200, CYCLE = DAY_SECONDS + NIGHT_SECONDS, START_OFFSET = 180;
const planetMinutes = (t) => { const u = (((t + START_OFFSET) % CYCLE) + CYCLE) % CYCLE; return u < DAY_SECONDS ? 360 + u : (1200 + (u - DAY_SECONDS) * 3) % 1440; };
const planetDay = (t) => Math.floor((t + START_OFFSET) / CYCLE) + 1;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);

const IDLE_MS = 150000;   // two and a half minutes without input pauses the play-time clock

const OBJECT_BOX = {
  pump: [616, 286, 684, 366], workbench: [136, 392, 274, 462], solar: [418, 230, 574, 306],
  sideboard: [432, 210, 592, 280], stove: [446, 40, 520, 100], floorboard: [106, 526, 194, 558],
  exchange: [0, 0, 1, 1], chest: [0, 0, 1, 1],
};
const EXIT_BOX = { cottage_door: [220, 234, 274, 326] };

export class Game {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById("game");
    this.audio = new Audio();
    this.particles = new Particles();
    this.lighting = new Lighting();
    this.rain = new Rain();
    this.images = {};
    this.running = false;
  }

  // ======================================================================= lifecycle
  async start() {
    this.audio.start();
    const r = await api.act("play_start");
    this.content = r.content;
    for (const [k, it] of Object.entries(r.content.items)) D.ITEM_META[k] = it;
    this.access = r.access;
    this.earnedLeft = r.access.earned;
    this.me = this.app.state.me;
    this.members = this.app.state.members;
    this.player = r.enter.player;
    this.surfInfo = {};
    this.world = { objects: {}, nodes: {}, placed: [], creatures: {}, found: {} };
    this.creatures = new CreatureSim(this);
    this.others = new Map();
    this.offer = null;
    this.zoom = 1;
    this.zoomOutdoor = 1.35;
    this.zoomIndoor = 1.7;
    this.showDirt = false;
    this.keys = new Set();
    this.queue = Promise.resolve();
    this.praiseUntil = 0;
    this.time = 0;
    this.initBuild();
    this.planetT = r.enter.world.time.t;
    this.applyWorld(r.enter.world, true);
    this.applyLive(r.enter.live);
    this.root.innerHTML = '<canvas class="world"></canvas>';
    this.canvas = this.root.querySelector("canvas");
    this.ctx = this.canvas.getContext("2d");
    this.hud = new Hud(this, this.root);
    this.root.hidden = false;
    document.body.style.overflow = "hidden";
    await this.loadImages();
    this.enterScene(this.player.scene, this.player.x, this.player.y);
    this.bind();
    this.running = true;
    this.last = performance.now();
    this.timers = [
      setInterval(() => this.poll(), 250),
      setInterval(() => this.beat(), 10000),
      setInterval(() => this.flushCleaning(), 260),
      setInterval(() => this.publish(), 420),
    ];
    requestAnimationFrame((t) => this.frame(t));
    if (!this.player.guideHidden && !this.player.visited.includes("fernwild") && !this.world.surfaces?.solar_dust?.done) {
      setTimeout(() => this.hud.banner("Welcome home", this.me.name, "An abandoned homestead, a quiet valley, and a whole world to restore."), 600);
    }
  }

  async stop(reason) {
    if (!this.running) return;
    this.running = false;
    this.timers.forEach(clearInterval);
    this.unbind();
    try { await this.flushCleaning(); } catch (e) {}
    try { await api.act("g_pos", this.posData()); } catch (e) {}
    try { await api.act("play_stop"); } catch (e) {}
    this.audio.stop();
    this.v3?.dispose(); this.v3 = null;
    this.root.hidden = true;
    this.root.innerHTML = "";
    document.body.style.overflow = "";
    this.app.gameEnded(reason);
  }

  loadImages() {
    const list = [...Object.values(this.content.scenes).map((s) => s.image), WORKSHOP_ART];
    return Promise.all(list.map((src) => new Promise((res) => {
      if (this.images[src]) return res();
      const img = new Image();
      img.onload = () => { this.images[src] = img; res(); };
      img.onerror = () => res();
      img.src = src;
    })));
  }

  // ======================================================================= scenes
  enterScene(sceneId, x, y) {
    if (this.build && this.hud) this.toggleBuild(false);
    this.working = null; this.groundStroke = null; this.groundLocal = null;
    this.sceneId = sceneId;
    this.scene = this.content.scenes[sceneId];
    this.meState = this.meState || { phase: 0, facing: 1, dir: "front", tool: "hand", stepPhase: 0 };
    Object.assign(this.meState, { x, y, path: [], moving: false, act: null, pending: null, vx: 0, vy: 0 });
    this.surfaces = new Map();
    for (const [sid, spec] of Object.entries(this.content.surfaces)) {
      if (spec.scene !== sceneId) continue;
      const info = this.surfInfo[sid];
      if (!info) continue;
      const s = new Surface(sid, spec, info.cells);
      s.v = info.v; s.frac = info.frac; s.done = info.done; if (s.done) s.fade = 0;
      this.surfaces.set(sid, s);
    }
    this.rebuildNav();
    this.creatures.sync(this.world.creatures, sceneId);
    this.root.classList.toggle("is3d", this.is3d);
    if (this.is3d) {
      if (!this.v3) {
        try { this.v3 = new View3D(this, this.root, this.canvas); }
        catch (e) {
          console.error(e);
          this.ended = true;
          this.hud.overlay("3D graphics are switched off", "Starstead's homestead is a 3D miniature and needs WebGL. Try an up-to-date Chrome, Edge, Safari or Firefox, or turn on hardware acceleration in your browser's settings.", [{ a: "endPlay", label: "Back to Today" }]);
          return;
        }
      }
      this.v3.built = null;
      this.v3.build(sceneId);
      this.v3.setVisible(true);
      this.v3.target.set(clamp(x, 140, 860), 20, clamp(y, 160, 700));
      this.meState.yaw = this.meState.yaw ?? 0;
    } else if (this.v3) this.v3.setVisible(false);
    this.camera = { x: x, y: y - 40 };
    this.clampCamera(true);
    this.sceneTime = 0;
    this.stroke = null;
    this.placing = null;
    this.tossing = null;
    this.particles.list = [];
    this.pathCache = null;
    this.hud?.close();
    const d = daylight(planetMinutes(this.planetT));
    this.audio.setScene(sceneId, d.night, weatherAt(planetDay(this.planetT), planetMinutes(this.planetT)).rain && this.scene.outdoor);
    if (sceneId === "homestead" && !this.is3d && !this.groundCache) this.groundCache = this.paintPath();
  }

  rebuildNav() {
    const C = this.content, pad = 7;
    const blockers = (this.world.placed || []).filter((o) => o.scene === this.sceneId && !G.footprint(C, o.kind).flat)
      .map((o) => { const f = G.footprint(C, o.kind); return { poly: G.rect(o.x, o.y, f.w + pad * 2, f.d + pad * 2, o.rot || 0) }; });
    for (const s of this.world.sites || []) if (s.scene === this.sceneId && s.status !== "planned" && !(s.bp === "shelter" && s.status === "done")) {
      const [w, d] = C.blueprints[s.bp].size;
      blockers.push({ poly: G.rect(s.x, s.y, w + pad * 2, d + pad * 2, s.rot || 0) });
    }
    this.nav = new NavGrid(this.scene, blockers);
  }

  get is3d() { return this.scene?.view === "iso3d"; }
  /** Indoors and outdoors keep their own zoom; rooms sit closer by default. */
  get zoom3d() { return this.scene?.outdoor === false ? this.zoomIndoor : this.zoomOutdoor; }
  set zoom3d(v) {
    if (this.scene?.outdoor === false) this.zoomIndoor = clamp(v, 1.2, 3.8);
    else this.zoomOutdoor = clamp(v, 0.7, 3.8);
  }
  scaleAt(y) { return this.is3d ? 1 : depthScale(this.scene, y); }
  walkableFor(x, y) {
    if (!this.is3d) return this.nav.walkable(x, y);
    // creatures are big in the miniature: keep their whole body clear of props
    const n = this.nav;
    return n.walkable(x, y) && n.walkable(x + 24, y) && n.walkable(x - 24, y) && n.walkable(x, y + 24) && n.walkable(x, y - 24);
  }
  walkTarget(x, y) {
    const [w, h] = this.scene.size || [1000, 620];
    const p = this.nav.nearestWalkable(clamp(x, 5, w - 5), clamp(y, 5, h - 5));
    return p ? { x: p[0], y: p[1] } : null;
  }
  /** A puff of particles at a spot in the world, h units above the ground. */
  burstAt(kind, x, y, h, n, s = 1) {
    if (this.is3d) this.particles.burst(kind, 0, 0, n, 1.4 * s, { x, h, z: y });
    else this.particles.burst(kind, x, y - h * this.scaleAt(y), n, s * this.scaleAt(y));
  }

  /** Where a creature should stand to eat from this person's hand (3D). */
  handSpot(p) {
    const yaw = p.yaw ?? 0;
    return [p.x + Math.sin(yaw) * 84, p.y + Math.cos(yaw) * 84];
  }
  nameOf(id) { return (this.members.find((m) => m.id === id) || {}).name || "someone"; }

  paintPath() {
    const c = document.createElement("canvas");
    c.width = 1000; c.height = 620;
    const g = c.getContext("2d");
    const pts = [[246, 336], [300, 372], [420, 392], [560, 402], [700, 410], [840, 416], [1000, 412]];
    const branch = [[300, 372], [250, 420], [210, 470]];
    const stampAlong = (p, w0, w1) => {
      for (let i = 0; i < p.length - 1; i++) {
        const [ax, ay] = p[i], [bx, by] = p[i + 1];
        const n = Math.ceil(dist(ax, ay, bx, by) / 4);
        for (let k = 0; k < n; k++) {
          const t = k / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t;
          const s = depthScale(this.content.scenes.homestead, y);
          const w = (w0 + (w1 - w0) * (i + t) / (p.length - 1)) * s;
          const gr = g.createRadialGradient(x, y, 0, x, y, w);
          gr.addColorStop(0, "rgba(176,146,100,0.16)"); gr.addColorStop(0.7, "rgba(168,138,94,0.09)"); gr.addColorStop(1, "rgba(160,130,90,0)");
          g.fillStyle = gr; g.save(); g.translate(x, y); g.scale(1, 0.42); g.translate(-x, -y); g.beginPath(); g.arc(x, y, w, 0, 7); g.fill(); g.restore();
        }
      }
    };
    stampAlong(pts, 34, 40);
    stampAlong(branch, 22, 26);
    // pebbles
    for (let i = 0; i < 70; i++) {
      const seg = pts[(i % (pts.length - 1))], nxt = pts[(i % (pts.length - 1)) + 1];
      const t = (i * 0.137) % 1, x = seg[0] + (nxt[0] - seg[0]) * t + ((i * 37) % 30 - 15), y = seg[1] + (nxt[1] - seg[1]) * t + ((i * 53) % 10 - 5);
      g.fillStyle = `rgba(${120 + (i % 3) * 20},${110 + (i % 2) * 15},${95},0.45)`;
      g.beginPath(); g.ellipse(x, y, 2.5, 1.4, 0, 0, 7); g.fill();
    }
    return c;
  }

  // ======================================================================= world sync
  applyWorld(w, initial = false) {
    if (!w) return;
    this.worldRev = w.rev;
    for (const [sid, info] of Object.entries(w.surfaces || {})) {
      const old = this.surfInfo[sid] || {};
      this.surfInfo[sid] = { ...old, v: info.v, done: info.done, frac: info.frac, cells: info.cells || old.cells };
      const s = this.surfaces?.get(sid);
      if (s) {
        if (info.cells) s.merge(info.cells, info.v);
        s.frac = info.frac;
        if (info.done && !s.done) { s.done = true; s.fade = 1; }
      }
    }
    const navSig = (W) => JSON.stringify([(W.placed || []).map((o) => [o.id, o.x, o.y, o.rot]), (W.sites || []).map((s) => [s.id, s.status])]);
    const placedBefore = navSig(this.world);
    const foundBefore = this.world.found || {};
    const offersBefore = new Set((this.world.trades || []).map((t) => t.id));
    this.world = { ...this.world, ...w };
    if (w.farming) this.farmTime = w.time.t;
    if (w.time) this.planetT = Math.max(this.planetT || 0, w.time.t);
    if (!initial) {
      if (navSig(this.world) !== placedBefore) this.rebuildNav();
      this.creatures.sync(w.creatures, this.sceneId);
      for (const t of w.trades || []) {
        if (t.to === this.me.id && !offersBefore.has(t.id)) this.hud.notice(`${this.nameOf(t.from)} offered you a trade. Open your bag (I) → Trades.`, 5000);
      }
      for (const k of Object.keys(w.found)) {
        if (!foundBefore[k] && w.found[k].by !== this.me.id) {
          const d = this.content.discoveries[k] || this.content.lore[k];
          this.hud.notice(`${this.nameOf(w.found[k].by)} discovered ${d.name || d.title}.`, 4000);
        }
      }
    }
  }

  applyLive(live) {
    if (!live) return;
    this.hosts = live.hosts || {};
    this.isHost = this.hosts[this.player.scene] === this.me.id;
    this.cmds = live.cmds || [];
    if (live.companionCare) this.world.companionCare = live.companionCare;
    if (live.farming) {
      this.world.farming = live.farming;
      this.farmTime = live.time.t;
    }
    if (typeof live.time?.t === "number" && Math.abs(live.time.t - this.planetT) > 2) this.planetT = live.time.t;
    const seen = new Set();
    const now = api.now();
    for (const o of live.others || []) {
      seen.add(o.id);
      let p = this.others.get(o.id);
      if (!p) { p = { ...o, phase: 0, dir: "front", vx: 0, vy: 0 }; this.others.set(o.id, p); }
      p.tx = o.x; p.ty = o.y;
      if (p.scene !== o.scene) { p.x = o.x; p.y = o.y; p.net = null; p.netT = null; }
      netSample(p, { ...o, t: o.at }, now);
      Object.assign(p, { scene: o.scene, name: o.name, appearance: o.appearance, act: o.act, tool: o.tool, moving: o.moving,
        slow: o.slow, offer: o.offer, rel: o.rel, facingNet: o.facing, reachX: o.tx, reachY: o.ty, reachH: o.th, yawNet: o.yaw });
    }
    for (const id of [...this.others.keys()]) if (!seen.has(id)) this.others.delete(id);
    if (!this.isHost && live.creatures) this.creatures.applyLive(live.creatures);
  }

  applyPlayer(pv) {
    if (!pv) return;
    const before = this.player;
    this.player = pv;
    // creature feeding feedback for non-hosts (and confirmation for hosts)
    for (const [cid, r] of Object.entries(pv.rel || {})) {
      const old = before.rel?.[cid];
      if (old && r.hand > old.hand) this.onFed(cid, "hand");
      const rec = this.world.creatures?.[cid];
      if (rec && !rec.owner && r.trust >= this.content.trustBond && r.hand >= this.content.bondFeeds &&
          !(old && old.trust >= this.content.trustBond && old.hand >= this.content.bondFeeds)) {
        this.audio.bond();
        this.hud.banner("It trusts you", "A sailback chose you", "Give it a name to make it your companion.");
        this.hud.open("creature", cid);
      }
    }
    if (this.offer && this.offer.mode === "hand" && !(pv.inv?.amberfruit > 0)) this.offer = null;
  }

  companionShelter(creature) {
    const reach = this.content.companionCare;
    const me = this.meState;
    return (this.world.sites || []).find((s) => s.bp === "shelter" && s.status === "done" && s.scene === this.sceneId &&
      dist(me.x, me.y, s.x, s.y) <= reach.shelterReach && dist(creature.x, creature.y, s.x, s.y) <= reach.restReach);
  }

  onFed(cid, mode) {
    const c = this.creatures.list.get(cid);
    if (c) {
      this.burstAt("heart", c.x, c.y, 90, 4);
      this.audio.creature("happy");
    }
    if (this.offer?.cid === cid) { this.offer = null; this.meState.act = null; }
  }

  // ======================================================================= input
  /** Nobody has touched the game for a while: stop the clock on their minutes until they're back. */
  get idle() { return performance.now() - (this.lastInput || performance.now()) > IDLE_MS; }
  touch() {
    const was = this.idle;
    this.lastInput = performance.now();
    if (was) { this.hud.el.idle.hidden = true; this.beat(); }
  }

  bind() {
    this.lastInput = performance.now();
    const touch = (this.touchFn = () => this.touch());
    for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.addEventListener(ev, touch, { passive: true });
    this.touchMove = (e) => { if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) touch(); };
    window.addEventListener("pointermove", this.touchMove, { passive: true });
    this.h = {
      resize: () => this.resize(),
      down: (e) => this.onDown(e), move: (e) => this.onMove(e), up: (e) => this.onUp(e),
      key: (e) => this.onKey(e, true), keyup: (e) => this.onKey(e, false),
      wheel: (e) => { e.preventDefault(); this.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12); },
      vis: () => this.beat(),
      blur: () => this.keys.clear(),
    };
    window.addEventListener("resize", this.h.resize);
    this.canvas.addEventListener("pointerdown", this.h.down);
    window.addEventListener("pointermove", this.h.move);
    window.addEventListener("pointerup", this.h.up);
    window.addEventListener("pointercancel", this.h.up);
    window.addEventListener("keydown", this.h.key);
    window.addEventListener("keyup", this.h.keyup);
    window.addEventListener("blur", this.h.blur);
    this.canvas.addEventListener("wheel", this.h.wheel, { passive: false });
    document.addEventListener("visibilitychange", this.h.vis);
    this.pointers = new Map();
    this.resize();
  }
  unbind() {
    for (const ev of ["pointerdown", "keydown", "wheel", "touchstart"]) window.removeEventListener(ev, this.touchFn);
    window.removeEventListener("pointermove", this.touchMove);
    window.removeEventListener("resize", this.h.resize);
    window.removeEventListener("pointermove", this.h.move);
    window.removeEventListener("pointerup", this.h.up);
    window.removeEventListener("pointercancel", this.h.up);
    window.removeEventListener("keydown", this.h.key);
    window.removeEventListener("keyup", this.h.keyup);
    window.removeEventListener("blur", this.h.blur);
    document.removeEventListener("visibilitychange", this.h.vis);
  }

  resize() {
    this.W = window.innerWidth; this.H = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(this.W * this.dpr);
    this.canvas.height = Math.round(this.H * this.dpr);
    this.clampCamera(true);
    this.v3?.resize();
  }

  get k() { return Math.max(this.W / 1000, this.H / 620) * this.zoom; }
  toWorld(sx, sy) {
    if (this.is3d && this.v3) return this.v3.groundAt(sx, sy) || { x: this.meState.x, y: this.meState.y };
    return { x: (sx - this.W / 2) / this.k + this.camera.x, y: (sy - this.H / 2) / this.k + this.camera.y };
  }
  toScreen(x, y, h = 0) {
    if (this.is3d && this.v3) return this.v3.project(x, h, y);
    return { x: (x - this.camera.x) * this.k + this.W / 2, y: (y - this.camera.y) * this.k + this.H / 2 };
  }
  setZoom(z) { this.zoom = clamp(z, 1, 2.4); this.clampCamera(false); }
  zoomBy(f) {
    if (this.is3d) this.zoom3d = this.zoom3d * f;
    else this.setZoom(this.zoom * f);
  }

  clampCamera(snap) {
    if (!this.camera || !this.W) return;
    const k = this.k, hw = this.W / (2 * k), hh = this.H / (2 * k);
    const m = this.meState;
    const tx = m ? m.x : 500, ty = m ? m.y - 50 : 310;
    const cx = 1000 <= hw * 2 ? 500 : clamp(tx, hw, 1000 - hw);
    const cy = 620 <= hh * 2 ? 310 : clamp(ty, hh, 620 - hh);
    if (snap) { this.camera.x = cx; this.camera.y = cy; }
    this.camTarget = { x: cx, y: cy };
  }

  onKey(e, down) {
    if (!this.running) return;
    const tag = (e.target.tagName || "").toLowerCase();
    if (tag === "input" || tag === "textarea") { if (e.key === "Enter" && down) this.hudEnter(e.target); return; }
    const k = e.key.toLowerCase();
    if (down) {
      if (["arrowup", "arrowdown", "arrowleft", "arrowright", "w", "a", "s", "d"].includes(k)) {
        this.keys.add(k); e.preventDefault();
        this.meState.path = []; this.meState.pending = null; this.cancelOffer();
      }
      if (this.buildKey(k, e)) { e.preventDefault(); return; }
      if (k === "shift") this.keys.add("shift");
      if (k === "e" || k === " " || k === "enter") { e.preventDefault(); this.interactNearest(); }
      if (/^[1-6]$/.test(k)) { const t = this.toolOrder()[Number(k) - 1]; if (t) this.setTool(t); }
      if (k === "i") this.hud.toggle("bag");
      if (k === "j") this.hud.toggle("journal");
      if (k === "h") this.toggleDirt();
      if (k === "escape") { if (this.workshop) this.closeWorkshop(); else if (this.placing || this.tossing) { this.placing = null; this.tossing = null; this.hud.notice("Cancelled."); } else this.hud.close(); }
      if (k === "=" || k === "+") this.zoomBy(1.15);
      if (k === "-") this.zoomBy(1 / 1.15);
      if ((k === "q" || k === "[") && this.v3 && this.is3d) this.v3.rotate(-1);
      if ((k === "r" || k === "]") && this.v3 && this.is3d) this.v3.rotate(1);
    } else {
      this.keys.delete(k);
    }
  }

  onDown(e) {
    if (this.workshop) return;
    this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pointers.size === 2) { const [a, b] = [...this.pointers.values()]; this.pinch = { d: dist(a.x, a.y, b.x, b.y), z: this.is3d ? this.zoom3d : this.zoom }; this.stroke = null; return; }
    try { this.canvas.setPointerCapture?.(e.pointerId); } catch (err) {}
    this.audio.start();
    const w = this.toWorld(e.clientX, e.clientY);
    this.pointer = { sx: e.clientX, sy: e.clientY, ...w };
    const m = this.meState;
    if (this.buildDown(e, w)) return;
    if (this.tossing) { this.tryToss(w.x, w.y); return; }
    if (this.is3d) return this.onDown3d(e, w);
    if (CLEAN_TOOLS.includes(m.tool)) {
      const s = this.surfaceAt(w.x, w.y, m.tool);
      if (s) { this.beginStroke(s, w.x, w.y); return; }
    }
    const it = this.interactableAt(w.x, w.y);
    if (it) { this.goInteract(it); return; }
    const surfHint = this.surfaceAt(w.x, w.y, null);
    if (surfHint && m.tool === "hand") {
      const best = this.content.bestTool[surfHint.grime];
      const t = this.content.tools[best];
      if (this.player.tools.includes(best)) this.hud.notice(`That's ${this.content.grimeNames[surfHint.grime]}. Pick up the ${t.name.toLowerCase()} (${this.toolOrder().indexOf(best) + 1}) and scrub it away.`);
      else this.hud.notice(`That's ${this.content.grimeNames[surfHint.grime]}. You'll need a ${t.name.toLowerCase()}. Maybe there's one in the salvage.`);
    }
    this.walkTo(w.x, w.y);
  }

  onDown3d(e, w) {
    const m = this.meState, v = this.v3;
    if (CLEAN_TOOLS.includes(m.tool)) {
      const hit = v.pickSurface(e.clientX, e.clientY);
      if (hit) { this.beginStroke(this.surfaces.get(hit.sid), hit.lx, hit.ly, hit); return; }
    }
    const pk = v.pick(e.clientX, e.clientY);
    if (pk) {
      const it = this.interactables().find((i) => i.kind === pk.kind && i.id === pk.id);
      if (it) { this.goInteract(it); return; }
    }
    if (m.tool === "hand") {
      const hit = v.pickSurface(e.clientX, e.clientY);
      if (hit) {
        const s = this.surfaces.get(hit.sid), best = this.content.bestTool[s.grime], t = this.content.tools[best];
        this.hud.notice(this.player.tools.includes(best)
          ? `That's ${this.content.grimeNames[s.grime]}. Pick up the ${t.name.toLowerCase()} (${this.toolOrder().indexOf(best) + 1}) and scrub it away.`
          : `That's ${this.content.grimeNames[s.grime]}. You'll need a ${t.name.toLowerCase()}. Maybe there's one in the salvage.`);
      }
    }
    this.walkTo(w.x, w.y);
  }

  onMove(e) {
    if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (this.pinch && this.pointers.size === 2) {
      const [a, b] = [...this.pointers.values()];
      const f = dist(a.x, a.y, b.x, b.y) / this.pinch.d;
      if (this.is3d) this.zoom3d = this.pinch.z * f; else this.setZoom(this.pinch.z * f);
      return;
    }
    if (!this.camera) return;
    const w = this.toWorld(e.clientX, e.clientY);
    this.pointer = { sx: e.clientX, sy: e.clientY, ...w };
    this.buildMove(w);
    if (this.stroke) {
      if (this.is3d) {
        const hit = this.v3.pickSurface(e.clientX, e.clientY, this.stroke.sid);
        if (hit) Object.assign(this.stroke, { x: hit.lx, y: hit.ly, point: hit.point, normal: hit.normal, off: false });
        else this.stroke.off = true;
      } else { this.stroke.x = w.x; this.stroke.y = w.y; }
    }
  }

  onUp(e) {
    this.pointers.delete(e.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.stroke) this.endStroke();
    this.buildUp();
  }

  toolOrder() { return ["hand", "broom", "scrub", "cloth", "scraper", "comb"].filter((t) => this.player.tools.includes(t)); }
  setTool(t) {
    if (!this.player.tools.includes(t)) return;
    if (t !== this.meState.tool) this.flushCleaning();
    this.meState.tool = t;
    this.audio.click();
    if (t === "comb") this.hud.notice("Get close to your companion and press Groom in its panel.");
    const condition = this.player.toolCondition?.[t];
    if (condition) {
      const quality = condition.quality === "reinforced" ? "Reinforced" : "Standard";
      const repairHint = condition.percent < 25 ? " Repair it at the workbench." : "";
      this.hud.notice(`${this.content.tools[t].name} · ${quality} · ${Math.round(condition.percent)}% condition.${repairHint}`);
    }
  }
  toolEfficiency(tool) { return this.player.toolCondition?.[tool]?.power ?? 1; }
  toggleDirt() { this.showDirt = !this.showDirt; this.hud.setDirt(this.showDirt); }

  walkTo(x, y, pending = null) {
    const m = this.meState;
    this.cancelOffer();
    // walking toward a scene edge exit means "leave this way"
    if (!pending) {
      const ex = this.content.exits.find((e) => e.scene === this.sceneId && e.id !== "cottage_door" &&
        x >= e.rect[0] - 40 && x <= e.rect[2] + 40 && y >= e.rect[1] - 40 && y <= e.rect[3] + 40);
      if (ex) pending = { kind: "exit", id: ex.id, exit: ex, stand: ex.anchor, x: ex.anchor[0], y: ex.anchor[1] };
    }
    const path = this.nav.path(m.x, m.y, x, y);
    m.path = path || [];
    m.pending = pending;
    if (path && !pending) this.marker = { x: path[path.length - 1][0], y: path[path.length - 1][1], t: 0.8 };
  }

  // ======================================================================= interactables
  interactables() {
    const out = [];
    const C = this.content, W = this.world, sc = this.sceneId;
    for (const e of C.exits) if (e.scene === sc) {
      const box = EXIT_BOX[e.id] || [e.anchor[0] - 40, e.anchor[1] - 60, e.anchor[0] + 40, e.anchor[1] + 20];
      out.push({ kind: "exit", id: e.id, x: e.anchor[0], y: e.anchor[1], stand: e.anchor, box, label: e.label, exit: e });
    }
    const m = this.meState;
    const toward = (x, y, r) => {
      // a spot beside the thing on the player's side of it
      const dx = m.x - x, dy = m.y - y, l = Math.hypot(dx, dy) || 1;
      const p = this.nav.nearestWalkable(x + (dx / l) * r, y + (dy / l) * r);
      return p ? [p[0], p[1]] : [x, y + r];
    };
    for (const [nid, n] of Object.entries(C.nodes)) if (n.scene === sc) {
      const s = this.scaleAt(n.pos[1]);
      const box = nid === "salvage" ? [760, 428, 896, 496] : [n.pos[0] - 42 * s, n.pos[1] - 72 * s, n.pos[0] + 42 * s, n.pos[1] + 6];
      const stand = nid === "salvage" ? C.objects.salvage.anchor : this.is3d ? toward(n.pos[0], n.pos[1], n.kind === "amberbush" ? 46 : 36) : [n.pos[0], n.pos[1] + 26 * s];
      out.push({ kind: "node", id: nid, x: n.pos[0], y: n.pos[1], stand, box, label: n.label, ready: this.nodeReady(nid) });
    }
    for (const [oid, o] of Object.entries(C.objects)) if (o.scene === sc && OBJECT_BOX[oid] && oid !== "salvage") {
      if (oid === "floorboard" && !W.objects.floorboard?.revealed) continue;
      if (oid === "floorboard" && W.objects.floorboard?.opened) continue;
      out.push({ kind: "object", id: oid, x: o.anchor[0], y: o.anchor[1], stand: o.anchor, box: OBJECT_BOX[oid], label: o.name });
    }
    for (const p of W.placed || []) if (p.scene === sc) {
      const s = this.scaleAt(p.y);
      out.push({ kind: "placed", id: p.id, x: p.x, y: p.y, stand: this.is3d ? toward(p.x, p.y, 34) : [p.x, p.y + 30 * s], box: [p.x - 36 * s, p.y - 66 * s, p.x + 36 * s, p.y + 6], label: C.items[p.kind].name, placed: p });
    }
    if (sc === "homestead") for (const [id, p] of Object.entries(W.farming?.plots || {})) {
      const r = C.groundCell / 2;
      out.push({ kind: "plot", id, x: p.x, y: p.y, stand: [p.x, p.y],
        box: [p.x - r, p.y - r, p.x + r, p.y + r], label: "Garden square" });
    }
    for (const st of W.sites || []) if (st.scene === sc) {
      const name = C.blueprints[st.bp].name;
      out.push({ kind: "site", id: st.id, x: st.x, y: st.y, stand: this.siteStand(st), box: [st.x - 60, st.y - 90, st.x + 60, st.y + 10], label: st.status === "done" ? name : `${name} (${st.status === "planned" ? "planned" : "being built"})`, site: st });
    }
    for (const c of this.creatures.list.values()) {
      const s = this.scaleAt(c.y);
      out.push({ kind: "creature", id: c.id, x: c.x, y: c.y, stand: null, box: [c.x - 78 * s, c.y - 120 * s, c.x + 78 * s, c.y + 8], label: c.rec.name || "Sailback" });
    }
    return out;
  }

  interactableAt(x, y) {
    const list = this.interactables();
    const order = { creature: 0, placed: 1, plot: 2, site: 2, object: 2, node: 2, exit: 3 };
    let best = null, bestScore = Infinity;
    for (const it of list) {
      const [x0, y0, x1, y1] = it.box;
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      const score = order[it.kind] * 1000 - it.y;
      if (score < bestScore) { bestScore = score; best = it; }
    }
    return best;
  }

  nodeReady(nid) {
    const n = this.world.nodes?.[nid];
    if (!n) return false;
    return n.taken === null || n.taken === undefined || this.planetT - n.taken >= this.content.nodes[nid].regrow;
  }

  goInteract(it) {
    if (it.kind === "creature") { this.hud.open("creature", it.id); return; }
    const m = this.meState;
    if (!it.stand || dist(m.x, m.y, it.stand[0], it.stand[1]) < 34) { this.interact(it); return; }
    this.walkTo(it.stand[0], it.stand[1], it);
  }

  interactNearest() {
    const it = this.nearby;
    if (it) this.goInteract(it);
  }

  /** What's close enough to act on, and what the prompt should say. */
  computePrompt() {
    const m = this.meState;
    if (this.workshop) return null;
    if (this.placing || this.build || this.working) return this.buildPrompt();
    if (this.tossing) return { label: "Toss amberfruit", hint: "Click near the sailback, then step back.", buttons: [{ a: "cancel", label: "Cancel", alt: true }] };
    if (this.offer?.mode === "hand") return { label: "Holding out amberfruit…", hint: "Stay still.", buttons: [{ a: "cancelOffer", label: "Put it away", alt: true }] };
    let best = null, bd = 70;
    for (const it of this.interactables()) {
      if (it.kind === "creature") {
        const d = dist(m.x, m.y, it.x, it.y);
        if (d < 230 && d < bd + 160) { if (!best || best.kind !== "creature" || d < bd) { best = it; bd = d - 160; } }
        continue;
      }
      if (!it.stand) continue;
      const d = dist(m.x, m.y, it.stand[0], it.stand[1]);
      if (d < bd) { bd = d; best = it; }
    }
    this.nearby = best;
    if (!best) return CLEAN_TOOLS.includes(m.tool) ? { hint: "Hold and drag over grime to scrub it away. Press H to show dirt.", buttons: [] } : null;
    return this.promptFor(best);
  }

  promptFor(it) {
    const W = this.world, C = this.content, inv = this.player.inv || {};
    const go = (label) => ({ label, buttons: [{ a: "interact", label: "Go", key: "E" }] });
    const btn = (label, a = "interact", data) => ({ a, label, key: "E", data });
    if (it.kind === "exit") return { label: it.label, buttons: [btn("Go")] };
    if (it.kind === "plot") {
      const p = W.farming?.plots?.[it.id];
      const label = p?.crop ? C.items[p.crop].name : it.label;
      return { label, hint: p?.ready ? "Ready to harvest" : "", buttons: [btn("Tend", "panel", { kind: "farm", arg: `plot:${it.id}` })] };
    }
    if (it.kind === "creature") {
      const rec = W.creatures[it.id];
      return { label: rec?.name ? `${rec.name}` : "A wild sailback", hint: rec?.owner ? "" : "Move slowly near it.", buttons: [{ a: "creature", label: rec?.owner === this.me.id ? "Companion" : "Observe", key: "E", data: { cid: it.id } }] };
    }
    if (it.kind === "node") {
      if (!it.ready) return { label: it.label, hint: "Regrowing. Come back in a little while.", buttons: [] };
      return { label: it.label, buttons: [btn("Gather")] };
    }
    if (it.kind === "site") {
      const st = it.site, spec = C.blueprints[st.bp];
      if (st.status === "planned") return { label: it.label, hint: "Waiting for an administrator to approve the plans.", buttons: [{ a: "siteopen", label: "Look", key: "E", data: { sid: st.id } }] };
      if (st.status === "building") {
        const stage = spec.stages[st.stage];
        const ready = Object.entries(stage.needs).every(([k, n]) => (st.got[k] || 0) >= n);
        return { label: `${spec.name}: ${stage.name}`, hint: ready ? `Work ${st.work}/${stage.work}` : "Needs materials",
          buttons: ready ? [{ a: "work", label: "Work", key: "E", data: { sid: st.id } }, { a: "siteopen", label: "Details", alt: true, data: { sid: st.id } }]
            : [{ a: "siteopen", label: "Bring materials", key: "E", data: { sid: st.id } }] };
      }
      return { label: spec.name, buttons: [{ a: "siteopen", label: st.bp === "greenhouse" ? "Tend the beds" : st.bp === "shed" ? "Open the shelves" : "Look", key: "E", data: { sid: st.id } }] };
    }
    if (it.kind === "placed") {
      const p = it.placed;
      const own = p.owner === this.me.id || this.me.role === "admin";
      const pick = own ? [{ a: "pickup", label: "Pick up", alt: true, data: { pid: p.id } }] : [];
      if (p.kind === "planter") {
        const soil = W.farming?.planters?.[p.id];
        const label = soil?.crop ? C.items[soil.crop].name : "Planter box";
        return { label, hint: soil?.ready ? "Ready to harvest" : "", buttons: [
          btn("Tend", "panel", { kind: "farm", arg: `planter:${p.id}` }), ...(soil?.crop ? [] : pick),
        ] };
      }
      if (p.kind === "stall") return { label: own && p.owner === this.me.id ? "Your market stall" : `${this.nameOf(p.owner)}'s stall`, hint: `${(p.data.goods || []).length} thing(s) for sale`, buttons: [{ a: "panel", label: p.owner === this.me.id ? "Manage" : "Browse", key: "E", data: { kind: "stall", arg: p.id } }, ...pick] };
      if (p.kind === "loom") return { label: "Handloom", buttons: [btn("Weave", "panel", { kind: "loom", arg: p.id }), ...pick] };
      if (p.kind === "bed") {
        const rested = this.player.rested?.day === this.player.daily?.day;
        return { label: "Bed", hint: rested ? "You've rested today." : `Room: ${W.comfort?.tier || "Bare"}`, buttons: [{ a: "rest", label: "Rest", key: "E", data: { pid: p.id }, disabled: rested }, ...pick] };
      }
      if (p.kind === "feeder") {
        const stock = p.data.stock || 0, n = Math.min(inv.amberfruit || 0, 10 - stock);
        return { label: `Feeder (${stock}/10)`, hint: "Hungry companions can eat here.", buttons: [
          { a: "tend", label: "Stock with amberfruit", key: "E", data: { pid: p.id, action: "stock", n }, disabled: n <= 0 }, ...pick] };
      }
      return { label: it.label, hint: p.kind === "lantern" ? (W.objects.solar?.powered ? "Glows after dark." : "Needs power from the solar array.") : "", buttons: pick };
    }
    // objects
    const surf = (sid) => W.surfaces?.[sid];
    if (it.id === "pump") {
      const o = W.objects.pump;
      if (o.repaired) return { label: "Water pump", hint: "Working! Your scrub brush works better now.", buttons: [btn("Pump water")] };
      if (!surf("pump_rust")?.done) return { label: "Water pump", hint: this.player.tools.includes("scraper") ? "Crusted with corrosion. Scrape it off with the scraper (5)." : "Crusted with corrosion. You'll need a scraper — try the salvage pile.", buttons: [] };
      const need = C.repairs.pump.needs;
      const ok = Object.entries(need).every(([k, n]) => (inv[k] || 0) >= n);
      return { label: "Repair the pump", hint: "2 salvaged alloy, 1 silverleaf fiber", buttons: [{ a: "repair", label: "Repair", key: "E", data: { obj: "pump" }, disabled: !ok }] };
    }
    if (it.id === "workbench") {
      const o = W.objects.workbench;
      if (o.restored) return { label: "Workbench", buttons: [btn("Craft")] };
      if (!surf("bench_grime")?.done) return { label: "Old workbench", hint: "Caked in grime. Scrub it clean first (scrub brush, 3).", buttons: [] };
      const ok = (inv.wood || 0) >= 2;
      return { label: "Fix the workbench legs", hint: "2 spindlewood from the Fernwild", buttons: [{ a: "repair", label: "Repair", key: "E", data: { obj: "workbench" }, disabled: !ok }] };
    }
    if (it.id === "exchange") return { label: "Colony exchange", hint: "Sell what you gather. Buy seeds, alloy and basics.", buttons: [{ a: "panel", label: "Trade", key: "E", data: { kind: "exchange" } }] };
    if (it.id === "stove") {
      const powered = W.objects.solar?.powered;
      return { label: "Cottage stove", hint: powered ? "Cook with produce from your bag." : "Clean the solar panels to power the stove.",
        buttons: [btn(powered ? "Cook" : "See recipes", "panel", { kind: "cook" })] };
    }
    if (it.id === "chest") return { label: "Family chest", hint: "Shared by everyone. The workbench can use what's inside.", buttons: [{ a: "panel", label: "Open", key: "E", data: { kind: "chest" } }] };
    if (it.id === "solar") {
      if (W.objects.solar.powered) return { label: "Solar array", hint: "Clean and charging. The homestead has power.", buttons: [] };
      return { label: "Solar array", hint: "Thick with pollen dust. Sweep the panels with the broom (2).", buttons: [] };
    }
    if (it.id === "sideboard") {
      const st = W.objects.sideboard.stage;
      if (st === "dusty") return { label: "Old sideboard", hint: "Dusty. Sweep it with the broom (2).", buttons: [] };
      if (st === "workshop") return { label: "Old sideboard", hint: "Good wood under tired varnish.", buttons: [btn("Restore it")] };
      return { label: "Restored sideboard", hint: "Names carved inside the drawer.", buttons: [btn("Open the drawer")] };
    }
    if (it.id === "floorboard") return { label: "A loose floorboard", buttons: [btn("Pry it up")] };
    return go(it.label);
  }

  async interact(it) {
    const m = this.meState;
    m.pending = null;
    const W = this.world;
    if (it.kind === "exit") return this.travel(it.exit);
    if (it.kind === "till") {
      await this.refreshWorld();
      const r = await this.send("g_till", { cell: it.id });
      if (r) {
        this.audio.craft();
        await this.refreshWorld();
        this.hud.open("farm", `plot:${it.id}`);
      }
      return;
    }
    if (it.kind === "creature") return this.hud.open("creature", it.id);
    if (it.kind === "node") {
      if (!it.ready) { this.hud.notice("Nothing left here for now. It will grow back."); this.audio.deny(); return; }
      m.act = "gather"; m.actT = 0; m.facing = it.x >= m.x ? 1 : -1; m.dir = "side";
      const kind = this.content.nodes[it.id].kind;
      const pk = kind === "stones" ? "dirt" : kind === "salvage" ? "spark" : "leaf";
      setTimeout(() => this.is3d ? this.particles.burst(pk, 0, 0, 8, 1.4, { x: it.x, h: 24, z: it.y }) : this.particles.burst(pk, it.x, it.y - 20, 8, this.scaleAt(it.y)), 300);
      await new Promise((r) => setTimeout(r, 750));
      if (m.act === "gather") m.act = null;
      const r = await this.send("g_gather", { node: it.id });
      if (!r) return;
      const got = r.result.got;
      const sp = this.is3d ? this.toScreen(it.x, it.y, 60) : this.toScreen(it.x, it.y - 60 * this.scaleAt(it.y));
      Object.entries(got).forEach(([k, n], i) => setTimeout(() => this.hud.floater(sp.x, sp.y - i * 22, `+${n} ${this.content.items[k].name}`), i * 260));
      this.audio.pickup();
      if (r.result.find === "scraper") { this.hud.banner("Found", "An old paint scraper", "Still sharp. Good for rust and old varnish (key 5)."); this.audio.discovery(); }
      else if (r.result.find === "okafor2") { this.hud.banner("Found", "A logbook page", "Read it in your journal (J)."); this.audio.discovery(); }
      else if (r.result.find === "seedtin") { this.hud.banner("Found", "The Okafors' seed tin", "Three amberfruit seeds. Plant them in a planter box."); this.audio.discovery(); }
      if (r.result.leveled) this.levelUp(this.content.nodes[it.id].skill);
      return;
    }
    if (it.kind === "object") {
      if (it.id === "exchange") { this.hud.open("exchange"); return; }
      if (it.id === "chest") { this.hud.open("chest"); return; }
      if (it.id === "workbench" && W.objects.workbench.restored) { this.hud.open("craft"); return; }
      if (it.id === "pump" && W.objects.pump.repaired) { m.act = "pump"; m.actT = 0; m.facing = -1; m.dir = "side"; this.pumping = 2.2; this.audio.splash(); setTimeout(() => { if (m.act === "pump") m.act = null; }, 2200); return; }
      if (it.id === "sideboard" && W.objects.sideboard.stage === "workshop") { this.openWorkshop(); return; }
      if (it.id === "sideboard" && W.objects.sideboard.stage === "restored") { this.hud.banner("Inside the drawer", "Carved names", "“M., T., Ada & Kofi Okafor, Year 1”"); return; }
      if (it.id === "floorboard") {
        const r = await this.send("g_floorboard");
        if (r) { this.audio.discovery(); this.hud.banner("Discovery", "A hiding place", "Two amberfruit seeds and a page from the Okafors' logbook. Read it in your journal (J)."); }
        return;
      }
      return this.promptAction(it);
    }
    if (it.kind === "placed" || it.kind === "plot") return this.promptAction(it);
    if (it.kind === "site") return this.promptAction(it);
  }

  /** E / tap does whatever the prompt's main button says. */
  promptAction(it) {
    const p = this.promptFor(it);
    const b = p?.buttons?.find((x) => !x.alt && !x.disabled && x.a !== "interact");
    if (b) return this.hudAction(b.a, b.data || {});
    if (p?.buttons?.some((x) => !x.alt && x.disabled)) { this.audio.deny(); this.hud.notice(p.hint || "You need more materials."); return; }
    if (p?.hint) this.hud.notice(p.hint);
  }

  async travel(exit) {
    const r = await this.send("g_travel", { exit: exit.id });
    if (!r) return;
    this.audio.door();
    this.fade = 1;
    this.player.scene = r.result.scene;
    this.enterScene(r.result.scene, r.result.x, r.result.y);
    if (r.result.followers?.length) this.hud.notice(`${r.result.followers.join(" and ")} followed you.`);
    if (r.result.scene === "fernwild" && !this.player.visited.includes("fernwild")) {
      this.hud.banner("New place", "The Fernwild", "Spindlewood, silverleaf and amberfruit. Sailbacks graze here. Move gently.");
      this.audio.discovery();
    }
  }

  levelUp(skill) {
    const name = this.content.skills[skill];
    setTimeout(() => { this.hud.banner("Skill improved", `${name} ${this.player.levels?.[skill] || ""}`, "Practice makes progress."); this.audio.sparkle(); }, 400);
  }

  // ======================================================================= cleaning
  surfaceAt(x, y, tool) {
    const list = [...this.surfaces.values()].filter((s) => s.spec.scene === this.sceneId && !s.done).reverse();
    let fallback = null;
    for (const s of list) {
      if (!s.hitTest(x, y) || !s.dirtyAt(x, y, 10)) continue;
      const power = tool ? (this.content.toolPower[s.grime]?.[tool] || 0) : 0;
      if (!tool || power > 0.12) return s;
      fallback = fallback || s;
    }
    return fallback;
  }

  standPoint(s, bx, by) {
    const st = s.spec.stand || { mode: "floor" };
    if (st.mode === "floor") return [bx, Math.min(by + 22 * this.scaleAt(by), 600)];
    if (st.mode === "point") return [st.x, st.y];
    return [clamp(bx, s.bounds.x0 + 10, s.bounds.x1 - 10), st.y];
  }

  beginStroke(s, x, y, hit) {
    const power = this.content.toolPower[s.grime]?.[this.meState.tool] || 0;
    if (power < 0.3) {
      const best = this.content.bestTool[s.grime], t = this.content.tools[best];
      const key = s.grime + this.meState.tool;
      this.warned = this.warned || {};
      if (!this.warned[key]) {
        this.warned[key] = 1;
        this.hud.notice(this.player.tools.includes(best)
          ? `The ${this.content.tools[this.meState.tool].name.toLowerCase()} barely touches ${this.content.grimeNames[s.grime]}. Try the ${t.name.toLowerCase()} (${this.toolOrder().indexOf(best) + 1}).`
          : `This ${this.content.grimeNames[s.grime]} needs a ${t.name.toLowerCase()}. Maybe there's one in the salvage.`, 4200);
      }
    }
    this.cancelOffer();
    this.stroke = { sid: s.id, x, y, lx: x, ly: y, t: 0, point: hit?.point, normal: hit?.normal };
    if (!s.beforeImg && (s.frac ?? 1) > 0.96) this.snapshot(s, (img) => { if (!s.beforeImg) s.beforeImg = img; });
  }

  endStroke() {
    const st = this.stroke, s = st && this.surfaces.get(st.sid);
    if (s && this.is3d && !s.done && !s.backHint && this.v3?.decals.get(s.id)?.spec.kind === "cylinder" && (s.frac ?? 1) < 0.55) {
      s.backHint = true;
      this.hud.notice(`Some of it is round the back of the ${s.spec.label.split(" ")[0]}. Turn the view with Q or R (or the arrow buttons up top) to reach it.`);
    }
    this.stroke = null;
    this.meState.act = null;
    this.audio.scrub(null, 0);
  }

  updateStroke(dt) {
    const st = this.stroke, m = this.meState;
    const s = this.surfaces.get(st.sid);
    if (!s || s.done) { this.endStroke(); return; }
    st.t += dt;
    let gx, gy;
    if (this.is3d) {
      const n = st.normal, p = st.point;
      let nx = n.x, nz = n.z;
      const nl = Math.hypot(nx, nz);
      const dspec = this.v3.decals.get(s.id)?.spec;
      if (dspec?.floor) {
        // sweeping the floor: stand right by the spot, on your own side of it
        const dx = m.x - p.x, dz = m.y - p.z, l = Math.hypot(dx, dz) || 1;
        nx = dx / l; nz = dz / l;
      } else if (nl < 0.35) { const sd = dspec?.stand || [0, 1]; nx = sd[0]; nz = sd[1]; }
      else { nx /= nl; nz /= nl; }
      const off = dspec?.floor ? 22 : 40;
      gx = p.x + nx * off; gy = p.z + nz * off;
    } else [gx, gy] = this.standPoint(s, st.x, st.y);
    const goal = this.nav.nearestWalkable(gx, gy) || [m.x, m.y];
    const d = dist(m.x, m.y, goal[0], goal[1]);
    const reachD = s.spec.stand?.mode === "floor" ? dist(m.x, m.y - 30, st.x, st.y) : d;
    const reachMax = this.v3?.decals.get(s.id)?.spec.floor ? 46 : 82;
    const inReach = this.is3d ? (d < 34 || Math.hypot(st.point.x - m.x, st.point.z - m.y) < reachMax) && !st.off
      : s.spec.stand?.mode === "floor" ? reachD < 92 * this.scaleAt(m.y) : d < 36;
    if (this.is3d ? !inReach && !st.off : !inReach || d > 30) {
      if (!this.strokeGoal || dist(this.strokeGoal[0], this.strokeGoal[1], goal[0], goal[1]) > 22 || !m.path.length) {
        if (d > 8) { m.path = this.nav.path(m.x, m.y, goal[0], goal[1]) || []; this.strokeGoal = goal; }
      }
    }
    if (!inReach) { m.act = null; this.audio.scrub(null, 0); st.lx = st.x; st.ly = st.y; return; }
    m.act = "scrub"; m.actT += dt;
    if (this.is3d) {
      m.reach = null;
      m.yaw = Math.atan2(st.point.x - m.x, st.point.z - m.y);
    } else {
      m.reach = [st.x - m.x, st.y - m.y];
      if (Math.abs(st.x - m.x) > 6) m.facing = st.x > m.x ? 1 : -1;
      m.dir = st.y < m.y - 120 * this.scaleAt(m.y) && Math.abs(st.x - m.x) < 40 ? "back" : "side";
    }
    const moved = dist(st.x, st.y, st.lx, st.ly);
    const motion = clamp(moved / (dt * 220), 0.18, 1.3);
    const tool = m.tool;
    const water = tool === "scrub" && this.world.objects.pump?.repaired ? 1.5 : 1;
    const efficiency = this.toolEfficiency(tool);
    const r = BRUSH[tool] || 16;
    const steps = Math.max(1, Math.ceil(moved / (r * 0.35)));
    let removed = 0;
    const layers = !this.is3d ? [...this.surfaces.values()].filter((q) => !q.done && q.spec.scene === this.sceneId)
      : s.spec.floor ? [...this.surfaces.values()].filter((q) => !q.done && q.spec.floor && q.spec.scene === this.sceneId) : [s];
    for (let i = 1; i <= steps; i++) {
      const px = st.lx + (st.x - st.lx) * (i / steps), py = st.ly + (st.y - st.ly) * (i / steps);
      for (const q of layers) {
        if (!this.is3d && !q.hitTest(px, py)) continue;
        const power = (this.content.toolPower[q.grime]?.[tool] || 0) * water * efficiency;
        if (power <= 0) continue;
        removed += q.stamp(px, py, r * (q.id.startsWith("floor") || this.is3d ? 1 : 0.8), (power * 255 * dt * 3.1 * (0.3 + motion)) / steps);
      }
    }
    const intensity = clamp(motion * (removed > 0 ? 1 : 0.25), 0, 1);
    this.audio.scrub(tool, intensity);
    if (removed > 20 && Math.random() < dt * 22) {
      const kind = { broom: "dust", scrub: "suds", cloth: "spark", scraper: "flake" }[tool];
      if (this.is3d) {
        const a = { x: st.point.x, h: st.point.y, z: st.point.z };
        this.particles.burst(kind, 0, 0, kind === "spark" ? 1 : 2, 1.4 * this.zoom3d, a);
        if (tool === "scrub" && water > 1 && Math.random() < 0.3) this.particles.burst("drop", 0, 0, 1, 1.4, a);
      } else {
        this.particles.burst(kind, st.x, st.y, kind === "spark" ? 1 : 2, this.scaleAt(m.y) * 0.9);
        if (tool === "scrub" && water > 1 && Math.random() < 0.3) this.particles.burst("drop", st.x, st.y, 1);
      }
    }
    st.lx = st.x; st.ly = st.y;
  }

  async flushCleaning() {
    const all = [...(this.surfaces?.values() || []), ...(this.workshop?.layers || [])];
    const sends = [];
    for (const s of all) {
      const cells = s.flush();
      if (!cells.length) continue;
      const data = { sid: s.id, tool: s.spec.scene === "workshop" ? this.workshop?.tool : this.meState.tool, cells };
      if (s.beforeImg && !s.beforeSent) { data.before = s.beforeImg; s.beforeSent = true; }
      // Queue the whole batch before interaction can change the selected tool.
      sends.push(this.send("g_clean", data, true).then((r) => {
        if (r?.result?.completed) this.celebrate(s, r.result.completed);
        if (r?.result?.leveled) this.levelUp("restoration");
      }));
    }
    await Promise.all(sends);
    await this.queue;
  }

  celebrate(s, done) {
    s.done = true; s.fade = 1;
    this.audio.complete();
    const b = s.bounds;
    if (s.spec.scene !== "workshop" && this.is3d && this.v3?.decals.get(s.id)) {
      for (let i = 0; i < 22; i++) {
        const v = this.v3.decalPoint(s.id, Math.random(), Math.random());
        this.particles.burst("spark", 0, 0, 1, 1.6, { x: v.x, h: v.y, z: v.z });
      }
    } else if (s.spec.scene !== "workshop") {
      for (let i = 0; i < 22; i++) this.particles.burst("spark", b.x0 + Math.random() * b.w, b.y0 + Math.random() * b.h, 1, 1.2);
    }
    if (done.text) this.hud.banner("Restored", s.spec.label[0].toUpperCase() + s.spec.label.slice(1), done.text.replace(/^.*?: /, ""));
    if (done.effect === "workshop") setTimeout(() => this.hud.notice("Walk up to the sideboard and choose “Restore it” to open the workshop."), 2500);
    if (done.effect === "restored") { this.closeWorkshop(); this.audio.discovery(); }
    if (s.spec.scene !== "workshop") setTimeout(() => {
      this.snapshot(s, (img) => { if (img) this.send("g_snap", { sid: s.id, image: img }, true); });
    }, 1500);
  }

  /** Capture a small picture of a surface's surroundings for the chronicle. */
  snapshot(s, cb) {
    const grab = (canvas, rect, scaleToCanvas) => {
      try {
        const k = scaleToCanvas;
        const w0 = rect.x1 - rect.x0, h0 = rect.y1 - rect.y0;
        const pad = Math.max(40, Math.max(w0, h0) * 0.45);
        const x0 = clamp(rect.x0 - pad, 0, this.W), y0 = clamp(rect.y0 - pad, 0, this.H);
        const x1 = clamp(rect.x1 + pad, 0, this.W), y1 = clamp(rect.y1 + pad, 0, this.H);
        const sw = (x1 - x0) * k, sh = (y1 - y0) * k;
        if (sw < 20 || sh < 20) return null;
        const c = document.createElement("canvas");
        const scale = Math.min(320 / sw, 240 / sh);
        c.width = Math.round(sw * scale); c.height = Math.round(sh * scale);
        c.getContext("2d").drawImage(canvas, x0 * k, y0 * k, sw, sh, 0, 0, c.width, c.height);
        const url = c.toDataURL("image/jpeg", 0.72);
        return url.length < 85000 ? url : c.toDataURL("image/jpeg", 0.5);
      } catch (e) { return null; }
    };
    if (this.is3d && this.v3) {
      this.v3.snapReq = (canvas) => {
        const r = this.v3.decalScreenRect(s.id);
        cb(r ? grab(canvas, r, canvas.width / this.W) : null);
      };
      return;
    }
    const b = s.bounds;
    const a = this.toScreen(b.x0, b.y0), z = this.toScreen(b.x1, b.y1);
    cb(grab(this.canvas, { x0: a.x, y0: a.y, x1: z.x, y1: z.y }, this.dpr));
  }

  // ======================================================================= placing & offering
  placeValid(item, x, y) {
    const f = G.footprint(this.content, item), why = this.placeWhy(item, G.rect(x, y, f.w, f.d, 0), f.flat);
    return { ok: !why, why };
  }

  async tryToss(x, y) {
    const cid = this.tossing.cid;
    const m = this.meState;
    if (dist(m.x, m.y, x, y) > 260) { this.hud.notice("That's too far to throw."); return; }
    const r = await this.send("g_offer", { cid, mode: "toss", x, y });
    if (!r) return;
    this.tossing = null;
    this.offer = { cid, mode: "toss", x, y, until: performance.now() + 30000 };
    m.facing = x > m.x ? 1 : -1; m.dir = "side";
    this.hud.notice("Now step back and let it come to the fruit.");
  }

  async offerHand(cid) {
    const m = this.meState;
    m.path = []; m.pending = null;
    const r = await this.send("g_offer", { cid, mode: "hand" });
    if (!r) return;
    const c = this.creatures.list.get(cid);
    if (c) { m.facing = c.x > m.x ? 1 : -1; m.dir = "side"; m.yaw = Math.atan2(c.x - m.x, c.y - m.y); }
    m.act = "offer"; m.actT = 0;
    this.offer = { cid, mode: "hand", until: performance.now() + 10000 };
  }

  cancelOffer() {
    if (!this.offer) return;
    const wasToss = this.offer.mode === "toss";
    if (this.offer.mode === "hand") { this.offer = null; this.meState.act = null; this.send("g_cancel_offer", {}, true); }
    else if (wasToss && this.offer.until < performance.now()) this.offer = null;
  }

  // ======================================================================= HUD wiring
  hudButton(h) {
    this.audio.click();
    if (h === "exit") return this.stop();
    if (h === "bag") return this.hud.toggle("bag");
    if (h === "build") return this.toggleBuild();
    if (h === "journal") return this.hud.toggle("journal");
    if (h === "dirt") return this.toggleDirt();
    if (h === "sound") { const on = this.audio.toggle(); this.hud.setSound(on); return; }
    if (h === "zoomin") return this.zoomBy(1.2);
    if (h === "zoomout") return this.zoomBy(1 / 1.2);
    if (h === "rotl") return this.v3?.rotate(-1);
    if (h === "rotr") return this.v3?.rotate(1);
  }

  hudEnter(input) {
    const btn = input.parentElement.querySelector("[data-a]");
    btn?.click();
  }

  /** Read the fields of the open panel (data-f) and send the matching action. */
  async submitForm(d) {
    const f = {};
    this.hud.el.panel.querySelectorAll("[data-f]").forEach((el) => { f[el.dataset.f] = el.type === "number" ? Number(el.value || 0) : el.value; });
    const one = (k, n) => (k && n > 0 ? { [k]: n } : {});
    let op, args, ok;
    switch (d.form) {
      case "give": op = "g_gift"; args = { to: Number(f.to), items: one(d.item, f.n), coins: f.coins }; ok = "Given."; break;
      case "trade": op = "g_trade"; args = { to: Number(f.to), give: one(f.gi, f.gn), want: one(f.wi, f.wn), giveCoins: f.gc, wantCoins: f.wc }; ok = "Offer sent."; break;
      case "contract": op = "g_contract"; args = { want: one(f.item, f.n), reward: f.reward, note: f.note }; ok = "Request posted."; break;
      case "stall": op = "g_stall_list"; args = { pid: d.pid, item: f.item, n: f.n, price: f.price }; ok = "Set out."; break;
      default: return;
    }
    const r = await this.send(op, args);
    if (r) { this.hud.notice(ok); this.audio.pickup(); await this.refreshWorld(); if (d.form === "give") this.hud.open("bag"); else this.hud.renderPanel(true); }
  }

  async refreshWorld() {
    this.worldRev = -1;
    while (this.polling) await new Promise((r) => setTimeout(r, 50));
    await this.poll();
  }

  async hudAction(a, d, el) {
    const C = this.content;
    switch (a) {
      case "close": this.hud.close(); break;
      case "tool": this.setTool(d.tool); break;
      case "interact": if (this.nearby) this.goInteract(this.nearby); break;
      case "creature": this.hud.open("creature", d.cid); break;
      case "cancel": this.placing = null; this.tossing = null; break;
      case "cancelOffer": this.cancelOffer(); break;
      case "jtab": this.hud.open("journal", d.tab); break;
      case "place": this.hud.close(); this.startPlacing(d.item); break;
      case "craft": {
        const r = await this.send("g_craft", { recipe: d.recipe, station: d.station || null });
        if (r) { this.audio.craft(); this.hud.notice(`Crafted: ${C.items[d.recipe].name}.`); if (r.result.leveled) this.levelUp("crafting"); }
        break;
      }
      case "repair": {
        const r = await this.send("g_repair", { object: d.obj });
        if (r) { this.audio.complete(); this.hud.banner("Repaired", d.obj === "pump" ? "The water pump" : "The workbench", r.result.text.replace(/^\S+ /, "")); }
        break;
      }
      case "tend": {
        const r = await this.send("g_tend", { pid: d.pid, action: d.action, n: d.n || 1 });
        if (r) {
          this.audio.pickup();
          if (r.result.got) { const o = this.world.placed.find((p) => p.id === d.pid); const sp = this.is3d ? this.toScreen(o.x, o.y, 60) : this.toScreen(o.x, o.y - 60); Object.entries(r.result.got).forEach(([k, n], i) => setTimeout(() => this.hud.floater(sp.x, sp.y - i * 22, `+${n} ${C.items[k].name}`), i * 260)); }
        }
        break;
      }
      case "pickup": { const r = await this.send("g_pickup", { pid: d.pid }); if (r) { this.hud.notice("Picked up."); await this.refreshWorld(); } break; }
      case "offer": this.offerHand(d.cid); break;
      case "toss": this.tossing = { cid: d.cid }; this.hud.notice("Click a spot near the sailback to toss the fruit."); break;
      case "bond": {
        const input = this.hud.el.panel.querySelector('[data-ref="cname"]');
        const name = (input?.value || "").trim();
        if (!name) { this.hud.notice("Give it a name first."); input?.focus(); return; }
        const r = await this.send("g_bond", { cid: d.cid, name });
        if (r) { this.audio.bond(); this.hud.banner("Companion", name, "It will follow you now. Teach it to stay and come with praise."); input.blur(); this.hud.renderPanel(true); }
        break;
      }
      case "command": {
        const r = await this.send("g_command", { cid: d.cid, cmd: d.cmd });
        if (r) { this.expectCmd = { cid: d.cid, cmd: d.cmd, t: performance.now() }; this.meState.act = "wave"; this.meState.actT = 0; setTimeout(() => { if (this.meState.act === "wave") this.meState.act = null; }, 900); this.audio.tone(700, 0.25, { slide: 1.3, vol: 0.1 }); }
        break;
      }
      case "praise": case "treat": {
        const r = await this.send("g_praise", { cid: d.cid, treat: a === "treat" });
        if (r) {
          const c = this.creatures.list.get(d.cid);
          if (c) this.burstAt("heart", c.x, c.y, 90, 3);
          if (r.result.learned) { this.hud.notice(`It's learning “${r.result.learned}”.`); this.praiseUntil = 0; }
          else this.hud.notice("It enjoys the attention. Praise right after it obeys to teach it.");
          this.audio.creature("happy");
        }
        break;
      }
      case "groom": {
        const r = await this.send("g_groom", { cid: d.cid });
        if (r) { const c = this.creatures.list.get(d.cid); if (c) this.burstAt("heart", c.x, c.y, 90, 2); this.audio.creature("happy"); }
        break;
      }
      case "note": {
        const input = this.hud.el.panel.querySelector('[data-ref="note"]');
        const text = (input?.value || "").trim();
        if (!text) return;
        const r = await this.send("g_note", { text });
        if (r) { input.value = ""; input.blur(); this.hud.renderPanel(true); }
        break;
      }
      case "finish": {
        const r = await this.send("g_finish", { finish: d.finish });
        if (r) { this.hud.close(); this.world.objects.sideboard.finish = d.finish; if (this.workshop) { this.workshop.tool = "finish"; this.workshop.repaintBase = true; } this.hud.notice("Now brush the finish on."); }
        break;
      }
      case "endPlay": this.stop(); break;
      case "panel": this.hud.open(d.kind, d.arg); break;
      case "op": {
        const r = await this.send(d.op, JSON.parse(d.args || "{}"));
        if (r) {
          const harvest = ["g_farm", "g_tend", "g_site_bed"].includes(d.op) && r.result.got;
          if (harvest) this.hud.notice(Object.entries(harvest).map(([k, n]) => `+${n} ${C.items[k].name}`).join(" · "));
          else if (d.ok) this.hud.notice(d.ok);
          if (d.op === "g_cook") {
            this.audio.craft();
            if (r.result.leveled) this.levelUp("crafting");
          } else this.audio.pickup();
          await this.refreshWorld();
          this.hud.renderPanel(true);
        }
        break;
      }
      case "form": return this.submitForm(d);
      case "keepPlaying": this.hud.clearOverlay(); break;
      default: await this.buildAction(a, d);
    }
    this.hud.renderPanel(true);
  }

  // ======================================================================= network
  /** Send our position straight away when we start, stop, turn or pick a new destination, so other screens keep up. */
  noteMotion(m) {
    const s = this.sentMotion;
    if (!s || !this.running) return;
    const dest = m.path?.length ? m.path[m.path.length - 1] : null;
    const a = Math.hypot(m.nvx || 0, m.nvy || 0), b = Math.hypot(s.vx, s.vy);
    const turned = m.moving && s.moving && a > 5 && b > 5 && ((m.nvx * s.vx + m.nvy * s.vy) / (a * b)) < 0.92;
    if (m.moving !== s.moving || turned || dest?.[0] !== s.dest?.[0] || dest?.[1] !== s.dest?.[1]) this.posDirty = true;
    if (this.posDirty && !this.polling && performance.now() - (this.lastPosAt || 0) > 120) this.poll();
  }

  posData() {
    const m = this.meState;
    this.sentMotion = { moving: !!m.moving, vx: m.nvx || 0, vy: m.nvy || 0, dest: m.path?.length ? [...m.path[m.path.length - 1]] : null };
    const known = {};
    for (const [sid, info] of Object.entries(this.surfInfo)) known[sid] = info.v;
    return {
      x: Math.round(m.x * 10) / 10, y: Math.round(m.y * 10) / 10, facing: m.facing, moving: m.moving, slow: m.slow,
      // velocity and the route ahead let other screens carry this colonist smoothly between updates
      vx: m.moving ? Math.round(m.nvx || 0) : 0, vy: m.moving ? Math.round(m.nvy || 0) : 0, at: Math.round(api.now() * 1000) / 1000,
      path: m.moving && m.path?.length ? routeAhead(m.path) : null,
      tool: m.tool, act: m.act,
      tx: this.is3d && this.stroke?.point && m.act === "scrub" ? Math.round(this.stroke.point.x) : m.reach ? Math.round(m.x + m.reach[0]) : null,
      ty: this.is3d && this.stroke?.point && m.act === "scrub" ? Math.round(this.stroke.point.z) : m.reach ? Math.round(m.y + m.reach[1]) : null,
      th: this.is3d && this.stroke?.point && m.act === "scrub" ? Math.round(this.stroke.point.y) : null,
      yaw: this.is3d ? Math.round((m.yaw || 0) * 100) / 100 : null,
      rev: this.worldRev, known, farmTime: this.farmTime,
    };
  }

  async poll() {
    if (!this.running || this.polling) return;
    this.polling = true;
    this.posDirty = false;
    this.lastPosAt = performance.now();
    try {
      const r = await api.act("g_pos", this.posData());
      if (!this.running) return;
      this.applyLive(r.result.live);
      if (r.result.world) this.applyWorld(r.result.world);
      this.applyPlayer(r.player);
      this.netFail = 0;
    } catch (e) {
      this.netFail = (this.netFail || 0) + 1;
      if (e.status === 409) this.sessionEnded(e.message);
      else if (this.netFail === 8) this.hud.notice("Having trouble reaching the server…", 4000);
    } finally { this.polling = false; }
  }

  async beat() {
    if (!this.running) return;
    try {
      const idle = this.idle;
      if (idle) this.hud.el.idle.hidden = false;
      const r = await api.act("play_beat", { paused: document.hidden || idle });
      this.access = r.access;
      this.earnedLeft = r.access.earned;
      if (r.stopped) this.sessionEnded(r.stopped);
    } catch (e) {
      if (e.status === 401) this.stop();
    }
  }

  sessionEnded(reason) {
    if (this.ended) return;
    this.ended = true;
    this.timers.forEach(clearInterval);
    this.hud.overlay("Time to head home", reason || "Your play time is up for now.", [{ a: "endPlay", label: "Back to Today" }]);
    this.audio.scrub(null, 0);
  }

  async publish() {
    if (!this.running || !this.isHost || this.publishing) { if (!this.isHost) this.creatures.events = []; return; }
    this.publishing = true;
    const events = this.creatures.events.splice(0);
    try {
      const r = await api.act("g_publish", { states: this.creatures.publishStates(), events, at: Math.round(api.now() * 1000) / 1000 });
      for (const res of r.result.results || []) {
        if (res.type === "ate" && res.by === this.me.id) this.onFed(res.cid, "hand");
        if (res.type === "complied" && res.by === this.me.id) this.onComplied(res.cid, res.cmd);
      }
      this.applyPlayer(r.player);
    } catch (e) { /* next round */ } finally { this.publishing = false; }
  }

  onComplied(cid, cmd) {
    this.praiseUntil = performance.now() + 8000;
    const c = this.creatures.list.get(cid);
    if (c) { const sp = this.is3d ? this.toScreen(c.x, c.y, 90) : this.toScreen(c.x, c.y - 110 * this.scaleAt(c.y)); this.hud.floater(sp.x, sp.y, `✓ ${cmd}`); }
    this.audio.creature("curious");
    this.hud.renderPanel(true);
  }

  send(op, data = {}, quiet = false) {
    const run = async () => {
      try { const r = await api.act(op, data); if (r.player) this.applyPlayer(r.player); return r; }
      catch (e) {
        if (e.status === 409) { this.sessionEnded(e.message); return null; }
        if (!quiet) { this.hud.notice(e.message); this.audio.deny(); }
        return null;
      }
    };
    const p = this.queue.then(run, run);
    this.queue = p.then(() => {}, () => {});
    return p;
  }

  // ======================================================================= frame loop
  frame(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this.sceneTime += dt;
    this.planetT += dt;
    if (this.access?.state === "earned" && !this.idle) this.earnedLeft = Math.max(0, this.earnedLeft - dt);
    try {
      this.update(dt);
      if (this.workshop) this.renderWorkshop(dt); else this.render(dt);
    } catch (e) { console.error(e); }
    requestAnimationFrame((t) => this.frame(t));
  }

  update(dt) {
    const m = this.meState;
    this.buildUpdate(dt);
    // --- movement
    let vx = 0, vy = 0;
    const K = this.keys;
    if (K.has("a") || K.has("arrowleft")) vx -= 1;
    if (K.has("d") || K.has("arrowright")) vx += 1;
    if (K.has("w") || K.has("arrowup")) vy -= 1;
    if (K.has("s") || K.has("arrowdown")) vy += 1;
    // Shift changes the pace of keyboard movement. Click routes use the careful walk.
    m.slow = !K.has("shift") || (!vx && !vy);
    const s = this.scaleAt(m.y);
    const speed = this.is3d ? (m.slow ? 50 : 118) : (m.slow ? 58 : 150) * (0.4 + 0.6 * s);
    let moved = false;
    const ox = m.x, oy = m.y;
    if (vx || vy) {
      const l = Math.hypot(vx, vy);
      if (this.is3d) { [vx, vy] = this.v3.screenToGround(vx / l, vy / l); vx *= speed; vy *= speed; m.path = []; }
      else { vx = (vx / l) * speed; vy = (vy / l) * speed * 0.8; }
      let nx = m.x + vx * dt, ny = m.y + vy * dt;
      if (!this.nav.walkable(nx, ny)) { if (this.nav.walkable(nx, m.y)) ny = m.y; else if (this.nav.walkable(m.x, ny)) nx = m.x; else { nx = m.x; ny = m.y; } }
      m.x = nx; m.y = ny; moved = nx !== ox || ny !== oy;
      m.nvx = (nx - ox) / Math.max(dt, 1e-3); m.nvy = (ny - oy) / Math.max(dt, 1e-3);
      this.checkExitWalk();
    } else if (m.path.length) {
      const [tx, ty] = m.path[0];
      const d = dist(m.x, m.y, tx, ty);
      const step = speed * dt;
      if (d > 1e-6) { m.nvx = ((tx - m.x) / d) * speed; m.nvy = ((ty - m.y) / d) * speed; }
      if (d <= step) { m.x = tx; m.y = ty; m.path.shift(); }
      else { m.x += ((tx - m.x) / d) * step; m.y += ((ty - m.y) / d) * step; }
      moved = true;
      if (!m.path.length && m.pending) { const it = m.pending; m.pending = null; this.interact(it); }
    }
    m.vx = (m.x - ox) / dt; m.vy = (m.y - oy) / dt;
    m.moving = moved && Math.hypot(m.vx, m.vy) > 5;
    if (!m.moving) m.nvx = m.nvy = 0;
    this.noteMotion(m);
    if (m.moving) {
      if (this.offer?.mode === "hand") this.cancelOffer();
      if (m.act === "gather" || m.act === "pump" || m.act === "wave") m.act = null;
      if (!this.stroke || m.act !== "scrub") {
        if (Math.abs(m.vx) > Math.abs(m.vy) * 0.85) { m.dir = "side"; m.facing = m.vx > 0 ? 1 : -1; }
        else m.dir = m.vy > 0 ? "front" : "back";
      }
      if (this.is3d && (!this.stroke || m.act !== "scrub")) m.yaw = Math.atan2(m.vx, m.vy);
      const before = Math.floor(m.phase / Math.PI);
      m.phase += (Math.hypot(m.vx, m.vy) * dt) / (this.is3d ? strideDistancePerRadian(m.slow) : 11 * Math.max(0.5, s));
      if (Math.floor(m.phase / Math.PI) !== before) this.audio.step(this.scene.ground, before % 2 === 0);
    }
    if (m.act) m.actT = (m.actT || 0) + dt;
    if (!this.stroke && m.act === "scrub") m.act = null;
    if (this.stroke) this.updateStroke(dt);
    else if (!m.act || m.act !== "scrub") m.reach = m.act === "scrub" ? m.reach : null;
    if (this.offer && this.offer.until < performance.now()) {
      if (this.offer.mode === "hand") { m.act = null; this.hud.notice("It didn't come this time. Try again, or watch quietly a while longer."); }
      this.offer = null;
    }
    // --- camera
    this.clampCamera(false);
    const ck = Math.min(1, dt * 5);
    this.camera.x += (this.camTarget.x - this.camera.x) * ck;
    this.camera.y += (this.camTarget.y - this.camera.y) * ck;
    // --- others: interpolate
    for (const p of this.others.values()) {
      if (p.scene !== this.sceneId) continue;
      const px = p.x, py = p.y;
      netFollow(p, dt, api.now());
      p.vx = (p.x - px) / Math.max(dt, 1e-3); p.vy = (p.y - py) / Math.max(dt, 1e-3);
      const sp = Math.hypot(p.vx, p.vy);
      if (sp > 6 && p.act !== "scrub") {
        if (Math.abs(p.vx) > Math.abs(p.vy) * 0.85) { p.dir = "side"; p.facing = p.vx > 0 ? 1 : -1; } else p.dir = p.vy > 0 ? "front" : "back";
        p.phase += (sp * dt) / (this.is3d ? strideDistancePerRadian(p.slow !== false) : 11 * Math.max(0.5, this.scaleAt(p.y)));
        p.yaw = Math.atan2(p.vx, p.vy);
      } else if (p.act === "scrub" && p.reachX != null) { p.dir = "side"; p.facing = p.reachX > p.x ? 1 : -1; p.yaw = Math.atan2(p.reachX - p.x, p.reachY - p.y); }
      else { if (p.facingNet) p.facing = p.facingNet; if (p.yawNet != null) p.yaw = p.yawNet; }
      p.walking = sp > 6;
      p.actT = (p.actT || 0) + dt;
    }
    // --- creatures
    const minutes = planetMinutes(this.planetT);
    const people = this.peopleInScene();
    const C = this.content;
    const plants = Object.values(C.nodes).filter((n) => n.scene === this.sceneId && (n.kind === "fern" || n.kind === "amberbush")).map((n) => ({ x: n.pos[0], y: n.pos[1] }));
    if (!plants.length) plants.push({ x: 620, y: 480 }, { x: 760, y: 540 }, { x: 420, y: 520 });
    const feeders = (this.world.placed || []).filter((o) => o.scene === this.sceneId && o.kind === "feeder").map((o) => ({ id: o.id, x: o.x, y: o.y, stock: o.data.stock || 0 }));
    const range = this.sceneId === "fernwild" ? C.species.sailback.range : this.sceneId === "interior" ? [300, 250, 150, 80] : [560, 590, 270, 140];
    const sh = (this.world.sites || []).find((q) => q.scene === this.sceneId && q.bp === "shelter" && q.status === "done");
    const shelter = sh ? { x: sh.x, y: sh.y } : null;
    this.creatures.update(dt, this.isHost, people, { minutes, cmds: this.cmds || [], plants, feeders, range, shelter, care: this.world.companionCare });
    if (this.is3d) for (const c of this.creatures.list.values()) {
      const sp = Math.hypot(c.vx, c.vy);
      const who = c.lookAt ? people.find((q) => q.id === c.lookAt) : null;
      if (c.faceYaw != null && sp < 30 && (c.beh === "approach" || c.beh === "eat")) c.yaw3 = c.faceYaw;
      else if (sp > 6) c.yaw3 = Math.atan2(c.vx, c.vy);
      else if (who) c.yaw3 = Math.atan2(who.x - c.x, who.y - c.y);
      else if (c.yaw3 == null) c.yaw3 = c.facing > 0 ? Math.PI / 2 : -Math.PI / 2;
    }
    // compliance watching (for non-hosts too)
    if (this.expectCmd && performance.now() - this.expectCmd.t < 10000) {
      const c = this.creatures.list.get(this.expectCmd.cid);
      const want = { come: "come", stay: "stay", follow: "follow" }[this.expectCmd.cmd];
      if (c && (c.beh === want || (want === "follow" && ["content", "wander"].includes(c.beh) && c.rec.cmd === "follow" && dist(c.x, c.y, m.x, m.y) < 160))) {
        if (!this.isHost) this.onComplied(this.expectCmd.cid, this.expectCmd.cmd);
        this.expectCmd = null;
      }
    } else this.expectCmd = null;
    // creature sounds & sleepy z's
    for (const c of this.creatures.list.values()) {
      if (c.mood !== c.lastMood) {
        if (c.mood === "alarmed") this.audio.creature("alarmed");
        else if (c.mood === "curious" && Math.random() < 0.5) this.audio.creature("curious");
        c.lastMood = c.mood;
      }
      if (c.beh === "sleep" && Math.random() < dt * 0.6) {
        if (this.is3d) this.particles.burst("zzz", 0, 0, 1, 1, { x: c.x + Math.sin(c.yaw3 || 0) * 40, h: 50, z: c.y + Math.cos(c.yaw3 || 0) * 40 });
        else this.particles.burst("zzz", c.x + c.facing * 60 * this.scaleAt(c.y), c.y - 60 * this.scaleAt(c.y), 1, this.scaleAt(c.y));
      }
      if (c.beh === "eat" && Math.random() < dt * 2) this.audio.creature("eat");
    }
    // ambient particles
    const dl = daylight(minutes);
    if (this.is3d && this.scene.outdoor && !dl.night && Math.random() < dt * 4) {
      const T = this.v3.target;
      this.particles.add({ kind: "spark", x: 0, y: 0, vx: 6 + Math.random() * 6, vy: -3, life: 3 + Math.random() * 2, size: 1.3,
        anchor: { x: T.x + (Math.random() - 0.5) * 900, h: 10 + Math.random() * 90, z: T.z + (Math.random() - 0.5) * 700 } });
    } else if (this.scene.outdoor && !this.is3d && !dl.night && Math.random() < dt * 3) {
      const v = this.viewRect();
      this.particles.add({ kind: "spark", x: v.x0 + Math.random() * v.w, y: v.y0 + Math.random() * v.h * 0.8, vx: 6 + Math.random() * 6, vy: -3, life: 3 + Math.random() * 2, size: 1.2 });
    }
    if (this.sceneId === "interior" && !dl.night && Math.random() < dt * 5) {
      // dust motes drifting in the window light
      const clean = this.windowClean();
      this.particles.add({ kind: "spark", x: 0, y: 0, vx: 2 + Math.random() * 3, vy: 1, life: 4, size: 0.9 + clean * 0.8,
        anchor: { x: 130 + Math.random() * 300, h: 20 + Math.random() * 110, z: 70 + Math.random() * 190 } });
    }
    // glowmoth discovery
    if (this.sceneId === "fernwild" && dl.night && !m.moving) {
      this.stillNight = (this.stillNight || 0) + dt;
      if (this.stillNight > 3 && !this.player.seen?.glowmoth && !this.glowSent) {
        this.glowSent = true;
        this.send("g_glowmoth", {}, true).then((r) => { if (r) { this.audio.discovery(); this.hud.banner("Discovery", "Glowmoths", "Their wings store sunlight and give it back after dark."); } });
      }
    } else this.stillNight = 0;
    this.particles.update(dt);
    const wthr = weatherAt(planetDay(this.planetT), minutes);
    this.rain.update(dt, wthr.rain && this.scene.outdoor, this.is3d ? { x0: 0, y0: 0, w: this.W, h: this.H } : this.viewRect());
    this.audio.setScene(this.sceneId, dl.night, wthr.rain && this.scene.outdoor);
    this.audio.tick(dt);
    this.pumping = Math.max(0, (this.pumping || 0) - dt);
    // HUD (throttled)
    this.hudT = (this.hudT || 0) - dt;
    if (this.hudT <= 0) {
      this.hudT = 0.15;
      this.hud.setPlace(this.scene.name, `Day ${planetDay(this.planetT)} · ${clockText(minutes)}`, this.scene.outdoor ? wthr.label : dl.label);
      this.hud.setStatus(this.access, this.earnedLeft);
      this.hud.setTools(this.player.tools, m.tool, this.player.appearance, this.player.toolCondition);
      this.hud.setPrompt(this.computePrompt());
      this.panelT = (this.panelT || 0) - 0.15;
      if (this.panelT <= 0 && this.hud.panel && this.hud.panel.kind !== "journal") { this.panelT = 0.5; this.hud.renderPanel(); }
    }
  }

  checkExitWalk() {
    if (this.sceneTime < 0.8 || this.travelling) return;
    const m = this.meState;
    for (const e of this.content.exits) {
      if (e.scene !== this.sceneId || e.id === "cottage_door") continue;
      const [x0, y0, x1, y1] = e.rect;
      if (m.x >= x0 - 4 && m.x <= x1 + 4 && m.y >= y0 && m.y <= y1) {
        this.travelling = true;
        this.travel(e).finally(() => { this.travelling = false; });
        return;
      }
    }
    // the cottage door: walking up into it
    const door = this.content.exits.find((e) => e.id === "cottage_door" && e.scene === this.sceneId);
    const intoDoor = door && (this.is3d
      ? m.x > door.rect[0] && m.x < door.rect[2] && m.y < door.rect[3] - 6 && m.vy < -20 && this.keys.size > 0
      : dist(m.x, m.y, door.anchor[0], door.anchor[1]) < 16 && this.keys.has("w"));
    if (intoDoor) {
      this.travelling = true;
      this.travel(door).finally(() => { this.travelling = false; });
    }
  }

  peopleInScene() {
    const m = this.meState;
    const list = [{ id: this.me.id, x: m.x, y: m.y, vx: m.vx || 0, vy: m.vy || 0, moving: m.moving, slow: m.slow, facing: m.facing, yaw: m.yaw,
      offer: this.offer ? { ...this.offer, x: this.offer.x ?? m.x, y: this.offer.y ?? m.y } : null }];
    list[0].relAll = this.player.rel || {};
    for (const p of this.others.values()) if (p.scene === this.sceneId) list.push({ id: p.id, x: p.x, y: p.y, vx: p.vx || 0, vy: p.vy || 0, moving: p.walking, slow: p.slow, facing: p.facing, yaw: p.yaw, relAll: p.rel || {}, offer: p.offer });
    return list;
  }

  viewRect() {
    const a = this.toWorld(0, 0), b = this.toWorld(this.W, this.H);
    return { x0: a.x, y0: a.y, w: b.x - a.x, h: b.y - a.y };
  }

  windowClean() {
    const ids = ["win_center", "win_left", "win_right"];
    let s = 0, n = 0;
    for (const id of ids) { const f = this.surfInfo[id]; if (f) { s += f.done ? 1 : 1 - f.frac; n++; } }
    return n ? s / n : 1;
  }

  // ======================================================================= rendering
  render(dt) {
    if (this.is3d && this.v3) return this.render3d(dt);
    const ctx = this.ctx, k = this.k, dpr = this.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = "#0f1c21"; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (this.W / 2 - this.camera.x * k), dpr * (this.H / 2 - this.camera.y * k));
    const minutes = planetMinutes(this.planetT);
    const dl = daylight(minutes);
    // background
    const img = this.images[this.scene.image];
    if (img) {
      const sc = Math.max(1000 / img.width, 620 / img.height);
      const dw = img.width * sc, dh = img.height * sc;
      ctx.drawImage(img, (1000 - dw) / 2, (620 - dh) * this.scene.imageAnchorY, dw, dh);
    }
    if (this.sceneId === "homestead" && this.groundCache) ctx.drawImage(this.groundCache, 0, 0);
    if (this.sceneId === "interior") this.drawInteriorBase(ctx, dl);
    // flat surfaces (floors, windows, webs)
    for (const s of this.surfaces.values()) if (["floor_dust", "floor_mud", "win_center", "win_left", "win_right", "web_left", "web_right"].includes(s.id)) s.draw(ctx);
    if (this.sceneId === "interior" && this.world.objects.floorboard?.revealed) D.floorboard(ctx, this.world.objects.floorboard);
    // depth-sorted things
    const items = this.drawables();
    items.sort((a, b) => a.y - b.y);
    for (const it of items) it.draw(ctx);
    // highlight & overlays in world space
    if (this.showDirt) { const pulse = 0.5 + 0.5 * Math.sin(this.time * 4); for (const s of this.surfaces.values()) s.drawHighlight(ctx, pulse); }
    this.particles.draw(ctx);
    if (this.scene.outdoor) this.rain.draw(ctx);
    if (this.sceneId === "fernwild" && dl.night) this.drawGlowmoths(ctx);
    // lighting
    this.applyLighting(ctx, dl);
    // UI in world space (after lighting so it stays readable)
    ctx.setTransform(dpr * k, 0, 0, dpr * k, dpr * (this.W / 2 - this.camera.x * k), dpr * (this.H / 2 - this.camera.y * k));
    this.drawWorldUI(ctx);
    // scene fade
    if (this.fade > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(12,22,26,${this.fade})`; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.fade = Math.max(0, this.fade - dt * 2.5);
    }
  }

  /** 3D scenes: the diorama renders in WebGL; this canvas becomes a transparent overlay for labels and effects. */
  render3d(dt) {
    const ctx = this.ctx, dpr = this.dpr, v = this.v3, m = this.meState;
    const minutes = planetMinutes(this.planetT);
    const wthr = weatherAt(planetDay(this.planetT), minutes);
    const ptr = this.pointer;
    // brush ring under the pointer or on the active stroke
    let brush = null;
    if (this.stroke?.point && !this.stroke.off) brush = { point: this.stroke.point, normal: this.stroke.normal, r: BRUSH[m.tool] || 14, active: true };
    else if (ptr && CLEAN_TOOLS.includes(m.tool) && !this.placing && !this.build && !this.tossing && !this.workshop) {
      const hit = v.pickSurface(ptr.sx, ptr.sy);
      if (hit) brush = { point: hit.point, normal: hit.normal, r: BRUSH[m.tool] || 14, active: false };
    }
    const tosses = [];
    if (this.offer?.mode === "toss") tosses.push(this.offer);
    for (const p of this.others.values()) if (p.scene === this.sceneId && p.offer?.mode === "toss") tosses.push(p.offer);
    const ghost = this.ghostFor(ptr);
    if (this.marker && this.marker.t > 0) this.marker.t -= dt;
    v.frame(dt, { minutes, rain: wthr.rain, powered: !!this.world.objects.solar?.powered, tosses, brush, ghost, selection: this.selectionPoly() });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.particles.draw(ctx, (a) => v.project(a.x, a.h, a.z));
    if (this.scene.outdoor) this.rain.draw(ctx);
    this.drawWorldUI3d(ctx, brush);
    if (this.fade > 0) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = `rgba(12,22,26,${this.fade})`; ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      this.fade = Math.max(0, this.fade - dt * 2.5);
    }
  }

  drawWorldUI3d(ctx, brush) {
    const m = this.meState, t = this.time, v = this.v3;
    const pill = (x, y, text, bg = "rgba(22,40,46,.82)", fg = "#fff6df", size = 13) => {
      ctx.font = `700 ${size}px system-ui, sans-serif`;
      const w = ctx.measureText(text).width + size * 1.2, h = size * 1.75;
      ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x - w / 2, y - h, w, h, h / 2); ctx.fill();
      ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, x, y - h / 2 + size * 0.05);
      ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
    };
    const z = this.zoom3d;
    // creatures: names and thought bubbles
    for (const c of this.creatures.list.values()) {
      const feet = v.project(c.x, 0, c.y);
      if (c.rec.name) pill(feet.x, feet.y + 26, c.rec.name, c.rec.owner === this.me.id ? "rgba(233,199,127,.92)" : "rgba(22,40,46,.75)", c.rec.owner === this.me.id ? "#233f48" : "#fff6df", 11);
      const glyph = { curious: "?", alarmed: "!", sleepy: "z", hungry: "•", happy: "♥" }[c.mood];
      if (!glyph) continue;
      const head = v.creatureHead(c.id) || v.project(c.x, 70, c.y);
      const bx = head.x + 16 * z, by = head.y - 30 * z, r = 11;
      ctx.fillStyle = "rgba(255,253,246,.92)"; ctx.strokeStyle = "rgba(28,38,44,.6)"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(bx, by, r, 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx - 7, by + 13, 3, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = { curious: "#c9902c", alarmed: "#c8452c", sleepy: "#6f63b0", hungry: "#e08a2c", happy: "#d9507a" }[c.mood];
      ctx.font = "800 15px Georgia, serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(glyph, bx, by + 1); ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
    }
    for (const p of this.others.values()) if (p.scene === this.sceneId) { const q = v.project(p.x, 86, p.y); pill(q.x, q.y - 4, p.name); }
    // exits
    for (const e of this.content.exits) {
      if (e.scene !== this.sceneId) continue;
      const near = dist(m.x, m.y, e.anchor[0], e.anchor[1]) < 220 || this.hover?.id === e.id;
      if (!near) continue;
      const bob = Math.sin(t * 3) * 3;
      const at = e.pill ? v.project(e.pill[0], e.pill[1], e.pill[2]) : v.project(e.anchor[0], 80, e.anchor[1]);
      at.y = Math.max(at.y, 86);
      const label = e.to === "interior" ? "Cottage" : this.content.scenes[e.to].name.replace("The ", "");
      pill(at.x, at.y + bob, label, "rgba(22,40,46,.7)");
    }
    // hover
    const ptr = this.pointer;
    this.hover = null;
    if (ptr && !this.stroke && !this.placing && !this.tossing && !this.workshop) {
      const pk = v.pick(ptr.sx, ptr.sy);
      const it = pk ? this.interactables().find((i) => i.kind === pk.kind && i.id === pk.id) : null;
      this.hover = it;
      if (it && it.kind !== "exit") {
        const q = v.project(pk.point.x, pk.point.y, pk.point.z);
        pill(q.x, q.y - 18, it.label);
      }
      this.canvas.style.cursor = it ? "pointer" : brush ? "none" : "default";
      if (this.build && !pk) this.canvas.style.cursor = this.build.brush ? "crosshair" : "default";
    }
    if (this.stroke) this.canvas.style.cursor = "none";
    if ((this.placing || this.build?.moving || this.build?.plan) && ptr) this.canvas.style.cursor = "crosshair";
    this.drawBuildUI(ctx);
    if (this.tossing && ptr) {
      const ok = dist(m.x, m.y, ptr.x, ptr.y) <= 260;
      const a = v.project(m.x, 60, m.y), b = v.project(ptr.x, 4, ptr.y), top = v.project((m.x + ptr.x) / 2, 120, (m.y + ptr.y) / 2);
      ctx.setLineDash([4, 5]); ctx.strokeStyle = `rgba(255,246,210,${ok ? 0.75 : 0.3})`; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(2 * top.x - (a.x + b.x) / 2, 2 * top.y - (a.y + b.y) / 2, b.x, b.y); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = ok ? "rgba(240,160,60,.95)" : "rgba(240,160,60,.4)"; ctx.beginPath(); ctx.arc(b.x, b.y, 5 * z, 0, 7); ctx.fill();
      this.canvas.style.cursor = "crosshair";
    }
  }

  drawInteriorBase(ctx, dl) {
    // night sky in the windows
    const darkness = 1 - Math.min(1, dl.light * 1.15);
    if (darkness > 0.05) {
      for (const id of ["win_center", "win_left", "win_right"]) {
        const poly = this.content.surfaces[id].poly;
        ctx.save(); ctx.beginPath(); poly.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.closePath();
        const b = polyBounds(poly);
        const g = ctx.createLinearGradient(0, b.y0, 0, b.y1);
        g.addColorStop(0, `rgba(18,26,58,${darkness})`); g.addColorStop(1, `rgba(46,52,92,${darkness * 0.9})`);
        ctx.fillStyle = g; ctx.fill(); ctx.clip();
        ctx.fillStyle = `rgba(255,255,240,${darkness})`;
        for (let i = 0; i < 18; i++) { const x = b.x0 + ((i * 97) % b.w), y = b.y0 + ((i * 53) % (b.h * 0.7)); ctx.fillRect(x, y, 1.2, 1.2); }
        ctx.restore();
      }
    }
    // the painted sunlight on the floor fades after dark
    const shade = 1 - Math.min(1, Math.max(0, (dl.light - 0.45) / 0.4));
    if (shade > 0.02) {
      ctx.save(); ctx.translate(520, 360); ctx.scale(1, 0.22);
      const g = ctx.createRadialGradient(0, 0, 40, 0, 0, 380);
      g.addColorStop(0, `rgba(70,52,36,${0.55 * shade})`); g.addColorStop(1, "rgba(70,52,36,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 380, 0, 7); ctx.fill(); ctx.restore();
      ctx.save(); ctx.translate(1060, 330); ctx.scale(0.35, 1);
      const g2 = ctx.createRadialGradient(0, 0, 10, 0, 0, 150);
      g2.addColorStop(0, `rgba(70,52,36,${0.5 * shade})`); g2.addColorStop(1, "rgba(70,52,36,0)");
      ctx.fillStyle = g2; ctx.beginPath(); ctx.arc(0, 0, 150, 0, 7); ctx.fill(); ctx.restore();
    }
    // window grime dims the room
    const clean = this.windowClean();
    if (clean < 0.98) { ctx.fillStyle = `rgba(40,34,26,${(1 - clean) * 0.26})`; ctx.fillRect(0, 0, 1000, 620); }
    // sun shafts brighten as the great window clears
    if (!dl.night && dl.light > 0.7) {
      const a = clean * 0.18 * dl.light;
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      const g = ctx.createLinearGradient(512, 120, 470, 520);
      g.addColorStop(0, `rgba(255,236,190,${a})`); g.addColorStop(1, "rgba(255,236,190,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(320, 130); ctx.lineTo(704, 130); ctx.lineTo(820, 560); ctx.lineTo(240, 560); ctx.closePath(); ctx.fill();
      ctx.restore();
    }
  }

  drawables() {
    const out = [];
    const W = this.world, sc = this.sceneId, t = this.time;
    const surf = (id) => this.surfaces.get(id);
    const add = (y, draw) => out.push({ y, draw });
    const night = daylight(planetMinutes(this.planetT)).night;
    if (sc === "homestead") {
      add(322, (c) => { D.cottage(c, { lit: W.objects.solar?.powered && night ? 1 : 0 }); surf("cottage_moss")?.draw(c); surf("cottage_moss2")?.draw(c); });
      add(300, (c) => { D.solarArray(c, W.objects.solar || {}); surf("solar_dust")?.draw(c); });
      add(360, (c) => { D.pump(c, { ...W.objects.pump, pumping: this.pumping > 0 }, t); surf("pump_rust")?.draw(c); if (this.pumping > 0 && Math.random() < 0.4) this.particles.burst("drop", 676, 330, 1, 0.8); });
      add(458, (c) => { D.workbench(c, W.objects.workbench || {}); surf("bench_grime")?.draw(c); });
      add(488, (c) => D.salvage(c, { t }));
    }
    if (sc === "interior") {
      add(276, (c) => { D.sideboard(c, W.objects.sideboard || {}); surf("sideboard_dust")?.draw(c); });
    }
    for (const [nid, n] of Object.entries(this.content.nodes)) {
      if (n.scene !== sc || n.kind === "salvage") continue;
      const s = this.scaleAt(n.pos[1]), ready = this.nodeReady(nid);
      const fn = { amberbush: D.amberBush, fern: D.fern, stones: D.stones, branches: D.branches }[n.kind];
      add(n.pos[1], (c) => fn(c, n.pos[0], n.pos[1], s, { ready, t }));
    }
    const powered = W.objects.solar?.powered;
    for (const p of W.placed || []) {
      if (p.scene !== sc) continue;
      const s = this.scaleAt(p.y);
      const growth = p.kind === "planter" && p.data.planted != null ? clamp((this.planetT - p.data.planted) / 240, 0, 1) : -1;
      add(p.y, (c) => {
        if (p.kind === "lantern") D.lantern(c, p.x, p.y, s, { on: powered && night });
        else if (p.kind === "planter") D.planter(c, p.x, p.y, s, { growth });
        else if (p.kind === "bench") D.bench(c, p.x, p.y, s);
        else if (p.kind === "feeder") D.feeder(c, p.x, p.y, s, { stock: p.data.stock });
      });
    }
    // tossed fruit
    const tosses = [];
    if (this.offer?.mode === "toss") tosses.push(this.offer);
    for (const p of this.others.values()) if (p.scene === sc && p.offer?.mode === "toss") tosses.push(p.offer);
    for (const f of tosses) add(f.y, (c) => { D.shadow(c, f.x, f.y, 1, 8, 3, 0.3); D.fruit(c, f.x, f.y - 5, 5.5 * this.scaleAt(f.y)); });
    // people
    const m = this.meState;
    const look = this.player.appearance;
    add(m.y, (c) => D.human(c, m.x, m.y, this.scaleAt(m.y), { look, dir: m.dir, facing: m.facing, phase: m.phase, moving: m.moving, act: m.act, actT: m.actT, reach: m.act === "scrub" ? m.reach : null, tool: m.tool, time: t, seed: 1 }));
    for (const p of this.others.values()) {
      if (p.scene !== sc) continue;
      const reach = p.act === "scrub" && p.reachX != null ? [p.reachX - p.x, p.reachY - p.y] : null;
      add(p.y, (c) => D.human(c, p.x, p.y, this.scaleAt(p.y), { look: p.appearance, dir: p.dir, facing: p.facing, phase: p.phase, moving: p.walking, act: p.act, actT: p.actT, reach, tool: p.tool, time: t, seed: p.id }));
    }
    // creatures
    for (const c of this.creatures.list.values()) {
      const s = this.scaleAt(c.y) * 0.82;
      add(c.y, (cx) => D.sailback(cx, c.x, c.y, s, { facing: c.facing, phase: c.phase, moving: c.moving, speed: c.speed, mood: c.mood, markings: c.rec.markings, eat: c.eatAnim, sleep: c.sleepAnim, sail: c.sail, look: c.look, time: t, blink: c.blinkT < 0 }));
    }
    return out;
  }

  drawGlowmoths(ctx) {
    const t = this.time;
    for (let i = 0; i < 14; i++) {
      const x = 150 + ((i * 131) % 760) + Math.sin(t * 0.7 + i) * 40, y = 330 + ((i * 71) % 180) + Math.sin(t * 1.3 + i * 2) * 20;
      const a = 0.55 + 0.45 * Math.sin(t * 3 + i * 1.7);
      ctx.save(); ctx.globalCompositeOperation = "lighter";
      const g = ctx.createRadialGradient(x, y, 0, x, y, 14);
      g.addColorStop(0, `rgba(200,255,190,${0.55 * a})`); g.addColorStop(1, "rgba(150,255,170,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, 14, 0, 7); ctx.fill();
      ctx.fillStyle = `rgba(240,255,220,${a})`; ctx.beginPath(); ctx.ellipse(x - 2, y, 2.4, 1.3, Math.sin(t * 12 + i), 0, 7); ctx.ellipse(x + 2, y, 2.4, 1.3, -Math.sin(t * 12 + i), 0, 7); ctx.fill();
      ctx.restore();
    }
  }

  applyLighting(ctx, dl) {
    const W = this.world, night = dl.night, sc = this.sceneId;
    let ambient = dl.ambient.slice();
    const lights = [];
    const L = (x, y, r, color, a, glow) => { const p = this.toScreen(x, y); lights.push({ x: p.x, y: p.y, r: r * this.k, color, a, glow }); };
    const powered = W.objects.solar?.powered;
    if (sc === "interior") {
      const clean = this.windowClean();
      if (dl.light > 0.6) ambient = ambient.map((v) => Math.round(v * (0.86 + 0.14 * clean)));
      else if (powered) { ambient = [196, 160, 128]; L(512, 120, 420, [255, 214, 160], 0.75, 0.25); }
      else ambient = ambient.map((v) => Math.min(255, Math.round(v * 1.25 + 10)));
    } else {
      const wthr = weatherAt(planetDay(this.planetT), planetMinutes(this.planetT));
      if (wthr.rain) ambient = ambient.map((v) => Math.round(v * 0.82));
      if (sc === "homestead" && powered && dl.light < 0.75) {
        L(160, 252, 120, [255, 200, 130], 0.8, 0.5); L(338, 252, 120, [255, 200, 130], 0.8, 0.5); L(247, 262, 90, [255, 200, 130], 0.6, 0.3);
      }
      if (sc === "fernwild" && night) for (let i = 0; i < 14; i++) {
        const x = 150 + ((i * 131) % 760) + Math.sin(this.time * 0.7 + i) * 40, y = 330 + ((i * 71) % 180) + Math.sin(this.time * 1.3 + i * 2) * 20;
        L(x, y, 60, [170, 255, 180], 0.25);
      }
    }
    if (powered && dl.light < 0.8) for (const p of W.placed || []) {
      if (p.scene === sc && p.kind === "lantern") { const s = this.scaleAt(p.y); L(p.x + 11 * s, p.y - 52 * s, 170 * s, [255, 212, 140], 0.9, 0.6); }
    }
    if (this.player.appearance?.cosmetic === "glowmoth") {
      const m = this.meState, s = this.scaleAt(m.y);
      if (dl.light < 0.8) L(m.x + Math.cos(this.time * 1.7) * 30 * s, m.y - 120 * s + Math.sin(this.time * 2.3) * 10, 70 * s, [190, 255, 190], 0.5);
    }
    this.lighting.apply(ctx, this.W, this.H, ambient, lights);
  }

  drawWorldUI(ctx) {
    const m = this.meState, t = this.time;
    const pill = (x, y, text, bg = "rgba(22,40,46,.82)", fg = "#fff6df", size = 13) => {
      const s = size / this.k;
      ctx.font = `700 ${s}px system-ui, sans-serif`;
      const w = ctx.measureText(text).width + s * 1.2, h = s * 1.75;
      ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(x - w / 2, y - h, w, h, h / 2); ctx.fill();
      ctx.fillStyle = fg; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, x, y - h / 2 + s * 0.05);
      ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
    };
    // walk marker
    if (this.marker && this.marker.t > 0) {
      this.marker.t -= 1 / 60;
      const s = this.scaleAt(this.marker.y), a = this.marker.t / 0.8;
      ctx.strokeStyle = `rgba(255,246,210,${a})`; ctx.lineWidth = 2 / this.k * 1.4;
      ctx.beginPath(); ctx.ellipse(this.marker.x, this.marker.y, 14 * s * (1.4 - a * 0.4), 5 * s * (1.4 - a * 0.4), 0, 0, 7); ctx.stroke();
    }
    // creature thought bubbles
    for (const c of this.creatures.list.values()) {
      const s = this.scaleAt(c.y) * 0.82;
      const glyph = { curious: "?", alarmed: "!", sleepy: "z", hungry: "•", happy: "♥" }[c.mood];
      if (c.rec.name) pill(c.x, c.y + 22 * s, c.rec.name, c.rec.owner === this.me.id ? "rgba(233,199,127,.92)" : "rgba(22,40,46,.75)", c.rec.owner === this.me.id ? "#233f48" : "#fff6df", 11);
      if (!glyph) continue;
      const headUp = c.eatAnim > 0.5 ? 40 : 128;
      const bx = c.x + c.facing * 96 * s, by = c.y - headUp * s - 18;
      ctx.fillStyle = "rgba(255,253,246,.92)"; ctx.strokeStyle = "rgba(28,38,44,.6)"; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(bx, by, 11 * Math.max(0.8, s), 0, 7); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(bx - c.facing * 9 * s, by + 13 * s, 3 * s, 0, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = { curious: "#c9902c", alarmed: "#c8452c", sleepy: "#6f63b0", hungry: "#e08a2c", happy: "#d9507a" }[c.mood];
      ctx.font = `800 ${15 * Math.max(0.8, s)}px Georgia, serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(glyph, bx, by + 1); ctx.textAlign = "start"; ctx.textBaseline = "alphabetic";
    }
    // other colonists' names
    for (const p of this.others.values()) if (p.scene === this.sceneId) pill(p.x, p.y - 140 * this.scaleAt(p.y), p.name);
    // exits: show when nearby or just arrived
    for (const e of this.content.exits) {
      if (e.scene !== this.sceneId) continue;
      const near = dist(m.x, m.y, e.anchor[0], e.anchor[1]) < 180 || this.sceneTime < 4 || this.hover?.id === e.id;
      if (!near) continue;
      const bob = Math.sin(t * 3) * 3;
      const [x, y] = e.id === "cottage_door" ? [246, 228] : e.anchor;
      const label = e.to === "interior" ? "Cottage" : this.content.scenes[e.to].name.replace("The ", "");
      const arrow = e.anchor[0] > 900 ? " →" : e.anchor[0] < 100 ? "← " : e.to === "homestead" && e.scene === "interior" ? " ↓" : "";
      pill(x + (e.anchor[0] > 900 ? -40 : e.anchor[0] < 100 ? 50 : 0), y - 10 + bob, arrow.startsWith("←") ? arrow + label : label + arrow, "rgba(22,40,46,.7)");
    }
    // hover highlight
    const ptr = this.pointer;
    this.hover = null;
    if (ptr && !this.stroke && !this.placing && !this.tossing && !this.workshop) {
      const it = this.interactableAt(ptr.x, ptr.y);
      this.hover = it;
      if (it && it.kind !== "exit") {
        const [x0, y0, x1] = it.box;
        pill((x0 + x1) / 2, y0 - 6, it.label);
      }
      const tool = m.tool;
      const s = CLEAN_TOOLS.includes(tool) ? this.surfaceAt(ptr.x, ptr.y, tool) : null;
      this.canvas.style.cursor = it ? "pointer" : s ? "none" : "default";
      if (s) this.drawBrushCursor(ctx, ptr.x, ptr.y, tool);
    }
    if (this.stroke) { this.drawBrushCursor(ctx, this.stroke.x, this.stroke.y, m.tool, true); this.canvas.style.cursor = "none"; }
    // placement ghost
    if (this.placing && ptr) {
      const ok = this.placeValid(this.placing.item, ptr.x, ptr.y).ok;
      const s = this.scaleAt(ptr.y);
      ctx.globalAlpha = 0.6;
      const fn = { lantern: D.lantern, planter: D.planter, bench: D.bench, feeder: D.feeder }[this.placing.item];
      fn(ctx, ptr.x, ptr.y, s, { growth: -1 });
      ctx.globalAlpha = 1;
      ctx.strokeStyle = ok ? "rgba(160,240,170,.9)" : "rgba(255,120,100,.9)"; ctx.lineWidth = 2 / this.k * 1.5;
      ctx.beginPath(); ctx.ellipse(ptr.x, ptr.y, 34 * s, 10 * s, 0, 0, 7); ctx.stroke();
      this.canvas.style.cursor = "crosshair";
    }
    if (this.tossing && ptr) {
      const ok = dist(m.x, m.y, ptr.x, ptr.y) <= 260;
      ctx.globalAlpha = ok ? 1 : 0.4; D.fruit(ctx, ptr.x, ptr.y - 6, 6 * this.scaleAt(ptr.y)); ctx.globalAlpha = 1;
      ctx.setLineDash([4 / this.k, 5 / this.k]); ctx.strokeStyle = "rgba(255,246,210,.6)"; ctx.lineWidth = 1.5 / this.k;
      ctx.beginPath(); ctx.moveTo(m.x, m.y - 70 * this.scaleAt(m.y)); ctx.quadraticCurveTo((m.x + ptr.x) / 2, Math.min(m.y, ptr.y) - 90, ptr.x, ptr.y - 6); ctx.stroke(); ctx.setLineDash([]);
      this.canvas.style.cursor = "crosshair";
    }
  }

  drawBrushCursor(ctx, x, y, tool, active) {
    const r = (BRUSH[tool] || 16) * (this.sceneId === "interior" && y > 260 ? 1 : 0.8);
    ctx.strokeStyle = active ? "rgba(255,246,210,.85)" : "rgba(255,246,210,.6)"; ctx.lineWidth = 1.6 / this.k * 1.3;
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    ctx.fillStyle = "rgba(255,246,210,.08)"; ctx.fill();
  }

  // ======================================================================= workshop (close-up)
  openWorkshop() {
    const layers = ["sb_grime", "sb_varnish", "sb_raw"].map((sid) => {
      const spec = this.content.surfaces[sid], info = this.surfInfo[sid];
      const s = new Surface(sid, spec, info.cells);
      s.v = info.v; s.frac = info.frac; s.done = info.done; if (s.done) s.fade = 0;
      return s;
    });
    layers[1].under = layers[0];
    layers[2].under = layers[1];
    const el = document.createElement("div");
    el.className = "workshop";
    el.innerHTML = `<div class="workshop-frame"><canvas width="1600" height="1000"></canvas>
      <div class="workshop-bar"><div class="stage-steps"><span data-s="1">1 · Clean</span><span data-s="2">2 · Strip varnish</span><span data-s="3">3 · Finish</span></div>
      <span class="touch-hint" data-ref="whint"></span>
      <span class="swatch-row" data-ref="wfin" hidden style="margin:0">${Object.entries(this.content.finishes).map(([k, col]) => `<button style="background:${col};width:38px;height:38px" data-a="finish" data-finish="${k}" title="${k}"></button>`).join("")}</span>
      <button class="gbtn alt" data-wclose>Step back</button></div></div>`;
    this.root.querySelector(".hud").appendChild(el);
    const canvas = el.querySelector("canvas");
    this.workshop = { el, canvas, ctx: canvas.getContext("2d"), layers, tool: "cloth", stroke: null, t: 0 };
    el.querySelector("[data-wclose]").addEventListener("click", () => this.closeWorkshop());
    const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * 800, y: (e.clientY - r.top) / r.height * 500 }; };
    canvas.addEventListener("pointerdown", (e) => { try { canvas.setPointerCapture(e.pointerId); } catch (err) {} const p = pos(e); this.workshop.stroke = { x: p.x, y: p.y, lx: p.x, ly: p.y }; this.workshop.ptr = p; this.audio.start(); });
    canvas.addEventListener("pointermove", (e) => { const p = pos(e); this.workshop.ptr = p; if (this.workshop.stroke) Object.assign(this.workshop.stroke, p); });
    const up = () => { if (this.workshop) { this.workshop.stroke = null; this.audio.scrub(null, 0); } };
    canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    canvas.style.cursor = "none";
    this.hud.close();
    this.stroke = null;
    this.audio.setScene("workshop", false, false);
  }

  closeWorkshop() {
    if (!this.workshop) return;
    this.flushCleaning();
    this.workshop.el.remove();
    this.workshop = null;
    this.audio.scrub(null, 0);
  }

  sideboardPass(stage, finish) {
    if (stage === 1) {
      return { tool: "cloth", allowed: this.player.tools.includes("cloth"), hint: "Wipe away the grime with the cloth." };
    }
    if (stage === 2) {
      const allowed = this.player.tools.includes("scraper");
      const hint = allowed ? "Scrape off the old cracked varnish." : "Find a scraper in the salvage pile at the homestead, then come back.";
      return { tool: "scraper", allowed, hint };
    }
    return { tool: "finish", allowed: !!finish, hint: finish ? `Brush on the ${finish} finish.` : "Bare wood! Choose a finish:" };
  }

  renderWorkshop(dt) {
    // the world behind the overlay is drawn once and then left still
    if (!this.workshop.bgDrawn) { this.render(dt); this.workshop.bgDrawn = true; }
    const w = this.workshop, ctx = w.ctx, C = this.content;
    w.t += dt;
    const [g, v, r] = w.layers;
    const stage = !g.done ? 1 : !v.done ? 2 : 3;
    const finish = this.world.objects.sideboard?.finish;
    const pass = this.sideboardPass(stage, finish);
    w.tool = pass.tool;
    const fin = w.el.querySelector('[data-ref="wfin"]');
    const wantFin = stage === 3 && !finish;
    if (fin.hidden === wantFin) fin.hidden = !wantFin;
    w.el.querySelectorAll("[data-s]").forEach((e) => { const n = Number(e.dataset.s); e.className = n < stage ? "done" : n === stage ? "on" : ""; });
    const hint = w.el.querySelector('[data-ref="whint"]');
    if (hint.textContent !== pass.hint) hint.textContent = pass.hint;
    // stroke
    if (w.stroke) {
      const target = pass.allowed ? w.layers[stage - 1] : null;
      const st = w.stroke;
      const moved = dist(st.x, st.y, st.lx, st.ly);
      const motion = clamp(moved / (dt * 260), 0.2, 1.3);
      let removed = 0;
      if (target) {
        const steps = Math.max(1, Math.ceil(moved / 6));
        const efficiency = this.toolEfficiency(w.tool);
        for (let i = 1; i <= steps; i++) {
          const px = st.lx + (st.x - st.lx) * (i / steps), py = st.ly + (st.y - st.ly) * (i / steps);
          removed += target.stamp(px, py, 34, (efficiency * 255 * dt * 3.8 * (0.3 + motion)) / steps);
        }
      }
      this.audio.scrub(w.tool, clamp(motion * (removed ? 1 : 0.2), 0, 1));
      if (removed && Math.random() < dt * 20) {
        if (stage === 2) w.flakes = (w.flakes || []).concat([{ x: st.x, y: st.y, vx: (Math.random() - 0.5) * 80, vy: -40, life: 1 }]);
      }
      st.lx = st.x; st.ly = st.y;
    }
    // draw: a soft-focus view of the cottage behind the sideboard
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    if (!w.backdrop) {
      const img = this.images[WORKSHOP_ART];
      const small = document.createElement("canvas"); small.width = 96; small.height = 60;
      const sctx = small.getContext("2d");
      if (img) sctx.drawImage(img, 0, img.height * 0.04, img.width, img.height * 0.92, 0, 0, 96, 60);
      w.backdrop = small;
    }
    ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
    ctx.drawImage(w.backdrop, 0, 0, 800, 500);
    ctx.fillStyle = "rgba(40,30,20,0.18)"; ctx.fillRect(0, 0, 800, 500);
    const fl = ctx.createLinearGradient(0, 360, 0, 500);
    fl.addColorStop(0, "rgba(120,86,52,0.0)"); fl.addColorStop(0.15, "rgba(120,86,52,0.75)"); fl.addColorStop(1, "rgba(92,64,40,0.9)");
    ctx.fillStyle = fl; ctx.fillRect(0, 360, 800, 140);
    ctx.strokeStyle = "rgba(60,40,22,.25)"; ctx.lineWidth = 1;
    for (let i = 0; i < 8; i++) { ctx.beginPath(); ctx.moveTo(0, 384 + i * 15); ctx.lineTo(800, 384 + i * 15 + 3); ctx.stroke(); }
    D.shadow(ctx, 400, 440, 1, 300, 26, 0.35);
    // base: sideboard in its finish colour
    const col = C.finishes[finish || "natural"];
    ctx.fillStyle = D.shade(col, -0.3); ctx.fillRect(176, 430, 22, 26); ctx.fillRect(602, 430, 22, 26);
    ctx.fillStyle = col; ctx.strokeStyle = D.INK; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(150, 135); ctx.lineTo(650, 135); ctx.lineTo(660, 170); ctx.lineTo(640, 172); ctx.lineTo(640, 430); ctx.lineTo(160, 430); ctx.lineTo(160, 172); ctx.lineTo(140, 170); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.fillRect(150, 140, 500, 8);
    // layers: bare wood, varnish, grime
    r.draw(ctx); v.draw(ctx); g.draw(ctx);
    // carpentry stays readable through every layer
    ctx.strokeStyle = "rgba(30,20,12,.55)"; ctx.lineWidth = 3;
    ctx.strokeRect(180, 190, 210, 220); ctx.strokeRect(410, 190, 210, 100); ctx.strokeRect(410, 304, 210, 106);
    ctx.beginPath(); ctx.moveTo(160, 172); ctx.lineTo(640, 172); ctx.stroke();
    ctx.strokeStyle = "rgba(255,240,210,.18)"; ctx.lineWidth = 1.5;
    ctx.strokeRect(183, 193, 204, 214); ctx.strokeRect(413, 193, 204, 94); ctx.strokeRect(413, 307, 204, 100);
    for (const [x, y] of [[370, 300], [515, 240], [515, 357]]) {
      ctx.fillStyle = "#e9c77f"; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); ctx.strokeStyle = D.INK; ctx.lineWidth = 1.5; ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.5)"; ctx.beginPath(); ctx.arc(x - 2, y - 2, 2, 0, 7); ctx.fill();
    }
    ctx.strokeStyle = D.INK; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(150, 135); ctx.lineTo(650, 135); ctx.lineTo(660, 170); ctx.lineTo(640, 172); ctx.lineTo(640, 430); ctx.lineTo(160, 430); ctx.lineTo(160, 172); ctx.lineTo(140, 170); ctx.closePath(); ctx.stroke();
    // flakes
    if (w.flakes) {
      w.flakes = w.flakes.filter((f) => (f.life -= dt) > 0);
      for (const f of w.flakes) { f.vy += 300 * dt; f.x += f.vx * dt; f.y += f.vy * dt; ctx.fillStyle = `rgba(90,55,25,${f.life})`; ctx.beginPath(); ctx.ellipse(f.x, f.y, 4, 2, f.x, 0, 7); ctx.fill(); }
    }
    // tool cursor
    if (w.ptr) {
      ctx.strokeStyle = "rgba(255,255,255,.85)"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(w.ptr.x, w.ptr.y, 34, 0, 7); ctx.stroke();
      ctx.save(); ctx.translate(w.ptr.x + 30, w.ptr.y - 30); ctx.scale(1.6, 1.6); ctx.translate(-24, -24);
      D.icon(ctx, w.tool, 48);
      ctx.restore();
    }
  }
}

Object.assign(Game.prototype, BuildMode);
