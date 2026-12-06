import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GLTFLoader } from "../static/js/vendor/loaders/GLTFLoader.js";
import { Box3, Vector3 } from "../static/js/vendor/three.min.js";
import { colonistKind, drawnFits, makeColonist, makeDrawnColonist, useDrawnColonistModel } from "../static/js/game/drawn_colonist.js";

const GLB = new URL("../static/art/colonist/colonist.glb", import.meta.url);

async function loadModel() {
  const data = readFileSync(GLB);
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  const gltf = await new Promise((resolve, reject) => new GLTFLoader().parse(buffer, "", resolve, reject));
  return useDrawnColonistModel(gltf.scene);
}

test("looks the drawn colonist can't show yet keep the classic figure", () => {
  assert.equal(drawnFits({}), true);
  assert.equal(drawnFits({ gender: "male", style: "short", top: "overshirt", trousers: "trail" }), true);
  assert.equal(drawnFits({ gender: "female" }), false);
  assert.equal(drawnFits({ style: "long" }), false);
  assert.equal(drawnFits({ cosmetic: "hat" }), false);
  assert.equal(drawnFits({ top: "work-vest" }), false);
  assert.equal(colonistKind({}, false, null), "classic", "nothing changes before the model loads");
  assert.equal(colonistKind({}, true, null), "drawn");
  assert.equal(colonistKind({}, true, "classic"), "classic", "?colonist=classic keeps everyone classic");
  assert.equal(colonistKind({ gender: "female" }, true, "drawn"), "drawn", "?colonist=drawn puts everyone in the new figure");
});

test("the exported model has every bone the game poses and notes on its hands", () => {
  const data = readFileSync(GLB);
  const length = data.readUInt32LE(12);
  const json = JSON.parse(data.subarray(20, 20 + length).toString("utf8"));
  const names = new Set(json.nodes.map((n) => n.name));
  for (const side of ["L", "R"]) {
    for (const part of ["Shoulder", "UpperArm", "Forearm", "Hand", "Thigh", "Shin", "Foot"]) assert.ok(names.has(`${part}_${side}`), `${part}_${side}`);
  }
  for (const bone of ["Hips", "Spine", "Chest", "Neck", "Head"]) assert.ok(names.has(bone), bone);
  const rig = json.nodes.find((n) => n.extras?.hand_L);
  assert.equal(rig?.extras.hand_L.length, 6);
  const extras = json.nodes.filter((n) => n.extras).length + (json.scenes[0].extras ? 1 : 0);
  assert.equal(extras, 1, "nothing else from the base mesh's production files rides along");
});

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
  const W = makeColonist({ gender: "female" });
  assert.equal(W.kind, "classic");
  W.setLook({ gender: "male", style: "short" });
  assert.equal(W.kind, "drawn");
  assert.ok(W.hands[1] && W.toolSlot && W.head);
  W.setTool("scrub");
  W.setLook({ gender: "male", style: "curly" });
  assert.equal(W.kind, "classic");
  assert.equal(W.toolKind, "scrub");
  W.dispose();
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
