// Biomechanical 3D-to-2D Isometric Skeleton & 14-Animation Hybrid Engine for Starstead (Alpha 55).
// Computes ~7.2-head adult human joint kinematics in 3D character space and projects into
// quadrant-coherent 2D isometric screen space so 3D limb motion always aligns with the 4-direction
// illustrated 2D turnaround artwork (`SE`, `SW`, `NW`, `NE`), while driving visible Height, Build,
// Shoulders, and Hips body proportions and delayed spring-inertia secondary motion.

const TAU = Math.PI * 2;
const HALF_PI = Math.PI / 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function sampleCycle(keys, phase) {
  const n = keys.length;
  const u = (((phase % TAU) + TAU) % TAU) * (n / TAU);
  const i1 = Math.floor(u) % n;
  const i0 = (i1 - 1 + n) % n;
  const i2 = (i1 + 1) % n;
  const i3 = (i1 + 2) % n;
  const t = u - Math.floor(u);
  const t2 = t * t, t3 = t2 * t;
  const p0 = keys[i0], p1 = keys[i1], p2 = keys[i2], p3 = keys[i3];
  const m1 = (p2 - p0) * 0.5;
  const m2 = (p3 - p1) * 0.5;
  return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2 + (t3 - t2) * m2;
}

export function solveTwoBoneIK(root, target, len1, len2, poleDir) {
  const dx = target[0] - root[0];
  const dy = target[1] - root[1];
  const dz = target[2] - root[2];
  const dist = Math.hypot(dx, dy, dz);
  const maxD = (len1 + len2) * 0.992;
  const minD = Math.abs(len1 - len2) + 0.5;

  let ux = 0, uy = -1, uz = 0;
  if (dist > 1e-5) {
    ux = dx / dist; uy = dy / dist; uz = dz / dist;
  }
  const clampedD = clamp(dist, minD, maxD);
  const end = [
    root[0] + ux * clampedD,
    root[1] + uy * clampedD,
    root[2] + uz * clampedD,
  ];

  const cosA = clamp((len1 * len1 + clampedD * clampedD - len2 * len2) / (2 * len1 * clampedD), -1, 1);
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
  const cosInterior = clamp((len1 * len1 + len2 * len2 - clampedD * clampedD) / (2 * len1 * len2), -1, 1);
  const flexion = Math.PI - Math.acos(cosInterior);

  const dot = poleDir[0] * ux + poleDir[1] * uy + poleDir[2] * uz;
  let px = poleDir[0] - ux * dot;
  let py = poleDir[1] - uy * dot;
  let pz = poleDir[2] - uz * dot;
  let pLen = Math.hypot(px, py, pz);
  if (pLen < 1e-4) {
    px = 0; py = 0; pz = 1;
    const d2 = pz * uz;
    px -= ux * d2; py -= uy * d2; pz -= uz * d2;
    pLen = Math.hypot(px, py, pz) || 1;
  }
  px /= pLen; py /= pLen; pz /= pLen;

  const mid = [
    root[0] + ux * (len1 * cosA) + px * (len1 * sinA),
    root[1] + uy * (len1 * cosA) + py * (len1 * sinA),
    root[2] + uz * (len1 * cosA) + pz * (len1 * sinA),
  ];
  return { mid, end, flexion };
}

function rotY(p, cosA, sinA) {
  return [p[0] * cosA + p[2] * sinA, p[1], -p[0] * sinA + p[2] * cosA];
}

function rotX(p, pitch) {
  const c = Math.cos(pitch), s = Math.sin(pitch);
  return [p[0], p[1] * c - p[2] * s, p[1] * s + p[2] * c];
}

function add3(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

// 8-phase Grounded Human Walk Cycle:
// 0: Contact, 1: Down/Recoil, 2: Passing, 3: Up/High Point,
// 4: Opposite Contact, 5: Opposite Down/Recoil, 6: Opposite Passing, 7: Opposite Up/High Point
// Natural low foot clearance (5.2u at passing) and firm planted stance phase (frames 1..3 on ground)!
const WALK_FOOT_Z     = [ 16.8,   8.6,   0.0,  -9.0, -16.4, -10.8,   0.5,  11.4];
const WALK_FOOT_Y     = [  0.8,   0.0,   0.0,   0.2,   1.4,   4.4,   5.4,   2.8];
const WALK_FOOT_PIT   = [-0.28,  0.00,  0.00,  0.12,  0.34,  0.48,  0.14, -0.20];
const WALK_HIP_BOUNCE = [ -0.3,  -1.5,   0.7,   1.3,  -0.3,  -1.5,   0.7,   1.3];

// 8-phase Athletic Run Cycle (Forward inclination, extended stride, airborne flight, landing compression):
const RUN_FOOT_Z      = [ 22.4,   8.5,  -5.6, -19.2, -23.0, -16.2,   0.6,  16.0];
const RUN_FOOT_Y      = [  1.2,   0.0,   0.4,   4.2,  10.8,  15.8,  11.2,   5.2];
const RUN_FOOT_PIT    = [-0.26,  0.04,  0.20,  0.54,  0.88,  1.05,  0.34, -0.16];
const RUN_HIP_BOUNCE  = [ -0.4,  -2.9,  -0.3,   2.8,  -0.4,  -2.9,  -0.3,   2.8];

export const QUAD_CENTERS = {
  SE: -Math.PI / 4,
  SW:  Math.PI / 4,
  NW:  (3 * Math.PI) / 4,
  NE: -(3 * Math.PI) / 4,
};

/**
 * Classify canonical 90-degree isometric quadrant (`SE`, `SW`, `NW`, `NE`) from continuous angle.
 * `[-90, 0)` -> `SE`, `[0, +90]` -> `SW`, `(+90, +180]` -> `NW`, `[-180, -90)` -> `NE`.
 */
export function isometricDirection(angle) {
  const a = Math.atan2(Math.sin(angle), Math.cos(angle));
  if (Math.abs(a) <= HALF_PI) {
    return a >= 0 ? "SW" : "SE";
  }
  return a >= 0 ? "NW" : "NE";
}

/**
 * The painted view for a facing, remembering the last one (`prev`): a colonist facing straight up
 * or down the screen is right on the line between two views, so the view only changes once the
 * facing is `margin` past that line. Without this, walking up or down the screen flipped between
 * the two views (and the head with it) at every little change of direction.
 */
export const VIEW_MARGIN = 0.14;
export function stickyDirection(angle, prev = null, margin = VIEW_MARGIN) {
  const q = isometricDirection(angle);
  if (!prev || prev === q || !(prev in QUAD_CENTERS)) return q;
  let diff = Math.atan2(Math.sin(angle), Math.cos(angle)) - QUAD_CENTERS[prev];
  while (diff > Math.PI) diff -= TAU;
  while (diff < -Math.PI) diff += TAU;
  return Math.abs(diff) <= Math.PI / 4 + margin ? prev : q;
}

/**
 * Map a continuous camera-relative yaw into a quadrant-coherent isometric projection yaw
 * when rendering 4-direction 2D turnaround artwork, so limbs never walk/sweep 45° off-axis
 * from the painted 3/4 head, torso, pelvis, and boots (e.g. at 0°, ±90°, or ±180°).
 */
export function coherentIsometricAngle(rawAngle, quad = null) {
  const a = Math.atan2(Math.sin(rawAngle), Math.cos(rawAngle));
  const q = quad && quad in QUAD_CENTERS ? quad : isometricDirection(a);
  const center = QUAD_CENTERS[q];
  let diff = a - center;
  while (diff > Math.PI) diff -= TAU;
  while (diff < -Math.PI) diff += TAU;
  return center + clamp(diff, -0.34, 0.34) * 0.42;
}

export function buildColonistRig(look = {}, pose = {}) {
  const female = look.gender === "female";
  const rawAngle = pose.angle ?? -Math.PI / 4;
  // the painted view: `pose.quad` is the view this colonist was last drawn in, if the caller keeps it
  const torsoQuad = stickyDirection(rawAngle, pose.quad);
  const angle = pose.coherent2D ? coherentIsometricAngle(rawAngle, torsoQuad) : rawAngle;
  const time = pose.time || 0;
  const act = pose.act || null;
  const moving = !!(pose.moving || act === "walk" || act === "run");
  const isRunning = !!((moving && (pose.running || pose.slow === false)) || act === "run");
  const isSweep = act === "scrub" || act === "sweep";
  const stance = look.stance || "relaxed";

  // Expressive, responsive body proportion multipliers for Height, Build, Shoulders & Hips!
  const heightScale   = 1.0 + ((look.height ?? 50) - 50) * 0.0022;    // 0.89 .. 1.11
  const buildScale    = 1.0 + ((look.build ?? 50) - 50) * 0.0030;     // 0.85 .. 1.15
  const shoulderScale = 1.0 + ((look.shoulders ?? 50) - 50) * 0.0034; // 0.83 .. 1.17
  const hipScale      = 1.0 + ((look.hips ?? 50) - 50) * 0.0038;      // 0.81 .. 1.19

  const shoulderSl = ((look.shoulders ?? 50) - 50) * 0.048;
  const hipSl = ((look.hips ?? 50) - 50) * 0.046;

  // Adult proportions, about 7.3 heads (head ~17.2 units out of ~126). The shins were 2.5 units
  // shorter, which made the legs look short and the head big.
  const ankleBaseY = 6.8;
  const thighLen = 28.0;
  const shinLen = 29.5;
  const pelvisBaseY = 63.5;
  const waistOffY = female ? 15.0 : 14.0;
  const chestOffY = 26.2;
  const shoulderOffY = female ? 36.4 : 37.4;
  const neckTopOffY = female ? 43.0 : 43.8;
  const headCenterOffY = female ? 50.6 : 51.2;

  const hipHalfW = ((female ? 4.85 : 4.65) + hipSl * 0.42) * buildScale;
  const waistHalfW = ((female ? 5.65 : 6.85) + (shoulderSl + hipSl) * 0.18) * buildScale;
  const chestHalfW = ((female ? 7.15 : 8.65) + shoulderSl * 0.36) * buildScale;
  const pelvisOuterW = ((female ? 7.75 : 7.25) + hipSl * 0.55) * buildScale;
  const shoulderHalfW = ((female ? 8.35 : 10.15) + shoulderSl * 0.52) * buildScale;

  const upperArmLen = female ? 16.0 : 16.8;
  const forearmLen = female ? 14.8 : 15.6;

  const phase = typeof pose.phase === "number" && Number.isFinite(pose.phase)
    ? pose.phase
    : moving
      ? (((pose.frame ?? 0) % 8 + 8) % 8) * (TAU / 8)
      : 0;

  const breathe = time > 0 ? Math.sin(time * 1.85) * 0.38 : 0;
  const breeze = time > 0 ? (Math.sin(time * 1.4) * 0.42 + Math.sin(time * 2.6 + 0.7) * 0.16) : 0;

  let pelvisX = 0, pelvisY = pelvisBaseY, pelvisZ = 0;
  let pelvisYaw = 0, pelvisList = 0;
  let torsoPitch = 0, torsoYaw = 0, torsoRoll = 0;
  let headPitch = 0, headYaw = 0, headRoll = 0;

  let footR = [ hipHalfW * 1.08, ankleBaseY, 0];
  let footL = [-hipHalfW * 1.08, ankleBaseY, 0];
  let pitchR = 0, pitchL = 0;
  let handTargetR = null, handTargetL = null;
  let elbowPoleR = [ 0.32, -0.35, -1.0];
  let elbowPoleL = [-0.32, -0.35, -1.0];
  let heldProp = null;
  let forceSeatedLegs = false;
  let forceCrouchLegs = false;

  if (moving) {
    const fZ = isRunning ? RUN_FOOT_Z : WALK_FOOT_Z;
    const fY = isRunning ? RUN_FOOT_Y : WALK_FOOT_Y;
    const fP = isRunning ? RUN_FOOT_PIT : WALK_FOOT_PIT;
    const hB = isRunning ? RUN_HIP_BOUNCE : WALK_HIP_BOUNCE;

    const zR = sampleCycle(fZ, phase);
    const yR = sampleCycle(fY, phase);
    pitchR = sampleCycle(fP, phase);

    const zL = sampleCycle(fZ, phase + Math.PI);
    const yL = sampleCycle(fY, phase + Math.PI);
    pitchL = sampleCycle(fP, phase + Math.PI);

    pelvisY = pelvisBaseY + sampleCycle(hB, phase) - (isRunning ? 2.6 : 0.6);
    pelvisX = Math.cos(phase) * (isRunning ? 0.45 : 0.65);
    pelvisList = Math.cos(phase) * (female ? 0.052 : 0.038);
    pelvisYaw = (zR - zL) * (isRunning ? 0.0082 : 0.0072);

    torsoYaw = -pelvisYaw * 0.88;
    torsoPitch = isRunning ? 0.27 : 0.055;
    torsoRoll = -pelvisList * 0.50;

    headYaw = -torsoYaw * 0.65;
    headPitch = -torsoPitch * 0.65;

    // Natural single-track gait width under center of mass so legs glide past each other cleanly!
    const trackW = hipHalfW * (isRunning ? 0.58 : 0.68);
    footR = [ trackW, ankleBaseY + yR, zR];
    footL = [-trackW, ankleBaseY + yL, zL];
  } else if (act === "weight-shift") {
    const ws = Math.sin(time * 1.6);
    footR = [ hipHalfW * 1.28, ankleBaseY, -1.2];
    footL = [-hipHalfW * 1.28, ankleBaseY,  1.6];
    pelvisX = ws * 2.1;
    pelvisY = pelvisBaseY - Math.abs(ws) * 0.6;
    pelvisList = ws * 0.075;
    pelvisYaw = -ws * 0.09;
    torsoYaw = ws * 0.075;
    torsoRoll = -ws * 0.055;
    headRoll = ws * 0.03;
  } else if (act === "look-around") {
    const lk = Math.sin(time * 1.45);
    footR = [ hipHalfW * 1.18, ankleBaseY, -1.4];
    footL = [-hipHalfW * 1.18, ankleBaseY,  1.8];
    pelvisX = 0.45;
    torsoYaw = lk * 0.16;
    headYaw = lk * 0.34;
    headPitch = Math.sin(time * 2.9) * 0.05;
  } else if (act === "sit") {
    forceSeatedLegs = true;
    pelvisY = 36.5;
    pelvisZ = -4.5;
    torsoPitch = 0.05;
    footR = [ hipHalfW * 1.10, ankleBaseY, 15.5];
    footL = [-hipHalfW * 1.10, ankleBaseY, 14.5];
    handTargetR = [ hipHalfW * 1.05, pelvisY + 7.0, 10.5];
    handTargetL = [-hipHalfW * 1.05, pelvisY + 7.0, 10.0];
  } else if (act === "crouch") {
    forceCrouchLegs = true;
    const osc = Math.sin(time * 2.2) * 0.6;
    pelvisY = 40.0 + osc;
    pelvisZ = -3.5;
    torsoPitch = 0.38;
    headPitch = -0.14;
    footR = [ hipHalfW * 1.28, ankleBaseY, -2.0];
    footL = [-hipHalfW * 1.28, ankleBaseY,  6.5];
    handTargetR = [ 3.6, 18.5 + osc, 16.0];
    handTargetL = [-4.4, pelvisY + 4.5, 10.5];
  } else if (act === "carry") {
    const bob = Math.sin(time * 3.8) * 0.55;
    footR = [ hipHalfW * 1.20, ankleBaseY,  2.2];
    footL = [-hipHalfW * 1.20, ankleBaseY, -2.2];
    pelvisY = pelvisBaseY - 1.2 + bob;
    torsoPitch = -0.05;
    handTargetR = [ 6.4, pelvisY + 13.5 + bob, 14.8];
    handTargetL = [-6.4, pelvisY + 13.5 + bob, 14.8];
    elbowPoleR = [ 0.85, -0.4, -0.8];
    elbowPoleL = [-0.85, -0.4, -0.8];
    heldProp = { kind: "crate", pos3D: [0.0, pelvisY + 15.0 + bob, 15.5] };
  } else if (act === "pickup" || act === "gather") {
    const osc = Math.sin(time * 5.2);
    const dip = 0.5 + 0.5 * osc;
    footR = [ hipHalfW * 1.30, ankleBaseY, -3.5];
    footL = [-hipHalfW * 1.30, ankleBaseY,  5.2];
    pelvisY = pelvisBaseY - 6.0 - dip * 8.5;
    torsoPitch = 0.30 + dip * 0.24;
    headPitch = 0.12;
    handTargetR = [ 3.6, 14.0 + (1 - dip) * 14.0, 17.0];
    handTargetL = [-4.2, pelvisY + 3.0, 10.5];
  } else if (isSweep) {
    // Two-handed Homestead Push-Broom Sweep: collinear topGrip -> midGrip -> headBase right in front of colonist!
    const swp = Math.sin(time * 5.6);
    const wide = hipHalfW * 1.38;
    footR = [ wide, ankleBaseY, -4.0];
    footL = [-wide, ankleBaseY,  5.6];
    pelvisY = pelvisBaseY - 2.4 + Math.abs(swp) * 0.45;
    pelvisZ = -1.2;
    pelvisYaw = -0.10 + swp * 0.07;
    torsoPitch = 0.26 + swp * 0.04;
    torsoYaw = 0.10 + swp * 0.14;
    headPitch = 0.14;
    headYaw = -torsoYaw * 0.35 + swp * 0.06;

    const topGrip  = [ 3.2 + swp * 2.2, pelvisY + 25.0, 11.5 + swp * 1.2];
    const headBase = [-2.2 + swp * 7.8, 1.5,            25.5 + swp * 3.8];
    // Place lower hand `midGrip` strictly collinear at 44% down the shaft from `topGrip` toward `headBase`!
    const tMid = 0.42;
    const midGrip = [
      topGrip[0] + (headBase[0] - topGrip[0]) * tMid,
      topGrip[1] + (headBase[1] - topGrip[1]) * tMid,
      topGrip[2] + (headBase[2] - topGrip[2]) * tMid,
    ];
    handTargetR = topGrip;
    handTargetL = midGrip;
    elbowPoleR = [ 1.0,  0.15, -0.7];
    elbowPoleL = [-0.9, -0.25, -0.6];
    if (pose.drawTool === "broom" || pose.act === "sweep") {
      heldProp = {
        kind: "broom",
        top3D: [
          topGrip[0] - (headBase[0] - topGrip[0]) * 0.12,
          topGrip[1] - (headBase[1] - topGrip[1]) * 0.12,
          topGrip[2] - (headBase[2] - topGrip[2]) * 0.12,
        ],
        mid3D: midGrip,
        head3D: headBase,
        sweepVel: Math.cos(time * 5.6),
      };
    }
  } else if (act === "offer") {
    footR = [ hipHalfW * 1.12, ankleBaseY,  2.4];
    footL = [-hipHalfW * 1.12, ankleBaseY, -2.2];
    pelvisY = pelvisBaseY - 0.5;
    torsoPitch = 0.05;
    torsoYaw = -0.08;
    headPitch = 0.04;
    handTargetR = [ 4.6, pelvisY + 20.5, 18.8];
    elbowPoleR = [0.45, -0.9, -0.6];
    heldProp = { kind: "amberfruit", pos3D: [4.8, pelvisY + 23.0, 20.2] };
  } else if (act === "machinery" || act === "pump") {
    const pmp = Math.sin(time * 6.0);
    footR = [ hipHalfW * 1.24, ankleBaseY, -2.5];
    footL = [-hipHalfW * 1.24, ankleBaseY,  3.5];
    pelvisY = pelvisBaseY - 1.5 + pmp * 0.9;
    torsoPitch = 0.16 - pmp * 0.07;
    handTargetR = [ 3.2, pelvisY + 18.5 - pmp * 8.0, 18.5];
    handTargetL = [-2.6, pelvisY + 18.7 - pmp * 8.0, 17.8];
  } else if (act === "open-door") {
    const reach = 0.5 + 0.5 * Math.sin(time * 3.6);
    footR = [ hipHalfW * 1.12, ankleBaseY,  4.2];
    footL = [-hipHalfW * 1.14, ankleBaseY, -3.2];
    torsoPitch = 0.08 * reach;
    torsoYaw = -0.14 * reach;
    handTargetR = [ 3.5, pelvisY + 19.0, 14.0 + reach * 8.0];
    elbowPoleR = [0.6, -0.7, -0.5];
  } else if (act === "craft") {
    const cr = Math.sin(time * 7.6);
    footR = [ hipHalfW * 1.24, ankleBaseY, -1.5];
    footL = [-hipHalfW * 1.24, ankleBaseY,  2.2];
    pelvisY = pelvisBaseY - 1.4;
    torsoPitch = 0.20;
    torsoYaw = cr * 0.07;
    headPitch = 0.15;
    handTargetR = [ 3.4 + cr * 3.6, pelvisY + 16.5, 16.2 + cr * 1.8];
    handTargetL = [-4.8, pelvisY + 15.0, 14.2];
    elbowPoleR = [ 0.9, -0.3, -0.7];
    elbowPoleL = [-0.8, -0.4, -0.7];
    if (pose.drawTool !== false) {
      heldProp = { kind: "scraper", pos3D: [2.2 + cr * 3.6, pelvisY + 16.2, 18.0 + cr * 1.8] };
    }
  } else if (act === "wave") {
    const wv = Math.sin(time * 9.5);
    footR = [ hipHalfW * 1.16, ankleBaseY,  1.2];
    footL = [-hipHalfW * 1.16, ankleBaseY, -1.2];
    handTargetR = [shoulderHalfW + 5.2 + wv * 3.0, pelvisY + shoulderOffY + 11.0, 5.2];
    elbowPoleR = [1.0, -0.7, 0.2];
  } else {
    // 4 Contrapposto Idle Stances (`relaxed`, `confident`, `easygoing`, `attentive`)
    if (stance === "confident") {
      footR = [ hipHalfW * 1.28, ankleBaseY, -1.6];
      footL = [-hipHalfW * 1.22, ankleBaseY,  2.2];
      pelvisX = 0.85;
      pelvisList = 0.052;
      pelvisYaw = -0.06;
      torsoYaw = 0.055;
      torsoRoll = -0.038;
      handTargetR = [pelvisOuterW + 1.2, pelvisY + waistOffY - 2.6, 0.8];
      elbowPoleR = [1.0, 0.06, -0.35];
    } else if (stance === "easygoing") {
      footR = [ hipHalfW * 1.24, ankleBaseY,  2.4];
      footL = [-hipHalfW * 1.18, ankleBaseY, -1.8];
      pelvisX = -0.80;
      pelvisList = -0.048;
      pelvisYaw = 0.07;
      torsoYaw = -0.055;
      headRoll = 0.03;
      handTargetL = [-pelvisOuterW - 0.8, pelvisY + 2.5, 3.0];
    } else if (stance === "attentive") {
      footR = [ hipHalfW * 1.04, ankleBaseY,  0.8];
      footL = [-hipHalfW * 1.04, ankleBaseY, -0.8];
      pelvisY = pelvisBaseY + 0.3;
      torsoPitch = -0.012;
    } else {
      footR = [ hipHalfW * 1.14, ankleBaseY, -1.4];
      footL = [-hipHalfW * 1.14, ankleBaseY,  1.8];
      pelvisX = 0.50;
      pelvisList = 0.034;
      pelvisYaw = -0.045;
      torsoYaw = 0.040;
    }
  }

  const cosPY = Math.cos(pelvisYaw), sinPY = Math.sin(pelvisYaw);
  const hipJointR = add3([pelvisX, pelvisY + pelvisList * hipHalfW, pelvisZ], rotY([ hipHalfW, 0, 0], cosPY, sinPY));
  const hipJointL = add3([pelvisX, pelvisY - pelvisList * hipHalfW, pelvisZ], rotY([-hipHalfW, 0, 0], cosPY, sinPY));

  const spinePt = (lx, ly, lz) => {
    const rx = lx * Math.cos(torsoRoll) - ly * Math.sin(torsoRoll);
    const ry = lx * Math.sin(torsoRoll) + ly * Math.cos(torsoRoll);
    const p1 = rotX([rx, ry, lz], torsoPitch);
    const p2 = rotY(p1, Math.cos(torsoYaw), Math.sin(torsoYaw));
    return [pelvisX + p2[0], pelvisY + p2[1], pelvisZ + p2[2]];
  };

  const waistCenter = spinePt(0, waistOffY + breathe * 0.25, 0);
  const chestCenter = spinePt(0, chestOffY + breathe * 0.65, 0.35);
  const shoulderCenter = spinePt(0, shoulderOffY + breathe * 0.85, 0);
  const neckTop = spinePt(0, neckTopOffY + breathe * 0.85, 0.40);

  const shoulderR = spinePt( shoulderHalfW, shoulderOffY - 0.8 + breathe * 0.85, -0.35);
  const shoulderL = spinePt(-shoulderHalfW, shoulderOffY - 0.8 + breathe * 0.85, -0.35);

  const totalHeadYaw = torsoYaw + headYaw;
  const totalHeadPitch = torsoPitch + headPitch;
  const headBase = spinePt(0, headCenterOffY + breathe * 0.85, 0.65 + Math.sin(torsoPitch) * 1.3);

  const legR = solveTwoBoneIK(hipJointR, footR, thighLen, shinLen, [ 0.06, 0.18, 1.0]);
  const legL = solveTwoBoneIK(hipJointL, footL, thighLen, shinLen, [-0.06, 0.18, 1.0]);

  const buildBootPoints = (ankle, fPitch, sideSign) => {
    const cp = Math.cos(fPitch), sp = Math.sin(fPitch);
    const local = (lx, ly, lz) => [
      ankle[0] + lx,
      Math.max(0.0, ankle[1] + ly * cp - lz * sp),
      ankle[2] + ly * sp + lz * cp,
    ];
    return {
      ankle,
      shaftTop: local(sideSign * 0.10, 5.2, -0.3),
      ridingTop: local(sideSign * 0.12, 12.6, -0.2),
      heelBack: local(sideSign * 0.12, -ankleBaseY + 2.8, -3.7),
      heelSole: local(sideSign * 0.12, -ankleBaseY, -3.6),
      archSole: local(sideSign * 0.18, -ankleBaseY + 0.35, 1.0),
      ballSole: local(sideSign * 0.32, -ankleBaseY, 3.8),
      toeSole:  local(sideSign * 0.42, -ankleBaseY + 0.35, 7.1),
      toeBox:   local(sideSign * 0.38, -ankleBaseY + 3.2, 6.4),
      instep:   local(sideSign * 0.15, -2.0, 2.4),
    };
  };
  const bootR = buildBootPoints(legR.end, pitchR,  1);
  const bootL = buildBootPoints(legL.end, pitchL, -1);

  const defaultArmTarget = (sh, isRight) => {
    const sgn = isRight ? 1 : -1;
    if (moving) {
      const armPh = isRight ? (phase + Math.PI) : phase;
      const swing = Math.sin(armPh);
      if (isRunning) {
        const zOff = swing * 11.8 + 4.5;
        const yOff = -15.4 + (swing > 0 ? swing * 6.5 : -swing * 1.4);
        const xOff = sgn * (1.2 - Math.max(0, swing) * 2.0);
        return [sh[0] + xOff, sh[1] + yOff, sh[2] + zOff];
      }
      const zOff = swing * 9.2 + 1.4;
      const yOff = -(upperArmLen + forearmLen) * 0.93 + Math.abs(swing) * 2.0 + Math.max(0, swing) * 1.8;
      const xOff = sgn * 1.65;
      return [sh[0] + xOff, sh[1] + yOff, sh[2] + zOff];
    }
    const flare = stance === "easygoing" ? 2.2 : stance === "confident" ? 2.0 : 1.75;
    return [sh[0] + sgn * flare, sh[1] - (upperArmLen + forearmLen) * 0.94, sh[2] + 2.0];
  };

  const tgtR = handTargetR || defaultArmTarget(shoulderR, true);
  const tgtL = handTargetL || defaultArmTarget(shoulderL, false);

  const armR = solveTwoBoneIK(shoulderR, tgtR, upperArmLen, forearmLen, elbowPoleR);
  const armL = solveTwoBoneIK(shoulderL, tgtL, upperArmLen, forearmLen, elbowPoleL);

  const camPitch = pose.closeup ? 0.08 : 0.30;
  const cosA = Math.cos(angle), sinA = Math.sin(angle);
  const cosP = Math.cos(camPitch), sinP = Math.sin(camPitch);

  const project3D = (pt) => {
    const yr = pt[1] * heightScale;
    const xr = pt[0] * cosA + pt[2] * sinA;
    const zr = -pt[0] * sinA + pt[2] * cosA;
    return {
      x: xr,
      y: -yr * cosP + zr * sinP,
      z: zr,
    };
  };

  let armR2D = {
    shoulder: project3D(shoulderR),
    elbow: project3D(armR.mid),
    wrist: project3D(armR.end),
    flexion: armR.flexion,
    gripping: !!(heldProp || isRunning || isSweep || act === "carry" || act === "craft" || act === "machinery" || act === "pump"),
  };
  const armL2D = {
    shoulder: project3D(shoulderL),
    elbow: project3D(armL.mid),
    wrist: project3D(armL.end),
    flexion: armL.flexion,
    gripping: !!(isRunning || isSweep || act === "carry" || act === "machinery" || act === "pump"),
  };

  if (pose.reach && Array.isArray(pose.reach) && pose.reach.length === 2) {
    const [rx, ry] = pose.reach;
    const sh = armR2D.shoulder;
    const dx = rx - sh.x, dy = ry - sh.y;
    const d = Math.hypot(dx, dy) || 1;
    const maxR = (upperArmLen + forearmLen) * heightScale * 0.98;
    const cl = Math.min(d, maxR);
    const wx = sh.x + (dx / d) * cl, wy = sh.y + (dy / d) * cl;
    const bend = Math.sqrt(Math.max(0, (upperArmLen * heightScale) ** 2 - (cl * 0.5) ** 2)) * 0.65;
    const sign = sinA >= 0 ? -1 : 1;
    armR2D = {
      shoulder: sh,
      elbow: { x: (sh.x + wx) * 0.5 + (dy / d) * bend * sign * 0.5, y: (sh.y + wy) * 0.5 + Math.abs(dx / d) * bend * 0.7, z: sh.z + 2 },
      wrist: { x: wx, y: wy, z: sh.z + 5 },
      flexion: 0.7,
      gripping: true,
    };
  }

  const lagPhase = phase - 0.58;
  const secondaryLag = {
    trailAngle: (isRunning ? 0.34 : moving ? 0.12 : 0) + (moving ? Math.sin(lagPhase * 2) * (isRunning ? 0.11 : 0.04) : breeze * 0.035),
    bounceY: moving ? Math.cos(lagPhase * 2) * (isRunning ? 1.5 : 0.6) : 0,
  };

  // The head is drawn in the body's view while walking or running: the small sway of the head with
  // each step would otherwise flip it to the other view whenever the colonist faces straight up or
  // down the screen. Standing, a real turn of the head (looking around) can still change its view.
  const headQuad = moving ? torsoQuad : stickyDirection(rawAngle + headYaw * 0.45, torsoQuad);

  return {
    female,
    rawAngle,
    angle,
    quad: torsoQuad,
    torsoQuad,
    headQuad,
    time,
    phase,
    moving,
    isRunning,
    isSweep,
    act,
    stance,
    heightScale,
    buildScale,
    shoulderScale,
    hipScale,
    breathe,
    breeze,
    secondaryLag,
    forceSeatedLegs,
    forceCrouchLegs,
    camPitch,
    cosP,
    sinP,
    dims: {
      hipHalfW,
      waistHalfW,
      chestHalfW,
      pelvisOuterW,
      shoulderHalfW,
    },
    angles: {
      pelvisYaw: angle + pelvisYaw,
      torsoYaw: angle + torsoYaw,
      torsoPitch,
      torsoRoll,
      headYaw: angle + totalHeadYaw,
      headPitch: totalHeadPitch,
      headRoll: torsoRoll * 0.35 + headRoll,
    },
    spinePt,
    project3D,
    pelvis: project3D([pelvisX, pelvisY, pelvisZ]),
    waist: project3D(waistCenter),
    chest: project3D(chestCenter),
    shoulderCenter: project3D(shoulderCenter),
    neckTop: project3D(neckTop),
    headCenter: project3D(headBase),
    legR: {
      hip: project3D(hipJointR),
      knee: project3D(legR.mid),
      ankle: project3D(legR.end),
      boot: Object.fromEntries(Object.entries(bootR).map(([k, v]) => [k, project3D(v)])),
      pitch: pitchR,
      flexion: legR.flexion,
      side: 1,
    },
    legL: {
      hip: project3D(hipJointL),
      knee: project3D(legL.mid),
      ankle: project3D(legL.end),
      boot: Object.fromEntries(Object.entries(bootL).map(([k, v]) => [k, project3D(v)])),
      pitch: pitchL,
      flexion: legL.flexion,
      side: -1,
    },
    armR: { ...armR2D, side: 1 },
    armL: { ...armL2D, side: -1 },
    broom: heldProp?.kind === "broom" ? {
      top: project3D(heldProp.top3D),
      mid: project3D(heldProp.mid3D),
      head: project3D(heldProp.head3D),
      sweepVel: heldProp.sweepVel,
    } : null,
    heldProp: heldProp && heldProp.kind !== "broom" ? {
      kind: heldProp.kind,
      pos: project3D(heldProp.pos3D),
    } : null,
  };
}
