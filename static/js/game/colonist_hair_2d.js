// Realistic 2D Animated-Drama Hairstyles, 3D-Projected Facial Hair, Eyeglasses & Headwear for Starstead.
// Uses warm dark-umber tapered ink (#342019), 3-tone gouache cel shading, true 3D mandible/philtrum
// surface projection for centered, anatomically low cheek-line beards & smile-decoupled mustaches,
// and multi-lock layered hair silhouettes with dynamic motion follow-through.

import { shade } from "./colors.js";

export const INK_HAIR = "#342019";
const BRASS = "#c4a064";
const BRASS_LIGHT = "#e6cb94";

const num = (v) => Number(v.toFixed(2));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function parseHexRgb(hex) {
  const h = (hex || "#5a3a26").replace("#", "");
  if (h.length === 3) {
    return [parseInt(h[0] + h[0], 16), parseInt(h[1] + h[1], 16), parseInt(h[2] + h[2], 16)];
  }
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
}

function rgbStr(r, g, b) {
  return `rgb(${Math.round(clamp(r, 0, 255))},${Math.round(clamp(g, 0, 255))},${Math.round(clamp(b, 0, 255))})`;
}

export function rgbaOf(hex, alpha) {
  const [r, g, b] = parseHexRgb(hex);
  return `rgba(${r},${g},${b},${Number(alpha.toFixed(3))})`;
}

export function celPath(ctx, d, fill, strokeWidth = 0.95, strokeColor = INK_HAIR) {
  if (!d) return;
  const p = new Path2D(d);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill(p);
  }
  if (strokeWidth > 0) {
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = strokeWidth;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.stroke(p);
  }
}

export function celStroke(ctx, d, strokeColor = INK_HAIR, strokeWidth = 0.65) {
  if (!d || strokeWidth <= 0) return;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.stroke(new Path2D(d));
}

export function hairPalette(baseHex, skinHex) {
  const base = baseHex || "#5a3a26";
  const [r, g, b] = parseHexRgb(base);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const deep = rgbStr(r * 0.58, g * 0.54, b * 0.60);
  const midShadow = rgbStr(r * 0.76, g * 0.73, b * 0.77);
  const lift = lum < 0.24 ? 0.12 : 0.18;
  const warmLight = rgbStr(
    r + (235 - r) * lift + 9,
    g + (204 - g) * (lift * 0.85) + 4,
    b + (174 - b) * (lift * 0.70),
  );
  const sheen = rgbStr(
    r + (245 - r) * (lift * 1.4) + 11,
    g + (216 - g) * (lift * 1.2) + 5,
    b + (186 - b) * (lift * 1.0),
  );
  return { base, deep, midShadow, warmLight, sheen, skin: skinHex || "#e0b08a" };
}

function linearGrad(ctx, x0, y0, x1, y1, stops, fallback) {
  const g = typeof ctx.createLinearGradient === "function" ? ctx.createLinearGradient(x0, y0, x1, y1) : null;
  if (!g || typeof g.addColorStop !== "function") return fallback;
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

/** Build a smooth closed Catmull-Rom spline SVG path from 2D `{x, y}` points. */
export function closedSplinePath(pts, tension = 0.22) {
  const n = pts.length;
  if (!n) return "";
  let d = `M${num(pts[0].x)} ${num(pts[0].y)}`;
  for (let i = 0; i < n; i++) {
    const p0 = pts[(i - 1 + n) % n];
    const p1 = pts[i];
    const p2 = pts[(i + 1) % n];
    const p3 = pts[(i + 2) % n];
    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = p1.y + (p2.y - p0.y) * tension;
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = p2.y - (p3.y - p1.y) * tension;
    d += ` C${num(c1x)} ${num(c1y)} ${num(c2x)} ${num(c2y)} ${num(p2.x)} ${num(p2.y)}`;
  }
  return d + " Z";
}

export function openSplinePath(pts, tension = 0.22) {
  const n = pts.length;
  if (n < 2) return "";
  let d = `M${num(pts[0].x)} ${num(pts[0].y)}`;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const c1x = p1.x + (p2.x - p0.x) * tension;
    const c1y = p1.y + (p2.y - p0.y) * tension;
    const c2x = p2.x - (p3.x - p1.x) * tension;
    const c2y = p2.y - (p3.y - p1.y) * tension;
    d += ` C${num(c1x)} ${num(c1y)} ${num(c2x)} ${num(c2y)} ${num(p2.x)} ${num(p2.y)}`;
  }
  return d;
}

/**
 * Layer 1 (Back Hair Drape): Drawn behind the neck, collar, and shoulders in front/3-4 views,
 * and cascading over the back of the jacket in rear views.
 * Coordinates are relative to the projected 2D head center `(0, 0)`.
 */
export function drawBackHair2D(ctx, h) {
  const { style, female, sinA, absTurn, isBack, swayX, liftY, scarfLift, hatTuck } = h;
  if (!style || style === "bald" || style === "shaved") return;
  const P = hairPalette(h.hairColor, h.skinColor);
  const dir = sinA >= 0 ? 1 : -1;
  const trail = -dir * absTurn * h.trailBack + swayX;
  const lift = -Math.abs(h.trailBack) * 0.35 + liftY - scarfLift * 2.0;

  ctx.save();

  if (style === "long") {
    const wTop = female ? 7.8 : 8.1;
    const wMid = (female ? 9.5 : 9.2) + Math.abs(trail) * 0.16;
    const yBot = (female ? 24.5 : 22.4) + lift;
    const tx = num(trail * 1.15);
    const txm = num(trail * 0.52);
    celPath(ctx,
      `M${num(-wTop)} -3.0 C${num(-wTop - 1.2)} 3.0 ${num(-wMid + txm)} 11.0 ${num(-wMid * 0.90 + tx)} ${num(yBot - 5.0)} ` +
      `L${num(-wMid * 0.66 + tx)} ${num(yBot - 1.4)} L${num(-wMid * 0.48 + tx)} ${num(yBot - 3.4)} ` +
      `L${num(-wMid * 0.22 + tx)} ${num(yBot + 0.6)} L${num(0.0 + tx)} ${num(yBot + 2.2)} ` +
      `L${num(wMid * 0.24 + tx)} ${num(yBot + 0.4)} L${num(wMid * 0.50 + tx)} ${num(yBot - 3.2)} ` +
      `L${num(wMid * 0.70 + tx)} ${num(yBot - 1.2)} L${num(wMid * 0.90 + tx)} ${num(yBot - 4.8)} ` +
      `C${num(wMid + txm)} 11.0 ${num(wTop + 1.2)} 3.0 ${num(wTop)} -3.0 Z`,
      isBack ? P.base : P.midShadow, 1.02);
    celPath(ctx,
      `M${num(wTop * 0.14)} -2.0 C${num(wMid * 0.34 + txm)} 8.8 ${num(wMid * 0.54 + tx)} ${num(yBot - 6.8)} ${num(wMid * 0.88 + tx)} ${num(yBot - 4.8)} ` +
      `L${num(wMid * 0.70 + tx)} ${num(yBot - 1.2)} L${num(wMid * 0.50 + tx)} ${num(yBot - 3.2)} L${num(wMid * 0.24 + tx)} ${num(yBot + 0.4)} ` +
      `C${num(wMid * 0.14 + txm)} 11.5 ${num(wTop * 0.05)} 4.0 ${num(wTop * 0.14)} -2.0 Z`,
      P.deep, 0);
    if (isBack) {
      celPath(ctx,
        `M${num(-wMid * 0.54 + txm * 0.4)} 5.0 Q${num(txm * 0.5)} 6.8 ${num(wMid * 0.50 + txm * 0.4)} 4.8 ` +
        `L${num(wMid * 0.42 + txm * 0.5)} 7.2 Q${num(txm * 0.5)} 8.8 ${num(-wMid * 0.46 + txm * 0.5)} 7.2 Z`,
        P.warmLight, 0);
    }
    celStroke(ctx,
      `M${num(-wTop * 0.50)} 1.5 C${num(-wMid * 0.54 + txm)} 10.2 ${num(-wMid * 0.50 + tx)} ${num(yBot - 7.6)} ${num(-wMid * 0.48 + tx)} ${num(yBot - 3.4)} ` +
      `M${num(-wTop * 0.12)} 2.5 C${num(-wMid * 0.14 + txm)} 11.6 ${num(-wMid * 0.10 + tx)} ${num(yBot - 5.6)} ${num(0.0 + tx)} ${num(yBot + 1.6)} ` +
      `M${num(wTop * 0.36)} 1.8 C${num(wMid * 0.40 + txm)} 10.2 ${num(wMid * 0.44 + tx)} ${num(yBot - 7.6)} ${num(wMid * 0.50 + tx)} ${num(yBot - 3.2)}`,
      INK_HAIR, 0.58);
  } else if (style === "wavy") {
    // Rich layered S-wave shoulder cascade matching the Spec Sheet's hero homesteader hair!
    const wTop = female ? 8.1 : 8.4;
    const wWave = female ? 10.3 : 9.8;
    const yBot = (female ? 18.8 : 17.4) + lift * 0.85;
    const tx = num(trail * 0.95);
    const txm = num(trail * 0.48);
    celPath(ctx,
      `M${num(-wTop)} -3.0 C${num(-wWave - 0.6)} 0.6 ${num(-wTop + 0.5 + txm * 0.5)} 5.0 ${num(-wWave - 0.5 + txm)} 9.4 ` +
      `C${num(-wWave - 1.4 + tx)} 13.0 ${num(-wWave * 0.88 + tx)} ${num(yBot - 2.2)} ${num(-wWave * 0.70 + tx)} ${num(yBot - 0.8)} ` +
      `L${num(-wWave * 0.48 + tx)} ${num(yBot - 2.5)} Q${num(-wWave * 0.28 + tx)} ${num(yBot + 1.3)} ${num(-wWave * 0.10 + tx)} ${num(yBot + 0.7)} ` +
      `L${num(0.4 + tx)} ${num(yBot - 1.1)} Q${num(wWave * 0.26 + tx)} ${num(yBot + 1.4)} ${num(wWave * 0.46 + tx)} ${num(yBot - 0.4)} ` +
      `L${num(wWave * 0.64 + tx)} ${num(yBot - 2.4)} L${num(wWave * 0.80 + tx)} ${num(yBot - 0.6)} ` +
      `C${num(wWave * 1.02 + tx)} ${num(yBot - 3.0)} ${num(wWave + 1.0 + txm)} 12.6 ${num(wWave + 0.3 + txm)} 9.0 ` +
      `C${num(wTop - 0.5 + txm * 0.5)} 4.8 ${num(wWave + 0.6)} 0.6 ${num(wTop)} -3.0 Z`,
      isBack ? P.base : P.midShadow, 1.02);
    celPath(ctx,
      `M${num(-wWave * 0.76 + txm * 0.4)} 4.2 Q${num(txm * 0.4)} 6.2 ${num(wWave * 0.76 + txm * 0.4)} 4.0 ` +
      `L${num(wWave * 0.82 + txm * 0.6)} 6.9 Q${num(txm * 0.6)} 8.8 ${num(-wWave * 0.82 + txm * 0.6)} 6.9 Z`,
      P.deep, 0);
    if (isBack) {
      celPath(ctx,
        `M${num(-wWave * 0.70 + txm * 0.7)} 8.8 Q${num(txm * 0.7)} 10.6 ${num(wWave * 0.70 + txm * 0.7)} 8.6 ` +
        `L${num(wWave * 0.62 + txm * 0.8)} 10.8 Q${num(txm * 0.8)} 12.4 ${num(-wWave * 0.62 + txm * 0.8)} 10.8 Z`,
        P.warmLight, 0);
    }
    celStroke(ctx,
      `M${num(-wTop * 0.54)} 0.5 Q${num(-wWave * 0.40 + txm * 0.5)} 5.0 ${num(-wWave * 0.64 + txm)} 9.8 Q${num(-wWave * 0.46 + tx)} 14.0 ${num(-wWave * 0.48 + tx)} ${num(yBot - 2.3)} ` +
      `M0.0 1.2 Q${num(1.3 + txm * 0.5)} 5.8 ${num(-1.1 + txm)} 10.6 Q${num(0.8 + tx)} 14.6 ${num(0.2 + tx)} ${num(yBot - 0.8)} ` +
      `M${num(wTop * 0.52)} 0.5 Q${num(wWave * 0.38 + txm * 0.5)} 5.0 ${num(wWave * 0.62 + txm)} 9.8 Q${num(wWave * 0.46 + tx)} 14.0 ${num(wWave * 0.46 + tx)} ${num(yBot - 1.1)}`,
      INK_HAIR, 0.58);
  } else if (style === "long-curly") {
    const wC = female ? 10.8 : 10.2;
    const yBot = (female ? 23.8 : 21.8) + lift;
    const tx = num(trail * 1.08);
    const txm = num(trail * 0.52);
    celPath(ctx,
      `M${num(-8.4)} -4.0 Q${num(-wC - 0.9)} -1.4 ${num(-wC + 0.4)} 2.4 ` +
      `Q${num(-wC - 1.6 + txm * 0.5)} 6.0 ${num(-wC + 0.2 + txm * 0.7)} 9.8 ` +
      `Q${num(-wC - 1.6 + txm)} 13.6 ${num(-wC * 0.90 + tx)} 17.2 ` +
      `Q${num(-wC * 0.96 + tx)} ${num(yBot - 2.0)} ${num(-wC * 0.64 + tx)} ${num(yBot - 0.8)} ` +
      `Q${num(-wC * 0.44 + tx)} ${num(yBot + 2.0)} ${num(-wC * 0.20 + tx)} ${num(yBot + 0.2)} ` +
      `Q${num(0.0 + tx)} ${num(yBot + 3.0)} ${num(wC * 0.22 + tx)} ${num(yBot + 0.2)} ` +
      `Q${num(wC * 0.46 + tx)} ${num(yBot + 2.0)} ${num(wC * 0.66 + tx)} ${num(yBot - 0.8)} ` +
      `Q${num(wC * 0.96 + tx)} ${num(yBot - 2.0)} ${num(wC * 0.90 + tx)} 17.2 ` +
      `Q${num(wC + 1.6 + txm)} 13.6 ${num(wC - 0.2 + txm * 0.7)} 9.8 ` +
      `Q${num(wC + 1.6 + txm * 0.5)} 6.0 ${num(wC - 0.4)} 2.4 ` +
      `Q${num(wC + 0.9)} -1.4 ${num(8.4)} -4.0 Z`,
      isBack ? P.base : P.midShadow, 1.05);
    for (const cx of [-0.54, -0.18, 0.20, 0.54]) {
      const x0 = wC * cx;
      celStroke(ctx,
        `M${num(x0)} 1.5 Q${num(x0 - 1.4 + txm * 0.4)} 4.8 ${num(x0 + 1.1 + txm * 0.6)} 8.4 ` +
        `Q${num(x0 - 1.4 + txm)} 12.0 ${num(x0 + 1.1 + tx * 0.85)} 15.8`,
        P.warmLight, 0.74);
      celStroke(ctx,
        `M${num(x0 + 0.5)} 2.4 Q${num(x0 - 1.2 + txm * 0.5)} 5.6 ${num(x0 + 1.1 + txm * 0.7)} 9.2 ` +
        `Q${num(x0 - 1.3 + txm)} 12.8 ${num(x0 + 0.95 + tx)} 17.0`,
        INK_HAIR, 0.58);
    }
  } else if (style === "coils") {
    if (!hatTuck) {
      const rX = female ? 10.9 : 10.5;
      const rY = female ? 10.4 : 10.0;
      celPath(ctx,
        `M${num(-rX * 0.74)} 2.8 Q${num(-rX - 0.5)} 0.2 ${num(-rX * 0.95)} -3.6 ` +
        `Q${num(-rX - 1.0)} -7.8 ${num(-rX * 0.76)} -10.8 Q${num(-rX * 0.50)} ${num(-rY - 3.2)} -2.0 ${num(-rY - 2.5)} ` +
        `Q0 ${num(-rY - 3.8)} 2.2 ${num(-rY - 2.5)} Q${num(rX * 0.52)} ${num(-rY - 3.2)} ${num(rX * 0.76)} -10.8 ` +
        `Q${num(rX + 1.0)} -7.8 ${num(rX * 0.95)} -3.6 Q${num(rX + 0.5)} 0.2 ${num(rX * 0.74)} 2.8 Z`,
        P.deep, 1.05);
    }
  } else if (style === "tied-back") {
    const occX = num(-sinA * 5.8);
    const occY = -1.2;
    const tailEndX = num(-sinA * 9.0 + trail * 1.35);
    const tailEndY = num((female ? 18.8 : 17.0) + lift);
    const archX = num(-sinA * 9.8 + trail * 0.45);
    const archY = num(occY - 1.8 + lift * 0.25);

    if (isBack || absTurn > 0.20) {
      celPath(ctx,
        `M${occX} ${num(occY - 1.4)} C${archX} ${num(archY - 1.7)} ${num(Number(archX) - sinA * 1.6 + trail * 0.8)} 6.8 ${num(Number(tailEndX) - 1.5)} ${num(Number(tailEndY) - 3.0)} ` +
        `L${num(Number(tailEndX) - 0.4)} ${tailEndY} L${num(Number(tailEndX) + 0.7)} ${num(Number(tailEndY) - 2.3)} L${num(Number(tailEndX) + 2.0)} ${num(Number(tailEndY) - 0.6)} ` +
        `C${num(Number(archX) + 2.4 + trail * 0.7)} 9.0 ${num(Number(archX) + 1.8)} ${num(Number(archY) + 1.7)} ${occX} ${num(occY + 1.8)} Z`,
        P.base, 1.0);
      celPath(ctx,
        `M${occX} ${num(occY + 0.3)} C${num(Number(archX) + 1.1)} ${num(Number(archY) + 1.1)} ${num(Number(archX) + 1.6 + trail * 0.7)} 8.6 ${num(Number(tailEndX) + 1.8)} ${num(Number(tailEndY) - 0.8)} ` +
        `L${num(Number(tailEndX) + 0.6)} ${num(Number(tailEndY) - 2.2)} C${num(Number(archX) + 0.4 + trail * 0.6)} 7.8 ${archX} ${archY} ${occX} ${num(occY + 1.7)} Z`,
        P.deep, 0);
      celStroke(ctx,
        `M${num(Number(occX) - sinA * 0.7)} ${num(occY - 0.4)} C${archX} ${num(Number(archY) + 0.2)} ${num(Number(archX) + trail * 0.75)} 8.2 ${num(Number(tailEndX) + 0.2)} ${num(Number(tailEndY) - 2.0)}`,
        P.warmLight, 0.75);
      celPath(ctx,
        `M${num(Number(occX) - 1.25)} ${num(occY - 1.75)} Q${occX} ${num(occY - 2.1)} ${num(Number(occX) + 1.25)} ${num(occY - 1.75)} ` +
        `L${num(Number(occX) + 1.25)} ${num(occY + 1.75)} Q${occX} ${num(occY + 2.1)} ${num(Number(occX) - 1.25)} ${num(occY + 1.75)} Z`,
        BRASS, 0.78);
      celStroke(ctx, `M${num(Number(occX) - 0.8)} ${num(occY - 0.8)} L${num(Number(occX) + 0.8)} ${num(occY - 0.8)}`, BRASS_LIGHT, 0.62);
    }
  } else if (style === "braid") {
    const rootX = -sinA * 3.2;
    const rootY = 2.2;
    const totalLen = (female ? 21.0 : 18.8) + lift * 0.8;
    const endX = rootX + trail * 1.25;
    const endY = rootY + totalLen;

    if (isBack || absTurn > 0.16) {
      const links = 7;
      for (let k = 0; k < links; k++) {
        const t0 = k / links, t1 = (k + 1) / links;
        const tm = (t0 + t1) * 0.5;
        const x0 = rootX + (endX - rootX) * (t0 ** 1.25);
        const y0 = rootY + (endY - rootY) * t0;
        const x1 = rootX + (endX - rootX) * (t1 ** 1.25);
        const y1 = rootY + (endY - rootY) * t1;
        const xm = (x0 + x1) * 0.5;
        const ym = (y0 + y1) * 0.5;
        const wLink = (2.35 - 0.60 * tm) * (female ? 1.05 : 1.0);
        const side = k % 2 === 0 ? 1 : -1;
        celPath(ctx,
          `M${num(x0)} ${num(y0 - 0.35)} C${num(xm - wLink * 1.22)} ${num(y0 + 0.35)} ${num(xm - wLink * 1.22)} ${num(y1 - 0.2)} ${num(x1)} ${num(y1 + 0.35)} ` +
          `C${num(xm + wLink * 1.22)} ${num(y1 - 0.2)} ${num(xm + wLink * 1.22)} ${num(y0 + 0.35)} ${num(x0)} ${num(y0 - 0.35)} Z`,
          P.base, 0.92);
        celPath(ctx,
          `M${num(xm)} ${num(y0)} Q${num(xm + side * wLink * 0.92)} ${num(ym)} ${num(x1)} ${num(y1 + 0.2)} ` +
          `Q${num(xm + side * wLink * 0.2)} ${num(ym + 0.3)} ${num(xm)} ${num(y0)} Z`,
          P.deep, 0);
        celStroke(ctx,
          `M${num(x0 - side * wLink * 0.42)} ${num(y0 + 0.3)} Q${num(xm + side * wLink * 0.42)} ${num(ym)} ${num(x1 + side * wLink * 0.32)} ${num(y1 - 0.2)}`,
          INK_HAIR, 0.58);
      }
      celPath(ctx,
        `M${num(endX - 1.4)} ${num(endY - 0.45)} L${num(endX + 1.4)} ${num(endY - 0.45)} ` +
        `L${num(endX + 1.25)} ${num(endY + 1.3)} L${num(endX - 1.25)} ${num(endY + 1.3)} Z`,
        BRASS, 0.74);
      const tipX = num(endX + trail * 0.22);
      const tipY = num(endY + 4.9);
      celPath(ctx,
        `M${num(endX - 1.1)} ${num(endY + 1.2)} Q${num(endX - 1.9)} ${num(endY + 3.2)} ${num(Number(tipX) - 1.2)} ${num(Number(tipY) - 0.8)} ` +
        `L${num(Number(tipX) - 0.3)} ${num(Number(tipY) - 1.5)} L${tipX} ${tipY} L${num(Number(tipX) + 0.5)} ${num(Number(tipY) - 1.4)} ` +
        `L${num(Number(tipX) + 1.3)} ${num(Number(tipY) - 0.8)} Q${num(endX + 1.8)} ${num(endY + 3.0)} ${num(endX + 1.1)} ${num(endY + 1.2)} Z`,
        P.base, 0.88);
    }
  } else if (style === "bun") {
    if (!hatTuck && (isBack || absTurn > 0.20)) {
      const bx = -sinA * 6.6;
      const by = -3.8;
      const rB = female ? 3.7 : 3.35;
      celPath(ctx,
        `M${num(bx - rB)} ${num(by)} C${num(bx - rB)} ${num(by - rB * 1.05)} ${num(bx + rB)} ${num(by - rB * 1.05)} ${num(bx + rB)} ${num(by)} ` +
        `C${num(bx + rB)} ${num(by + rB * 1.05)} ${num(bx - rB)} ${num(by + rB * 1.05)} ${num(bx - rB)} ${num(by)} Z`,
        P.base, 1.02);
      celPath(ctx,
        `M${num(bx - rB * 0.85)} ${num(by + 0.5)} Q${num(bx)} ${num(by + rB * 1.08)} ${num(bx + rB * 0.88)} ${num(by - 0.3)} ` +
        `Q${num(bx + rB * 0.68)} ${num(by + rB * 0.92)} ${num(bx - rB * 0.68)} ${num(by + rB * 0.72)} Z`,
        P.deep, 0);
      celStroke(ctx,
        `M${num(bx - rB * 0.60)} ${num(by - 0.55)} C${num(bx - 0.45)} ${num(by - rB * 0.70)} ${num(bx + rB * 0.65)} ${num(by - 0.38)} ${num(bx + 0.38)} ${num(by + rB * 0.54)} ` +
        `C${num(bx - rB * 0.52)} ${num(by + 0.52)} ${num(bx - 0.45)} ${num(by - 0.75)} ${num(bx + 0.45)} ${num(by - 0.1)}`,
        INK_HAIR, 0.66);
      celStroke(ctx,
        `M${num(bx - rB * 0.48)} ${num(by - rB * 0.48)} Q${num(bx)} ${num(by - rB * 0.75)} ${num(bx + rB * 0.48)} ${num(by - rB * 0.34)}`,
        P.warmLight, 0.78);
    }
  } else if (style === "short" && female) {
    const wN = 8.1;
    celPath(ctx,
      `M${num(-wN)} -0.8 Q${num(-wN - 0.6)} 3.0 ${num(-wN + 1.1 + trail * 0.25)} 5.8 L${num(-wN + 2.4)} 4.4 ` +
      `L${num(wN - 2.4)} 4.4 L${num(wN - 1.1 + trail * 0.25)} 5.8 Q${num(wN + 0.6)} 3.0 ${num(wN)} -0.8 Z`,
      P.deep, 0.92);
  } else if (style === "curly") {
    const wN = 8.4;
    celPath(ctx,
      `M${num(-wN)} -1.8 Q${num(-wN - 1.2)} 1.1 ${num(-wN + 0.2)} 3.8 Q${num(-wN + 1.6)} 5.4 ${num(-wN + 3.2)} 4.3 ` +
      `L${num(wN - 3.2)} 4.3 Q${num(wN - 1.6)} 5.4 ${num(wN - 0.2)} 3.8 Q${num(wN + 1.2)} 1.1 ${num(wN)} -1.8 Z`,
      P.deep, 0.90);
  }

  ctx.restore();
}

/**
 * Layer 4b (3D-Surface-Projected Male Facial Hair):
 * Uses `faceMetrics.projectHead(x, y, z)` on the actual 3D lower-face mandible & philtrum ellipsoid!
 * - Eyes sit high at `y = -1.15`; cheekbones (`y = +0.5..+2.0`) stay 100% open bare skin!
 * - Pre-auricular sideburns (`y = +0.2..+3.7`) sit far back right in front of the ear (`z = +0.9`),
 *   so the far sideburn is occluded behind the turned cheek and NEVER creeps up near the eyes!
 * - Chin curtain & chevron mustache center strictly on `x = 0` of the 3D jaw/philtrum at every angle!
 */
export function drawFacialHair2D(ctx, h, faceMetrics) {
  const { beardKind, hairColor, skinColor } = h;
  if (!beardKind || h.female || h.isBack) return;
  const P = hairPalette(hairColor, skinColor);
  const { projectHead, jawW3D, chinY3D, mouthY3D, sinH } = faceMetrics;

  const pt = (x, y, z) => projectHead(x, y, z);

  ctx.save();

  // 1. Barbered 5-o'clock Stubble: subtle translucent wash strictly on lower mandible & philtrum
  if (beardKind === 1) {
    const jawPts = [
      pt(-jawW3D * 0.92, 2.4, 2.0),
      pt(-jawW3D * 0.70, 3.6, 4.3),
      pt(-2.2, mouthY3D - 0.2, 5.8),
      pt( 0.0, mouthY3D + 0.95, 6.0),
      pt( 2.2, mouthY3D - 0.2, 5.8),
      pt( jawW3D * 0.70, 3.6, 4.3),
      pt( jawW3D * 0.92, 2.4, 2.0),
      pt( jawW3D * 0.85, 4.9, 2.6),
      pt( jawW3D * 0.48, chinY3D - 0.3, 4.8),
      pt( 0.0, chinY3D + 0.15, 5.65),
      pt(-jawW3D * 0.48, chinY3D - 0.3, 4.8),
      pt(-jawW3D * 0.85, 4.9, 2.6),
    ];
    const cTop = pt(0, mouthY3D - 0.5, 6.0);
    const cBot = pt(0, chinY3D + 0.2, 5.6);
    const stubGrad = linearGrad(ctx, cTop.x, cTop.y, cBot.x, cBot.y, [
      [0.0, rgbaOf(hairColor, 0.12)],
      [0.5, rgbaOf(hairColor, 0.26)],
      [1.0, rgbaOf(hairColor, 0.34)],
    ], rgbaOf(hairColor, 0.24));
    celPath(ctx, closedSplinePath(jawPts, 0.2), stubGrad, 0);

    const stachePts = [
      pt(-2.15, mouthY3D - 0.15, 5.95),
      pt(-1.10, mouthY3D - 0.95, 6.18),
      pt( 0.00, mouthY3D - 0.80, 6.28),
      pt( 1.10, mouthY3D - 0.95, 6.18),
      pt( 2.15, mouthY3D - 0.15, 5.95),
      pt( 0.00, mouthY3D - 0.22, 6.20),
    ];
    celPath(ctx, closedSplinePath(stachePts, 0.18), rgbaOf(hairColor, 0.24), 0);
    ctx.restore();
    return;
  }

  // 2. Narrow Pre-Auricular Sideburns (ONLY on the camera-visible ear side, far back at z=+0.7..+1.8, well behind cheekbone!)
  if (beardKind === 4 || beardKind === 5) {
    // Left sideburn visible when head faces front or turned right (`sinH >= -0.14`, wait: in 3D head space,
    // `xr = x*cosH + z*sinH, zr = -x*sinH + z*cosH`; left side `x < 0` has `zr = |x|*sinH + z*cosH > 0` when `sinH > -0.12`!)
    if (sinH > -0.16) {
      const sbL = [
        pt(-jawW3D * 1.03, 0.15, 0.35),
        pt(-jawW3D * 0.98, 0.25, 1.55),
        pt(-jawW3D * 0.94, 3.65, 2.25),
        pt(-jawW3D * 1.01, 3.85, 0.75),
      ];
      celPath(ctx, closedSplinePath(sbL, 0.14), P.base, 0.72);
    }
    // Right sideburn (`x > 0` has `zr = -x*sinH + z*cosH > 0` when `sinH < +0.16`!)
    if (sinH < 0.16) {
      const sbR = [
        pt( jawW3D * 0.98, 0.25, 1.55),
        pt( jawW3D * 1.03, 0.15, 0.35),
        pt( jawW3D * 1.01, 3.85, 0.75),
        pt( jawW3D * 0.94, 3.65, 2.25),
      ];
      celPath(ctx, closedSplinePath(sbR, 0.14), P.base, 0.72);
    }
  }

  // 3. Sculpted 3D Chin & Jaw Beard Mass (`goatee` = 3, `short-beard` = 4, `full-beard` = 5)
  if (beardKind === 3) {
    // Goatee: centered chin tuft + connector bars around mouth + soul patch
    const drop = 1.05;
    const gOuter = [
      pt(-2.35, mouthY3D - 0.20, 5.92),
      pt(-2.60, mouthY3D + 1.35, 5.75),
      pt(-2.25, chinY3D + drop * 0.45, 5.55),
      pt( 0.00, chinY3D + drop + 0.45, 5.85),
      pt( 2.25, chinY3D + drop * 0.45, 5.55),
      pt( 2.60, mouthY3D + 1.35, 5.75),
      pt( 2.35, mouthY3D - 0.20, 5.92),
      pt( 1.65, mouthY3D + 0.25, 6.02),
      pt( 1.45, chinY3D - 1.25, 5.88),
      pt( 0.00, chinY3D - 1.15, 5.98),
      pt(-1.45, chinY3D - 1.25, 5.88),
      pt(-1.65, mouthY3D + 0.25, 6.02),
    ];
    celPath(ctx, closedSplinePath(gOuter, 0.18), P.base, 0.88);
    const sp = [pt(-0.55, mouthY3D + 0.62, 6.12), pt(0.55, mouthY3D + 0.62, 6.12), pt(0.0, mouthY3D + 1.85, 6.05)];
    celPath(ctx, closedSplinePath(sp, 0.12), P.deep, 0.45);
  } else if (beardKind >= 4) {
    const isFull = beardKind === 5;
    const drop = isFull ? 3.20 : 1.15;
    const fwdZ = isFull ? 0.45 : 0.18;
    const cheekTopY = isFull ? 3.65 : 3.95; // Well BELOW cheekbones (`y ~ 1.2`) and nose (`y ~ 1.6`)!

    // Outer & inner 3D mandible beard loop — 100% symmetric in 3D head space -> 100% centered in every view!
    const bLoop = [
      // Upper cheek-line descending smoothly from jaw angle to mustache corner (never up toward eyes!)
      pt(-jawW3D * 0.96, 3.45, 1.65),
      pt(-jawW3D * 0.74, cheekTopY, 3.85),
      pt(-2.45, mouthY3D - 0.15, 5.88),
      // Clean mouth/lower-lip cutout centered around x=0
      pt(-1.75, mouthY3D + 0.95, 5.98),
      pt( 0.00, mouthY3D + 1.18, 6.08),
      pt( 1.75, mouthY3D + 0.95, 5.98),
      pt( 2.45, mouthY3D - 0.15, 5.88),
      pt( jawW3D * 0.74, cheekTopY, 3.85),
      pt( jawW3D * 0.96, 3.45, 1.65),
      // Lower beard silhouette wrapping around jaw angles down to centered 3D chin peak!
      pt( jawW3D * (isFull ? 1.04 : 0.95), 5.35 + drop * 0.22, 2.25),
      pt( jawW3D * (isFull ? 0.72 : 0.60), chinY3D + drop * 0.62, 4.45 + fwdZ),
      pt( jawW3D * 0.30, chinY3D + drop * 0.96, 5.45 + fwdZ),
      pt( 0.00, chinY3D + drop * 1.06, 5.75 + fwdZ),
      pt(-jawW3D * 0.30, chinY3D + drop * 0.96, 5.45 + fwdZ),
      pt(-jawW3D * (isFull ? 0.72 : 0.60), chinY3D + drop * 0.62, 4.45 + fwdZ),
      pt(-jawW3D * (isFull ? 1.04 : 0.95), 5.35 + drop * 0.22, 2.25),
    ];
    celPath(ctx, closedSplinePath(bLoop, 0.19), P.base, 0.96);

    // Underside 3D chin-plane gouache shadow
    const shLoop = [
      pt(-jawW3D * 0.72, chinY3D - 0.15, 4.2),
      pt( 0.00, chinY3D + drop * 0.44, 5.7 + fwdZ),
      pt( jawW3D * 0.76, chinY3D - 0.25, 4.1),
      pt( jawW3D * (isFull ? 0.72 : 0.60), chinY3D + drop * 0.62, 4.45 + fwdZ),
      pt( 0.00, chinY3D + drop * 1.06, 5.75 + fwdZ),
      pt(-jawW3D * (isFull ? 0.72 : 0.60), chinY3D + drop * 0.62, 4.45 + fwdZ),
    ];
    celPath(ctx, closedSplinePath(shLoop, 0.18), P.deep, 0);

    // Centered soul patch under lower lip
    const sp = [pt(-0.62, mouthY3D + 0.58, 6.14), pt(0.62, mouthY3D + 0.58, 6.14), pt(0.0, mouthY3D + 1.88, 6.08)];
    celPath(ctx, closedSplinePath(sp, 0.12), P.deep, 0.45);

    // Natural vertical beard grain locks centered symmetrically around the chin
    for (const xk of isFull ? [-2.1, -0.75, 0.75, 2.1] : [-1.5, 1.5]) {
      const gTop = pt(xk, chinY3D - 0.6, 5.55);
      const gBot = pt(xk * 0.82, chinY3D + drop * 0.85, 5.55 + fwdZ);
      celStroke(ctx, `M${num(gTop.x)} ${num(gTop.y)} Q${num((gTop.x + gBot.x) * 0.5)} ${num((gTop.y + gBot.y) * 0.5 + 0.3)} ${num(gBot.x)} ${num(gBot.y)}`, INK_HAIR, 0.50);
    }
  }

  // 4. Thick Sculpted 3D Chevron Mustache (centered on philtrum `x = 0`, decoupled from mouth smile corners!)
  const mw = beardKind === 5 ? 2.65 : 2.38;
  const mPts = [
    pt(-mw,        mouthY3D + 0.26, 5.92),
    pt(-mw * 0.76, mouthY3D - 0.82, 6.12),
    pt(-0.55,      mouthY3D - 1.12, 6.32),
    pt( 0.00,      mouthY3D - 0.88, 6.36),
    pt( 0.55,      mouthY3D - 1.12, 6.32),
    pt( mw * 0.76, mouthY3D - 0.82, 6.12),
    pt( mw,        mouthY3D + 0.26, 5.92),
    pt( mw * 0.52, mouthY3D + 0.18, 6.18),
    pt( 0.00,      mouthY3D - 0.12, 6.34),
    pt(-mw * 0.52, mouthY3D + 0.18, 6.18),
  ];
  celPath(ctx, closedSplinePath(mPts, 0.18), P.base, 0.82);

  const mHiL = pt(-mw * 0.55, mouthY3D - 0.62, 6.25);
  const mHiC = pt( 0.00,      mouthY3D - 0.72, 6.38);
  const mHiR = pt( mw * 0.55, mouthY3D - 0.62, 6.25);
  celStroke(ctx, `M${num(mHiL.x)} ${num(mHiL.y)} Q${num(mHiC.x)} ${num(mHiC.y)} ${num(mHiR.x)} ${num(mHiR.y)}`, P.warmLight, 0.48);

  ctx.restore();
}

/**
 * Layer 4c (3D-Projected Eyeglasses): `round`, `horn`, `halfrim` projected cleanly in front of the brow/orbits.
 */
export function drawGlasses2D(ctx, glasses, faceMetrics, h) {
  if (!glasses || glasses === "none" || h.isBack) return;
  const { projectHead, eyeY3D, sinH } = faceMetrics;
  const frameCol = glasses === "horn" ? "#3b251c" : glasses === "halfrim" ? "#45515c" : "#9c8256";
  const rimW = glasses === "horn" ? 1.05 : 0.72;
  const rx = glasses === "round" ? 1.82 : 1.98;
  const ry = glasses === "round" ? 1.56 : 1.38;
  const zLens = 5.95;

  const drawLens3D = (cx3) => {
    const pts = [];
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      const lx = cx3 + Math.cos(a) * rx;
      const ly = eyeY3D + Math.sin(a) * ry * (glasses !== "round" && Math.sin(a) < 0 ? 0.85 : 1.0);
      pts.push(projectHead(lx, ly, zLens - Math.abs(lx) * 0.06));
    }
    const d = closedSplinePath(pts, 0.24);
    const lensFill = "rgba(225, 241, 248, 0.16)";
    if (glasses === "halfrim") {
      celPath(ctx, d, lensFill, 0.38, "#7c8892");
      const browPts = [-1, -0.5, 0, 0.5, 1].map((u) => projectHead(cx3 + u * rx * 1.03, eyeY3D - ry * (0.86 - u * u * 0.14), zLens));
      celStroke(ctx, openSplinePath(browPts, 0.22), frameCol, 1.15);
    } else {
      celPath(ctx, d, lensFill, rimW, frameCol);
    }
    const g0 = projectHead(cx3 - rx * 0.38, eyeY3D - ry * 0.45, zLens + 0.05);
    const g1 = projectHead(cx3 - rx * 0.05, eyeY3D + ry * 0.28, zLens + 0.05);
    celStroke(ctx, `M${num(g0.x)} ${num(g0.y)} L${num(g1.x)} ${num(g1.y)}`, "rgba(255,255,255,0.56)", 0.48);
  };

  ctx.save();
  // Draw far lens first, bridge, then near lens & visible temple arm(s)
  if (sinH >= 0) {
    if (sinH < 0.88) drawLens3D(2.85);
    drawLens3D(-2.85);
  } else {
    if (sinH > -0.88) drawLens3D(-2.85);
    drawLens3D(2.85);
  }
  const bL = projectHead(-2.85 + rx * 0.94, eyeY3D - 0.28, zLens + 0.05);
  const bC = projectHead(0, eyeY3D - 0.55, zLens + 0.22);
  const bR = projectHead( 2.85 - rx * 0.94, eyeY3D - 0.28, zLens + 0.05);
  celStroke(ctx, `M${num(bL.x)} ${num(bL.y)} Q${num(bC.x)} ${num(bC.y)} ${num(bR.x)} ${num(bR.y)}`, frameCol, rimW * 0.88);

  if (sinH > -0.14) {
    const outerL = projectHead(-2.85 - rx, eyeY3D - 0.30, zLens - 0.3);
    const earL = projectHead(-6.95, -0.85, -0.35);
    celStroke(ctx, `M${num(outerL.x)} ${num(outerL.y)} L${num(earL.x)} ${num(earL.y)}`, frameCol, rimW * 0.82);
  }
  if (sinH < 0.14) {
    const outerR = projectHead(2.85 + rx, eyeY3D - 0.30, zLens - 0.3);
    const earR = projectHead(6.95, -0.85, -0.35);
    celStroke(ctx, `M${num(outerR.x)} ${num(outerR.y)} L${num(earR.x)} ${num(earR.y)}`, frameCol, rimW * 0.82);
  }
  ctx.restore();
}

/**
 * Layer 5 (Crown, Forelocks, French-Braid Root & Wayfarer Hat):
 * Sculpted, natural cranial hairlines (no helmet domes, natural temple recession, clean ear tucks).
 */
export function drawCrownAndFrontHair2D(ctx, h) {
  const { style, female, sinA, isBack, swayX, hatTuck } = h;
  const P = hairPalette(h.hairColor, h.skinColor);
  const dir = sinA >= 0 ? 1 : -1;

  ctx.save();

  if (hatTuck) {
    celPath(ctx,
      "M-13.2 -5.2 Q0 -2.5 13.2 -5.2 Q11.6 -8.0 0 -8.2 Q-11.6 -8.0 -13.2 -5.2 Z",
      "#5c4635", 0.98);
  }

  if (style && style !== "bald") {
    if (style === "shaved") {
      const buzz = linearGrad(ctx, 0, -9.8, 0, 1.0, [
        [0.0, rgbaOf(h.hairColor, 0.45)],
        [0.62, rgbaOf(h.hairColor, 0.22)],
        [1.0, rgbaOf(h.hairColor, 0.0)],
      ], rgbaOf(h.hairColor, 0.26));
      celPath(ctx,
        isBack
          ? "M-7.3 -1.4 C-7.8 -7.0 -4.9 -9.9 0 -10.0 C4.9 -9.9 7.8 -7.0 7.3 -1.4 Q4.0 3.0 0 3.3 Q-4.0 3.0 -7.3 -1.4 Z"
          : `M-7.2 -1.6 C-7.7 -7.2 -4.8 -9.9 0 -10.0 C4.8 -9.9 7.7 -7.2 7.2 -1.6 ` +
            `Q${num(3.9 * dir)} -5.0 0 -4.8 Q${num(-3.9 * dir)} -5.0 -7.2 -1.6 Z`,
        buzz, 0);
    } else if (isBack) {
      const partX = num(-2.0 + sinA * 2.2);
      if (style === "cropped") {
        celPath(ctx,
          "M-7.6 -1.5 Q-8.3 -4.6 -7.3 -7.4 Q-6.0 -9.9 -3.5 -10.6 L-2.4 -9.7 Q-0.5 -11.0 1.3 -10.4 L2.4 -9.5 " +
          "Q4.9 -10.4 6.8 -8.4 Q8.3 -5.3 7.6 -1.5 Q6.0 2.3 3.3 3.8 L1.7 3.0 L0.0 4.3 L-1.7 3.0 L-3.3 3.8 Q-6.0 2.3 -7.6 -1.5 Z",
          P.base, 1.02);
        celPath(ctx, "M1.5 -9.9 Q5.2 -10.0 7.6 -1.5 Q5.4 2.4 1.1 3.7 Q3.2 -2.1 1.5 -9.9 Z", P.deep, 0);
        celStroke(ctx, "M-3.3 -8.4 Q-2.6 -5.1 -2.2 -2.8 M0.4 -9.0 L0.7 -2.4 M3.8 -8.0 Q3.4 -4.9 3.0 -2.6", INK_HAIR, 0.56);
      } else if (style === "short") {
        celPath(ctx,
          `M-7.9 -1.1 Q-9.0 -5.1 -7.3 -8.1 L-7.9 -8.9 Q-5.0 -11.0 -1.1 -10.9 L0.4 -11.5 Q4.5 -10.9 7.3 -8.1 ` +
          `Q8.9 -4.9 7.9 -0.9 L8.4 0.4 Q6.5 3.2 3.9 4.4 L2.6 3.3 L0.4 4.7 L-1.5 3.5 L-3.8 4.4 Q-6.5 3.2 -8.4 0.4 Z`,
          P.base, 1.02);
        celPath(ctx, "M1.7 -10.6 Q6.3 -9.3 7.9 -0.9 L8.3 0.4 Q6.2 3.4 1.7 4.2 Q3.8 -2.2 1.7 -10.6 Z", P.deep, 0);
        celPath(ctx, "M-5.2 -6.5 Q-0.5 -7.8 4.5 -6.3 L3.8 -4.7 Q-0.5 -5.9 -4.7 -4.8 Z", P.warmLight, 0);
        celStroke(ctx, `M${partX} -10.0 Q-3.5 -5.1 -3.0 1.7 M1.1 -8.9 Q2.4 -3.8 1.7 2.4`, INK_HAIR, 0.58);
      } else if (style === "side-part") {
        celPath(ctx,
          `M-8.4 -0.6 C-9.4 -5.5 -6.9 -11.0 -1.3 -11.2 C1.5 -11.2 3.0 -9.9 3.9 -9.1 C6.4 -9.3 8.1 -6.3 7.7 -1.5 ` +
          `Q6.5 2.4 3.8 3.6 Q0.0 4.2 -4.3 4.0 L-6.0 4.7 Q-8.1 2.6 -8.4 -0.6 Z`,
          P.base, 1.02);
        celPath(ctx, "M3.4 -9.1 C6.4 -9.1 8.1 -6.1 7.7 -1.5 Q6.4 2.4 2.4 3.7 Q4.1 -2.1 3.4 -9.1 Z", P.deep, 0);
        celStroke(ctx, "M3.6 -9.1 Q2.6 -4.3 3.2 1.7 M-2.1 -9.9 Q-5.2 -4.9 -5.1 2.3", INK_HAIR, 0.60);
      } else if (style === "undercut") {
        const fade = linearGrad(ctx, 0, -4.2, 0, 4.0, [
          [0.0, rgbaOf(h.hairColor, 0.54)],
          [0.65, rgbaOf(h.hairColor, 0.22)],
          [1.0, rgbaOf(h.hairColor, 0.0)],
        ], rgbaOf(h.hairColor, 0.28));
        celPath(ctx, "M-7.4 -3.3 L7.4 -3.3 L6.9 1.5 Q4.2 4.0 0 4.2 Q-4.2 4.0 -6.9 1.5 Z", fade, 0);
        celPath(ctx,
          "M-6.2 -4.0 C-7.1 -8.0 -4.7 -11.6 0.2 -11.8 C4.9 -11.6 6.9 -8.2 6.0 -3.8 " +
          "L4.5 -1.7 L2.8 -2.8 L0.6 -0.8 L-1.5 -2.5 L-4.1 -1.3 Z",
          P.base, 1.02);
        celStroke(ctx, "M-2.4 -10.4 Q-1.9 -6.1 -2.4 -2.1 M1.5 -10.6 Q2.1 -6.1 1.3 -1.5", INK_HAIR, 0.58);
      } else if (style === "curly") {
        celPath(ctx,
          "M-8.2 -1.3 Q-10.1 -4.0 -8.4 -6.8 Q-9.4 -9.9 -6.0 -10.4 Q-4.3 -12.7 -0.9 -11.2 " +
          "Q1.9 -12.9 4.7 -10.6 Q8.2 -10.4 8.2 -7.0 Q10.1 -4.3 8.2 -1.3 Q8.2 1.9 5.2 3.4 " +
          "Q3.0 5.1 0.4 4.0 Q-2.4 5.3 -5.1 3.4 Q-8.2 1.9 -8.2 -1.3 Z",
          P.base, 1.02);
        celStroke(ctx,
          "M-4.9 -8.2 Q-2.8 -6.4 -4.7 -4.4 M0.4 -9.3 Q2.4 -7.2 0.2 -4.9 M4.7 -7.8 Q6.4 -5.7 4.3 -3.6 " +
          "M-3.4 -1.7 Q-1.3 0.2 -3.2 2.1 M3.0 -1.5 Q4.9 0.4 2.8 2.3",
          INK_HAIR, 0.58);
      } else if (style === "long-curly") {
        celPath(ctx,
          "M-8.6 -0.5 Q-10.5 -3.8 -8.8 -6.8 Q-9.6 -10.1 -5.8 -10.6 Q-3.2 -12.5 0.0 -11.0 " +
          "Q3.2 -12.5 6.0 -10.6 Q9.6 -9.9 8.8 -6.6 Q10.5 -3.6 8.6 -0.5 Q4.3 2.1 0 1.9 Q-4.3 2.1 -8.6 -0.5 Z",
          P.base, 1.02);
        celStroke(ctx, "M-4.3 -8.6 Q-2.2 -5.9 -4.5 -3.0 M0.2 -9.7 L0.0 -4.9 M4.5 -8.6 Q2.4 -5.9 4.7 -3.0", INK_HAIR, 0.58);
      } else if (style === "coils") {
        const rX = female ? 10.9 : 10.5;
        celPath(ctx,
          `M${num(-rX * 0.72)} 2.6 Q${num(-rX - 0.5)} -0.2 ${num(-rX * 0.95)} -3.8 Q${num(-rX - 1.0)} -8.0 ${num(-rX * 0.74)} -10.8 ` +
          `Q${num(-rX * 0.46)} -13.8 -1.9 -12.9 Q0 -14.2 2.1 -12.9 Q${num(rX * 0.48)} -13.8 ${num(rX * 0.74)} -10.8 ` +
          `Q${num(rX + 1.0)} -8.0 ${num(rX * 0.95)} -3.8 Q${num(rX + 0.5)} -0.2 ${num(rX * 0.72)} 2.6 Q0 4.5 ${num(-rX * 0.72)} 2.6 Z`,
          P.base, 1.06);
        celStroke(ctx,
          "M-5.4 -8.8 Q-4.3 -9.9 -3.4 -8.6 M-0.6 -10.6 Q0.6 -11.8 1.7 -10.4 M4.1 -7.8 Q5.2 -9.0 6.2 -7.6 " +
          "M-3.9 -3.6 Q-2.8 -4.8 -1.7 -3.4 M2.2 -3.2 Q3.4 -4.4 4.5 -3.0",
          INK_HAIR, 0.56);
      } else if (style === "braid") {
        celPath(ctx,
          "M-7.8 -1.1 C-8.4 -6.4 -5.4 -10.4 0 -10.6 C5.4 -10.4 8.4 -6.4 7.8 -1.1 Q5.2 3.2 0 3.6 Q-5.2 3.2 -7.8 -1.1 Z",
          P.base, 1.02);
        const rootX = -sinA * 3.2;
        for (let k = 0; k < 4; k++) {
          const t = (k + 0.5) / 4;
          const yk = -7.4 + k * 2.42;
          const xk = rootX * (0.35 + 0.65 * t);
          const wL = 2.0 + 0.24 * k;
          celStroke(ctx,
            `M${num(-6.4 + k * 0.2)} ${num(yk - 0.7)} Q${num(xk - 2.4)} ${num(yk + 0.2)} ${num(xk - wL * 0.7)} ${num(yk + 0.8)} ` +
            `M${num(6.4 - k * 0.2)} ${num(yk - 0.7)} Q${num(xk + 2.4)} ${num(yk + 0.2)} ${num(xk + wL * 0.7)} ${num(yk + 0.8)}`,
            P.deep, 0.88);
          celPath(ctx,
            `M${num(xk)} ${num(yk - 0.3)} C${num(xk - wL)} ${num(yk + 0.4)} ${num(xk - wL)} ${num(yk + 1.9)} ${num(xk)} ${num(yk + 2.45)} ` +
            `C${num(xk + wL)} ${num(yk + 1.9)} ${num(xk + wL)} ${num(yk + 0.4)} ${num(xk)} ${num(yk - 0.3)} Z`,
            P.base, 0.76);
          celStroke(ctx, `M${num(xk - wL * 0.42)} ${num(yk + 0.65)} L${num(xk + wL * 0.32)} ${num(yk + 1.7)}`, INK_HAIR, 0.52);
        }
      } else {
        celPath(ctx,
          "M-7.9 -1.0 C-8.4 -6.4 -5.4 -10.4 0 -10.6 C5.4 -10.4 8.4 -6.4 7.9 -1.0 Q4.9 2.5 0 2.7 Q-4.9 2.5 -7.9 -1.0 Z",
          P.base, 1.02);
        celPath(ctx, "M-4.9 -6.5 Q0 -7.8 4.9 -6.5 L4.1 -4.8 Q0 -6.1 -4.1 -4.8 Z", P.warmLight, 0);
        if (style === "bun" || style === "tied-back") {
          const gx = -sinA * 5.1;
          const gy = style === "bun" ? -3.8 : -1.2;
          celStroke(ctx,
            `M-5.1 -7.8 Q-3.0 -4.6 ${num(gx)} ${num(gy)} M0 -9.1 L${num(gx)} ${num(gy)} M5.1 -7.8 Q3.0 -4.6 ${num(gx)} ${num(gy)}`,
            INK_HAIR, 0.54);
        }
      }
    } else {
      // ===================== FRONT, 3/4 ISOMETRIC & PROFILE CROWN + FORELOCKS =====================
      const partX = clamp(2.2 * Math.cos(h.angle) + 2.0 * sinA, -4.8, 4.8);
      const fx = 2.4 * sinA;

      if (style === "undercut") {
        const fade = linearGrad(ctx, 0, -6.0, 0, 1.2, [
          [0.0, rgbaOf(h.hairColor, 0.52)],
          [0.65, rgbaOf(h.hairColor, 0.20)],
          [1.0, rgbaOf(h.hairColor, 0.0)],
        ], rgbaOf(h.hairColor, 0.26));
        celPath(ctx,
          "M-7.5 -1.0 L-7.2 -5.9 L7.2 -5.9 L7.5 -1.0 L6.6 1.1 L5.7 -3.2 L-5.7 -3.2 L-6.6 1.1 Z",
          fade, 0);
        if (!hatTuck) {
          const qShift = num(swayX * 0.35 - 0.7);
          celPath(ctx,
            `M-6.0 -5.4 C-6.9 -8.4 -5.1 -11.8 -1.3 -12.1 L-0.4 -11.1 C1.7 -12.5 5.2 -11.8 6.4 -8.9 ` +
            `L7.0 -8.4 L6.0 -6.6 L6.5 -5.4 Q2.6 -6.8 -2.0 -6.1 L${qShift} -4.3 L-3.6 -5.5 Z`,
            P.base, 1.02);
          celPath(ctx, "M-4.3 -9.1 Q0.5 -10.6 4.5 -8.8 L3.6 -7.5 Q0.2 -8.9 -3.8 -7.8 Z", P.warmLight, 0);
          celStroke(ctx, "M-2.0 -6.1 Q-1.1 -9.3 1.1 -11.0 M2.1 -6.5 Q3.0 -8.9 4.5 -10.2", INK_HAIR, 0.56);
        }
      } else if (style === "cropped") {
        if (!hatTuck) {
          celPath(ctx,
            "M-7.6 -0.9 C-8.1 -4.4 -7.3 -8.0 -4.9 -10.1 L-3.9 -10.8 C-2.1 -11.2 -0.4 -10.8 0.8 -11.2 " +
            "C3.2 -11.2 5.8 -9.9 7.1 -7.4 C8.0 -4.9 7.9 -2.5 7.5 -0.9 L6.6 0.8 L6.1 -3.0 " +
            "Q4.9 -4.8 3.6 -3.9 Q2.2 -5.5 0.6 -4.0 Q-1.1 -5.5 -3.0 -3.9 Q-4.9 -5.0 -6.1 -3.2 L-6.6 0.8 Z",
            P.base, 1.0);
          celPath(ctx, "M-4.1 -8.2 Q0 -9.5 4.1 -8.2 L3.4 -6.9 Q0 -8.0 -3.6 -6.9 Z", P.warmLight, 0);
          celStroke(ctx, "M-2.2 -9.1 Q-2.8 -6.8 -3.0 -4.2 M0.8 -9.3 Q0.5 -6.8 0.4 -4.3 M3.6 -8.8 Q3.6 -6.5 3.4 -4.2", INK_HAIR, 0.54);
        } else {
          celPath(ctx, "M-6.8 -5.5 L6.8 -5.5 L6.5 -3.4 Q4.3 -4.8 2.8 -3.6 Q0.9 -5.1 -0.8 -3.7 Q-2.8 -5.1 -4.9 -3.8 L-6.5 -4.2 Z", P.base, 0.88);
        }
      } else if (style === "short") {
        const sw = num(swayX * 0.35);
        if (!hatTuck) {
          celPath(ctx,
            `M-7.8 -0.7 C-8.5 -4.9 -7.1 -9.0 -4.0 -10.7 L-3.2 -11.4 C-0.6 -11.8 1.5 -11.0 ${num(partX)} -9.9 ` +
            `C${num(partX + 1.7)} -10.8 6.0 -10.1 7.6 -7.4 C8.5 -4.9 8.1 -2.1 7.6 -0.5 ` +
            `L6.7 1.3 L6.2 -3.0 C4.9 -5.3 ${num(partX + 0.9)} -6.1 ${num(partX)} -6.1 ` +
            `C${num(partX - 1.7)} -4.6 ${num(-0.4 + Number(sw))} -3.5 ${num(-1.7 + Number(sw))} -3.2 ` +
            `L${num(-2.2 + Number(sw))} -4.5 C-3.6 -3.6 -4.7 -3.2 ${num(-5.7 + Number(sw))} -3.0 L-6.3 -4.0 L-6.8 1.3 Z`,
            P.base, 1.02);
          celPath(ctx, "M-5.1 -8.0 Q-1.1 -9.7 4.3 -8.0 L3.6 -6.6 Q-0.9 -8.0 -4.5 -6.7 Z", P.warmLight, 0);
          celStroke(ctx,
            `M${num(partX)} -9.7 Q${num(partX - 2.1)} -6.8 ${num(-1.7 + Number(sw))} -3.4 ` +
            `M-2.4 -10.2 Q-4.5 -7.4 -5.2 -3.4 M${num(partX + 0.8)} -9.1 Q5.2 -7.0 6.2 -3.3`,
            INK_HAIR, 0.56);
        } else {
          celPath(ctx,
            `M-7.0 -5.5 L7.0 -5.5 L6.6 -0.5 L6.0 -3.2 Q4.1 -5.1 ${num(partX)} -5.7 ` +
            `Q-0.6 -4.2 -1.7 -3.2 L-2.2 -4.5 Q-4.3 -3.6 -5.6 -3.0 L-6.6 -0.4 Z`,
            P.base, 0.92);
        }
      } else if (style === "side-part") {
        const sw = num(swayX * 0.4);
        const heavyL = female ? -9.1 : -8.3;
        const heavyBot = female ? 4.1 : 1.5;
        if (!hatTuck) {
          celPath(ctx,
            `M${num(heavyL)} ${num(heavyBot - 2.8)} C${num(heavyL - 0.7)} -5.9 -6.6 -11.4 -1.1 -11.8 ` +
            `C1.1 -11.8 2.2 -10.6 3.0 -9.5 C5.2 -10.2 7.6 -8.2 7.8 -4.6 L7.4 -0.7 L6.5 0.9 L6.1 -3.2 ` +
            `Q4.7 -5.7 2.8 -6.6 C0.8 -4.6 -2.4 -3.1 ${num(-5.6 + Number(sw))} -1.7 ` +
            `Q${num(-6.4 + Number(sw))} ${num(heavyBot - 1.1)} ${num(-6.9 + Number(sw))} ${num(heavyBot)} ` +
            `Q${num(heavyL + 0.4)} ${num(heavyBot - 0.6)} ${num(heavyL)} ${num(heavyBot - 2.8)} Z`,
            P.base, 1.02);
          celPath(ctx, "M-5.8 -7.8 Q-1.5 -10.1 2.2 -8.4 L1.5 -6.9 Q-1.7 -8.4 -5.2 -6.4 Z", P.warmLight, 0);
          celStroke(ctx,
            `M2.9 -9.4 L2.7 -6.6 M2.2 -8.4 C-0.6 -6.3 -3.6 -4.6 ${num(-6.2 + Number(sw))} -1.1 ` +
            `M-1.1 -10.4 C-4.1 -8.2 -6.4 -5.1 ${num(-7.3 + Number(sw))} ${num(heavyBot - 0.9)}`,
            INK_HAIR, 0.58);
        } else {
          celPath(ctx,
            `M${num(heavyL + 0.6)} -5.5 L7.0 -5.5 L6.6 -0.5 L6.0 -3.2 Q4.2 -5.1 2.6 -5.7 ` +
            `Q-1.5 -3.8 -5.8 -1.7 L-6.7 ${num(heavyBot - 0.5)} Q${num(heavyL + 0.6)} ${num(heavyBot - 1.5)} ${num(heavyL + 0.6)} -5.5 Z`,
            P.base, 0.92);
        }
      } else if (style === "curly" || style === "long-curly") {
        if (!hatTuck) {
          celPath(ctx,
            "M-8.2 1.1 Q-9.8 -0.6 -8.8 -3.0 Q-10.1 -5.9 -8.2 -8.2 Q-8.8 -10.8 -5.6 -11.2 " +
            "Q-3.8 -13.1 -0.8 -11.5 Q2.1 -13.3 4.7 -11.0 Q8.1 -11.0 8.2 -8.0 " +
            "Q10.1 -5.5 8.6 -2.8 Q9.8 -0.4 8.2 1.1 L6.9 1.5 L6.4 -2.7 " +
            "Q5.1 -2.1 3.9 -4.0 Q2.2 -2.4 0.8 -4.6 Q-0.8 -2.4 -2.4 -4.4 Q-4.1 -2.2 -5.8 -3.8 L-6.5 -2.3 L-6.9 1.5 Z",
            P.base, 1.02);
          celStroke(ctx, "M-5.4 -8.4 Q-3.0 -10.1 -0.9 -8.4 M0.9 -8.9 Q3.4 -10.4 5.4 -8.4", P.warmLight, 0.82);
          celStroke(ctx,
            "M-4.5 -8.0 Q-2.4 -6.3 -4.1 -4.2 M0.2 -9.1 Q2.1 -7.0 0.0 -4.8 M4.5 -7.8 Q6.2 -5.7 4.1 -3.6 " +
            "M-7.7 -4.2 Q-6.4 -2.8 -7.5 -1.1 M7.5 -4.2 Q6.4 -2.8 7.3 -1.1",
            INK_HAIR, 0.58);
        } else {
          celPath(ctx,
            "M-7.5 -5.5 L7.5 -5.5 L7.0 0.7 L6.2 -2.7 Q4.7 -2.1 3.6 -4.0 Q2.1 -2.5 0.8 -4.6 Q-0.8 -2.5 -2.2 -4.4 Q-3.9 -2.3 -5.8 -3.8 L-7.0 0.7 Z",
            P.base, 0.92);
        }
      } else if (style === "coils") {
        if (!hatTuck) {
          const rX = female ? 10.9 : 10.5;
          celPath(ctx,
            `M-7.5 0.5 Q-9.2 -1.3 ${num(-rX * 0.94)} -4.0 Q${num(-rX - 1.0)} -7.8 ${num(-rX * 0.76)} -10.8 ` +
            `Q${num(-rX * 0.48)} -13.9 -1.9 -13.1 Q0 -14.4 2.1 -13.1 Q${num(rX * 0.48)} -13.9 ${num(rX * 0.76)} -10.8 ` +
            `Q${num(rX + 1.0)} -7.8 ${num(rX * 0.94)} -4.0 Q9.2 -1.3 7.5 0.5 L6.6 -2.3 ` +
            `Q5.1 -4.4 3.2 -4.9 Q1.5 -4.3 0 -5.1 Q-1.5 -4.3 -3.2 -4.9 Q-5.1 -4.4 -6.6 -2.3 Z`,
            P.base, 1.06);
          celStroke(ctx,
            "M-6.0 -8.9 Q-4.9 -10.1 -3.8 -8.7 M-1.7 -10.8 Q-0.6 -12.0 0.6 -10.6 M3.0 -10.1 Q4.1 -11.2 5.2 -9.9 " +
            "M-3.9 -6.5 Q-2.8 -7.6 -1.7 -6.3 M1.5 -6.8 Q2.6 -8.0 3.8 -6.6",
            INK_HAIR, 0.54);
          celStroke(ctx, "M-4.9 -10.8 Q0 -12.3 4.9 -10.8", P.warmLight, 0.78);
        } else {
          celPath(ctx, "M-7.7 -5.5 L7.7 -5.5 Q8.2 -2.7 7.2 0.5 L6.5 -2.5 Q3.2 -4.8 0 -4.9 Q-3.2 -4.8 -6.5 -2.5 L-7.2 0.5 Q-8.2 -2.7 -7.7 -5.5 Z", P.base, 0.92);
        }
      } else if (style === "tied-back") {
        if (!hatTuck) {
          celPath(ctx,
            `M-7.6 -1.0 C-8.0 -6.3 -5.2 -10.2 0 -10.4 C5.2 -10.2 8.0 -6.3 7.6 -1.0 ` +
            `L6.7 0.7 L6.3 -3.2 Q4.3 -6.3 ${num(fx * 0.25)} -6.6 Q-4.3 -6.3 -6.3 -3.2 L-6.7 0.7 Z`,
            P.base, 1.0);
          celPath(ctx, "M-4.3 -8.0 Q0 -9.3 4.3 -8.0 L3.6 -6.8 Q0 -8.0 -3.6 -6.8 Z", P.warmLight, 0);
          celStroke(ctx, "M-3.4 -6.5 Q-4.9 -8.0 -6.4 -7.2 M0 -6.6 L0 -9.9 M3.4 -6.5 Q4.9 -8.0 6.4 -7.2", INK_HAIR, 0.52);
        } else {
          celPath(ctx, "M-7.0 -5.5 L7.0 -5.5 L6.7 0.5 L6.1 -3.4 Q0 -5.9 -6.1 -3.4 L-6.7 0.5 Z", P.base, 0.88);
        }
      } else {
        // `long`, `wavy`, `bun`, `braid`: natural parted feather waves framing upper temples & tucking behind ears!
        const pOff = clamp(partX * 0.55, -2.4, 2.4);
        const waveBump = style === "wavy" ? 0.75 : 0.2;
        if (!hatTuck) {
          celPath(ctx,
            `M${num(-7.8 - waveBump)} -0.5 C${num(-8.6 - waveBump)} -6.1 -5.6 -10.4 ${num(pOff - 0.8)} -10.6 ` +
            `L${num(pOff)} -9.8 L${num(pOff + 0.8)} -10.5 C5.6 -10.3 ${num(8.6 + waveBump)} -6.1 ${num(7.8 + waveBump)} -0.5 ` +
            `L6.8 1.2 L6.3 -3.0 C4.9 -5.0 2.2 -6.1 ${num(pOff)} -6.8 ` +
            `C-1.9 -5.9 -4.7 -4.8 -6.3 -3.0 L-6.8 1.2 Z`,
            P.base, 1.02);
          celPath(ctx, `M-4.9 -7.8 Q${num(pOff)} -9.3 4.9 -7.8 L4.1 -6.5 Q${num(pOff)} -7.8 -4.1 -6.5 Z`, P.warmLight, 0);
          if (style === "braid") {
            celStroke(ctx,
              `M${num(pOff - 0.4)} -9.1 Q-4.1 -7.8 -6.6 -5.1 M${num(pOff - 1.1)} -7.2 Q-4.7 -5.9 -7.0 -3.0 ` +
              `M${num(pOff + 0.4)} -9.1 Q4.1 -7.8 6.6 -5.1 M${num(pOff + 1.1)} -7.2 Q4.7 -5.9 7.0 -3.0`,
              INK_HAIR, 0.56);
          } else {
            celStroke(ctx,
              `M${num(pOff)} -9.8 L${num(pOff)} -6.8 M${num(pOff - 0.8)} -8.4 Q-4.3 -6.6 -6.5 -2.7 M${num(pOff + 0.8)} -8.4 Q4.3 -6.6 6.5 -2.7`,
              INK_HAIR, 0.54);
          }
        } else {
          celPath(ctx,
            `M-7.2 -5.5 L7.2 -5.5 L6.8 0.9 L6.2 -3.0 Q3.0 -5.3 ${num(pOff)} -5.9 Q-3.0 -5.3 -6.2 -3.0 L-6.8 0.9 Z`,
            P.base, 0.90);
        }
      }
    }
  }

  // Wayfarer Felt Hat Crown, Pinched Crease, Leather Hatband, Brass Clasp & Dimensional Brim
  if (hatTuck) {
    celPath(ctx,
      "M-8.0 -5.9 L-6.6 -13.6 Q-4.5 -16.1 -1.1 -15.1 Q0 -14.5 1.3 -15.1 Q4.7 -16.1 6.6 -13.6 L8.0 -5.9 Q0 -4.4 -8.0 -5.9 Z",
      "#7a624b", 1.05);
    celPath(ctx, "M1.5 -15.1 Q4.9 -15.9 6.6 -13.6 L8.0 -5.9 Q4.1 -5.1 1.1 -5.3 Q2.8 -10.1 1.5 -15.1 Z", "#5e4a38", 0);
    celStroke(ctx, "M-4.5 -13.6 Q0 -12.2 4.5 -13.6", "#967b61", 0.75);
    celPath(ctx, "M-7.9 -7.8 Q0 -6.3 7.9 -7.8 L8.1 -5.9 Q0 -4.4 -8.1 -5.9 Z", "#4c3a2d", 0.70);
    celPath(ctx, `M${num(dir * 3.7 - 0.85)} -7.5 L${num(dir * 3.7 + 0.85)} -7.5 L${num(dir * 3.7 + 0.85)} -5.8 L${num(dir * 3.7 - 0.85)} -5.8 Z`, BRASS, 0.50);
    const brimTilt = num(sinA * 1.3);
    celPath(ctx,
      `M-13.4 -5.2 C-9.1 -7.2 9.1 -7.2 13.4 -5.2 C11.2 ${num(-3.2 - sinA * 0.2)} ${brimTilt} -2.9 -13.4 -5.2 Z`,
      "#8b7057", 1.02);
  }

  ctx.restore();
}
