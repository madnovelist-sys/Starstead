// DOM overlay for the game: status, toolbelt, contextual prompts and panels.
import * as D from "./draw.js";
import { BEHAVIOR_TEXT } from "./creature.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const I = {
  journal: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/><path d="M9 8h6"/></svg>',
  bag: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 8h12l-1 12H7z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
  eye: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  soundOn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/></svg>',
  soundOff: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  rotl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 9a8 8 0 1 1 1.5 7.5"/><path d="M4 4v5h5"/></svg>',
  rotr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 9a8 8 0 1 0-1.5 7.5"/><path d="M20 4v5h-5"/></svg>',
  minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"/></svg>',
  hammer: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 6l4 4"/><path d="M9.5 10.5L3 17l4 4 6.5-6.5"/><path d="M12 8l2-2 2-2 4 4-2 2-2 2z"/></svg>',
  exit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h4a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-4"/><path d="M10 16l-4-4 4-4M6 12h10"/></svg>',
};
const THOUGHT_ICON = { calm: "🍃", curious: "❔", alarmed: "❗", happy: "♥", sleepy: "💤", hungry: "🍑", content: "☺" };

function iconCanvas(key, size = 48, look) {
  const c = document.createElement("canvas");
  c.width = c.height = size * 2;
  D.icon(c.getContext("2d"), key, size * 2, look);
  return c.toDataURL();
}
const ICON_CACHE = {};
function iconImg(key, look) {
  if (!ICON_CACHE[key]) ICON_CACHE[key] = iconCanvas(key, 48, look);
  return `<img src="${ICON_CACHE[key]}" alt="" width="40" height="40">`;
}

export class Hud {
  constructor(game, root) {
    this.g = game;
    this.root = root;
    root.insertAdjacentHTML("beforeend", `
      <div class="hud">
        <div class="hud-top">
          <div class="glass hud-place"><b data-ref="place"></b><small><span data-ref="clock"></span><span>·</span><span data-ref="weather"></span></small></div>
          <div class="hud-right">
            <div class="glass hud-chip" data-ref="status"></div>
            <button class="hud-btn" data-h="journal" title="Journal (J)">${I.journal}<span class="lbl">Journal</span></button>
            <button class="hud-btn" data-h="bag" title="Bag (I)">${I.bag}<span class="lbl">Bag</span></button>
            <button class="hud-btn" data-h="build" title="Build and decorate (B)">${I.hammer}<span class="lbl">Build</span></button>
            <button class="hud-btn" data-h="dirt" title="Show dirt (H)">${I.eye}<span class="lbl">Dirt</span></button>
            <button class="hud-btn" data-h="sound" title="Sound"></button>
            <button class="hud-btn hud-rot" data-h="rotl" title="Turn the view (Q)">${I.rotl}</button>
            <button class="hud-btn hud-rot" data-h="rotr" title="Turn the view (R)">${I.rotr}</button>
            <button class="hud-btn" data-h="zoomout" title="Zoom out (−)">${I.minus}</button>
            <button class="hud-btn" data-h="zoomin" title="Zoom in (+)">${I.plus}</button>
            <button class="hud-btn" data-h="exit" title="Save and exit">${I.exit}<span class="lbl">Save &amp; exit</span></button>
          </div>
        </div>
        <div class="hud-notice glass" data-ref="notice" hidden></div>
        <div class="idle-card glass" data-ref="idle" hidden><b>Paused</b><span>You've been away for a bit, so your play time stopped counting. Move or tap to carry on.</span></div>
        <div class="floaters" data-ref="floaters"></div>
        <div class="hud-bottom">
          <div class="prompt glass" data-ref="prompt" hidden></div>
          <div class="toolbelt glass" data-ref="tools"></div>
        </div>
        <div class="panel glass" data-ref="panel" hidden></div>
      </div>`);
    this.el = {};
    root.querySelectorAll("[data-ref]").forEach((e) => (this.el[e.dataset.ref] = e));
    root.querySelector(".hud").addEventListener("click", (e) => this.onClick(e));
    root.querySelector(".hud").addEventListener("pointerdown", (e) => e.stopPropagation());
    root.querySelector(".hud").addEventListener("keydown", (e) => e.stopPropagation());
    this.panel = null;
    this.setSound(game.audio.enabled);
  }

  onClick(e) {
    const h = e.target.closest("[data-h]");
    if (h) { this.g.hudButton(h.dataset.h); return; }
    const a = e.target.closest("[data-a]");
    if (a && !a.disabled) { this.g.audio.click(); this.g.hudAction(a.dataset.a, a.dataset, a); }
  }

  setSound(on) {
    const b = this.root.querySelector('[data-h="sound"]');
    b.innerHTML = on ? I.soundOn : I.soundOff;
    b.classList.toggle("on", false);
  }
  setDirt(on) { this.root.querySelector('[data-h="dirt"]').classList.toggle("on", on); }
  setBuild(on) { this.root.querySelector('[data-h="build"]').classList.toggle("on", on); this.root.querySelector(".hud").classList.toggle("building", on); }

  setPlace(name, clock, weather) {
    if (this._place !== name) { this.el.place.textContent = name; this._place = name; }
    if (this._clock !== clock) { this.el.clock.textContent = clock; this._clock = clock; }
    if (this._weather !== weather) { this.el.weather.textContent = weather; this._weather = weather; }
  }

  setStatus(access, earnedLeft) {
    let html, cls = "glass hud-chip";
    if (!access) html = "";
    else if (access.state === "free") { html = "✦ Free Play"; cls += " free"; }
    else {
      const s = Math.max(0, Math.ceil(earnedLeft));
      html = `⏳ ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")} left`;
      if (s < 120) cls += " low";
    }
    if (access && access.capLeft != null && access.state === "free") {
      const c = Math.max(0, Math.ceil(access.capLeft / 60));
      html += ` <span style="opacity:.7;font-weight:600">· ${c} min today</span>`;
    }
    if (this._status !== html) { this.el.status.innerHTML = html; this._status = html; }
    this.el.status.className = cls;
  }

  setTools(tools, current, look, conditions = {}) {
    const detail = (id) => {
      const t = conditions[id];
      if (!t) return "";
      const quality = t.quality === "reinforced" ? "Reinforced" : "Standard";
      return ` · ${quality} · ${Math.round(t.percent)}% condition`;
    };
    const key = tools.map((id) => id + detail(id)).join(",") + "|" + current;
    if (this._tools === key) return;
    this._tools = key;
    const names = { hand: "Hand", broom: "Broom", scrub: "Scrub brush", cloth: "Cloth", scraper: "Scraper", comb: "Grooming comb" };
    const order = ["hand", "broom", "scrub", "cloth", "scraper", "comb"].filter((t) => tools.includes(t));
    this.el.tools.innerHTML = order.map((t, i) =>
      `<button class="tool ${t === current ? "on" : ""}" data-a="tool" data-tool="${t}" title="${names[t]} (${i + 1})${detail(t)}" aria-label="${names[t]}${detail(t)}">
        <span class="k">${i + 1}</span>${iconImg(t, look)}</button>${i === 0 ? '<span class="tool-sep"></span>' : ""}`).join("");
  }

  /** prompt: {key, label, hint, buttons:[{a, label, alt, data}]} */
  setPrompt(p) {
    const key = p ? JSON.stringify(p) : "";
    if (key === this._prompt) return;
    this._prompt = key;
    const el = this.el.prompt;
    if (!p) { el.hidden = true; return; }
    el.hidden = false;
    const btns = (p.buttons || []).map((b) =>
      `<button data-a="${b.a}" ${Object.entries(b.data || {}).map(([k, v]) => `data-${k}="${esc(v)}"`).join(" ")} class="${b.alt ? "alt" : ""}" ${b.disabled ? "disabled" : ""}>${b.key ? `<span class="keycap">${b.key}</span>` : ""}${esc(b.label)}</button>`).join("");
    el.innerHTML = `${p.label ? `<span>${esc(p.label)}</span>` : ""}${p.hint ? `<span class="hint">${esc(p.hint)}</span>` : ""}${btns}`;
  }

  notice(text, ms = 3200) {
    const el = this.el.notice;
    el.textContent = text; el.hidden = false; el.style.opacity = 1;
    clearTimeout(this._nt);
    this._nt = setTimeout(() => { el.style.opacity = 0; setTimeout(() => (el.hidden = true), 300); }, ms);
  }

  banner(small, title, text) {
    const b = document.createElement("div");
    b.className = "discovery-banner glass";
    b.innerHTML = `<small>${esc(small)}</small><b>${esc(title)}</b>${text ? `<p>${esc(text)}</p>` : ""}`;
    this.root.querySelector(".hud").appendChild(b);
    setTimeout(() => b.remove(), 4500);
  }

  floater(sx, sy, text) {
    const f = document.createElement("div");
    f.className = "floater"; f.textContent = text;
    f.style.left = sx + "px"; f.style.top = sy + "px";
    this.el.floaters.appendChild(f);
    setTimeout(() => f.remove(), 1700);
  }

  overlay(title, text, buttons) {
    this.clearOverlay();
    const o = document.createElement("div");
    o.className = "overlay-msg";
    o.innerHTML = `<div class="glass"><h2>${esc(title)}</h2><p>${esc(text)}</p><div class="btn-row" style="justify-content:center">${buttons.map((b) => `<button class="gbtn ${b.alt ? "alt" : ""}" data-a="${b.a}">${esc(b.label)}</button>`).join("")}</div></div>`;
    this.root.querySelector(".hud").appendChild(o);
    this._overlay = o;
  }
  clearOverlay() { this._overlay?.remove(); this._overlay = null; }

  // ---------------------------------------------------------------- panels
  open(kind, arg) { this.panel = { kind, arg }; this.renderPanel(); }
  close() { this.panel = null; this.el.panel.hidden = true; this.el.panel.innerHTML = ""; this._pkey = null; }
  toggle(kind, arg) { if (this.panel?.kind === kind && this.panel?.arg === arg) this.close(); else this.open(kind, arg); }

  renderPanel(force = false) {
    if (!this.panel) return;
    const { kind, arg } = this.panel;
    const html = this[`panel_${kind}`]?.(arg);
    if (html === null) { this.close(); return; }
    if (!force && html === this._pkey) return;
    // keep focus in inputs
    const active = document.activeElement;
    if (active && this.el.panel.contains(active) && active.tagName === "INPUT") return;
    this._pkey = html;
    this.el.panel.hidden = false;
    this.el.panel.innerHTML = html;
  }

  head(title) { return `<div class="panel-head"><h3>${esc(title)}</h3><button class="close" data-a="close" aria-label="Close">×</button></div>`; }

  // ------------------------------------------------------------------ shared bits for economy panels
  tabs(kind, current, list) {
    return `<div class="btn-row" style="margin:0 0 8px">${list.map(([k, l, badge]) => `<button class="gbtn ${k === current ? "" : "alt"}" data-a="panel" data-kind="${kind}" data-arg="${k}">${l}${badge ? ` <span class="gbadge">${badge}</span>` : ""}</button>`).join(" ")}</div>`;
  }
  op(op, args, label, { alt = false, ok = "", disabled = false } = {}) {
    return `<button class="gbtn ${alt ? "alt" : ""}" data-a="op" data-op="${op}" data-args='${esc(JSON.stringify(args))}' data-ok="${esc(ok)}" ${disabled ? "disabled" : ""}>${esc(label)}</button>`;
  }
  itemName(k, n = 1) { const it = this.g.content.items[k]; return `${n} ${esc((it?.name || k).toLowerCase())}`; }
  goods(map, coins = 0) {
    const parts = Object.entries(map || {}).map(([k, n]) => this.itemName(k, n));
    if (coins) parts.push(`${coins} token${coins === 1 ? "" : "s"}`);
    return parts.join(", ") || "nothing";
  }
  people() { return this.g.members.filter((m) => m.id !== this.g.me.id); }
  select(ref, options, value) { return `<select class="ginput" data-f="${ref}">${options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(value) ? "selected" : ""}>${esc(l)}</option>`).join("")}</select>`; }
  num(ref, value = 1, min = 0, max = 999) { return `<input class="ginput num" data-f="${ref}" type="number" inputmode="numeric" min="${min}" max="${max}" value="${value}">`; }
  tradable() { return Object.entries(this.g.content.items).filter(([, it]) => !it.tool); }

  panel_bag(tab = "items") {
    const g = this.g, p = g.player, C = g.content;
    const incoming = (g.world.trades || []).filter((t) => t.to === g.me.id).length;
    const head = this.head("Bag") + `<div class="panel-body"><div class="coins">Tokens: <b>${p.coins ?? 0}</b></div>` +
      this.tabs("bag", tab, [["items", "Things"], ["trades", "Trades", incoming], ["requests", "Requests"]]);
    if (tab === "trades") return head + this.bagTrades() + "</div>";
    if (tab === "requests") return head + this.bagRequests() + "</div>";
    const meal = p.meal && C.meals?.[p.meal.item];
    const mealStatus = meal ? `<p class="touch-hint"><b>${esc(C.items[p.meal.item].name)}</b> · ${this.mealEffect(meal, p.meal.left)}</p>` : "";
    const inv = Object.entries(p.inv || {}).filter(([, n]) => n > 0);
    const cells = inv.map(([k, n]) => {
      const it = C.items[k] || { name: k };
      return `<div class="inv-cell" title="${esc(it.desc || "")}">${iconImg(k)}<span class="n">${n}</span>${esc(it.name)}
        ${it.placeable && g.sceneId !== "fernwild" ? `<button class="gbtn" data-a="place" data-item="${k}">Place</button>` : ""}
        ${C.meals?.[k] ? this.op("g_eat", { item: k }, `Eat ${it.name.toLowerCase()}`, { disabled: !!meal, ok: `Ate ${it.name.toLowerCase()}.` }) : ""}
        ${this.people().length ? `<button class="gbtn alt" data-a="panel" data-kind="give" data-arg="${k}">Give</button>` : ""}</div>`;
    }).join("");
    const lv = p.levels || {};
    const skills = Object.entries(C.skills).map(([k, name]) => {
      const xp = p.xp[k] || 0, L = lv[k] || 1;
      const lo = 25 * L * (L - 1) / 2, hi = 25 * (L + 1) * L / 2;
      return `<div class="drive"><span>${name}</span><span class="bar"><i style="width:${Math.min(100, ((xp - lo) / (hi - lo)) * 100)}%"></i></span><span>Lv ${L}</span></div>`;
    }).join("");
    return head + `
      ${mealStatus}
      ${inv.length ? `<div class="inv-grid">${cells}</div>` : `<p class="touch-hint">Nothing gathered yet. Try the salvage pile, or the Fernwild to the east.</p>`}
      <h4>Skills</h4>${skills}
      ${p.titles?.length ? `<p class="touch-hint">Known as: <b style="color:#fff6df">${p.titles.map(esc).join(" · ")}</b></p>` : `<p class="touch-hint">Titles appear as your skills grow through practice.</p>`}
    </div>`;
  }

  panel_give(item) {
    const g = this.g, p = g.player, C = g.content;
    const have = p.inv?.[item] || 0;
    if (!this.people().length) return null;
    return this.head(`Give ${C.items[item]?.name || item}`) + `<div class="panel-body">
      <div class="form-row"><label>To</label>${this.select("to", this.people().map((m) => [m.id, m.name]))}</div>
      <div class="form-row"><label>How many</label>${this.num("n", Math.min(1, have), 0, have)} <span class="touch-hint">of ${have}</span></div>
      <div class="form-row"><label>Add tokens</label>${this.num("coins", 0, 0, p.coins || 0)}</div>
      <div class="btn-row"><button class="gbtn" data-a="form" data-form="give" data-item="${item}">Give</button>
      <button class="gbtn alt" data-a="panel" data-kind="bag">Back</button></div>
      <p class="touch-hint">Gifts arrive right away, even if they aren't playing.</p></div>`;
  }

  bagTrades() {
    const g = this.g, p = g.player, trades = g.world.trades || [];
    const inc = trades.filter((t) => t.to === g.me.id), out = trades.filter((t) => t.from === g.me.id);
    const row = (t, mine) => `<div class="journal-entry"><p>${mine ? `You offered <b>${esc(g.nameOf(t.to))}</b>` : `<b>${esc(g.nameOf(t.from))}</b> offers`}
      ${this.goods(t.give, t.giveCoin)} for ${this.goods(t.want, t.wantCoin)}.</p><div class="btn-row">
      ${mine ? this.op("g_trade_cancel", { id: t.id }, "Withdraw", { alt: true }) : this.op("g_trade_answer", { id: t.id, accept: true }, "Accept", { ok: "Traded!" }) + this.op("g_trade_answer", { id: t.id, accept: false }, "Decline", { alt: true })}</div></div>`;
    const inv = Object.entries(p.inv || {}).filter(([, n]) => n > 0);
    const people = this.people();
    const compose = people.length ? `<h4>Offer a trade</h4>
      <div class="form-row"><label>With</label>${this.select("to", people.map((m) => [m.id, m.name]))}</div>
      <div class="form-row"><label>You give</label>${this.num("gn", 1, 0, 99)}${this.select("gi", [["", "—"], ...inv.map(([k]) => [k, g.content.items[k].name])])} + ${this.num("gc", 0, 0, p.coins || 0)} tokens</div>
      <div class="form-row"><label>You want</label>${this.num("wn", 1, 0, 99)}${this.select("wi", [["", "—"], ...this.tradable().map(([k, it]) => [k, it.name])])} + ${this.num("wc", 0, 0, 999)} tokens</div>
      <button class="gbtn" data-a="form" data-form="trade">Send offer</button>` : `<p class="touch-hint">Trades are between family members. Add someone in Manage → People.</p>`;
    return (inc.length ? `<h4>Offers for you</h4>${inc.map((t) => row(t, false)).join("")}` : "") +
      (out.length ? `<h4>Your offers</h4>${out.map((t) => row(t, true)).join("")}` : "") + compose;
  }

  bagRequests() {
    const g = this.g, p = g.player, list = g.world.contracts || [];
    const theirs = list.filter((c) => c.by !== g.me.id), mine = list.filter((c) => c.by === g.me.id);
    const row = (c, own) => {
      const can = Object.entries(c.want).every(([k, n]) => (p.inv?.[k] || 0) >= n);
      return `<div class="journal-entry"><p><b>${own ? "You" : esc(g.nameOf(c.by))}</b> want${own ? "" : "s"} ${this.goods(c.want)} · <b>${c.reward} tokens</b>${c.note ? `<br><span class="touch-hint">“${esc(c.note)}”</span>` : ""}</p>
        <div class="btn-row">${own ? this.op("g_contract_cancel", { id: c.id }, "Withdraw", { alt: true }) : this.op("g_contract_fill", { id: c.id }, can ? "Deliver" : "Not enough yet", { disabled: !can, ok: `+${c.reward} tokens` })}</div></div>`;
    };
    return `<p class="touch-hint">Ask the family for things and offer tokens. The tokens are set aside until someone delivers.</p>` +
      (theirs.length ? `<h4>Family requests</h4>${theirs.map((c) => row(c, false)).join("")}` : "") +
      (mine.length ? `<h4>Your requests</h4>${mine.map((c) => row(c, true)).join("")}` : "") +
      `<h4>Ask for something</h4><div class="form-row">${this.num("n", 1, 1, 99)}${this.select("item", this.tradable().map(([k, it]) => [k, it.name]))}</div>
      <div class="form-row"><label>Reward</label>${this.num("reward", 5, 1, Math.max(1, p.coins || 0))} tokens</div>
      <div class="form-row"><input class="ginput" data-f="note" maxlength="120" placeholder="A note (optional)"></div>
      <button class="gbtn" data-a="form" data-form="contract">Post request</button>`;
  }

  panel_exchange() {
    const g = this.g, p = g.player, C = g.content;
    const sells = Object.entries(p.inv || {}).filter(([k, n]) => n > 0 && C.exchangeSell[k]);
    const buys = Object.entries(C.exchangeBuy);
    return this.head("Colony exchange") + `<div class="panel-body"><div class="coins">Tokens: <b>${p.coins ?? 0}</b></div>
      <p class="touch-hint">The old colony network still trades. Tokens only work here on Starstead.</p>
      <h4>Sell</h4>${sells.length ? sells.map(([k, n]) => `<div class="recipe">${iconImg(k)}<div><b>${esc(C.items[k].name)}</b><small>${n} in your bag · ${C.exchangeSell[k]} tokens each</small></div>
        <div class="btn-row">${this.op("g_sell", { item: k, n: 1 }, "Sell 1", { alt: true })}${n > 1 ? this.op("g_sell", { item: k, n }, `All ${n}`, { alt: true }) : ""}</div></div>`).join("") : `<p class="touch-hint">Nothing to sell yet.</p>`}
      <h4>Buy</h4>${buys.map(([k, price]) => `<div class="recipe">${iconImg(k)}<div><b>${esc(C.items[k].name)}</b><small>${price} tokens</small></div>
        ${this.op("g_buy", { item: k, n: 1 }, "Buy", { disabled: (p.coins || 0) < price })}</div>`).join("")}</div>`;
  }

  panel_chest() {
    const g = this.g, p = g.player, C = g.content, box = g.world.chest || {};
    const may = g.me.settings?.chest_take !== false;
    const inChest = Object.entries(box).filter(([, n]) => n > 0);
    const mine = Object.entries(p.inv || {}).filter(([, n]) => n > 0);
    const line = (k, n, mode) => `<div class="recipe">${iconImg(k)}<div><b>${esc(C.items[k]?.name || k)}</b><small>${n}</small></div>
      <div class="btn-row">${this.op("g_chest", { mode, item: k, n: 1 }, mode === "put" ? "Put 1" : "Take 1", { alt: true, disabled: mode === "take" && !may })}${n > 1 ? this.op("g_chest", { mode, item: k, n }, `All ${n}`, { alt: true, disabled: mode === "take" && !may }) : ""}</div></div>`;
    const log = (g.world.chestLog || []).slice().reverse().map((e) => `<div class="touch-hint">${esc(g.nameOf(e.by))} ${e.op === "put" ? "put in" : "took"} ${this.itemName(e.item, e.n)}</div>`).join("");
    return this.head("Family chest") + `<div class="panel-body">
      <p class="touch-hint">Shared by the whole household. The workbench uses what's in here too.${may ? "" : " An administrator has asked you to check before taking things out."}</p>
      <h4>In the chest</h4>${inChest.length ? inChest.map(([k, n]) => line(k, n, "take")).join("") : `<p class="touch-hint">Empty.</p>`}
      <h4>Your bag</h4>${mine.length ? mine.map(([k, n]) => line(k, n, "put")).join("") : `<p class="touch-hint">Nothing to put in.</p>`}
      ${log ? `<h4>Recently</h4>${log}` : ""}</div>`;
  }

  panel_stall(pid) {
    const g = this.g, p = g.player, C = g.content;
    const o = (g.world.placed || []).find((q) => q.id === pid);
    if (!o) return null;
    const own = o.owner === g.me.id, goods = o.data.goods || [];
    const rows = goods.map((x, i) => `<div class="recipe">${iconImg(x.item)}<div><b>${esc(C.items[x.item]?.name || x.item)}</b><small>${x.n} left · ${x.price} tokens each</small></div>
      ${own ? this.op("g_stall_unlist", { pid, idx: i }, "Take down", { alt: true }) : this.op("g_stall_buy", { pid, idx: i, n: 1 }, "Buy 1", { disabled: (p.coins || 0) < x.price, ok: "Bought." })}</div>`).join("");
    const inv = Object.entries(p.inv || {}).filter(([k, n]) => n > 0 && !C.items[k]?.tool);
    return this.head(own ? "Your market stall" : `${g.nameOf(o.owner)}'s stall`) + `<div class="panel-body"><div class="coins">Tokens: <b>${p.coins ?? 0}</b></div>
      ${rows || `<p class="touch-hint">${own ? "Nothing set out yet." : "Sold out for now."}</p>`}
      ${own ? `<h4>Set something out</h4>${inv.length ? `<div class="form-row">${this.num("n", 1, 1, 99)}${this.select("item", inv.map(([k]) => [k, C.items[k].name]))}</div>
        <div class="form-row"><label>Price each</label>${this.num("price", 3, 1, 999)} tokens</div>
        <button class="gbtn" data-a="form" data-form="stall" data-pid="${pid}">Set out</button>
        <p class="touch-hint">Family can buy while you're away; the tokens come straight to you.</p>` : `<p class="touch-hint">Your bag is empty.</p>`}` : ""}</div>`;
  }

  // ---------------------------------------------------------------- building & decorating
  panel_build(tab = "things") {
    const g = this.g, C = g.content, p = g.player, W = g.world, sc = g.sceneId;
    const tabs = [["things", "Things"]];
    if (sc === "homestead") tabs.push(["buildings", "Buildings"], ["ground", "Ground"]);
    if (sc === "interior") tabs.push(["room", "Room"]);
    tabs.push(["layouts", "Layouts"], ["changes", "Changes"]);
    if (!tabs.some(([k]) => k === tab)) tab = "things";
    const head = this.head("Build & decorate") + `<div class="panel-body">` + this.tabs2(tab, tabs) +
      `<div class="btn-row" style="margin:0 0 8px"><button class="gbtn alt small" data-a="bsnap">${g.snap ? "▦ Grid on" : "▢ Grid off"}</button><span class="touch-hint">R turns · G grid · M moves · Del picks up</span></div>`;
    const body = this[`build_${tab}`]?.() || "";
    return head + body + "</div>";
  }
  tabs2(current, list) {
    return `<div class="btn-row tabs-wrap" style="margin:0 0 8px">${list.map(([k, l]) => `<button class="gbtn small ${k === current ? "" : "alt"}" data-a="btab" data-tab="${k}">${l}</button>`).join(" ")}</div>`;
  }

  build_things() {
    const g = this.g, C = g.content, p = g.player, sc = g.sceneId;
    const items = Object.entries(p.inv || {}).filter(([k, n]) => n > 0 && C.items[k]?.placeable);
    const rows = items.map(([k, n]) => {
      const allowed = C.placeScenes[k], ok = !allowed || allowed.includes(sc);
      return `<div class="recipe">${iconImg(k)}<div><b>${esc(C.items[k].name)}</b><small>${n} in your bag${ok ? "" : allowed[0] === "interior" ? " · goes indoors" : " · goes outdoors"}</small></div>
        <button class="gbtn" data-a="bplace" data-item="${k}" ${ok ? "" : "disabled"}>Place</button></div>`;
    }).join("");
    const here = (g.world.placed || []).filter((o) => o.scene === sc);
    return (rows || `<p class="touch-hint">Nothing to place. Craft furniture, fences and more at the workbench.</p>`) +
      (here.length ? `<h4>Here now</h4><div class="gchips">${here.map((o) => `<button class="gchip" data-a="bsel" data-skind="placed" data-id="${o.id}">${esc(C.items[o.kind].name)}${o.owner !== g.me.id ? ` · ${esc(g.nameOf(o.owner))}` : ""}</button>`).join("")}</div>` : "") +
      `<p class="touch-hint">Click anything you've placed to move, turn, paint or share it.</p>`;
  }

  build_buildings() {
    const g = this.g, C = g.content, W = g.world;
    const sites = (W.sites || []).filter((s) => s.scene === g.sceneId);
    const open = sites.filter((s) => s.status !== "done").length;
    const list = Object.entries(C.blueprints).map(([k, b]) => {
      const total = {};
      b.stages.forEach((st) => Object.entries(st.needs).forEach(([i, n]) => (total[i] = (total[i] || 0) + n)));
      const work = b.stages.reduce((a, st) => a + st.work, 0);
      return `<div class="recipe"><div class="bp-glyph">${esc(b.name[0])}</div><div><b>${esc(b.name)}</b><small>${esc(b.blurb)}</small>
        <div class="touch-hint">${b.stages.length} stages · ${this.goods(total)} · ${work} rounds of work</div></div>
        <button class="gbtn" data-a="bplan" data-bp="${k}" ${open >= 3 ? "disabled" : ""}>Plan</button></div>`;
    }).join("");
    const mine = sites.map((s) => `<button class="gchip" data-a="bsel" data-skind="site" data-id="${s.id}">${esc(C.blueprints[s.bp].name)} · ${s.status === "done" ? "built" : s.status === "planned" ? "planned" : `stage ${s.stage + 1}/${C.blueprints[s.bp].stages.length}`}</button>`).join("");
    const approve = g.app.state.household.settings.approve_builds !== false && g.me.role !== "admin";
    return (mine ? `<h4>On the grounds</h4><div class="gchips">${mine}</div>` : "") + `<h4>Blueprints</h4>${list}
      <p class="touch-hint">${approve ? "Your plans go to an administrator for approval before anyone brings materials." : "Mark out a spot, then the whole family can bring materials and help with the work."}</p>`;
  }

  build_ground() {
    const g = this.g, C = g.content, p = g.player, b = g.build?.brush;
    const kinds = [...Object.entries(C.ground).map(([k, v]) => [Number(k), v]), [0, { name: "Clear back to grass", cost: null }]];
    const size = b?.size || 2;
    const rows = kinds.map(([k, v]) => {
      const cost = v.cost ? `1 ${esc(C.items[v.cost[0]].name.toLowerCase())} per ${v.cost[1]} squares · you have ${p.inv?.[v.cost[0]] || 0}` : k ? "Free" : "Free";
      return `<div class="recipe"><div class="swatch g${k}"></div><div><b>${esc(v.name)}</b><small>${cost}</small></div>
        <button class="gbtn ${b?.kind === k ? "" : "alt"}" data-a="bbrush" data-kind="${k}">${b?.kind === k ? "Painting" : "Use"}</button></div>`;
    }).join("");
    return `<div class="recipe"><div class="bp-glyph">♧</div><div><b>Garden square</b><small>Till a patch of open grass.</small></div><button class="gbtn" data-a="btill">Till soil</button></div>
      ${rows}<div class="form-row"><label>Brush</label>${[1, 2, 3].map((n) => `<button class="gbtn small ${size === n ? "" : "alt"}" data-a="bsize" data-size="${n}">${n}×${n}</button>`).join(" ")}</div>
      <p class="touch-hint">Pick a kind, then drag over the grass. Paths and flower beds can't go under buildings.</p>`;
  }

  panel_farm(arg) {
    const [target, id] = arg.split(":");
    const farms = this.g.world.farming;
    const status = target === "plot" ? farms?.plots?.[id] : farms?.planters?.[id];
    if (!status) return null;
    const title = target === "plot" ? "Garden square" : "Planter box";
    return this.head(title) + `<div class="panel-body">${this.farmControls(status, target, id)}</div>`;
  }

  farmControls(status, target, id, idx) {
    const g = this.g, C = g.content, inv = g.player.inv || {};
    const act = (action, label, seed, opts) => this.op("g_farm", { target, id, idx, action, seed }, label, opts);
    const amber = (action, label) => target === "bed"
      ? this.op("g_site_bed", { sid: id, idx, action }, label)
      : this.op("g_tend", { pid: id, action }, label);
    const crop = status.crop && C.items[status.crop];
    const growth = status.ready ? "Ready to harvest" : status.progress < 0.25 ? "Sprouting" : "Growing";
    if (status.legacy) {
      return `<p><b>Amberfruit</b> · ${growth} (${Math.floor(status.progress * 100)}%)</p>${status.ready ? amber("harvest", "Harvest") : ""}`;
    }
    const seedButtons = Object.entries(C.crops).filter(([, c]) => inv[c.seed]).map(([k, c]) =>
      act("plant", `Plant ${C.items[k].name}`, c.seed, { ok: "Planted." }));
    if (target !== "plot" && inv.seed) seedButtons.push(amber("plant", "Plant Amberfruit"));
    const canClear = target === "plot" && (g.me.role === "admin" || g.me.settings?.build !== false);
    const soil = ["Depleted", "Low", "Good", "Rich"][status.fertility];
    const water = status.moisture ? `Moisture ${status.moisture}%` : crop && !status.ready ? "Dry · growth paused" : "Dry soil";
    const compost = status.fertility >= 3 ? [] : ["amberfruit", ...Object.keys(C.crops)].filter((item) => inv[item] >= 2)
      .map((item) => act("compost", `Compost 2 ${C.items[item].name.toLowerCase()}`, item, { alt: true, ok: "Compost spread." }));
    return `<p><b>${crop ? esc(crop.name) : "Empty soil"}</b>${crop ? ` · ${growth} (${Math.floor(status.progress * 100)}%)` : ""}</p>
      <p class="touch-hint">${water} · ${soil} fertility${status.pests ? " · Pests may reduce the harvest" : ""}</p>
      <div class="btn-row">${crop ? (status.ready ? act("harvest", "Harvest") : "") : seedButtons.join("")}
      ${status.ready ? "" : act("water", "Water", undefined, { alt: status.moisture > 0, disabled: status.moisture >= 100, ok: "Watered." })}
      </div>
      ${!crop && !seedButtons.length ? '<p class="touch-hint">Buy seeds at the colony exchange by the Fernwild path.</p>' : ""}
      ${compost.length ? `<div class="btn-row">${compost.join("")}</div>` : ""}
      ${!crop && canClear ? act("clear", "Clear to grass", undefined, { alt: true, ok: "Cleared." }) : ""}`;
  }

  build_room() {
    const g = this.g, C = g.content, W = g.world, cf = W.comfort || { score: 0, tier: "Bare", caps: [] };
    const tiers = C.comfortTiers;
    const next = tiers.find((t) => t[0] > cf.score);
    const themes = Object.entries(C.themes).map(([k, t]) => `<button class="theme ${W.theme === k ? "on" : ""}" data-a="op" data-op="g_theme" data-args='${esc(JSON.stringify({ theme: k }))}' data-ok="Redecorated." title="${esc(t.name)}">
      <i style="background:${t.walls}"></i><i style="background:${t.trim}"></i><span>${esc(t.name)}</span></button>`).join("");
    return `<div class="coins">Comfort: <b>${esc(cf.tier)}</b> <span class="touch-hint">(${cf.score}${next ? ` · ${next[1]} at ${next[0]}` : ""})</span></div>
      <p class="touch-hint">Rugs, plants, lamps and shelves make a room cosier; so do a theme and a few painted colours. Grime takes away from it${cf.dirty ? ` (${cf.dirty} grimy spot${cf.dirty === 1 ? "" : "s"} left)` : ""}. Rest in a bed once a day to learn faster.</p>
      <h4>This room is good for</h4><div class="gchips">${cf.caps.map((c) => `<span class="gchip static">${esc(c)}</span>`).join("")}</div>
      <h4>Theme</h4><div class="themes">${themes}</div>
      <p class="touch-hint">A new theme takes ${C.themeCost.paint} paint (you have ${g.player.inv?.paint || 0}). Going back to Homestead is free.</p>`;
  }

  build_layouts() {
    const g = this.g, p = g.player, sc = g.sceneId;
    const list = (p.layouts || []).map((l, i) => ({ ...l, i })).filter((l) => l.scene === sc);
    const rows = list.map((l) => `<div class="journal-entry"><p><b>${esc(l.name)}</b> · ${l.items.length} thing${l.items.length === 1 ? "" : "s"}</p>
      <div class="btn-row">${this.op("g_layout_apply", { idx: l.i }, "Arrange like this", { ok: "Arranged." })}${this.op("g_layout_delete", { idx: l.i }, "Forget", { alt: true })}</div></div>`).join("");
    return `<p class="touch-hint">Save how things are arranged here, then put them back that way later. Things in your bag are placed too.</p>
      ${rows || `<p class="touch-hint">No saved layouts here yet.</p>`}
      <h4>Save the current layout</h4><div class="form-row"><input class="ginput" data-ref="layoutName" maxlength="40" placeholder="Name it, e.g. Winter"></div>
      <button class="gbtn" data-a="layoutSave">Save</button>`;
  }

  build_changes() {
    const g = this.g, log = (g.world.buildLog || []).slice().reverse();
    const admin = g.me.role === "admin";
    const when = (ts) => { const m = Math.round((Date.now() / 1000 - ts) / 60); return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
    const rows = log.map((e) => `<div class="journal-entry ${e.undone ? "muted" : ""}"><p><b>${esc(g.nameOf(e.by))}</b> ${esc(e.label)} <span class="touch-hint">· ${when(e.ts)}${e.undone ? " · undone" : ""}</span></p>
      ${!e.undone && (admin || e.by === g.me.id) && e.op !== "plan" ? `<div class="btn-row">${this.op("g_undo", { entry: e.id }, "Undo", { alt: true, ok: "Undone." })}</div>` : ""}</div>`).join("");
    return `<p class="touch-hint">${admin ? "You can undo anyone's change." : "You can undo your own changes; an administrator can undo anyone's."}</p>${rows || `<p class="touch-hint">Nothing changed yet.</p>`}`;
  }

  panel_sel(pid) {
    const g = this.g, C = g.content, p = g.player;
    const o = (g.world.placed || []).find((q) => q.id === pid);
    if (!o) return null;
    const it = C.items[o.kind], admin = g.me.role === "admin", mine = o.owner === g.me.id;
    const may = admin || mine || (o.share === "family" && g.me.settings?.build !== false);
    const paintable = C.paintable.includes(o.kind);
    const swatches = paintable ? Object.entries(C.paintColors).map(([k, hex]) => `<button class="sw ${o.color === k ? "on" : ""}" style="background:${hex}" title="${k}" data-a="op" data-op="g_paint" data-args='${esc(JSON.stringify({ pid, color: k }))}' ${may && (p.inv?.paint || 0) > 0 ? "" : "disabled"}></button>`).join("")
      + `<button class="sw natural ${!o.color ? "on" : ""}" title="Natural" data-a="op" data-op="g_paint" data-args='${esc(JSON.stringify({ pid, color: null }))}' ${may ? "" : "disabled"}>✕</button>` : "";
    return this.head(it.name) + `<div class="panel-body">
      <p class="touch-hint">Made by ${mine ? "you" : esc(g.nameOf(o.owner))} · ${o.share === "family" ? "the family can rearrange it" : "only its maker (and administrators) can rearrange it"}</p>
      ${may ? `<div class="btn-row"><button class="gbtn" data-a="bmove" data-pid="${pid}">Move (M)</button>
        <button class="gbtn alt" data-a="bturn" data-dir="-1" title="Turn left">⟲</button><button class="gbtn alt" data-a="bturn" data-dir="1" title="Turn right">⟳</button>
        <button class="gbtn alt" data-a="bpickup">Pick up</button></div>` : `<p class="touch-hint">Ask ${esc(g.nameOf(o.owner))} to share it with the family if you'd like to rearrange it.</p>`}
      ${paintable ? `<h4>Paint</h4><div class="swatches">${swatches}</div><p class="touch-hint">Each coat takes 1 paint (you have ${p.inv?.paint || 0}). Make paint at the workbench.</p>` : ""}
      ${mine || admin ? `<h4>Sharing</h4><div class="btn-row">${this.op("g_share", { pid, share: "owner" }, "Just me", { alt: o.share === "family" })}${this.op("g_share", { pid, share: "family" }, "The family", { alt: o.share !== "family" })}</div>` : ""}
      <div class="btn-row" style="margin-top:10px"><button class="gbtn alt" data-a="bdesel">Done</button></div></div>`;
  }

  panel_site(sid) {
    const g = this.g, C = g.content, p = g.player, W = g.world;
    const s = (W.sites || []).find((q) => q.id === sid);
    if (!s) return null;
    const spec = C.blueprints[s.bp], admin = g.me.role === "admin", mine = s.owner === g.me.id;
    let body = "";
    const helpers = Object.entries(s.by || {}).sort((a, b) => b[1] - a[1]).map(([m]) => esc(g.nameOf(Number(m))));
    if (s.status === "planned") {
      body = `<p>Planned by <b>${mine ? "you" : esc(g.nameOf(s.owner))}</b>. Waiting for an administrator to approve it.</p>
        <div class="btn-row">${admin ? this.op("g_approve", { sid, yes: true }, "Approve", { ok: "Approved." }) + this.op("g_approve", { sid, yes: false }, "Set aside", { alt: true, ok: "Set aside." }) : ""}
        ${mine && !admin ? this.op("g_site_cancel", { sid }, "Call it off", { alt: true, ok: "Called off." }) : ""}</div>`;
    } else if (s.status === "building") {
      const stage = spec.stages[s.stage];
      const needs = Object.entries(stage.needs).map(([k, n]) => {
        const got = s.got[k] || 0, have = p.inv?.[k] || 0, left = n - got;
        return `<div class="recipe">${iconImg(k)}<div><b>${esc(C.items[k].name)}</b><small>${got} of ${n} given · you have ${have}</small>
          <div class="bar"><i style="width:${(got / n) * 100}%"></i></div></div>
          ${left > 0 ? this.op("g_site_give", { sid, item: k, n: Math.min(left, have) }, have ? `Give ${Math.min(left, have)}` : "Need more", { disabled: !have, ok: "Thank you!" }) : `<span class="gchip static">✓</span>`}</div>`;
      }).join("");
      const ready = Object.entries(stage.needs).every(([k, n]) => (s.got[k] || 0) >= n);
      const blocked = stage.requires === "pump" && !W.objects.pump?.repaired;
      body = `<div class="coins">Stage ${s.stage + 1} of ${spec.stages.length}: <b>${esc(stage.name)}</b></div>
        ${needs || `<p class="touch-hint">No materials needed for this stage, just work.</p>`}
        <div class="drive"><span>Work</span><span class="bar"><i style="width:${(s.work / stage.work) * 100}%"></i></span><span>${s.work}/${stage.work}</span></div>
        <div class="btn-row"><button class="gbtn" data-a="work" data-sid="${sid}" ${ready && !blocked ? "" : "disabled"}>${blocked ? "The pump needs fixing" : ready ? "Work on it" : "Bring materials first"}</button></div>
        <p class="touch-hint">Anyone can give materials and lend a hand. Each round of work takes a couple of seconds.</p>
        ${(mine || admin) ? `<div class="btn-row">${this.op("g_site_cancel", { sid }, "Call it off", { alt: true, ok: "Called off. Materials went back." })}</div>` : ""}`;
    } else {
      if (s.bp === "shed") {
        const box = s.data.store || {}, priv = s.data.access === "owner";
        const canUse = !priv || mine;
        const line = (k, n, mode) => `<div class="recipe">${iconImg(k)}<div><b>${esc(C.items[k]?.name || k)}</b><small>${n}</small></div>
          <div class="btn-row">${this.op("g_site_store", { sid, mode, item: k, n: 1 }, mode === "put" ? "Put 1" : "Take 1", { alt: true })}${n > 1 ? this.op("g_site_store", { sid, mode, item: k, n }, `All ${n}`, { alt: true }) : ""}</div></div>`;
        body = canUse ? `<h4>On the shelves</h4>${Object.entries(box).map(([k, n]) => line(k, n, "take")).join("") || `<p class="touch-hint">Empty.</p>`}
          <h4>Your bag</h4>${Object.entries(p.inv || {}).filter(([k, n]) => n > 0).map(([k, n]) => line(k, n, "put")).join("") || `<p class="touch-hint">Nothing to put away.</p>`}`
          : `<p class="touch-hint">${esc(g.nameOf(s.owner))} keeps this shed private.</p>`;
        if (mine || admin) body += `<h4>Who can use it</h4><div class="btn-row">${this.op("g_site_access", { sid, access: "family" }, "The family", { alt: priv })}${this.op("g_site_access", { sid, access: "owner" }, "Just " + (mine ? "me" : esc(g.nameOf(s.owner))), { alt: !priv })}</div>`;
      } else if (s.bp === "greenhouse") {
        const beds = W.farming?.beds?.[sid] || [];
        body = beds.map((b, i) => `<div class="journal-entry"><h4>Bed ${i + 1}</h4>${this.farmControls(b, "bed", sid, i)}</div>`).join("") +
          `<p class="touch-hint">Greenhouse beds grow faster and give extra produce. Water them by hand.</p>`;
      } else if (s.bp === "shelter") {
        body = `<p>Bring your companion here and choose Rest at shelter from its panel. Companions also come here to sleep after dark.</p>
          <p class="touch-hint">New wild sailbacks find the valley sooner now.</p>`;
      } else if (s.bp === "pond") {
        body = `<p class="touch-hint">Dug, lined and filled by the family. Glowmoths like the water at night.</p>`;
      }
      if (mine || admin) {
        body += this.confirming === "down:" + sid
          ? `<div class="btn-row">${this.op("g_site_demolish", { sid }, "Yes, take it down", { ok: "Taken down. Half the materials were saved." })}<button class="gbtn alt" data-a="confirm" data-what="">Keep it</button></div>`
          : `<div class="btn-row" style="margin-top:10px"><button class="gbtn alt small" data-a="confirm" data-what="down:${sid}">Take it down…</button></div>`;
      }
    }
    return this.head(spec.name) + `<div class="panel-body">
      ${s.status === "done" ? `<p class="touch-hint">Built by ${helpers.join(", ") || esc(g.nameOf(s.owner))}.</p>` : helpers.length ? `<p class="touch-hint">Helping so far: ${helpers.join(", ")}</p>` : ""}
      ${body}
      ${g.build ? `<div class="btn-row" style="margin-top:10px"><button class="gbtn alt" data-a="bdesel">Done</button></div>` : ""}</div>`;
  }

  stationRecipes(station) {
    return Object.entries(this.g.content.recipes).filter(([, recipe]) => (recipe.station || "workbench") === station);
  }

  workshopNeeds(needs) {
    const g = this.g, inv = g.player.inv || {};
    const canTakeChest = g.player.canTakeChest ?? (g.me.settings?.chest_take !== false);
    const chest = canTakeChest ? g.world.chest || {} : {};
    let can = true;
    const html = Object.entries(needs).map(([item, n]) => {
      const have = (inv[item] || 0) + (chest[item] || 0);
      can = can && have >= n;
      return `<span class="need ${have < n ? "miss" : ""}">${this.itemName(item, n)}</span>`;
    }).join(" ");
    return { can, html };
  }

  recipeRows(station, pid) {
    const p = this.g.player, C = this.g.content;
    return this.stationRecipes(station).map(([k, r]) => {
      const it = C.items[k];
      const needs = this.workshopNeeds(r.needs);
      const have = k === "comb" && p.tools.includes("comb");
      const verb = station === "loom" ? "Weave" : "Craft";
      return `<div class="recipe">${iconImg(k)}<div><b>${esc(it.name)}${r.makes ? ` <span class="touch-hint">× ${r.makes}</span>` : ""}</b><small>${esc(it.desc)}</small><div>${needs.html}</div></div>
        <button class="gbtn" data-a="craft" data-recipe="${k}"${pid ? ` data-station="${esc(pid)}"` : ""} ${needs.can && !have ? "" : "disabled"}>${have ? "Have" : verb}</button></div>`;
    }).join("");
  }

  panel_craft(tab = "recipes") {
    const tabs = this.tabs("craft", tab, [["recipes", "Recipes"], ["tools", "Tool care"]]);
    const body = tab === "tools" ? this.toolCare() : this.recipeRows("workbench");
    return this.head("Workbench") + `<div class="panel-body">${tabs}${body}<p class="touch-hint">Uses your bag first, then family chest stock you can take.</p></div>`;
  }

  panel_loom(pid) {
    const loom = (this.g.world.placed || []).find((o) => o.kind === "loom" && o.id === pid);
    if (!loom) return null;
    return this.head("Handloom") + `<div class="panel-body">${this.recipeRows("loom", pid)}<p class="touch-hint">Make cord at the workbench.</p></div>`;
  }

  toolCare() {
    const g = this.g, p = g.player, C = g.content;
    const research = this.workshopNeeds(C.toolService.research);
    const repair = this.workshopNeeds(C.toolService.repair);
    const upgrade = this.workshopNeeds(C.toolService.reinforce);
    const study = p.reinforcedTools ? "" : `<div class="journal-entry"><p>Experiment with a plank and cord to unlock reinforcement.</p>
      <p>${research.html}</p>${this.op("g_tool_research", {}, "Research reinforced tools", { disabled: !research.can, ok: "Learned to reinforce tools." })}</div>`;
    const rows = Object.entries(p.toolCondition || {}).map(([id, condition]) => {
      const name = C.tools[id].name, lower = name.toLowerCase(), reinforced = condition.quality === "reinforced";
      const repairButton = this.op("g_tool_service", { tool: id, action: "repair" }, `Repair ${lower}`,
        { disabled: condition.percent >= 100 || !repair.can, ok: `Repaired ${lower}.` });
      const upgradeButton = p.reinforcedTools && !reinforced ? this.op("g_tool_service", { tool: id, action: "reinforce" }, `Reinforce ${lower}`,
        { disabled: !upgrade.can, ok: `Reinforced ${lower}.` }) : "";
      return `<div class="journal-entry"><p><b>${esc(name)}</b> · ${reinforced ? "Reinforced" : "Standard"} · ${Math.round(condition.percent)}% condition</p>
        <div class="btn-row">${repairButton}${upgradeButton}</div></div>`;
    }).join("");
    return `${study}<p class="touch-hint">Repair: ${repair.html}${p.reinforcedTools ? ` · Reinforce: ${upgrade.html}` : ""}</p>${rows}`;
  }

  mealEffect(meal, remaining = meal.budget) {
    const coverage = remaining < 0.01 ? "less than 0.01 XP earned" : `your next ${Number(remaining.toFixed(2))} XP`;
    return `+${Math.round(meal.bonus * 100)}% ${esc(this.g.content.skills[meal.skill])} on ${coverage} in that skill.`;
  }

  panel_cook() {
    const g = this.g, C = g.content, inv = g.player.inv || {};
    const powered = g.world.objects.solar?.powered;
    const rows = Object.entries(C.meals).map(([item, meal]) => {
      const dish = C.items[item];
      const ingredients = Object.entries(meal.needs);
      const canCook = powered && ingredients.every(([k, n]) => (inv[k] || 0) >= n);
      const needs = ingredients.map(([k, n]) => `<span class="need ${(inv[k] || 0) < n ? "miss" : ""}">${this.itemName(k, n)}</span>`).join(" ");
      return `<div class="recipe"><div class="bp-glyph" aria-hidden="true">◒</div><div><b>${esc(dish.name)}</b>
        <small>${this.mealEffect(meal)}</small><div>${needs}</div></div>
        ${this.op("g_cook", { recipe: item }, `Cook ${dish.name.toLowerCase()}`, { disabled: !canCook, ok: `Cooked ${dish.name.toLowerCase()}.` })}</div>`;
    }).join("");
    return this.head("Cottage stove") + `<div class="panel-body">
      <p class="touch-hint">${powered ? "Cook with ingredients from your bag. Eat the meal from your bag when you want its bonus." : "Clean the solar panels to power the stove."}</p>${rows}</div>`;
  }

  panel_journal(tab = "finds") {
    const g = this.g, C = g.content, found = g.world.found || {}, p = g.player;
    const tabs = [["finds", "Discoveries"], ["creatures", "Creatures"], ["notes", "Notes"]]
      .map(([k, l]) => `<button class="gbtn ${k === tab ? "" : "alt"}" data-a="jtab" data-tab="${k}">${l}</button>`).join(" ");
    let body = "";
    if (tab === "finds") {
      const rows = [];
      for (const [k, d] of Object.entries(C.discoveries)) {
        const f = found[k];
        rows.push(f ? `<div class="journal-entry"><b>${esc(d.name)}</b><p>${esc(d.text)}</p><p class="touch-hint">Found by ${esc(g.nameOf(f.by))}</p></div>`
          : `<div class="journal-entry locked-entry"><b>Undiscovered ${d.kind}</b><p>???</p></div>`);
      }
      for (const [k, d] of Object.entries(C.lore)) {
        const f = found[k];
        rows.push(f ? `<div class="journal-entry"><b>${esc(d.title)}</b><p class="lore">“${esc(d.text)}”</p></div>`
          : `<div class="journal-entry locked-entry"><b>A missing logbook page</b><p>Somewhere around the homestead…</p></div>`);
      }
      body = rows.join("");
    } else if (tab === "creatures") {
      const rows = Object.entries(g.world.creatures || {}).map(([cid, c]) => {
        const r = p.rel?.[cid];
        if (!r && !c.name) return "";
        const trust = Math.round(r?.trust || 0);
        const who = c.name ? `${esc(c.name)} <span class="touch-hint">(${c.owner === g.me.id ? "your companion" : "companion of " + esc(g.nameOf(c.owner))})</span>` : `Wild sailback · ${esc(c.markings)}`;
        return `<div class="journal-entry"><b>${who}</b>
          <div class="drive"><span>Your trust</span><span class="bar"><i style="width:${trust}%"></i></span><span>${trust}</span></div>
          ${r ? `<p>Watched for ${Math.round(r.fam / 60)} min · fed from hand ${r.hand}× · startled ${r.startle}×</p>` : ""}</div>`;
      }).join("");
      body = rows || `<p class="touch-hint">Sailbacks live in the Fernwild. Stand quietly nearby and watch.</p>`;
    } else {
      const notes = (p.notes || []).map((n) => `<div class="journal-entry"><p>${esc(n.text)}</p><p class="touch-hint">${new Date(n.ts * 1000).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p></div>`).join("");
      body = `<div style="display:flex;gap:8px;margin:6px 0 10px"><input class="ginput" data-ref="note" maxlength="500" placeholder="Write something down…"><button class="gbtn" data-a="note">Add</button></div>${notes || `<p class="touch-hint">Your own field notes. Only you see these.</p>`}`;
    }
    return this.head("Field journal") + `<div class="panel-body"><div class="btn-row" style="margin:0 0 6px">${tabs}</div>${body}</div>`;
  }

  panel_creature(cid) {
    const g = this.g, C = g.content;
    const rec = g.world.creatures?.[cid];
    const c = g.creatures.list.get(cid);
    if (!rec || !c) return null;
    const rel = g.player.rel?.[cid] || { trust: 0, fam: 0, hand: 0, food: 0, chase: 0, cmd: {} };
    const mine = rec.owner === g.me.id;
    const simple = g.me.settings?.simple;
    const care = g.world.companionCare?.[cid];
    const [title, why] = care?.napping ? ["Napping", "Resting at the sailback shelter."] : (BEHAVIOR_TEXT[c.beh] || ["…", ""]);
    let reason = why;
    if (!care?.napping && c.beh === "flee" && c.why === "memory") reason = "It remembers being chased.";
    if (!care?.napping && c.beh === "investigate" && c.lookAt === g.me.id) {
      const comfort = Math.round(g.creatures.comfort(c, { id: g.me.id, relAll: { [cid]: rel } }));
      reason = `Curious about you. It's comfortable about ${Math.max(1, Math.round(comfort / 40))} steps away.`;
    }
    const trust = Math.round(rel.trust || 0);
    const name = rec.name ? esc(rec.name) : "Wild sailback";
    const ownerLine = rec.owner ? (mine ? "Your companion" : `${esc(g.nameOf(rec.owner))}'s companion`) : `${esc(rec.markings)} markings · ${rec.traits.boldness < 0.45 ? "shy" : rec.traits.boldness > 0.7 ? "bold" : "steady"}, ${rec.traits.curiosity > 0.7 ? "very curious" : "curious"}`;
    const amber = g.player.inv?.amberfruit || 0;
    const offering = g.offer && g.offer.cid === cid;
    const canBond = !rec.owner && trust >= C.trustBond && rel.hand >= C.bondFeeds;
    const bar = (label, v, color) => `<div class="drive"><span>${label}</span><span class="bar"><i style="width:${Math.round(v * 100)}%;${color ? `background:${color}` : ""}"></i></span><span>${Math.round(v * 100)}</span></div>`;
    let carePanel = care ? `<h4>Care</h4>${bar("Fullness", care.fullness, "#ef9f45")}${bar("Rest", care.rest, "#a99be0")}` : "";
    if (care && mine) {
      const settings = C.companionCare;
      const close = Math.hypot(g.meState.x - c.x, g.meState.y - c.y) <= settings.reach;
      const shelter = g.companionShelter(c);
      const tip = care.napping ? "A command will wake it early." : !close ? "Get a little closer to care for your companion." :
        !shelter ? "Bring your companion beside a finished shelter to rest." : care.rest >= settings.napBelow ? "Your companion is well rested." : "A short nap restores rest.";
      carePanel += `<div class="btn-row">
        ${this.op("g_companion_care", { cid, action: "feed" }, "Feed amberfruit", { disabled: !amber || !close || care.napping || care.fullness >= settings.feedBelow, ok: "Your companion ate an amberfruit." })}
        ${this.op("g_companion_care", { cid, action: "nap" }, "Rest at shelter", { alt: true, disabled: !close || !shelter || care.napping || care.rest >= settings.napBelow, ok: "Your companion settled down for a nap." })}
        </div><p class="touch-hint">${tip}</p>`;
    }
    let actions = "";
    if (canBond) {
      actions += `<h4>It trusts you</h4><p class="touch-hint">It nuzzled your hand. Give it a name to make it your companion.</p>
        <div style="display:flex;gap:8px"><input class="ginput" data-ref="cname" maxlength="20" placeholder="Name"><button class="gbtn" data-a="bond" data-cid="${cid}">Bond</button></div>`;
    }
    if (!mine) {
      actions += `<h4>Offer food</h4><div class="btn-row">
        <button class="gbtn" data-a="offer" data-cid="${cid}" ${amber && !offering ? "" : "disabled"}>${offering && g.offer.mode === "hand" ? "Holding out fruit…" : "Hold out amberfruit"}</button>
        <button class="gbtn alt" data-a="toss" data-cid="${cid}" ${amber ? "" : "disabled"}>Toss amberfruit</button></div>
        <p class="touch-hint">${amber ? `You have ${amber} amberfruit. ` : "Pick amberfruit from the bushes first. "}${trust < 14 ? "It's too wary to eat from your hand yet. Watch quietly, or toss fruit and step back." : "Stand still while you hold it out."}</p>`;
    } else {
      const cmd = rec.cmd || "follow";
      const strengths = rel.cmd || {};
      const praiseOn = g.praiseUntil > performance.now();
      actions += `<h4>Commands</h4><div class="btn-row">
        ${C.commands.map((k) => `<button class="gbtn ${cmd === k && k !== "come" ? "" : "alt"}" data-a="command" data-cid="${cid}" data-cmd="${k}">${k[0].toUpperCase() + k.slice(1)}</button>`).join("")}</div>
        <div class="btn-row"><button class="gbtn ${praiseOn ? "" : "alt"}" data-a="praise" data-cid="${cid}">Praise</button>
        <button class="gbtn ${praiseOn ? "" : "alt"}" data-a="treat" data-cid="${cid}" ${amber ? "" : "disabled"}>Give a treat</button>
        ${g.player.tools.includes("comb") ? `<button class="gbtn alt" data-a="groom" data-cid="${cid}">Groom</button>` : ""}</div>
        <p class="touch-hint">${praiseOn ? "It did what you asked — reward it now!" : "Reward it right after it does what you ask. That's how it learns."}</p>
        ${simple ? "" : `<h4>What it has learned from you</h4>${C.commands.map((k) => bar(k[0].toUpperCase() + k.slice(1), strengths[k] || 0, "#8fd0a0")).join("")}`}`;
    }
    const drives = simple ? "" : `<h4>Drives</h4>
      ${care ? "" : bar("Hunger", c.drives.hunger, "#ef9f45") + bar("Energy", c.drives.energy, "#a99be0")}${bar("Curiosity", c.drives.curiosity, "#f2c45a")}${bar("Fear", c.drives.fear, "#ec6a4c")}
      <h4>Its memories of you</h4>
      ${bar("Food", rel.food || 0, "#f0a43a")}${bar("Being chased", rel.chase || 0, "#ec6a4c")}
      <p class="touch-hint">Watched for ${Math.round((rel.fam || 0) / 60)} min · fed from hand ${rel.hand || 0}×</p>`;
    return this.head(rec.name || "Sailback") + `<div class="panel-body">
      <p class="touch-hint" style="margin-top:-4px">${ownerLine}</p>
      <div class="thought"><span class="ico">${THOUGHT_ICON[care?.napping ? "sleepy" : c.mood] || "🍃"}</span><div><b>${esc(title)}</b><small>${esc(reason)}</small></div></div>
      ${bar("Your trust", trust / 100, "#e9c77f")}
      ${carePanel}${actions}${drives}
      ${!rec.owner ? `<div class="btn-row"><button class="gbtn ${g.soft ? "" : "alt"}" data-a="soft">${g.soft ? "Walking softly ✓" : "Walk softly"}</button></div>
        <p class="touch-hint">Moving softly (or holding Shift) lets you get closer without startling it.</p>` : ""}
    </div>`;
  }

  panel_finish() {
    const g = this.g, C = g.content;
    return this.head("Choose a finish") + `<div class="panel-body"><p>The old varnish is gone. What finish should the sideboard have?</p>
      <div class="swatch-row">${Object.entries(C.finishes).map(([k, col]) => `<button style="background:${col}" data-a="finish" data-finish="${k}" title="${k}"></button>`).join("")}</div>
      <p class="touch-hint">Natural, sage, amber or slate. Then paint it on with the brush.</p></div>`;
  }
}
