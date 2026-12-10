// The 2D colonist's face sliders and expressions together (alpha 61): pieces warped with the
// face, like beards, must still be drawn from their own pivot. Alpha 62: eye colour and the mouth
// sliders follow features measured on each painted head.
import assert from "node:assert/strict";
import test from "node:test";
import { drawColonist } from "../static/js/game/colonist.js";
import { colonistAssetsReady, irisWeight, loadColonistAssets2D, mouthWarp } from "../static/js/game/colonist_assets_2d.js";
import { COLONIST_2D_MANIFEST } from "../static/js/game/colonist_manifest_2d.js";

// A stand-in canvas whose context answers every call; pixel reads return flat paint.
function mockCanvas(onDraw = null) {
  const canvas = { width: 1, height: 1, setAttribute() {} };
  const state = {};
  const ctx = new Proxy(state, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "canvas") return canvas;
      if (k === "drawImage") return (img, dx, dy) => onDraw?.(img, dx, dy);
      if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(200), width: w, height: h });
      if (k === "createImageData") return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
      if (k === "createRadialGradient" || k === "createLinearGradient") return () => ({ addColorStop() {} });
      if (k === "measureText") return () => ({ width: 0 });
      return () => {};
    },
    set(t, k, v) { t[k] = v; return true; },
  });
  canvas.getContext = () => ctx;
  return { canvas, ctx };
}

function drawsOf(look, pose) {
  const draws = [];
  const { ctx } = mockCanvas((img, dx, dy) => draws.push({ w: img?.width, h: img?.height, dx, dy }));
  drawColonist(ctx, look, pose);
  return draws;
}

test("a beard stays on the jaw when the face changes expression or shape", () => {
  globalThis.document = { hidden: false, addEventListener() {}, createElement: () => mockCanvas().canvas };
  globalThis.Image = class {
    set src(_url) { this.width = 1900; this.height = 800; this.onload?.(); }
  };
  loadColonistAssets2D();
  assert.ok(colonistAssetsReady());

  const pose = { angle: -Math.PI / 4, closeup: true };
  for (const fh of ["full-beard", "short-beard", "goatee"]) {
    const info = COLONIST_2D_MANIFEST.heads[`beard_${fh}_SE`];
    const [, , bw, bh] = info.r;
    for (const extra of [{}, { expression: "bright" }, { expression: "concern", jaw: 100, face_length: 100 }]) {
      const look = { gender: "male", style: "short", facial_hair: fh, ...extra };
      const beard = drawsOf(look, pose).filter((d) => d.w === bw && d.h === bh);
      assert.ok(beard.length >= 1, `${fh} ${JSON.stringify(extra)}: the beard is drawn`);
      for (const d of beard) {
        assert.deepEqual([d.dx, d.dy], [-info.p[0], -info.p[1]], `${fh} ${JSON.stringify(extra)}: drawn from the beard's own pivot`);
      }
    }
  }
});

const FRONT_HEADS = Object.entries(COLONIST_2D_MANIFEST.heads).filter(([k]) => /^head_.*_SE$/.test(k));

test("every front head has its irises and mouth line measured, inside the piece", () => {
  assert.equal(FRONT_HEADS.length, 8);
  for (const [key, info] of FRONT_HEADS) {
    const [, , w, h] = info.r;
    for (const [x, y, rad, top, bot] of [info.irisL, info.irisR]) {
      assert.ok(rad >= 2.5 && rad <= 4.5, `${key} iris radius ${rad}`);
      assert.ok(top < y && y < bot, `${key} iris centre between its lids`);
      assert.ok(info.p[0] + x > 0 && info.p[0] + x < w && info.p[1] + y > 0 && info.p[1] + y < h, `${key} iris inside`);
    }
    // the irises sit just under the eye points (which mark the upper lash line)
    assert.ok(Math.abs(info.irisL[0] - info.eyeL[0]) < 7 && Math.abs(info.irisR[0] - info.eyeR[0]) < 7, `${key} irises by the eyes`);
    const [[xL, yL], [xM, yM], [xR, yR]] = info.mouthLine;
    assert.ok(xL < xM && xM < xR && xR - xL > 25, `${key} mouth corners`);
    assert.ok(Math.abs(yL - yM) < 3.5 && Math.abs(yR - yM) < 3.5, `${key} mouth line nearly level`);
    assert.ok(Math.abs(xM - info.mouth[0]) < 0.5, `${key} mouth line through the mouth point`);
  }
});

test("eye colour goes on the iris, not on the lids, the lashes or the eye whites", () => {
  for (const [key, info] of FRONT_HEADS) {
    const irises = [info.irisL, info.irisR].map(([x, y, rad, top, bot]) =>
      [info.p[0] + x, info.p[1] + y, rad, info.p[1] + top, info.p[1] + bot]);
    for (const [cx, cy, rad, top, bot] of irises) {
      const x = Math.round(cx), y = Math.round(Math.min(cy, bot - 1));
      assert.ok(irisWeight(x, y, 95, 0.5, irises) > 0.6, `${key}: the iris takes the colour`);
      assert.equal(irisWeight(x, Math.floor(top) - 1, 95, 0.5, irises), 0, `${key}: not the upper lid`);
      assert.equal(irisWeight(x, Math.ceil(bot) + 1, 95, 0.5, irises), 0, `${key}: not the lower lid`);
      assert.equal(irisWeight(Math.round(cx + rad + 2), y, 95, 0.5, irises), 0, `${key}: not past the iris`);
      assert.equal(irisWeight(x, y, 15, 0.6, irises), 0, `${key}: lash-black and pupil stay dark`);
      assert.equal(irisWeight(x, y, 205, 0.12, irises), 0, `${key}: eye whites stay white`);
    }
  }
});

test("mouth shape and lip thickness bend the mouth without folding the paint or opening the lips", () => {
  for (const [key, info] of FRONT_HEADS) {
    const [[xL, yL], [xM, yM], [xR, yR]] = info.mouthLine.map(([x, y]) => [info.p[0] + x, info.p[1] + y]);
    const line = { xL, yL, xM, yM, xR, yR };
    for (const fMouth of [-1, 0, 1]) {
      for (const fLip of [-1, 0, 1]) {
        const m = { ...line, smile: 3.6 * fMouth, upper: 1.8 * fLip, lower: 2.2 * fLip };
        for (let x = Math.floor(xL) - 8; x <= Math.ceil(xR) + 8; x += 1) {
          let prev = null;
          for (let y = yM - 20; y <= yM + 20; y += 0.25) {
            const src = y - mouthWarp(x, y, m);
            if (prev !== null) assert.ok(src > prev, `${key} folds at x=${x}, y=${y} (mouth ${fMouth}, lips ${fLip})`);
            prev = src;
          }
        }
        // the line between the lips moves as one piece: no gap opens across it
        if (fLip !== 0) {
          const x = Math.round(xM);
          const stretch = mouthWarp(x, yM + 0.9, m) - mouthWarp(x, yM - 0.9, m);
          assert.ok(Math.abs(stretch) < 0.15, `${key} lips stay closed (${stretch.toFixed(2)})`);
        }
      }
    }
    // corners rise for a smile and fall for a frown; the middle of the mouth stays put
    const smile = { ...line, smile: 3.6, upper: 0, lower: 0 };
    assert.ok(mouthWarp(xL, yL, smile) < -2.5 && mouthWarp(xR, yR, smile) < -2.5, `${key} corners rise`);
    assert.ok(Math.abs(mouthWarp((xL + xR) / 2, yM, smile)) < 0.05, `${key} middle stays`);
    const frown = { ...line, smile: -3.6, upper: 0, lower: 0 };
    assert.ok(mouthWarp(xL, yL, frown) > 2.5 && mouthWarp(xR, yR, frown) > 2.5, `${key} corners fall`);
  }
});
