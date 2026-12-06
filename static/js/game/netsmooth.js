// Smooth movement for things another device moves (other colonists, creatures on a non-host screen).
//
// Positions arrive a few times a second, at uneven intervals, and each is already a little out of
// date when it lands. Easing straight toward the last reported spot makes a walker dash, stop and
// wait for the next update: a stutter. Instead, each update carries the sender's velocity and,
// when walking to a clicked spot, the next few path points, plus the server's time stamp. We work
// out where the walker has got to by now (on the server's clock, so a late update doesn't drag
// them backwards) and carry them along that path at that speed: they keep moving steadily, turn
// their corners and stop where they really stop. A gentle ease hides the small corrections.
//
// All times here are seconds on the server's clock (api.now() in the browser).

export const MAX_SPEED = 400;     // world units per second; anything faster is a bad sample
export const MAX_COAST = 0.9;     // seconds to keep going without an update when there's no path to follow
export const SNAP = 260;          // further off than this, jump (scene change, teleport) rather than glide
const FOLLOW_RATE = 12;           // how quickly the drawn position settles onto the predicted one
const CATCH_UP = 1.5;             // at most this many times walking pace while catching up

const num = (v) => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** Record a network update on `s`. `sample.t` is the server's stamp for it; `now` is the current server time. */
export function netSample(s, sample, now) {
  const t = num(sample.t);
  if (t != null && s.netT === t) return false; // the same update again
  let vx = num(sample.vx) ?? 0, vy = num(sample.vy) ?? 0;
  const sp = Math.hypot(vx, vy);
  if (sp > MAX_SPEED) { vx *= MAX_SPEED / sp; vy *= MAX_SPEED / sp; }
  const moving = sample.moving !== false && sp > 1;
  const path = Array.isArray(sample.path)
    ? sample.path.filter((q) => Array.isArray(q) && num(q[0]) != null && num(q[1]) != null).slice(0, 8)
    : [];
  s.net = { x: sample.x, y: sample.y, vx: moving ? vx : 0, vy: moving ? vy : 0, speed: moving ? Math.min(sp, MAX_SPEED) : 0,
    path: moving ? path : [], at: t != null && t <= now + 0.5 ? t : now };
  s.netT = t;
  return true;
}

/** Where the thing most likely is now, given its last update. */
export function netPredict(s, now) {
  const n = s.net;
  if (!n) return [s.x, s.y];
  if (!n.speed) return [n.x, n.y];
  const age = Math.max(0, now - n.at);
  if (n.path.length) {
    // walk the reported route; never past its end
    let left = n.speed * Math.min(age, 2.5), x = n.x, y = n.y;
    for (const [px, py] of n.path) {
      const d = Math.hypot(px - x, py - y);
      if (d >= left) return d > 1e-6 ? [x + ((px - x) * left) / d, y + ((py - y) * left) / d] : [px, py];
      left -= d; x = px; y = py;
    }
    return [x, y];
  }
  const coast = Math.min(age, MAX_COAST);
  return [n.x + n.vx * coast, n.y + n.vy * coast];
}

/** Move `s.x, s.y` toward its predicted position for this frame. Returns the predicted spot. */
export function netFollow(s, dt, now) {
  const [tx, ty] = netPredict(s, now);
  if (!Number.isFinite(s.x) || !Number.isFinite(s.y) || Math.hypot(tx - s.x, ty - s.y) > SNAP) {
    s.x = tx; s.y = ty;
  } else {
    // ease toward it, but never faster than a brisk catch-up walk, so a late "I've started moving"
    // shows as a few quick steps rather than a lunge
    const k = 1 - Math.exp(-dt * FOLLOW_RATE);
    let dx = (tx - s.x) * k, dy = (ty - s.y) * k;
    const cap = Math.max(CATCH_UP * (s.net?.speed || 0), 90) * dt, d = Math.hypot(dx, dy);
    if (d > cap) { dx *= cap / d; dy *= cap / d; }
    s.x += dx; s.y += dy;
  }
  return [tx, ty];
}

/** The route still ahead of a walker, for sending: the next few points, rounded. */
export function routeAhead(path, limit = 6) {
  return (path || []).slice(0, limit).map(([x, y]) => [Math.round(x), Math.round(y)]);
}
