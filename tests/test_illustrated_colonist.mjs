import assert from "node:assert/strict";
import test from "node:test";
import { CEL_HEIGHT, COLONIST_HEIGHT, drawColonist, facingFrame, paintColonist, walkFrame } from "../static/js/game/colonist.js";
import { AvatarPreview, PREVIEW_ANIMATIONS, PREVIEW_EXPRESSIONS, PREVIEW_LIGHTING, buildMotionPose, paintPortrait } from "../static/js/game/avatar_preview.js";
import { COLONIST_2D_MANIFEST } from "../static/js/game/colonist_manifest_2d.js";
import { LAYER_ORDER_2D, colonistAssetsReady, isometricDirection, loadColonistAssets2D } from "../static/js/game/colonist.js";
import { buildColonistRig, coherentIsometricAngle } from "../static/js/game/colonist_motion_2d.js";

function recordDraw(look, pose = {}) {
  const SavedPath = globalThis.Path2D;
  globalThis.Path2D = class { constructor(path) { this.path = path; } };
  try {
    const fills = [];
    const strokes = [];
    const ctx = new Proxy({}, {
      get(_target, key) {
        if (key === "fill") return (shape) => { if (shape?.path) fills.push(shape.path); };
        if (key === "stroke") return (shape) => { if (shape?.path) strokes.push(shape.path); };
        if (key === "createLinearGradient" || key === "createRadialGradient") {
          return () => ({ addColorStop() {} });
        }
        return () => {};
      },
    });
    const grip = drawColonist(ctx, look, pose);
    assert.equal(grip.length, 2);
    assert.ok(grip.every(Number.isFinite), `Expected finite hand grip, got ${grip}`);
    return { grip, fills, strokes, signature: fills.join("\n") + "\n---\n" + strokes.join("\n") };
  } finally {
    globalThis.Path2D = SavedPath;
  }
}

test("the walk cycles through eight cels, including for wrapped phases", () => {
  const step = Math.PI / 4;
  assert.deepEqual(Array.from({ length: 8 }, (_, i) => walkFrame((i + 0.5) * step)), [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(walkFrame(-step / 2), 7);
  assert.equal(walkFrame(Math.PI * 2 + step / 2), 0);
  assert.equal(CEL_HEIGHT, 124);
  assert.equal(COLONIST_HEIGHT, 73);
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
    assert.equal(new Set(["short", "cropped", "curly", "long-curly", "side-part"].map((style) => draw(style, rear))).size, 5);
    assert.equal(new Set(Array.from({ length: 8 }, (_, frame) =>
      draw("braid", { angle: Math.PI / 2, moving: true, frame }))).size, 8);
  } finally {
    globalThis.Path2D = SavedPath;
  }
});

test("all 14 hairstyles render distinct 2D cel geometry across female, male, and 4 isometric corners", () => {
  const styles = [
    "short", "long", "curly", "long-curly", "bun", "cropped", "braid",
    "side-part", "tied-back", "coils", "wavy", "undercut", "shaved", "bald",
  ];
  const corners = [-Math.PI / 4, Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4];

  for (const gender of ["female", "male"]) {
    const frontSigs = new Set();
    for (const style of styles) {
      const res = recordDraw({ gender, style, hair: "#5a3a26", skin: "#e0b08a" }, { angle: -0.62 });
      assert.ok(res.fills.length >= 10, `${gender} ${style} should emit rich layered fills`);
      frontSigs.add(res.signature);
      for (const angle of corners) {
        const cRes = recordDraw({ gender, style }, { angle });
        assert.ok(cRes.fills.length >= 6);
      }
    }
    assert.equal(frontSigs.size, 14, `All 14 hairstyles must be distinct for ${gender}`);
  }
});

test("customization options (tops, trousers, boots, beards, makeup, glasses, stances, sliders) alter 2D geometry", () => {
  // 3 tops on female produce distinct tailoring & chest drape
  const topSigs = new Set(["field-jacket", "work-vest", "overshirt"].map((top) =>
    recordDraw({ gender: "female", top, style: "long" }, { angle: -Math.PI / 4 }).signature));
  assert.equal(topSigs.size, 3);

  // 3 trousers & 2 boots
  const trouserSigs = new Set(["work", "patched", "trail"].map((trousers) =>
    recordDraw({ gender: "male", trousers }, { angle: Math.PI / 4 }).signature));
  assert.equal(trouserSigs.size, 3);
  const bootSigs = new Set(["lace-up", "riding"].map((boots) =>
    recordDraw({ gender: "female", boots }, { angle: Math.PI / 4 }).signature));
  assert.equal(bootSigs.size, 2);

  // Male facial hair options (none + 5 styles)
  const beardSigs = new Set(["none", "stubble", "mustache", "goatee", "short-beard", "full-beard"].map((facial_hair) =>
    recordDraw({ gender: "male", facial_hair, expression: "bright" }, { angle: -0.5 }).signature));
  assert.equal(beardSigs.size, 6);

  // Female makeup parts + legacy makeup + glasses + expressions + stances
  const plainFem = recordDraw({ gender: "female" }, { angle: -0.5 }).signature;
  const styledFem = recordDraw({
    gender: "female", eyeshadow: "rose", eyeliner: "winged", blush: "peach", lipstick: "berry",
    glasses: "round", freckles: "sunkissed", lines: "laugh",
  }, { angle: -0.5 }).signature;
  const legacyFem = recordDraw({ gender: "female", makeup: "soft-rose" }, { angle: -0.5 }).signature;
  assert.notEqual(plainFem, styledFem);
  assert.notEqual(plainFem, legacyFem);

  const glassSigs = new Set(["none", "round", "horn", "halfrim"].map((glasses) =>
    recordDraw({ gender: "female", glasses }, { angle: -0.5 }).signature));
  assert.equal(glassSigs.size, 4);

  const exprSigs = new Set(["calm", "warm", "bright", "focused", "wry"].map((expression) =>
    recordDraw({ gender: "female", expression }, { angle: -0.4 }).signature));
  assert.equal(exprSigs.size, 5);

  const stanceSigs = new Set(["relaxed", "confident", "easygoing", "attentive"].map((stance) =>
    recordDraw({ gender: "female", stance }, { angle: -Math.PI / 4 }).signature));
  assert.equal(stanceSigs.size, 4);

  // Body & face sliders shift proportions cleanly
  const compact = recordDraw({ gender: "male", height: 10, build: 20, jaw: 15, nose: 20 }, { angle: -0.5 });
  const tallBroad = recordDraw({ gender: "male", height: 90, build: 85, jaw: 85, nose: 85 }, { angle: -0.5 });
  assert.notEqual(compact.signature, tallBroad.signature);
  assert.ok(Math.abs(tallBroad.grip[1]) > Math.abs(compact.grip[1]));
});

test("walk, Shift-run, idle breathing, and homestead work poses animate cleanly", () => {
  const look = { gender: "female", style: "tied-back", cosmetic: "scarf", top: "overshirt" };
  const idle0 = recordDraw(look, { angle: Math.PI / 3, moving: false, time: 0 });
  const idleLive = recordDraw(look, { angle: Math.PI / 3, moving: false, time: 1.3 });
  const walk = recordDraw(look, { angle: Math.PI / 3, moving: true, slow: true, phase: 0.9, time: 0.5 });
  const run = recordDraw(look, { angle: Math.PI / 3, moving: true, slow: false, running: true, phase: 0.9, time: 0.5 });
  const sweep = recordDraw(look, { angle: Math.PI / 4, act: "sweep", drawTool: "broom", time: 0.3 });
  const offer = recordDraw(look, { angle: -Math.PI / 4, act: "offer", time: 0.4 });

  assert.equal(new Set([idle0.signature, idleLive.signature, walk.signature, run.signature, sweep.signature, offer.signature]).size, 6);
});

test("AvatarPreview, paintPortrait, and paintColonist render on pure 2D canvases without WebGL", () => {
  const SavedDoc = globalThis.document;
  const SavedPath = globalThis.Path2D;
  globalThis.Path2D = class { constructor(path) { this.path = path; } };

  const makeMockCanvas = (w = 96, h = 96) => {
    let drawCount = 0;
    const ctx = {
      setTransform() {},
      clearRect() {},
      fillRect() { drawCount++; },
      drawImage() { drawCount++; },
      save() {},
      restore() {},
      translate() {},
      scale() {},
      rotate() {},
      beginPath() {},
      moveTo() {},
      lineTo() {},
      closePath() {},
      arc() {},
      fill() { drawCount++; },
      stroke() { drawCount++; },
      createPattern() { return null; },
      createImageData(iw, ih) { return { data: new Uint8ClampedArray(iw * ih * 4) }; },
      putImageData() {},
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
    };
    return {
      width: w,
      height: h,
      isConnected: false,
      setAttribute() {},
      getContext(kind) { return kind === "2d" ? ctx : null; },
      get drawCount() { return drawCount; },
    };
  };

  globalThis.document = {
    hidden: false,
    addEventListener() {},
    createElement(tag) {
      if (tag === "canvas") return makeMockCanvas(192, 192);
      return {};
    },
  };

  try {
    const preview = new AvatarPreview();
    assert.equal(preview.canvas.id, "figure");
    preview.draw({ gender: "female", style: "long", cosmetic: "hat" }, -45, false, "walk");
    assert.ok(preview.canvas.drawCount > 15);
    preview.setMotion("sweep");
    preview.draw({ gender: "male", facial_hair: "full-beard" }, 45, true, "idle");

    const badge = makeMockCanvas(96, 96);
    assert.equal(paintPortrait(badge, { gender: "female", style: "braid" }), true);
    assert.ok(badge.drawCount >= 1);

    const standalone = makeMockCanvas(160, 220);
    paintColonist(standalone, { gender: "male", style: "undercut" }, -0.5, false);
    assert.ok(standalone.drawCount > 10);
  } finally {
    globalThis.document = SavedDoc;
    globalThis.Path2D = SavedPath;
  }
});

test("Alpha 54 asset manifest, 21-layer schema, 14 animations, face presets, scars, and 2D raster compositor", () => {
  assert.ok(LAYER_ORDER_2D.front.length >= 20);
  assert.ok(LAYER_ORDER_2D.back.length >= 15);
  assert.equal(PREVIEW_ANIMATIONS.length, 14);
  assert.equal(PREVIEW_EXPRESSIONS.length, 11);
  assert.equal(PREVIEW_LIGHTING.length, 4);

  // Verify manifest completeness across heads, 14 hairstyles, outfits, masks, boots & props
  for (const g of ["female", "male"]) {
    for (const p of ["classic", "angular", "soft", "broad"]) {
      assert.ok(COLONIST_2D_MANIFEST.heads[`head_${g}_${p}_SE`], `Missing head_${g}_${p}_SE`);
    }
    assert.ok(COLONIST_2D_MANIFEST.heads[`head_${g}_NW`], `Missing head_${g}_NW`);
    for (const top of ["field-jacket", "work-vest", "overshirt"]) {
      for (const dir of ["SE", "NW"]) {
        assert.ok(COLONIST_2D_MANIFEST.body[`torso_${g}_${top}_${dir}`]);
        assert.ok(COLONIST_2D_MANIFEST.body[`torso_${g}_${top}_${dir}_mask`]);
      }
    }
  }
  for (const st of ["short", "long", "wavy", "curly", "long-curly", "coils", "braid", "tied-back", "bun", "side-part", "cropped", "undercut", "shaved"]) {
    assert.ok(COLONIST_2D_MANIFEST.hair[`hair_${st}_front_SE`], `Missing hair_${st}_front_SE`);
    assert.ok(COLONIST_2D_MANIFEST.hair[`hair_${st}_NW`], `Missing hair_${st}_NW`);
  }

  // Verify face_preset & scar produce distinct geometry even in synchronous fallback
  const presetSigs = new Set(["classic", "angular", "soft", "broad"].map((face_preset) =>
    recordDraw({ gender: "female", face_preset }, { angle: -0.6 }).signature));
  assert.equal(presetSigs.size, 4);

  const scarSigs = new Set(["none", "brow", "cheek", "chin", "bridge"].map((scar) =>
    recordDraw({ gender: "male", scar }, { angle: -0.6 }).signature));
  assert.equal(scarSigs.size, 5);

  // Exercise full 21-layer raster compositor with mocked browser Image + offscreen 2D Canvas!
  const SavedDoc = globalThis.document;
  const SavedImg = globalThis.Image;
  const make2DCtx = () => {
    const calls = { drawImage: 0, ellipse: 0, stroke: 0, fill: 0 };
    const ctx = {
      calls,
      globalAlpha: 1,
      save() {},
      restore() {},
      setTransform() {},
      clearRect() {},
      fillRect() { calls.fill++; },
      translate() {},
      rotate() {},
      scale() {},
      beginPath() {},
      rect() {},
      clip() {},
      moveTo() {},
      lineTo() {},
      quadraticCurveTo() {},
      closePath() {},
      arc() {},
      ellipse() { calls.ellipse++; },
      fill() { calls.fill++; },
      stroke() { calls.stroke++; },
      drawImage() { calls.drawImage++; },
      createPattern() { return null; },
      createLinearGradient() { return { addColorStop() {} }; },
      createRadialGradient() { return { addColorStop() {} }; },
      createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
      getImageData(x, y, w, h) {
        const d = new Uint8ClampedArray(w * h * 4);
        for (let i = 0; i < d.length; i += 4) { d[i] = 150; d[i + 1] = 120; d[i + 2] = 95; d[i + 3] = 255; }
        return { data: d };
      },
      putImageData() {},
    };
    return ctx;
  };

  try {
    globalThis.document = {
      hidden: false,
      addEventListener() {},
      createElement(tag) {
        if (tag === "canvas") {
          const c = { width: 64, height: 64, setAttribute() {}, isConnected: false, _ctx: make2DCtx() };
          c.getContext = () => c._ctx;
          return c;
        }
        return {};
      },
    };
    globalThis.Image = class {
      set src(_u) { if (this.onload) this.onload(); }
    };

    loadColonistAssets2D();
    assert.equal(colonistAssetsReady(), true);

    // Test all 14 animations, 4 isometric corners, scars, beards, glasses, hats, and lighting modes through the raster pipeline!
    for (const [motion] of PREVIEW_ANIMATIONS) {
      const ctx = make2DCtx();
      const pose = buildMotionPose(motion, -Math.PI / 4, 0.45, "talking", "golden", false);
      const grip = drawColonist(ctx, {
        gender: "male", face_preset: "angular", style: "undercut", facial_hair: "full-beard",
        glasses: "horn", scar: "brow", cosmetic: "hat", top: "field-jacket", boots: "riding",
      }, pose);
      assert.equal(grip.length, 2);
      assert.ok(grip.every(Number.isFinite));
      assert.ok(ctx.calls.drawImage >= 8, `Expected layered raster drawImage calls for ${motion}, got ${ctx.calls.drawImage}`);
    }

    // Rear NW/NE directions & female makeup/braid/scarf/glowmoth
    for (const deg of [-45, 45, 135, -135]) {
      const ctx = make2DCtx();
      const pose = buildMotionPose("run", deg * Math.PI / 180, 0.6, "bright", "twilight", false);
      const grip = drawColonist(ctx, {
        gender: "female", face_preset: "soft", style: "braid", eyeshadow: "rose", eyeliner: "winged",
        blush: "peach", lipstick: "berry", freckles: "sunkissed", lines: "laugh", scar: "cheek",
        cosmetic: "scarf", top: "work-vest", trousers: "trail",
      }, pose);
      assert.ok(grip.every(Number.isFinite));
      assert.ok(ctx.calls.drawImage >= 7);
    }
  } finally {
    globalThis.document = SavedDoc;
    globalThis.Image = SavedImg;
  }
});

test("Alpha 55 regression: 4-quadrant coherence (+180 deg walk), Hips/Shoulders sliders, two-hand Sweep, and face-mesh expression warper", () => {
  assert.equal(isometricDirection(-45 * Math.PI / 180), "SE");
  assert.equal(isometricDirection( 45 * Math.PI / 180), "SW");
  assert.equal(isometricDirection(135 * Math.PI / 180), "NW");
  assert.equal(isometricDirection(180 * Math.PI / 180), "NW");
  assert.equal(isometricDirection(-135 * Math.PI / 180), "NE");

  // At +180 deg, coherent2D keeps leg stride projected along NW (~+135..+145 deg) rather than collapsing dx to 0
  const walk180 = buildColonistRig({ gender: "female" }, { angle: Math.PI, moving: true, frame: 0, coherent2D: true });
  assert.equal(walk180.torsoQuad, "NW");
  assert.ok(Math.abs(walk180.legR.ankle.x - walk180.legL.ankle.x) > 8.0, "Expected clear isometric horizontal stride at +180 deg");

  // Hips & Shoulders sliders scale hipScale / shoulderScale & joint widths monotonically
  const narrow = buildColonistRig({ gender: "female", hips: 0, shoulders: 0 }, { angle: Math.PI / 4, coherent2D: true });
  const broad  = buildColonistRig({ gender: "female", hips: 100, shoulders: 100 }, { angle: Math.PI / 4, coherent2D: true });
  assert.ok(broad.hipScale > narrow.hipScale + 0.30);
  assert.ok(broad.shoulderScale > narrow.shoulderScale + 0.30);
  assert.ok(broad.dims.hipHalfW > narrow.dims.hipHalfW);
  assert.ok(broad.dims.shoulderHalfW > narrow.dims.shoulderHalfW);
});

test("Alpha 56 regression: front-hair under-hair backdrops, front collar/lapel neck occlusion, under-cuff lace boots, and collinear riding boots", () => {
  // 1. Verify clothingOverlays precedes facialHair & frontHair in front 21-layer schema so necks tuck into collars while beards drape over
  const cIdx = LAYER_ORDER_2D.front.indexOf("clothingOverlays");
  const hIdx = LAYER_ORDER_2D.front.indexOf("head");
  const fIdx = LAYER_ORDER_2D.front.indexOf("facialHair");
  const fhIdx = LAYER_ORDER_2D.front.indexOf("frontHair");
  assert.ok(hIdx >= 0 && cIdx > hIdx, "clothingOverlays must sit in front of head/lower-neck");
  assert.ok(fIdx > cIdx && fhIdx > cIdx, "facialHair and frontHair must sit in front of clothingOverlays");

  // 2. Verify all 6 front SE outfits have dedicated front-collar overlay & un-premultiplied tint mask entries
  for (const g of ["female", "male"]) {
    for (const top of ["field-jacket", "work-vest", "overshirt"]) {
      const col = COLONIST_2D_MANIFEST.body[`collar_${g}_${top}_SE`];
      const mask = COLONIST_2D_MANIFEST.body[`collar_${g}_${top}_SE_mask`];
      assert.ok(col, `Missing collar_${g}_${top}_SE`);
      assert.ok(mask, `Missing collar_${g}_${top}_SE_mask`);
      assert.equal(col.r[2], mask.r[2], `Collar width must match mask width for ${g}_${top}`);
      assert.equal(col.r[3], mask.r[3], `Collar height must match mask height for ${g}_${top}`);
    }
  }

  // 3. Verify all 11 long/volumetric/pulled-back front hairstyles have continuous rear_SE under-hair backdrops
  for (const st of ["short", "long", "wavy", "curly", "long-curly", "coils", "braid", "tied-back", "bun", "side-part", "cropped"]) {
    assert.ok(COLONIST_2D_MANIFEST.hair[`hair_${st}_rear_SE`], `Missing under-hair backdrop hair_${st}_rear_SE`);
  }

  // 4. Verify tapered shin_tucked & collinear bone-rigged riding boots (`SE` and `NW` matched height!)
  assert.ok(COLONIST_2D_MANIFEST.body.shin_tucked?.end, "Missing tapered shin_tucked bone entry");
  const rSE = COLONIST_2D_MANIFEST.body.boot_riding_SE;
  const rNW = COLONIST_2D_MANIFEST.body.boot_riding_NW;
  assert.ok(Array.isArray(rSE?.end) && rSE.end.length === 2, "boot_riding_SE must carry calf->ankle bone end vector");
  assert.ok(Array.isArray(rNW?.end) && rNW.end.length === 2, "boot_riding_NW must carry calf->ankle bone end vector");
  assert.ok(Math.abs(rSE.r[3] - rNW.r[3]) <= 6, `Riding boot SE (${rSE.r[3]}px) and NW (${rNW.r[3]}px) calf heights must match`);
});

test("Alpha 57 regression: sleek back-of-head cranial volume on front Braid and Bun matching rear turnaround proportions", () => {
  for (const st of ["braid", "bun"]) {
    const front = COLONIST_2D_MANIFEST.hair[`hair_${st}_front_SE`];
    const rear = COLONIST_2D_MANIFEST.hair[`hair_${st}_rear_SE`];
    const nw = COLONIST_2D_MANIFEST.hair[`hair_${st}_NW`];
    assert.ok(front && rear && nw, `Missing ${st} manifest entries`);
    // Front+rear horizontal right overhang behind neck pivot (`w - p[0]`) must stay sleek (< 62px in 0.75x atlas space, never 90..110px balloon!)
    const frontOverhang = front.r[2] - front.p[0];
    const rearOverhang = rear.r[2] - rear.p[0];
    assert.ok(frontOverhang <= 60, `Expected sleek ${st} front_SE back overhang <= 60px, got ${frontOverhang}`);
    assert.ok(rearOverhang <= 60, `Expected sleek ${st} rear_SE back overhang <= 60px, got ${rearOverhang}`);
  }
});

test("Alpha 58 regression: consistent back-hanging Braid across SE/SW and NW/NE + horn-free smooth crown dome on Braid and Bun", () => {
  const braidFront = COLONIST_2D_MANIFEST.hair.hair_braid_front_SE;
  const braidRear = COLONIST_2D_MANIFEST.hair.hair_braid_rear_SE;
  const braidNW = COLONIST_2D_MANIFEST.hair.hair_braid_NW;
  const bunFront = COLONIST_2D_MANIFEST.hair.hair_bun_front_SE;

  assert.ok(braidFront && braidRear && braidNW && bunFront);
  // Front-layer crown braid must terminate above the neck/collar anchor (`r[3] < p[1]`) so zero plait hangs down the front chest,
  // while `rear_SE` and `NW` carry the back-hanging plait consistently!
  assert.ok(braidFront.r[3] < braidFront.p[1] - 35, `hair_braid_front_SE must not hang down the front chest (h=${braidFront.r[3]}, py=${braidFront.p[1]})`);
  assert.ok((braidRear.r[3] - braidRear.p[1]) > (braidFront.r[3] - braidFront.p[1]) + 35, "hair_braid_rear_SE must extend lower behind the neck/collar than hair_braid_front_SE");

  // Smooth cranial dome top above neck pivot (`p[1]`) must stay compact (~162px, never 175+px horn spikes!)
  assert.ok(braidFront.p[1] <= 166, `Expected smooth horn-free crown height on braidFront (py=${braidFront.p[1]})`);
  assert.ok(bunFront.p[1] <= 166, `Expected smooth horn-free crown height on bunFront (py=${bunFront.p[1]})`);
});

test("Alpha 59 regression: Bun front/rear sprites have compact decontaminated bounds with zero detached far-temple floaters", () => {
  const bunFront = COLONIST_2D_MANIFEST.hair.hair_bun_front_SE;
  const bunRear = COLONIST_2D_MANIFEST.hair.hair_bun_rear_SE;
  assert.ok(bunFront && bunRear);
  // Pruning the severed far-left temple floater trims left overhang `p[0]` from 90+px down to <= 86px
  assert.ok(bunFront.p[0] <= 86, `Expected detached far-left strand removed from hair_bun_front_SE (px=${bunFront.p[0]})`);
  assert.ok(bunRear.p[0] <= 46, `Expected detached far-left wisps removed from hair_bun_rear_SE (px=${bunRear.p[0]})`);
});

test("Alpha 60 regression: modular SE/NW ears, 6 hand-illustrated eyebrow pairs, and all 16 sliders functional in 2D raster compositor", () => {
  // 1. Verify modular SE/NW ears, 6 L/R eyebrow pairs, nose/lip feature entries, and head ear anchors in manifest
  for (const sh of ["round", "classic", "tapered"]) {
    assert.ok(COLONIST_2D_MANIFEST.heads[`ear_${sh}_SE`], `Missing ear_${sh}_SE`);
    assert.ok(COLONIST_2D_MANIFEST.heads[`ear_${sh}_NW`], `Missing ear_${sh}_NW`);
  }
  for (const br of ["soft", "straight", "arched", "angled", "bushy", "fine"]) {
    assert.ok(COLONIST_2D_MANIFEST.heads[`browL_${br}_SE`], `Missing browL_${br}_SE`);
    assert.ok(COLONIST_2D_MANIFEST.heads[`browR_${br}_SE`], `Missing browR_${br}_SE`);
  }
  for (const g of ["female", "male"]) {
    for (const p of ["classic", "angular", "soft", "broad"]) {
      assert.ok(Array.isArray(COLONIST_2D_MANIFEST.heads[`head_${g}_${p}_SE`]?.ear), `Missing ear anchor on head_${g}_${p}_SE`);
    }
    assert.ok(Array.isArray(COLONIST_2D_MANIFEST.heads[`head_${g}_NW`]?.ear), `Missing ear anchor on head_${g}_NW`);
  }

  // 2. Verify every single one of the 16 sliders (0 vs 50 vs 100) produces distinct output in the live 2D raster pipeline
  const SavedDoc = globalThis.document;
  const SavedImg = globalThis.Image;

  const makePixelCanvas = (w = 240, h = 285) => {
    const buf = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        buf[i]     = (x * 7 + y * 3) & 255;
        buf[i + 1] = (x * 5 + y * 11) & 255;
        buf[i + 2] = (x * 13 + y * 2) & 255;
        buf[i + 3] = 255;
      }
    }
    return {
      _w: w,
      _h: h,
      buf,
      get width() { return this._w; },
      set width(v) { this._w = Math.max(1, v | 0); this.buf = new Uint8ClampedArray(this._w * this._h * 4); },
      get height() { return this._h; },
      set height(v) { this._h = Math.max(1, v | 0); this.buf = new Uint8ClampedArray(this._w * this._h * 4); },
      setAttribute() {},
      getContext() {
        const self = this;
        return {
          drawImage(src, sx = 0, sy = 0, sw = 8, sh = 8, dx = 0, dy = 0) {
            const sBuf = src?.buf;
            const sW = src?.width || 32;
            const maxY = Math.min(sh, self._h - dy);
            const maxX = Math.min(sw, self._w - dx);
            for (let y = 0; y < maxY; y++) {
              for (let x = 0; x < maxX; x++) {
                const di = ((dy + y) * self._w + (dx + x)) * 4;
                if (sBuf) {
                  const si = (((sy + y) * sW + (sx + x)) * 4) % Math.max(4, sBuf.length - 4);
                  self.buf[di] = sBuf[si]; self.buf[di + 1] = sBuf[si + 1]; self.buf[di + 2] = sBuf[si + 2]; self.buf[di + 3] = 255;
                } else {
                  self.buf[di] = (x * 17 + y * 9) & 255; self.buf[di + 1] = 140; self.buf[di + 2] = 110; self.buf[di + 3] = 255;
                }
              }
            }
          },
          getImageData(_x, _y, iw, ih) {
            if (self.buf.length === iw * ih * 4) return { data: new Uint8ClampedArray(self.buf) };
            const d = new Uint8ClampedArray(iw * ih * 4);
            d.set(self.buf.subarray(0, Math.min(d.length, self.buf.length)));
            return { data: d };
          },
          createImageData(iw, ih) { return { data: new Uint8ClampedArray(iw * ih * 4) }; },
          putImageData(img) { self.buf = new Uint8ClampedArray(img.data); },
        };
      },
    };
  };

  const captureRasterTrace = (look, pose) => {
    const trace = [];
    const hashBuf = (b) => {
      let h = 2166136261 >>> 0;
      const step = Math.max(1, Math.floor(b.length / 4096));
      for (let i = 0; i < b.length; i += step) {
        h ^= b[i];
        h = Math.imul(h, 16777619) >>> 0;
      }
      // Also mix full sum so localized nose/lip/eye pixel warps always register!
      let sum = 0;
      for (let i = 0; i < b.length; i += 4) sum = (sum + b[i] * 3 + b[i + 1] * 5 + b[i + 2] * 7 + (i & 31)) >>> 0;
      return `${h.toString(16)}_${sum.toString(16)}`;
    };
    const ctx = {
      globalAlpha: 1,
      save() { trace.push("S"); },
      restore() { trace.push("R"); },
      translate(x, y) { trace.push(`T:${x.toFixed(3)},${y.toFixed(3)}`); },
      rotate(r) { trace.push(`Rot:${r.toFixed(4)}`); },
      scale(sx, sy) { trace.push(`Sc:${sx.toFixed(4)},${sy.toFixed(4)}`); },
      beginPath() {},
      rect() {},
      clip() {},
      moveTo(x, y) { trace.push(`M:${x.toFixed(2)},${y.toFixed(2)}`); },
      lineTo(x, y) { trace.push(`L:${x.toFixed(2)},${y.toFixed(2)}`); },
      quadraticCurveTo(cx, cy, x, y) { trace.push(`Q:${cx.toFixed(2)},${cy.toFixed(2)},${x.toFixed(2)},${y.toFixed(2)}`); },
      arc() {},
      ellipse(x, y, rx, ry) { trace.push(`E:${x.toFixed(2)},${y.toFixed(2)},${rx.toFixed(2)},${ry.toFixed(2)}`); },
      fill() {},
      stroke() {},
      createRadialGradient() { return { addColorStop() {} }; },
      drawImage(surf, dx, dy) {
        trace.push(`Img:${dx.toFixed(2)},${dy.toFixed(2)}:${surf?.buf ? hashBuf(surf.buf) : "none"}`);
      },
    };
    drawColonist(ctx, look, pose);
    return trace.join("|");
  };

  try {
    globalThis.document = {
      hidden: false,
      addEventListener() {},
      createElement(tag) { return tag === "canvas" ? makePixelCanvas(1, 1) : {}; },
    };
    globalThis.Image = class {
      set src(_u) {
        this.width = 1900;
        this.height = 800;
        this.buf = makePixelCanvas(1900, 800).buf;
        if (this.onload) this.onload();
      }
    };
    loadColonistAssets2D();

    const ALL_16_SLIDERS = [
      "height", "build", "shoulders", "hips",
      "face_width", "face_length", "jaw", "nose", "nose_width",
      "eyes", "brow_height", "mouth_shape", "lip_thickness",
      "ear_position", "ear_shape", "ear_size",
    ];
    for (const slider of ALL_16_SLIDERS) {
      const base = { gender: "male", style: "short", facial_hair: "short-beard", glasses: "round", scar: "brow" };
      const t0   = captureRasterTrace({ ...base, [slider]: 0 },   { angle: -Math.PI / 4, closeup: true });
      const t50  = captureRasterTrace({ ...base, [slider]: 50 },  { angle: -Math.PI / 4, closeup: true });
      const t100 = captureRasterTrace({ ...base, [slider]: 100 }, { angle: -Math.PI / 4, closeup: true });
      assert.equal(new Set([t0, t50, t100]).size, 3, `Expected slider '${slider}' (0, 50, 100) to produce 3 distinct 2D raster renders`);
    }

    // From behind, the ear is the one painted on the back-of-head art (alpha 61): those heads
    // still have their ears, so a separate ear piece over them showed two ears.
    for (const earSlider of ["ear_position", "ear_shape", "ear_size"]) {
      const r0   = captureRasterTrace({ gender: "female", style: "bun", [earSlider]: 0 },   { angle: (3 * Math.PI) / 4, closeup: true });
      const r100 = captureRasterTrace({ gender: "female", style: "bun", [earSlider]: 100 }, { angle: (3 * Math.PI) / 4, closeup: true });
      assert.equal(r0, r100, `Expected the rear view to keep its painted ear whatever '${earSlider}' is`);
    }
  } finally {
    globalThis.document = SavedDoc;
    globalThis.Image = SavedImg;
  }
});
