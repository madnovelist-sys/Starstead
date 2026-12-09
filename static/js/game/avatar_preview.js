// High-DPI 2D Illustrated Studio Preview & Portrait Painter for Starstead (Alpha 54).
// Uses the exact same gameplay `drawColonist` renderer and shared illustrated raster atlases,
// supporting Full-Body & High-Res Portrait framing, 4-direction SE/SW/NW/NE rotation,
// all 14 animations, 10 live facial expressions, and 4 environmental lighting modes.

import { colonistAssetsReady, drawColonist, loadColonistAssets2D, onColonistAssetsReady } from "./colonist.js";

const TAU = Math.PI * 2;

export const PREVIEW_ANIMATIONS = [
  ["idle",         "Idle · Breathing"],
  ["weight-shift", "Weight shift"],
  ["look-around",  "Look around"],
  ["walk",         "Walk (8-phase)"],
  ["run",          "Shift-Run"],
  ["sweep",        "Sweep · Broom"],
  ["carry",        "Carry crate"],
  ["sit",          "Sit"],
  ["crouch",       "Crouch"],
  ["pickup",       "Pick up"],
  ["offer",        "Offer amberfruit"],
  ["craft",        "Craft at bench"],
  ["machinery",    "Operate pump"],
  ["open-door",    "Open door"],
];

export const PREVIEW_EXPRESSIONS = [
  ["",         "Saved expression"],
  ["calm",     "Calm / Relaxed"],
  ["warm",     "Smiling"],
  ["bright",   "Laughter"],
  ["focused",  "Concentration"],
  ["wry",      "Wry smirk"],
  ["concern",  "Concern"],
  ["surprise", "Surprise"],
  ["frown",    "Frowning"],
  ["anger",    "Anger"],
  ["talking",  "Talking"],
];

export const PREVIEW_LIGHTING = [
  ["daylight", "Daylight"],
  ["golden",   "Golden"],
  ["twilight", "Twilight"],
  ["lantern",  "Lantern"],
];

let grainPatternCanvas = null;

function ensurePaperGrain() {
  if (grainPatternCanvas || typeof document === "undefined") return grainPatternCanvas;
  const c = document.createElement("canvas");
  c.width = 96;
  c.height = 96;
  const g = c.getContext("2d");
  if (!g) return null;
  const img = g.createImageData(96, 96);
  const d = img.data;
  let seed = 1337;
  for (let i = 0; i < d.length; i += 4) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const v = (seed >>> 24) & 0xff;
    const warm = v > 128;
    d[i]     = warm ? 255 : 92;
    d[i + 1] = warm ? 248 : 70;
    d[i + 2] = warm ? 232 : 54;
    d[i + 3] = warm ? ((v - 128) >> 3) : ((128 - v) >> 3);
  }
  g.putImageData(img, 0, 0);
  grainPatternCanvas = c;
  return c;
}

const BACKDROP_THEMES = {
  daylight: {
    face: ["#f7efe0", "#eadec9", "#cfc0a8"],
    body: ["#f8f2e4", "#ebe4d2", "#d2d4c4"],
    tileTop: ["rgba(248, 241, 224, 0.74)", "rgba(205, 198, 178, 0.54)"],
    tileLip: "rgba(132, 122, 102, 0.22)",
    tileRim: "rgba(92, 71, 56, 0.28)",
    tick: "rgba(182, 118, 68, 0.56)",
    shadow: ["rgba(62, 44, 32, 0.32)", "rgba(62, 44, 32, 0.14)", "rgba(62, 44, 32, 0.00)"],
  },
  golden: {
    face: ["#fbe8cb", "#ecd0a6", "#c99f78"],
    body: ["#fcebd0", "#edd3ac", "#c9a682"],
    tileTop: ["rgba(253, 232, 196, 0.76)", "rgba(210, 172, 134, 0.56)"],
    tileLip: "rgba(128, 86, 62, 0.26)",
    tileRim: "rgba(116, 74, 48, 0.32)",
    tick: "rgba(208, 112, 52, 0.65)",
    shadow: ["rgba(74, 42, 36, 0.36)", "rgba(74, 42, 36, 0.16)", "rgba(74, 42, 36, 0.00)"],
  },
  twilight: {
    face: ["#d8deec", "#b8c2da", "#8a96b6"],
    body: ["#dce2ef", "#bdc6dc", "#8e9ab8"],
    tileTop: ["rgba(212, 220, 238, 0.62)", "rgba(148, 160, 192, 0.48)"],
    tileLip: "rgba(64, 74, 108, 0.28)",
    tileRim: "rgba(64, 76, 112, 0.32)",
    tick: "rgba(118, 152, 224, 0.68)",
    shadow: ["rgba(34, 40, 68, 0.38)", "rgba(34, 40, 68, 0.17)", "rgba(34, 40, 68, 0.00)"],
  },
  lantern: {
    face: ["#f4dfb8", "#caa87e", "#76686c"],
    body: ["#f4e0ba", "#c8a982", "#756a70"],
    tileTop: ["rgba(246, 218, 172, 0.68)", "rgba(162, 132, 108, 0.48)"],
    tileLip: "rgba(58, 46, 54, 0.32)",
    tileRim: "rgba(92, 68, 54, 0.34)",
    tick: "rgba(234, 164, 76, 0.76)",
    shadow: ["rgba(38, 28, 34, 0.42)", "rgba(38, 28, 34, 0.19)", "rgba(38, 28, 34, 0.00)"],
  },
};

function paintStudioBackdrop(ctx, w, h, closeup, angleRad, lighting = "daylight") {
  const theme = BACKDROP_THEMES[lighting] || BACKDROP_THEMES.daylight;
  const stops = closeup ? theme.face : theme.body;

  const bg = ctx.createRadialGradient(w * 0.44, h * (closeup ? 0.42 : 0.36), w * 0.06, w * 0.5, h * 0.52, h * 0.74);
  bg.addColorStop(0.0, stops[0]);
  bg.addColorStop(0.58, stops[1]);
  bg.addColorStop(1.0, stops[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const grain = ensurePaperGrain();
  if (grain) {
    const pat = ctx.createPattern(grain, "repeat");
    if (pat) {
      ctx.save();
      ctx.globalAlpha = 0.34;
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, w, h);
      ctx.restore();
    }
  }

  if (!closeup) {
    const cx = w * 0.5;
    const cy = h * 0.865;
    const rx = w * 0.34;
    const ry = rx * 0.44;

    ctx.save();
    ctx.translate(cx, cy);

    const corners = [0, 1, 2, 3].map((k) => {
      const a = angleRad + Math.PI / 4 + k * (Math.PI / 2);
      return [Math.sin(a) * rx, Math.cos(a) * ry];
    });

    ctx.fillStyle = theme.tileLip;
    ctx.beginPath();
    ctx.moveTo(corners[0][0], corners[0][1] + 6);
    for (let k = 1; k < 4; k++) ctx.lineTo(corners[k][0], corners[k][1] + 6);
    ctx.closePath();
    ctx.fill();

    const tileGrad = ctx.createLinearGradient(0, -ry, 0, ry);
    tileGrad.addColorStop(0, theme.tileTop[0]);
    tileGrad.addColorStop(1, theme.tileTop[1]);
    ctx.fillStyle = tileGrad;
    ctx.beginPath();
    ctx.moveTo(corners[0][0], corners[0][1]);
    for (let k = 1; k < 4; k++) ctx.lineTo(corners[k][0], corners[k][1]);
    ctx.closePath();
    ctx.fill();

    ctx.strokeStyle = theme.tileRim;
    ctx.lineWidth = 1.4;
    ctx.stroke();

    const frontX = Math.sin(angleRad) * (rx * 0.74);
    const frontY = Math.cos(angleRad) * (ry * 0.74);
    ctx.fillStyle = theme.tick;
    ctx.beginPath();
    ctx.arc(frontX, frontY, 3.2, 0, TAU);
    ctx.fill();

    ctx.restore();
  }
}

export function buildMotionPose(motion, angleRad, time, expressionOverride = "", lighting = "daylight", closeup = false) {
  const base = {
    angle: angleRad,
    time,
    closeup,
    lighting: lighting || "daylight",
    ...(expressionOverride ? { expressionOverride } : {}),
  };
  switch (motion) {
    case "walk":
      return { ...base, moving: true, slow: true, running: false, phase: (time * 4.6) % TAU };
    case "run":
      return { ...base, moving: true, slow: false, running: true, phase: (time * 7.8) % TAU };
    case "sweep":
      return { ...base, moving: false, act: "sweep", drawTool: "broom" };
    case "weight-shift":
    case "look-around":
    case "sit":
    case "crouch":
    case "carry":
    case "pickup":
    case "offer":
    case "craft":
    case "machinery":
    case "open-door":
      return { ...base, moving: false, act: motion };
    case "idle":
    default:
      return { ...base, moving: false };
  }
}

export class AvatarPreview {
  constructor() {
    this.w = 480;
    this.h = 640;
    this.dpr = Math.min(2, (typeof window !== "undefined" && window.devicePixelRatio) || 1);
    this.canvas = document.createElement("canvas");
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.canvas.id = "figure";
    this.canvas.setAttribute("aria-label", "Avatar preview");
    this.ctx = this.canvas.getContext("2d");
    this.look = {};
    this.angle = -45;
    this.closeup = false;
    this.motion = "idle";
    this.expressionOverride = "";
    this.lighting = "daylight";
    this._raf = 0;
    this._t0 = (typeof performance !== "undefined" ? performance.now() : Date.now()) * 0.001;

    loadColonistAssets2D();
    onColonistAssetsReady(() => {
      const now = (typeof performance !== "undefined" ? performance.now() : Date.now()) * 0.001;
      this._frame(Math.max(0.001, now - this._t0));
    });

    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (!document.hidden && this.canvas.isConnected) this._ensureLoop();
      });
    }
  }

  setMotion(mode) {
    this.motion = mode || "idle";
    const now = (typeof performance !== "undefined" ? performance.now() : Date.now()) * 0.001;
    this._frame(Math.max(0.001, now - this._t0));
    this._ensureLoop();
  }

  _frame(time) {
    const ctx = this.ctx;
    if (!ctx) return;
    const { w, h, dpr } = this;
    const angleRad = (this.angle ?? -45) * Math.PI / 180;
    const look = this.look || {};
    const heightScale = 1.0 + ((look.height ?? 50) - 50) * 0.0012;
    const lightMode = this.lighting || "daylight";

    ctx.save();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    paintStudioBackdrop(ctx, w, h, this.closeup, angleRad, lightMode);

    const scale = this.closeup ? Math.min(w, h) / 36.0 : h / 158;
    if (this.closeup) {
      ctx.translate(w * 0.5, h * 0.545 + 109.8 * heightScale * scale);
    } else {
      ctx.translate(w * 0.5, h * 0.865);
    }
    ctx.scale(scale, scale);

    if (!this.closeup) {
      const theme = BACKDROP_THEMES[lightMode] || BACKDROP_THEMES.daylight;
      const sh = ctx.createRadialGradient(0, 1.5, 1, 0, 1.5, 22);
      sh.addColorStop(0.0, theme.shadow[0]);
      sh.addColorStop(0.6, theme.shadow[1]);
      sh.addColorStop(1.0, theme.shadow[2]);
      ctx.save();
      ctx.scale(1, 0.30);
      ctx.fillStyle = sh;
      ctx.beginPath();
      ctx.arc(0, 4.5, 22, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    const pose = buildMotionPose(this.motion, angleRad, time, this.expressionOverride, lightMode, this.closeup);
    drawColonist(ctx, look, pose);
    ctx.restore();
  }

  _ensureLoop() {
    if (this._raf || typeof requestAnimationFrame !== "function") return;
    const step = () => {
      this._raf = 0;
      if (!this.canvas.isConnected || (typeof document !== "undefined" && document.hidden)) return;
      const now = (typeof performance !== "undefined" ? performance.now() : Date.now()) * 0.001;
      this._frame(Math.max(0.001, now - this._t0));
      this._raf = requestAnimationFrame(step);
    };
    this._raf = requestAnimationFrame(step);
  }

  draw(look, angle, closeup, motion, expressionOverride, lighting) {
    this.look = look || {};
    this.angle = angle ?? -45;
    this.closeup = !!closeup;
    if (motion !== undefined) this.motion = motion || "idle";
    if (expressionOverride !== undefined) this.expressionOverride = expressionOverride || "";
    if (lighting !== undefined) this.lighting = lighting || "daylight";
    const now = (typeof performance !== "undefined" ? performance.now() : Date.now()) * 0.001;
    this._frame(Math.max(0.001, now - this._t0));
    this._ensureLoop();
  }
}

// ------------------------------------------------------------------ portraits
const portraitCache = new Map();
onColonistAssetsReady(() => {
  portraitCache.clear();
});

/** Paint a crisp high-resolution 2D head-and-shoulders portrait of `look` into a badge canvas. */
export function paintPortrait(canvas, look) {
  if (!canvas || typeof document === "undefined") return false;
  const c = canvas.getContext("2d");
  if (!c) return false;

  const readyTag = colonistAssetsReady() ? "r1:" : "r0:";
  const key = readyTag + JSON.stringify(look || {});
  let img = portraitCache.get(key);
  if (!img) {
    const size = 192;
    img = document.createElement("canvas");
    img.width = size;
    img.height = size;
    const g = img.getContext("2d");
    if (!g) return false;

    const bg = g.createRadialGradient(size * 0.45, size * 0.42, size * 0.08, size * 0.5, size * 0.5, size * 0.65);
    bg.addColorStop(0.0, "#f6ede0");
    bg.addColorStop(0.65, "#e6d8c0");
    bg.addColorStop(1.0, "#c8b69c");
    g.fillStyle = bg;
    g.fillRect(0, 0, size, size);

    const heightScale = 1.0 + (((look?.height) ?? 50) - 50) * 0.0012;
    const scale = size / 35.0;
    g.save();
    g.translate(size * 0.5, size * 0.555 + 109.8 * heightScale * scale);
    g.scale(scale, scale);
    drawColonist(g, look || {}, { angle: -0.56, moving: false, time: 0, closeup: true });
    g.restore();

    portraitCache.set(key, img);
    if (portraitCache.size > 64) portraitCache.delete(portraitCache.keys().next().value);
  }

  c.clearRect(0, 0, canvas.width, canvas.height);
  c.drawImage(img, 0, 0, canvas.width, canvas.height);
  return true;
}
