// The colonist modelled in Blender (art/colonist/scripts): one skinned figure, loaded once from
// static/art/colonist/colonist.glb, cloned for each person, coloured from their look and posed
// with the same moves as the classic figure (makeHuman in models3d.js).
//
// makeColonist() is what the game and the Me page use. It shows the drawn figure once the model
// has loaded and the look is one it can show; otherwise it shows the classic figure, so nobody
// ever sees a wrong outfit. Add ?colonist=classic to the address to see only the classic figure,
// or ?colonist=drawn to put everyone in the drawn one.
import * as THREE from "../vendor/three.min.js";
import { GLTFLoader } from "../vendor/loaders/GLTFLoader.js";
import { clone as cloneSkinned } from "../vendor/utils/SkeletonUtils.js";
import * as M from "./models3d.js";

const MODEL_URL = new URL("../../art/colonist/colonist.glb", import.meta.url).href;
const HAND_SCALE = 0.8;        // the base mesh's hands are big for a figure this size
const GRIP = 2.4;               // from the wrist to where a tool sits in the palm
const TROUSERS = { work: "#484f55", patched: "#555c54", trail: "#76634e" };
const FIXED = { Undershirt: "#efe3c8", Sclera: "#f2ece0", Iris: "#6a4a30", Pupil: "#1e1712",
  Brass: "#ae9571", Sole: "#372f26", Laces: "#ac9374" };
const FACE_PARTS = new Set(["Sclera", "Iris", "Pupil", "Brows", "Lips"]);
// the Me page's face sliders: each is a shape on the model, at full strength when the slider is at 100
const SLIDERS = ["face_width", "face_length", "jaw", "nose", "eyes", "brow_height"];
const FOOT_LEVEL = 0.7;         // how much the feet stay level while the shins swing and lean

// ------------------------------------------------------------------ loading
let model = null, loading = null;
const waiting = new Set();

/** Start loading the model (once). Resolves to the prepared model, or null if it failed. */
export function loadDrawnColonist() {
  loading ||= new GLTFLoader().loadAsync(MODEL_URL)
    .then((gltf) => useDrawnColonistModel(gltf.scene))
    .catch((err) => { console.warn("The drawn colonist didn't load, so the classic figure stays.", err); return null; });
  return loading;
}

/** Use a loaded glTF scene as the drawn colonist. The loader calls this; so do the tests. */
export function useDrawnColonistModel(scene) {
  model = prepare(scene);
  for (const fn of waiting) { try { fn(); } catch (err) { console.warn(err); } }
  waiting.clear();
  return model;
}

/** Run `fn` once the drawn colonist can be shown (now, if it already can). */
export function onDrawnColonistReady(fn) {
  if (model) fn(); else waiting.add(fn);
}

/** Looks the drawn figure can show as chosen. The rest keep the classic figure for now. */
export function drawnFits(look = {}) {
  return (look.gender || "male") === "male" && (look.style || "short") === "short"
    && !look.cosmetic && (look.top || "field-jacket") !== "work-vest";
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
export function colonistKind(look = {}, ready = !!model, choice = addressChoice()) {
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
  let skinFar = null;
  scene.traverse((o) => { if (o.isMesh && o.material.name === "Skin") skinFar = roundedFace(o.geometry); });
  return { scene, restWorld, restPos, parentWorld, order, armFix, skinFar };
}

// At game distance the face's small shapes (nose, eye sockets, cheeks) are a few pixels across,
// so the ink draws them as a grey scribble and the shadow breaks into specks. This copy of the
// skin shares everything but its normals, which are rounded off over the face like the classic
// figure's, so the face takes one clean shadow shape. The Me page keeps the modelled face.
const HEAD = { y: 65.5, z: 0.8, rx: 4.0, ry: 7.0, rz: 5.0 };   // the skull as an egg, in game units
function roundedFace(geo) {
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
    const ear = ss(Math.abs(x), 3.3, 3.9) * (1 - ss(z, 1.4, 2.2));
    const w = 0.85 * ss(y, 59.5, 61.5) * ss(z, -1.5, 1.5) * (1 - ear);
    if (w <= 0) continue;
    e.set(x / HEAD.rx ** 2, (y - HEAD.y) / HEAD.ry ** 2, (z - HEAD.z) / HEAD.rz ** 2).normalize();
    n.set(nor.getX(i), nor.getY(i), nor.getZ(i)).lerp(e, w).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  return far;
}

function darker(tint, amount) {
  return new THREE.Color(tint).multiplyScalar(amount).getStyle();
}

function lipsFor(skin) {
  return "#" + new THREE.Color(darker(skin, 0.84)).lerp(new THREE.Color("#b5523c"), 0.22).getHexString();
}

function clearSlot(group) {
  group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  group.clear();
}

// ------------------------------------------------------------------ the drawn figure
/** One drawn colonist, with the same parts and calls as makeHuman's figure. */
export function makeDrawnColonist(look) {
  const src = model;
  if (!src) throw new Error("The drawn colonist hasn't loaded yet.");
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const figure = cloneSkinned(src.scene); body.add(figure);
  const R = { root, body, look: null, kind: "drawn" };
  const bones = {}, meshes = [];
  figure.traverse((o) => {
    if (o.isBone) bones[o.name] ||= o;
    if (o.isMesh) {
      o.userData.part = o.material.name;
      o.frustumCulled = false;          // the skeleton moves the mesh away from its rest bounds
      o.castShadow = !FACE_PARTS.has(o.userData.part);
      o.receiveShadow = true;
      // the cream undershirt in the collar opening reads as a clerical collar at this size
      if (o.userData.part === "Undershirt") o.visible = false;
      meshes.push(o);
    }
  });
  bones.Hand_L.scale.setScalar(HAND_SCALE);
  bones.Hand_R.scale.setScalar(HAND_SCALE);

  // Joints to pose, laid out like the classic figure's: each turns about the figure's own axes
  // and carries the joints below it. pose() copies them onto the skeleton.
  const P = src.restPos, joint = (parent, position) => {
    const o = new THREE.Object3D(); o.position.copy(position); parent.add(o); return o;
  };
  R.shoulderMounts = []; R.shoulders = []; R.elbows = []; R.hands = []; R.hips = []; R.knees = [];
  for (const s of ["R", "L"]) {                  // index 0 is the figure's -x side, as in makeHuman
    const mount = joint(body, P[`UpperArm_${s}`]);
    const shoulder = joint(mount, new THREE.Vector3());
    const elbow = joint(shoulder, new THREE.Vector3(0, -P[`UpperArm_${s}`].distanceTo(P[`Forearm_${s}`]), 0));
    const hand = joint(elbow, new THREE.Vector3(0, -P[`Forearm_${s}`].distanceTo(P[`Hand_${s}`]), 0));
    R.shoulderMounts.push(mount); R.shoulders.push(shoulder); R.elbows.push(elbow); R.hands.push(hand);
    const hip = joint(joint(body, P[`Thigh_${s}`]), new THREE.Vector3());
    R.hips.push(hip);
    R.knees.push(joint(hip, new THREE.Vector3(0, -P[`Thigh_${s}`].distanceTo(P[`Shin_${s}`]), 0)));
  }
  R.head = joint(body, P.Head);
  R.toolSlot = new THREE.Group();
  R.toolSlot.position.y = R.hands[1].position.y - GRIP * HAND_SCALE;
  R.elbows[1].add(R.toolSlot);
  R.fruit = M.makeFruit(3.2);
  R.fruit.position.y = R.toolSlot.position.y - 0.9;
  R.elbows[1].add(R.fruit);
  R.fruit.visible = false;
  R.faceDetail = meshes.filter((m) => FACE_PARTS.has(m.userData.part));

  // ---- posing: each bone's turn, in the figure's frame, then into the skeleton's own terms
  const turn = {}, current = {};
  for (const name of src.order) { turn[name] = new THREE.Quaternion(); current[name] = new THREE.Quaternion(); }
  const still = new THREE.Quaternion(), qa = new THREE.Quaternion();
  const sides = [["R", 0], ["L", 1]];
  const pose = () => {
    for (const [s, i] of sides) {
      const sh = R.shoulders[i].quaternion, el = R.elbows[i].quaternion;
      turn[`UpperArm_${s}`].copy(sh).multiply(src.armFix[`UpperArm_${s}`]);
      turn[`Forearm_${s}`].copy(sh).multiply(el).multiply(src.armFix[`Forearm_${s}`]);
      turn[`Hand_${s}`].copy(sh).multiply(el).multiply(src.armFix[`Hand_${s}`]);
      turn[`Thigh_${s}`].copy(R.hips[i].quaternion);
      turn[`Shin_${s}`].copy(R.hips[i].quaternion).multiply(R.knees[i].quaternion);
      turn[`Foot_${s}`].copy(turn[`Shin_${s}`]).slerp(still, FOOT_LEVEL);
    }
    turn.Head.copy(R.head.quaternion);
    turn.Neck.copy(still).slerp(R.head.quaternion, 0.35);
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
    const jacket = L.jacket || "#c9764a", skin = L.skin || "#e0b08a", hair = L.hair || "#5a3a26";
    const colours = {
      ...FIXED, Skin: skin, Shirt: jacket, Trim: darker(jacket, 0.84), Hair: hair,
      Brows: darker(hair === "#e8dcc2" ? skin : hair, 0.59), Lips: lipsFor(skin),
      Trousers: TROUSERS[L.trousers] || TROUSERS.work, Boots: L.boots === "riding" ? "#57412f" : "#6b4a32",
    };
    for (const m of meshes) m.material = M.mat(colours[m.userData.part] || "#c9764a");
    for (const m of meshes) {
      const shapes = m.morphTargetDictionary;
      if (!shapes) continue;
      for (const k of SLIDERS) if (k in shapes) m.morphTargetInfluences[shapes[k]] = Math.max(-1, Math.min(1, ((L[k] ?? 50) - 50) / 50));
    }
  };

  R.setTool = (kind) => {
    if (R.toolKind === kind) return;
    R.toolKind = kind;
    clearSlot(R.toolSlot);
    const t = M.makeToolHead(kind, true);
    if (t) R.toolSlot.add(t);
  };

  // Close up (the Me page) the face is drawn in full; in the game it's simplified (see roundedFace).
  const skin = meshes.find((m) => m.userData.part === "Skin"), skinNear = skin?.geometry;
  R.setInkDetail = (on) => {
    for (const m of R.faceDetail) m.userData.noInk = !on;
    if (skin && src.skinFar) skin.geometry = on ? skinNear : src.skinFar;
  };

  // The same moves as the classic figure, joint for joint.
  const q = new THREE.Quaternion(), down = new THREE.Vector3(0, -1, 0), v = new THREE.Vector3();
  let travel = 0;
  R.animate = (s) => {
    travel += ((s.moving ? 1 : 0) - travel) * 0.22;
    const mv = travel, ph = s.phase || 0, t = s.time || 0, act = s.act;
    const swing = mv * Math.sin(ph) * (s.slow ? 0.27 : 0.48);
    let crouch = 0;
    R.hips[0].rotation.set(-swing, 0, 0); R.hips[1].rotation.set(swing, 0, 0);
    R.knees[0].rotation.x = mv * Math.max(0, Math.sin(ph + 0.8)) * 0.75;
    R.knees[1].rotation.x = mv * Math.max(0, Math.sin(ph + 0.8 + Math.PI)) * 0.75;
    for (const i of [0, 1]) {
      const side = i ? 1 : -1;
      const breathe = (1 - mv) * Math.sin(t * 1.7 + side) * 0.02;
      R.shoulders[i].rotation.set(-side * swing * 0.72 + 0.04 * (1 - mv), 0, side * (0.12 + breathe));
      R.elbows[i].rotation.set(-0.3 - mv * (0.1 - side * Math.sin(ph) * 0.055), 0, 0);
    }
    body.position.y = mv * (Math.abs(Math.sin(ph)) * 0.85 - 0.55);
    body.rotation.set(mv * 0.035, 0, -mv * Math.sin(ph) * 0.02);
    R.head.rotation.set(0, mv * Math.sin(ph) * 0.025, -body.rotation.z * 0.64);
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
    pose();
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

/** A colonist that shows the drawn figure when it can and the classic one when it can't. */
export function makeColonist(look) {
  if (typeof window !== "undefined") loadDrawnColonist();
  const root = new THREE.Group();
  const W = { root, look: look || {}, kind: null, figure: null };
  const use = (kind) => {
    if (W.kind === kind) return;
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
    use(colonistKind(W.look));
    W.figure.setLook(W.look);
  };
  W.setTool = (kind) => { W.toolKind = kind; W.figure.setTool(kind); };
  W.setInkDetail = (on) => { W.inkDetail = on; W.figure.setInkDetail?.(on); };
  W.animate = (s) => W.figure.animate(s);
  W.dispose = () => { root.removeFromParent(); if (W.figure) releaseFigure(W.figure); W.figure = null; };
  W.setLook(W.look);
  return W;
}
