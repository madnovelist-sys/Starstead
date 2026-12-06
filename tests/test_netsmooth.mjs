import test from "node:test";
import assert from "node:assert/strict";
import { netSample, netPredict, netFollow, routeAhead, MAX_SPEED } from "../static/js/game/netsmooth.js";

// A walker crossing the field at a steady pace, reported at uneven half-second-ish intervals,
// should be drawn moving at a steady pace too: no dash-and-wait stutter.
test("a steadily walking colonist is drawn at a steady pace between late, uneven updates", () => {
  const speed = 118, dt = 1 / 60;
  const s = { x: 0, y: 100 };
  // when each update was stamped by the server, and how late it reached this screen
  const gaps = [0.26, 0.5, 0.25, 0.41, 0.62, 0.27, 0.35, 0.48, 0.3, 0.55];
  const lates = [0.05, 0.31, 0.12, 0.4, 0.08, 0.22, 0.36, 0.1, 0.28, 0.18];
  const updates = [];
  for (let i = 0, ts = 0; ts < 8; i++, ts += gaps[i % gaps.length]) updates.push({ ts, rs: ts + lates[i % lates.length] });
  let t = 0, last = -1;
  const speeds = [];
  for (let frame = 0; frame < 60 * 7; frame++) {
    for (const u of updates) if (u.rs <= t && u.ts > last) { netSample(s, { x: speed * u.ts, y: 100, vx: speed, vy: 0, moving: true, t: u.ts }, t); last = u.ts; }
    const px = s.x;
    netFollow(s, dt, t);
    if (t > 1.5) speeds.push((s.x - px) / dt);
    t += dt;
  }
  const lo = Math.min(...speeds), hi = Math.max(...speeds);
  assert.ok(lo > speed * 0.8, `slowest drawn speed ${lo.toFixed(1)} is a stutter`);
  assert.ok(hi < speed * 1.25, `fastest drawn speed ${hi.toFixed(1)} is a dash`);
});

test("a walker following a route turns its corners and stops at the end, never past it", () => {
  const s = { x: 0, y: 0 };
  netSample(s, { x: 0, y: 0, vx: 100, vy: 0, moving: true, path: [[50, 0], [50, 80]], t: 1 }, 0);
  assert.deepEqual(netPredict(s, 0.3), [30, 0]);                                 // on its way
  assert.deepEqual(netPredict(s, 0.5), [50, 0]);                                 // at the corner
  const [x, y] = netPredict(s, 0.9);
  assert.equal(Math.round(x), 50);
  assert.equal(Math.round(y), 40);                                               // gone round it
  assert.deepEqual(netPredict(s, 5), [50, 80]);                                  // and stopped at the end
});

test("without a route, coasting is brief; a stop update settles the walker where it stopped", () => {
  const s = { x: 0, y: 0 };
  netSample(s, { x: 0, y: 0, vx: 100, vy: 0, moving: true, t: 1 }, 0);
  assert.ok(netPredict(s, 10)[0] <= 100 * 1.0);                                  // a second at most
  netSample(s, { x: 30, y: 0, vx: 0, vy: 0, moving: false, t: 2 }, 0.4);
  for (let i = 0; i < 120; i++) netFollow(s, 1 / 60, 0.4 + i / 60);
  assert.ok(Math.abs(s.x - 30) < 0.5 && Math.abs(s.y) < 0.5);
});

test("repeated, absurd or faraway updates are handled safely", () => {
  const s = { x: 0, y: 0 };
  assert.equal(netSample(s, { x: 0, y: 0, vx: 1e6, vy: 0, t: 1 }, 0), true);
  assert.equal(netSample(s, { x: 5, y: 0, t: 1 }, 0.1), false);   // same stamp: ignored
  assert.ok(s.net.speed <= MAX_SPEED);
  netSample(s, { x: 2000, y: 0, moving: false, t: 2 }, 0.2);
  netFollow(s, 1 / 60, 0.2);
  assert.equal(s.x, 2000);                                        // a teleport snaps rather than sliding across the map
  assert.deepEqual(routeAhead([[1.4, 2.6], [3, 4], [5, 6]], 2), [[1, 3], [3, 4]]);
});
