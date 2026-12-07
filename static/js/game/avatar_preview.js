// The player figure used for both the rotatable Me preview and the little painted portraits.
import * as THREE from "../vendor/three.min.js";
import { InkPass } from "./ink.js";
import { EYE_Y, makeColonist, onDrawnColonistReady } from "./drawn_colonist.js";

const PAPER = "#efe6d2";

/** The linear colour that comes out of the finishing pass as `hex` (it tone-maps everything). */
function backdropFor(hex, exposure) {
  const aces = (x) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14)));
  const target = new THREE.Color(hex);                  // linear already (three converts sRGB hex input)
  const solve = (y) => { let lo = 0, hi = 4; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (aces(m * exposure) < y) lo = m; else hi = m; } return lo; };
  return new THREE.Color(solve(target.r), solve(target.g), solve(target.b));
}

class Stage {
  constructor(w, h) {
    this.canvas = document.createElement("canvas");
    this.w = w; this.h = h;
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, preserveDrawingBuffer: true }));
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    r.setPixelRatio(1);
    r.setSize(w * this.dpr, h * this.dpr, false);
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.ink = new InkPass(r);
    this.ink.setSize(w * this.dpr, h * this.dpr, 4);
    const U = this.ink.mat.uniforms;
    U.inkFadeNear.value = 1e5; U.inkFadeFar.value = 2e5;
    U.exposure.value = 1.02;
    U.inkAmt.value = 0.83;
    U.foldAmt.value = 0.49;
    U.wobbleAmt.value = 0.35;
    U.paperAmt.value = 0.19;
    U.ink.value.set("#3b251e");
    this.paper = backdropFor(PAPER, U.exposure.value);
    this.bustPaper = backdropFor("#4a2a1c", U.exposure.value);
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 1200);
    const hemi = new THREE.HemisphereLight("#f1decf", "#a38b82", 0.78);
    const sun = new THREE.DirectionalLight("#ffebd4", 2.1);
    sun.position.set(-119, 127, 78); sun.target.position.y = 57; sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 90, bottom: -20, near: 10, far: 400 });
    sun.shadow.bias = -0.00035; sun.shadow.normalBias = 0.26; sun.shadow.radius = 2;
    this.scene.add(hemi, sun, sun.target);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true;
    this.scene.add(floor);
    this.human = makeColonist({});
    this.scene.add(this.human.root);
  }

  /** frame: [centre height, height of view in world units, follow the head?]. A frame that
   * follows the head moves with the figure's eyes, so a short or tall colonist's face (and a
   * woman's, a little lower than a man's) stays in the picture. */
  render(look, angle, frame) {
    const H = this.human;
    H.setLook(look || {});
    H.setTool?.("hand");
    H.root.rotation.y = angle;
    H.animate({ moving: false, phase: 0, time: 0 });
    const [at, span, head] = frame, aspect = this.w / this.h;
    const cy = head ? at + (H.eyeY ?? EYE_Y) - EYE_Y : at;
    const cam = this.camera;
    cam.top = span / 2; cam.bottom = -span / 2; cam.left = -span / 2 * aspect; cam.right = span / 2 * aspect;
    // a little above eye level, the way the valley sees you
    const pitch = head ? 0.035 : 0.13;
    cam.position.set(0, cy + Math.sin(pitch) * 400, Math.cos(pitch) * 400);
    cam.lookAt(0, cy, 0);
    cam.updateProjectionMatrix();
    // line thresholds are in world units: scale them to how fine this view is
    const uniforms = this.ink.mat.uniforms;
    uniforms.depthScale.value = Math.max(0.045, span / (this.h * this.dpr) / 0.5);
    uniforms.bust.value = head ? 1 : 0;
    this.scene.background = head ? this.bustPaper : this.paper;
    this.ink.render(this.scene, cam, 0);
  }
}

export class AvatarPreview {
  constructor() {
    this.stage = new Stage(480, 640);
    this.canvas = this.stage.canvas;
    this.canvas.id = "figure";
    this.canvas.setAttribute("aria-label", "Avatar preview");
  }

  draw(look, angle, closeup) {
    this.stage.render(look, angle * Math.PI / 180, closeup ? [62.9, 32, true] : [37, 92]);
  }
}

// ------------------------------------------------------------------ portraits
let PORTRAITS = null;
const portraitCache = new Map();
// portraits painted before the drawn colonist loaded show the classic figure: paint them again
onDrawnColonistReady(() => portraitCache.clear());

/** Paint a head-and-shoulders portrait of `look` into a small canvas. Returns false without WebGL. */
export function paintPortrait(canvas, look) {
  const key = JSON.stringify(look || {});
  let img = portraitCache.get(key);
  if (!img) {
    try { PORTRAITS ||= new Stage(192, 192); }
    catch { return false; }
    PORTRAITS.render(look, -0.58, [62.6, 31, true]);
    img = document.createElement("canvas");
    img.width = img.height = 192;
    img.getContext("2d").drawImage(PORTRAITS.canvas, 0, 0, 192, 192);
    portraitCache.set(key, img);
    if (portraitCache.size > 40) portraitCache.delete(portraitCache.keys().next().value);
  }
  const c = canvas.getContext("2d");
  c.clearRect(0, 0, canvas.width, canvas.height);
  c.drawImage(img, 0, 0, canvas.width, canvas.height);
  return true;
}
