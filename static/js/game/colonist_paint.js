import * as THREE from "../vendor/three.min.js";
import { CelMaterial, celGradient } from "./ink.js";
import { faceOption } from "./face_options.js";

const finishes = {
  skin: { shadow: 27, middle: 101, light: 249, grain: 0.089, brush: [1, 0.65, 1] },
  hair: { shadow: 42, middle: 129, light: 255, grain: 0.24, brush: [2.2, 0.27, 1.25] },
  cloth: { shadow: 36, middle: 128, light: 243, grain: 0.16, brush: [1, 1.5, 1] },
  detail: { shadow: 72, middle: 151, light: 241, grain: 0.025, brush: [1, 1, 1] },
};
const ramps = new Map();
const paint = new Map();
const classicPaint = new WeakMap();
const LINER = "#2b2024";      // the eyeliner's colour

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
uniform vec4 uFaceFrame; // one eye's x, eye height, mouth height, mouth depth

float paintedShape(vec2 point, vec2 radius, float edge) {
  return 1.0 - smoothstep(1.0 - edge, 1.0 + edge, length(point / radius));
}

vec3 facePosition(vec3 position) {
  return vec3(position.x, (position.y - uFaceFrame.y) * (3.15 / (uFaceFrame.y - uFaceFrame.z)), position.z - uFaceFrame.w);
}
`;

const SMALL_FACE = /* glsl */`
uniform float uMouthWidth;

vec3 smallFaceMarks(vec3 skin, vec3 position) {
  vec3 p = facePosition(position);
  float front = smoothstep(-2.65, -1.25, p.z);
  if (front <= 0.0 || p.y < -4.0 || p.y > 0.85) return skin;
  float acrossEye = abs(p.x) - uFaceFrame.x - 0.15;
  float lid = 0.25 - 0.16 * acrossEye * acrossEye;
  float eye = paintedShape(vec2(acrossEye, p.y - lid), vec2(1.06, 0.23), 0.54);
  float nose = paintedShape(vec2(abs(p.x) - 0.29, p.y + 1.53), vec2(0.39, 0.24), 0.61);
  float mouth = paintedShape(vec2(p.x, p.y + 3.15 - 0.09 * abs(p.x)), vec2(uMouthWidth, 0.24), 0.54);
  vec3 pigment = skin * vec3(0.35, 0.23, 0.26);
  return mix(skin, pigment, front * max(eye * 0.86, max(nose * 0.57, mouth * 0.80)));
}

float smallFaceFill(vec3 position) {
  vec3 p = facePosition(position);
  return 0.085 * smoothstep(-2.7, -0.6, p.z) * smoothstep(-5.8, -4.4, p.y) * (1.0 - smoothstep(0.9, 2.1, p.y));
}
`;

export const LIDS = 32;     // azimuths the eyelid table is measured at (drawn_colonist.js faceFeatures)
export const LIP_COLS = 16; // columns the lips' outline is given at, from the middle of the mouth out

const FACE_MARKS = /* glsl */`
#define LIDS ${LIDS}
#define LIP_COLS ${LIP_COLS}
uniform vec4 uFaceStyle; // beard shape, unused, mouth width, unused
uniform vec2 uMouthAdjust; // the classic figure's corner lift and lip volume
uniform vec3 uLipColor, uCheekColor, uEyeColor, uBeardColor, uLinerColor;
uniform vec4 uMakeup;    // eyeshadow on, eyeliner (0 none, 1 fine, 2 bold, 3 winged), blush on, lipstick on
// The drawn colonist's features, measured from its model, in its mesh space (the left side; the
// right mirrors it). The classic figure has none (a zero radius) and keeps its painted ovals.
uniform vec4 uEyeBall;   // the left eye's centre and radius
uniform vec3 uLidAz;     // the lid table's first azimuth and step, and the eye's inner corner (radians)
uniform vec3 uLidCorner; // the outer corner's azimuth, and the upper and lower lids' edges there
uniform float uLidUp[LIDS], uLidLow[LIDS];   // the eye's opening: its upper and lower edges' elevations
uniform vec4 uCheek;     // the cheekbone's apex, and the blush's size
uniform vec2 uLipSpan;   // half the mouth's width, and how far back the lips' paint reaches
uniform vec3 uLip[LIP_COLS + 1];   // from the middle of the mouth to its corner: the mouth line's
                                   // height, and the lips' reach above and below it

vec2 lidEdges(float az) {
  float f = clamp((az - uLidAz.x) / uLidAz.y, 0.0, float(LIDS) - 1.001);
  int i = int(f);
  float t = f - float(i);
  return vec2(mix(uLidUp[i], uLidUp[i + 1], t), mix(uLidLow[i], uLidLow[i + 1], t));
}

vec3 faceMarks(vec3 skin, vec3 position, float grain) {
  vec3 p = facePosition(position);
  float x = abs(p.x), front = smoothstep(-2.8, -0.9, p.z);
  if (p.y < -6.2 || p.y > 1.75) return skin;
  float finish = uFaceStyle.x;
  float mouth = uFaceStyle.z;
  float acrossMouth = x / mouth;
  // The skinned faces carry this paint with their morphs. The classic figure
  // adjusts its mouth separately, so follow its corners and lip volume here.
  float lipArea = (1.0 - smoothstep(1.0, 1.65, acrossMouth)) * (1.0 - smoothstep(0.22, 1.03, abs(p.y + 3.15)));
  p.y -= lipArea * (uMouthAdjust.x * smoothstep(0.22, 1.0, acrossMouth) + uMouthAdjust.y * (p.y + 3.15));
  if (finish < 0.5) {
    float shadow, liner, blush;
    vec3 side = vec3(abs(position.x), position.yz);
    if (uEyeBall.w > 0.0) {
      // Around the eye, by direction from its centre: the paint follows the lids as modelled.
      vec3 q = side - uEyeBall.xyz;
      float d = length(q), az = atan(q.x, q.z), el = atan(q.y, length(q.xz));
      vec2 lid = lidEdges(az);
      float along = (az - uLidAz.z) / (uLidCorner.x - uLidAz.z);    // 0 at the inner corner, 1 at the outer
      float near = 1.0 - smoothstep(uEyeBall.w * 1.5, uEyeBall.w * 2.0, d);
      float above = el - lid.x;
      // eyeshadow: over the lid, up toward the crease, reaching higher and out past the outer corner
      float reach = mix(0.25, 0.36, clamp(along, 0.0, 1.0));
      shadow = smoothstep(-0.05, 0.0, above) * (1.0 - smoothstep(reach * 0.55, reach, above))
        * smoothstep(-0.10, 0.18, along) * (1.0 - smoothstep(1.05, 1.32, along)) * near;
      // eyeliner along the lashes, thickening toward the outer corner. Its width is height above the
      // lash line as seen from the front: by angle round the eye, the lid just above the lashes is a
      // sliver and it folds higher up, so the line came out as a hairline or two strips.
      float bold = step(1.5, uMakeup.y);
      float rise = side.y - (uEyeBall.y + uEyeBall.w * 1.04 * sin(lid.x));
      float w = uEyeBall.w * mix(mix(0.06, 0.09, bold), mix(0.11, 0.19, bold), clamp(along, 0.0, 1.0));
      // It reaches down over the lid's rim, below the measured edge, to the eye itself (the eyeball is
      // its own mesh, so the paint stops there): stopped at the edge, a band of bare rim showed under
      // it and it read as a crease. Never past halfway down the opening, where the corners narrow.
      float rim = max(-0.18, 0.5 * (lid.y - lid.x));
      liner = smoothstep(rim - 0.03, rim, above) * (1.0 - smoothstep(w * 0.8, w, rise))
        * smoothstep(0.05, 0.18, along) * (1.0 - smoothstep(0.97, 1.03, along));
      if (uMakeup.y > 2.5) {
        // the wing: out of the line's end at the outer corner, up and out, tapering to a point
        float t = (az - uLidCorner.x) / 0.32;
        float low = uEyeBall.w * (-0.02 + 0.30 * t);
        float high = mix(w, low, t);
        liner = max(liner, step(-0.04, t) * step(t, 1.0) * smoothstep(low - 0.03, low, rise)
          * (1.0 - smoothstep(high - 0.03, high, rise)));
      }
      if (uMakeup.y > 1.5) {
        // bold and winged line the outer half of the lower lid too
        float below = lid.y - el;
        liner = max(liner, smoothstep(-0.05, -0.015, below) * (1.0 - smoothstep(0.025, 0.045, below))
          * smoothstep(0.42, 0.75, along) * (1.0 - smoothstep(0.97, 1.03, along)));
      }
      liner *= near * step(0.5, uMakeup.y);
      // blush on the cheekbone, swept up toward the temple: an egg round its apex, so it wraps the cheek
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
      // the lips as modelled: between their measured edges, column by column out to the corners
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
    // on deeper skin, blush (and lipstick, a little) darkens with it, a flush rather than a pale patch
    float depth = dot(skin, vec3(0.2126, 0.7152, 0.0722));
    vec3 cheek = uCheekColor * min(1.0, mix(1.0, depth / max(dot(uCheekColor, vec3(0.2126, 0.7152, 0.0722)), 0.001), 0.6));
    vec3 lip = uLipColor * min(1.0, mix(1.0, depth / max(dot(uLipColor, vec3(0.2126, 0.7152, 0.0722)), 0.001), 0.3));
    skin = mix(skin, cheek, blush * 0.42 * uMakeup.z);
    skin = mix(skin, uEyeColor, shadow * 0.7 * uMakeup.x);
    skin = mix(skin, uLinerColor, liner * 0.9);
    return mix(skin, lip, lips * 0.85 * uMakeup.w);
  }

  // A soft pair of arcs runs along the upper lip with a shallow dip at the philtrum.
  float lipArc = x / mouth - 0.43;
  float mustacheHeight = -2.74 - 0.39 * lipArc * lipArc;
  float stash = paintedShape(vec2(lipArc, p.y - mustacheHeight), vec2(0.68, 0.245), 0.41);
  stash *= mix(0.63, 1.0, smoothstep(0.03, 0.30, x)) * front;
  float chin = paintedShape(vec2(p.x, p.y + 4.23), vec2(mouth * 0.86, 0.78), 0.31) * front;

  // Follow the face around the jaw. The short beard stays near mouth height
  // at the sides and fades out before reaching the ears.
  float around = atan(x + 0.0001, p.z + 2.72);
  float cheek = smoothstep(0.18, 1.43, around);
  bool shortBeard = finish > 3.5;
  float upperEdge = mix(-3.87, shortBeard ? -3.24 : -1.96, cheek);
  float lowerEdge = mix(-5.60, -4.52, cheek);
  float feather = grain * 0.30;
  float wrap = shortBeard ? 1.0 - smoothstep(1.25, 1.66, around - feather * 0.15)
    : 1.0 - smoothstep(1.35, 1.82, around - feather * 0.15);
  float jaw = (1.0 - smoothstep(upperEdge - 0.39, upperEdge + 0.26, p.y + feather))
    * smoothstep(lowerEdge - 0.51, lowerEdge + 0.32, p.y + feather) * wrap;
  float beard = finish < 1.5 ? max(stash * 0.46, jaw * 0.34)
    : finish < 2.5 ? stash : finish < 3.5 ? max(stash, chin) : max(stash, jaw);
  if (finish > 2.5) {
    // Start inside the mustache, curve around the corner, and end inside the beard.
    float down = clamp((-p.y - 2.67) / 1.48, 0.0, 1.0);
    float corner = mix(0.82, 1.31, smoothstep(0.0, 0.39, down));
    corner += shortBeard ? 0.06 * smoothstep(0.44, 0.85, down) : -0.59 * smoothstep(0.47, 0.94, down);
    float width = mix(0.22, 0.28, smoothstep(0.42, 0.9, down));
    float join = (1.0 - smoothstep(width * 0.60, width, abs(acrossMouth - corner))) * front;
    join *= smoothstep(-4.28, -3.94, p.y) * (1.0 - smoothstep(-2.68, -2.53, p.y));
    // Keep a narrow strip of skin at the lip edge, inside the connector.
    vec2 lipMarginPoint = vec2(max(acrossMouth - 0.70, 0.0) / 0.43, (p.y + 3.15) / 0.29);
    float lipMargin = 1.0 - smoothstep(0.84, 1.16, length(lipMarginPoint));
    beard = max(beard, join) * (1.0 - lipMargin);
  }
  float strands = paintNoise(p * vec3(19.0, 6.5, 13.0));
  float grainFade = 1.0 - smoothstep(0.15, 0.5, length(fwidth(p)));
  beard *= 0.94 + (strands - 0.5) * grainFade * 0.36;
  return mix(skin, uBeardColor * (0.94 + strands * grainFade * 0.16), clamp(beard, 0.0, 1.0));
}
`;

function finishMaterial(material, finish, face = null, smallFace = null) {
  const { grain, brush } = finishes[finish];
  material.gradientMap = ramp(finish);
  material.customProgramCacheKey = () => `colonist-paint:${!!face}:${!!smallFace}`;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBrushDirection = { value: new THREE.Vector3(...brush) };
    shader.uniforms.uBrushGrain = { value: grain };
    const frame = smallFace || face?.frame;
    if (frame) shader.uniforms.uFaceFrame = { value: new THREE.Vector4(...frame.slice(0, 4)) };
    if (smallFace) shader.uniforms.uMouthWidth = { value: frame[4] };
    if (face) {
      const { style } = face, f = face.features;
      shader.uniforms.uFaceStyle = { value: new THREE.Vector4(style.beard, 0, frame[4], 0) };
      shader.uniforms.uMouthAdjust = { value: new THREE.Vector2(frame[5] ?? 0, frame[6] ?? 0) };
      shader.uniforms.uMakeup = { value: new THREE.Vector4(style.shadow ? 1 : 0, style.liner || 0, style.blush ? 1 : 0, style.lip ? 1 : 0) };
      shader.uniforms.uLipColor = { value: new THREE.Color(style.lip || 0) };
      shader.uniforms.uCheekColor = { value: new THREE.Color(style.blush || 0) };
      shader.uniforms.uEyeColor = { value: new THREE.Color(style.shadow || 0) };
      shader.uniforms.uLinerColor = { value: new THREE.Color(LINER) };
      shader.uniforms.uBeardColor = { value: new THREE.Color(style.hair || 0) };
      shader.uniforms.uEyeBall = { value: new THREE.Vector4(...(f?.eye || [0, 0, 0, 0])) };
      shader.uniforms.uLidAz = { value: new THREE.Vector3(...(f?.lidAz || [0, 1, 0])) };
      shader.uniforms.uLidCorner = { value: new THREE.Vector3(...(f?.lidCorner || [1, 0, 0])) };
      shader.uniforms.uLidUp = { value: f?.lidUp || new Array(LIDS).fill(0) };
      shader.uniforms.uLidLow = { value: f?.lidLow || new Array(LIDS).fill(0) };
      shader.uniforms.uCheek = { value: new THREE.Vector4(...(f?.cheek || [0, 0, 0, 1])) };
      shader.uniforms.uLipSpan = { value: new THREE.Vector2(...(f?.lipSpan || [0, 0])) };
      shader.uniforms.uLip = { value: (f?.lips || new Array(LIP_COLS + 1).fill([0, 0, 0])).map((l) => new THREE.Vector3(...l)) };
    }
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec3 vPaintPosition;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvPaintPosition = position;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${BRUSH}\n${frame ? FACE_FRAME : ""}${face ? FACE_MARKS : ""}${smallFace ? SMALL_FACE : ""}`)
      .replace("#include <color_fragment>", /* glsl */`#include <color_fragment>
        ${smallFace ? "diffuseColor.rgb = smallFaceMarks(diffuseColor.rgb, vPaintPosition);" : ""}
        ${face ? "diffuseColor.rgb = faceMarks(diffuseColor.rgb, vPaintPosition, paintNoise(vPaintPosition * 7.0) - 0.5);" : ""}
        vec3 brushPoint = vPaintPosition * uBrushDirection;
        float wash = paintNoise(brushPoint * 0.61) - 0.5;
        vec3 tooth = brushPoint * 4.2;
        float fine = (paintNoise(tooth) - 0.5) * (1.0 - smoothstep(0.65, 1.8, length(fwidth(tooth))));
        diffuseColor.rgb *= 1.0 + uBrushGrain * (1.20 * wash + 0.48 * fine);
        diffuseColor.rgb *= mix(vec3(1.02, 0.93, 0.93), vec3(1.10, 0.98, 0.96), wash + 0.5);
      `);
    if (smallFace) {
      shader.fragmentShader = shader.fragmentShader.replace("#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * smallFaceFill(vPaintPosition);");
    }
  };
  return material;
}

// the drawn colonist's fabrics (the rest, brass, boots and the hatband's leather, are "detail")
const CLOTH = new Set(["Shirt", "Trim", "Trousers", "Undershirt", "Sleeves", "Collar", "Cuff", "VestShirt", "Felt", "Scarf", "ScarfStripe", "Patch",
  "Tee", "Cargo", "Turnup"]);

/** A drawn colonist's paint for one of its parts. On the skin, `frame` places the face's marks and
 * `style` is the look's makeup or facial hair (face_options.js); `features` are the eyes, lids and
 * cheeks measured from the model (drawn_colonist.js), so the makeup lies on them. */
export function colonistPaint(part, color, frame, style, small = false, features = null) {
  const finish = part === "Skin" ? "skin"
    : part === "Hair" || part === "Stubble" || part === "Brows" ? "hair"
    : CLOTH.has(part) ? "cloth"
    : "detail";
  const face = part === "Skin" && frame && style ? { frame, style, features } : null;
  const smallFace = part === "Skin" && small ? frame : null;
  const key = `${finish}:${color}:${face ? JSON.stringify({ frame, style, features: features?.id }) : ""}:${smallFace ? smallFace.join(",") : ""}`;
  if (!paint.has(key)) paint.set(key, finishMaterial(new CelMaterial({ color }), finish, face, smallFace));
  return paint.get(key);
}

// Some existing outfits use the classic rig. Paint its original clothing and accessories,
// keeping the fabric maps and colors without altering any shared scenery materials.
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
