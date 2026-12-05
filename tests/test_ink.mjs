import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "../static/js/vendor/three.min.js";
import { CelMaterial, celGradient, inkable } from "../static/js/game/ink.js";
import { mat } from "../static/js/game/models3d.js";

test("models paint in flat cel tones with hard steps between them", () => {
  const m = mat("#8a6440");
  assert.ok(m instanceof CelMaterial);
  assert.ok(m.isMeshToonMaterial);
  assert.equal(m.gradientMap, celGradient());
  assert.equal(m.gradientMap.magFilter, THREE.NearestFilter);
  assert.equal(m.color.getHexString(), "8a6440");
});

test("cel materials accept standard-material settings so older code keeps working", () => {
  const m = new CelMaterial({ color: "#fff", roughness: 0.4, metalness: 0.3, flatShading: true, emissive: "#ffcc77" });
  assert.equal(m.roughness, 0.4);
  assert.equal(m.metalness, 0.3);
  assert.equal(m.flatShading, true);
  assert.equal(m.emissive.getHexString(), "ffcc77");
  m.roughness = 1;                         // e.g. the restored sideboard changes its sheen
  const c = m.clone();
  assert.ok(c instanceof CelMaterial);
  assert.equal(c.roughness, 1);
  assert.equal(c.flatShading, true);
});

test("ink lines go on solid models, never on painted cards, glass, decals or hidden walls", () => {
  const box = new THREE.BoxGeometry(1, 1, 1);
  const solid = new THREE.Mesh(box, new CelMaterial({ color: "#a87a4f" }));
  const card = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ map: new THREE.Texture(), transparent: true, alphaTest: 0.26 }));
  const glass = new THREE.Mesh(box, new CelMaterial({ transparent: true, opacity: 0.28 }));
  const decal = new THREE.Mesh(box, new CelMaterial({ transparent: true, depthWrite: false }));
  const cutaway = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  const drawnGrass = new THREE.Mesh(box, new CelMaterial({ map: new THREE.Texture(), alphaTest: 0.5 }));
  const flagged = new THREE.Mesh(box, new CelMaterial());
  flagged.userData.noInk = true;
  assert.equal(inkable(solid), true);
  for (const m of [card, glass, decal, cutaway, drawnGrass, flagged]) assert.equal(inkable(m), false);
  // a faded occluder (the cottage in front of you) loses its lines while it's see-through
  solid.material.transparent = true; solid.material.opacity = 0.3;
  assert.equal(inkable(solid), false);
});
