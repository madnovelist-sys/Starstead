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
const STYLES = ["short", "long", "curly", "bun", "cropped", "braid", "side-part", "tied-back", "coils", "wavy", "undercut", "shaved"];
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
    let tip = -1, rim = -1;
    for (let i = 0; i < pos.count; i++) {
      if (pos.getX(i) < 4 || pos.getY(i) < P.eyeY - 2.7 || pos.getY(i) > P.eyeY + 1.3 || Math.abs(pos.getZ(i)) > 1.45) continue;
      if (tip < 0 || pos.getY(i) > pos.getY(tip)) tip = i;
      if (rim < 0 || pos.getX(i) > pos.getX(rim)) rim = i;
    }
    const vertex = (index, key, value) => {
      P.setLook({ gender, style: "bald", [key]: value });
      return skin.getVertexPosition(index, new Vector3());
    };
    assert.ok(vertex(rim, "ear_position", 100).y - vertex(rim, "ear_position", 0).y > 0.60, `${gender} ear position`);
    assert.ok(vertex(tip, "ear_shape", 100).y - vertex(tip, "ear_shape", 0).y > 0.23, `${gender} upper rim shape`);
    assert.ok(vertex(rim, "ear_size", 100).x - vertex(rim, "ear_size", 0).x > 0.30, `${gender} ear size`);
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

test("walking keeps the upper body centered over the hips on both avatar rigs", async () => {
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
      const setback = idle - aheadOfHips();
      assert.ok(setback > 0.2 && setback < 0.85, `${P.kind} upper-body setback ${setback} at phase ${phase}`);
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
    [CLASSIC_LOOK, false, 9.5], [{ gender: "female", height: 0 }, true, 6.7]];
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

test("the careful walk transfers weight toward the supporting boot", async () => {
  await loadModel();
  const P = makeColonist({});
  for (let i = 0; i < 40; i++) P.animate({ moving: true, phase: 0 });
  P.animate({ moving: true, phase: Math.PI / 2 });
  assert.ok(P.body.position.x < -0.6, "weight should move toward the right boot in midstance");
  P.animate({ moving: true, phase: 3 * Math.PI / 2 });
  assert.ok(P.body.position.x > 0.6, "weight should move toward the left boot in midstance");
  P.animate({ moving: true, slow: false, phase: Math.PI / 2 });
  assert.equal(P.body.position.x, 0, "running uses its own stride");
  P.dispose();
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
    assert.ok(cx > 1 && cx < 2.6 && r > 0.8 && r < 1.6, `eye at ${cx}, radius ${r}`);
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
    assert.ok(halfWidth > 0.8 && halfWidth < 2, `the mouth is ${2 * halfWidth} across`);
    const [line, above, below] = lips[0].toArray();
    assert.ok(line < cheek.y - 1, `the mouth at ${line}`);
    assert.ok(above > 0.2 && above < 0.8 && below > above && below < 1.2, `the lips reach ${above} up and ${below} down`);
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
    assert.ok(size.x >= 1.3 && size.y >= 0.5 && size.y / size.x < limit, `${gender} eye opening: ${size.x} × ${size.y}`);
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
    assert.ok(iris.x > 0.84 && iris.x < maxIris, `${gender} iris width ${iris.x}`);
    assert.ok(diameterRatio > 0.40 && diameterRatio < 0.61, `${gender} pupil-to-iris ratio ${diameterRatio}`);
    assert.ok(pupil.y / pupil.x > 0.78 && pupil.y / pupil.x < 1.23, `${gender} pupil width ${pupil.x}, height ${pupil.y}`);
    P.dispose();
  }
});

test("both eyes show a strip of white on the nose side of the iris", async () => {
  const material = new MeshBasicMaterial({ side: DoubleSide });
  const ray = new Raycaster(undefined, new Vector3(0, 0, -1));
  for (const [gender, minimumWhite] of [["male", 0.20], ["female", 0.27]]) {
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
