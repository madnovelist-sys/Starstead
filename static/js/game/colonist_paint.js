import * as THREE from "../vendor/three.min.js";
import { CelMaterial, celGradient } from "./ink.js";
import { faceOption } from "./face_options.js";

const finishes = {
  skin: { shadow: 29, middle: 105, light: 249, grain: 0.075, brush: [1, 0.65, 1] },
  hair: { shadow: 62, middle: 150, light: 255, grain: 0.105, brush: [3.4, 0.34, 3.0] },
  brows: { shadow: 52, middle: 140, light: 248, grain: 0.08, brush: [2.4, 0.45, 1.8] },
  cloth: { shadow: 40, middle: 132, light: 246, grain: 0.115, brush: [1.6, 1.8, 1.6] },
  detail: { shadow: 72, middle: 151, light: 241, grain: 0.025, brush: [1, 1, 1] },
  eye: { shadow: 118, middle: 188, light: 250, grain: 0.015, brush: [1, 1, 1] },
};
const ramps = new Map();
const paint = new Map();
const classicPaint = new WeakMap();
const LINER = "#2b2024"; // the eyeliner's colour

function ramp(finish) {
  if (ramps.has(finish)) return ramps.get(finish);
  const { shadow, middle, light } = finishes[finish];
  const size = 64;
  const values = new Uint8Array(size * 4);
  for (let i = 0; i < size; i++) {
    const t = i / (size - 1);
    const low = THREE.MathUtils.smoothstep(t, 0.18, 0.50);
    const high = THREE.MathUtils.smoothstep(t, 0.51, 0.81);
    const v = Math.round(shadow + (middle - shadow) * low + (light - middle) * high);
    values.set([v, v, v, 255], i * 4);
  }
  const map = new THREE.DataTexture(values, size, 1, THREE.RGBAFormat);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  ramps.set(finish, map);
  return map;
}

const BRUSH = /* glsl */`
varying vec3 vPaintPosition;
uniform vec3 uBrushDirection;
uniform float uBrushGrain;

float paintHash(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.yzx + 33.33);
  return fract((p.x + p.y) * p.z);
}

float paintNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  vec2 e = vec2(0.0, 1.0);
  return mix(mix(mix(paintHash(i + e.xxx), paintHash(i + e.yxx), f.x),
                 mix(paintHash(i + e.xyx), paintHash(i + e.yyx), f.x), f.y),
             mix(mix(paintHash(i + e.xxy), paintHash(i + e.yxy), f.x),
                 mix(paintHash(i + e.xyy), paintHash(i + e.yyy), f.x), f.y), f.z);
}
`;

// Work in neutral mesh coordinates so the paint travels with skinning and face sliders.
const FACE_FRAME = /* glsl */`
#ifndef FACE_FRAME_DEFINED
#define FACE_FRAME_DEFINED
uniform vec4 uFaceFrame; // one eye's x, eye height, mouth height, mouth depth

float paintedShape(vec2 point, vec2 radius, float edge) {
  return 1.0 - smoothstep(1.0 - edge, 1.0 + edge, length(point / radius));
}

vec3 facePosition(vec3 position) {
  return vec3(position.x, (position.y - uFaceFrame.y) * (3.15 / (uFaceFrame.y - uFaceFrame.z)), position.z - uFaceFrame.w);
}
#endif
`;

const SMALL_FACE = /* glsl */`
uniform float uMouthWidth;
uniform float uSmallSmile;

vec3 smallFaceMarks(vec3 skin, vec3 position) {
  vec3 p = facePosition(position);
  float front = smoothstep(-2.65, -1.25, p.z);
  if (front <= 0.0 || p.y < -4.0 || p.y > 0.85) return skin;
  float acrossEye = abs(p.x) - uFaceFrame.x - 0.15;
  float lid = 0.25 - 0.16 * acrossEye * acrossEye;
  float eye = paintedShape(vec2(acrossEye, p.y - lid), vec2(1.06, 0.23), 0.54);
  float nose = paintedShape(vec2(abs(p.x) - 0.29, p.y + 1.53), vec2(0.39, 0.24), 0.61);
  float smileLift = (0.06 + 0.22 * uSmallSmile) * min(p.x * p.x, 2.2);
  float mouth = paintedShape(vec2(p.x, p.y + 3.15 - smileLift), vec2(uMouthWidth, 0.24), 0.54);
  vec3 pigment = skin * vec3(0.38, 0.24, 0.26);
  return mix(skin, pigment, front * max(eye * 0.84, max(nose * 0.52, mouth * 0.76)));
}

float smallFaceFill(vec3 position) {
  vec3 p = facePosition(position);
  return 0.085 * smoothstep(-2.7, -0.6, p.z) * smoothstep(-5.8, -4.4, p.y) * (1.0 - smoothstep(0.9, 2.1, p.y));
}
`;

export const LIDS = 32; // azimuths the eyelid table is measured at (drawn_colonist.js faceFeatures)
export const LIP_COLS = 16; // columns the lips' outline is given at, from the middle of the mouth out

const LID_HELPERS = /* glsl */`
#ifndef LID_HELPERS_DEFINED
#define LID_HELPERS_DEFINED
#define LIDS ${LIDS}
uniform vec4 uEyeBall;
uniform vec3 uLidAz;
uniform vec3 uLidCorner;
uniform float uLidUp[LIDS], uLidLow[LIDS];

vec2 lidEdges(float az) {
  float f = clamp((az - uLidAz.x) / uLidAz.y, 0.0, float(LIDS) - 1.001);
  int i = int(f);
  float t = f - float(i);
  return vec2(mix(uLidUp[i], uLidUp[i + 1], t), mix(uLidLow[i], uLidLow[i + 1], t));
}
#endif
`;

const NATURAL_LIPS = /* glsl */`
#ifndef LIP_UNIFORMS_DEFINED
#define LIP_UNIFORMS_DEFINED
uniform vec2 uLipSpan;
uniform vec3 uLip[${LIP_COLS} + 1];
#endif

vec3 naturalLipFlush(vec3 skin, vec3 position) {
  if (uLipSpan.x <= 0.0) return skin;
  vec3 side = vec3(abs(position.x), position.yz);
  if (side.z < uLipSpan.y || side.x > uLipSpan.x * 1.06) return skin;
  float u = side.x / uLipSpan.x;
  float f = clamp(u * float(${LIP_COLS}), 0.0, float(${LIP_COLS}) - 0.001);
  int i = int(f);
  vec3 l = mix(uLip[i], uLip[i + 1], f - float(i));
  float dy = side.y - l.x;
  float upper = smoothstep(-0.025, 0.032, l.y - dy) * smoothstep(-0.012, 0.018, dy);
  float lower = smoothstep(-0.035, 0.028, l.z + dy) * smoothstep(-0.018, 0.012, -dy);
  float across = 1.0 - smoothstep(0.86, 1.02, u);
  float flush = clamp((upper * 1.0 + lower * 0.76) * across, 0.0, 1.0);
  vec3 warmVermilion = skin * vec3(0.86, 0.58, 0.56);
  return mix(skin, warmVermilion, flush * 0.34);
}
`;

// Universal painted skin warmth, soft facial depth zones, freckles, character lines, and drawn upper lash line
const SKIN_LIFE = /* glsl */`
uniform vec2 uSkinDetail; // x = freckles (0 none, 1 nose & cheeks, 2 sun-kissed), y = character lines (0 none, 1 laugh, 2 seasoned)

float freckleCell(vec3 q) {
  vec3 cell = floor(q), f = fract(q);
  float best = 1.0;
  for (int dz = -1; dz <= 1; dz++) {
    for (int dy = -1; dy <= 1; dy++) {
      for (int dx = -1; dx <= 1; dx++) {
        vec3 off = vec3(float(dx), float(dy), float(dz));
        vec3 cid = cell + off;
        float keep = paintHash(cid + 19.1);
        if (keep < 0.44) continue;
        vec3 jitter = vec3(paintHash(cid + 3.7), paintHash(cid + 7.3), paintHash(cid + 11.9)) * 0.78 + 0.11;
        float rad = mix(0.16, 0.30, paintHash(cid + 23.5));
        float d = length(off + jitter - f) / rad;
        best = min(best, d);
      }
    }
  }
  return 1.0 - smoothstep(0.55, 1.0, best);
}

vec3 skinLifeAndLashes(vec3 skin, vec3 position) {
  vec3 p = facePosition(position);

  // Sun-kissed forearm/hand freckles when freckles == 2 (outside face band!)
  if (uSkinDetail.x > 1.5 && position.y < uFaceFrame.z - 8.0 && abs(position.x) > 8.5) {
    float armCluster = smoothstep(0.38, 0.72, paintNoise(position * 1.4));
    float armDots = smoothstep(0.73, 0.86, paintNoise(position * 8.4)) * 0.55
                  + smoothstep(0.76, 0.89, paintNoise(position * 13.8 + 7.1)) * 0.45;
    skin = mix(skin, skin * vec3(0.62, 0.44, 0.36), clamp(armCluster * armDots * 0.42, 0.0, 0.38));
  }

  if (p.y < -8.2 || p.y > 4.2) return skin;
  float ax = abs(p.x);
  float front = smoothstep(-2.9, -0.75, p.z);

  // 1. Subtle painted subsurface warmth across nose bridge/tip, upper cheeks, and outer ears
  float noseWarm = paintedShape(vec2(p.x, p.y + 1.42), vec2(0.84, 0.78), 0.78) * smoothstep(-1.3, -0.1, p.z);
  float cheekWarm = paintedShape(vec2(ax - uFaceFrame.x - 0.42, p.y + 1.06), vec2(1.22, 0.76), 0.82) * smoothstep(-2.3, -0.6, p.z);
  float earWarm = smoothstep(uFaceFrame.x + 0.85, uFaceFrame.x + 1.45, ax)
    * (1.0 - smoothstep(-2.1, -0.8, p.z)) * (1.0 - smoothstep(1.3, 2.4, abs(p.y + 0.55)));
  float warmMask = clamp(noseWarm * 0.25 + cheekWarm * 0.22 + earWarm * 0.24, 0.0, 0.36);
  vec3 warmTone = skin * vec3(1.06, 0.83, 0.80);
  skin = mix(skin, warmTone, warmMask);

  // Subtle sunlit lift on brow/forehead and cheekbone highlight plane
  float browLift = paintedShape(vec2(p.x * 0.55, p.y - 1.15), vec2(1.35, 0.85), 0.80) * front;
  skin *= 1.0 + 0.032 * browLift;

  // 2. Soft grounded sculptural depth in eye sockets, under nose, mentolabial sub-lip hollow, and under chin
  float socketDepth = paintedShape(vec2(ax - uFaceFrame.x * 0.82, p.y - 0.34), vec2(0.95, 0.44), 0.76) * front;
  float subNose = paintedShape(vec2(p.x, p.y + 2.02), vec2(0.58, 0.27), 0.72) * front;
  float subLip = paintedShape(vec2(p.x, p.y + 3.80), vec2(0.70, 0.30), 0.72) * front;
  float underChin = (1.0 - smoothstep(-5.5, -4.5, p.y)) * smoothstep(-7.6, -5.8, p.y) * smoothstep(-3.1, -0.9, p.z);
  float coolDepth = clamp(socketDepth * 0.25 + subNose * 0.24 + subLip * 0.32 + underChin * 0.24, 0.0, 0.38);
  skin = mix(skin, skin * vec3(0.82, 0.77, 0.79), coolDepth);

  // 3. Priority #4A — Organic cellular painted freckles (visible & natural across all 5 skin tones!)
  if (uSkinDetail.x > 0.5) {
    float fullSun = step(1.5, uSkinDetail.x);
    float bridgeZone = paintedShape(vec2(p.x, p.y + 1.12), vec2(0.96, 0.60), 0.62) * smoothstep(-1.4, -0.2, p.z);
    float cheekZone = paintedShape(vec2(ax - uFaceFrame.x - 0.30, p.y + 1.18 - 0.14 * ax), vec2(1.22, 0.74), 0.65) * smoothstep(-2.4, -0.65, p.z);
    float browZone = fullSun * paintedShape(vec2(p.x * 0.60, p.y - 1.50), vec2(1.75, 0.82), 0.70) * front * 0.80;
    float eyeClear = 1.0 - paintedShape(vec2(ax - uFaceFrame.x, p.y - 0.08), vec2(0.86, 0.50), 0.42);
    float lipClear = 1.0 - paintedShape(vec2(p.x, p.y + 3.15), vec2(1.10, 0.60), 0.42);
    float zone = clamp(max(bridgeZone, max(cheekZone, browZone)), 0.0, 1.0) * eyeClear * lipClear;
    if (zone > 0.01) {
      float cluster = 0.42 + 0.58 * smoothstep(0.22, 0.74, paintNoise(p * vec3(2.2, 2.4, 2.0) + 3.7));
      float d1 = freckleCell(p * vec3(4.3, 4.6, 3.8));
      float d2 = freckleCell(p * vec3(6.8, 7.2, 6.0) + 11.4) * (0.55 + 0.45 * fullSun);
      float freckle = zone * cluster * clamp(max(d1, d2 * 0.85), 0.0, 1.0);
      vec3 freckleTone = skin * vec3(0.46, 0.29, 0.22);
      skin = mix(skin, freckleTone, freckle * (0.64 + 0.14 * fullSun));
    }
  }

  // 4. Priority #4B — Grounded *Banner Saga*-style character & laugh lines (1 = Laugh lines, 2 = Seasoned)
  if (uSkinDetail.y > 0.5 && front > 0.02) {
    float seasoned = step(1.5, uSkinDetail.y);
    // Curved nasolabial smile crease sweeping from nostril wing around outer mouth corner
    float nlT = clamp((-p.y - 1.62) / 1.72, 0.0, 1.0);
    float nlX = 0.62 + 0.68 * pow(nlT, 0.86);
    float nlEnv = sin(3.14159 * nlT);
    float nlCrease = (1.0 - smoothstep(0.022, 0.095, abs(ax - nlX))) * nlEnv * smoothstep(-1.9, -0.5, p.z);
    float nlRidge  = (1.0 - smoothstep(0.04, 0.18, abs(ax - (nlX + 0.13)))) * nlEnv * smoothstep(-1.9, -0.5, p.z);

    // Delicate outer-eye crow's-feet smile fan
    float cfX = ax - (uFaceFrame.x + 0.58);
    float cfSpan = smoothstep(0.0, 0.14, cfX) * (1.0 - smoothstep(0.42, 0.68, cfX)) * smoothstep(-2.4, -0.9, p.z);
    float cf1 = (1.0 - smoothstep(0.02, 0.09, abs((p.y + 0.02) - 0.14 * cfX))) * cfSpan;
    float cf2 = (1.0 - smoothstep(0.02, 0.09, abs((p.y + 0.16) + 0.22 * cfX))) * cfSpan;

    // Seasoned brow lines & cheekbone contour (only when lines == "seasoned")
    float fhArch = 0.10 * cos(clamp(p.x * 0.85, -1.5, 1.5));
    float fhSpan = (1.0 - smoothstep(1.15, 1.95, ax)) * front * seasoned;
    float fhBreak = 0.65 + 0.35 * paintNoise(p * vec3(3.2, 1.5, 2.0));
    float fh1 = (1.0 - smoothstep(0.025, 0.11, abs(p.y - (1.42 + fhArch)))) * fhSpan * fhBreak;
    float fh2 = (1.0 - smoothstep(0.025, 0.11, abs(p.y - (1.84 + fhArch)))) * fhSpan * (1.0 - smoothstep(0.85, 1.55, ax)) * fhBreak;
    float glab = (1.0 - smoothstep(0.025, 0.10, abs(ax - 0.22))) * smoothstep(0.28, 0.48, p.y) * (1.0 - smoothstep(0.75, 1.05, p.y)) * front * seasoned;
    float cheekHollow = paintedShape(vec2(ax - uFaceFrame.x - 0.48, p.y + 2.35), vec2(0.82, 0.55), 0.78) * smoothstep(-2.5, -0.9, p.z) * seasoned;

    float lineStrength = 0.40 + 0.16 * seasoned;
    float totalCrease = clamp(nlCrease * 0.95 + max(cf1, cf2) * (0.62 + 0.25 * seasoned) + max(fh1, fh2) * 0.72 + glab * 0.65 + cheekHollow * 0.38, 0.0, 1.0);
    skin = mix(skin, skin * vec3(0.64, 0.52, 0.51), totalCrease * lineStrength);
    skin *= 1.0 + 0.038 * nlRidge * (0.7 + 0.3 * seasoned);
  }

  // 5. Universal hand-drawn upper lash line hugging the upper eyelid rim
  if (uEyeBall.w > 0.0) {
    vec3 side = vec3(abs(position.x), position.yz);
    vec3 q = side - uEyeBall.xyz;
    float d = length(q);
    float near = 1.0 - smoothstep(uEyeBall.w * 1.48, uEyeBall.w * 1.92, d);
    if (near > 0.001 && q.z > 0.05) {
      float az = atan(q.x, q.z), el = atan(q.y, length(q.xz));
      vec2 lid = lidEdges(az);
      float along = (az - uLidAz.z) / max(uLidCorner.x - uLidAz.z, 0.05);
      float above = el - lid.x;
      float rise = side.y - (uEyeBall.y + uEyeBall.w * 1.035 * sin(lid.x));
      float w = uEyeBall.w * mix(0.042, 0.082, clamp(along, 0.0, 1.0));
      float rim = max(-0.15, 0.45 * (lid.y - lid.x));
      float lash = smoothstep(rim - 0.025, rim + 0.005, above) * (1.0 - smoothstep(w * 0.72, w, rise))
        * smoothstep(0.02, 0.16, along) * (1.0 - smoothstep(0.96, 1.04, along)) * near;
      vec3 lashInk = mix(vec3(0.045, 0.026, 0.022), skin * 0.20, 0.25);
      skin = mix(skin, lashInk, lash * 0.76);
    }
  }
  return skin;
}
`;

// Priority #3 — Woven garment texture & subtle painted tailoring depth on jackets, vests, overshirts & trousers
const CLOTH_TAILORING = /* glsl */`
uniform float uFemCloth;
vec3 clothTailoring(vec3 cloth, vec3 position) {
  float ax = abs(position.x);
  // 1. Subtle woven canvas/twill cross-thread texture (fine warp & weft)
  float warp = paintNoise(position * vec3(13.5, 2.6, 13.5)) - 0.5;
  float weft = paintNoise(position * vec3(2.6, 13.5, 2.6) + 5.3) - 0.5;
  float weaveFade = 1.0 - smoothstep(0.55, 1.7, length(fwidth(position * 11.0)));
  cloth *= 1.0 + (0.042 * warp + 0.036 * weft) * weaveFade;

  // 2. Soft under-collar & neck grounding shadow (top of torso y in 57.5..63.5, near neck radius < 3.6)
  float neckR = length(vec2(position.x, position.z - 0.4));
  float collarShade = (1.0 - smoothstep(2.1, 3.8, neckR)) * smoothstep(56.5, 59.5, position.y) * (1.0 - smoothstep(62.8, 64.2, position.y));

  // 3. Subtle vertical placket/lapel seam depth on chest front (position.z > 2.2, y in 40..61)
  float chestBand = smoothstep(39.5, 42.0, position.y) * (1.0 - smoothstep(59.5, 62.0, position.y)) * smoothstep(1.8, 3.2, position.z);
  float placketEdge = (1.0 - smoothstep(0.05, 0.28, abs(ax - 0.62))) * chestBand * 0.45;

  // 4. Grounded waist/hem & inner-leg/under-arm soft ambient depth
  float waistHem = (1.0 - smoothstep(37.4, 41.2, position.y)) * smoothstep(34.5, 37.4, position.y) * (1.0 - smoothstep(5.8, 7.5, ax)) * 0.52;
  float inseam = (1.0 - smoothstep(0.55, 2.15, ax)) * smoothstep(16.0, 36.5, position.y) * (1.0 - smoothstep(36.5, 40.0, position.y)) * 0.48;
  float cuffHem = (1.0 - smoothstep(4.6, 7.2, position.y)) * smoothstep(3.8, 4.8, position.y) * 0.40;

  // 5. Soft painterly female chest drape depth (under-bust crescent + gentle sternum bridge, never on Scarf z>6.6)
  float femFront = uFemCloth * smoothstep(3.2, 4.4, position.z) * (1.0 - smoothstep(6.35, 6.85, position.z));
  float yArc = 48.95 + 0.34 * (ax - 2.20) * (ax - 2.20);
  float underBust = (1.0 - smoothstep(0.18, 1.25, abs(position.y - yArc)))
    * smoothstep(0.55, 1.45, ax) * (1.0 - smoothstep(3.15, 4.05, ax)) * femFront;
  float sternumBridge = (1.0 - smoothstep(0.10, 0.95, ax))
    * smoothstep(49.8, 51.0, position.y) * (1.0 - smoothstep(52.3, 53.8, position.y)) * femFront;

  float depthMask = clamp(collarShade * 0.34 + placketEdge + waistHem + inseam + cuffHem, 0.0, 0.36);
  cloth = mix(cloth, cloth * vec3(0.76, 0.72, 0.74), depthMask);
  float bustShade = clamp(underBust * 0.32 + sternumBridge * 0.14, 0.0, 0.34);
  cloth = mix(cloth, cloth * vec3(0.62, 0.56, 0.59), bustShade);

  // 6. Gentle sun-warmed shoulder-crown & upper-chest drape lift
  float shoulderCrown = smoothstep(53.5, 58.5, position.y) * (1.0 - smoothstep(61.5, 63.5, position.y)) * smoothstep(2.2, 5.5, ax) * (1.0 - smoothstep(9.0, 11.5, ax));
  float upperBustLift = uFemCloth * smoothstep(51.0, 52.1, position.y) * (1.0 - smoothstep(53.6, 55.0, position.y))
    * smoothstep(0.80, 1.65, ax) * (1.0 - smoothstep(2.95, 3.85, ax)) * femFront;
  cloth *= 1.0 + 0.045 * shoulderCrown + 0.052 * upperBustLift;
  return cloth;
}
`;

// Living eyes: soft upper-lid cast shadow on Sclera & Iris, limbal ring + lower-iris glow, and same-side catchlights!
const EYE_LIFE = /* glsl */`
uniform vec3 uIrisBox; // iris center x (x>0), iris center y, iris radius
uniform float uEyePart; // 0 = Sclera, 1 = Iris, 2 = Pupil

vec3 eyePaint(vec3 base, vec3 position, out float catchGlint) {
  catchGlint = 0.0;
  vec3 side = vec3(abs(position.x), position.yz);
  float lidShadow = 0.0;
  float cornerShade = 0.0;

  if (uEyeBall.w > 0.0) {
    vec3 q = side - uEyeBall.xyz;
    float az = atan(q.x, q.z), el = atan(q.y, length(q.xz));
    vec2 lid = lidEdges(az);
    float underUp = lid.x - el;
    lidShadow = smoothstep(-0.03, 0.04, underUp) * (1.0 - smoothstep(0.10, 0.34, underUp));
    float along = (az - uLidAz.z) / max(uLidCorner.x - uLidAz.z, 0.05);
    cornerShade = (1.0 - smoothstep(0.0, 0.20, along)) * 0.45 + smoothstep(0.82, 1.04, along) * 0.55;
  }

  vec3 col = base;
  if (uEyePart < 0.5) {
    float shade = clamp(lidShadow * 0.68 + cornerShade * 0.28, 0.0, 0.80);
    col = mix(col, col * vec3(0.68, 0.62, 0.64), shade);
  } else if (uEyePart < 1.5) {
    vec2 dIris = (vec2(side.x, side.y) - uIrisBox.xy) / max(uIrisBox.z, 0.05);
    float rIris = length(dIris);
    float limbal = smoothstep(0.60, 0.98, rIris);
    float lowerCrescent = smoothstep(0.05, -0.68, dIris.y) * smoothstep(0.20, 0.46, rIris) * (1.0 - smoothstep(0.58, 0.92, rIris));
    col *= 1.0 - 0.36 * limbal;
    col += (base * 0.34 + vec3(0.038, 0.028, 0.018)) * lowerCrescent;
    col = mix(col, col * vec3(0.56, 0.52, 0.55), lidShadow * 0.70);
  }

  if (uEyePart > 0.5 && uIrisBox.z > 0.01) {
    float eyeCx = (position.x >= 0.0 ? 1.0 : -1.0) * uIrisBox.x;
    vec2 localEye = vec2(position.x - eyeCx, position.y - uIrisBox.y) / uIrisBox.z;
    float mainDot = 1.0 - smoothstep(0.11, 0.20, length(localEye - vec2(-0.30, 0.29)));
    float subDot = (1.0 - smoothstep(0.05, 0.10, length(localEye - vec2(0.25, -0.26)))) * 0.36;
    catchGlint = clamp(mainDot + subDot, 0.0, 1.0);
    col = mix(col, vec3(1.0, 0.97, 0.91), catchGlint * 0.94);
  }
  return col;
}
`;

const FACE_MARKS = /* glsl */`
#define LIP_COLS ${LIP_COLS}
#ifndef LIP_UNIFORMS_DEFINED
#define LIP_UNIFORMS_DEFINED
uniform vec2 uLipSpan;
uniform vec3 uLip[LIP_COLS + 1];
#endif
uniform vec4 uFaceStyle;
uniform vec2 uMouthAdjust;
uniform vec3 uLipColor, uCheekColor, uEyeColor, uBeardColor, uLinerColor;
uniform vec4 uMakeup;
uniform vec4 uCheek;

vec3 faceMarks(vec3 skin, vec3 position, float grain) {
  vec3 p = facePosition(position);
  float x = abs(p.x), front = smoothstep(-2.8, -0.9, p.z);
  if (p.y < -6.6 || p.y > 1.75) return skin;
  float finish = uFaceStyle.x;
  float mouth = uFaceStyle.z;
  float acrossMouth = x / mouth;
  float lipArea = (1.0 - smoothstep(1.0, 1.65, acrossMouth)) * (1.0 - smoothstep(0.22, 1.03, abs(p.y + 3.15)));
  p.y -= lipArea * (uMouthAdjust.x * smoothstep(0.22, 1.0, acrossMouth) + uMouthAdjust.y * (p.y + 3.15));
  if (finish < 0.5) {
    float shadow, liner, blush;
    vec3 side = vec3(abs(position.x), position.yz);
    if (uEyeBall.w > 0.0) {
      vec3 q = side - uEyeBall.xyz;
      float d = length(q), az = atan(q.x, q.z), el = atan(q.y, length(q.xz));
      vec2 lid = lidEdges(az);
      float along = (az - uLidAz.z) / (uLidCorner.x - uLidAz.z);
      float near = 1.0 - smoothstep(uEyeBall.w * 1.5, uEyeBall.w * 2.0, d);
      float above = el - lid.x;
      float reach = mix(0.25, 0.36, clamp(along, 0.0, 1.0));
      shadow = smoothstep(-0.05, 0.0, above) * (1.0 - smoothstep(reach * 0.55, reach, above))
        * smoothstep(-0.10, 0.18, along) * (1.0 - smoothstep(1.05, 1.32, along)) * near;
      float bold = step(1.5, uMakeup.y);
      float rise = side.y - (uEyeBall.y + uEyeBall.w * 1.04 * sin(lid.x));
      float w = uEyeBall.w * mix(mix(0.06, 0.09, bold), mix(0.11, 0.19, bold), clamp(along, 0.0, 1.0));
      float rim = max(-0.18, 0.5 * (lid.y - lid.x));
      liner = smoothstep(rim - 0.03, rim, above) * (1.0 - smoothstep(w * 0.8, w, rise))
        * smoothstep(0.05, 0.18, along) * (1.0 - smoothstep(0.97, 1.03, along));
      if (uMakeup.y > 2.5) {
        float t = (az - uLidCorner.x) / 0.32;
        float low = uEyeBall.w * (-0.02 + 0.30 * t);
        float high = mix(w, low, t);
        liner = max(liner, step(-0.04, t) * step(t, 1.0) * smoothstep(low - 0.03, low, rise)
          * (1.0 - smoothstep(high - 0.03, high, rise)));
      }
      if (uMakeup.y > 1.5) {
        float below = lid.y - el;
        liner = max(liner, smoothstep(-0.05, -0.015, below) * (1.0 - smoothstep(0.025, 0.045, below))
          * smoothstep(0.42, 0.75, along) * (1.0 - smoothstep(0.97, 1.03, along)));
      }
      liner *= near * step(0.5, uMakeup.y);
      vec3 c = side - uCheek.xyz;
      vec2 sweep = vec2(0.91, 0.42);
      float e = length(vec3(dot(c.xy, sweep) / 1.35, dot(c.xy, vec2(-sweep.y, sweep.x)) / 0.8, c.z / 1.1) / uCheek.w);
      blush = 1.0 - smoothstep(0.2, 1.0, e);
    } else {
      float eyeX = x - uFaceFrame.x;
      float lidY = 0.55 - 0.26 * pow(clamp(abs(eyeX), 0.0, 1.0), 1.7);
      shadow = paintedShape(vec2(eyeX, p.y - lidY), vec2(0.95, 0.39), 0.55) * front;
      liner = paintedShape(vec2(eyeX, p.y - lidY + 0.26), vec2(0.88, 0.14 * (uMakeup.y > 1.5 ? 1.4 : 1.0)), 0.45)
        * front * step(0.5, uMakeup.y);
      blush = paintedShape(vec2(x - uFaceFrame.x - 0.85, p.y + 1.22 - 0.22 * (x - 2.2)), vec2(1.1, 0.65), 0.75) * front;
    }
    float lips;
    if (uLipSpan.x > 0.0) {
      float u = side.x / uLipSpan.x;
      float f = clamp(u * float(LIP_COLS), 0.0, float(LIP_COLS) - 0.001);
      int i = int(f);
      vec3 l = mix(uLip[i], uLip[i + 1], f - float(i));
      float dy = side.y - l.x;
      lips = smoothstep(-0.03, 0.03, l.y - dy) * smoothstep(-0.03, 0.03, l.z + dy)
        * (1.0 - smoothstep(0.96, 1.02, u)) * step(uLipSpan.y, side.z);
    } else {
      float upper = paintedShape(vec2(x, p.y + 3.02 + 0.31 * x), vec2(mouth, 0.23), 0.30);
      float lower = paintedShape(vec2(x, p.y + 3.34 - 0.12 * x), vec2(mouth * 0.88, 0.25), 0.45);
      lips = max(upper, lower * 0.88) * front;
    }
    float depth = dot(skin, vec3(0.2126, 0.7152, 0.0722));
    vec3 cheek = uCheekColor * min(1.0, mix(1.0, depth / max(dot(uCheekColor, vec3(0.2126, 0.7152, 0.0722)), 0.001), 0.6));
    vec3 lip = uLipColor * min(1.0, mix(1.0, depth / max(dot(uLipColor, vec3(0.2126, 0.7152, 0.0722)), 0.001), 0.3));
    skin = mix(skin, cheek, blush * 0.42 * uMakeup.z);
    skin = mix(skin, uEyeColor, shadow * 0.7 * uMakeup.x);
    skin = mix(skin, uLinerColor, liner * 0.9);
    return mix(skin, lip, lips * 0.85 * uMakeup.w);
  }

  // On the drawn 3D model (uEyeBall.w > 0), mustache & beards are true 3D meshes, so only stubble paints Skin!
  bool isStubble = finish < 1.5;
  if (uEyeBall.w > 0.0 && !isStubble) return skin;
  // Keep upper-lip stubble higher on philtrum with downward-sweeping chevron wings so smiles never curl it up!
  float stacheSpan = isStubble ? 0.82 : 0.70;
  float lipArc = x / mouth;
  float mustacheHeight = (isStubble ? -2.68 : -2.58) - (isStubble ? 0.56 : 0.38) * lipArc * lipArc;
  float stash = paintedShape(vec2(lipArc - 0.38, p.y - mustacheHeight), vec2(stacheSpan, isStubble ? 0.44 : 0.30), 0.44);
  stash *= mix(0.92, 1.0, smoothstep(0.02, 0.18, x)) * front;
  // Clear immediate upturned mouth corner margin on Skin so 3D mustache wings own the outer silhouette cleanly
  float smileCornerClear = paintedShape(vec2(acrossMouth - 1.25, p.y + 3.00), vec2(0.42, 0.40), 0.50);
  if (!isStubble) stash *= 1.0 - 0.85 * smileCornerClear;

  float soul = paintedShape(vec2(p.x, p.y + 3.68), vec2(mouth * 0.38, 0.36), 0.46) * front;
  float chin = paintedShape(vec2(p.x, p.y + 4.35), vec2(mouth * 0.98, 0.95), 0.34) * front;

  float around = atan(x + 0.0001, p.z + 2.72);
  float cheek = smoothstep(0.16, 1.45, around);
  bool fullBeard = finish > 4.5;
  bool shortBeard = finish > 3.5 && !fullBeard;
  float upperEdge = mix(-3.75, fullBeard ? -1.85 : (shortBeard ? -2.85 : -2.35), cheek);
  float lowerEdge = mix(-6.10, -4.55, cheek);
  float feather = grain * 0.28;
  float wrap = 1.0 - smoothstep(1.32, 1.78, around - feather * 0.15);
  float jaw = (1.0 - smoothstep(upperEdge - 0.42, upperEdge + 0.28, p.y + feather))
    * smoothstep(lowerEdge - 0.55, lowerEdge + 0.30, p.y + feather) * wrap;

  float beard = isStubble ? max(stash * 0.86, max(jaw * 0.64, soul * 0.62))
    : finish < 2.5 ? stash * 0.88
    : finish < 3.5 ? max(stash * 0.88, max(chin * 0.92, soul * 0.85))
    : max(stash * 0.88, max(jaw * 0.94, soul * 0.88));
  if (finish > 2.5) {
    float down = clamp((-p.y - 2.60) / 1.55, 0.0, 1.0);
    float corner = mix(0.86, 1.34, smoothstep(0.0, 0.39, down));
    float width = 0.28;
    float join = (1.0 - smoothstep(width * 0.58, width, abs(acrossMouth - corner))) * front;
    join *= smoothstep(-4.35, -3.90, p.y) * (1.0 - smoothstep(-2.62, -2.45, p.y));
    vec2 lipMarginPoint = vec2(max(acrossMouth - 0.68, 0.0) / 0.44, (p.y + 3.15) / 0.30);
    float lipMargin = 1.0 - smoothstep(0.84, 1.16, length(lipMarginPoint));
    beard = max(beard, join) * (1.0 - lipMargin);
  }
  float strands = paintNoise(p * vec3(21.0, 7.5, 15.0));
  float follicles = paintNoise(p * vec3(32.0, 28.0, 26.0));
  float grainFade = 1.0 - smoothstep(0.15, 0.52, length(fwidth(p)));
  beard *= 0.96 + ((isStubble ? (follicles - 0.46) * 0.48 : (strands - 0.5) * 0.34)) * grainFade;
  vec3 hairTint = isStubble ? mix(skin * 0.36, uBeardColor, 0.80) * (1.0 - 0.32 * stash) : uBeardColor;
  return mix(skin, hairTint * (0.92 + strands * grainFade * 0.16), clamp(beard, 0.0, 1.0));
}
`;

function finishMaterial(material, finish, face = null, smallFace = null, features = null, baseFrame = null, eyePart = -1, skinDetail = null, femCloth = false) {
  const { grain, brush } = finishes[finish];
  const frame = smallFace || face?.frame || baseFrame;
  const feat = face?.features || features;
  const hasNaturalLips = finish === "skin" && !smallFace && !!feat?.lipSpan;
  const hasSkinLife = finish === "skin" && !smallFace && !!frame && !!feat?.eye;
  const hasEyeLife = eyePart >= 0 && !!feat?.eye;
  const hasClothTailoring = finish === "cloth";
  const isFemCloth = hasClothTailoring && !!femCloth;
  const needsLids = hasSkinLife || hasEyeLife || !!face;
  const isHair = finish === "hair";

  material.gradientMap = ramp(finish);
  material.customProgramCacheKey = () =>
    `colonist-paint:${finish}:${!!face}:${!!smallFace}:${hasNaturalLips}:${hasSkinLife}:${hasClothTailoring}:${isFemCloth}:${eyePart}`;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBrushDirection = { value: new THREE.Vector3(...brush) };
    shader.uniforms.uBrushGrain = { value: grain };
    if (hasClothTailoring) shader.uniforms.uFemCloth = { value: isFemCloth ? 1.0 : 0.0 };
    if (frame) shader.uniforms.uFaceFrame = { value: new THREE.Vector4(...frame.slice(0, 4)) };
    if (smallFace) {
      shader.uniforms.uMouthWidth = { value: frame[4] };
      shader.uniforms.uSmallSmile = { value: frame[7] ?? 0 };
    }
    if (hasSkinLife) {
      shader.uniforms.uSkinDetail = { value: new THREE.Vector2(skinDetail?.[0] || 0, skinDetail?.[1] || 0) };
    }
    if (needsLids) {
      shader.uniforms.uEyeBall = { value: new THREE.Vector4(...(feat?.eye || [0, 0, 0, 0])) };
      shader.uniforms.uLidAz = { value: new THREE.Vector3(...(feat?.lidAz || [0, 1, 0])) };
      shader.uniforms.uLidCorner = { value: new THREE.Vector3(...(feat?.lidCorner || [1, 0, 0])) };
      shader.uniforms.uLidUp = { value: feat?.lidUp || new Array(LIDS).fill(0) };
      shader.uniforms.uLidLow = { value: feat?.lidLow || new Array(LIDS).fill(0) };
    }
    if (hasEyeLife) {
      shader.uniforms.uIrisBox = { value: new THREE.Vector3(...(feat?.iris || [1.3, 66.0, 0.38])) };
      shader.uniforms.uEyePart = { value: eyePart };
    }
    if (hasNaturalLips || face) {
      shader.uniforms.uLipSpan = { value: new THREE.Vector2(...(feat?.lipSpan || [0, 0])) };
      shader.uniforms.uLip = { value: (feat?.lips || new Array(LIP_COLS + 1).fill([0, 0, 0])).map((l) => new THREE.Vector3(...l)) };
    }
    if (face) {
      const { style } = face;
      shader.uniforms.uFaceStyle = { value: new THREE.Vector4(style.beard, 0, frame[4], 0) };
      shader.uniforms.uMouthAdjust = { value: new THREE.Vector2(frame[5] ?? 0, frame[6] ?? 0) };
      shader.uniforms.uMakeup = { value: new THREE.Vector4(style.shadow ? 1 : 0, style.liner || 0, style.blush ? 1 : 0, style.lip ? 1 : 0) };
      shader.uniforms.uLipColor = { value: new THREE.Color(style.lip || 0) };
      shader.uniforms.uCheekColor = { value: new THREE.Color(style.blush || 0) };
      shader.uniforms.uEyeColor = { value: new THREE.Color(style.shadow || 0) };
      shader.uniforms.uLinerColor = { value: new THREE.Color(LINER) };
      shader.uniforms.uBeardColor = { value: new THREE.Color(style.hair || 0) };
      shader.uniforms.uCheek = { value: new THREE.Vector4(...(feat?.cheek || [0, 0, 0, 1])) };
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPaintPosition;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPaintPosition = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${BRUSH}\n${frame ? FACE_FRAME : ""}${needsLids ? LID_HELPERS : ""}${hasNaturalLips ? NATURAL_LIPS : ""}${hasSkinLife ? SKIN_LIFE : ""}${hasClothTailoring ? CLOTH_TAILORING : ""}${hasEyeLife ? EYE_LIFE : ""}${face ? FACE_MARKS : ""}${smallFace ? SMALL_FACE : ""}`)
      .replace("#include <color_fragment>", /* glsl */`#include <color_fragment>
        float eyeCatchGlint = 0.0;
        ${smallFace ? "diffuseColor.rgb = smallFaceMarks(diffuseColor.rgb, vPaintPosition);" : ""}
        ${hasSkinLife ? "diffuseColor.rgb = skinLifeAndLashes(diffuseColor.rgb, vPaintPosition);" : ""}
        ${hasNaturalLips ? "diffuseColor.rgb = naturalLipFlush(diffuseColor.rgb, vPaintPosition);" : ""}
        ${hasClothTailoring ? "diffuseColor.rgb = clothTailoring(diffuseColor.rgb, vPaintPosition);" : ""}
        ${hasEyeLife ? "diffuseColor.rgb = eyePaint(diffuseColor.rgb, vPaintPosition, eyeCatchGlint);" : ""}
        ${face ? "diffuseColor.rgb = faceMarks(diffuseColor.rgb, vPaintPosition, paintNoise(vPaintPosition * 7.0) - 0.5);" : ""}
        ${isHair ? /* glsl */`
        vec2 hairRadXZ = vec2(vPaintPosition.x, vPaintPosition.z - 0.15);
        float hairRadLen = length(hairRadXZ);
        vec2 hairDirXZ = hairRadXZ / max(hairRadLen, 0.35);
        vec3 hairFlowP = vec3(hairDirXZ.x * 16.5, vPaintPosition.y * 0.42 - hairRadLen * 0.28, hairDirXZ.y * 16.5);
        float hairLock = paintNoise(hairFlowP * vec3(0.52, 0.48, 0.52) + 2.3) - 0.5;
        float hairCoarse = paintNoise(hairFlowP) - 0.5;
        vec3 hairFineP = hairFlowP * 2.15 + 5.7;
        float hairFine = (paintNoise(hairFineP) - 0.5) * (1.0 - smoothstep(0.55, 1.6, length(fwidth(hairFineP))));
        diffuseColor.rgb *= 1.0 + 0.15 * hairLock + 0.13 * hairCoarse + 0.07 * hairFine;
        ` : ""}
        vec3 brushPoint = vPaintPosition * uBrushDirection;
        float wash = paintNoise(brushPoint * 0.61) - 0.5;
        vec3 tooth = brushPoint * 4.2;
        float fine = (paintNoise(tooth) - 0.5) * (1.0 - smoothstep(0.65, 1.8, length(fwidth(tooth))));
        diffuseColor.rgb *= 1.0 + uBrushGrain * (1.20 * wash + 0.48 * fine);
        diffuseColor.rgb *= mix(vec3(1.02, 0.93, 0.93), vec3(1.10, 0.98, 0.96), wash + 0.5);
      `);
    if (isHair) {
      shader.fragmentShader = shader.fragmentShader.replace("#include <lights_fragment_end>", /* glsl */`#include <lights_fragment_end>
        float hairLit = dot(reflectedLight.directDiffuse, vec3(0.3333)) / max(dot(diffuseColor.rgb, vec3(0.3333)), 0.04);
        float hairLitGate = smoothstep(0.30, 0.64, hairLit);
        float crownBand = smoothstep(0.18, 0.48, normal.y) * (1.0 - smoothstep(0.66, 0.90, normal.y));
        vec2 sheenRadXZ = vec2(vPaintPosition.x, vPaintPosition.z - 0.15);
        float sheenRadLen = length(sheenRadXZ);
        vec2 sheenDirXZ = sheenRadXZ / max(sheenRadLen, 0.35);
        vec3 sheenFlowP = vec3(sheenDirXZ.x * 14.0, vPaintPosition.y * 0.38 - sheenRadLen * 0.24, sheenDirXZ.y * 14.0);
        float sheenRibbon = smoothstep(0.34, 0.78, paintNoise(sheenFlowP + 4.1));
        reflectedLight.directDiffuse += diffuseColor.rgb * (0.22 * crownBand * hairLitGate * sheenRibbon);
      `);
    }
    if (smallFace || hasEyeLife) {
      shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>", /* glsl */`#include <emissivemap_fragment>
        ${smallFace ? "totalEmissiveRadiance += diffuseColor.rgb * smallFaceFill(vPaintPosition);" : ""}
        ${hasEyeLife ? "totalEmissiveRadiance += vec3(0.55, 0.52, 0.46) * eyeCatchGlint;" : ""}
      `);
    }
  };
  return material;
}

const CLOTH = new Set(["Shirt", "Trim", "Trousers", "Undershirt", "Sleeves", "Collar", "Cuff", "VestShirt", "Felt", "Scarf", "ScarfStripe", "Patch",
  "Tee", "Cargo", "Turnup"]);
const EYE_PARTS = { Sclera: 0, Iris: 1, Pupil: 2 };

export function colonistPaint(part, color, frame, style, small = false, features = null, skinDetail = null) {
  const eyePart = part in EYE_PARTS ? EYE_PARTS[part] : -1;
  const finish = part === "Skin" ? "skin"
    : part === "Hair" ? "hair"
    : part === "Stubble" || part === "Brows" ? "brows"
    : eyePart >= 0 ? "eye"
    : CLOTH.has(part) ? "cloth"
    : "detail";
  const face = part === "Skin" && frame && style ? { frame, style, features } : null;
  const smallFace = part === "Skin" && small ? frame : null;
  const skinFeatures = (part === "Skin" && !small ? features : null) || (eyePart >= 0 ? features : null);
  const baseFrame = part === "Skin" && !small && features ? frame : null;
  const isFemCloth = CLOTH.has(part) && !!frame && frame[1] < 66.2;
  const detKey = part === "Skin" && !small && skinDetail && (skinDetail[0] || skinDetail[1]) ? `:${skinDetail[0]},${skinDetail[1]}` : "";
  const femClothTag = finish === "cloth" && frame && frame[1] < 66.2 ? ":fc" : "";
  const key = `${finish}${femClothTag}:${eyePart}:${color}:${face ? JSON.stringify({ frame, style, features: features?.id }) : ""}:${smallFace ? smallFace.join(",") : ""}:${skinFeatures?.id || ""}${detKey}`;
  if (!paint.has(key)) paint.set(key, finishMaterial(new CelMaterial({ color }), finish, face, smallFace, skinFeatures, baseFrame, eyePart, skinDetail, isFemCloth));
  return paint.get(key);
}

export function paintClassicColonist(figure) {
  const skin = figure.skull.material;
  const face = faceOption(figure.look);
  function visit(node, hair = false) {
    if (node === figure.toolSlot || node === figure.fruit) return;
    hair ||= node === figure.hair;
    const source = node.material;
    if (node.isMesh && source?.isMeshToonMaterial && source.gradientMap === celGradient()) {
      const finish = hair ? "hair" : source === skin ? "skin" : source.map ? "cloth" : "detail";
      if (!classicPaint.has(source)) classicPaint.set(source, {});
      const variants = classicPaint.get(source);
      variants[finish] ||= finishMaterial(source.clone(), finish);
      node.material = variants[finish];
    }
    for (const child of node.children) visit(child, hair);
  }
  visit(figure.root);
  if (face) {
    const spacing = face.beard ? 0 : ((figure.look.eyes ?? 50) - 50) / 50;
    const frame = [1.55 + spacing * 0.37, 0.07, -3.15, 3.59, 1.04, 0.25 * figure.mouthShape, 0.35 * figure.lipThickness];
    figure.skull.material = colonistPaint("Skin", `#${skin.color.getHexString()}`, frame, face);
  }
}
