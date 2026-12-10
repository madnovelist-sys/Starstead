// Realistic 2D Animated-Drama Colonist Renderer for Starstead (Alpha 53+).
// Combines a true 3D-to-2D isometric biomechanical skeleton (`colonist_motion_2d.js`) with
// 4-value painterly gouache cel shading, fine tapered dark-umber linework (#342019), anatomical
// muscle/cloth contours, 3D-projected craniofacial structure & centered low-cheek beards,
// and full 14-hairstyle + slider customization.

import { shade } from "./colors.js";
import { faceOption } from "./face_options.js";
import { buildColonistRig, isometricDirection } from "./colonist_motion_2d.js";
import {
  LAYER_ORDER_2D,
  colonistAssetsReady,
  drawIllustratedColonist2D,
  loadColonistAssets2D,
  onColonistAssetsReady,
} from "./colonist_assets_2d.js";

export { LAYER_ORDER_2D, colonistAssetsReady, isometricDirection, loadColonistAssets2D, onColonistAssetsReady };
loadColonistAssets2D();
import {
  INK_HAIR,
  celPath,
  celStroke,
  closedSplinePath,
  drawBackHair2D,
  drawCrownAndFrontHair2D,
  drawFacialHair2D,
  drawGlasses2D,
  openSplinePath,
  rgbaOf,
} from "./colonist_hair_2d.js";

export const CEL_HEIGHT = 124;
export const COLONIST_HEIGHT = 73;

const TAU = Math.PI * 2;
const INK = INK_HAIR; // "#342019" fine dark-umber animation ink

const num = (v) => Number(v.toFixed(2));
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

export function walkFrame(phase = 0) {
  return Math.floor(((phase % TAU + TAU) % TAU) * 8 / TAU);
}

export function facingFrame(angle) {
  const step = Math.round(angle * 8 / TAU);
  return ((step % 8) + 8) % 8;
}

function linearGrad(ctx, x0, y0, x1, y1, stops, fallback) {
  const g = typeof ctx.createLinearGradient === "function" ? ctx.createLinearGradient(x0, y0, x1, y1) : null;
  if (!g || typeof g.addColorStop !== "function") return fallback;
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

function radialGrad(ctx, x0, y0, r0, x1, y1, r1, stops, fallback) {
  const g = typeof ctx.createRadialGradient === "function" ? ctx.createRadialGradient(x0, y0, r0, x1, y1, r1) : null;
  if (!g || typeof g.addColorStop !== "function") return fallback;
  for (const [t, c] of stops) g.addColorStop(t, c);
  return g;
}

function computeFaceLife(time, moving, act) {
  if (!time || time <= 0) return { blink: 0, gazeX: 0, gazeY: 0 };
  const bCycle = time % 4.3;
  let blink = 0;
  if (bCycle > 4.02 && bCycle < 4.20) {
    blink = Math.sin(((bCycle - 4.02) / 0.18) * Math.PI);
  }
  let gazeX = 0, gazeY = 0;
  if (!moving && !act) {
    const slot = Math.floor(time / 2.5) % 5;
    gazeX = [0, 0.18, 0, -0.15, 0.10][slot];
    gazeY = [0, -0.04, 0, 0.04, -0.03][slot];
  }
  return { blink, gazeX, gazeY };
}

/**
 * Draw an anatomical sculpted 2-segment limb (Leg with quad/knee/calf taper, or Arm with deltoid/elbow/forearm taper)
 * with 3-value painterly shading (lit edge, local midtone, core shadow) and joint cloth creases.
 */
function drawAnatomicalLimb(ctx, p0, p1, p2, prof, palette, opts = {}) {
  const d1x = p1.x - p0.x, d1y = p1.y - p0.y, L1 = Math.hypot(d1x, d1y) || 1;
  const u1x = d1x / L1, u1y = d1y / L1;
  const n1x = -u1y, n1y = u1x; // perpendicular

  const d2x = p2.x - p1.x, d2y = p2.y - p1.y, L2 = Math.hypot(d2x, d2y) || 1;
  const u2x = d2x / L2, u2y = d2y / L2;
  const n2x = -u2y, n2y = u2x;

  let jnx = (n1x + n2x) * 0.5, jny = (n1y + n2y) * 0.5;
  const jL = Math.hypot(jnx, jny) || 1;
  jnx /= jL; jny /= jL;

  const { w0, wMid1L, wMid1R, w1, wMid2L, wMid2R, w2 } = prof;

  // Multi-station anatomical muscle/cloth silhouette points around the limb
  const pts = [
    { x: p0.x + n1x * w0, y: p0.y + n1y * w0 },
    { x: lerp(p0.x, p1.x, 0.48) + n1x * wMid1L, y: lerp(p0.y, p1.y, 0.48) + n1y * wMid1L },
    { x: p1.x + jnx * w1, y: p1.y + jny * w1 },
    { x: lerp(p1.x, p2.x, 0.36) + n2x * wMid2L, y: lerp(p1.y, p2.y, 0.36) + n2y * wMid2L },
    { x: p2.x + n2x * w2, y: p2.y + n2y * w2 },
    { x: p2.x + u2x * (opts.endCap ?? 0.6), y: p2.y + u2y * (opts.endCap ?? 0.6) },
    { x: p2.x - n2x * w2, y: p2.y - n2y * w2 },
    { x: lerp(p1.x, p2.x, 0.38) - n2x * wMid2R, y: lerp(p1.y, p2.y, 0.38) - n2y * wMid2R },
    { x: p1.x - jnx * w1, y: p1.y - jny * w1 },
    { x: lerp(p0.x, p1.x, 0.50) - n1x * wMid1R, y: lerp(p0.y, p1.y, 0.50) - n1y * wMid1R },
    { x: p0.x - n1x * w0, y: p0.y - n1y * w0 },
  ];

  celPath(ctx, closedSplinePath(pts, 0.20), palette.base, opts.lineW ?? 0.88);

  // Core shadow ribbon on the screen-right / underside away from upper-left key light
  const shadowSide = n1x < 0 ? 1 : -1;
  const sPts = shadowSide > 0
    ? [
        { x: p0.x + n1x * w0 * 0.18, y: p0.y + n1y * w0 * 0.18 },
        { x: p1.x + jnx * w1 * 0.15, y: p1.y + jny * w1 * 0.15 },
        { x: p2.x + n2x * w2 * 0.15, y: p2.y + n2y * w2 * 0.15 },
        pts[4], pts[3], pts[2], pts[1], pts[0],
      ]
    : [
        { x: p0.x - n1x * w0 * 0.18, y: p0.y - n1y * w0 * 0.18 },
        { x: p1.x - jnx * w1 * 0.15, y: p1.y - jny * w1 * 0.15 },
        { x: p2.x - n2x * w2 * 0.15, y: p2.y - n2y * w2 * 0.15 },
        pts[6], pts[7], pts[8], pts[9], pts[10],
      ];
  celPath(ctx, closedSplinePath(sPts, 0.18), palette.dark, 0);

  // Warm key-light rim strip along the upper-left lit edge
  if (palette.light) {
    const lPts = shadowSide > 0
      ? [pts[10], pts[9], pts[8], { x: p1.x - jnx * w1 * 0.45, y: p1.y - jny * w1 * 0.45 }, { x: p0.x - n1x * w0 * 0.45, y: p0.y - n1y * w0 * 0.45 }]
      : [pts[0], pts[1], pts[2], { x: p1.x + jnx * w1 * 0.45, y: p1.y + jny * w1 * 0.45 }, { x: p0.x + n1x * w0 * 0.45, y: p0.y + n1y * w0 * 0.45 }];
    celPath(ctx, closedSplinePath(lPts, 0.18), palette.light, 0);
  }

  // Realistic cloth tension folds at knee/elbow joint
  if (palette.crease) {
    celStroke(ctx,
      `M${num(p1.x - jnx * w1 * 0.62)} ${num(p1.y - jny * w1 * 0.4)} Q${num(p1.x)} ${num(p1.y + 0.7)} ${num(p1.x + jnx * w1 * 0.55)} ${num(p1.y + jny * w1 * 0.3)} ` +
      `M${num(p1.x - jnx * w1 * 0.35)} ${num(p1.y + 1.5)} L${num(p1.x + jnx * w1 * 0.48)} ${num(p1.y + 1.1)}`,
      palette.crease, 0.52);
  }
}

/** Draw a structured, chunky frontier work boot (`lace-up` or knee-high `riding`) from 3D boot landmarks. */
function drawFrontierBoot(ctx, leg, bootKind, bootBase, isFar) {
  const b = leg.boot;
  const col = isFar ? shade(bootBase, -0.20) : bootBase;
  const dark = shade(col, -0.26);
  const light = shade(col, 0.18);
  const soleCol = "#271b16";
  const topPt = bootKind === "riding" ? b.ridingTop : b.shaftTop;

  // Direction along shin to widen boot shaft cleanly
  const sdx = b.ankle.x - leg.knee.x, sdy = b.ankle.y - leg.knee.y;
  const sL = Math.hypot(sdx, sdy) || 1;
  const snx = -sdy / sL, sny = sdx / sL;
  const shaftW = bootKind === "riding" ? 3.55 : 3.25;

  // Facing direction of boot toe on screen
  const fdx = b.toeSole.x - b.heelSole.x;
  const faceSign = fdx >= 0 ? 1 : -1;
  const backN = -faceSign;

  const shaftBack = { x: topPt.x + backN * shaftW, y: topPt.y };
  const shaftFront = { x: topPt.x + faceSign * (shaftW * 0.92), y: topPt.y + 0.3 };
  const ankleBack = { x: b.heelBack.x + backN * 0.6, y: b.heelBack.y };

  // Main leather boot upper + vamp + structured rounded toe box
  const upperPts = [
    shaftBack,
    shaftFront,
    { x: b.instep.x + faceSign * 0.7, y: b.instep.y - 0.5 },
    { x: b.toeBox.x + faceSign * 0.5, y: b.toeBox.y - 0.4 },
    { x: b.toeSole.x + faceSign * 0.3, y: b.toeSole.y - 1.1 },
    { x: b.ballSole.x, y: b.ballSole.y - 1.0 },
    { x: b.archSole.x, y: b.archSole.y - 1.1 },
    { x: b.heelSole.x + backN * 0.3, y: b.heelSole.y - 1.2 },
    ankleBack,
  ];
  celPath(ctx, closedSplinePath(upperPts, 0.16), col, 0.90);

  // Heel & calf-side shadow plane
  const shPts = [
    shaftBack,
    { x: topPt.x, y: topPt.y + 0.2 },
    { x: b.ankle.x, y: b.ankle.y + 0.8 },
    { x: b.archSole.x, y: b.archSole.y - 1.0 },
    { x: b.heelSole.x + backN * 0.3, y: b.heelSole.y - 1.1 },
    ankleBack,
  ];
  celPath(ctx, closedSplinePath(shPts, 0.16), dark, 0);

  // Toe-box leather sheen highlight
  if (!isFar) {
    celStroke(ctx,
      `M${num(b.instep.x + faceSign * 0.3)} ${num(b.instep.y + 0.3)} Q${num(b.toeBox.x)} ${num(b.toeBox.y - 0.2)} ${num(b.toeSole.x - faceSign * 0.4)} ${num(b.toeSole.y - 1.4)}`,
      light, 0.68);
  }

  // Chunky lugged outsole + distinct heel block!
  const soleD =
    `M${num(b.heelSole.x + backN * 0.4)} ${num(b.heelSole.y - 1.3)} ` +
    `L${num(b.archSole.x)} ${num(b.archSole.y - 1.1)} ` +
    `L${num(b.ballSole.x)} ${num(b.ballSole.y - 1.0)} ` +
    `L${num(b.toeSole.x + faceSign * 0.35)} ${num(b.toeSole.y - 1.2)} ` +
    `L${num(b.toeSole.x + faceSign * 0.15)} ${num(b.toeSole.y + 0.35)} ` +
    `L${num(b.ballSole.x)} ${num(b.ballSole.y + 0.45)} ` +
    `L${num(b.archSole.x)} ${num(b.archSole.y - 0.15)} ` +
    `L${num(b.archSole.x + backN * 0.7)} ${num(b.heelSole.y + 0.45)} ` +
    `L${num(b.heelSole.x + backN * 0.35)} ${num(b.heelSole.y + 0.45)} Z`;
  celPath(ctx, soleD, soleCol, 0.55);

  if (!isFar) {
    if (bootKind === "riding") {
      // Folded knee-high cuff seam + ankle strap & brass buckle
      celStroke(ctx, `M${num(shaftBack.x + faceSign * 0.4)} ${num(shaftBack.y + 2.2)} L${num(shaftFront.x - faceSign * 0.3)} ${num(shaftFront.y + 2.2)}`, dark, 0.70);
      celStroke(ctx, `M${num(ankleBack.x)} ${num(b.ankle.y + 0.4)} L${num(b.instep.x + faceSign * 0.5)} ${num(b.instep.y + 0.2)}`, "#3e2920", 1.05);
      celPath(ctx, `M${num(b.ankle.x - 0.7)} ${num(b.ankle.y - 0.3)} L${num(b.ankle.x + 0.7)} ${num(b.ankle.y - 0.3)} L${num(b.ankle.x + 0.7)} ${num(b.ankle.y + 1.0)} L${num(b.ankle.x - 0.7)} ${num(b.ankle.y + 1.0)} Z`, "#caa464", 0.42);
    } else {
      // Crisscrossed tan boot laces up the tongue
      for (let k = 0; k < 3; k++) {
        const t = (k + 0.5) / 3.4;
        const lx = lerp(shaftFront.x, b.instep.x + faceSign * 0.5, t);
        const ly = lerp(shaftFront.y + 0.6, b.instep.y, t);
        celStroke(ctx, `M${num(lx - faceSign * 1.3)} ${num(ly - 0.2)} L${num(lx + faceSign * 0.3)} ${num(ly + 0.25)}`, "#cbb089", 0.62);
      }
    }
  }
}

/** Draw an articulated multi-plane 2D adult hand (metacarpal wedge, thumb, and curled fingers). */
function drawArticulatedHand(ctx, elbow, wrist, skinHex, isFar, buildScale) {
  const dx = wrist.x - elbow.x, dy = wrist.y - elbow.y;
  const ang = Math.atan2(dy, dx);
  const hCol = isFar ? shade(skinHex, -0.18) : skinHex;
  const hDark = shade(hCol, -0.22);
  const s = buildScale;

  ctx.save();
  ctx.translate(wrist.x, wrist.y);
  ctx.rotate(ang - Math.PI / 2);
  ctx.scale(s, s);
  // Sculpted metacarpal back-of-hand + curled fingers + thumb plane (not a round mitten!)
  celPath(ctx,
    "M-1.75 -0.6 L1.65 -0.6 L2.15 1.8 L1.75 3.95 L0.35 4.35 L-1.25 4.05 L-2.15 2.35 L-2.35 0.75 Z",
    hCol, 0.74);
  // Shadowed finger-curl plane & knuckle separation lines
  celPath(ctx, "M-1.25 2.55 L1.85 2.45 L1.70 3.95 L0.35 4.35 L-1.25 4.05 Z", hDark, 0);
  celStroke(ctx, "M-1.45 0.85 L-2.20 2.25 M0.35 2.35 L0.25 4.15 M1.10 2.30 L1.00 3.95", INK, 0.45);
  ctx.restore();
}

/**
 * Draw a single realistic narrow adult almond eye + upper lid crease + small veiled iris + sculpted brow!
 */
function drawRealisticEyeAndBrow(ctx, sideSign, projectHead, eyeY3D, opts) {
  const {
    female, iris, skinDark, browKind, browYOff, expr, blink,
    gazeX, gazeY, makeup, lines, sinH, eyeSlider,
  } = opts;

  const cx3 = sideSign * 2.68; // -2.68 left, +2.68 right
  const zEye = 5.32;
  const rx = (female ? 1.38 : 1.34) * eyeSlider;
  const ry = (female ? 0.56 : 0.48) * eyeSlider;

  const pIn  = projectHead(cx3 - sideSign * rx * 0.92, eyeY3D + 0.08, zEye - 0.10);
  const pTop = projectHead(cx3 + sideSign * rx * 0.08, eyeY3D - ry * 1.05, zEye + 0.14);
  const pOut = projectHead(cx3 + sideSign * rx * 1.02, eyeY3D + 0.03, zEye - 0.32);
  const pBot = projectHead(cx3 + sideSign * rx * 0.05, eyeY3D + ry * 0.92, zEye + 0.10);

  // Subtle orbital upper-lid socket shadow (or female eyeshadow pigment)
  const pCreaseIn  = projectHead(cx3 - sideSign * rx * 0.85, eyeY3D - ry * 1.15, zEye - 0.02);
  const pCreaseTop = projectHead(cx3, eyeY3D - ry * 1.78, zEye + 0.18);
  const pCreaseOut = projectHead(cx3 + sideSign * rx * 0.96, eyeY3D - ry * 0.85, zEye - 0.28);

  ctx.save();
  ctx.globalAlpha *= (female && makeup?.shadow) ? 0.44 : 0.22;
  celPath(ctx,
    closedSplinePath([pIn, pCreaseIn, pCreaseTop, pCreaseOut, pOut, pTop], 0.20),
    (female && makeup?.shadow) ? makeup.shadow : skinDark, 0);
  ctx.restore();

  if (blink > 0.65) {
    celStroke(ctx,
      `M${num(pIn.x)} ${num(pIn.y + 0.1)} Q${num(pBot.x)} ${num(pBot.y + 0.12)} ${num(pOut.x)} ${num(pOut.y + 0.06)}`,
      INK, female ? 0.90 : 0.80);
  } else {
    const openK = 1 - blink * 0.72;
    const smileSquint = expr === "bright" ? 0.22 : expr === "warm" ? 0.10 : 0;
    const botAdj = {
      x: pBot.x,
      y: lerp(pTop.y, pBot.y, openK * (1 - smileSquint)),
    };

    // Warm shadowed ivory sclera (never harsh pure white — gives instant realistic animated-drama depth!)
    celPath(ctx, closedSplinePath([pIn, pTop, pOut, botAdj], 0.18), "#efe7da", 0.34);

    // Realistic small iris veiled ~18% under the upper resting lid + dark pupil + tiny pinpoint catchlight!
    const ic = projectHead(cx3 + gazeX * 0.85, eyeY3D - 0.04 + gazeY * 0.7, zEye + 0.18);
    const visSpan = Math.hypot(pOut.x - pIn.x, pOut.y - pIn.y);
    const irx = clamp(visSpan * 0.23, 0.24, 0.56 * eyeSlider);
    const iry = Math.min(ry * 0.94 * openK, 0.54 * eyeSlider);
    const irisDark = shade(iris, -0.34);
    const irisLight = shade(iris, 0.24);

    celPath(ctx,
      `M${num(ic.x - irx)} ${num(ic.y)} A${num(irx)} ${num(iry)} 0 1 0 ${num(ic.x + irx)} ${num(ic.y)} ` +
      `A${num(irx)} ${num(iry)} 0 1 0 ${num(ic.x - irx)} ${num(ic.y)} Z`,
      iris, 0.30, irisDark);
    celPath(ctx,
      `M${num(ic.x - irx * 0.6)} ${num(ic.y + iry * 0.15)} Q${num(ic.x)} ${num(ic.y + iry * 0.82)} ${num(ic.x + irx * 0.6)} ${num(ic.y + iry * 0.15)} Z`,
      irisLight, 0);
    const prx = irx * 0.46, pry = iry * 0.48;
    celPath(ctx,
      `M${num(ic.x - prx)} ${num(ic.y)} A${num(prx)} ${num(pry)} 0 1 0 ${num(ic.x + prx)} ${num(ic.y)} ` +
      `A${num(prx)} ${num(pry)} 0 1 0 ${num(ic.x - prx)} ${num(ic.y)} Z`,
      "#1f1412", 0);
    // Crisp pinpoint catchlight
    const hlR = Math.max(0.14, irx * 0.25);
    celPath(ctx,
      `M${num(ic.x - irx * 0.38 - hlR)} ${num(ic.y - iry * 0.30)} A${num(hlR)} ${num(hlR)} 0 1 0 ${num(ic.x - irx * 0.38 + hlR)} ${num(ic.y - iry * 0.30)} ` +
      `A${num(hlR)} ${num(hlR)} 0 1 0 ${num(ic.x - irx * 0.38 - hlR)} ${num(ic.y - iry * 0.30)} Z`,
      "#fffdf8", 0);

    // Tapered dark upper lash fold & optional female winged liner
    const linerLv = female ? (makeup?.liner || 0) : 0;
    const lashW = (female ? 0.88 : 0.78) + (linerLv === 2 ? 0.24 : linerLv === 3 ? 0.22 : 0);
    const flick = (female ? 0.28 : 0.08) + (linerLv === 3 ? 0.44 : linerLv >= 1 ? 0.14 : 0);
    const outDirX = pOut.x >= pIn.x ? 1 : -1;
    celStroke(ctx,
      `M${num(pIn.x)} ${num(pIn.y)} Q${num(pTop.x)} ${num(pTop.y - 0.16)} ${num(pOut.x + outDirX * flick)} ${num(pOut.y - flick * 0.45)}`,
      "#231512", lashW);

    // Fine upper eyelid crease & subtle lower lid tear-trough hint
    celStroke(ctx,
      `M${num(pCreaseIn.x)} ${num(pCreaseIn.y)} Q${num(pCreaseTop.x)} ${num(pCreaseTop.y)} ${num(pCreaseOut.x)} ${num(pCreaseOut.y)}`,
      skinDark, 0.34);
    celStroke(ctx,
      `M${num(lerp(pIn.x, botAdj.x, 0.35))} ${num(botAdj.y + 0.15)} Q${num(botAdj.x)} ${num(botAdj.y + 0.28)} ${num(lerp(pOut.x, botAdj.x, 0.25))} ${num(pOut.y + 0.18)}`,
      skinDark, 0.34);
  }

  // Laugh / seasoned outer eye crinkles
  if (lines === "laugh" || lines === "seasoned") {
    const outDir = pOut.x >= pIn.x ? 1 : -1;
    celStroke(ctx,
      `M${num(pOut.x + outDir * 0.25)} ${num(pOut.y - 0.12)} l${num(outDir * 0.55)} -0.18 ` +
      `M${num(pOut.x + outDir * 0.25)} ${num(pOut.y + 0.15)} l${num(outDir * 0.52)} 0.20`,
      skinDark, 0.34);
  }

  // Sculpted 3D Eyebrow (`soft`, `straight`, `arched`, `angled`, `bushy`, `fine`)
  const exprBrow = expr === "bright" ? -0.30 : expr === "warm" ? -0.12 : expr === "focused" ? 0.28 : (expr === "wry" && sideSign > 0 ? -0.36 : 0);
  const by3 = eyeY3D - (female ? 1.58 : 1.44) - browYOff + exprBrow;
  const archH = browKind === "arched" ? 0.58 : browKind === "angled" ? 0.50 : browKind === "straight" ? 0.12 : 0.34;
  const thick = browKind === "bushy" ? 0.72 : browKind === "fine" ? 0.32 : (female ? 0.44 : 0.58);
  const innerTilt = expr === "focused" ? 0.28 : 0;
  const peakT = browKind === "angled" ? 0.36 : 0.14;

  const bInTop  = projectHead(cx3 - sideSign * rx * 0.94, by3 + innerTilt - thick * 0.45, zEye + 0.22);
  const bPkTop  = projectHead(cx3 + sideSign * rx * peakT, by3 - archH - thick * 0.52, zEye + 0.26);
  const bOutTip = projectHead(cx3 + sideSign * rx * 1.12, by3 + 0.22, zEye - 0.28);
  const bPkBot  = projectHead(cx3 + sideSign * rx * peakT, by3 - archH + thick * 0.48, zEye + 0.26);
  const bInBot  = projectHead(cx3 - sideSign * rx * 0.92, by3 + innerTilt + thick * 0.50, zEye + 0.22);

  celPath(ctx, closedSplinePath([bInTop, bPkTop, bOutTip, bPkBot, bInBot], 0.18), opts.browColor, 0.22, INK);
}

/**
 * Draw the realistic 3D-projected Head, Cranium, Cheekbones, Jaw, Ears, Eyes, Nose, Lips, Beards, Glasses & Front Hair.
 */
function drawRealisticHead2D(ctx, look, rig, hairState, life, pose = {}) {
  const { female } = rig;
  const skin = look.skin || "#e0b08a";
  const hair = look.hair || "#5a3a26";

  // All 11 face sliders (0..100, default 50)
  const faceW = (female ? 0.94 : 1.00) + ((look.face_width ?? 50) - 50) * 0.0028;
  const faceL = 1.0 + ((look.face_length ?? 50) - 50) * 0.0020;
  const jawSl = ((look.jaw ?? 50) - 50) / 50;
  const noseProj = ((look.nose ?? 50) - 50) / 50;
  const noseWid = ((look.nose_width ?? 50) - 50) / 50;
  const eyeSlider = 1.0 + ((look.eyes ?? 50) - 50) * 0.0026;
  const browYOff = ((look.brow_height ?? 50) - 50) * 0.015;
  const mouthShape = ((look.mouth_shape ?? 50) - 50) / 50;
  const lipThick = ((look.lip_thickness ?? 50) - 50) / 50;
  const earPos = ((look.ear_position ?? 50) - 50) * 0.014;
  const earShape = ((look.ear_shape ?? 50) - 50) / 50;
  const earScale = 1.0 + ((look.ear_size ?? 50) - 50) * 0.0035;

  const skinDeep = shade(skin, -0.27);
  const skinDark = shade(skin, -0.19);
  const skinMid = shade(skin, -0.10);
  const skinLight = shade(skin, 0.14);

  const hYaw = rig.angles.headYaw;
  const hPitch = rig.angles.headPitch;
  const sinH = Math.sin(hYaw), cosH = Math.cos(hYaw);
  const turn = Math.abs(sinH);
  const isBack = cosH < -0.28;
  const cP = Math.cos(hPitch + rig.camPitch * 0.45), sP = Math.sin(hPitch + rig.camPitch * 0.45);

  // Project a 3D head-local landmark `(lx, ly, lz)` (`ly` positive DOWNWARD: crown=-10, eyes=-1.15, chin=+7.4)
  // directly into head-centered 2D coordinates!
  const projectHead = (lx, ly, lz) => {
    const sx = lx * faceW;
    const sy = ly * faceL;
    const sz = lz;
    const xr = sx * cosH + sz * sinH;
    const zr = -sx * sinH + sz * cosH;
    const yr = sy * cP + zr * sP * 0.35;
    return { x: xr, y: yr, z: zr };
  };

  const preset = look.face_preset || "classic";
  const presetJawOff = preset === "broad" ? 0.52 : preset === "angular" ? 0.24 : preset === "soft" ? -0.22 : 0.0;
  const presetChinOff = preset === "angular" ? 0.34 : preset === "broad" ? -0.18 : preset === "soft" ? -0.28 : 0.0;
  const jawW3D = (female ? 5.05 : 5.65) + jawSl * 0.65 + presetJawOff;
  const chinY3D = (female ? 7.35 : 7.65) + presetChinOff;
  const eyeY3D = -1.15;
  const mouthY3D = 4.18;

  ctx.save();

  // Helper for anatomical 3D ear (`sideSign = -1` character right / screen-left at 0°, `+1` character left)
  const drawEar3D = (sideSign, behind) => {
    const anchor = projectHead(sideSign * (jawW3D + 0.95), -0.25 - earPos, -0.45);
    const outDir = anchor.x >= 0 ? 1 : -1;
    ctx.save();
    ctx.translate(anchor.x, anchor.y);
    ctx.scale(outDir * earScale * (behind ? 0.68 : 0.95), earScale);
    const tip = earShape * 0.42;
    celPath(ctx,
      `M-0.25 -2.15 C0.85 ${num(-2.65 - tip)} 1.95 ${num(-1.75 - tip * 0.3)} 1.78 0.15 ` +
      `C1.58 1.80 0.68 2.55 -0.25 2.05 Z`,
      behind ? skinMid : skin, 0.78);
    celPath(ctx, "M0.12 -1.35 Q1.12 -1.25 1.02 0.15 Q0.82 1.15 0.12 1.05 Z", skinDark, 0);
    celStroke(ctx, "M0.18 -1.15 Q0.92 -0.95 0.85 0.10 M0.05 0.25 Q0.48 0.35 0.38 0.88", INK, 0.44);
    ctx.restore();
  };

  if (isBack) {
    drawEar3D(-1, false);
    drawEar3D( 1, false);
    celPath(ctx,
      "M-7.2 -2.0 C-7.7 -7.1 -4.7 -9.9 0 -10.0 C4.7 -9.9 7.7 -7.1 7.2 -2.0 " +
      "C6.9 2.7 4.5 6.2 0 6.6 C-4.5 6.2 -6.9 2.7 -7.2 -2.0 Z",
      skinMid, 0.95);
    drawCrownAndFrontHair2D(ctx, { ...hairState, sinA: sinH, cosA: cosH, absTurn: turn, isBack: true });
    ctx.restore();
    return;
  }

  // Far ear (tucked behind leading cheek when only slightly turned)
  if (sinH > 0.08 && turn < 0.68) drawEar3D(1, true);
  else if (sinH < -0.08 && turn < 0.68) drawEar3D(-1, true);
  else if (Math.abs(sinH) <= 0.08) {
    drawEar3D(-1, false);
    drawEar3D( 1, false);
  }

  // Sculpted 3D Cranium + Zygomatic Cheekbone + Angular Mandible (`gonion`) + Chin Silhouette!
  const gonionY = female ? 3.85 : 4.35;
  const chinW = female ? 1.45 : 2.05 + jawSl * 0.32;

  // Build dynamic 3D-projected outer head contour that shows cheekbone & brow-socket indentation on the leading side
  // and clean angular mandible jaw corner on the ear side!
  const headContourPts = [
    projectHead(0, -10.0, -0.5),
    projectHead(4.6, -8.8, 1.2),
    projectHead(6.65, -4.4, 1.8),
    // Right brow/temple -> zygomatic cheekbone -> buccal taper -> jaw angle
    sinH < -0.18
      ? projectHead(5.65, -1.35, 3.8)   // leading orbital indentation
      : projectHead(6.85, -1.2, 1.4),
    sinH < -0.18
      ? projectHead(5.85, 0.65, 4.35)   // leading cheekbone prominence!
      : projectHead(jawW3D + 0.65, 1.4, 1.2),
    projectHead(jawW3D * 0.98, gonionY, 2.0),
    projectHead(chinW, chinY3D - 0.18, 5.25),
    projectHead(0, chinY3D + 0.08, 5.65),
    projectHead(-chinW, chinY3D - 0.18, 5.25),
    projectHead(-jawW3D * 0.98, gonionY, 2.0),
    sinH > 0.18
      ? projectHead(-5.85, 0.65, 4.35)  // leading cheekbone prominence!
      : projectHead(-(jawW3D + 0.65), 1.4, 1.2),
    sinH > 0.18
      ? projectHead(-5.65, -1.35, 3.8)  // leading orbital indentation
      : projectHead(-6.85, -1.2, 1.4),
    projectHead(-6.65, -4.4, 1.8),
    projectHead(-4.6, -8.8, 1.2),
  ];
  celPath(ctx, closedSplinePath(headContourPts, 0.19), skin, 0.96);

  // Painterly 3-Plane Facial Shading:
  // 1) Sub-malar cheek hollow & right-side jaw core shadow away from upper-left sunlight
  const shadowPts = [
    projectHead(6.5, -4.0, 1.8),
    projectHead(jawW3D * 0.98, gonionY, 2.0),
    projectHead(chinW, chinY3D - 0.15, 5.25),
    projectHead(0, chinY3D + 0.08, 5.65),
    projectHead(-chinW * 0.6, chinY3D - 0.35, 5.2),
    projectHead(jawW3D * 0.38, gonionY - 0.5, 4.3),
    projectHead(4.4, 0.8, 4.5),
  ];
  celPath(ctx, closedSplinePath(shadowPts, 0.20), skinMid, 0);

  // 2) Warm sunlit forehead & zygomatic cheekbone highlight planes!
  ctx.save();
  ctx.globalAlpha *= 0.55;
  const browLit = [
    projectHead(-3.6, -6.2, 4.1),
    projectHead( 1.2, -6.4, 4.4),
    projectHead( 0.8, -3.6, 5.1),
    projectHead(-3.8, -3.5, 4.6),
  ];
  celPath(ctx, closedSplinePath(browLit, 0.22), skinLight, 0);
  const cheekLitSide = sinH >= 0 ? -1 : -0.7;
  const cheekLit = [
    projectHead(cheekLitSide * 4.4, 0.1, 4.4),
    projectHead(cheekLitSide * 1.9, 0.4, 5.4),
    projectHead(cheekLitSide * 2.2, 1.8, 5.1),
    projectHead(cheekLitSide * 4.6, 1.5, 4.1),
  ];
  celPath(ctx, closedSplinePath(cheekLit, 0.22), skinLight, 0);
  ctx.restore();

  // 3) Subtle cheek hollow / blush warmth
  const option = faceOption(look);
  const blushCol = (female && option?.blush) ? option.blush : skinDark;
  ctx.save();
  ctx.globalAlpha *= (female && option?.blush) ? 0.28 : 0.12;
  for (const sgn of [-1, 1]) {
    if ((sgn > 0 && sinH > 0.78) || (sgn < 0 && sinH < -0.78)) continue;
    const bp = projectHead(sgn * 3.4, 1.35, 4.75);
    celPath(ctx, `M${num(bp.x - 1.3)} ${num(bp.y)} A1.3 0.68 0 1 0 ${num(bp.x + 1.3)} ${num(bp.y)} A1.3 0.68 0 1 0 ${num(bp.x - 1.3)} ${num(bp.y)} Z`, blushCol, 0);
  }
  ctx.restore();

  // Near ear (crisp in front of temple/jaw corner!)
  if (sinH > 0.08) drawEar3D(-1, false);
  else if (sinH < -0.08) drawEar3D(1, false);

  // Freckles (`cheeks` or `sunkissed`)
  if (look.freckles === "cheeks" || look.freckles === "sunkissed") {
    const fCol = shade(skin, -0.32);
    const coords = [
      [-3.2, 0.7, 4.9], [-2.4, 1.0, 5.2], [-1.6, 0.75, 5.5],
      [ 1.6, 0.75, 5.5], [ 2.4, 1.0, 5.2], [ 3.2, 0.7, 4.9],
      [-0.4, 0.45, 6.2], [ 0.4, 0.48, 6.2],
    ];
    if (look.freckles === "sunkissed") {
      coords.push([-3.9, 0.35, 4.5], [-2.8, 1.45, 5.0], [2.8, 1.45, 5.0], [3.9, 0.35, 4.5], [0, 0.1, 6.3]);
    }
    let fd = "";
    for (const [fx3, fy3, fz3] of coords) {
      const fp = projectHead(fx3, fy3, fz3);
      if (fp.z > 0.8) fd += `M${num(fp.x - 0.14)} ${num(fp.y)} a0.14 0.14 0 1 0 0.28 0 `;
    }
    celStroke(ctx, fd, fCol, 0.32);
  }

  // Non-mirrored 3D anatomical facial scars (`brow`, `cheek`, `chin`, `bridge`)
  if (look.scar && look.scar !== "none") {
    const scarMap = {
      brow:   [[ 2.1, -3.2, 5.2], [ 2.7, -1.5, 5.4]],
      cheek:  [[ 2.2,  0.4, 5.2], [ 3.7,  2.1, 4.7]],
      bridge: [[-0.9, -0.4, 6.0], [ 1.0,  0.3, 6.1]],
      chin:   [[-0.4,  5.6, 5.6], [ 0.7,  7.0, 5.5]],
    };
    const pts = scarMap[look.scar];
    if (pts) {
      const p0 = projectHead(...pts[0]);
      const p1 = projectHead(...pts[1]);
      if (p0.z > -0.4 || p1.z > -0.4) {
        celStroke(ctx, `M${num(p0.x)} ${num(p0.y)} L${num(p1.x)} ${num(p1.y)}`, shade(skin, -0.34), 0.42);
      }
    }
  }

  // ---------------- 3D SCULPTED NOSE ----------------
  const nBridge = projectHead(0, -1.25, 5.65);
  const nTip    = projectHead(0, 1.50 + noseProj * 0.28, 6.95 + noseProj * 0.55);
  const nBase   = projectHead(0, 2.02 + noseProj * 0.20, 6.18);
  const alarW   = 1.02 + noseWid * 0.28;
  const nAlarL  = projectHead(-alarW, 1.72, 5.88);
  const nAlarR  = projectHead( alarW, 1.72, 5.88);

  // Side-wall & under-tip warm cast shadow plane
  ctx.save();
  ctx.globalAlpha *= 0.52;
  celPath(ctx, closedSplinePath([nBridge, nTip, nAlarR, nBase], 0.14), skinDark, 0);
  celPath(ctx, closedSplinePath([nAlarL, nTip, nAlarR, { x: nBase.x, y: nBase.y + 0.42 }], 0.16), skinDeep, 0);
  ctx.restore();
  // Sunlit dorsal bridge plane
  celPath(ctx,
    closedSplinePath([
      projectHead(-0.28, -1.15, 5.72),
      projectHead( 0.16, -1.15, 5.72),
      projectHead( 0.18, 1.38 + noseProj * 0.25, 6.92 + noseProj * 0.52),
      projectHead(-0.32, 1.38 + noseProj * 0.25, 6.92 + noseProj * 0.52),
    ], 0.14),
    skinLight, 0);
  // Crisp broken ink contour on nose bridge, tip & visible nostril comma
  if (turn > 0.14) {
    const leadAlar = sinH >= 0 ? nAlarR : nAlarL;
    const trailAlar = sinH >= 0 ? nAlarL : nAlarR;
    celStroke(ctx,
      `M${num(nBridge.x)} ${num(nBridge.y + 0.25)} L${num(nTip.x)} ${num(nTip.y)} ` +
      `Q${num(nBase.x)} ${num(nBase.y + 0.18)} ${num(trailAlar.x)} ${num(trailAlar.y)}`,
      INK, 0.54);
    celStroke(ctx, `M${num(lerp(nBase.x, trailAlar.x, 0.45))} ${num(nBase.y - 0.06)} L${num(lerp(nBase.x, trailAlar.x, 0.80))} ${num(trailAlar.y + 0.05)}`, INK, 0.58);
    void leadAlar;
  } else {
    celStroke(ctx,
      `M${num(nAlarL.x)} ${num(nAlarL.y)} Q${num(nBase.x)} ${num(nBase.y + 0.25)} ${num(nAlarR.x)} ${num(nAlarR.y)}`,
      INK, 0.52);
  }

  // ---------------- REALISTIC NARROW ALMOND EYES & BROWS ----------------
  const browColor = shade(hair, -0.14);
  const eyeOpts = {
    female,
    iris: look.iris || "#6a4a30",
    skinDark,
    browKind: look.brows || (female ? "soft" : "straight"),
    browYOff,
    expr: pose.expressionOverride || look.expression || "calm",
    blink: life.blink,
    gazeX: life.gazeX,
    gazeY: life.gazeY,
    makeup: female ? option : null,
    lines: look.lines || "none",
    sinH,
    eyeSlider,
    browColor,
  };
  if (sinH >= 0) {
    if (sinH < 0.86) drawRealisticEyeAndBrow(ctx, 1, projectHead, eyeY3D, eyeOpts);
    drawRealisticEyeAndBrow(ctx, -1, projectHead, eyeY3D, eyeOpts);
  } else {
    if (sinH > -0.86) drawRealisticEyeAndBrow(ctx, -1, projectHead, eyeY3D, eyeOpts);
    drawRealisticEyeAndBrow(ctx, 1, projectHead, eyeY3D, eyeOpts);
  }

  // Character Lines (`laugh` / `seasoned`)
  if (look.lines === "seasoned") {
    const fL = projectHead(-1.9, -4.1 - browYOff, 5.2);
    const fC = projectHead( 0.0, -4.3 - browYOff, 5.4);
    const fR = projectHead( 1.9, -4.1 - browYOff, 5.2);
    celStroke(ctx, `M${num(fL.x)} ${num(fL.y)} Q${num(fC.x)} ${num(fC.y)} ${num(fR.x)} ${num(fR.y)}`, skinDark, 0.34);
  }
  if (look.lines === "laugh" || look.lines === "seasoned") {
    for (const sgn of [-1, 1]) {
      const n0 = projectHead(sgn * 1.55, 2.15, 5.8);
      const n1 = projectHead(sgn * 2.35, 3.55, 5.6);
      const n2 = projectHead(sgn * 2.15, 4.55, 5.5);
      if (n1.z > 0.6) celStroke(ctx, openSplinePath([n0, n1, n2], 0.22), skinDark, 0.36);
    }
  }

  // ---------------- TWO-PLANE REALISTIC LIPS & EXPRESSIONS ----------------
  const expr = pose.expressionOverride || look.expression || "calm";
  const mw3 = female ? 1.82 : 1.98;
  const baseLift = expr === "bright" ? 0.56 : expr === "warm" ? 0.32 : expr === "wry" ? 0.24 : expr === "focused" ? 0.03 : 0.14;
  const liftL = clamp(baseLift + mouthShape * 0.22 - (expr === "wry" ? 0.20 : 0), -0.02, 0.85);
  const liftR = clamp(baseLift + mouthShape * 0.22 + (expr === "wry" ? 0.32 : 0), -0.02, 0.88);
  const lipH = (female ? 0.58 : 0.44) * (1 + lipThick * 0.38);
  const paintedLip = female && option?.lip ? option.lip : null;
  const upperCol = paintedLip ? shade(paintedLip, -0.14) : shade(skin, -0.24);
  const lowerCol = paintedLip ? paintedLip : shade(skin, -0.13);
  const hasMustache = !female && (option?.beard || 0) >= 2;

  const mCornerL = projectHead(-mw3, mouthY3D - liftL * 0.48, 5.85);
  const mCenter  = projectHead( 0.0, mouthY3D + 0.06, 6.22);
  const mCornerR = projectHead( mw3, mouthY3D - liftR * 0.48, 5.85);

  if (expr === "bright") {
    const mBot = projectHead(0, mouthY3D + 1.15 + lipH * 0.35, 6.08);
    if (paintedLip || female) {
      const lipWrap = projectHead(0, mouthY3D + 1.55 + lipH * 0.5, 6.02);
      celPath(ctx, closedSplinePath([mCornerL, mCenter, mCornerR, lipWrap], 0.18), lowerCol, 0);
    }
    celPath(ctx, closedSplinePath([mCornerL, mCenter, mCornerR, mBot], 0.16), "#faf4e8", 0.54);
  } else {
    if (!hasMustache) {
      // Shaded upper lip Cupid's bow plane
      const cupL = projectHead(-mw3 * 0.32, mouthY3D - lipH * 0.82, 6.18);
      const cupC = projectHead( 0.00,       mouthY3D - lipH * 0.56, 6.22);
      const cupR = projectHead( mw3 * 0.32, mouthY3D - lipH * 0.82, 6.18);
      ctx.save();
      ctx.globalAlpha *= paintedLip ? 0.86 : (female ? 0.62 : 0.46);
      celPath(ctx, closedSplinePath([mCornerL, cupL, cupC, cupR, mCornerR, mCenter], 0.15), upperCol, 0);
      // Warm lower lip cushion
      const lowL = projectHead(-mw3 * 0.55, mouthY3D + lipH * 0.88, 6.10);
      const lowC = projectHead( 0.00,       mouthY3D + lipH * 1.08, 6.18);
      const lowR = projectHead( mw3 * 0.55, mouthY3D + lipH * 0.88, 6.10);
      ctx.globalAlpha *= 0.88;
      celPath(ctx, closedSplinePath([mCornerL, mCenter, mCornerR, lowR, lowC, lowL], 0.18), lowerCol, 0);
      ctx.restore();
    }
    // Fine mouth-parting line
    celStroke(ctx, openSplinePath([mCornerL, mCenter, mCornerR], 0.20), INK, 0.56);

    // Mentolabial shadow pocket under lower lip (when not covered by beard soul patch)
    if ((option?.beard || 0) < 3) {
      const cShL = projectHead(-0.72, mouthY3D + lipH + 0.45, 5.95);
      const cShC = projectHead( 0.00, mouthY3D + lipH + 0.62, 6.02);
      const cShR = projectHead( 0.72, mouthY3D + lipH + 0.45, 5.95);
      celStroke(ctx, openSplinePath([cShL, cShC, cShR], 0.20), skinDark, 0.42);
    }
  }

  const faceMetrics = {
    projectHead,
    jawW3D,
    chinY3D,
    mouthY3D,
    eyeY3D,
    sinH,
    turn,
  };

  // ---------------- 3D-PROJECTED CENTERED BEARDS & MUSTACHES ----------------
  if (!female && option?.beard) {
    drawFacialHair2D(ctx, { ...hairState, sinA: sinH, cosA: cosH, absTurn: turn, isBack: false, beardKind: option.beard }, faceMetrics);
  }

  // ---------------- 3D-PROJECTED EYEGLASSES ----------------
  if (look.glasses && look.glasses !== "none") {
    drawGlasses2D(ctx, look.glasses, faceMetrics, { ...hairState, sinA: sinH, cosA: cosH, absTurn: turn, isBack: false });
  }

  // ---------------- CROWN HAIR, FORELOCKS & WAYFARER HAT ----------------
  drawCrownAndFrontHair2D(ctx, { ...hairState, angle: hYaw, sinA: sinH, cosA: cosH, absTurn: turn, isBack: false });

  ctx.restore();
}

/**
 * Draw the tailored 3D-projected Pelvis, Leather Utility Belt, Neck & Layered Frontier Torso
 * (`field-jacket`, `work-vest`, `overshirt`) + `Starlight Scarf`.
 */
function drawTorsoAndClothing(ctx, look, rig, trailBack) {
  const { female, dims, spinePt, project3D } = rig;
  const skin = look.skin || "#e0b08a";
  const jacket = look.jacket || "#c9764a";
  const jacketDark = shade(jacket, -0.24);
  const jacketDeep = shade(jacket, -0.36);
  const jacketLight = shade(jacket, 0.16);
  const topKind = look.top || "field-jacket";
  const isVest = topKind === "work-vest";
  const isOvershirt = topKind === "overshirt";
  const shirtCream = "#e7dac3";
  const shirtShadow = shade(shirtCream, -0.18);

  const trouserKind = look.trousers || "work";
  const pants = trouserKind === "patched" ? "#656459" : trouserKind === "trail" ? "#847058" : "#4d5c64";
  const pantsDark = shade(pants, -0.24);

  const cosT = Math.cos(rig.angles.torsoYaw);
  const sinT = Math.sin(rig.angles.torsoYaw);
  const isBack = cosT < -0.26;
  const sp = (lx, ly, lz) => project3D(spinePt(lx, ly, lz));

  // 1. Sculpted 3D Neck Cylinder, Sternocleidomastoid Tendon & Cast Chin Shadow
  const nW = female ? 2.75 : 3.45;
  const nBaseL = sp(-nW * 1.08, 36.2, -0.2);
  const nBaseC = sp(0, 35.2, 2.2);
  const nBaseR = sp( nW * 1.08, 36.2, -0.2);
  const nTopR  = sp( nW * 0.96, 46.2, 0.4);
  const nTopL  = sp(-nW * 0.96, 46.2, 0.4);
  celPath(ctx, closedSplinePath([nTopL, nTopR, nBaseR, nBaseC, nBaseL], 0.15), shade(skin, -0.09), 0.82);
  // Deep cast shadow under jaw/chin!
  const nMidR = sp( nW, 41.8, 0.5);
  const nMidC = sp( 0,  40.8, 1.6);
  const nMidL = sp(-nW, 42.2, 0.5);
  celPath(ctx, closedSplinePath([nTopL, nTopR, nMidR, nMidC, nMidL], 0.16), shade(skin, -0.28), 0);

  // 2. Pelvis / Trouser Seat Block + Leather Frontier Utility Belt & Brass Buckle!
  const pw = dims.pelvisOuterW;
  const ww = dims.waistHalfW;
  const pelPts = [
    sp(-ww * 1.02, 11.5,  3.2 * (isBack ? -1 : 1)),
    sp( ww * 1.02, 11.5,  3.2 * (isBack ? -1 : 1)),
    sp( pw * 1.04,  2.2,  0.4),
    sp( pw * 0.55, -2.6,  0.0),
    sp( 0,         -3.2,  0.4),
    sp(-pw * 0.55, -2.6,  0.0),
    sp(-pw * 1.04,  2.2,  0.4),
  ];
  celPath(ctx, closedSplinePath(pelPts, 0.18), pants, 0.90);
  // Trouser fly / center back seam
  const flyTop = sp(0, 9.8, isBack ? -3.6 : 3.8);
  const flyBot = sp(0, -1.8, isBack ? -2.2 : 2.2);
  celStroke(ctx, `M${num(flyTop.x)} ${num(flyTop.y)} L${num(flyBot.x)} ${num(flyBot.y)}`, pantsDark, 0.62);

  // Leather utility belt wrapping around waist (`y = 9.6..12.2`)
  const bRing = [
    sp(-ww * 1.06, 12.2, 0.2),
    sp( 0,         12.0, isBack ? -4.1 : 4.3),
    sp( ww * 1.06, 12.2, 0.2),
    sp( ww * 1.08,  9.5, 0.2),
    sp( 0,          9.3, isBack ? -4.2 : 4.4),
    sp(-ww * 1.08,  9.5, 0.2),
  ];
  celPath(ctx, closedSplinePath(bRing, 0.16), "#4a3325", 0.72);
  if (!isBack) {
    const bkL = sp(-1.25, 12.1, 4.45), bkR = sp(1.25, 12.1, 4.45);
    const bkBL = sp(-1.25, 9.4, 4.45), bkBR = sp(1.25, 9.4, 4.45);
    celPath(ctx, closedSplinePath([bkL, bkR, bkBR, bkBL], 0.08), "#cfa764", 0.48);
  }
  // Small leather hip utility pouch on character's right hip (`x = +ww`, visible when right hip faces camera)
  const pouchC = sp(ww * 1.06, 8.8, 1.2);
  if (pouchC.z > -1.0) {
    celPath(ctx,
      `M${num(pouchC.x - 1.8)} ${num(pouchC.y - 2.3)} L${num(pouchC.x + 1.8)} ${num(pouchC.y - 2.1)} ` +
      `L${num(pouchC.x + 1.6)} ${num(pouchC.y + 2.5)} L${num(pouchC.x - 1.7)} ${num(pouchC.y + 2.3)} Z`,
      "#5c3e2c", 0.65);
    celStroke(ctx, `M${num(pouchC.x - 1.6)} ${num(pouchC.y - 0.6)} L${num(pouchC.x + 1.5)} ${num(pouchC.y - 0.4)}`, "#cfa764", 0.55);
  }

  // 3. Upper Torso Base Shirt / Fitted Henley (visible at neckline and down the open front of Jacket / Overshirt!)
  const sw = dims.shoulderHalfW;
  const cw = dims.chestHalfW;
  const bustZ = (!isBack && female) ? 2.35 : 0.65;

  if (!isBack) {
    // Fitted oatmeal-cream frontier henley/undershirt beneath open jacket/overshirt or V-neck vest
    const uPts = [
      sp(-nW - 1.2, 36.2, 1.2),
      sp( nW + 1.2, 36.2, 1.2),
      sp( cw * 0.62, 26.0, 4.0 + bustZ),
      sp( ww * 0.58, 12.0, 4.1),
      sp(-ww * 0.58, 12.0, 4.1),
      sp(-cw * 0.62, 26.0, 4.0 + bustZ),
    ];
    celPath(ctx, closedSplinePath(uPts, 0.18), shirtCream, 0.68);
    // Natural female bust shading on the fitted undershirt when wearing open overshirt or open field-jacket
    if (female) {
      const bShL = sp(-cw * 0.46, 23.2, 4.1 + bustZ * 0.8);
      const bShC = sp( 0.0,       23.6, 4.3 + bustZ * 0.9);
      const bShR = sp( cw * 0.46, 23.2, 4.1 + bustZ * 0.8);
      celStroke(ctx, openSplinePath([bShL, bShC, bShR], 0.22), shirtShadow, 0.85);
    }
    // Crew collar rib seam
    const colL = sp(-nW - 0.6, 35.8, 2.2), colC = sp(0, 33.6, 3.8), colR = sp(nW + 0.6, 35.8, 2.2);
    celStroke(ctx, openSplinePath([colL, colC, colR], 0.22), shade(shirtCream, -0.26), 0.58);
  }

  // 4. Outer Garment (`work-vest`, `field-jacket`, or `overshirt`)
  const hemY = isOvershirt ? 5.6 : (isVest ? 10.6 : 7.6);
  const hemFlare = isOvershirt ? 1.14 : 1.06;
  const hemDragZ = isOvershirt ? -trailBack * 0.45 : -trailBack * 0.20;

  if (isBack) {
    // Full tailored back panel with shoulder yoke seam, waist taper & center back stitch
    const backPts = [
      sp(-sw * 0.96, 35.6, -0.8),
      sp(-nW - 1.4,  37.4, -1.2),
      sp( nW + 1.4,  37.4, -1.2),
      sp( sw * 0.96, 35.6, -0.8),
      sp( cw * 1.02, 25.5, -2.4),
      sp( ww * 1.02, 14.5, -2.2),
      sp( pw * hemFlare, hemY, -2.2 + hemDragZ),
      sp( 0, hemY - 1.1, -3.4 + hemDragZ),
      sp(-pw * hemFlare, hemY, -2.2 + hemDragZ),
      sp(-ww * 1.02, 14.5, -2.2),
      sp(-cw * 1.02, 25.5, -2.4),
    ];
    celPath(ctx, closedSplinePath(backPts, 0.16), jacket, 0.96);
    // Right-side shadow plane & upper yoke seam
    const bSh = [
      sp(0, 37.2, -1.5),
      sp(sw * 0.96, 35.6, -0.8),
      sp(cw * 1.02, 25.5, -2.4),
      sp(pw * hemFlare, hemY, -2.2 + hemDragZ),
      sp(0, hemY - 1.1, -3.4 + hemDragZ),
    ];
    celPath(ctx, closedSplinePath(bSh, 0.16), jacketDark, 0);
    const yL = sp(-sw * 0.88, 31.2, -2.4), yC = sp(0, 29.8, -3.6), yR = sp(sw * 0.88, 31.2, -2.4);
    celStroke(ctx, openSplinePath([yL, yC, yR], 0.20), jacketDeep, 0.68);
    const cTop = sp(0, 29.8, -3.6), cBot = sp(0, hemY - 1.0, -3.4 + hemDragZ);
    celStroke(ctx, `M${num(cTop.x)} ${num(cTop.y)} L${num(cBot.x)} ${num(cBot.y)}`, jacketDeep, 0.62);
  } else if (isVest) {
    // Closed tailored frontier Canvas Vest (`Canvas vest · Wavy` on Reference Sheet!)
    const vestPts = [
      sp(-sw * 0.86, 35.8, 0.4),
      sp(-nW - 1.0,  36.8, 1.5),
      sp( 0,         28.2, 4.3 + bustZ * 0.7), // crisp V-neck!
      sp( nW + 1.0,  36.8, 1.5),
      sp( sw * 0.86, 35.8, 0.4),
      sp( cw * 1.00, 25.5, 2.2 + bustZ * 0.85),
      sp( ww * 1.02, 15.0, 2.2),
      sp( ww * 1.06, hemY, 2.6),
      sp( 0,         hemY - 1.4, 4.3),
      sp(-ww * 1.06, hemY, 2.6),
      sp(-ww * 1.02, 15.0, 2.2),
      sp(-cw * 1.00, 25.5, 2.2 + bustZ * 0.85),
    ];
    celPath(ctx, closedSplinePath(vestPts, 0.15), jacket, 0.96);

    // Side shadow panel & natural female bust tailoring seam
    const vSh = [
      sp(0.4, 28.0, 4.3 + bustZ * 0.7),
      sp(sw * 0.86, 35.8, 0.4),
      sp(cw * 1.00, 25.5, 2.2 + bustZ * 0.85),
      sp(ww * 1.06, hemY, 2.6),
      sp(0.4, hemY - 1.3, 4.3),
    ];
    celPath(ctx, closedSplinePath(vSh, 0.16), jacketDark, 0);
    if (female) {
      for (const sgn of [-1, 1]) {
        const ps0 = sp(sgn * cw * 0.56, 30.5, 2.8);
        const ps1 = sp(sgn * cw * 0.48, 25.2, 4.2 + bustZ);
        const ps2 = sp(sgn * ww * 0.46, 13.5, 3.6);
        celStroke(ctx, openSplinePath([ps0, ps1, ps2], 0.22), jacketDeep, 0.55);
      }
    }
    // Center placket & 4 brass vest snaps
    const pTop = sp(0, 28.2, 4.35 + bustZ * 0.7), pBot = sp(0, hemY - 1.4, 4.35);
    celStroke(ctx, `M${num(pTop.x)} ${num(pTop.y)} L${num(pBot.x)} ${num(pBot.y)}`, INK, 0.66);
    for (let k = 0; k < 4; k++) {
      const bp = sp(-0.75, lerp(25.8, hemY + 1.2, k / 3), 4.45 + (k === 0 ? bustZ * 0.6 : 0));
      celPath(ctx, `M${num(bp.x - 0.5)} ${num(bp.y)} A0.5 0.5 0 1 0 ${num(bp.x + 0.5)} ${num(bp.y)} A0.5 0.5 0 1 0 ${num(bp.x - 0.5)} ${num(bp.y)} Z`, "#d6b170", 0.36);
    }
  } else {
    // Open-Front Layered `field-jacket` or `overshirt` (matching Reference Sheet `Confident Idle`, `Field jacket`, `Overshirt`!)
    // Left and Right tailored front panels framing the henley undershirt & belt buckle!
    const gapChest = isOvershirt ? 2.65 : 2.15;
    const gapHem = isOvershirt ? 3.45 : 2.65;

    const drawFrontPanel = (sgn, fillCol) => {
      const pPts = [
        sp(sgn * (nW + 1.1), 37.0, 1.4),
        sp(sgn * sw * 0.96,  35.6, 0.2),
        sp(sgn * cw * 1.03,  25.5, 1.8 + bustZ * 0.65),
        sp(sgn * ww * 1.04,  15.0, 1.8),
        sp(sgn * pw * hemFlare, hemY, 1.6 + hemDragZ * 0.6),
        sp(sgn * gapHem,     hemY - 0.8, 4.2 + hemDragZ * 0.3),
        sp(sgn * gapChest,   24.5, 4.3 + bustZ * 0.95),
        sp(sgn * (nW + 0.7), 34.5, 3.2),
      ];
      celPath(ctx, closedSplinePath(pPts, 0.15), fillCol, 0.94);

      // Popped/folded collar lapel
      const lapPts = [
        sp(sgn * (nW + 1.1), 37.4, 1.2),
        sp(sgn * (nW + 3.0), 34.0, 2.8),
        sp(sgn * (gapChest + 0.5), 28.2, 4.35 + bustZ * 0.7),
        sp(sgn * (nW + 0.7), 34.6, 3.3),
      ];
      celPath(ctx, closedSplinePath(lapPts, 0.12), sgn < 0 ? jacketLight : fillCol, 0.68);

      // Chest / hip pocket & cloth fold detail
      if (!isOvershirt) {
        const pk = sp(sgn * cw * 0.62, 17.5, 3.4);
        if (pk.z > 0.5) {
          celPath(ctx, `M${num(pk.x - 1.9)} ${num(pk.y - 2.2)} L${num(pk.x + 1.9)} ${num(pk.y - 2.1)} L${num(pk.x + 1.8)} ${num(pk.y + 2.2)} L${num(pk.x - 1.8)} ${num(pk.y + 2.1)} Z`, jacketDark, 0.54);
          celStroke(ctx, `M${num(pk.x - 1.8)} ${num(pk.y - 0.9)} L${num(pk.x + 1.8)} ${num(pk.y - 0.8)}`, jacketLight, 0.55);
        }
      } else if (sgn > 0) {
        // Horn buttons along right placket of open overshirt
        for (let k = 0; k < 4; k++) {
          const bp = sp(gapChest + 0.85, lerp(29.0, hemY + 2.5, k / 3), 4.35);
          if (bp.z > 0.4) celPath(ctx, `M${num(bp.x - 0.45)} ${num(bp.y)} A0.45 0.45 0 1 0 ${num(bp.x + 0.45)} ${num(bp.y)} A0.45 0.45 0 1 0 ${num(bp.x - 0.45)} ${num(bp.y)} Z`, "#e5c89b", 0.34);
        }
      }
    };

    // Depth-sort left vs right front jacket panels so the far panel tucks naturally!
    if (sinT >= 0) {
      drawFrontPanel( 1, jacketDark);
      drawFrontPanel(-1, jacket);
    } else {
      drawFrontPanel(-1, jacket);
      drawFrontPanel( 1, jacketDark);
    }
  }

  // 5. Earned Extra: Starlight Scarf (`cosmetic === "scarf"`)
  if (look.cosmetic === "scarf") {
    const scarfMain = "#a64949";
    const scarfDark = "#783032";
    const scarfStripe = "#dfa478";
    const sRing = [
      sp(-nW - 2.1, 37.8, 0.4),
      sp( 0,        35.4, isBack ? -3.4 : 3.9),
      sp( nW + 2.1, 37.8, 0.4),
      sp( nW + 2.4, 34.4, 0.6),
      sp( 0,        32.2, isBack ? -3.6 : 4.2),
      sp(-nW - 2.4, 34.4, 0.6),
    ];
    celPath(ctx, closedSplinePath(sRing, 0.18), scarfMain, 0.86);
    const stL = sp(-nW - 1.8, 36.0, isBack ? -2.2 : 2.8);
    const stC = sp( 0,        33.9, isBack ? -3.6 : 4.2);
    const stR = sp( nW + 1.8, 36.0, isBack ? -2.2 : 2.8);
    celStroke(ctx, openSplinePath([stL, stC, stR], 0.20), scarfStripe, 0.92);

    // Trailing knit scarf tail streaming backward with walk/run velocity & breeze!
    const tailAnchor = sp(-1.2, 33.4, isBack ? -3.4 : 3.6);
    const tailEnd = project3D(spinePt(-2.0 + rig.breeze * 0.9, 20.5 + Math.min(5, trailBack * 0.4), (isBack ? -4.8 : 2.8) - trailBack * 1.35));
    const tailMid = { x: (tailAnchor.x + tailEnd.x) * 0.5 - 0.6, y: (tailAnchor.y + tailEnd.y) * 0.5 };
    celPath(ctx,
      `M${num(tailAnchor.x - 1.6)} ${num(tailAnchor.y)} Q${num(tailMid.x - 1.9)} ${num(tailMid.y)} ${num(tailEnd.x - 1.8)} ${num(tailEnd.y)} ` +
      `L${num(tailEnd.x + 1.8)} ${num(tailEnd.y + 0.6)} Q${num(tailMid.x + 1.8)} ${num(tailMid.y)} ${num(tailAnchor.x + 1.8)} ${num(tailAnchor.y)} Z`,
      scarfDark, 0.78);
    celStroke(ctx, `M${num(tailEnd.x - 1.5)} ${num(tailEnd.y - 1.2)} L${num(tailEnd.x + 1.5)} ${num(tailEnd.y - 0.7)}`, scarfStripe, 0.92);
  }
}

/** Draw an anatomical trouser leg (quad/knee/calf muscle taper + cargo pocket or knee patch + boot). */
function drawCompleteLeg(ctx, leg, look, rig, isFar) {
  const { female, buildScale } = rig;
  const trouserKind = look.trousers || "work";
  const pantsBase = trouserKind === "patched" ? "#656459" : trouserKind === "trail" ? "#847058" : "#4d5c64";
  const bootKind = look.boots || "lace-up";
  const bootBase = bootKind === "riding" ? "#5d4032" : "#6c4f3e";

  const pCol = isFar ? shade(pantsBase, -0.18) : pantsBase;
  const pDark = shade(pCol, -0.24);
  const pLight = isFar ? null : shade(pCol, 0.12);
  const pCrease = shade(pCol, -0.34);

  const s = buildScale;
  const prof = {
    w0: (female ? 4.85 : 5.25) * s,
    wMid1L: (female ? 4.55 : 4.95) * s, // front quad / outer thigh swell
    wMid1R: (female ? 4.35 : 4.75) * s,
    w1: (female ? 3.55 : 3.90) * s,     // knee taper
    wMid2L: (female ? 3.85 : 4.20) * s, // gastrocnemius calf swell!
    wMid2R: (female ? 3.55 : 3.85) * s,
    w2: (female ? 2.75 : 3.05) * s,     // gathered ankle cuff into boot
  };

  drawAnatomicalLimb(ctx, leg.hip, leg.knee, leg.ankle, prof, {
    base: pCol,
    dark: pDark,
    light: pLight,
    crease: pCrease,
  }, { lineW: 0.90 });

  // Cargo side-thigh pocket (`work` / `trail`) or stitched canvas knee patch (`patched`)!
  if (!isFar) {
    if (trouserKind === "patched") {
      const kx = leg.knee.x, ky = leg.knee.y;
      celPath(ctx, `M${num(kx - 2.6)} ${num(ky - 2.8)} L${num(kx + 2.6)} ${num(ky - 2.1)} L${num(kx + 2.3)} ${num(ky + 2.8)} L${num(kx - 2.6)} ${num(ky + 2.1)} Z`, "#8a8676", 0.60);
      celStroke(ctx, `M${num(kx - 1.8)} ${num(ky - 0.5)} L${num(kx + 1.8)} ${num(ky)}`, "#c5b690", 0.50);
    } else if (trouserKind === "trail") {
      // Articulated trail-trouser knee gusset & rolled cuff!
      const kx = leg.knee.x, ky = leg.knee.y;
      celStroke(ctx, `M${num(kx - 2.4)} ${num(ky - 1.4)} L${num(kx + 2.4)} ${num(ky - 1.1)} M${num(kx - 2.3)} ${num(ky + 1.3)} L${num(kx + 2.3)} ${num(ky + 1.6)}`, shade(pCol, -0.22), 0.52);
    } else {
      // Realistic frontier cargo thigh pocket flap!
      const tx = lerp(leg.hip.x, leg.knee.x, 0.52);
      const ty = lerp(leg.hip.y, leg.knee.y, 0.52);
      celPath(ctx, `M${num(tx - 2.2)} ${num(ty - 2.8)} L${num(tx + 2.2)} ${num(ty - 2.5)} L${num(tx + 2.0)} ${num(ty + 2.8)} L${num(tx - 2.1)} ${num(ty + 2.5)} Z`, shade(pCol, -0.10), 0.54);
      celStroke(ctx, `M${num(tx - 2.1)} ${num(ty - 1.3)} L${num(tx + 2.0)} ${num(ty - 1.0)}`, shade(pCol, 0.16), 0.52);
    }
  }

  drawFrontierBoot(ctx, leg, bootKind, bootBase, isFar);
}

/** Draw an anatomical sleeved or rolled-sleeve arm + articulated multi-plane 2D hand. */
function drawCompleteArm(ctx, arm, look, rig, isFar) {
  const { female, buildScale } = rig;
  const skin = look.skin || "#e0b08a";
  const jacket = look.jacket || "#c9764a";
  const topKind = look.top || "field-jacket";
  const isVest = topKind === "work-vest";
  const isOvershirt = topKind === "overshirt";
  const sleeveBase = isVest ? "#e3d4ba" : jacket;

  const sCol = isFar ? shade(sleeveBase, -0.18) : sleeveBase;
  const sDark = shade(sCol, -0.24);
  const sLight = isFar ? null : shade(sCol, 0.13);
  const sCrease = shade(sCol, -0.34);

  const hSkin = isFar ? shade(skin, -0.18) : skin;
  const hDark = shade(hSkin, -0.22);
  const s = buildScale;

  const upperW = (female ? 3.35 : 3.85) * s;
  const elbowW = (female ? 2.75 : 3.15) * s;
  const forearmSwell = (female ? 2.85 : 3.30) * s;
  const wristW = (female ? 1.85 : 2.15) * s;

  if (isVest || isOvershirt) {
    // Rolled-up shirt/overshirt sleeve at upper forearm showing sculpted bare forearm & wrist!
    const rollPt = {
      x: lerp(arm.elbow.x, arm.wrist.x, 0.30),
      y: lerp(arm.elbow.y, arm.wrist.y, 0.30),
    };
    // Bare muscular forearm -> wrist
    drawAnatomicalLimb(ctx, arm.elbow, {
      x: lerp(arm.elbow.x, arm.wrist.x, 0.45),
      y: lerp(arm.elbow.y, arm.wrist.y, 0.45),
    }, arm.wrist, {
      w0: elbowW * 0.88,
      wMid1L: forearmSwell * 0.92,
      wMid1R: forearmSwell * 0.86,
      w1: forearmSwell * 0.82,
      wMid2L: wristW * 1.15,
      wMid2R: wristW * 1.10,
      w2: wristW * 0.92,
    }, { base: hSkin, dark: hDark, light: null, crease: null }, { lineW: 0.82 });

    // Upper sleeve + rolled fabric cuff band
    drawAnatomicalLimb(ctx, arm.shoulder, arm.elbow, rollPt, {
      w0: upperW,
      wMid1L: upperW * 0.95,
      wMid1R: upperW * 0.92,
      w1: elbowW,
      wMid2L: elbowW * 0.98,
      wMid2R: elbowW * 0.98,
      w2: elbowW * 0.95,
    }, { base: sCol, dark: sDark, light: sLight, crease: sCrease }, { lineW: 0.88, endCap: 0.2 });

    const fdx = arm.wrist.x - arm.elbow.x, fdy = arm.wrist.y - arm.elbow.y;
    const fL = Math.hypot(fdx, fdy) || 1;
    const cnx = (-fdy / fL) * elbowW * 1.06, cny = (fdx / fL) * elbowW * 1.06;
    celStroke(ctx, `M${num(rollPt.x - cnx)} ${num(rollPt.y - cny)} L${num(rollPt.x + cnx)} ${num(rollPt.y + cny)}`, shade(sCol, 0.14), 2.1);
    celStroke(ctx, `M${num(rollPt.x - cnx)} ${num(rollPt.y - cny)} L${num(rollPt.x + cnx)} ${num(rollPt.y + cny)}`, INK, 0.68);
  } else {
    // Structured full-length field-jacket sleeve with elbow folds & stitched wrist cuff
    drawAnatomicalLimb(ctx, arm.shoulder, arm.elbow, arm.wrist, {
      w0: upperW,
      wMid1L: upperW * 0.96,
      wMid1R: upperW * 0.92,
      w1: elbowW * 1.04,
      wMid2L: forearmSwell * 1.02,
      wMid2R: forearmSwell * 0.96,
      w2: wristW * 1.22,
    }, { base: sCol, dark: sDark, light: sLight, crease: sCrease }, { lineW: 0.90, endCap: 0.2 });

    const fdx = arm.wrist.x - arm.elbow.x, fdy = arm.wrist.y - arm.elbow.y;
    const fL = Math.hypot(fdx, fdy) || 1;
    const cnx = (-fdy / fL) * wristW * 1.24, cny = (fdx / fL) * wristW * 1.24;
    const cx0 = arm.wrist.x - (fdx / fL) * 1.4, cy0 = arm.wrist.y - (fdy / fL) * 1.4;
    celStroke(ctx, `M${num(cx0 - cnx)} ${num(cy0 - cny)} L${num(cx0 + cnx)} ${num(cy0 + cny)}`, shade(sCol, -0.16), 1.8);
  }

  drawArticulatedHand(ctx, arm.elbow, arm.wrist, skin, isFar, buildScale);
}

/** Draw the 3D-projected Two-Handed Homestead Push-Broom (`Homestead Sweep`). */
function drawTwoHandedBroom(ctx, broom) {
  if (!broom) return;
  const { top, head, sweepVel } = broom;
  ctx.save();
  // Ashwood broom handle running cleanly through BOTH hands down to the straw block!
  celStroke(ctx, `M${num(top.x)} ${num(top.y)} L${num(head.x)} ${num(head.y - 2.0)}`, INK, 2.9);
  celStroke(ctx, `M${num(top.x)} ${num(top.y)} L${num(head.x)} ${num(head.y - 2.0)}`, "#ab8356", 1.75);

  const ang = Math.atan2(head.y - top.y, head.x - top.x) - Math.PI / 2;
  const dragBend = clamp(-sweepVel * 2.2, -2.4, 2.4);
  ctx.translate(head.x, head.y - 1.6);
  ctx.rotate(ang * 0.28);
  // Hardwood push-broom block
  celPath(ctx, "M-7.2 -2.8 L7.2 -2.8 L7.8 -0.9 L-7.8 -0.9 Z", "#694c36", 0.82);
  // Flexing golden straw bristles sweeping across the ground!
  celPath(ctx,
    `M-7.5 -0.9 L7.5 -0.9 L${num(9.4 + dragBend)} 3.8 L${num(5.8 + dragBend)} 3.5 ` +
    `L${num(4.6 + dragBend)} 4.2 L${num(1.0 + dragBend)} 3.7 L${num(-0.2 + dragBend)} 4.3 ` +
    `L${num(-3.8 + dragBend)} 3.6 L${num(-5.4 + dragBend)} 4.1 L${num(-9.2 + dragBend)} 3.7 Z`,
    "#d4ae63", 0.86);
  celStroke(ctx,
    `M-4.8 -0.6 L${num(-5.8 + dragBend)} 3.4 M-1.5 -0.6 L${num(-1.8 + dragBend)} 3.6 ` +
    `M1.8 -0.6 L${num(2.2 + dragBend)} 3.5 M5.0 -0.6 L${num(6.2 + dragBend)} 3.4`,
    "#967238", 0.52);
  ctx.restore();
}

/**
 * Main Entry Point: Draw a complete layered, 3D-projected realistic 2D cel-animated colonist.
 * Soles sit at `(0, 0)` in isometric floor space; crown ~ `(0, -124)`.
 * Returns `[hx, hy]` working right-hand grip coordinates in drawing units.
 */
export function drawColonist(ctx, look = {}, pose = {}) {
  const useRaster = colonistAssetsReady() && typeof ctx?.drawImage === "function" && !pose.forceVectorFallback;
  const rig = buildColonistRig(look, useRaster ? { ...pose, coherent2D: true } : pose);
  const life = computeFaceLife(rig.time, rig.moving, rig.act);

  // Primary Renderer: Asset-Based 21-Layer Illustrated Raster Compositor (`static/art/colonist2d/*.png`)
  if (useRaster) {
    const rasterGrip = drawIllustratedColonist2D(ctx, look, pose, rig, life);
    if (rasterGrip) return rasterGrip;
  }

  const hYaw = rig.angles.headYaw;
  const sinH = Math.sin(hYaw), cosH = Math.cos(hYaw);
  const isBackTorso = Math.cos(rig.angles.torsoYaw) < -0.26;
  const isBackHead = cosH < -0.28;

  const trailBack = (rig.isRunning ? 8.2 : rig.moving ? 3.0 : 0) + (rig.isSweep ? Math.sin(rig.time * 7.5) * 1.5 : 0);
  const hairState = {
    style: look.style || "short",
    female: rig.female,
    hairColor: look.hair || "#5a3a26",
    skinColor: look.skin || "#e0b08a",
    angle: hYaw,
    sinA: sinH,
    cosA: cosH,
    absTurn: Math.abs(sinH),
    isBack: isBackHead,
    swayX: rig.breeze + (rig.moving ? Math.sin((pose.phase ?? (pose.frame ?? 0) * TAU / 8)) * 0.65 : 0),
    liftY: rig.isRunning ? Math.sin(((pose.phase ?? 0) * 2) - 0.6) * 1.4 : 0,
    trailBack,
    scarfLift: look.cosmetic === "scarf" ? 1 : 0,
    hatTuck: look.cosmetic === "hat",
  };

  ctx.save();
  ctx.lineCap = "round";
  ctx.lineJoin = "round";

  // 1. Back Hair Drape BEHIND neck & shoulders when viewed from front / 3-4 / profile
  if (!isBackHead) {
    ctx.save();
    ctx.translate(rig.headCenter.x, rig.headCenter.y);
    if (rig.angles.headRoll) ctx.rotate(rig.angles.headRoll);
    drawBackHair2D(ctx, hairState);
    ctx.restore();
  }

  // 2. True Depth-Sorted Far Arm (whichever arm has deeper/smaller camera Z!)
  const armList = [rig.armL, rig.armR].sort((a, b) => (a.shoulder.z + a.wrist.z * 0.5) - (b.shoulder.z + b.wrist.z * 0.5));
  const farArm = armList[0], nearArm = armList[1];
  const legList = [rig.legL, rig.legR].sort((a, b) => (a.hip.z + a.ankle.z) - (b.hip.z + b.ankle.z));
  const farLeg = legList[0], nearLeg = legList[1];

  // Draw Far Arm behind torso & legs
  drawCompleteArm(ctx, farArm, look, rig, true);

  // 3. Draw Far Leg -> Near Leg (or Pelvis/Torso smoothly layered!)
  drawCompleteLeg(ctx, farLeg, look, rig, true);
  drawCompleteLeg(ctx, nearLeg, look, rig, false);

  // 4. Draw Tailored Pelvis, Utility Belt, Neck & Layered Frontier Torso + Scarf
  drawTorsoAndClothing(ctx, look, rig, trailBack);

  // 5. Back Hair Drape OVER the back of the jacket when viewed from rear / 3-4-rear!
  if (isBackHead || isBackTorso) {
    if (isBackHead) {
      ctx.save();
      ctx.translate(rig.headCenter.x, rig.headCenter.y);
      if (rig.angles.headRoll) ctx.rotate(rig.angles.headRoll);
      drawBackHair2D(ctx, hairState);
      ctx.restore();
    }
  }

  // 6. Realistic 3D-Projected Head, Eyes, Nose, Lips, Centered Beards, Glasses, Crown Hair & Hat
  ctx.save();
  ctx.translate(rig.headCenter.x, rig.headCenter.y);
  if (rig.angles.headRoll) ctx.rotate(rig.angles.headRoll);
  drawRealisticHead2D(ctx, look, rig, hairState, life, pose);
  ctx.restore();

  // 7. Optional Two-Handed Push-Broom shaft (drawn right between far hand and near hand so both hands grip it naturally!)
  if ((pose.drawTool === "broom" || rig.act === "sweep") && rig.broom) {
    drawTwoHandedBroom(ctx, rig.broom);
  } else if (rig.heldProp && rig.heldProp.kind !== "amberfruit") {
    const hp = rig.heldProp.pos;
    if (rig.heldProp.kind === "crate") {
      celPath(ctx, `M${num(hp.x - 8.5)} ${num(hp.y - 6.0)} L${num(hp.x + 8.5)} ${num(hp.y - 6.0)} L${num(hp.x + 8.0)} ${num(hp.y + 6.5)} L${num(hp.x - 8.0)} ${num(hp.y + 6.5)} Z`, "#8b6342", 0.85);
      celStroke(ctx, `M${num(hp.x - 8.2)} ${num(hp.y)} L${num(hp.x + 8.2)} ${num(hp.y)}`, "#5c3e26", 0.72);
    } else {
      celPath(ctx, `M${num(hp.x - 3.5)} ${num(hp.y - 1.5)} L${num(hp.x + 3.5)} ${num(hp.y - 1.5)} L${num(hp.x + 2.5)} ${num(hp.y + 2.5)} L${num(hp.x - 2.5)} ${num(hp.y + 2.5)} Z`, "#9aa2a8", 0.68);
    }
  }

  // 8. Draw Near Arm in front of torso (and gripping over the broom shaft / presenting amberfruit!)
  drawCompleteArm(ctx, nearArm, look, rig, false);

  // 9. Stemmed Golden Amberfruit presented in right palm during `offer`
  const workHand = rig.armR.wrist;
  if (rig.act === "offer") {
    const fx = workHand.x + (sinH >= 0 ? 1.8 : -1.8);
    const fy = workHand.y - 2.6;
    celPath(ctx,
      `M${num(fx - 3.1)} ${num(fy)} C${num(fx - 3.3)} ${num(fy - 4.4)} ${num(fx + 3.3)} ${num(fy - 4.4)} ${num(fx + 3.1)} ${num(fy)} ` +
      `C${num(fx + 2.9)} ${num(fy + 3.8)} ${num(fx - 2.9)} ${num(fy + 3.8)} ${num(fx - 3.1)} ${num(fy)} Z`,
      "#e89a38", 0.78);
    celPath(ctx, `M${num(fx - 1.8)} ${num(fy - 1.6)} A1.2 1.0 0 1 0 ${num(fx + 0.4)} ${num(fy - 1.6)} Z`, "#ffd98e", 0);
    celStroke(ctx, `M${num(fx)} ${num(fy - 3.2)} Q${num(fx + 0.8)} ${num(fy - 5.6)} ${num(fx + 2.5)} ${num(fy - 5.2)}`, "#567539", 0.85);
  }

  ctx.restore();

  return [workHand.x, workHand.y];
}

export function paintColonist(canvas, look, angle = 0, closeup = false, motion = null) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  const heightScale = 1.0 + (((look?.height) ?? 50) - 50) * 0.0022;
  const scale = closeup ? Math.min(w, h) / 34.5 : h / 154;

  ctx.clearRect(0, 0, w, h);
  ctx.save();
  if (closeup) {
    ctx.translate(w / 2, h * 0.54 + 110.2 * heightScale * scale);
  } else {
    ctx.translate(w / 2, h * 0.895);
  }
  ctx.scale(scale, scale);

  if (!closeup) {
    const sh = radialGrad(ctx, 0, 0, 1, 0, 0, 22, [
      [0.0, "rgba(68, 49, 36, 0.30)"],
      [0.62, "rgba(68, 49, 36, 0.13)"],
      [1.0, "rgba(68, 49, 36, 0.00)"],
    ], "rgba(68, 49, 36, 0.18)");
    ctx.save();
    ctx.scale(1, 0.32);
    celPath(ctx, "M-22 0 A22 22 0 1 0 22 0 A22 22 0 1 0 -22 0 Z", sh, 0);
    ctx.restore();
  }

  const pose = motion ? { ...motion, angle, closeup } : { angle, closeup };
  drawColonist(ctx, look, pose);
  ctx.restore();
}
