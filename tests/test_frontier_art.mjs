import assert from "node:assert/strict";
import test from "node:test";
import * as Models from "../static/js/game/models3d.js";
import { View3D } from "../static/js/game/view3d.js";
import { Box3, Vector3 } from "../static/js/vendor/three.min.js";

const { makeHuman, makeWorkbench, WORKBENCH_SURFACE } = Models;

test("the new avatar has human proportions at the existing doorway scale", () => {
  const avatar = makeHuman({ style: "short" });
  avatar.animate({});
  const body = new Box3().setFromObject(avatar.root);
  const head = new Box3().setFromObject(avatar.skull);
  const height = body.max.y - body.min.y;
  assert.ok(Math.abs(body.min.y) < 0.5);
  assert.ok(height >= 71 && height <= 75);
  assert.ok(height / (head.max.y - head.min.y) >= 6.5);
});

test("editing a face reshapes the face mesh on the same avatar rig", () => {
  const avatar = makeHuman({ face_width: 10, jaw: 5, nose: 10, eyes: 10 });
  const head = avatar.skull;
  avatar.root.updateMatrixWorld(true);
  const narrow = new Box3().setFromObject(head).getSize(new Vector3()).x;
  const beforeJaw = head.geometry.attributes.position.array.slice();
  avatar.setLook({ face_width: 90, jaw: 95, nose: 90, eyes: 90 });
  avatar.root.updateMatrixWorld(true);
  const broad = new Box3().setFromObject(head).getSize(new Vector3()).x;
  assert.ok(broad > narrow);
  assert.notDeepEqual(head.geometry.attributes.position.array, beforeJaw);
  assert.equal(avatar.skull, head);
});

test("female fit changes the face and shoulders at the same floor and door scale", () => {
  const look = { gender: "male", style: "short", top: "work-vest", jaw: 65 };
  const avatar = makeHuman(look);
  avatar.animate({});
  const first = new Box3().setFromObject(avatar.root, true);
  const shoulder = avatar.shoulders[1].getWorldPosition(new Vector3()).x;
  const maleFace = avatar.skull.geometry.attributes.position.array.slice();
  avatar.setLook({ ...look, gender: "female" });
  const second = new Box3().setFromObject(avatar.root, true);
  assert.notDeepEqual(avatar.skull.geometry.attributes.position.array, maleFace);
  assert.ok(avatar.shoulders[1].getWorldPosition(new Vector3()).x < shoulder);
  assert.ok(Math.abs(second.min.y - first.min.y) < 0.05);
  assert.ok(Math.abs(second.max.y - first.max.y) < 0.7);
});

test("the sleeves and trouser legs deform continuously around their joints", () => {
  const figure = makeHuman({ gender: "female", top: "overshirt", trousers: "patched" });
  for (const [name, joint] of [["right-sleeve", figure.elbows[1]], ["right-trouser", figure.knees[1]]]) {
    const garment = figure.root.getObjectByName(name);
    assert.ok(garment?.isSkinnedMesh, `${name} uses a continuous skinned surface`);
    const attributes = garment.geometry.attributes;
    const index = Array.from({ length: attributes.skinWeight.count }, (_, i) => i).find((i) => attributes.skinWeight.getY(i) > 0.35 && attributes.skinWeight.getY(i) < 0.65);
    assert.ok(index !== undefined, `${name} has blended weights around the joint`);
    const point = () => garment.applyBoneTransform(index, new Vector3().fromBufferAttribute(attributes.position, index));
    figure.root.updateMatrixWorld(true);
    const neutral = point();
    joint.rotation.x = 1;
    figure.root.updateMatrixWorld(true);
    assert.ok(point().distanceTo(neutral) > 0.05);
    joint.rotation.x = 0;
  }
});

test("the wayfarer hat tucks high locks away and restores them when removed", () => {
  for (const style of ["short", "side-part", "long", "bun"]) {
    const look = { gender: "female", style, cosmetic: "" };
    const figure = makeHuman(look);
    const visibleHair = () => figure.hair.children.filter((piece) => piece.visible).length;
    const original = visibleHair();
    figure.setLook({ ...look, cosmetic: "hat" });
    assert.ok(visibleHair() > 0 && visibleHair() < original, style);
    figure.setLook(look);
    assert.equal(visibleHair(), original, style);
  }
});

test("the smaller workbench brings the grime to its work surface at waist height", () => {
  const { top, fixedTop, setRestored } = makeWorkbench();
  setRestored(true);
  const point = top.localToWorld(new Vector3(0, WORKBENCH_SURFACE.y, 0));
  const slab = new Box3().setFromObject(fixedTop);
  const size = slab.getSize(new Vector3());
  assert.ok(point.y > 36 && point.y < 44);
  assert.ok(point.y > slab.max.y && point.y < slab.max.y + 1);
  assert.ok(size.x < 111 && size.x > WORKBENCH_SURFACE.width);
  assert.ok(size.z > WORKBENCH_SURFACE.depth);
  setRestored(false);
  assert.ok(top.rotation.z > 0);
});

test("both tabletop edges still reach the full width and depth of a saved grime mask", () => {
  const sid = "bench_grime";
  const view = Object.assign(Object.create(View3D.prototype), { decals: new Map([[sid, {
    spec: { kind: "plane", w: WORKBENCH_SURFACE.width, h: WORKBENCH_SURFACE.depth, fitMask: true },
    surface: { x0: 0, y0: 0, bounds: { w: 124, h: 44 } },
  }]]) });
  const hit = { object: { userData: { sid } }, uv: { x: 1, y: 0 }, point: new Vector3() };
  const mapped = view.surfaceHit(hit);
  assert.deepEqual([mapped.lx, mapped.ly], [124, 44]);
});
