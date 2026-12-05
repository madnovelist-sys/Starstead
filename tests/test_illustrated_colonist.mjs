import assert from "node:assert/strict";
import test from "node:test";
import { drawColonist, facingFrame, walkFrame } from "../static/js/game/colonist.js";

test("the walk cycles through eight cels, including for wrapped phases", () => {
  const step = Math.PI / 4;
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => walkFrame((i + 0.5) * step)), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(walkFrame(-step / 2), 7);
  assert.equal(walkFrame(Math.PI * 2 + step / 2), 0);
});

test("camera-relative directions keep left and right distinct and agree at the wrap", () => {
  assert.equal(facingFrame(0), 0);
  assert.equal(facingFrame(Math.PI / 2), 2);
  assert.equal(facingFrame(-Math.PI / 2), 6);
  assert.equal(facingFrame(-Math.PI), 4);
  assert.equal(facingFrame(Math.PI), 4);
});

test("rear hairstyles and walking poses produce distinct drawn geometry", () => {
  const SavedPath = globalThis.Path2D;
  globalThis.Path2D = class { constructor(path) { this.path = path; } };
  try {
    const draw = (style, pose) => {
      const paths = [];
      const ctx = new Proxy({}, { get(_target, key) {
        return key === "fill" ? (shape) => { if (shape) paths.push(shape.path); } : () => {};
      } });
      const grip = drawColonist(ctx, { style, gender: "female" }, pose);
      assert.ok(grip.every(Number.isFinite));
      return paths.join("\n");
    };
    const rear = { angle: Math.PI };
    assert.equal(new Set(["short", "cropped", "curly", "side-part"].map((style) => draw(style, rear))).size, 4);
    assert.equal(new Set(Array.from({ length: 8 }, (_, frame) =>
      draw("braid", { angle: Math.PI / 2, moving: true, frame }))).size, 8);
  } finally {
    globalThis.Path2D = SavedPath;
  }
});
