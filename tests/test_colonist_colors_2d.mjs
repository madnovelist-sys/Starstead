// The 2D colonist's clothing colours and her makeup (alpha 60): the pure pixel functions the
// raster painter uses, checked on small made-up images.
import assert from "node:assert/strict";
import test from "node:test";
import {
  CLOTH_CHROMA, clothTone, findLashLine, garmentTintWeights, lipWeights, paintMakeup2D, skinness,
} from "../static/js/game/colonist_assets_2d.js";
import { faceOption } from "../static/js/game/face_options.js";

const KHAKI = [150, 142, 120]; // the painted cloth: greyish, low saturation
const CREAM = [235, 222, 196]; // the tee: a warm, more saturated cream
const LEATHER = [95, 62, 45];
const SKIN = [200, 140, 105];

function image(w, h, paint) {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const [r, g, b, a = 255] = paint(x, y);
      d.set([r, g, b, a], (y * w + x) * 4);
    }
  }
  return d;
}
const mask = (w, h, inMask) => image(w, h, (x, y) => [255, 255, 255, inMask(x, y) ? 255 : 0]);

test("cloth takes the colour, the tee and the belt keep theirs", () => {
  const w = 40, h = 20;
  // cloth on the left; the tee on the right, which the supplied mask wrongly covers up to x 30;
  // a patch of cloth the mask missed (x 2-6, y 2-5); a strip of belt leather (y 16-17)
  const d = image(w, h, (x, y) => (y >= 16 && y <= 17 && x < 20 ? LEATHER : x < 20 ? KHAKI : CREAM));
  const md = mask(w, h, (x, y) => !(x >= 2 && x <= 6 && y >= 2 && y <= 5) && x < 30);
  const wt = garmentTintWeights(d, md, w, h);
  const at = (x, y) => wt[y * w + x];
  assert.ok(at(10, 10) > 0.95, "cloth in the mask is coloured");
  assert.ok(at(4, 3) > 0.95, "cloth the mask missed is coloured too (no grey patches)");
  assert.equal(at(35, 10), 0, "the tee outside the mask stays cream");
  assert.ok(at(25, 10) < 0.05, "the tee under the mask's edge stays cream (no coloured fringe)");
  assert.ok(at(10, 16) < 0.2, "belt leather keeps its own colour");
});

test("a sunlit patch far inside the mask is still cloth", () => {
  // the back of an overshirt: all mask, with a light warm highlight in the middle and no tee anywhere
  const w = 50, h = 50;
  const d = image(w, h, (x, y) => (Math.hypot(x - 25, y - 25) < 5 ? CREAM : KHAKI));
  const wt = garmentTintWeights(d, mask(w, h, () => true), w, h);
  assert.ok(wt[25 * w + 25] > 0.95);
});

test("cloth tone: one middle value per kind, and a softer colour", () => {
  const d = image(4, 4, () => [150, 130, 110]);
  const tone = clothTone(d, null, 122, "#c9764a");
  const lum = 0.299 * 150 + 0.587 * 130 + 0.114 * 110;
  assert.ok(Math.abs(tone.lumScale - 122 / Math.round(lum)) < 1e-9);
  const tl = 0.299 * 201 + 0.587 * 118 + 0.114 * 74;
  assert.ok(Math.abs(tone.col[0] - (tl + (201 - tl) * CLOTH_CHROMA)) < 1e-9);
  assert.ok(CLOTH_CHROMA < 1, "the palette colour is softened, not laid on at full strength");
  assert.ok(Math.abs(tone.ch[0] - (150 - lum)) < 1e-9, "the paint's colour cast is measured, to keep patches");
});

test("skinness picks bare skin, not the cream tee or the cloth", () => {
  assert.ok(skinness(...SKIN) > 0.9);
  assert.equal(skinness(...CREAM), 0);
  assert.equal(skinness(...KHAKI), 0);
});

// a little painted face: skin, two lash lines (a far eye at left, a near eye at right) and lips
function face() {
  const w = 90, h = 70;
  const lashY = (x, cx, half) => 20 + Math.round(((x - cx) / half) ** 2 * 2);
  const raw = image(w, h, (x, y) => {
    if (x >= 6 && x <= 22 && y === lashY(x, 14, 8)) return [30, 20, 20];
    if (x >= 46 && x <= 70 && y === lashY(x, 58, 12)) return [30, 20, 20];
    if (((x - 38) / 11) ** 2 + ((y - 50) / 3.5) ** 2 < 1) return [190, 110, 105];
    if (x >= 86) return [0, 0, 0, 0];
    return SKIN;
  });
  return { w, h, raw, pts: { eyeL: [14, 21], eyeR: [58, 19], mouth: [39, 50] } };
}

test("the lash line is found from the paint", () => {
  const { w, h, raw } = face();
  const eye = findLashLine(raw, w, h, 58, 19);
  assert.equal(eye.minX, 46);
  assert.equal(eye.maxX, 70);
  assert.equal(eye.line.find(([x]) => x === 58)[1], 20);
});

test("the lips are found by their hue, only round the mouth", () => {
  const { w, h, raw } = face();
  const lips = lipWeights(raw, w, h, 39, 50);
  assert.ok(lips[50 * w + 38] > 0.8, "the middle of the lips");
  assert.equal(lips[30 * w + 38], 0, "skin above the mouth");
  assert.equal(lips[50 * w + 5], 0, "far from the mouth");
});

test("makeup paints the parts chosen and nothing else", () => {
  const { w, h, raw, pts } = face();
  assert.equal(paintMakeup2D(raw.slice(), raw, w, h, pts, null), null, "a plain face is left alone");

  const dst = raw.slice();
  const found = paintMakeup2D(dst, raw, w, h, pts, { shadow: null, liner: 3, blush: null, lip: "#a52c2e" });
  assert.ok(found.eyes[0] && found.eyes[1], "both eyes are found");
  const px = (x, y) => Array.from(dst.slice((y * w + x) * 4, (y * w + x) * 4 + 4));
  const was = (x, y) => Array.from(raw.slice((y * w + x) * 4, (y * w + x) * 4 + 4));
  const lip = px(38, 50), lip0 = was(38, 50);
  assert.ok(lip[0] - lip[1] > lip0[0] - lip0[1], "the lips turn redder");
  assert.deepEqual(px(40, 8), was(40, 8), "skin away from the eyes and lips is untouched");
  assert.ok(px(70, 21)[0] < was(70, 21)[0] - 40, "the liner thickens the lash line above its outer end");
  assert.ok(px(73, 20)[0] < was(73, 20)[0] - 40, "winged liner flicks out past the outer corner");
  assert.deepEqual(px(88, 20), [0, 0, 0, 0], "nothing is painted where the sprite is transparent");

  const noLiner = raw.slice();
  paintMakeup2D(noLiner, raw, w, h, pts, { shadow: null, liner: 0, blush: null, lip: "#a52c2e" });
  assert.deepEqual(Array.from(noLiner.slice((21 * w + 70) * 4, (21 * w + 70) * 4 + 4)), was(70, 21), "no liner unless chosen");
});

test("a plain face has no makeup at all; each part is its own choice", () => {
  assert.equal(faceOption({ gender: "female" }), null);
  assert.equal(faceOption({ gender: "female", eyeliner: "none", lipstick: "none" }), null);
  const winged = faceOption({ gender: "female", eyeliner: "winged" });
  assert.equal(winged.liner, 3);
  assert.equal(winged.lip, null);
  assert.equal(faceOption({ gender: "female", makeup: "smoky" }).liner, 2);
});
