// Walkable areas, depth scale and A* pathfinding on a coarse grid.

export function pointInPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-9) + xi) inside = !inside;
  }
  return inside;
}

export function polyBounds(poly) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [x, y] of poly) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export function depthScale(scene, y) {
  const [[ya, sa], [yb, sb]] = scene.depth;
  const t = Math.max(-0.2, Math.min(1.2, (y - ya) / (yb - ya)));
  return sa + (sb - sa) * t;
}

const CELL = 8;

export class NavGrid {
  constructor(scene, blockers = []) {
    this.scene = scene;
    const [sw, sh] = scene.size || [1000, 620];
    this.sw = sw; this.sh = sh;
    this.w = Math.ceil(sw / CELL);
    this.h = Math.ceil(sh / CELL);
    // footprints of placed things and buildings: {poly} (with a bounding box for speed) or {x, y, r}
    this.blockers = blockers.map((b) => (b.poly ? { ...b, bb: polyBounds(b.poly) } : b));
    this.grid = new Uint8Array(this.w * this.h);
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        this.grid[j * this.w + i] = this.rawWalkable((i + 0.5) * CELL, (j + 0.5) * CELL) ? 1 : 0;
      }
    }
  }

  rawWalkable(x, y) {
    const s = this.scene;
    if (!pointInPoly(x, y, s.walk)) return false;
    for (const ob of s.obstacles) if (pointInPoly(x, y, ob)) return false;
    for (const b of this.blockers) {
      if (b.poly) {
        if (x >= b.bb.x0 && x <= b.bb.x1 && y >= b.bb.y0 && y <= b.bb.y1 && pointInPoly(x, y, b.poly)) return false;
        continue;
      }
      const dx = x - b.x, dy = (y - b.y) * 1.8;
      if (dx * dx + dy * dy < b.r * b.r) return false;
    }
    return true;
  }

  walkable(x, y) {
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    if (i < 0 || j < 0 || i >= this.w || j >= this.h) return false;
    return this.grid[j * this.w + i] === 1 && this.rawWalkable(x, y);
  }

  nearestWalkable(x, y, maxR = 160) {
    if (this.walkable(x, y)) return [x, y];
    for (let r = 6; r <= maxR; r += 6) {
      let best = null, bd = Infinity;
      for (let a = 0; a < 24; a++) {
        const ang = (a / 24) * Math.PI * 2;
        const px = x + Math.cos(ang) * r, py = y + Math.sin(ang) * r * 0.7;
        if (this.walkable(px, py)) {
          const d = Math.hypot(px - x, py - y);
          if (d < bd) { bd = d; best = [px, py]; }
        }
      }
      if (best) return best;
    }
    return null;
  }

  lineClear(ax, ay, bx, by, walkable = (x, y) => this.walkable(x, y)) {
    const d = Math.hypot(bx - ax, by - ay);
    const n = Math.ceil(d / 4);
    for (let k = 1; k <= n; k++) {
      const t = k / n;
      if (!walkable(ax + (bx - ax) * t, ay + (by - ay) * t)) return false;
    }
    return true;
  }

  /** A* from (ax, ay) to (bx, by). Returns smoothed list of points, or null. */
  path(ax, ay, bx, by) {
    const goal = this.nearestWalkable(bx, by);
    if (!goal) return null;
    [bx, by] = goal;
    if (this.lineClear(ax, ay, bx, by)) return [[bx, by]];
    const W = this.w, H = this.h;
    const si = Math.floor(ax / CELL), sj = Math.floor(ay / CELL);
    const gi = Math.floor(bx / CELL), gj = Math.floor(by / CELL);
    const start = sj * W + si, target = gj * W + gi;
    const g = new Float32Array(W * H).fill(Infinity);
    const came = new Int32Array(W * H).fill(-1);
    const closed = new Uint8Array(W * H);
    const open = [start];
    const f = new Float32Array(W * H).fill(Infinity);
    g[start] = 0;
    const hfn = (i) => { const x = i % W, y = (i / W) | 0; const dx = Math.abs(x - gi), dy = Math.abs(y - gj); return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy); };
    f[start] = hfn(start);
    let iter = 0;
    while (open.length && iter++ < 20000) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (f[open[k]] < f[open[bi]]) bi = k;
      const cur = open[bi];
      open[bi] = open[open.length - 1]; open.pop();
      if (cur === target) break;
      closed[cur] = 1;
      const cx = cur % W, cy = (cur / W) | 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const nx = cx + dx, ny = cy + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const ni = ny * W + nx;
        if (closed[ni] || !this.grid[ni]) continue;
        if (dx && dy && (!this.grid[cy * W + nx] || !this.grid[ny * W + cx])) continue;
        const cost = g[cur] + (dx && dy ? Math.SQRT2 : 1);
        if (cost < g[ni]) {
          if (g[ni] === Infinity) open.push(ni);
          g[ni] = cost; f[ni] = cost + hfn(ni); came[ni] = cur;
        }
      }
    }
    if (came[target] === -1 && target !== start) return null;
    const cells = [];
    for (let c = target; c !== -1 && c !== start; c = came[c]) cells.push(c);
    cells.reverse();
    const pts = cells.map((c) => [((c % W) + 0.5) * CELL, (((c / W) | 0) + 0.5) * CELL]);
    pts[pts.length - 1] = [bx, by];
    // string pulling
    const out = [];
    let ox = ax, oy = ay, k = 0;
    while (k < pts.length) {
      let far = k;
      for (let m = pts.length - 1; m > k; m--) if (this.lineClear(ox, oy, pts[m][0], pts[m][1])) { far = m; break; }
      out.push(pts[far]);
      [ox, oy] = pts[far];
      k = far + 1;
    }
    return out;
  }
}
