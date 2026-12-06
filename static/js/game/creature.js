// A readable creature mind: drives + context + remembered associations + commands.
// The scene host runs this for everyone; other players see the published result.

import { netSample, netFollow } from "./netsmooth.js";
import { api } from "../api.js";

const NIGHT = (min) => min >= 21 * 60 || min < 5 * 60;
const rnd = (a, b) => a + Math.random() * (b - a);
const lerp = (a, b, t) => a + (b - a) * t;
const relOf = (p, c) => (p && p.relAll && p.relAll[c.id]) || {};

export const BEHAVIOR_TEXT = {
  wander: ["Ambling", "Wandering its range, nibbling here and there."],
  graze: ["Grazing", "Hungry, so it's browsing the silverleaf."],
  eat: ["Eating", "Munching happily."],
  investigate: ["Curious", "Curious about you. Stay still and it may come closer."],
  hesitate: ["Unsure", "It wants the fruit, but you're still a bit of a stranger."],
  approach: ["Coming closer", "Coming for the fruit in your hand…"],
  toss: ["Going for the fruit", "It spotted the amberfruit on the ground."],
  flee: ["Startled!", "Something came at it too fast."],
  wary: ["Wary", "It remembers being chased, so it keeps its distance."],
  rest: ["Resting", "Taking a breather in the grass."],
  sleep: ["Asleep", "Sailbacks curl up and sleep after dark."],
  follow: ["Following", "Sticking close to its companion."],
  stay: ["Staying", "Waiting where it was asked to stay."],
  come: ["Coming!", "Coming when called."],
  ignore: ["Distracted", "It heard you, but something else has its attention."],
  feeder: ["At the feeder", "Hungry, so it's heading for the feeder."],
  content: ["Content", "Happy to be near someone it trusts."],
};

export class CreatureSim {
  constructor(game) {
    this.game = game;
    this.list = new Map();      // id -> sim state
    this.events = [];
    this.seenCmds = new Set();
  }

  sync(records, scene) {
    // Keep sim entries for creatures in this scene
    for (const [id, rec] of Object.entries(records)) {
      if (rec.scene !== scene) { this.list.delete(id); continue; }
      let c = this.list.get(id);
      if (!c) {
        c = {
          id, rec, x: rec.x, y: rec.y, nx: rec.x, ny: rec.y, vx: 0, vy: 0, facing: Math.random() < 0.5 ? -1 : 1,
          phase: Math.random() * 6, beh: rec.owner ? "follow" : "wander", mood: "calm", target: null, think: 0,
          behT: 0, idle: rnd(1, 3), eatT: 0, eatAnim: 0, sleepAnim: 0, sail: 0.5, look: 0, blinkT: rnd(2, 5),
          drives: { hunger: 0.35 + Math.random() * 0.3, energy: 0.8, curiosity: 0.3, fear: 0 },
          lastThreat: null, stayAt: null, pendingCmd: null, ignoreT: 0, content: 0,
        };
        this.list.set(id, c);
      }
      c.rec = rec;
    }
    for (const id of [...this.list.keys()]) if (!records[id] || records[id].scene !== scene) this.list.delete(id);
  }

  comfort(c, p) {
    const rec = c.rec;
    if (rec.owner && rec.owner === p.id) return 0;
    const rel = relOf(p, c);
    const trust = rel.trust || 0, chase = rel.chase || 0;
    const bold = rec.traits?.boldness ?? 0.5;
    const base = rec.owner ? lerp(150, 40, trust / 100) : lerp(250, 46, Math.min(1, trust / 100));
    return base * (1.25 - bold * 0.5) * (1 + chase * 0.7);
  }

  /** Host-side brain update. players: [{id, x, y, vx, vy, moving, slow, offer, rel, name, still}] */
  think(c, players, ctx) {
    const d = c.drives;
    const rec = c.rec;
    const owner = rec.owner ? players.find((p) => p.id === rec.owner) : null;
    const night = NIGHT(ctx.minutes);
    // --- fear from people who come too close too fast
    let threat = null, worst = 0;
    for (const p of players) {
      if (rec.owner === p.id) continue;
      const dist = Math.hypot(p.x - c.x, p.y - c.y);
      const comfort = this.comfort(c, p);
      if (dist < comfort) {
        const speed = Math.hypot(p.vx, p.vy);
        const toward = speed > 1 ? ((c.x - p.x) * p.vx + (c.y - p.y) * p.vy) / (dist * speed + 1e-6) : 0;
        let s = 0;
        if (p.moving && !p.slow && toward > 0.2) s = (1 - dist / comfort) * 1.4;
        else if (p.moving && dist < comfort * 0.45) s = (p.slow ? 0.25 : 0.7) * (1 - dist / comfort);
        if (s > worst) { worst = s; threat = p; }
      }
    }
    d.fear = Math.min(1, d.fear + worst * 0.6);
    // --- curiosity grows when a person stands quietly nearby
    const still = players.filter((p) => !p.moving && Math.hypot(p.x - c.x, p.y - c.y) < 340 && p.id !== rec.owner);
    const cur = rec.traits?.curiosity ?? 0.6;
    d.curiosity = Math.max(0, Math.min(1, d.curiosity + (still.length ? 0.06 * cur : -0.03)));

    const set = (beh, target, why) => {
      if (c.beh !== beh) { c.beh = beh; c.behT = 0; }
      c.target = target; c.why = why || null;
    };
    const care = ctx.care?.[c.id];
    // --- commands from the companion
    for (const cmd of ctx.cmds) {
      const key = `${cmd.cid}:${cmd.t}`;
      if (cmd.cid !== c.id || this.seenCmds.has(key)) continue;
      this.seenCmds.add(key);
      const p = players.find((q) => q.id === cmd.by);
      const strength = relOf(p, c).cmd?.[cmd.cmd] || 0;
      let chance = 0.35 + 0.65 * strength;
      if (d.hunger > 0.75) chance *= 0.6;
      if (night) chance *= 0.8;
      c.pendingCmd = { ...cmd, tries: 0 };
      if (Math.random() < chance) this.comply(c, cmd);
      else { c.ignoreT = 2.5; c.pendingCmd.retry = 4; }
    }
    if (c.pendingCmd && c.pendingCmd.retry !== undefined) {
      c.pendingCmd.retry -= 0.35;
      if (c.pendingCmd.retry <= 0) this.comply(c, c.pendingCmd);
    }

    if (c.eatT > 0) { set("eat", null); return; }
    if (d.fear > 0.6 && threat) {
      c.lastThreat = threat.id;
      const ang = Math.atan2(c.y - threat.y, c.x - threat.x) + rnd(-0.5, 0.5);
      const dist = rnd(160, 260);
      if (c.beh !== "flee") this.events.push({ cid: c.id, type: "startled", by: threat.id });
      set("flee", this.game.walkTarget(c.x + Math.cos(ang) * dist, c.y + Math.sin(ang) * dist * 0.6), (relOf(threat, c).chase || 0) > 0.3 ? "memory" : null);
      return;
    }
    if (c.beh === "flee" && c.behT < 2.2) return;
    if (c.ignoreT > 0) { set("ignore", null); return; }
    if (rec.owner && c.pendingCmd?.cmd === "come" && c.pendingCmd.complied && owner) {
      if (Math.hypot(owner.x - c.x, owner.y - c.y) > 70) { set("come", { follow: owner.id }); return; }
      c.pendingCmd = null;
    }
    // --- food held out in a hand
    const handOffer = players.find((p) => p.offer && p.offer.mode === "hand" && p.offer.cid === c.id);
    if (handOffer) {
      const trust = relOf(handOffer, c).trust || 0;
      const willing = rec.owner === handOffer.id || trust >= 14 || (relOf(handOffer, c).food || 0) > 0.25;
      const dist = Math.hypot(handOffer.x - c.x, handOffer.y - c.y);
      if (dist < 380) {
        if (willing && !handOffer.moving) { set("approach", { follow: handOffer.id, hand: true }); return; }
        set("hesitate", { x: c.x, y: c.y, look: handOffer.id }); return;
      }
    }
    // --- tossed fruit on the ground
    for (const p of players) {
      if (!(p.offer && p.offer.mode === "toss" && p.offer.cid === c.id)) continue;
      const fx = p.offer.x, fy = p.offer.y;
      const near = players.some((q) => Math.hypot(q.x - fx, q.y - fy) < this.comfort(c, q) * 0.55 && q.id !== rec.owner);
      if (Math.hypot(fx - c.x, fy - c.y) < 420) {
        if (!near) { set("toss", { x: fx, y: fy, by: p.id }); return; }
        set("hesitate", { x: c.x, y: c.y, look: p.id }); return;
      }
    }
    // --- sleep at night
    if (night && d.fear < 0.2 && !(owner && owner.moving && rec.cmd === "follow")) {
      // companions head for the shelter if the family has built one
      const home = rec.owner && ctx.shelter;
      if (home && c.beh !== "sleep" && Math.hypot(home.x - c.x, home.y - c.y) > 30) { set("wander", home); return; }
      set("sleep", null); return;
    }
    if (care && rec.cmd !== "stay" && !owner?.moving && care.fullness <= this.game.content.companionCare.feederFullness) {
      const feeder = this.feederTarget(c, ctx.feeders);
      if (feeder) { set("feeder", feeder); return; }
    }
    // --- companion behaviour
    if (rec.owner && owner && !c.pendingCmd?.waiting) {
      if (rec.cmd === "stay") {
        if (!c.stayAt) c.stayAt = { x: c.x, y: c.y };
        set("stay", Math.hypot(c.stayAt.x - c.x, c.stayAt.y - c.y) > 30 ? c.stayAt : null); return;
      }
      c.stayAt = null;
      const dist = Math.hypot(owner.x - c.x, owner.y - c.y);
      if (dist > 150) { set("follow", { follow: owner.id }); return; }
      if (c.beh === "follow" && dist > 95) return;
      c.content = Math.min(1, c.content + 0.05);
      if (c.idle > 0) { set("content", null); return; }
      set("wander", this.game.walkTarget(owner.x + rnd(-140, 140), owner.y + rnd(-50, 60)));
      c.idle = rnd(3, 6);
      return;
    }
    // --- wild behaviour
    if (!care && d.hunger > 0.55) { this.pickGraze(c, ctx, set); return; }
    if (d.curiosity > 0.42 && still.length) {
      const p = still.sort((a, b) => Math.hypot(a.x - c.x, a.y - c.y) - Math.hypot(b.x - c.x, b.y - c.y))[0];
      const comfort = this.comfort(c, p);
      const dist = Math.hypot(p.x - c.x, p.y - c.y);
      if ((relOf(p, c).chase || 0) > 0.45 && (relOf(p, c).trust || 0) < 30) { set("wary", { x: c.x, y: c.y, look: p.id }); return; }
      if (dist > comfort * 1.08) {
        const ang = Math.atan2(c.y - p.y, c.x - p.x);
        set("investigate", this.game.walkTarget(p.x + Math.cos(ang) * comfort, p.y + Math.sin(ang) * comfort * 0.6), p.id);
      } else set("investigate", { x: c.x, y: c.y, look: p.id });
      c.lookAt = p.id;
      return;
    }
    if (c.beh === "wander" && c.target && Math.hypot(c.target.x - c.x, c.target.y - c.y) > 8) return;
    if (c.idle > 0) { set(d.energy < 0.4 ? "rest" : "wander", null); return; }
    const range = ctx.range;
    set("wander", this.game.walkTarget(range[0] + rnd(-range[2], range[2]), range[1] + rnd(-range[3], range[3])));
    c.idle = rnd(2.5, 6);
  }

  pickGraze(c, ctx, set) {
    if (c.beh === "graze" && c.target) return set("graze", c.target);
    const s = ctx.plants.length ? ctx.plants[(Math.random() * ctx.plants.length) | 0] : { x: c.x + rnd(-100, 100), y: c.y + rnd(-30, 30) };
    set("graze", this.game.walkTarget(s.x + rnd(-30, 30), s.y + rnd(6, 24)));
  }

  feederTarget(c, feeders) {
    // Approach from whichever side has room for a sailback's whole body.
    let closest = 450, target = null;
    const offset = 66;
    const walkable = (x, y) => this.game.walkableFor(x, y);
    for (const feeder of feeders) {
      if (!feeder.stock) continue;
      for (const [dx, dy] of [[offset, 0], [-offset, 0], [0, offset], [0, -offset]]) {
        const x = feeder.x + dx, y = feeder.y + dy;
        const distance = Math.hypot(c.x - x, c.y - y);
        if (distance < closest && walkable(x, y) && this.game.nav.lineClear(c.x, c.y, x, y, walkable)) {
          closest = distance;
          target = { x, y, pid: feeder.id };
        }
      }
    }
    return target;
  }

  comply(c, cmd) {
    c.pendingCmd = { ...cmd, complied: true };
    c.ignoreT = 0;
    if (cmd.cmd === "stay") c.stayAt = { x: c.x, y: c.y };
    this.events.push({ cid: c.id, type: "complied", by: cmd.by, cmd: cmd.cmd });
    if (cmd.cmd !== "come") c.pendingCmd = null;
  }

  /** Movement + animation. host=true runs the brain; otherwise follow published states. */
  update(dt, host, players, ctx) {
    for (const c of this.list.values()) {
      const d = c.drives;
      const care = ctx.care?.[c.id];
      c.behT += dt;
      c.blinkT -= dt;
      if (c.blinkT < -0.14) c.blinkT = rnd(2, 5);
      if (care) {
        d.hunger = 1 - care.fullness;
        d.energy = care.rest;
      }
      if (care?.napping) {
        if (care.position) {
          c.x = c.nx = care.position[0];
          c.y = c.ny = care.position[1];
        }
        c.vx = c.vy = c.eatT = c.think = 0;
        c.net = null;
        c.target = c.meal = c.lookAt = null;
        c.beh = "sleep";
        c.why = "shelter";
      } else if (host) {
        if (!care) {
          d.hunger = Math.min(1, d.hunger + dt * (0.0035 + (c.rec.traits?.appetite ?? 0.6) * 0.003));
          d.energy = NIGHT(ctx.minutes) ? Math.max(0, d.energy - dt * 0.01) : Math.min(1, d.energy + dt * 0.004);
        }
        d.fear = Math.max(0, d.fear - dt * 0.22);
        c.idle -= dt;
        c.ignoreT = Math.max(0, c.ignoreT - dt);
        c.think -= dt;
        if (c.think <= 0) { c.think = 0.3 + Math.random() * 0.1; this.think(c, players, ctx); }
        this.steer(c, dt, players, ctx);
        // eating
        if (c.eatT > 0) {
          c.eatT -= dt;
          if (c.eatT <= 0) {
            c.eatT = 0;
            const meal = c.meal;
            c.meal = null;
            if (!care) d.hunger = Math.max(0, d.hunger - (meal?.big ? 0.55 : 0.3));
            if (meal?.event) this.events.push(meal.event);
            if (meal?.event?.mode === "hand") { c.content = 1; c.idle = 2; }
          }
        }
      } else {
        // follow the host's published state smoothly, carried along between updates
        const ox = c.x, oy = c.y;
        netFollow(c, dt, api.now());
        c.vx = (c.x - ox) / Math.max(dt, 1e-3); c.vy = (c.y - oy) / Math.max(dt, 1e-3);
      }
      const speed = Math.hypot(c.vx, c.vy);
      if (Math.abs(c.vx) > 4 && !(c.beh === "approach" && Math.hypot(c.vx, c.vy) < 30)) c.facing = c.vx > 0 ? 1 : -1;
      if ((c.beh === "approach" || c.beh === "eat") && c.faceTo && Math.hypot(c.vx, c.vy) < 30) c.facing = c.faceTo;
      if (c.beh !== "approach" && c.beh !== "eat") { c.faceTo = null; c.faceYaw = null; }
      if (c.look && c.lookAt) {
        const p = players.find((q) => q.id === c.lookAt);
        if (p && speed < 5) c.facing = p.x > c.x ? 1 : -1;
      }
      c.phase += dt * (speed / 9);
      c.moving = speed > 6;
      c.speed = Math.min(1.4, speed / 60);
      const eating = c.beh === "eat" || c.beh === "graze" && c.eatT > 0;
      c.eatAnim += ((eating ? 1 : 0) - c.eatAnim) * Math.min(1, dt * 4);
      c.sleepAnim += ((c.beh === "sleep" ? 1 : 0) - c.sleepAnim) * Math.min(1, dt * 1.5);
      const wantLook = ["investigate", "hesitate", "wary", "approach", "come"].includes(c.beh) ? 1 : 0;
      c.look += (wantLook - c.look) * Math.min(1, dt * 3);
      c.mood = this.moodOf(c);
      const sailTarget = { alarmed: 1, curious: 0.85, happy: 0.95, sleepy: 0.05, hungry: 0.5, content: 0.7 }[c.mood] ?? 0.55;
      c.sail += (sailTarget - c.sail) * Math.min(1, dt * 2.5);
    }
  }

  moodOf(c) {
    const d = c.drives;
    if (c.beh === "flee" || c.beh === "wary") return "alarmed";
    if (c.beh === "sleep") return "sleepy";
    if (c.beh === "eat" && c.meal?.event?.mode === "hand") return "happy";
    if (["investigate", "hesitate", "approach", "toss", "come"].includes(c.beh)) return "curious";
    if (d.hunger > 0.75) return "hungry";
    if (c.rec.owner && d.energy < 0.35) return "sleepy";
    if (c.rec.owner && c.content > 0.5) return "happy";
    if (c.rec.owner) return "content";
    return "calm";
  }

  steer(c, dt, players, ctx) {
    const SPEED = { flee: 210, follow: 125, come: 140, approach: 42, investigate: 40, wander: 46, graze: 50,
                    toss: 58, feeder: 70, stay: 40, hesitate: 0, wary: 0, rest: 0, sleep: 0, eat: 0, content: 0, ignore: 0 };
    let tx = null, ty = null, stopAt = 6;
    const t = c.target;
    if (t && t.follow) {
      const p = players.find((q) => q.id === t.follow);
      if (p) {
        if (t.hand && this.game.is3d) {
          // stand facing the person, head reaching their outstretched hand
          const yaw = p.yaw ?? 0;
          tx = p.x + Math.sin(yaw) * 64; ty = p.y + Math.cos(yaw) * 64; stopAt = 8;
          c.faceTo = p.x > c.x ? 1 : -1;
          c.faceYaw = Math.atan2(p.x - c.x, p.y - c.y);
          if (Math.hypot(tx - c.x, ty - c.y) < 16 && !c.eatT) {
            c.eatT = 1.6; c.meal = { big: true, event: { cid: c.id, type: "ate", by: p.id, mode: "hand" } };
            c.faceYaw = Math.atan2(p.x - c.x, p.y - c.y);
          }
        } else if (t.hand) {
          const f = p.facing || 1;
          const sc = this.game.scaleAt(p.y);
          tx = p.x + f * (40 + 92 * sc); ty = p.y + 6; stopAt = 10;
          c.faceTo = p.x > c.x ? 1 : -1;
          if (Math.hypot(tx - c.x, ty - c.y) < 20 && !c.eatT) {
            c.eatT = 1.6; c.meal = { big: true, event: { cid: c.id, type: "ate", by: p.id, mode: "hand" } };
            c.facing = p.x > c.x ? 1 : -1;
          }
        } else if (this.game.is3d) {
          const yaw = p.yaw ?? 0;
          tx = p.x - Math.sin(yaw) * 80; ty = p.y - Math.cos(yaw) * 80; stopAt = 40;
        } else {
          tx = p.x - (p.facing || 1) * 70; ty = p.y + 10; stopAt = 40;
        }
      }
    } else if (t && t.x !== undefined && !t.look) {
      tx = t.x; ty = t.y;
    }
    if (t && t.look) c.lookAt = t.look;
    else if (c.beh !== "investigate") c.lookAt = null;
    let ax = 0, ay = 0;
    const sp = (SPEED[c.beh] ?? 40) * this.game.scaleAt(c.y) * (c.beh === "follow" && t?.follow ? 1 : 1);
    if (tx !== null && sp > 0) {
      const dx = tx - c.x, dy = ty - c.y, dist = Math.hypot(dx, dy);
      if (dist > stopAt) {
        const want = Math.min(sp, dist * 2.2);
        ax = (dx / dist) * want; ay = (dy / dist) * want;
      } else if (c.beh === "graze" && !c.eatT) {
        c.eatT = rnd(3, 5.5); c.meal = { big: false };
      } else if (c.beh === "toss" && !c.eatT) {
        c.eatT = 1.4; c.meal = { big: true, event: { cid: c.id, type: "ate", by: t.by, mode: "toss" } };
      } else if (c.beh === "feeder" && !c.eatT) {
        c.eatT = 2; c.meal = { big: true, event: { cid: c.id, type: "ate", mode: "feeder", pid: t.pid } };
      } else if (["wander", "flee", "come", "investigate"].includes(c.beh)) {
        c.target = null;
      }
    }
    // personal space: wild animals won't wander into a stranger's comfort zone on their own
    if (!["approach", "toss", "flee", "come", "follow", "feeder"].includes(c.beh)) {
      for (const p of players) {
        if (c.rec.owner === p.id) continue;
        const comfort = this.comfort(c, p) * 0.85;
        const dx = c.x - p.x, dy = c.y - p.y, d = Math.hypot(dx, dy) || 1;
        if (d < comfort) {
          const into = -(ax * dx + ay * dy) / d;       // speed component toward the person
          if (into > 0) { ax += (dx / d) * into; ay += (dy / d) * into; }
          if (d < comfort * 0.6 && c.beh !== "investigate") { ax += (dx / d) * 25; ay += (dy / d) * 25 * 0.6; }
        }
      }
    }
    // smooth acceleration
    const k = Math.min(1, dt * (c.beh === "flee" ? 6 : 3));
    c.vx += (ax - c.vx) * k; c.vy += (ay - c.vy) * k;
    let nx = c.x + c.vx * dt, ny = c.y + c.vy * dt;
    const stuck = !this.game.walkableFor(c.x, c.y);
    const ok = (x, y) => this.game.walkableFor(x, y) || (stuck && this.game.nav.walkable(x, y));
    if (!ok(nx, ny)) {
      if (ok(nx, c.y)) ny = c.y;
      else if (ok(c.x, ny)) nx = c.x;
      else { nx = c.x; ny = c.y; c.vx *= -0.3; c.vy *= -0.3; c.target = null; }
    }
    c.x = nx; c.y = ny;
  }

  /** Apply states published by the scene host (non-host clients). */
  applyLive(live) {
    for (const [id, s] of Object.entries(live)) {
      const c = this.list.get(id);
      if (!c) continue;
      c.nx = s.x; c.ny = s.y;
      if (Math.hypot(c.nx - c.x, c.ny - c.y) > 200) { c.x = c.nx; c.y = c.ny; c.net = null; c.netT = null; }
      netSample(c, { x: s.x, y: s.y, vx: s.vx, vy: s.vy, t: s.sent ?? s.at }, api.now());
      c.beh = s.beh || c.beh;
      c.why = s.why || null;
      c.lookAt = s.lookAt || null;
      if (s.dr) { const [h, e, cu, f] = s.dr; Object.assign(c.drives, { hunger: h, energy: e, curiosity: cu, fear: f }); }
      if (s.facing && Math.abs(c.vx) < 4) c.facing = s.facing;
    }
  }

  publishStates() {
    return [...this.list.values()].map((c) => ({
      id: c.id, x: Math.round(c.x * 10) / 10, y: Math.round(c.y * 10) / 10, facing: c.facing, beh: c.beh,
      vx: Math.round(c.vx || 0), vy: Math.round(c.vy || 0),
      mood: c.mood, why: c.why, lookAt: c.lookAt,
      dr: [c.drives.hunger, c.drives.energy, c.drives.curiosity, c.drives.fear].map((v) => Math.round(v * 100) / 100),
    }));
  }
}
