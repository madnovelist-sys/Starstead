// Grime you can actually scrub away.
//
// Each surface keeps a high-resolution alpha mask (what you see and paint on)
// and the coarse cell grid the server stores. Strokes paint the mask locally,
// then the touched cells are averaged and sent to the server, which only ever
// accepts values going down. Changes from other family members arrive as cell
// updates and are blended into the mask.

import { polyBounds } from "./nav.js";

// ------------------------------------------------------------ noise helpers
function hash(x, y, s) {
  let n = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
function vnoise(x, y, s, period) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const wrap = (v) => ((v % period) + period) % period;
  const a = hash(wrap(ix), wrap(iy), s), b = hash(wrap(ix + 1), wrap(iy), s);
  const c = hash(wrap(ix), wrap(iy + 1), s), d = hash(wrap(ix + 1), wrap(iy + 1), s);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
function fbm(x, y, s, period, oct = 4) {
  let t = 0, amp = 0.5, f = 1, norm = 0;
  for (let o = 0; o < oct; o++) { t += amp * vnoise(x * f, y * f, s + o * 17, period * f); norm += amp; amp *= 0.5; f *= 2; }
  return t / norm;
}
const clamp01 = (v) => (v < 0 ? 0 : v > 1 ? 1 : v);

// ------------------------------------------------------------ textures
const TEX = {};
const TS = 256;

function makeTexture(kind) {
  const c = document.createElement("canvas");
  c.width = c.height = TS;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(TS, TS);
  const d = img.data;
  const P = 8; // noise period in cells across the tile
  for (let y = 0; y < TS; y++) {
    for (let x = 0; x < TS; x++) {
      const u = (x / TS) * P, v = (y / TS) * P;
      const n = fbm(u, v, 3, P), m = fbm(u * 2, v * 2, 9, P * 2, 3);
      const sp = hash(x, y, 77);
      let r, g, b, a;
      switch (kind) {
        case "dust": {
          const k = 0.8 + n * 0.3;
          r = 186 * k; g = 174 * k; b = 152 * k;
          a = 0.5 + n * 0.3 + (sp > 0.985 ? 0.25 : 0) - (sp < 0.02 ? 0.25 : 0);
          if (sp > 0.992) { r *= 0.5; g *= 0.5; b *= 0.5; }
          break;
        }
        case "mud": {
          const k = 0.7 + n * 0.45;
          r = 112 * k; g = 80 * k; b = 50 * k;
          a = clamp01(0.62 + (n - 0.45) * 1.6) * 0.96;
          if (m > 0.62 && m < 0.64) { r *= 0.6; g *= 0.6; b *= 0.6; a = 1; }
          if (sp > 0.97) { r += 30; g += 22; b += 14; }
          break;
        }
        case "film": {
          const streak = fbm(u * 0.6, v * 3, 5, P * 3);
          const smudge = fbm(u * 1.3, v * 1.3, 13, P * 1.3);
          const k = 0.82 + n * 0.28;
          r = 150 * k; g = 154 * k; b = 128 * k;
          const sm = Math.max(0, smudge - 0.5) * 2;
          a = 0.64 + (streak - 0.5) * 0.55 + sm * 0.3 + n * 0.12;
          r -= sm * 30; g -= sm * 26; b -= sm * 28;
          if (sp > 0.99) { a = 0.95; r = 96; g = 90; b = 72; }
          break;
        }
        case "moss": {
          const k = 0.7 + m * 0.5;
          r = 96 * k; g = 128 * k; b = 58 * k;
          a = clamp01(0.55 + (n - 0.45) * 2.2);
          if (sp > 0.9) { r += 30; g += 35; b += 10; }
          break;
        }
        case "rust": {
          const k = 0.75 + n * 0.4;
          r = 160 * k; g = 84 * k; b = 40 * k;
          a = 0.78 + n * 0.22;
          if (m > 0.66) { r *= 0.7; g *= 0.62; b *= 0.6; }
          if (sp > 0.96) { r = 200; g = 120; b = 60; }
          break;
        }
        case "varnish": {
          const k = 0.75 + n * 0.25;
          r = 96 * k; g = 58 * k; b = 26 * k;
          a = 0.9;
          const crack = Math.abs(fbm(u * 1.5, v * 1.5, 21, P * 1.5) - 0.5);
          if (crack < 0.02) { r = 40; g = 24; b = 10; a = 1; }
          if (m > 0.7) { r += 25; g += 16; b += 6; }
          break;
        }
        case "raw": {
          const grain = Math.sin(v * 9 + fbm(u * 0.5, v * 4, 31, P * 4) * 6) * 0.5 + 0.5;
          const k = 0.86 + grain * 0.12 + n * 0.05;
          r = 230 * k; g = 204 * k; b = 166 * k; a = 1;
          break;
        }
        default: r = g = b = 128; a = 0.5;
      }
      const i = (y * TS + x) * 4;
      d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = clamp01(a) * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  if (kind === "cobweb") {
    ctx.clearRect(0, 0, TS, TS);
    ctx.fillStyle = "rgba(205,205,198,0.2)"; ctx.fillRect(0, 0, TS, TS);
    ctx.strokeStyle = "rgba(250,250,244,0.92)"; ctx.lineWidth = 1.5;
    for (let k = 0; k < 3; k++) {
      const cx = [40, 180, 120][k], cy = [60, 90, 200][k];
      for (let a = 0; a < 10; a++) { const ang = (a / 10) * Math.PI * 2 + k; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * 140, cy + Math.sin(ang) * 140); ctx.stroke(); }
      for (let r = 10; r < 130; r += 12) { ctx.beginPath(); for (let a = 0; a <= 10; a++) { const ang = (a / 10) * Math.PI * 2 + k; const rr = r + Math.sin(a * 3) * 2; const px = cx + Math.cos(ang) * rr, py = cy + Math.sin(ang) * rr; a ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.stroke(); }
    }
  }
  return c;
}

export function texture(kind) {
  if (!TEX[kind]) TEX[kind] = makeTexture(kind);
  return TEX[kind];
}

function decode(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const RES = { floor_dust: 1, floor_mud: 1.2, sb_grime: 1.4, sb_varnish: 1.4, sb_raw: 1.4 };

export class Surface {
  constructor(id, spec, b64) {
    this.id = id;
    this.spec = spec;
    this.grime = spec.grime;
    this.cell = spec.cell;
    this.cw = spec.w; this.ch = spec.h;
    this.x0 = spec.x0; this.y0 = spec.y0;
    this.res = RES[id] || (spec.cell <= 4 ? 3 : 2);
    this.W = Math.ceil(this.cw * this.cell * this.res);
    this.H = Math.ceil(this.ch * this.cell * this.res);
    this.bounds = polyBounds(spec.poly);
    this.under = null;
    this.done = false;
    this.frac = 1;
    this.v = 0;
    this.cells = decode(b64);
    this.sent = Float32Array.from(this.cells);
    this.pending = new Set();
    this.touched = false;
    // inside mask from the polygon
    const pc = document.createElement("canvas"); pc.width = this.W; pc.height = this.H;
    const pctx = pc.getContext("2d");
    pctx.scale(this.res, this.res); pctx.translate(-this.x0, -this.y0);
    pctx.beginPath(); spec.poly.forEach(([x, y], i) => (i ? pctx.lineTo(x, y) : pctx.moveTo(x, y))); pctx.closePath();
    pctx.fillStyle = "#000"; pctx.fill();
    const inside = pctx.getImageData(0, 0, this.W, this.H).data;
    this.inside = new Uint8Array(this.W * this.H);
    for (let i = 0; i < this.inside.length; i++) this.inside[i] = inside[i * 4 + 3] > 127 ? 1 : 0;
    this.cellPx = this.cell * this.res;
    this.cellCount = new Uint16Array(this.cw * this.ch);
    for (let py = 0; py < this.H; py++) for (let px = 0; px < this.W; px++) {
      if (this.inside[py * this.W + px]) this.cellCount[this.cellOf(px, py)]++;
    }
    this.grain = new Uint8Array(this.W * this.H);
    for (let i = 0; i < this.grain.length; i++) this.grain[i] = 150 + hash(i % this.W, (i / this.W) | 0, 5) * 105;
    // canvases
    this.maskCanvas = document.createElement("canvas"); this.maskCanvas.width = this.W; this.maskCanvas.height = this.H;
    this.mctx = this.maskCanvas.getContext("2d");
    this.maskImg = this.mctx.createImageData(this.W, this.H);
    this.mask = this.maskImg.data;     // alpha in every 4th byte
    this.out = document.createElement("canvas"); this.out.width = this.W; this.out.height = this.H;
    this.octx = this.out.getContext("2d");
    this.tex = document.createElement("canvas"); this.tex.width = this.W; this.tex.height = this.H;
    const tctx = this.tex.getContext("2d");
    tctx.fillStyle = tctx.createPattern(texture(this.grime), "repeat");
    tctx.save(); tctx.scale(this.res * 0.9, this.res * 0.9); tctx.fillRect(0, 0, this.W / this.res / 0.9 + 2, this.H / this.res / 0.9 + 2); tctx.restore();
    this.initMask();
    this.dirtyAll = true;
    this.hl = null;
  }

  cellOf(px, py) {
    const cx = Math.min(this.cw - 1, Math.floor(px / this.cellPx)), cy = Math.min(this.ch - 1, Math.floor(py / this.cellPx));
    return cy * this.cw + cx;
  }

  initMask() {
    const { W, H, cw, ch, cellPx } = this;
    for (let py = 0; py < H; py++) {
      const gy = py / cellPx - 0.5;
      const j0 = Math.max(0, Math.min(ch - 1, Math.floor(gy))), j1 = Math.min(ch - 1, j0 + 1), fy = Math.max(0, Math.min(1, gy - j0));
      for (let px = 0; px < W; px++) {
        const idx = py * W + px;
        if (!this.inside[idx]) { this.mask[idx * 4 + 3] = 0; continue; }
        const gx = px / cellPx - 0.5;
        const i0 = Math.max(0, Math.min(cw - 1, Math.floor(gx))), i1 = Math.min(cw - 1, i0 + 1), fx = Math.max(0, Math.min(1, gx - i0));
        const c = this.cells, n = this.cellCount;
        // blend toward neighbours, but treat cells outside the surface as "same as here" to keep edges dirty
        const a = c[j0 * cw + i0];
        const b = n[j0 * cw + i1] ? c[j0 * cw + i1] : a, cc = n[j1 * cw + i0] ? c[j1 * cw + i0] : a, d = n[j1 * cw + i1] ? c[j1 * cw + i1] : a;
        const v = (a * (1 - fx) + b * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
        this.mask[idx * 4 + 3] = v;
      }
    }
    this.dirtyAll = true;
  }

  cellAvg(ci) {
    const cx = ci % this.cw, cy = (ci / this.cw) | 0;
    const x0 = Math.floor(cx * this.cellPx), y0 = Math.floor(cy * this.cellPx);
    const x1 = Math.min(this.W, Math.floor((cx + 1) * this.cellPx)), y1 = Math.min(this.H, Math.floor((cy + 1) * this.cellPx));
    let sum = 0, n = 0;
    for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
      const idx = py * this.W + px;
      if (this.inside[idx]) { sum += this.mask[idx * 4 + 3]; n++; }
    }
    return n ? sum / n : 0;
  }

  /** Paint a soft brush. Returns how much grime was lifted (0..lots). */
  stamp(wx, wy, radius, strength) {
    if (this.done) return 0;
    const res = this.res;
    const cx = (wx - this.x0) * res, cy = (wy - this.y0) * res, r = radius * res;
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(this.W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(this.H - 1, Math.ceil(cy + r));
    if (x0 > x1 || y0 > y1) return 0;
    const r2 = r * r;
    const under = this.under;
    let removed = 0;
    for (let py = y0; py <= y1; py++) {
      const dy = py - cy;
      for (let px = x0; px <= x1; px++) {
        const dx = px - cx, d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const idx = py * this.W + px;
        if (!this.inside[idx]) continue;
        if (under && !under.done && under.mask[idx * 4 + 3] > 40) continue;
        const cur = this.mask[idx * 4 + 3];
        if (!cur) continue;
        const fall = Math.pow(1 - d2 / r2, 1.4);
        const take = strength * fall * (this.grain[idx] / 200);
        const nv = Math.max(0, cur - take);
        if (nv < cur) {
          removed += cur - nv;
          this.mask[idx * 4 + 3] = nv;
          this.pending.add(this.cellOf(px, py));
        }
      }
    }
    if (removed > 0) {
      this.touched = true;
      this.dirty = this.dirty ? {
        x0: Math.min(this.dirty.x0, x0), y0: Math.min(this.dirty.y0, y0),
        x1: Math.max(this.dirty.x1, x1), y1: Math.max(this.dirty.y1, y1),
      } : { x0, y0, x1, y1 };
    }
    return removed;
  }

  /** Average touched cells and return [[cell, value], ...] for the server. */
  flush() {
    const out = [];
    for (const ci of this.pending) {
      const avg = this.cellAvg(ci);
      if (avg < this.sent[ci] - 1) {
        const v = Math.floor(avg);
        out.push([ci, v]);
        this.sent[ci] = v;
      }
    }
    this.pending.clear();
    return out;
  }

  /** Merge a newer server grid (other people's cleaning). */
  merge(b64, v) {
    if (v === this.v) return;
    this.v = v;
    const next = decode(b64);
    let changed = false;
    for (let ci = 0; ci < next.length; ci++) {
      if (next[ci] >= this.cells[ci]) continue;
      const nv = next[ci];
      this.cells[ci] = nv;
      if (nv < this.sent[ci]) this.sent[ci] = nv;
      const local = this.cellAvg(ci);
      if (nv < local - 6) {
        const f = local > 0 ? nv / local : 0;
        const cx = ci % this.cw, cy = (ci / this.cw) | 0;
        const x0 = Math.floor(cx * this.cellPx), y0 = Math.floor(cy * this.cellPx);
        const x1 = Math.min(this.W, Math.floor((cx + 1) * this.cellPx)), y1 = Math.min(this.H, Math.floor((cy + 1) * this.cellPx));
        for (let py = y0; py < y1; py++) for (let px = x0; px < x1; px++) {
          const idx = py * this.W + px;
          this.mask[idx * 4 + 3] = this.mask[idx * 4 + 3] * f;
        }
        changed = true;
      }
    }
    if (changed) this.dirtyAll = true;
  }

  hitTest(wx, wy) {
    if (this.done) return false;
    const px = Math.floor((wx - this.x0) * this.res), py = Math.floor((wy - this.y0) * this.res);
    if (px < 0 || py < 0 || px >= this.W || py >= this.H) return false;
    return this.inside[py * this.W + px] === 1;
  }

  /** Is there still visible grime near this point? */
  dirtyAt(wx, wy, r = 14) {
    const px = Math.floor((wx - this.x0) * this.res), py = Math.floor((wy - this.y0) * this.res);
    const rr = Math.ceil(r * this.res);
    let hits = 0;
    for (let dy = -rr; dy <= rr; dy += Math.max(1, rr >> 2)) for (let dx = -rr; dx <= rr; dx += Math.max(1, rr >> 2)) {
      const x = px + dx, y = py + dy;
      if (x < 0 || y < 0 || x >= this.W || y >= this.H) continue;
      if (this.mask[(y * this.W + x) * 4 + 3] > 30) hits++;
    }
    return hits > 0;
  }

  localFraction() {
    let s = 0, n = 0;
    for (let i = 0; i < this.cells.length; i++) if (this.cellCount[i]) { s += this.cells[i]; n++; }
    return s;
  }

  refresh() {
    if (!this.dirtyAll && !this.dirty) return false;
    if (this.dirtyAll) this.mctx.putImageData(this.maskImg, 0, 0);
    else { const d = this.dirty; this.mctx.putImageData(this.maskImg, 0, 0, d.x0, d.y0, d.x1 - d.x0 + 1, d.y1 - d.y0 + 1); }
    this.dirtyAll = false; this.dirty = null;
    const o = this.octx;
    o.globalCompositeOperation = "copy";
    o.drawImage(this.tex, 0, 0);
    o.globalCompositeOperation = "destination-in";
    o.drawImage(this.maskCanvas, 0, 0);
    o.globalCompositeOperation = "source-over";
    this.hlStale = true;
    return true;
  }

  draw(ctx, alpha = 1) {
    if (this.done && this.fade <= 0) return;
    this.refresh();
    const w = this.W / this.res, h = this.H / this.res;
    if (this.done) { this.fade = Math.max(0, (this.fade ?? 1) - 0.02); alpha *= this.fade; }
    ctx.globalAlpha = alpha;
    ctx.drawImage(this.out, this.x0, this.y0, w, h);
    ctx.globalAlpha = 1;
  }

  drawHighlight(ctx, pulse) {
    if (this.done) return;
    if (!this.hl) { this.hl = document.createElement("canvas"); this.hl.width = this.W; this.hl.height = this.H; this.hlStale = true; }
    if (this.hlStale) {
      const h = this.hl.getContext("2d");
      h.globalCompositeOperation = "copy"; h.drawImage(this.maskCanvas, 0, 0);
      h.globalCompositeOperation = "source-in"; h.fillStyle = "#ffe46b"; h.fillRect(0, 0, this.W, this.H);
      h.globalCompositeOperation = "source-over";
      this.hlStale = false;
    }
    ctx.globalAlpha = 0.25 + 0.35 * pulse;
    ctx.drawImage(this.hl, this.x0, this.y0, this.W / this.res, this.H / this.res);
    ctx.globalAlpha = 1;
  }
}

export const BRUSH = { broom: 20, scrub: 14, cloth: 16, scraper: 9, finish: 24 };
