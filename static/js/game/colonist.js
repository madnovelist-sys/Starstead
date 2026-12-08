// Ink and cel color in drawing units. The crown is 124 units above the soles.
import { shade } from "./colors.js";
import { faceOption } from "./face_options.js";

export const CEL_HEIGHT = 124;
export const COLONIST_HEIGHT = 73;
const TAU = Math.PI * 2;
const INK = "#352b29";
const WALK = [
  // Lead foot, trail foot, lead lift, trail lift, hip rise, counter-swing.
  [16, -15, 0, 1, 0, -9],
  [9, -15, 0, 4, -2, -6],
  [2, -8, 0, 9, 1, -2],
  [-7, 6, 0, 7, 2, 4],
  [-15, 16, 1, 0, 0, 9],
  [-15, 9, 4, 0, -2, 6],
  [-8, 2, 9, 0, 1, 2],
  [6, -7, 7, 0, 2, -4],
];

export function walkFrame(phase = 0) {
  return Math.floor(((phase % TAU + TAU) % TAU) * WALK.length / TAU);
}

export function facingFrame(angle) {
  const step = Math.round(angle * 8 / TAU);
  return ((step % 8) + 8) % 8;
}

function shape(ctx, d, fill, width = 0.8) {
  const path = new Path2D(d);
  if (fill) { ctx.fillStyle = fill; ctx.fill(path); }
  if (width) { ctx.strokeStyle = INK; ctx.lineWidth = width; ctx.stroke(path); }
}

function mark(ctx, d, color = INK, width = 0.55) {
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(new Path2D(d));
}

function oval(ctx, x, y, rx, ry, fill) {
  ctx.beginPath(); ctx.ellipse(x, y, rx, ry, 0, 0, TAU);
  ctx.fillStyle = fill; ctx.fill();
}

function drawFaceOption(ctx, option, { near, far, mouth, chin, jaw, lipThickness }) {
  if (!option) return;
  ctx.save();
  if (option.beard === 0) {
    const alpha = ctx.globalAlpha;
    ctx.globalAlpha = alpha * option.strength * 0.60;
    for (const [x, side] of [[near, 1], [far, -1]]) {
      if (x === null) continue;
      oval(ctx, x, -2.48, 1.42, 0.43, option.eye);
      oval(ctx, x + side * 0.57, 1.05, 1.52, 0.66, option.cheek);
    }
    ctx.globalAlpha = alpha * option.strength * 0.78;
    oval(ctx, mouth, 5.34 + lipThickness * 0.12, 1.52, 0.54 + lipThickness * 0.30, option.lip);
  } else {
    ctx.globalAlpha *= option.beard === 1 ? 0.43 : 0.94;
    const hair = option.hair;
    ctx.save();
    if (option.beard === 4) ctx.translate(0, -0.22);
    shape(ctx, `M${mouth - 1.87} 4.62 C${mouth - 1.4} 4.02 ${mouth - 0.8} 3.6 ${mouth} 3.95
      C${mouth + 0.8} 3.6 ${mouth + 1.4} 4.02 ${mouth + 1.87} 4.62
      Q${mouth + 1.98} 4.93 ${mouth + 1.69} 4.93 Q${mouth + 0.77} 4.7 ${mouth} 4.52
      Q${mouth - 0.77} 4.7 ${mouth - 1.69} 4.93 Q${mouth - 1.98} 4.93 ${mouth - 1.87} 4.62 Z`, hair, 0);
    ctx.restore();
    if (option.beard === 3) oval(ctx, chin, 7.6, 1.60, 1.38, hair);
    if (option.beard >= 3) {
      ctx.lineCap = "round";
      for (const side of [-1, 1]) {
        const edge = chin + side * (option.beard === 4 ? 2.11 : 1.18);
        mark(ctx, `M${mouth + side * 1.65} 4.43 Q${mouth + side * 2.40} 4.73 ${mouth + side * 2.25} 5.58 Q${mouth + side * 2.12} 6.36 ${edge} 7.15`, hair, 0.70);
      }
    }
    if (option.beard === 4 || option.beard === 1) {
      const spread = jaw * 0.59;
      const edge = option.beard === 4 ? 5.45 : 3.55;
      const fade = ctx.createLinearGradient(0, edge - 0.20, 0, 9.25);
      fade.addColorStop(0, "transparent"); fade.addColorStop(0.54, hair);
      fade.addColorStop(0.88, hair); fade.addColorStop(1, "transparent");
      shape(ctx, `M${chin - jaw} ${edge} C${chin - jaw + 0.75} 5.65 ${chin - spread} 6.14 ${chin} 6.22
        C${chin + spread} 6.14 ${chin + jaw - 0.75} 5.65 ${chin + jaw} ${edge}
        C${chin + jaw + 0.48} 7.04 ${chin + spread} 9.23 ${chin} 9.18
        C${chin - spread} 9.23 ${chin - jaw - 0.48} 7.04 ${chin - jaw} ${edge} Z`, fade, 0);
    }
  }
  ctx.restore();
}

function drawHair(ctx, style, color, turn, back, skin) {
  const dark = shade(color, -0.24), light = shade(color, 0.16);
  if (style === "long") {
    shape(ctx, "M-7 -11 Q-12 -5 -10 4 L-12 16 -6 14 -5 19 1 15 6 18 10 12 Q8 1 10 -5 L6 -12 Z", dark);
    mark(ctx, "M-8 0 Q-7 8 -9 13 M6 1 Q5 8 7 12", light, 0.8);
  }
  if (style === "wavy") {
    shape(ctx, "M-7 -11 Q-12 -8 -11 -2 Q-13 1 -11 5 Q-12 9 -8 13 Q-4 11 -5 8 L5 9 Q7 13 10 10 Q9 5 11 2 Q11 -3 9 -6 L5 -12 Z", dark);
    mark(ctx, "M-8 -1 Q-10 2 -8 6 Q-9 9 -7 10 M8 1 Q6 4 8 8", light, 0.74);
  }
  if (style === "braid" || style === "tied-back") {
    ctx.save(); ctx.translate(-4 - turn * 3, -4); ctx.rotate((0.22 + turn * 0.18));
    if (style === "braid") {
      shape(ctx, "M-2 0 Q-6 3 -4 7 Q-6 11 -3 13 Q-5 16 -2 18 L-2 22 1 25 3 20 2 17 Q5 13 2 11 Q5 7 3 4 L2 0 Z", color);
      mark(ctx, "M-4 6 L2 9 M-3 12 L2 15 M-2 17 L2 19", light, 0.8);
      mark(ctx, "M-2 21 L2 21", "#a76b4c", 1.4);
    } else shape(ctx, "M-2 0 Q-6 2 -5 8 Q-7 14 -7 16 Q0 14 2 8 Q5 0 1 -1 Z", color);
    ctx.restore();
  }
  if (style === "bun") {
    shape(ctx, "M-7 -10 Q-13 -12 -10 -17 Q-8 -21 -4 -18 Q-1 -16 -2 -11 Z", color);
    mark(ctx, "M-10 -16 Q-6 -17 -4 -13", light, 0.8);
  }
  if (back < 0 && style === "shaved") {
    shape(ctx, "M-8 -2 Q-10 -10 -4 -13 Q3 -15 7 -10 Q10 -6 8 -1 L6 3 4 5 -4 4 -7 1 Z", skin);
    shape(ctx, "M-8 -1 Q-3 0 3 -4 Q5 -6 8 -7 Q10 0 5 4 L3 5 -4 4 -7 1 Z", shade(skin, -0.16), 0);
  } else if (back < 0) {
    const cap = {
      cropped: "M-8 -5 Q-7 -12 -2 -12 Q4 -13 8 -8 L8 -3 6 1 3 3 -4 3 -7 0 Z",
      curly: "M-8 -3 Q-12 -6 -9 -9 Q-10 -12 -6 -13 Q-5 -17 -1 -15 Q2 -18 5 -14 Q10 -14 9 -9 Q12 -6 8 -3 Q10 1 5 4 Q3 7 -1 5 Q-6 6 -7 2 Z",
      coils: "M-9 -2 Q-12 -5 -11 -9 Q-13 -12 -9 -14 Q-8 -18 -5 -17 Q-4 -21 0 -19 Q4 -21 6 -17 Q11 -17 11 -13 Q14 -11 12 -7 Q13 -3 9 -2 Q7 3 4 3 L-5 3 Z",
      wavy: "M-10 -4 Q-9 -13 -5 -13 Q1 -17 6 -12 Q11 -10 10 -5 Q8 -2 10 2 Q8 6 6 8 -7 9 Q-10 7 -8 3 Z",
      undercut: "M-8 -6 Q-9 -12 -3 -13 Q1 -17 6 -13 L9 -8 7 -3 Q1 -2 -7 -4 Z",
      "side-part": "M-8 -5 Q-10 -12 -3 -13 Q2 -15 7 -10 L9 -5 7 1 4 4 -4 3 -7 0 Z",
    };
    shape(ctx, cap[style] || "M-8 -5 Q-10 -12 -4 -13 Q2 -16 7 -11 L9 -6 7 2 4 5 -4 4 -7 1 Z", color);
    if (style === "undercut") shape(ctx, "M-8 -5 Q0 -6 8 -5 L7 1 4 5 -4 4 -6 2 Z", shade(color, 0.27), 0.6);
    shape(ctx, "M-8 -6 Q-3 -11 5 -10 L7 -7 Q-2 -9 -7 -2 Z", light, 0);
    const grooves = style === "side-part" ? "M3 -11 Q-3 -9 -6 -4 M3 -11 Q5 -7 4 2"
      : "M-3 -10 Q-6 -6 -5 1 M3 -10 Q3 -5 1 2";
    mark(ctx, grooves, dark);
  }
}

function drawHead(ctx, look, turn, back, skin, hair) {
  const female = look.gender === "female";
  const width = (female ? 0.96 : 1) + ((look.face_width ?? 50) - 50) * 0.004;
  const jaw = (female ? 3.5 : 4.25) + ((look.jaw ?? 50) - 50) * 0.035;
  const nose = ((look.nose ?? 50) - 50) * 0.037;
  const eye = ((look.eyes ?? 50) - 50) * 0.024;
  const brow = ((look.brow_height ?? 50) - 50) * 0.024;
  const mouthShape = ((look.mouth_shape ?? 50) - 50) / 50;
  const lipThickness = ((look.lip_thickness ?? 50) - 50) / 50;
  const iris = look.iris || "#6a4a30";
  const length = 1 + ((look.face_length ?? 50) - 50) * 0.0023;
  const style = look.style || "short";
  const dark = shade(skin, -0.24), light = shade(skin, 0.22);
  ctx.save(); ctx.scale(width * (1 - turn * 0.13), length);
  drawHair(ctx, style, hair, turn, back, skin);
  if (back >= 0) {
    const fx = 4.4 * turn, chin = 2.5 * turn;
    const near = fx + 3.3 + eye;
    shape(ctx, `M-7.8 -4 Q-8.7 -12 -2 -13 Q6 -14 7.4 -7 L${7.3 + turn} -2
      L${7.1 + (3.8 + nose) * turn} 1.6 L${7 + turn} 2.5 ${6.7 + turn} 4.2
      Q${5 + chin} 7.3 ${chin + jaw * 0.56} 8.8 Q${chin} 10 ${chin - jaw * 0.56} 8.6
      Q${chin - jaw * 1.26} 7 -6.3 3 Q-8 1 -7.8 -4 Z`, skin);
    shape(ctx, `M-7.6 -3 Q-4 -5 ${fx - 4.1} -2.5 Q${fx - 6.0} 1 ${chin - 2.8} 4.7
      L${chin + 3.8} 7.4 Q${chin} 11 ${chin - jaw * 0.56} 8.5 Q-5 7 -7 2 Z`, dark, 0);
    shape(ctx, `M${fx - 1.9} -4 L${fx + 1.2} -4 ${fx + 1.65 + nose} 0.8 ${fx + 0.5} 1.2 Z`, light, 0);
    const nx = Math.min(near, 7.3), far = fx - (3.4 + eye) * (1 - turn * 0.53);
    const mouth = chin + fx * 0.32;
    drawFaceOption(ctx, faceOption(look), { near: nx, far: turn < 0.92 ? far : null, mouth, chin, jaw, lipThickness });
    if (turn < 0.92) {
      mark(ctx, `M${far - 1.65} ${-3.7 - brow} Q${far} ${-4.6 - brow} ${far + 1.5} ${-3.9 - brow}
        M${far - 1.35} -1.85 Q${far} -2.9 ${far + 1.35} -1.75`);
      oval(ctx, far + 0.04, -1.9, 0.44, 0.44, iris);
      oval(ctx, far + 0.04, -1.9, 0.23, 0.23, INK);
    }
    mark(ctx, `M${nx - 1.7} ${-4 - brow} Q${nx} ${-4.8 - brow} ${nx + 1.5} ${-4.1 - brow}
      M${nx - 1.5} -2 Q${nx} -3 ${nx + 1.35} -1.9
      M${fx + 1.4 + nose * 0.6} 1.9 l-1.25 0.32`);
    const cornerLift = 0.52 * mouthShape;
    mark(ctx, `M${mouth - 1.8} ${5.1 - cornerLift} q1.65 ${0.55 + cornerLift * 2} 3.15 -0.25`, INK, 0.55 * (1 + lipThickness * 0.52));
    oval(ctx, nx + 0.38, -2, 0.50, 0.50, iris);
    oval(ctx, nx + 0.38, -2, 0.26, 0.26, INK);
    mark(ctx, `M${nx - 1.35} -0.15 q0.9 0.4 1.85 -0.05 M${chin - 0.5} 6.75 q1 0.42 2.05 -0.2`, dark, 0.42);
    ctx.save();
    const earScale = 1 + ((look.ear_size ?? 50) - 50) * 0.0048;
    const earShape = ((look.ear_shape ?? 50) - 50) / 50;
    ctx.translate(-6.2, -0.5 - ((look.ear_position ?? 50) - 50) * 0.014);
    ctx.scale(earScale, earScale);
    shape(ctx, `M-.5 -2.5 Q${-3.8 - 0.45 * earShape} ${-3.5 - 0.46 * earShape} -2.8 0 Q-1.8 3.5 0 3`, skin, 0.7);
    ctx.restore();
    mark(ctx, "M-8 -1.8 Q-7 -2.1 -7 0.7", dark, 0.7);
    const bangs = {
      short: "L7 -6 4 -6 4 -8 1 -6 -1 -7 -5 -4",
      cropped: "L7 -7 2 -8 -4 -6",
      "side-part": "Q6 -6 3 -10 Q-1 -6 -5 -4",
      curly: "Q8 -6 6 -7 Q4 -4 2 -7 Q0 -4 -2 -6 Q-3 -3 -5 -4",
      long: "Q5 -7 3 -10 Q0 -6 -5 -5",
      bun: "Q5 -7 2 -10 Q-1 -6 -5 -4",
      braid: "Q5 -6 2 -10 Q-1 -6 -5 -4",
      "tied-back": "Q4 -10 0 -10 Q-2 -6 -5 -4",
      coils: "Q8 -5 6 -7 Q4 -4 2 -7 Q0 -4 -2 -6 Q-3 -4 -5 -4",
      wavy: "Q8 -5 6 -6 Q3 -4 1 -9 Q-2 -5 -5 -4",
      undercut: "L7 -7 4 -9 0 -8 -5 -6",
    };
    const caps = {
      cropped: "Q-8 -14 -2 -13 Q5 -14 8 -9",
      curly: "Q-10 -12 -6 -13 Q-5 -16 -2 -14 Q1 -17 4 -14 Q8 -15 9 -10",
      coils: "Q-11 -6 -10 -9 Q-13 -13 -9 -14 Q-9 -18 -5 -17 Q-3 -21 0 -19 Q4 -21 6 -17 Q11 -17 11 -13 Q14 -10 9 -7",
      undercut: "Q-9 -10 -7 -12 Q-3 -15 -1 -15 L4 -17 8 -14 9 -10",
    };
    if (style !== "shaved") {
      if (style === "undercut") shape(ctx, "M-8 -7 L-3 -8 -5 -3 -6 1 -7 -1 Z", shade(hair, 0.3), 0.55);
      shape(ctx, `M-8 -3 ${caps[style] || "Q-8 -14 -2 -14 Q4 -16 8 -10"} ${bangs[style] || bangs.short} L-6 1 -7 -1 Z`, hair);
      mark(ctx, "M-6 -8 Q-1 -12 4 -12", shade(hair, 0.23), 0.57);
      mark(ctx, "M-4 -8 Q0 -11 4 -11 M-6.8 -9.5 Q-4 -12 -1.6 -12.7", shade(hair, 0.13), 0.39);
    }
  }
  if (look.cosmetic === "hat") {
    shape(ctx, "M-14 -7 Q-8 -10 7 -11 Q15 -11 14 -8 Q12 -4 -1 -5 Q-13 -3 -14 -7 Z", "#9b7956");
    shape(ctx, "M-8 -8 L-6 -16 Q-4 -19 2 -17 Q5 -18 7 -15 L9 -9 Q2 -6 -8 -8 Z", "#816246");
    shape(ctx, "M-8 -10 Q0 -8 8 -11 L9 -9 Q1 -7 -8 -8 Z", "#a86a50", 0);
  }
  ctx.restore();
}

function articulated(ctx, a, b, c, width, end, color, dark, fold) {
  const [x, y] = a, [u, v] = b, [p, q] = c;
  shape(ctx, `M${x-width} ${y} Q${u-width} ${v-5} ${u-width*0.8} ${v}
    L${p-end} ${q} Q${p} ${q+1.2} ${p+end} ${q}
    Q${u+width*0.8} ${v+5} ${u+width*0.8} ${v}
    Q${x+width} ${y+6} ${x+width} ${y} Z`, color);
  shape(ctx, `M${x+width-0.8} ${y+2} L${u+width*0.7} ${v}
    Q${u+end} ${v+5} ${p+end-0.5} ${q} L${p} ${q} L${u+0.3} ${v+2}
    L${u-1.1} ${v-2} Z`, dark, 0);
  mark(ctx, `M${u-width*0.5} ${v-2} l${width} 2 M${p-end+0.3} ${q-3} l${end*1.45} -0.1`, fold);
}

export function drawColonist(ctx, look = {}, pose = {}) {
  const angle = pose.angle ?? 0;
  const mirror = Math.sin(angle) < -0.00001 ? -1 : 1;
  const turn = Math.abs(Math.sin(angle)), back = Math.cos(angle) < -0.28 ? -1 : 1;
  const female = look.gender === "female";
  const skin = look.skin || "#e0b08a", hair = look.hair || "#5a3a26";
  const jacket = look.jacket || "#c9764a";
  const jacketDark = shade(jacket, -0.28), jacketLight = shade(jacket, 0.19);
  const pants = ({ patched: "#66645a", trail: "#837059" })[look.trousers] || "#505c62";
  const overshirt = look.top === "overshirt", vest = look.top === "work-vest";
  const sleeves = vest ? "#d5c4a5" : jacket;
  const [step, opposite, lift, oppositeLift, rise, swing] = pose.moving
    ? WALK[pose.frame ?? 0] : [0, 0, 0, 0, 0, 0];
  const time = pose.time || 0;
  const bend = pose.act === "gather" ? 15 + 3 * Math.sin(time * 7) : pose.act === "offer" ? 4 : 0;
  const lean = turn * bend * 0.56;
  const hip = -58 - rise + bend * 0.49, shoulder = -101 - rise + bend;
  const sw = (female ? 11.3 : 13.3) * (1 - turn * 0.43);
  const hw = (female ? 9.8 : 9.1) * (1 - turn * 0.28);
  const legWidth = female ? 4.4 : 4.85;
  ctx.save(); ctx.scale(mirror, 1); ctx.lineCap = "round"; ctx.lineJoin = "round";
  function leg(far, stride, raised) {
    const side = far ? -1 : 1;
    const start = side * hw * 0.59, x = start + (turn * 0.91 + 0.09) * stride;
    const end = -7 - raised * (0.5 + 0.5 * turn), knee = start + stride * turn * 0.48 + turn * (bend * 0.48 + raised * 0.36);
    const ky = (hip + end) / 2 + 2;
    const color = far ? shade(pants, -0.25) : pants;
    const bootTop = look.boots === "riding" ? 12 : 5;
    articulated(ctx, [start, hip - 3], [knee, ky], [x, end - 3], legWidth, 3.05,
      color, shade(color, -0.25), shade(color, -0.32));
    if (look.trousers === "patched" && !far) {
      shape(ctx, `M${knee-2.5} ${ky-3} l5 1 -0.4 5 -4.5 -1 Z`, "#898779", 0.5);
      mark(ctx, `M${knee-2} ${ky-1} l3.5 0.6`, "#b6aa84", 0.5);
    }
    const toe = 4.4 + turn * 5.6;
    shape(ctx, `M${x-3.45} ${end-bootTop} q3 -1 6.4 0 l0.7 ${bootTop-0.6}
       Q${x+toe} ${end+1} ${x+toe} ${end+5} l-0.6 2 -${toe+3.2} 0
       Q${x-4.5} ${end+4} ${x-3.9} ${end+1} Z`, far ? "#493b35" : "#685045");
    mark(ctx, `M${x-3.4} ${end+5.5} h${toe+2.8}`, "#332929", 0.9);
    if (!far && look.boots !== "riding") mark(ctx, `M${x-1.6} ${end-2} l3 -0.35 m-2.8 1.8 l4 -0.45`, "#b59a77");
  }
  const farLeg = back > 0;
  leg(true, farLeg ? opposite : step, farLeg ? oppositeLift : lift);
  leg(false, farLeg ? step : opposite, farLeg ? lift : oppositeLift);

  function arm(far, target) {
    const x = lean + (far ? -sw : sw) * 0.88, y = shoulder + (far ? 4 : 3);
    const counter = far ? -swing : swing;
    const desired = target || [x + counter * (0.2 + 0.8 * turn) + 2 * turn, y + 34 - Math.abs(counter) * 0.3];
    const dx = desired[0] - x, dy = desired[1] - y, length = Math.hypot(dx, dy) || 1;
    const u = dx / length, v = dy / length, reach = Math.min(length, 36);
    const hx = x + u * reach, hy = y + v * reach;
    const elbow = Math.max(1.5, Math.sqrt(Math.max(0, 18.2 ** 2 - (reach / 2) ** 2))) * (far ? -0.68 : 0.75);
    const ex = (x + hx) / 2 - v * elbow, ey = (y + hy) / 2 + u * elbow;
    const color = far ? shade(sleeves, -0.26) : sleeves;
    const hand = far ? shade(skin, -0.2) : skin;
    const cuff = overshirt ? 11 : 4.5;
    if (overshirt) articulated(ctx, [ex, ey], [(ex + hx) / 2, (ey + hy) / 2],
      [hx, hy], 2.8, 2.15, hand, shade(hand, -0.2), shade(hand, -0.25));
    articulated(ctx, [x, y], [ex, ey], [hx - u * cuff, hy - v * cuff], 3.75, overshirt ? 3.4 : 2.65,
      color, shade(color, -0.25), shade(color, -0.35));
    ctx.save(); ctx.translate(hx, hy); ctx.rotate(Math.atan2(-u, v));
    shape(ctx, "M-2 -5 Q1 -5 2.2 -3 L2.8 0 2 3 -0.7 3.9 -2 2.8 -2.9 -0.4 Z", hand, 0.75);
    mark(ctx, "M0.3 -1.1 L1.4 0.4 1.2 2", shade(hand, -0.3), 0.6);
    ctx.restore();
    return [hx, hy];
  }

  arm(true);
  shape(ctx, `M${lean-3.7} ${shoulder-9} h7.4 l0.55 10 q-4.2 4 -8.2 0 Z`, shade(skin, -0.12));
  const hem = hip + (overshirt ? 6 : 4), waist = hem - 10;
  shape(ctx, `M${lean-sw+1} ${shoulder+1} L${lean-4.2} ${shoulder-1.6}
    ${lean+4.7} ${shoulder-2} ${lean+sw-1} ${shoulder+0.6}
    Q${lean+sw+1.3} ${shoulder+3} ${lean+sw-0.4} ${shoulder+10}
    Q${hw-1} ${waist-7} ${hw-1} ${waist} L${hw+0.5} ${hem}
    Q0 ${hem+3} ${-hw-1} ${hem} L${-hw+1} ${waist}
    Q${lean-sw+1.3} ${shoulder+16} ${lean-sw} ${shoulder+6} Z`, jacket, 1.15);
  shape(ctx, `M${lean+sw-1} ${shoulder+1} Q${lean+sw+0.7} ${shoulder+5} ${lean+sw-1} ${shoulder+11}
    L${hw-1.2} ${waist} ${hw+0.3} ${hem-0.2} 2 ${hem+0.6}
    ${hw-4} ${waist-1} ${lean+sw-4.1} ${shoulder+9} Z`, jacketDark, 0);
  const placket = lean + turn * (sw - 0.8);
  if (back > 0) {
    shape(ctx, `M${lean-4} ${shoulder-1} ${lean+4.7} ${shoulder-1.2} ${placket} ${shoulder+12} Z`, "#ded0b7", 0.6);
    mark(ctx, `M${placket} ${shoulder+12} L${hw * turn} ${hem} M${placket-1.6} ${shoulder+15} L${hw * turn-1.6} ${hem-0.6}`, jacketDark, 0.75);
    if (vest || !overshirt) {
      const pocket = lean - sw * 0.48;
      shape(ctx, `M${pocket-2.9} ${shoulder+15} l5.1 0.7 -0.1 5.6 -2.3 1.3 -2.7 -1.5 Z`, jacket, 0.6);
      mark(ctx, `M${pocket-2.5} ${shoulder+16.8} l4.6 0.5`, jacketLight, 0.72);
    }
    if (overshirt) for (let i = 0; i < 4; i++) oval(ctx, placket - turn * i, shoulder + 14 + 6 * i, 0.78, 0.82, "#e2c498");
  } else mark(ctx, `M${lean-sw+1} ${shoulder+6} Q${lean} ${shoulder+13} ${lean+sw-1} ${shoulder+6} M${lean} ${shoulder+12} L0 ${hem-1}`, jacketDark, 0.85);
  mark(ctx, `M${lean-sw+2.2} ${shoulder+4.2} l4.5 -1 M${-hw+2} ${waist-1} l4.8 1.5 m-4.7 3.6 l3 0.65
    M${hw-1.4} ${hem-1.9} Q0 ${hem+0.2} ${-hw+0.5} ${hem-1.6}`, jacketLight, 0.82);
  if (look.cosmetic === "scarf") {
    shape(ctx, `M${lean-5} ${shoulder-3.8} q4 2 10.5 -1.5 l0.4 5 -3.4 1 1.4 12 -4.4 2 -2 -12 -3 -1 Z`, "#a65454", 0.78);
    mark(ctx, `M${lean-4.4} ${shoulder-1.7} q5 1 9.3 -1.6`, "#d09671", 0.95);
  }

  ctx.save();
  ctx.translate(lean + 2 * turn, shoulder - 10);
  if (bend) ctx.rotate(bend * 0.019);
  drawHead(ctx, look, turn, back, skin, hair);
  ctx.restore();

  let target = pose.reach && [pose.reach[0] * mirror, pose.reach[1]];
  if (pose.act === "gather") target = [lean + 17 + 3 * Math.sin(time * 7), shoulder + 38];
  if (pose.act === "offer") target = [lean + 25, shoulder + 19];
  if (pose.act === "pump") target = [lean + 25, shoulder + 25 + 10 * Math.sin(time * 7)];
  if (pose.act === "wave") target = [lean + 20 + 4 * Math.sin(time * 10), shoulder - 10];
  const [hx, hy] = arm(false, target);
  if (pose.act === "offer") {
    shape(ctx, `M${hx-3} ${hy-3} q-2 -5 3 -6 5 -1 5 4 -1 4 -5 4 Z`, "#bd823e", 0.75);
    mark(ctx, `M${hx} ${hy-9} q1 -3 3 -3`, "#5b723d", 0.9);
  }
  ctx.restore();
  return [mirror * hx, hy];
}

export function paintColonist(canvas, look, angle = 0, closeup = false) {
  const ctx = canvas.getContext("2d"), w = canvas.width, h = canvas.height;
  const scale = closeup ? Math.min(w, h) / 35 : h / 153;
  ctx.clearRect(0, 0, w, h);
  ctx.save(); ctx.translate(w / 2, closeup ? h * 0.49 + 111 * scale : h * 0.94); ctx.scale(scale, scale);
  if (!closeup) {
    const shadow = ctx.createRadialGradient(0, 0, 0, 0, 0, 20);
    shadow.addColorStop(0, "#55443542"); shadow.addColorStop(1, "#55443500");
    ctx.save(); ctx.scale(1, 0.22); oval(ctx, 0, 0, 20, 20, shadow); ctx.restore();
  }
  drawColonist(ctx, look, { angle });
  ctx.restore();
}
