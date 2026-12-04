// Procedural illustration for everything in front of the painted backgrounds.
// Conventions: every draw function takes (ctx, x, y, s, opts) where (x, y) is the
// foot/base point in world units and s is the depth scale. Shapes are drawn in
// local units around the base, then scaled.

export const INK = "rgba(28, 38, 44, 0.86)";
const TAU = Math.PI * 2;

export function shade(hex, amt) {
  // amt -1..1, darken or lighten a #rrggbb colour
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
  r = Math.round((t - r) * p + r); g = Math.round((t - g) * p + g); b = Math.round((t - b) * p + b);
  return `rgb(${r},${g},${b})`;
}
export function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const ch = (sh) => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
  return `rgb(${ch(16)},${ch(8)},${ch(0)})`;
}
function ln(ctx, w) { ctx.lineWidth = w; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.strokeStyle = INK; }
function ellipse(ctx, x, y, rx, ry, rot = 0) { ctx.beginPath(); ctx.ellipse(x, y, Math.abs(rx), Math.abs(ry), rot, 0, TAU); }
function limb(ctx, pts, width, color, outline = 1.5) {
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.strokeStyle = INK; ctx.lineWidth = width + outline * 2; ctx.stroke();
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}

export function shadow(ctx, x, y, s, rx = 26, ry = 7, a = 0.28) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, rx * s);
  g.addColorStop(0, `rgba(20,30,25,${a})`); g.addColorStop(1, "rgba(20,30,25,0)");
  ctx.save(); ctx.translate(x, y); ctx.scale(1, ry / rx); ctx.translate(-x, -y);
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, rx * s, 0, TAU); ctx.fill(); ctx.restore();
}

// =========================================================================
// People
// =========================================================================
const PANTS = "#3c4b55", BOOTS = "#4b3426", SHIRT = "#efe6cc";

function hairShape(ctx, style, dir, hair, hx, hy, r) {
  ctx.fillStyle = hair;
  ln(ctx, 1.3);
  ctx.beginPath();
  if (dir === "back") {
    ctx.ellipse(hx, hy - 1, r * 1.08, r * 1.12, 0, 0, TAU);
    ctx.fill(); ctx.stroke();
    if (style === "long") { ctx.beginPath(); ctx.roundRect(hx - r * 1.05, hy, r * 2.1, r * 1.9, [2, 2, 6, 6]); ctx.fill(); ctx.stroke(); }
    if (style === "bun") { ellipse(ctx, hx, hy - r * 1.05, r * 0.55, r * 0.5); ctx.fill(); ctx.stroke(); }
    return;
  }
  if (dir === "side") {
    // hair cap sweeping back
    ctx.moveTo(hx + r * 0.9, hy - r * 0.35);
    ctx.quadraticCurveTo(hx + r * 0.6, hy - r * 1.35, hx - r * 0.3, hy - r * 1.15);
    ctx.quadraticCurveTo(hx - r * 1.25, hy - r * 0.8, hx - r * 1.0, hy + (style === "long" ? r * 1.9 : r * 0.55));
    ctx.lineTo(hx - r * 0.45, hy + (style === "long" ? r * 1.7 : r * 0.35));
    ctx.quadraticCurveTo(hx - r * 0.2, hy - r * 0.35, hx + r * 0.9, hy - r * 0.35);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    if (style === "bun") { ellipse(ctx, hx - r * 0.85, hy - r * 0.85, r * 0.5, r * 0.46); ctx.fill(); ctx.stroke(); }
    if (style === "curly") {
      for (let i = 0; i < 5; i++) { ellipse(ctx, hx - r * 0.7 + i * r * 0.32, hy - r * 1.02 + Math.sin(i) * 1.5, r * 0.34, r * 0.3); ctx.fill(); }
    }
    return;
  }
  // front
  ctx.moveTo(hx - r * 1.02, hy + (style === "long" ? r * 1.8 : r * 0.2));
  ctx.quadraticCurveTo(hx - r * 1.2, hy - r * 1.3, hx, hy - r * 1.18);
  ctx.quadraticCurveTo(hx + r * 1.2, hy - r * 1.3, hx + r * 1.02, hy + (style === "long" ? r * 1.8 : r * 0.2));
  ctx.lineTo(hx + r * 0.78, hy + (style === "long" ? r * 1.6 : r * 0.05));
  ctx.quadraticCurveTo(hx + r * 0.5, hy - r * 0.55, hx, hy - r * 0.62);
  ctx.quadraticCurveTo(hx - r * 0.5, hy - r * 0.55, hx - r * 0.78, hy + (style === "long" ? r * 1.6 : r * 0.05));
  ctx.closePath(); ctx.fill(); ctx.stroke();
  if (style === "bun") { ellipse(ctx, hx, hy - r * 1.22, r * 0.5, r * 0.42); ctx.fill(); ctx.stroke(); }
  if (style === "curly") {
    for (let i = 0; i < 6; i++) { ellipse(ctx, hx - r * 0.85 + i * r * 0.34, hy - r * 0.95 - Math.sin(i * 1.7) * 1.2, r * 0.32, r * 0.3); ctx.fill(); }
  }
}

function hat(ctx, dir, hx, hy, r) {
  ctx.fillStyle = "#7a5a3a"; ln(ctx, 1.3);
  ellipse(ctx, hx, hy - r * 0.62, r * 1.65, r * (dir === "side" ? 0.32 : 0.42)); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#8d6a45";
  ctx.beginPath(); ctx.roundRect(hx - r * 0.85, hy - r * 1.55, r * 1.7, r * 1.0, [r * 0.5, r * 0.5, 2, 2]); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#c9764a"; ctx.fillRect(hx - r * 0.85, hy - r * 0.86, r * 1.7, r * 0.22);
}

function toolHead(ctx, tool, x, y, ang, sz) {
  ctx.save(); ctx.translate(x, y); ctx.rotate(ang); ln(ctx, 1.2);
  if (tool === "broom") {
    ctx.fillStyle = "#d8b46a"; ctx.beginPath(); ctx.moveTo(-1, -3); ctx.lineTo(sz * 1.1, -sz * 0.55); ctx.lineTo(sz * 1.1, sz * 0.55); ctx.lineTo(-1, 3); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = "rgba(120,85,30,.55)"; ctx.lineWidth = 0.8;
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(2, i * 0.8); ctx.lineTo(sz * 1.1, i * sz * 0.22); ctx.stroke(); }
  } else if (tool === "scrub") {
    ctx.fillStyle = "#b47a48"; ctx.beginPath(); ctx.roundRect(-sz * 0.2, -sz * 0.45, sz * 0.9, sz * 0.9, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#e9d9a8"; ctx.fillRect(sz * 0.7, -sz * 0.42, sz * 0.25, sz * 0.84);
  } else if (tool === "cloth") {
    ctx.fillStyle = "#7fb3c2"; ctx.beginPath(); ctx.moveTo(-sz * 0.3, -sz * 0.4); ctx.quadraticCurveTo(sz * 0.5, -sz * 0.7, sz * 0.8, -sz * 0.1);
    ctx.quadraticCurveTo(sz * 0.6, sz * 0.6, -sz * 0.1, sz * 0.5); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (tool === "scraper") {
    ctx.fillStyle = "#9aa7ad"; ctx.beginPath(); ctx.moveTo(0, -sz * 0.18); ctx.lineTo(sz * 0.8, -sz * 0.42); ctx.lineTo(sz * 0.8, sz * 0.42); ctx.lineTo(0, sz * 0.18); ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (tool === "comb") {
    ctx.fillStyle = "#c9a063"; ctx.fillRect(0, -sz * 0.4, sz * 0.25, sz * 0.8); ctx.strokeRect(0, -sz * 0.4, sz * 0.25, sz * 0.8);
    for (let i = 0; i < 5; i++) { ctx.beginPath(); ctx.moveTo(sz * 0.25, -sz * 0.35 + i * sz * 0.17); ctx.lineTo(sz * 0.6, -sz * 0.35 + i * sz * 0.17); ctx.stroke(); }
  } else if (tool === "fruit") {
    fruit(ctx, sz * 0.3, 0, sz * 0.45);
  } else if (tool === "finish") {
    ctx.fillStyle = "#ad7d4c"; ctx.beginPath(); ctx.roundRect(-sz * 0.1, -sz * 0.35, sz * 0.5, sz * 0.7, 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "#e7d3a6"; ctx.fillRect(sz * 0.4, -sz * 0.33, sz * 0.55, sz * 0.66);
  }
  ctx.restore();
}

export function fruit(ctx, x, y, r) {
  const g = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
  g.addColorStop(0, "#ffe2a0"); g.addColorStop(0.55, "#f0a43a"); g.addColorStop(1, "#b9621f");
  ctx.fillStyle = g; ln(ctx, Math.max(0.8, r * 0.12)); ellipse(ctx, x, y, r, r * 0.92); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "#5b7a3a"; ctx.lineWidth = r * 0.18; ctx.beginPath(); ctx.moveTo(x, y - r * 0.85); ctx.quadraticCurveTo(x + r * 0.3, y - r * 1.3, x + r * 0.6, y - r * 1.25); ctx.stroke();
}

/**
 * Draw a colonist. opts: {look, dir:'side'|'front'|'back', facing:1|-1, phase, moving, act, actT,
 *   reach:[dx,dy] (target relative to feet, world units), tool, crouch, name}
 */
export function human(ctx, x, y, s, o) {
  const look = o.look || {};
  const skin = look.skin || "#e0b08a", hairC = look.hair || "#5a3a26", jacket = look.jacket || "#c9764a";
  const style = look.style || "short";
  const dir = o.dir || "side", f = o.facing || 1;
  const ph = o.phase || 0, mv = o.moving ? 1 : 0;
  const act = o.act;
  const t = o.actT || 0;
  ctx.save();
  ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 20, 6, 0.3);
  if (dir === "side") ctx.scale(f, 1);
  const crouch = act === "gather" ? 9 + Math.sin(t * 6) * 1.5 : act === "offer" ? 4 : o.crouch || 0;
  const bob = mv ? Math.abs(Math.sin(ph)) * -2.2 : Math.sin(t * 1.6) * 0.4;
  const hipY = -53 + crouch + bob, shY = -96 + crouch * 0.85 + bob, headY = -111 + crouch * 0.8 + bob;
  const hr = 10.6;
  const jacketD = shade(jacket, -0.22), jacketL = shade(jacket, 0.12);

  // ---------------------------------------------------------------- legs
  const legSide = (phase, back) => {
    const sw = mv ? Math.sin(phase) * 0.55 : 0;
    const lift = mv ? Math.max(0, Math.sin(phase + Math.PI / 2)) * 0.55 : 0;
    const kneeAng = sw + (crouch ? 0.5 : 0);
    const kx = Math.sin(kneeAng) * 26, ky = hipY + Math.cos(kneeAng) * 26;
    const shinAng = sw - lift - (crouch ? 0.6 : 0);
    const ax = kx + Math.sin(shinAng) * 26, ay = Math.min(-1, ky + Math.cos(shinAng) * 26);
    const col = back ? shade(PANTS, -0.18) : PANTS;
    limb(ctx, [[0, hipY], [kx, ky], [ax, ay]], 8.5, col);
    ctx.fillStyle = back ? shade(BOOTS, -0.2) : BOOTS; ln(ctx, 1.3);
    ctx.beginPath(); ctx.roundRect(ax - 4, ay - 4, 13, 7, [3, 4, 2, 2]); ctx.fill(); ctx.stroke();
  };
  const legFront = (side, phase) => {
    const lift = mv ? Math.max(0, Math.sin(phase)) * 5 : 0;
    const spread = crouch ? 8 : 5.5;
    const hx = side * spread, fy = -1 - lift;
    limb(ctx, [[hx, hipY + 2], [hx + side * (crouch ? 5 : 1.2), (hipY + fy) / 2 - (crouch ? 3 : 0)], [hx + side * 0.6, fy - 3]], 8.4, side < 0 ? shade(PANTS, -0.08) : PANTS);
    ctx.fillStyle = BOOTS; ln(ctx, 1.3);
    ctx.beginPath(); ctx.roundRect(hx - 5, fy - 5, 10, 6, 3); ctx.fill(); ctx.stroke();
  };
  if (dir === "side") legSide(ph + Math.PI, true);
  else { legFront(-1, ph); legFront(1, ph + Math.PI); }

  // ---------------------------------------------------------------- arms (back)
  const shoulderX = dir === "side" ? 1 : 12;
  const armTarget = () => {
    if (!o.reach) return null;
    let [dx, dy] = o.reach;
    dx = dx / s * (dir === "side" ? f : 1); dy = dy / s;
    return [dx, dy];
  };
  const drawArm = (sx, sy, swing, back, reachPt, holding) => {
    const col = back ? jacketD : jacket;
    let ex, ey, hx, hy;
    if (reachPt) {
      const [tx, ty] = reachPt;
      const d = Math.hypot(tx - sx, ty - sy) || 1;
      const L = Math.min(d, 40);
      const ux = (tx - sx) / d, uy = (ty - sy) / d;
      hx = sx + ux * L; hy = sy + uy * L;
      ex = sx + ux * L * 0.5 - uy * 4; ey = sy + uy * L * 0.5 + ux * 4 + 3;
    } else {
      const a = swing;
      ex = sx + Math.sin(a) * 18; ey = sy + Math.cos(a) * 18;
      hx = ex + Math.sin(a * 1.4 + 0.25) * 17; hy = ey + Math.cos(a * 1.4 + 0.25) * 17;
    }
    limb(ctx, [[sx, sy], [ex, ey], [hx, hy]], 6.2, col);
    ctx.fillStyle = back ? shade(skin, -0.12) : skin; ln(ctx, 1.2);
    ellipse(ctx, hx, hy, 3.3, 3.5); ctx.fill(); ctx.stroke();
    return [hx, hy];
  };
  const swingA = mv ? Math.sin(ph) * 0.5 : 0.05;
  if (dir === "side") drawArm(shoulderX - 3, shY + 3, -swingA, true, null);

  // ---------------------------------------------------------------- torso
  ctx.fillStyle = skin; ln(ctx, 1.2);
  ctx.beginPath(); ctx.rect(-3.4, shY - 8, 6.8, 9); ctx.fill(); ctx.stroke();
  const side = dir === "side";
  const sw = side ? 10.5 : 16.5, ww = side ? 9 : 12.5, hw = side ? 10.5 : 14;
  const waistY = shY + 27, hemY = hipY + 7;
  ctx.fillStyle = jacket; ln(ctx, 1.6);
  ctx.beginPath();
  ctx.moveTo(-sw + 3, shY);
  ctx.quadraticCurveTo(-sw - 1, shY + 1, -sw, shY + 7);
  ctx.bezierCurveTo(-sw + 1, shY + 18, -ww, waistY - 6, -ww, waistY);
  ctx.quadraticCurveTo(-hw, hemY - 6, -hw, hemY);
  ctx.quadraticCurveTo(0, hemY + 2.5, hw, hemY);
  ctx.quadraticCurveTo(hw, hemY - 6, ww, waistY);
  ctx.bezierCurveTo(ww, waistY - 6, sw - 1, shY + 18, sw, shY + 7);
  ctx.quadraticCurveTo(sw + 1, shY + 1, sw - 3, shY);
  ctx.quadraticCurveTo(0, shY - 3, -sw + 3, shY);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  const tg = ctx.createLinearGradient(-sw, 0, sw, 0);
  tg.addColorStop(0, "rgba(255,255,255,0.0)"); tg.addColorStop(0.35, "rgba(255,255,255,0.14)"); tg.addColorStop(1, "rgba(0,0,0,0.14)");
  ctx.fillStyle = tg; ctx.fill();
  if (dir !== "back") {
    ctx.fillStyle = SHIRT; ctx.beginPath();
    if (dir === "front") { ctx.moveTo(-5.5, shY - 1); ctx.lineTo(0, shY + 12); ctx.lineTo(5.5, shY - 1); }
    else { ctx.moveTo(3, shY); ctx.lineTo(8.5, shY + 9); ctx.lineTo(10, shY + 2); }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = jacketD; ctx.lineWidth = 1.3;
    if (dir === "front") {
      ctx.beginPath(); ctx.moveTo(0, shY + 12); ctx.lineTo(0, hemY); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-6, shY - 1); ctx.lineTo(-1, shY + 13); ctx.moveTo(6, shY - 1); ctx.lineTo(1, shY + 13); ctx.stroke();
      ctx.fillStyle = jacketD; ctx.beginPath(); ctx.roundRect(-11, waistY + 4, 7, 6, 1.5); ctx.fill();
    } else {
      ctx.beginPath(); ctx.moveTo(7, shY + 3); ctx.quadraticCurveTo(9, waistY, 6, hemY); ctx.stroke();
    }
  }
  ctx.fillStyle = "#5a4330"; ctx.fillRect(-ww + 0.5, waistY + 1, (ww - 0.5) * 2, 3.2);
  ctx.fillStyle = "#e9c77f"; ctx.fillRect(dir === "side" ? 4 : -1.8, waistY + 1, 3.6, 3.2);

  // scarf (cosmetic)
  if (look.cosmetic === "scarf") {
    ctx.fillStyle = "#d9534f"; ln(ctx, 1.2);
    ctx.beginPath(); ctx.roundRect(-sw + 2, shY - 4, (sw - 2) * 2, 7, 3); ctx.fill(); ctx.stroke();
    if (dir !== "front") {
      const w = Math.sin((o.time || 0) * 5) * 2 + (mv ? 4 : 0);
      ctx.beginPath(); ctx.moveTo(-6, shY); ctx.quadraticCurveTo(-14 - w, shY + 6, -18 - w, shY + 14); ctx.lineTo(-13 - w, shY + 15); ctx.quadraticCurveTo(-9, shY + 7, -2, shY + 2); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else {
      ctx.beginPath(); ctx.roundRect(3, shY + 1, 6, 16, 2); ctx.fill(); ctx.stroke();
    }
    ctx.fillStyle = "#f4c95d"; ctx.fillRect(-sw + 3, shY - 1, (sw - 3) * 2, 1.4);
  }

  // ---------------------------------------------------------------- head
  ctx.fillStyle = skin; ln(ctx, 1.3);
  const hx = dir === "side" ? 2 : 0;
  ellipse(ctx, hx, headY, hr * (dir === "side" ? 0.92 : 0.95), hr); ctx.fill(); ctx.stroke();
  if (dir === "side") {
    // nose & jaw
    ctx.beginPath(); ctx.moveTo(hx + hr * 0.85, headY - 1); ctx.quadraticCurveTo(hx + hr * 1.18, headY + 2, hx + hr * 0.86, headY + 3.4); ctx.fillStyle = skin; ctx.fill(); ctx.stroke();
  }
  hairShape(ctx, style, dir, hairC, hx, headY, hr);
  if (dir !== "back") {
    ctx.fillStyle = "#2a211c";
    const blink = ((o.time || 0) * 0.7 + (o.seed || 0)) % 4 < 0.12;
    if (dir === "side") {
      if (blink) ctx.fillRect(hx + hr * 0.38, headY - 0.5, 3, 0.9); else { ellipse(ctx, hx + hr * 0.48, headY - 0.6, 1.25, 1.55); ctx.fill(); }
      ctx.fillStyle = shade(skin, -0.18); ellipse(ctx, hx - hr * 0.12, headY + 0.5, 2.1, 2.7); ctx.fill();
      ctx.strokeStyle = "rgba(120,60,50,.55)"; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.moveTo(hx + hr * 0.55, headY + 4.6); ctx.lineTo(hx + hr * 0.78, headY + 4.3); ctx.stroke();
    } else {
      if (blink) { ctx.fillRect(hx - 4.3, headY - 0.5, 3, 0.9); ctx.fillRect(hx + 1.3, headY - 0.5, 3, 0.9); }
      else { ellipse(ctx, hx - 3.1, headY - 0.6, 1.2, 1.5); ctx.fill(); ellipse(ctx, hx + 3.1, headY - 0.6, 1.2, 1.5); ctx.fill(); }
      ctx.fillStyle = "rgba(220,120,110,.22)"; ellipse(ctx, hx - 5.4, headY + 2.8, 2, 1.2); ctx.fill(); ellipse(ctx, hx + 5.4, headY + 2.8, 2, 1.2); ctx.fill();
      ctx.strokeStyle = "rgba(120,60,50,.6)"; ctx.lineWidth = 0.9; ctx.beginPath(); ctx.arc(hx, headY + 2.6, 2.4, 0.25, Math.PI - 0.25); ctx.stroke();
    }
  }
  if (look.cosmetic === "hat") hat(ctx, dir, hx, headY, hr);

  // ---------------------------------------------------------------- front arm & tool
  const reach = armTarget();
  let hand;
  if (act === "scrub" && reach) {
    const wob = Math.sin(t * 18) * 3;
    hand = drawArm(shoulderX + 2, shY + 4, 0, false, [reach[0] + wob, reach[1] + Math.cos(t * 18) * 2]);
  } else if (act === "offer") {
    hand = drawArm(shoulderX + 2, shY + 4, 0, false, [32, shY + 16]);
  } else if (act === "gather") {
    hand = drawArm(shoulderX + 2, shY + 4, 0, false, [22 + Math.sin(t * 8) * 3, -12]);
  } else if (act === "wave") {
    hand = drawArm(shoulderX + 2, shY + 4, 0, false, [16 + Math.sin(t * 10) * 5, shY - 22]);
  } else if (act === "pump") {
    hand = drawArm(shoulderX + 2, shY + 4, 0, false, [24, shY + 10 + Math.sin(t * 7) * 9]);
  } else {
    if (dir === "side") hand = drawArm(shoulderX + 2, shY + 4, swingA, false, null);
    else {
      const sF = mv ? Math.sin(ph) * 0.12 : 0;
      drawArm(-14.5, shY + 4, -0.16 - sF, false, null);
      hand = drawArm(14.5, shY + 4, 0.16 - sF, false, null);
    }
  }
  const tool = o.tool;
  if (act === "offer") toolHead(ctx, "fruit", hand[0], hand[1] - 2, 0, 12);
  else if (tool && tool !== "hand" && hand) {
    if (act === "scrub" && reach) {
      const d = Math.hypot(reach[0] - hand[0], reach[1] - hand[1]);
      const ang = Math.atan2(reach[1] - hand[1], reach[0] - hand[0]);
      if (d > 6) {
        ctx.strokeStyle = INK; ctx.lineWidth = 4.2; ctx.beginPath(); ctx.moveTo(hand[0], hand[1]); ctx.lineTo(reach[0], reach[1]); ctx.stroke();
        ctx.strokeStyle = "#9b7650"; ctx.lineWidth = 2.4; ctx.stroke();
      }
      toolHead(ctx, tool, reach[0], reach[1], ang, 11);
    } else if (!act) {
      const ang = dir === "side" ? 1.25 : 1.4;
      if (tool === "broom") {
        ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(hand[0], hand[1] - 26); ctx.lineTo(hand[0] + 2, hand[1] + 22); ctx.stroke();
        ctx.strokeStyle = "#9b7650"; ctx.lineWidth = 2.3; ctx.stroke();
        toolHead(ctx, "broom", hand[0] + 2, hand[1] + 20, ang, 10);
      } else toolHead(ctx, tool, hand[0], hand[1], ang, 10);
    }
  }
  ctx.restore();
}

// =========================================================================
// Sailback
// =========================================================================
export const MOOD_COLORS = {
  calm: "#6cc3b8", curious: "#f2c45a", alarmed: "#ec6a4c", happy: "#f08fb0",
  sleepy: "#a99be0", hungry: "#ef9f45", content: "#8fd0a0",
};
const BODY = {
  gold: ["#d8b98a", "#c8873e"], silver: ["#c4ccd0", "#7f97a8"], indigo: ["#9ea8c4", "#4f5f99"],
  rose: ["#d6b1b4", "#a75a73"], jade: ["#b9c9ae", "#5f8a63"],
};

/**
 * opts: {facing, phase, moving, speed, mood, markings, eat (0..1), sleep (0..1), sail (0..1 raised),
 *        look (0..1 head up/alert), time, blink, scale extra, juvenile}
 */
export function sailback(ctx, x, y, s, o) {
  const [body, mark] = BODY[o.markings] || BODY.gold;
  const bodyD = shade(body.startsWith("#") ? body : "#d8b98a", -0.2);
  const f = o.facing || 1, ph = o.phase || 0, mv = o.moving ? Math.min(1, o.speed || 1) : 0;
  const eat = o.eat || 0, sleep = o.sleep || 0, raise = o.sail ?? 0.6, t = o.time || 0;
  const moodC = MOOD_COLORS[o.mood] || MOOD_COLORS.calm;
  ctx.save(); ctx.translate(x, y); ctx.scale(s * f, s);
  shadow(ctx, 0, 0, 1, 66, 10, 0.3);
  const lie = sleep * 26;
  const bodyY = -58 + lie + (mv ? Math.sin(ph * 2) * 1.6 : Math.sin(t * 1.3) * 0.8);

  // legs: digitigrade, alternating diagonal pairs
  const leg = (bx, phase, back, fore) => {
    const sw = mv ? Math.sin(phase) * 0.5 : 0;
    const lift = mv ? Math.max(0, Math.cos(phase)) * 0.5 : 0;
    const col = back ? shade(body, -0.28) : shade(body, -0.06);
    if (sleep > 0.5) {
      limb(ctx, [[bx, bodyY + 10], [bx + 12, -6], [bx + 26, -4]], 7, col); return;
    }
    const k1 = [bx + Math.sin(sw) * 16 + (fore ? 3 : -4), bodyY + 16 + 16];
    const k2 = [k1[0] + Math.sin(sw - lift) * 14 + (fore ? -2 : 6), -8 - lift * 6];
    const foot = [k2[0] + (fore ? 4 : 5), -1 - lift * 5];
    limb(ctx, [[bx, bodyY + 8], k1, k2, foot], 7.5 - (fore ? 0.8 : 0), col);
  };
  leg(-34, ph + Math.PI, true, false); leg(34, ph, true, true);

  // tail
  const tailSw = Math.sin(t * 1.7 + ph) * 6 * (1 - sleep);
  ctx.fillStyle = body; ln(ctx, 1.6);
  ctx.beginPath();
  ctx.moveTo(-48, bodyY - 10);
  ctx.quadraticCurveTo(-86, bodyY - 8 + tailSw * 0.4, -112, bodyY + 4 + tailSw);
  ctx.quadraticCurveTo(-90, bodyY + 10 + tailSw * 0.4, -46, bodyY + 12);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // tail fin
  ctx.fillStyle = moodC; ctx.globalAlpha = 0.6;
  ctx.beginPath(); ctx.moveTo(-96, bodyY + 1 + tailSw * 0.8); ctx.lineTo(-120, bodyY - 12 + tailSw); ctx.lineTo(-112, bodyY + 4 + tailSw); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1; ctx.stroke();

  // sail: membrane on spines, mood-coloured and translucent
  const sailH = (22 + 40 * raise) * (1 - sleep * 0.75);
  const spines = 8;
  const pts = [];
  for (let i = 0; i < spines; i++) {
    const u = i / (spines - 1);
    const bx = -40 + u * 80, base = bodyY - 20 - Math.sin(u * Math.PI) * 6;
    const h = sailH * (0.35 + 0.65 * Math.sin(u * Math.PI)) * (0.92 + 0.08 * Math.sin(t * 3 + i));
    const lean = (u - 0.5) * 18 - 8 + Math.sin(t * 2.2 + i * 0.7) * 2 * raise;
    pts.push([bx, base, bx + lean, base - h]);
  }
  const sg = ctx.createLinearGradient(0, bodyY - 20 - sailH, 0, bodyY - 18);
  sg.addColorStop(0, shade(moodC, 0.35)); sg.addColorStop(0.6, moodC); sg.addColorStop(1, shade(moodC, -0.25));
  ctx.fillStyle = sg; ctx.globalAlpha = 0.72;
  ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], q = pts[i + 1];
    if (q) ctx.quadraticCurveTo(p[2], p[3] - 2, (p[2] + q[2]) / 2, (p[3] + q[3]) / 2 + 3);
    else ctx.lineTo(p[2], p[3]);
  }
  ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1; ln(ctx, 1.3); ctx.stroke();
  ctx.strokeStyle = shade(mark, -0.35); ctx.lineWidth = 1.6;
  for (const p of pts) { ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[2], p[3]); ctx.stroke(); }
  // glow when happy
  if (o.mood === "happy" || o.mood === "curious") {
    ctx.globalCompositeOperation = "lighter"; ctx.globalAlpha = 0.12;
    ctx.fillStyle = moodC; ellipse(ctx, 0, bodyY - 20 - sailH * 0.5, 50, sailH * 0.7); ctx.fill();
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }

  // body
  const bg = ctx.createLinearGradient(0, bodyY - 26, 0, bodyY + 24);
  bg.addColorStop(0, shade(body, 0.12)); bg.addColorStop(0.6, body); bg.addColorStop(1, shade(body, -0.18));
  ctx.fillStyle = bg; ln(ctx, 1.8);
  ctx.beginPath();
  ctx.moveTo(-54, bodyY - 4);
  ctx.bezierCurveTo(-56, bodyY - 26, 30, bodyY - 30, 54, bodyY - 14);
  ctx.bezierCurveTo(66, bodyY - 4, 60, bodyY + 20, 34, bodyY + 22);
  ctx.bezierCurveTo(10, bodyY + 27, -30, bodyY + 26, -46, bodyY + 16);
  ctx.bezierCurveTo(-56, bodyY + 10, -56, bodyY + 4, -54, bodyY - 4);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // belly
  ctx.save(); ctx.clip();
  ctx.fillStyle = "rgba(255,248,228,.35)"; ellipse(ctx, 4, bodyY + 22, 46, 12); ctx.fill();
  // dapple markings
  ctx.fillStyle = mark; ctx.globalAlpha = 0.55;
  const dots = [[-30, -10, 7, 4], [-14, -14, 5, 3.4], [2, -13, 6, 3.5], [18, -10, 5, 3], [-24, 0, 4, 2.6], [-6, -3, 3.6, 2.4], [26, -1, 4, 2.4], [-40, -4, 4, 3]];
  for (const [dx, dy, rx, ry] of dots) { ellipse(ctx, dx, bodyY + dy, rx, ry, 0.2); ctx.fill(); }
  ctx.globalAlpha = 1; ctx.restore();

  leg(-24, ph, false, false); leg(44, ph + Math.PI, false, true);

  // neck + head
  const headDrop = eat * 66 + sleep * 40;
  const alert = o.look || 0;
  const nx0 = 46, ny0 = bodyY - 12;
  const hx = 84 - eat * 10 + alert * 4 - sleep * 26, hy = bodyY - 48 + headDrop - alert * 8 + (mv ? Math.sin(ph * 2 + 1) * 2 : Math.sin(t * 1.1) * 1.2);
  ctx.fillStyle = body; ln(ctx, 1.7);
  ctx.beginPath();
  ctx.moveTo(nx0 - 12, ny0 + 2);
  ctx.quadraticCurveTo(nx0 + 6 + eat * 10, (ny0 + hy) / 2 - 8, hx - 8, hy - 2);
  ctx.lineTo(hx + 4, hy + 12);
  ctx.quadraticCurveTo(nx0 + 24 + eat * 14, (ny0 + hy) / 2 + 14, nx0 + 14, ny0 + 18);
  ctx.closePath(); ctx.fill(); ctx.stroke();
  // head
  const ha = -0.12 + eat * 0.9 + sleep * 0.4 - alert * 0.1;
  ctx.save(); ctx.translate(hx, hy); ctx.rotate(ha);
  const hg = ctx.createLinearGradient(0, -12, 0, 12);
  hg.addColorStop(0, shade(body, 0.15)); hg.addColorStop(1, shade(body, -0.12));
  ctx.fillStyle = hg; ln(ctx, 1.6);
  ctx.beginPath();
  ctx.moveTo(-10, -9); ctx.bezierCurveTo(4, -15, 22, -10, 30, -1); ctx.bezierCurveTo(33, 4, 28, 9, 20, 9);
  ctx.bezierCurveTo(8, 11, -6, 12, -12, 6); ctx.bezierCurveTo(-15, 1, -14, -6, -10, -9); ctx.closePath(); ctx.fill(); ctx.stroke();
  // ear frills (perk with alertness, flatten when alarmed)
  const perk = o.mood === "alarmed" ? -0.6 : 0.2 + alert * 0.5;
  ctx.fillStyle = moodC; ctx.globalAlpha = 0.8;
  ctx.beginPath(); ctx.moveTo(-6, -8); ctx.quadraticCurveTo(-16, -22 - perk * 8, -24, -16 - perk * 10); ctx.quadraticCurveTo(-16, -10, -10, -2); ctx.closePath(); ctx.fill();
  ctx.globalAlpha = 1; ctx.stroke();
  // eye
  const closed = sleep > 0.5 || (o.blink && !sleep);
  if (closed) { ctx.strokeStyle = INK; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.arc(6, -2, 4, 0.2, Math.PI - 0.2); ctx.stroke(); }
  else {
    ctx.fillStyle = "#1c1a22"; ellipse(ctx, 6, -2, 4.2, 4.8); ctx.fill();
    ctx.fillStyle = "rgba(255,255,255,.9)"; ellipse(ctx, 7.4, -3.8, 1.5, 1.6); ctx.fill();
    ctx.fillStyle = shade(moodC, -0.1); ctx.globalAlpha = 0.6; ellipse(ctx, 5, 0.5, 2, 1.4); ctx.fill(); ctx.globalAlpha = 1;
  }
  // nostril & mouth
  ctx.fillStyle = "rgba(40,30,30,.6)"; ellipse(ctx, 27, -1, 1.3, 0.9); ctx.fill();
  ctx.strokeStyle = "rgba(60,40,40,.6)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(30, 5); ctx.quadraticCurveTo(24, 7, 18, 6); ctx.stroke();
  if (eat > 0.6 && Math.sin(t * 12) > 0) { ctx.fillStyle = "#f0a43a"; ellipse(ctx, 31, 4, 3, 2.4); ctx.fill(); }
  ctx.restore();
  // sleep z
  ctx.restore();
}

// =========================================================================
// Homestead props
// =========================================================================
function plank(ctx, x, y, w, h, c) {
  ctx.fillStyle = c; ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = "rgba(60,40,20,.25)"; ctx.lineWidth = 0.7;
  for (let i = 1; i < 4; i++) { ctx.beginPath(); ctx.moveTo(x + 2, y + (h * i) / 4); ctx.lineTo(x + w - 2, y + (h * i) / 4 + 0.6); ctx.stroke(); }
}

/** The cottage, drawn in world coordinates (it never scales; it lives at one depth). */
export function cottage(ctx, st) {
  const lit = st.lit || 0;          // 0..1 window glow at night with power
  ctx.save();
  // ground contact
  shadow(ctx, 255, 322, 1, 190, 22, 0.32);
  // --- side wall (receding to the right/back)
  ctx.fillStyle = "#d7c9a4"; ln(ctx, 2);
  ctx.beginPath(); ctx.moveTo(384, 318); ctx.lineTo(408, 300); ctx.lineTo(408, 214); ctx.lineTo(384, 222); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "rgba(60,70,60,.18)"; ctx.fill();
  // --- front wall
  const wg = ctx.createLinearGradient(0, 200, 0, 320);
  wg.addColorStop(0, "#f6ecd0"); wg.addColorStop(1, "#e2d2ab");
  ctx.fillStyle = wg; ctx.beginPath(); ctx.rect(118, 214, 266, 104); ctx.fill(); ctx.stroke();
  // timber frame
  ctx.fillStyle = "#8a6440";
  for (const bx of [118, 196, 296, 376]) { ctx.fillRect(bx, 214, 8, 104); ctx.strokeRect(bx, 214, 8, 104); }
  ctx.fillRect(118, 256, 266, 6); ctx.strokeRect(118, 256, 266, 6);
  // plaster texture
  ctx.strokeStyle = "rgba(150,120,80,.18)"; ctx.lineWidth = 0.8;
  for (let i = 0; i < 40; i++) { const px = 130 + ((i * 53) % 240), py = 220 + ((i * 31) % 90); ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + 5, py + 1); ctx.stroke(); }
  // stone footing
  ctx.fillStyle = "#a59c8a"; ctx.beginPath(); ctx.rect(114, 306, 274, 14); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "rgba(40,40,40,.3)"; ctx.lineWidth = 1;
  for (let i = 0; i < 12; i++) { ctx.beginPath(); ctx.moveTo(122 + i * 23, 306); ctx.lineTo(120 + i * 23, 320); ctx.stroke(); }
  // --- windows
  const win = (x, y, w, h) => {
    ctx.fillStyle = "#6d4e32"; ln(ctx, 1.8); ctx.beginPath(); ctx.roundRect(x - 4, y - 4, w + 8, h + 8, [w / 2, w / 2, 3, 3]); ctx.fill(); ctx.stroke();
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    if (lit > 0.05) { g.addColorStop(0, mix("#86b3bd", "#ffd98a", lit)); g.addColorStop(1, mix("#41687a", "#f2a54c", lit)); }
    else { g.addColorStop(0, "#a8d0d6"); g.addColorStop(0.5, "#6f9ead"); g.addColorStop(1, "#40667a"); }
    ctx.fillStyle = g; ctx.beginPath(); ctx.roundRect(x, y, w, h, [w / 2, w / 2, 1, 1]); ctx.fill();
    ctx.strokeStyle = "#6d4e32"; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.moveTo(x, y + h * 0.55); ctx.lineTo(x + w, y + h * 0.55); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.35)"; ctx.beginPath(); ctx.moveTo(x + 4, y + h * 0.5); ctx.lineTo(x + w * 0.4, y + 8); ctx.lineTo(x + w * 0.4 + 4, y + 10); ctx.lineTo(x + 7, y + h * 0.52); ctx.fill();
    // sill + flower box
    ctx.fillStyle = "#8a6440"; ln(ctx, 1.4); ctx.fillRect(x - 6, y + h + 3, w + 12, 6); ctx.strokeRect(x - 6, y + h + 3, w + 12, 6);
    for (let i = 0; i < 5; i++) { ctx.fillStyle = ["#e8724c", "#f2c45a", "#d9534f", "#f6e7b8", "#e8724c"][i]; ellipse(ctx, x + 2 + i * (w / 4), y + h + 1, 3.4, 3); ctx.fill(); }
  };
  win(140, 226, 40, 50);
  win(318, 226, 40, 50);
  // --- door
  ctx.fillStyle = "#6d4e32"; ln(ctx, 2); ctx.beginPath(); ctx.roundRect(222, 236, 50, 84, [25, 25, 2, 2]); ctx.fill(); ctx.stroke();
  const dg = ctx.createLinearGradient(226, 240, 268, 318);
  dg.addColorStop(0, "#4f8a8c"); dg.addColorStop(1, "#2f5c64");
  ctx.fillStyle = dg; ctx.beginPath(); ctx.roundRect(227, 241, 40, 78, [20, 20, 1, 1]); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "rgba(10,30,35,.35)"; ctx.lineWidth = 1.2;
  for (const dx of [237, 247, 257]) { ctx.beginPath(); ctx.moveTo(dx, 248); ctx.lineTo(dx, 316); ctx.stroke(); }
  ctx.fillStyle = "#e9c77f"; ellipse(ctx, 260, 282, 2.6, 2.6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = lit > 0.05 ? `rgba(255,214,140,${0.5 + lit * 0.5})` : "rgba(200,225,230,.7)";
  ctx.beginPath(); ctx.arc(247, 256, 9, Math.PI, 0); ctx.fill();
  // step
  ctx.fillStyle = "#b8ad97"; ln(ctx, 1.5); ctx.beginPath(); ctx.roundRect(214, 318, 66, 8, 3); ctx.fill(); ctx.stroke();
  // --- roof: turf-and-solar tiles, overhanging
  ctx.fillStyle = "#3f6a6f"; ln(ctx, 2.2);
  ctx.beginPath(); ctx.moveTo(98, 222); ctx.lineTo(251, 126); ctx.lineTo(404, 222); ctx.lineTo(420, 212); ctx.lineTo(264, 116); ctx.lineTo(251, 116); ctx.closePath(); ctx.fill(); ctx.stroke();
  const rg = ctx.createLinearGradient(0, 120, 0, 224);
  rg.addColorStop(0, "#5f8f82"); rg.addColorStop(1, "#3c6b66");
  ctx.fillStyle = rg; ctx.beginPath(); ctx.moveTo(92, 226); ctx.lineTo(251, 124); ctx.lineTo(410, 226); ctx.closePath(); ctx.fill(); ctx.stroke();
  // shingle rows
  ctx.save(); ctx.beginPath(); ctx.moveTo(92, 226); ctx.lineTo(251, 124); ctx.lineTo(410, 226); ctx.closePath(); ctx.clip();
  ctx.strokeStyle = "rgba(20,45,45,.35)"; ctx.lineWidth = 1.1;
  for (let yy = 136; yy < 228; yy += 10) { ctx.beginPath(); ctx.moveTo(80, yy); ctx.lineTo(420, yy); ctx.stroke(); }
  for (let yy = 136, row = 0; yy < 228; yy += 10, row++) for (let xx = 80 + (row % 2) * 9; xx < 420; xx += 18) { ctx.beginPath(); ctx.moveTo(xx, yy); ctx.lineTo(xx, yy + 10); ctx.stroke(); }
  // moss tufts on the roof edge
  ctx.fillStyle = "rgba(140,170,90,.7)";
  for (let i = 0; i < 14; i++) ellipse(ctx, 110 + i * 21, 220 - (i % 3) * 2, 8, 3.5), ctx.fill();
  ctx.restore();
  // ridge cap & chimney pipe
  ctx.fillStyle = "#8a6440"; ln(ctx, 1.8); ctx.beginPath(); ctx.moveTo(86, 228); ctx.lineTo(251, 121); ctx.lineTo(416, 228); ctx.lineTo(410, 232); ctx.lineTo(251, 130); ctx.lineTo(92, 232); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#9aa7ad"; ctx.beginPath(); ctx.rect(318, 136, 12, 34); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#7d8a90"; ctx.beginPath(); ctx.rect(314, 132, 20, 7); ctx.fill(); ctx.stroke();
  // little wind vane
  ctx.strokeStyle = INK; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(251, 121); ctx.lineTo(251, 98); ctx.stroke();
  ctx.fillStyle = "#e9c77f"; ctx.beginPath(); ctx.moveTo(251, 100); ctx.lineTo(268, 104); ctx.lineTo(251, 108); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
}

export function solarArray(ctx, st) {
  ctx.save();
  shadow(ctx, 495, 300, 1, 86, 12, 0.3);
  ln(ctx, 2);
  // frame legs
  ctx.strokeStyle = INK; ctx.lineWidth = 4.5;
  for (const lx of [436, 492, 552]) { ctx.beginPath(); ctx.moveTo(lx, 300); ctx.lineTo(lx + 2, 278); ctx.stroke(); }
  ctx.strokeStyle = "#7d8a90"; ctx.lineWidth = 2.6;
  for (const lx of [436, 492, 552]) { ctx.beginPath(); ctx.moveTo(lx, 300); ctx.lineTo(lx + 2, 278); ctx.stroke(); }
  // panels
  const pg = ctx.createLinearGradient(430, 236, 560, 284);
  pg.addColorStop(0, "#3f6c94"); pg.addColorStop(0.5, "#2a4d74"); pg.addColorStop(1, "#1f3a5a");
  ctx.fillStyle = pg; ctx.strokeStyle = INK; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(432, 238); ctx.lineTo(558, 238); ctx.lineTo(568, 282); ctx.lineTo(422, 282); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "rgba(170,200,230,.4)"; ctx.lineWidth = 0.9;
  for (let i = 1; i < 6; i++) { const u = i / 6; ctx.beginPath(); ctx.moveTo(432 + 126 * u - 10 * u + 10 * u, 238); ctx.lineTo(422 + 146 * u, 282); ctx.stroke(); }
  for (let j = 1; j < 3; j++) { const v = j / 3; ctx.beginPath(); ctx.moveTo(432 - 10 * v, 238 + 44 * v); ctx.lineTo(558 + 10 * v, 238 + 44 * v); ctx.stroke(); }
  ctx.strokeStyle = "#c8d0d4"; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.moveTo(495, 238); ctx.lineTo(495, 282); ctx.stroke();
  // shine
  ctx.fillStyle = "rgba(255,255,255,.18)"; ctx.beginPath(); ctx.moveTo(440, 240); ctx.lineTo(470, 240); ctx.lineTo(452, 280); ctx.lineTo(428, 280); ctx.fill();
  // status light
  ctx.fillStyle = st.powered ? "#9cf0a0" : "#c45a4a";
  ellipse(ctx, 562, 292, 3.2, 3.2); ctx.fill(); ctx.strokeStyle = INK; ctx.lineWidth = 1; ctx.stroke();
  if (st.powered) { ctx.globalCompositeOperation = "lighter"; ctx.fillStyle = "rgba(150,255,160,.35)"; ellipse(ctx, 562, 292, 8, 8); ctx.fill(); ctx.globalCompositeOperation = "source-over"; }
  ctx.restore();
}

export function pump(ctx, st, t) {
  ctx.save();
  shadow(ctx, 640, 360, 1, 30, 7, 0.32);
  ln(ctx, 1.8);
  // stone base
  ctx.fillStyle = "#a59c8a"; ctx.beginPath(); ctx.ellipse(640, 356, 24, 8, 0, 0, TAU); ctx.fill(); ctx.stroke();
  // body
  const bg = ctx.createLinearGradient(622, 0, 660, 0);
  bg.addColorStop(0, "#5f7d86"); bg.addColorStop(0.45, "#86a4ac"); bg.addColorStop(1, "#4a646c");
  ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(624, 296, 34, 60, [8, 8, 3, 3]); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#3e5560"; ctx.fillRect(624, 318, 34, 4); ctx.fillRect(624, 336, 34, 4);
  // spout
  ctx.fillStyle = "#6f8d96"; ctx.beginPath(); ctx.moveTo(658, 310); ctx.lineTo(678, 312); ctx.lineTo(680, 322); ctx.lineTo(672, 322); ctx.lineTo(670, 318); ctx.lineTo(658, 318); ctx.closePath(); ctx.fill(); ctx.stroke();
  // handle
  const a = st.pumping ? Math.sin(t * 7) * 0.35 : st.repaired ? -0.25 : 0.45;
  ctx.save(); ctx.translate(632, 298); ctx.rotate(a);
  ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(-36, -10); ctx.stroke();
  ctx.strokeStyle = "#8a6440"; ctx.lineWidth = 3; ctx.stroke();
  ctx.restore();
  ctx.fillStyle = "#3e5560"; ellipse(ctx, 632, 298, 4, 4); ctx.fill(); ctx.stroke();
  // water
  if (st.repaired) {
    ctx.fillStyle = "rgba(120,190,215,.5)"; ctx.beginPath(); ctx.ellipse(676, 352, 16, 5, 0, 0, TAU); ctx.fill();
    if (st.pumping) {
      ctx.strokeStyle = "rgba(170,225,240,.85)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(676, 322);
      ctx.quadraticCurveTo(678, 338, 676, 350); ctx.stroke();
    }
  } else {
    ctx.strokeStyle = "rgba(90,60,40,.5)"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(677, 322); ctx.lineTo(676, 330); ctx.stroke();
  }
  ctx.restore();
}

export function workbench(ctx, st) {
  ctx.save();
  shadow(ctx, 205, 458, 1, 78, 10, 0.32);
  ln(ctx, 2);
  const legC = "#7a5638";
  const tilt = st.restored ? 0 : 6;
  for (const [lx, ly] of [[150, 458], [258, 458], [166, 446], [246, 446]]) {
    ctx.fillStyle = legC; ctx.beginPath(); ctx.rect(lx - 4, 418, 8, ly - 418 - (lx === 258 ? tilt : 0)); ctx.fill(); ctx.stroke();
  }
  // shelf
  ctx.fillStyle = "#8f6a46"; ctx.beginPath(); ctx.rect(150, 440, 106, 6); ctx.fill(); ctx.stroke();
  // top
  ctx.save(); ctx.translate(205, 410); ctx.rotate(st.restored ? 0 : 0.035);
  ctx.fillStyle = "#b98d5c"; ctx.beginPath(); ctx.moveTo(-59, -12); ctx.lineTo(59, -12); ctx.lineTo(65, 10); ctx.lineTo(-65, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#9b7349"; ctx.fillRect(-65, 10, 130, 7); ctx.strokeRect(-65, 10, 130, 7);
  ctx.strokeStyle = "rgba(80,50,25,.3)"; ctx.lineWidth = 0.8;
  for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(-58, i * 4); ctx.lineTo(58, i * 4 + 1); ctx.stroke(); }
  if (st.restored) {
    // tools laid out
    ctx.fillStyle = "#9aa7ad"; ctx.save(); ctx.rotate(-0.2); ctx.fillRect(-40, -6, 22, 4); ctx.restore();
    ctx.fillStyle = "#c06a40"; ctx.fillRect(10, -7, 6, 10);
    ctx.fillStyle = "#e9d9a8"; ctx.fillRect(26, -4, 18, 3);
  }
  ctx.restore();
  // vise
  ctx.fillStyle = "#5f7d86"; ln(ctx, 1.4); ctx.beginPath(); ctx.rect(256, 410, 12, 14); ctx.fill(); ctx.stroke();
  ctx.restore();
}

export function salvage(ctx, st) {
  ctx.save();
  shadow(ctx, 830, 488, 1, 74, 12, 0.32);
  ln(ctx, 1.8);
  // big crate
  ctx.fillStyle = "#8e9a8a"; ctx.beginPath(); ctx.moveTo(778, 488); ctx.lineTo(778, 448); ctx.lineTo(834, 444); ctx.lineTo(836, 486); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#a9b4a2"; ctx.beginPath(); ctx.moveTo(778, 448); ctx.lineTo(794, 436); ctx.lineTo(848, 434); ctx.lineTo(834, 444); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#77836f"; ctx.beginPath(); ctx.moveTo(834, 444); ctx.lineTo(848, 434); ctx.lineTo(850, 474); ctx.lineTo(836, 486); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#d6a24a"; ctx.fillRect(788, 458, 30, 5);
  ctx.fillStyle = "rgba(40,40,40,.45)"; ctx.font = "bold 9px sans-serif"; ctx.fillText("COL-7", 790, 476);
  // pipes and panel scraps
  ctx.strokeStyle = INK; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(840, 490); ctx.lineTo(892, 478); ctx.stroke();
  ctx.strokeStyle = "#9aa7ad"; ctx.lineWidth = 5; ctx.stroke();
  ctx.fillStyle = "#4b6a86"; ctx.beginPath(); ctx.moveTo(852, 472); ctx.lineTo(884, 456); ctx.lineTo(892, 470); ctx.lineTo(860, 484); ctx.closePath(); ctx.fill(); ctx.stroke();
  // rusty drum
  ctx.fillStyle = "#b0683c"; ctx.beginPath(); ctx.roundRect(758, 462, 22, 28, 4); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = "rgba(60,30,10,.5)"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(758, 472); ctx.lineTo(780, 472); ctx.moveTo(758, 482); ctx.lineTo(780, 482); ctx.stroke();
  if (st.empty) { ctx.fillStyle = "rgba(255,255,255,.0)"; }
  else {
    ctx.fillStyle = "rgba(255,240,190,.9)"; ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.5 + 0.5 * Math.sin((st.t || 0) * 3); ellipse(ctx, 822, 440, 2.4, 2.4); ctx.fill();
    ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  }
  ctx.restore();
}

// ---------------------------------------------------------------- resource props
export function amberBush(ctx, x, y, s, st) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 40, 9, 0.3);
  const sway = Math.sin((st.t || 0) * 1.3 + x) * 1.5;
  const leaves = [[-26, -26, 22, 18], [22, -28, 22, 18], [0, -44, 26, 22], [-12, -16, 20, 14], [16, -14, 20, 14]];
  ln(ctx, 1.6);
  for (const [lx, ly, rx, ry] of leaves) {
    const g = ctx.createRadialGradient(lx - 6, ly - 8, 2, lx, ly, rx);
    g.addColorStop(0, "#8fbf6e"); g.addColorStop(1, "#3f7a4e");
    ctx.fillStyle = g; ellipse(ctx, lx + sway * (ly / -44), ly, rx, ry); ctx.fill(); ctx.stroke();
  }
  ctx.strokeStyle = "rgba(30,70,40,.4)"; ctx.lineWidth = 1;
  for (const [lx, ly] of leaves) { ctx.beginPath(); ctx.moveTo(lx - 8, ly + 4); ctx.quadraticCurveTo(lx, ly - 2, lx + 8, ly - 6); ctx.stroke(); }
  if (st.ready) {
    for (const [fx, fy] of [[-20, -30], [8, -48], [26, -24], [-6, -20], [14, -36], [-30, -14]]) fruit(ctx, fx + sway * 0.6, fy, 5.5);
  }
  ctx.restore();
}

export function fern(ctx, x, y, s, st) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 30, 7, 0.25);
  const n = st.ready ? 9 : 4, len = st.ready ? 1 : 0.45;
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + (i - (n - 1) / 2) * 0.28 + Math.sin((st.t || 0) * 1.5 + i + x) * 0.04;
    const L = (44 + (i % 3) * 8) * len;
    const ex = Math.cos(a) * L, ey = Math.sin(a) * L;
    ctx.strokeStyle = "#4f7a5c"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(ex * 0.4, ey * 0.7, ex, ey); ctx.stroke();
    for (let k = 1; k < 7; k++) {
      const u = k / 7, px = ex * u * 0.95, py = ey * u - Math.sin(u * Math.PI) * 4;
      const lw = 9 * (1 - u * 0.6) * len;
      ctx.fillStyle = k % 2 ? "#b9d6c4" : "#9cc2ae";
      ctx.beginPath(); ctx.ellipse(px, py, lw, 2.4, a + 1.1, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(px, py, lw, 2.4, a - 1.1, 0, TAU); ctx.fill();
    }
  }
  ctx.restore();
}

export function stones(ctx, x, y, s, st) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 34, 7, 0.3);
  const rocks = st.ready ? [[-16, -6, 14, 9, "#7d8a90"], [8, -8, 17, 11, "#6b787e"], [24, -3, 9, 6, "#8f9a9e"], [-2, -2, 9, 5, "#a3acaf"]] : [[0, -4, 12, 6, "#7d8a90"]];
  ln(ctx, 1.5);
  for (const [rx, ry, w, h, c] of rocks) {
    const g = ctx.createLinearGradient(rx, ry - h, rx, ry + h);
    g.addColorStop(0, shade(c.length === 7 ? c : "#7d8a90", 0.25)); g.addColorStop(1, c);
    ctx.fillStyle = g; ellipse(ctx, rx, ry, w, h); ctx.fill(); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,.2)"; ellipse(ctx, rx - w * 0.3, ry - h * 0.4, w * 0.35, h * 0.25); ctx.fill();
  }
  ctx.restore();
}

export function branches(ctx, x, y, s, st) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 40, 7, 0.25);
  const sticks = st.ready ? [[-34, -4, 30, -10], [-26, -10, 36, -2], [-20, 0, 26, -14]] : [[-14, -4, 14, -7]];
  for (const [x0, y0, x1, y1] of sticks) {
    ctx.strokeStyle = INK; ctx.lineWidth = 7.5; ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
    ctx.strokeStyle = "#a07a52"; ctx.lineWidth = 5; ctx.stroke();
    ctx.strokeStyle = "rgba(255,230,190,.4)"; ctx.lineWidth = 1.4; ctx.beginPath(); ctx.moveTo(x0 + 4, y0 - 1.5); ctx.lineTo(x1 - 4, y1 - 1.5); ctx.stroke();
  }
  if (st.ready) { ctx.fillStyle = "#6f9a5a"; ellipse(ctx, 28, -14, 5, 3, 0.5); ctx.fill(); ellipse(ctx, 22, -16, 4, 2.5, -0.4); ctx.fill(); }
  ctx.restore();
}

// ---------------------------------------------------------------- placeables
export function lantern(ctx, x, y, s, st) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 14, 5, 0.3);
  ctx.strokeStyle = INK; ctx.lineWidth = 4; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(0, -58); ctx.quadraticCurveTo(0, -66, 10, -66); ctx.stroke();
  ctx.strokeStyle = "#5f7d86"; ctx.lineWidth = 2.4; ctx.stroke();
  ctx.fillStyle = "#3e5560"; ln(ctx, 1.4); ctx.beginPath(); ctx.moveTo(4, -64); ctx.lineTo(18, -64); ctx.lineTo(15, -59); ctx.lineTo(7, -59); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = st.on ? "#ffe6a8" : "#c9d6d8"; ctx.beginPath(); ctx.roundRect(5, -59, 12, 15, 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#3e5560"; ctx.fillRect(5, -45, 12, 3);
  ctx.fillStyle = "#4b6a86"; ctx.fillRect(-7, -14, 14, 6); // little solar cap
  ctx.restore();
}
export function planter(ctx, x, y, s, st) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 34, 8, 0.3);
  ln(ctx, 1.6);
  ctx.fillStyle = "#9b7349"; ctx.beginPath(); ctx.moveTo(-30, -18); ctx.lineTo(30, -18); ctx.lineTo(26, 0); ctx.lineTo(-26, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
  plank(ctx, -27, -15, 54, 13, "#a98055");
  ctx.fillStyle = "#5a3e2a"; ctx.beginPath(); ctx.ellipse(0, -18, 29, 5, 0, 0, TAU); ctx.fill(); ctx.stroke();
  const g = st.growth ?? -1;
  if (g >= 0) {
    const h = 6 + g * 34;
    ctx.strokeStyle = "#4f7a5c"; ctx.lineWidth = 2.2; ctx.beginPath(); ctx.moveTo(0, -18); ctx.quadraticCurveTo(-3, -18 - h * 0.6, 0, -18 - h); ctx.stroke();
    ctx.fillStyle = "#7fae66";
    for (let i = 0; i < 1 + g * 5; i++) { const ly = -20 - (i + 1) * h / 6; ellipse(ctx, (i % 2 ? 7 : -7) * (0.5 + g * 0.5), ly, 6 * (0.5 + g * 0.5), 3, i % 2 ? -0.5 : 0.5); ctx.fill(); }
    if (g >= 1) { fruit(ctx, -8, -18 - h * 0.6, 5); fruit(ctx, 9, -18 - h * 0.75, 5); fruit(ctx, 0, -18 - h + 4, 5); }
  }
  ctx.restore();
}
export function bench(ctx, x, y, s) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 42, 8, 0.3);
  ln(ctx, 1.6);
  ctx.fillStyle = "#7a5638";
  for (const lx of [-32, 28]) { ctx.beginPath(); ctx.rect(lx, -20, 6, 20); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = "#b98d5c"; ctx.beginPath(); ctx.roundRect(-40, -26, 80, 8, 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#a98055"; ctx.beginPath(); ctx.roundRect(-40, -50, 80, 7, 3); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.roundRect(-40, -40, 80, 7, 3); ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#7a5638"; ctx.fillRect(-36, -50, 5, 26); ctx.fillRect(31, -50, 5, 26);
  ctx.restore();
}
export function feeder(ctx, x, y, s, st) {
  ctx.save(); ctx.translate(x, y); ctx.scale(s, s);
  shadow(ctx, 0, 0, 1, 34, 8, 0.3);
  ln(ctx, 1.6);
  ctx.fillStyle = "#7a5638"; ctx.fillRect(-26, -22, 5, 22); ctx.fillRect(21, -22, 5, 22);
  ctx.fillStyle = "#a98055"; ctx.beginPath(); ctx.moveTo(-32, -30); ctx.lineTo(32, -30); ctx.lineTo(26, -14); ctx.lineTo(-26, -14); ctx.closePath(); ctx.fill(); ctx.stroke();
  const n = Math.min(st.stock || 0, 8);
  for (let i = 0; i < n; i++) fruit(ctx, -18 + (i % 4) * 12, -31 - Math.floor(i / 4) * 6, 5);
  ctx.restore();
}

// ---------------------------------------------------------------- interior
const FIN = { natural: "#c99a63", sage: "#8fae95", amber: "#d49a4a", slate: "#6f8294" };
export function sideboard(ctx, st) {
  // under the great window, world coords
  ctx.save();
  shadow(ctx, 512, 276, 1, 92, 9, 0.35);
  const base = st.stage === "restored" ? (FIN[st.finish] || FIN.natural) : "#8a6a4a";
  ln(ctx, 2);
  ctx.fillStyle = shade(base, -0.25);
  for (const lx of [446, 574]) { ctx.beginPath(); ctx.rect(lx, 264, 6, 12); ctx.fill(); ctx.stroke(); }
  ctx.fillStyle = base; ctx.beginPath(); ctx.rect(440, 222, 144, 44); ctx.fill(); ctx.stroke();
  ctx.fillStyle = shade(base, 0.12); ctx.beginPath(); ctx.moveTo(434, 222); ctx.lineTo(590, 222); ctx.lineTo(586, 214); ctx.lineTo(438, 214); ctx.closePath(); ctx.fill(); ctx.stroke();
  // doors/drawers
  ctx.strokeStyle = shade(base, -0.35); ctx.lineWidth = 1.6;
  ctx.strokeRect(446, 228, 64, 32); ctx.strokeRect(514, 228, 64, 13); ctx.strokeRect(514, 245, 64, 15);
  ctx.fillStyle = "#e9c77f"; for (const [kx, ky] of [[504, 244], [546, 234], [546, 252]]) { ellipse(ctx, kx, ky, 2.2, 2.2); ctx.fill(); }
  if (st.stage !== "restored") {
    // old varnish crazing
    ctx.strokeStyle = "rgba(40,25,15,.3)"; ctx.lineWidth = 0.8;
    for (let i = 0; i < 18; i++) { const px = 448 + (i * 37) % 130, py = 226 + (i * 17) % 36; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + 6, py + 3); ctx.lineTo(px + 9, py + 1); ctx.stroke(); }
  } else {
    ctx.fillStyle = "rgba(255,255,255,.16)"; ctx.fillRect(444, 224, 136, 4);
    // a vase of fernwild flowers on top
    ctx.fillStyle = "#c06a40"; ln(ctx, 1.3); ctx.beginPath(); ctx.roundRect(500, 198, 14, 16, [3, 3, 5, 5]); ctx.fill(); ctx.stroke();
    for (const [fx, fy, c] of [[503, 186, "#e8724c"], [510, 182, "#f2c45a"], [516, 189, "#d9534f"], [498, 192, "#f6e7b8"]]) {
      ctx.strokeStyle = "#4f7a5c"; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(507, 198); ctx.lineTo(fx, fy); ctx.stroke();
      ctx.fillStyle = c; ellipse(ctx, fx, fy, 3.4, 3.4); ctx.fill();
    }
  }
  ctx.restore();
}

export function floorboard(ctx, st) {
  ctx.save();
  const [x, y] = [150, 540];
  ctx.translate(x, y);
  ln(ctx, 1.4);
  if (st.opened) {
    ctx.fillStyle = "#2b1d14"; ctx.beginPath(); ctx.moveTo(-40, -8); ctx.lineTo(38, -10); ctx.lineTo(42, 6); ctx.lineTo(-42, 8); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.save(); ctx.translate(-44, 8); ctx.rotate(-0.25);
    ctx.fillStyle = "#b07d4f"; ctx.fillRect(0, -6, 84, 10); ctx.strokeRect(0, -6, 84, 10); ctx.restore();
  } else {
    ctx.strokeStyle = "rgba(40,20,10,.65)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-40, -8); ctx.lineTo(38, -10); ctx.lineTo(42, 6); ctx.lineTo(-42, 8); ctx.closePath(); ctx.stroke();
    ctx.fillStyle = "rgba(0,0,0,.18)"; ctx.fill();
    ctx.fillStyle = "#9aa7ad"; ellipse(ctx, -34, 0, 1.6, 1.6); ctx.fill(); ellipse(ctx, 34, -2, 1.6, 1.6); ctx.fill();
  }
  ctx.restore();
}

// =========================================================================
// Item & tool icons (drawn into small canvases)
// =========================================================================
/** Colours and glyphs for items without a hand-drawn icon; set from content at startup. */
export const ITEM_META = {};

export function icon(ctx, key, size, look) {
  ctx.save();
  ctx.translate(size / 2, size / 2);
  const k = size / 48;
  ctx.scale(k, k);
  ln(ctx, 1.6);
  switch (key) {
    case "hand":
      ctx.fillStyle = (look && look.skin) || "#e0b08a";
      ctx.beginPath(); ctx.roundRect(-10, -4, 20, 20, 6); ctx.fill(); ctx.stroke();
      for (let i = 0; i < 4; i++) { ctx.beginPath(); ctx.roundRect(-10 + i * 5.2, -18 + Math.abs(i - 1.5) * 2.2, 4.6, 17, 2.3); ctx.fill(); ctx.stroke(); }
      ctx.beginPath(); ctx.roundRect(8, 0, 12, 5, 2.5); ctx.save(); ctx.translate(0, 0); ctx.fill(); ctx.stroke(); ctx.restore();
      break;
    case "broom":
      ctx.strokeStyle = INK; ctx.lineWidth = 5; ctx.beginPath(); ctx.moveTo(-14, -18); ctx.lineTo(6, 6); ctx.stroke();
      ctx.strokeStyle = "#9b7650"; ctx.lineWidth = 3; ctx.stroke();
      toolHead(ctx, "broom", 4, 4, Math.PI / 4, 18); break;
    case "scrub": toolHead(ctx, "scrub", -10, 0, 0, 26); break;
    case "cloth": toolHead(ctx, "cloth", -8, 2, -0.2, 24); break;
    case "scraper":
      ctx.fillStyle = "#c06a40"; ctx.beginPath(); ctx.roundRect(-18, -4, 18, 8, 3); ctx.fill(); ctx.stroke();
      toolHead(ctx, "scraper", 0, 0, 0, 22); break;
    case "comb": toolHead(ctx, "comb", -8, 0, 0, 30); break;
    case "finish": toolHead(ctx, "finish", -12, 0, 0, 30); break;
    case "amberfruit": fruit(ctx, 0, 3, 13); break;
    case "seed":
      ctx.fillStyle = "#8a5a2e"; ellipse(ctx, -4, 3, 6, 8, 0.4); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "#a8743e"; ellipse(ctx, 7, 0, 5, 7, -0.3); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = "#6f9a5a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(7, -7); ctx.quadraticCurveTo(10, -14, 15, -14); ctx.stroke(); break;
    case "wood": branches(ctx, 0, 10, 0.62, { ready: true }); break;
    case "stone": stones(ctx, -2, 8, 0.75, { ready: true }); break;
    case "fiber": fern(ctx, 0, 18, 0.52, { ready: true }); break;
    case "alloy":
      ctx.fillStyle = "#9aa7ad"; ctx.beginPath(); ctx.moveTo(-16, 6); ctx.lineTo(-4, -12); ctx.lineTo(16, -6); ctx.lineTo(10, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.4)"; ctx.beginPath(); ctx.moveTo(-8, 0); ctx.lineTo(-2, -8); ctx.lineTo(8, -5); ctx.closePath(); ctx.fill();
      ctx.fillStyle = "#b0683c"; ellipse(ctx, 6, 6, 4, 2.5); ctx.fill(); break;
    case "lantern": lantern(ctx, -6, 22, 0.62, { on: true }); break;
    case "planter": planter(ctx, 0, 14, 0.6, { growth: 0.6 }); break;
    case "bench": bench(ctx, 0, 16, 0.52); break;
    case "feeder": feeder(ctx, 0, 16, 0.6, { stock: 4 }); break;
    default: {
      const m = ITEM_META[key] || {};
      ctx.fillStyle = m.color || "#c9a063"; ctx.beginPath(); ctx.roundRect(-14, -14, 28, 28, 7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.beginPath(); ctx.roundRect(-11, -11, 22, 9, 4); ctx.fill();
      ctx.fillStyle = "#2b2420"; ctx.font = "700 17px Georgia, serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(m.glyph || (m.name || key)[0].toUpperCase(), 0, 1.5);
    }
  }
  ctx.restore();
}

/** Small portrait for menus: head-and-shoulders of a colonist. */
export function portrait(canvas, look) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#d6e7e6"); g.addColorStop(1, "#e9dfc0");
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  const sc = h / 50;
  human(ctx, w / 2, h * 0.44 + 111 * sc, sc, { look, dir: "front", time: 0 });
}

/** Full-body preview for the character page. */
export function figure(canvas, look, t = 0) {
  const ctx = canvas.getContext("2d");
  const w = canvas.width, h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  human(ctx, w / 2, h * 0.88, h / 160, { look, dir: "front", time: t, act: Math.floor(t / 4) % 3 === 2 ? "wave" : null, actT: t });
}
