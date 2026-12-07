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

const FACE_MARKS = /* glsl */`
uniform vec4 uFaceStyle; // beard shape, makeup strength, mouth width, unused
uniform vec2 uMouthAdjust; // the classic figure's corner lift and lip volume
uniform vec3 uLipColor, uCheekColor, uEyeColor, uBeardColor;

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
    float eyeX = x - uFaceFrame.x;
    float lid = 0.55 - 0.26 * pow(clamp(abs(eyeX), 0.0, 1.0), 1.7);
    float shadow = paintedShape(vec2(eyeX, p.y - lid), vec2(0.95, 0.39), 0.55);
    float lash = paintedShape(vec2(eyeX, p.y - lid + 0.26), vec2(0.88, 0.14), 0.45);
    float rouge = paintedShape(vec2(x - uFaceFrame.x - 0.85, p.y + 1.22 - 0.22 * (x - 2.2)), vec2(1.1, 0.65), 0.75);
    float upper = paintedShape(vec2(x, p.y + 3.02 + 0.31 * x), vec2(mouth, 0.23), 0.30);
    float lower = paintedShape(vec2(x, p.y + 3.34 - 0.12 * x), vec2(mouth * 0.88, 0.25), 0.45);
    float amount = uFaceStyle.y * front;
    skin = mix(skin, uCheekColor, rouge * amount * 0.43);
    skin = mix(skin, uEyeColor, max(shadow * 0.63, lash * 0.83) * amount);
    return mix(skin, uLipColor, max(upper, lower * 0.88) * amount * 0.89);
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
      const { style } = face;
      shader.uniforms.uFaceStyle = { value: new THREE.Vector4(style.beard, style.strength || 0, frame[4], 0) };
      shader.uniforms.uMouthAdjust = { value: new THREE.Vector2(frame[5] ?? 0, frame[6] ?? 0) };
      shader.uniforms.uLipColor = { value: new THREE.Color(style.lip || 0) };
      shader.uniforms.uCheekColor = { value: new THREE.Color(style.cheek || 0) };
      shader.uniforms.uEyeColor = { value: new THREE.Color(style.eye || 0) };
      shader.uniforms.uBeardColor = { value: new THREE.Color(style.hair || 0) };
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
const CLOTH = new Set(["Shirt", "Trim", "Trousers", "Undershirt", "Sleeves", "Collar", "Cuff", "VestShirt", "Felt", "Scarf", "ScarfStripe", "Patch"]);

export function colonistPaint(part, color, frame, style, small = false) {
  const finish = part === "Skin" ? "skin"
    : part === "Hair" || part === "Stubble" || part === "Brows" ? "hair"
    : CLOTH.has(part) ? "cloth"
    : "detail";
  const face = part === "Skin" && frame && style ? { frame, style } : null;
  const smallFace = part === "Skin" && small ? frame : null;
  const key = `${finish}:${color}:${face ? JSON.stringify(face) : ""}:${smallFace ? smallFace.join(",") : ""}`;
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
