// Build mode: placing, selecting, moving, turning and painting things; planning and
// raising outbuildings; landscaping the grounds. Installed onto Game.prototype.
import * as G from "./buildgeo.js";
import { pointInPoly } from "./nav.js";

const GRID = 20;
const dist = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

export const BuildMode = {
  // ------------------------------------------------------------------ state
  initBuild() {
    this.build = null;        // {tab, sel, moving, plan, brush}
    this.snap = false;
    this.groundStroke = null;
    this.groundLocal = null;
    this.working = null;
  },

  canBuildHere() { return this.sceneId !== "fernwild"; },

  toggleBuild(on = !this.build) {
    if (on) {
      if (!this.canBuildHere()) { this.hud.notice("Keep the Fernwild wild. Build at the homestead or in the cottage."); this.audio.deny(); return; }
      this.build = { tab: "things", sel: null, moving: null, plan: null, brush: null };
      this.hud.open("build", "things");
      this.hud.notice("Build mode. Click something to select it. B when you're done.");
    } else {
      this.build = null;
      this.placing = null;
      this.endGroundStroke();
      if (["build", "sel"].includes(this.hud.panel?.kind)) this.hud.close();
    }
    this.hud.setBuild(!!this.build);
  },

  rotStep() { return this.snap ? Math.PI / 4 : Math.PI / 12; },
  snapXY(x, y) { return this.snap ? [Math.round(x / GRID) * GRID, Math.round(y / GRID) * GRID] : [Math.round(x), Math.round(y)]; },

  /** The thing following the pointer (item, moved item or planned building). */
  ghostFor(ptr) {
    if (!ptr) return null;
    const C = this.content, W = this.world;
    const [x, y] = this.snapXY(ptr.x, ptr.y);
    let kind, rot, poly, why, site = false;
    if (this.placing) {
      kind = this.placing.item; rot = this.placing.rot || 0;
      const f = G.footprint(C, kind); poly = G.rect(x, y, f.w, f.d, rot);
      why = this.placeWhy(kind, poly, f.flat);
    } else if (this.build?.moving) {
      const mv = this.build.moving; kind = mv.kind; rot = mv.rot;
      const f = G.footprint(C, kind); poly = G.rect(x, y, f.w, f.d, rot);
      why = G.checkSpot(C, W, this.sceneId, poly, { flat: f.flat, ignore: [mv.pid] });
      if (!why && !f.flat && pointInPoly(this.meState.x, this.meState.y, poly)) why = "Step aside first.";
    } else if (this.build?.plan) {
      kind = this.build.plan.bp; rot = this.build.plan.rot; site = true;
      const [w, d] = C.blueprints[kind].size; poly = G.rect(x, y, w, d, rot);
      why = G.checkSpot(C, W, this.sceneId, poly, { site: true });
      if (!why && pointInPoly(this.meState.x, this.meState.y, poly)) why = "Step aside first.";
    } else return null;
    return { kind, x, y, rot, poly, ok: !why, why, site };
  },

  placeWhy(kind, poly, flat) {
    const C = this.content;
    if (this.sceneId === "fernwild") return "Keep the Fernwild wild.";
    const allowed = C.placeScenes[kind];
    if (allowed && !allowed.includes(this.sceneId)) return allowed.length === 1 && allowed[0] === "interior" ? "That belongs indoors." : "That belongs outdoors.";
    const why = G.checkSpot(C, this.world, this.sceneId, poly, { flat });
    if (why) return why;
    if (!flat && pointInPoly(this.meState.x, this.meState.y, poly)) return "Step aside first.";
    return null;
  },

  selectionPoly() {
    const s = this.build?.sel;
    if (!s || this.build.moving) return null;
    if (s.kind === "placed") { const o = (this.world.placed || []).find((p) => p.id === s.id); return o ? G.itemPoly(this.content, o) : null; }
    const site = (this.world.sites || []).find((q) => q.id === s.id);
    return site ? G.sitePoly(this.content, site) : null;
  },

  // ------------------------------------------------------------------ input
  /** Returns true when build mode used the key. */
  buildKey(k, e) {
    if (k === "b") { this.toggleBuild(); return true; }
    if (!this.build && !this.placing) return false;
    const ghost = this.placing || this.build?.moving || this.build?.plan;
    if ((k === "r" || k === "]") && ghost) {
      const step = this.rotStep() * (e.shiftKey ? -1 : 1);
      ghost.rot = wrap((ghost.rot || 0) + step);
      return true;
    }
    if (k === "g") { this.snap = !this.snap; this.hud.notice(this.snap ? "Grid on: things snap to the grid and turn in eighths." : "Grid off: place things freely."); this.hud.renderPanel(true); return true; }
    if (k === "escape") {
      if (this.placing) { this.placing = null; this.hud.notice("Cancelled."); }
      else if (this.build?.moving) { this.build.moving = null; this.hud.notice("Left where it was."); }
      else if (this.build?.plan) { this.build.plan = null; this.hud.open("build", "buildings"); }
      else if (this.build?.till) { this.build.till = false; this.hud.open("build", "ground"); }
      else if (this.build?.brush) { this.build.brush = null; this.hud.renderPanel(true); }
      else if (this.build?.sel) { this.deselect(); }
      else this.toggleBuild(false);
      return true;
    }
    const sel = this.build?.sel;
    if (sel?.kind === "placed" && k === "m") { this.startMove(sel.id); return true; }
    if (sel?.kind === "placed" && (k === "delete" || k === "backspace")) { e.preventDefault(); this.pickupSel(); return true; }
    return false;
  },

  /** Pointer down while building. Returns true when handled. */
  buildDown(e, w) {
    if (this.placing) { this.tryPlace(); return true; }
    if (!this.build) return false;
    if (this.build.moving) { this.dropMove(); return true; }
    if (this.build.plan) { this.tryPlan(); return true; }
    if (this.build.till) { this.chooseGardenCell(w); return true; }
    if (this.build.brush) { this.beginGroundStroke(w); return true; }
    const pk = this.v3?.pick(e.clientX, e.clientY);
    if (pk && (pk.kind === "placed" || pk.kind === "site")) { this.select(pk.kind, pk.id); return true; }
    if (this.build.sel) { this.deselect(); return true; }
    return false;
  },
  buildMove(w) { if (this.groundStroke) this.paintGround(w); },
  buildUp() { if (this.groundStroke) this.endGroundStroke(); },

  select(kind, id) {
    this.build.sel = { kind, id };
    this.audio.click();
    this.hud.open(kind === "site" ? "site" : "sel", id);
  },
  deselect() {
    this.build.sel = null;
    this.hud.open("build", this.build.tab);
  },

  // ------------------------------------------------------------------ placing, moving, turning
  startPlacing(item) {
    if (!this.build) this.toggleBuild(true);
    if (!this.build) return;
    this.placing = { item, rot: 0 };
    this.build.sel = null; this.build.plan = null; this.build.brush = null;
    this.hud.notice(`Click where the ${this.content.items[item].name.toLowerCase()} should go. R turns it, G toggles the grid, Esc cancels.`, 4500);
  },

  async tryPlace() {
    const gh = this.ghostFor(this.pointer);
    if (!gh) return;
    if (!gh.ok) { this.hud.notice(gh.why); this.audio.deny(); return; }
    const item = this.placing.item, rot = this.placing.rot;
    const r = await this.send("g_place", { item, x: gh.x, y: gh.y, rot });
    if (!r) return;
    this.audio.craft();
    this.burstAt("dust", gh.x, gh.y, 4, 6);
    const left = this.player.inv?.[item] || 0;
    if (left > 0 && this.placing) this.hud.notice(`Placed. ${left} more to place. Click again, or Esc to stop.`);
    else { this.placing = null; this.hud.notice(`${this.content.items[item].name} placed.`); }
    await this.refreshWorld();
    this.hud.renderPanel(true);
  },

  startMove(pid) {
    const o = (this.world.placed || []).find((p) => p.id === pid);
    if (!o) return;
    this.build.moving = { pid, kind: o.kind, rot: o.rot || 0 };
    this.hud.notice("Click where it should go. R turns it, Esc puts it back.");
  },

  async dropMove() {
    const gh = this.ghostFor(this.pointer);
    if (!gh) return;
    if (!gh.ok) { this.hud.notice(gh.why); this.audio.deny(); return; }
    const mv = this.build.moving;
    const r = await this.send("g_move", { pid: mv.pid, x: gh.x, y: gh.y, rot: mv.rot });
    if (this.build) this.build.moving = null;
    if (!r) return;
    this.audio.click();
    this.burstAt("dust", gh.x, gh.y, 4, 5);
    await this.refreshWorld();
    this.hud.renderPanel(true);
  },

  async turnSel(dir) {
    const o = (this.world.placed || []).find((p) => p.id === this.build?.sel?.id);
    if (!o) return;
    const r = await this.send("g_move", { pid: o.id, x: o.x, y: o.y, rot: wrap((o.rot || 0) + dir * this.rotStep()) });
    if (r) { this.audio.click(); await this.refreshWorld(); }
  },

  async pickupSel() {
    const sel = this.build?.sel;
    if (!sel) return;
    const r = await this.send("g_pickup", { pid: sel.id });
    if (!r) return;
    this.audio.pickup();
    this.hud.notice("Picked up. It's back in the bag.");
    this.build.sel = null;
    await this.refreshWorld();
    this.hud.open("build", this.build.tab);
  },

  // ------------------------------------------------------------------ outbuildings
  startPlan(bp) {
    if (this.sceneId !== "homestead") { this.hud.notice("Outbuildings go on the homestead grounds."); return; }
    this.build.plan = { bp, rot: 0 };
    this.build.sel = null; this.build.brush = null;
    this.hud.close();
    this.hud.notice(`Choose a spot for the ${this.content.blueprints[bp].name.toLowerCase()}. R turns it, Esc cancels.`, 4500);
  },

  async tryPlan() {
    const gh = this.ghostFor(this.pointer);
    if (!gh) return;
    if (!gh.ok) { this.hud.notice(gh.why); this.audio.deny(); return; }
    const r = await this.send("g_plan", { bp: gh.kind, x: gh.x, y: gh.y, rot: gh.rot });
    if (!r) return;
    this.build.plan = null;
    this.audio.craft();
    await this.refreshWorld();
    this.hud.banner(r.result.planned ? "Plans drawn up" : "Ground marked out", this.content.blueprints[gh.kind].name,
      r.result.planned ? "An administrator needs to approve it before anyone brings materials." : "Bring materials, then work on each stage together.");
    this.select("site", r.result.id);
  },

  siteStand(s) {
    const poly = G.sitePoly(this.content, s), m = this.meState;
    // the nearest point on the outline, then a step outside it
    let best = null, bd = Infinity;
    for (let i = 0; i < 4; i++) {
      const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % 4];
      const dx = x2 - x1, dy = y2 - y1, t = Math.max(0.15, Math.min(0.85, ((m.x - x1) * dx + (m.y - y1) * dy) / (dx * dx + dy * dy)));
      const px = x1 + dx * t, py = y1 + dy * t, d = dist(px, py, m.x, m.y);
      if (d < bd) { bd = d; best = [px, py, -dy, dx]; }
    }
    const [px, py, nx, ny] = best, l = Math.hypot(nx, ny) || 1;
    const sgn = ((px - s.x) * nx + (py - s.y) * ny) > 0 ? 1 : -1;
    const p = this.nav.nearestWalkable(px + (nx / l) * 30 * sgn, py + (ny / l) * 30 * sgn);
    return p || [px, py];
  },

  startWork(sid) {
    if (this.working) return;
    const m = this.meState;
    const s = (this.world.sites || []).find((q) => q.id === sid);
    if (!s) return;
    this.working = { sid, t: 0, dur: 2.2, knock: 0 };
    m.act = "gather"; m.actT = 0; m.path = []; m.pending = null;
    m.facing = s.x >= m.x ? 1 : -1;
  },

  async finishWork() {
    const w = this.working;
    this.working = null;
    if (this.meState.act === "gather") this.meState.act = null;
    const r = await this.send("g_site_work", { sid: w.sid });
    if (!r) return;
    const s = (this.world.sites || []).find((q) => q.id === w.sid);
    const spec = s && this.content.blueprints[s.bp];
    if (r.result.done) { this.audio.complete(); this.hud.banner("Built", spec?.name || "Finished", "Raised by the family, stage by stage."); this.burstAt("sparkle", s.x, s.y, 40, 24, 1.6); }
    else if (r.result.stageDone) { this.audio.discovery(); this.hud.banner("Stage done", spec.stages[s.stage].name, s.stage + 1 < spec.stages.length ? `Next: ${spec.stages[s.stage + 1].name.toLowerCase()}.` : ""); }
    await this.refreshWorld();
    this.hud.renderPanel(true);
  },

  // ------------------------------------------------------------------ landscaping
  cellAt(x, y) { const cs = this.content.groundCell; return [Math.floor(x / cs), Math.floor(y / cs)]; },
  gardenCell(w) {
    const cs = this.content.groundCell;
    const [width, height] = this.scene.size;
    const [i, j] = this.cellAt(w.x, w.y);
    if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0 || i >= width / cs || j >= height / cs) return null;
    return { id: j * (width / cs) + i, x: (i + 0.5) * cs, y: (j + 0.5) * cs };
  },
  chooseGardenCell(w) {
    const cell = this.gardenCell(w), cs = this.content.groundCell;
    if (!cell || this.v3?.ground2?.cells[cell.id] ||
        G.checkSpot(this.content, this.world, this.sceneId, G.rect(cell.x, cell.y, cs, cs), { site: true })) {
      this.hud.notice("Choose an open square of grass.");
      return;
    }
    this.toggleBuild(false);
    this.goInteract({ kind: "till", ...cell, stand: [cell.x, cell.y] });
  },
  cellOk(i, j) {
    const cs = this.content.groundCell, sc = this.scene;
    const x = (i + 0.5) * cs, y = (j + 0.5) * cs;
    if (this.world.farming?.plots?.[j * (sc.size[0] / cs) + i]) return false;
    if (!pointInPoly(x, y, sc.walk) || sc.obstacles.some((ob) => pointInPoly(x, y, ob))) return false;
    return !(this.world.sites || []).some((s) => s.scene === this.sceneId && pointInPoly(x, y, G.sitePoly(this.content, s)));
  },

  beginGroundStroke(w) {
    if (this.sceneId !== "homestead") return;
    const cs = this.content.groundCell, [SW, SH] = this.scene.size, gw = SW / cs;
    const g = this.world.ground?.[this.sceneId];
    const cells = g?.cells ? Uint8Array.from(atob(g.cells), (c) => c.charCodeAt(0)) : new Uint8Array(gw * (SH / cs));
    this.groundLocal = { cells, v: 1 };
    this.groundStroke = { kind: this.build.brush.kind, size: this.build.brush.size, pending: [], sent: 0, gw };
    this.paintGround(w);
  },

  paintGround(w) {
    const st = this.groundStroke, L = this.groundLocal;
    const [ci, cj] = this.cellAt(w.x, w.y), r = st.size - 1;
    const i0 = ci - Math.floor(r / 2), j0 = cj - Math.floor(r / 2);
    let changed = false;
    for (let j = j0; j <= j0 + r; j++) for (let i = i0; i <= i0 + r; i++) {
      if (i < 0 || j < 0 || i >= st.gw || !this.cellOk(i, j)) continue;
      const idx = j * st.gw + i;
      if (L.cells[idx] === st.kind) continue;
      L.cells[idx] = st.kind; st.pending.push(idx); changed = true;
    }
    if (changed) { L.v++; if (Math.random() < 0.4) this.audio.step("grass", Math.random() < 0.5); }
  },

  async flushGround(st) {
    if (!st || !st.pending.length || st.dead) return;
    const cells = st.pending.splice(0, 80);
    st.inflight = (st.inflight || 0) + 1;
    const r = await this.send("g_ground", { kind: st.kind, cells });
    st.inflight--;
    if (r?.result?.short) { this.hud.notice(`You've run out of ${r.result.short}.`); this.audio.deny(); st.pending.length = 0; st.dead = true; }
  },

  async endGroundStroke() {
    const st = this.groundStroke;
    if (!st) return;
    this.groundStroke = null;
    while (st.pending.length && !st.dead) await this.flushGround(st);
    await this.refreshWorld();
    this.groundLocal = null;
    this.v3?.setGround(this.world.ground?.[this.sceneId], true);
    this.hud.renderPanel(true);
  },

  // ------------------------------------------------------------------ per frame
  buildUpdate(dt) {
    if (this.groundStroke) {
      this.groundStroke.t = (this.groundStroke.t || 0) + dt;
      if (this.groundStroke.t > 0.25 && !this.groundStroke.inflight) { this.groundStroke.t = 0; this.flushGround(this.groundStroke); }
    }
    const w = this.working;
    if (w) {
      const m = this.meState;
      if (m.path?.length || [...this.keys].some((k) => k !== "shift")) { this.working = null; if (m.act === "gather") m.act = null; this.hud.notice("Stopped working."); return; }
      w.t += dt; w.knock -= dt;
      m.act = "gather";
      if (w.knock <= 0) {
        w.knock = 0.55;
        this.audio.hammer();
        const s = (this.world.sites || []).find((q) => q.id === w.sid);
        if (s) this.burstAt(s.bp === "pond" ? "dirt" : "dust", (s.x + m.x) / 2, (s.y + m.y) / 2, 10, 5);
      }
      if (w.t >= w.dur) this.finishWork();
    }
  },

  buildPrompt() {
    const C = this.content;
    const keys = `R turns · G grid ${this.snap ? "on" : "off"} · Esc cancels`;
    if (this.placing) return { label: `Placing: ${C.items[this.placing.item].name}`, hint: keys, buttons: [{ a: "cancel", label: "Cancel", alt: true }] };
    const b = this.build;
    if (!b) return null;
    if (b.moving) return { label: `Moving: ${C.items[b.moving.kind].name}`, hint: keys, buttons: [{ a: "bcancel", label: "Cancel", alt: true }] };
    if (b.plan) return { label: `Planning: ${C.blueprints[b.plan.bp].name}`, hint: keys, buttons: [{ a: "bcancel", label: "Cancel", alt: true }] };
    if (b.till) return { label: "Till a garden square", hint: "Choose an open square of grass.", buttons: [{ a: "bcancel", label: "Cancel", alt: true }] };
    if (b.brush) return { label: b.brush.kind ? C.ground[b.brush.kind].name : "Clearing ground", hint: "Drag over the grass to lay it. Esc to stop.", buttons: [{ a: "bcancel", label: "Stop", alt: true }] };
    if (this.working) return { label: "Working…", buttons: [] };
    return { label: "Build mode", hint: "Click something to select it.", buttons: [{ a: "build", label: "Done", key: "B" }] };
  },

  /** Extra drawing on the 2D overlay: grid dots, work progress. */
  drawBuildUI(ctx) {
    const v = this.v3, ptr = this.pointer, z = this.zoom3d;
    if (this.snap && ptr && (this.placing || this.build?.moving || this.build?.plan)) {
      const [cx, cy] = this.snapXY(ptr.x, ptr.y);
      ctx.fillStyle = "rgba(255,246,223,.55)";
      for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
        const x = cx + i * GRID, y = cy + j * GRID, f = 1 - Math.hypot(i, j) / 6;
        if (f <= 0) continue;
        const q = v.project(x, 0.5, y);
        ctx.globalAlpha = f; ctx.beginPath(); ctx.arc(q.x, q.y, 1.6 * Math.min(1.6, z), 0, 7); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    if (this.working) {
      const m = this.meState, q = v.project(m.x, 100, m.y), p = Math.min(1, this.working.t / this.working.dur);
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(22,40,46,.55)"; ctx.beginPath(); ctx.arc(q.x, q.y, 13, 0, 7); ctx.stroke();
      ctx.strokeStyle = "#e9c77f"; ctx.beginPath(); ctx.arc(q.x, q.y, 13, -Math.PI / 2, -Math.PI / 2 + p * Math.PI * 2); ctx.stroke();
    }
  },

  // ------------------------------------------------------------------ HUD actions; true when handled
  async buildAction(a, d) {
    switch (a) {
      case "build": this.toggleBuild(); return true;
      case "btab": if (this.build) { this.build.tab = d.tab; this.build.sel = null; this.build.brush = null; this.build.till = false; } this.hud.open("build", d.tab); return true;
      case "bplace": this.startPlacing(d.item); return true;
      case "bplan": this.startPlan(d.bp); return true;
      case "bbrush": this.build.brush = { kind: Number(d.kind), size: this.build.brush?.size || 2 }; this.hud.renderPanel(true); return true;
      case "btill":
        this.build.brush = null;
        this.build.sel = null;
        this.build.till = true;
        this.hud.close();
        return true;
      case "bsize": if (this.build.brush) this.build.brush.size = Number(d.size); else this.build.brushSize = Number(d.size); this.hud.renderPanel(true); return true;
      case "bsnap": this.snap = !this.snap; this.hud.renderPanel(true); return true;
      case "bcancel": this.buildKey("escape", {}); return true;
      case "bsel": this.select(d.skind, d.id); return true;
      case "bdesel": this.deselect(); return true;
      case "bmove": this.startMove(d.pid); this.hud.close(); return true;
      case "bturn": await this.turnSel(Number(d.dir)); this.hud.renderPanel(true); return true;
      case "bpickup": await this.pickupSel(); return true;
      case "work": this.startWork(d.sid); return true;
      case "rest": {
        const r = await this.send("g_rest", { pid: d.pid });
        if (r) {
          this.audio.bond();
          this.hud.banner("Rested", `${r.result.tier} room`, `You'll learn ${Math.round(r.result.bonus * 100)}% faster for the rest of today.${r.result.tier === "Bare" ? " A cosier room rests you better." : ""}`);
        }
        return true;
      }
      case "siteopen": this.hud.open("site", d.sid); return true;
      case "confirm": this.hud.confirming = d.what; this.hud.renderPanel(true); return true;
      case "layoutSave": {
        const input = this.hud.el.panel.querySelector('[data-ref="layoutName"]');
        const name = (input?.value || "").trim();
        if (!name) { this.hud.notice("Give the layout a name first."); input?.focus(); return true; }
        const r = await this.send("g_layout_save", { name });
        if (r) { input.value = ""; input.blur(); this.hud.notice(`Saved “${name}” (${r.result.count} things).`); this.audio.pickup(); }
        this.hud.renderPanel(true);
        return true;
      }
      default: return false;
    }
  },
};
