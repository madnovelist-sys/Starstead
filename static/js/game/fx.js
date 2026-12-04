// Particles, weather, time of day and lighting.

const TAU = Math.PI * 2;

export class Particles {
  constructor() { this.list = []; }
  add(p) { if (this.list.length < 900) this.list.push({ life: 1, max: 1, vx: 0, vy: 0, g: 0, size: 3, rot: 0, vr: 0, ...p, age: 0 }); }
  burst(kind, x, y, n, s = 1, anchor = null) {
    const start = this.list.length;
    this.burstInner(kind, x, y, n, s);
    if (anchor) for (let i = start; i < this.list.length; i++) this.list[i].anchor = anchor;
  }
  burstInner(kind, x, y, n, s) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU, sp = Math.random();
      switch (kind) {
        case "dust": this.add({ kind, x: x + Math.cos(a) * 6, y: y + Math.sin(a) * 3, vx: Math.cos(a) * 30 * sp, vy: -12 - sp * 18, life: 0.9 + sp * 0.7, size: (4 + sp * 7) * s, color: "200,186,160" }); break;
        case "suds": this.add({ kind, x: x + (Math.random() - 0.5) * 16, y: y + (Math.random() - 0.5) * 8, vx: (Math.random() - 0.5) * 20, vy: -8 - sp * 16, life: 0.8 + sp, size: (2 + sp * 4.5) * s }); break;
        case "drop": this.add({ kind, x, y, vx: (Math.random() - 0.5) * 60, vy: -30 - sp * 50, g: 260, life: 0.7, size: (1.6 + sp * 1.5) * s, color: "170,215,235" }); break;
        case "flake": this.add({ kind, x, y, vx: (Math.random() - 0.5) * 60, vy: -20 - sp * 30, g: 160, life: 1.2, size: (2 + sp * 3) * s, rot: a, vr: (Math.random() - 0.5) * 10, color: Math.random() < 0.5 ? "176,96,48" : "120,70,40" }); break;
        case "spark": this.add({ kind, x: x + (Math.random() - 0.5) * 30, y: y + (Math.random() - 0.5) * 30, vx: Math.cos(a) * 18, vy: Math.sin(a) * 18 - 10, life: 0.7 + sp * 0.8, size: (2 + sp * 4) * s }); break;
        case "leaf": this.add({ kind, x, y, vx: (Math.random() - 0.5) * 70, vy: -40 - sp * 40, g: 120, life: 1.1, size: (3 + sp * 2.5) * s, rot: a, vr: (Math.random() - 0.5) * 12, color: Math.random() < 0.5 ? "120,170,110" : "185,214,196" }); break;
        case "heart": this.add({ kind, x: x + (Math.random() - 0.5) * 20, y, vx: (Math.random() - 0.5) * 10, vy: -26 - sp * 14, life: 1.5, size: (5 + sp * 3) * s }); break;
        case "zzz": this.add({ kind, x, y, vx: 6, vy: -14, life: 2.2, size: 9 * s }); break;
        case "dirt": this.add({ kind, x, y, vx: (Math.random() - 0.5) * 50, vy: -30 - sp * 30, g: 200, life: 0.8, size: (2 + sp * 2) * s, color: "110,80,52" }); break;
      }
    }
  }
  update(dt) {
    const L = this.list;
    for (let i = L.length - 1; i >= 0; i--) {
      const p = L[i];
      p.age += dt;
      if (p.age >= p.life) { L.splice(i, 1); continue; }
      p.vy += p.g * dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.kind === "dust" || p.kind === "suds") { p.vx *= 0.96; p.vy *= 0.97; }
    }
  }
  /** project(anchor) -> screen point, for particles pinned to a 3D position (screen-pixel offsets). */
  draw(ctx, project = null) {
    const cache = new Map();
    for (const p of this.list) {
      if (!!p.anchor !== !!project) continue;
      if (p.anchor) {
        let q = cache.get(p.anchor);
        if (!q) { q = project(p.anchor); cache.set(p.anchor, q); }
        ctx.save(); ctx.translate(q.x, q.y);
        this.drawOne(ctx, p);
        ctx.restore();
      } else this.drawOne(ctx, p);
    }
  }
  drawOne(ctx, p) {
    {
      const t = p.age / p.life, a = 1 - t;
      switch (p.kind) {
        case "dust": {
          const r = p.size * (0.6 + t);
          const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
          g.addColorStop(0, `rgba(${p.color},${0.45 * a})`); g.addColorStop(1, `rgba(${p.color},0)`);
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, r, 0, TAU); ctx.fill(); break;
        }
        case "suds":
          ctx.strokeStyle = `rgba(255,255,255,${0.8 * a})`; ctx.fillStyle = `rgba(235,245,255,${0.35 * a})`; ctx.lineWidth = 0.8;
          ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill(); ctx.stroke();
          ctx.fillStyle = `rgba(255,255,255,${0.8 * a})`; ctx.beginPath(); ctx.arc(p.x - p.size * 0.35, p.y - p.size * 0.35, p.size * 0.25, 0, TAU); ctx.fill(); break;
        case "drop": case "dirt":
          ctx.fillStyle = `rgba(${p.color},${a})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.size, 0, TAU); ctx.fill(); break;
        case "flake": case "leaf":
          ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.fillStyle = `rgba(${p.color},${a})`;
          ctx.beginPath(); ctx.ellipse(0, 0, p.size, p.size * 0.45, 0, 0, TAU); ctx.fill(); ctx.restore(); break;
        case "spark": {
          const s = p.size * (1 - t * 0.5);
          ctx.fillStyle = `rgba(255,246,200,${a})`; ctx.beginPath();
          ctx.moveTo(p.x, p.y - s); ctx.lineTo(p.x + s * 0.25, p.y - s * 0.25); ctx.lineTo(p.x + s, p.y); ctx.lineTo(p.x + s * 0.25, p.y + s * 0.25);
          ctx.lineTo(p.x, p.y + s); ctx.lineTo(p.x - s * 0.25, p.y + s * 0.25); ctx.lineTo(p.x - s, p.y); ctx.lineTo(p.x - s * 0.25, p.y - s * 0.25); ctx.closePath(); ctx.fill(); break;
        }
        case "heart": {
          const s = p.size;
          ctx.fillStyle = `rgba(240,120,150,${a})`; ctx.beginPath();
          ctx.moveTo(p.x, p.y + s * 0.35);
          ctx.bezierCurveTo(p.x - s, p.y - s * 0.3, p.x - s * 0.5, p.y - s, p.x, p.y - s * 0.45);
          ctx.bezierCurveTo(p.x + s * 0.5, p.y - s, p.x + s, p.y - s * 0.3, p.x, p.y + s * 0.35); ctx.fill(); break;
        }
        case "zzz":
          ctx.fillStyle = `rgba(230,225,255,${a})`; ctx.font = `bold ${p.size}px serif`; ctx.fillText("z", p.x, p.y); break;
      }
    }
  }
}

// ------------------------------------------------------------------ time of day
/** Returns {ambient:[r,g,b], light: 0..1 daylight, night:boolean, label} for planet minutes. */
export function daylight(min) {
  const h = min / 60;
  const keys = [
    [0, [70, 82, 140]], [4.5, [78, 88, 146]], [5.5, [196, 150, 160]], [6.5, [255, 214, 186]], [8, [255, 250, 240]],
    [16.5, [255, 250, 240]], [18, [255, 205, 160]], [19.2, [214, 140, 150]], [20.2, [120, 110, 170]], [21, [74, 84, 142]], [24, [70, 82, 140]],
  ];
  let a = keys[0], b = keys[keys.length - 1];
  for (let i = 0; i < keys.length - 1; i++) if (h >= keys[i][0] && h <= keys[i + 1][0]) { a = keys[i]; b = keys[i + 1]; break; }
  const t = (h - a[0]) / ((b[0] - a[0]) || 1);
  const ambient = a[1].map((v, i) => Math.round(v + (b[1][i] - v) * t));
  const light = (ambient[0] + ambient[1] + ambient[2]) / 765;
  const night = h >= 20.5 || h < 5.2;
  let label = "Day";
  if (h >= 5 && h < 8) label = "Dawn"; else if (h >= 17.5 && h < 20.5) label = "Dusk"; else if (night) label = "Night";
  return { ambient, light, night, label, hour: h };
}

export function weatherAt(planetDay, min) {
  // A gentle deterministic schedule: a shower most third days in the afternoon.
  const h = min / 60;
  const rainy = planetDay % 3 === 2 && h >= 13 && h < 15.5;
  return { rain: rainy, label: rainy ? "Light rain" : (planetDay % 4 === 1 ? "Breezy" : "Clear") };
}

export function clockText(min) {
  const h = Math.floor(min / 60) % 24, m = Math.floor(min % 60);
  const hh = ((h + 11) % 12) + 1;
  return `${hh}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
}

/** Multiply-blend lighting with soft light holes. lights: [{x, y, r, color:[r,g,b], a}] in screen px. */
export class Lighting {
  constructor() { this.c = document.createElement("canvas"); this.ctx = this.c.getContext("2d"); }
  apply(ctx, w, h, ambient, lights) {
    if (ambient[0] > 250 && ambient[1] > 245 && !lights.length) return;
    const s = 0.5;
    const cw = Math.ceil(w * s), ch = Math.ceil(h * s);
    if (this.c.width !== cw || this.c.height !== ch) { this.c.width = cw; this.c.height = ch; }
    const l = this.ctx;
    l.globalCompositeOperation = "source-over";
    l.fillStyle = `rgb(${ambient[0]},${ambient[1]},${ambient[2]})`;
    l.fillRect(0, 0, cw, ch);
    l.globalCompositeOperation = "lighter";
    for (const L of lights) {
      const g = l.createRadialGradient(L.x * s, L.y * s, 0, L.x * s, L.y * s, L.r * s);
      const [r, gg, b] = L.color;
      g.addColorStop(0, `rgba(${r},${gg},${b},${L.a})`); g.addColorStop(1, `rgba(${r},${gg},${b},0)`);
      l.fillStyle = g; l.beginPath(); l.arc(L.x * s, L.y * s, L.r * s, 0, TAU); l.fill();
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalCompositeOperation = "multiply";
    ctx.drawImage(this.c, 0, 0, ctx.canvas.width, ctx.canvas.height);
    ctx.globalCompositeOperation = "lighter";
    for (const L of lights) {
      if (!L.glow) continue;
      const k = ctx.canvas.width / w;
      const g = ctx.createRadialGradient(L.x * k, L.y * k, 0, L.x * k, L.y * k, L.r * 0.35 * k);
      g.addColorStop(0, `rgba(255,220,150,${L.glow})`); g.addColorStop(1, "rgba(255,200,120,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(L.x * k, L.y * k, L.r * 0.35 * k, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }
}

export class Rain {
  constructor() { this.drops = []; }
  update(dt, on, view) {
    if (on && this.drops.length < 260) for (let i = 0; i < 8; i++) this.drops.push({ x: view.x0 + Math.random() * view.w * 1.2, y: view.y0 - 20 + Math.random() * 40, v: 520 + Math.random() * 200, l: 10 + Math.random() * 10 });
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.y += d.v * dt; d.x -= d.v * dt * 0.18;
      if (d.y > view.y0 + view.h + 10 || !on && Math.random() < 0.05) this.drops.splice(i, 1);
    }
  }
  draw(ctx) {
    ctx.strokeStyle = "rgba(200,220,235,0.45)"; ctx.lineWidth = 1.1; ctx.beginPath();
    for (const d of this.drops) { ctx.moveTo(d.x, d.y); ctx.lineTo(d.x + d.l * 0.18, d.y - d.l); }
    ctx.stroke();
  }
}
