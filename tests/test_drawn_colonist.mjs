import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GLTFLoader } from "../static/js/vendor/loaders/GLTFLoader.js";
import { Box3, Color, Vector3 } from "../static/js/vendor/three.min.js";
import { colonistKind, drawnFits, EYE_Y, heightScale, makeColonist, makeDrawnColonist, useDrawnColonistModel } from "../static/js/game/drawn_colonist.js";

const GLB = {
  male: new URL("../static/art/colonist/colonist.glb", import.meta.url),
  female: new URL("../static/art/colonist/colonist-female.glb", import.meta.url),
};
const STYLES = ["short", "long", "curly", "bun", "cropped", "braid", "side-part", "tied-back", "coils", "wavy", "undercut", "shaved"];
const BROWS = ["straight", "arched", "angled", "bushy", "fine"];      // the usual soft arch is the brows as modelled

async function loadModel(gender = "male") {
  const data = readFileSync(GLB[gender]);
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(buffer, "", resolve, reject));
  return useDrawnColonistModel(gltf.scene, gender);
}

function standing(P) {
  P.animate({ moving: false, phase: 0, time: 0 });
  P.root.updateMatrixWorld(true);
  return new Box3().setFromObject(P.root, true);
}

test("only a hat, a scarf or the work vest keeps the classic figure now", () => {
  assert.equal(drawnFits({}), true);
  assert.equal(drawnFits({ gender: "male", style: "short", top: "overshirt", trousers: "trail" }), true);
  assert.equal(drawnFits({ gender: "female" }), true);
  for (const style of STYLES) assert.equal(drawnFits({ style }), true, style);
  assert.equal(drawnFits({ cosmetic: "hat" }), false);
  assert.equal(drawnFits({ top: "work-vest" }), false);
  assert.equal(colonistKind({}, false, null), "classic", "nothing changes before the model loads");
  assert.equal(colonistKind({}, true, null), "drawn");
  assert.equal(colonistKind({}, true, "classic"), "classic", "?colonist=classic keeps everyone classic");
  assert.equal(colonistKind({ cosmetic: "hat" }, true, "drawn"), "drawn", "?colonist=drawn puts everyone in the new figure");
});

for (const gender of ["male", "female"]) {
  test(`the exported ${gender} model has every bone the game poses, every hairstyle and notes on its rig`, () => {
    const data = readFileSync(GLB[gender]);
    const length = data.readUInt32LE(12);
    const json = JSON.parse(data.subarray(20, 20 + length).toString("utf8"));
    const names = new Set(json.nodes.map((n) => n.name));
    for (const side of ["L", "R"]) {
      for (const part of ["Shoulder", "UpperArm", "Forearm", "Hand", "Thigh", "Shin", "Foot"]) assert.ok(names.has(`${part}_${side}`), `${part}_${side}`);
    }
    for (const bone of ["Hips", "Spine", "Chest", "Neck", "Head"]) assert.ok(names.has(bone), bone);
    for (const style of STYLES) assert.ok(names.has(`Hair_${style}`), `Hair_${style}`);
    const rig = json.nodes.find((n) => n.extras?.hand_L);
    assert.equal(rig?.extras.hand_L.length, 6);
    assert.equal(rig.extras.face_far.length, 13);
    assert.ok(rig.extras.shoulder_shift > 0.5 && rig.extras.eye_y > 55);
    const extras = json.nodes.filter((n) => n.extras).length + (json.scenes[0].extras ? 1 : 0);
    assert.equal(extras, 1, "nothing else from the base mesh's production files rides along");
    const keys = (mesh) => json.meshes.find((m) => m.name === mesh)?.extras?.targetNames || [];
    for (const k of ["build", "shoulders"]) assert.ok(keys("Shirt").includes(k), `shirt ${k}`);
    for (const k of ["nose", "nose_width", "eyes", "brow_height"]) assert.ok(keys("Body").includes(k), `face ${k}`);
    for (const k of BROWS) assert.ok(keys("Brows").includes(`brows_${k}`), `brows ${k}`);
    for (const k of ["build", "hips"]) assert.ok(keys("Trousers").includes(k), `trousers ${k}`);
    assert.ok(data.length < 6e6, `${(data.length / 1e6).toFixed(1)} MB is a lot to send to every tablet`);
  });
}

test("the drawn colonist stands on the ground at the classic figure's height, arms down", async () => {
  await loadModel();
  const P = makeDrawnColonist({});
  P.animate({ moving: false, phase: 0, time: 0 });
  P.root.updateMatrixWorld(true);
  const box = new Box3().setFromObject(P.root, true);
  assert.ok(Math.abs(box.min.y) < 1.2, `feet at ${box.min.y}`);
  assert.ok(box.max.y > 70 && box.max.y < 78, `height ${box.max.y}`);
  // arms hang beside the body, not out in the modelling pose
  assert.ok(box.max.x - box.min.x < 26, `width ${box.max.x - box.min.x}`);
});

test("the posed skeleton follows the joints, so tools and the cleaning pole sit in the hand", async () => {
  await loadModel();
  const P = makeDrawnColonist({});
  let bone = null;
  P.root.traverse((o) => { if (o.isBone && o.name === "Hand_L") bone = o; });
  for (const s of [{ act: "wave", time: 0.4 }, { act: "gather", time: 1 }, { moving: true, phase: 2 },
    { act: "scrub", time: 0.2, reach: { x: 12, y: 58, z: 20 } }]) {
    for (let i = 0; i < 20; i++) P.animate({ moving: false, phase: 0, time: 0, ...s });
    P.root.updateMatrixWorld(true);
    const proxy = P.hands[1].getWorldPosition(new Vector3()), real = bone.getWorldPosition(new Vector3());
    assert.ok(proxy.distanceTo(real) < 0.3, `${JSON.stringify(s)}: hand joint ${proxy.toArray()} vs bone ${real.toArray()}`);
  }
  P.setTool("broom");
  assert.equal(P.toolSlot.children.length, 1);
  P.dispose();
});

test("makeColonist shows the classic figure until the drawn one fits", async () => {
  await loadModel();
  const W = makeColonist({ cosmetic: "hat" });
  assert.equal(W.kind, "classic");
  W.setLook({ gender: "male", style: "curly" });
  assert.equal(W.kind, "drawn");
  assert.ok(W.hands[1] && W.toolSlot && W.head);
  W.setTool("scrub");
  W.setLook({ gender: "male", style: "curly", top: "work-vest" });
  assert.equal(W.kind, "classic");
  assert.equal(W.toolKind, "scrub");
  W.dispose();
});

test("she is her own model, a little shorter than him, and changing gender changes the body", async () => {
  await loadModel("male");
  await loadModel("female");
  const him = standing(makeDrawnColonist({}));
  const her = standing(makeDrawnColonist({ gender: "female" }));
  const ratio = (her.max.y - her.min.y) / (him.max.y - him.min.y);
  assert.ok(ratio > 0.9 && ratio < 0.97, `she is ${ratio.toFixed(3)} of his height`);
  assert.ok(Math.abs(her.min.y) < 1.2, `her feet at ${her.min.y}`);
  const W = makeColonist({});
  assert.equal(W.figure.gender, "male");
  W.setTool("broom");
  W.setLook({ gender: "female", style: "bun" });
  assert.equal(W.kind, "drawn");
  assert.equal(W.figure.gender, "female");
  assert.equal(W.toolSlot.children.length, 1, "the tool carries over to the new body");
  assert.ok(W.eyeY < EYE_Y - 2, `her eyes at ${W.eyeY}`);
  W.dispose();
});

test("only the chosen hairstyle shows, with its brass and stubble, and stubble is mostly skin", async () => {
  await loadModel();
  const P = makeDrawnColonist({ style: "braid", hair: "#2b211c", skin: "#f3d3b5" });
  // a style with more than one material is a group of meshes under the Hair_ node
  const hair = {};
  P.root.traverse((o) => {
    if (!o.isMesh) return;
    const top = o.parent?.name?.startsWith("Hair_") ? o.parent : o.name.startsWith("Hair_") ? o : null;
    if (top) (hair[top.name.slice(5)] ||= []).push(o);
  });
  assert.deepEqual(Object.keys(hair).sort(), [...STYLES].sort());
  const parts = (style) => hair[style].map((m) => m.userData.part).sort();
  assert.deepEqual(parts("braid"), ["Brass", "Hair"], "the braid's band is brass");
  assert.deepEqual(parts("tied-back"), ["Brass", "Hair"]);
  assert.deepEqual(parts("undercut"), ["Hair", "Stubble"], "the undercut's sides are clipped to stubble");
  assert.deepEqual(parts("shaved"), ["Stubble"]);
  const shown = () => Object.keys(hair).filter((k) => hair[k].some((m) => m.visible));
  assert.deepEqual(shown(), ["braid"]);
  assert.ok(hair.braid.every((m) => m.visible), "the band shows with the braid");
  P.setLook({ style: "no-such-style" });
  assert.deepEqual(shown(), ["short"], "an unknown style falls back to the short cut");
  P.setLook({ style: "shaved", hair: "#2b211c", skin: "#f3d3b5" });
  assert.deepEqual(shown(), ["shaved"]);
  const c = hair.shaved[0].material.color, dark = new Color("#2b211c"), skin = new Color("#f3d3b5");
  const lum = (x) => x.r + x.g + x.b;
  assert.ok(lum(c) > lum(dark) + 0.3 && lum(c) < lum(skin), "between the skin and the hair colour");
  P.dispose();
});

test("the body sliders change the figure: height, build, shoulders and hips", async () => {
  await loadModel();
  assert.equal(heightScale({}), 1);
  assert.ok(Math.abs(heightScale({ height: 0 }) - 0.88) < 1e-9 && Math.abs(heightScale({ height: 100 }) - 1.08) < 1e-9);
  const W = makeColonist({ height: 0 });
  W.animate({ moving: false, phase: 0, time: 0 });
  W.root.updateMatrixWorld(true);
  const short = new Box3().setFromObject(W.root, true);
  W.setLook({ height: 100 });
  W.animate({ moving: false, phase: 0, time: 0 });
  W.root.updateMatrixWorld(true);
  const tall = new Box3().setFromObject(W.root, true);
  assert.ok(Math.abs(tall.max.y / short.max.y - 1.08 / 0.88) < 0.02, `${short.max.y} to ${tall.max.y}`);
  assert.ok(Math.abs(W.eyeY - EYE_Y * 1.08) < 0.5);
  W.dispose();

  // shapes are full on at 100, reversed at 0, off at 50
  const P = makeDrawnColonist({ build: 100, hips: 0 });
  let shirt = null;
  P.root.traverse((o) => { if (o.isMesh && o.userData.part === "Shirt") shirt = o; });
  const dict = shirt.morphTargetDictionary;
  assert.equal(shirt.morphTargetInfluences[dict.build], 1);
  assert.equal(shirt.morphTargetInfluences[dict.hips], -1);
  assert.equal(shirt.morphTargetInfluences[dict.shoulders], 0);

  // broad shoulders carry the arms out with them, and the hands still meet their joints
  let bone = null;
  P.root.traverse((o) => { if (o.isBone && o.name === "Hand_L") bone = o; });
  const handX = (look) => {
    P.setLook(look);
    for (let i = 0; i < 10; i++) P.animate({ moving: false, phase: 0, time: 0 });
    P.root.updateMatrixWorld(true);
    const proxy = P.hands[1].getWorldPosition(new Vector3()), real = bone.getWorldPosition(new Vector3());
    assert.ok(proxy.distanceTo(real) < 0.3, `${JSON.stringify(look)}: hand joint ${proxy.toArray()} vs bone ${real.toArray()}`);
    return real.x;
  };
  const narrow = handX({ shoulders: 0 }), broad = handX({ shoulders: 100 });
  assert.ok(broad - narrow > 1.2, `the hand moves out ${broad - narrow}`);
  // a fuller figure's arms hang a little wider, clear of the body
  assert.ok(handX({ build: 100 }) > handX({ build: 50 }) + 0.3);
  P.dispose();
});

test("in the game the face is simplified, and the Me page keeps the modelled one", async () => {
  await loadModel();
  const P = makeDrawnColonist({});
  let skin = null;
  P.root.traverse((o) => { if (o.isMesh && o.userData.part === "Skin") skin = o; });
  const near = skin.geometry;
  P.setInkDetail(false);
  const far = skin.geometry;
  assert.notEqual(far, near);
  assert.equal(far.attributes.position, near.attributes.position);
  assert.equal(far.morphAttributes, near.morphAttributes);
  // a nose vertex's surface direction is rounded off; a hand's is left alone
  let nose = -1, hand = -1;
  const p = near.attributes.position;
  for (let i = 0; i < p.count; i++) {
    if (nose < 0 && p.getY(i) > 63.5 && p.getY(i) < 65 && p.getZ(i) > 6) nose = i;
    if (hand < 0 && p.getY(i) < 40 && Math.abs(p.getX(i)) > 15) hand = i;
  }
  const dir = (g, i) => new Vector3().fromBufferAttribute(g.attributes.normal, i);
  assert.ok(dir(far, nose).distanceTo(dir(near, nose)) > 0.01);
  assert.ok(dir(far, hand).distanceTo(dir(near, hand)) < 1e-6);
  P.setInkDetail(true);
  assert.equal(skin.geometry, near);
  P.dispose();
});

test("bald shows no hair; the eyes take their colour; the chosen brow shape and nose width are on", async () => {
  await loadModel();
  const P = makeDrawnColonist({ style: "bald", iris: "#4c7896", brows: "arched", nose_width: 0 });
  const parts = {}, hair = [];
  P.root.traverse((o) => {
    if (!o.isMesh) return;
    (parts[o.userData.part] ||= []).push(o);
    if (o.name.startsWith("Hair_") || o.parent?.name?.startsWith("Hair_")) hair.push(o);
  });
  assert.ok(hair.length > 12 && hair.every((m) => !m.visible), "no hair, stubble or hair band shows");
  assert.equal(parts.Iris[0].material.color.getHexString(), new Color("#4c7896").getHexString(), "blue eyes");
  const brows = parts.Brows[0], on = (k) => brows.morphTargetInfluences[brows.morphTargetDictionary[`brows_${k}`]];
  assert.deepEqual(BROWS.map(on), [0, 1, 0, 0, 0]);
  const skin = parts.Skin[0];
  assert.equal(skin.morphTargetInfluences[skin.morphTargetDictionary.nose_width], -1);
  P.setLook({ brows: "soft" });
  assert.deepEqual(BROWS.map(on), [0, 0, 0, 0, 0], "the usual brows have no shape turned on");
  P.setLook({ style: "short" });
  assert.ok(hair.some((m) => m.visible));
  P.dispose();
});
