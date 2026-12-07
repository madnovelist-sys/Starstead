// The hand-drawn look: flat cel colour on every model, and ink lines drawn over the
// finished frame from a second pass of depth and surface direction. Painted cards
// (Codex's illustrated plants and the colonist) already carry their own ink, so the
// line pass leaves them alone and never draws through them.
import * as THREE from "../vendor/three.min.js";

// ------------------------------------------------------------------ cel shading
let GRADIENT = null;
/** Three tones of light: core shadow, a half-tone and full light, with hard steps between. */
export function celGradient() {
  if (GRADIENT) return GRADIENT;
  const tones = new Uint8Array([86, 86, 86, 255, 168, 168, 168, 255, 255, 255, 255, 255]);
  GRADIENT = new THREE.DataTexture(tones, 3, 1, THREE.RGBAFormat);
  GRADIENT.minFilter = GRADIENT.magFilter = THREE.NearestFilter;
  GRADIENT.generateMipmaps = false;
  GRADIENT.needsUpdate = true;
  return GRADIENT;
}

const STANDARD_ONLY = ["roughness", "metalness", "roughnessMap", "metalnessMap", "envMap", "envMapIntensity", "flatShading",
  "clearcoat", "sheen", "ior", "transmission"];

/** A drop-in for MeshStandardMaterial that paints in flat cel tones. */
export class CelMaterial extends THREE.MeshToonMaterial {
  constructor(params = {}) {
    const clean = { ...params };
    for (const k of STANDARD_ONLY) delete clean[k];
    super({ gradientMap: celGradient(), ...clean });
    // kept as plain values so code written for standard materials still runs
    this.roughness = params.roughness ?? 1;
    this.metalness = params.metalness ?? 0;
    if (params.flatShading) this.flatShading = true;
  }

  copy(source) {
    super.copy(source);
    this.roughness = source.roughness; this.metalness = source.metalness;
    if (source.flatShading) this.flatShading = true;
    return this;
  }
}

// ------------------------------------------------------------------ paper
function paperTexture() {
  const S = 512, canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const c = canvas.getContext("2d");
  c.fillStyle = "#808080"; c.fillRect(0, 0, S, S);
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // soft mottling, like gouache settling into the paper
  for (let i = 0; i < 90; i++) {
    const x = rnd() * S, y = rnd() * S, r = 20 + rnd() * 70, v = 118 + rnd() * 20;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${v},${v},${v},.22)`); g.addColorStop(1, "rgba(128,128,128,0)");
    c.fillStyle = g;
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) { c.save(); c.translate(dx, dy); c.fillRect(x - r, y - r, r * 2, r * 2); c.restore(); }
  }
  // fibres and tooth
  for (let i = 0; i < 2600; i++) {
    const x = rnd() * S, y = rnd() * S, l = 2 + rnd() * 9, a = rnd() * Math.PI;
    const v = rnd() < 0.5 ? 104 : 156;
    c.strokeStyle = `rgba(${v},${v},${v},${0.12 + rnd() * 0.18})`; c.lineWidth = 0.6 + rnd() * 0.7;
    c.beginPath(); c.moveTo(x, y); c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l); c.stroke();
  }
  const img = c.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    const n = (rnd() - 0.5) * 18;
    img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n;
  }
  c.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// ------------------------------------------------------------------ the line pass
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const FS = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tColor, tDepth, tNormal, tDepthN, tPaper;
uniform vec2 res, anchor;
uniform float near, far, lineScale, seed, boil, exposure, inkAmt, paperAmt, inkFadeNear, inkFadeFar, warmth, night, depthScale;
uniform float foldAmt, wobbleAmt, bust;
uniform vec3 ink;
float lin(float d){ return near + d * (far - near); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y); }
vec3 nrm(vec2 uv){ return texture2D(tNormal, uv).xyz * 2.0 - 1.0; }
float dep(vec2 uv){ return lin(texture2D(tDepthN, uv).r); }
vec3 aces(vec3 x){ const float a = 2.51, b = 0.03, c = 2.43, d = 0.59, e = 0.14; return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0); }
vec3 tone(vec3 x){ return aces(x * exposure); }
void main(){
  vec2 px = 1.0 / res;
  // noise and paper are pinned to the world, so they travel with the picture instead of swimming over it
  vec2 sp = vUv * res - anchor;
  // a hand-drawn line wobbles a little, and re-draws itself a few times a second (the "boil")
  float s = seed * boil;
  vec2 wob = vec2(noise(sp / 21.0 + s * 7.31), noise(sp / 21.0 + 41.7 + s * 3.97)) - 0.5;
  vec2 uv = vUv + wob * px * 1.7 * lineScale * wobbleAmt;
  // pressure: lines swell and thin along their length
  float press = 0.55 + 0.95 * noise(sp / 70.0 + 13.0 + s * 0.5);
  float rS = 1.9 * lineScale * press;       // silhouettes: the heaviest line
  float rC = 1.15 * lineScale;              // folds and corners
  float dC = dep(uv);
  vec3 nC = nrm(uv);
  vec2 o1 = vec2(rS, 0.0) * px, o2 = vec2(0.0, rS) * px;
  float dl = dep(uv - o1), dr = dep(uv + o1), dd = dep(uv - o2), du = dep(uv + o2);
  vec2 o3 = vec2(rS, rS) * px * 0.72, o4 = vec2(rS, -rS) * px * 0.72;
  float da = dep(uv + o3), db = dep(uv - o3), dcc = dep(uv + o4), dee = dep(uv - o4);
  // how far in front of its neighbours this pixel is (flat slopes cancel out)
  float lap = max(max((dl + dr) * 0.5 - dC, (dd + du) * 0.5 - dC), max((da + db) * 0.5 - dC, (dcc + dee) * 0.5 - dC));
  float jump = max(max(abs(dl - dC), abs(dr - dC)), max(abs(dd - dC), abs(du - dC)));
  float sil = smoothstep(2.2 * depthScale, 6.0 * depthScale, lap) * step(4.0 * depthScale, jump);
  vec2 q1 = vec2(rC, 0.0) * px, q2 = vec2(0.0, rC) * px;
  float crease = 0.0;
  crease = max(crease, 1.0 - dot(nC, nrm(uv + q1)));
  crease = max(crease, 1.0 - dot(nC, nrm(uv - q1)));
  crease = max(crease, 1.0 - dot(nC, nrm(uv + q2)));
  crease = max(crease, 1.0 - dot(nC, nrm(uv - q2)));
  float fold = smoothstep(0.2, 0.5, crease) * 0.85 * foldAmt;
  float line = max(sil, fold);
  // nothing drawn here in the line pass (sky), or something un-inked in front (painted cards, glass)
  float dMain = lin(texture2D(tDepth, vUv).r);
  float bg = step(far - 1.0, dC);
  line *= 1.0 - bg;
  line *= step(dC - 3.0 * depthScale, dMain);
  // lines fade into the distance with the haze, like a painted backdrop
  line *= 1.0 - smoothstep(inkFadeNear, inkFadeFar, dC);
  line *= inkAmt;
  vec3 col = texture2D(tColor, vUv).rgb;
  col = tone(col);
  // warm the lights and cool the darks a touch
  float l = dot(col, vec3(0.299, 0.587, 0.114));
  col = mix(vec3(l), col, 0.94);
  col *= mix(vec3(0.96, 0.95, 1.02), vec3(1.03, 1.0, 0.94), smoothstep(0.15, 0.75, l) * warmth);
  // paper tooth and gouache mottling
  float paper = texture2D(tPaper, sp / 512.0).r - 0.5;
  col *= 1.0 + paper * paperAmt * 2.0;
  // a slight darkening just inside the lines, where the brush laid paint against the ink
  col = mix(col, ink, line * 0.92);
  if (bust > 0.0) {
    vec2 p = (vUv - vec2(0.50, 0.26)) * vec2(2.5, 1.37);
    float glow = exp(-dot(p, p) * 1.8);
    vec3 backdrop = mix(vec3(0.013, 0.006, 0.004), vec3(0.25, 0.078, 0.031), glow);
    backdrop *= 1.0 + 0.28 * paper;
    float edge = 1.0 - smoothstep(0.015, 0.15, vUv.y);
    col = mix(col, backdrop, max(step(far - 1.0, dMain), edge) * bust);
  }
  vec2 v = vUv - 0.5;
  col *= 1.0 - dot(v, v) * 0.26;
  gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}`;

/** Should a mesh get ink lines? Lit, opaque, visible models do; cards, glass, decals and UI marks don't. */
export function inkable(o) {
  const m = Array.isArray(o.material) ? o.material[0] : o.material;
  if (!m || o.userData.noInk) return false;
  if (m.isMeshBasicMaterial || m.isShaderMaterial || m.isMeshNormalMaterial) return false;
  if (m.colorWrite === false || m.visible === false) return false;
  if (m.transparent && (m.opacity < 0.9 || !m.depthWrite)) return false;
  if (m.alphaTest > 0 && m.map) return false;
  return true;
}

export class InkPass {
  constructor(renderer) {
    this.renderer = renderer;
    this.normalMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    this.paper = paperTexture();
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VS, fragmentShader: FS, depthTest: false, depthWrite: false,
      uniforms: {
        tColor: { value: null }, tDepth: { value: null }, tNormal: { value: null }, tDepthN: { value: null }, tPaper: { value: this.paper },
        res: { value: new THREE.Vector2(1, 1) }, anchor: { value: new THREE.Vector2() }, near: { value: 10 }, far: { value: 9000 }, lineScale: { value: 1 },
        seed: { value: 0 }, boil: { value: 0 }, exposure: { value: 1 }, inkAmt: { value: 1 }, paperAmt: { value: 0.09 },
        inkFadeNear: { value: 3000 }, inkFadeFar: { value: 4200 }, warmth: { value: 1 }, night: { value: 0 }, depthScale: { value: 1 },
        foldAmt: { value: 1 }, wobbleAmt: { value: 1 }, bust: { value: 0 },
        ink: { value: new THREE.Color("#2e1f26") },
      },
    });
    this.quadScene = new THREE.Scene();
    this.quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat));
    this.hidden = [];
    this.smoothed = [];
    this.clearColor = new THREE.Color(0.5, 0.5, 1);
  }

  setSize(w, h, samples) {
    this.rt?.dispose(); this.rtN?.dispose();
    const depth = () => { const d = new THREE.DepthTexture(w, h); d.type = THREE.UnsignedIntType; return d; };
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples, depthTexture: depth() });
    this.rtN = new THREE.WebGLRenderTarget(w, h, { depthTexture: depth() });
    this.mat.uniforms.res.value.set(w, h);
    // lines a touch heavier on big, dense screens so they read at the same weight
    this.mat.uniforms.lineScale.value = Math.max(1, Math.min(2.2, Math.sqrt((w * h) / (1280 * 800)) * 1.15));
  }

  /** Render the scene, its line pass and the finished drawing to the screen. */
  render(scene, camera, time) {
    const r = this.renderer, U = this.mat.uniforms;
    const o = this.origin || (this.origin = new THREE.Vector3());
    o.set(0, 0, 0).project(camera);
    U.anchor.value.set((o.x * 0.5 + 0.5) * U.res.value.x, (o.y * 0.5 + 0.5) * U.res.value.y);
    r.setRenderTarget(this.rt);
    r.render(scene, camera);
    // line pass: only inked models, as surface directions
    const hidden = this.hidden; hidden.length = 0;
    const smoothed = this.smoothed; smoothed.length = 0;
    scene.traverse((o) => {
      if (!o.visible) return;
      if (o.isMesh && inkable(o)) {
        if (o.inkGeometry && o.inkGeometry !== o.geometry) {
          smoothed.push(o, o.geometry);
          o.geometry = o.inkGeometry;
        }
      } else if (o.isMesh || o.isPoints || o.isLine || o.isSprite) {
        o.visible = false; hidden.push(o);
      }
    });
    const fog = scene.fog, bg = scene.background;
    scene.overrideMaterial = this.normalMat; scene.fog = null; scene.background = null;
    const prevClear = r.getClearColor(new THREE.Color()), prevAlpha = r.getClearAlpha();
    r.setClearColor(this.clearColor, 1);
    r.setRenderTarget(this.rtN);
    r.clear();
    r.render(scene, camera);
    scene.overrideMaterial = null; scene.fog = fog; scene.background = bg;
    r.setClearColor(prevClear, prevAlpha);
    for (const o of hidden) o.visible = true;
    for (let i = 0; i < smoothed.length; i += 2) smoothed[i].geometry = smoothed[i + 1];
    U.tColor.value = this.rt.texture; U.tDepth.value = this.rt.depthTexture;
    U.tNormal.value = this.rtN.texture; U.tDepthN.value = this.rtN.depthTexture;
    U.near.value = camera.near; U.far.value = camera.far;
    // "boil": cycle three drawings of each line a few times a second (off by default; it reads as flicker in play)
    U.seed.value = Math.floor(time * 6) % 3;
    r.setRenderTarget(null);
    r.render(this.quadScene, this.quadCam);
  }

  dispose() {
    this.rt?.dispose(); this.rtN?.dispose(); this.paper.dispose(); this.mat.dispose(); this.normalMat.dispose();
  }
}
