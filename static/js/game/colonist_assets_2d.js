// Asset-Based Layered 2D Illustrated Character Compositor for Starstead (Alpha 60).
// Assembles, customizes, animates, and renders high-resolution hand-illustrated raster character
// assets (`heads-atlas.png`, `hair-atlas.png`, `body-atlas.png`) across 4 isometric directions
// (`SE`, `SW`, `NW`, `NE`), 14 animations, 14 hairstyles, 4 facial structure presets, modular
// hand-illustrated SE/NW ears & 6 eyebrow styles, full 16-slider anatomical customization
// (Height, Build, Shoulders, Hips, Face width, Face length, Jaw width, Nose profile, Nose width,
// Eye spacing, Brow height, Mouth shape, Lip thickness, Ear position, Ear shape, Ear size),
// non-mirrored scars, centered low-cheek facial hair, local face-mesh expression warping,
// selective mask garment tinting, front collar/lapel neck occlusion, trouser-cuff & tucked-riding-boot
// layering, and time-of-day lighting.

import { COLONIST_2D_MANIFEST } from "./colonist_manifest_2d.js";
import { faceOption } from "./face_options.js";

const HEAD_S = 0.128;   // ~17.28u cranium-to-chin -> 7.18-head adult proportions in 124u height
const TORSO_S = 0.212;  // 144px waist-to-collar -> 30.5u torso span
const PELVIS_S = 0.164;
const LIMB_S = 0.196;
const ARM_S = 0.192;    // Full opaque sleeve volume filling vest & jacket armholes cleanly
const RIDE_S = 0.19;            // riding boot scale (one size, not stretched to the shin)
const LACE_S = 0.19;            // lace-up boot scale
const SHIN_REST = 26.5;         // a standing shin's length on screen, in units
const SHIN_FIT = 0.93;          // the shin's width, so it meets the end of the thigh at the knee
const PELVIS_CROTCH = { SE: 80.6, NW: 84.2 }; // painted px from the hip piece's pivot (the belt) to the crotch
const CROTCH_BELOW_HIP = 2.0;   // the crotch sits this far below the hip joints

// Explicit direction-dependent 21-layer schema (separating layer ordering rules from appearance data).
export const LAYER_ORDER_2D = {
  front: [
    "rearHair", "rearClothing", "farLimbs", "legs", "feetFootwear",
    "neck", "baseTorso", "head", "ears", "facialShading", "facialFeatures",
    "makeupAndSkinDetails", "clothingOverlays", "facialHair", "eyeglasses",
    "frontHair", "hats", "accessories", "heldToolsAndObjects", "nearLimbs",
    "foregroundHairAndClothing",
  ],
  back: [
    "farLimbs", "legs", "feetFootwear", "neck", "head", "ears",
    "baseTorso", "rearClothing", "clothingOverlays", "rearHair", "frontHair",
    "hats", "accessories", "heldToolsAndObjects", "nearLimbs", "foregroundHairAndClothing",
  ],
};

const LIGHTING_GRADES = {
  daylight: [1.00, 1.00, 1.00],
  golden:   [1.07, 0.95, 0.83],
  twilight: [0.79, 0.86, 1.04],
  lantern:  [1.05, 0.91, 0.76],
};

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const atlasImages = { heads: null, hair: null, body: null };
let loadStarted = false;
let assetsLoaded = false;
const readyListeners = new Set();
const spriteCache = new Map();
const sculptedHeadCache = new Map();
const warpedHeadCache = new Map();
const MAX_CACHE = 460;
const MAX_SCULPT_CACHE = 220;
const MAX_WARP_CACHE = 180;

export function colonistAssetsReady() {
  return assetsLoaded;
}

export function onColonistAssetsReady(cb) {
  if (typeof cb !== "function") return () => {};
  if (assetsLoaded) {
    cb();
    return () => {};
  }
  readyListeners.add(cb);
  loadColonistAssets2D();
  return () => readyListeners.delete(cb);
}

export function loadColonistAssets2D() {
  if (assetsLoaded || loadStarted) return;
  if (typeof Image === "undefined" || typeof document === "undefined") return;
  loadStarted = true;

  const banks = Object.entries(COLONIST_2D_MANIFEST.atlases);
  let remaining = banks.length;

  for (const [bank, url] of banks) {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      atlasImages[bank] = img;
      remaining -= 1;
      if (remaining === 0) {
        assetsLoaded = true;
        for (const fn of [...readyListeners]) {
          try { fn(); } catch (_) {}
        }
        readyListeners.clear();
      }
    };
    img.onerror = () => {
      loadStarted = false;
    };
    img.src = url;
  }
}

function hexToRgb(hex) {
  const h = String(hex || "#888888").replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function makeCanvas(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, w);
  c.height = Math.max(1, h);
  return c;
}

const smooth = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * How much each pixel of a garment sprite takes the chosen colour, 0 to 1. `d` is the sprite's
 * RGBA, `md` its mask's RGBA (the mask is in the alpha). The masks that came with the painted
 * sprites are blocky: they colour the edge and the shadows of the cream tee (an orange fringe on a
 * rust jacket), and they miss strips and patches of the khaki cloth (grey marks down the front and
 * by the pockets). So the paint corrects the mask. The tee is a warm cream, more saturated than the
 * greyish khaki cloth in light and in shadow, and is never coloured. Khaki the mask missed is
 * coloured unless it touches the tee. Belt leather (saturated and dark) keeps its own colour.
 * A magenta mask pixel (the mask is otherwise white) marks paint that is never coloured whatever
 * it looks like: the shirt's sleeve tops in the vest's armholes, which are cream in shadow.
 */
export function garmentTintWeights(d, md, w, h) {
  const n = w * h;
  const raw = new Float32Array(n), leather = new Float32Array(n), light = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const i = p * 4, r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, c = mx - mn;
    const s = c > 0 ? c / (1 - Math.abs(2 * l - 1)) : 0;
    let hue = 0;
    if (c > 0) {
      hue = (mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4) * 60;
      if (hue < 0) hue += 360;
    }
    // cream cotton (hue 30-50) and any painted skin (hue 10-30) are warm and light; the cloth is
    // a greyish khaki. Half-transparent pixels count too: the collar piece fades out over the tee.
    const warm = hue >= 10 && hue <= 50 ? 1 : 0;
    raw[p] = d[i + 3] < 8 ? 0 : smooth(0.19, 0.25, s) * smooth(0.5, 0.6, l) * warm;
    leather[p] = smooth(0.24, 0.32, s) * (1 - smooth(0.4, 0.5, l));
    light[p] = l;
  }
  // average each pixel's cream score with its neighbours, so a stray warm speck in the cloth
  // stays cloth and a stray grey speck in the tee stays tee
  const cream = new Float32Array(n), nearCream = new Uint8Array(n);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let sum = 0, cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          sum += raw[yy * w + xx];
          cnt++;
        }
      }
      cream[y * w + x] = sum / cnt;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (cream[y * w + x] < 0.5) continue;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx >= 0 && yy >= 0 && xx < w && yy < h) nearCream[yy * w + xx] = 1;
        }
      }
    }
  }
  // distance (in pixels) to paint the supplied mask leaves out: the tee is there, so cream inside
  // the mask counts as tee only near it; farther out (the back of a shirt) it is sunlit cloth
  const far = 1e6, dist = new Float32Array(n);
  for (let p = 0; p < n; p++) dist[p] = d[p * 4 + 3] >= 128 && md[p * 4 + 3] < 128 ? 0 : far;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = y * w + x;
      if (x > 0) dist[p] = Math.min(dist[p], dist[p - 1] + 1);
      if (y > 0) dist[p] = Math.min(dist[p], dist[p - w] + 1);
      if (x > 0 && y > 0) dist[p] = Math.min(dist[p], dist[p - w - 1] + 1.4);
      if (x < w - 1 && y > 0) dist[p] = Math.min(dist[p], dist[p - w + 1] + 1.4);
    }
  }
  for (let y = h - 1; y >= 0; y--) {
    for (let x = w - 1; x >= 0; x--) {
      const p = y * w + x;
      if (x < w - 1) dist[p] = Math.min(dist[p], dist[p + 1] + 1);
      if (y < h - 1) dist[p] = Math.min(dist[p], dist[p + w] + 1);
      if (x < w - 1 && y < h - 1) dist[p] = Math.min(dist[p], dist[p + w + 1] + 1.4);
      if (x > 0 && y < h - 1) dist[p] = Math.min(dist[p], dist[p + w - 1] + 1.4);
    }
  }
  // cream joined to what the mask leaves out (the tee, the belt) is tee too, however far it runs
  // under the mask: below her belt the mask covers the tee as if it were jacket
  const joined = new Uint8Array(n), queue = [];
  for (let p = 0; p < n; p++) {
    if (cream[p] >= 0.5 && dist[p] <= 2.5) {
      joined[p] = 1;
      queue.push(p);
    }
  }
  while (queue.length) {
    const p = queue.pop(), x = p % w, y = (p - x) / w;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const xx = x + dx, yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const q = yy * w + xx;
      if (!joined[q] && cream[q] >= 0.35) {
        joined[q] = 1;
        queue.push(q);
      }
    }
  }
  const out = new Float32Array(n);
  for (let p = 0; p < n; p++) {
    const notCream = 1 - smooth(0.35, 0.65, cream[p]);
    const ma = md[p * 4 + 3];
    if (ma >= 128 && md[p * 4 + 1] < 64) {
      out[p] = 0; // marked to keep its paint
    } else if (ma >= 128) {
      const teeNear = joined[p] ? 1 : 1 - smooth(8, 14, dist[p]);
      out[p] = (1 - (1 - notCream) * teeNear) * (1 - leather[p] * 0.85);
    } else {
      out[p] = nearCream[p] || light[p] <= 0.16 ? 0 : notCream * (1 - leather[p]);
    }
  }
  return out;
}
const garmentWeightCache = new Map();

/** A painted skin pixel's colour in the player's skin tone (t*), by its value. */
function skinRamp(r, gr, lum, tr, tg, tb) {
  const nL = clamp(lum / 188.0, 0.0, 1.45);
  const dr = tr * 0.54, dg = tg * 0.45, db = tb * 0.44;
  let sr, sg, sb;
  if (nL <= 1.0) {
    const k = Math.pow(nL, 0.88);
    sr = dr + (tr - dr) * k;
    sg = dg + (tg - dg) * k;
    sb = db + (tb - db) * k;
  } else {
    const k = clamp((nL - 1.0) / 0.42, 0.0, 1.0);
    sr = tr + (Math.min(255, tr * 1.14 + 14) - tr) * k;
    sg = tg + (Math.min(255, tg * 1.14 + 10) - tg) * k;
    sb = tb + (Math.min(255, tb * 1.14 + 7) - tb) * k;
  }
  const subRed = clamp((r - gr) - 36.0, -12.0, 32.0);
  return [sr + subRed * 0.46, sg - subRed * 0.13, sb];
}

/** How much a painted pixel is bare skin (a warm, ruddy hue), 0 to 1: the collar pieces show some neck. */
export function skinness(r, g, b) {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), c = mx - mn;
  if (c < 8) return 0;
  const l = (mx + mn) / 510, s = c / 255 / (1 - Math.abs(2 * l - 1));
  let hue = (mx === r ? ((g - b) / c) % 6 : mx === g ? (b - r) / c + 2 : (r - g) / c + 4) * 60;
  if (hue < 0) hue += 360;
  return smooth(4, 8, hue) * (1 - smooth(27, 31, hue)) * smooth(0.22, 0.32, s) * smooth(0.22, 0.32, l) * (1 - smooth(0.88, 0.94, l));
}

// Cloth colour. The palette colours were chosen for the 3D figure's toon shading; laid flat over the
// painted cloth at full strength they came out louder than the muted painted art round them, so
// the colour keeps CLOTH_CHROMA of its strength and highlights warm toward paper. Each cloth piece
// was painted a little lighter or darker than the next (the trail thigh much lighter than the
// shin), which showed as seams at the knees and hips, so every piece's middle value is set to one
// value per kind (GARMENT_VALUE, TROUSER_VALUE) first.
export const CLOTH_CHROMA = 0.8;
const CLOTH_LIGHT = 0.42;
const CLOTH_KEEP_PAINT = 0.7;
const GARMENT_VALUE = 122;
const TROUSER_VALUE = 108;

// Where an open jacket or overshirt shows the trousers between its fronts, below the belt, in the
// torso sprite's own pixels (x0, y0, x1, y1). The supplied masks colour it as the jacket; it takes
// the trousers' colour instead.
const TROUSER_GAPS = {
  "torso_male_field-jacket_SE": [29, 193, 66, 226],
  "torso_female_field-jacket_SE": [26, 182, 64, 215],
  "torso_male_overshirt_SE": [21, 187, 60, 216],
  "torso_female_overshirt_SE": [21, 161, 57, 205],
};

/** The softened colour, the scale to the kind's middle value and the paint's mean colour cast. */
export function clothTone(d, weights, value, colorHex) {
  const hist = new Uint32Array(256);
  let cr = 0, cg = 0, cb = 0, n = 0;
  for (let i = 0, p = 0; i < d.length; i += 4, p++) {
    if (d[i + 3] < 200 || (weights && weights[p] < 0.5)) continue;
    const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (l < 60) continue; // ink
    hist[Math.round(l)]++;
    cr += d[i] - l;
    cg += d[i + 1] - l;
    cb += d[i + 2] - l;
    n++;
  }
  let med = value;
  if (n) {
    for (let k = 0, acc = 0; k < 256; k++) {
      acc += hist[k];
      if (acc * 2 >= n) {
        med = k;
        break;
      }
    }
  }
  const [tr, tg, tb] = hexToRgb(colorHex);
  const tl = 0.299 * tr + 0.587 * tg + 0.114 * tb;
  return {
    col: [tl + (tr - tl) * CLOTH_CHROMA, tl + (tg - tl) * CLOTH_CHROMA, tl + (tb - tl) * CLOTH_CHROMA],
    lumScale: med > 0 ? value / med : 1,
    ch: n ? [cr / n, cg / n, cb / n] : [0, 0, 0],
  };
}

function qSliderFactor(val) {
  const v = clamp(Number(val ?? 50), 0, 100);
  return Math.round((v - 50) / 2) / 25; // Quantized [-1 .. +1] in 2-point increments (51 steps)
}

// The nine face sliders, quantised, as one cache tag (any of them can move the eyes or the mouth).
const FACE_SLIDERS = ["face_width", "face_length", "jaw", "nose", "nose_width", "eyes", "brow_height", "mouth_shape", "lip_thickness"];
function faceSliderTag(look) {
  return FACE_SLIDERS.map((k) => qSliderFactor(look[k])).join(",");
}

// How much of the eye colour a head pixel takes: inside an iris's circle and between its lids,
// but not the lash-black lash line and pupil, and not the eye whites (bright and grey).
export function irisWeight(px, py, lum, sat, irises) {
  for (const [cx, cy, rad, top, bot] of irises) {
    const disc = clamp(rad + 0.5 - Math.hypot(px - cx, py - cy), 0, 1);
    if (disc <= 0) continue;
    const lids = clamp(bot + 0.5 - py, 0, 1) * clamp(py - top + 0.5, 0, 1);
    const dark = clamp((lum - 30) / 16, 0, 1);
    const white = clamp((lum - 135) / 25, 0, 1) * clamp((0.33 - sat) / 0.08, 0, 1);
    return disc * lids * dark * (1 - white);
  }
  return 0;
}

// Hairstyles that leave the ear showing from behind (the ear is drawn over the hair).
const EAR_UNCOVERED_NW = new Set(["bald", "shaved", "undercut", "cropped", "short", "braid", "bun", "tied-back"]);

export function selectEarShapeKey(earShapeVal) {
  const v = clamp(Number(earShapeVal ?? 50), 0, 100);
  if (v <= 35) return "round";
  if (v >= 65) return "tapered";
  return "classic";
}

/**
 * Retrieve (or bake once into an offscreen `<canvas>`) a luminance-preserving tinted sprite
 * from `COLONIST_2D_MANIFEST`, preserving painted linework, folds, sclera whites, cream shirts & belts,
 * plus per-pixel environmental time-of-day lighting harmony (`daylight`, `golden`, `twilight`, `lantern`).
 */
export function getTintedSprite2D(
  bank,
  key,
  tintMode = null,
  colorHex = null,
  maskKey = null,
  irisHex = null,
  darken = 1.0,
  lightMode = "daylight",
  extra = null,
) {
  if (!assetsLoaded) return null;
  const info = COLONIST_2D_MANIFEST[bank]?.[key];
  const atlas = atlasImages[bank];
  if (!info || !atlas) return null;

  const qDark = Math.round(darken * 50) / 50;
  const grade = LIGHTING_GRADES[lightMode] ? lightMode : "daylight";
  const trousersHex = extra?.trousers || null, skinHex = tintMode === "garment" ? extra?.skin || null : null;
  const gap = tintMode === "garment" && trousersHex ? TROUSER_GAPS[key] || null : null;
  const ck = `${bank}:${key}:${tintMode || ""}:${colorHex || ""}:${maskKey || ""}:${irisHex || ""}:${qDark}:${grade}:${gap ? trousersHex : ""}:${skinHex || ""}`;
  const hit = spriteCache.get(ck);
  if (hit) return hit;

  const [sx, sy, sw, sh] = info.r;
  const c = makeCanvas(sw, sh);
  const g = c.getContext("2d", { willReadFrequently: true });
  if (!g) return null;
  g.drawImage(atlas, sx, sy, sw, sh, 0, 0, sw, sh);

  const [lgR, lgG, lgB] = LIGHTING_GRADES[grade];
  const needsProcess = (tintMode && colorHex) || qDark !== 1.0 || grade !== "daylight";

  if (needsProcess) {
    const imgData = g.getImageData(0, 0, sw, sh);
    const d = imgData.data;

    // where a masked garment takes the colour, corrected from the paint (garmentTintWeights)
    let maskWeights = null;
    if (maskKey && COLONIST_2D_MANIFEST[bank]?.[maskKey]) {
      const wk = `${bank}:${key}:${maskKey}`;
      maskWeights = garmentWeightCache.get(wk) || null;
      if (!maskWeights) {
        const [mx, my, mw, mh] = COLONIST_2D_MANIFEST[bank][maskKey].r;
        const mc = makeCanvas(sw, sh);
        const mg = mc.getContext("2d", { willReadFrequently: true });
        if (mg) {
          mg.drawImage(atlas, mx, my, Math.min(mw, sw), Math.min(mh, sh), 0, 0, Math.min(mw, sw), Math.min(mh, sh));
          maskWeights = garmentTintWeights(d, mg.getImageData(0, 0, sw, sh).data, sw, sh);
          garmentWeightCache.set(wk, maskWeights);
        }
      }
    }

    const [tr, tg, tb] = colorHex ? hexToRgb(colorHex) : [255, 255, 255];
    // the painted irises, measured on the art (irisL/irisR: centre, radius, upper and lower lid)
    const hasIris = !!(irisHex && info.irisL && info.irisR);
    const [irR, irG, irB] = hasIris ? hexToRgb(irisHex) : [0, 0, 0];
    const irises = hasIris ? [info.irisL, info.irisR].map(([x, y, rad, top, bot]) =>
      [info.p[0] + x, info.p[1] + y, rad, info.p[1] + top, info.p[1] + bot]) : [];

    const cloth = (tintMode === "garment" || tintMode === "trousers") && colorHex
      ? clothTone(d, maskWeights, tintMode === "trousers" ? TROUSER_VALUE : GARMENT_VALUE, colorHex)
      : null;
    // the trousers between the fronts keep the paint's own shading (they are in the jacket's shadow)
    const gapCloth = cloth && gap
      ? { ...cloth, col: clothTone(d, null, TROUSER_VALUE, trousersHex).col }
      : null;

    const skinRGB = cloth && skinHex ? hexToRgb(skinHex) : null;
    const mulR = qDark * lgR;
    const mulG = qDark * lgG;
    const mulB = qDark * lgB;

    for (let i = 0, pIdx = 0; i < d.length; i += 4, pIdx++) {
      const a = d[i + 3];
      if (a === 0) continue;

      const r = d[i], gr = d[i + 1], b = d[i + 2];
      const lum = 0.299 * r + 0.587 * gr + 0.114 * b;
      let or = r, og = gr, ob = b;

      if (tintMode === "hair" && colorHex) {
        const nL = clamp(lum / 112.0, 0.0, 2.2);
        const dr = tr * 0.46, dg = tg * 0.42, db = tb * 0.48;
        const sr = tr + (245 - tr) * 0.34 + 14;
        const sg = tg + (222 - tg) * 0.34 + 14;
        const sb = tb + (195 - tb) * 0.34 + 14;
        let hr, hg, hb;
        if (nL <= 1.0) {
          const k = Math.pow(nL, 0.92);
          hr = dr + (tr - dr) * k;
          hg = dg + (tg - dg) * k;
          hb = db + (tb - db) * k;
        } else {
          const k = clamp((nL - 1.0) / 1.05, 0.0, 1.0);
          hr = tr + (sr - tr) * k;
          hg = tg + (sg - tg) * k;
          hb = tb + (sb - tb) * k;
        }
        const inkKeep = clamp((46.0 - lum) / 26.0, 0.0, 1.0);
        or = hr * (1 - inkKeep) + r * inkKeep;
        og = hg * (1 - inkKeep) + gr * inkKeep;
        ob = hb * (1 - inkKeep) + b * inkKeep;
      } else if (tintMode === "skin" && colorHex) {
        const maxC = Math.max(r, gr, b), minC = Math.min(r, gr, b);
        const chroma = maxC - minC;
        const scleraKeep = clamp((lum - 216.0) / 24.0, 0.0, 1.0) * clamp((34.0 - chroma) / 18.0, 0.0, 1.0);
        const inkKeep = clamp((68.0 - lum) / 36.0, 0.0, 1.0);
        const keep = Math.max(scleraKeep, inkKeep);

        const [sr, sg, sb] = skinRamp(r, gr, lum, tr, tg, tb);

        or = sr * (1 - keep) + r * keep;
        og = sg * (1 - keep) + gr * keep;
        ob = sb * (1 - keep) + b * keep;

        if (hasIris) {
          const w = irisWeight(pIdx % sw, (pIdx / sw) | 0, lum, maxC > 0 ? chroma / maxC : 0, irises);
          if (w > 0) {
            const iNL = clamp(lum / 105.0, 0.35, 1.45);
            or += (irR * iNL - or) * w;
            og += (irG * iNL - og) * w;
            ob += (irB * iNL - ob) * w;
          }
        }
      } else if (cloth) {
        // the paint's value, evened out between pieces, picks a point on the colour's ramp:
        // shadow, the colour, then a warm paper light (not a brighter, louder colour)
        const L = lum * cloth.lumScale;
        const nL = clamp(L / 138.0, 0.0, 1.85);
        const px = pIdx % sw, py = (pIdx - px) / sw;
        const inGap = gapCloth && px >= gap[0] && px <= gap[2] && py >= gap[1] && py <= gap[3];
        const [cR, cG, cB] = inGap ? gapCloth.col : cloth.col;
        let cr, cg, cb;
        if (nL <= 1.0) {
          const k = Math.pow(nL, 0.92);
          cr = cR * 0.44 + (cR * 0.56) * k;
          cg = cG * 0.45 + (cG * 0.55) * k;
          cb = cB * 0.50 + (cB * 0.50) * k;
        } else {
          const k = clamp((nL - 1.0) / 0.75, 0.0, 1.0) * CLOTH_LIGHT;
          cr = cR + (255 - cR) * k;
          cg = cG + (244 - cG) * k;
          cb = cB + (222 - cB) * k;
        }
        // the paint's own colour differences (patches, darns, worn spots) carry over
        cr += (r - lum - cloth.ch[0]) * CLOTH_KEEP_PAINT;
        cg += (gr - lum - cloth.ch[1]) * CLOTH_KEEP_PAINT;
        cb += (b - lum - cloth.ch[2]) * CLOTH_KEEP_PAINT;
        const inkKeep = clamp((56.0 - lum) / 30.0, 0.0, 1.0);
        const trOut = cr * (1 - inkKeep) + r * inkKeep;
        const tgOut = cg * (1 - inkKeep) + gr * inkKeep;
        const tbOut = cb * (1 - inkKeep) + b * inkKeep;

        if (maskWeights) {
          const mw = maskWeights[pIdx];
          or = r * (1 - mw) + trOut * mw;
          og = gr * (1 - mw) + tgOut * mw;
          ob = b * (1 - mw) + tbOut * mw;
        } else {
          or = trOut;
          og = tgOut;
          ob = tbOut;
        }
        if (skinRGB) {
          const sk = skinness(r, gr, b);
          if (sk > 0) {
            const [sr, sg, sb] = skinRamp(r, gr, lum, skinRGB[0], skinRGB[1], skinRGB[2]);
            or += (sr - or) * sk;
            og += (sg - og) * sk;
            ob += (sb - ob) * sk;
          }
        }
      }

      d[i]     = clamp(Math.round(or * mulR), 0, 255);
      d[i + 1] = clamp(Math.round(og * mulG), 0, 255);
      d[i + 2] = clamp(Math.round(ob * mulB), 0, 255);
    }
    g.putImageData(imgData, 0, 0);
  }

  const entry = { canvas: c, info };
  spriteCache.set(ck, entry);
  if (spriteCache.size > MAX_CACHE) {
    spriteCache.delete(spriteCache.keys().next().value);
  }
  return entry;
}

/**
 * Build anatomical displacement kernels, plateau eye-spacing shifts, painterly volume shading cues,
 * and updated facial landmarks for all 9 facial structure & feature sliders:
 *   `face_width`, `face_length`, `jaw`, `nose`, `nose_width`, `eyes`, `brow_height`, `mouth_shape`, `lip_thickness`.
 * Preserves circular irises/pupils, hairline crown seating, and neck-in-collar seating!
 */
// Mouth shape and lip thickness (mouthWarp), in sprite pixels at 0 or 100 on the slider.
const MOUTH_SMILE = 3.6;      // how far the corners rise (100) or fall (0); the middle stays
const MOUTH_SPREAD = 0.45;    // past the corners, in half mouth-widths, where the bend fades out
const MOUTH_REACH = 8.5;      // how far above and below the mouth line the bend carries
const LIP_UPPER = 1.8, LIP_LOWER = 2.2;            // how far each lip's outer edge moves
const LIP_UPPER_BODY = 5.5, LIP_LOWER_BODY = 6.5;  // the lip heights over which they grow
const LIP_FLAT = 1.0;         // either side of the mouth line nothing stretches (the lips stay closed)
const LIP_FADE = 6.0;         // the skin past each lip that takes up the move

const smoothstep01 = (t) => {
  const c = clamp(t, 0, 1);
  return c * c * (3 - 2 * c);
};

function mouthLineY(x, m) {
  if (x <= m.xM) return m.yL + (m.yM - m.yL) * clamp((x - m.xL) / Math.max(1, m.xM - m.xL), 0, 1);
  return m.yM + (m.yR - m.yM) * clamp((x - m.xM) / Math.max(1, m.xR - m.xM), 0, 1);
}

// The vertical move (backward-mapped, like the kernels) for one pixel of the mouth bend. Every
// slope stays well under 1, so the paint is never folded back on itself.
export function mouthWarp(x, y, m) {
  const xc = (m.xL + m.xR) * 0.5, hw = Math.max(1, (m.xR - m.xL) * 0.5);
  const au = Math.abs((x - xc) / hw);
  if (au > 1 + MOUTH_SPREAD) return 0;
  const d = y - mouthLineY(x, m); // > 0 below the line
  let dy = 0;
  if (m.smile) {
    const along = au <= 1 ? au * au : 1 - smoothstep01((au - 1) / MOUTH_SPREAD);
    dy -= m.smile * along * Math.exp(-((d / MOUTH_REACH) ** 2));
  }
  if ((m.upper || m.lower) && au < 1) {
    const a = Math.abs(d) - LIP_FLAT;
    if (a > 0) {
      const body = d < 0 ? LIP_UPPER_BODY : LIP_LOWER_BODY;
      const prof = a < body ? smoothstep01(a / body) : 1 - smoothstep01((a - body) / LIP_FADE);
      dy += (d < 0 ? -m.upper : m.lower) * Math.pow(1 - au * au, 0.7) * prof;
    }
  }
  return dy;
}

function buildFaceSculptSpec(baseHeadInfo, look, layerKind = "head") {
  const fFaceW = qSliderFactor(look.face_width);
  const fFaceL = qSliderFactor(look.face_length);
  const fJaw   = qSliderFactor(look.jaw);
  const fNose  = qSliderFactor(look.nose);
  const fNoseW = qSliderFactor(look.nose_width);
  const fEyes  = qSliderFactor(look.eyes);
  const fBrow  = qSliderFactor(look.brow_height);
  const fMouth = qSliderFactor(look.mouth_shape);
  const fLip   = qSliderFactor(look.lip_thickness);

  const keyStr = `${fFaceW},${fFaceL},${fJaw},${fNose},${fNoseW},${fEyes},${fBrow},${fMouth},${fLip}`;
  const isNeutral = (
    fFaceW === 0 && fFaceL === 0 && fJaw === 0 && fNose === 0 && fNoseW === 0 &&
    fEyes === 0 && fBrow === 0 && fMouth === 0 && fLip === 0
  );

  const [px0, py0] = baseHeadInfo.p;
  const eLx = px0 + baseHeadInfo.eyeL[0], eLy = py0 + baseHeadInfo.eyeL[1];
  const eRx = px0 + baseHeadInfo.eyeR[0], eRy = py0 + baseHeadInfo.eyeR[1];
  const mx0 = px0 + baseHeadInfo.mouth[0], my0 = py0 + baseHeadInfo.mouth[1];
  const eyeY = (eLy + eRy) * 0.5;

  const eyeDxL = -2.3 * fEyes;
  const eyeDxR =  3.5 * fEyes;
  const mouthDy = 2.85 * fFaceL;
  const myEff = my0 + mouthDy;
  const earDx = 1.7 * fFaceW + 0.9 * fJaw;

  const updatedInfo = isNeutral ? baseHeadInfo : {
    ...baseHeadInfo,
    eyeL:  [Number((baseHeadInfo.eyeL[0] + eyeDxL).toFixed(2)), baseHeadInfo.eyeL[1]],
    eyeR:  [Number((baseHeadInfo.eyeR[0] + eyeDxR).toFixed(2)), baseHeadInfo.eyeR[1]],
    mouth: [baseHeadInfo.mouth[0], Number((baseHeadInfo.mouth[1] + mouthDy).toFixed(2))],
    ear:   baseHeadInfo.ear ? [Number((baseHeadInfo.ear[0] + earDx).toFixed(2)), baseHeadInfo.ear[1]] : undefined,
  };

  if (isNeutral) {
    return { isNeutral: true, keyStr, updatedInfo, kernels: [], plateaus: [], ellipses: [], mouths: [], neckGateY: py0 - 11.0 };
  }

  // `kernels`: [cx, cy, rad, kdx, kdy, minYGate]
  const kernels = [];
  // `plateaus` (rigid-core eye shift so irises & pupils remain 100% circular): [cx, cy, rCore, rOuter, kdx, kdy]
  const plateaus = [];
  // `ellipses` (anisotropic upper/lower lip cushion sculpt): [cx, cy, rx, ry, kdx, kdy]
  const ellipses = [];
  // `mouths`: mouth shape and lip thickness along the measured mouth line (mouthWarp)
  const mouths = [];

  if (layerKind === "head" || layerKind === "beard") {
    // 1. Face Width (zygomatic cheekbones & midface fullness below temple hairline)
    if (Math.abs(fFaceW) > 1e-3) {
      kernels.push(
        [eRx + 23.0, eRy + 13.0, 26.5,  3.6 * fFaceW, 0.0, eyeY - 4.0],
        [eLx - 9.0,  eLy + 15.5, 18.5, -1.7 * fFaceW, 0.0, eyeY + 3.0],
      );
    }

    // 2. Face Length (maxillofacial mid-to-lower face vertical proportion below orbit)
    if (Math.abs(fFaceL) > 1e-3) {
      kernels.push(
        [mx0 + 5.5, my0 + 4.0, 34.0, 0.0, 3.25 * fFaceL, eyeY + 5.0],
      );
    }

    // 3. Jaw Width (mandibular gonion angle, lower jaw slope & chin mentum)
    if (Math.abs(fJaw) > 1e-3) {
      kernels.push(
        [eRx + 24.0, myEff + 2.0,  26.5,  5.3 * fJaw, 1.4 * fJaw, eyeY + 12.0],
        [mx0 - 17.0, myEff + 6.5,  21.0, -3.1 * fJaw, 0.8 * fJaw, eyeY + 14.0],
        [mx0 - 1.0,  myEff + 16.5, 16.5, -0.7 * fJaw, 1.2 * fJaw, eyeY + 18.0],
      );
    }

    // 4–5. Mouth shape (corners down at 0, up at 100) and lip thickness, both bent along the line
    // between the lips as measured on each head (mouthLine: left corner, middle, right corner).
    // The line itself is never stretched, so the lips stay closed.
    if ((Math.abs(fMouth) > 1e-3 || Math.abs(fLip) > 1e-3) && baseHeadInfo.mouthLine) {
      const kMul = layerKind === "beard" ? 0.82 : 1.0;
      const [[xL, yL], [xM, yM], [xR, yR]] = baseHeadInfo.mouthLine;
      mouths.push({
        xL: px0 + xL, yL: py0 + yL + mouthDy,
        xM: px0 + xM, yM: py0 + yM + mouthDy,
        xR: px0 + xR, yR: py0 + yR + mouthDy,
        smile: MOUTH_SMILE * fMouth,
        upper: LIP_UPPER * fLip * kMul,
        lower: LIP_LOWER * fLip * kMul,
      });
    }
  }

  if (layerKind === "head") {
    // 6. Eye Spacing (rigid-core plateau shift keeping irises circular; glasses follow it in glassesFit)
    if (Math.abs(fEyes) > 1e-3) {
      plateaus.push(
        [eLx,       eLy, 6.2, 14.8, eyeDxL, 0.0],
        [eRx + 0.5, eRy, 7.6, 17.6, eyeDxR, 0.0],
      );
    }
  }

  const bridgeX = eLx * 0.72 + eRx * 0.28 - 2.0;
  const bridgeY = eyeY + 10.5;
  const tipX = mx0 - 10.0;
  const tipY = eyeY * 0.36 + myEff * 0.64 - 4.2;
  const alaRX = tipX + 12.5;
  const alaRY = tipY + 1.2;
  const alaLX = tipX - 3.5;
  const alaLY = tipY + 0.4;

  if (layerKind === "glasses" && Math.abs(fNose) > 1e-3) {
    kernels.push([bridgeX + 4.0, eyeY + 2.5, 10.5, -0.7 * fNose, -0.4 * fNose, -999]);
  }

  if (layerKind === "head") {
    // 7. Nose Profile (`0` upturned shorter button nose <-> `100` longer prominent aquiline bridge & tip)
    if (Math.abs(fNose) > 1e-3) {
      kernels.push(
        [bridgeX, bridgeY, 13.0, -2.9 * fNose, -0.9 * fNose, eyeY + 1.0],
        [tipX,    tipY,    14.4, -2.7 * fNose,  4.3 * fNose, eyeY + 6.0],
        [alaRX,   alaRY,   11.4,  0.2 * fNose,  2.0 * fNose, eyeY + 8.0],
      );
    }

    // 8. Nose Width (`0` slender narrow bridge & alae <-> `100` broader bridge & nostrils)
    if (Math.abs(fNoseW) > 1e-3) {
      kernels.push(
        [alaRX,         alaRY,         13.5,  5.0 * fNoseW, 0.4 * fNoseW, eyeY + 6.0],
        [alaLX,         alaLY,         10.8, -2.6 * fNoseW, 0.0,          eyeY + 6.0],
        [bridgeX + 7.5, bridgeY + 3.0, 11.4,  2.7 * fNoseW, 0.0,          eyeY + 2.0],
      );
    }

    // 9. Supraorbital Brow-Bone Ridge Shift (accompanying the modular illustrated eyebrows on `brow_height`!)
    if (Math.abs(fBrow) > 1e-3) {
      kernels.push(
        [eLx + eyeDxL,       eLy - 11.5, 11.0, 0.0, -2.2 * fBrow, -999, eyeY - 5.8],
        [eRx + eyeDxR + 1.5, eRy - 12.0, 13.5, 0.0, -2.4 * fBrow, -999, eyeY - 5.8],
      );
    }
  }

  return {
    isNeutral: false,
    keyStr,
    updatedInfo,
    kernels,
    plateaus,
    ellipses,
    mouths,
    neckGateY: py0 - 10.5,
    shading: layerKind === "head" ? {
      fNose, fLip, fJaw,
      bridgeX: bridgeX - 1.8 * fNose,
      bridgeY,
      tipX: tipX - 1.8 * fNose,
      tipY: tipY + 2.8 * fNose,
      lipX: mx0 + 1.5,
      lipY: myEff + 2.4 + 1.4 * fLip,
      chinCreaseY: myEff + 6.2 + 2.0 * fLip,
    } : null,
  };
}

function getSculptedFaceSprite2D(baseSprite, baseHeadInfo, cacheTag, look, layerKind = "head") {
  if (!baseSprite || !baseHeadInfo?.eyeL) {
    return { sprite: baseSprite, headInfo: baseHeadInfo };
  }
  const spec = buildFaceSculptSpec(baseHeadInfo, look, layerKind);
  if (spec.isNeutral || (spec.kernels.length === 0 && spec.plateaus.length === 0 && spec.ellipses.length === 0 && spec.mouths.length === 0)) {
    return { sprite: baseSprite, headInfo: spec.updatedInfo };
  }

  const ck = `${cacheTag}:${layerKind}:${spec.keyStr}`;
  const hit = sculptedHeadCache.get(ck);
  if (hit) return { sprite: hit, headInfo: spec.updatedInfo };

  const srcCanvas = baseSprite.canvas;
  const w = srcCanvas.width, h = srcCanvas.height;
  const sg = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!sg || typeof sg.getImageData !== "function") {
    return { sprite: baseSprite, headInfo: spec.updatedInfo };
  }

  const srcData = sg.getImageData(0, 0, w, h).data;
  const outCanvas = makeCanvas(w, h);
  const og = outCanvas.getContext("2d", { willReadFrequently: true });
  if (!og) return { sprite: baseSprite, headInfo: spec.updatedInfo };
  const outImg = og.createImageData(w, h);
  const dst = outImg.data;
  dst.set(srcData);

  const offX = baseSprite.info.p[0] - baseHeadInfo.p[0];
  const offY = baseSprite.info.p[1] - baseHeadInfo.p[1];
  const neckGateY = spec.neckGateY + offY;

  let minX = w, minY = h, maxX = 0, maxY = 0;
  const kList = spec.kernels.map(([cx, cy, rad, kdx, kdy, minYG = -999, maxYG = 9999]) => {
    const x = cx + offX, y = cy + offY;
    minX = Math.min(minX, Math.floor(x - rad - 2));
    minY = Math.min(minY, Math.floor(y - rad - 2));
    maxX = Math.max(maxX, Math.ceil(x + rad + 2));
    maxY = Math.max(maxY, Math.ceil(y + rad + 2));
    return [x, y, rad, rad * rad, kdx, kdy, minYG + offY, maxYG + offY];
  });
  const pList = spec.plateaus.map(([cx, cy, rCore, rOut, kdx, kdy]) => {
    const x = cx + offX, y = cy + offY;
    minX = Math.min(minX, Math.floor(x - rOut - 2));
    minY = Math.min(minY, Math.floor(y - rOut - 2));
    maxX = Math.max(maxX, Math.ceil(x + rOut + 2));
    maxY = Math.max(maxY, Math.ceil(y + rOut + 2));
    return [x, y, rCore, rOut, kdx, kdy];
  });
  const eList = spec.ellipses.map(([cx, cy, rx, ry, kdx, kdy]) => {
    const x = cx + offX, y = cy + offY;
    minX = Math.min(minX, Math.floor(x - rx - 2));
    minY = Math.min(minY, Math.floor(y - ry - 2));
    maxX = Math.max(maxX, Math.ceil(x + rx + 2));
    maxY = Math.max(maxY, Math.ceil(y + ry + 2));
    return [x, y, rx, ry, kdx, kdy];
  });
  const mList = spec.mouths.map((mo) => {
    const s = { ...mo, xL: mo.xL + offX, xM: mo.xM + offX, xR: mo.xR + offX, yL: mo.yL + offY, yM: mo.yM + offY, yR: mo.yR + offY };
    const reach = (s.xR - s.xL) * 0.5 * (1 + MOUTH_SPREAD);
    minX = Math.min(minX, Math.floor((s.xL + s.xR) * 0.5 - reach - 2));
    maxX = Math.max(maxX, Math.ceil((s.xL + s.xR) * 0.5 + reach + 2));
    minY = Math.min(minY, Math.floor(Math.min(s.yL, s.yM, s.yR) - 18));
    maxY = Math.max(maxY, Math.ceil(Math.max(s.yL, s.yM, s.yR) + 18));
    return s;
  });

  minX = clamp(minX, 0, w - 1);
  minY = clamp(minY, 0, h - 1);
  maxX = clamp(maxX, 0, w - 1);
  maxY = clamp(maxY, 0, h - 1);

  const sh = spec.shading;

  for (let y = minY; y <= maxY; y++) {
    // Smoothly lock neck base (`y >= neckGateY`) inside `collar_*_SE`!
    const neckGuard = layerKind === "glasses" ? 1.0 : clamp((neckGateY + 12.0 - y) / 13.0, 0.0, 1.0);
    if (neckGuard <= 1e-3) continue;

    for (let x = minX; x <= maxX; x++) {
      let dx = 0, dy = 0;

      for (let k = 0; k < kList.length; k++) {
        const [cx, cy, , r2, kdx, kdy, minYG, maxYG] = kList[k];
        if (y < minYG - 4.0 || y > maxYG + 4.0) continue;
        const qx = x - cx, qy = y - cy;
        const d2 = qx * qx + qy * qy;
        if (d2 < r2) {
          let yGate = 1.0;
          if (y < minYG + 4.0) yGate *= clamp((y - (minYG - 4.0)) / 8.0, 0.0, 1.0);
          if (y > maxYG - 4.0) yGate *= clamp(((maxYG + 4.0) - y) / 8.0, 0.0, 1.0);
          const t = 1.0 - d2 / r2;
          const wt = t * t * yGate;
          dx += wt * kdx;
          dy += wt * kdy;
        }
      }

      for (let p = 0; p < pList.length; p++) {
        const [cx, cy, rCore, rOut, kdx, kdy] = pList[p];
        const dist = Math.hypot(x - cx, y - cy);
        if (dist < rOut) {
          let wt = 1.0;
          if (dist > rCore) {
            const u = (dist - rCore) / Math.max(0.5, rOut - rCore);
            const s = 1.0 - u * u * (3.0 - 2.0 * u);
            wt = s;
          }
          dx += wt * kdx;
          dy += wt * kdy;
        }
      }

      for (let e = 0; e < eList.length; e++) {
        const [cx, cy, rx, ry, kdx, kdy] = eList[e];
        const ux = (x - cx) / rx, uy = (y - cy) / ry;
        const d2 = ux * ux + uy * uy;
        if (d2 < 1.0) {
          const t = 1.0 - d2;
          const wt = t * t;
          dx += wt * kdx;
          dy += wt * kdy;
        }
      }

      for (let mo = 0; mo < mList.length; mo++) dy += mouthWarp(x, y, mList[mo]);

      dx *= neckGuard;
      dy *= neckGuard;

      const outIdx = (y * w + x) * 4;
      if (Math.abs(dx) > 1e-3 || Math.abs(dy) > 1e-3) {
        const sx = x - dx;
        const sy = y - dy;
        if (sx < 0 || sx > w - 1.001 || sy < 0 || sy > h - 1.001) {
          dst[outIdx] = 0; dst[outIdx + 1] = 0; dst[outIdx + 2] = 0; dst[outIdx + 3] = 0;
        } else {
          const x0 = sx | 0, y0 = sy | 0;
          const fx = sx - x0, fy = sy - y0;
          const i00 = (y0 * w + x0) * 4;
          const i10 = i00 + 4;
          const i01 = i00 + w * 4;
          const i11 = i01 + 4;
          const w00 = (1 - fx) * (1 - fy);
          const w10 = fx * (1 - fy);
          const w01 = (1 - fx) * fy;
          const w11 = fx * fy;

          dst[outIdx]     = Math.round(srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11);
          dst[outIdx + 1] = Math.round(srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11);
          dst[outIdx + 2] = Math.round(srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11);
          dst[outIdx + 3] = Math.round(srcData[i00 + 3] * w00 + srcData[i10 + 3] * w10 + srcData[i01 + 3] * w01 + srcData[i11 + 3] * w11);
        }
      }

      // Subtle painterly 3D volume shading cues for prominent/button noses & fuller sculpted lips!
      if (sh && dst[outIdx + 3] > 200) {
        let mul = 1.0;
        if (Math.abs(sh.fNose) > 0.15) {
          if (sh.fNose > 0) {
            // Crisp sunlit dorsal ridge highlight + sub-tip shadow on prominent aquiline nose
            const dBr = ((x - (sh.bridgeX + offX + 1.2)) / 2.4) ** 2 + ((y - (sh.bridgeY + offY + 2.0)) / 6.5) ** 2;
            if (dBr < 2.2) mul += 0.055 * sh.fNose * Math.exp(-dBr);
            const dSub = ((x - (sh.tipX + offX + 4.5)) / 5.5) ** 2 + ((y - (sh.tipY + offY + 3.2)) / 2.4) ** 2;
            if (dSub < 2.2) mul -= 0.075 * sh.fNose * Math.exp(-dSub);
          } else {
            // Soft button-tip highlight on upturned shorter nose
            const dTip = ((x - (sh.tipX + offX + 1.5)) / 3.2) ** 2 + ((y - (sh.tipY + offY - 1.0)) / 2.6) ** 2;
            if (dTip < 2.2) mul += 0.055 * (-sh.fNose) * Math.exp(-dTip);
          }
        }
        if (sh.fLip > 0.15) {
          // Soft lower-lip cushion highlight + mentolabial shadow underneath fuller lower lip
          const dLipH = ((x - (sh.lipX + offX)) / 6.5) ** 2 + ((y - (sh.lipY + offY)) / 1.8) ** 2;
          if (dLipH < 2.2) mul += 0.06 * sh.fLip * Math.exp(-dLipH);
          const dChinS = ((x - (sh.lipX + offX)) / 6.5) ** 2 + ((y - (sh.chinCreaseY + offY)) / 2.0) ** 2;
          if (dChinS < 2.2) mul -= 0.07 * sh.fLip * Math.exp(-dChinS);
        }
        if (Math.abs(mul - 1.0) > 1e-3) {
          dst[outIdx]     = clamp(Math.round(dst[outIdx] * mul), 0, 255);
          dst[outIdx + 1] = clamp(Math.round(dst[outIdx + 1] * mul), 0, 255);
          dst[outIdx + 2] = clamp(Math.round(dst[outIdx + 2] * mul), 0, 255);
        }
      }
    }
  }

  og.putImageData(outImg, 0, 0);
  const entry = { canvas: outCanvas, info: layerKind === "head" ? spec.updatedInfo : baseSprite.info };
  sculptedHeadCache.set(ck, entry);
  if (sculptedHeadCache.size > MAX_SCULPT_CACHE) {
    sculptedHeadCache.delete(sculptedHeadCache.keys().next().value);
  }
  return { sprite: entry, headInfo: spec.updatedInfo };
}

/**
 * Local Anatomical Face-Mesh Expression Warper.
 * Smoothly warps the character's OWN hand-illustrated facial features (eyelids, cheeks,
 * lips, chin, and any attached male beard!) with zero blurry ghosted face-patches and zero `fillRect` boxes.
 */
function buildExpressionKernels(headInfo, expr, talkOpen = 0) {
  const [px0, py0] = headInfo.p;
  const eLx = px0 + headInfo.eyeL[0], eLy = py0 + headInfo.eyeL[1];
  const eRx = px0 + headInfo.eyeR[0], eRy = py0 + headInfo.eyeR[1];
  const mx  = px0 + headInfo.mouth[0], my = py0 + headInfo.mouth[1];

  const mcx = mx + 2.0, mcy = my + 1.2;
  const mLx = mx - 10.0, mLy = my + 1.0;
  const mRx = mx + 14.5, mRy = my + 0.8;

  const bLinX = eLx + 7.5,  bLinY = eLy - 10.5;
  const bLoutX = eLx - 6.0, bLoutY = eLy - 9.0;
  const bRinX = eRx - 8.5,  bRinY = eRy - 10.8;
  const bRoutX = eRx + 12.5, bRoutY = eRy - 9.0;

  const kernels = [];
  let mouthGap = 0;
  let cornerArch = 0;
  let showTeeth = false;

  if (expr === "warm") {
    kernels.push(
      [mLx, mLy, 14.5, -1.1, -3.4],
      [mRx, mRy, 17.5,  1.6, -4.2],
      [mcx, mcy + 4.0, 14.0, 0.0, -0.8],
      [eLx, eLy + 6.5, 11.5, 0.0, -1.2],
      [eRx + 2.0, eRy + 7.0, 13.5, 0.0, -1.5],
      [bLinX, bLinY, 14.0, 0.0, -1.0],
      [bRinX, bRinY, 15.0, 0.0, -1.0],
    );
  } else if (expr === "bright") {
    mouthGap = 5.2;
    cornerArch = -3.3;
    showTeeth = true;
    kernels.push(
      [mLx, mLy, 15.5, -1.3, -3.9],
      [mRx, mRy, 18.5,  2.0, -4.8],
      [eLx, eLy + 6.0, 12.5, 0.0, -1.9],
      [eRx + 2.0, eRy + 6.5, 14.5, 0.0, -2.2],
      [bLinX, bLinY, 15.0, 0.0, -1.8],
      [bRinX, bRinY, 16.0, 0.0, -2.0],
    );
  } else if (expr === "wry") {
    kernels.push(
      [mRx, mRy, 18.0, 2.0, -4.7],
      [mcx + 5.0, mcy, 13.5, 0.8, -2.0],
      [mLx, mLy, 12.5, 0.4, 0.8],
      [bRinX + 5.0, bRinY - 1.0, 17.0, 0.0, -2.6],
      [bRoutX, bRoutY, 15.0, 0.0, -1.5],
      [bLinX, bLinY, 15.0, 0.5, 1.3],
      [eRx + 2.0, eRy + 6.5, 11.5, 0.0, -1.1],
    );
  } else if (expr === "focused") {
    kernels.push(
      [bLinX, bLinY, 17.5,  1.0,  2.4],
      [bRinX, bRinY, 19.0, -1.2,  2.6],
      [eLx, eLy + 5.5, 10.5, 0.0, -1.1],
      [eRx, eRy + 5.5, 11.5, 0.0, -1.2],
      [mLx, mLy, 12.5,  0.8,  0.4],
      [mRx, mRy, 14.5, -1.0,  0.5],
    );
  } else if (expr === "concern") {
    kernels.push(
      [bLinX, bLinY, 16.5,  0.6, -3.6],
      [bRinX, bRinY, 18.5, -0.8, -4.0],
      [bLoutX, bLoutY, 14.0, 0.0,  1.5],
      [bRoutX, bRoutY, 15.0, 0.0,  1.7],
      [mLx, mLy, 13.5, -0.4,  2.5],
      [mRx, mRy, 15.5,  0.4,  2.9],
      [mcx, mcy, 12.0,  0.0, -0.8],
    );
  } else if (expr === "surprise") {
    mouthGap = 4.2;
    cornerArch = 0.5;
    showTeeth = false;
    kernels.push(
      [bLinX, bLinY, 17.0, 0.0, -3.9],
      [bLoutX, bLoutY, 16.0, 0.0, -3.3],
      [bRinX, bRinY, 18.5, 0.0, -4.2],
      [bRoutX, bRoutY, 17.0, 0.0, -3.5],
      [eLx, eLy - 3.5, 10.0, 0.0, -1.6],
      [eRx, eRy - 3.8, 11.5, 0.0, -1.8],
      [mLx, mLy, 12.5,  1.4,  0.5],
      [mRx, mRy, 14.5, -1.8,  0.5],
    );
  } else if (expr === "frown") {
    kernels.push(
      [mLx, mLy, 14.5, -0.5,  3.3],
      [mRx, mRy, 17.0,  0.5,  3.8],
      [mcx, mcy - 1.5, 12.5, 0.0, -1.1],
      [bLinX, bLinY, 16.5,  0.5,  1.6],
      [bRinX, bRinY, 18.0, -0.5,  1.8],
    );
  } else if (expr === "anger") {
    kernels.push(
      [bLinX, bLinY, 18.5,  1.3,  3.3],
      [bRinX, bRinY, 20.5, -1.6,  3.6],
      [bLoutX, bLoutY, 15.0, 0.0, -1.2],
      [bRoutX, bRoutY, 16.0, 0.0, -1.4],
      [eLx, eLy - 3.0, 9.5, 0.0,  1.1],
      [eRx, eRy - 3.2, 11.0, 0.0,  1.3],
      [eLx, eLy + 5.0, 9.5, 0.0, -1.0],
      [eRx, eRy + 5.2, 11.0, 0.0, -1.1],
      [mLx, mLy, 14.5, -0.4,  3.0],
      [mRx, mRy, 16.5,  0.4,  3.4],
      [mcx, mcy - 1.5, 11.5, 0.0, -1.0],
    );
  } else if (expr === "talking") {
    const op = clamp(talkOpen, 0.15, 1.0);
    mouthGap = 1.0 + op * 4.2;
    cornerArch = -0.8 * op;
    showTeeth = op > 0.42;
    const narrow = (1.0 - op) * 0.8;
    kernels.push(
      [mLx, mLy, 12.5,  narrow, -0.6 * op],
      [mRx, mRy, 14.5, -narrow, -0.8 * op],
      [bLinX, bLinY, 15.5, 0.0, -1.5 * op],
      [bRinX, bRinY, 16.5, 0.0, -1.7 * op],
    );
  }

  if (mouthGap > 0.1) {
    kernels.push(
      [mcx, mcy - 4.0, 14.5, 0.0, -mouthGap * 0.24],
      [mcx, mcy + 9.0, 25.0, 0.0,  mouthGap * 0.78],
    );
  }

  return { kernels, mcx, mcy, mouthGap, cornerArch, showTeeth, bLinX, bLinY, bRinX, bRinY };
}

function getExpressionBrowActing(expr, talkOpen = 0) {
  switch (expr) {
    case "warm":     return { dyL: -0.9, rotL: -0.04, dyR: -1.0, rotR:  0.04 };
    case "bright":   return { dyL: -1.7, rotL: -0.06, dyR: -1.9, rotR:  0.06 };
    case "wry":      return { dyL:  1.1, rotL:  0.06, dyR: -2.5, rotR:  0.05 };
    case "focused":  return { dyL:  1.6, rotL:  0.11, dyR:  1.7, rotR: -0.11 };
    case "concern":  return { dyL: -1.8, rotL: -0.17, dyR: -2.0, rotR:  0.17 };
    case "surprise": return { dyL: -3.5, rotL: -0.04, dyR: -3.8, rotR:  0.04 };
    case "frown":    return { dyL:  1.1, rotL:  0.07, dyR:  1.2, rotR: -0.07 };
    case "anger":    return { dyL:  2.0, rotL:  0.19, dyR:  2.2, rotR: -0.19 };
    case "talking":  return { dyL: -1.2 * talkOpen, rotL: -0.03 * talkOpen, dyR: -1.4 * talkOpen, rotR: 0.03 * talkOpen };
    default:         return { dyL: 0.0, rotL: 0.0, dyR: 0.0, rotR: 0.0 };
  }
}

function getWarpedFaceSprite2D(baseSprite, headInfo, cacheTag, expr, talkStep = 0, isHeadSurface = true, lightMode = "daylight") {
  if (!baseSprite || !headInfo?.eyeL || !expr || expr === "calm") return baseSprite;

  const ck = `${cacheTag}:${expr}:${talkStep}:${isHeadSurface ? 1 : 0}:${lightMode}`;
  const hit = warpedHeadCache.get(ck);
  if (hit) return hit;

  const srcCanvas = baseSprite.canvas;
  const w = srcCanvas.width, h = srcCanvas.height;
  const sg = srcCanvas.getContext("2d", { willReadFrequently: true });
  if (!sg || typeof sg.getImageData !== "function") return baseSprite;

  const srcData = sg.getImageData(0, 0, w, h).data;
  const outCanvas = makeCanvas(w, h);
  const og = outCanvas.getContext("2d", { willReadFrequently: true });
  if (!og) return baseSprite;
  const outImg = og.createImageData(w, h);
  const dst = outImg.data;

  const offX = baseSprite.info.p[0] - headInfo.p[0];
  const offY = baseSprite.info.p[1] - headInfo.p[1];

  const talkOpen = talkStep / 4.0;
  const spec = buildExpressionKernels(headInfo, expr, talkOpen);
  const kernels = spec.kernels.map(([cx, cy, rad, kdx, kdy]) => [cx + offX, cy + offY, rad, rad * rad, kdx, kdy]);

  let minX = w, minY = h, maxX = 0, maxY = 0;
  for (const [cx, cy, rad] of kernels) {
    minX = Math.min(minX, Math.floor(cx - rad - 1));
    minY = Math.min(minY, Math.floor(cy - rad - 1));
    maxX = Math.max(maxX, Math.ceil(cx + rad + 1));
    maxY = Math.max(maxY, Math.ceil(cy + rad + 1));
  }
  minX = clamp(minX, 0, w - 1);
  minY = clamp(minY, 0, h - 1);
  maxX = clamp(maxX, 0, w - 1);
  maxY = clamp(maxY, 0, h - 1);

  dst.set(srcData);

  const [lgR, lgG, lgB] = LIGHTING_GRADES[lightMode] || LIGHTING_GRADES.daylight;
  const mcx = spec.mcx + offX;
  const mcy = spec.mcy + offY;
  const halfW = expr === "surprise" ? 7.4 : 10.6;
  const gx = (spec.bLinX + spec.bRinX) * 0.5 + offX;
  const gy = (spec.bLinY + spec.bRinY) * 0.5 + (expr === "concern" ? -1.5 : 2.5) + offY;
  const hasGlabella = isHeadSurface && (expr === "anger" || expr === "focused" || expr === "concern");
  const glabellaStr = expr === "anger" ? 0.20 : 0.12;

  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      let dx = 0, dy = 0;
      for (let k = 0; k < kernels.length; k++) {
        const [cx, cy, , r2, kdx, kdy] = kernels[k];
        const qx = x - cx, qy = y - cy;
        const d2 = qx * qx + qy * qy;
        if (d2 < r2) {
          const t = 1.0 - d2 / r2;
          const wt = t * t;
          dx += wt * kdx;
          dy += wt * kdy;
        }
      }

      const outIdx = (y * w + x) * 4;
      if (Math.abs(dx) > 1e-3 || Math.abs(dy) > 1e-3) {
        const sx = clamp(x - dx, 0, w - 1.001);
        const sy = clamp(y - dy, 0, h - 1.001);
        const x0 = sx | 0, y0 = sy | 0;
        const fx = sx - x0, fy = sy - y0;
        const i00 = (y0 * w + x0) * 4;
        const i10 = i00 + 4;
        const i01 = i00 + w * 4;
        const i11 = i01 + 4;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;

        dst[outIdx]     = Math.round(srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11);
        dst[outIdx + 1] = Math.round(srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11);
        dst[outIdx + 2] = Math.round(srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11);
        dst[outIdx + 3] = Math.round(srcData[i00 + 3] * w00 + srcData[i10 + 3] * w10 + srcData[i01 + 3] * w01 + srcData[i11 + 3] * w11);
      }

      if (!isHeadSurface && spec.mouthGap > 0.4 && dst[outIdx + 3] > 10) {
        const u = (x - mcx) / (halfW * 0.96);
        if (Math.abs(u) < 1.0) {
          const spanProf = 1.0 - u * u;
          const yMid = mcy + spec.mouthGap * 0.26 + spec.cornerArch * (u * u);
          const halfG = (spec.mouthGap * 0.54) * Math.pow(spanProf, 0.78);
          const cov = clamp((halfG - Math.abs(y - yMid)) * 1.15, 0.0, 1.0);
          if (cov > 0.01) dst[outIdx + 3] = Math.round(dst[outIdx + 3] * (1.0 - cov * 0.94));
        }
      }
      if (isHeadSurface && spec.mouthGap > 0.4 && dst[outIdx + 3] > 180) {
        const u = (x - mcx) / halfW;
        if (Math.abs(u) < 1.0) {
          const spanProf = 1.0 - u * u;
          const yMid = mcy + spec.mouthGap * 0.26 + spec.cornerArch * (u * u);
          const halfG = (spec.mouthGap * 0.52) * Math.pow(spanProf, 0.78);
          const dyM = y - yMid;
          const cov = clamp((halfG - Math.abs(dyM)) * 1.15, 0.0, 1.0);
          if (cov > 0.01) {
            let cr = 64.0, cg = 26.0, cb = 25.0;
            const tW = clamp((dyM - halfG * 0.22) / Math.max(0.6, halfG * 0.55), 0.0, 1.0) * spanProf;
            cr = cr * (1 - tW) + 158.0 * tW;
            cg = cg * (1 - tW) + 76.0 * tW;
            cb = cb * (1 - tW) + 72.0 * tW;

            if (spec.showTeeth) {
              const toothBot = yMid - halfG * 0.04;
              const twMask = clamp((toothBot - y) * 1.3, 0.0, 1.0) * clamp((0.88 - Math.abs(u)) * 3.5, 0.0, 1.0);
              if (twMask > 0.01) {
                const sh3d = 0.80 + 0.20 * Math.max(0.0, 1.0 - (u * 1.1) * (u * 1.1));
                cr = cr * (1 - twMask) + 242.0 * sh3d * twMask;
                cg = cg * (1 - twMask) + 233.0 * sh3d * twMask;
                cb = cb * (1 - twMask) + 218.0 * sh3d * twMask;
              }
            }
            const rimAo = 0.72 + 0.28 * clamp((cov - 0.25) / 0.55, 0.0, 1.0);
            cr *= rimAo * lgR;
            cg *= rimAo * lgG;
            cb *= rimAo * lgB;
            dst[outIdx]     = clamp(Math.round(dst[outIdx] * (1 - cov) + cr * cov), 0, 255);
            dst[outIdx + 1] = clamp(Math.round(dst[outIdx + 1] * (1 - cov) + cg * cov), 0, 255);
            dst[outIdx + 2] = clamp(Math.round(dst[outIdx + 2] * (1 - cov) + cb * cov), 0, 255);
          }
        }
      }

      if (hasGlabella && dst[outIdx + 3] > 180) {
        const gd = ((x - gx) / 3.4) ** 2 + ((y - gy) / 6.5) ** 2;
        if (gd < 3.2) {
          const gw = Math.exp(-gd * 1.4) * glabellaStr;
          dst[outIdx]     = Math.round(dst[outIdx] * (1 - gw));
          dst[outIdx + 1] = Math.round(dst[outIdx + 1] * (1 - gw));
          dst[outIdx + 2] = Math.round(dst[outIdx + 2] * (1 - gw));
        }
      }
    }
  }

  og.putImageData(outImg, 0, 0);
  // Keep the warped sprite's own rect and pivot: a beard warped with the head's landmarks must
  // still be drawn from the beard's pivot, or it jumps up over the eyes. (The sculpted head's
  // own info already carries the moved eyes and mouth.)
  const entry = { canvas: outCanvas, info: baseSprite.info };
  warpedHeadCache.set(ck, entry);
  if (warpedHeadCache.size > MAX_WARP_CACHE) {
    warpedHeadCache.delete(warpedHeadCache.keys().next().value);
  }
  return entry;
}

function drawPart(ctx, sprite, worldX, worldY, scaleX, scaleY, rotRad = 0, flipX = false, alpha = 1.0) {
  if (!sprite) return;
  const { canvas, info } = sprite;
  const [px, py] = info.p;
  ctx.save();
  if (alpha < 0.995) ctx.globalAlpha *= alpha;
  ctx.translate(worldX, worldY);
  if (Math.abs(rotRad) > 1e-4) ctx.rotate(rotRad);
  ctx.scale(flipX ? -scaleX : scaleX, scaleY);
  ctx.drawImage(canvas, -px, -py);
  ctx.restore();
}

/**
 * Zero-shear affine 2D bone segment renderer mapping `(p) -> (p + end)` onto `p0 -> p1`
 * with exact endpoint meeting so forearms, hands, thighs, shins, and boots never detach.
 */
function boneFrame(sprite, p0, p1, baseS, flipX = false, customEndVec = null) {
  const endVec = customEndVec || sprite?.info?.end;
  if (!endVec) return null;
  const [ex, ey] = endVec;
  const fx = flipX ? -ex : ex;
  const restPx = Math.hypot(fx, ey) || 1;
  const restAng = Math.atan2(ey, fx);
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const tgtUnits = Math.hypot(dx, dy) || 0.01;
  const tgtAng = Math.atan2(dy, dx);
  const alongS = clamp(tgtUnits / (restPx * baseS), 0.45, 1.65) * baseS;
  const ux = dx / tgtUnits, uy = dy / tgtUnits;
  // where the piece's end point is actually drawn (the wrist, the knee...), and the turn that takes
  // the piece from the way it is painted to the way it is drawn
  const len = restPx * alongS;
  return { restAng, tgtAng, alongS, ux, uy, rot: tgtAng - restAng, end: { x: p0.x + ux * len, y: p0.y + uy * len } };
}

function drawBone(ctx, sprite, p0, p1, baseS, flipX = false, widthMul = 1.0, customStart = null, customEndVec = null) {
  if (!sprite) return null;
  const { canvas, info } = sprite;
  const [px, py] = customStart || info.p;
  const f = boneFrame(sprite, p0, p1, baseS, flipX, customEndVec);
  if (!f) return null;
  const perpS = baseS * widthMul;

  ctx.save();
  ctx.translate(p0.x, p0.y);
  ctx.rotate(f.tgtAng);
  ctx.scale(f.alongS, perpS);
  ctx.rotate(-f.restAng);
  if (flipX) ctx.scale(-1, 1);
  ctx.drawImage(canvas, -px, -py);
  ctx.restore();
  return f;
}

// A hand hangs from its forearm the way the two pieces are painted: it takes the forearm's turn,
// is pinned at the middle of its wrist, and sits `tuck` units back up the forearm so the joint
// never shows a gap.
const FAR_ARM_OUT = 1.6;      // front views: the far shoulder moves this far out from its painted socket
const HAND_S = 0.88;          // the hand's scale, in forearm scales (ARM_S)
const HAND_TUCK_CUFF = 1.1;   // under a jacket cuff, the wrist starts this far up inside the sleeve
const HAND_TUCK_BARE = 0.75;  // on a bare forearm, the hand overlaps the end of the forearm by this much
const HAND_FEATHER = 6;       // painted rows at the top of the hand that fade into the forearm
const featheredHands = new WeakMap();

function featheredHand(sprite) {
  if (!sprite) return null;
  const hit = featheredHands.get(sprite.canvas);
  if (hit) return hit;
  const { canvas } = sprite;
  const out = makeCanvas(canvas.width, canvas.height);
  const g = out.getContext("2d");
  if (!g) return sprite;
  g.drawImage(canvas, 0, 0);
  g.globalCompositeOperation = "destination-in";
  const top = Math.max(0, sprite.info.p[1] - 3);
  const grad = g.createLinearGradient(0, top, 0, top + HAND_FEATHER);
  grad.addColorStop(0, "rgba(0,0,0,0)");
  grad.addColorStop(1, "rgba(0,0,0,1)");
  g.fillStyle = grad;
  g.fillRect(0, 0, canvas.width, canvas.height);
  const entry = { canvas: out, info: sprite.info };
  featheredHands.set(canvas, entry);
  return entry;
}

// The hips go under both legs, their short painted legs cut off above their hems, under the thighs.
// The cut is clean, with rounded corners and an ink line: where the seat shows past the thighs
// (behind a bent leg, or from behind when seated) it reads as the seat's edge. A soft fade there
// showed as a pale wisp, and higher up as a pale streak beside the hip. When the hips bend
// (sitting, crouching), the cut rises nearer the crotch, so the hems don't show below the thighs.
const HIP_CUT_ROW = 20;       // painted rows below the crotch where the hips end, standing...
const SEAT_CUT_ROW = 3;       // ...and fully seated
const SEAT_ROUND = 9;         // painted px: how far up the rounded corners reach
const SEAT_INK = 3.5;         // painted px: the ink line along the edge
const SEAT_INK_COLOR = "rgba(36, 27, 33, 0.9)";
const cutHips = new WeakMap();

function hipsCut(sprite, cutRow) {
  if (!sprite) return null;
  let cache = cutHips.get(sprite.canvas);
  if (!cache) cutHips.set(sprite.canvas, (cache = new Map()));
  const row = Math.min(Math.round(cutRow), sprite.canvas.height - 1);
  if (cache.has(row)) return cache.get(row);
  const { canvas, info } = sprite;
  const out = makeCanvas(canvas.width, canvas.height);
  const g = out.getContext("2d");
  if (!g?.ellipse || !g.getImageData) return sprite; // a canvas that can't cut (the tests' stand-in)
  g.drawImage(canvas, 0, 0);
  g.globalCompositeOperation = "destination-in";
  roundedEnd(g, canvas.width, canvas.height, row - SEAT_ROUND, paintedSpan(g, canvas.width, row - 1), false);
  const entry = { canvas: out, info };
  cache.set(row, entry);
  return entry;
}

// Keeps (destination-in) what's above row `cy` (below it, if `top`) and a half ellipse past it
// across the painted span, so the piece ends in a rounded edge; then inks that edge. With no span,
// a straight cut.
function roundedEnd(g, w, h, cy, span, top) {
  g.fillStyle = "#000";
  g.beginPath();
  if (top) g.rect(0, cy, w, h - cy);
  else g.rect(0, 0, w, cy);
  if (!span) {
    if (top) g.rect(0, cy - SEAT_ROUND, w, SEAT_ROUND);
    else g.rect(0, cy, w, SEAT_ROUND);
    g.fill();
    return;
  }
  const cx = (span[0] + span[1]) / 2, a = (span[1] - span[0]) / 2 + 1;
  const [a0, a1] = top ? [Math.PI, Math.PI * 2] : [0, Math.PI];
  g.ellipse(cx, cy, a, SEAT_ROUND, 0, a0, a1);
  g.fill();
  g.globalCompositeOperation = "source-atop";
  g.strokeStyle = SEAT_INK_COLOR;
  g.lineWidth = SEAT_INK * 2; // half of it lies outside the cloth and is not drawn
  g.beginPath();
  g.ellipse(cx, cy, a, SEAT_ROUND, 0, a0, a1);
  g.stroke();
}

// The first and last painted (alpha over half) columns of one row of a canvas, or null.
function paintedSpan(g, w, row) {
  if (!g.getImageData || row < 0) return null;
  const d = g.getImageData(0, row, w, 1).data;
  let lo = -1, hi = -1;
  for (let x = 0; x < w; x++) if (d[x * 4 + 3] > 128) { if (lo < 0) lo = x; hi = x; }
  return lo < 0 ? null : [lo, hi + 1];
}

// The thigh's ends. At the knee: on a straight leg it fades softly over the top of the shin (drawn
// first), so the two read as one trouser leg; the more the knee bends, the more of the painted knee
// it keeps, since a bent knee's front shows past the shin. At the top: the thigh is painted from the
// waistband, which fades out (the hips under the legs show there; the band ends about 10 painted
// rows above the hip joint, and a fade much lower left a see-through corner poking out past the
// hip when the leg swings). A seated thigh keeps more of its top, as the seat behind the hip; with
// both legs bent it ends in a rounded, inked edge there, like the hips.
const KNEE_STEPS = 4;
const SEAT_STEPS = 3;
const THIGH_TOP = -5;         // painted rows from the hip joint where the top is gone, standing...
const SEAT_TOP = -13;         // ...and fully seated
const THIGH_TOP_FADE = 6;     // painted rows the top's fade takes
const thighEnds = new WeakMap();

function thighEnds2D(sprite, bend, seated, seatEdge = false) {
  if (!sprite?.info?.end) return sprite;
  const k = Math.round(clamp(bend / (Math.PI / 3), 0, 1) * KNEE_STEPS);
  const st = Math.round(clamp(seated, 0, 1) * SEAT_STEPS);
  const key = k * 10 + st + (seatEdge ? 100 : 0);
  let cache = thighEnds.get(sprite.canvas);
  if (!cache) thighEnds.set(sprite.canvas, (cache = new Map()));
  if (cache.has(key)) return cache.get(key);
  const { canvas, info } = sprite;
  const out = makeCanvas(canvas.width, canvas.height);
  const g = out.getContext("2d");
  if (!g?.createLinearGradient || !g.ellipse) return sprite; // a canvas that can't fade (the tests' stand-in)
  g.drawImage(canvas, 0, 0);
  g.globalCompositeOperation = "destination-in";
  const [px, py] = info.p, [ex, ey] = info.end;
  const len = Math.hypot(ex, ey) || 1;
  const ux = ex / len, uy = ey / len;
  const fade = (x0, y0, x1, y1) => {
    const grad = g.createLinearGradient(x0, y0, x1, y1);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(1, "rgba(0,0,0,1)");
    g.fillStyle = grad;
    g.fillRect(0, 0, canvas.width, canvas.height);
  };
  const t = k / KNEE_STEPS;
  const f0 = 14 * t, f1 = 10 + 10 * t; // painted px past the knee where the fade starts and ends
  const kx = px + ex, ky = py + ey;
  fade(kx + ux * f1, ky + uy * f1, kx + ux * f0, ky + uy * f0);
  const s = st / SEAT_STEPS;
  const t0 = THIGH_TOP + (SEAT_TOP - THIGH_TOP) * s; // painted rows from the hip joint
  if (seatEdge) {
    const cy = Math.round(py + t0 + SEAT_ROUND);
    roundedEnd(g, canvas.width, canvas.height, cy, paintedSpan(g, canvas.width, cy), true);
  } else {
    fade(0, py + t0, 0, py + t0 + THIGH_TOP_FADE);
  }
  const entry = { canvas: out, info };
  cache.set(key, entry);
  return entry;
}

function drawHandOnForearm(ctx, handSp, foreFrame, scale, tuck, flipX) {
  if (!handSp || !foreFrame) return;
  const x = foreFrame.end.x - foreFrame.ux * tuck;
  const y = foreFrame.end.y - foreFrame.uy * tuck;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(foreFrame.rot);
  if (flipX) ctx.scale(-1, 1);
  ctx.scale(scale, scale);
  ctx.drawImage(handSp.canvas, -handSp.info.p[0], -handSp.info.p[1]);
  ctx.restore();
}

function transformSocket(sock, waistX, waistY, sx, sy, rotRad, flipX) {
  const lx = (flipX ? -sock[0] : sock[0]) * sx;
  const ly = sock[1] * sy;
  const c = Math.cos(rotRad), s = Math.sin(rotRad);
  return {
    x: waistX + lx * c - ly * s,
    y: waistY + lx * s + ly * c,
  };
}


// ---------------------------------------------------------------------------------------------
// Her makeup (the Me page's four choices: eyeshadow, eyeliner, blush, lipstick, each on its own).
// It is painted into the face sprite before the expression warp, so it moves with the eyes and the
// mouth. The places come from the painting itself: each eye's upper lash line (the darkest paint
// near the eye's manifest point), and the lips (painted a pinker hue than the skin round them).
// ---------------------------------------------------------------------------------------------

const LINER_RGB = [34, 20, 20];
const madeUpHeadCache = new Map();

/** Find an eye's upper lash line in the untinted paint, near the eye's point (ax, ay). */
export function findLashLine(raw, w, h, ax, ay) {
  const x0 = Math.max(0, Math.round(ax - 15)), x1 = Math.min(w - 1, Math.round(ax + 15));
  const y0 = Math.max(0, Math.round(ay - 6)), y1 = Math.min(h - 1, Math.round(ay + 6));
  const top = new Map();
  for (let x = x0; x <= x1; x++) {
    for (let y = y0; y <= y1; y++) {
      const i = (y * w + x) * 4;
      if (raw[i + 3] < 200) continue;
      const l = 0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2];
      if (l < 45) {
        top.set(x, y);
        break;
      }
    }
  }
  if (top.size < 4) return null;
  // keep the longest run of neighbouring columns: the lash line, not a stray dark speck
  const xs = [...top.keys()].sort((a, b) => a - b);
  let best = [xs[0], xs[0]], run = [xs[0], xs[0]];
  for (let k = 1; k < xs.length; k++) {
    if (xs[k] - run[1] <= 2 && Math.abs(top.get(xs[k]) - top.get(run[1])) <= 3) run[1] = xs[k];
    else run = [xs[k], xs[k]];
    if (run[1] - run[0] > best[1] - best[0]) best = [...run];
  }
  const [minX, maxX] = best;
  if (maxX - minX < 5) return null;
  const line = [];
  for (let x = minX; x <= maxX; x++) {
    if (top.has(x)) line.push([x, top.get(x)]);
  }
  return { minX, maxX, width: maxX - minX, line, cy: line.reduce((a, q) => a + q[1], 0) / line.length + 3 };
}

/** How much each pixel is lip, 0 to 1, from the untinted paint round the mouth point (mx, my). */
export function lipWeights(raw, w, h, mx, my) {
  const out = new Float32Array(w * h);
  const cx = mx - 1.5, cy = my + 1, rx = 19, ry = 10;
  const x0 = Math.max(1, Math.floor(cx - rx)), x1 = Math.min(w - 2, Math.ceil(cx + rx));
  const y0 = Math.max(1, Math.floor(cy - ry)), y1 = Math.min(h - 2, Math.ceil(cy + ry));
  const hueAt = (p) => {
    const i = p * 4, r = raw[i], g = raw[i + 1], b = raw[i + 2];
    const mxc = Math.max(r, g, b), mnc = Math.min(r, g, b), c = mxc - mnc;
    if (c < 6 || raw[i + 3] < 200) return 40;
    let hue = (mxc === r ? ((g - b) / c) % 6 : mxc === g ? (b - r) / c + 2 : (r - g) / c + 4) * 60;
    return hue < 0 ? hue + 360 : hue;
  };
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
      if (e >= 1) continue;
      let sum = 0;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) sum += smooth(21.5, 18, hueAt((y + dy) * w + x + dx));
      }
      out[y * w + x] = (sum / 9) * (1 - smooth(0.7, 1, e));
    }
  }
  return out;
}

const mixPx = (d, i, r, g, b, a) => {
  d[i] = clamp(Math.round(d[i] + (r - d[i]) * a), 0, 255);
  d[i + 1] = clamp(Math.round(d[i + 1] + (g - d[i + 1]) * a), 0, 255);
  d[i + 2] = clamp(Math.round(d[i + 2] + (b - d[i + 2]) * a), 0, 255);
};

/**
 * Paint `makeup` ({ shadow, liner, blush, lip } as faceOption gives it) into `dst`, a tinted face
 * sprite's RGBA, using `raw`, the same sprite's untinted paint, to find the eyes and lips. `pts`
 * holds the eye and mouth points in the sprite's pixels; `mul` is the light the sprite was tinted
 * in. Returns what it found (for checks), or null.
 */
export function paintMakeup2D(dst, raw, w, h, pts, makeup, mul = [1, 1, 1]) {
  if (!makeup || !pts) return null;
  const eyes = [pts.eyeL, pts.eyeR].map((e, k) => {
    const lash = e ? findLashLine(raw, w, h, e[0], e[1]) : null;
    return lash ? { ...lash, outerLeft: k === 0 } : null;
  });
  const opaque = (p) => dst[p * 4 + 3] > 8;

  for (const eye of eyes) {
    if (!eye) continue;
    const { minX, maxX, width, line } = eye;
    const topAt = (x) => {
      if (x <= line[0][0]) return line[0][1];
      if (x >= line[line.length - 1][0]) return line[line.length - 1][1];
      let k = 0;
      while (line[k + 1][0] < x) k++;
      const [xa, ya] = line[k], [xb, yb] = line[k + 1];
      return ya + (yb - ya) * ((x - xa) / Math.max(1, xb - xa));
    };
    const outerU = (x) => clamp(eye.outerLeft ? (maxX - x) / width : (x - minX) / width, 0, 1);

    // eyeshadow: on the lid, from the lash line up toward the brow, deepest at the lashes
    if (makeup.shadow) {
      const [sr, sg, sb] = hexToRgb(makeup.shadow);
      const H = 2 + width * 0.3;
      for (let x = minX - 3; x <= maxX + 3; x++) {
        if (x < 0 || x >= w) continue;
        const edge = 1 - smooth(0, 3.5, Math.max(minX - x, x - maxX, 0));
        const top = topAt(x);
        for (let y = Math.floor(top - H); y <= Math.ceil(top); y++) {
          if (y < 0 || y >= h || !opaque(y * w + x)) continue;
          const up = (top - y) / H;
          if (up < -0.2 || up > 1) continue;
          const a = 0.7 * edge * Math.pow(clamp(1 - up, 0, 1), 0.9) * (0.75 + 0.25 * outerU(x));
          const i = (y * w + x) * 4;
          mixPx(dst, i, dst[i] * sr / 190, dst[i + 1] * sg / 190, dst[i + 2] * sb / 190, a);
        }
      }
    }

    // eyeliner: along the upper lash line, thicker toward the outer corner; winged adds a flick
    if (makeup.liner) {
      const bold = makeup.liner >= 2;
      const half = (u) => (bold ? 0.85 + 0.75 * u : 0.55 + 0.35 * u);
      const segs = [];
      for (let k = 0; k + 1 < line.length; k++) segs.push([line[k][0], line[k][1] - 0.2, line[k + 1][0], line[k + 1][1] - 0.2]);
      const outer = eye.outerLeft ? line[0] : line[line.length - 1];
      const dir = eye.outerLeft ? -1 : 1;
      const wingLen = makeup.liner === 3 ? Math.max(3, width * 0.32) : Math.max(1.2, width * 0.08);
      const wing = [outer[0], outer[1] - 0.2, outer[0] + dir * wingLen, outer[1] - 0.2 - wingLen * (makeup.liner === 3 ? 0.55 : 0.15)];
      const x0 = Math.floor(Math.min(minX, wing[2]) - 3), x1 = Math.ceil(Math.max(maxX, wing[2]) + 3);
      let yTop = Infinity, yBot = -Infinity;
      for (const [, y] of line) {
        yTop = Math.min(yTop, y);
        yBot = Math.max(yBot, y);
      }
      yTop = Math.floor(Math.min(yTop, wing[3]) - 3);
      yBot = Math.ceil(yBot + 2);
      const [lr, lg, lb] = LINER_RGB;
      for (let y = Math.max(0, yTop); y <= Math.min(h - 1, yBot); y++) {
        for (let x = Math.max(0, x0); x <= Math.min(w - 1, x1); x++) {
          if (!opaque(y * w + x)) continue;
          let cov = 0;
          for (const [ax, ay, bx, by] of segs) {
            const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1;
            const t = clamp(((x - ax) * vx + (y - ay) * vy) / L2, 0, 1);
            const px = ax + vx * t, py = ay + vy * t;
            // the line sits on the lashes and grows upward, never down over the eye
            const dy = y - py, dist = Math.hypot(x - px, dy < 0 ? dy : dy * 2.2);
            cov = Math.max(cov, clamp(half(outerU(px)) + 0.5 - dist, 0, 1));
          }
          {
            const [ax, ay, bx, by] = wing;
            const vx = bx - ax, vy = by - ay, L2 = vx * vx + vy * vy || 1;
            const t = clamp(((x - ax) * vx + (y - ay) * vy) / L2, 0, 1);
            const dist = Math.hypot(x - (ax + vx * t), y - (ay + vy * t));
            cov = Math.max(cov, clamp(half(1) * (1 - t * 0.85) + 0.5 - dist, 0, 1));
          }
          if (cov > 0) {
            const i = (y * w + x) * 4;
            mixPx(dst, i, lr * mul[0], lg * mul[1], lb * mul[2], cov * 0.9);
          }
        }
      }
    }
  }

  // blush: a soft flush on each cheek, below the eye and toward its outer side
  const [nearEye, farEye] = eyes[1] && eyes[0] && eyes[1].width < eyes[0].width ? [eyes[0], eyes[1]] : [eyes[1], eyes[0]];
  if (makeup.blush && pts.mouth) {
    const [br, bg, bb] = hexToRgb(makeup.blush);
    for (const [eye, strength] of [[nearEye, 0.34], [farEye, 0.28]]) {
      if (!eye) continue;
      const ecx = (eye.minX + eye.maxX) / 2;
      const cx = ecx + (eye.outerLeft ? -1 : 1) * eye.width * 0.18;
      const cy = eye.cy + (pts.mouth[1] - eye.cy) * 0.4;
      const rx = Math.max(5, eye.width * 0.55), ry = Math.max(4.5, eye.width * 0.36);
      for (let y = Math.floor(cy - ry * 1.6); y <= Math.ceil(cy + ry * 1.6); y++) {
        for (let x = Math.floor(cx - rx * 1.6); x <= Math.ceil(cx + rx * 1.6); x++) {
          if (x < 0 || y < 0 || x >= w || y >= h || !opaque(y * w + x)) continue;
          const e = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2;
          const a = strength * Math.exp(-e * 1.6);
          if (a < 0.01) continue;
          const i = (y * w + x) * 4;
          mixPx(dst, i, dst[i] * br / 200, dst[i + 1] * bg / 200, dst[i + 2] * bb / 200, a);
        }
      }
    }
  }

  // lipstick: the lips take the colour, keeping the paint's shading and the dark line between them
  let lips = null;
  if (makeup.lip && pts.mouth) {
    lips = lipWeights(raw, w, h, pts.mouth[0], pts.mouth[1]);
    const lums = [];
    for (let p = 0; p < w * h; p++) {
      if (lips[p] > 0.6) lums.push(0.299 * raw[p * 4] + 0.587 * raw[p * 4 + 1] + 0.114 * raw[p * 4 + 2]);
    }
    lums.sort((a, b) => a - b);
    const mid = lums.length ? lums[lums.length >> 1] : 140;
    const [pr, pg, pb] = hexToRgb(makeup.lip);
    const lipL = Math.max(1, 0.299 * pr + 0.587 * pg + 0.114 * pb);
    for (let p = 0; p < w * h; p++) {
      const wgt = lips[p];
      if (wgt < 0.02 || !opaque(p)) continue;
      const i = p * 4;
      const l = 0.299 * raw[i] + 0.587 * raw[i + 1] + 0.114 * raw[i + 2];
      // the colour keeps the paint's shading. A colour darker than her lips covers them; a lighter
      // one lifts them only a fifth of the way, so a rose over darker skin is a deep rose, not a pastel.
      const dl = 0.299 * dst[i] + 0.587 * dst[i + 1] + 0.114 * dst[i + 2];
      const want = lipL * clamp(l / mid, 0.35, 1.4);
      const k = (want <= dl ? want : dl + (want - dl) * 0.2) / lipL;
      const cr = pr * k, cg = pg * k, cb = pb * k, cl = 0.299 * cr + 0.587 * cg + 0.114 * cb;
      mixPx(dst, i, (cl + (cr - cl) * 1.15) * mul[0], (cl + (cg - cl) * 1.15) * mul[1], (cl + (cb - cl) * 1.15) * mul[2],
        wgt * 0.82 * smooth(25, 55, l));
    }
  }
  return { eyes, lips };
}

/** The tinted face with her makeup painted in (cached), or the face itself for a plain face. */
// ---------------------------------------------------------------------------------------------
// Glasses. Each pair is painted once for every face, with its lenses closer together than the
// painted eyes and the far lens higher, so they are fitted to the face they go on: each lens is
// moved onto its eye (the middle of the iris, GLASSES_DROP lower), the bridge between them stretches
// to take up the difference, and the temple arm swings so its end stays on top of the ear.
// ---------------------------------------------------------------------------------------------

const GLASSES_DROP = 1.0;   // the lens centre sits this far below the middle of the iris
const GLASSES_PAD = [8, 6, 8, 16];  // room added round the piece (left, top, right, bottom) for the moves
const EAR_TOP = 20.25;      // the ear piece's top, above its pivot

const smooth01 = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

// How far a point of the painted glasses moves, by where it is across the frame (x relative to the
// piece's pivot): the far lens moves with `dL`, the near lens with `dR`, the bridge between them
// blends the two, and the temple arm blends from `dR` at its hinge to `dT` at its tip.
export function glassesShift(x, fit) {
  const { lensL, lensR, dL, dR, dT } = fit;
  const a = lensL[0] + 6.0, b = lensR[0] - 7.5;
  const hinge = lensR[0] + 12.5, tip = 31.0;
  if (x <= hinge) {
    const t = smooth01((x - a) / (b - a));
    return [dL[0] + (dR[0] - dL[0]) * t, dL[1] + (dR[1] - dL[1]) * t];
  }
  const u = smooth01((x - hinge) / (tip - hinge));
  return [dR[0] + (dT[0] - dR[0]) * u, dR[1] + (dT[1] - dR[1]) * u];
}

// The moves that put a pair of glasses (`glassInfo`) on a face (`headInfo`, relative to the same
// anchor), with the ear where the ear sliders put it.
export function glassesFit(glassInfo, headInfo, look = {}) {
  if (!glassInfo?.lensL || !glassInfo?.lensR || !headInfo?.irisL || !headInfo?.irisR) return null;
  // the eye-spacing slider moves the eyes apart (as in buildFaceSculptSpec), and the lenses with them
  const fEyes = qSliderFactor(look.eyes);
  const onEye = (iris, lens, eyeDx) => [iris[0] + eyeDx - lens[0], iris[1] + GLASSES_DROP - lens[1]];
  const fPos = (clamp(Number(look.ear_position ?? 50), 0, 100) - 50) / 50;
  const fSize = (clamp(Number(look.ear_size ?? 50), 0, 100) - 50) / 50;
  const earDx = headInfo.ear ? headInfo.ear[0] - 22.9 : 0;
  const dT = [earDx, -5.4 * fPos - EAR_TOP * 0.26 * fSize];
  return {
    lensL: glassInfo.lensL, lensR: glassInfo.lensR,
    dL: onEye(headInfo.irisL, glassInfo.lensL, -2.3 * fEyes), dR: onEye(headInfo.irisR, glassInfo.lensR, 3.5 * fEyes), dT,
  };
}

const fittedGlassesCache = new Map();

function getFittedGlasses2D(glassSp, headInfo, look, cacheTag) {
  const fit = glassesFit(glassSp?.info, headInfo, look);
  if (!fit) return glassSp;
  const ck = `${cacheTag}:${[...fit.dL, ...fit.dR, ...fit.dT].map((v) => v.toFixed(2)).join(":")}`;
  const hit = fittedGlassesCache.get(ck);
  if (hit) return hit;

  const src = glassSp.canvas;
  const sw = src.width, sh = src.height;
  const sg = src.getContext("2d", { willReadFrequently: true });
  if (!sg || typeof sg.getImageData !== "function") return glassSp;
  const sd = sg.getImageData(0, 0, sw, sh).data;
  const [pl, pt, pr, pb] = GLASSES_PAD;
  const w = sw + pl + pr, h = sh + pt + pb;
  const out = makeCanvas(w, h);
  const og = out.getContext("2d");
  if (!og) return glassSp;
  const img = og.createImageData(w, h);
  const d = img.data;
  const [spx, spy] = glassSp.info.p;
  const px = spx + pl, py = spy + pt;
  // premultiplied bilinear sample of the painted glasses
  const sample = (x, y, acc) => {
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    acc[0] = acc[1] = acc[2] = acc[3] = 0;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
      const xx = x0 + i, yy = y0 + j;
      if (xx < 0 || yy < 0 || xx >= sw || yy >= sh) continue;
      const wgt = (i ? fx : 1 - fx) * (j ? fy : 1 - fy);
      const k = (yy * sw + xx) * 4, a = sd[k + 3] * wgt;
      acc[0] += sd[k] * a; acc[1] += sd[k + 1] * a; acc[2] += sd[k + 2] * a; acc[3] += a;
    }
  };
  const acc = [0, 0, 0, 0];
  for (let x = 0; x < w; x++) {
    const [dx, dy] = glassesShift(x + 0.5 - px, fit);
    for (let y = 0; y < h; y++) {
      sample(x - pl - dx, y - pt - dy, acc);
      if (acc[3] <= 0) continue;
      const k = (y * w + x) * 4;
      d[k] = acc[0] / acc[3]; d[k + 1] = acc[1] / acc[3]; d[k + 2] = acc[2] / acc[3]; d[k + 3] = acc[3];
    }
  }
  og.putImageData(img, 0, 0);
  const entry = { canvas: out, info: { ...glassSp.info, p: [px, py] } };
  fittedGlassesCache.set(ck, entry);
  if (fittedGlassesCache.size > 48) fittedGlassesCache.delete(fittedGlassesCache.keys().next().value);
  return entry;
}

function getMadeUpHead2D(baseSprite, headKey, makeup, cacheTag, mul) {
  if (!makeup || !baseSprite?.info?.eyeL) return baseSprite;
  const ck = `${cacheTag}:${makeup.shadow}:${makeup.liner}:${makeup.blush}:${makeup.lip}`;
  const hit = madeUpHeadCache.get(ck);
  if (hit) return hit;
  const atlas = atlasImages.heads;
  const src = baseSprite.canvas;
  const w = src.width, h = src.height;
  const [sx, sy] = baseSprite.info.r;
  const rc = makeCanvas(w, h);
  const rg = rc.getContext("2d", { willReadFrequently: true });
  const sg = src.getContext("2d", { willReadFrequently: true });
  if (!atlas || !rg || !sg || typeof sg.getImageData !== "function") return baseSprite;
  rg.drawImage(atlas, sx, sy, w, h, 0, 0, w, h);
  const raw = rg.getImageData(0, 0, w, h).data;
  const img = sg.getImageData(0, 0, w, h);
  const info = baseSprite.info;
  const at = (o) => (o ? [info.p[0] + o[0], info.p[1] + o[1]] : null);
  paintMakeup2D(img.data, raw, w, h, { eyeL: at(info.eyeL), eyeR: at(info.eyeR), mouth: at(info.mouth) }, makeup, mul);
  const out = makeCanvas(w, h);
  const og = out.getContext("2d");
  if (!og) return baseSprite;
  og.putImageData(img, 0, 0);
  const sprite = { ...baseSprite, canvas: out };
  madeUpHeadCache.set(ck, sprite);
  if (madeUpHeadCache.size > 48) madeUpHeadCache.delete(madeUpHeadCache.keys().next().value);
  return sprite;
}

/**
 * Render the dedicated hand-illustrated `ears` layer (`ear_round_*`, `ear_classic_*`, `ear_tapered_*`)
 * in BOTH Front (`SE`/`SW`) and Rear (`NW`/`NE`) views, driven by `ear_position`, `ear_shape`, and `ear_size`!
 */
function drawModularEarLayer(ctx, headInfo, look, headAnchor, headScaleXY, headRot, flipH, isBackH, skinHex, envBright, lightMode) {
  const earOff = headInfo?.ear || (isBackH ? [-27.8, -72.8] : [22.9, -74.2]);
  const shapeKey = selectEarShapeKey(look.ear_shape);
  const dirTag = isBackH ? "NW" : "SE";
  const earSp = getTintedSprite2D("heads", `ear_${shapeKey}_${dirTag}`, "skin", skinHex, null, null, envBright, lightMode);
  if (!earSp) return;

  const fPos   = ((clamp(Number(look.ear_position ?? 50), 0, 100)) - 50) / 50; // -1 low .. +1 high
  const fSize  = ((clamp(Number(look.ear_size ?? 50), 0, 100)) - 50) / 50;     // -1 small .. +1 large
  const fShape = ((clamp(Number(look.ear_shape ?? 50), 0, 100)) - 50) / 50;    // -1 round .. +1 tapered

  const earDy = -5.4 * fPos;
  const earScale = 1.0 + 0.26 * fSize;
  const earAspectX = 1.0 - 0.05 * fShape;
  const earAspectY = 1.0 + 0.05 * fShape;
  const earTilt = (flipH ? -1 : 1) * (isBackH ? -0.045 : 0.045) * fShape;

  const worldEar = transformSocket([earOff[0], earOff[1] + earDy], headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot, flipH);
  drawPart(
    ctx,
    earSp,
    worldEar.x,
    worldEar.y,
    headScaleXY[0] * earScale * earAspectX,
    headScaleXY[1] * earScale * earAspectY,
    headRot + earTilt,
    flipH,
  );
}

function drawFacialDetailsOverlay(ctx, headInfo, look, pose, rig, life, headAnchor, headS, headRot, flipH, skinHex, hairHex, envBright, lightMode, talkStep = 0) {
  if (!headInfo?.eyeL || !headInfo?.eyeR || !headInfo?.mouth) return;

  const [lgR, lgG, lgB] = LIGHTING_GRADES[lightMode] || LIGHTING_GRADES.daylight;
  const [sr0, sg0, sb0] = hexToRgb(skinHex);
  const sr = clamp(sr0 * lgR, 0, 255), sg = clamp(sg0 * lgG, 0, 255), sb = clamp(sb0 * lgB, 0, 255);
  const lidFill = `rgb(${Math.round(sr * 0.90)}, ${Math.round(sg * 0.84)}, ${Math.round(sb * 0.80)})`;
  const creaseCol = `rgba(${Math.round(sr * 0.45)}, ${Math.round(sg * 0.34)}, ${Math.round(sb * 0.30)}, 0.58)`;
  const scarShadow = `rgba(${Math.round(sr * 0.56)}, ${Math.round(sg * 0.38)}, ${Math.round(sb * 0.36)}, 0.58)`;
  const scarHighlight = `rgba(${Math.min(255, Math.round(sr * 1.18 + 16))}, ${Math.min(255, Math.round(sg * 1.12 + 12))}, ${Math.min(255, Math.round(sb * 1.10 + 10))}, 0.52)`;

  const expr = pose.expressionOverride || look.expression || "calm";
  const brows = ["soft", "straight", "arched", "angled", "bushy", "fine"].includes(look.brows) ? look.brows : "soft";
  const freckles = look.freckles || "none";
  const lines = look.lines || "none";
  const scar = look.scar || "none";

  const fBrow  = ((clamp(Number(look.brow_height ?? 50), 0, 100)) - 50) / 50;
  const browDy = -4.6 * fBrow;

  ctx.save();
  ctx.translate(headAnchor.x, headAnchor.y);
  if (Math.abs(headRot) > 1e-4) ctx.rotate(headRot);
  ctx.scale(flipH ? -headS[0] : headS[0], headS[1]);

  const [eLx, eLy] = headInfo.eyeL;
  const [eRx, eRy] = headInfo.eyeR;
  const [mx, my] = headInfo.mouth;

  // 2. Freckles
  if (freckles !== "none") {
    ctx.fillStyle = `rgba(${Math.round(sr * 0.58)}, ${Math.round(sg * 0.38)}, ${Math.round(sb * 0.28)}, 0.42)`;
    const pts = [
      [eLx - 4, eLy + 12], [eLx + 1, eLy + 14], [eLx + 8, eLy + 11],
      [eRx - 6, eRy + 11], [eRx + 2, eRy + 13], [eRx + 8, eRy + 15], [eRx + 13, eRy + 13],
    ];
    if (freckles === "sunkissed") {
      pts.push([eLx + 14, eLy + 9], [eRx - 11, eRy + 10], [eRx + 5, eRy + 18], [eLx - 2, eLy + 17]);
    }
    for (const [fx, fy] of pts) {
      ctx.beginPath();
      ctx.arc(fx, fy, 1.25, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // 3. Character Lines
  if (lines !== "none") {
    ctx.strokeStyle = creaseCol;
    ctx.lineWidth = 1.15;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(mx - 12, my - 5);
    ctx.quadraticCurveTo(mx - 15, my + 1, mx - 13, my + 6);
    ctx.moveTo(mx + 15, my - 6);
    ctx.quadraticCurveTo(mx + 19, my + 1, mx + 16, my + 7);
    if (lines === "seasoned") {
      ctx.moveTo(eRx + 9, eRy - 2);
      ctx.lineTo(eRx + 14, eRy - 4);
      ctx.moveTo(eRx + 9, eRy + 1);
      ctx.lineTo(eRx + 14, eRy + 2);
      ctx.moveTo((eLx + eRx) * 0.5 - 6, eLy - 19 + browDy * 0.5);
      ctx.quadraticCurveTo((eLx + eRx) * 0.5 + 2, eLy - 20.5 + browDy * 0.5, (eLx + eRx) * 0.5 + 11, eLy - 19 + browDy * 0.5);
    }
    ctx.stroke();
  }

  // 4. Live Eyelid Blinking (drawn BEFORE eyebrows so lowered angry/low brows overlap upper brow ridge naturally)
  if (life?.blink > 0.06) {
    const bh = clamp(life.blink, 0, 1);
    ctx.fillStyle = lidFill;
    ctx.beginPath();
    ctx.ellipse(eLx, eLy - 2.2 + bh * 2.2, 7.6, 5.2 * bh, 0, 0, Math.PI * 2);
    ctx.ellipse(eRx, eRy - 2.4 + bh * 2.4, 9.2, 5.6 * bh, 0, 0, Math.PI * 2);
    ctx.fill();
    if (bh > 0.65) {
      ctx.strokeStyle = "rgba(44, 28, 22, 0.82)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(eLx - 6.5, eLy + 1.2);
      ctx.quadraticCurveTo(eLx, eLy + 3.0, eLx + 6.5, eLy + 1.0);
      ctx.moveTo(eRx - 8.0, eRy + 1.2);
      ctx.quadraticCurveTo(eRx, eRy + 3.2, eRx + 8.5, eRy + 1.0);
      ctx.stroke();
    }
  }

  // 5. Dedicated Hand-Illustrated Modular Eyebrows (`browL_<brows>_SE` + `browR_<brows>_SE`)
  //    tinted to `hairHex`, positioned by `brow_height` + `eyes`, and animated by live expressions!
  const browLSp = getTintedSprite2D("heads", `browL_${brows}_SE`, "hair", hairHex, null, null, envBright * 0.94, lightMode);
  const browRSp = getTintedSprite2D("heads", `browR_${brows}_SE`, "hair", hairHex, null, null, envBright * 0.94, lightMode);
  const actB = getExpressionBrowActing(expr, talkStep / 4.0);

  if (browLSp && browRSp) {
    ctx.save();
    ctx.translate(eLx - 0.8, eLy - 11.2 + browDy + actB.dyL);
    if (Math.abs(actB.rotL) > 1e-4) ctx.rotate(actB.rotL);
    ctx.drawImage(browLSp.canvas, -browLSp.info.p[0], -browLSp.info.p[1]);
    ctx.restore();

    ctx.save();
    ctx.translate(eRx + 1.4, eRy - 11.8 + browDy + actB.dyR);
    if (Math.abs(actB.rotR) > 1e-4) ctx.rotate(actB.rotR);
    ctx.drawImage(browRSp.canvas, -browRSp.info.p[0], -browRSp.info.p[1]);
    ctx.restore();
  } else {
    // Fallback stroke if custom manifest omits `browL_*`
    const [hr, hg, hb] = hexToRgb(hairHex);
    ctx.strokeStyle = `rgba(${Math.round(hr * 0.72)}, ${Math.round(hg * 0.68)}, ${Math.round(hb * 0.68)}, 0.75)`;
    ctx.lineWidth = brows === "bushy" ? 2.8 : brows === "fine" ? 1.1 : 1.8;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(eLx - 6, eLy - 9.5 + browDy);
    ctx.quadraticCurveTo(eLx + 1, eLy - 12.0 + browDy, eLx + 8, eLy - 9.5 + browDy);
    ctx.moveTo(eRx - 8, eRy - 10.0 + browDy);
    ctx.quadraticCurveTo(eRx + 1, eRy - 12.5 + browDy, eRx + 11, eRy - 9.2 + browDy);
    ctx.stroke();
  }

  ctx.restore();

  // 6. NON-MIRRORED Anatomical Scars (`brow`, `cheek`, `chin`, `bridge`) tracking sculpted landmarks!
  if (scar && scar !== "none") {
    ctx.save();
    ctx.translate(headAnchor.x, headAnchor.y);
    if (Math.abs(headRot) > 1e-4) ctx.rotate(headRot);
    ctx.scale(headS[0], headS[1]);

    const mapX = (u) => (flipH ? -u : u);
    const anatLeftEyeX = flipH ? -eLx : eRx;
    const anatLeftEyeY = flipH ? eLy : eRy;
    const foreshorten = flipH ? 0.68 : 1.0;

    let x0, y0, x1, y1;
    if (scar === "brow") {
      x0 = anatLeftEyeX + 3.5 * foreshorten;
      y0 = anatLeftEyeY - 17.5 + browDy * 0.75;
      x1 = anatLeftEyeX + 1.0 * foreshorten;
      y1 = anatLeftEyeY - 5.0 + browDy * 0.45;
    } else if (scar === "cheek") {
      x0 = anatLeftEyeX - 1.0 * foreshorten;
      y0 = anatLeftEyeY + 11.0;
      x1 = anatLeftEyeX + 11.5 * foreshorten;
      y1 = anatLeftEyeY + 23.0;
    } else if (scar === "bridge") {
      const midX = mapX((eLx + eRx) * 0.45 - 6.0);
      x0 = midX - 5.5;
      y0 = eLy + 3.0;
      x1 = midX + 6.5;
      y1 = eLy + 8.5;
    } else {
      const cmx = mapX(mx);
      x0 = cmx - 3.5;
      y0 = my + 12.0;
      x1 = cmx + 4.5;
      y1 = my + 21.5;
    }

    ctx.lineCap = "round";
    ctx.strokeStyle = scarShadow;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.lineTo(x1, y1);
    ctx.stroke();

    ctx.strokeStyle = scarHighlight;
    ctx.lineWidth = 1.0;
    ctx.beginPath();
    ctx.moveTo(x0 + 1.1, y0 + 0.4);
    ctx.lineTo(x1 + 1.1, y1 + 0.4);
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * Main Asset-Based 2D Character Compositor.
 * Returns `[workHandX, workHandY]` if assets are loaded and rendered, or `null` if still loading / headless Node.
 */
export function drawIllustratedColonist2D(ctx, look = {}, pose = {}, rig, life) {
  if (!assetsLoaded) {
    loadColonistAssets2D();
    return null;
  }

  const gender = rig.female ? "female" : "male";
  const skin = look.skin || "#e0b08a";
  const hairCol = look.hair || "#5a3a26";
  const style = look.style || "short";
  const iris = look.iris || "#6a4a30";
  const jacketCol = look.jacket || "#c9764a";
  const topKind = ["field-jacket", "work-vest", "overshirt"].includes(look.top) ? look.top : "field-jacket";
  const trouserKind = ["work", "patched", "trail"].includes(look.trousers) ? look.trousers : "work";
  const pantsCol = trouserKind === "patched" ? "#656459" : trouserKind === "trail" ? "#847058" : "#4d5c64";
  const bootKind = look.boots === "riding" ? "riding" : "lace-up";
  const preset = ["classic", "angular", "soft", "broad"].includes(look.face_preset) ? look.face_preset : "classic";

  const lightMode = LIGHTING_GRADES[pose.lighting] ? pose.lighting : "daylight";
  const envBright = lightMode === "twilight" ? 0.88 : lightMode === "lantern" ? 0.92 : 1.0;

  // Exact 4-quadrant turnaround orientation (`SE`: front-left, `SW`: front-right, `NW`: rear-right, `NE`: rear-left)!
  const tQuad = rig.torsoQuad || "SE";
  const hQuad = rig.headQuad || tQuad;
  const isBackT = tQuad === "NW" || tQuad === "NE";
  const isBackH = hQuad === "NW" || hQuad === "NE";
  const flipT = tQuad === "SW" || tQuad === "NW";
  const flipH = hQuad === "SW" || hQuad === "NW";

  const bScale = rig.buildScale ?? 1.0;
  const hScale = rig.heightScale ?? 1.0;
  const shScale = rig.shoulderScale ?? 1.0;
  const hipScale = rig.hipScale ?? 1.0;

  // Expressive body-proportion scaling for Torso (Shoulders + Build + Height), Pelvis (Hips + Build), Arms & Legs!
  const torsoWidthMul = bScale * (0.20 + 0.56 * shScale + 0.24 * hipScale);
  const pelvisWidthMul = bScale * hipScale;
  const pelvisHeightMul = 0.35 + 0.65 * hScale;
  const armWidthMul = bScale * (0.65 + 0.35 * shScale);
  const thighWidthMul = bScale * (0.46 + 0.54 * hipScale);
  const shinWidthMul = bScale * (0.72 + 0.28 * hipScale);

  // Subtle cranial stature harmony (`0.22` of heightScale) + cranial component of `face_width` & `face_length`
  // shared across head, hair, hat, beard & glasses so hair crowns NEVER separate from the skull!
  const headStature = 1.0 + (hScale - 1.0) * 0.22;
  const faceW = 1.0 + clamp(((look.face_width ?? 50) - 50) * 0.00096, -0.048, 0.048);
  const faceL = 1.0 + clamp(((look.face_length ?? 50) - 50) * 0.00084, -0.042, 0.042);
  const headScaleXY = [HEAD_S * headStature * faceW, HEAD_S * headStature * faceL];

  const spDx = rig.shoulderCenter.x - rig.waist.x;
  const spDy = rig.shoulderCenter.y - rig.waist.y;
  const torsoRot = Math.atan2(spDx, -spDy) * 0.88;

  const tDir = isBackT ? "NW" : "SE";
  const tKey = `torso_${gender}_${topKind}_${tDir}`;
  const torsoSprite = getTintedSprite2D("body", tKey, "garment", jacketCol, `${tKey}_mask`, null, envBright, lightMode, { trousers: pantsCol });
  if (!torsoSprite) return null;

  const tSx = TORSO_S * torsoWidthMul;
  const tSy = TORSO_S * hScale;
  const waistX = rig.waist.x;
  const waistY = rig.waist.y + 2.2 * hScale;

  const neckSock = transformSocket(torsoSprite.info.neck, waistX, waistY, tSx, tSy, torsoRot, flipT);
  const shNearSock = transformSocket(torsoSprite.info.shNear, waistX, waistY, tSx, tSy, torsoRot, flipT);
  const shFarSock = transformSocket(torsoSprite.info.shFar, waistX, waistY, tSx, tSy, torsoRot, flipT);

  const headAnchor = {
    x: neckSock.x + (rig.headCenter.x - rig.neckTop.x) * 0.35,
    y: neckSock.y + (isBackH ? 2.4 : 1.5) * hScale,
  };
  const headRot = rig.angles.headRoll + torsoRot * 0.32;
  const lagRot = rig.secondaryLag.trailAngle * (flipH ? 1.0 : -1.0);

  const armsSorted = [rig.armL, rig.armR].sort(
    (a, b) => (a.shoulder.z + a.wrist.z * 0.5) - (b.shoulder.z + b.wrist.z * 0.5)
  );
  const legsSorted = [rig.legL, rig.legR].sort(
    (a, b) => (a.hip.z + a.ankle.z) - (b.hip.z + b.ankle.z)
  );

  const hasIKProp = !!(
    rig.broom || rig.heldProp ||
    ["sit", "crouch", "pickup", "gather", "machinery", "pump", "open-door"].includes(rig.act)
  );
  const snapArm = (arm, sock) => {
    const ox = sock.x - arm.shoulder.x;
    const oy = sock.y - arm.shoulder.y;
    const kMid = hasIKProp ? 0.48 : 0.92;
    const kEnd = hasIKProp ? 0.22 : 0.88;
    return {
      ...arm,
      shoulder: { x: sock.x, y: sock.y, z: arm.shoulder.z },
      elbow:    { x: arm.elbow.x + ox * kMid, y: arm.elbow.y + oy * kMid, z: arm.elbow.z },
      wrist:    { x: arm.wrist.x + ox * kEnd, y: arm.wrist.y + oy * kEnd, z: arm.wrist.z },
    };
  };

  // Seen from the front, the far shoulder sits at the far edge of the body, so the far arm hangs
  // just outside it: a strip of sleeve shows along the body's far side and the hand comes out beside
  // the hip, not from under the jacket's hem.
  const farOut = isBackT ? 0 : FAR_ARM_OUT * tSx / TORSO_S * Math.sign(shFarSock.x - neckSock.x);
  const farArm = snapArm(armsSorted[0], { x: shFarSock.x + farOut, y: shFarSock.y });
  const nearArm = snapArm(armsSorted[1], shNearSock);
  const workHand = farArm.side === 1 ? farArm.wrist : nearArm.wrist;

  const renderArm = (arm, isFar) => {
    const dk = (isFar ? 0.84 : 1.0) * envBright;
    const isRolled = topKind === "work-vest" || topKind === "overshirt";
    // The arm pieces are painted as an arm on the right of the body, its sleeve hanging outward
    // from the shoulder joint. An arm on the left of the body is drawn mirrored, so both arms hang
    // outward from their shoulders (unmirrored, the far arm hung inside the body and only its hand
    // showed, below the jacket's hem).
    const flipA = arm.shoulder.x < neckSock.x;
    const handKey = arm.gripping ? "hand_grip" : "hand_open";
    const handSp = getTintedSprite2D("body", handKey, "skin", skin, null, null, dk, lightMode);
    const handS = ARM_S * HAND_S * bScale;

    if (isRolled) {
      const fore = getTintedSprite2D("body", "arm_bare_fore", "skin", skin, null, null, dk, lightMode);
      // the vest's sleeves are the cream shirt's; the overshirt's rolled sleeves are its own cloth
      const upper = topKind === "overshirt"
        ? getTintedSprite2D("body", "arm_rolled_upper", "garment", jacketCol, null, null, dk, lightMode)
        : getTintedSprite2D("body", "arm_rolled_upper", null, null, null, null, dk, lightMode);
      const foreFrame = drawBone(ctx, fore, arm.elbow, arm.wrist, ARM_S * 0.92, flipA, bScale);
      // on a bare forearm the hand goes on top, its wrist fading into the forearm's skin
      drawHandOnForearm(ctx, featheredHand(handSp), foreFrame, handS, HAND_TUCK_BARE, flipA);
      drawBone(ctx, upper, arm.shoulder, arm.elbow, ARM_S * 1.02, flipA, armWidthMul);
    } else {
      const upper = getTintedSprite2D("body", "arm_jacket_upper", "garment", jacketCol, null, null, dk, lightMode);
      const fore = getTintedSprite2D("body", "arm_jacket_fore", "garment", jacketCol, null, null, dk, lightMode);
      // the hand goes in first, so the jacket's cuff covers the wrist
      drawHandOnForearm(ctx, handSp, boneFrame(fore, arm.elbow, arm.wrist, ARM_S * 0.92, flipA), handS, HAND_TUCK_CUFF, flipA);
      drawBone(ctx, upper, arm.shoulder, arm.elbow, ARM_S * 0.96, flipA, armWidthMul);
      drawBone(ctx, fore, arm.elbow, arm.wrist, ARM_S * 0.92, flipA, bScale);
    }
  };

  // How far the hips bend (0 standing, 1 seated), in steps: sitting and crouching keep the seat.
  // `seated` follows the more bent leg; the seat's clean edge only comes with both legs bent
  // (sitting, crouching, bending to pick up), not with a running stride.
  const legFlex = [rig.legL, rig.legR].map((leg) => {
    const dx = leg.knee.x - leg.hip.x, dy = leg.knee.y - leg.hip.y;
    return Math.acos(clamp(dy / (Math.hypot(dx, dy) || 1), -1, 1));
  });
  const seated = Math.round(smooth(0.55, 0.95, Math.max(...legFlex)) * 3) / 3;
  const seatEdge = smooth(0.55, 0.95, Math.min(...legFlex)) > 1 / 6;

  // A leg is drawn from the foot up: the shin, then the boot, then the thigh, whose soft end covers
  // the top of the shin at the knee. The hips are under both legs (over them seated, from behind).
  const renderLeg = (leg, isFar) => {
    const dk = (isFar ? 0.84 : 1.0) * envBright;
    // the trail trousers' own thigh was painted facing the other way from every other leg piece
    const thKey = trouserKind === "patched" ? "thigh_patched" : "thigh_work";
    const thigh = getTintedSprite2D("body", thKey, "trousers", pantsCol, null, null, dk, lightMode);

    const sdx = leg.ankle.x - leg.knee.x;
    const sdy = leg.ankle.y - leg.knee.y;
    const sLen = Math.hypot(sdx, sdy) || 1;
    const ux = sdx / sLen, uy = sdy / sLen;
    const shinAng = Math.atan2(sdx, sdy);
    const shaftAxisAng = Math.atan2(sdy, sdx) - Math.PI / 2;
    const shinW = shinWidthMul * SHIN_FIT;

    if (bootKind === "riding") {
      const bKey = isBackT ? "boot_riding_NW" : "boot_riding_SE";
      const bootSp = getTintedSprite2D("body", bKey, null, null, null, null, dk, lightMode);
      const shinTucked = getTintedSprite2D("body", "shin_tucked", "trousers", pantsCol, null, null, dk, lightMode)
        || getTintedSprite2D("body", "shin_work", "trousers", pantsCol, null, null, dk, lightMode);

      // The boot is one size: it only shortens a little when the shin is seen end-on. (It used to be
      // stretched to fit the shin, so it grew and shrank as the legs moved.)
      const [bex, bey] = bootSp?.info?.end || [0, 86];
      const along = RIDE_S * hScale * clamp(sLen / (SHIN_REST * hScale), 0.82, 1.0);
      const reach = Math.min(Math.hypot(bex, bey) * along, sLen * 0.84);
      const bootTop = { x: leg.ankle.x - ux * reach, y: leg.ankle.y - uy * reach };
      const bootW = RIDE_S * hScale * (0.8 + 0.2 * shinWidthMul);
      const tuckEnd = { x: leg.ankle.x - ux * reach * 0.45, y: leg.ankle.y - uy * reach * 0.45 };
      const mouth = 23.5 * bootW; // half the boot top's width

      ctx.save();
      ctx.translate(bootTop.x, bootTop.y + 0.35);
      ctx.rotate(shaftAxisAng);
      ctx.fillStyle = `rgba(${Math.round(38 * dk)}, ${Math.round(24 * dk)}, ${Math.round(17 * dk)}, 0.90)`;
      ctx.beginPath();
      ctx.ellipse(0, 0, mouth * 0.96, 1.35, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      drawBone(ctx, shinTucked, leg.knee, tuckEnd, LIMB_S, flipT, shinW);

      ctx.save();
      ctx.translate(bootTop.x, bootTop.y + 0.9);
      ctx.rotate(shaftAxisAng);
      ctx.fillStyle = "rgba(22, 14, 10, 0.26)";
      ctx.beginPath();
      ctx.ellipse(0, 0, mouth * 0.92, 1.45, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      if (bootSp?.info?.end) drawBone(ctx, bootSp, bootTop, leg.ankle, along, flipT, bootW / along);
      else drawPart(ctx, bootSp, leg.ankle.x, leg.ankle.y, bootW, along, -shinAng * 0.85, flipT);
    } else {
      const bootSp = getTintedSprite2D("body", "boot_lace_front", null, null, null, null, dk, lightMode);
      const shin = getTintedSprite2D("body", "shin_work", "trousers", pantsCol, null, null, dk, lightMode);
      const bS = LACE_S * hScale;
      const bSx = bS * (0.8 + 0.2 * shinWidthMul);
      const bRot = -shinAng * 0.64 + leg.pitch * (flipT ? 0.22 : -0.22);

      drawPart(ctx, bootSp, leg.ankle.x, leg.ankle.y, bSx, bS, bRot, flipT);

      const cuffEnd = { x: leg.ankle.x - ux * 1.35, y: leg.ankle.y - uy * 1.35 };
      ctx.save();
      ctx.translate(cuffEnd.x + (flipT ? 0.5 : -0.5), cuffEnd.y + 0.55);
      ctx.rotate(shaftAxisAng);
      ctx.fillStyle = "rgba(24, 16, 12, 0.25)";
      ctx.beginPath();
      ctx.ellipse(0, 0, 3.7 * shinW, 1.3, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      drawBone(ctx, shin, leg.knee, cuffEnd, LIMB_S, flipT, shinW);
    }
    const tdx = leg.knee.x - leg.hip.x, tdy = leg.knee.y - leg.hip.y;
    const tLen = Math.hypot(tdx, tdy) || 1;
    const bend = Math.acos(clamp((tdx * ux + tdy * uy) / tLen, -1, 1));
    drawBone(ctx, thighEnds2D(thigh, bend, seated, seatEdge), leg.hip, leg.knee, LIMB_S, flipT, thighWidthMul);
  };

  ctx.save();

  // Layer 1: Rear Hair (behind shoulders & neck when front-facing SE/SW; cranial dome locked to headRot!)
  if (!isBackH && style !== "bald" && style !== "shaved") {
    const rearHair = getTintedSprite2D("hair", `hair_${style}_rear_SE`, "hair", hairCol, null, null, envBright * 0.94, lightMode);
    if (rearHair) {
      drawPart(ctx, rearHair, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot + lagRot * 0.04, flipH);
    }
  }

  // Layer 3: Far-Side Arm & Hand
  renderArm(farArm, true);

  // Layer 4–5: the hips, then the far leg and the near leg. The hip piece hangs so its crotch is just
  // below the hip joints (it used to hang 9 units lower, which made the legs look short). Seated and
  // seen from behind, the hips are nearer than the thighs, which reach away: they go over the legs.
  const pelKey = isBackT ? "pelvis_NW" : "pelvis_SE";
  const pelSp = getTintedSprite2D("body", pelKey, "trousers", pantsCol, null, null, envBright, lightMode);
  const crotchPx = PELVIS_CROTCH[isBackT ? "NW" : "SE"];
  const hipY = (rig.legL.hip.y + rig.legR.hip.y) / 2;
  const pelY = hipY + CROTCH_BELOW_HIP * hScale - crotchPx * PELVIS_S * pelvisHeightMul;
  const drawHips = (sp) => drawPart(ctx, sp, rig.pelvis.x, pelY, PELVIS_S * pelvisWidthMul, PELVIS_S * pelvisHeightMul, torsoRot * 0.35, flipT);
  const crotchRow = (pelSp?.info.p[1] ?? 0) + crotchPx;
  const hips = pelSp && hipsCut(pelSp, crotchRow + HIP_CUT_ROW + (SEAT_CUT_ROW - HIP_CUT_ROW) * seated);
  const hipsOnTop = isBackT && seatEdge;
  if (hips && !hipsOnTop) drawHips(hips);
  renderLeg(legsSorted[0], true);
  renderLeg(legsSorted[1], false);
  if (hips && hipsOnTop) drawHips(hips);

  // Direction-Dependent Collar, Neck, Head & Modular Ear Occlusion:
  if (isBackH) {
    const headNW = getTintedSprite2D("heads", `head_${gender}_NW`, "skin", skin, null, null, envBright, lightMode);
    drawPart(ctx, headNW, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot, flipH);

    // The back-of-head art has no ears: the ear is its own piece, under hair that covers the
    // ears and over hair that leaves them showing.
    const earUncoveredNW = EAR_UNCOVERED_NW.has(style);
    if (!earUncoveredNW) {
      drawModularEarLayer(ctx, headNW?.info, look, headAnchor, headScaleXY, headRot, flipH, true, skin, envBright, lightMode);
    }

    drawPart(ctx, torsoSprite, waistX, waistY, tSx, tSy, torsoRot, flipT);

    if (look.cosmetic === "scarf") {
      const scarfNW = getTintedSprite2D("body", "scarf_NW", null, null, null, null, envBright, lightMode);
      drawPart(ctx, scarfNW, neckSock.x, neckSock.y + 2.0, 0.148 * torsoWidthMul / bScale, 0.148, torsoRot + lagRot * 0.24, flipT);
    }

    if (style !== "bald") {
      const nwHairKey = style === "shaved" ? "hair_shaved_NW" : `hair_${style}_NW`;
      const hairNW = getTintedSprite2D("hair", nwHairKey, "hair", hairCol, null, null, envBright, lightMode);
      drawPart(ctx, hairNW, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot + lagRot * 0.06, flipH);
    }

    if (earUncoveredNW) {
      drawModularEarLayer(ctx, headNW?.info, look, headAnchor, headScaleXY, headRot, flipH, true, skin, envBright, lightMode);
    }

    if (look.cosmetic === "hat") {
      const hatNW = getTintedSprite2D("heads", "hat_wayfarer_NW", null, null, null, null, envBright, lightMode);
      drawPart(ctx, hatNW, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot, flipH);
    }
  } else {
    // 1. Base Torso (including back inner-collar band behind the colonist's neck)
    drawPart(ctx, torsoSprite, waistX, waistY, tSx, tSy, torsoRot, flipT);

    // 2. Sculpted Head & Clavicle-Depth Neck seated directly inside the collar cavity
    const expr = pose.expressionOverride || look.expression || "calm";
    const tTalk = rig.time > 0 ? rig.time : 0.35;
    const talkStep = expr === "talking"
      ? Math.min(4, Math.max(1, Math.round((0.25 + 0.75 * Math.abs(Math.sin(tTalk * 8.6) * Math.cos(tTalk * 3.5))) * 4)))
      : 0;

    const headKey = `head_${gender}_${preset}_SE`;
    const baseHeadSE = getTintedSprite2D("heads", headKey, "skin", skin, null, iris, envBright, lightMode);
    const makeup = rig.female ? faceOption(look) : null;
    const makeupTag = makeup ? `${makeup.shadow}:${makeup.liner}:${makeup.blush}:${makeup.lip}` : "";
    const grade = LIGHTING_GRADES[lightMode] || LIGHTING_GRADES.daylight;
    const qDark = Math.round(envBright * 50) / 50;
    // Makeup is painted on the face as drawn, then the face sliders reshape it (so lipstick follows
    // lip thickness and the eyeshadow follows eye spacing), then the expression moves it.
    const madeUp = getMadeUpHead2D(baseHeadSE, headKey, makeup, `${headKey}:${skin}:${iris}:${qDark}:${lightMode}`,
      [grade[0] * qDark, grade[1] * qDark, grade[2] * qDark]);
    const sliderTag = faceSliderTag(look);
    const { sprite: sculptedHeadSE, headInfo: activeHeadInfo } = madeUp
      ? getSculptedFaceSprite2D(madeUp, baseHeadSE.info, `${headKey}:${skin}:${iris}:${qDark}:${lightMode}:${makeupTag}`, look, "head")
      : { sprite: null, headInfo: null };
    const headSE = (sculptedHeadSE && activeHeadInfo)
      ? getWarpedFaceSprite2D(sculptedHeadSE, activeHeadInfo, `${headKey}:${skin}:${iris}:${qDark}:${makeupTag}:${sliderTag}`, expr, talkStep, true, lightMode)
      : sculptedHeadSE;
    drawPart(ctx, headSE, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot, flipH);

    // 3. Layer 9 Modular Front `ears` (`ear_round_SE`, `ear_classic_SE`, `ear_tapered_SE`)
    drawModularEarLayer(ctx, activeHeadInfo || baseHeadSE?.info, look, headAnchor, headScaleXY, headRot, flipH, false, skin, envBright, lightMode);

    // 4. Layers 10–12 Facial Features, Modular Hand-Illustrated Eyebrows, Makeup, Blink, Lines & Non-Mirrored Scars
    if (activeHeadInfo) {
      drawFacialDetailsOverlay(ctx, activeHeadInfo, look, pose, rig, life, headAnchor, headScaleXY, headRot, flipH, skin, hairCol, envBright, lightMode, talkStep);
    }

    // 5. Layer 13 Clothing Overlay: Front Shirt Neckline, Henley/Blouse Placket & Folded Collar Lapels
    const cKey = `collar_${gender}_${topKind}_SE`;
    const collarSprite = getTintedSprite2D("body", cKey, "garment", jacketCol, `${cKey}_mask`, null, envBright, lightMode, { skin });
    if (collarSprite) {
      drawPart(ctx, collarSprite, waistX, waistY, tSx, tSy, torsoRot, flipT);
    }

    // 6. Layer 14 Facial Hair (sculpted with `jaw` / `face_width` / `face_length` / `mouth_shape` / `lip_thickness` AND warped by live expressions!)
    const fh = look.facial_hair || "none";
    if (!rig.female && fh !== "none") {
      const beardKey = `beard_${fh}_SE`;
      const baseBeard = getTintedSprite2D("heads", beardKey, "hair", hairCol, null, null, envBright, lightMode);
      const { sprite: sculptedBeard } = (baseBeard && baseHeadSE)
        ? getSculptedFaceSprite2D(baseBeard, baseHeadSE.info, `${beardKey}:${hairCol}:${lightMode}`, look, "beard")
        : { sprite: baseBeard };
      const beardSp = (sculptedBeard && activeHeadInfo)
        ? getWarpedFaceSprite2D(sculptedBeard, activeHeadInfo, `${beardKey}:${hairCol}:${preset}:${sliderTag}`, expr, talkStep, false, lightMode)
        : sculptedBeard;
      drawPart(ctx, beardSp, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot, flipH);
    }

    if (look.cosmetic === "scarf") {
      const scarfSE = getTintedSprite2D("body", "scarf_SE", null, null, null, null, envBright, lightMode);
      drawPart(ctx, scarfSE, neckSock.x, neckSock.y + 2.2, 0.148 * torsoWidthMul / bScale, 0.148, torsoRot + lagRot * 0.24, flipT);
    }

    // 7. Layer 15 Eyeglasses (tracking `eyes` spacing & `nose` bridge height while keeping temple arm over the ear!)
    const gls = look.glasses || "none";
    if (gls !== "none") {
      const glassKey = `glasses_${gls}_SE`;
      const tinted = getTintedSprite2D("heads", glassKey, null, null, null, null, envBright, lightMode);
      // fitted to this face's eyes and ears, then moved with the eye-spacing and nose sliders
      const fitTag = `${glassKey}:${headKey}:${qDark}:${lightMode}`;
      const baseGlass = baseHeadSE ? getFittedGlasses2D(tinted, activeHeadInfo || baseHeadSE.info, look, fitTag) : tinted;
      const { sprite: glassSp } = (baseGlass && baseHeadSE)
        ? getSculptedFaceSprite2D(baseGlass, baseHeadSE.info, `${fitTag}:${(activeHeadInfo?.ear || []).join(",")}:${look.ear_position ?? 50}:${look.ear_size ?? 50}:${look.eyes ?? 50}`, look, "glasses")
        : { sprite: baseGlass };
      drawPart(ctx, glassSp, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot, flipH);
    }

    // 8. Layer 16 Front Hair
    if (style !== "bald") {
      const hairFront = getTintedSprite2D("hair", `hair_${style}_front_SE`, "hair", hairCol, null, null, envBright, lightMode);
      if (hairFront) {
        if (look.cosmetic === "hat") {
          ctx.save();
          ctx.translate(headAnchor.x, headAnchor.y);
          if (Math.abs(headRot) > 1e-4) ctx.rotate(headRot);
          ctx.scale(flipH ? -headScaleXY[0] : headScaleXY[0], headScaleXY[1]);
          ctx.beginPath();
          ctx.rect(-200, -110, 400, 320);
          ctx.clip();
          ctx.drawImage(hairFront.canvas, -hairFront.info.p[0], -hairFront.info.p[1]);
          ctx.restore();
        } else {
          drawPart(ctx, hairFront, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot, flipH);
        }
      }
    }

    // 9. Layer 17 Hat
    if (look.cosmetic === "hat") {
      const hatSE = getTintedSprite2D("heads", "hat_wayfarer_SE", null, null, null, null, envBright, lightMode);
      drawPart(ctx, hatSE, headAnchor.x, headAnchor.y, headScaleXY[0], headScaleXY[1], headRot, flipH);
    }
  }

  // Layer 18: Earned Pet Glowmoth Companion
  if (look.cosmetic === "glowmoth") {
    const t = rig.time || 0;
    const mx = headAnchor.x + (flipH ? -17.5 : 17.5) + Math.sin(t * 2.4) * 2.2;
    const my = headAnchor.y - 14.5 + Math.cos(t * 3.8) * 1.8;
    const wing = 0.55 + 0.45 * Math.abs(Math.sin(t * 14.0));
    ctx.save();
    ctx.translate(mx, my);
    const glow = ctx.createRadialGradient(0, 0, 0.5, 0, 0, 9.5);
    glow.addColorStop(0, "rgba(255, 232, 152, 0.58)");
    glow.addColorStop(1, "rgba(255, 210, 110, 0.0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#f7dfa0";
    ctx.strokeStyle = "#5c422c";
    ctx.lineWidth = 0.65;
    ctx.beginPath();
    ctx.ellipse(-2.6 * wing, -1.2, 3.4 * wing, 2.1, -0.35, 0, Math.PI * 2);
    ctx.ellipse(2.6 * wing, -1.2, 3.4 * wing, 2.1, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = "#6e5138";
    ctx.beginPath();
    ctx.ellipse(0, 0, 1.1, 2.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Layer 19: Held Tools & Objects (`broom` locked directly through both rendered hands to the floor!)
  if (rig.broom && (pose.drawTool === "broom" || rig.act === "sweep")) {
    const broomSp = getTintedSprite2D("body", "prop_broom", null, null, null, null, envBright, lightMode);
    if (broomSp) {
      const topW = farArm.wrist.y <= nearArm.wrist.y ? farArm.wrist : nearArm.wrist;
      const lowW = farArm.wrist.y <= nearArm.wrist.y ? nearArm.wrist : farArm.wrist;
      const dyHands = Math.max(6.0, lowW.y - topW.y);
      const tFloor = clamp((0.8 - topW.y) / dyHands, 1.55, 3.4);
      const floorPt = {
        x: topW.x + (lowW.x - topW.x) * tFloor,
        y: topW.y + (lowW.y - topW.y) * tFloor,
      };
      drawBone(ctx, broomSp, topW, floorPt, 0.25, !flipT, 0.72, [18.0, 56.0], [46.0, 188.0]);
    }
  } else if (rig.heldProp) {
    const propSp = getTintedSprite2D("body", `prop_${rig.heldProp.kind}`, null, null, null, null, envBright, lightMode);
    const propPos = rig.heldProp.kind === "amberfruit"
      ? { x: workHand.x + (flipT ? 1.8 : -1.8), y: workHand.y - 2.2 }
      : rig.heldProp.kind === "crate"
        ? { x: (farArm.wrist.x + nearArm.wrist.x) * 0.5, y: (farArm.wrist.y + nearArm.wrist.y) * 0.5 - 1.5 }
        : { x: workHand.x + (flipT ? 2.4 : -2.4), y: workHand.y + 1.0 };
    drawPart(ctx, propSp, propPos.x, propPos.y, 0.158, 0.158, 0, !flipT && rig.heldProp.kind === "scraper");
  }

  // Layer 20: Near-Side Arm & Hand
  renderArm(nearArm, false);

  ctx.restore();
  return [workHand.x, workHand.y];
}
