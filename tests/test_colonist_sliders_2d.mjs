// The 2D colonist's face sliders and expressions together (alpha 61): pieces warped with the
// face, like beards, must still be drawn from their own pivot.
import assert from "node:assert/strict";
import test from "node:test";
import { drawColonist } from "../static/js/game/colonist.js";
import { colonistAssetsReady, loadColonistAssets2D } from "../static/js/game/colonist_assets_2d.js";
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
