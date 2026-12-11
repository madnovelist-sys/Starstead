// The 2D colonist's pieces meet where they should (alpha 63): hands hang from the middle of the
// wrist, glasses sit on the eyes of every face, and the head keeps the body's view while walking
// straight up or down the screen.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { inflateSync } from "node:zlib";
import { garmentTintWeights, glassesFit, glassesShift } from "../static/js/game/colonist_assets_2d.js";
import { COLONIST_2D_MANIFEST } from "../static/js/game/colonist_manifest_2d.js";
import { QUAD_CENTERS, buildColonistRig, isometricDirection, stickyDirection } from "../static/js/game/colonist_motion_2d.js";

// A small reader for the atlases (8-bit RGBA PNGs, not interlaced).
function readPng(url) {
  const b = readFileSync(url);
  let o = 8, w = 0, h = 0;
  const idat = [];
  while (o < b.length) {
    const len = b.readUInt32BE(o), type = b.toString("ascii", o + 4, o + 8);
    if (type === "IHDR") {
      w = b.readUInt32BE(o + 8); h = b.readUInt32BE(o + 12);
      assert.deepEqual([b[o + 16], b[o + 17], b[o + 20]], [8, 6, 0], "atlas is 8-bit RGBA, not interlaced");
    }
    if (type === "IDAT") idat.push(b.subarray(o + 8, o + 8 + len));
    if (type === "IEND") break;
    o += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = w * 4, out = new Uint8Array(h * stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? out[y * stride + x - 4] : 0;
      const up = y ? out[(y - 1) * stride + x] : 0;
      const c = x >= 4 && y ? out[(y - 1) * stride + x - 4] : 0;
      let v = raw[line + x];
      if (f === 1) v += a;
      else if (f === 2) v += up;
      else if (f === 3) v += (a + up) >> 1;
      else if (f === 4) {
        const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? up : c;
      }
      out[y * stride + x] = v & 255;
    }
  }
  return { w, h, data: out };
}

const BODY = readPng(new URL("../static/art/colonist2d/body-atlas.png", import.meta.url));

// The painted span (alpha over half) of one row of a piece, in the piece's own pixels.
function rowSpan(entry, row) {
  const [x0, y0, w] = entry.r;
  let lo = -1, hi = -1;
  for (let x = 0; x < w; x++) {
    if (BODY.data[((y0 + row) * BODY.w + x0 + x) * 4 + 3] > 128) { if (lo < 0) lo = x; hi = x + 1; }
  }
  return lo < 0 ? null : [lo, hi];
}

test("each hand is pinned to the middle of its wrist", () => {
  for (const key of ["hand_open", "hand_grip"]) {
    const e = COLONIST_2D_MANIFEST.body[key];
    const [px, py] = e.p;
    const top = rowSpan(e, 0);
    assert.ok(top, `${key} is painted from its top row`);
    assert.ok(py <= 4, `${key}'s pivot is at the top of the wrist (${py})`);
    const [lo, hi] = rowSpan(e, Math.round(py));
    assert.ok(Math.abs((lo + hi) / 2 - px) <= 1, `${key}: pivot ${px}, wrist ${lo}-${hi}`);
  }
});

test("every forearm ends in the middle of its own wrist", () => {
  for (const key of ["arm_bare_fore", "arm_jacket_fore"]) {
    const e = COLONIST_2D_MANIFEST.body[key];
    const [px, py] = e.p, [ex, ey] = e.end;
    const row = Math.floor(py + ey) - 1;
    const span = rowSpan(e, row);
    assert.ok(span, `${key} is painted down to its end`);
    const axis = px + (row - py) * (ex / ey);
    assert.ok(Math.abs((span[0] + span[1]) / 2 - axis) <= 1.5, `${key}: end ${axis.toFixed(1)}, wrist ${span}`);
  }
});

const HEADS = Object.entries(COLONIST_2D_MANIFEST.heads).filter(([k]) => /^head_.*_SE$/.test(k));
const GLASSES = Object.entries(COLONIST_2D_MANIFEST.heads).filter(([k]) => /^glasses_.*_SE$/.test(k));

test("every pair of glasses has its lenses measured", () => {
  assert.ok(GLASSES.length >= 3);
  for (const [key, g] of GLASSES) {
    assert.ok(Array.isArray(g.lensL) && Array.isArray(g.lensR), `${key} has lensL and lensR`);
    assert.ok(g.lensL[0] < g.lensR[0], `${key}: the far lens is on the left`);
  }
});

test("glasses are fitted so each lens sits on its eye, on every face and eye spacing", () => {
  for (const [hk, head] of HEADS) {
    for (const [gk, glass] of GLASSES) {
      for (const eyes of [0, 50, 100]) {
        const fit = glassesFit(glass, head, { eyes });
        assert.ok(fit, `${gk} fits ${hk}`);
        const spread = (eyes - 50) / 50;
        for (const [lens, iris, eyeDx] of [[glass.lensL, head.irisL, -2.3 * spread], [glass.lensR, head.irisR, 3.5 * spread]]) {
          const [dx, dy] = glassesShift(lens[0], fit);
          const x = lens[0] + dx, y = lens[1] + dy;
          assert.ok(Math.abs(x - (iris[0] + eyeDx)) < 0.05, `${gk} on ${hk}, eyes ${eyes}: lens x ${x.toFixed(2)}, eye ${(iris[0] + eyeDx).toFixed(2)}`);
          assert.ok(y - iris[1] >= 0 && y - iris[1] <= 2.5, `${gk} on ${hk}: lens y ${y.toFixed(2)}, iris ${iris[1]}`);
        }
      }
    }
  }
});

test("the temple arm follows the ear when the ear sliders move it", () => {
  const [, head] = HEADS[0];
  const [, glass] = GLASSES[0];
  const mid = glassesFit(glass, head, {});
  const low = glassesFit(glass, head, { ear_position: 100 });
  const big = glassesFit(glass, head, { ear_size: 100 });
  const near = (u, v) => Math.abs(u[0] - v[0]) < 1e-9 && Math.abs(u[1] - v[1]) < 1e-9;
  assert.ok(near(glassesShift(40, mid), mid.dT), "past its tip the arm moves with the ear");
  assert.ok(Math.abs(mid.dT[1]) < 1e-9);
  assert.ok(glassesShift(40, low)[1] < -5, "a lower ear position lifts the tip with the ear's top");
  assert.ok(glassesShift(40, big)[1] < -4, "a bigger ear lifts its top, and the tip with it");
  // the lenses don't move with the ears
  assert.ok(near(glassesShift(glass.lensL[0], low), glassesShift(glass.lensL[0], mid)));
  assert.ok(near(glassesShift(glass.lensR[0], big), glassesShift(glass.lensR[0], mid)));
});

test("the view only changes once the facing is clearly past the line between two views", () => {
  let q = null;
  const seen = [];
  for (const a of [-0.3, -0.05, 0.05, -0.02, 0.1, 0.13, -0.1]) { q = stickyDirection(a, q); seen.push(q); }
  assert.deepEqual(seen, Array(7).fill("SE"));
  assert.equal(stickyDirection(0.2, "SE"), "SW");
  assert.equal(stickyDirection(Math.PI - 0.05, "NE"), "NE");
  assert.equal(stickyDirection(-Math.PI + 0.05, "NW"), "NW");
  assert.equal(stickyDirection(0.3, null), isometricDirection(0.3));
});

// One piece of the body atlas, as RGBA.
function piece(entry) {
  const [x0, y0, w, h] = entry.r;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(BODY.data.subarray(((y0 + y) * BODY.w + x0) * 4, ((y0 + y) * BODY.w + x0 + w) * 4), y * w * 4);
  return { w, h, data: out };
}

// Alpha 64: the shirt sleeve painted in each armhole of the vest keeps its cream, and the near arm
// hangs from it, not from the vest's edge.
test("the vest's armholes keep the shirt sleeve's paint, and the near arm hangs from it", () => {
  for (const gender of ["male", "female"]) {
    const key = `torso_${gender}_work-vest_SE`;
    const e = COLONIST_2D_MANIFEST.body[key], m = COLONIST_2D_MANIFEST.body[`${key}_mask`];
    const sp = piece(e), mk = piece(m);
    const weights = garmentTintWeights(sp.data, mk.data, sp.w, sp.h);
    const kept = (x, y) => {
      const i = (y * sp.w + x) * 4;
      return mk.data[i + 3] >= 128 && mk.data[i] > 200 && mk.data[i + 1] < 64 && mk.data[i + 2] > 200;
    };
    let marked = 0;
    for (let y = 0; y < sp.h; y++) {
      for (let x = 0; x < sp.w; x++) {
        if (!kept(x, y)) continue;
        marked++;
        assert.equal(weights[y * sp.w + x], 0, `${key}: a marked sleeve pixel at ${x},${y} takes the vest colour`);
      }
    }
    assert.ok(marked > 1000, `${key}: the sleeve in the armhole is marked (${marked} px)`);
    const [px, py] = e.p, [sx, sy] = e.shNear;
    const cx = Math.round(px + sx), cy = Math.round(py + sy);
    assert.ok(kept(cx, cy), `${key}: the near shoulder (${cx},${cy}) is inside the painted sleeve`);
  }
});

// Alpha 64: the shins were short, which made the head look big and the legs stubby (alpha 63: 1.19).
test("the legs are long enough for an adult: hip to ground at least 1.22 times hip to head", () => {
  for (const gender of ["male", "female"]) {
    for (const height of [0, 50, 100]) {
      const rig = buildColonistRig({ gender, height }, { angle: QUAD_CENTERS.SE });
      const hipY = (rig.legL.hip.y + rig.legR.hip.y) / 2;
      const ratio = -hipY / (hipY - rig.headCenter.y);
      assert.ok(ratio >= 1.22, `${gender}, height ${height}: ratio ${ratio.toFixed(2)}`);
    }
  }
});

test("walking straight up or down the screen, the head never flips to the other view", () => {
  for (const angle of [0, Math.PI, -Math.PI, Math.PI / 2, -Math.PI / 2]) {
    for (const quad of [null, ...Object.keys(QUAD_CENTERS)]) {
      if (quad && stickyDirection(angle, quad) !== quad) continue;
      const views = new Set();
      for (const running of [false, true]) {
        for (let i = 0; i < 24; i++) {
          const rig = buildColonistRig({}, { angle, quad, moving: true, running, phase: (i / 24) * Math.PI * 2, coherent2D: true });
          assert.equal(rig.headQuad, rig.torsoQuad, `angle ${angle.toFixed(2)}, view ${quad}, step ${i}`);
          views.add(rig.torsoQuad);
        }
      }
      assert.equal(views.size, 1, `angle ${angle.toFixed(2)} from ${quad}: one view all the way (${[...views]})`);
      if (quad) assert.deepEqual([...views], [quad]);
    }
  }
});
