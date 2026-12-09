// Miniature models for the 3D diorama, built from simple sculpted shapes.
// World units: 40 = 1 metre. Ground is y = 0; ground-map x -> X, ground-map y -> Z.
import * as THREE from "../vendor/three.min.js";
import { CelMaterial } from "./ink.js";
import { dressedLimb, garmentFront, garmentGeometry } from "./avatar_geometry.js";
import { makeStrideTorso, poseStride, strideLeg } from "./colonist_stride.js";

const MATS = new Map();
export function mat(color, opts = {}) {
  const key = color + JSON.stringify(opts);
  if (!MATS.has(key)) MATS.set(key, new CelMaterial({ color, roughness: 0.86, metalness: 0, ...opts }));
  return MATS.get(key);
}
function mesh(geo, material, { x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, shadow = true } = {}) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.scale.set(sx, sy, sz);
  m.castShadow = shadow; m.receiveShadow = true;
  return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (rt, rb, h, seg = 16, open = false) => new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
const sph = (r, ws = 18, hs = 12) => new THREE.SphereGeometry(r, ws, hs);
const cap = (r, len, seg = 10) => new THREE.CapsuleGeometry(r, len, 4, seg);

function rbox(w, h, d, r = 2) {
  // a softly bevelled box for that hand-made miniature feel
  const s = new THREE.Shape();
  const x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: d - r * 2, bevelEnabled: true, bevelSize: r * 0.8, bevelThickness: r, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -(d - r * 2) / 2);
  return g;
}

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); }
  return t;
}

export function hash(x, y, s = 0) {
  let n = (x * 374761393 + y * 668265263 + s * 982451653) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}
export function noise(x, y, s = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const a = hash(ix, iy, s), b = hash(ix + 1, iy, s), c = hash(ix, iy + 1, s), d = hash(ix + 1, iy + 1, s);
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}
export function fbm(x, y, s = 0, o = 4) {
  let t = 0, amp = 0.5, f = 1, n = 0;
  for (let i = 0; i < o; i++) { t += amp * noise(x * f, y * f, s + i * 7); n += amp; amp *= 0.5; f *= 2; }
  return t / n;
}

export const PAL = {
  grass: "#7f9550", grassDark: "#56743f", grassDry: "#a39a5c", path: "#a68b62",
  plaster: "#f1e5c6", timber: "#7a5436", roof: "#4c7a72", roofDark: "#365c57", stone: "#b9b09c",
  door: "#3e7a80", glass: "#86b6c4", metal: "#8ca5ad", metalDark: "#4e6670", wood: "#b98d5c", woodDark: "#8a6440",
  leaf: "#6c9c86", leafLight: "#9cc29c", bark: "#e2d8c4", orange: "#e8743a", red: "#d4513f", cream: "#f6efdc",
};

// =========================================================================== people

const SHIRT = "#d8cab0", LEATHER = "#4c3a2d";
const TEXTILES = new Map();
let weave;

function fabric(color) {
  if (!weave) {
    const size = 64, pixels = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const thread = ((x + y * 2) % 4 < 2 ? 13 : 0) + ((y + x * 2) % 4 < 2 ? 8 : 0);
      const value = 214 + thread + Math.floor(hash(x, y, 31) * 8 + noise(x / 10, y / 10, 32) * 13);
      pixels.set([value, value, value, 255], (y * size + x) * 4);
    }
    weave = new THREE.DataTexture(pixels, size, size);
    weave.wrapS = weave.wrapT = THREE.RepeatWrapping;
    weave.repeat.set(2, 2);
    weave.magFilter = THREE.LinearFilter;
    weave.minFilter = THREE.LinearMipmapLinearFilter;
    weave.generateMipmaps = true;
    weave.needsUpdate = true;
  }
  if (!TEXTILES.has(color)) TEXTILES.set(color, new CelMaterial({ color, map: weave, roughness: 0.97 }));
  return TEXTILES.get(color);
}

const tapered = (profile, segments = 18) => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

const TROUSER_LEG = [
  [-33, 1.68, 1.56, 0.03, 0.04], [-31.0, 1.89, 1.75, 0, 0.14], [-28.3, 2.05, 1.78, 0.04, 0.16],
  [-25.0, 2.18, 1.85, 0.02, 0.06], [-20.0, 2.23, 1.94, 0.06, 0.13], [-17.6, 2.43, 2.22, 0.16, 0.22],
  [-15.3, 2.55, 2.26, 0.08, 0.1], [-11.1, 2.75, 2.5, -0.04, 0.11], [-6.2, 3.31, 2.70, -0.17, 0.16],
  [-2.4, 3.49, 2.72, -0.18, 0.09], [1.23, 3.11, 2.49, -0.13, 0.04], [2, 0, 0, 0, 0],
];
const SLEEVE = [
  [-20.7, 1.23, 1.13, 0.05, 0.04], [-19.4, 1.39, 1.27, 0.06, 0.11], [-16.6, 1.65, 1.46, 0.05, 0.10],
  [-13.8, 1.89, 1.69, -0.04, 0.18], [-11.5, 1.91, 1.8, 0, 0.21], [-9.1, 2.08, 1.83, -0.06, 0.13],
  [-5.7, 2.2, 1.94, -0.04, 0.08], [-3.2, 2.5, 2.08, 0.06, 0.08], [-0.65, 2.42, 2.01, 0.06, 0.03],
  [0.93, 1.81, 1.49, 0.03, 0.02], [2.35, 0.01, 0.01, 0, 0],
];

function jacketProfile(female, cut) {
  const ease = cut === "overshirt" ? 0.19 : cut === "work-vest" ? -0.18 : 0;
  return [
    [32.4, 7.68, 3.75, -0.03, 0.08], [33.6, 7.80, 3.82, -0.03, 0.13], [35.3, 7.60, 3.74, -0.05, 0.16],
    [38.1, 7.18, 3.68, 0.02, 0.22], [41.2, 6.65, 3.55, 0.08, 0.22], [44.9, 6.71, 3.77, 0.09, 0.13],
    [48.2, 7.30, 4.20, 0.14, 0.11], [51.6, 8.18, 4.21, 0.04, 0.07], [54.0, 8.65, 3.88, -0.04, 0.07],
    [55.7, 7.99, 3.50, -0.05, 0.06], [57.0, 5.93, 2.96, -0.08, 0.04], [58.3, 2.87, 2.15, -0.09, 0.02],
  ].map(([y, width, depth, offset, folds], i) => {
    const widthChange = female ? [0.16, 0.25, 0.27, 0.03, -0.39, -0.38, -0.31, -0.48, -0.79, -0.73, -0.38, -0.14][i] : 0;
    const depthChange = female ? 0.31 * Math.exp(-((y - 48) ** 2) / 12) : 0;
    return [y, width + widthChange + ease, depth + depthChange, offset, folds];
  });
}

function frontPlacket(profile) {
  const vertices = [], uvs = [], indices = [];
  const front = new THREE.BufferGeometry();
  for (let i = 0; i <= 18; i++) {
    const y = 33.8 + i * 1.19;
    for (const x of [-0.51, 0.59]) vertices.push(x, y, garmentFront(profile, x, y) + 0.225);
    uvs.push(0, i / 18, 1, i / 18);
    if (i) {
      const a = (i - 1) * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  front.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  front.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  front.setIndex(indices);
  front.computeVertexNormals();
  return front;
}

function clearDetails(group) {
  group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
  group.clear();
}

const HEAD_PROFILE = [[0, -5.36], [1.47, -5.22], [2.41, -4.72], [3.2, -3.8], [3.72, -2.55], [4.1, -1.46], [4.26, -0.60],
  [4.27, 0.43], [4.14, 1.62], [4.03, 2.94], [3.58, 4.06], [2.73, 4.96], [1.49, 5.31], [0, 5.44]];

/** Bend the face's shading normals toward a smooth egg, the way cel animators keep shadows on a face to clean shapes. */
function smoothFaceNormals(geo) {
  const pos = geo.attributes.position, nor = geo.attributes.normal, n = new THREE.Vector3(), e = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    e.set(x / 17.5, (y - 0.4) / 28, z / 15).normalize();
    n.set(nor.getX(i), nor.getY(i), nor.getZ(i));
    const w = 0.82 * THREE.MathUtils.smoothstep(z, -2.5, 1.0) * (1 - 0.6 * THREE.MathUtils.smoothstep(-y, 3.8, 5.3));
    n.lerp(e, w).normalize();
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  nor.needsUpdate = true;
}

function headDepth(y, z, x) {
  const forward = THREE.MathUtils.smoothstep(z, 0, 2.4);
  const chin = THREE.MathUtils.smoothstep(-y, 1, 4.8) * (0.38 + 0.24 * forward);
  const cheek = 0.22 * Math.exp(-((Math.abs(x) - 2.75) ** 2) / 1.5 - ((y + 1.2) ** 2) / 1.44);
  const socket = 0.21 * Math.exp(-((Math.abs(x) - 1.56) ** 2) / 0.89 - ((y - 0.04) ** 2) / 0.4);
  return z * 0.93 + chin + forward * (cheek - socket) - Math.max(0, y - 2) * 0.075;
}

// Hair shapes, drawn as a few clear masses so each style reads as a silhouette at game
// scale and takes a clean ink line: a cap that follows a real hairline, plus locks.
const HAIR = {
  //          hairline  top volume  sides  bumps  tight back
  short:      [2.85, 1.05, 0.42, 0, 0],
  "side-part":[2.9, 0.85, 0.4, 0, 0],
  cropped:    [3.05, 0.32, 0.2, 0, 0],
  curly:      [2.75, 1.4, 0.75, 0.42, 0],
  "long-curly":[2.72, 1.45, 0.72, 0.44, 0],
  coils:      [2.65, 2.7, 1.05, 0.36, 0],
  wavy:       [2.8, 0.95, 0.7, 0, 0],
  long:       [2.8, 0.75, 0.55, 0, 0],
  bun:        [2.85, 0.55, 0.35, 0, 0],
  braid:      [2.85, 0.55, 0.35, 0, 0],
  "tied-back":[2.85, 0.6, 0.35, 0, 0],
  undercut:   [2.95, 1.0, 0.06, 0, 1],
  shaved:     [3.0, 0.07, 0.07, 0, 0],
};

// The skull's side profile, sampled densely, so the hair can follow it as an offset shell.
const HEAD_CURVE = new THREE.SplineCurve(HEAD_PROFILE.map(([r, y]) => new THREE.Vector2(r, y))).getPoints(240);

function profileAt(u) {
  const n = HEAD_CURVE.length - 1, f = THREE.MathUtils.clamp(u, 0, n);
  const i = Math.min(n - 1, Math.floor(f)), k = f - i;
  const a = HEAD_CURVE[i], b = HEAD_CURVE[i + 1];
  const r = Math.max(0, a.x + (b.x - a.x) * k), y = a.y + (b.y - a.y) * k;
  // the outward normal of the profile in the (radius, height) plane
  const t0 = HEAD_CURVE[Math.max(0, i - 2)], t1 = HEAD_CURVE[Math.min(n, i + 3)];
  let nr = t1.y - t0.y, ny = -(t1.x - t0.x);
  const len = Math.hypot(nr, ny) || 1;
  nr /= len; ny /= len;
  if (i >= n - 3) { nr = 0; ny = 1; }
  return [r, y, nr, ny];
}

/** The hair cap: a shell that sits a little proud of the skull, cut along a real hairline and closed over the crown. */
function scalp(style) {
  const [front, top, sides, bumps, tight] = HAIR[style] || HAIR.short;
  const cols = 40, rows = 18, n = HEAD_CURVE.length - 1;
  const position = [], color = [], index = [];
  for (let c = 0; c <= cols; c++) {
    const angle = (c / cols) * Math.PI * 2;
    const side = Math.sin(angle), fr = Math.cos(angle);
    // forehead hairline with a soft dip at the temples, sideburns in front of the ears, nape at the back
    const temple = Math.exp(-((Math.abs(side) - 0.62) ** 2) / 0.03) * 0.5 * Math.max(0, fr);
    const hairline = fr > 0 ? 0.35 + fr * front - temple : 0.35 + 3.05 * fr;
    let u0 = HEAD_CURVE.findIndex((p) => p.y >= hairline);
    if (u0 < 0) u0 = n;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const [r, y, nr, ny] = profileAt(u0 + (n - u0) * t);
      const up = THREE.MathUtils.smoothstep(t, 0.1, 0.9);
      let vol = sides * (1 - up) + top * up * 0.62 + 0.12;
      if (tight) vol = 0.22 + top * THREE.MathUtils.smoothstep(t, 0.55, 0.9) * 0.7;
      vol = Math.max(vol, 0.2);
      // a little fullness at the back of the crown, as real hair has
      vol += Math.max(0, -fr) * up * (1 - up) * 1.2 * Math.min(1, top);
      if (bumps) vol += bumps * (0.5 + 0.5 * Math.sin(angle * 9 + t * 11) * Math.sin(angle * 5 - t * 7)) * up;
      // the edge thins to a clean line at the hairline
      vol *= 0.4 + 0.6 * THREE.MathUtils.smoothstep(t, 0, 0.22);
      const rr = r + nr * vol, yy = y + ny * vol;
      position.push(side * rr, yy, headDepth(yy, fr * rr, side * rr));
      const value = 0.78 + 0.18 * t;
      color.push(value, value, value);
    }
  }
  for (let c = 0; c < cols; c++) {
    for (let j = 0; j < rows; j++) {
      const a = c * (rows + 1) + j, b = (c + 1) * (rows + 1) + j;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute("color", new THREE.Float32BufferAttribute(color, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

function hairSweep(points, width, height, shade, tuckUnderHat = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const segments = 16, sides = 10;
  const geo = new THREE.TubeGeometry(curve, segments, 1, sides);
  const pos = geo.attributes.position;
  for (let j = 0; j <= segments; j++) {
    const t = j / segments, center = curve.getPointAt(t);
    const profile = 0.06 + Math.sin(Math.PI * t) ** 0.7;
    for (let i = 0; i <= sides; i++) {
      const n = j * (sides + 1) + i;
      pos.setXYZ(n, center.x + (pos.getX(n) - center.x) * width * profile,
        center.y + (pos.getY(n) - center.y) * height * profile, center.z + (pos.getZ(n) - center.z) * width * profile);
    }
  }
  geo.computeVertexNormals();
  const sweep = mesh(geo, null);
  sweep.userData.hairLight = shade;
  sweep.userData.tuckUnderHat = tuckUnderHat;
  return sweep;
}

/** A soft mass of hair (ellipsoid), for curtains, falls and buns. */
function hairMass(group, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, shade = 1, tuck = true) {
  const m = mesh(sph(1, 18, 12), null, { x, y, z, sx, sy, sz, rx, ry, rz });
  m.userData.hairLight = shade; m.userData.tuckUnderHat = tuck;
  group.add(m);
  return m;
}

// the eyebrow shapes on the Me page, for the classic figure: thickness, lift and tilt
const CLASSIC_BROWS = { soft: [1, 0, 0], straight: [1.05, 0, 0.06], arched: [0.9, 0.1, 0], angled: [1, 0.04, 0.12],
  bushy: [1.45, -0.02, 0], fine: [0.6, 0.02, 0] };

function styleHair(group, style) {
  if (style === "bald") return;
  const cap = mesh(scalp(style), null);
  cap.userData.scalp = true;
  if (style === "shaved") cap.userData.stubble = 0.5;
  group.add(cap);
  if (style === "short") {
    // a side-swept fringe lying along the hairline
    group.add(hairSweep([[-3.3, 4.6, 2.7], [-1.5, 5.6, 3.3], [0.9, 5.5, 3.25], [2.9, 4.5, 2.5], [3.9, 3.2, 1.3]], 1.05, 0.55, 1.08, true));
  } else if (style === "side-part") {
    group.add(hairSweep([[-1.9, 6.0, 2.6], [0.4, 6.1, 3.1], [2.7, 5.2, 2.6], [3.9, 3.6, 1.4]], 1.3, 0.55, 1.08, true));
  } else if (style === "undercut") {
    // longer on top, combed up and back from the forehead
    hairMass(group, 0.2, 5.15, 2.3, 2.7, 1.0, 1.9, -0.45, 0, 0, 1.06);
  } else if (style === "curly") {
    for (let i = 0; i < 12; i++) {
      const a = i * 2.4, r = i < 4 ? 1.9 : 3.7;
      const v = 0.75 + hash(i, 7, 4) * 0.3;
      hairMass(group, Math.cos(a) * r, (i < 4 ? 5.8 : 4.5) + hash(i, 2, 4) * 0.6, Math.sin(a) * r * 0.9 - 0.4, v * 1.2, v, v * 1.15, 0, 0, 0, 0.94 + hash(i, 3, 4) * 0.12);
    }
  } else if (style === "long-curly") {
    for (let i = 0; i < 10; i++) {
      const a = i * 2.45, r = i < 4 ? 1.85 : 3.55;
      const v = 0.78 + hash(i, 5, 4) * 0.28;
      hairMass(group, Math.cos(a) * r, (i < 4 ? 5.8 : 4.4) + hash(i, 2, 4) * 0.5, Math.sin(a) * r * 0.88 - 0.4, v * 1.18, v, v * 1.12, 0, 0, 0, 0.95 + hash(i, 3, 4) * 0.1);
    }
    for (const side of [-1, 1]) {
      group.add(hairSweep([[side * 1.4, 5.2, 2.1], [side * 3.5, 3.6, 1.7], [side * 3.9, 0.2, 1.1], [side * 3.5, -3.6, 0.9], [side * 3.7, -6.8, 0.5]], 1.28, 1.22, 1.02, true));
    }
    hairMass(group, 0, -2.0, -2.6, 4.5, 7.2, 2.9, 0.14, 0, 0, 0.93);
  } else if (style === "wavy") {
    // chin-length waves, parted at the side
    for (const side of [-1, 1]) {
      group.add(hairSweep([[side * 1.2, 5.4, 2.3], [side * 3.4, 4.0, 2.0], [side * 4.15, 1.0, 1.2], [side * 4.1, -1.6, 0.6], [side * 4.4, -3.4, 0.1]], 1.15, 1.1, 1.02 + side * 0.03, true));
    }
    hairMass(group, 0, 0.2, -2.7, 4.3, 4.4, 2.6, 0.12, 0, 0, 0.93);
  } else if (style === "long") {
    // curtains past the shoulders and a fall down the back
    for (const side of [-1, 1]) {
      group.add(hairSweep([[side * 1.1, 5.5, 2.3], [side * 3.4, 4.0, 2.0], [side * 4.2, 0.5, 1.0], [side * 4.2, -4.5, 0.1], [side * 3.9, -9.2, -0.7]], 1.15, 1.25, 1.03, true));
    }
    hairMass(group, 0, -2.2, -2.5, 4.4, 7.6, 2.7, 0.16, 0, 0, 0.93);
  } else if (style === "bun") {
    hairMass(group, 0, 6.2, -2.6, 2.3, 2.1, 2.0, -0.5, 0, 0, 1.04);
  } else if (style === "tied-back") {
    hairMass(group, 0, 4.4, -4.2, 1.2, 1.0, 1.0, 0, 0, 0, 0.9);
    group.add(hairSweep([[0, 4.1, -4.6], [0.2, 2.2, -5.6], [0.6, -1.6, -5.7], [0.9, -5.6, -5.0], [1.1, -8.4, -4.4]], 1.45, 1.25, 1.06));
  } else if (style === "braid") {
    hairMass(group, -2.6, 3.0, -3.0, 1.2, 1.1, 1.0, 0, 0, 0, 0.92);
    for (let i = 0; i < 9; i++) {
      hairMass(group, -3.4 - i * 0.18 + (i % 2 ? 0.45 : -0.2), 1.4 - i * 1.35, -2.4 + i * 0.32,
        1.25 - i * 0.06, 1.0, 1.05 - i * 0.04, 0, 0, i % 2 ? 0.55 : -0.5, i % 2 ? 1.06 : 0.94, false);
    }
  }
}

export function makeHuman(look) {
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const { pivot: torso, upper } = makeStrideTorso(body, new THREE.Vector3(0, 41, 0));
  const R = { root, body, look: null };
  const palette = { skin: [], jacket: [], sleeves: [], trim: [], trousers: [], brows: [] };
  const attach = (parent, geo, options, key) => {
    const part = mesh(geo, typeof key === "string" ? null : key, options);
    parent.add(part);
    if (typeof key === "string") palette[key].push(part);
    return part;
  };
  const leather = mat("#57412f", { roughness: 0.88 }), sole = mat("#372f26"), hardware = mat("#ae9571", { metalness: 0.22, roughness: 0.83 });

  // Full-length trousers and leather boots share the grounded walking rig.
  R.hips = []; R.knees = []; R.shoulderMounts = [];
  R.strideLegs = []; R.ankles = [];
  const hipMounts = [];
  const patches = [], bootTops = [], laces = [];
  for (const side of [-1, 1]) {
    const { mount, upper: hip, lower: knee, clothing } = dressedLimb(side < 0 ? "left-trouser" : "right-trouser", TROUSER_LEG, 16.7);
    mount.position.set(side * 3.93, 35.5, 0);
    body.add(mount); hipMounts.push(mount); palette.trousers.push(clothing);
    patches.push(attach(knee, rbox(3.45, 4.65, 0.36, 0.16), { x: side * 0.18, y: -1.55, z: 2.2, rz: 0.08 * side, shadow: false }, fabric("#657270")));
    const ankle = new THREE.Group(), boot = new THREE.Group();
    ankle.position.y = -15.5;
    boot.position.y = -ankle.position.y;
    knee.add(ankle); ankle.add(boot);
    const hipAt = mount.position.clone(), kneeAt = hipAt.clone().add(knee.position);
    R.strideLegs.push(strideLeg(hipAt, kneeAt, kneeAt.clone().add(ankle.position), -3.22, -1.5, 4.9));
    R.ankles.push(ankle);
    // a sole that follows the boot's outline, with a low heel
    attach(boot, sph(1, 20, 10), { y: -18.12, z: 2.45, sx: 2.38, sy: 0.6, sz: 3.95 }, sole);
    attach(boot, rbox(3.3, 0.9, 2.4, 0.4), { y: -18.25, z: -0.35 }, sole);
    attach(boot, sph(1, 20, 12), { y: -17.05, z: 2.42, sx: 2.3, sy: 1.5, sz: 3.85 }, leather);
    attach(boot, sph(1, 18, 10), { y: -15.55, z: 0.91, sx: 1.93, sy: 2.27, sz: 2.36, rx: -0.32 }, leather);
    attach(boot, cyl(1.91, 2.12, 3.5), { y: -14.64, sz: 0.85 }, leather);
    bootTops.push(attach(boot, cyl(2.18, 1.96, 5.3), { y: -11.65, sz: 0.85 }, leather));
    const ties = new THREE.Group(); boot.add(ties); laces.push(ties);
    for (let j = 0; j < 4; j++) attach(ties, box(1.38, 0.13, 0.19), { y: -15.0 - j * 0.37, z: 3.03 + j * 0.29, rz: j % 2 ? 0.14 : -0.14, shadow: false }, mat("#ac9374"));
    R.hips.push(hip); R.knees.push(knee);
  }

  const tailoring = new THREE.Group(); upper.add(tailoring);
  R.torso = attach(tailoring, garmentGeometry(jacketProfile(false, "field-jacket")), {}, "jacket");
  const neckline = [[-2.12, 58.21], [-2.9, 57.28], [-1.39, 56.47], [0, 55.62], [1.39, 56.47], [2.9, 57.28], [2.12, 58.21], [0, 57.14]];
  const inset = new THREE.BufferGeometry();
  inset.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(neckline.length * 3), 3));
  inset.setAttribute("uv", new THREE.Float32BufferAttribute(neckline.flatMap(([x, y]) => [(x + 3) / 6, (y - 55.5) / 3]), 2));
  inset.setIndex([0, 1, 2, 0, 2, 7, 2, 3, 7, 3, 4, 7, 4, 6, 7, 4, 5, 6]);
  attach(tailoring, inset, { shadow: false }, fabric(SHIRT));
  const placket = attach(tailoring, new THREE.BufferGeometry(), { shadow: false }, "trim");
  // a turned-down collar, so the neckline reads as a work jacket and not a cut-out
  const collar = [];
  for (const side of [-1, 1]) {
    const flap = new THREE.Group(); tailoring.add(flap); collar.push(flap);
    attach(flap, rbox(3.6, 2.5, 0.42, 0.18), { x: side * 0.4, y: -0.7, rz: side * 0.62, rx: -0.35 }, "trim");
    flap.userData.side = side;
  }
  const buttons = [];
  const pockets = new THREE.Group(); tailoring.add(pockets);
  for (const side of [-1, 1]) {
    const pocket = new THREE.Group(); pocket.position.set(side * 3.55, 48.1, 0); pocket.rotation.y = side * 0.32; pockets.add(pocket);
    attach(pocket, rbox(4.0, 4.05, 0.65, 0.22), {}, "jacket");
    attach(pocket, rbox(4.14, 1.14, 0.47, 0.15), { y: 1.83, z: 0.36, rx: -0.12 }, "trim");
    attach(pocket, box(3.59, 0.063, 0.10), { y: 1.49, z: 0.6, shadow: false }, hardware);
  }
  for (let i = 0; i < 6; i++) buttons.push(attach(tailoring, sph(0.29, 10, 6), { x: 0.25, y: 35.8 + i * 3.66, sz: 0.55, shadow: false }, hardware));

  const neck = attach(upper, tapered([[0, 56.4], [2.55, 56.7], [2.26, 58.12], [2.0, 59.85], [2.13, 61.61], [2.46, 62.19], [0, 62.23]]), { sz: 0.91 }, "skin");
  R.head = new THREE.Group(); R.head.position.y = 66.15; upper.add(R.head);
  // The cheek, chin and brow are part of the head surface.
  const faceCurve = new THREE.SplineCurve(HEAD_PROFILE.map(([r, y]) => new THREE.Vector2(r, y)));
  const face = new THREE.LatheGeometry(faceCurve.getPoints(44).map((p) => p.setX(Math.max(0, p.x))), 36);
  const vertices = face.attributes.position;
  for (let i = 0; i < vertices.count; i++) {
    vertices.setZ(i, headDepth(vertices.getY(i), vertices.getZ(i), vertices.getX(i)));
  }
  face.computeVertexNormals();
  smoothFaceNormals(face);
  const baseFace = vertices.array.slice();
  R.skull = attach(R.head, face, {}, "skin");
  const eyes = [], brows = [], mouth = [], irises = [], ears = [];
  const nose = new THREE.Group(); R.head.add(nose);
  attach(nose, garmentGeometry([
    [-2.19, 0.1, 0.11, 3.65, 0], [-2.03, 0.55, 0.46, 4.04, 0], [-1.78, 0.74, 0.70, 4.08, 0],
    [-1.42, 0.68, 0.77, 4.03, 0], [-0.97, 0.52, 0.63, 3.95, 0], [-0.4, 0.40, 0.46, 3.85, 0],
    [0.33, 0.39, 0.33, 3.79, 0], [0.93, 0.37, 0.20, 3.72, 0], [1.22, 0.16, 0.08, 3.65, 0],
  ]), { shadow: false }, "skin");
  for (const side of [-1, 1]) {
    const ear = attach(R.head, sph(1, 12, 8), { x: side * 4.08, y: -0.8, z: -0.16, sx: 0.72, sy: 1.39, sz: 0.87, rz: -side * 0.17, shadow: false }, "skin");
    ears.push({ ear, side, rest: ear.geometry.attributes.position.array.slice() });
    const eye = new THREE.Group(); eye.position.set(side * 1.55, 0.07, 3.59); eye.rotation.y = side * 0.25; R.head.add(eye); eyes.push(eye);
    attach(eye, sph(1, 16, 10), { sx: 0.87, sy: 0.31, sz: 0.22, shadow: false }, mat("#e1d9c8"));
    const lid = new THREE.CatmullRomCurve3([[-0.88, 0.02, 0.011], [-0.52, 0.20, 0.15], [0.0, 0.305, 0.17],
      [0.52, 0.20, 0.142], [0.88, 0.02, 0.008]].map((p) => new THREE.Vector3(...p)));
    attach(eye, new THREE.TubeGeometry(lid, 14, 0.075, 6), { shadow: false }, "skin");
    const irisX = side * 0.09;
    irises.push(attach(eye, sph(1, 14, 8), { x: irisX, z: 0.194, sx: 0.268, sy: 0.268, sz: 0.065, shadow: false }, mat("#694b32")));
    attach(eye, sph(1, 12, 8), { x: irisX, z: 0.251, sx: 0.132, sy: 0.132, sz: 0.025, shadow: false }, mat("#27211a"));
    attach(eye, sph(1, 10, 6), { x: irisX - 0.073, y: 0.090, z: 0.274, sx: 0.047, sy: 0.052, sz: 0.017, shadow: false }, mat("#ebe1d1"));
    brows.push(attach(eye, sph(1, 14, 8), { y: 0.85, z: 0.035, sx: 0.91, sy: 0.151, sz: 0.235, rz: side * -0.06, shadow: false }, "brows"));
    if (side < 0) {
      // a drawn mouth: one easy line with a hint of a smile, as an animator would put it
      const smile = new THREE.CatmullRomCurve3([[-1.12, -2.92, 3.3], [-0.6, -3.14, 3.58], [0, -3.2, 3.66], [0.6, -3.14, 3.58], [1.12, -2.92, 3.3]].map((p) => new THREE.Vector3(...p)));
      mouth.push(attach(R.head, new THREE.TubeGeometry(smile, 16, 0.12, 6), { shadow: false }, null));
    } else {
      mouth.push(attach(R.head, sph(1, 14, 8), { y: -3.62, z: 3.36, sx: 0.72, sy: 0.2, sz: 0.28, shadow: false }, null));
    }
  }
  mouth[0].name = "Mouth seam";
  mouth[1].name = "Lower lip";
  const mouthVertices = mouth[0].geometry.attributes.position;
  const restMouth = mouthVertices.array.slice();
  // the small features of the face: inked in close-ups, left as clean paint at game distance
  R.faceDetail = [];
  nose.traverse((o) => { if (o.isMesh) R.faceDetail.push(o); });
  for (const eye of eyes) eye.traverse((o) => { if (o.isMesh) R.faceDetail.push(o); });
  R.faceDetail.push(...mouth);
  R.setInkDetail = (on) => {
    for (const o of R.faceDetail) o.userData.noInk = !on;
    // at game distance the eyes are drawn a little bolder so the face still reads
    for (const eye of eyes) eye.scale.set(on ? 1 : 1.25, on ? 1 : 1.45, 1);
  };
  R.hair = new THREE.Group(); R.head.add(R.hair);
  // arms
  R.shoulders = []; R.elbows = []; R.hands = [];
  for (const side of [-1, 1]) {
    const { mount, upper: sh, lower: el, clothing } = dressedLimb(side < 0 ? "left-sleeve" : "right-sleeve", SLEEVE, 10.9);
    mount.position.set(side * 7.7, 54.15, 0);
    upper.add(mount); R.shoulderMounts.push(mount); palette.sleeves.push(clothing);
    attach(el, cyl(1.43, 1.37, 1.48), { y: -9.3, sz: 0.93 }, "trim");
    const hand = new THREE.Group(); hand.position.y = -10.5; el.add(hand);
    attach(hand, sph(1, 16, 12), { y: -0.91, sx: 0.75, sy: 1.24, sz: 0.60, rx: -0.12 }, "skin");
    attach(hand, sph(1, 12, 8), { x: -side * 0.61, y: -1.3, z: 0.34, sx: 0.33, sy: 0.94, sz: 0.34, rz: -side * 0.42 }, "skin");
    for (const [i, length] of [1.21, 1.49, 1.37, 1.05].entries()) {
      const x = (i - 1.5) * 0.37 * side;
      attach(hand, cap(0.185, length, 8), { x, y: -1.58 - length / 2, z: 0.15, rx: -0.26, rz: side * (1.5 - i) * 0.086 }, "skin");
    }
    R.shoulders.push(sh); R.elbows.push(el); R.hands.push(hand);
  }
  R.toolSlot = new THREE.Group(); R.toolSlot.position.y = -11.1; R.elbows[1].add(R.toolSlot);
  R.cosmetic = new THREE.Group(); upper.add(R.cosmetic);
  const headwear = new THREE.Group(); R.head.add(headwear);

  R.setLook = (look) => {
    const key = JSON.stringify(look || {});
    if (R.lookKey === key) return;
    R.lookKey = key; R.look = look || {};
    const color = R.look.jacket || "#c9764a", sk = R.look.skin || "#e0b08a", hr = R.look.hair || "#5a3a26";
    const darker = (tint, amount) => new THREE.Color(tint).multiplyScalar(amount).getStyle();
    const female = R.look.gender === "female";
    const top = R.look.top || "field-jacket", trousers = R.look.trousers || "work";
    const jacket = fabric(color), trim = fabric(darker(color, 0.84));
    const pants = fabric({ work: "#484f55", patched: "#555c54", trail: "#76634e" }[trousers] || "#484f55");
    const materials = { skin: mat(sk), jacket, sleeves: top === "work-vest" ? fabric(SHIRT) : jacket, trim, trousers: pants,
      brows: mat(darker(hr === "#e8dcc2" ? sk : hr, 0.59)) };
    for (const [kind, parts] of Object.entries(palette)) for (const part of parts) part.material = materials[kind];
    const fit = `${female}:${top}`;
    if (R.fit !== fit) {
      R.fit = fit;
      const profile = jacketProfile(female, top);
      R.torso.geometry.dispose();
      R.torso.geometry = garmentGeometry(profile);
      placket.geometry.dispose();
      placket.geometry = frontPlacket(profile);
      const positions = inset.attributes.position;
      for (const [i, [x, y]] of neckline.entries()) positions.setXYZ(i, x, y, garmentFront(profile, x, y) + 0.27);
      positions.needsUpdate = true;
      inset.computeVertexNormals(); inset.computeBoundingSphere();
      for (const pocket of pockets.children) pocket.position.z = garmentFront(profile, pocket.position.x, pocket.position.y) + 0.17;
      for (const flap of collar) {
        const x = flap.userData.side * 2.45, y = 57.0;
        flap.position.set(x, y, garmentFront(profile, x, y) + 0.32);
        flap.visible = top !== "work-vest";
      }
      pockets.children[1].visible = top !== "overshirt";
      for (const button of buttons) button.position.z = garmentFront(profile, button.position.x, button.position.y) + 0.37;
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1;
        R.shoulderMounts[i].position.x = side * (female ? 6.94 : 7.58);
        hipMounts[i].position.x = side * (female ? 4.02 : 3.79);
        R.hands[i].scale.setScalar(female ? 1.06 : 1.14);
      }
      neck.scale.x = female ? 0.94 : 1;
    }
    for (const patch of patches) patch.visible = trousers === "patched";
    for (const top of bootTops) top.visible = R.look.boots === "riding";
    for (const ties of laces) ties.visible = R.look.boots !== "riding";
    const factor = (k) => ((R.look[k] ?? 50) - 50) / 50;
    R.head.scale.x = (female ? 0.965 : 1) + factor("face_width") * 0.15;
    const jaw = (female ? -0.13 : 0) + factor("jaw") * 0.22;
    for (let i = 0; i < vertices.count; i++) {
      const offset = i * 3;
      const y = baseFace[offset + 1];
      const lower = THREE.MathUtils.smoothstep(-y, 0.7, 4.7);
      const cheek = female ? 0.023 * Math.exp(-((y + 1.2) ** 2) / 1.9) : 0;
      vertices.setX(i, baseFace[offset] * (1 + lower * jaw + cheek));
    }
    vertices.needsUpdate = true;
    face.computeVertexNormals(); smoothFaceNormals(face); face.computeBoundingBox(); face.computeBoundingSphere();
    nose.scale.x = (female ? 0.93 : 1) * (1 + factor("nose_width") * 0.14);
    nose.scale.z = 1 + factor("nose") * 0.047;
    nose.position.z = factor("nose") * 0.33;
    for (const [i, eye] of eyes.entries()) {
      eye.position.x = (i ? 1 : -1) * (1.55 + factor("eyes") * 0.37);
      eye.position.z = 3.59 - factor("eyes") * 0.18;
      // the eyebrow shapes, as near as this figure's simple brows come: thickness, lift and tilt
      const [thick, lift, tilt] = CLASSIC_BROWS[R.look.brows] || CLASSIC_BROWS.soft, side = i ? 1 : -1;
      brows[i].scale.y = (female ? 0.116 : 0.151) * thick;
      brows[i].position.y = 0.85 + lift;
      brows[i].rotation.z = side * (-0.06 + tilt);
      irises[i].material = mat(R.look.iris || "#694b32");
    }
    for (const [i, lip] of mouth.entries()) lip.material = mat(darker(sk, i ? 0.8 : 0.48));
    const mouthShape = factor("mouth_shape"), lipThickness = factor("lip_thickness");
    if (R.mouthShape !== mouthShape || R.lipThickness !== lipThickness) {
      R.mouthShape = mouthShape;
      R.lipThickness = lipThickness;
      for (let i = 0; i < mouthVertices.count; i++) {
        const across = Math.min(1, Math.abs(restMouth[i * 3]) / 1.12);
        const y = restMouth[i * 3 + 1], seam = -3.2 + 0.28 * across ** 2;
        mouthVertices.setY(i, y + 0.255 * mouthShape * THREE.MathUtils.smoothstep(across, 0.22, 1) + (y - seam) * 0.45 * lipThickness);
      }
      mouthVertices.needsUpdate = true;
      mouth[0].geometry.computeVertexNormals();
      mouth[0].geometry.computeBoundingSphere();
      mouth[1].scale.y = 0.20 * (1 + 0.62 * lipThickness);
      mouth[1].position.y = -3.62 - 0.09 * lipThickness;
    }
    const earShape = factor("ear_shape"), earSize = factor("ear_size");
    const earScale = 1 + 0.26 * earSize;
    for (const { ear, side, rest } of ears) {
      ear.position.set(side * (4.08 + 0.13 * earSize), -0.8 + 0.56 * factor("ear_position"), -0.16);
      ear.scale.set(0.72 * earScale, 1.39 * earScale, 0.87 * earScale);
      if (earShape === R.earShape) continue;
      const pos = ear.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const [x, y, z] = rest.subarray(i * 3, i * 3 + 3);
        const rim = earShape * Math.max(0, y) ** 2;
        pos.setXYZ(i, x + side * 0.29 * rim, y + 0.18 * rim, z - 0.19 * rim);
      }
      pos.needsUpdate = true;
      ear.geometry.computeVertexNormals();
      ear.geometry.computeBoundingSphere();
    }
    R.earShape = earShape;
    const style = R.look.style || "short";
    if (R.hairStyle !== style) {
      R.hairStyle = style;
      clearDetails(R.hair);
      styleHair(R.hair, style);
    }
    for (const lock of R.hair.children) {
      const tone = lock.userData.stubble != null ? "#" + new THREE.Color(hr).lerp(new THREE.Color(sk), lock.userData.stubble).getHexString() : hr;
      lock.material = mat(darker(tone, lock.userData.hairLight ?? 1), { roughness: 0.88, vertexColors: !!lock.userData.scalp });
      lock.visible = !(lock.userData.tuckUnderHat && R.look.cosmetic === "hat");
    }
    if (R.worn === R.look.cosmetic) return;
    R.worn = R.look.cosmetic;
    clearDetails(R.cosmetic); clearDetails(headwear); R.scarfTail = null;
    if (R.look.cosmetic === "scarf") {
      const sm = fabric("#b55e46");
      R.cosmetic.add(mesh(new THREE.TorusGeometry(3.5, 0.97, 8, 18), sm, { y: 57.2, rx: Math.PI / 2, sz: 0.8 }));
      R.scarfTail = mesh(rbox(2.65, 9.5, 0.76, 0.31), sm, { x: 2, y: 51, z: -4.8, rx: 0.4 });
      R.cosmetic.add(R.scarfTail);
    }
    if (R.look.cosmetic === "hat") {
      const felt = fabric("#7a624b");
      headwear.position.y = 3.8;
      headwear.add(mesh(cyl(7.9, 7.9, 0.62, 24), felt, { sz: 0.93 }));
      headwear.add(mesh(cyl(4.53, 5.17, 3.85, 26), felt, { y: 1.94, sz: 0.98 }));
      headwear.add(mesh(cyl(5.08, 5.22, 0.73, 26), leather, { y: 0.69, sz: 0.98 }));
    }
  };

  R.setTool = (kind) => {
    if (R.toolKind === kind) return;
    R.toolKind = kind;
    clearDetails(R.toolSlot);
    const t = makeToolHead(kind, true);
    if (t) R.toolSlot.add(t);
  };

  const q = new THREE.Quaternion(), down = new THREE.Vector3(0, -1, 0), v = new THREE.Vector3();
  let travel = 0;
  R.animate = (s, scale = 1) => {
    travel += ((s.moving ? 1 : 0) - travel) * 0.22;
    const t = s.time || 0, act = s.act;
    const walking = poseStride(R, torso, s, travel, 0, scale);
    for (const [i, ankle] of R.ankles.entries()) {
      ankle.quaternion.identity();
      if (walking) {
        ankle.quaternion.copy(R.hips[i].quaternion).multiply(R.knees[i].quaternion).invert();
        ankle.rotateX(R.strideLegs[i].toe);
      }
    }
    let crouch = 0;
    if (act === "gather") {
      crouch = 7;
      for (const i of [0, 1]) { R.hips[i].rotation.x = -1.0; R.knees[i].rotation.x = 1.7; }
      R.shoulders[1].rotation.set(-1.1 + Math.sin(t * 8) * 0.25, 0, 0); R.shoulders[0].rotation.set(-0.8, 0, 0.1);
      R.head.rotation.x = 0.35;
    } else if (act === "offer") {
      crouch = 2;
      R.shoulders[1].rotation.set(-1.35, 0, -0.05); R.elbows[1].rotation.x = -0.15;
      R.head.rotation.x = 0.15;
    } else if (act === "wave") {
      R.shoulders[1].rotation.set(-0.12, 0, 2.31 + Math.sin(t * 10) * 0.25); R.elbows[1].rotation.x = -0.37;
    } else if (act === "pump") {
      R.shoulders[1].rotation.set(-1.25 + Math.sin(t * 7) * 0.45, 0, 0); R.shoulders[0].rotation.set(-1.1 + Math.sin(t * 7) * 0.45, 0, 0);
    } else if (act === "scrub" && s.reach) {
      // aim the right arm at the target (given in this figure's local space)
      const sh = R.shoulders[1];
      const anchor = R.shoulderMounts[1].position;
      v.set(s.reach.x - anchor.x, s.reach.y - anchor.y - body.position.y, s.reach.z - anchor.z);
      const len = v.length();
      v.normalize();
      q.setFromUnitVectors(down, v);
      sh.quaternion.copy(q);
      const wob = Math.sin(t * 16) * 0.12;
      sh.rotateZ(wob); sh.rotateX(Math.cos(t * 16) * 0.08);
      R.elbows[1].rotation.x = len > 24 ? -0.05 : -0.6;
      R.shoulders[0].rotation.set(-0.4, 0, 0.2);
      if (s.reach.y > 60) R.head.rotation.x = -0.35;
      else if (s.reach.y < 30) R.head.rotation.x = 0.4;
    }
    body.position.y -= crouch;
    if (R.scarfTail) R.scarfTail.rotation.x = 0.4 + travel * 0.5 + Math.sin(t * 5) * 0.12;
    R.toolSlot.visible = !!(R.toolKind && R.toolKind !== "hand" && !(act === "scrub" && s.longReach));
    if (R.fruit) R.fruit.visible = act === "offer";
  };
  R.fruit = makeFruit(3.2); R.fruit.position.y = -12; R.elbows[1].add(R.fruit); R.fruit.visible = false;
  R.setLook(look);
  root.updateMatrixWorld(true);
  return R;
}

export function makeFruit(r = 3) {
  const g = new THREE.Group();
  g.add(mesh(sph(r, 14, 10), mat("#ec9a34", { roughness: 0.45, emissive: "#5a2a00", emissiveIntensity: 0.12 }), { sy: 0.92 }));
  g.add(mesh(cyl(0.3, 0.4, r * 0.8, 5), mat("#5b7a3a"), { y: r * 0.95, rz: 0.4, shadow: false }));
  return g;
}

export function makeGardenTile(size) {
  const group = new THREE.Group();
  const soil = mesh(rbox(size, 2.4, size, 1.2), mat("#64482d"), { y: 1.2, shadow: false });
  group.add(soil);
  const ridges = rbox(size * 0.8, 0.9, 2, 0.4);
  for (const z of [-5, 0, 5]) group.add(mesh(ridges, mat("#80603b"), { y: 2.5, z, shadow: false }));
  const plant = new THREE.Group();
  plant.position.y = 2.8;
  group.add(plant);
  plant.add(mesh(cyl(0.65, 1.2, 8, 6), mat("#668d49"), { y: 4 }));
  for (const z of [-1.5, 1.5]) for (const side of [-1, 1]) {
    plant.add(mesh(sph(3.3, 8, 6), mat("#8db662"), { x: side * 2.9, y: 4.6 + z, z, sy: 0.4, rz: side * 0.36 }));
  }
  const fruit = mesh(sph(2.8, 8, 6), mat("#e0a640"), { y: 8.5 });
  plant.add(fruit);
  return { group, update(plot, color) {
    soil.material = mat(plot.moisture > 0 ? "#4d3928" : "#64482d");
    plant.visible = !!plot.crop;
    plant.scale.setScalar(0.4 + plot.progress * 0.9);
    fruit.visible = plot.progress >= 0.55;
    fruit.scale.setScalar(plot.ready ? 1.3 : 0.7);
    fruit.material = mat(color || "#e0a640", plot.ready ? { roughness: 0.54 } : {});
  } };
}

/** Tool heads: in the hand (small, pointing down the forearm) or on its own at the end of a pole. */
export function makeToolHead(kind, inHand) {
  const g = new THREE.Group();
  const handle = mat("#9b7650");
  if (kind === "broom") {
    if (inHand) g.add(mesh(cyl(0.7, 0.7, 40, 6), handle, { y: -4, rx: 0.15 }));
    const head = new THREE.Group(); head.position.y = inHand ? -24 : 0; g.add(head);
    head.add(mesh(new THREE.ConeGeometry(5.2, 11, 10), mat("#d8b46a"), { y: -4, sz: 0.45 }));
    head.add(mesh(cyl(2.6, 2.6, 2.4, 10), mat("#a55a35"), { y: 1.5 }));
  } else if (kind === "scrub") {
    g.add(mesh(rbox(9, 3.2, 5, 1), mat("#b47a48"), { y: inHand ? -2 : 0 }));
    g.add(mesh(box(8, 2.2, 4.2), mat("#e9d9a8"), { y: inHand ? -4.4 : -2.4 }));
  } else if (kind === "cloth") {
    g.add(mesh(sph(3.6, 10, 8), mat("#7fb3c2", { roughness: 1 }), { y: inHand ? -1.5 : 0, sx: 1.2, sy: 0.6 }));
  } else if (kind === "scraper") {
    g.add(mesh(cap(1.1, 5), mat("#c06a40"), { y: inHand ? 0 : 3 }));
    g.add(mesh(box(6, 0.6, 5), mat("#aab6bb", { metalness: 0.6, roughness: 0.35 }), { y: inHand ? -5 : 0 }));
  } else if (kind === "comb") {
    g.add(mesh(box(6, 2, 1.2), mat("#c9a063"), { y: -2 }));
    for (let i = 0; i < 5; i++) g.add(mesh(box(0.6, 2.4, 0.8), mat("#c9a063"), { x: -2.4 + i * 1.2, y: -4.2 }));
  } else if (kind === "finish") {
    g.add(mesh(box(5, 3, 2), mat("#e7d3a6")));
  } else return null;
  return g;
}

// =========================================================================== sailback

const BODY = {
  gold: ["#d8b98a", "#c8873e"], silver: ["#c4ccd0", "#7f97a8"], indigo: ["#9ea8c4", "#4f5f99"],
  rose: ["#d6b1b4", "#a75a73"], jade: ["#b9c9ae", "#5f8a63"],
};
export const MOOD3 = {
  calm: "#6cc3b8", curious: "#f2c45a", alarmed: "#ec6a4c", happy: "#f08fb0",
  sleepy: "#a99be0", hungry: "#ef9f45", content: "#8fd0a0",
};

function dappledSphere(r, base, mark, seed) {
  const g = new THREE.SphereGeometry(r, 28, 20);
  const pos = g.attributes.position, col = [];
  const cb = new THREE.Color(base), cm = new THREE.Color(mark), belly = new THREE.Color(base).lerp(new THREE.Color("#fff6e4"), 0.55);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    c.copy(cb);
    const under = Math.max(0, -y / r - 0.15);
    c.lerp(belly, Math.min(1, under * 1.8));
    const spots = fbm(x * 0.22 + 9, z * 0.16 + y * 0.12, seed, 2);
    if (y > -r * 0.2 && spots > 0.6) c.lerp(cm, Math.min(1, (spots - 0.6) * 5));
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  return g;
}

export function makeSailback(markings = "gold", seed = 1) {
  const [base, mark] = BODY[markings] || BODY.gold;
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const R = { root, body, legs: [], color: new THREE.Color(MOOD3.calm) };
  const skin = mat(base);
  const skinV = new CelMaterial({ vertexColors: true, roughness: 0.82 });
  R.torso = mesh(dappledSphere(1, base, mark, seed), skinV, { y: 46, sx: 21, sy: 19, sz: 42 });
  body.add(R.torso);
  // legs: digitigrade, upper + lower + foot
  const legSpots = [[-11, 40, 22], [11, 40, 22], [-11, 40, -22], [11, 40, -22]];
  for (const [x, y, z] of legSpots) {
    const hip = new THREE.Group(); hip.position.set(x, y, z); body.add(hip);
    hip.add(mesh(cap(4.4, 12), skin, { y: -8 }));
    const knee = new THREE.Group(); knee.position.set(0, -16, z > 0 ? 1 : -2); hip.add(knee);
    knee.add(mesh(cap(3.1, 13), skin, { y: -8, rx: z > 0 ? 0.12 : -0.25 }));
    knee.add(mesh(sph(3.6, 10, 8), mat(new THREE.Color(base).multiplyScalar(0.7).getStyle()), { y: -18, z: 2.5, sy: 0.6, sz: 1.4 }));
    R.legs.push({ hip, knee, front: z > 0, side: x });
  }
  // tail
  R.tail = new THREE.Group(); R.tail.position.set(0, 48, -36); body.add(R.tail);
  R.tail.add(mesh(new THREE.ConeGeometry(9, 52, 14), skin, { z: -24, rx: -Math.PI / 2 - 0.12 }));
  R.finMat = new CelMaterial({ color: R.color, transparent: true, opacity: 0.75, side: THREE.DoubleSide, roughness: 0.5, emissive: R.color, emissiveIntensity: 0.15 });
  const finShape = new THREE.Shape(); finShape.moveTo(0, 0); finShape.lineTo(-18, 12); finShape.lineTo(-14, -2); finShape.closePath();
  R.tail.add(mesh(new THREE.ShapeGeometry(finShape), R.finMat, { z: -44, y: 4, ry: Math.PI / 2, shadow: false }));
  // neck & head
  R.neck = new THREE.Group(); R.neck.position.set(0, 56, 34); body.add(R.neck);
  R.neck.add(mesh(cap(7.4, 22), skin, { y: 13, z: 3, rx: 0.42 }));
  R.head = new THREE.Group(); R.head.position.set(0, 28, 10); R.neck.add(R.head);
  R.head.add(mesh(sph(1, 20, 14), skin, { sx: 8.4, sy: 8.6, sz: 14, z: 6, rx: 0.12 }));
  R.head.add(mesh(sph(1, 14, 10), mat(new THREE.Color(base).lerp(new THREE.Color("#ffffff"), 0.25).getStyle()), { sx: 6, sy: 5, sz: 6, z: 17, y: -2.2 }));
  R.eyes = [];
  for (const s of [-1, 1]) {
    const e = mesh(sph(2.6, 12, 10), mat("#1c1a22", { roughness: 0.2 }), { x: s * 6.6, y: 2.2, z: 7.4, shadow: false });
    e.add(mesh(sph(0.8, 6, 5), mat("#ffffff", { emissive: "#ffffff", emissiveIntensity: 0.4 }), { x: s * 0.6, y: 1, z: 1.9, shadow: false }));
    R.head.add(e); R.eyes.push(e);
    const ear = new THREE.Shape(); ear.moveTo(0, 0); ear.quadraticCurveTo(-4, 9, -12, 11); ear.quadraticCurveTo(-6, 4, -2, -2); ear.closePath();
    const em = mesh(new THREE.ShapeGeometry(ear), R.finMat, { x: s * 6, y: 5, z: 0, ry: s > 0 ? -Math.PI / 2 + 0.3 : Math.PI / 2 - 0.3, shadow: false });
    R.head.add(em); (R.ears = R.ears || []).push(em);
  }
  // sail: a translucent membrane on spines along the back
  R.sail = new THREE.Group(); R.sail.position.set(0, 60, 0); body.add(R.sail);
  const pts = [];
  const N = 8;
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    pts.push([-32 + u * 64, (0.35 + 0.65 * Math.sin(u * Math.PI)) * 38]);
  }
  const sailShape = new THREE.Shape();
  sailShape.moveTo(pts[0][0], 0);
  for (let i = 0; i < N; i++) {
    const p = pts[i], n = pts[i + 1];
    if (n) sailShape.quadraticCurveTo(p[0], p[1] + 3, (p[0] + n[0]) / 2, (p[1] + n[1]) / 2 - 2);
    else sailShape.lineTo(p[0], p[1]);
  }
  sailShape.lineTo(pts[N - 1][0], 0); sailShape.closePath();
  R.sailMat = new CelMaterial({ color: R.color, transparent: true, opacity: 0.72, side: THREE.DoubleSide, roughness: 0.45, emissive: R.color, emissiveIntensity: 0.18 });
  R.sail.add(mesh(new THREE.ShapeGeometry(sailShape, 12), R.sailMat, { ry: -Math.PI / 2 }));
  const ribM = mat(new THREE.Color(mark).multiplyScalar(0.7).getStyle());
  for (const [zz, h] of pts) R.sail.add(mesh(cyl(0.8, 1.2, h, 5), ribM, { y: h / 2, z: zz, shadow: false }));
  R.zzz = null;

  const tmp = new THREE.Color();
  R.animate = (s) => {
    const mv = s.moving ? Math.min(1.4, s.speed || 1) : 0, ph = s.phase || 0, t = s.time || 0;
    const eat = s.eat || 0, sleep = s.sleep || 0, look = s.look || 0, raise = s.sail ?? 0.6;
    R.legs.forEach((L, i) => {
      const p = ph + (i === 0 || i === 3 ? 0 : Math.PI);
      const sw = mv * Math.sin(p) * 0.5;
      L.hip.rotation.x = sw * (1 - sleep) + sleep * (L.front ? -1.3 : 1.2);
      L.knee.rotation.x = (L.front ? -1 : 1) * (mv * Math.max(0, Math.cos(p)) * 0.5) + sleep * (L.front ? 2.3 : -2.2);
    });
    body.position.y = -sleep * 24 + (mv ? Math.abs(Math.sin(ph)) * 1.2 : Math.sin(t * 1.3) * 0.4);
    R.neck.rotation.x = eat * 1.25 + sleep * 1.0 - look * 0.25 + (mv ? Math.sin(ph * 2) * 0.04 : Math.sin(t * 0.9) * 0.03);
    R.head.rotation.x = eat * 0.35 - sleep * 0.3 + look * 0.1;
    R.tail.rotation.y = Math.sin(t * 1.7 + ph) * 0.18 * (1 - sleep);
    R.tail.rotation.x = -0.05 + sleep * 0.3;
    R.sail.scale.y = Math.max(0.12, (0.5 + raise * 0.6) * (1 - sleep * 0.7));
    R.sail.children.forEach((c, i) => { if (i > 0) c.rotation.x = Math.sin(t * 2 + i) * 0.05 * raise; });
    tmp.set(MOOD3[s.mood] || MOOD3.calm);
    R.color.lerp(tmp, 0.08);
    R.sailMat.color.copy(R.color); R.sailMat.emissive.copy(R.color);
    R.finMat.color.copy(R.color); R.finMat.emissive.copy(R.color);
    R.sailMat.emissiveIntensity = s.mood === "happy" || s.mood === "curious" ? 0.35 : 0.15;
    const blink = s.blink || sleep > 0.5;
    R.eyes.forEach((e) => (e.scale.y = blink ? 0.15 : 1));
    const perk = s.mood === "alarmed" ? -0.5 : look * 0.4;
    R.ears.forEach((e, i) => (e.rotation.z = (i ? -1 : 1) * perk));
  };
  return R;
}

// =========================================================================== props

export function roofTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = PAL.roof; g.fillRect(0, 0, w, h);
    for (let row = 0; row < 16; row++) {
      const y = row * 16;
      for (let col = 0; col < 9; col++) {
        const x = col * 32 + (row % 2) * 16;
        const v = hash(row, col, 3);
        g.fillStyle = v > 0.7 ? "#5a8a80" : v < 0.2 ? "#416b64" : PAL.roof;
        g.beginPath(); g.roundRect(x + 1, y + 1, 30, 15, [0, 0, 6, 6]); g.fill();
        g.fillStyle = "rgba(20,40,38,.35)"; g.fillRect(x, y + 14, 32, 2);
      }
    }
  }, [3, 2]);
}

function plasterTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = PAL.plaster; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      const v = hash(i, 1, 9);
      g.fillStyle = v > 0.5 ? "rgba(255,255,255,.18)" : "rgba(160,130,90,.10)";
      g.fillRect(hash(i, 2, 9) * w, hash(i, 3, 9) * h, 1 + v * 2, 1 + v * 2);
    }
  }, [2, 1]);
}

function arch(w, h) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true); s.lineTo(w / 2, 0); s.closePath();
  return s;
}

/** The cottage. Returns {group, windows:[materials], door}. Footprint x 190..450, z 130..330. */
export function makeCottage() {
  const g = new THREE.Group();
  const W = 260, D = 200, H = 104, cx = 320, cz = 230;
  const plaster = new CelMaterial({ map: plasterTexture(), roughness: 0.95 });
  const timber = mat(PAL.timber), stone = mat(PAL.stone, { roughness: 1 });
  g.add(mesh(rbox(W + 14, 12, D + 14, 3), stone, { x: cx, y: 5, z: cz }));
  const walls = mesh(box(W, H, D), plaster, { x: cx, y: H / 2 + 8, z: cz });
  g.add(walls);
  // timber frame on south and east faces
  const beams = [[190, 0], [450, 0], [278, 0], [362, 0]];
  for (const [x] of beams) g.add(mesh(box(7, H, 4), timber, { x, y: H / 2 + 8, z: cz + D / 2 + 1.5 }));
  g.add(mesh(box(W + 4, 6, 4), timber, { x: cx, y: 58, z: cz + D / 2 + 1.6 }));
  g.add(mesh(box(W + 4, 7, 4), timber, { x: cx, y: H + 6, z: cz + D / 2 + 1.6 }));
  for (const z of [130, 230, 330]) g.add(mesh(box(4, H, 7), timber, { x: 451.5, y: H / 2 + 8, z }));
  g.add(mesh(box(4, 6, D + 4), timber, { x: 451.6, y: 58, z: cz }));
  g.add(mesh(box(4, 7, D + 4), timber, { x: 451.6, y: H + 6, z: cz }));
  // gables
  const gs = new THREE.Shape(); gs.moveTo(-D / 2 - 2, 0); gs.lineTo(D / 2 + 2, 0); gs.lineTo(0, 74); gs.closePath();
  for (const x of [190, 450]) {
    const gm = mesh(new THREE.ExtrudeGeometry(gs, { depth: 4, bevelEnabled: false }), plaster, { x: x - 2, y: H + 8, z: cz, ry: Math.PI / 2 });
    g.add(gm);
  }
  g.add(mesh(box(4, 70, 6), timber, { x: 452, y: H + 8 + 35, z: cz }));
  // roof: two shingled slopes with overhang
  const roofMat = new CelMaterial({ map: roofTexture(), roughness: 0.96 });
  const run = D / 2 + 18, rise = 78, len = Math.hypot(run, rise), ang = Math.atan2(rise, run);
  for (const s of [-1, 1]) {
    const r = mesh(box(W + 40, 7, len), roofMat, { x: cx, y: H + 8 + rise / 2 - 2, z: cz + s * run / 2, rx: s * ang });
    g.add(r);
  }
  g.add(mesh(cyl(5, 5, W + 46, 10), mat(PAL.woodDark), { x: cx, y: H + 8 + rise + 1, z: cz, rz: Math.PI / 2 }));
  // moss tufts along the eaves
  for (let i = 0; i < 16; i++) g.add(mesh(sph(5 + hash(i, 4) * 3, 8, 6), mat("#8fae5c", { roughness: 1 }), { x: 180 + i * 18, y: H + 6, z: cz + D / 2 + 20, sy: 0.45, shadow: false }));
  // stove pipe
  g.add(mesh(cyl(6, 6, 46, 12), mat(PAL.metal, { metalness: 0.4, roughness: 0.5 }), { x: 404, y: H + 60, z: 196 }));
  g.add(mesh(cyl(8.5, 8.5, 5, 12), mat(PAL.metalDark, { metalness: 0.4, roughness: 0.5 }), { x: 404, y: H + 84, z: 196 }));
  // door (south face, centre)
  const doorFrame = mesh(new THREE.ExtrudeGeometry(arch(42, 72), { depth: 4, bevelEnabled: false }), timber, { x: cx, y: 10, z: cz + D / 2 - 0.5 });
  g.add(doorFrame);
  const door = mesh(new THREE.ExtrudeGeometry(arch(34, 66), { depth: 3, bevelEnabled: false }), mat(PAL.door), { x: cx, y: 10, z: cz + D / 2 + 2 });
  g.add(door);
  for (const dx of [-8, 0, 8]) g.add(mesh(box(1, 56, 1), mat("#2c5a60"), { x: cx + dx, y: 38, z: cz + D / 2 + 5.2, shadow: false }));
  g.add(mesh(sph(2, 8, 6), mat("#e9c77f", { metalness: 0.6, roughness: 0.3 }), { x: cx + 11, y: 40, z: cz + D / 2 + 6 }));
  g.add(mesh(rbox(56, 5, 26, 2), stone, { x: cx, y: 2.5, z: cz + D / 2 + 13 }));
  // windows: glass glows at night when powered
  const glass = new CelMaterial({ color: PAL.glass, roughness: 0.15, metalness: 0.1, emissive: "#ffcf7a", emissiveIntensity: 0 });
  const win = (x, z, ry) => {
    const wg = new THREE.Group(); wg.position.set(x, 50, z); wg.rotation.y = ry; g.add(wg);
    wg.add(mesh(new THREE.ExtrudeGeometry(arch(40, 50), { depth: 4, bevelEnabled: false }), timber, { z: -1 }));
    wg.add(mesh(new THREE.ShapeGeometry(arch(32, 44)), glass, { y: 3, z: 3.2, shadow: false }));
    wg.add(mesh(box(2, 44, 1.5), timber, { y: 25, z: 3.6, shadow: false }));
    wg.add(mesh(box(32, 2, 1.5), timber, { y: 26, z: 3.6, shadow: false }));
    wg.add(mesh(box(48, 8, 10), mat(PAL.woodDark), { y: -5, z: 5 }));
    for (let i = 0; i < 6; i++) wg.add(mesh(sph(2.8, 8, 6), mat(["#e8724c", "#f2c45a", "#d9534f", "#f6e7b8"][i % 4], { roughness: 0.7 }), { x: -18 + i * 7.2, y: 0.5, z: 6 + (i % 2) * 2, shadow: false }));
  };
  win(245, cz + D / 2, 0); win(395, cz + D / 2, 0); win(450, 230, Math.PI / 2);
  g.userData.glass = glass;
  return g;
}

/** Solar array centred at (590, 232). Returns {group, decalParent, led}. */
export function makeSolar() {
  const g = new THREE.Group(); g.position.set(590, 0, 232);
  const frame = mat(PAL.metalDark, { metalness: 0.4, roughness: 0.5 });
  for (const x of [-74, 0, 74]) {
    g.add(mesh(cyl(1.8, 1.8, 36, 8), frame, { x, y: 18, z: 20 }));
    g.add(mesh(cyl(1.8, 1.8, 58, 8), frame, { x, y: 29, z: -16 }));
  }
  const tilt = new THREE.Group(); tilt.position.set(0, 44, 0); tilt.rotation.x = 0.5; g.add(tilt);
  const cells = canvasTex(256, 128, (c, w, h) => {
    const gr = c.createLinearGradient(0, 0, w, h); gr.addColorStop(0, "#3f6c94"); gr.addColorStop(1, "#1f3a5a");
    c.fillStyle = gr; c.fillRect(0, 0, w, h);
    c.strokeStyle = "rgba(170,200,230,.45)"; c.lineWidth = 2;
    for (let i = 1; i < 8; i++) { c.beginPath(); c.moveTo((i * w) / 8, 0); c.lineTo((i * w) / 8, h); c.stroke(); }
    for (let j = 1; j < 4; j++) { c.beginPath(); c.moveTo(0, (j * h) / 4); c.lineTo(w, (j * h) / 4); c.stroke(); }
    c.fillStyle = "rgba(255,255,255,.12)"; c.beginPath(); c.moveTo(10, h); c.lineTo(60, 0); c.lineTo(90, 0); c.lineTo(40, h); c.fill();
  });
  for (const x of [-40, 40]) {
    tilt.add(mesh(box(80, 3, 72), frame, { x }));
    tilt.add(mesh(new THREE.PlaneGeometry(76, 68), new CelMaterial({ map: cells, roughness: 0.76, metalness: 0.06 }), { x, y: 1.6, rx: -Math.PI / 2, shadow: false }));
  }
  const led = mesh(sph(2.2, 8, 6), new CelMaterial({ color: "#c45a4a", emissive: "#c45a4a", emissiveIntensity: 0.8 }), { x: 82, y: 22, z: 22 });
  g.add(led);
  return { group: g, decalParent: tilt, led };
}

/** Water pump at (700, 420). */
export function makePump() {
  const g = new THREE.Group(); g.position.set(700, 0, 420);
  g.add(mesh(cyl(26, 28, 7, 20), mat(PAL.stone, { roughness: 1 }), { y: 3.5 }));
  const bodyM = mat("#72908e", { metalness: 0.04, roughness: 0.92 });
  g.add(mesh(cyl(17.6, 17.6, 54, 28), bodyM, { y: 35 }));
  g.add(mesh(new THREE.SphereGeometry(17.6, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), bodyM, { y: 62 }));
  for (const y of [20, 46]) g.add(mesh(cyl(18.4, 18.4, 3, 28), mat(PAL.metalDark, { metalness: 0.08, roughness: 0.87 }), { y }));
  g.add(mesh(cyl(3.4, 3.4, 26, 10), bodyM, { x: 16, y: 50, rz: Math.PI / 2 - 0.15 }));
  g.add(mesh(cyl(3.4, 2.6, 10, 10), bodyM, { x: 28, y: 44 }));
  const handle = new THREE.Group(); handle.position.set(-10, 70, 0); g.add(handle);
  handle.add(mesh(cap(1.8, 34), mat(PAL.woodDark), { x: -14, y: 6, rz: 1.2 }));
  g.add(mesh(sph(3.5, 10, 8), mat(PAL.metalDark), { x: -10, y: 70 }));
  const water = mesh(new THREE.CircleGeometry(16, 20), new CelMaterial({ color: "#7cc0d8", transparent: true, opacity: 0.6, roughness: 0.1 }), { x: 32, y: 1, z: 6, rx: -Math.PI / 2, shadow: false });
  g.add(water);
  const stream = mesh(cyl(1.6, 1.6, 40, 6), new CelMaterial({ color: "#bfe6f2", transparent: true, opacity: 0.8 }), { x: 28, y: 20, shadow: false });
  g.add(stream);
  return { group: g, handle, water, stream };
}

/** Workbench at (230, 520). */
export const WORKBENCH_SURFACE = { width: 99, depth: 37, y: 3.08 };

export function makeWorkbench() {
  const g = new THREE.Group(); g.position.set(230, 0, 520);
  const wood = mat(PAL.wood), dark = mat(PAL.woodDark);
  const legs = [];
  const legHeight = 36;
  for (const [x, z] of [[-44, -15], [44, -15], [-44, 15], [44, 15]]) {
    const l = mesh(box(4.4, legHeight, 5.4), dark, { x, y: legHeight / 2, z }); g.add(l); legs.push(l);
    g.add(mesh(box(1.6, 7, 1.1), mat("#947655"), { x: x - 0.4, y: 26, z: z + 2.62, shadow: false }));
  }
  g.add(mesh(box(90, 3.2, 32), dark, { y: 12.5 }));
  const top = new THREE.Group(); top.position.y = 37.6; g.add(top);
  const fixedTop = mesh(rbox(104, 4.6, 42, 0.65), wood); top.add(fixedTop);
  for (let i = -2; i <= 2; i++) {
    top.add(mesh(box(103, 0.17, 0.36), mat("#98734c"), { y: 2.84, z: i * 7.2, shadow: false }));
  }
  top.add(mesh(box(96, 5.2, 2.5), dark, { y: -2.6, z: 17.2 }));
  top.add(mesh(box(96, 5.2, 2.5), dark, { y: -2.6, z: -17.2 }));
  const tools = new THREE.Group(); top.add(tools);
  tools.add(mesh(box(16, 1.3, 2.2), mat("#91979a", { metalness: 0.35, roughness: 0.64 }), { x: -33, y: 3.7, z: -11, ry: 0.28 }));
  tools.add(mesh(cyl(1.35, 1.57, 6, 8), mat("#946547"), { x: -24, y: 4.2, z: -13.8, rz: Math.PI / 2, rx: 0.28 }));
  tools.add(mesh(box(11, 1.4, 6), mat("#c7b49a"), { x: 26, y: 3.7, z: -12, ry: -0.13 }));
  const iron = mat("#505a59", { metalness: 0.42, roughness: 0.58 });
  top.add(mesh(box(8.1, 5.8, 10.4), iron, { x: 45.5, y: 3.1, z: -14.5 }));
  top.add(mesh(box(4.9, 2.2, 11.4), dark, { x: 42.8, y: 6.25, z: -14.5 }));
  top.add(mesh(cyl(0.75, 0.75, 12.5, 10), iron, { x: 51, y: 2.35, z: -14.5, rx: 0.8 }));
  const setRestored = (yes) => {
    top.rotation.z = yes ? 0 : 0.034;
    tools.visible = yes;
    legs[1].scale.y = yes ? 1 : 0.91;
    legs[1].position.y = legHeight * legs[1].scale.y / 2;
  };
  setRestored(false);
  return { group: g, top, fixedTop, setRestored };
}

/** Salvage pile around (828, 645). */
export function makeSalvage() {
  // what's left of the escape pod that brought the first settlers down: a half-buried hull, plates and crates
  const g = new THREE.Group(); g.position.set(828, 0, 645);
  const hullM = mat("#d3d6cc", { roughness: 0.55, metalness: 0.2 }), hullIn = mat("#6d7773", { roughness: 0.8, side: THREE.BackSide });
  const scorch = mat("#5d5a52", { roughness: 0.9 }), stripe = mat("#d9783e", { roughness: 0.6 });
  const pod = new THREE.Group(); pod.position.set(-4, 14, -6); pod.rotation.set(0.35, 0.7, 1.2); g.add(pod);
  pod.add(mesh(new THREE.SphereGeometry(34, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.62), hullM));
  pod.add(mesh(new THREE.SphereGeometry(33.2, 30, 18, 0, Math.PI * 2, 0, Math.PI * 0.62), hullIn, { shadow: false }));
  pod.add(mesh(new THREE.TorusGeometry(33.9, 1.7, 6, 48), stripe, { y: 11, rx: Math.PI / 2, sx: 0.93, sy: 0.93 }));
  pod.add(mesh(new THREE.TorusGeometry(22, 2.2, 8, 40), scorch, { y: 26.4, rx: Math.PI / 2 }));
  pod.add(mesh(new THREE.TorusGeometry(20.6, 1.2, 6, 36, Math.PI * 1.1), stripe, { y: -4, rx: Math.PI / 2, rz: 0.4 }));
  // porthole
  const port = new THREE.Group(); port.rotation.set(0, 0, -1.1); pod.add(port);
  port.add(mesh(new THREE.TorusGeometry(6, 1.4, 8, 20), mat("#8d9893", { metalness: 0.5, roughness: 0.4 }), { y: 30.2, rx: Math.PI / 2 }));
  port.add(mesh(cyl(5.2, 5.2, 0.8, 20), mat("#6fa9bf", { roughness: 0.15, metalness: 0.2 }), { y: 30.4 }));
  // scattered hull plates, stuck in the ground at angles
  for (const [x, z, ry, rz, w] of [[34, 22, 0.4, 0.9, 30], [40, -26, -0.8, -0.6, 24], [-40, 30, 1.2, 0.5, 22]]) {
    g.add(mesh(box(w, 1.8, 18), hullM, { x, y: 7, z, ry, rz }));
    g.add(mesh(box(w * 0.7, 2, 2.4), stripe, { x, y: 7.2, z, ry, rz }));
  }
  // a bent strut and a coil of cable
  g.add(mesh(cyl(2.4, 2.4, 44, 8), mat(PAL.metal, { metalness: 0.45, roughness: 0.45 }), { x: 30, y: 16, z: -4, rz: 1.0, ry: 0.3 }));
  g.add(mesh(cyl(2.2, 2.2, 22, 8), mat(PAL.metal, { metalness: 0.45, roughness: 0.45 }), { x: 48, y: 31, z: -9, rz: 0.2, ry: 0.3 }));
  g.add(mesh(new THREE.TorusGeometry(7, 1.5, 6, 18), mat("#3d4a48"), { x: -30, y: 1.6, z: -22, rx: Math.PI / 2 }));
  g.add(mesh(new THREE.TorusGeometry(5.4, 1.4, 6, 16), mat("#3d4a48"), { x: -30, y: 4.2, z: -22, rx: Math.PI / 2 + 0.1 }));
  // supply crate and fuel drum
  const crateM = mat("#8e9a8a"), crateD = mat("#77836f");
  g.add(mesh(rbox(28, 22, 24, 2), crateM, { x: 26, y: 11, z: 28, ry: -0.4 }));
  g.add(mesh(box(29, 3, 25), crateD, { x: 26, y: 16, z: 28, ry: -0.4 }));
  g.add(mesh(box(20, 3, 1.2), mat("#d6a24a"), { x: 30.5, y: 11, z: 39.6, ry: -0.4 }));
  g.add(mesh(cyl(9, 9, 26, 16), mat("#b0683c"), { x: -38, y: 13, z: 22 }));
  g.add(mesh(cyl(9.6, 9.6, 2, 16), mat("#8a4e2c"), { x: -38, y: 18, z: 22 }));
  const glint = mesh(sph(1.6, 6, 5), new THREE.MeshBasicMaterial({ color: "#fff3c4" }), { x: 6, y: 44, z: 2, shadow: false });
  g.add(glint);
  return { group: g, glint };
}
export function makeSignpost(label) {
  const g = new THREE.Group(); g.position.set(955, 0, 393);
  g.add(mesh(cyl(2.4, 2.8, 64, 8), mat(PAL.woodDark), { y: 32 }));
  const tex = canvasTex(256, 64, (c, w, h) => {
    c.fillStyle = "#c79e6b"; c.fillRect(0, 0, w, h);
    c.strokeStyle = "rgba(90,60,30,.4)"; for (let i = 0; i < 6; i++) { c.beginPath(); c.moveTo(0, 8 + i * 10); c.lineTo(w, 10 + i * 10); c.stroke(); }
    c.fillStyle = "#4a3220"; c.font = "bold 34px Georgia, serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(label, w / 2 - 10, h / 2 + 2);
  });
  const s = new THREE.Shape(); s.moveTo(-26, -7); s.lineTo(20, -7); s.lineTo(30, 0); s.lineTo(20, 7); s.lineTo(-26, 7); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 3, bevelEnabled: false });
  const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) + 26) / 56, (uv.getY(i) + 7) / 14);
  const board = new THREE.Group(); board.position.set(0, 54, -1.5); g.add(board);
  board.add(mesh(geo, mat("#c79e6b", { roughness: 0.9 })));
  const face = new CelMaterial({ map: tex, roughness: 0.9 });
  board.add(mesh(new THREE.PlaneGeometry(50, 13), face, { x: -1, z: 3.1, shadow: false }));
  board.add(mesh(new THREE.PlaneGeometry(50, 13), face, { x: -1, z: -0.1, ry: Math.PI, shadow: false }));
  // a little cap and a lamp so the way out is easy to spot
  g.add(mesh(new THREE.ConeGeometry(4.4, 5, 8), mat(PAL.woodDark), { y: 66.5 }));
  return g;
}

// ---------------------------------------------------------------- placeables
export function makePlaceable(kind) {
  const g = new THREE.Group();
  const R = { group: g, kind };
  if (kind === "lantern") {
    g.add(mesh(cyl(1.6, 2, 54, 8), mat(PAL.metalDark, { metalness: 0.4, roughness: 0.5 }), { y: 27 }));
    g.add(mesh(cyl(1.2, 1.2, 12, 6), mat(PAL.metalDark), { x: 5, y: 54, rz: Math.PI / 2 }));
    R.lamp = mesh(cap(3.4, 4, 8), new CelMaterial({ color: "#e9eef0", emissive: "#ffcc77", emissiveIntensity: 0, roughness: 0.3 }), { x: 10, y: 46 });
    g.add(R.lamp);
    g.add(mesh(new THREE.ConeGeometry(5, 4, 8), mat(PAL.metalDark), { x: 10, y: 52.5 }));
    g.add(mesh(box(10, 1.5, 8), mat("#4b6a86", { metalness: 0.3, roughness: 0.4 }), { y: 12, rz: 0.2 }));
  } else if (kind === "planter") {
    g.add(mesh(rbox(58, 18, 30, 2), mat(PAL.wood), { y: 9 }));
    g.add(mesh(box(54, 2, 26), mat("#5a3e2a", { roughness: 1 }), { y: 17.5 }));
    R.plant = new THREE.Group(); R.plant.position.y = 18; g.add(R.plant);
    R.stem = mesh(cyl(1, 1.4, 1, 6), mat("#4f7a5c"), { y: 0.5 }); R.plant.add(R.stem);
    R.leaves = []; R.fruits = [];
    for (let i = 0; i < 6; i++) { const l = mesh(sph(4, 8, 6), mat("#7fae66"), { sy: 0.45 }); R.plant.add(l); R.leaves.push(l); }
    for (let i = 0; i < 3; i++) { const f = makeFruit(3); R.plant.add(f); R.fruits.push(f); }
    R.setGrowth = (gr, color) => {
      R.plant.visible = gr >= 0;
      if (gr < 0) return;
      const h = 4 + gr * 28;
      R.stem.scale.y = h; R.stem.position.y = h / 2;
      R.leaves.forEach((l, i) => { const on = i < 1 + gr * 5; l.visible = on; l.position.set((i % 2 ? 6 : -6) * (0.5 + gr * 0.5), ((i + 1) * h) / 7, (i % 3 - 1) * 3); l.rotation.z = i % 2 ? -0.5 : 0.5; });
      R.fruits.forEach((f, i) => {
        f.visible = gr >= (color ? 0.55 : 1);
        f.children[0].material = mat(color || "#ec9a34", { roughness: 0.45, emissive: "#5a2a00", emissiveIntensity: 0.12 });
        f.position.set([-6, 7, 0][i], h * [0.55, 0.7, 0.95][i], [3, -2, 0][i]);
      });
    };
  } else if (kind === "bench") {
    for (const x of [-30, 30]) g.add(mesh(box(5, 18, 18), mat(PAL.woodDark), { x, y: 9 }));
    g.add(mesh(rbox(76, 5, 22, 1.5), mat(PAL.wood), { y: 20 }));
    for (const y of [32, 42]) g.add(mesh(rbox(76, 6, 3, 1), mat(PAL.wood), { y, z: -10 }));
    for (const x of [-32, 32]) g.add(mesh(box(4, 30, 4), mat(PAL.woodDark), { x, y: 32, z: -10 }));
  } else if (kind === "stall") {
    const wood = mat(PAL.wood), dark = mat(PAL.woodDark);
    g.add(mesh(rbox(70, 6, 30, 1.5), wood, { y: 32 }));
    g.add(mesh(box(66, 26, 26), mat("#a5774c"), { y: 16 }));
    for (const x of [-32, 32]) g.add(mesh(box(4, 70, 4), dark, { x, y: 35, z: -12 }));
    const stripes = canvasTex(64, 16, (c, w, h) => { for (let i = 0; i < 8; i++) { c.fillStyle = i % 2 ? "#f3e7cf" : "#d9704a"; c.fillRect(i * 8, 0, 8, h); } c.fillStyle = "rgba(0,0,0,.15)"; c.fillRect(0, h - 3, w, 3); });
    g.add(mesh(box(78, 3, 34), new CelMaterial({ map: stripes, roughness: 0.9 }), { y: 72, z: -2, rx: 0.25 }));
    R.goods = new THREE.Group(); R.goods.position.y = 36; g.add(R.goods);
    R.setGoods = (list) => {
      const key = (list || []).map((x) => x.item + x.n).join();
      if (key === R.goodsKey) return;
      R.goodsKey = key;
      R.goods.clear();
      (list || []).slice(0, 6).forEach((x, i) => {
        const c = ({ amberfruit: "#e8913a", wood: "#e2d8c4", fiber: "#c9dcd2", stone: "#8b9aa0", alloy: "#9fb0b8", seed: "#8a6440" })[x.item] || "#c9a063";
        for (let k = 0; k < Math.min(3, x.n); k++) R.goods.add(mesh(sph(3.6, 8, 6), mat(c), { x: -26 + i * 10.5 + (k % 2) * 3, y: 3 + k * 3, z: (k - 1) * 4 }));
      });
    };
  } else if (kind === "loom") {
    const frame = mat(PAL.woodDark), yarn = mat("#d3bb82"), cloth = mat("#569693");
    for (const x of [-33, 33]) {
      g.add(mesh(box(7, 10, 53), frame, { x, y: 5 }));
      g.add(mesh(box(7, 58, 8), frame, { x, y: 31, z: -19 }));
      g.add(mesh(box(7, 30, 8), frame, { x, y: 17, z: 19 }));
    }
    g.add(mesh(cyl(3.5, 3.5, 72, 12), frame, { y: 55, z: -19, rz: Math.PI / 2 }));
    g.add(mesh(cyl(4, 4, 73, 12), frame, { y: 30, z: 19, rz: Math.PI / 2 }));
    const warp = Math.hypot(25, 38);
    for (let x = -26; x <= 26; x += 4) g.add(mesh(box(0.85, warp, 0.85), yarn,
      { x, y: 42.5, rx: -Math.atan2(38, 25), shadow: false }));
    g.add(mesh(box(54, 0.8, 22), cloth, { y: 35, z: 11, rx: 0.55 }));
    g.add(mesh(box(20, 3, 4), mat("#b58661"), { x: 7, y: 47, z: 2, ry: 0.15 }));
  } else if (kind === "feeder") {
    for (const x of [-22, 22]) g.add(mesh(box(4, 22, 4), mat(PAL.woodDark), { x, y: 11 }));
    g.add(mesh(rbox(56, 10, 26, 2), mat(PAL.wood), { y: 24 }));
    R.food = [];
    for (let i = 0; i < 8; i++) { const f = makeFruit(3.4); f.position.set(-15 + (i % 4) * 10, 31 + Math.floor(i / 4) * 4, (i % 2) * 6 - 3); g.add(f); R.food.push(f); }
    R.setStock = (n) => R.food.forEach((f, i) => (f.visible = i < n));
  } else if (FURNITURE[kind]) {
    FURNITURE[kind](g, R);
  }
  if (!R.paint) R.paint = paintTargets(g, [PAL.wood, "#a5774c"]);
  R.setColor = (hex) => {
    if (hex === R.colorKey) return;
    R.colorKey = hex;
    for (const t of R.paint) t.m.color.set(hex ? new THREE.Color(hex).lerp(t.base, t.keep || 0) : t.base);
  };
  return R;
}

/** Give a placeable its own copies of the materials paint should change. */
function paintTargets(g, colors) {
  const want = colors.map((c) => new THREE.Color(c).getHex());
  const clones = new Map(), out = [];
  g.traverse((o) => {
    if (!o.isMesh || !o.material?.color || !want.includes(o.material.color.getHex())) return;
    if (!clones.has(o.material)) {
      const m = o.material.clone();
      clones.set(o.material, m);
      out.push({ m, base: m.color.clone() });
    }
    o.material = clones.get(o.material);
  });
  return out;
}
function pmat(color, opts = {}) { return new CelMaterial({ color, roughness: 0.82, ...opts }); }

// ---------------------------------------------------------------- furniture (batch 2)
const FURNITURE = {
  chair(g, R) {
    const wood = pmat("#b98a5a"), dark = mat(PAL.woodDark);
    g.add(mesh(rbox(26, 3, 26, 1.2), wood, { y: 18 }));
    for (const x of [-10, 10]) for (const z of [-10, 10]) g.add(mesh(cyl(1.3, 1.6, 18, 7), dark, { x, y: 9, z }));
    for (const x of [-10, 10]) g.add(mesh(cyl(1.3, 1.3, 24, 7), dark, { x, y: 30, z: -11 }));
    for (const x of [-5, 0, 5]) g.add(mesh(cyl(0.8, 0.8, 18, 6), dark, { x, y: 28, z: -11 }));
    g.add(mesh(rbox(26, 5, 4, 1.2), wood, { y: 40, z: -11 }));
    R.paint = [{ m: wood, base: wood.color.clone() }];
  },
  endtable(g, R) {
    const wood = pmat("#a87a4f"), dark = mat(PAL.woodDark);
    g.add(mesh(cyl(15, 15, 3, 24), wood, { y: 26 }));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2;
      g.add(mesh(cyl(1.2, 1.8, 26, 7), dark, { x: Math.cos(a) * 9, y: 12.5, z: Math.sin(a) * 9, rx: Math.sin(a) * 0.18, rz: -Math.cos(a) * 0.18 }));
    }
    g.add(mesh(cyl(9, 9, 1.5, 18), dark, { y: 9 }));
    g.add(mesh(cyl(3, 2.6, 6, 12), mat("#e9e1cf"), { x: 4, y: 30.5, z: 2 }));     // a mug
    g.add(mesh(new THREE.TorusGeometry(1.8, 0.6, 6, 10), mat("#e9e1cf"), { x: 7.4, y: 31, z: 2 }));
    R.paint = [{ m: wood, base: wood.color.clone() }];
  },
  rug(g, R) {
    const m = new CelMaterial({ map: braidTexture(), color: "#c46f4f", roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 });
    const r = mesh(new THREE.CircleGeometry(1, 48), m, { y: 0.7, rx: -Math.PI / 2, sx: 60, sy: 40, shadow: false });
    g.add(r);
    R.paint = [{ m, base: m.color.clone() }];
  },
  bookshelf(g, R) {
    const wood = pmat("#8a5f3c"), back = mat("#5f4029");
    for (const x of [-34, 34]) g.add(mesh(box(4, 82, 24), wood, { x, y: 41 }));
    g.add(mesh(box(72, 4, 26), wood, { y: 84 }));
    g.add(mesh(box(66, 80, 2), back, { y: 41, z: -11 }));
    for (const y of [2, 28, 54]) g.add(mesh(box(66, 3, 22), wood, { y: y + 1.5 }));
    const bookC = ["#b5545a", "#4f7f86", "#d9b44a", "#6f8f5c", "#8a6aa8", "#e9e1cf", "#c9764a", "#3d6b8a"];
    for (const [row, y0] of [[0, 4.5], [1, 30.5]]) {
      let x = -31;
      let i = 0;
      while (x < 28) {
        const w = 3 + hash(row, i, 71) * 3, h = 15 + hash(row, i, 72) * 7;
        if (hash(row, i, 73) < 0.12) { x += 6; i++; continue; }
        g.add(mesh(box(w, h, 15), mat(bookC[Math.floor(hash(row, i, 74) * bookC.length)]), { x: x + w / 2, y: y0 + h / 2, z: 1, rz: hash(row, i, 75) < 0.1 ? 0.2 : 0 }));
        x += w + 0.4; i++;
      }
    }
    for (let i = 0; i < 3; i++) g.add(mesh(cyl(4, 4, 10, 12), mat("#cfe3dc", { transparent: true, opacity: 0.8, roughness: 0.2 }), { x: -18 + i * 16, y: 62, z: 2 }));
    g.add(mesh(sph(5, 12, 8), mat("#d4513f"), { x: 22, y: 61, z: 3 }));
    R.paint = [{ m: wood, base: wood.color.clone() }];
  },
  pottedplant(g, R) {
    const pot = pmat("#c46f4f");
    g.add(mesh(cyl(10, 7.5, 16, 18), pot, { y: 8 }));
    g.add(mesh(new THREE.TorusGeometry(10, 1.4, 6, 18), pot, { y: 16, rx: Math.PI / 2 }));
    g.add(mesh(cyl(9, 9, 1, 16), mat("#4a3524"), { y: 15.5 }));
    const fern = makeFern("green", 0.42, 5).group; fern.position.y = 15; g.add(fern);
    R.paint = [{ m: pot, base: pot.color.clone() }];
  },
  floorlamp(g, R) {
    const metal = mat("#4b4a45", { metalness: 0.5, roughness: 0.45 });
    g.add(mesh(cyl(9, 10, 2.5, 18), metal, { y: 1.2 }));
    g.add(mesh(cyl(1.1, 1.1, 74, 8), metal, { y: 38 }));
    const shade = pmat("#e9c77f", { emissive: "#ffcf86", emissiveIntensity: 0, side: THREE.DoubleSide });
    g.add(mesh(cyl(6, 11, 13, 18, true), shade, { y: 76 }));
    R.lamp = mesh(sph(3.4, 10, 8), new CelMaterial({ color: "#fff4dc", emissive: "#ffcc77", emissiveIntensity: 0 }), { y: 72, shadow: false });
    g.add(R.lamp);
    R.shade = shade;
    R.lampHeight = 72;
    R.paint = [{ m: shade, base: shade.color.clone() }];
  },
  bed(g, R) {
    const wood = mat("#8a5f3c"), blanket = pmat("#7f9fc4", { roughness: 1 }), linen = mat("#f3ecdc", { roughness: 1 });
    g.add(mesh(rbox(70, 10, 112, 2), wood, { y: 9 }));
    for (const x of [-32, 32]) for (const z of [-53, 53]) g.add(mesh(box(5, 12, 5), wood, { x, y: 6, z }));
    g.add(mesh(rbox(70, 44, 5, 2), wood, { y: 22, z: -55 }));
    g.add(mesh(rbox(70, 22, 4, 1.5), wood, { y: 15, z: 55 }));
    g.add(mesh(rbox(64, 8, 104, 3), linen, { y: 18 }));
    g.add(mesh(rbox(66, 4, 72, 2.5), blanket, { y: 22.5, z: 15 }));
    g.add(mesh(rbox(66, 1.5, 12, 0.7), linen, { y: 24.6, z: -18 }));
    for (const x of [-15, 15]) g.add(mesh(rbox(26, 6, 16, 3), linen, { x, y: 25, z: -42, rx: -0.15 }));
    R.paint = [{ m: blanket, base: blanket.color.clone() }];
  },
  fence(g, R) {
    const wood = pmat("#9a7048");
    for (const x of [-29, 29]) {
      g.add(mesh(box(5, 32, 5), wood, { x, y: 16 }));
      g.add(mesh(new THREE.ConeGeometry(3.6, 4, 4), wood, { x, y: 34, ry: Math.PI / 4 }));
    }
    for (const y of [12, 24]) g.add(mesh(box(56, 3.4, 2.4), wood, { y }));
    R.paint = [{ m: wood, base: wood.color.clone() }];
  },
};

function braidTexture() {
  return canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
    for (let r = 128; r > 4; r -= 7) {
      const k = Math.floor(r / 7) % 3;
      c.strokeStyle = ["#f6efe2", "#b8b0a2", "#ffffff"][k]; c.lineWidth = 6;
      c.beginPath(); c.arc(128, 128, r - 3, 0, Math.PI * 2); c.stroke();
      c.strokeStyle = "rgba(0,0,0,.12)"; c.lineWidth = 1; c.setLineDash([3, 4]);
      c.beginPath(); c.arc(128, 128, r - 3, 0, Math.PI * 2); c.stroke(); c.setLineDash([]);
    }
  });
}

// ---------------------------------------------------------------- outbuildings, raised in stages
/** parts[i] shows once stage i is finished; setState(status, stage, t) also shows scaffolding while building. */
export function makeSite(bp, size) {
  const [W, D] = size;
  const g = new THREE.Group();
  const R = { group: g, bp, parts: [] };
  const part = () => { const p = new THREE.Group(); g.add(p); R.parts.push(p); return p; };
  const stoneM = mat("#a9a293", { roughness: 1 }), timberM = mat("#8a6440"), plankM = mat("#b38a5e"), roofM = mat("#5d6f73");
  if (bp === "shed") {
    const a = part(), b = part(), c = part();
    a.add(mesh(rbox(W, 6, D, 2), stoneM, { y: 3 }));
    for (const x of [-W / 2 + 6, W / 2 - 6]) for (const z of [-D / 2 + 6, D / 2 - 6]) b.add(mesh(box(6, 64, 6), timberM, { x, y: 38, z }));
    for (const z of [-D / 2 + 6, D / 2 - 6]) b.add(mesh(box(W - 6, 5, 5), timberM, { y: 68, z }));
    for (const x of [-W / 2 + 6, W / 2 - 6]) b.add(mesh(box(5, 5, D - 6), timberM, { x, y: 68 }));
    const walls = canvasTex(128, 64, (q, w, h) => { for (let i = 0; i < 16; i++) { q.fillStyle = new THREE.Color("#b38a5e").multiplyScalar(0.88 + hash(i, 3, 80) * 0.2).getStyle(); q.fillRect(i * 8, 0, 8, h); q.fillStyle = "rgba(60,35,20,.35)"; q.fillRect(i * 8, 0, 1, h); } });
    const wallM = new CelMaterial({ map: walls, roughness: 0.9 });
    c.add(mesh(box(W - 10, 62, D - 10), wallM, { y: 37 }));
    const door = mesh(rbox(26, 46, 3, 1), mat(PAL.door), { x: -18, y: 29, z: D / 2 - 4 }); c.add(door);
    c.add(mesh(sph(1.4, 6, 5), mat("#d9b26a", { metalness: 0.5 }), { x: -8, y: 30, z: D / 2 - 2 }));
    c.add(mesh(box(22, 16, 2), mat(PAL.glass, { roughness: 0.2 }), { x: 26, y: 44, z: D / 2 - 4.4 }));
    c.add(mesh(box(26, 3, 3), timberM, { x: 26, y: 35, z: D / 2 - 3 }));
    const roofGeo = new THREE.CylinderGeometry(1, 1, 1, 3, 1); roofGeo.rotateZ(Math.PI / 2);
    c.add(mesh(roofGeo, roofM, { y: 82, sx: W + 14, sy: 26, sz: D * 0.62 + 10 }));
  } else if (bp === "greenhouse") {
    const a = part(), b = part(), c = part();
    a.add(mesh(rbox(W, 12, D, 2), stoneM, { y: 6 }));
    const metal = mat("#cfd8d6", { metalness: 0.5, roughness: 0.4 });
    for (let i = 0; i <= 5; i++) {
      const x = -W / 2 + 4 + (i * (W - 8)) / 5;
      const arch = new THREE.TorusGeometry(D / 2 - 3, 1.6, 6, 18, Math.PI);
      b.add(mesh(arch, metal, { x, y: 12, ry: Math.PI / 2 }));
    }
    b.add(mesh(cyl(1.4, 1.4, W - 8, 6), metal, { y: 12 + D / 2 - 3, rz: Math.PI / 2 }));
    const glass = new CelMaterial({ color: "#cfe9ef", transparent: true, opacity: 0.28, roughness: 0.05, depthWrite: false, side: THREE.DoubleSide });
    const hull = new THREE.CylinderGeometry(D / 2 - 3, D / 2 - 3, W - 8, 24, 1, true, Math.PI / 2, Math.PI);
    hull.rotateZ(Math.PI / 2);
    const gl = mesh(hull, glass, { y: 12, shadow: false }); gl.renderOrder = 2; c.add(gl);
    for (const s of [-1, 1]) { const end = mesh(new THREE.CircleGeometry(D / 2 - 3, 24, 0, Math.PI), glass, { x: s * (W / 2 - 4), y: 12, ry: Math.PI / 2, shadow: false }); end.renderOrder = 2; c.add(end); }
    R.beds = [];
    for (let i = 0; i < 3; i++) {
      const bed = new THREE.Group(); bed.position.set(-W / 2 + 26 + i * ((W - 52) / 2), 12, 0); c.add(bed);
      bed.add(mesh(rbox(30, 8, D - 30, 1.5), mat(PAL.wood), { y: 4 }));
      bed.add(mesh(box(26, 1, D - 34), mat("#4a3524"), { y: 8.4 }));
      const plant = new THREE.Group(); plant.position.y = 9; bed.add(plant);
      for (let k = 0; k < 3; k++) {
        const sp = new THREE.Group(); sp.position.set(0, 0, -18 + k * 18); plant.add(sp);
        sp.add(mesh(sph(5, 8, 6), mat("#7fae66"), { y: 4, sy: 0.7 }));
        const f = makeFruit(2.6); f.position.set(3, 6, 2); sp.add(f); sp.userData.fruit = f;
      }
      R.beds.push(plant);
    }
    R.setBeds = (list, colors = []) => R.beds.forEach((p, i) => {
      const gr = list?.[i], color = colors[i];
      p.visible = gr != null && gr >= 0;
      if (!p.visible) return;
      p.scale.setScalar(0.3 + 0.7 * Math.min(1, gr));
      p.children.forEach((sp) => {
        const fruit = sp.userData.fruit;
        fruit.visible = gr >= (color ? 0.55 : 1);
        fruit.children[0].material = mat(color || "#ec9a34", { roughness: 0.45, emissive: "#5a2a00", emissiveIntensity: 0.12 });
      });
    });
  } else if (bp === "shelter") {
    const a = part(), b = part(), c = part();
    for (const x of [-W / 2 + 8, W / 2 - 8]) for (const z of [-D / 2 + 8, D / 2 - 8]) a.add(mesh(cyl(3, 3.6, z < 0 ? 70 : 52, 8), timberM, { x, y: z < 0 ? 35 : 26, z }));
    const thatch = mat("#c9a85a", { roughness: 1 });
    const roof = mesh(rbox(W + 16, 7, D + 18, 3), thatch, { y: 64, rx: 0.26 }); b.add(roof);
    b.add(mesh(rbox(W + 18, 4, 8, 2), mat("#a98a46"), { y: 75, z: -D / 2 - 2, rx: 0.26 }));
    for (let i = 0; i < 5; i++) c.add(mesh(sph(14, 10, 6), mat("#d9bf74", { roughness: 1 }), { x: -W / 2 + 22 + i * ((W - 44) / 4), y: 2, z: -8 + hash(i, 2, 90) * 14, sy: 0.35 }));
    c.add(mesh(rbox(36, 10, 14, 2), mat(PAL.wood), { x: W / 2 - 26, y: 5, z: D / 2 - 18 }));
  } else if (bp === "pond") {
    const a = part(), b = part(), c = part();
    a.add(mesh(new THREE.CircleGeometry(1, 40), mat("#5b4330", { roughness: 1 }), { y: 0.6, rx: -Math.PI / 2, sx: W / 2 - 4, sy: D / 2 - 4, shadow: false }));
    a.add(mesh(new THREE.TorusGeometry(1, 0.09, 6, 40), mat("#7a5e44", { roughness: 1 }), { y: 1, rx: Math.PI / 2, sx: W / 2, sy: D / 2, sz: 40 }));
    for (let i = 0; i < 26; i++) {
      const t = (i / 26) * Math.PI * 2;
      b.add(mesh(new THREE.IcosahedronGeometry(1, 0), stoneM, { x: Math.cos(t) * (W / 2 - 2), y: 2, z: Math.sin(t) * (D / 2 - 2), sx: 7 + hash(i, 1, 91) * 4, sy: 4 + hash(i, 2, 91) * 2, sz: 6 + hash(i, 3, 91) * 3, ry: t }));
    }
    const water = new CelMaterial({ color: "#5a9fa8", roughness: 0.15, metalness: 0.1, transparent: true, opacity: 0.88 });
    c.add(mesh(new THREE.CircleGeometry(1, 40), water, { y: 2.2, rx: -Math.PI / 2, sx: W / 2 - 6, sy: D / 2 - 6, shadow: false }));
    R.water = water;
    for (let i = 0; i < 4; i++) c.add(mesh(new THREE.CircleGeometry(5, 10, 0.3, Math.PI * 1.8), mat("#6f9f5a"), { x: -20 + i * 14, y: 2.6, z: -8 + hash(i, 4, 92) * 20, rx: -Math.PI / 2, shadow: false }));
    for (let i = 0; i < 9; i++) {
      const t = 2.4 + i * 0.12;
      c.add(mesh(cyl(0.7, 1, 22 + hash(i, 5, 92) * 14, 5), mat("#7c8f4a"), { x: Math.cos(t) * (W / 2 - 10), y: 12, z: Math.sin(t) * (D / 2 - 10), rz: (hash(i, 6, 92) - 0.5) * 0.3 }));
    }
  }
  // scaffolding and a material pile while it's being built
  R.scaffold = new THREE.Group(); g.add(R.scaffold);
  if (bp !== "pond") {
    const pole = mat("#c9a06a");
    for (const x of [-W / 2 - 6, W / 2 + 6]) for (const z of [-D / 2 - 6, D / 2 + 6]) R.scaffold.add(mesh(cyl(1.4, 1.4, 90, 6), pole, { x, y: 45, z }));
    for (const y of [30, 60]) for (const z of [-D / 2 - 6, D / 2 + 6]) R.scaffold.add(mesh(box(W + 14, 2.5, 2.5), pole, { y, z }));
  }
  const pile = new THREE.Group(); pile.position.set(W / 2 + 22, 0, D / 2 - 10); R.scaffold.add(pile);
  for (let i = 0; i < 4; i++) pile.add(mesh(cyl(2.6, 2.6, 34, 7), mat(PAL.bark), { y: 3 + (i % 2) * 5, z: -6 + i * 4, rz: Math.PI / 2, rx: 0.1 }));
  pile.add(mesh(rbox(14, 10, 14, 1.5), mat(PAL.wood), { x: 2, y: 5, z: 18 }));
  // the plan: stakes and string around the footprint
  R.plan = new THREE.Group(); g.add(R.plan);
  const stake = mat("#e9e1cf");
  for (const x of [-W / 2, W / 2]) for (const z of [-D / 2, D / 2]) R.plan.add(mesh(box(2.5, 12, 2.5), stake, { x, y: 6, z }));
  const pts = [[-W / 2, -D / 2], [W / 2, -D / 2], [W / 2, D / 2], [-W / 2, D / 2], [-W / 2, -D / 2]].map(([x, z]) => new THREE.Vector3(x, 9, z));
  R.plan.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: "#fff6df" })));
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W, D), new THREE.MeshBasicMaterial({ color: "#8fc1d8", transparent: true, opacity: 0.28, depthWrite: false }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = 0.8; R.plan.add(ground);
  R.setState = (status, stage) => {
    R.parts.forEach((p, i) => (p.visible = status === "done" || i < stage));
    R.scaffold.visible = status === "building";
    R.plan.visible = status === "planned" || (status === "building" && stage === 0);
  };
  return R;
}

// ---------------------------------------------------------------- resource nodes (Fernwild, when converted)
export function makeTree(scale = 1, seed = 1, canopy = PAL.leaf) {
  const g = new THREE.Group();
  const bark = mat(PAL.bark, { roughness: 0.95 });
  const lean = (hash(seed, 1) - 0.5) * 0.5;
  const t1 = mesh(cyl(4.5 * scale, 7 * scale, 70 * scale, 9), bark, { y: 35 * scale, rz: lean * 0.5 });
  g.add(t1);
  const top = new THREE.Vector3(Math.sin(-lean * 0.5) * 35 * scale, 70 * scale, 0);
  const branches = 2 + Math.floor(hash(seed, 2) * 2);
  for (let i = 0; i < branches; i++) {
    const a = (i / branches) * Math.PI * 2 + hash(seed, i) * 2;
    const b = mesh(cyl(2.4 * scale, 4 * scale, 52 * scale, 7), bark, { x: top.x + Math.cos(a) * 16 * scale, y: top.y + 22 * scale, z: Math.sin(a) * 16 * scale, rz: Math.cos(a) * 0.7, rx: -Math.sin(a) * 0.7 });
    g.add(b);
    const cx = top.x + Math.cos(a) * 36 * scale, cz = Math.sin(a) * 36 * scale, cy = top.y + 46 * scale;
    const leafC = new THREE.Color(canopy).offsetHSL(0, 0, (hash(seed, i + 5) - 0.5) * 0.06).getStyle();
    g.add(mesh(sph(1, 14, 8), mat(leafC, { roughness: 0.9 }), { x: cx, y: cy, z: cz, sx: 44 * scale, sy: 13 * scale, sz: 40 * scale }));
    g.add(mesh(sph(1, 12, 6), mat(PAL.leafLight, { roughness: 0.9 }), { x: cx - 4 * scale, y: cy + 7 * scale, z: cz - 3 * scale, sx: 30 * scale, sy: 7 * scale, sz: 27 * scale, shadow: false }));
  }
  return g;
}

export function makeBush(scale = 1, seed = 1, color = "#5f8f5a") {
  const g = new THREE.Group();
  for (let i = 0; i < 4; i++) {
    const a = hash(seed, i) * 6.28;
    g.add(mesh(sph(1, 12, 9), mat(new THREE.Color(color).offsetHSL(0, 0, (hash(seed, i + 3) - 0.5) * 0.08).getStyle(), { roughness: 0.95 }),
      { x: Math.cos(a) * 10 * scale, y: (12 + hash(seed, i + 9) * 8) * scale, z: Math.sin(a) * 8 * scale, sx: 16 * scale, sy: 13 * scale, sz: 15 * scale }));
  }
  return g;
}

export function makeRock(scale = 1, seed = 1) {
  const geo = new THREE.IcosahedronGeometry(1, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // the same corner shared by several faces must move the same way, or the rock cracks open
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 0.8 + hash(Math.round(x * 50) + 101, Math.round(y * 50) * 7 + Math.round(z * 50) * 131, seed) * 0.36;
    p.setXYZ(i, x * k, Math.max(-0.35, y) * k, z * k);
  }
  geo.computeVertexNormals();
  const shade = 0.88 + hash(seed, 3) * 0.14;
  const c = new THREE.Color(PAL.stone).multiplyScalar(shade).getStyle();
  return mesh(geo, mat(c, { flatShading: true, roughness: 1 }), { sx: 16 * scale, sy: 9 * scale, sz: 13 * scale, ry: hash(seed, 9) * 6, y: 3 * scale });
}

/** A ghost copy of a model for placement previews. */
export function ghostify(obj, ok) {
  const m = new CelMaterial({ color: ok ? "#bff0c4" : "#ffb2a4", transparent: true, opacity: 0.55, depthWrite: false });
  obj.traverse((o) => { if (o.isMesh) { o.material = m; o.castShadow = false; } });
  return m;
}

// =========================================================================== cottage interior

/** Painted wide-plank floorboards. */
function plankTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    const rows = 16, rh = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = -hash(r, 1, 31) * 200;
      while (x < w) {
        const len = 150 + hash(r, Math.floor(x), 32) * 220;
        const tone = 0.9 + hash(r, Math.floor(x), 33) * 0.18;
        const c = new THREE.Color("#b07c4c").multiplyScalar(tone);
        g.fillStyle = c.getStyle(); g.fillRect(x, r * rh, len, rh);
        for (let i = 0; i < 6; i++) {          // grain
          g.strokeStyle = `rgba(90,55,30,${0.08 + hash(r, i, 34) * 0.08})`; g.lineWidth = 1;
          const yy = r * rh + 3 + hash(r, i + Math.floor(x), 35) * (rh - 6);
          g.beginPath(); g.moveTo(x + 4, yy); g.bezierCurveTo(x + len * 0.3, yy + 2, x + len * 0.6, yy - 2, x + len - 4, yy + 1); g.stroke();
        }
        g.fillStyle = "rgba(60,36,20,.55)"; g.fillRect(x, r * rh, 2, rh);
        g.fillStyle = "rgba(60,36,20,.3)";
        for (const nx of [x + 8, x + len - 10]) { g.beginPath(); g.arc(nx, r * rh + rh * 0.3, 1.4, 0, 7); g.arc(nx, r * rh + rh * 0.7, 1.4, 0, 7); g.fill(); }
        x += len;
      }
      g.fillStyle = "rgba(60,36,20,.5)"; g.fillRect(0, r * rh, w, 2);
    }
  }, [2, 1.4]);
}

/** A woven rug with a border. */
function rugTexture() {
  return canvasTex(256, 176, (g, w, h) => {
    g.fillStyle = "#a8523e"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#e9c98f"; g.lineWidth = 6; g.strokeRect(12, 12, w - 24, h - 24);
    g.strokeStyle = "#3f6a6a"; g.lineWidth = 4; g.strokeRect(24, 24, w - 48, h - 48);
    g.fillStyle = "#e9c98f";
    for (let i = 0; i < 5; i++) { const cx = 60 + i * 34, cy = h / 2; g.beginPath(); g.moveTo(cx, cy - 22); g.lineTo(cx + 13, cy); g.lineTo(cx, cy + 22); g.lineTo(cx - 13, cy); g.closePath(); g.fill(); }
    g.fillStyle = "#3f6a6a";
    for (let i = 0; i < 5; i++) { const cx = 60 + i * 34, cy = h / 2; g.beginPath(); g.arc(cx, cy, 5, 0, 7); g.fill(); }
    for (let i = 0; i < 2400; i++) { g.fillStyle = `rgba(${hash(i, 1, 5) > 0.5 ? "255,240,210" : "60,30,20"},.07)`; g.fillRect(hash(i, 2, 5) * w, hash(i, 3, 5) * h, 2, 1); }
  });
}

/** Painted view through a window: sky, far hills, near meadow and a tree. The night version has stars and a moon. */
export function windowViewTexture(seed = 1, night = false) {
  return canvasTex(256, 192, (g, w, h) => {
    const sky = g.createLinearGradient(0, 0, 0, h);
    if (night) { sky.addColorStop(0, "#0b1230"); sky.addColorStop(0.6, "#1c2a55"); sky.addColorStop(1, "#2a3560"); }
    else { sky.addColorStop(0, "#7fb6d6"); sky.addColorStop(0.55, "#cfe6e8"); sky.addColorStop(1, "#e9eecf"); }
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    if (night) {
      for (let i = 0; i < 70; i++) { g.fillStyle = `rgba(255,255,240,${0.4 + hash(i, seed, 11) * 0.6})`; g.fillRect(hash(i, seed, 12) * w, hash(i, seed, 13) * h * 0.55, 1.5, 1.5); }
      const mx = 30 + hash(seed, 5, 14) * (w - 60);
      g.fillStyle = "#f3efd8"; g.beginPath(); g.arc(mx, 34, 13, 0, 7); g.fill();
      g.fillStyle = "rgba(243,239,216,.15)"; g.beginPath(); g.arc(mx, 34, 24, 0, 7); g.fill();
    } else {
      g.fillStyle = "rgba(255,255,255,.8)";
      for (let i = 0; i < 4; i++) { const x = hash(i, seed, 3) * w, y = 20 + hash(i, seed, 4) * 50; g.beginPath(); g.ellipse(x, y, 26, 8, 0, 0, 7); g.ellipse(x + 16, y - 5, 16, 8, 0, 0, 7); g.fill(); }
    }
    g.fillStyle = night ? "#232c4a" : "#8aa4b4";
    g.beginPath(); g.moveTo(0, h * 0.6);
    for (let x = 0; x <= w; x += 16) g.lineTo(x, h * 0.6 - 14 - 26 * Math.abs(Math.sin(x / 40 + seed)));
    g.lineTo(w, h); g.lineTo(0, h); g.fill();
    g.fillStyle = night ? "#1d2b2c" : "#8fae5a"; g.fillRect(0, h * 0.66, w, h);
    g.fillStyle = night ? "#223330" : "#a9c06a"; g.fillRect(0, h * 0.72, w, h);
    for (let i = 0; i < 40; i++) {
      g.fillStyle = night ? (i % 5 ? "rgba(190,255,180,.0)" : "#c8ffb8") : ["#e8743a", "#f6efdc", "#d4513f"][i % 3];
      g.fillRect(hash(i, seed, 8) * w, h * 0.74 + hash(i, seed, 9) * h * 0.24, night ? 2 : 3, night ? 2 : 3);
    }
    const tx = 40 + hash(seed, 1, 6) * (w - 80);
    g.fillStyle = night ? "#3b4250" : "#e2d8c4"; g.fillRect(tx - 3, h * 0.42, 6, h * 0.3);
    g.fillStyle = night ? "#1f3438" : "#6c9c86"; g.beginPath(); g.ellipse(tx, h * 0.42, 40, 13, 0, 0, 7); g.fill();
    g.fillStyle = night ? "#284248" : "#9cc29c"; g.beginPath(); g.ellipse(tx - 4, h * 0.39, 28, 7, 0, 0, 7); g.fill();
  });
}

/** Arch with an elliptical top: width w, spring height side, total height h (origin bottom-centre). */
export function ellipArch(w, h, rise) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - rise);
  s.absellipse(0, h - rise, w / 2, rise, Math.PI, 0, true);
  s.lineTo(w / 2, 0); s.closePath();
  return s;
}
/** Outline of a wall (x along it, y up) with door notches cut from the bottom edge and window holes. */
function wallShape(len, height, ops) {
  const s = new THREE.Shape();
  s.moveTo(0, 0);
  for (const o of [...ops].filter((o) => o.y <= 0.5).sort((a, b) => a.lx - b.lx)) {
    const l = o.lx - o.w / 2, r = o.lx + o.w / 2, spring = o.h - o.rise;
    s.lineTo(l, 0);
    if (height > o.h) { s.lineTo(l, spring); s.absellipse(o.lx, spring, o.w / 2, o.rise, Math.PI, 0, true); }
    else { s.lineTo(l, height); s.lineTo(r, height); }
    s.lineTo(r, 0);
  }
  s.lineTo(len, 0); s.lineTo(len, height); s.lineTo(0, height); s.closePath();
  if (height < 0) return s;
  for (const o of ops) if (o.y > 0.5 && o.y + o.h < height) s.holes.push(holePath(o.lx, o.y, o.w, o.h, o.rise));
  return s;
}

/** A horseshoe frame around an arched opening (open at the bottom). */
function archFrameShape(w, h, rise, th) {
  const s = new THREE.Shape();
  const ow = w / 2 + th;
  s.moveTo(-ow, 0); s.lineTo(-ow, h - rise);
  s.absellipse(0, h - rise, ow, rise + th, Math.PI, 0, true);
  s.lineTo(ow, 0); s.lineTo(w / 2, 0); s.lineTo(w / 2, h - rise);
  s.absellipse(0, h - rise, w / 2, rise, 0, Math.PI, false);
  s.lineTo(-w / 2, 0); s.closePath();
  return s;
}

function holePath(cx, y0, w, h, rise) {
  const p = new THREE.Path();
  p.moveTo(cx - w / 2, y0); p.lineTo(cx + w / 2, y0); p.lineTo(cx + w / 2, y0 + h - rise);
  p.absellipse(cx, y0 + h - rise, w / 2, rise, 0, Math.PI, false);
  p.lineTo(cx - w / 2, y0);
  return p;
}

/**
 * The cottage room as a cutaway set. spec: {x0, x1, z0, z1, h, t, openings: [{wall, at, w, y, h, rise, kind}]}
 * Walls are built in their own frame: x along the wall, y up, inner face at z = 0, outward = +z.
 * Returns {group, walls: {n, s, w, e}, glass, plaster}.
 */
export function makeRoom(spec) {
  const { x0, x1, z0, z1, h: H, t: T } = spec;
  const group = new THREE.Group();
  const plaster = new CelMaterial({ map: plasterTexture(), roughness: 0.95, color: "#fff6e6" });
  const cutFace = mat("#d9c7a6", { roughness: 1 });
  const timber = mat(PAL.timber), timberDark = mat("#5f4029");
  const trim = new CelMaterial({ color: "#a9774b", roughness: 0.86 });
  const glass = new CelMaterial({ color: "#bfe0ea", transparent: true, opacity: 0.18, roughness: 0.05, metalness: 0.1, depthWrite: false });
  const lenNS = x1 - x0 + 2 * T, lenWE = z1 - z0;
  const defs = {
    n: { len: lenNS, pos: [x1 + T, 0, z0], ry: Math.PI, out: [0, -1], toLocal: (wx) => x1 + T - wx },
    s: { len: lenNS, pos: [x0 - T, 0, z1], ry: 0, out: [0, 1], toLocal: (wx) => wx - (x0 - T) },
    w: { len: lenWE, pos: [x0, 0, z0], ry: -Math.PI / 2, out: [-1, 0], toLocal: (wz) => wz - z0 },
    e: { len: lenWE, pos: [x1, 0, z1], ry: Math.PI / 2, out: [1, 0], toLocal: (wz) => z1 - wz },
  };
  const walls = {};
  for (const [side, d] of Object.entries(defs)) {
    const wg = new THREE.Group(); wg.position.set(...d.pos); wg.rotation.y = d.ry; group.add(wg);
    const ops = spec.openings.filter((o) => o.wall === side).map((o) => ({ ...o, lx: d.toLocal(o.at) }));
    const geo = new THREE.ExtrudeGeometry(wallShape(d.len, H, ops), { depth: T, bevelEnabled: false, curveSegments: 18 });
    const full = mesh(geo, [plaster, cutFace]);
    wg.add(full);
    // a low stub shown when the wall is cut away for the camera
    const stub = mesh(new THREE.ExtrudeGeometry(wallShape(d.len, 16, ops), { depth: T, bevelEnabled: false }), [plaster, cutFace]);
    stub.visible = false; wg.add(stub);
    const extras = new THREE.Group(); wg.add(extras);
    // wainscot, skirting and a timber plate along the top (inner face)
    const solid = [];
    let cursor = 0;
    for (const o of [...ops].sort((a, b) => a.lx - b.lx)) { if (o.y < 30) { solid.push([cursor, o.lx - o.w / 2]); cursor = o.lx + o.w / 2; } }
    solid.push([cursor, d.len]);
    for (const [a, b] of solid) if (b - a > 2) {
      extras.add(mesh(box(b - a, 30, 2), trim, { x: (a + b) / 2, y: 15, z: -1 }));
      extras.add(mesh(box(b - a, 4, 3.4), timberDark, { x: (a + b) / 2, y: 31, z: -1.4 }));
      extras.add(mesh(box(b - a, 6, 3), timberDark, { x: (a + b) / 2, y: 3, z: -1.4 }));
    }
    extras.add(mesh(box(d.len, 8, 4), timber, { x: d.len / 2, y: H - 4, z: -2 }));
    for (const px of [T + 2, d.len - T - 2]) if (side === "n" || side === "s") extras.add(mesh(box(8, H, 5), timber, { x: px, y: H / 2, z: -2.4 }));
    // openings: frames, mullions, glass, sills, painted views
    const glassMeshes = [];
    for (const o of ops) {
      // the frame's opening is a little smaller than the hole in the wall, so the two never share a surface
      const fm = mesh(new THREE.ExtrudeGeometry(archFrameShape(o.w - 4, o.h - 2, o.rise - 1, 7), { depth: T + 3, bevelEnabled: false, curveSegments: 18 }), timber, { x: o.lx, y: o.y, z: -1.5 });
      extras.add(fm);
      if (o.kind === "door") { extras.add(mesh(box(o.w + 10, 2, T + 6), mat("#b9b09c"), { x: o.lx, y: 1, z: T / 2 })); }
      if (o.kind === "door") {
        // daylight and the yard beyond the open door
        const view = new THREE.Mesh(new THREE.PlaneGeometry(o.w + 40, o.h + 10), new THREE.MeshBasicMaterial({ map: windowViewTexture(7), fog: false }));
        view.position.set(o.lx, o.h / 2 - 2, T + 8); view.rotation.y = Math.PI;
        view.userData.view = { day: view.material.map, night: windowViewTexture(7, true) };
        extras.add(view);
        // the door itself, swung open against the inside wall
        const leaf = mesh(new THREE.ExtrudeGeometry(ellipArch(o.w - 6, o.h - 4, o.rise - 3), { depth: 3, bevelEnabled: false }), mat(PAL.door));
        leaf.position.set(o.lx + o.w / 2 - 2, 1, -1); leaf.rotation.y = -Math.PI / 2 + 0.25;
        leaf.geometry.translate((o.w - 6) / 2, 0, 0);
        extras.add(leaf);
      }
      if (o.kind !== "window") continue;
      const gl = mesh(new THREE.ShapeGeometry(ellipArch(o.w, o.h, o.rise), 18), glass, { x: o.lx, y: o.y, z: T / 2, shadow: false });
      gl.renderOrder = 1;
      extras.add(gl); glassMeshes.push(gl);
      const cols = Math.max(2, Math.round(o.w / 50)), rows = 2;
      for (let i = 1; i < cols; i++) extras.add(mesh(box(2.4, o.h, 2.4), timber, { x: o.lx - o.w / 2 + (o.w * i) / cols, y: o.y + o.h / 2 - 1, z: T / 2 }));
      for (let j = 1; j <= rows; j++) extras.add(mesh(box(o.w, 2.4, 2.4), timber, { x: o.lx, y: o.y + ((o.h - o.rise) * j) / (rows + 0.5), z: T / 2 }));
      extras.add(mesh(rbox(o.w + 16, 5, 12, 1.5), mat(PAL.wood), { x: o.lx, y: o.y - 2.5, z: -5 }));
      // the painted view outside, low enough to stay hidden behind the wall from above
      const view = new THREE.Mesh(new THREE.PlaneGeometry(o.w + 70, o.h + 30), new THREE.MeshBasicMaterial({ map: windowViewTexture(o.lx + o.w), fog: false }));
      view.position.set(o.lx, o.y + o.h / 2 - 8, T + 10); view.rotation.y = Math.PI;
      view.userData.view = { day: view.material.map, night: windowViewTexture(o.lx + o.w, true) };
      extras.add(view);
    }
    walls[side] = { group: wg, full, stub, extras, out: d.out, glass: glassMeshes, ops, side };
  }
  // corner posts where back walls meet, and the foundation the set sits on
  group.add(mesh(rbox(x1 - x0 + 2 * T + 24, 22, z1 - z0 + 2 * T + 24, 3), mat("#b9b09c", { roughness: 1 }), { x: (x0 + x1) / 2, y: -13.8, z: (z0 + z1) / 2 }));   // top (with bevel) just under the floor
  return { group, walls, glass, plaster, trim };
}

export function makeFloor(x0, x1, z0, z1) {
  const tex = plankTexture();
  tex.repeat.set((x1 - x0) / 240, (z1 - z0) / 240);
  const m = mesh(new THREE.PlaneGeometry(x1 - x0, z1 - z0), new CelMaterial({ map: tex, roughness: 0.75 }), { x: (x0 + x1) / 2, y: 0, z: (z0 + z1) / 2, rx: -Math.PI / 2, shadow: false });
  return m;
}

export function makeRug(w, d) {
  return mesh(new THREE.PlaneGeometry(w, d), new CelMaterial({ map: rugTexture(), roughness: 1 }), { y: 0.5, rx: -Math.PI / 2, shadow: false });
}

/** The Okafors' sideboard. Origin bottom-centre of the back, facing +z. setState(stage, finishColour). */
export function makeSideboard() {
  const g = new THREE.Group();
  const body = new CelMaterial({ color: "#8a7a66", roughness: 1 });
  const dark = new CelMaterial({ color: "#5d4f40", roughness: 1 });
  const brass = mat("#d9b26a", { metalness: 0.6, roughness: 0.35 });
  g.add(mesh(rbox(136, 46, 38, 2), body, { y: 31, z: 19 }));
  g.add(mesh(rbox(142, 4, 42, 1.5), body, { y: 56, z: 20 }));
  for (const x of [-62, 62]) for (const z of [4, 34]) g.add(mesh(box(5, 8, 5), dark, { x, y: 4, z }));
  for (let i = 0; i < 3; i++) {
    g.add(mesh(rbox(40, 12, 2, 0.8), body, { x: -44 + i * 44, y: 46, z: 38.6 }));
    g.add(mesh(sph(1.8, 8, 6), brass, { x: -44 + i * 44, y: 46, z: 40.4, shadow: false }));
  }
  for (const s of [-1, 1]) {
    g.add(mesh(rbox(62, 26, 2, 0.8), body, { x: s * 33, y: 23, z: 38.6 }));
    g.add(mesh(box(54, 18, 0.8), dark, { x: s * 33, y: 23, z: 39.8 }));
    g.add(mesh(cyl(1.2, 1.2, 8, 6), brass, { x: s * 6, y: 25, z: 40.6, shadow: false }));
  }
  const R = { group: g };
  R.setState = (stage, finish) => {
    const c = stage === "restored" ? finish || "#c99a63" : stage === "workshop" ? "#9b8670" : "#8a7a66";
    body.color.set(c); body.roughness = stage === "restored" ? 0.42 : 1;
    dark.color.set(new THREE.Color(c).multiplyScalar(0.68));
  };
  return R;
}

/** A small cast-iron stove whose firebox glows. Origin bottom-centre, facing +z, pipe bends into the wall behind. */
export function makeStove() {
  const g = new THREE.Group();
  const iron = mat("#3e3f42", { roughness: 0.6, metalness: 0.35 });
  g.add(mesh(rbox(56, 44, 42, 3), iron, { y: 30, z: 26 }));
  g.add(mesh(rbox(60, 4, 46, 1.5), iron, { y: 53.5, z: 26 }));
  for (const x of [-22, 22]) for (const z of [10, 42]) g.add(mesh(cyl(2.4, 3, 8, 8), iron, { x, y: 4, z }));
  const fire = new CelMaterial({ color: "#3a2a22", emissive: "#ff8a3a", emissiveIntensity: 0, roughness: 0.5 });
  g.add(mesh(box(26, 16, 1), fire, { y: 30, z: 47.5, shadow: false }));
  g.add(mesh(box(30, 2, 2), mat("#8c8f94", { metalness: 0.5 }), { y: 40, z: 48 }));
  g.add(mesh(cyl(6, 6, 74, 12), iron, { x: 14, y: 92, z: 20 }));
  g.add(mesh(cyl(6, 6, 26, 12), iron, { x: 14, y: 129, z: 8, rx: Math.PI / 2 }));
  g.add(mesh(new THREE.TorusGeometry(6, 6, 8, 12, Math.PI / 2), iron, { x: 14, y: 129, z: 14, ry: -Math.PI / 2 }));
  // kettle
  g.add(mesh(sph(8, 12, 9), mat("#b06a3e", { metalness: 0.4, roughness: 0.4 }), { x: -12, y: 61, z: 26, sy: 0.8 }));
  g.add(mesh(cyl(1.4, 2, 9, 6), mat("#b06a3e", { metalness: 0.4, roughness: 0.4 }), { x: -4, y: 63, z: 26, rz: -0.9 }));
  return { group: g, fire };
}

/** Tall shelf of jars, books and a plant. Origin bottom-centre of the back, facing +z. */
export function makeShelf(len = 100) {
  const g = new THREE.Group();
  const wood = mat(PAL.woodDark);
  for (const x of [-len / 2, len / 2]) g.add(mesh(box(4, 124, 22), wood, { x, y: 62, z: 11 }));
  for (const y of [4, 38, 72, 106, 124]) g.add(mesh(box(len + 4, 3, 22), wood, { y, z: 11 }));
  g.add(mesh(box(len, 122, 1.5), mat("#7a5a3c"), { y: 62, z: 0.8 }));
  const jarCols = ["#c9e3d6", "#e8b764", "#9cc0d8", "#d98c6a"];
  let i = 0;
  for (const y of [6, 40, 74, 108]) {
    let x = -len / 2 + 6;
    while (x < len / 2 - 8) {
      const k = hash(i, 3, 77);
      if (k < 0.45) {
        const r = 4 + hash(i, 4, 77) * 2, hh = 10 + hash(i, 5, 77) * 10;
        g.add(mesh(cyl(r, r, hh, 10), mat(jarCols[i % 4], { roughness: 0.25, transparent: true, opacity: 0.85 }), { x: x + r, y: y + hh / 2 + 1.5, z: 11 }));
        g.add(mesh(cyl(r + 0.6, r + 0.6, 2, 10), mat("#8a6440"), { x: x + r, y: y + hh + 2.5, z: 11, shadow: false }));
        x += r * 2 + 3;
      } else if (k < 0.85) {
        const n = 3 + Math.floor(hash(i, 6, 77) * 4);
        for (let b = 0; b < n; b++) {
          const bh = 16 + hash(i, b, 78) * 10;
          g.add(mesh(box(3.6, bh, 15), mat(["#7d4a3a", "#3f6a6a", "#c9a063", "#6a5a8a", "#5f7f4f"][(i + b) % 5]), { x: x + 2 + b * 4, y: y + bh / 2 + 1.5, z: 11 }));
        }
        x += n * 4 + 4;
      } else x += 10;
      i++;
    }
  }
  g.add(mesh(cyl(6, 4.6, 9, 10), mat("#b8643e"), { x: len / 2 - 12, y: 130, z: 11 }));
  for (let k = 0; k < 6; k++) g.add(mesh(sph(4, 8, 6), mat("#6f9a5a"), { x: len / 2 - 12 + Math.cos(k) * 5, y: 137 + (k % 2) * 3, z: 11 + Math.sin(k) * 5, sy: 0.5, rz: Math.cos(k) }));
  return g;
}

/** A small round table with two stools and a mug. Origin at table centre. */
export function makeTable() {
  const g = new THREE.Group();
  const wood = mat(PAL.wood), dark = mat(PAL.woodDark);
  g.add(mesh(cyl(30, 30, 4, 28), wood, { y: 44 }));
  g.add(mesh(cyl(4, 5, 42, 10), dark, { y: 22 }));
  g.add(mesh(cyl(16, 18, 3, 16), dark, { y: 1.5 }));
  for (const [x, z] of [[-34, 18], [30, -26]]) {
    g.add(mesh(cyl(11, 11, 4, 14), wood, { x, y: 26, z }));
    for (let k = 0; k < 3; k++) g.add(mesh(cyl(1.4, 1.6, 25, 6), dark, { x: x + Math.cos(k * 2.1) * 7, y: 12, z: z + Math.sin(k * 2.1) * 7 }));
  }
  g.add(mesh(cyl(3.4, 3, 7, 10), mat("#e9e2cf"), { x: 8, y: 49.5, z: 6 }));
  g.add(mesh(new THREE.TorusGeometry(2.2, 0.7, 6, 10), mat("#e9e2cf"), { x: 12, y: 49.5, z: 6, ry: Math.PI / 2 }));
  return g;
}

/** A wall lamp with a glowing shade. Origin at the wall, facing +z. */
export function makeSconce() {
  const g = new THREE.Group();
  g.add(mesh(box(6, 12, 2), mat(PAL.metalDark, { metalness: 0.4 }), { z: 1 }));
  g.add(mesh(cyl(1, 1, 10, 6), mat(PAL.metalDark, { metalness: 0.4 }), { y: 2, z: 6, rx: Math.PI / 2 }));
  const bulb = new CelMaterial({ color: "#f4ead2", emissive: "#ffc77a", emissiveIntensity: 0, roughness: 0.4 });
  g.add(mesh(new THREE.ConeGeometry(7, 9, 12, 1, true), mat("#d9b26a", { side: THREE.DoubleSide, metalness: 0.4, roughness: 0.4 }), { y: 4, z: 11 }));
  g.add(mesh(sph(3, 8, 6), bulb, { y: 1, z: 11, shadow: false }));
  return { group: g, bulb };
}

/** The loose floorboard by the west window. setState(revealed, opened). Origin at the board centre. */
export function makeFloorboard() {
  const g = new THREE.Group();
  const board = mesh(box(62, 2, 12), mat("#8e6038", { roughness: 0.9 }), { y: 0.6 });
  const gap = mesh(box(64, 0.6, 14), mat("#2a1a10"), { y: 0.25, shadow: false });
  const hole = new THREE.Group();
  hole.add(mesh(box(58, 1, 10), mat("#140c07"), { y: 0.4, shadow: false }));
  hole.add(mesh(box(10, 4, 6), mat("#b5803c", { metalness: 0.3, roughness: 0.5 }), { x: 10, y: -0.4 }));
  g.add(gap, board, hole);
  const R = { group: g, board };
  R.setState = (revealed, opened) => {
    g.visible = revealed;
    hole.visible = opened;
    if (opened) { board.position.set(0, 1.4, 20); board.rotation.set(0, 0.35, 0.05); }
    else { board.position.set(0, revealed ? 1.1 : 0.6, 0); board.rotation.set(0, 0, revealed ? 0.04 : 0); }
  };
  return R;
}

// =========================================================================== the Fernwild

/** One fern leaf on a transparent canvas: a rib with leaflets. */
const FROND_TEX = new Map();
function frondTexture(kind) {
  if (FROND_TEX.has(kind)) return FROND_TEX.get(kind);
  const t = canvasTex(64, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const rib = kind === "silver" ? "#e8f1ea" : "#5b7f3c";
    const leaf = kind === "silver" ? "#ffffff" : "#ffffff";
    g.strokeStyle = rib; g.lineWidth = 3; g.beginPath(); g.moveTo(w / 2, h); g.lineTo(w / 2, 4); g.stroke();
    for (let y = h - 14; y > 10; y -= 9) {
      const k = (y / h);
      const len = (w / 2 - 3) * Math.sin(Math.PI * (0.15 + k * 0.85)) * (0.55 + 0.45 * k);
      g.fillStyle = leaf;
      for (const s of [-1, 1]) {
        g.beginPath(); g.moveTo(w / 2, y + 3);
        g.quadraticCurveTo(w / 2 + s * len * 0.6, y - 3, w / 2 + s * len, y - 7);
        g.quadraticCurveTo(w / 2 + s * len * 0.5, y + 2, w / 2, y + 7); g.fill();
      }
    }
  });
  t.colorSpace = THREE.SRGBColorSpace;
  FROND_TEX.set(kind, t);
  return t;
}

function frondGeometry(len) {
  const geo = new THREE.PlaneGeometry(len * 0.26, len, 1, 8);
  geo.translate(0, len / 2, 0);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i), t = y / len;
    p.setZ(i, t * t * len * 0.55);
    p.setY(i, y * (1 - 0.35 * t * t));
  }
  geo.computeVertexNormals();
  return geo;
}

/** A clump of fern fronds. kind: "green" | "silver". Returns {group, setReady}. */
export function makeFern(kind = "green", scale = 1, seed = 1) {
  const g = new THREE.Group();
  const color = kind === "silver" ? "#c9dcd2" : new THREE.Color("#6d9c48").offsetHSL((hash(seed, 1) - 0.5) * 0.04, 0, (hash(seed, 2) - 0.5) * 0.08).getStyle();
  const material = new CelMaterial({ map: frondTexture(kind), color, alphaTest: 0.45, side: THREE.DoubleSide, roughness: kind === "silver" ? 0.45 : 0.85, metalness: kind === "silver" ? 0.25 : 0 });
  const n = 9 + Math.floor(hash(seed, 3) * 5);
  const fronds = [];
  for (let i = 0; i < n; i++) {
    const len = (34 + hash(seed, i + 10) * 20) * scale;
    const f = new THREE.Mesh(frondGeometry(len), material);
    const holder = new THREE.Group();
    holder.rotation.y = (i / n) * Math.PI * 2 + hash(seed, i) * 0.4;
    f.rotation.x = -0.25 - hash(seed, i + 20) * 0.35;
    f.castShadow = true; f.receiveShadow = true;
    holder.add(f); g.add(holder); fronds.push(f);
  }
  if (kind === "silver") g.add(mesh(sph(5 * scale, 8, 6), mat("#55724a"), { y: 2, sy: 0.6 }));
  return { group: g, setReady: (r) => fronds.forEach((f, i) => f.scale.setScalar(r ? 1 : i % 3 === 0 ? 0.32 : 0.2)) };
}

/** Giant teal mushroom with a golden gill fringe, like the old forest painting. */
export function makeMushroom(scale = 1, seed = 1) {
  const g = new THREE.Group();
  const stemM = mat("#e9d9a6", { roughness: 0.8 });
  const capM = mat(new THREE.Color("#4f8f8a").offsetHSL((hash(seed, 1) - 0.5) * 0.04, 0, (hash(seed, 2) - 0.5) * 0.08).getStyle(), { roughness: 0.7 });
  const gill = new CelMaterial({ map: gillTexture(), roughness: 0.8, side: THREE.DoubleSide });
  const h = 96 * scale, lean = (hash(seed, 3) - 0.5) * 0.25;
  const stem = new THREE.Group(); stem.rotation.z = lean; g.add(stem);
  stem.add(mesh(cyl(8 * scale, 13 * scale, h, 14), stemM, { y: h / 2 }));
  stem.add(mesh(cyl(13 * scale, 17 * scale, 10 * scale, 14), stemM, { y: 5 * scale }));
  const top = new THREE.Group(); top.position.y = h; top.rotation.x = (hash(seed, 4) - 0.5) * 0.2; stem.add(top);
  const R = 70 * scale;
  const pts = [[R * 0.97, -3], [R, 1], [R * 0.86, 10], [R * 0.62, 21], [R * 0.3, 28], [0.01, 30]].map(([x, y]) => new THREE.Vector2(x, y * scale));
  top.add(mesh(new THREE.LatheGeometry(pts, 32), capM));
  const under = [[R * 0.97, -3], [R * 0.7, 2], [R * 0.3, 6], [10 * scale, 8]].map(([x, y]) => new THREE.Vector2(x, y * scale));
  top.add(mesh(new THREE.LatheGeometry(under, 32), gill, { shadow: false }));
  top.add(mesh(new THREE.TorusGeometry(R * 0.985, 1.8 * scale, 6, 40), mat("#e9d36a", { roughness: 0.6 }), { y: -1 * scale, rx: Math.PI / 2 }));
  for (let i = 0; i < 7; i++) {
    const a = hash(seed, i + 9) * 6.28, r = R * (0.2 + hash(seed, i + 19) * 0.55);
    top.add(mesh(sph(3 * scale, 8, 6), mat("#8fc4b4", { roughness: 0.6 }), { x: Math.cos(a) * r, y: (28 - (r / R) * 24) * scale, z: Math.sin(a) * r, sy: 0.4, shadow: false }));
  }
  return g;
}
let GILL;
function gillTexture() {
  if (GILL) return GILL;
  GILL = canvasTex(256, 32, (g, w, h) => {
    g.fillStyle = "#e7c86a"; g.fillRect(0, 0, w, h);
    for (let x = 0; x < w; x += 4) { g.fillStyle = x % 8 ? "rgba(150,110,40,.35)" : "rgba(255,240,180,.4)"; g.fillRect(x, 0, 2, h); }
  });
  return GILL;
}

/** A broad old forest tree with a twisted, mossy trunk and dark canopy. */
export function makeOldTree(scale = 1, seed = 1) {
  const g = new THREE.Group();
  const bark = mat("#7a5638", { roughness: 1 }), barkD = mat("#5e4029", { roughness: 1 }), moss = mat("#7f9e4a", { roughness: 1 });
  const lean = (hash(seed, 1) - 0.5) * 0.3;
  let base = new THREE.Vector3(0, 0, 0), r = 20 * scale;
  const segs = 4;
  for (let i = 0; i < segs; i++) {
    const len = 38 * scale, tilt = lean + Math.sin(i * 1.7 + seed) * 0.18;
    const next = base.clone().add(new THREE.Vector3(Math.sin(tilt) * len, len, Math.cos(i * 2 + seed) * 6 * scale));
    const mid = base.clone().add(next).multiplyScalar(0.5);
    const m = mesh(cyl(r * 0.84, r, base.distanceTo(next) + 6 * scale, 10), i % 2 ? bark : barkD, { x: mid.x, y: mid.y, z: mid.z });
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), next.clone().sub(base).normalize());
    g.add(m);
    if (i < 2) g.add(mesh(sph(r * 0.7, 8, 6), moss, { x: mid.x + r * 0.6, y: mid.y, z: mid.z + r * 0.3, sx: 0.5, sy: 1.1, sz: 0.8, shadow: false }));
    base = next; r *= 0.84;
  }
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * 6.28 + hash(seed, i) * 0.6;
    g.add(mesh(new THREE.ConeGeometry(9 * scale, 34 * scale, 7), barkD, { x: Math.cos(a) * 18 * scale, y: 6 * scale, z: Math.sin(a) * 18 * scale, rx: Math.sin(a) * 1.25, rz: -Math.cos(a) * 1.25 }));
  }
  const crowns = 4 + Math.floor(hash(seed, 7) * 3);
  for (let i = 0; i < crowns; i++) {
    const a = (i / crowns) * 6.28 + hash(seed, i + 30), rr = (30 + hash(seed, i + 40) * 40) * scale;
    const cx = base.x + Math.cos(a) * rr, cz = base.z + Math.sin(a) * rr, cy = base.y + (8 + hash(seed, i + 50) * 34) * scale;
    const bm = mesh(cyl(4 * scale, 7 * scale, rr + 10, 7), bark, { x: (base.x + cx) / 2, y: (base.y + cy) / 2, z: (base.z + cz) / 2 });
    bm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(cx - base.x, cy - base.y, cz - base.z).normalize());
    g.add(bm);
    const lc = new THREE.Color("#4f7f47").offsetHSL((hash(seed, i + 60) - 0.5) * 0.05, 0, (hash(seed, i + 61) - 0.5) * 0.1).getStyle();
    g.add(mesh(sph(1, 14, 10), mat(lc, { roughness: 0.9 }), { x: cx, y: cy + 14 * scale, z: cz, sx: 52 * scale, sy: 26 * scale, sz: 48 * scale }));
    g.add(mesh(sph(1, 12, 8), mat("#8fb85a", { roughness: 0.9 }), { x: cx - 6 * scale, y: cy + 26 * scale, z: cz - 4 * scale, sx: 34 * scale, sy: 12 * scale, sz: 30 * scale, shadow: false }));
  }
  return g;
}

/** Amberfruit bush. setReady(bool) shows or hides the fruit. */
export function makeAmberBush(seed = 1) {
  const g = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * 6.28 + hash(seed, i);
    g.add(mesh(sph(1, 12, 9), mat(new THREE.Color("#4f7d45").offsetHSL(0, 0, (hash(seed, i + 3) - 0.5) * 0.1).getStyle(), { roughness: 0.9 }),
      { x: Math.cos(a) * 12, y: 18 + hash(seed, i + 9) * 10, z: Math.sin(a) * 10, sx: 17, sy: 15, sz: 16 }));
  }
  g.add(mesh(sph(1, 12, 9), mat("#5f8f4f", { roughness: 0.9 }), { y: 32, sx: 16, sy: 13, sz: 15 }));
  const fruit = new THREE.Group(); g.add(fruit);
  for (let i = 0; i < 11; i++) {
    const a = hash(seed, i + 20) * 6.28, y = 14 + hash(seed, i + 30) * 26, r = 22 + (1 - Math.abs(y - 26) / 16) * 6;
    const f = makeFruit(3.4); f.position.set(Math.cos(a) * r, y, Math.sin(a) * r * 0.9); fruit.add(f);
  }
  return { group: g, setReady: (r) => { fruit.visible = r; } };
}

/** Smooth river stones on the bank. setReady shows the loose ones. */
export function makeStones(seed = 1) {
  const g = new THREE.Group();
  const loose = new THREE.Group(); g.add(loose);
  const cols = ["#8b9aa0", "#a7aea4", "#6f7f88", "#b9b4a6"];
  for (let i = 0; i < 9; i++) {
    const a = hash(seed, i) * 6.28, r = hash(seed, i + 1) * 20, s = 4 + hash(seed, i + 2) * 5;
    const m = mesh(sph(1, 12, 8), mat(cols[i % 4], { roughness: 0.55 }), { x: Math.cos(a) * r, y: s * 0.35, z: Math.sin(a) * r, sx: s * 1.3, sy: s * 0.55, sz: s, ry: a });
    (i < 3 ? g : loose).add(m);
  }
  return { group: g, setReady: (r) => { loose.visible = r; } };
}

/** Fallen spindlewood: pale straight sticks. setReady shows them. */
export function makeBranches(seed = 1) {
  const g = new THREE.Group();
  const sticks = new THREE.Group(); g.add(sticks);
  const wood = mat("#e4d6b4", { roughness: 0.9 }), knot = mat("#b9a57a");
  for (let i = 0; i < 5; i++) {
    const a = hash(seed, i) * Math.PI, len = 34 + hash(seed, i + 5) * 26;
    const s = mesh(cyl(1.4, 2, len, 6), wood, { x: (hash(seed, i + 9) - 0.5) * 14, y: 2 + i * 1.2, z: (hash(seed, i + 11) - 0.5) * 12, rz: Math.PI / 2, ry: a });
    sticks.add(s);
    sticks.add(mesh(sph(2.2, 6, 5), knot, { x: s.position.x, y: s.position.y, z: s.position.z, shadow: false }));
  }
  g.add(mesh(sph(1, 8, 6), mat("#7f9e4a"), { y: 1, sx: 18, sy: 3, sz: 14, shadow: false }));
  return { group: g, setReady: (r) => { sticks.visible = r; } };
}

/** Soft additive glow for glowmoths and fireflies. */
let GLOW;
export function glowTexture() {
  if (GLOW) return GLOW;
  GLOW = canvasTex(64, 64, (g, w, h) => {
    const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2);
    gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.25, "rgba(220,255,210,.55)"); gr.addColorStop(1, "rgba(160,255,180,0)");
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  return GLOW;
}

// =========================================================================== economy fixtures

/** The colony exchange kiosk: a little solar-roofed terminal. Origin at its base, facing +z. */
export function makeKiosk() {
  const g = new THREE.Group();
  const body = mat("#5f8f8a", { roughness: 0.6 }), trim = mat("#e9d9a6"), metal = mat(PAL.metal, { metalness: 0.4, roughness: 0.4 });
  g.add(mesh(rbox(34, 70, 26, 3), body, { y: 35 }));
  g.add(mesh(rbox(40, 5, 32, 1.5), trim, { y: 72 }));
  g.add(mesh(box(44, 2.5, 36), mat("#2f4f6b", { metalness: 0.3, roughness: 0.3 }), { y: 78, rx: -0.25 }));
  for (const x of [-18, 18]) g.add(mesh(cyl(1.2, 1.2, 8, 6), metal, { x, y: 75, z: -6 }));
  const screen = new CelMaterial({ color: "#163a40", emissive: "#5fe0c8", emissiveIntensity: 0.6, roughness: 0.3 });
  g.add(mesh(box(22, 16, 1), screen, { y: 50, z: 13.4, shadow: false }));
  g.add(mesh(box(26, 4, 8), trim, { y: 36, z: 15, rx: 0.3 }));
  g.add(mesh(box(16, 2, 1), mat("#e8743a"), { y: 30, z: 13.6, shadow: false }));
  return { group: g, screen };
}

/** The family chest: a banded wooden trunk. Origin at its base centre, facing +z. */
export function makeChest() {
  const g = new THREE.Group();
  const wood = mat("#8e5f38"), band = mat("#4e4a46", { metalness: 0.45, roughness: 0.5 }), brass = mat("#d9b26a", { metalness: 0.6, roughness: 0.35 });
  g.add(mesh(rbox(50, 24, 34, 2), wood, { y: 12 }));
  const lid = new THREE.Group(); lid.position.set(0, 24, -17); g.add(lid);
  lid.add(mesh(new THREE.CylinderGeometry(17, 17, 50, 16, 1, false, 0, Math.PI), wood, { y: 0, z: 17, rz: Math.PI / 2, sy: 1, sz: 0.5 }));
  for (const x of [-18, 18]) {
    g.add(mesh(box(4, 24.5, 34.6), band, { x, y: 12 }));
    lid.add(mesh(new THREE.CylinderGeometry(17.4, 17.4, 4, 16, 1, false, 0, Math.PI), band, { x, z: 17, rz: Math.PI / 2, sz: 0.5 }));
  }
  g.add(mesh(box(8, 9, 2), brass, { y: 22, z: 17.6 }));
  return { group: g, lid };
}
