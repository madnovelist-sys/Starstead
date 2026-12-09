// The colonist modelled in Blender (art/colonist/scripts): a skinned figure for each body (he is
// static/art/colonist/colonist.glb, she is colonist-female.glb), each loaded once when someone
// needs it, cloned for each person, coloured and shaped from their look and posed with the same
// moves as the classic figure (makeHuman in models3d.js).
import * as THREE from "../vendor/three.min.js";
import { GLTFLoader } from "../vendor/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "../vendor/utils/SkeletonUtils.js";
import * as M from "./models3d.js";
import { colonistPaint, LIDS, LIP_COLS, paintClassicColonist } from "./colonist_paint.js";
import { faceOption } from "./face_options.js";
import { makeStrideTorso, poseStride, strideLeg } from "./colonist_stride.js";

const MODEL_URLS = {
  male: new URL("../../art/colonist/colonist.glb?v=1.0-alpha.51", import.meta.url).href,
  female: new URL("../../art/colonist/colonist-female.glb?v=1.0-alpha.51", import.meta.url).href,
};
const HAND_SCALE = 0.8;
const GRIP = 2.4;
const TROUSERS = { work: "#484f55", patched: "#555c54", trail: "#76634e" };
const SHIRT = "#d8cab0";
const FIXED = { Undershirt: "#e4d4b8", Sclera: "#ebe2d5", Pupil: "#1e1712", Tee: "#ddd2bd",
  Brass: "#ae9571", GlassesHorn: "#3b251c", GlassesSteel: "#47515b", Sole: "#46382b", Laces: "#ac9374", VestShirt: SHIRT,
  Felt: "#7a624b", Hatband: "#4c3a2d", Scarf: "#36426c", ScarfStripe: "#e5cc88", Patch: "#657270", Stitch: "#c9b791" };
const PIECES = ["Vest", "Hat", "Scarf", "Patches", "Riding", "Laces", "Overshirt", "Front", "Cargo", "Turnups"];
const COSMETICS = new Set(["", "hat", "scarf", "glowmoth"]);
const FACE_PARTS = new Set(["Sclera", "Iris", "Pupil", "Brows", "Lips"]);
const SLIDERS = ["face_width", "face_length", "jaw", "nose", "nose_width", "eyes", "brow_height", "mouth_shape", "lip_thickness",
  "ear_position", "ear_shape", "ear_size", "build", "shoulders", "hips"];
const FOOT_LEVEL = 0.88;
/** The drawn man's grounded 7.1-head eye height: portraits and Me-page views frame around it. */
export const EYE_Y = 68.1;
const CLASSIC_EYE_Y = 66.1;

const slider = (look, key) => Math.max(-1, Math.min(1, ((look?.[key] ?? 50) - 50) / 50));

export function heightScale(look) {
  const k = slider(look, "height");
  return 1 + k * (k < 0 ? 0.12 : 0.08);
}

const bodyOf = (look) => (look?.gender === "female" ? "female" : "male");

// ------------------------------------------------------------------ loading
const models = {}, loading = {};
const listeners = new Set();

export function loadDrawnColonist(gender = "male") {
  const kind = bodyOf({ gender });
  loading[kind] ||= new GLTFLoader().loadAsync(MODEL_URLS[kind])
    .then((gltf) => useDrawnColonistModel(gltf.scene, kind))
    .catch((err) => { console.warn(`The drawn colonist (${kind}) didn't load, so the classic figure stays.`, err); return null; });
  return loading[kind];
}

export function useDrawnColonistModel(scene, gender = "male") {
  const kind = bodyOf({ gender });
  models[kind] = prepare(scene);
  for (const fn of listeners) { try { fn(kind); } catch (err) { console.warn(err); } }
  return models[kind];
}

export function onDrawnColonistReady(fn) {
  if (Object.keys(models).length) fn();
  listeners.add(fn);
}

function piecesFor(look) {
  const riding = look.boots === "riding", trail = look.trousers === "trail";
  return [look.top === "work-vest" && "Vest", look.top === "overshirt" && "Overshirt", look.cosmetic === "hat" && "Hat",
    look.cosmetic === "scarf" && "Scarf", look.trousers === "patched" && "Patches", trail && "Cargo",
    trail && !riding && "Turnups", riding && "Riding"].filter(Boolean);
}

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

export function colonistKind(look = {}, ready = !!models[bodyOf(look)], choice = addressChoice()) {
  if (!ready || choice === "classic") return "classic";
  if (choice === "drawn") return "drawn";
  return drawnFits(look) ? "drawn" : "classic";
}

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
      const angle = Math.atan(flat.z / flat.x);
      const twist = (a) => new THREE.Quaternion().setFromAxisAngle(down, -a);
      hand = twist(angle).multiply(wrist).multiply(straight);
      forearm = twist(angle / 2).multiply(straight);
    }
    armFix[`UpperArm_${s}`] = lower;
    armFix[`Forearm_${s}`] = forearm;
    armFix[`Hand_${s}`] = hand;
  }
  const armShift = {};
  scene.traverse((o) => {
    const s = o.isBone && o.name.match(/^UpperArm_([LR])$/)?.[1];
    if (!s) return;
    const toLocal = new THREE.Matrix3().setFromMatrix4(o.parent.matrixWorld.clone().invert());
    armShift[s] = new THREE.Vector3(s === "L" ? 1 : -1, 0, 0).applyMatrix3(toLocal);
  });
  const face = notes.face_far?.length === 13 ? notes.face_far : null;
  let skinGeo = null, skinFar = null, skinCloseInk = null, eyeX = 1.5, lip;
  const hairInk = new WeakMap();
  const pendingHairGeos = [];
  const clothInk = new WeakMap();
  const CLOTH_APPLIQUE = new Set(["Front", "Vest", "Cargo", "Patches"]);
  const CLOTH_GARMENT = new Set(["Shirt", "Overshirt", "Trousers"]);
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (o.material.name === "Skin") {
      skinGeo = o.geometry;
      skinFar = roundedFace(o.geometry, face);
    }
    if (o.material.name === "Hair") {
      const hName = o.parent?.name?.startsWith("Hair_") || o.parent?.name?.startsWith("Beard_") ? o.parent.name : o.name;
      pendingHairGeos.push({
        geo: o.geometry,
        isBeard: hName.startsWith("Beard_"),
        textured: /Hair_(curly|long-curly|coils|braid)$/.test(hName),
      });
    }
    const gOwner = o.parent?.name && (CLOTH_APPLIQUE.has(o.parent.name) || CLOTH_GARMENT.has(o.parent.name)) ? o.parent.name : o.name;
    if (!clothInk.has(o.geometry) && o.material.name !== "Brass") {
      if (CLOTH_APPLIQUE.has(gOwner)) clothInk.set(o.geometry, smoothHairInk(o.geometry, 0.52, 0.42));
      else if (CLOTH_GARMENT.has(gOwner)) clothInk.set(o.geometry, smoothHairInk(o.geometry, 0.92, 0.58));
    }
    if (o.material.name === "Sclera") {
      const p = o.geometry.attributes.position;
      let inner = Infinity, outer = -Infinity;
      for (let i = 0; i < p.count; i++) {
        const x = Math.abs(p.getX(i));
        inner = Math.min(inner, x);
        outer = Math.max(outer, x);
      }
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
  if (skinGeo && skinFar) {
    skinCloseInk = closeInkSkin(skinGeo, skinFar, eyeY, mouth, eyeX);
  }
  const skinHeadGrid = buildSkinHeadGrid(skinCloseInk || skinGeo, eyeY);
  for (const { geo, isBeard, textured } of pendingHairGeos) {
    if (hairInk.has(geo)) continue;
    if (isBeard) hairInk.set(geo, smoothHairInk(geo, 1.05, 0.84));
    else hairInk.set(geo, smoothHairLockInk(geo, skinCloseInk || skinGeo, skinHeadGrid, eyeY, textured ? 0.34 : 0.50, textured ? 0.26 : 0.44));
  }
  const pieces = new Set();
  scene.traverse((o) => { if (PIECES.includes(o.name)) pieces.add(o.name); });
  const features = mouth ? faceFeatures(scene, eyeX, eyeY, lip) : null;
  return { scene, restWorld, restPos, parentWorld, order, armFix, skinFar, skinCloseInk, hairInk, clothInk, armShift,
    shoulderShift: notes.shoulder_shift || 0, eyeY, faceFrame, features, pieces };
}

let featureCount = 0;
const DEG = Math.PI / 180;
const LID_FROM = -60 * DEG, LID_STEP = 5 * DEG;

function faceFeatures(scene, eyeX, eyeY, lipBox) {
  const mouthY = lipBox.getCenter(new THREE.Vector3()).y;
  const eye = new Map();
  let skin = null, skinGeometry = null, lipGeometry = null;
  let irisMinX = Infinity, irisMaxX = -Infinity, irisMinY = Infinity, irisMaxY = -Infinity;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const name = o.material.name;
    if (name === "Skin") { skinGeometry = o.geometry; skin = o.geometry.attributes.position; }
    if (name === "Lips") lipGeometry = o.geometry;
    if (name === "Iris") {
      const ip = o.geometry.attributes.position;
      for (let i = 0; i < ip.count; i++) {
        const ix = ip.getX(i), iy = ip.getY(i);
        if (ix <= 0) continue;
        irisMinX = Math.min(irisMinX, ix); irisMaxX = Math.max(irisMaxX, ix);
        irisMinY = Math.min(irisMinY, iy); irisMaxY = Math.max(irisMaxY, iy);
      }
    }
    if (!["Sclera", "Iris", "Pupil"].includes(name)) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      if (p.getX(i) <= 0) continue;
      const v = new THREE.Vector3().fromBufferAttribute(p, i);
      eye.set(`${v.x},${v.y},${v.z}`, v);
    }
  });
  if (!skin || !eye.size) return null;
  const points = [...eye.values()];
  const c = points.reduce((a, v) => a.add(v), new THREE.Vector3()).divideScalar(points.length);
  const radii = points.map((v) => v.distanceTo(c)).sort((a, b) => a - b);
  const R = radii[radii.length >> 1];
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
  const target = new THREE.Vector2(eyeX * 1.12, eyeY - 0.45 * (eyeY - mouthY));
  let apex = null;
  for (let i = 0; i < skin.count; i++) {
    const x = skin.getX(i), y = skin.getY(i), z = skin.getZ(i);
    if (x <= 0 || Math.hypot(x - target.x, y - target.y) > 0.4) continue;
    if (!apex || z > apex[2]) apex = [x, y, z];
  }
  const irisBox = Number.isFinite(irisMinX)
    ? [(irisMinX + irisMaxX) / 2, (irisMinY + irisMaxY) / 2, Math.max(irisMaxX - irisMinX, irisMaxY - irisMinY) / 2]
    : [eyeX, eyeY, 0.38];
  return {
    id: ++featureCount, eye: [c.x, c.y, c.z, R], iris: irisBox, lidUp: up, lidLow: low,
    lidAz: [LID_FROM, LID_STEP, inner], lidCorner: [outer, up[end], low[end]],
    cheek: apex ? [...apex, 0.36 * (eyeY - mouthY)] : [target.x, target.y, c.z, 0.36 * (eyeY - mouthY)],
    ...lipShape(skinGeometry, lipGeometry),
  };
}

const LIP_UPPER = 0.62;
function lipShape(geometry, strip) {
  const pos = geometry.attributes.position, index = geometry.index, sp = strip.attributes.position;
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
    return TOP - (roll + 1) * STEP > line - 1.5 ? line - (TOP - (roll + 1) * STEP) : 0.36;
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

const FACE = [67.6, 0.8, 3.26, 5.48, 4.12, 2.37, 2.80, 1.18, 1.84, 63.1, 64.6, -1.24, 1.24];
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


function buildSkinHeadGrid(skinGeo, eyeY) {
  if (!skinGeo?.attributes?.position) return null;
  const pos = skinGeo.attributes.position, CELL = 0.50, buckets = new Map();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    if (y < eyeY - 3.6) continue;
    const key = `${Math.floor(pos.getX(i) / CELL)},${Math.floor(y / CELL)},${Math.floor(pos.getZ(i) / CELL)}`;
    let b = buckets.get(key);
    if (!b) { b = []; buckets.set(key, b); }
    b.push(i);
  }
  return { CELL, buckets };
}

/** Bilateral lock-preserving hair ink normals + scalp-hairline root de-inking:
 *  - Smooths polygon facets within individual locks while keeping major overlapping lock edges crisp.
 *  - Aligns feathered scalp-root normals with the adjacent forehead/temple skin so ink.js
 *    never draws a continuous dark snap-on helmet border across the scalp hairline. */
function smoothHairLockInk(geo, skinInkGeo, skinGrid, eyeY, radius = 0.50, smoothWeight = 0.44) {
  const ink = new THREE.BufferGeometry();
  ink.setIndex(geo.index);
  for (const [k, a] of Object.entries(geo.attributes)) ink.setAttribute(k, k === "normal" ? a.clone() : a);
  ink.morphAttributes = geo.morphAttributes;
  ink.morphTargetsRelative = geo.morphTargetsRelative;
  for (const g of geo.groups) ink.addGroup(g.start, g.count, g.materialIndex);
  const pos = ink.attributes.position, nor = ink.attributes.normal;
  if (!pos || !nor || pos.count < 12) return ink;
  const ss = THREE.MathUtils.smoothstep;
  const CELL = Math.max(0.24, radius * 0.9), R2 = radius * radius;
  const buckets = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.floor(pos.getX(i) / CELL)},${Math.floor(pos.getY(i) / CELL)},${Math.floor(pos.getZ(i) / CELL)}`;
    let b = buckets.get(key);
    if (!b) { b = []; buckets.set(key, b); }
    b.push(i);
  }
  const sPos = skinInkGeo?.attributes?.position, sNor = skinInkGeo?.attributes?.normal;
  const out = new Float32Array(nor.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx0 = nor.getX(i), ny0 = nor.getY(i), nz0 = nor.getZ(i);
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
    let sx = 0, sy = 0, sz = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const b = buckets.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!b) continue;
          for (let k = 0; k < b.length; k++) {
            const j = b[k];
            const d2 = (pos.getX(j) - x) ** 2 + (pos.getY(j) - y) ** 2 + (pos.getZ(j) - z) ** 2;
            if (d2 > R2) continue;
            const dot0 = nx0 * nor.getX(j) + ny0 * nor.getY(j) + nz0 * nor.getZ(j);
            const w = (1 - d2 / R2) * (0.06 + 0.94 * ss(dot0, 0.22, 0.72));
            sx += nor.getX(j) * w; sy += nor.getY(j) * w; sz += nor.getZ(j) * w;
          }
        }
      }
    }
    const len = Math.hypot(sx, sy, sz) || 1;
    sx /= len; sy /= len; sz /= len;
    const kw = 1 - smoothWeight;
    let mx = nx0 * kw + sx * smoothWeight, my = ny0 * kw + sy * smoothWeight, mz = nz0 * kw + sz * smoothWeight;
    let mlen = Math.hypot(mx, my, mz) || 1;
    mx /= mlen; my /= mlen; mz /= mlen;

    if (skinGrid && sPos && sNor && y > eyeY - 2.0 && z > -1.1) {
      const sc = skinGrid.CELL;
      const gx = Math.floor(x / sc), gy = Math.floor(y / sc), gz = Math.floor(z / sc);
      let bestD2 = 0.062, bestJ = -1;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (let dz = -1; dz <= 1; dz++) {
            const sb = skinGrid.buckets.get(`${gx + dx},${gy + dy},${gz + dz}`);
            if (!sb) continue;
            for (let k = 0; k < sb.length; k++) {
              const j = sb[k];
              const d2 = (sPos.getX(j) - x) ** 2 + (sPos.getY(j) - y) ** 2 + (sPos.getZ(j) - z) ** 2;
              if (d2 < bestD2) { bestD2 = d2; bestJ = j; }
            }
          }
        }
      }
      if (bestJ >= 0) {
        const dSkin = Math.sqrt(bestD2);
        const rootW = (1 - ss(dSkin, 0.12, 0.25)) * ss(z, -1.1, 0.15) * 0.95;
        if (rootW > 0.001) {
          mx = mx * (1 - rootW) + sNor.getX(bestJ) * rootW;
          my = my * (1 - rootW) + sNor.getY(bestJ) * rootW;
          mz = mz * (1 - rootW) + sNor.getZ(bestJ) * rootW;
          mlen = Math.hypot(mx, my, mz) || 1;
          mx /= mlen; my /= mlen; mz /= mlen;
        }
      }
    }
    out[i * 3] = mx; out[i * 3 + 1] = my; out[i * 3 + 2] = mz;
  }
  for (let i = 0; i < pos.count; i++) nor.setXYZ(i, out[i * 3], out[i * 3 + 1], out[i * 3 + 2]);
  return ink;
}

/** Smooths micro-creases between adjacent hair locks for the ink pass so outer silhouettes
 *  and major overlapping locks stay crisp without heavy dark trenches between every sub-lock. */
function smoothHairInk(geo, radius = 0.80, smoothWeight = 0.56) {
  const ink = new THREE.BufferGeometry();
  ink.setIndex(geo.index);
  for (const [k, a] of Object.entries(geo.attributes)) ink.setAttribute(k, k === "normal" ? a.clone() : a);
  ink.morphAttributes = geo.morphAttributes;
  ink.morphTargetsRelative = geo.morphTargetsRelative;
  for (const g of geo.groups) ink.addGroup(g.start, g.count, g.materialIndex);
  const pos = ink.attributes.position, nor = ink.attributes.normal;
  if (!pos || !nor || pos.count < 12) return ink;
  const CELL = Math.max(0.25, radius * 0.9), R2 = radius * radius;
  const buckets = new Map();
  for (let i = 0; i < pos.count; i++) {
    const key = `${Math.floor(pos.getX(i) / CELL)},${Math.floor(pos.getY(i) / CELL)},${Math.floor(pos.getZ(i) / CELL)}`;
    let b = buckets.get(key);
    if (!b) { b = []; buckets.set(key, b); }
    b.push(i);
  }
  const out = new Float32Array(nor.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const nx0 = nor.getX(i), ny0 = nor.getY(i), nz0 = nor.getZ(i);
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL), cz = Math.floor(z / CELL);
    let sx = 0, sy = 0, sz = 0;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const b = buckets.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!b) continue;
          for (let k = 0; k < b.length; k++) {
            const j = b[k];
            const d2 = (pos.getX(j) - x) ** 2 + (pos.getY(j) - y) ** 2 + (pos.getZ(j) - z) ** 2;
            if (d2 > R2) continue;
            const dot0 = nx0 * nor.getX(j) + ny0 * nor.getY(j) + nz0 * nor.getZ(j);
            const w = (1 - d2 / R2) * Math.max(0, 0.28 + 0.72 * dot0);
            sx += nor.getX(j) * w; sy += nor.getY(j) * w; sz += nor.getZ(j) * w;
          }
        }
      }
    }
    const len = Math.hypot(sx, sy, sz) || 1;
    sx /= len; sy /= len; sz /= len;
    const kw = 1 - smoothWeight; const mx = nx0 * kw + sx * smoothWeight, my = ny0 * kw + sy * smoothWeight, mz = nz0 * kw + sz * smoothWeight;
    const mlen = Math.hypot(mx, my, mz) || 1;
    out[i * 3] = mx / mlen; out[i * 3 + 1] = my / mlen; out[i * 3 + 2] = mz / mlen;
  }
  for (let i = 0; i < pos.count; i++) nor.setXYZ(i, out[i * 3], out[i * 3 + 1], out[i * 3 + 2]);
  return ink;
}

/** Close-up ink geometry: keeps full sculpted face shading in the color pass while preventing
 *  stray crease ink specks around the mouth/philtrum/nostrils and lightening interior finger ink. */
function closeInkSkin(geo, farGeo, eyeY, mouth, eyeX = 1.3) {
  const close = new THREE.BufferGeometry();
  close.setIndex(geo.index);
  for (const [k, a] of Object.entries(geo.attributes)) close.setAttribute(k, k === "normal" ? a.clone() : a);
  close.morphAttributes = geo.morphAttributes;
  close.morphTargetsRelative = geo.morphTargetsRelative;
  for (const g of geo.groups) close.addGroup(g.start, g.count, g.materialIndex);

  const pos = close.attributes.position, nor = close.attributes.normal, farNor = farGeo.attributes.normal;
  const n = new THREE.Vector3(), fn = new THREE.Vector3();
  const ss = THREE.MathUtils.smoothstep;
  const my = mouth ? mouth.y : eyeY - 2.6;
  const mz = mouth ? mouth.z : 4.2;

  const handCenters = { L: new THREE.Vector3(), R: new THREE.Vector3() };
  const handCounts = { L: 0, R: 0 };
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (Math.abs(x) > 9.0 && y < 44.0) {
      const s = x > 0 ? "L" : "R";
      handCenters[s].x += x; handCenters[s].y += y; handCenters[s].z += z;
      handCounts[s]++;
    }
  }
  for (const s of ["L", "R"]) if (handCounts[s]) handCenters[s].divideScalar(handCounts[s]);

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const dxm = Math.abs(x) / 1.35;
    const dym = (y - my) / 1.45;
    const mouthMask = (1 - ss(Math.hypot(dxm, dym), 0.55, 1.30)) * ss(z, mz - 1.8, mz - 0.5);
    const noseCreaseMask = (1 - ss(Math.hypot(Math.abs(x) / 1.15, (y - (my + 1.15)) / 0.85), 0.45, 1.15)) * ss(z, mz - 1.5, mz - 0.3) * 0.58;
    const lidCreaseMask = (1 - ss(Math.hypot((Math.abs(x) - eyeX) / 1.08, (y - eyeY) / 0.76), 0.72, 1.28)) * ss(z, mz - 3.0, mz - 1.5);
    const faceSmooth = Math.max(mouthMask * 0.88, noseCreaseMask, lidCreaseMask);
    if (faceSmooth > 0) {
      n.set(nor.getX(i), nor.getY(i), nor.getZ(i));
      fn.set(farNor.getX(i), farNor.getY(i), farNor.getZ(i));
      n.lerp(fn, faceSmooth).normalize();
      nor.setXYZ(i, n.x, n.y, n.z);
      continue;
    }
    if (Math.abs(x) > 9.0 && y < 43.0) {
      const s = x > 0 ? "L" : "R";
      if (handCounts[s]) {
        const hc = handCenters[s];
        fn.set((x - hc.x) / 2.2, (y - (hc.y + 1.5)) / 4.5, (z - hc.z) / 2.4).normalize();
        n.set(nor.getX(i), nor.getY(i), nor.getZ(i)).lerp(fn, 0.70).normalize();
        nor.setXYZ(i, n.x, n.y, n.z);
      }
    }
  }
  return close;
}

function darker(tint, amount) {
  return new THREE.Color(tint).multiplyScalar(amount).getStyle();
}

function lipsFor(skin) {
  return "#" + new THREE.Color(darker(skin, 0.60)).lerp(new THREE.Color("#733b2e"), 0.28).getHexString();
}

function clearSlot(group) {
  group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  group.clear();
}

export function makeDrawnColonist(look) {
  const gender = bodyOf(look), src = models[gender];
  if (!src) throw new Error(`The drawn colonist (${gender}) hasn't loaded yet.`);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const figure = cloneSkinned(src.scene); body.add(figure);
  const R = { root, body, look: null, kind: "drawn", gender, eyeY: src.eyeY, naturalLipTint: [0.86, 0.58, 0.56, 0.34] };
  const bones = {}, meshes = [], hair = {}, beards = {}, glasses = {}, pieces = {};
  figure.traverse((o) => {
    if (o.isBone) bones[o.name] ||= o;
    if (o.isMesh) {
      o.morphTargetInfluences?.fill(0);
      const top = o.parent?.name?.startsWith("Hair_") ? o.parent : o.name.startsWith("Hair_") ? o : null;
      if (top) (hair[top.name.slice(5)] ||= []).push(o);
      const beardTop = o.parent?.name?.startsWith("Beard_") ? o.parent : o.name.startsWith("Beard_") ? o : null;
      if (beardTop) (beards[beardTop.name.slice(6)] ||= []).push(o);
      const glassTop = o.parent?.name?.startsWith("Glasses_") ? o.parent : o.name.startsWith("Glasses_") ? o : null;
      if (glassTop) (glasses[glassTop.name.slice(8)] ||= []).push(o);
      const piece = PIECES.includes(o.parent?.name) ? o.parent.name : PIECES.includes(o.name) ? o.name : null;
      if (piece) (pieces[piece] ||= []).push(o);

      const isGlass = !!glassTop;
      o.userData.part = o.material.name;
      o.frustumCulled = false;
      o.castShadow = !FACE_PARTS.has(o.userData.part) && !isGlass;
      o.receiveShadow = !FACE_PARTS.has(o.userData.part) && o.userData.part !== "Hair" && !isGlass;
      o.userData.noInk = FACE_PARTS.has(o.userData.part) || o.userData.part === "Stubble" || isGlass || (o.userData.part === "Undershirt" && o.parent?.name === "Front");
      if (o.userData.part === "Hair" && src.hairInk?.has(o.geometry)) o.inkGeometry = src.hairInk.get(o.geometry);
      else if (src.clothInk?.has(o.geometry)) o.inkGeometry = src.clothInk.get(o.geometry);
      meshes.push(o);
    }
  });
  bones.Hand_L.scale.setScalar(HAND_SCALE);
  bones.Hand_R.scale.setScalar(HAND_SCALE);
  const armRest = { L: bones.UpperArm_L.position.clone(), R: bones.UpperArm_R.position.clone() };
  const skin = meshes.find((m) => m.userData.part === "Skin"), skinNear = skin?.geometry;
  if (skin && src.skinCloseInk) skin.inkGeometry = src.skinCloseInk;
  let skinPaint, smallSkinPaint;
  let spread = 0;

  const P = src.restPos;
  const boot = bodyOf(look) === "female" ? [-2.61, -1.95, 6.86] : [-2.83, -2.77, 7.38];
  const { pivot: torso, chestPivot, chestUpper } = makeStrideTorso(body, P.Spine, P.Chest);
  R.chestPivot = chestPivot;
  R.pelvisRot = new THREE.Euler();
  R.pelvisHalfWidth = Math.abs(P.Thigh_L.x - P.Hips.x);
  const spineRiseY = P.Spine.y - P.Hips.y;
  const joint = (parent, position) => {
    const o = new THREE.Object3D(); o.position.copy(position); parent.add(o); return o;
  };
  R.clavicles = []; R.shoulderMounts = []; R.shoulders = []; R.elbows = []; R.hands = []; R.hips = []; R.knees = [];
  R.strideLegs = [];
  for (const s of ["R", "L"]) {
    const clav = joint(chestUpper, P[`Shoulder_${s}`]);
    const clavUn = joint(clav, P[`Shoulder_${s}`].clone().negate());
    const mount = joint(clavUn, P[`UpperArm_${s}`]);
    const shoulder = joint(mount, new THREE.Vector3());
    const elbow = joint(shoulder, new THREE.Vector3(0, -P[`UpperArm_${s}`].distanceTo(P[`Forearm_${s}`]), 0));
    const hand = joint(elbow, new THREE.Vector3(0, -P[`Forearm_${s}`].distanceTo(P[`Hand_${s}`]), 0));
    R.clavicles.push(clav); R.shoulderMounts.push(mount); R.shoulders.push(shoulder); R.elbows.push(elbow); R.hands.push(hand);
    const hip = joint(joint(body, P[`Thigh_${s}`]), new THREE.Vector3());
    R.hips.push(hip);
    R.knees.push(joint(hip, new THREE.Vector3(0, -P[`Thigh_${s}`].distanceTo(P[`Shin_${s}`]), 0)));
    R.strideLegs.push(strideLeg(P[`Thigh_${s}`], P[`Shin_${s}`], P[`Foot_${s}`], ...boot));
  }
  R.head = joint(chestUpper, P.Head);
  R.toolSlot = new THREE.Group();
  R.toolSlot.position.y = R.hands[1].position.y - GRIP * HAND_SCALE;
  R.elbows[1].add(R.toolSlot);
  R.fruit = M.makeFruit(3.2);
  R.fruit.position.y = R.toolSlot.position.y - 0.9;
  R.elbows[1].add(R.fruit);
  R.fruit.visible = false;
  R.faceDetail = meshes.filter((m) => FACE_PARTS.has(m.userData.part));
  const gripping = meshes.filter((m) => m.morphTargetDictionary && "grip_L" in m.morphTargetDictionary);
  const blinking = meshes.filter((m) => m.morphTargetDictionary && "blink" in m.morphTargetDictionary);
  const gazing = meshes.filter((m) => m.morphTargetDictionary && "gaze_x" in m.morphTargetDictionary);
  const expressive = meshes.filter((m) => m.morphTargetDictionary && "expr_smile" in m.morphTargetDictionary);

  const turn = {}, current = {};
  for (const name of src.order) { turn[name] = new THREE.Quaternion(); current[name] = new THREE.Quaternion(); }
  const still = new THREE.Quaternion(), qa = new THREE.Quaternion(), qb = new THREE.Quaternion(), qc = new THREE.Quaternion();
  const chestWorldQ = new THREE.Quaternion(), clavWorldQ = new THREE.Quaternion();
  const sides = [["R", 0], ["L", 1]];
  const pose = (walkBlend, hasAct) => {
    if (hasAct) turn.Hips.copy(still);
    else turn.Hips.setFromEuler(R.pelvisRot);
    // Keep Spine proxy pivot aligned with rotated Hips->Spine joint so proxy & bone chains stay exact
    const pRoll = hasAct ? 0 : R.pelvisRot.z;
    torso.position.set(P.Spine.x - spineRiseY * Math.sin(pRoll), P.Spine.y * Math.cos(pRoll) + P.Hips.y * (1 - Math.cos(pRoll)), P.Spine.z);

    const spineQ = torso.quaternion;
    turn.Spine.copy(spineQ);
    chestWorldQ.copy(spineQ).multiply(chestPivot.quaternion);
    turn.Chest.copy(chestWorldQ);

    for (const [s, i] of sides) {
      clavWorldQ.copy(chestWorldQ).multiply(R.clavicles[i].quaternion);
      turn[`Shoulder_${s}`].copy(clavWorldQ);
      const sh = R.shoulders[i].quaternion, el = R.elbows[i].quaternion;
      turn[`UpperArm_${s}`].copy(clavWorldQ).multiply(sh).multiply(src.armFix[`UpperArm_${s}`]);
      turn[`Forearm_${s}`].copy(clavWorldQ).multiply(sh).multiply(el).multiply(src.armFix[`Forearm_${s}`]);
      turn[`Hand_${s}`].copy(clavWorldQ).multiply(sh).multiply(el).multiply(R.hands[i].quaternion).multiply(src.armFix[`Hand_${s}`]);
      turn[`Thigh_${s}`].copy(R.hips[i].quaternion);
      turn[`Shin_${s}`].copy(R.hips[i].quaternion).multiply(R.knees[i].quaternion);
      const foot = turn[`Foot_${s}`];
      qb.setFromAxisAngle(axisX, R.strideLegs[i].toe);
      qc.copy(turn[`Shin_${s}`]).slerp(still, FOOT_LEVEL);
      foot.copy(qc).slerp(qb, hasAct ? 0 : walkBlend);
    }
    turn.Head.copy(chestWorldQ).multiply(R.head.quaternion);
    turn.Neck.copy(chestWorldQ).multiply(qa.copy(still).slerp(R.head.quaternion, 0.38));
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
    const jacket = L.jacket || "#c9764a", skinTint = L.skin || "#e0b08a", tint = L.hair || "#5a3a26";
    const stubble = "#" + new THREE.Color(skinTint).lerp(new THREE.Color(tint), 0.65).getHexString();
    const vest = L.top === "work-vest", riding = L.boots === "riding";
    const colours = {
      ...FIXED, Skin: skinTint, Shirt: jacket, Trim: darker(jacket, 0.84), Hair: tint, Stubble: stubble, Iris: L.iris || "#6a4a30",
      Sleeves: vest ? SHIRT : jacket, Collar: vest ? SHIRT : jacket, Cuff: darker(vest ? SHIRT : jacket, vest ? 0.86 : 0.84),
      Brows: darker(tint === "#e8dcc2" ? skinTint : tint, 0.74), Lips: lipsFor(skinTint),
      Trousers: TROUSERS[L.trousers] || TROUSERS.work, Boots: riding ? "#57412f" : "#6b4a32",
      BootCuff: darker(riding ? "#57412f" : "#6b4a32", 0.78),
      Cargo: darker(TROUSERS[L.trousers] || TROUSERS.work, 0.86), Turnup: darker(TROUSERS[L.trousers] || TROUSERS.work, 0.86),
    };
    const face = faceOption(L);
    const freckleLvl = L.freckles === "sunkissed" ? 2 : L.freckles === "cheeks" ? 1 : 0;
    const linesLvl = L.lines === "seasoned" ? 2 : L.lines === "laugh" ? 1 : 0;
    const skinDetail = (freckleLvl || linesLvl) ? [freckleLvl, linesLvl] : null;
    const expr = L.expression || "calm";
    const smallSmile = expr === "bright" ? 1.0 : expr === "warm" ? 0.6 : expr === "wry" ? 0.45 : expr === "focused" ? -0.25 : 0;
    const smallFrame = src.faceFrame ? [...src.faceFrame.slice(0, 5), 0, 0, smallSmile] : null;
    skinPaint = colonistPaint("Skin", skinTint, src.faceFrame, face, false, src.features, skinDetail);
    smallSkinPaint = colonistPaint("Skin", skinTint, smallFrame, face, true, src.features);
    for (const m of meshes) m.material = m.userData.part === "Skin" ? (R.inkDetail === false ? smallSkinPaint : skinPaint)
      : colonistPaint(m.userData.part, colours[m.userData.part] || jacket, src.faceFrame, face, false, src.features);
    for (const [name, parts] of Object.entries(hair)) for (const m of parts) m.visible = name === style;
    const beardChoice = L.gender === "female" ? "none" : (L.facial_hair || "none");
    for (const [name, parts] of Object.entries(beards)) for (const m of parts) m.visible = name === beardChoice;
    const glassChoice = L.glasses || "none";
    for (const [name, parts] of Object.entries(glasses)) for (const m of parts) m.visible = name === glassChoice;
    const worn = [...piecesFor(L), !riding && "Laces", L.top !== "overshirt" && "Front"];
    for (const [name, parts] of Object.entries(pieces)) for (const m of parts) m.visible = worn.includes(name);
    for (const m of meshes) {
      const shapes = m.morphTargetDictionary;
      if (!shapes) continue;
      for (const k of SLIDERS) if (k in shapes) m.morphTargetInfluences[shapes[k]] = slider(L, k);
      for (const [k, i] of Object.entries(shapes)) if (k.startsWith("brows_")) m.morphTargetInfluences[i] = k === `brows_${L.brows}` ? 1 : 0;
      for (const k of ["hat", "scarf"]) if (k in shapes) m.morphTargetInfluences[shapes[k]] = L.cosmetic === k ? 1 : 0;
      if ("riding" in shapes) m.morphTargetInfluences[shapes.riding] = riding ? 1 : 0;
    }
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

  R.setInkDetail = (on) => {
    if (R.inkDetail === on) return;
    R.inkDetail = on;
    if (skin) {
      skin.material = on ? skinPaint : smallSkinPaint;
      if (src.skinFar) {
        skin.geometry = on ? skinNear : src.skinFar;
        skin.inkGeometry = on ? (src.skinCloseInk || skinNear) : src.skinFar;
      }
    }
  };

  const q = new THREE.Quaternion(), down = new THREE.Vector3(0, -1, 0), v = new THREE.Vector3();
  const axisX = new THREE.Vector3(1, 0, 0);
  let travel = 0, reactSmile = 0, reactFocus = 0, prevMoving = false, stopNod = 0, stopVel = 0, gazeFollowX = 0, gazeFollowY = 0;
  const EXPR_BASE = {
    calm:    [0, 0, 0],
    warm:    [0.68, 0, 0],
    bright:  [1.0, 0, 0],
    focused: [0, 0.90, 0],
    wry:     [0, 0, 0.95],
  };

  function naturalBlink(t) {
    if (t <= 0) return 0;
    // Organic ~4.2s blink rhythm with an occasional quick double-blink every 4th cycle
    const period = 4.25;
    const cycle = Math.floor(t / period);
    const jitter = 0.38 * Math.sin(cycle * 2.17 + 0.9);
    const local = t - cycle * period - (2.1 + jitter);
    const pulse = (dt) => {
      if (dt < 0 || dt > 0.17) return 0;
      const u = dt < 0.065 ? dt / 0.065 : 1 - (dt - 0.065) / 0.105;
      return Math.sin(u * Math.PI * 0.5) ** 1.3;
    };
    let b = pulse(local);
    if (cycle % 4 === 2) b = Math.max(b, pulse(local - 0.25) * 0.92);
    return b;
  }

  function naturalGaze(t) {
    if (t <= 0) return [0, 0];
    // Stepped-hold human saccades: holds steady gaze most of the time, briefly glances aside, then returns
    const slot = Math.floor(t / 2.9);
    const u = (t % 2.9) / 2.9;
    const active = THREE.MathUtils.smoothstep(u, 0.08, 0.16) * (1 - THREE.MathUtils.smoothstep(u, 0.62, 0.72));
    const patterns = [[0, 0], [0.52, 0.14], [0, 0], [-0.46, 0.10], [0, -0.18], [0.34, 0.20], [0, 0]];
    const [gx, gy] = patterns[slot % patterns.length];
    return [gx * active, gy * active];
  }

  R.animate = (s, scale = 1) => {
    const movingNow = !!s.moving;
    const t = s.time || 0, act = s.act;
    if (t === 0 && !movingNow) {
      stopNod = 0; stopVel = 0;
    } else {
      if (prevMoving && !movingNow && !act && travel > 0.25) stopVel += 0.016 * travel;
      stopVel = (stopVel - stopNod * 0.22) * 0.76;
      stopNod = Math.max(-0.02, Math.min(0.055, stopNod + stopVel));
      if (movingNow || act) { stopNod *= 0.7; stopVel *= 0.5; }
    }
    prevMoving = movingNow;
    travel += ((movingNow ? 1 : 0) - travel) * 0.22;
    const [rawGx, rawGy] = s.gaze || (s.noBlink ? [0, 0] : naturalGaze(t));
    if (t === 0) { gazeFollowX = 0; gazeFollowY = 0; }
    else { gazeFollowX += (rawGx - gazeFollowX) * 0.10; gazeFollowY += (rawGy - gazeFollowY) * 0.10; }
    const strideState = (stopNod || t > 0) ? { ...s, stopNod, idleGaze: [gazeFollowX, gazeFollowY] } : s;
    const walking = poseStride(R, torso, strideState, travel, spread, scale);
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
    const runCurl = (!act && s.slow === false) ? 0.42 * travel : (!act ? 0.08 * travel : 0);
    const emptyFinger = runCurl + ((!act && t > 0) ? (0.032 + 0.036 * (R.breath01 || 0)) * (1 - travel) : 0);
    const grip = R.toolSlot.visible ? 1 : R.fruit.visible ? 0.55 : emptyFinger;
    for (const m of gripping) {
      m.morphTargetInfluences[m.morphTargetDictionary.grip_L] = grip;
      m.morphTargetInfluences[m.morphTargetDictionary.grip_R] = emptyFinger;
    }

    // Resting demeanor + automatic reactive expressions during play (offer/wave -> smile; work -> focus)
    const [baseSmile, baseFocus, baseSmirk] = EXPR_BASE[R.look?.expression] || EXPR_BASE.calm;
    const wantSmile = (act === "offer" || act === "wave") ? 0.88 : 0;
    const wantFocus = (act === "scrub" || act === "gather" || act === "pump") ? 0.72 : 0;
    if (t === 0 && !act) { reactSmile = 0; reactFocus = 0; }
    else {
      reactSmile += (wantSmile - reactSmile) * 0.18;
      reactFocus += (wantFocus - reactFocus) * 0.18;
    }
    const smileW = Math.min(1, Math.max(baseSmile, reactSmile));
    const focusW = Math.min(1, Math.max(baseFocus * (1 - reactSmile * 0.8), reactFocus));
    const smirkW = baseSmirk * (1 - Math.max(reactSmile, reactFocus) * 0.85);
    for (const m of expressive) {
      const d = m.morphTargetDictionary, inf = m.morphTargetInfluences;
      inf[d.expr_smile] = smileW;
      inf[d.expr_focus] = focusW;
      inf[d.expr_smirk] = smirkW;
    }

    // Natural 3D eyelid blinking and subtle living iris/pupil glances
    const blinkW = s.blink !== undefined ? s.blink : (s.noBlink ? 0 : naturalBlink(t));
    for (const m of blinking) m.morphTargetInfluences[m.morphTargetDictionary.blink] = m.userData.part === "Skin" ? blinkW : blinkW * blinkW * blinkW;
    const [gx, gy] = s.gaze || (s.noBlink ? [0, 0] : naturalGaze(t));
    for (const m of gazing) {
      const d = m.morphTargetDictionary, inf = m.morphTargetInfluences;
      inf[d.gaze_x] = gx;
      if ("gaze_y" in d) inf[d.gaze_y] = gy;
    }

    pose(walking ? travel : 0, !!act);
  };

  R.dispose = () => {
    root.removeFromParent();
    clearSlot(R.toolSlot);
    R.fruit.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    for (const m of meshes) m.skeleton?.dispose();
  };

  R.setLook(look);
  R.animate({ moving: false, phase: 0, time: 0 });
  root.updateMatrixWorld(true);
  return R;
}

const PARTS = ["body", "hips", "knees", "shoulders", "elbows", "hands", "shoulderMounts", "head", "toolSlot", "fruit", "faceDetail"];

function releaseFigure(F) {
  if (F.dispose) return F.dispose();
  F.root.removeFromParent();
  F.root.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
}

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
    const tall = heightScale(W.look);
    root.scale.setScalar(tall);
    W.eyeY = (W.kind === "drawn" ? W.figure.eyeY : CLASSIC_EYE_Y) * tall;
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
