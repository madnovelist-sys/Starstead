// Footprint geometry shared by placement previews; mirrors starstead/build.py.
import { pointInPoly } from "./nav.js";

export function rect(x, y, w, d, rot = 0) {
  const c = Math.cos(rot), s = Math.sin(rot), hw = w / 2, hd = d / 2;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, lz]) => [x + lx * c + lz * s, y - lx * s + lz * c]);
}

function axes(p) {
  const out = [];
  for (let i = 0; i < p.length; i++) { const [x1, y1] = p[i], [x2, y2] = p[(i + 1) % p.length]; out.push([y1 - y2, x2 - x1]); }
  return out;
}

export function overlap(a, b, margin = 0) {
  for (let [ax, ay] of [...axes(a), ...axes(b)]) {
    const n = Math.hypot(ax, ay) || 1; ax /= n; ay /= n;
    const pa = a.map(([x, y]) => x * ax + y * ay), pb = b.map(([x, y]) => x * ax + y * ay);
    if (Math.max(...pa) + margin <= Math.min(...pb) || Math.max(...pb) + margin <= Math.min(...pa)) return false;
  }
  return true;
}

export function distPtPoly(px, py, poly) {
  if (pointInPoly(px, py, poly)) return 0;
  let best = 1e9;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i], [x2, y2] = poly[(i + 1) % poly.length];
    const dx = x2 - x1, dy = y2 - y1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(px - x1 - t * dx, py - y1 - t * dy));
  }
  return best;
}

export function footprint(C, kind) {
  const f = C.footprints[kind] || [30, 30];
  return { w: f[0], d: f[1], flat: f[2] === "flat" };
}
export const itemPoly = (C, o) => { const f = footprint(C, o.kind); return rect(o.x, o.y, f.w, f.d, o.rot || 0); };
export const sitePoly = (C, s) => { const [w, d] = C.blueprints[s.bp].size; return rect(s.x, s.y, w, d, s.rot || 0); };

/** Why a footprint can't go here, or null if it can. */
export function checkSpot(C, W, scene, poly, { flat = false, ignore = [], site = false } = {}) {
  const sc = C.scenes[scene];
  if (sc.room) { const r = sc.room; if (!poly.every(([x, y]) => x >= r.x0 && x <= r.x1 && y >= r.z0 && y <= r.z1)) return "There's no room there."; }
  else if (!poly.every(([x, y]) => pointInPoly(x, y, sc.walk))) return "There's no room there.";
  const cs = C.groundCell;
  if (scene === "homestead" && Object.values(W.farming?.plots || {}).some((p) => overlap(poly, rect(p.x, p.y, cs, cs)))) {
    return "Keep the garden square clear.";
  }
  for (const ob of sc.obstacles) if (overlap(poly, ob, 2)) return "Something is already there.";
  const spots = [...C.exits.filter((e) => e.scene === scene).map((e) => [e.anchor[0], e.anchor[1], 52]),
    ...Object.values(C.objects).filter((o) => o.scene === scene).map((o) => [o.anchor[0], o.anchor[1], 30]),
    ...Object.values(C.nodes).filter((n) => n.scene === scene).map((n) => [n.pos[0], n.pos[1], 30])];
  for (const [x, y, r] of spots) if (distPtPoly(x, y, poly) < r && !(flat && r < 52)) return "Keep that spot clear so people can reach it.";
  for (const s of W.sites || []) {
    if (s.scene !== scene || ignore.includes(s.id)) continue;
    if (overlap(poly, sitePoly(C, s), site ? 10 : 2)) return "That's where a building goes.";
  }
  for (const o of W.placed || []) {
    if (o.scene !== scene || ignore.includes(o.id)) continue;
    if (site) { if (overlap(poly, itemPoly(C, o), 6)) return "Move the things in the way first."; continue; }
    if (footprint(C, o.kind).flat !== flat) continue;
    if (overlap(poly, itemPoly(C, o), 1)) return "Too close to something else.";
  }
  return null;
}
