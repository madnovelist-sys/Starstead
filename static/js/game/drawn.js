// Hand-drawn ground cover: inked grass tufts drawn once onto a canvas and scattered as
// camera-facing cards, and a gouache ground wash. They carry their own ink, like Codex's
// painted plant cards, so the line pass leaves them alone.
import * as THREE from "../vendor/three.min.js";
import { CelMaterial } from "./ink.js";

const INK = "#2e1f26";
const CELL = 256;
// tuft looks: [root colour, tip colour, accent for alien tips or null]
export const TUFTS = {
  meadow: ["#788a4c", "#c9c27a", null],
  dry: ["#93804a", "#e6cf8a", null],
  sage: ["#6e8a6a", "#cad6a6", null],
  teal: ["#4f8073", "#a6d3bc", "#e6b25a"],
  fork: ["#7a7448", "#d8cc88", "#d98c5f"],
};

function rng(seed) { let s = seed * 9301 + 49297; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }

function drawTuft(c, look, seed) {
  const [root, tip, accent] = TUFTS[look];
  // the line is a deep shade of the plant itself, as a background painter would draw it
  const line = "#" + new THREE.Color(root).multiplyScalar(0.42).getHexString();
  const r = rng(seed);
  const n = 5 + Math.floor(r() * 4);
  const blades = [];
  for (let i = 0; i < n; i++) {
    const bx = CELL / 2 + (r() - 0.5) * 96;
    const h = 92 + r() * 118;
    const lean = (bx - CELL / 2) / 48 * 26 + (r() - 0.5) * 46;
    blades.push({ bx, h, lean, w: 18 + r() * 14, depth: r() });
  }
  blades.sort((a, b) => a.depth - b.depth);
  const base = CELL - 14;
  for (const b of blades) {
    const tx = b.bx + b.lean, ty = base - b.h;
    const cx = b.bx + b.lean * 0.25, cy = base - b.h * 0.6;
    const grad = c.createLinearGradient(0, base, 0, ty);
    const dark = b.depth < 0.3;
    grad.addColorStop(0, root);
    grad.addColorStop(1, dark ? mix(root, tip, 0.35) : tip);
    if (!dark) grad.addColorStop(0.55, mix(root, tip, 0.55));
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(b.bx - b.w / 2, base);
    c.quadraticCurveTo(cx - b.w * 0.35, cy, tx, ty);
    c.quadraticCurveTo(cx + b.w * 0.35, cy, b.bx + b.w / 2, base);
    c.closePath();
    c.fill();
    c.strokeStyle = line; c.lineWidth = 4.2; c.lineJoin = "round"; c.stroke();
    // a single dry-brush highlight down the blade
    if (!dark) {
      c.strokeStyle = "rgba(255,246,214,.35)"; c.lineWidth = 2;
      c.beginPath(); c.moveTo(b.bx, base - 10); c.quadraticCurveTo(cx, cy, tx - b.lean * 0.04, ty + 12); c.stroke();
    }
    if (accent && r() < 0.55) {
      // the odd alien tip: a little seed bulb, or a fork
      if (look === "fork") {
        c.strokeStyle = line; c.lineWidth = 4;
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(tx - 10, ty - 16); c.moveTo(tx, ty); c.lineTo(tx + 9, ty - 15); c.stroke();
        c.strokeStyle = accent; c.lineWidth = 2;
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(tx - 9, ty - 14); c.moveTo(tx, ty); c.lineTo(tx + 8, ty - 13); c.stroke();
      } else {
        c.fillStyle = accent; c.beginPath(); c.ellipse(tx, ty - 6, 6.5, 9, b.lean * 0.01, 0, Math.PI * 2); c.fill();
        c.strokeStyle = line; c.lineWidth = 3.4; c.stroke();
      }
    }
  }
  // a little ground stroke at the root so it sits on the earth
  c.strokeStyle = line + "88"; c.lineWidth = 4; c.lineCap = "round";
  c.beginPath(); c.moveTo(CELL / 2 - 58, base + 3); c.quadraticCurveTo(CELL / 2, base + 8, CELL / 2 + 54, base + 2); c.stroke();
}

function mix(a, b, t) { return "#" + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString(); }

let ATLAS = null;
/** One canvas per look, each with three drawings of that tuft. */
function atlas() {
  if (ATLAS) return ATLAS;
  ATLAS = {};
  for (const [k, i] of Object.keys(TUFTS).map((k, i) => [k, i])) {
    const canvas = document.createElement("canvas");
    canvas.width = CELL * 3; canvas.height = CELL;
    const c = canvas.getContext("2d");
    for (let v = 0; v < 3; v++) { c.save(); c.translate(v * CELL, 0); drawTuft(c, k, 11 + i * 7 + v * 31); c.restore(); }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    ATLAS[k] = tex;
  }
  return ATLAS;
}

/** Scatter of camera-facing drawn tufts that hide where the ground is landscaped. */
export class DrawnGrass {
  constructor() { this.items = []; this.meshes = []; this.yaw = null; this.cellSize = 20; this.gw = 50; this.gh = 40; }

  add(x, y, z, size, look, variant, flip = false, tint = null) {
    this.items.push({ x, y, z, size, look, variant: variant % 3, flip, tint });
  }

  build(scene) {
    const maps = atlas();
    const groups = new Map();
    for (const it of this.items) {
      const key = it.look + ":" + it.variant;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(it);
    }
    for (const [key, list] of groups) {
      const [look, variant] = key.split(":");
      const geo = new THREE.PlaneGeometry(1, 1);
      geo.translate(0, 0.5, 0);
      // light the card like the ground it grows from, so it shades and takes shadows with it
      const nrm = geo.attributes.normal;
      for (let i = 0; i < nrm.count; i++) nrm.setXYZ(i, 0, 1, 0);
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, (Number(variant) + uv.getX(i)) / 3);
      const mat = new CelMaterial({ map: maps[look], alphaTest: 0.5, side: THREE.DoubleSide });
      const mesh = new THREE.InstancedMesh(geo, mat, list.length);
      mesh.userData.noInk = true;
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      mesh.userData.items = list;
      const col = new THREE.Color();
      list.forEach((it, i) => mesh.setColorAt(i, col.set(it.tint || "#ffffff")));
      scene.add(mesh);
      this.meshes.push(mesh);
    }
    this.hidden = null;
    this.orient(0, true);
  }

  /** Face the camera (cards turn with the view) and leave landscaped squares bare. */
  orient(yaw, force = false) {
    if (!force && this.yaw !== null && Math.abs(yaw - this.yaw) < 1e-4) return;
    this.yaw = yaw;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    q.setFromAxisAngle(up, yaw);
    for (const mesh of this.meshes) {
      mesh.userData.items.forEach((it, i) => {
        const gone = this.hidden && this.cellOf(it) >= 0 && this.hidden[this.cellOf(it)];
        p.set(it.x, it.y, it.z);
        s.set(gone ? 0 : it.size * (it.flip ? -1 : 1) * 1.0, gone ? 0 : it.size, 1);
        m.compose(p, q, s);
        mesh.setMatrixAt(i, m);
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  cellOf(it) {
    const i = Math.floor(it.x / this.cellSize), j = Math.floor(it.z / this.cellSize);
    return i < 0 || j < 0 || i >= this.gw || j >= this.gh ? -1 : j * this.gw + i;
  }

  /** cells: landscaping grid (non-zero squares are paths, paving, beds or soil). */
  hideCells(cells, cellSize, gw, gh) {
    this.cellSize = cellSize; this.gw = gw; this.gh = gh;
    this.hidden = cells;
    this.orient(this.yaw ?? 0, true);
  }

  dispose() {
    for (const m of this.meshes) { m.geometry.dispose(); m.material.dispose(); m.removeFromParent(); }
    this.meshes = []; this.items = [];
  }
}

/** A gouache wash for the ground: soft dabs and dry strokes, multiplied over its colours. */
export function paintedGround() {
  const S = 512, canvas = document.createElement("canvas");
  canvas.width = canvas.height = S;
  const c = canvas.getContext("2d");
  c.fillStyle = "#f2efe6"; c.fillRect(0, 0, S, S);
  const r = rng(5);
  const dab = (x, y, rx, ry, a, color) => {
    for (const dx of [-S, 0, S]) for (const dy of [-S, 0, S]) {
      c.fillStyle = color; c.beginPath(); c.ellipse(x + dx, y + dy, rx, ry, a, 0, Math.PI * 2); c.fill();
    }
  };
  const tones = ["rgba(255,236,196,.30)", "rgba(214,226,238,.24)", "rgba(226,240,206,.30)", "rgba(196,186,170,.22)", "rgba(255,250,236,.35)"];
  for (let i = 0; i < 420; i++) dab(r() * S, r() * S, 10 + r() * 46, 4 + r() * 13, -0.35 + r() * 0.5, tones[i % tones.length]);
  // dry brush: broken parallel strokes
  for (let i = 0; i < 150; i++) {
    const x = r() * S, y = r() * S, l = 14 + r() * 40, a = -1.2 + r() * 2.4;
    c.strokeStyle = r() < 0.5 ? "rgba(120,104,84,.09)" : "rgba(255,252,240,.2)";
    c.lineWidth = 1 + r() * 2.2;
    for (let k = 0; k < 3; k++) {
      const o = (k - 1) * 2.4;
      c.beginPath(); c.moveTo(x, y + o); c.lineTo(x + Math.cos(a) * l * (0.6 + r() * 0.4), y + o + Math.sin(a) * l); c.stroke();
    }
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}
