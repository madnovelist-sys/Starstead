import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { GLTFLoader } from "../static/js/vendor/loaders/GLTFLoader.js";
import { Box3, Color, DoubleSide, Mesh, MeshBasicMaterial, Quaternion, Raycaster, Scene, Vector3 } from "../static/js/vendor/three.min.js";
import { colonistKind, drawnFits, EYE_Y, heightScale, makeColonist, makeDrawnColonist, useDrawnColonistModel } from "../static/js/game/drawn_colonist.js";
import { faceOption } from "../static/js/game/face_options.js";
import { View3D } from "../static/js/game/view3d.js";

const GLB = {
  male: new URL("../static/art/colonist/colonist.glb", import.meta.url),
  female: new URL("../static/art/colonist/colonist-female.glb", import.meta.url),
};
const STYLES = ["short", "long", "curly", "long-curly", "bun", "cropped", "braid", "side-part", "tied-back", "coils", "wavy", "undercut", "shaved"];
const BROWS = ["straight", "arched", "angled", "bushy", "fine"];      // the usual soft arch is the brows as modelled
// a look the drawn figure can't show (a cosmetic it hasn't got), so it keeps the classic figure:
// the walking tests check both rigs
const CLASSIC_LOOK = { cosmetic: "something-new" };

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

test("the drawn figure wears every outfit the Me page offers, if its model has the pieces", () => {
  assert.equal(drawnFits({}), true);
  assert.equal(drawnFits({ gender: "male", style: "short", top: "overshirt", trousers: "trail" }), true);
  assert.equal(drawnFits({ gender: "female" }), true);
  for (const style of STYLES) assert.equal(drawnFits({ style }), true, style);
  const full = { pieces: new Set(["Vest", "Hat", "Scarf", "Patches", "Riding", "Laces", "Overshirt", "Front", "Cargo", "Turnups"]) };
  const older = { pieces: new Set() };
  for (const look of [{ cosmetic: "hat" }, { cosmetic: "scarf" }, { cosmetic: "glowmoth" }, { top: "work-vest", cosmetic: "hat" },
    { trousers: "patched" }, { boots: "riding" }, { trousers: "patched", boots: "riding" }, { top: "overshirt" },
    { trousers: "trail" }, { top: "overshirt", trousers: "trail", boots: "riding" }]) {
    assert.equal(drawnFits(look, full), true, JSON.stringify(look));
  }
  assert.equal(drawnFits({ boots: "riding" }, older), false, "a model without riding boots keeps the classic figure for them");
  assert.equal(drawnFits({ trousers: "patched" }, older), false);
  assert.equal(drawnFits({ boots: "lace-up" }, older), true, "lace-ups need no piece of their own");
  assert.equal(drawnFits({ cosmetic: "hat" }, older), false, "a model without the hat keeps the classic figure for it");
  assert.equal(drawnFits({ top: "work-vest" }, older), false);
  assert.equal(drawnFits({ top: "overshirt" }, older), false, "a model without the overshirt keeps the classic figure for it");
  assert.equal(drawnFits({ trousers: "trail" }, older), false);
  assert.equal(drawnFits({ cosmetic: "glowmoth" }, older), true, "the glowmoth flies alongside any figure");
  assert.equal(drawnFits({ cosmetic: "something-new" }, full), false);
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
    for (const piece of ["Vest", "Hat", "Scarf", "Patches", "Riding", "Laces", "Overshirt", "Front", "Cargo", "Turnups"]) {
      assert.ok(names.has(piece), piece);
    }
    const rig = json.nodes.find((n) => n.extras?.hand_L);
    assert.equal(rig?.extras.hand_L.length, 6);
    assert.equal(rig.extras.face_far.length, 13);
    assert.ok(rig.extras.shoulder_shift > 0.5 && rig.extras.eye_y > 55);
    const extras = json.nodes.filter((n) => n.extras).length + (json.scenes[0].extras ? 1 : 0);
    assert.equal(extras, 1, "nothing else from the base mesh's production files rides along");
    const keys = (mesh) => json.meshes.find((m) => m.name === mesh)?.extras?.targetNames || [];
    for (const k of ["build", "shoulders"]) assert.ok(keys("Shirt").includes(k), `shirt ${k}`);
    for (const k of ["nose", "nose_width", "eyes", "brow_height", "grip_L", "grip_R"]) assert.ok(keys("Body").includes(k), `body ${k}`);
    for (const k of BROWS) assert.ok(keys("Brows").includes(`brows_${k}`), `brows ${k}`);
    for (const k of ["build", "hips", "riding"]) assert.ok(keys("Trousers").includes(k), `trousers ${k}`);
    for (const k of ["build", "hips"]) assert.ok(keys("Riding").includes(k), `riding boots ${k}`);
    for (const style of STYLES.filter((s) => s !== "shaved")) assert.ok(keys(`Hair_${style}`).includes("hat"), `${style} under the hat`);
    // his long hair lies over the snug scarf (hers falls behind her shoulders and clears it, as
    // shorter styles do, so needs no shape)
    if (gender === "male") assert.ok(keys("Hair_long").includes("scarf"), "long hair over the scarf");
    // 5.8 MB with the hairstyles and sliders; the vest, hat and scarf (and the hair's room for
    // them) added about 0.4 MB, the knee patches and riding boots (and the trousers' tuck) 0.25 MB,
    // the overshirt, the trail trousers' pockets and turn-ups and the hands' grip about 0.3 MB
    assert.ok(data.length < 7.2e6, `${(data.length / 1e6).toFixed(1)} MB is a lot to send to every tablet`);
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

test("the male jacket has a gently curved back and a chest that sits over the waist", async () => {
  await loadModel();
  const P = makeDrawnColonist({});
  standing(P);
  const point = new Vector3();
  let lowerBack = Infinity, upperBack = Infinity, waistFront = -Infinity, chestFront = -Infinity;
  P.root.traverse((mesh) => {
    if (!mesh.isSkinnedMesh || !["Shirt", "Trim"].includes(mesh.userData.part)) return;
    for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      if (Math.abs(point.x) > 3) continue;
      if (point.y >= 42 && point.y <= 45) {
        lowerBack = Math.min(lowerBack, point.z);
        waistFront = Math.max(waistFront, point.z);
      }
      if (point.y >= 48 && point.y <= 53) {
        upperBack = Math.min(upperBack, point.z);
        chestFront = Math.max(chestFront, point.z);
      }
    }
  });
  assert.ok(Number.isFinite(lowerBack + upperBack + waistFront + chestFront), "both jacket sections have geometry");
  assert.ok(lowerBack - upperBack < 1.05, `lower back recedes ${lowerBack - upperBack} game units`);
  assert.ok(chestFront - waistFront < 0.10, `chest projects ${chestFront - waistFront} game units beyond the waist`);
  P.dispose();
});

test("mouth shape raises the corners and lip thickness changes fullness independently on both bodies", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const lips = P.faceDetail.find((o) => o.userData.part === "Lips");
    const pos = lips.geometry.attributes.position;
    let corner = 0, upper = 0, lower = 0;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) > pos.getX(corner)) corner = i;
      if (Math.abs(pos.getX(i)) > 0.2) continue;
      if (Math.abs(pos.getX(upper)) > 0.2 || pos.getY(i) > pos.getY(upper)) upper = i;
      if (Math.abs(pos.getX(lower)) > 0.2 || pos.getY(i) < pos.getY(lower)) lower = i;
    }
    const mouth = (look) => {
      P.setLook({ gender, ...look });
      const y = (i) => lips.getVertexPosition(i, new Vector3()).y;
      return { corner: y(corner), thickness: y(upper) - y(lower) };
    };
    const down = mouth({ mouth_shape: 0 }), up = mouth({ mouth_shape: 100 });
    assert.ok(up.corner - down.corner > 0.25, `${gender} corners move through the slider range`);
    assert.ok(Math.abs(up.thickness - down.thickness) < 0.02, "shape barely changes fullness in the center");
    // the line lies in the groove between the lips, so it only thickens a little with them:
    // fullness is measured on the lips themselves, the front of the skin just above and below it
    assert.ok(mouth({ lip_thickness: 100 }).thickness > mouth({ lip_thickness: 0 }).thickness, `${gender} line follows`);
    const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    let mid = 0, n = 0;
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i)) < 0.2) { mid += pos.getY(i); n++; }
    mid /= n;
    const sp = skin.geometry.attributes.position;
    let top = -1, bottom = -1;
    for (let i = 0; i < sp.count; i++) {
      if (Math.abs(sp.getX(i)) > 0.15) continue;
      const dy = sp.getY(i) - mid;
      if (dy > 0.1 && dy < 0.35 && (top < 0 || sp.getZ(i) > sp.getZ(top))) top = i;
      if (dy < -0.1 && dy > -0.35 && (bottom < 0 || sp.getZ(i) > sp.getZ(bottom))) bottom = i;
    }
    const fullness = (look) => {
      P.setLook({ gender, ...look });
      return skin.getVertexPosition(top, new Vector3()).y - skin.getVertexPosition(bottom, new Vector3()).y;
    };
    assert.ok(fullness({ lip_thickness: 100 }) - fullness({ lip_thickness: 0 }) > 0.25, `${gender} lips get fuller`);
    assert.ok(skin.morphTargetDictionary.mouth_shape !== undefined && skin.morphTargetDictionary.lip_thickness !== undefined);
    P.dispose();
  }
});

test("ear sliders move, taper and resize the ears on both painted bodies", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender, style: "bald" });
    const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    const pos = skin.geometry.attributes.position;
    const earMorph = skin.geometry.morphAttributes.position[skin.morphTargetDictionary.ear_position];
    let tip = -1, rim = -1;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) <= 0 || Math.hypot(earMorph.getX(i), earMorph.getY(i), earMorph.getZ(i)) < 0.22) continue;
      if (tip < 0 || pos.getY(i) > pos.getY(tip)) tip = i;
      if (rim < 0 || pos.getX(i) > pos.getX(rim)) rim = i;
    }
    const vertex = (index, key, value) => {
      P.setLook({ gender, style: "bald", [key]: value });
      return skin.getVertexPosition(index, new Vector3());
    };
    assert.ok(vertex(rim, "ear_position", 100).y - vertex(rim, "ear_position", 0).y > 0.45, `${gender} ear position`);
    assert.ok(vertex(tip, "ear_shape", 100).y - vertex(tip, "ear_shape", 0).y > 0.18, `${gender} upper rim shape`);
    assert.ok(vertex(rim, "ear_size", 100).x - vertex(rim, "ear_size", 0).x > 0.20, `${gender} ear size`);
    P.dispose();
  }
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

test("the careful walk leans the upper body slightly forward on both avatar rigs", async () => {
  for (const gender of ["male", "female"]) await loadModel(gender);
  for (const look of [{}, { gender: "female" }, CLASSIC_LOOK]) {
    const P = makeColonist(look);
    const aheadOfHips = () => {
      P.root.updateMatrixWorld(true);
      const at = (joints) => joints.reduce((z, j) => z + j.getWorldPosition(new Vector3()).z, 0) / joints.length;
      return at(P.shoulders) - at(P.hips);
    };
    const idle = aheadOfHips();
    for (let i = 0; i < 32; i++) P.animate({ moving: true, phase: i * 0.19 });
    for (const phase of [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2]) {
      P.animate({ moving: true, phase });
      const lean = aheadOfHips() - idle;
      assert.ok(lean > 0.2 && lean < 0.85, `${P.kind} forward lean ${lean} at phase ${phase}`);
    }
    for (let i = 0; i < 50; i++) P.animate({ moving: false });
    assert.ok(Math.abs(aheadOfHips() - idle) < 0.02, "stopping restores the resting pose");
    P.dispose();
  }
});

test("the forward elbow bends more than the trailing elbow in the careful walk", async () => {
  for (const gender of ["male", "female"]) await loadModel(gender);
  for (const look of [{}, { gender: "female" }, CLASSIC_LOOK]) {
    const P = makeColonist(look);
    const pos = (part) => part.getWorldPosition(new Vector3());
    for (let i = 0; i < 40; i++) P.animate({ moving: true, phase: 0 });
    for (const [phase, lead, trail] of [[0.25, 1, 0], [Math.PI + 0.25, 0, 1]]) {
      P.animate({ moving: true, phase });
      assert.ok(pos(P.hands[lead]).z > pos(P.hands[trail]).z + 4, "hands swing in opposite directions");
      assert.ok(P.elbows[lead].rotation.x < P.elbows[trail].rotation.x - 0.14, "forward forearm folds and trailing arm relaxes");
    }
    P.dispose();
  }
});

test("the careful walk turns the shoulders while the gaze stays ahead", async () => {
  await loadModel();
  const P = makeColonist({});
  const direction = () => new Vector3(0, 0, 1).applyQuaternion(P.head.getWorldQuaternion(new Quaternion()));
  const rest = direction();
  for (let i = 0; i < 40; i++) P.animate({ moving: true, phase: 0 });
  for (const [phase, lead, trail] of [[0, 1, 0], [Math.PI, 0, 1]]) {
    P.animate({ moving: true, phase });
    const turn = P.shoulders[lead].getWorldPosition(new Vector3()).z - P.shoulders[trail].getWorldPosition(new Vector3()).z;
    assert.ok(turn > 0.7, "the opposite shoulder follows the forward arm");
    assert.ok(direction().angleTo(rest) < 0.02, "the head stays steady as the shoulders turn");
  }
  P.dispose();
});

test("the wrist follows the careful arm swing and holds still around a carried tool", async () => {
  await loadModel();
  const P = makeColonist({});
  const pose = { moving: true, phase: 0.55 };
  for (let i = 0; i < 40; i++) P.animate(pose);
  const hand = P.root.getObjectByName("Hand_L");
  const loose = hand.getWorldQuaternion(new Quaternion());
  P.setTool("broom");
  P.animate(pose);
  assert.ok(loose.angleTo(hand.getWorldQuaternion(new Quaternion())) > 0.04);
  assert.equal(P.hands[1].rotation.x, 0);
  P.dispose();
});

test("a flat stance foot stays on the ground and in place as the avatar moves over it", async () => {
  for (const gender of ["male", "female"]) await loadModel(gender);
  const cases = [[{}, false, 9.5], [{ gender: "female", height: 100 }, false, 9.5],
    [CLASSIC_LOOK, false, 9.5], [{ gender: "female", height: 0 }, true, 6.7],
    [{}, true, 6.7], [CLASSIC_LOOK, true, 6.7]];
  for (const [look, slow, distancePerRadian] of cases) {
    const P = makeColonist(look);
    const ankle = P.root.getObjectByName("Foot_R") || P.figure.ankles[0], point = new Vector3();
    const floor = ankle.getWorldPosition(point).y;
    let planted;
    for (let frame = 0; frame < 35; frame++) P.animate({ moving: true, slow, phase: 0.3 });
    const [start, end] = slow ? [1, 2] : [0.3, 3];
    for (let phase = start; phase < end; phase += 0.18) {
      P.root.position.z = phase * distancePerRadian;
      P.animate({ moving: true, slow, phase });
      ankle.getWorldPosition(point);
      planted ??= point.z;
      assert.ok(Math.abs(point.y - floor) < 0.16, `stance ankle lifted ${point.y - floor} at ${phase}`);
      assert.ok(Math.abs(point.z - planted) < 0.16, `stance foot slid ${point.z - planted} at ${phase}`);
    }
    P.dispose();
  }
});

test("the careful walk rolls from a planted heel onto the toes on every rig", async () => {
  for (const gender of ["male", "female"]) await loadModel(gender);
  const cases = [[{}, -2.83, -2.77, 7.38], [{ gender: "female" }, -2.61, -1.95, 6.86],
    [CLASSIC_LOOK, -3.22, -1.5, 4.9]];
  for (const [look, sole, heel, toe] of cases) {
    const P = makeColonist(look);
    const ankle = P.root.getObjectByName("Foot_R") || P.figure.ankles[0];
    const rest = ankle.getWorldQuaternion(new Quaternion()).invert();
    const floor = ankle.getWorldPosition(new Vector3()).y + sole;
    const pitchAt = (phase) => {
      P.root.position.z = phase * 6.7;
      P.animate({ moving: true, slow: true, phase });
      return ankle.getWorldQuaternion(new Quaternion()).multiply(rest);
    };
    for (let i = 0; i < 40; i++) pitchAt(0);
    const flat = 0.25 * 2 * Math.PI;
    pitchAt(flat);
    const planted = ankle.getWorldPosition(new Vector3());
    for (const [fraction, pivot, direction] of [[0.02, heel, -1], [0.06, heel, -1], [0.47, toe, 1], [0.53, toe, 1]]) {
      const rotation = pitchAt(fraction * 2 * Math.PI);
      assert.ok(direction * rotation.x > 0.035, `${P.kind} boot did not roll at ${fraction}`);
      const contact = new Vector3(0, sole, pivot).applyQuaternion(rotation).add(ankle.getWorldPosition(new Vector3()));
      assert.ok(Math.abs(contact.y - floor) < 0.12, `${P.kind} contact changed height by ${contact.y - floor}`);
      assert.ok(Math.abs(contact.z - planted.z - pivot) < 0.12, `${P.kind} boot slipped forward or back`);
      assert.ok(Math.abs(contact.x - planted.x) < 0.12, `${P.kind} boot slipped sideways`);
    }
    P.dispose();
  }
});

test("the male careful walk shifts less at the hips while still transferring weight", async () => {
  for (const gender of ["male", "female"]) await loadModel(gender);
  for (const base of [{}, CLASSIC_LOOK]) {
    const P = makeColonist(base);
    for (const gender of ["male", "female"]) {
      P.setLook({ ...base, gender });
      for (let i = 0; i < 40; i++) P.animate({ moving: true, phase: 0 });
      for (const [phase, side] of [[Math.PI / 2, -1], [3 * Math.PI / 2, 1]]) {
        P.animate({ moving: true, phase });
        const shift = side * P.body.position.x;
        if (gender === "male") assert.ok(shift > 0.25 && shift < 0.55, `male weight transfer: ${shift}`);
        else assert.ok(Math.abs(shift - 0.95) < 0.01, `female weight transfer: ${shift}`);
      }
      P.animate({ moving: true, slow: false, phase: Math.PI / 2 });
      assert.equal(P.body.position.x, 0, "running uses its own stride");
    }
    P.dispose();
  }
});

test("makeColonist dresses the drawn figure in every outfit, and keeps the classic one for a look it can't show", async () => {
  await loadModel();
  const W = makeColonist({ cosmetic: "hat" });
  assert.equal(W.kind, "drawn");
  assert.ok(W.hands[1] && W.toolSlot && W.head);
  W.setTool("scrub");
  W.setLook({ gender: "male", style: "curly", top: "work-vest", cosmetic: "scarf" });
  assert.equal(W.kind, "drawn");
  W.setLook({ gender: "male", style: "curly", cosmetic: "something-new" });
  assert.equal(W.kind, "classic");
  assert.equal(W.toolKind, "scrub");
  W.dispose();
});

test("the vest, the hat and the scarf show when chosen, and the hair makes room for them", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender, style: "long" });
    const shown = (name) => {
      let on = false;
      P.root.getObjectByName(name).traverse((o) => { if (o.isMesh) on ||= o.visible; });
      return on;
    };
    const colour = (part) => {
      let c = null;
      P.root.traverse((o) => { if (o.isMesh && o.userData.part === part) c = o.material.color.getHexString(); });
      return c;
    };
    const hair = (key) => {
      let v = null;
      P.root.getObjectByName("Hair_long").traverse((o) => {
        if (o.isMesh && o.morphTargetDictionary && key in o.morphTargetDictionary) v = o.morphTargetInfluences[o.morphTargetDictionary[key]];
      });
      return v;
    };
    assert.deepEqual(["Vest", "Hat", "Scarf"].map(shown), [false, false, false], `${gender}: the shirt-jacket alone`);
    assert.equal(colour("Sleeves"), "c9764a", "the sleeves are the jacket's");
    P.setLook({ gender, style: "long", top: "work-vest", jacket: "#4f7f86" });
    assert.equal(shown("Vest"), true);
    for (const part of ["Sleeves", "Collar", "VestShirt"]) assert.equal(colour(part), "d8cab0", `${part} is the shirt's cream under the vest`);
    assert.equal(colour("Shirt"), "4f7f86", "the vest is the jacket colour");
    P.setLook({ gender, style: "long", cosmetic: "hat" });
    assert.deepEqual(["Vest", "Hat", "Scarf"].map(shown), [false, true, false], `${gender}: the hat`);
    // (her long hair clears the scarf, so has no shape for it)
    assert.deepEqual([hair("hat"), hair("scarf") ?? 0], [1, 0], "the hair tucks into the hat");
    P.setLook({ gender, style: "long", cosmetic: "scarf" });
    assert.deepEqual(["Vest", "Hat", "Scarf"].map(shown), [false, false, true], `${gender}: the scarf`);
    assert.deepEqual([hair("hat"), hair("scarf") ?? 1], [0, 1], "the hair lies over the scarf");
    assert.equal(colour("Scarf"), "36426c");
    P.dispose();
  }
});

test("patched trousers show their knee patches, and riding boots their shafts with the trousers tucked in", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const shown = (name) => {
      let on = false;
      P.root.getObjectByName(name).traverse((o) => { if (o.isMesh) on ||= o.visible; });
      return on;
    };
    const colour = (part) => {
      let c = null;
      P.root.traverse((o) => { if (o.isMesh && o.userData.part === part) c = o.material.color.getHexString(); });
      return c;
    };
    const tucked = () => {
      let v = null;
      P.root.getObjectByName("Trousers").traverse((o) => {
        if (o.isMesh && o.morphTargetDictionary && "riding" in o.morphTargetDictionary) v = o.morphTargetInfluences[o.morphTargetDictionary.riding];
      });
      return v;
    };
    assert.deepEqual(["Patches", "Riding", "Laces"].map(shown), [false, false, true], `${gender}: work trousers and lace-ups`);
    assert.equal(tucked(), 0);
    P.setLook({ gender, trousers: "patched" });
    assert.deepEqual(["Patches", "Riding", "Laces"].map(shown), [true, false, true], `${gender}: patched`);
    assert.equal(colour("Patch"), "657270");
    assert.equal(colour("Trousers"), "555c54");
    P.setLook({ gender, trousers: "patched", boots: "riding" });
    assert.deepEqual(["Patches", "Riding", "Laces"].map(shown), [true, true, false], `${gender}: riding boots hide the laces`);
    assert.equal(tucked(), 1, "the trouser legs tuck into the boots");
    assert.equal(colour("Boots"), "57412f");
    P.setLook({ gender, trousers: "trail" });
    assert.deepEqual(["Patches", "Riding", "Laces"].map(shown), [false, false, true], `${gender}: back to lace-ups`);
    assert.equal(tucked(), 0);
    P.dispose();
  }
});

test("each sole follows its boot's footprint for both rigs", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const parts = {};
    P.root.getObjectByName("Boots").traverse((o) => {
      if (o.isSkinnedMesh) parts[o.userData.part] = o;
    });
    const bounds = (mesh, foot, bottomOnly) => {
      const { position, skinIndex } = mesh.geometry.attributes;
      const joint = mesh.skeleton.bones.findIndex((bone) => bone.name === foot);
      const box = new Box3(), vertex = new Vector3();
      for (let i = 0; i < position.count; i++) {
        if (skinIndex.getX(i) !== joint || (bottomOnly && position.getY(i) > 0.5)) continue;
        box.expandByPoint(mesh.getVertexPosition(i, vertex));
      }
      assert.ok(!box.isEmpty(), `${gender} has a ${foot} footprint`);
      return box;
    };
    for (const build of [0, 50, 100]) {
      P.setLook({ gender, build, boots: "riding" });
      for (const foot of ["Foot_L", "Foot_R"]) {
        const upper = bounds(parts.Boots, foot, true), sole = bounds(parts.Sole, foot, false);
        for (const axis of ["x", "z"]) {
          const gap = Math.max(Math.abs(upper.min[axis] - sole.min[axis]), Math.abs(upper.max[axis] - sole.max[axis]));
          assert.ok(gap < 0.32, `${gender} ${foot} sole differs from the upper by ${gap} on ${axis}`);
        }
      }
    }
    P.dispose();
  }
});

test("the painted shading follows players when they switch to a saved cosmetic outfit", async () => {
  await loadModel();
  const look = { skin: "#bc835d" };
  const P = makeColonist(look);
  for (const cosmetic of ["", "hat", "scarf"]) {
    P.setLook({ ...look, cosmetic });
    let paint = P.figure.skull?.material;
    P.root.traverse((mesh) => { if (mesh.userData.part === "Skin") paint = mesh.material; });
    assert.equal(paint.color.getHexString(), "bc835d");
    assert.ok(paint.gradientMap.image.width > 3, "skin has blended tones in every outfit");
  }
  P.dispose();
});

test("changing a classic outfit leaves its equipped tool's shading alone", async () => {
  await loadModel();
  const P = makeColonist({ cosmetic: "something-new" });
  assert.equal(P.kind, "classic");
  P.setTool("broom");
  const tool = P.toolSlot.getObjectByProperty("isMesh", true);
  const paint = tool.material;
  P.setLook({ cosmetic: "something-new", jacket: "#178480" });
  assert.strictEqual(tool.material, paint);
  P.dispose();
});

test("each part of her makeup is chosen on its own, and an older look's makeup shows in parts", async () => {
  await loadModel("female");
  const P = makeColonist({ gender: "female" });
  const face = () => {
    let material;
    P.root.traverse((m) => { if (m.userData.part === "Skin") material = m.material; });
    return material;
  };
  const clean = face(), seen = new Set([clean]);
  for (const [key, value] of [["eyeshadow", "plum"], ["eyeliner", "fine"], ["eyeliner", "winged"], ["blush", "peach"], ["lipstick", "red"]]) {
    P.setLook({ gender: "female", [key]: value });
    assert.ok(!seen.has(face()), `${key} ${value} paints the face its own way`);
    seen.add(face());
  }
  P.setLook({ gender: "female", eyeshadow: "none", eyeliner: "none", blush: "none", lipstick: "none" });
  assert.equal(face(), clean, "none of each is a plain face");
  P.setLook({ gender: "female", makeup: "copper" });
  const old = face();
  P.setLook({ gender: "female", eyeshadow: "copper", eyeliner: "fine", blush: "peach", lipstick: "coral" });
  assert.equal(face(), old, "the old copper look is these four parts");
  assert.deepEqual(faceOption({ gender: "female", eyeliner: "bold" }), { beard: 0, shadow: null, liner: 2, blush: null, lip: null });
  assert.equal(faceOption({ gender: "male", lipstick: "red" }), null, "makeup is hers");
  P.dispose();
});

test("the drawn model's eyes, lids, cheeks and lips are measured for her makeup", async () => {
  {
    await loadModel("female");
    const P = makeDrawnColonist({ gender: "female", eyeliner: "winged" });
    const paint = P.root.getObjectsByProperty("isSkinnedMesh", true).find((m) => m.userData.part === "Skin").material;
    const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>" };
    paint.onBeforeCompile(shader);
    const [cx, cy, cz, r] = shader.uniforms.uEyeBall.value.toArray();
    assert.ok(cx > 0.85 && cx < 2.2 && r > 0.68 && r < 1.4, `eye at ${cx}, radius ${r}`);
    const [from, step, inner] = shader.uniforms.uLidAz.value.toArray(), outer = shader.uniforms.uLidCorner.value.x;
    assert.ok(inner < -0.2 && outer > 0.7 && outer < 1.6, `the eye opens from ${inner} to ${outer} radians round its centre`);
    const up = shader.uniforms.uLidUp.value, low = shader.uniforms.uLidLow.value;
    const k = Math.round((0 - from) / step);
    assert.ok(up[k] > 0.1 && up[k] < 0.5 && low[k] < -0.2 && low[k] > -0.7, `straight ahead it opens from ${low[k]} to ${up[k]}`);
    const cheek = shader.uniforms.uCheek.value;
    assert.ok(cheek.y < cy && cheek.z > cz, "the cheekbone is below the eye and in front of it");
    // the lips: the mouth line below the cheek, the lower lip fuller than the upper, the upper
    // dipping a little at the middle (its bow), both narrowing to nothing at the corner
    const [halfWidth] = shader.uniforms.uLipSpan.value.toArray(), lips = shader.uniforms.uLip.value;
    assert.ok(halfWidth > 0.62 && halfWidth < 1.8, `the mouth is ${2 * halfWidth} across`);
    const [line, above, below] = lips[0].toArray();
    assert.ok(line < cheek.y - 1, `the mouth at ${line}`);
    assert.ok(above > 0.14 && above < 0.7 && below > above && below < 1.0, `the lips reach ${above} up and ${below} down`);
    assert.ok(lips.every((l, i) => i === 0 || l.z <= lips[i - 1].z), "the lower lip narrows toward the corner");
    const peak = lips.reduce((best, l, i) => (l.y > lips[best].y ? i : best), 0);
    assert.ok(peak > 0 && peak < lips.length / 3, "the upper lip is fullest either side of its bow");
    assert.ok(lips.every((l, i) => i <= peak || l.y <= lips[i - 1].y), "and narrows from there to the corner");
    assert.ok(lips.every((l) => Math.abs(l.x - line) < 0.4), "the mouth line runs level across, give or take its curve");
    assert.deepEqual(lips.at(-1).toArray().slice(1), [0, 0]);
    P.dispose();
  }
});

test("the overshirt replaces the jacket's front, trail trousers turn up but not in riding boots, a tool is gripped", async () => {
  await loadModel();
  const P = makeDrawnColonist({ top: "overshirt", trousers: "trail" });
  const shown = (name) => {
    const meshes = P.root.getObjectByName(name)?.getObjectsByProperty("isMesh", true) || [];
    assert.ok(meshes.length, `the model has ${name}`);
    return meshes.every((m) => m.visible);
  };
  assert.equal(shown("Overshirt"), true);
  assert.equal(shown("Front"), false, "the band collar, placket and pockets are under the overshirt");
  assert.equal(shown("Cargo"), true);
  assert.equal(shown("Turnups"), true);
  P.setLook({ top: "field-jacket", trousers: "trail", boots: "riding" });
  assert.equal(shown("Overshirt"), false);
  assert.equal(shown("Front"), true);
  assert.equal(shown("Turnups"), false, "the turn-ups would be inside the riding boots");
  const grip = (side = "L") => {
    let k = null;
    P.root.traverse((m) => { if (m.morphTargetDictionary?.[`grip_${side}`] !== undefined) k = m.morphTargetInfluences[m.morphTargetDictionary[`grip_${side}`]]; });
    return k;
  };
  // every shape starts off, whatever the file says, so neither hand is a fist until it holds something
  assert.equal(grip("L"), 0);
  assert.equal(grip("R"), 0);
  P.animate({ moving: false, phase: 0, time: 0 });
  assert.equal(grip(), 0, "an empty hand hangs open");
  assert.equal(grip("R"), 0);
  P.setTool("broom");
  P.animate({ moving: false, phase: 0, time: 0 });
  assert.equal(grip(), 1, "the hand closes round the tool");
  assert.equal(grip("R"), 0, "the other hand stays relaxed");
  P.dispose();
});

test("face presets follow the selected body and survive the older outfit rig", async () => {
  for (const gender of ["male", "female"]) await loadModel(gender);
  const P = makeColonist({});
  const face = () => {
    let material = P.figure.skull?.material;
    P.root.traverse((m) => { if (m.userData.part === "Skin") material = m.material; });
    return material;
  };
  for (const cosmetic of ["", "hat"]) {
    P.setLook({ gender: "male", cosmetic });
    const clean = face();
    P.setLook({ gender: "male", cosmetic, makeup: "berry" });
    assert.equal(face(), clean, "makeup is inactive on the male option");
    const distinct = new Set();
    for (const facial_hair of ["stubble", "mustache", "goatee", "short-beard"]) {
      P.setLook({ cosmetic, facial_hair });
      distinct.add(face());
    }
    assert.equal(distinct.size, 4);
    assert.ok(!distinct.has(clean));
    P.setLook({ gender: "female", cosmetic, makeup: "berry" });
    const berry = face();
    P.setLook({ gender: "female", cosmetic, makeup: "berry", facial_hair: "goatee" });
    assert.equal(face(), berry, "facial hair is inactive on the female option");
    P.setLook({ gender: "female", cosmetic });
    assert.notEqual(face(), berry);
  }
  P.dispose();
});

test("both body options ship with narrower eye openings", async () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const ray = new Raycaster(), origin = new Vector3(), direction = new Vector3(0, 0, -1);
  for (const [gender, limit] of [["male", 0.60], ["female", 0.55]]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const eyes = P.faceDetail.filter(({ userData }) => ["Sclera", "Iris", "Pupil"].includes(userData.part))
      .map(({ geometry }) => new Mesh(geometry, material));
    const skin = [];
    P.root.traverse((mesh) => {
      if (mesh.userData.part === "Skin") skin.push(new Mesh(mesh.geometry, material));
    });
    const opening = new Box3();
    // Look from in front of the neutral model. Only count eyeball pixels that aren't covered by skin.
    for (let row = -16; row <= 16; row++) {
      for (let col = 3; col < 34; col++) {
        origin.set(col / 10, P.eyeY + row / 10, 18);
        ray.set(origin, direction);
        const lid = ray.intersectObjects(skin)[0];
        const eye = ray.intersectObjects(eyes)[0];
        if (eye && lid && eye.distance < lid.distance) opening.expandByPoint(origin);
      }
    }
    const size = opening.getSize(new Vector3());
    assert.ok(size.x >= 1.0 && size.y >= 0.38 && size.y / size.x < limit, `${gender} eye opening: ${size.x} × ${size.y}`);
    P.dispose();
  }
  material.dispose();
});

test("both painted faces show a smaller iris with a round pupil about half its width", async () => {
  for (const [gender, maxIris] of [["male", 1.16], ["female", 1.25]]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const capSize = (part) => {
      const pos = P.faceDetail.find((piece) => piece.userData.part === part).geometry.attributes.position;
      const point = new Vector3(), box = new Box3();
      for (let i = 0; i < pos.count; i++) {
        point.fromBufferAttribute(pos, i);
        if (point.x > 0) box.expandByPoint(point);
      }
      return box.getSize(point);
    };
    const iris = capSize("Iris"), pupil = capSize("Pupil");
    const diameterRatio = pupil.x / iris.x;
    assert.ok(iris.x > 0.66 && iris.x < maxIris, `${gender} iris width ${iris.x}`);
    assert.ok(diameterRatio > 0.40 && diameterRatio < 0.61, `${gender} pupil-to-iris ratio ${diameterRatio}`);
    assert.ok(pupil.y / pupil.x > 0.78 && pupil.y / pupil.x < 1.23, `${gender} pupil width ${pupil.x}, height ${pupil.y}`);
    P.dispose();
  }
});

test("both eyes show a strip of white on the nose side of the iris", async () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const ray = new Raycaster(undefined, new Vector3(0, 0, -1));
  for (const [gender, minimumWhite] of [["male", 0.15], ["female", 0.18]]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const eyes = P.faceDetail.filter((o) => ["Sclera", "Iris", "Pupil"].includes(o.userData.part))
      .map((o) => Object.assign(new Mesh(o.geometry, material), { name: o.userData.part }));
    const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    const lids = new Mesh(skin.geometry, material);
    for (const side of [-1, 1]) {
      let innerWhite, innerIris;
      for (let i = 30; i < 104; i++) {
        const x = i / 40;
        ray.ray.origin.set(side * x, P.eyeY - 0.06, 18);
        const eye = ray.intersectObjects(eyes)[0], lid = ray.intersectObject(lids)[0];
        if (!eye || !lid || lid.distance < eye.distance) continue;
        if (eye.object.name === "Sclera") innerWhite ??= x;
        else { innerIris = x; break; }
      }
      assert.ok(innerIris - innerWhite >= minimumWhite, `${gender} side ${side}: ${innerIris - innerWhite} game units of inner sclera`);
    }
    P.dispose();
  }
  material.dispose();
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
    if (nose < 0 && p.getY(i) > 66.0 && p.getY(i) < 67.6 && p.getZ(i) > 4.6) nose = i;
    if (hand < 0 && p.getY(i) < 40 && Math.abs(p.getX(i)) > 15) hand = i;
  }
  const dir = (g, i) => new Vector3().fromBufferAttribute(g.attributes.normal, i);
  assert.ok(dir(far, nose).distanceTo(dir(near, nose)) > 0.01);
  assert.ok(dir(far, hand).distanceTo(dir(near, hand)) < 1e-6);
  P.setInkDetail(true);
  assert.equal(skin.geometry, near);
  P.dispose();
});

test("faces use their modeled detail when the game can draw it at the current zoom", async () => {
  await loadModel();
  const view = { entities: { people: new Map() }, scene: new Scene(), g: { H: 900 }, dpr: 1,
    camera: { top: 265, bottom: -265 } };
  const draw = () => View3D.prototype.syncPerson3d.call(view, "me", { look: {}, x: 20, y: 20 }, 0);
  draw();
  const P = view.entities.people.get("me");
  assert.equal(P.inkDetail, false, "normal play uses the small-face treatment");
  view.camera.top = 150;
  view.camera.bottom = -150;
  draw();
  assert.equal(P.inkDetail, true, "zooming in restores the modeled features");
  view.dpr = 0.8;
  draw();
  assert.equal(P.inkDetail, false, "detail tracks rendered pixels when graphics quality drops");
  P.dispose();
});

test("small gameplay faces have dedicated feature paint that follows the selected skin and face preset", async () => {
  for (const gender of ["male", "female"]) await loadModel(gender);
  const look = { gender: "male", skin: "#995f44" };
  const P = makeColonist(look);
  const skin = () => P.root.getObjectsByProperty("isSkinnedMesh", true).find((mesh) => mesh.userData.part === "Skin");
  const full = skin().material;
  P.setInkDetail(false);
  const small = skin().material;
  assert.notEqual(small, full);
  assert.equal(small.color.getHexString(), "995f44");
  P.setLook({ ...look, facial_hair: "short-beard" });
  assert.notEqual(skin().material, small);
  P.setLook(look);
  assert.equal(skin().material, small);
  P.setLook({ gender: "female", skin: "#995f44", makeup: "berry" });
  const madeUp = skin().material;
  P.setInkDetail(true);
  assert.notEqual(skin().material, madeUp);
  P.setInkDetail(false);
  assert.equal(skin().material, madeUp);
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

test("both adult colonists have grounded ~7-head proportions and natural unpainted lip warmth", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    const pos = skin.geometry.attributes.position;
    let crown = -Infinity, chin = Infinity;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      crown = Math.max(crown, y);
      if (Math.abs(x) < 0.9 && z > 1.2 && y > P.eyeY - 9 && y < P.eyeY - 2) chin = Math.min(chin, y);
    }
    const headsTall = crown / (crown - chin);
    assert.ok(headsTall > 6.85 && headsTall < 7.35, `${gender} is ${headsTall.toFixed(2)} heads tall`);
    assert.ok(skin.inkGeometry && skin.inkGeometry !== skin.geometry, `${gender} uses close-up smoothed ink geometry`);
    // Relaxed contrapposto idle stance: unlocked left knee and subtle torso turn
    P.animate({ moving: false, phase: 0, time: 0 });
    assert.ok(P.knees[1].rotation.x > 0.05 && P.knees[1].rotation.x > P.knees[0].rotation.x, "idle stance unlocks one knee");
    P.dispose();
  }
});

test("hairstyles use selective smoothed ink geometry, un-inked buzzed stubble, dedicated hair luster, and scarf clearance", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender, style: "undercut", cosmetic: "scarf" });
    let hairMesh = null, stubbleMesh = null, browsMesh = null;
    P.root.traverse((o) => {
      if (!o.isMesh) return;
      if (o.userData.part === "Hair" && o.visible) hairMesh = o;
      if (o.userData.part === "Stubble" && o.visible) stubbleMesh = o;
      if (o.userData.part === "Brows") browsMesh = o;
    });
    assert.ok(hairMesh && stubbleMesh && browsMesh, `${gender} undercut exposes Hair and Stubble`);
    assert.equal(stubbleMesh.userData.noInk, true, "buzzed stubble never draws a dark cap outline");
    assert.equal(hairMesh.userData.noInk, false, "hair keeps silhouette and major lock ink");
    assert.ok(hairMesh.inkGeometry && hairMesh.inkGeometry !== hairMesh.geometry, "hair uses smoothed ink normals");
    assert.notEqual(hairMesh.material.gradientMap, browsMesh.material.gradientMap, "hair has its own richer cel ramp");

    for (const style of ["long", "long-curly", "braid", "tied-back", "wavy"]) {
      P.setLook({ gender, style, cosmetic: "scarf" });
      let scarfInfluence = null;
      P.root.getObjectByName(`Hair_${style}`).traverse((o) => {
        if (o.isMesh && o.userData.part === "Hair" && o.morphTargetDictionary?.scarf !== undefined) {
          scarfInfluence = o.morphTargetInfluences[o.morphTargetDictionary.scarf];
        }
      });
      assert.equal(scarfInfluence, 1, `${gender} ${style} lifts cleanly over the Starlight scarf`);
    }
    P.dispose();
  }
});

test("long-curly cascades past the shoulders, coils stands distinct from short curly, and tied-back has a full 3D ponytail", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const boundsFor = (style) => {
      const P = makeDrawnColonist({ gender, style });
      standing(P);
      const box = new Box3();
      const v = new Vector3();
      P.root.getObjectByName(`Hair_${style}`).traverse((o) => {
        if (!o.isMesh || o.userData.part !== "Hair") return;
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          if (o.isSkinnedMesh) o.getVertexPosition(i, v);
          else v.fromBufferAttribute(pos, i);
          v.applyMatrix4(o.matrixWorld);
          box.expandByPoint(v);
        }
      });
      P.dispose();
      return box;
    };

    const curlyBox = boundsFor("curly");
    const longCurlyBox = boundsFor("long-curly");
    const coilsBox = boundsFor("coils");

    assert.ok(curlyBox.min.y - longCurlyBox.min.y > 7.0, `${gender} long-curly drapes far lower than short curly`);
    assert.ok(coilsBox.max.y - curlyBox.max.y > 0.95, `${gender} coils halo rises prouder than short curly`);
    assert.ok((coilsBox.max.x - coilsBox.min.x) - (curlyBox.max.x - curlyBox.min.x) > 1.5, `${gender} coils has a fuller rounded cloud than curly`);

    // Verify tied-back ponytail has true 3D depth in side view (not paper-thin 2D)
    const P = makeDrawnColonist({ gender, style: "tied-back" });
    standing(P);
    let tailMinX = Infinity, tailMaxX = -Infinity, tailMinZ = Infinity, tailMaxZ = -Infinity;
    const v = new Vector3();
    P.root.getObjectByName("Hair_tied-back").traverse((o) => {
      if (!o.isMesh || o.userData.part !== "Hair") return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
        if (v.z < -2.5 && v.y < P.eyeY - 2.0 && v.y > P.eyeY - 7.5) {
          tailMinX = Math.min(tailMinX, v.x); tailMaxX = Math.max(tailMaxX, v.x);
          tailMinZ = Math.min(tailMinZ, v.z); tailMaxZ = Math.max(tailMaxZ, v.z);
        }
      }
    });
    const tailW = tailMaxX - tailMinX, tailD = tailMaxZ - tailMinZ;
    assert.ok(tailD > 1.2 && tailD / tailW > 0.55, `${gender} tied-back ponytail is plump in 3D (depth ${tailD.toFixed(2)} vs width ${tailW.toFixed(2)})`);
    P.dispose();

    // Classic 3D fallback also builds long-curly cleanly
    const C = makeColonist({ gender, style: "long-curly", cosmetic: "something-new" });
    assert.equal(C.kind, "classic");
    C.dispose();
  }
});

test("forehead hairlines stay notch-free without extra crown height, long/wavy/long-curly hang strictly down the back, and the braid hangs straight with gravity", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);

    // 1. Long, wavy, and long-curly keep 100% of their hanging locks behind the shoulders (z < 0 below shoulder height)
    for (const style of ["long", "wavy", "long-curly"]) {
      const P = makeDrawnColonist({ gender, style });
      standing(P);
      const shoulderCutY = P.eyeY - 6.8;
      const v = new Vector3();
      let maxFrontZBelowShoulders = -Infinity;
      P.root.getObjectByName(`Hair_${style}`).traverse((o) => {
        if (!o.isMesh || o.userData.part !== "Hair") return;
        const pos = o.geometry.attributes.position;
        for (let i = 0; i < pos.count; i++) {
          o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
          if (v.y < shoulderCutY) maxFrontZBelowShoulders = Math.max(maxFrontZBelowShoulders, v.z);
        }
      });
      assert.ok(maxFrontZBelowShoulders < 0.0, `${gender} ${style} hangs strictly down the back (max z=${maxFrontZBelowShoulders.toFixed(2)})`);
      P.dispose();
    }

    // 2. Forehead hairline on Hair_long stays cleanly proud of forehead skin across x in [-1.5..+1.5] (zero notch!)
    const PL = makeDrawnColonist({ gender, style: "long", height: 82, build: 100, shoulders: 58 });
    standing(PL);
    const skin = PL.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    const hair = [];
    PL.root.getObjectByName("Hair_long").traverse((o) => { if (o.isMesh && o.userData.part === "Hair") hair.push(o); });
    const fhY = PL.eyeY + (gender === "female" ? 2.42 : 2.58);
    const v = new Vector3();
    for (const x0 of [-1.0, -0.5, 0.0, 0.5, 1.0]) {
      let skinZ = -Infinity, hairZ = -Infinity;
      const sp = skin.geometry.attributes.position;
      for (let i = 0; i < sp.count; i++) {
        skin.getVertexPosition(i, v);
        if (Math.abs(v.x - x0) < 0.28 && Math.abs(v.y - fhY) < 0.30 && v.z > 2.0) skinZ = Math.max(skinZ, v.z);
      }
      for (const hm of hair) {
        const hp = hm.geometry.attributes.position;
        for (let i = 0; i < hp.count; i++) {
          hm.getVertexPosition(i, v);
          if (Math.abs(v.x - x0) < 0.28 && Math.abs(v.y - fhY) < 0.30 && v.z > 2.0) hairZ = Math.max(hairZ, v.z);
        }
      }
      assert.ok(hairZ - skinZ > 0.06, `${gender} forehead hairline at x=${x0} clears skin by ${(hairZ - skinZ).toFixed(3)}`);
    }
    PL.dispose();

    // 3. Braid hangs straight vertically with gravity below the upper-back apex (does not curve forward into the lower back)
    const PB = makeDrawnColonist({ gender, style: "braid" });
    standing(PB);
    let midBackZ = 0, midN = 0, lowBackZ = 0, lowN = 0;
    const apexY = PB.eyeY - (gender === "female" ? 8.2 : 10.0);
    const tipY = PB.eyeY - (gender === "female" ? 13.0 : 12.2);
    PB.root.getObjectByName("Hair_braid").traverse((o) => {
      if (!o.isMesh || o.userData.part !== "Hair") return;
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        o.getVertexPosition(i, v).applyMatrix4(o.matrixWorld);
        if (Math.abs(v.y - apexY) < 0.6) { midBackZ += v.z; midN++; }
        if (Math.abs(v.y - tipY) < 0.6) { lowBackZ += v.z; lowN++; }
      }
    });
    const driftForward = (lowBackZ / lowN) - (midBackZ / midN);
    assert.ok(Math.abs(driftForward) < 0.35, `${gender} braid hangs straight with gravity (z drift ${driftForward.toFixed(2)})`);
    PB.dispose();
  }
});

test("living eyes blink cleanly, shift gaze on iris and pupil, and keep static time=0 open", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    const iris = P.faceDetail.find((o) => o.userData.part === "Iris");
    const sclera = P.faceDetail.find((o) => o.userData.part === "Sclera");
    assert.equal(skin.morphTargetInfluences[skin.morphTargetDictionary.blink], 0);
    assert.equal(iris.morphTargetInfluences[iris.morphTargetDictionary.gaze_x], 0);

    // Explicit blink closes skin lids linearly and tucks eyeball cubically
    P.animate({ moving: false, phase: 0, time: 0, blink: 0.5 });
    assert.ok(Math.abs(skin.morphTargetInfluences[skin.morphTargetDictionary.blink] - 0.5) < 1e-6);
    assert.ok(Math.abs(iris.morphTargetInfluences[iris.morphTargetDictionary.blink] - 0.125) < 1e-6);

    // Gaze shifts iris horizontally while sclera has zero gaze displacement
    P.animate({ moving: false, phase: 0, time: 0, blink: 0, gaze: [0, 0] });
    P.root.updateMatrixWorld(true);
    iris.skeleton?.update(); sclera.skeleton?.update();
    const v0 = new Vector3(), v1 = new Vector3(), s0 = new Vector3(), s1 = new Vector3();
    const idx = Array.from({ length: iris.geometry.attributes.position.count }, (_, i) => i)
      .find((i) => iris.geometry.attributes.position.getX(i) > 0);
    iris.getVertexPosition(idx, v0);
    sclera.getVertexPosition(0, s0);
    P.animate({ moving: false, phase: 0, time: 0, blink: 0, gaze: [0.65, -0.25] });
    P.root.updateMatrixWorld(true);
    iris.skeleton?.update(); sclera.skeleton?.update();
    iris.getVertexPosition(idx, v1);
    sclera.getVertexPosition(0, s1);
    assert.ok(v1.x - v0.x > 0.025, `${gender} iris shifts +X on positive gaze_x (${(v1.x - v0.x).toFixed(4)})`);
    assert.ok(s1.distanceTo(s0) < 1e-5, `${gender} sclera stays stationary during gaze shift`);
    P.dispose();
  }
});

test("expressions and reactive gameplay actions drive smile, focus, and wry smirk morphs", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender, expression: "bright" });
    const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    const brows = P.faceDetail.find((o) => o.userData.part === "Brows");
    assert.equal(skin.morphTargetInfluences[skin.morphTargetDictionary.expr_smile], 1);
    assert.equal(brows.morphTargetInfluences[brows.morphTargetDictionary.expr_smile], 1);

    P.setLook({ gender, expression: "wry" });
    P.animate({ moving: false, phase: 0, time: 0 });
    assert.ok(skin.morphTargetInfluences[skin.morphTargetDictionary.expr_smirk] > 0.9);

    // Calm avatar reacts automatically with warm smile on wave/offer and focus on scrub/gather
    P.setLook({ gender, expression: "calm" });
    for (let step = 0; step < 25; step++) P.animate({ moving: false, phase: 0, time: 0.5 + step * 0.05, act: "wave" });
    assert.ok(skin.morphTargetInfluences[skin.morphTargetDictionary.expr_smile] > 0.75, `${gender} smiles warmly when waving`);
    for (let step = 0; step < 30; step++) P.animate({ moving: false, phase: 0, time: 2.0 + step * 0.05, act: "gather" });
    assert.ok(skin.morphTargetInfluences[skin.morphTargetDictionary.expr_focus] > 0.60, `${gender} focuses when gathering`);
    P.dispose();
  }
});

test("all four idle stances pose distinctly and hand-on-hip rests cleanly at the outer hip across builds", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const handX = {};
    for (const stance of ["relaxed", "confident", "easygoing", "attentive"]) {
      const P = makeDrawnColonist({ gender, stance });
      standing(P);
      let handR = null;
      P.root.traverse((o) => { if (o.isBone && o.name === "Hand_R") handR = o; });
      const wp = handR.getWorldPosition(new Vector3());
      handX[stance] = { x: wp.x, y: wp.y, pelvisX: P.body.position.x };
      P.dispose();
    }
    assert.ok(handX.confident.y > handX.relaxed.y + 3.8, `${gender} confident stance raises right hand onto hip`);
    assert.ok(handX.easygoing.pelvisX > 0.3 && handX.relaxed.pelvisX < -0.1, `${gender} easygoing shifts weight opposite relaxed`);
    assert.ok(Math.abs(handX.attentive.pelvisX) < 0.05, `${gender} attentive stands centered`);

    // Verify Hand on hip widens outward automatically when build=100 & hips=100
    const P50 = makeDrawnColonist({ gender, stance: "confident", build: 50, hips: 50 });
    const P100 = makeDrawnColonist({ gender, stance: "confident", build: 100, hips: 100 });
    standing(P50); standing(P100);
    let h50 = null, h100 = null;
    P50.root.traverse((o) => { if (o.isBone && o.name === "Hand_R") h50 = o; });
    P100.root.traverse((o) => { if (o.isBone && o.name === "Hand_R") h100 = o; });
    assert.ok(h100.getWorldPosition(new Vector3()).x < h50.getWorldPosition(new Vector3()).x - 0.8,
      `${gender} hand-on-hip tracks outward with fuller build`);
    P50.dispose(); P100.dispose();
  }
});

test("smiles and smirks curve monotonically upward through the outer mouth corners without mid-lip sneer hooks", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    for (const expression of ["warm", "bright", "wry"]) {
      const P = makeDrawnColonist({ gender, expression });
      P.animate({ moving: false, phase: 0, time: 0 });
      P.root.updateMatrixWorld(true);
      const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
      const lips = P.faceDetail.find((o) => o.userData.part === "Lips");
      skin.skeleton?.update(); lips.skeleton?.update();

      const lp = lips.geometry.attributes.position;
      let mw = 0, mcY = 0;
      for (let i = 0; i < lp.count; i++) { mw = Math.max(mw, Math.abs(lp.getX(i))); mcY += lp.getY(i) / lp.count; }

      // Measure morphed vertical delta dy(x) from center (x=0) through mid-lip (0.55*mw), lip end (0.95*mw), and Body outer commissure (1.25*mw)
      const v0 = new Vector3(), v1 = new Vector3();
      const sp = skin.geometry.attributes.position;
      const meanDeltaY = (xTarget, tol) => {
        let sum = 0, n = 0;
        for (let i = 0; i < sp.count; i++) {
          const bx = sp.getX(i), by = sp.getY(i), bz = sp.getZ(i);
          if (Math.abs(bx - xTarget) < tol && Math.abs(by - mcY) < 0.22 && bz > 3.8) {
            v0.fromBufferAttribute(sp, i);
            skin.getVertexPosition(i, v1);
            // Compare pure morph vertical lift relative to neutral bind pose
            sum += (v1.y - v0.y);
            n++;
          }
        }
        return sum / Math.max(1, n);
      };
      // Reset head/body pose offset by sampling neutral calm at same xTarget
      const Pcalm = makeDrawnColonist({ gender, expression: "calm" });
      Pcalm.animate({ moving: false, phase: 0, time: 0 });
      Pcalm.root.updateMatrixWorld(true);
      const skinCalm = Pcalm.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
      skinCalm.skeleton?.update();
      const liftAt = (xTarget, tol = 0.11) => {
        let sum = 0, n = 0;
        for (let i = 0; i < sp.count; i++) {
          const bx = sp.getX(i), by = sp.getY(i), bz = sp.getZ(i);
          if (Math.abs(bx - xTarget) < tol && Math.abs(by - mcY) < 0.24 && bz > 3.8) {
            skinCalm.getVertexPosition(i, v0);
            skin.getVertexPosition(i, v1);
            sum += (v1.y - v0.y);
            n++;
          }
        }
        assert.ok(n > 0, `${gender} has vertices at x=${xTarget.toFixed(2)}`);
        return sum / n;
      };

      const dCenter = liftAt(0.0, 0.12);
      const dMid    = liftAt(mw * 0.55, 0.12);
      const dTip    = liftAt(mw * 0.95, 0.12);
      const dComm   = liftAt(mw * 1.25, 0.14);
      assert.ok(dCenter < dMid && dMid < dTip && dTip < dComm,
        `${gender} ${expression} rises monotonically to outer corner: [${[dCenter, dMid, dTip, dComm].map((x) => x.toFixed(3)).join(" < ")}]`);
      Pcalm.dispose();
      P.dispose();
    }
  }
});

test("3D beards add real forward volume, stay off female bodies, and keep mustaches from curling up in a smile", async () => {
  await loadModel("male");
  await loadModel("female");
  const P = makeDrawnColonist({ gender: "male", facial_hair: "none" });
  const shownBeards = (root) => {
    const list = [];
    root.traverse((o) => {
      const n = o.parent?.name?.startsWith("Beard_") ? o.parent.name : o.name?.startsWith("Beard_") ? o.name : null;
      if (o.isMesh && n && o.visible) list.push(n);
    });
    return [...new Set(list)];
  };
  assert.deepEqual(shownBeards(P.root), []);
  P.setLook({ gender: "male", facial_hair: "stubble" });
  assert.deepEqual(shownBeards(P.root), [], "stubble stays a skin layer without a 3D beard shell");

  const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
  for (const style of ["mustache", "goatee", "short-beard", "full-beard"]) {
    P.setLook({ gender: "male", facial_hair: style, expression: "calm" });
    P.animate({ moving: false, phase: 0, time: 0 });
    P.root.updateMatrixWorld(true);
    assert.deepEqual(shownBeards(P.root), [`Beard_${style}`]);
    const bMesh = P.root.getObjectByName(`Beard_${style}`).getObjectsByProperty("isMesh", true)[0];
    bMesh.skeleton?.update(); skin.skeleton?.update();
    const v = new Vector3();
    let maxBeardZ = -Infinity, maxPhiltrumSkinZ = -Infinity;
    for (let i = 0; i < bMesh.geometry.attributes.position.count; i++) {
      bMesh.getVertexPosition(i, v);
      if (Math.abs(v.x) < 0.5 && v.y > 65.55 && v.y < 66.15) maxBeardZ = Math.max(maxBeardZ, v.z);
    }
    for (let i = 0; i < skin.geometry.attributes.position.count; i++) {
      skin.getVertexPosition(i, v);
      if (Math.abs(v.x) < 0.5 && v.y > 65.55 && v.y < 66.15) maxPhiltrumSkinZ = Math.max(maxPhiltrumSkinZ, v.z);
    }
    assert.ok(maxBeardZ - maxPhiltrumSkinZ > 0.22, `${style} projects ${(maxBeardZ - maxPhiltrumSkinZ).toFixed(3)} units proud of upper-lip skin`);
  }

  // Verify smiling does NOT curl the outer 3D mustache tips upward above the inner mustache!
  P.setLook({ gender: "male", facial_hair: "mustache", expression: "bright" });
  P.animate({ moving: false, phase: 0, time: 0 });
  P.root.updateMatrixWorld(true);
  const stache = P.root.getObjectByName("Beard_mustache").getObjectsByProperty("isMesh", true)[0];
  stache.skeleton?.update();
  const v = new Vector3();
  let midY = 0, midN = 0, wingY = 0, wingN = 0;
  const sp = stache.geometry.attributes.position;
  for (let i = 0; i < sp.count; i++) {
    stache.getVertexPosition(i, v);
    const ax = Math.abs(sp.getX(i));
    if (ax > 0.15 && ax < 0.45) { midY += v.y; midN++; }
    if (ax > 1.05 && ax < 1.38) { wingY += v.y; wingN++; }
  }
  assert.ok((wingY / wingN) < (midY / midN) - 0.15,
    `smiling mustache keeps downward chevron arch (wingY=${(wingY / wingN).toFixed(2)} < midY=${(midY / midN).toFixed(2)})`);
  P.dispose();

  const PF = makeDrawnColonist({ gender: "female", facial_hair: "full-beard" });
  assert.deepEqual(shownBeards(PF.root), [], "3D beards stay hidden on female figure");
  PF.dispose();
});

test("3D glasses fit both bodies, freckles and character lines vary skin paint, and overshirt hem clears trousers", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender });
    const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    const plainMat = skin.material;

    // Glasses toggle cleanly
    for (const g of ["round", "horn", "halfrim"]) {
      P.setLook({ gender, glasses: g });
      const active = [];
      P.root.traverse((o) => {
        const n = o.parent?.name?.startsWith("Glasses_") ? o.parent.name : o.name?.startsWith("Glasses_") ? o.name : null;
        if (o.isMesh && n && o.visible) active.push(n);
      });
      assert.deepEqual([...new Set(active)], [`Glasses_${g}`], `${gender} shows Glasses_${g}`);
    }

    // Freckles and character lines produce distinct materials while none restores plainMat
    P.setLook({ gender, freckles: "sunkissed" });
    const freckMat = skin.material;
    assert.notEqual(freckMat, plainMat);
    P.setLook({ gender, freckles: "sunkissed", lines: "seasoned" });
    assert.notEqual(skin.material, freckMat);
    P.setLook({ gender, freckles: "none", lines: "none" });
    assert.equal(skin.material, plainMat);
    P.dispose();

    // Overshirt torso hem clears Trousers radially at build=50 and build=100, hips=100
    for (const [build, hips] of [[50, 50], [100, 100]]) {
      const PO = makeDrawnColonist({ gender, top: "overshirt", trousers: "work", build, hips });
      standing(PO);
      const ov = PO.root.getObjectByName("Overshirt").getObjectsByProperty("isMesh", true)[0];
      const tr = PO.root.getObjectByName("Trousers").getObjectsByProperty("isMesh", true)[0];
      ov.skeleton?.update(); tr.skeleton?.update();
      const v = new Vector3();
      let ovMaxX = 0, trMaxX = 0;
      for (let i = 0; i < ov.geometry.attributes.position.count; i++) {
        const bx = ov.geometry.attributes.position.getX(i), by = ov.geometry.attributes.position.getY(i);
        if (Math.abs(bx) < 7.2 && by >= 38.0 && by <= 40.4) {
          ov.getVertexPosition(i, v);
          ovMaxX = Math.max(ovMaxX, Math.abs(v.x));
        }
      }
      for (let i = 0; i < tr.geometry.attributes.position.count; i++) {
        const bx = tr.geometry.attributes.position.getX(i), by = tr.geometry.attributes.position.getY(i);
        if (Math.abs(bx) < 7.2 && by >= 38.0 && by <= 40.4) {
          tr.getVertexPosition(i, v);
          trMaxX = Math.max(trMaxX, Math.abs(v.x));
        }
      }
      if (ovMaxX > 0 && trMaxX > 0) {
        assert.ok(ovMaxX > trMaxX + 0.12, `${gender} b=${build} overshirt hem (${ovMaxX.toFixed(2)}) clears trousers (${trMaxX.toFixed(2)})`);
      }
      PO.dispose();
    }
  }
});

test("3D mustaches and beards suppress legacy 2D mustache skin paint on drawn figures while keeping stubble", async () => {
  await loadModel("male");
  for (const style of ["mustache", "goatee", "short-beard", "full-beard"]) {
    const P = makeDrawnColonist({ gender: "male", facial_hair: style });
    const skinMat = P.root.getObjectsByProperty("isSkinnedMesh", true).find((m) => m.userData.part === "Skin").material;
    const shader = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>" };
    skinMat.onBeforeCompile(shader);
    assert.ok(shader.uniforms.uEyeBall.value.w > 0.5, "drawn model provides 3D eyeball metrics");
    assert.ok(shader.uniforms.uFaceStyle.value.x >= 2, `${style} sets beard style >= 2`);
    assert.ok(shader.fragmentShader.includes("if (uEyeBall.w > 0.0 && !isStubble) return skin;"),
      `${style} suppresses legacy 2D painted mustache on the drawn 3D skin`);
    P.dispose();
  }
});

test("hairstyles align scalp-root ink normals with forehead skin, retain 3D lock relief, and paint flow-aligned strand sheen", async () => {
  for (const gender of ["male", "female"]) {
    await loadModel(gender);
    const P = makeDrawnColonist({ gender, style: "long" });
    const skin = P.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Skin");
    const hair = P.root.getObjectByName("Hair_long").getObjectsByProperty("isMesh", true).find((o) => o.userData.part === "Hair");
    const sPos = skin.inkGeometry.attributes.position, sNor = skin.inkGeometry.attributes.normal;
    const hPos = hair.inkGeometry.attributes.position, hBaseNor = hair.geometry.attributes.normal, hInkNor = hair.inkGeometry.attributes.normal;

    // 1. Scalp-hairline root vertices on the forehead align their ink normal with forehead skin (eliminating dark helmet rim)
    const fhY = P.eyeY + (gender === "female" ? 2.42 : 2.58);
    let rootAligned = 0, rootChecked = 0;
    for (let i = 0; i < hPos.count; i++) {
      const hx = hPos.getX(i), hy = hPos.getY(i), hz = hPos.getZ(i);
      if (Math.abs(hx) > 1.3 || Math.abs(hy - fhY) > 0.35 || hz < 2.2 || hBaseNor.getY(i) <= 0 || hBaseNor.getZ(i) <= 0.5) continue;
      let bestD2 = Infinity, bestJ = -1;
      for (let j = 0; j < sPos.count; j++) {
        const dy = sPos.getY(j) - hy;
        if (Math.abs(dy) > 0.25) continue;
        const d2 = (sPos.getX(j) - hx) ** 2 + dy * dy + (sPos.getZ(j) - hz) ** 2;
        if (d2 < bestD2) { bestD2 = d2; bestJ = j; }
      }
      if (bestJ >= 0 && bestD2 < 0.058) {
        rootChecked++;
        const dot = hInkNor.getX(i) * sNor.getX(bestJ) + hInkNor.getY(i) * sNor.getY(bestJ) + hInkNor.getZ(i) * sNor.getZ(bestJ);
        if (dot > 0.90) rootAligned++;
      }
    }
    assert.ok(rootChecked >= 2 && rootAligned === rootChecked,
      `${gender} feathered forehead hairline ink normals align with skin (${rootAligned}/${rootChecked})`);

    // 2. Sculpted crown locks on short & cropped retain crisp lock-to-lock normal relief (not flattened to a single sphere)
    for (const style of ["short", "cropped", "side-part"]) {
      P.setLook({ gender, style });
      const hm = P.root.getObjectByName(`Hair_${style}`).getObjectsByProperty("isMesh", true).find((o) => o.userData.part === "Hair");
      const pos = hm.geometry.attributes.position, nor = hm.geometry.attributes.normal;
      let nonRadial = 0, crownCount = 0;
      const hcY = P.eyeY + 1.0, hcZ = 0.42;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
        if (y < P.eyeY + 2.4) continue;
        crownCount++;
        const rx = x, ry = y - hcY, rz = z - hcZ;
        const rlen = Math.hypot(rx, ry, rz) || 1;
        const dotRad = (nor.getX(i) * rx + nor.getY(i) * ry + nor.getZ(i) * rz) / rlen;
        if (dotRad < 0.86) nonRadial++;
      }
      assert.ok(crownCount > 50 && nonRadial / crownCount > 0.22,
        `${gender} ${style} has 3D sculpted lock relief across the crown (${nonRadial}/${crownCount})`);
    }

    // 3. Hair shader compiles with crown-to-tip flow-aligned strand brushstrokes and broken ribbon highlights
    const hairMat = hair.material;
    const shader = {
      uniforms: {},
      vertexShader: "#include <common>\n#include <begin_vertex>",
      fragmentShader: "#include <common>\n#include <color_fragment>\n#include <lights_fragment_end>",
    };
    hairMat.onBeforeCompile(shader);
    assert.ok(shader.fragmentShader.includes("hairFlowP") && shader.fragmentShader.includes("sheenRibbon"),
      "hair paint uses flow-aligned strand brushstrokes and broken ribbon sheen");
    P.dispose();
  }
});

test("female chest drapes with a natural teardrop profile, dual-mound contour, and clip-free garment layers across builds", async () => {
  await loadModel("female");
  await loadModel("male");

  for (const build of [0, 50, 100]) {
    const PF = makeDrawnColonist({ gender: "female", top: "field-jacket", build });
    standing(PF);
    const shirt = PF.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.name === "Shirt" || o.parent?.name === "Shirt");
    shirt.skeleton?.update();
    const pos = shirt.geometry.attributes.position, nor = shirt.geometry.attributes.normal;
    const v = new Vector3();

    let clavZ = -Infinity, sternumApexZ = -Infinity, peakApexZ = -Infinity, waistApexZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getZ(i) < 1.0 || nor.getZ(i) < 0.15) continue;
      shirt.getVertexPosition(i, v);
      const ax = Math.abs(v.x);
      if (ax < 0.7 && v.y > 55.8 && v.y < 57.0) clavZ = Math.max(clavZ, v.z);
      if (ax < 0.55 && v.y > 50.5 && v.y < 51.9) sternumApexZ = Math.max(sternumApexZ, v.z);
      const rx = Math.abs(pos.getX(i)), ry = pos.getY(i);
      if (rx > 1.80 && rx < 2.70 && ry > 50.5 && ry < 51.9) peakApexZ = Math.max(peakApexZ, v.z);
      if (rx > 1.80 && rx < 2.70 && ry > 45.2 && ry < 46.8) waistApexZ = Math.max(waistApexZ, v.z);
    }

    // 1. Calm anatomical clavicle slope (no high pigeon-chest balloon under collar)
    assert.ok(peakApexZ > clavZ + 1.15, `build=${build} teardrop bust apex (${peakApexZ.toFixed(2)}) sits cleanly forward of upper clavicle (${clavZ.toFixed(2)})`);
    // 2. Natural dual-mound contour (twin bust peaks at |x|~2.24 project ahead of center sternum; no central monobust loaf)
    assert.ok(peakApexZ > sternumApexZ + 0.32, `build=${build} dual-mound apex (${peakApexZ.toFixed(2)}) projects ahead of sternum (${sternumApexZ.toFixed(2)})`);
    // 3. Natural bust-over-waist projection without jutting out like an exaggerated prow
    assert.ok(peakApexZ > waistApexZ + 1.10 && peakApexZ < (build === 100 ? 7.35 : 6.25), `build=${build} bust-over-waist relief (${(peakApexZ - waistApexZ).toFixed(2)}) stays grounded`);
    PF.dispose();

    // 4. Open Overshirt Tee and Work Vest V-neck insert stay strictly proud of underlying Shirt/Front at every build
    const PO = makeDrawnColonist({ gender: "female", top: "overshirt", build });
    standing(PO);
    const ovShirt = PO.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => (o.name === "Shirt" || o.parent?.name === "Shirt") && o.userData.part === "Shirt");
    const tee = PO.root.getObjectByName("Overshirt").getObjectsByProperty("isMesh", true).find((o) => o.userData.part === "Tee");
    ovShirt.skeleton?.update(); tee.skeleton?.update();
    let shMidZ = -Infinity, teeMidZ = -Infinity;
    for (let i = 0; i < ovShirt.geometry.attributes.position.count; i++) {
      if (ovShirt.geometry.attributes.position.getZ(i) < 1.0) continue;
      ovShirt.getVertexPosition(i, v);
      if (Math.abs(v.x) < 0.45 && v.y > 50.6 && v.y < 51.8) shMidZ = Math.max(shMidZ, v.z);
    }
    for (let i = 0; i < tee.geometry.attributes.position.count; i++) {
      tee.getVertexPosition(i, v);
      if (Math.abs(v.x) < 0.45 && v.y > 50.6 && v.y < 51.8) teeMidZ = Math.max(teeMidZ, v.z);
    }
    assert.ok(teeMidZ > shMidZ + 0.08, `build=${build} Overshirt Tee (${teeMidZ.toFixed(2)}) stays cleanly proud of Shirt (${shMidZ.toFixed(2)})`);
    PO.dispose();
  }

  // 5. Female cloth paint enables uFemCloth drape shading while male cloth paint keeps uFemCloth = 0
  const PFc = makeDrawnColonist({ gender: "female", top: "field-jacket" });
  const PMc = makeDrawnColonist({ gender: "male", top: "field-jacket" });
  const fShirtMat = PFc.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Shirt").material;
  const mShirtMat = PMc.root.getObjectsByProperty("isSkinnedMesh", true).find((o) => o.userData.part === "Shirt").material;
  const fSh = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>" };
  const mSh = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "#include <common>\n#include <color_fragment>" };
  fShirtMat.onBeforeCompile(fSh);
  mShirtMat.onBeforeCompile(mSh);
  assert.equal(fSh.uniforms.uFemCloth.value, 1.0);
  assert.equal(mSh.uniforms.uFemCloth.value, 0.0);
  PFc.dispose();
  PMc.dispose();
});

test("grounded movement cushions weight after heel strike, settles stops without hip pops, damps tool-arm swing, banks turns, and breathes with rooted boots", async () => {
  await loadModel("female");
  await loadModel("male");

  // 1. Weight-acceptance cushion: pelvis dips lower during weight acceptance (u=0.13) than at initial heel strike (u=0.00)
  const PW = makeColonist({ gender: "female", stance: "easygoing" });
  for (let i = 0; i < 40; i++) PW.animate({ moving: true, slow: true, phase: 0 });
  PW.animate({ moving: true, slow: true, phase: 0.0 });
  const strikePelvisY = PW.body.position.y;
  PW.animate({ moving: true, slow: true, phase: 0.13 * Math.PI * 2 });
  const settlePelvisY = PW.body.position.y;
  assert.ok(settlePelvisY < strikePelvisY - 0.15,
    `hips cushion downward after heel strike (settle=${settlePelvisY.toFixed(2)} < strike=${strikePelvisY.toFixed(2)})`);

  // 2. Pop-free walk-to-idle transition: frame-to-frame pelvisX step stays smooth (< 0.16 per frame) all the way to full rest
  let prevX = PW.body.position.x, maxJumpX = 0, lateJumpX = 0;
  for (let i = 0; i < 60; i++) {
    PW.animate({ moving: false, slow: true, phase: 0.13 * Math.PI * 2, time: 0 });
    const curX = PW.body.position.x, stepX = Math.abs(curX - prevX);
    maxJumpX = Math.max(maxJumpX, stepX);
    if (i >= 15) lateJumpX = Math.max(lateJumpX, stepX);
    prevX = curX;
  }
  assert.ok(maxJumpX < 0.30 && lateJumpX < 0.03 && Math.abs(prevX - 0.46) < 0.02,
    `walk-to-idle settles smoothly to easygoing stance without a late sideways pop (maxJump=${maxJumpX.toFixed(3)}, lateJump=${lateJumpX.toFixed(4)}, finalX=${prevX.toFixed(3)})`);

  // 3. Corner banking & head-lead steering when turning while walking
  for (let i = 0; i < 35; i++) PW.animate({ moving: true, slow: true, phase: 0.4 });
  PW.animate({ moving: true, slow: true, phase: 0.4, turnRate: 0 });
  const straightHeadY = PW.head.rotation.y;
  PW.animate({ moving: true, slow: true, phase: 0.4, turnRate: 2.0 });
  assert.ok(PW.body.rotation.z < -0.02 && PW.head.rotation.y > straightHeadY + 0.08,
    `turning banks body inward (${PW.body.rotation.z.toFixed(3)}) while head leads into turn`);
  PW.dispose();

  // 4. Weighted tool carry damps left tool-arm swing compared to empty-handed walk
  const PT = makeColonist({ gender: "male" });
  for (let i = 0; i < 35; i++) PT.animate({ moving: true, slow: true, phase: 0 });
  PT.animate({ moving: true, slow: true, phase: 0 });
  const freeSwingSpan = Math.abs(PT.shoulders[1].rotation.x - (PT.animate({ moving: true, slow: true, phase: Math.PI }), PT.shoulders[1].rotation.x));
  PT.setTool("broom");
  PT.animate({ moving: true, slow: true, phase: 0 });
  const toolA = PT.shoulders[1].rotation.x;
  PT.animate({ moving: true, slow: true, phase: Math.PI });
  const toolSwingSpan = Math.abs(toolA - PT.shoulders[1].rotation.x);
  assert.ok(toolSwingSpan < freeSwingSpan * 0.65,
    `carried tool damps left arm swing (${toolSwingSpan.toFixed(3)} < ${(freeSwingSpan * 0.65).toFixed(3)})`);

  // 5. Living idle (time > 0): clavicles & chest breathe visibly while planted boot ankle stays rooted horizontally
  PT.setTool("hand");
  for (let i = 0; i < 50; i++) PT.animate({ moving: false, time: 0.1 });
  const footL = PT.root.getObjectByName("Foot_L");
  PT.animate({ moving: false, time: 1.65, noBlink: true }); // near peak inhale
  PT.root.updateMatrixWorld(true);
  const inhaleClav = PT.figure.clavicles[1].rotation.z;
  const footPosA = footL.getWorldPosition(new Vector3());
  PT.animate({ moving: false, time: 4.05, noBlink: true }); // near relaxed exhale + shifted drift
  PT.root.updateMatrixWorld(true);
  const exhaleClav = PT.figure.clavicles[1].rotation.z;
  const footPosB = footL.getWorldPosition(new Vector3());
  assert.ok(inhaleClav > exhaleClav + 0.02,
    `clavicles rise gently on inhale (${inhaleClav.toFixed(4)} > ${exhaleClav.toFixed(4)})`);
  assert.ok(Math.abs(footPosA.x - footPosB.x) < 0.06,
    `idle weight drift keeps planted boots rooted horizontally (slip=${Math.abs(footPosA.x - footPosB.x).toFixed(4)})`);
  PT.dispose();
});
