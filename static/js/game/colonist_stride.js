import { Group, MathUtils } from "../vendor/three.min.js";

const TAU = Math.PI * 2;

// The phase advances with distance, so a grounded foot can move backward in
// character space by the exact distance the character advances in the scene.
export const strideDistancePerRadian = (slow) => slow ? 6.7 : 9.5;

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

function plantFeet(figure, phase, walking, slow, scale) {
  const cycle = TAU * strideDistancePerRadian(slow) / scale;
  // Walking has a brief two-foot support period. Running has a brief flight instead.
  const stance = slow ? 0.54 : 0.47;
  const stanceDistance = cycle * stance;
  const pelvisX = slow ? -0.95 * walking * Math.sin(phase) : 0;
  let pelvisY = walking * (-0.65 - 0.85 * Math.cos(phase * 2));
  // Adapted from the contact, passing and push-off poses in Zuendholz's Walk Cycle.
  const heelStrike = -0.20, toeOff = 0.30;
  for (const [i, leg] of figure.strideLegs.entries()) {
    const time = phase / TAU + i * 0.5;
    const u = time - Math.floor(time);
    let forward, lift = 0, toe = 0;
    if (u <= stance) {
      forward = stanceDistance * 0.5 - cycle * u;
      if (slow) {
        toe = heelStrike * (1 - MathUtils.smoothstep(u, 0, 0.13)) + toeOff * MathUtils.smoothstep(u, 0.33, stance);
      }
    } else {
      const swing = (u - stance) / (1 - stance);
      const ease = swing * swing * (3 - 2 * swing);
      // Match the backward velocity of the planted step at both ends of the swing.
      const tangent = swing * (1 - swing) * (1 - 2 * swing);
      const arc = Math.sin(Math.PI * swing);
      forward = stanceDistance * (ease - 0.5) - cycle * (1 - stance) * tangent;
      lift = (slow ? 3.6 : 7.5) * arc ** 2;
      toe = slow ? MathUtils.lerp(toeOff, heelStrike, MathUtils.smoothstep(swing, 0, 1)) : 0.27 * arc * Math.sin(TAU * swing);
    }
    leg.toe = walking * toe;
    const pivot = toe < 0 ? leg.heel : leg.toeTip;
    const roll = slow ? leg.toe : 0;
    const sin = Math.sin(roll), cos = Math.cos(roll);
    // Offset the ankle by the inverse motion of the contact point. The heel
    // or forefoot can then stay on the ground while the rest of the boot rolls.
    leg.y = leg.ankle.y + walking * lift + leg.sole * (1 - cos) + pivot * sin;
    leg.z = leg.ankle.z + walking * forward + pivot * (1 - cos) - leg.sole * sin;
    const reach = leg.upper + leg.lower - 0.18 * walking;
    const availableHeight = Math.sqrt(Math.max(0, reach ** 2 - (leg.z - leg.hip.z) ** 2 - pelvisX ** 2));
    pelvisY = Math.min(pelvisY, leg.y - leg.hip.y + availableHeight);
  }
  figure.body.position.set(pelvisX, pelvisY, 0);
  for (const [i, leg] of figure.strideLegs.entries()) {
    const dy = leg.y - leg.hip.y - pelvisY, dz = leg.z - leg.hip.z;
    const vertical = Math.hypot(dy, pelvisX);
    const cosine = (vertical ** 2 + dz ** 2 - leg.upper ** 2 - leg.lower ** 2) / (2 * leg.upper * leg.lower);
    const knee = Math.acos(MathUtils.clamp(cosine, -1, 1));
    // Positive knee pitch sends the lower leg back. Aim the thigh above that bend.
    const thigh = Math.atan2(-dz, vertical) - Math.atan2(leg.lower * Math.sin(knee), leg.upper + leg.lower * Math.cos(knee));
    // Roll the already-bent leg back underneath the planted boot as the pelvis shifts.
    figure.hips[i].rotation.set(thigh - leg.upperPitch, 0, Math.atan2(-pelvisX, -dy), "ZXY");
    figure.knees[i].rotation.x = knee - leg.jointPitch;
  }
}

/** Keep the original joint coordinates inside a frame that can turn at the waist. */
export function makeStrideTorso(body, waist) {
  const pivot = new Group(), upper = new Group();
  pivot.position.copy(waist);
  upper.position.copy(waist).negate();
  pivot.add(upper);
  body.add(pivot);
  return { pivot, upper };
}

/** The skinned and classic figures use the same stride before their action poses. */
export function poseStride(figure, torso, state, travel, spread = 0, scale = 1) {
  const phase = state.phase || 0;
  const slow = state.slow !== false;
  // Work and interaction poses use their normal reach, even if a walk just ended.
  const walking = state.act || travel < 0.0001 ? 0 : travel;
  const careful = slow ? walking : 0;
  const running = slow ? 0 : walking;
  const step = walking ? Math.cos(phase) : Math.sin(phase);
  const swing = travel * step * (slow ? 0.27 : 0.48);
  const upperArm = Math.cos(phase - 0.15);
  const forearm = Math.cos(phase - 0.43);
  const wrist = Math.cos(phase - 0.67);
  const holdingTool = figure.toolKind && figure.toolKind !== "hand";
  figure.hips[0].rotation.set(walking ? 0 : -swing, 0, 0);
  figure.hips[1].rotation.set(walking ? 0 : swing, 0, 0);
  for (const i of [0, 1]) {
    const side = i ? 1 : -1;
    figure.knees[i].rotation.x = travel * Math.max(0, Math.sin(phase + 0.8 + i * Math.PI)) * 0.75;
    const breathe = (1 - travel) * Math.sin((state.time || 0) * 1.7 + side) * 0.02;
    const armSwing = careful ? -0.22 * careful * side * upperArm : -side * swing * (0.72 - 0.19 * walking + 0.14 * running);
    const armBias = careful ? -0.015 * careful : -0.055 * walking;
    const hang = 0.12 + spread + breathe - 0.02 * walking - 0.025 * careful * side * upperArm;
    figure.shoulders[i].rotation.set(armSwing + 0.04 * (1 - travel) + armBias, 0, side * hang);
    // A little delay from upper arm to forearm to wrist lets the swing settle naturally.
    const bend = careful ? MathUtils.lerp(-0.3, -0.17 - 0.115 * side * forearm, careful)
      : -0.3 - travel * (0.1 - side * step * 0.055) + 0.13 * walking - 0.45 * running;
    figure.elbows[i].rotation.set(bend, 0, 0);
    figure.hands[i].rotation.x = i === 1 && holdingTool ? 0 : 0.072 * careful * side * wrist;
  }
  const { body, head } = figure;
  if (walking) plantFeet(figure, phase, walking, slow, scale);
  else body.position.set(0, travel * (Math.abs(step) * 0.85 - 0.55), 0);
  body.rotation.set((travel - walking) * 0.035, 0, -(travel - walking) * step * 0.02);
  // The shoulders counter the step and balance the hips' sideways shift.
  // Turning at the waist leaves the planted boot where the leg solver put it.
  if (careful) {
    torso.rotation.set(careful * (-0.035 + 0.007 * Math.cos(phase * 2 - 0.35)),
      -0.073 * careful * Math.cos(phase - 0.10), -0.021 * careful * Math.sin(phase));
    head.rotation.set(-0.90 * torso.rotation.x, -0.92 * torso.rotation.y, -0.90 * torso.rotation.z);
  } else {
    torso.rotation.set(running * (0.089 + 0.010 * Math.cos(phase * 2)), -0.039 * running * step, -0.013 * running * step);
    head.rotation.set(-0.86 * torso.rotation.x, travel * step * 0.025 - torso.rotation.y * 0.75, -body.rotation.z * 0.64);
  }
  return !!walking;
}
