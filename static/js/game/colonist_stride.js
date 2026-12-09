import { Euler, Group, MathUtils, Quaternion } from "../vendor/three.min.js";

const TAU = Math.PI * 2;

// The phase advances with distance, so a grounded foot can move backward in
// character space by the exact distance the character advances in the scene.
export const strideDistancePerRadian = (slow) => slow ? 6.7 : 9.5;

function softMin(a, b, k = 0.22) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

export function strideLeg(hip, knee, ankle, sole, heel, toeTip) {
  const upperY = hip.y - knee.y, upperZ = hip.z - knee.z;
  const lowerY = knee.y - ankle.y, lowerZ = knee.z - ankle.z;
  const upperPitch = Math.atan2(upperZ, upperY);
  return {
    hip, ankle, sole, heel, toeTip, upper: Math.hypot(upperY, upperZ), lower: Math.hypot(lowerY, lowerZ),
    upperPitch, jointPitch: Math.atan2(lowerZ, lowerY) - upperPitch,
    y: ankle.y, z: ankle.z, toe: 0,
  };
}

function plantFeet(figure, phase, walking, slow, scale, pelvisX, idle, S, pelvisRoll, pelvisYaw) {
  const cycle = TAU * strideDistancePerRadian(slow) / scale;
  const stance = slow ? 0.54 : 0.47;
  const stanceDistance = cycle * stance;

  // Phase-lagged vertical weight curve: front leg lands nearly extended at heel strike (u~0),
  // then drops smoothly into cushioned weight acceptance (u~0.11) before rising through mid-stance!
  const walkBob = slow
    ? (-0.80 - 0.98 * Math.cos(phase * 2 - 1.48) - 0.08 * Math.sin(phase * 4 - 1.55))
    : (-0.78 - 1.24 * Math.cos(phase * 2 - 0.52));
  let pelvisY = walking * walkBob + S.pelvisY * idle;

  const heelStrike = -0.185, toeOff = 0.32;
  const hipHalfW = figure.pelvisHalfWidth || 0;
  const dHipYBase = hipHalfW * Math.sin(pelvisRoll);
  const dHipZBase = -hipHalfW * Math.sin(pelvisYaw);

  for (const [i, leg] of figure.strideLegs.entries()) {
    const side = i ? 1 : -1;
    const dHipY = side * dHipYBase;
    const dHipZ = side * dHipZBase;
    const time = phase / TAU + i * 0.5;
    const u = time - Math.floor(time);
    let forward, lift = 0, toe = 0;
    if (u <= stance) {
      forward = stanceDistance * 0.5 - cycle * u;
      if (slow) {
        toe = heelStrike * (1 - MathUtils.smoothstep(u, 0, 0.13)) + toeOff * MathUtils.smoothstep(u, 0.32, stance);
      }
    } else {
      const swing = (u - stance) / (1 - stance);
      const ease = swing * swing * (3 - 2 * swing);
      const tangent = swing * (1 - swing) * (1 - 2 * swing);
      const arc = Math.sin(Math.PI * swing);
      forward = stanceDistance * (ease - 0.5) - cycle * (1 - stance) * tangent;
      if (slow) {
        // Slight asymmetric swing lift: clears toe briskly after push-off, glides smoothly into heel strike
        const asym = Math.sin(Math.PI * Math.pow(swing, 0.88));
        lift = 3.85 * asym * asym;
        toe = MathUtils.lerp(toeOff, heelStrike, MathUtils.smoothstep(swing, 0.04, 0.94));
      } else {
        // Athletic run swing: crisp ankle push-off (+0.40), higher heel fold under hamstring, clean dorsiflexed landing
        const fold = Math.sin(Math.PI * Math.pow(swing, 0.82));
        lift = 8.4 * fold * fold;
        const pushPoint = 0.40 * (1 - MathUtils.smoothstep(swing, 0.0, 0.36));
        const landPrep = -0.20 * MathUtils.smoothstep(swing, 0.62, 0.96);
        toe = pushPoint + landPrep;
      }
    }
    leg.toe = walking * toe;
    const pivot = toe < 0 ? leg.heel : leg.toeTip;
    const roll = slow ? leg.toe : 0;
    const sin = Math.sin(roll), cos = Math.cos(roll);
    leg.y = leg.ankle.y + walking * lift + leg.sole * (1 - cos) + pivot * sin;
    leg.z = leg.ankle.z + walking * forward + pivot * (1 - cos) - leg.sole * sin;
    const reach = leg.upper + leg.lower - 0.16 * walking;
    const dzEff = leg.z - (leg.hip.z + dHipZ);
    const availableHeight = Math.sqrt(Math.max(0, reach ** 2 - dzEff ** 2 - pelvisX ** 2));
    pelvisY = softMin(pelvisY, leg.y - (leg.hip.y + dHipY) + availableHeight, 0.24 * walking + 0.02);
  }
  figure.body.position.set(pelvisX, pelvisY, 0);

  for (const [i, leg] of figure.strideLegs.entries()) {
    const side = i ? 1 : -1;
    const dy = leg.y - (leg.hip.y + side * dHipYBase) - pelvisY;
    const dz = leg.z - (leg.hip.z + side * dHipZBase);
    const vertical = Math.hypot(dy, pelvisX);
    const cosine = (vertical ** 2 + dz ** 2 - leg.upper ** 2 - leg.lower ** 2) / (2 * leg.upper * leg.lower);
    const ikKnee = Math.acos(MathUtils.clamp(cosine, -1, 1)) - leg.jointPitch;
    const ikThigh = Math.atan2(-dz, vertical) - Math.atan2(leg.lower * Math.sin(ikKnee + leg.jointPitch), leg.upper + leg.lower * Math.cos(ikKnee + leg.jointPitch)) - leg.upperPitch;
    const ikHipZ = Math.atan2(-pelvisX, -dy);

    // Blend seamlessly between IK stride and idle contrapposto across `walking` (`0..1`) so stopping never pops!
    figure.hips[i].rotation.set(
      MathUtils.lerp(S.hipX[i], ikThigh, walking),
      0,
      MathUtils.lerp(S.hipZ[i], ikHipZ, walking),
      "ZXY",
    );
    figure.knees[i].rotation.x = MathUtils.lerp(S.knee[i], ikKnee, walking);
  }
}

/** Keep the original joint coordinates inside a frame that can turn at the waist (and optionally articulate the chest). */
export function makeStrideTorso(body, waist, chest = null) {
  const pivot = new Group(), upper = new Group();
  pivot.position.copy(waist);
  upper.position.copy(waist).negate();
  pivot.add(upper);
  body.add(pivot);
  if (!chest) return { pivot, upper, chestPivot: null, chestUpper: upper };
  const chestPivot = new Group(), chestUpper = new Group();
  chestPivot.position.copy(chest);
  chestUpper.position.copy(chest).negate();
  chestPivot.add(chestUpper);
  upper.add(chestPivot);
  return { pivot, upper, chestPivot, chestUpper };
}

// Organic asymmetric breath curve (0..1): smooth inhale swell followed by a softer, slightly longer exhale rest
function organicBreath(t) {
  const phase = (t / 4.1) % 1;
  const u = phase < 0 ? phase + 1 : phase;
  if (u < 0.42) {
    const s = u / 0.42;
    return Math.sin(s * Math.PI * 0.5) ** 1.45;
  }
  const s = (u - 0.42) / 0.58;
  return Math.cos(s * Math.PI * 0.5) ** 1.65;
}

// Slow grounded weight micro-shift (-1..1) with calm settled holds rather than constant sine oscillation
function groundedWeightDrift(t) {
  const raw = Math.sin(t * 0.56 + 0.7) + 0.28 * Math.sin(t * 1.12 + 1.9);
  return Math.tanh(raw * 1.15) * 0.85;
}

// Four distinct idle stances giving family members recognizable resting body language
const STANCES = {
  relaxed: {
    pelvisX: -0.18, pelvisY: -0.04, pelvisRoll: 0.014,
    hipX: [0.012, -0.036], hipZ: [-0.014, -0.010],
    knee: [0.012, 0.072],
    armX: [0.032, 0.018], armY: [0, 0], armZ: [0.044, 0.058],
    elbowX: [-0.135, -0.175], elbowY: [0.04, -0.04], elbowZ: [0, 0],
    wristX: [0, 0], wristZ: [0.038, -0.038],
    torso: [0, 0.028, 0.012],
    head: [-0.012, -0.022, -0.010],
  },
  confident: {
    // Hand planted cleanly on right hip (index 0 = Right arm, leaving Left tool arm free!), proud shoulder counter-tilt
    pelvisX: -0.34, pelvisY: -0.06, pelvisRoll: 0.024,
    hipX: [0.016, -0.056], hipZ: [-0.026, 0.018],
    knee: [0.010, 0.105],
    armX: [1.120, 0.022], armY: [0.900, 0], armZ: [0.990, 0.068],
    armXFem: 1.286, armYFem: 0.621, armZFem: 1.104, elbowXFem: -1.71,
    elbowX: [-1.35, -0.19], elbowY: [0, -0.04], elbowZ: [0, 0],
    wristX: [0, 0], wristZ: [-0.95, -0.042],
    torso: [-0.020, 0.058, 0.024],
    head: [-0.024, -0.046, -0.016],
  },
  easygoing: {
    // Casual contrapposto lean onto the left hip with a relaxed right knee and warm head tilt
    pelvisX: 0.46, pelvisY: -0.09, pelvisRoll: -0.030,
    hipX: [-0.068, 0.016], hipZ: [0.026, 0.034],
    knee: [0.142, 0.012],
    armX: [0.028, 0.046], armY: [0, 0], armZ: [0.076, 0.052],
    elbowX: [-0.205, -0.130], elbowY: [0.05, -0.04], elbowZ: [0, 0],
    wristX: [0, 0], wristZ: [0.046, -0.034],
    torso: [-0.020, -0.065, -0.034],
    head: [-0.008, 0.050, 0.054],
  },
  attentive: {
    // Balanced, shoulder-width frontier readiness: planted footing, squared chest, engaged forearms
    pelvisX: 0.0, pelvisY: -0.03, pelvisRoll: 0.0,
    hipX: [0.010, 0.010], hipZ: [-0.038, 0.038],
    knee: [0.020, 0.022],
    armX: [0.015, 0.015], armY: [0, 0], armZ: [0.078, 0.078],
    elbowX: [-0.27, -0.27], elbowY: [0.06, -0.06], elbowZ: [0, 0],
    wristX: [0, 0], wristZ: [0.032, -0.032],
    torso: [-0.020, 0.0, 0.0],
    head: [-0.018, 0.0, 0.0],
  },
};

const _qTorso = new Quaternion(), _qChest = new Quaternion(), _qInv = new Quaternion(), _eTmp = new Euler();

/** The skinned and classic figures use the same stride before their action poses. */
export function poseStride(figure, torso, state, travel, spread = 0, scale = 1) {
  const phase = state.phase || 0;
  const t = state.time || 0;
  const slow = state.slow !== false;
  const walking = state.act || travel < 0.0001 ? 0 : travel;
  const idle = state.act ? 0 : 1 - travel;
  const careful = slow ? walking : 0;
  const running = slow ? 0 : walking;
  const isFem = figure.look?.gender === "female";
  const stanceName = figure.look?.stance in STANCES ? figure.look.stance : "relaxed";
  const S = STANCES[stanceName];
  const turnRate = MathUtils.clamp(state.turnRate || 0, -2.6, 2.6);
  const stopNod = state.stopNod || 0;

  const sideSway = careful * (isFem ? 1 : 0.45) * Math.sin(phase);
  const step = walking ? Math.cos(phase) : Math.sin(phase);
  const swing = travel * step * (slow ? 0.30 : 0.40);
  const upperArm = Math.cos(phase - 0.16);
  const forearm = Math.cos(phase - 0.46);
  const wrist = Math.cos(phase - 0.72);
  const holdingTool = figure.toolKind && figure.toolKind !== "hand";
  const shSlider = MathUtils.clamp(((figure.look?.shoulders ?? 50) - 50) / 50, -1, 1);

  // Living breathing (0..1) and rooted-boot weight drift (-1..1) when `time > 0`
  const live = t > 0 ? 1 : 0;
  const breath01 = live * organicBreath(t);
  const breathSigned = live * (breath01 - 0.38);
  const driftWave = live * groundedWeightDrift(t);
  figure.breath01 = breath01 * idle;

  // Rooted-boot idle drift: counter-angle hip abduction around the planted boot soles (~35.5 leg height)
  // so shifting weight subtly at the hips NEVER makes the boots skate sideways across the floor!
  const idleDriftX = driftWave * 0.16 * idle;
  const footRootHipZ = -idleDriftX / 35.5;

  // Contra-lateral pelvic tilt & pelvic counter-yaw on the drawn 3D pelvis (`figure.pelvisRot`)
  const walkPelvisRoll = careful * (isFem ? 0.036 : 0.024) * Math.sin(phase) - turnRate * walking * 0.012;
  const walkPelvisYaw = walking * (slow ? 0.092 : 0.115) * Math.cos(phase - 0.08);
  const totalPelvisRoll = walkPelvisRoll + (driftWave * 0.014) * idle;
  const totalPelvisYaw = walkPelvisYaw;
  if (figure.pelvisRot) {
    figure.pelvisRot.set(0, totalPelvisYaw, totalPelvisRoll);
  }

  for (const i of [0, 1]) {
    const side = i ? 1 : -1;
    const onHip = stanceName === "confident" && i === 0;
    const isToolArm = i === 1 && holdingTool;
    const toolDamp = isToolArm ? 0.46 : 1.0;

    // Clavicle follow-through: gentle rise on inhale + subtle roll forward/back with arm swing
    if (figure.clavicles?.[i]) {
      const clavLift = (onHip ? 0.014 : 0.038) * breath01 * idle + 0.014 * running * Math.abs(upperArm);
      const clavYaw = walking * toolDamp * (slow ? 0.030 : 0.052) * (-upperArm);
      figure.clavicles[i].rotation.set(0, clavYaw, side * clavLift);
    }

    const breatheHang = idle * breath01 * (onHip ? 0.008 : 0.022);
    const armSwing = (careful
      ? -0.285 * careful * side * upperArm
      : -side * swing * (0.82 - 0.16 * walking + 0.24 * running)) * toolDamp;
    const baseArmX = onHip && isFem ? S.armXFem : S.armX[i];
    const baseArmY = onHip && isFem ? S.armYFem : S.armY[i];
    const baseArmZ = onHip && isFem ? S.armZFem : S.armZ[i];
    const idleArmPitch = (baseArmX - (onHip ? 0 : 0.014 * breathSigned)) * idle;
    const armBias = isToolArm && walking
      ? (-0.14 * careful + 0.10 * running)
      : (careful ? -0.018 * careful : +0.22 * running);
    const hipClear = onHip ? spread * 0.45 : spread;
    const baseHang = MathUtils.lerp(baseArmZ, slow ? 0.095 : 0.135, travel);
    const hang = baseHang + hipClear + breatheHang - 0.018 * walking - 0.024 * careful * side * upperArm;
    const runCrossY = running * (-side * 0.20) + careful * (-side * 0.04);
    figure.shoulders[i].rotation.set(armSwing + idleArmPitch + armBias, baseArmY * idle + runCrossY, side * hang);

    const rawElbow = onHip && isFem ? S.elbowXFem : S.elbowX[i];
    const idleElbow = (onHip ? rawElbow + spread * 1.35 - shSlider * 0.11 : rawElbow - 0.024 * breath01);
    let bend;
    if (careful) {
      const targetCarry = isToolArm ? (-0.34 - 0.06 * side * forearm) : (-0.21 - 0.145 * side * forearm);
      bend = MathUtils.lerp(idleElbow, targetCarry, careful);
    } else if (running) {
      // Athletic runner's forearm tuck: hand drives up toward upper ribs on upswing, opens past hip on backswing
      const runTarget = isToolArm ? (-0.88 - 0.12 * side * forearm) : (-1.18 - 0.32 * side * forearm);
      bend = MathUtils.lerp(idleElbow, runTarget, running);
    } else {
      bend = idleElbow;
    }
    const walkInwardY = walking * (-side * (slow ? 0.045 : 0.10));
    figure.elbows[i].rotation.set(bend, S.elbowY[i] * idle + walkInwardY, S.elbowZ[i] * idle);

    const wristSwing = isToolArm ? 0 : (slow ? 0.085 : 0.11) * walking * side * wrist;
    const wristDrape = isToolArm ? 0 : (S.wristZ[i] + side * 0.014 * breath01) * idle;
    figure.hands[i].rotation.set(wristSwing + S.wristX[i] * idle, 0, wristDrape);
  }

  const { body, head, chestPivot } = figure;
  const idleXWeight = (!slow && state.moving) ? 0 : idle;
  const targetPelvisX = (slow ? -0.95 * sideSway : 0) + S.pelvisX * idleXWeight + idleDriftX;
  if (walking) {
    plantFeet(figure, phase, walking, slow, scale, targetPelvisX, idle, S,
      figure.pelvisRot ? totalPelvisRoll : 0, figure.pelvisRot ? totalPelvisYaw : 0);
  } else {
    figure.hips[0].rotation.set(S.hipX[0] * idle, 0, (S.hipZ[0] + footRootHipZ) * idle);
    figure.hips[1].rotation.set(S.hipX[1] * idle, 0, (S.hipZ[1] + footRootHipZ) * idle);
    figure.knees[0].rotation.x = S.knee[0] * idle;
    figure.knees[1].rotation.x = S.knee[1] * idle;
    body.position.set(targetPelvisX, (S.pelvisY + breathSigned * 0.085) * idle, 0);
  }

  // Bank gently into turns when moving
  const turnBankZ = -turnRate * walking * (slow ? 0.024 : 0.042);
  body.rotation.set(stopNod * 0.35, 0, turnBankZ);

  const hasSplitChest = !!chestPivot;
  const setTorsoAndChest = (tx, ty, tz, headLeadY = 0, steadyGaze = false) => {
    if (hasSplitChest) {
      // Keep forward lean on Spine so Shirt & Overshirt back layers never separate at Chest,
      // while distributing counter-twist & lateral sway organically across Spine -> Chest!
      torso.rotation.set(tx, ty * 0.42, tz * 0.45);
      chestPivot.rotation.set(0, ty * 0.58, tz * 0.55);
    } else {
      torso.rotation.set(tx, ty, tz);
    }
    if (steadyGaze) {
      // Counter-rotate head against combined spine+chest rotation so forward gaze stays calm & level
      _qTorso.setFromEuler(torso.rotation);
      if (hasSplitChest) {
        _qChest.setFromEuler(chestPivot.rotation);
        _qTorso.multiply(_qChest);
      }
      _qInv.copy(_qTorso).invert();
      _eTmp.setFromQuaternion(_qInv, "XYZ");
      const keep = slow ? 0.94 : 0.88;
      head.rotation.set(
        _eTmp.x * keep + S.head[0] * 0.15,
        _eTmp.y * keep + headLeadY,
        _eTmp.z * keep - turnBankZ * 0.45,
      );
    }
  };

  if (careful) {
    const tx = careful * (0.042 + 0.009 * Math.cos(phase * 2 - 0.72)) + stopNod * 0.65;
    const ty = -0.084 * careful * Math.cos(phase - 0.12) + turnRate * careful * 0.025;
    const tz = -0.026 * sideSway + turnBankZ * 0.35;
    setTorsoAndChest(tx, ty, tz, turnRate * careful * 0.065, true);
  } else if (running) {
    const tx = running * (0.145 + 0.018 * Math.cos(phase * 2 - 0.50)) + stopNod * 0.65;
    const ty = -0.135 * running * Math.cos(phase - 0.10) + turnRate * running * 0.035;
    const tz = -0.026 * running * step + turnBankZ * 0.45;
    setTorsoAndChest(tx, ty, tz, turnRate * running * 0.075, true);
  } else {
    // Living idle: lower spine stays grounded while upper chest rises gently with each breath,
    // and head follows eye glances softly for sentient, observant poise
    const gazeX = state.idleGaze?.[0] || 0, gazeY = state.idleGaze?.[1] || 0;
    const inhaleChestPitch = -breathSigned * 0.036 * idle;
    const driftTorsoRoll = -driftWave * 0.014 * idle;
    const headYawDrift = (driftWave * 0.032 + gazeX * 0.065) * idle;
    const headPitchGaze = -gazeY * 0.045 * idle;
    const headRollDrift = (driftWave * 0.015 + gazeX * 0.018) * idle;
    if (hasSplitChest) {
      torso.rotation.set(S.torso[0] * 0.45 * idle + stopNod * 0.35, S.torso[1] * 0.42 * idle, (S.torso[2] * 0.45 + driftTorsoRoll * 0.4) * idle);
      chestPivot.rotation.set((S.torso[0] * 0.55 + inhaleChestPitch) * idle + stopNod * 0.55, S.torso[1] * 0.58 * idle + gazeX * 0.018 * idle, (S.torso[2] * 0.55 + driftTorsoRoll * 0.6) * idle);
    } else {
      torso.rotation.set((S.torso[0] + inhaleChestPitch * 0.7) * idle + stopNod * 0.65, S.torso[1] * idle, (S.torso[2] + driftTorsoRoll) * idle);
    }
    head.rotation.set(
      (S.head[0] - inhaleChestPitch * 0.62) * idle + headPitchGaze + stopNod * 0.25,
      S.head[1] * idle + headYawDrift,
      S.head[2] * idle + headRollDrift,
    );
  }
  return !!walking;
}
