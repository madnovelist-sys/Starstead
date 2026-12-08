// The colonist modelled in Blender (art/colonist/scripts): a skinned figure for each body (he is
// static/art/colonist/colonist.glb, she is colonist-female.glb), each loaded once when someone
// needs it, cloned for each person, coloured and shaped from their look and posed with the same
// moves as the classic figure (makeHuman in models3d.js). Every hairstyle is in the model; the
// chosen one shows (none, for bald). Every eyebrow shape is a shape on the brows; the chosen one
// is turned on. The work vest's pieces, the hat and the scarf are in the model too (Vest, Hat,
// Scarf) and show when chosen; under the vest the sleeves, collar and cuffs are the shirt's cream.
// Each hairstyle has a "hat" shape (tucked into the crown) and a "scarf" shape (lifted over it).
// So are the patched trousers' knee patches (Patches) and the riding boots' tall shafts (Riding):
// with riding boots the boots' laces hide and the trousers' "riding" shape tucks them in.
//
// makeColonist() is what the game and the Me page use. It shows the drawn figure once the model
// has loaded and the look is one it can show; otherwise it shows the classic figure, so nobody
// ever sees a wrong outfit. Add ?colonist=classic to the address to see only the classic figure,
// or ?colonist=drawn to put everyone in the drawn one.
import * as THREE from "../vendor/three.min.js";
import { GLTFLoader } from "../vendor/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "../vendor/utils/SkeletonUtils.js";
import * as M from "./models3d.js";
import { colonistPaint, LIDS, LIP_COLS, paintClassicColonist } from "./colonist_paint.js";
import { faceOption } from "./face_options.js";
import { makeStrideTorso, poseStride, strideLeg } from "./colonist_stride.js";

const MODEL_URLS = {
  male: new URL("../../art/colonist/colonist.glb", import.meta.url).href,
  female: new URL("../../art/colonist/colonist-female.glb", import.meta.url).href,
};
const HAND_SCALE = 0.8;        // the base mesh's hands are big for a figure this size
const GRIP = 2.4;               // from the wrist to where a tool sits in the palm
const TROUSERS = { work: "#484f55", patched: "#555c54", trail: "#76634e" };
const SHIRT = "#d8cab0";        // the cream shirt under the work vest (the classic figure's too)
const FIXED = { Undershirt: "#e4d4b8", Sclera: "#d7c6af", Pupil: "#1e1712", Tee: "#ddd2bd",
  Brass: "#ae9571", Sole: "#46382b", Laces: "#ac9374", VestShirt: SHIRT,
  Felt: "#7a624b", Hatband: "#4c3a2d", Scarf: "#36426c", ScarfStripe: "#e5cc88", Patch: "#657270", Stitch: "#c9b791" };
// the pieces each look option shows (named in the model), and the cosmetics the model can wear
// (the glowmoth flies alongside, so any figure has it); the lace-up boots' laces and the
// shirt-jacket's front (its band collar, placket, buttons and pockets) are pieces too, hidden
// under riding boots and the overshirt
const PIECES = ["Vest", "Hat", "Scarf", "Patches", "Riding", "Laces", "Overshirt", "Front", "Cargo", "Turnups"];
const COSMETICS = new Set(["", "hat", "scarf", "glowmoth"]);
const FACE_PARTS = new Set(["Sclera", "Iris", "Pupil", "Brows", "Lips"]);
// the Me page's face and body sliders: each is a shape on the model, at full strength when the
// slider is at 100 and reversed at 0 (50 is the figure as modelled)
const SLIDERS = ["face_width", "face_length", "jaw", "nose", "nose_width", "eyes", "brow_height", "mouth_shape", "lip_thickness",
  "ear_position", "ear_shape", "ear_size", "build", "shoulders", "hips"];
const FOOT_LEVEL = 0.7;         // how much the feet stay level while the shins swing and lean
/** The classic figure's eye height, and the drawn man's: portraits are framed for it. */
export const EYE_Y = 66.1;

/** A slider's setting as -1 (at 0) to +1 (at 100). */
const slider = (look, key) => Math.max(-1, Math.min(1, ((look?.[key] ?? 50) - 50) / 50));

/** How tall the Height slider makes someone, next to the figure as modelled: 0.88 to 1.08. */
export function heightScale(look) {
  const k = slider(look, "height");
  return 1 + k * (k < 0 ? 0.12 : 0.08);
}

const bodyOf = (look) => (look?.gender === "female" ? "female" : "male");

// ------------------------------------------------------------------ loading
const models = {}, loading = {};
const listeners = new Set();

/** Start loading a body's model (once). Resolves to the prepared model, or null if it failed. */
export function loadDrawnColonist(gender = "male") {
  const kind = bodyOf({ gender });
  loading[kind] ||= new GLTFLoader().loadAsync(MODEL_URLS[kind])
    .then((gltf) => useDrawnColonistModel(gltf.scene, kind))
    .catch((err) => { console.warn(`The drawn colonist (${kind}) didn't load, so the classic figure stays.`, err); return null; });
  return loading[kind];
}

/** Use a loaded glTF scene as one body's drawn colonist. The loader calls this; so do the tests. */
export function useDrawnColonistModel(scene, gender = "male") {
  const kind = bodyOf({ gender });
  models[kind] = prepare(scene);
  for (const fn of listeners) { try { fn(kind); } catch (err) { console.warn(err); } }
  return models[kind];
}

/** Run `fn` when a drawn colonist can be shown: now, if one already can, and again each time
 * another body's model arrives (so what was drawn classic can be drawn again). */
export function onDrawnColonistReady(fn) {
  if (Object.keys(models).length) fn();
  listeners.add(fn);
}

/** The model pieces a look needs: the vest's or the overshirt's, the hat or the scarf, the knee
 * patches or the trail trousers' cargo pockets and turn-ups (not in riding boots), the riding boots. */
function piecesFor(look) {
  const riding = look.boots === "riding", trail = look.trousers === "trail";
  return [look.top === "work-vest" && "Vest", look.top === "overshirt" && "Overshirt", look.cosmetic === "hat" && "Hat",
    look.cosmetic === "scarf" && "Scarf", look.trousers === "patched" && "Patches", trail && "Cargo",
    trail && !riding && "Turnups", riding && "Riding"].filter(Boolean);
}

/** Whether the drawn figure can show a look as chosen: every look the Me page offers, if the
 * model has the pieces it needs (a model from before they were made keeps the classic figure for
 * those). */
export function drawnFits(look = {}, model = models[bodyOf(look)]) {
  if (!COSMETICS.has(look.cosmetic || "")) return false;
  return !model || piecesFor(look).every((name) => model.pieces.has(name));
}

let choiceInAddress;
function addressChoice() {
  if (choiceInAddress === undefined) {
    try { choiceInAddress = new URLSearchParams(globalThis.location?.search || "").get("colonist"); }
    catch { choiceInAddress = null; }
  }
  return choiceInAddress;
}

/** "drawn" or "classic", for this look. */
export function colonistKind(look = {}, ready = !!models[bodyOf(look)], choice = addressChoice()) {
  if (!ready || choice === "classic") return "classic";
  if (choice === "drawn") return "drawn";
  return drawnFits(look) ? "drawn" : "classic";
}

/** What every copy shares: the loaded scene and the skeleton's rest pose. */
function prepare(scene) {
  scene.updateMatrixWorld(true);
  const restWorld = {}, restPos = {}, parentWorld = {}, order = [];
  scene.traverse((o) => {
    if (!o.isBone || restWorld[o.name]) return;
    order.push(o.name);
    restWorld[o.name] = o.getWorldQuaternion(new THREE.Quaternion());
    restPos[o.name] = o.getWorldPosition(new THREE.Vector3());
    if (!o.parent.isBone) parentWorld[o.name] = o.parent.getWorldQuaternion(new THREE.Quaternion());
  });
  // The model was built with its arms out a little. The classic figure's joints are at rest
  // with the arms hanging straight down, so straighten each arm to match: the upper arm swings
  // down from the shoulder, the forearm down from the elbow, and the hand down from the wrist,
  // turned so its flat faces the leg (the export notes each hand's direction and flat on the rig).
  let rig = null;
  scene.traverse((o) => { if (o.userData.hand_L) rig = o; });
  const notes = rig?.userData || {};
  const down = new THREE.Vector3(0, -1, 0), armFix = {};
  for (const s of ["L", "R"]) {
    const upper = restPos[`Forearm_${s}`].clone().sub(restPos[`UpperArm_${s}`]).normalize();
    const lower = new THREE.Quaternion().setFromUnitVectors(upper, down);
    const fore = restPos[`Hand_${s}`].clone().sub(restPos[`Forearm_${s}`]).normalize().applyQuaternion(lower);
    const straight = new THREE.Quaternion().setFromUnitVectors(fore, down).multiply(lower);
    let hand = straight, forearm = straight;
    const [ax, ay, az, nx, ny, nz] = rig?.userData[`hand_${s}`] || [];
    if (nz !== undefined) {
      const along = new THREE.Vector3(ax, ay, az).applyQuaternion(straight);
      const wrist = new THREE.Quaternion().setFromUnitVectors(along, down);
      const flat = new THREE.Vector3(nx, ny, nz).applyQuaternion(straight).applyQuaternion(wrist);
      const angle = Math.atan(flat.z / flat.x);        // turn about the arm till the flat faces sideways
      const twist = (a) => new THREE.Quaternion().setFromAxisAngle(down, -a);
      hand = twist(angle).multiply(wrist).multiply(straight);
      forearm = twist(angle / 2).multiply(straight);   // the forearm takes half the turn, as wrists do
    }
    armFix[`UpperArm_${s}`] = lower;
    armFix[`Forearm_${s}`] = forearm;
    armFix[`Hand_${s}`] = hand;
  }
  // The Shoulders slider: the chest widens in the model and the arms move out with it, by the
  // export's shoulder_shift (game units) at the slider's top. Here: that shift, in each upper
  // arm's own terms (its parent, the shoulder bone, doesn't turn).
  const armShift = {};
  scene.traverse((o) => {
    const s = o.isBone && o.name.match(/^UpperArm_([LR])$/)?.[1];
    if (!s) return;
    const toLocal = new THREE.Matrix3().setFromMatrix4(o.parent.matrixWorld.clone().invert());
    armShift[s] = new THREE.Vector3(s === "L" ? 1 : -1, 0, 0).applyMatrix3(toLocal);
  });
  const face = notes.face_far?.length === 13 ? notes.face_far : null;
  let skinFar = null, eyeX = 1.5, lip;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.name === "Skin") skinFar = roundedFace(o.geometry, face);
    if (o.material.name === "Sclera") {
      const p = o.geometry.attributes.position;
      let inner = Infinity, outer = -Infinity;
      for (let i = 0; i < p.count; i++) {
        const x = Math.abs(p.getX(i));
        inner = Math.min(inner, x);
        outer = Math.max(outer, x);
      }
      // Keep painted eyelids centered over the socket when the iris moves.
      eyeX = (inner + outer) / 2;
    }
    if (o.material.name === "Lips") {
      o.geometry.computeBoundingBox();
      lip = o.geometry.boundingBox;
    }
  });
  const eyeY = notes.eye_y || EYE_Y;
  const mouth = lip?.getCenter(new THREE.Vector3());
  const faceFrame = mouth ? [eyeX, eyeY, mouth.y, mouth.z, lip.max.x] : null;
  const pieces = new Set();
  scene.traverse((o) => { if (PIECES.includes(o.name)) pieces.add(o.name); });
  const features = mouth ? faceFeatures(scene, eyeX, eyeY, lip) : null;
  return { scene, restWorld, restPos, parentWorld, order, armFix, skinFar, armShift,
    shoulderShift: notes.shoulder_shift || 0, eyeY, faceFrame, features, pieces };
}

let featureCount = 0;
const DEG = Math.PI / 180;
const LID_FROM = -60 * DEG, LID_STEP = 5 * DEG;

/** Where the makeup goes on this model, measured from it (the left side, in its mesh space; the
 * right is its mirror image):
 *   eye        the eyeball's centre and radius
 *   lidUp, lidLow   the eye's opening seen from its centre: the upper and lower lids' edges, as
 *              elevations (radians), at azimuths from LID_FROM every LID_STEP (round from the nose)
 *   lidAz      LID_FROM, LID_STEP and the inner corner's azimuth; lidCorner, the outer corner's
 *              azimuth and the two lids' edges there
 *   cheek      the cheekbone's apex, under the eye, and the blush's size
 *   lipSpan, lips   half the mouth's width and how far back the lips are; and at LIP_COLS + 1
 *              columns from the middle of the mouth to its corner, the mouth line's height and the
 *              lips' reach above and below it (see lipShape) */
function faceFeatures(scene, eyeX, eyeY, lipBox) {
  const mouthY = lipBox.getCenter(new THREE.Vector3()).y;
  const eye = new Map();
  let skin = null, skinGeometry = null, lipGeometry = null;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material.name;
    if (name === "Skin") { skinGeometry = o.geometry; skin = o.geometry.attributes.position; }
    if (name === "Lips") lipGeometry = o.geometry;
    if (!["Sclera", "Iris", "Pupil"].includes(name)) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) <= 0) continue;
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      // glTF repeats vertices where two eye colors meet. Count each position
      // once so changing the colors does not shift the measured eyeball.
      eye.set(`${v.x},${v.y},${v.z}`, v);
    }
  });
  if (!skin || !eye.size) return null;
  const points = [...eye.values()];
  const c = points.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(points.length);
  const radii = points.map((v) => v.distanceTo(c)).sort((a, b) => a - b);
  const R = radii[radii.length >> 1];
  // the skin round the eye, by direction from its centre
  const bins = Array.from({ length: LIDS }, () => []);
  const q = new THREE.Vector3();
  for (let i = 0; i < skin.count; i++) {
    q.fromBufferAttribute(skin, i);
    if (q.x <= 0) continue;
    q.sub(c);
    if (q.length() > R + 0.8) continue;
    const az = Math.atan2(q.x, q.z), el = Math.atan2(q.y, Math.hypot(q.x, q.z));
    if (Math.abs(el) > 62 * DEG) continue;
    const f = (az - LID_FROM) / LID_STEP;
    for (let k = Math.max(0, Math.ceil(f - 1.2)); k <= Math.min(LIDS - 1, Math.floor(f + 1.2)); k++) bins[k].push(el);
  }
  // in each direction, the opening is the widest gap in the skin round the eye's middle
  const up = new Array(LIDS).fill(null), low = new Array(LIDS).fill(null);
  bins.forEach((els, k) => {
    els.sort((a, b) => a - b);
    let best = 0;
    for (let i = 1; i < els.length; i++) {
      const gap = els[i] - els[i - 1], mid = (els[i] + els[i - 1]) / 2;
      if (gap > best && mid > -35 * DEG && mid < 25 * DEG) { best = gap; up[k] = els[i]; low[k] = els[i - 1]; }
    }
    if (best < 8 * DEG) up[k] = low[k] = null;
  });
  // the longest run of open directions is the eye; beyond its corners the lids meet
  let start = -1, len = 0;
  for (let k = 0, run = 0; k < LIDS; k++) {
    run = up[k] === null ? 0 : run + 1;
    if (run > len) { len = run; start = k - run + 1; }
  }
  if (len < 4) return null;
  const end = start + len - 1;
  for (let k = 0; k < LIDS; k++) {
    const j = Math.min(end, Math.max(start, k));
    if (k !== j) { up[k] = low[k] = (up[j] + low[j]) / 2; }
  }
  for (let pass = 0; pass < 2; pass++) {
    for (const a of [up, low]) {
      const b = a.slice();
      for (let k = 0; k < LIDS; k++) a[k] = (b[Math.max(0, k - 1)] + 2 * b[k] + b[Math.min(LIDS - 1, k + 1)]) / 4;
    }
  }
  const inner = LID_FROM + (start - 0.5) * LID_STEP, outer = LID_FROM + (end + 0.5) * LID_STEP;
  // the cheekbone: the front of the face a little below and outside the eye
  const target = new THREE.Vector2(eyeX * 1.12, eyeY - 0.45 * (eyeY - mouthY));
  let apex = null;
  for (let i = 0; i < skin.count; i++) {
    const x = skin.getX(i), y = skin.getY(i), z = skin.getZ(i);
    if (x <= 0 || Math.hypot(x - target.x, y - target.y) > 0.4) continue;
    if (!apex || z > apex[2]) apex = [x, y, z];
  }
  return {
    id: ++featureCount, eye: [c.x, c.y, c.z, R], lidUp: up, lidLow: low,
    lidAz: [LID_FROM, LID_STEP, inner], lidCorner: [outer, up[end], low[end]],
    cheek: apex ? [...apex, 0.36 * (eyeY - mouthY)] : [target.x, target.y, c.z, 0.36 * (eyeY - mouthY)],
    ...lipShape(skinGeometry, lipGeometry),
  };
}

/** The lips' outline. The mouth line is the Lips strip, the dark line between the lips; the lower
 * lip's edge, from the skin's profile down the face at a few columns near the middle, is where it
 * rolls under, the steepest fall below its bulge.
 * The upper lip has no edge to find (its front runs up flat almost to the nose), so the outline is
 * drawn as lips are: the upper lip about two thirds the lower's height with a gentle bow at the
 * middle, and both narrowing to a point at the corners. */
const LIP_UPPER = 0.62;
function lipShape(geometry, strip) {
  const pos = geometry.attributes.position, index = geometry.index, sp = strip.attributes.position;
  // the strip as modelled (a bounding box would take in the face sliders' shapes too)
  let W = 0, y0 = 0, front = -Infinity;
  for (let i = 0; i < sp.count; i++) {
    W = Math.max(W, Math.abs(sp.getX(i)));
    y0 += sp.getY(i) / sp.count;
    front = Math.max(front, sp.getZ(i));
  }
  const near = (i) => pos.getX(i) > -0.3 && pos.getX(i) < W + 0.3 && Math.abs(pos.getY(i) - y0) < 1.7 && pos.getZ(i) > front - 2.2;
  const tris = [];
  for (let t = 0, n = index ? index.count : pos.count; t < n; t += 3) {
    const v = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
    if (v.every(near)) tris.push(...v);
  }
  const part = new THREE.BufferGeometry();
  part.setAttribute("position", pos);
  part.setIndex(tris);
  const mesh = new THREE.Mesh(part, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const ray = new THREE.Raycaster(), from = new THREE.Vector3(), back = new THREE.Vector3(0, 0, -1);
  const STEP = 0.05, TOP = y0 + 0.4, ROWS = 36;
  // the mouth line's height across the mouth, from the strip's points (both sides, mirrored)
  const lineAt = (x) => {
    let sum = 0, count = 0;
    for (let i = 0; i < sp.count; i++) {
      if (Math.abs(Math.abs(sp.getX(i)) - x) > W / LIP_COLS) continue;
      sum += sp.getY(i);
      count++;
    }
    return count ? sum / count : y0;
  };
  const lows = [0, 0.12, 0.24].map((u) => {
    const line = lineAt(W * u), z = [];
    for (let r = 0; r < ROWS; r++) {
      ray.set(from.set(W * u, TOP - r * STEP, front + 5), back);
      z.push(ray.intersectObject(mesh)[0]?.point.z ?? -Infinity);
    }
    const start = Math.ceil((TOP - line) / STEP) + 1;
    let roll = start;
    for (let r = start; r < ROWS - 2; r++) if (z[r] - z[r + 2] > z[roll] - z[roll + 2]) roll = r;
    return TOP - (roll + 1) * STEP > line - 1.5 ? line - (TOP - (roll + 1) * STEP) : 0.4;
  });
  part.dispose();
  const full = lows.sort((p, q) => p - q)[1];
  const lips = [];
  for (let k = 0; k <= LIP_COLS; k++) {
    const u = k / LIP_COLS, taper = 1 - u * u;
    const bow = 1 - 0.12 * Math.exp(-((u / 0.13) ** 2));
    lips.push([lineAt(Math.min(u, 0.97) * W), LIP_UPPER * full * bow * taper ** 0.7, full * taper ** 0.75]);
  }
  return { lipSpan: [W, front - 1.0], lips };
}

// At game distance the face's small shapes (nose, eye sockets, cheeks) are a few pixels across,
// so the ink draws them as a grey scribble and the shadow breaks into specks. This copy of the
// skin shares everything but its normals, which are rounded off over the face like the classic
// figure's, so the face takes one clean shadow shape. The Me page keeps the modelled face.
// The skull as an egg, the ears, the band under the chin and the front of the face, in game
// units: his numbers. The export notes each body's own (face_far) on the rig.
const FACE = [65.5, 0.8, 4.0, 7.0, 5.0, 3.3, 3.9, 1.4, 2.2, 59.5, 61.5, -1.5, 1.5];
function roundedFace(geo, face = FACE) {
  const [hy, hz, rx, ry, rz, ear0, ear1, earZ0, earZ1, chin0, chin1, front0, front1] = face;
  const far = new THREE.BufferGeometry();
  far.setIndex(geo.index);
  for (const [k, a] of Object.entries(geo.attributes)) far.setAttribute(k, k === "normal" ? a.clone() : a);
  far.morphAttributes = geo.morphAttributes;
  far.morphTargetsRelative = geo.morphTargetsRelative;
  for (const g of geo.groups) far.addGroup(g.start, g.count, g.materialIndex);
  const pos = far.attributes.position, nor = far.attributes.normal, n = new THREE.Vector3(), e = new THREE.Vector3();
  const ss = THREE.MathUtils.smoothstep;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const ear = ss(Math.abs(x), ear0, ear1) * (1 - ss(z, earZ0, earZ1));
    const w = 0.85 * ss(y, chin0, chin1) * ss(z, front0, front1) * (1 - ear);
    if (w <= 0) continue;
    e.set(x / rx ** 2, (y - hy) / ry ** 2, (z - hz) / rz ** 2).normalize();
    n.set(nor.getX(i), nor.getY(i), nor.getZ(i)).lerp(e, w).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  return far;
}

function darker(tint, amount) {
  return new THREE.Color(tint).multiplyScalar(amount).getStyle();
}

function lipsFor(skin) {
  return "#" + new THREE.Color(darker(skin, 0.52)).lerp(new THREE.Color("#603024"), 0.24).getHexString();
}

function clearSlot(group) {
  group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  group.clear();
}

// ------------------------------------------------------------------ the drawn figure
/** One drawn colonist, with the same parts and calls as makeHuman's figure. Its body (his or
 * hers) is fixed when it's made: makeColonist makes a new one when the gender changes. */
export function makeDrawnColonist(look) {
  const gender = bodyOf(look), src = models[gender];
  if (!src) throw new Error(`The drawn colonist (${gender}) hasn't loaded yet.`);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const figure = cloneSkinned(src.scene); body.add(figure);
  const R = { root, body, look: null, kind: "drawn", gender, eyeY: src.eyeY };
  const bones = {}, meshes = [], hair = {}, pieces = {};
  figure.traverse((o) => {
    if (o.isBone) bones[o.name] ||= o;
    // a style is one mesh, or a group of them when it has more than one material (brass, stubble);
    // so is each outfit piece (the hat's felt and band)
    if (o.isMesh) {
      // every shape starts off (the file may carry them on); the look and the moment turn them on
      o.morphTargetInfluences?.fill(0);
      const top = o.parent?.name?.startsWith("Hair_") ? o.parent : o.name.startsWith("Hair_") ? o : null;
      if (top) (hair[top.name.slice(5)] ||= []).push(o);
      const piece = PIECES.includes(o.parent?.name) ? o.parent.name : PIECES.includes(o.name) ? o.name : null;
      if (piece) (pieces[piece] ||= []).push(o);
    }
    if (o.isMesh) {
      o.userData.part = o.material.name;
      o.frustumCulled = false;          // the skeleton moves the mesh away from its rest bounds
      o.castShadow = !FACE_PARTS.has(o.userData.part);
      o.receiveShadow = !FACE_PARTS.has(o.userData.part) && o.userData.part !== "Hair";
      // Eyes, lips and brows are colored marks at this scale. Outlining each small mesh
      // separately makes halos around the eyes and breaks the mouth into dots.
      o.userData.noInk = FACE_PARTS.has(o.userData.part);
      meshes.push(o);
    }
  });
  bones.Hand_L.scale.setScalar(HAND_SCALE);
  bones.Hand_R.scale.setScalar(HAND_SCALE);
  const armRest = { L: bones.UpperArm_L.position.clone(), R: bones.UpperArm_R.position.clone() };
  const skin = meshes.find((m) => m.userData.part === "Skin"), skinNear = skin?.geometry;
  let skinPaint, smallSkinPaint;
  let spread = 0;                // how far the arms hang out from a fuller body or wider hips

  // Joints to pose, laid out like the classic figure's: each turns about the figure's own axes
  // and carries the joints below it. pose() copies them onto the skeleton.
  const P = src.restPos;
  // Measured in game units relative to the ankle: sole height, heel and toe.
  const boot = bodyOf(look) === "female" ? [-2.61, -1.95, 6.86] : [-2.83, -2.77, 7.38];
  const { pivot: torso, upper } = makeStrideTorso(body, P.Spine);
  const joint = (parent, position) => {
    const o = new THREE.Object3D(); o.position.copy(position); parent.add(o); return o;
  };
  R.shoulderMounts = []; R.shoulders = []; R.elbows = []; R.hands = []; R.hips = []; R.knees = [];
  R.strideLegs = [];
  for (const s of ["R", "L"]) {                  // index 0 is the figure's -x side, as in makeHuman
    const mount = joint(upper, P[`UpperArm_${s}`]);
    const shoulder = joint(mount, new THREE.Vector3());
    const elbow = joint(shoulder, new THREE.Vector3(0, -P[`UpperArm_${s}`].distanceTo(P[`Forearm_${s}`]), 0));
    const hand = joint(elbow, new THREE.Vector3(0, -P[`Forearm_${s}`].distanceTo(P[`Hand_${s}`]), 0));
    R.shoulderMounts.push(mount); R.shoulders.push(shoulder); R.elbows.push(elbow); R.hands.push(hand);
    const hip = joint(joint(body, P[`Thigh_${s}`]), new THREE.Vector3());
    R.hips.push(hip);
    R.knees.push(joint(hip, new THREE.Vector3(0, -P[`Thigh_${s}`].distanceTo(P[`Shin_${s}`]), 0)));
    R.strideLegs.push(strideLeg(P[`Thigh_${s}`], P[`Shin_${s}`], P[`Foot_${s}`], ...boot));
  }
  R.head = joint(upper, P.Head);
  R.toolSlot = new THREE.Group();
  R.toolSlot.position.y = R.hands[1].position.y - GRIP * HAND_SCALE;
  R.elbows[1].add(R.toolSlot);
  R.fruit = M.makeFruit(3.2);
  R.fruit.position.y = R.toolSlot.position.y - 0.9;
  R.elbows[1].add(R.fruit);
  R.fruit.visible = false;
  R.faceDetail = meshes.filter((m) => FACE_PARTS.has(m.userData.part));
  // the hand that holds a tool closes round it (the model's grip_L shape)
  const gripping = meshes.filter((m) => m.morphTargetDictionary && "grip_L" in m.morphTargetDictionary);

  // ---- posing: each bone's turn, in the figure's frame, then into the skeleton's own terms
  const turn = {}, current = {};
  for (const name of src.order) { turn[name] = new THREE.Quaternion(); current[name] = new THREE.Quaternion(); }
  const still = new THREE.Quaternion(), qa = new THREE.Quaternion();
  const sides = [["R", 0], ["L", 1]];
  const torsoBones = ["Spine", "Chest", "Shoulder_R", "Shoulder_L"];
  const pose = (walking) => {
    const posture = torso.quaternion;
    for (const name of torsoBones) turn[name].copy(posture);
    for (const [s, i] of sides) {
      const sh = R.shoulders[i].quaternion, el = R.elbows[i].quaternion;
      turn[`UpperArm_${s}`].copy(posture).multiply(sh).multiply(src.armFix[`UpperArm_${s}`]);
      turn[`Forearm_${s}`].copy(posture).multiply(sh).multiply(el).multiply(src.armFix[`Forearm_${s}`]);
      turn[`Hand_${s}`].copy(posture).multiply(sh).multiply(el).multiply(R.hands[i].quaternion).multiply(src.armFix[`Hand_${s}`]);
      turn[`Thigh_${s}`].copy(R.hips[i].quaternion);
      turn[`Shin_${s}`].copy(R.hips[i].quaternion).multiply(R.knees[i].quaternion);
      const foot = turn[`Foot_${s}`];
      if (walking) foot.setFromAxisAngle(axisX, R.strideLegs[i].toe);
      else foot.copy(turn[`Shin_${s}`]).slerp(still, FOOT_LEVEL);
    }
    turn.Head.copy(posture).multiply(R.head.quaternion);
    turn.Neck.copy(posture).multiply(qa.copy(still).slerp(R.head.quaternion, 0.35));
    for (const name of src.order) {
      const bone = bones[name];
      current[name].copy(turn[name]).multiply(src.restWorld[name]);
      qa.copy(bone.parent.isBone ? current[bone.parent.name] : src.parentWorld[name]).invert();
      bone.quaternion.copy(qa).multiply(current[name]);
    }
  };

  R.setLook = (look) => {
    const key = JSON.stringify(look || {});
    if (R.lookKey === key) return;
    R.lookKey = key; R.look = look || {};
    const L = R.look;
    const style = L.style === "bald" ? null : L.style in hair ? L.style : "short";
    const jacket = L.jacket || "#c9764a", skin = L.skin || "#e0b08a", tint = L.hair || "#5a3a26";
    // stubble (shaved, and the undercut's sides): the hair's colour with the skin showing through
    const stubble = "#" + new THREE.Color(skin).lerp(new THREE.Color(tint), 0.65).getHexString();
    const vest = L.top === "work-vest", riding = L.boots === "riding";
    const colours = {
      ...FIXED, Skin: skin, Shirt: jacket, Trim: darker(jacket, 0.84), Hair: tint, Stubble: stubble, Iris: L.iris || "#6a4a30",
      // under the vest, the shirt's own sleeves, collar and cuffs show
      Sleeves: vest ? SHIRT : jacket, Collar: vest ? SHIRT : jacket, Cuff: darker(vest ? SHIRT : jacket, vest ? 0.86 : 0.84),
      Brows: darker(tint === "#e8dcc2" ? skin : tint, 0.59), Lips: lipsFor(skin),
      Trousers: TROUSERS[L.trousers] || TROUSERS.work, Boots: riding ? "#57412f" : "#6b4a32",
      BootCuff: darker(riding ? "#57412f" : "#6b4a32", 0.78),
      Cargo: darker(TROUSERS[L.trousers] || TROUSERS.work, 0.86), Turnup: darker(TROUSERS[L.trousers] || TROUSERS.work, 0.86),
    };
    const face = faceOption(L);
    skinPaint = colonistPaint("Skin", skin, src.faceFrame, face, false, src.features);
    smallSkinPaint = colonistPaint("Skin", skin, src.faceFrame, face, true, src.features);
    for (const m of meshes) m.material = m.userData.part === "Skin" ? (R.inkDetail === false ? smallSkinPaint : skinPaint)
      : colonistPaint(m.userData.part, colours[m.userData.part] || jacket, src.faceFrame, face);
    for (const [name, parts] of Object.entries(hair)) for (const m of parts) m.visible = name === style;
    const worn = [...piecesFor(L), !riding && "Laces", L.top !== "overshirt" && "Front"];
    for (const [name, parts] of Object.entries(pieces)) for (const m of parts) m.visible = worn.includes(name);
    for (const m of meshes) {
      const shapes = m.morphTargetDictionary;
      if (!shapes) continue;
      for (const k of SLIDERS) if (k in shapes) m.morphTargetInfluences[shapes[k]] = slider(L, k);
      // the eyebrows' shape: one of their shapes on, or none for the usual soft arch
      for (const [k, i] of Object.entries(shapes)) if (k.startsWith("brows_")) m.morphTargetInfluences[i] = k === `brows_${L.brows}` ? 1 : 0;
      // the hair under a hat tucks into the crown; over a scarf it lifts clear of the wrap
      for (const k of ["hat", "scarf"]) if (k in shapes) m.morphTargetInfluences[shapes[k]] = L.cosmetic === k ? 1 : 0;
      // the trouser legs (and their patches) tuck into riding boots
      if ("riding" in shapes) m.morphTargetInfluences[shapes.riding] = riding ? 1 : 0;
    }
    // broader shoulders carry the arms out with them; a fuller body or wider hips let them hang wider
    const shift = slider(L, "shoulders") * src.shoulderShift;
    for (const [s, i] of [["R", 0], ["L", 1]]) {
      bones[`UpperArm_${s}`].position.copy(armRest[s]).addScaledVector(src.armShift[s], shift);
      R.shoulderMounts[i].position.x = P[`UpperArm_${s}`].x + (s === "L" ? shift : -shift);
    }
    spread = 0.07 * Math.max(0, slider(L, "build")) + 0.06 * Math.max(0, slider(L, "hips"));
  };

  R.setTool = (kind) => {
    if (R.toolKind === kind) return;
    R.toolKind = kind;
    clearSlot(R.toolSlot);
    const t = M.makeToolHead(kind, true);
    if (t) R.toolSlot.add(t);
  };

  // Small faces use a smoother surface with painted accents that survive at game scale.
  R.setInkDetail = (on) => {
    if (R.inkDetail === on) return;
    R.inkDetail = on;
    if (skin) {
      skin.material = on ? skinPaint : smallSkinPaint;
      if (src.skinFar) {
        skin.geometry = on ? skinNear : src.skinFar;
        // Keep the nose and lids in the color pass without tracing each crease in ink.
        skin.inkGeometry = src.skinFar;
      }
    }
  };

  const q = new THREE.Quaternion(), down = new THREE.Vector3(0, -1, 0), v = new THREE.Vector3();
  const axisX = new THREE.Vector3(1, 0, 0);
  let travel = 0;
  R.animate = (s, scale = 1) => {
    travel += ((s.moving ? 1 : 0) - travel) * 0.22;
    const t = s.time || 0, act = s.act;
    const walking = poseStride(R, torso, s, travel, spread, scale);
    let crouch = 0;
    if (act === "gather") {
      crouch = 7;
      for (const i of [0, 1]) { R.hips[i].rotation.x = -1.0; R.knees[i].rotation.x = 1.7; }
      R.shoulders[1].rotation.set(-1.1 + Math.sin(t * 8) * 0.25, 0, 0); R.shoulders[0].rotation.set(-0.8, 0, 0.1);
      R.head.rotation.x = 0.35;
    } else if (act === "offer") {
      crouch = 2;
      R.shoulders[1].rotation.set(-1.35, 0, -0.05); R.elbows[1].rotation.x = -0.15;
      R.head.rotation.x = 0.15;
    } else if (act === "wave") {
      R.shoulders[1].rotation.set(-0.12, 0, 2.31 + Math.sin(t * 10) * 0.25); R.elbows[1].rotation.x = -0.37;
    } else if (act === "pump") {
      R.shoulders[1].rotation.set(-1.25 + Math.sin(t * 7) * 0.45, 0, 0); R.shoulders[0].rotation.set(-1.1 + Math.sin(t * 7) * 0.45, 0, 0);
    } else if (act === "scrub" && s.reach) {
      // aim the arm at the target (given in this figure's local space)
      const sh = R.shoulders[1];
      const anchor = R.shoulderMounts[1].position;
      v.set(s.reach.x - anchor.x, s.reach.y - anchor.y - body.position.y, s.reach.z - anchor.z);
      const len = v.length();
      v.normalize();
      q.setFromUnitVectors(down, v);
      sh.quaternion.copy(q);
      const wob = Math.sin(t * 16) * 0.12;
      sh.rotateZ(wob); sh.rotateX(Math.cos(t * 16) * 0.08);
      R.elbows[1].rotation.x = len > 24 ? -0.05 : -0.6;
      R.shoulders[0].rotation.set(-0.4, 0, 0.2);
      if (s.reach.y > 60) R.head.rotation.x = -0.35;
      else if (s.reach.y < 30) R.head.rotation.x = 0.4;
    }
    body.position.y -= crouch;
    R.toolSlot.visible = !!(R.toolKind && R.toolKind !== "hand" && !(act === "scrub" && s.longReach));
    R.fruit.visible = act === "offer";
    const grip = R.toolSlot.visible ? 1 : R.fruit.visible ? 0.55 : 0;
    for (const m of gripping) {
      m.morphTargetInfluences[m.morphTargetDictionary.grip_L] = grip;
      m.morphTargetInfluences[m.morphTargetDictionary.grip_R] = 0;
    }
    pose(walking);
  };

  R.dispose = () => {
    root.removeFromParent();
    clearSlot(R.toolSlot);
    R.fruit.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of meshes) m.skeleton?.dispose();   // the geometry is shared by every copy
  };

  R.setLook(look);
  R.animate({ moving: false, phase: 0, time: 0 });
  root.updateMatrixWorld(true);
  return R;
}

// ------------------------------------------------------------------ the switch
const PARTS = ["body", "hips", "knees", "shoulders", "elbows", "hands", "shoulderMounts", "head", "toolSlot", "fruit", "faceDetail"];

function releaseFigure(F) {
  if (F.dispose) return F.dispose();
  F.root.removeFromParent();
  F.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
}

/** A colonist that shows the drawn figure when it can and the classic one when it can't.
 * Height (a slider) scales whichever figure it is; the drawn one does the other body sliders. */
export function makeColonist(look) {
  const root = new THREE.Group();
  const W = { root, look: look || {}, kind: null, figure: null, eyeY: EYE_Y };
  const use = (kind) => {
    const gender = bodyOf(W.look);
    if (W.kind === kind && (kind !== "drawn" || W.figure.gender === gender)) return;
    const old = W.figure;
    W.figure = kind === "drawn" ? makeDrawnColonist(W.look) : M.makeHuman(W.look);
    W.kind = kind;
    if (old) releaseFigure(old);
    root.add(W.figure.root);
    W.figure.root.traverse((o) => { if (o.isMesh) o.userData.pick = null; });
    for (const k of PARTS) W[k] = W.figure[k];
    if (W.inkDetail !== undefined) W.figure.setInkDetail?.(W.inkDetail);
    if (W.toolKind !== undefined) W.figure.setTool(W.toolKind);
  };
  W.setLook = (look) => {
    W.look = look || {};
    if (typeof window !== "undefined") loadDrawnColonist(W.look.gender);
    const old = W.figure, previousLook = old?.lookKey;
    use(colonistKind(W.look));
    W.figure.setLook(W.look);
    if (W.kind === "classic" && addressChoice() !== "classic" && (W.figure !== old || W.figure.lookKey !== previousLook)) {
      paintClassicColonist(W.figure);
    }
    // on the outer root, so a point the game turns into this figure's own terms (the cleaning
    // reach) comes out in the figure's unscaled units
    const tall = heightScale(W.look);
    root.scale.setScalar(tall);
    W.eyeY = (W.kind === "drawn" ? W.figure.eyeY : EYE_Y) * tall;
  };
  W.setTool = (kind) => { W.toolKind = kind; W.figure.setTool(kind); };
  W.setInkDetail = (on) => {
    if (W.inkDetail === on) return;
    W.inkDetail = on;
    W.figure.setInkDetail?.(on);
  };
  W.animate = (s) => W.figure.animate(s, root.scale.y);
  W.dispose = () => { root.removeFromParent(); if (W.figure) releaseFigure(W.figure); W.figure = null; };
  W.setLook(W.look);
  return W;
}
