// Starstead household app: responsibilities, the play gate, family chronicle and settings.
import { api } from "./api.js";
import * as D from "./game/draw.js";
import { Game } from "./game/game.js";
import { AvatarPreview, PREVIEW_ANIMATIONS, PREVIEW_EXPRESSIONS, PREVIEW_LIGHTING, paintPortrait } from "./game/avatar_preview.js";
import { isometricDirection, onColonistAssetsReady } from "./game/colonist.js";

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const mmss = (s) => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
const timeOf = (ts) => new Date(ts * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const dayLabel = (ts) => {
  const d = new Date(ts * 1000), now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Today";
  if (d.toDateString() === y.toDateString()) return "Yesterday";
  return d.toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
};
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
// earned extras the colonist wears, so a locked one can be tried on in the Me page preview
// (the glowmoth flies alongside in the game, so the preview has nothing to show for it)
const TRY_ON = new Set(["scarf", "hat", "glowmoth"]);
// her makeup, chosen part by part, and the face choices that bring the preview in close
const MAKEUP_PARTS = [["eyeshadow", "Eyeshadow"], ["eyeliner", "Eyeliner"], ["blush", "Blush"], ["lipstick", "Lipstick"]];
const FACE_STYLES = new Set([...MAKEUP_PARTS.map(([key]) => key), "facial_hair", "face_preset", "scar"]);

const ICON = {
  today: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
  family: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/></svg>',
  chronicle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/></svg>',
  me: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/></svg>',
  manage: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  hourglass: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 3h10M7 21h10M8 3c0 5 8 5 8 9s-8 4-8 9M16 3c0 5-8 5-8 9s8 4 8 9"/></svg>',
  bang: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 6v8M12 18v.5"/></svg>',
  dash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M7 12h10"/></svg>',
};

class App {
  constructor() {
    this.root = $("#app");
    this.page = localStorage.getItem("starstead.page") || "today";
    this.manageTab = "tasks";
    this.filter = "all";
    this.expanded = new Set();
    this.game = null;
    this.avatarAngle = -35;
    this.avatarMotion = "idle";
    this._bindStageDrag();
    this.root.addEventListener("click", (e) => this.onClick(e));
    document.addEventListener("click", (e) => { if (e.target.closest("#modal-root")) this.onClick(e); });
    this.root.addEventListener("change", (e) => this.onChange(e));
    this.root.addEventListener("input", (e) => this.onInput(e.target));
    setInterval(() => this.tick(), 1000);
    setInterval(() => {
      if (!this.game?.running && this.state?.me && !document.hidden && !$("#modal-root").children.length && !this.root.querySelector(".creator :focus")) this.refresh();
    }, 15000);
    document.addEventListener("visibilitychange", () => { if (!document.hidden && !this.game?.running) this.refresh(); });
    onColonistAssetsReady(() => this.paint());
    this.refresh();
  }

  async refresh() {
    try {
      this.setState(await api.state());
      this.render();
    } catch (e) {
      this.root.innerHTML = `<div class="auth"><div class="auth-card"><h1>Starstead</h1><p class="lead">${esc(e.message)}</p><button class="btn primary" data-act="reload">Try again</button></div></div>`;
    }
  }

  setState(state) {
    if (state.me?.id !== this.state?.me?.id) this.draft = this.tryOn = null;
    this.state = state;
  }

  async act(op, data = {}, msg) {
    try {
      const r = await api.act(op, data);
      if (r.state) this.setState(r.state);
      if (r.logout) this.setState(await api.state());
      this.render();
      if (msg) toast(msg);
      return r;
    } catch (e) {
      toast(e.message, true);
      if (e.status === 401 || (op === "appearance" && e.status === 409)) this.refresh();
      return null;
    }
  }

  go(page) { this.page = page; this.tryOn = null; localStorage.setItem("starstead.page", page); this.render(); window.scrollTo(0, 0); }

  // ===================================================================== render
  render() {
    const s = this.state;
    if (!s) return;
    if (s.setup) return this.renderSetup();
    if (s.login) return this.renderLogin();
    const admin = s.me.role === "admin";
    if (this.page === "manage" && !admin) this.page = "today";
    const approvals = s.approvals.length;
    const proposals = s.templates.filter((t) => t.status === "proposed").length;
    const nav = [["today", "Today"], ["family", "Family", approvals], ["chronicle", "Chronicle"], ["me", "Me"]];
    if (admin) nav.push(["manage", "Manage", proposals]);
    const navHtml = (cls) => nav.map(([k, label, badge]) => `<button class="${cls} ${this.page === k ? "on" : ""}" data-go="${k}">${ICON[k]}<span>${label}</span>${badge ? `<span class="badge">${badge}</span>` : ""}</button>`).join("");
    const page = this[`page_${this.page}`]();
    this.root.innerHTML = `
      <div class="shell">
        <aside class="side">
          <div class="brand"><div class="brand-star">✦</div><div><b>Starstead</b><small>${esc(s.household.name)}</small></div></div>
          ${navHtml("nav-btn")}
          <div class="side-foot">
            <div class="side-me">${this.avatar(s.me, "")}<div><b>${esc(s.me.name)}</b><br>${s.me.role === "admin" ? "Administrator" : "Colonist"}</div></div>
            <button class="btn small ghost" style="color:var(--cream);padding:0" data-act="logout">Switch profile</button>
            <div style="margin-top:8px;opacity:.6">v${esc(s.version)} · household day ${esc(s.household.day)}</div>
          </div>
        </aside>
        <main class="main">
          <div class="mobile-top"><div class="brand"><div class="brand-star">✦</div><b>Starstead</b></div>
            <button class="btn small" data-act="logout">${this.avatar(s.me, "")}<span>${esc(s.me.name)}</span></button></div>
          ${page}
        </main>
        <nav class="tabbar">${navHtml("")}</nav>
      </div>`;
    this.paint();
  }

  avatar(m, cls = "") {
    const look = (m.appearance || m.player?.appearance || {});
    return `<span class="avatar ${cls}"><canvas width="96" height="96" data-look='${esc(JSON.stringify(look))}'></canvas></span>`;
  }

  paint() {
    document.querySelectorAll("canvas[data-look]").forEach((c) => {
      try { const look = JSON.parse(c.dataset.look); if (!paintPortrait(c, look)) D.portrait(c, look); } catch (e) {}
    });
    const fig = $("#figure");
    if (fig) {
      if (this.avatarPreview === undefined) {
        try { this.avatarPreview = new AvatarPreview(); }
        catch { this.avatarPreview = null; }
      }
      if (this.avatarPreview) fig.replaceWith(this.avatarPreview.canvas);
      this.drawAvatar();
    }
  }

  _bindStageDrag() {
    let dragX = null, startAngle = 0;
    this.root.addEventListener("pointerdown", (e) => {
      const stage = e.target.closest(".creator-stage");
      if (!stage) return;
      dragX = e.clientX;
      startAngle = this.avatarAngle ?? -45;
      stage.setPointerCapture?.(e.pointerId);
      stage.classList.add("dragging");
    });
    this.root.addEventListener("pointermove", (e) => {
      if (dragX === null) return;
      let next = startAngle + (e.clientX - dragX) * 0.85;
      while (next > 180) next -= 360;
      while (next < -180) next += 360;
      this.avatarAngle = Math.round(next);
      const slider = this.root.querySelector("[data-preview-angle]");
      if (slider) slider.value = String(this.avatarAngle);
      this._syncCornerButtons();
      this.drawAvatar();
    });
    const stop = () => {
      if (dragX === null) return;
      dragX = null;
      this.root.querySelector(".creator-stage.dragging")?.classList.remove("dragging");
    };
    this.root.addEventListener("pointerup", stop);
    this.root.addEventListener("pointercancel", stop);
  }

  _syncCornerButtons() {
    const ang = this.avatarAngle ?? -45;
    const activeQuad = isometricDirection(ang * Math.PI / 180);
    const snapQuad = { "-45": "SE", "45": "SW", "135": "NW", "-135": "NE" };
    for (const btn of this.root.querySelectorAll("[data-preview-snap]")) {
      const on = snapQuad[btn.dataset.previewSnap] === activeQuad;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-pressed", String(on));
    }
  }

  drawAvatar() {
    const saved = this.draft || this.state.me.player.appearance;
    const look = this.tryOn ? { ...saved, cosmetic: this.tryOn } : saved;
    const angle = this.avatarAngle ?? -45;
    const motion = this.avatarMotion || "idle";
    const exprPreview = this.avatarExprPreview || "";
    const light = this.avatarLighting || "daylight";
    if (this.avatarPreview) this.avatarPreview.draw(look, angle, this.avatarCloseup, motion, exprPreview, light);
    else D.figure($("#figure"), look, 0, { angle, closeup: this.avatarCloseup });
  }

  setAvatarChoice(key, value) {
    this.draft = { ...(this.draft || this.state.me.player.appearance), [key]: value };
    $('[data-act="saveLook"]').disabled = !!this.savingLook;
  }

  // ------------------------------------------------------------------ setup & login
  renderSetup() {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
    this.root.innerHTML = `<div class="auth"><form class="auth-card" data-form="setup">
      <div class="brand"><div class="brand-star">✦</div><div><b style="color:var(--petrol)">Starstead</b></div></div>
      <h1>Welcome, settler.</h1>
      <p class="lead">Real responsibilities unlock a shared alien homestead to restore, explore and fill with friends. Let's set up your household.</p>
      <label class="field"><span>Household name</span><input class="input" name="household" required maxlength="60" placeholder="The Far Frontier"></label>
      <label class="field"><span>Your name</span><input class="input" name="name" required maxlength="40" autocomplete="name"></label>
      <label class="field"><span>Your PIN</span><input class="input" name="pin" required inputmode="numeric" pattern="[0-9]{4,8}" maxlength="8" placeholder="4 to 8 digits"><small>You'll be the administrator. Each family member gets their own profile and PIN.</small></label>
      <input type="hidden" name="tz" value="${esc(tz)}">
      <p class="muted small">Time zone: ${esc(tz)}. Days reset at 4 AM; you can change this later.</p>
      <button class="btn primary big" style="width:100%">Begin our adventure</button>
    </form></div>`;
  }

  renderLogin() {
    const s = this.state;
    if (this.pinFor) {
      const m = s.members.find((x) => x.id === this.pinFor);
      const dots = Array.from({ length: Math.max(4, (this.pin || "").length) }, (_, i) => `<i class="${i < (this.pin || "").length ? "on" : ""}"></i>`).join("");
      this.root.innerHTML = `<div class="auth"><div class="auth-card" style="text-align:center">
        <div style="display:flex;justify-content:center">${this.avatar(m, "xl")}</div>
        <h1 style="margin-top:10px">Hi, ${esc(m.name)}</h1><p class="lead" style="margin-bottom:4px">Enter your PIN</p>
        <div class="pin-dots ${this.pinShake ? "shake" : ""}">${dots}</div>
        <div class="pinpad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button data-pin="${n}">${n}</button>`).join("")}<button data-pin="back" aria-label="Back">⌫</button><button data-pin="0">0</button><button data-pin="ok" style="background:var(--petrol);color:var(--cream)" aria-label="Sign in">→</button></div>
        <button class="btn ghost small" style="margin-top:14px" data-act="pinback">Not ${esc(m.name)}?</button>
      </div></div>`;
      this.pinShake = false;
      this.paint();
      this.pinKeys = this.pinKeys || ((e) => {
        if (!this.pinFor) return;
        if (/^[0-9]$/.test(e.key)) this.pinPress(e.key);
        else if (e.key === "Backspace") this.pinPress("back");
        else if (e.key === "Enter") this.pinPress("ok");
      });
      window.removeEventListener("keydown", this.pinKeys);
      window.addEventListener("keydown", this.pinKeys);
      return;
    }
    this.root.innerHTML = `<div class="auth"><div class="auth-card">
      <div class="brand"><div class="brand-star">✦</div><div><b style="color:var(--petrol)">Starstead</b></div></div>
      <h1>${esc(s.household.name)}</h1><p class="lead">Who's here?</p>
      <div class="who-grid">${s.members.map((m) => `<button class="who" data-who="${m.id}">${this.avatar(m)}${esc(m.name)}</button>`).join("")}</div>
    </div></div>`;
    this.paint();
  }

  async pinPress(k) {
    if (k === "back") this.pin = (this.pin || "").slice(0, -1);
    else if (k === "ok") {
      const pin = this.pin || "";
      if (pin.length < 4) return;
      try {
        const r = await api.act("login", { member_id: this.pinFor, pin });
        this.pinFor = null; this.pin = "";
        window.removeEventListener("keydown", this.pinKeys);
        this.setState(r.state);
        this.page = "today";
        this.render();
        return;
      } catch (e) { this.pin = ""; this.pinShake = true; toast(e.message, true); }
    } else if ((this.pin || "").length < 8) this.pin = (this.pin || "") + k;
    this.renderLogin();
  }

  // ------------------------------------------------------------------ Today
  page_today() {
    const s = this.state, me = s.me;
    const mine = s.today.filter((o) => o.assignee === me.id);
    const required = mine.filter((o) => o.kind === "required");
    const optional = mine.filter((o) => o.kind === "optional");
    const personal = mine.filter((o) => o.kind === "personal");
    const grabs = s.today.filter((o) => o.assignee === 0);
    const doneReq = required.filter((o) => o.active && ["done", "approved", "excused"].includes(o.status)).length;
    const activeReq = required.filter((o) => o.active).length;
    const hour = new Date().getHours();
    const greet = hour < 5 ? "Still up" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
    const guide = !me.player.guideHidden ? this.guideCard() : "";
    return `
      <div class="page-head"><div><div class="eyebrow">${esc(s.household.name)} · ${new Date().toLocaleDateString([], { weekday: "long", month: "long", day: "numeric" })}</div>
        <h1>${greet}, ${esc(me.name)}.</h1><p>Take care of home. Then go see how the homestead is doing.</p></div></div>
      <div class="grid-2">
        <div class="stack">
          ${this.playCard()}
          <section class="card">
            <div class="card-head"><h2>Your responsibilities</h2><button class="btn small" data-act="propose">Suggest a task</button></div>
            ${required.length ? `<div class="task-group-title"><h3>Required</h3><span class="muted small">${doneReq} of ${activeReq} done${required.length > activeReq ? ` · ${required.length - activeReq} later today` : ""}</span></div>
              <div class="progress"><i style="width:${activeReq ? (doneReq / activeReq) * 100 : 100}%"></i></div>
              ${required.map((o) => this.taskRow(o)).join("")}` : `<p class="empty">Nothing required of you today.${s.access.resting ? " It's a rest day." : ""}</p>`}
            ${optional.length ? `<div class="task-group-title" style="margin-top:16px"><h3>Extra credit</h3><span class="muted small">Earn more play time</span></div>${optional.map((o) => this.taskRow(o)).join("")}` : ""}
            ${grabs.length ? `<div class="task-group-title" style="margin-top:16px"><h3>Up for grabs</h3><span class="muted small">Anyone can claim these</span></div>${grabs.map((o) => this.taskRow(o)).join("")}` : ""}
            <div class="task-group-title" style="margin-top:16px"><h3>Personal</h3><button class="btn tiny" data-act="personal">+ Personal task</button></div>
            ${personal.length ? personal.map((o) => this.taskRow(o)).join("") : `<p class="muted small" style="margin:4px 0 0">Your own things to keep track of. No minutes, and private unless you share them.</p>`}
          </section>
          ${this.goalsCard()}
        </div>
        <div class="stack">
          ${this.sessionCard()}
          ${guide}
          ${s.approvals.length ? this.approvalsCard() : ""}
          ${this.familyCard()}
          ${this.recentCard()}
        </div>
      </div>`;
  }

  // ------------------------------------------------------------------ family sessions
  sessionCard() {
    const s = this.state, fs = s.session, me = s.me;
    if (!fs) return `<section class="card"><div class="card-head"><h2>Family session</h2><button class="btn small" data-act="sessionNew">Start one</button></div>
      <p class="muted small" style="margin:0">Work together against a countdown with a shared checklist.${s.household.settings.session_bonus ? ` If the family gets everything done, everyone who helped earns ${s.household.settings.session_bonus} bonus minutes.` : ""}</p></section>`;
    const joined = fs.joined.includes(me.id);
    const done = fs.items.filter((i) => i.done_by).length;
    const who = fs.joined.map((id) => s.members.find((m) => m.id === id)).filter(Boolean);
    return `<section class="card session-card"><div class="card-head"><div><h2>${esc(fs.title)}</h2><span class="sub">${done} of ${fs.items.length} done${fs.bonus ? ` · +${fs.bonus} min each if you finish` : ""}</span></div>
      <div class="session-time" data-session-left>${mmss(fs.left)}</div></div>
      <div class="session-items">${fs.items.map((it, i) => { const by = s.members.find((m) => m.id === it.done_by);
        return `<label class="${it.done_by ? "done" : ""}"><input type="checkbox" data-stick="${i}" ${it.done_by ? "checked" : ""}> <span style="flex:1">${esc(it.text)}</span>${by ? `<span class="muted small">${esc(by.name)}</span>` : ""}</label>`; }).join("")}</div>
      <div class="row" style="gap:8px;align-items:center">${who.map((m) => this.avatar(m, "")).join("")}
        ${joined ? "" : `<button class="btn small primary" data-act="sessionJoin">Join in</button>`}
        ${fs.by === me.id || me.role === "admin" ? `<button class="btn small ghost" data-act="sessionEnd" style="margin-left:auto">End</button>` : ""}</div></section>`;
  }

  sessionEditor() {
    this.modal(`<h2>Start a family session</h2>
      <label class="field"><span>What are you doing together?</span><input class="input" name="title" maxlength="60" required placeholder="Saturday tidy-up"></label>
      <label class="field"><span>Time</span><select class="input" name="minutes">${[10, 15, 20, 30, 45, 60].map((m) => `<option value="${m}" ${m === 20 ? "selected" : ""}>${m} minutes</option>`).join("")}</select></label>
      <label class="field"><span>Checklist (one per line)</span><textarea class="input" name="items" rows="5" required placeholder="Dishes\nWipe counters\nSweep the floor"></textarea></label>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Start</button></div>`,
    async (f) => {
      const fd = new FormData(f);
      return !!(await this.act("session_start", { title: fd.get("title"), minutes: Number(fd.get("minutes")), items: String(fd.get("items")).split("\n") }, "Session started. Go!"));
    });
    $("#modal-root").querySelector("[data-close]").addEventListener("click", () => this.closeModal());
  }

  // ------------------------------------------------------------------ personal tasks and goals
  personalEditor() {
    this.modal(`<h2>Personal task</h2>
      <label class="field"><span>Task</span><input class="input" name="title" maxlength="80" required placeholder="Practise piano"></label>
      <label class="field"><span>When</span><select class="input" name="when"><option value="daily">Every day</option><option value="once">Just today</option></select></label>
      <div class="toggle"><div><b>Keep it private</b><small>Only you will see it. Administrators can't either.</small></div><label class="switch"><input type="checkbox" name="private" checked><i></i></label></div>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Add</button></div>`,
    async (f) => {
      const fd = new FormData(f);
      return !!(await this.act("task_save", { title: fd.get("title"), kind: "personal", private: fd.get("private") === "on",
        schedule: fd.get("when") === "once" ? { type: "once", date: this.state.household.day } : { type: "daily" }, assign: { mode: "members", ids: [this.state.me.id] } }, "Added."));
    });
    $("#modal-root").querySelector("[data-close]").addEventListener("click", () => this.closeModal());
  }

  goalsCard() {
    const s = this.state, mine = s.goals.filter((g) => g.owner === s.me.id && !g.done);
    const doneRecently = s.goals.filter((g) => g.owner === s.me.id && g.done).slice(-3);
    return `<section class="card"><div class="card-head"><h2>Goals</h2><button class="btn small" data-act="goalNew">+ Goal</button></div>
      ${mine.length ? mine.map((g) => this.goalRow(g, true)).join("") : `<p class="muted small" style="margin:0">Set something you're working toward, in real life or in the game, and count your way there.</p>`}
      ${doneRecently.length ? `<div class="muted small" style="margin-top:8px">Reached: ${doneRecently.map((g) => esc(g.title)).join(" · ")}</div>` : ""}</section>`;
  }

  goalRow(g, own) {
    return `<div class="goal"><div><b style="font-weight:600">${esc(g.title)}</b> <span class="muted small">${g.progress} / ${g.target}${g.private ? " · private" : ""}</span></div>
      ${own ? `<div class="row" style="gap:6px"><button class="btn tiny" data-act="goalStep" data-id="${g.id}" data-delta="-1">−</button><button class="btn tiny primary" data-act="goalStep" data-id="${g.id}" data-delta="1">+1</button><button class="btn tiny ghost" data-act="goalRemove" data-id="${g.id}">×</button></div>` : `<span class="muted small">${g.done ? "Reached!" : ""}</span>`}
      <div class="bar"><i style="width:${Math.round((g.progress / g.target) * 100)}%"></i></div></div>`;
  }

  goalEditor() {
    this.modal(`<h2>New goal</h2>
      <label class="field"><span>Goal</span><input class="input" name="title" maxlength="80" required placeholder="Read 5 books this month"></label>
      <label class="field"><span>Steps to get there</span><input class="input" type="number" name="target" min="1" max="999" value="5"></label>
      <div class="toggle"><div><b>Keep it private</b><small>Otherwise the family can cheer you on.</small></div><label class="switch"><input type="checkbox" name="private"><i></i></label></div>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Add</button></div>`,
    async (f) => {
      const fd = new FormData(f);
      return !!(await this.act("goal_add", { title: fd.get("title"), target: Number(fd.get("target")), private: fd.get("private") === "on" }, "Goal set."));
    });
    $("#modal-root").querySelector("[data-close]").addEventListener("click", () => this.closeModal());
  }

  // ------------------------------------------------------------------ noticeboard
  plansCard() {
    const s = this.state, admin = s.me.role === "admin";
    return `<section class="card" style="margin-top:18px"><div class="card-head"><h2>Building plans</h2></div>
      ${s.plans.map((p) => `<div class="list-row"><div><b>${esc(p.name)}</b><div class="muted small">Planned by ${esc(this.nameOf(p.owner))} · ${admin ? "waiting for your approval" : "waiting for an administrator"}</div></div>
        ${admin ? `<div class="row" style="gap:6px"><button class="btn tiny primary" data-act="planYes" data-id="${p.id}">Approve</button><button class="btn tiny" data-act="planNo" data-id="${p.id}">Set aside</button></div>` : ""}</div>`).join("")}</section>`;
  }

  boardCard() {
    const s = this.state, me = s.me;
    const name = (id) => s.members.find((m) => m.id === id)?.name || "Someone";
    const rows = s.posts.map((p) => {
      const author = s.members.find((m) => m.id === p.by);
      const yes = Object.values(p.votes).filter((v) => v === "yes").length, no = Object.values(p.votes).filter((v) => v === "no").length;
      const mine = p.votes[String(me.id)];
      const vote = p.kind === "proposal" ? `<div class="vote-row"><span class="pill ${p.closed ? (p.outcome === "adopted" ? "" : "grey") : "brass"}">${p.closed ? (p.outcome === "adopted" ? "Adopted" : "Set aside") : "Project proposal"}</span>
        ${p.closed ? `<span class="muted small">${yes} for · ${no} against</span>` : `<button class="btn tiny ${mine === "yes" ? "primary" : ""}" data-act="vote" data-id="${p.id}" data-choice="${mine === "yes" ? "" : "yes"}">👍 ${yes}</button><button class="btn tiny ${mine === "no" ? "primary" : ""}" data-act="vote" data-id="${p.id}" data-choice="${mine === "no" ? "" : "no"}">👎 ${no}</button>
          ${p.by === me.id || me.role === "admin" ? `<button class="btn tiny ghost" data-act="closePost" data-id="${p.id}">Close vote</button>` : ""}`}</div>` : "";
      const open = this.openPosts?.has(p.id);
      return `<div class="post"><div class="post-head">${author ? this.avatar(author, "") : ""}<b>${esc(name(p.by))}</b><span class="muted small">${dayLabel(p.ts)} ${timeOf(p.ts)}</span>
          ${p.by === me.id || me.role === "admin" ? `<button class="btn tiny ghost" data-act="delPost" data-id="${p.id}" style="margin-left:auto">Remove</button>` : ""}</div>
        <div class="post-text">${esc(p.text)}</div>${vote}
        <div class="replies">${(open ? p.replies : p.replies.slice(-2)).map((r) => `<div><b>${esc(name(r.by))}</b> ${esc(r.text)}</div>`).join("")}
          ${p.replies.length > 2 && !open ? `<button class="btn tiny ghost" data-act="openPost" data-id="${p.id}">Show all ${p.replies.length} replies</button>` : ""}
          <form class="row" data-reply="${p.id}" style="gap:6px"><input class="input" name="text" maxlength="300" placeholder="Reply…" style="padding:6px 10px"><button class="btn tiny">Send</button></form></div></div>`;
    }).join("");
    return `<section class="card"><div class="card-head"><h2>Noticeboard</h2></div>
      <form data-board class="stack" style="gap:8px"><textarea class="input" name="text" rows="2" maxlength="500" placeholder="Leave a note for the family, or propose a project…"></textarea>
        <div class="row" style="gap:10px;align-items:center"><label class="row" style="gap:6px;align-items:center"><input type="checkbox" name="proposal"> Ask the family to vote</label><button class="btn small primary" style="margin-left:auto">Post</button></div></form>
      ${rows || `<p class="empty">Nothing posted yet.</p>`}</section>`;
  }

  guideCard() {
    const s = this.state, p = s.me.player, found = s.worldFound || {};
    const steps = [
      ["Make your character", !!p.background || p.appearance?.jacket !== "#c9764a", "me"],
      ["Unlock play time", s.access.state !== "blocked", null],
      ["Sweep the solar panels clean", !!s.worldObjects?.solar?.powered, null],
      ["Walk to the Fernwild", (p.visited || []).includes("fernwild"), null],
      ["Watch a wild sailback quietly", !!p.seen?.sailback, null],
    ];
    return `<section class="card"><div class="card-head"><h2>First steps</h2><button class="btn tiny ghost" data-act="hideguide">Hide</button></div>
      ${steps.map(([t, done, go]) => `<div class="toggle"><div><b style="${done ? "color:var(--ink-3);text-decoration:line-through" : ""}">${esc(t)}</b></div>${done ? `<span class="pill">Done</span>` : go ? `<button class="btn tiny" data-go="${go}">Open</button>` : ""}</div>`).join("")}
      <p class="muted small" style="margin:8px 0 0">All optional. Play at your own pace.</p></section>`;
  }

  playCard() {
    const a = this.state.access;
    const resting = a.resting ? `<span class="pill brass">Rest day</span>` : "";
    let status, title, text, meter = "", btn;
    const next = a.nextGate ? ` Free Play lasts until ${timeOf(a.nextGate)}, when another task begins.` : "";
    const cap = a.capLeft != null ? ` · ${Math.ceil(a.capLeft / 60)} min left today` : "";
    if (a.state === "free") {
      status = "✦ Free Play unlocked"; title = "The homestead is waiting.";
      text = "Everything required is done. Explore, restore and build until the daily reset." + next;
      btn = `<button class="btn brass big" data-act="play">Enter Starstead →</button><span class="play-meta">No earned minutes needed${cap}</span>`;
    } else if (a.state === "earned") {
      const left = a.earned;
      status = "⏳ Earned play"; title = `${Math.floor(left / 60)} minute${Math.floor(left / 60) === 1 ? "" : "s"} to play`;
      text = "Finish your remaining responsibilities to unlock Free Play for the rest of the day.";
      meter = `<div class="play-meter"><i style="width:${Math.min(100, (left / 1800) * 100)}%"></i></div>`;
      btn = `<button class="btn brass big" data-act="play">Enter Starstead →</button><span class="play-meta" data-earned>${mmss(left)} earned${cap}</span>`;
    } else {
      status = "Locked for now"; title = "First, the real world.";
      text = a.reason + " Each task earns minutes; finishing every required one unlocks Free Play.";
      btn = `<button class="btn big" disabled>Enter Starstead</button>`;
    }
    return `<section class="play-card ${a.state === "blocked" ? "locked" : ""}">
      <div class="status">${status} ${resting}</div><h2>${esc(title)}</h2><p>${esc(text)}</p>${meter}<div class="play-row" style="margin-top:12px">${btn}</div></section>`;
  }

  taskRow(o) {
    const me = this.state.me;
    const claimedOther = o.assignee === 0 && o.claimedBy && o.claimedBy !== me.id;
    const unclaimed = o.assignee === 0 && !o.claimedBy;
    const st = o.status;
    const done = ["done", "approved"].includes(st);
    let check;
    if (st === "open") {
      check = `<button class="check" data-act="complete" data-id="${o.id}" aria-label="Mark done" ${!o.active || claimedOther ? "disabled" : ""}>${ICON.check}</button>`;
    } else {
      const cls = { done: "done", approved: "done", pending: "pending", disputed: "disputed", excused: "excused" }[st];
      const ic = { done: ICON.check, approved: ICON.check, pending: ICON.hourglass, disputed: ICON.bang, excused: ICON.dash }[st];
      const canUndo = (st === "done" || st === "pending") && o.doneBy === me.id;
      check = `<button class="check ${cls}" ${canUndo ? `data-act="undo" data-id="${o.id}" title="Undo"` : "disabled"}>${ic}</button>`;
    }
    const meta = [];
    if (o.timerMin) meta.push(`⏱ ${o.timerMin} min`);
    if (o.subtasks.length) meta.push(`${o.marks.length}/${o.subtasks.length} steps`);
    if (o.verify && st === "open") meta.push("needs approval");
    if (!o.active && o.activatesAt) meta.push(`<span class="pill sky">Starts ${timeOf(o.activatesAt)}</span>`);
    if (st === "pending") meta.push(`<span class="pill brass">Waiting for approval</span>`);
    if (st === "approved") meta.push(`<span class="pill">Approved</span>`);
    if (st === "disputed") meta.push(`<span class="pill rose">Questioned: ${esc(o.note)}</span>`);
    if (st === "excused") meta.push(`<span class="pill grey">Excused</span>`);
    if (done && o.doneAt) meta.push(`done ${timeOf(o.doneAt)}`);
    if (claimedOther) meta.push(`claimed by ${esc(this.nameOf(o.claimedBy))}`);
    if (o.assignMode === "rotate") meta.push("rotating");
    const hasExtra = (o.timerMin || o.subtasks.length || o.notes) && st === "open" && !claimedOther && !unclaimed;
    const open = hasExtra && (this.expanded.has(o.id) || o.timerMin > 0 || o.subtasks.length);
    let side = o.kind === "personal" ? `${o.private ? `<span class="muted small">private</span>` : ""}<button class="btn tiny ghost" data-act="removePersonal" data-id="${o.tid}" title="Stop tracking this">✕</button>` : `<span class="reward">+${o.reward} min</span>`;
    if (unclaimed && st === "open") side += `<button class="btn tiny" data-act="claim" data-id="${o.id}">Claim</button>`;
    if (o.assignee === 0 && o.claimedBy === me.id && st === "open") side += `<button class="btn tiny ghost" data-act="release" data-id="${o.id}" title="Release">✕</button>`;
    if (hasExtra && !open) side += `<button class="btn tiny ghost" data-act="expand" data-id="${o.id}" aria-label="Details">▾</button>`;
    let extra = "";
    if (open) {
      const steps = o.subtasks.map((t, i) => `<label class="subtask"><input type="checkbox" data-sub="${o.id}" data-index="${i}" ${o.marks.includes(i) ? "checked" : ""}> ${esc(t)}</label>`).join("");
      let timer = "";
      if (o.timerMin) {
        const need = o.timerMin * 60;
        timer = `<div class="timer-box"><svg class="ring" viewBox="0 0 46 46"><circle cx="23" cy="23" r="19" fill="none" stroke="#e4dfcf" stroke-width="5"/><circle data-ring="${o.id}" cx="23" cy="23" r="19" fill="none" stroke="var(--sage-d)" stroke-width="5" stroke-linecap="round" transform="rotate(-90 23 23)" stroke-dasharray="119.4" stroke-dashoffset="${119.4 * (1 - Math.min(1, o.timer.elapsed / need))}"/></svg>
          <div style="flex:1"><div class="timer-text" data-timer="${o.id}">${mmss(Math.max(0, need - o.timer.elapsed))}</div><div class="muted small">${o.timer.running ? "Running — this keeps going if you close the app" : o.timer.elapsed ? "Paused" : o.timerMode === "full" ? "Run the full timer to finish" : o.timerMode === "early" ? "You can finish early" : "Partial credit if you stop early"}</div></div>
          ${o.timer.running ? `<button class="btn small" data-act="timer" data-id="${o.id}" data-action="pause">Pause</button>` : `<button class="btn small primary" data-act="timer" data-id="${o.id}" data-action="${o.timer.elapsed ? "resume" : "start"}">${o.timer.elapsed ? "Resume" : "Start"}</button>`}</div>`;
      }
      extra = `<div class="task-extra">${o.notes ? `<div class="task-notes">${esc(o.notes)}</div>` : ""}${steps}${timer}</div>`;
    }
    return `<div class="task ${done || st === "excused" ? "is-done" : ""}">${check}<div><div class="task-title">${esc(o.title)}</div><div class="task-meta">${meta.join(" · ")}</div></div><div class="task-side">${side}</div>${extra}</div>`;
  }

  nameOf(id) { return (this.state.members.find((m) => m.id === id) || {}).name || "someone"; }

  approvalsCard() {
    const rows = this.state.approvals.map((o) => `<div class="list-row"><div><b>${esc(o.title)}</b><div class="muted small">${esc(this.nameOf(o.doneBy))} · ${o.doneAt ? timeOf(o.doneAt) : ""} · +${o.reward} min${o.status === "disputed" ? ` · <span class="pill rose">Questioned: ${esc(o.note)}</span>` : ""}</div></div>
      <div class="row" style="gap:6px"><button class="btn small primary" data-act="approve" data-id="${o.id}">Approve</button><button class="btn small" data-act="reopen" data-id="${o.id}">Reopen</button></div></div>`).join("");
    return `<section class="card"><div class="card-head"><h2>Needs your OK</h2><span class="badge">${this.state.approvals.length}</span></div>${rows}</section>`;
  }

  familyCard() {
    const s = this.state;
    const rows = s.members.map((m) => {
      const req = s.today.filter((o) => o.assignee === m.id && o.kind === "required" && o.active);
      const done = req.filter((o) => ["done", "approved", "excused"].includes(o.status)).length;
      const st = s.family[m.id];
      const chip = st ? (st.state === "free" ? `<span class="pill">Free Play</span>` : st.state === "earned" ? `<span class="pill brass">${Math.floor(st.earned / 60)} min</span>` : `<span class="pill grey">Locked</span>`) : "";
      return `<div class="member-row">${this.avatar(m)}<div><b>${esc(m.name)}</b><span class="muted small">${req.length ? `${done}/${req.length} required done` : "Nothing required"}</span></div>
        <div style="display:grid;justify-items:end;gap:4px">${chip}${req.length ? `<div class="mini-progress"><i style="width:${(done / req.length) * 100}%"></i></div>` : ""}</div></div>`;
    }).join("");
    return `<section class="card"><div class="card-head"><h2>Family today</h2><button class="btn tiny ghost" data-go="family">See all</button></div>${rows}</section>`;
  }

  recentCard() {
    const ev = this.state.events.slice(0, 6);
    return `<section class="card"><div class="card-head"><h2>Chronicle</h2><button class="btn tiny ghost" data-go="chronicle">See all</button></div>
      <div class="feed">${ev.map((e) => this.feedItem(e)).join("") || `<p class="empty">Your household's story starts here.</p>`}</div></section>`;
  }

  feedItem(e, images = false) {
    const icon = { chore: "✓", restoration: "✧", discovery: "◇", creature: "❧", craft: "⚒", dispute: "!", admin: "⚙", proposal: "✎", world: "✦" }[e.kind] || "•";
    const pics = images && (e.before || e.after) ? `<div class="ba">${e.before ? `<figure><img src="${e.before}" alt="Before"><figcaption>Before</figcaption></figure>` : ""}${e.after ? `<figure><img src="${e.after}" alt="After"><figcaption>After</figcaption></figure>` : ""}</div>` : "";
    return `<div class="feed-item"><span class="feed-dot ${e.kind}">${icon}</span><div>${esc(e.text)}<div class="feed-time">${dayLabel(e.ts)} · ${timeOf(e.ts)}</div>${pics}</div></div>`;
  }

  // ------------------------------------------------------------------ Family
  page_family() {
    const s = this.state, me = s.me;
    const cards = s.members.map((m) => {
      const occs = s.today.filter((o) => o.assignee === m.id || (o.assignee === 0 && (o.claimedBy === m.id || o.doneBy === m.id)));
      const st = s.family[m.id];
      const rows = occs.map((o) => {
        const done = ["done", "approved", "pending"].includes(o.status);
        const canQuestion = done && o.doneBy && o.doneBy !== me.id && o.status !== "pending";
        const stat = { done: "✓ Done", approved: "✓ Approved", pending: "⧗ Waiting", disputed: "! Questioned", excused: "– Excused", open: o.active ? "Open" : `Starts ${timeOf(o.activatesAt)}` }[o.status];
        return `<div class="list-row"><div><b style="font-weight:600">${esc(o.title)}</b><div class="muted small">${o.kind === "required" ? "Required" : o.kind === "personal" ? "Personal" : "Extra"} · ${stat}${o.doneAt ? ` at ${timeOf(o.doneAt)}` : ""}</div></div>
          <div class="row" style="gap:6px">${canQuestion ? `<button class="btn tiny" data-act="dispute" data-id="${o.id}">Question</button>` : ""}
          ${me.role === "admin" && o.status === "open" && o.kind !== "personal" ? `<button class="btn tiny" data-act="excuse" data-id="${o.id}">Excuse</button>` : ""}
          ${me.role === "admin" && o.status === "excused" ? `<button class="btn tiny" data-act="unexcuse" data-id="${o.id}">Un-excuse</button>` : ""}</div></div>`;
      }).join("") || `<p class="empty">No tasks today.</p>`;
      const chip = st ? (st.state === "free" ? `<span class="pill">Free Play</span>` : st.state === "earned" ? `<span class="pill brass">${Math.floor(st.earned / 60)} min earned</span>` : `<span class="pill grey">Locked</span>`) : "";
      return `<section class="card"><div class="card-head"><div style="display:flex;gap:12px;align-items:center">${this.avatar(m, "lg")}<div><h2>${esc(m.name)}</h2><span class="sub">${m.role === "admin" ? "Administrator" : "Colonist"}${st?.resting ? " · resting today" : ""}</span></div></div>${chip}</div>${rows}</section>`;
    }).join("");
    const shared = s.goals.filter((g) => g.owner !== me.id);
    const goalsHtml = shared.length ? `<section class="card"><div class="card-head"><h2>Everyone's goals</h2></div>${shared.map((g) => `<div class="muted small" style="margin-top:6px">${esc(s.members.find((m) => m.id === g.owner)?.name || "")}</div>${this.goalRow(g, false)}`).join("")}</section>` : "";
    return `<div class="page-head"><div><div class="eyebrow">${esc(s.household.name)}</div><h1>Family</h1><p>Who did what today. Anyone can question a finished task; an administrator decides.</p></div></div>
      ${s.approvals.length ? this.approvalsCard() : ""}
      ${s.plans?.length ? this.plansCard() : ""}
      <div class="grid-2" style="margin-top:18px"><div class="stack">${cards}</div><div class="stack">${this.boardCard()}${goalsHtml}</div></div>`;
  }

  // ------------------------------------------------------------------ Chronicle
  page_chronicle() {
    if (!this.chronicle) { this.loadChronicle(); }
    const ev = (this.chronicle || this.state.events).filter((e) => this.filter === "all" || (this.filter === "world" ? ["restoration", "discovery", "creature", "craft", "world"].includes(e.kind) : e.kind === this.filter));
    const groups = {};
    for (const e of ev) (groups[dayLabel(e.ts)] = groups[dayLabel(e.ts)] || []).push(e);
    const chips = [["all", "Everything"], ["chore", "Chores"], ["world", "On the planet"], ["restoration", "Restoration"], ["discovery", "Discoveries"], ["creature", "Creatures"]]
      .map(([k, l]) => `<button class="chip ${this.filter === k ? "on" : ""}" data-filter="${k}">${l}</button>`).join("");
    return `<div class="page-head"><div><div class="eyebrow">${esc(this.state.household.name)}</div><h1>Chronicle</h1><p>Your household's real history: what you did here, and what you did out there.</p></div></div>
      <div class="chips" style="margin-bottom:16px">${chips}</div>
      ${Object.entries(groups).map(([day, list]) => `<section class="card" style="margin-bottom:16px"><div class="card-head"><h2>${esc(day)}</h2></div><div class="feed">${list.map((e) => this.feedItem(e, true)).join("")}</div></section>`).join("") || `<p class="empty">Nothing here yet.</p>`}
      ${this.chronicle && this.chronicle.length >= 40 ? `<button class="btn" data-act="more">Show older</button>` : ""}`;
  }

  async loadChronicle(before) {
    try {
      const r = await api.act("events", before ? { before } : {});
      this.chronicle = before ? [...(this.chronicle || []), ...r.events] : r.events;
      if (this.page === "chronicle") this.render();
    } catch (e) { toast(e.message, true); }
  }

  // ------------------------------------------------------------------ Me
  page_me() {
    const s = this.state, me = s.me, p = me.player;
    const look = this.draft || p.appearance;
    const opts = s.appearanceOptions;
    const labels = { "field-jacket": "Field jacket", "work-vest": "Canvas vest", overshirt: "Work overshirt",
      work: "Work trousers", patched: "Patched trousers", trail: "Trail trousers", "lace-up": "Lace-up boots", riding: "Riding boots",
      soft: "Soft arch", straight: "Straight", arched: "High arch", angled: "Angled", bushy: "Bushy", fine: "Fine",
      "soft-rose": "Soft rose", "short-beard": "Short beard", "full-beard": "Full beard", round: "Round wire", horn: "Horn-rimmed", halfrim: "Half-rim", cheeks: "Nose and cheeks", sunkissed: "Sun-kissed", laugh: "Laugh lines", seasoned: "Seasoned", calm: "Calm", warm: "Warm smile", bright: "Bright grin", focused: "Focused", wry: "Wry smirk", relaxed: "Relaxed", confident: "Hand on hip", easygoing: "Easygoing", attentive: "Steady",
      classic: "Classic", angular: "Angular", broad: "Broad", brow: "Brow scar", cheek: "Cheek scar", chin: "Chin scar", bridge: "Nose-bridge scar" };
    const keyLabels = { face_preset: { classic: "Classic", angular: "Angular", soft: "Soft oval", broad: "Broad" } };
    const colors = { skin: ["Fair", "Warm light", "Tan", "Brown", "Deep brown"],
      hair: ["Black", "Brown", "Auburn", "Blond", "Silver", "Slate"], jacket: ["Rust", "Teal", "Moss", "Heather", "Ochre", "Brick", "Indigo", "Sand"],
      iris: ["Brown", "Dark brown", "Hazel", "Green", "Blue", "Grey"] };
    // an option the server doesn't offer (one still running older code) is left out, not an error
    const sw = (key, label) => !opts[key] ? "" : `<div class="label">${label}</div><div class="swatches" role="group" aria-label="${label}">${opts[key].map((color, i) =>
      `<button type="button" class="swatch ${look[key] === color ? "on" : ""}" style="background:${color}" data-look="${key}" data-val="${color}" aria-pressed="${look[key] === color}" aria-label="${label} ${colors[key][i]}"></button>`).join("")}</div>`;
    const choice = (key, label) => !opts[key] ? "" : `<label class="field"><span>${label}</span><select class="input" data-look-choice="${key}">
      ${opts[key].map((value) => `<option value="${value}" ${value === look[key] ? "selected" : ""}>${keyLabels[key]?.[value] || labels[value] || (value[0].toUpperCase() + value.slice(1).replaceAll("-", " "))}</option>`).join("")}</select></label>`;
    const BODY = ["height", "build", "shoulders", "hips"];
    const range = ([key, label]) => `<label class="avatar-range"><span>${label}</span>
      <input type="range" min="0" max="100" value="${look[key] ?? 50}" data-look-range="${key}"><output>${look[key] ?? 50}</output></label>`;
    const sliders = Object.entries(s.appearanceSliders);
    const bodySliders = sliders.filter(([key]) => BODY.includes(key)).map(range).join("");
    const faceSliders = sliders.filter(([key]) => !BODY.includes(key)).map(range).join("");
    const faceStyle = look.gender === "female"
      ? MAKEUP_PARTS.map(([key, label]) => choice(key, label)).join("") : choice("facial_hair", "Facial hair");
    const cosmetics = [{ id: "", name: "None", needs: 0 }, { id: "scarf", name: "Starlight scarf", needs: 1 }, { id: "hat", name: "Wayfarer hat", needs: 3 }, { id: "glowmoth", name: "Pet glowmoth", needs: 6 }];
    const done = me.optionalDone;
    const skillNames = { restoration: "Restoration", foraging: "Foraging", crafting: "Crafting", husbandry: "Husbandry", exploration: "Exploration" };
    const skills = Object.entries(skillNames).map(([k, n]) => {
      const xp = p.xp[k] || 0, L = p.levels[k] || 1, lo = 25 * L * (L - 1) / 2, hi = 25 * (L + 1) * L / 2;
      return `<div class="skill-row"><span>${n}</span><span class="skill-bar"><i style="width:${Math.min(100, ((xp - lo) / (hi - lo)) * 100)}%"></i></span><b>Lv ${L}</b></div>`;
    }).join("");
    const backgrounds = { restorer: ["Restorer", "You grew up fixing what others threw away."], naturalist: ["Naturalist", "Field notebooks, muddy boots and patience."], engineer: ["Engineer", "Every machine is a puzzle that wants solving."], forager: ["Forager", "You know which fruit is sweet and which bites back."] };
    return `<div class="page-head"><div><div class="eyebrow">Your colonist</div><h1>${esc(me.name)}</h1><p>${p.titles?.length ? esc(p.titles.join(" · ")) : "Titles appear as your skills grow through practice."}</p></div></div>
      <div class="grid-2 profile-grid">
        <section class="card"><div class="card-head"><h2>Appearance</h2></div>
          <div class="creator"><div class="creator-visual">
            <div class="creator-stage" title="Drag left or right to turn your colonist"><canvas id="figure" width="480" height="640" aria-label="Avatar preview"></canvas></div>
            <div class="seg creator-frame" aria-label="Preview framing">
              <button type="button" class="${this.avatarCloseup ? "" : "on"}" data-preview-frame="body" aria-pressed="${!this.avatarCloseup}">Full body</button>
              <button type="button" class="${this.avatarCloseup ? "on" : ""}" data-preview-frame="face" aria-pressed="${!!this.avatarCloseup}">Portrait</button>
            </div>
            <div class="seg creator-motion" role="group" aria-label="Quick animation preview">
              ${[["idle", "Idle"], ["walk", "Walk"], ["run", "Run"], ["sweep", "Sweep"]].map(([m, lbl]) => {
                const on = (this.avatarMotion || "idle") === m;
                return `<button type="button" class="${on ? "on" : ""}" data-preview-motion="${m}" aria-pressed="${on}">${lbl}</button>`;
              }).join("")}
            </div>
            <div class="creator-studio-row">
              <label class="creator-mini-field"><span>Action</span>
                <select class="input" data-preview-motion-select aria-label="All 14 animations">
                  ${PREVIEW_ANIMATIONS.map(([m, lbl]) => `<option value="${m}" ${(this.avatarMotion || "idle") === m ? "selected" : ""}>${lbl}</option>`).join("")}
                </select>
              </label>
              <label class="creator-mini-field"><span>Expression</span>
                <select class="input" data-preview-expression aria-label="Preview facial expression">
                  ${PREVIEW_EXPRESSIONS.map(([ex, lbl]) => `<option value="${ex}" ${(this.avatarExprPreview || "") === ex ? "selected" : ""}>${lbl}</option>`).join("")}
                </select>
              </label>
            </div>
            <div class="creator-light-bar" role="group" aria-label="Lighting preview">
              ${PREVIEW_LIGHTING.map(([lt, lbl]) => {
                const on = (this.avatarLighting || "daylight") === lt;
                return `<button type="button" class="${on ? "on" : ""}" data-preview-light="${lt}" aria-pressed="${on}">${lbl}</button>`;
              }).join("")}
            </div>
            <div class="creator-turn">
              <div class="creator-turn-head"><span>Isometric view</span>
                <div class="creator-corners" role="group" aria-label="Isometric corner views">
                  ${[[-45, "SE"], [45, "SW"], [135, "NW"], [-135, "NE"]].map(([deg, lbl]) => {
                    const on = isometricDirection((this.avatarAngle ?? -45) * Math.PI / 180) === lbl;
                    return `<button type="button" class="${on ? "on" : ""}" data-preview-snap="${deg}" aria-pressed="${on}">${lbl}</button>`;
                  }).join("")}
                </div>
              </div>
              <input type="range" min="-180" max="180" value="${this.avatarAngle ?? -45}" aria-label="Rotate preview" data-preview-angle>
            </div>
            <button class="btn small primary creator-save" data-act="saveLook" ${this.draft && !this.savingLook ? "" : "disabled"}>${this.savingLook ? "Saving…" : "Save look"}</button>
          </div><div class="creator-controls">
            <fieldset><legend>Body</legend>${choice("gender", "Gender")}${sw("skin", "Skin tone")}${choice("stance", "Stance")}${bodySliders}</fieldset>
            <fieldset><legend>Face and hair</legend>${choice("face_preset", "Facial structure")}${sw("hair", "Hair color")}${choice("style", "Hairstyle")}${sw("iris", "Eye color")}${choice("brows", "Eyebrows")}${choice("expression", "Expression")}${choice("glasses", "Glasses")}${choice("freckles", "Freckles")}${choice("scar", "Facial scar")}${choice("lines", "Character lines")}${faceStyle}${faceSliders}</fieldset>
            <fieldset><legend>Clothing</legend>${choice("top", "Top")}${sw("jacket", "Top color")}${choice("trousers", "Trousers")}${choice("boots", "Boots")}</fieldset>
            <fieldset><legend>Earned extras</legend>
            ${cosmetics.map((c) => {
              const ok = done >= c.needs, left = c.needs - done, tasks = `${left} more extra-credit task${left === 1 ? "" : "s"}`;
              // a locked piece the colonist wears can be tried on in the preview, but not saved
              const trying = !ok && this.tryOn === c.id, canTry = !ok && TRY_ON.has(c.id);
              const note = !c.needs ? "Plain and simple" : ok ? "Unlocked by extra chores" : trying ? `Just trying it on. ${tasks} to keep it.` : `${tasks} to unlock`;
              const button = ok ? `<button class="btn tiny ${look.cosmetic === c.id ? "primary" : ""}" data-look="cosmetic" data-val="${c.id}">${look.cosmetic === c.id ? "Wearing" : "Wear"}</button>`
                : canTry ? `<button type="button" class="btn tiny ${trying ? "primary" : ""}" data-try-on="${c.id}" aria-pressed="${trying}">${trying ? "Take off" : "Try on"}</button>` : "";
              return `<div class="cosmetic"><span class="lock">${ok ? (look.cosmetic === c.id ? "✦" : "○") : "🔒"}</span><div style="flex:1"><b>${esc(c.name)}</b><div class="muted small">${note}</div></div>${button}</div>`;
            }).join("")}
            </fieldset>
          </div></div></section>
        <div class="stack">
          <section class="card"><div class="card-head"><h2>Skills</h2></div>${skills}<p class="muted small" style="margin:8px 0 0">Skills grow by doing. Repeating the same easy thing teaches less and less, so try new things.</p></section>
          <section class="card"><div class="card-head"><h2>Background</h2></div>
            ${p.background ? `<p><b>${esc(backgrounds[p.background][0])}.</b> ${esc(backgrounds[p.background][1])}</p>` : `<p class="muted small" style="margin-top:0">Pick once. It gives you a head start, never a limit.</p><div class="bg-grid">${Object.entries(backgrounds).map(([k, [n, b]]) => `<button class="bg-option" data-act="background" data-key="${k}"><b>${n}</b><small>${b}</small></button>`).join("")}</div>`}
          </section>
          <section class="card"><div class="card-head"><h2>Settings</h2></div>
            <div class="toggle"><div><b>Simple panels</b><small>Hide detailed numbers in the game</small></div><label class="switch"><input type="checkbox" data-setting="simple" ${me.settings.simple ? "checked" : ""}><i></i></label></div>
            <form data-form="pin" class="row" style="margin-top:12px;align-items:flex-end"><label class="field"><span>Current PIN</span><input class="input" name="old_pin" inputmode="numeric" maxlength="8"></label><label class="field"><span>New PIN</span><input class="input" name="pin" inputmode="numeric" maxlength="8"></label><button class="btn" style="margin-bottom:14px">Change PIN</button></form>
            <button class="btn danger" data-act="logout">Sign out</button>
          </section>
        </div>
      </div>`;
  }

  // ------------------------------------------------------------------ Manage
  page_manage() {
    const s = this.state;
    const tabs = [["tasks", "Tasks"], ["people", "People"], ["household", "Household"], ["proposals", `Proposals${s.templates.filter((t) => t.status === "proposed").length ? ` (${s.templates.filter((t) => t.status === "proposed").length})` : ""}`]];
    const body = this[`manage_${this.manageTab}`]();
    return `<div class="page-head"><div><div class="eyebrow">Administrator</div><h1>Manage</h1><p>Responsibilities, rewards, people and play limits.</p></div></div>
      <div class="seg" style="margin-bottom:18px">${tabs.map(([k, l]) => `<button class="${this.manageTab === k ? "on" : ""}" data-mtab="${k}">${l}</button>`).join("")}</div>${body}`;
  }

  scheduleText(t) {
    const sc = t.schedule;
    let when = sc.type === "daily" ? "Every day" : sc.type === "weekdays" ? sc.days.map((d) => WEEK[d]).join(", ") : `Once on ${sc.date}`;
    if (t.active_from) when += ` from ${t.active_from}`;
    const who = t.assign.mode === "anyone" ? "Anyone can claim" : (t.assign.mode === "rotate" ? "Rotates: " : "") + t.assign.ids.map((i) => this.nameOf(i)).join(", ");
    return `${when} · ${who}`;
  }

  manage_tasks() {
    const list = this.state.templates.filter((t) => t.status === "active");
    const row = (t) => `<div class="list-row"><div><b>${esc(t.title)}</b> <span class="reward">+${t.reward} min</span>
      <div class="muted small">${esc(this.scheduleText(t))}${t.timer_min ? ` · ⏱ ${t.timer_min} min` : ""}${t.subtasks.length ? ` · ${t.subtasks.length} steps` : ""}${t.verify ? " · needs approval" : ""}</div></div>
      <div class="row" style="gap:6px"><button class="btn tiny" data-act="editTask" data-id="${t.id}">Edit</button><button class="btn tiny danger" data-act="archiveTask" data-id="${t.id}">Remove</button></div></div>`;
    const req = list.filter((t) => t.kind === "required"), opt = list.filter((t) => t.kind === "optional");
    return `<section class="card"><div class="card-head"><h2>Required</h2><button class="btn small primary" data-act="newTask">New task</button></div>${req.map(row).join("") || `<p class="empty">No required tasks. Everyone has Free Play.</p>`}</section>
      <section class="card" style="margin-top:18px"><div class="card-head"><h2>Extra credit & up for grabs</h2></div>${opt.map(row).join("") || `<p class="empty">Optional tasks earn extra play time and unlock exclusive extras.</p>`}</section>`;
  }

  manage_people() {
    const s = this.state;
    const rows = s.members.map((m) => {
      const st = m.settings || {};
      const bits = [m.role === "admin" ? "Administrator" : st.verifier ? "Verifier" : "Colonist", st.daily_cap ? `${st.daily_cap} min/day cap` : "No daily cap", st.quiet_start ? `quiet ${st.quiet_start}–${st.quiet_end}` : null, (st.rest_days || []).includes(s.household.day) ? "resting today" : null].filter(Boolean);
      return `<div class="list-row"><div style="display:flex;gap:12px;align-items:center">${this.avatar(m)}<div><b>${esc(m.name)}</b><div class="muted small">${esc(bits.join(" · "))}</div></div></div>
        <div class="row" style="gap:6px"><button class="btn tiny" data-act="rest" data-id="${m.id}" data-on="${(st.rest_days || []).includes(s.household.day) ? 0 : 1}">${(st.rest_days || []).includes(s.household.day) ? "End rest day" : "Rest day"}</button><button class="btn tiny" data-act="editMember" data-id="${m.id}">Edit</button></div></div>`;
    }).join("");
    return `<section class="card"><div class="card-head"><h2>People</h2><button class="btn small primary" data-act="newMember">Add person</button></div>${rows}
      <p class="muted small" style="margin:10px 0 0">A rest day excuses that person's required tasks today, so they get Free Play without losing anything.</p></section>`;
  }

  manage_household() {
    const h = this.state.household, st = h.settings;
    const tzs = [...new Set([h.tz, "America/Indiana/Indianapolis", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Phoenix", "America/Anchorage", "Pacific/Honolulu", "Europe/London", "Europe/Paris", "Asia/Tokyo", "Australia/Sydney", "UTC"])];
    const sw = (key, title, text) => `<div class="toggle"><div><b>${title}</b><small>${text}</small></div><label class="switch"><input type="checkbox" data-hset="${key}" ${st[key] ? "checked" : ""}><i></i></label></div>`;
    return `<div class="grid-2"><section class="card"><div class="card-head"><h2>Controls</h2></div>
        ${sw("paused", "Pause all gameplay", "Stops every play session now. Chores and earned minutes are kept.")}
        ${sw("vacation", "Household rest", "Vacation mode: everyone's required tasks are excused. Nothing is lost.")}
        ${sw("new_tasks_today", "New tasks count today", "When off, new required tasks start tomorrow so they don't suddenly lock today's play.")}
        ${sw("approve_builds", "Approve new buildings", "Outbuildings planned by colonists wait for an administrator before anyone brings materials.")}
      </section>
      <form class="card" data-form="household"><div class="card-head"><h2>Household</h2></div>
        <label class="field"><span>Name</span><input class="input" name="name" value="${esc(h.name)}" maxlength="60"></label>
        <div class="row"><label class="field"><span>Time zone</span><select class="input" name="tz">${tzs.map((z) => `<option ${z === h.tz ? "selected" : ""}>${z}</option>`).join("")}</select></label>
        <label class="field"><span>Day resets at</span><select class="input" name="reset_hour">${Array.from({ length: 12 }, (_, i) => `<option value="${i}" ${i === h.resetHour ? "selected" : ""}>${i === 0 ? "12" : i}:00 AM</option>`).join("")}</select></label></div>
        <label class="field"><span>Family session bonus (minutes each)</span><input class="input" type="number" name="session_bonus" min="0" max="30" value="${st.session_bonus ?? 5}"><small>Earned by everyone who helps when a family session gets everything done. 0 turns it off.</small></label>
        <button class="btn primary">Save</button></form></div>`;
  }

  manage_proposals() {
    const list = this.state.templates.filter((t) => t.status === "proposed");
    return `<section class="card"><div class="card-head"><h2>Suggested by the family</h2></div>
      ${list.map((t) => `<div class="list-row"><div><b>${esc(t.title)}</b><div class="muted small">${esc(this.nameOf(t.created_by))} suggested · ${esc(this.scheduleText(t))} · asked for ${t.reward} min</div>${t.notes ? `<div class="small">${esc(t.notes)}</div>` : ""}</div>
        <div class="row" style="gap:6px;align-items:center"><input class="input" style="width:80px;min-height:34px" type="number" min="0" max="240" value="${t.reward}" data-reward="${t.id}"><button class="btn tiny primary" data-act="acceptProp" data-id="${t.id}">Accept</button><button class="btn tiny" data-act="declineProp" data-id="${t.id}">Decline</button></div></div>`).join("") || `<p class="empty">No suggestions right now. Anyone can suggest a task from Today.</p>`}</section>`;
  }

  // ------------------------------------------------------------------ modals
  modal(html, onSubmit) {
    const root = $("#modal-root");
    root.innerHTML = `<div class="modal-back"><form class="modal">${html}</form></div>`;
    const form = root.querySelector("form");
    root.querySelector(".modal-back").addEventListener("pointerdown", (e) => { if (e.target.classList.contains("modal-back")) this.closeModal(); });
    form.addEventListener("submit", async (e) => { e.preventDefault(); const ok = await onSubmit(form); if (ok !== false) this.closeModal(); });
    form.querySelector("input,textarea")?.focus();
    this.paint();
    return form;
  }
  closeModal() { $("#modal-root").innerHTML = ""; }

  taskEditor(t, proposing = false) {
    const s = this.state;
    const isNew = !t;
    t = t || { title: "", notes: "", kind: "required", schedule: { type: "daily" }, assign: { mode: proposing ? "members" : "members", ids: proposing ? [s.me.id] : [] }, reward: 10, timer_min: 0, timer_mode: "full", subtasks: [], subtask_partial: false, verify: false, active_from: "" };
    const draft = JSON.parse(JSON.stringify(t));
    const form = this.modal(`<h2>${proposing ? "Suggest a task" : isNew ? "New task" : "Edit task"}</h2>
      <label class="field"><span>What needs doing?</span><input class="input" name="title" value="${esc(draft.title)}" required maxlength="80" placeholder="Make your bed"></label>
      <label class="field"><span>Notes</span><textarea class="input" name="notes" maxlength="400" placeholder="Optional instructions">${esc(draft.notes)}</textarea></label>
      <div class="field"><span>Type</span><div class="seg" data-seg="kind"><button type="button" data-v="required">Required</button><button type="button" data-v="optional">Extra credit</button></div><small>Finishing every required task unlocks Free Play for the day.</small></div>
      ${proposing ? "" : `<div class="field"><span>Who</span><div class="seg" data-seg="assign"><button type="button" data-v="members">Specific people</button><button type="button" data-v="rotate">Take turns</button><button type="button" data-v="anyone">Anyone can claim</button></div>
        <div class="whopick" data-who style="margin-top:8px">${s.members.map((m) => `<button type="button" data-mid="${m.id}">${this.avatar(m)}${esc(m.name)}</button>`).join("")}</div></div>`}
      <div class="field"><span>When</span><div class="seg" data-seg="sched"><button type="button" data-v="daily">Every day</button><button type="button" data-v="weekdays">Some days</button><button type="button" data-v="once">Once</button></div>
        <div class="daypick" data-days style="margin-top:8px">${WEEK.map((d, i) => `<button type="button" data-day="${i}">${d[0]}</button>`).join("")}</div>
        <input class="input" type="date" name="date" style="margin-top:8px;max-width:200px" value="${esc(draft.schedule.date || s.household.day)}"></div>
      <div class="row"><label class="field"><span>Reward (minutes)</span><input class="input" type="number" name="reward" min="0" max="240" value="${draft.reward}"></label>
        <label class="field"><span>Starts at (optional)</span><input class="input" type="time" name="active_from" value="${esc(draft.active_from)}"><small>Locks play again from this time if unfinished</small></label></div>
      <div class="row"><label class="field"><span>Timer (minutes)</span><input class="input" type="number" name="timer_min" min="0" max="240" value="${draft.timer_min}"><small>0 for none</small></label>
        <label class="field"><span>Timer rule</span><select class="input" name="timer_mode"><option value="full" ${draft.timer_mode === "full" ? "selected" : ""}>Must finish the timer</option><option value="early" ${draft.timer_mode === "early" ? "selected" : ""}>Can finish early</option><option value="partial" ${draft.timer_mode === "partial" ? "selected" : ""}>Partial credit if early</option></select></label></div>
      <label class="field"><span>Steps (one per line)</span><textarea class="input" name="subtasks" placeholder="Optional checklist">${esc(draft.subtasks.join("\n"))}</textarea></label>
      <div class="toggle"><div><b>Partial credit for steps</b><small>Award minutes for the steps finished</small></div><label class="switch"><input type="checkbox" name="subtask_partial" ${draft.subtask_partial ? "checked" : ""}><i></i></label></div>
      ${proposing ? "" : `<div class="toggle"><div><b>Needs approval</b><small>An administrator or verifier must OK it before minutes count</small></div><label class="switch"><input type="checkbox" name="verify" ${draft.verify ? "checked" : ""}><i></i></label></div>`}
      ${isNew && !proposing ? `<div class="toggle"><div><b>Starts today</b><small>Off: first appears tomorrow</small></div><label class="switch"><input type="checkbox" name="starts_today" ${s.household.settings.new_tasks_today ? "checked" : ""}><i></i></label></div>` : ""}
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${proposing ? "Send to an admin" : "Save task"}</button></div>`,
    async (f) => {
      const fd = new FormData(f);
      const data = {
        id: t?.id, title: fd.get("title"), notes: fd.get("notes"), kind: draft.kind,
        schedule: draft.schedule.type === "weekdays" ? { type: "weekdays", days: draft.schedule.days || [] } : draft.schedule.type === "once" ? { type: "once", date: fd.get("date") } : { type: "daily" },
        assign: proposing ? { mode: "members", ids: [s.me.id] } : draft.assign.mode === "anyone" ? { mode: "anyone" } : { mode: draft.assign.mode, ids: draft.assign.ids || [] },
        reward: Number(fd.get("reward") || 0), timer_min: Number(fd.get("timer_min") || 0), timer_mode: fd.get("timer_mode"),
        subtasks: String(fd.get("subtasks") || "").split("\n").map((x) => x.trim()).filter(Boolean), subtask_partial: fd.get("subtask_partial") === "on",
        verify: fd.get("verify") === "on", active_from: fd.get("active_from") || "",
      };
      if (isNew && !proposing) data.starts_today = fd.get("starts_today") === "on";
      const r = await this.act("task_save", data, proposing ? "Sent! An administrator will take a look." : "Saved.");
      return !!r;
    });
    const sync = () => {
      form.querySelectorAll("[data-seg=kind] button").forEach((b) => b.classList.toggle("on", b.dataset.v === draft.kind));
      form.querySelectorAll("[data-seg=assign] button").forEach((b) => b.classList.toggle("on", b.dataset.v === draft.assign.mode));
      form.querySelectorAll("[data-seg=sched] button").forEach((b) => b.classList.toggle("on", b.dataset.v === draft.schedule.type));
      const who = form.querySelector("[data-who]");
      if (who) { who.hidden = draft.assign.mode === "anyone"; who.querySelectorAll("button").forEach((b) => b.classList.toggle("on", (draft.assign.ids || []).includes(Number(b.dataset.mid)))); }
      form.querySelector("[data-days]").hidden = draft.schedule.type !== "weekdays";
      form.querySelectorAll("[data-days] button").forEach((b) => b.classList.toggle("on", (draft.schedule.days || []).includes(Number(b.dataset.day))));
      form.querySelector("[name=date]").hidden = draft.schedule.type !== "once";
    };
    form.addEventListener("click", (e) => {
      const b = e.target.closest("button[type=button]");
      if (!b) return;
      if (b.dataset.close !== undefined) { this.closeModal(); return; }
      const seg = b.parentElement.dataset.seg;
      if (seg === "kind") draft.kind = b.dataset.v;
      if (seg === "assign") draft.assign.mode = b.dataset.v;
      if (seg === "sched") { draft.schedule.type = b.dataset.v; if (b.dataset.v === "weekdays" && !draft.schedule.days?.length) draft.schedule.days = [0, 1, 2, 3, 4]; }
      if (b.dataset.mid) { const id = Number(b.dataset.mid); const ids = new Set(draft.assign.ids || []); ids.has(id) ? ids.delete(id) : ids.add(id); draft.assign.ids = [...ids]; }
      if (b.dataset.day) { const d = Number(b.dataset.day); const set = new Set(draft.schedule.days || []); set.has(d) ? set.delete(d) : set.add(d); draft.schedule.days = [...set].sort(); }
      sync();
    });
    sync();
  }

  memberEditor(m) {
    const isNew = !m;
    const st = m?.settings || {};
    this.modal(`<h2>${isNew ? "Add a person" : `Edit ${esc(m.name)}`}</h2>
      <div class="row"><label class="field"><span>Name</span><input class="input" name="name" required maxlength="40" value="${esc(m?.name || "")}"></label>
      <label class="field"><span>${isNew ? "PIN" : "New PIN (optional)"}</span><input class="input" name="pin" inputmode="numeric" maxlength="8" ${isNew ? "required" : ""} placeholder="4 to 8 digits"></label></div>
      <label class="field"><span>Role</span><select class="input" name="role"><option value="member">Colonist</option><option value="admin" ${m?.role === "admin" ? "selected" : ""}>Administrator</option></select></label>
      ${isNew ? "" : `<div class="row"><label class="field"><span>Daily play limit (minutes)</span><input class="input" type="number" name="daily_cap" min="0" max="600" value="${st.daily_cap || 0}"><small>0 = no limit</small></label>
        <label class="field"><span>Quiet hours from</span><input class="input" type="time" name="quiet_start" value="${esc(st.quiet_start || "")}"></label>
        <label class="field"><span>until</span><input class="input" type="time" name="quiet_end" value="${esc(st.quiet_end || "")}"></label></div>
        <div class="toggle"><div><b>Can approve tasks</b><small>Verifier for other people's tasks</small></div><label class="switch"><input type="checkbox" name="verifier" ${st.verifier ? "checked" : ""}><i></i></label></div>
        <div class="toggle"><div><b>Simple panels</b><small>Fewer numbers in the game</small></div><label class="switch"><input type="checkbox" name="simple" ${st.simple ? "checked" : ""}><i></i></label></div>
        <div class="toggle"><div><b>Can take from the family chest</b><small>Putting things in is always allowed</small></div><label class="switch"><input type="checkbox" name="chest_take" ${st.chest_take !== false ? "checked" : ""}><i></i></label></div>
        <div class="toggle"><div><b>Can build and rearrange</b><small>Place, move, paint and landscape. They can still help with buildings.</small></div><label class="switch"><input type="checkbox" name="build" ${st.build !== false ? "checked" : ""}><i></i></label></div>`}
      <div class="modal-foot">${!isNew && m.id !== this.state.me.id ? `<button type="button" class="btn danger" data-archive="${m.id}" style="margin-right:auto">Remove</button>` : ""}<button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">${isNew ? "Add" : "Save"}</button></div>`,
    async (f) => {
      const fd = new FormData(f);
      if (isNew) return !!(await this.act("member_add", { name: fd.get("name"), pin: fd.get("pin"), role: fd.get("role") }, "Added."));
      return !!(await this.act("member_update", { id: m.id, name: fd.get("name"), role: fd.get("role"), pin: fd.get("pin") || undefined, daily_cap: Number(fd.get("daily_cap") || 0),
        quiet_start: fd.get("quiet_start") || "", quiet_end: fd.get("quiet_end") || "", verifier: fd.get("verifier") === "on", simple: fd.get("simple") === "on", chest_take: fd.get("chest_take") === "on", build: fd.get("build") === "on" }, "Saved."));
    });
    $("#modal-root").querySelector("[data-close]").addEventListener("click", () => this.closeModal());
    $("#modal-root").querySelector("[data-archive]")?.addEventListener("click", async () => {
      if (!confirm(`Remove ${m.name} from the household? Their history stays in the chronicle.`)) return;
      if (await this.act("member_archive", { id: m.id }, "Removed.")) this.closeModal();
    });
  }

  reasonPrompt(title, label, cb) {
    this.modal(`<h2>${esc(title)}</h2><label class="field"><span>${esc(label)}</span><input class="input" name="reason" required maxlength="200"></label>
      <div class="modal-foot"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary">Send</button></div>`,
      async (f) => cb(new FormData(f).get("reason")));
    $("#modal-root").querySelector("[data-close]").addEventListener("click", () => this.closeModal());
  }

  // ------------------------------------------------------------------ events
  async onClick(e) {
    const t = e.target;
    const go = t.closest("[data-go]");
    if (go) return this.go(go.dataset.go);
    const who = t.closest("[data-who]");
    if (who && this.state.login) { this.pinFor = Number(who.dataset.who); this.pin = ""; return this.renderLogin(); }
    const pin = t.closest("[data-pin]");
    if (pin) return this.pinPress(pin.dataset.pin);
    const mt = t.closest("[data-mtab]");
    if (mt) { this.manageTab = mt.dataset.mtab; return this.render(); }
    const fl = t.closest("[data-filter]");
    if (fl) { this.filter = fl.dataset.filter; return this.render(); }
    const frame = t.closest("[data-preview-frame]");
    if (frame) {
      this.avatarCloseup = frame.dataset.previewFrame === "face";
      for (const choice of this.root.querySelectorAll("[data-preview-frame]")) {
        choice.classList.toggle("on", choice === frame);
        choice.setAttribute("aria-pressed", String(choice === frame));
      }
      return this.drawAvatar();
    }
    const mot = t.closest("[data-preview-motion]");
    if (mot) {
      this.avatarMotion = mot.dataset.previewMotion;
      for (const choice of this.root.querySelectorAll("[data-preview-motion]")) {
        choice.classList.toggle("on", choice === mot);
        choice.setAttribute("aria-pressed", String(choice === mot));
      }
      const sel = this.root.querySelector("[data-preview-motion-select]");
      if (sel) sel.value = this.avatarMotion;
      return this.drawAvatar();
    }
    const lgt = t.closest("[data-preview-light]");
    if (lgt) {
      this.avatarLighting = lgt.dataset.previewLight;
      for (const choice of this.root.querySelectorAll("[data-preview-light]")) {
        choice.classList.toggle("on", choice === lgt);
        choice.setAttribute("aria-pressed", String(choice === lgt));
      }
      return this.drawAvatar();
    }
    const snap = t.closest("[data-preview-snap]");
    if (snap) {
      this.avatarAngle = Number(snap.dataset.previewSnap);
      const slider = this.root.querySelector("[data-preview-angle]");
      if (slider) slider.value = String(this.avatarAngle);
      this._syncCornerButtons();
      return this.drawAvatar();
    }
    const tryOn = t.closest("[data-try-on]");
    if (tryOn) { this.tryOn = this.tryOn === tryOn.dataset.tryOn ? null : tryOn.dataset.tryOn; return this.render(); }
    const lk = t.closest("[data-look]");
    if (lk && lk.tagName === "BUTTON") {
      if (lk.dataset.look === "cosmetic") this.tryOn = null;
      this.setAvatarChoice(lk.dataset.look, lk.dataset.val);
      return this.render();
    }
    const b = t.closest("[data-act]");
    if (!b) return;
    const id = Number(b.dataset.id);
    switch (b.dataset.act) {
      case "reload": return this.refresh();
      case "logout": this.chronicle = this.draft = null; return this.act("logout");
      case "pinback": this.pinFor = null; window.removeEventListener("keydown", this.pinKeys); return this.renderLogin();
      case "play": return this.play();
      case "complete": {
        b.classList.add("done"); b.innerHTML = ICON.check;
        const r = await this.act("occ_complete", { id });
        if (r) { const o = r.state.today.find((x) => x.id === id); toast(o?.kind === "personal" ? "Done." : o?.status === "pending" ? "Sent for approval." : `+${o?.reward ?? ""} minutes. Nice work!`); }
        return;
      }
      case "undo": return this.act("occ_undo", { id }, "Undone.");
      case "claim": return this.act("occ_claim", { id }, "Claimed. It's yours.");
      case "release": return this.act("occ_claim", { id, release: true });
      case "expand": this.expanded.add(id); return this.render();
      case "timer": return this.act("occ_timer", { id, action: b.dataset.action });
      case "approve": return this.act("occ_review", { id, decision: "approve" }, "Approved.");
      case "reopen": return this.act("occ_review", { id, decision: "reopen" }, "Reopened.");
      case "excuse": return this.act("occ_excuse", { id, on: true }, "Excused.");
      case "unexcuse": return this.act("occ_excuse", { id, on: false });
      case "dispute": return this.reasonPrompt("Question this task", "What's the concern?", async (reason) => !!(await this.act("occ_dispute", { id, reason }, "Sent. An administrator will decide.")));
      case "propose": return this.taskEditor(null, true);
      case "newTask": return this.taskEditor(null);
      case "editTask": return this.taskEditor(this.state.templates.find((x) => x.id === id));
      case "archiveTask": if (confirm("Remove this task? Today's unfinished copies disappear; history stays.")) return this.act("task_archive", { id }, "Removed."); return;
      case "acceptProp": { const r = $(`[data-reward="${id}"]`)?.value; return this.act("proposal", { id, accept: true, reward: Number(r) }, "Accepted."); }
      case "declineProp": return this.act("proposal", { id, accept: false }, "Declined.");
      case "newMember": return this.memberEditor(null);
      case "editMember": return this.memberEditor(this.state.members.find((m) => m.id === id));
      case "rest": return this.act("member_update", { id, rest_today: b.dataset.on === "1" }, b.dataset.on === "1" ? "Rest day set. Required tasks are excused today." : "Rest day ended.");
      case "saveLook": {
        const edits = this.draft;
        if (!edits || this.savingLook) return;
        this.savingLook = true;
        b.disabled = true;
        b.textContent = "Saving…";
        try {
          const r = await this.act("appearance", { ...edits, member_id: this.state.me.id }, "Looking good.");
          if (r && this.draft === edits) this.draft = null;
        } finally {
          this.savingLook = false;
          this.render();
        }
        return;
      }
      case "background": return this.act("background", { key: b.dataset.key }, "Background chosen.");
      case "hideguide": return this.act("guide", { hidden: true });
      case "more": return this.loadChronicle(this.chronicle[this.chronicle.length - 1].id);
      case "sessionNew": return this.sessionEditor();
      case "sessionJoin": return this.act("session_join", {}, "You're in!");
      case "sessionEnd": if (confirm("End the family session now? Bonus minutes only come when everything gets done.")) return this.act("session_end", {}, "Session ended."); return;
      case "personal": return this.personalEditor();
      case "removePersonal": if (confirm("Stop tracking this personal task?")) return this.act("task_archive", { id }, "Removed."); return;
      case "goalNew": return this.goalEditor();
      case "goalStep": return this.act("goal_step", { id, delta: Number(b.dataset.delta) });
      case "goalRemove": if (confirm("Remove this goal?")) return this.act("goal_remove", { id }); return;
      case "vote": return this.act("post_vote", { id, choice: b.dataset.choice || null });
      case "closePost": return this.act("post_close", { id }, "Vote closed.");
      case "delPost": if (confirm("Remove this post?")) return this.act("post_delete", { id }); return;
      case "openPost": (this.openPosts ||= new Set()).add(id); return this.render();
      case "planYes": return this.act("plan_decide", { sid: b.dataset.id, yes: true }, "Approved. The family can start building.");
      case "planNo": return this.act("plan_decide", { sid: b.dataset.id, yes: false }, "Set aside.");
    }
  }

  async onChange(e) {
    const t = e.target;
    if (t.hasAttribute("data-preview-motion-select")) {
      this.avatarMotion = t.value || "idle";
      for (const choice of this.root.querySelectorAll("[data-preview-motion]")) {
        const on = choice.dataset.previewMotion === this.avatarMotion;
        choice.classList.toggle("on", on);
        choice.setAttribute("aria-pressed", String(on));
      }
      return this.drawAvatar();
    }
    if (t.hasAttribute("data-preview-expression")) {
      this.avatarExprPreview = t.value || "";
      if (t.value) this.avatarCloseup = true;
      for (const choice of this.root.querySelectorAll("[data-preview-frame]")) {
        const on = (choice.dataset.previewFrame === "face") === !!this.avatarCloseup;
        choice.classList.toggle("on", on);
        choice.setAttribute("aria-pressed", String(on));
      }
      return this.drawAvatar();
    }
    if (t.dataset.lookChoice) {
      this.setAvatarChoice(t.dataset.lookChoice, t.value);
      if (t.dataset.lookChoice === "gender") {
        this.render();
        $('[data-look-choice="gender"]')?.focus({ preventScroll: true });
        return;
      }
      if (FACE_STYLES.has(t.dataset.lookChoice)) {
        this.avatarCloseup = true;
        this.render();
        $(`[data-look-choice="${t.dataset.lookChoice}"]`)?.focus({ preventScroll: true });
        return;
      }
      return this.drawAvatar();
    }
    if (t.dataset.sub) return this.act("occ_subtask", { id: Number(t.dataset.sub), index: Number(t.dataset.index), done: t.checked });
    if (t.dataset.stick) return this.act("session_tick", { index: Number(t.dataset.stick), done: t.checked });
    if (t.dataset.hset) return this.act("household_update", { [t.dataset.hset]: t.checked }, "Saved.");
    if (t.dataset.setting) return this.act("member_update", { id: this.state.me.id, [t.dataset.setting]: t.checked });
  }

  onInput(t) {
    if (t.dataset.lookRange) {
      this.setAvatarChoice(t.dataset.lookRange, Number(t.value));
      t.parentElement.querySelector("output").value = t.value;
      this.drawAvatar();
    } else if (t.hasAttribute("data-preview-angle")) {
      this.avatarAngle = Number(t.value);
      this._syncCornerButtons();
      this.drawAvatar();
    }
  }

  tick() {
    if (!this.state?.today || this.game?.running) return;
    const now = api.now();
    const fs = this.state.session, sl = document.querySelector("[data-session-left]");
    if (fs && sl) {
      const left = fs.left - (now - this.state.serverTime);
      sl.textContent = mmss(left);
      if (left <= 0 && !fs._done) { fs._done = true; this.refresh(); }
    }
    for (const o of this.state.today) {
      if (!o.timer.running) continue;
      const el = document.querySelector(`[data-timer="${o.id}"]`);
      if (!el) continue;
      const elapsed = o.timer.elapsed + (now - this.state.serverTime);
      const need = o.timerMin * 60;
      el.textContent = mmss(Math.max(0, need - elapsed));
      const ring = document.querySelector(`[data-ring="${o.id}"]`);
      if (ring) ring.setAttribute("stroke-dashoffset", 119.4 * (1 - Math.min(1, elapsed / need)));
      if (elapsed >= need && !o._buzzed) { o._buzzed = true; toast(`Timer done: ${o.title}. Tap the circle to finish.`); }
    }
  }

  // ------------------------------------------------------------------ game
  async play() {
    if (this.game?.running) return;
    this.game = new Game(this);
    try { await this.game.start(); }
    catch (e) {
      toast(e.message, true);
      $("#game").hidden = true; $("#game").innerHTML = ""; document.body.style.overflow = "";
      this.game = null;
      this.refresh();
    }
  }

  gameEnded(reason) {
    this.game = null;
    this.chronicle = null;
    this.refresh();
    if (reason) toast(reason);
  }
}

// forms: setup, pin change, household
document.addEventListener("submit", async (e) => {
  const f = e.target;
  const app0 = window.starstead;
  if (f.dataset.reply) {
    e.preventDefault();
    const text = new FormData(f).get("text");
    if (String(text || "").trim()) await app0.act("post_reply", { id: Number(f.dataset.reply), text });
    return;
  }
  if (f.matches("[data-board]")) {
    e.preventDefault();
    const fd = new FormData(f);
    if (String(fd.get("text") || "").trim()) await app0.act("post", { kind: fd.get("proposal") ? "proposal" : "note", text: fd.get("text") }, fd.get("proposal") ? "Proposed. The family can vote now." : "Posted.");
    return;
  }
  if (!f.dataset.form) return;
  e.preventDefault();
  const fd = Object.fromEntries(new FormData(f));
  const app = window.starstead;
  if (f.dataset.form === "setup") {
    try { const r = await api.act("setup", fd); app.setState(r.state); app.page = "today"; app.render(); toast("Welcome to Starstead!"); }
    catch (err) { toast(err.message, true); }
  } else if (f.dataset.form === "pin") {
    if (await app.act("member_update", { id: app.state.me.id, pin: fd.pin, old_pin: fd.old_pin }, "PIN changed.")) f.reset();
  } else if (f.dataset.form === "household") {
    await app.act("household_update", { name: fd.name, tz: fd.tz, reset_hour: Number(fd.reset_hour), session_bonus: Number(fd.session_bonus || 0) }, "Saved.");
  }
});

let toastTimer;
export function toast(msg, bad = false) {
  const el = $("#toast");
  el.textContent = msg;
  el.className = "on" + (bad ? " bad" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = bad ? "bad" : ""), bad ? 4200 : 2600);
}

window.starstead = new App();
