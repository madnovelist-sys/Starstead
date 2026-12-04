// The 3D diorama view: an isometric miniature with soft shadows, time-of-day light and tilt-shift focus.
// Ground-map coordinates (x, y) from the game map to three.js (X = x, Z = y); Y is up.
import * as THREE from "../vendor/three.min.js";
import * as M from "./models3d.js";
import { daylight, weatherAt } from "./fx.js";

const PITCH = 0.6;               // ~34 degrees above the ground
const DIST = 2600;
const BASE_VIEW = 720;           // world units visible vertically at zoom 1

const POST_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const POST_FS = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tDiffuse;
uniform vec2 delta;
uniform float focus, band, amount, exposure;
uniform int finalPass;
vec3 aces(vec3 x){ const float a=2.51, b=0.03, c=2.43, d=0.59, e=0.14; return clamp((x*(a*x+b))/(x*(c*x+d)+e), 0.0, 1.0); }
void main(){
  float d = abs(vUv.y - focus) - band;
  float k = clamp(d / 0.42, 0.0, 1.0); k = k * k;
  float r = k * amount;
  vec4 sum = vec4(0.0); float ws = 0.0;
  for (int i = -7; i <= 7; i++) { float fi = float(i); float w = exp(-fi * fi / 26.0); sum += texture2D(tDiffuse, vUv + delta * fi * r) * w; ws += w; }
  vec4 col = sum / ws;
  if (finalPass == 1) {
    vec3 c = aces(col.rgb * exposure);
    float l = dot(c, vec3(0.299, 0.587, 0.114));
    c = mix(vec3(l), c, 1.06);
    vec2 q = vUv - 0.5;
    c *= 1.0 - dot(q, q) * 0.5;
    c = pow(c, vec3(1.0 / 2.2));
    gl_FragColor = vec4(c, 1.0);
  } else gl_FragColor = col;
}`;

// Where each 3D grime decal sits, and how its flat frame maps onto it.
const DECALS = {
  solar_dust: { kind: "plane", parent: "solarTilt", w: 160, h: 70, pos: [0, 3.4, 0], rot: [-Math.PI / 2, 0, 0], stand: [0, 1] },
  cottage_moss: { kind: "plane", w: 92, h: 46, pos: [243, 33, 330.7], rot: [0, 0, 0] },
  cottage_moss2: { kind: "plane", w: 92, h: 46, pos: [397, 33, 330.7], rot: [0, 0, 0] },
  pump_rust: { kind: "cylinder", parent: "pump", r: 18.6, h: 54, pos: [0, 35, 0], circ: 117 },
  bench_grime: { kind: "plane", parent: "benchTop", w: 124, h: 44, pos: [0, 4.6, 0], rot: [-Math.PI / 2, 0, 0], stand: [0, 1] },
};

/** A clump of five thin blades, darker at the root. */
function grassTuftGeometry() {
  const pos = [], col = [];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2 + i * 0.7, lean = 0.25 + (i % 3) * 0.12;
    const h = 7 + (i * 37 % 5) * 1.3, w = 1.3;
    const bx = Math.cos(a) * 1.2, bz = Math.sin(a) * 1.2;
    const px = -Math.sin(a) * w, pz = Math.cos(a) * w;
    const tx = bx + Math.cos(a) * h * lean, tz = bz + Math.sin(a) * h * lean;
    pos.push(bx - px, 0, bz - pz, bx + px, 0, bz + pz, tx, h, tz);
    col.push(0.55, 0.6, 0.5, 0.55, 0.6, 0.5, 1.1, 1.1, 1.0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // point normals up so the clump shades like a soft lawn instead of flickering facets
  const n = g.attributes.normal; for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  return g;
}

function waterTexture() {
  const c = document.createElement("canvas"); c.width = 64; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#ffffff"; g.fillRect(0, 0, 64, 128);
  for (let i = 0; i < 60; i++) {
    g.strokeStyle = `rgba(${M.hash(i, 1, 3) < 0.5 ? "255,255,255" : "120,170,180"},${0.25 + M.hash(i, 2, 3) * 0.35})`;
    g.lineWidth = 1 + M.hash(i, 3, 3) * 1.5;
    const x = M.hash(i, 4, 3) * 64, y = M.hash(i, 5, 3) * 128, l = 6 + M.hash(i, 6, 3) * 14;
    g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 2, y + l / 2, x, y + l); g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const shown = (o) => { for (let x = o; x; x = x.parent) if (!x.visible) return false; return true; };

export class View3D {
  constructor(game, root, overlayCanvas) {
    this.g = game;
    this.canvas = document.createElement("canvas");
    this.canvas.className = "world3d";
    root.insertBefore(this.canvas, overlayCanvas);
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: false, powerPreference: "high-performance" }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NoToneMapping;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 10, 9000);
    this.yaw = Math.PI / 4; this.yawGoal = this.yaw;
    this.target = new THREE.Vector3(500, 20, 420);
    this.raycaster = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    this.ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    this.tmp = new THREE.Vector3();
    this.tmpColor = new THREE.Color();
    // lighting
    this.hemi = new THREE.HemisphereLight("#dfefff", "#8a8f4a", 1.0);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight("#fff3dc", 2.6);
    this.sun.castShadow = true;
    const sc = this.sun.shadow.camera;
    sc.left = -900; sc.right = 900; sc.top = 900; sc.bottom = -900; sc.near = 100; sc.far = 4000;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.bias = -0.0004; this.sun.shadow.normalBias = 0.8; this.sun.shadow.radius = 3;
    this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.fill = new THREE.DirectionalLight("#cfe0ff", 0.35);
    this.scene.add(this.fill); this.scene.add(this.fill.target);
    this.scene.fog = new THREE.Fog("#c9dccf", DIST + 250, DIST + 2600);
    this.scene.background = new THREE.Color("#c9dccf");
    // post-processing quad
    this.post = new THREE.ShaderMaterial({
      vertexShader: POST_VS, fragmentShader: POST_FS, depthTest: false, depthWrite: false,
      uniforms: { tDiffuse: { value: null }, delta: { value: new THREE.Vector2() }, focus: { value: 0.5 }, band: { value: 0.2 },
        amount: { value: 3 }, exposure: { value: 1.0 }, finalPass: { value: 0 } },
    });
    this.postScene = new THREE.Scene();
    this.postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.postScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.post));
    this.entities = { people: new Map(), creatures: new Map(), placed: new Map(), sites: new Map(), fruit: [] };
    this.pickables = [];
    this.occluders = [];
    this.blockers = [];
    this.nodes = new Map();
    this.sconces = [];
    this.decals = new Map();
    this.lanternLights = [];
    this.built = null;
    this.quality = 0;
    this.perf = { ema: 1 / 60, t: 0 };
    this.resize();
  }

  /** Step resolution down on slower machines so walking stays smooth. */
  adapt(dt) {
    const P = this.perf;
    P.ema += (Math.min(dt, 0.25) - P.ema) * 0.05; P.t += dt;
    if (P.t > 3 && P.ema > 0.03 && this.quality < 3) {
      this.quality++; P.t = 0;
      if (this.quality === 3) { this.renderer.shadowMap.enabled = false; this.scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); }
      this.resize();
    }
  }

  dispose() {
    this.renderer.dispose();
    this.rt?.dispose(); this.rtB?.dispose();
    this.canvas.remove();
  }

  resize() {
    const g = this.g;
    this.dpr = Math.min(window.devicePixelRatio || 1, [1.75, 1.35, 1, 0.8][this.quality]);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(g.W, g.H, false);
    const w = Math.round(g.W * this.dpr), h = Math.round(g.H * this.dpr);
    this.rt?.dispose(); this.rtB?.dispose();
    this.rt = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, samples: this.quality < 2 ? 4 : 0 });
    this.rtB = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType });
    this.updateCamera();
  }

  setVisible(on) { this.canvas.style.display = on ? "block" : "none"; }

  // ===================================================================== scene building
  build(sceneId) {
    if (this.built === sceneId) return;
    // clear the previous scene, keeping only the shared lights
    const keep = new Set([this.hemi, this.sun, this.sun.target, this.fill, this.fill.target]);
    for (const o of [...this.scene.children]) if (!keep.has(o)) this.scene.remove(o);
    this.pickables = []; this.decals.clear(); this.occluders = []; this.blockers = [];
    this.entities = { people: new Map(), creatures: new Map(), placed: new Map(), sites: new Map(), fruit: [] };
    this.ground2 = null; this.selLine = null; this.footLine = null; this.themeKey = null; this.decorIdx = null; this.floorMesh = null;
    this.cottage = this.solar = this.pump = this.bench = this.salvage = null;
    this.room = this.sideboard = this.stove = this.floorboard = null; this.sconces = [];
    this.nodes = new Map(); this.moths = null; this.water = null;
    this.porch = null; this.lanternLights = []; this.ghost = null;
    this.built = sceneId;
    const sc = this.g.content.scenes[sceneId];
    this.indoor = sc.outdoor === false;
    this.camBounds = sc.camera || [140, 860, 160, 700];
    const sh = this.sun.shadow.camera, R = this.indoor ? 420 : 900;
    sh.left = -R; sh.right = R; sh.top = R; sh.bottom = -R; sh.updateProjectionMatrix();
    this.fill.visible = !this.indoor;
    if (sceneId === "homestead") this.buildHomestead();
    else if (sceneId === "interior") this.buildInterior();
    else if (sceneId === "fernwild") this.buildFernwild();
    // shared dynamic helpers
    this.marker = new THREE.Mesh(new THREE.RingGeometry(9, 12, 28), new THREE.MeshBasicMaterial({ color: "#fff6d2", transparent: true, opacity: 0.8, depthWrite: false }));
    this.marker.rotation.x = -Math.PI / 2; this.marker.visible = false; this.scene.add(this.marker);
    this.brush = new THREE.Mesh(new THREE.RingGeometry(0.86, 1, 32), new THREE.MeshBasicMaterial({ color: "#fff6d2", transparent: true, opacity: 0.85, depthTest: false, depthWrite: false, side: THREE.DoubleSide }));
    this.brush.renderOrder = 10; this.brush.visible = false; this.scene.add(this.brush);
  }

  /** Things that fade out when they stand between the camera and the player. */
  addOccluder(group) {
    const clones = new Map(), mats = [];
    group.traverse((o) => {
      if (!o.isMesh || o.userData.noFade) return;
      const list = Array.isArray(o.material) ? o.material : [o.material];
      const out = list.map((m) => {
        if (!clones.has(m)) { const c = m.clone(); c.userData.baseOpacity = m.opacity; c.userData.baseTransparent = m.transparent; clones.set(m, c); mats.push(c); }
        return clones.get(m);
      });
      o.material = Array.isArray(o.material) ? out : out[0];
      o.userData.occ = group;
    });
    group.userData.fade = 1;
    group.userData.fadeMats = mats;
    this.occluders.push(group);
  }

  updateOccluders(dt, me) {
    const hit = new Set();
    const cam = this.camera.position;
    for (const h of [8, 40, 78]) {
      const p = this.tmp.set(me.x, h, me.y);
      const dir = p.clone().sub(cam); const len = dir.length(); dir.normalize();
      this.raycaster.set(cam, dir); this.raycaster.far = len - 6;
      for (const x of this.raycaster.intersectObjects(this.occluders, true)) if (x.object.userData.occ) hit.add(x.object.userData.occ);
    }
    this.raycaster.far = Infinity;
    // tall things on the camera's side of the play area fade too, so the view stays open
    const cx = Math.sin(this.yaw), cz = Math.cos(this.yaw), T = this.target;
    const view = (BASE_VIEW / this.g.zoom3d) * 0.5;
    for (const g of this.occluders) {
      let goal = hit.has(g) ? 0.28 : 1;
      if (g.userData.frontFade) {
        const d = (g.position.x - T.x) * cx + (g.position.z - T.z) * cz;
        const side = Math.abs((g.position.x - T.x) * cz - (g.position.z - T.z) * cx);
        if (d > view * 0.35 && side < view * 2.2) goal = Math.min(goal, 1 - 0.86 * Math.min(1, (d - view * 0.35) / (view * 0.5)));
      }
      const f = (g.userData.fade += (goal - g.userData.fade) * Math.min(1, dt * 6));
      for (const m of g.userData.fadeMats) {
        const fading = f < 0.985;
        if (fading !== m.userData.fadingNow) { m.transparent = fading || m.userData.baseTransparent; m.depthWrite = !fading; m.userData.fadingNow = fading; m.needsUpdate = true; }
        m.opacity = m.userData.baseOpacity * (fading ? f : 1);
      }
    }
  }

  addPick(obj, pick) {
    obj.traverse((o) => { o.userData.pick = pick; });
    this.pickables.push(obj);
  }

  buildHomestead() {
    const S = this.scene;
    this.addLandscape();
    // cottage
    this.cottage = M.makeCottage();
    S.add(this.cottage);
    this.addPick(this.cottage, { kind: "exit", id: "cottage_door" });
    // solar array
    const solar = M.makeSolar(); S.add(solar.group); this.solar = solar;
    this.addPick(solar.group, { kind: "object", id: "solar" });
    // pump
    const pump = M.makePump(); S.add(pump.group); this.pump = pump;
    this.addPick(pump.group, { kind: "object", id: "pump" });
    // workbench
    const bench = M.makeWorkbench(); S.add(bench.group); this.bench = bench;
    this.addPick(bench.group, { kind: "object", id: "workbench" });
    // salvage
    const salv = M.makeSalvage(); S.add(salv.group); this.salvage = salv;
    this.addPick(salv.group, { kind: "node", id: "salvage" });
    // signpost toward the Fernwild
    const sign = M.makeSignpost("Fernwild"); S.add(sign);
    this.addPick(sign, { kind: "exit", id: "to_fernwild" });
    // colony exchange kiosk
    const kiosk = M.makeKiosk(); kiosk.group.position.set(871, 0, 391); kiosk.group.rotation.y = 0.2; S.add(kiosk.group); this.kiosk = kiosk;
    this.addPick(kiosk.group, { kind: "object", id: "exchange" });
    // old umbrella tree
    const tree = M.makeTree(1.25, 3); tree.position.set(112, 0, 648); S.add(tree); this.addOccluder(tree);
    this.addOccluder(this.cottage); this.addOccluder(solar.group);
    // decals
    const parents = { solarTilt: solar.decalParent, pump: pump.group, benchTop: bench.top };
    for (const [sid, d] of Object.entries(DECALS)) this.addDecal(sid, d, parents[d.parent] || S);
  }

  /** A grime surface drawn onto the model: its canvas becomes a texture on a plane or cylinder. */
  addDecal(sid, d, parent) {
    const s = this.g.surfaces.get(sid);
    if (!s) return;
    const tex = new THREE.CanvasTexture(s.out);
    tex.colorSpace = THREE.SRGBColorSpace;
    const material = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: 1,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, emissive: "#ffe46b", emissiveIntensity: 0,
      side: d.double ? THREE.DoubleSide : THREE.FrontSide });
    const geo = d.kind === "cylinder" ? new THREE.CylinderGeometry(d.r, d.r, d.h, 48, 1, true) : new THREE.PlaneGeometry(d.w, d.h);
    const m = new THREE.Mesh(geo, material);
    m.receiveShadow = true;
    m.position.set(...d.pos);
    if (d.rot) m.rotation.set(...d.rot);
    if (d.order) m.renderOrder = d.order;
    parent.add(m);
    m.userData.sid = sid;
    this.decals.set(sid, { mesh: m, tex, spec: d, surface: s });
  }

  // ===================================================================== the cottage room
  buildInterior() {
    const S = this.scene, sc = this.g.content.scenes.interior, R = sc.room;
    const openings = [
      { wall: "n", at: 280, w: 200, y: 66, h: 90, rise: 34, kind: "window", sid: "win_center" },
      { wall: "w", at: 160, w: 84, y: 70, h: 80, rise: 30, kind: "window", sid: "win_left" },
      { wall: "e", at: 170, w: 76, y: 70, h: 80, rise: 28, kind: "window", sid: "win_right" },
      { wall: "s", at: 280, w: 46, y: 0, h: 96, rise: 23, kind: "door" },
    ];
    const room = M.makeRoom({ ...R, openings });
    this.room = room;
    S.add(room.group);
    this.floorMesh = M.makeFloor(R.x0, R.x1, R.z0, R.z1);
    S.add(this.floorMesh);
    // the set stands on a dark table that fades into the room around it
    const table = new THREE.Mesh(new THREE.PlaneGeometry(6000, 6000), new THREE.MeshStandardMaterial({ color: "#3b2f26", roughness: 0.9 }));
    table.rotation.x = -Math.PI / 2; table.position.set(280, -23, 210); table.receiveShadow = true; S.add(table);
    // invisible roof and walls keep the sun out except through the windows
    this.invisible = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
    const roof = new THREE.Mesh(new THREE.BoxGeometry(R.x1 - R.x0 + 2 * R.t, 8, R.z1 - R.z0 + 2 * R.t), this.invisible);
    roof.position.set((R.x0 + R.x1) / 2, R.h + 4, (R.z0 + R.z1) / 2); roof.castShadow = true; S.add(roof);
    for (const w of Object.values(room.walls)) w.materials = w.full.material;
    // furniture
    const rug = M.makeRug(190, 128); rug.position.set(270, 0.4, 236); S.add(rug);
    const sb = M.makeSideboard(); sb.group.position.set(280, 0, 41); S.add(sb.group); this.sideboard = sb;
    this.addPick(sb.group, { kind: "object", id: "sideboard" });
    const stove = M.makeStove(); stove.group.position.set(483, 0, 41); S.add(stove.group); this.stove = stove;
    this.blockers.push(stove.group); this.addOccluder(stove.group);
    const shelf = M.makeShelf(100); shelf.position.set(41, 0, 290); shelf.rotation.y = Math.PI / 2; S.add(shelf);
    this.blockers.push(shelf); this.addOccluder(shelf);
    const table2 = M.makeTable(); table2.position.set(446, 0, 245); S.add(table2); this.blockers.push(table2);
    const chest = M.makeChest(); chest.group.position.set(479, 0, 341); chest.group.rotation.y = -Math.PI / 2; S.add(chest.group);
    this.addPick(chest.group, { kind: "object", id: "chest" });
    const fb = M.makeFloorboard(); fb.group.position.set(...[94, 0, 206]); S.add(fb.group); this.floorboard = fb;
    this.addPick(fb.group, { kind: "object", id: "floorboard" });
    for (const [wall, at, y] of [["n", 120, 128], ["n", 440, 128], ["w", 300, 128]]) {
      const sconce = M.makeSconce();
      const W = room.walls[wall];
      sconce.group.position.set(wall === "n" ? at : 40.5, y, wall === "n" ? 40.5 : at);
      sconce.group.rotation.y = wall === "n" ? 0 : Math.PI / 2;
      S.add(sconce.group);
      const light = new THREE.PointLight("#ffc77a", 0, 320, 1.6);
      light.position.set(wall === "n" ? at : 58, y - 4, wall === "n" ? 58 : at);
      S.add(light);
      this.sconces.push({ ...sconce, light, wall: W });
    }
    this.stoveLight = new THREE.PointLight("#ff9a4a", 0, 260, 1.7);
    this.stoveLight.position.set(483, 30, 110); S.add(this.stoveLight);
    // grime decals
    const T = R.t;
    for (const o of openings) if (o.sid) {
      const W = room.walls[o.wall], op = W.ops.find((q) => q.sid === o.sid);
      this.addDecal(o.sid, { kind: "plane", w: o.w, h: o.h, pos: [op.lx, o.y + o.h / 2, T / 2 - 0.6], rot: [0, Math.PI, 0], order: 3 }, W.extras);
    }
    const fw = R.x1 - R.x0, fd = R.z1 - R.z0, fc = [(R.x0 + R.x1) / 2, (R.z0 + R.z1) / 2];
    this.addDecal("floor_dust", { kind: "plane", w: fw, h: fd, pos: [fc[0], 0.9, fc[1]], rot: [-Math.PI / 2, 0, 0], floor: true, order: 1 }, S);
    this.addDecal("floor_mud", { kind: "plane", w: fw, h: fd, pos: [fc[0], 1.1, fc[1]], rot: [-Math.PI / 2, 0, 0], floor: true, order: 2 }, S);
    this.addDecal("web_left", { kind: "plane", w: 100, h: 92, pos: [R.x0 + 35.4, R.h - 48, R.z0 + 35.4], rot: [0, Math.PI / 4, 0], double: true, walls: ["n", "w"] }, S);
    this.addDecal("web_right", { kind: "plane", w: 100, h: 92, pos: [R.x1 - 35.4, R.h - 48, R.z0 + 35.4], rot: [0, -Math.PI / 4, 0], double: true, walls: ["n", "e"] }, S);
    this.addDecal("sideboard_dust", { kind: "plane", w: 136, h: 40, pos: [0, 58.3, 20], rot: [-Math.PI / 2, 0, 0], stand: [0, 1] }, sb.group);
  }

  /** Cut away the walls between the camera and the room; the rest stand full height. */
  updateCutaway() {
    if (!this.room) return;
    const cx = Math.sin(this.yaw), cz = Math.cos(this.yaw);
    for (const W of Object.values(this.room.walls)) {
      const cut = W.out[0] * cx + W.out[1] * cz > 0.2;
      if (cut === W.cut) continue;
      W.cut = cut;
      W.full.material = cut ? [this.invisible, this.invisible] : W.materials;
      W.stub.visible = cut;
      W.extras.visible = !cut;
    }
    for (const sid of ["web_left", "web_right"]) {
      const d = this.decals.get(sid);
      if (d) d.mesh.visible = !d.spec.walls.some((w) => this.room.walls[w].cut) && !(d.surface.done && (d.surface.fade ?? 0) <= 0.01);
    }
  }

  // ===================================================================== the Fernwild
  buildFernwild() {
    const S = this.scene, sc = this.g.content.scenes.fernwild;
    this.addForestLandscape(sc);
    const add = (obj, x, z, occlude = true) => { obj.position.set(x, 0, z); S.add(obj); if (occlude) this.addOccluder(obj); return obj; };
    add(M.makeOldTree(1.55, 7), 155, 202).userData.frontFade = true;
    add(M.makeMushroom(1.35, 3), 860, 210);
    add(M.makeMushroom(1.0, 5), 300, 690);
    const boulder = M.makeRock(4.2, 11); boulder.position.set(422, boulder.position.y, 182); S.add(boulder);
    const mossCap = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 8), M.mat("#7f9e4a", { roughness: 1 }));
    mossCap.position.set(416, 34, 180); mossCap.scale.set(46, 10, 34); S.add(mossCap);
    // gatherable things
    for (const [nid, n] of Object.entries(this.g.content.nodes)) {
      if (n.scene !== "fernwild") continue;
      const seed = nid.length * 13 + nid.charCodeAt(nid.length - 1);
      const model = n.kind === "amberbush" ? M.makeAmberBush(seed) : n.kind === "fern" ? M.makeFern("silver", 1.55, seed)
        : n.kind === "stones" ? M.makeStones(seed) : M.makeBranches(seed);
      model.group.position.set(n.pos[0], 0, n.pos[1]);
      S.add(model.group);
      this.addPick(model.group, { kind: "node", id: nid });
      this.nodes.set(nid, model);
    }
    const sign = M.makeSignpost("Homestead"); sign.position.set(36, 0, 396); sign.rotation.y = Math.PI; S.add(sign);
    this.addPick(sign, { kind: "exit", id: "to_homestead" });
    // glowmoths for the night
    const glow = M.glowTexture();
    this.moths = [];
    for (let i = 0; i < 18; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: "#c8ffb8", transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      sp.scale.setScalar(16);
      const home = [[200, 560], [580, 200], [880, 320], [330, 330], [700, 420], [480, 450]][i % 6];
      sp.userData = { hx: home[0] + (M.hash(i, 1, 91) - 0.5) * 160, hz: home[1] + (M.hash(i, 2, 91) - 0.5) * 120, ph: M.hash(i, 3, 91) * 6.28 };
      sp.visible = false; S.add(sp); this.moths.push(sp);
    }
  }

  addLandscape() {
    const S = this.scene;
    const pathPts = [[320, 350], [380, 400], [520, 440], [700, 472], [860, 466], [1040, 466]];
    const branches = [[[380, 400], [312, 470], [252, 585]], [[760, 468], [752, 600]]];
    const segDist = (x, z, pts) => {
      let best = 1e9;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
        best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
      }
      return best;
    };
    const pathDist = (x, z) => Math.min(segDist(x, z, pathPts), ...branches.map((b) => segDist(x, z, b)));
    this.pathDist = pathDist;
    const outside = (x, z) => {
      const dx = Math.max(-60 - x, 0, x - 1060), dz = Math.max(-40 - z, 0, z - 860);
      return Math.hypot(dx, dz);
    };
    const height = (x, z) => {
      const d = outside(x, z);
      if (d <= 0) return 0;
      const k = Math.min(1, d / 1100);
      return Math.pow(k, 1.5) * (70 + 320 * M.fbm(x / 650, z / 650, 4)) + Math.min(1, d / 250) * 14 * M.fbm(x / 120, z / 120, 9);
    };
    this.heightAt = height;
    // ground mesh with vertex colours
    const size = 5200, seg = 220;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2);
    geo.translate(500, 0, 420);
    const pos = geo.attributes.position;
    const col = [], c = new THREE.Color(), grass = new THREE.Color(M.PAL.grass), dark = new THREE.Color(M.PAL.grassDark),
      dry = new THREE.Color(M.PAL.grassDry), dirt = new THREE.Color(M.PAL.path), far = new THREE.Color("#9fb06a");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, height(x, z));
      const n = M.fbm(x / 140, z / 140, 2), n2 = M.fbm(x / 60, z / 60, 5), n3 = M.fbm(x / 26, z / 26, 8);
      c.copy(dark).lerp(grass, Math.min(1, n * 1.3));
      if (n2 > 0.6) c.lerp(dry, (n2 - 0.6) * 2.2);
      c.offsetHSL(0, 0, (n3 - 0.5) * 0.07);
      const pd = pathDist(x, z);
      if (pd < 34) c.lerp(dirt, Math.min(1, Math.pow(1 - pd / 34, 0.7) * 1.15) * (0.8 + 0.2 * n3));
      if (x > 180 && x < 460 && z > 120 && z < 345) c.lerp(dirt, 0.35);
      const d = outside(x, z);
      if (d > 0) c.lerp(far, Math.min(0.5, d / 2400));
      col.push(c.r, c.g, c.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const groundMesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    groundMesh.receiveShadow = true;
    S.add(groundMesh);
    // keep-out zones for decoration
    const blocked = (x, z, pad = 0) => {
      for (const ob of this.g.content.scenes.homestead.obstacles) {
        const xs = ob.map((p) => p[0]), zs = ob.map((p) => p[1]);
        if (x > Math.min(...xs) - pad && x < Math.max(...xs) + pad && z > Math.min(...zs) - pad && z < Math.max(...zs) + pad) return true;
      }
      return false;
    };
    const inPlay = (x, z) => x > 10 && x < 1000 && z > 50 && z < 790;
    // grass tufts
    const tuft = grassTuftGeometry();
    const N = 9000;
    const grassMesh = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, side: THREE.DoubleSide }), N);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
    let n = 0;
    for (let i = 0; n < N && i < N * 4; i++) {
      const rr = Math.sqrt(M.hash(i, 1, 21)) * 1500, a = M.hash(i, 2, 21) * Math.PI * 2;
      const x = 500 + Math.cos(a) * rr * 1.1, z = 420 + Math.sin(a) * rr;
      const pd = pathDist(x, z);
      if (pd < 20 || (pd < 34 && M.hash(i, 11, 21) < 0.7) || blocked(x, z, 4)) continue;
      if (M.fbm(x / 90, z / 90, 7) < 0.36 && M.hash(i, 3, 21) < 0.6) continue;
      const k = 0.7 + M.hash(i, 4, 21) * 0.9;
      e.set((M.hash(i, 5, 21) - 0.5) * 0.4, M.hash(i, 6, 21) * 6.28, (M.hash(i, 7, 21) - 0.5) * 0.4);
      q.setFromEuler(e); sv.set(k, k * (0.8 + M.hash(i, 8, 21) * 0.6), k); pv.set(x, height(x, z), z);
      mtx.compose(pv, q, sv); grassMesh.setMatrixAt(n, mtx);
      c.set(M.PAL.grass).lerp(new THREE.Color(M.PAL.grassDry), Math.pow(M.hash(i, 9, 21), 2) * 0.9).offsetHSL((M.hash(i, 12, 21) - 0.5) * 0.03, 0, (M.hash(i, 10, 21) - 0.5) * 0.1);
      grassMesh.setColorAt(n, c);
      n++;
    }
    grassMesh.count = n; grassMesh.receiveShadow = true;
    S.add(grassMesh);
    // flowers: orange spires and white clusters (from the painted homestead)
    const spire = new THREE.ConeGeometry(2.2, 13, 6); spire.translate(0, 6.5, 0);
    const spires = new THREE.InstancedMesh(spire, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 700);
    const daisy = new THREE.SphereGeometry(1.8, 6, 5); daisy.translate(0, 4, 0);
    const daisies = new THREE.InstancedMesh(daisy, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 900);
    let ns = 0, nd = 0;
    for (let cl = 0; cl < 140; cl++) {
      const rr = 200 + Math.sqrt(M.hash(cl, 1, 33)) * 1100, a = M.hash(cl, 2, 33) * Math.PI * 2;
      let cx = 500 + Math.cos(a) * rr, cz = 420 + Math.sin(a) * rr * 0.9;
      if (cl < 26) { const edge = [[200, 360], [470, 340], [150, 300], [480, 200], [60, 400], [40, 220], [880, 120], [960, 250], [960, 740], [620, 760], [380, 760], [90, 520], [560, 120], [140, 90], [700, 330], [520, 620], [970, 600], [30, 700], [850, 300], [300, 640]][cl % 20]; cx = edge[0] + (M.hash(cl, 5) - 0.5) * 40; cz = edge[1] + (M.hash(cl, 6) - 0.5) * 30; }
      const orange = M.hash(cl, 3, 33) < 0.55;
      for (let k = 0; k < 9; k++) {
        const x = cx + (M.hash(cl, k, 34) - 0.5) * 40, z = cz + (M.hash(cl, k, 35) - 0.5) * 32;
        if (pathDist(x, z) < 26 || blocked(x, z, 10)) continue;
        const s = 0.7 + M.hash(cl, k, 36) * 0.8;
        pv.set(x, height(x, z), z); sv.set(s, s, s); q.identity();
        if (orange && ns < 700) {
          mtx.compose(pv, q, sv); spires.setMatrixAt(ns, mtx);
          spires.setColorAt(ns, c.set(M.hash(cl, k, 37) < 0.7 ? M.PAL.orange : M.PAL.red)); ns++;
        } else if (nd < 900) {
          for (let j = 0; j < 3 && nd < 900; j++) {
            pv.set(x + (j - 1) * 3, height(x, z), z + (j % 2) * 3); mtx.compose(pv, q, sv); daisies.setMatrixAt(nd, mtx);
            daisies.setColorAt(nd, c.set(j === 1 ? "#f2d07a" : M.PAL.cream)); nd++;
          }
        }
      }
    }
    spires.count = ns; daisies.count = nd;
    S.add(spires); S.add(daisies);
    // landscaping drawn over the grass, which steps aside for it
    this.decorIdx = [];
    for (const m of [grassMesh, spires, daisies]) this.indexDecor(m);
    this.addGroundLayer();
    // rocks and bushes outside the walkable yard
    for (let i = 0; i < 40; i++) {
      const rr = 560 + M.hash(i, 1, 44) * 900, a = M.hash(i, 2, 44) * Math.PI * 2;
      const x = 500 + Math.cos(a) * rr, z = 420 + Math.sin(a) * rr * 0.85;
      const rock = M.makeRock(0.8 + M.hash(i, 3, 44) * 2, i); rock.position.x = x; rock.position.z = z; rock.position.y += height(x, z);
      S.add(rock);
    }
    for (const [x, z, s] of [[170, 140, 1.1], [470, 320, 0.9], [480, 140, 1], [30, 300, 1.3], [990, 180, 1.2], [60, 780, 1.4], [990, 780, 1.1], [520, 790, 1.3]]) {
      const b = M.makeBush(s, x + z); b.position.set(x, 0, z); S.add(b); this.addOccluder(b);
    }
    // framing trees and distant groves
    const trees = [[-40, 90, 1.3], [60, -70, 1.5], [1100, 140, 1.4], [-230, 930, 1.5], [640, -110, 1.2], [320, -60, 1.0], [880, -40, 1.3], [-150, 420, 1.6], [1210, 460, 1.5]];
    for (let i = 0; i < 46; i++) {
      const rr = 1180 + M.hash(i, 1, 55) * 1500, a = M.hash(i, 2, 55) * Math.PI * 2;
      trees.push([500 + Math.cos(a) * rr, 420 + Math.sin(a) * rr, 1.2 + M.hash(i, 3, 55) * 1.2]);
    }
    trees.forEach(([x, z, s], i) => {
      const t = M.makeTree(s, i + 10); t.position.set(x, height(x, z), z); S.add(t);
      if (Math.hypot(x - 500, z - 420) < 1400) { this.addOccluder(t); t.userData.frontFade = true; }
    });
    // far mountains and mesas, hazed by fog
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + M.hash(i, 1, 66) * 0.3, rr = 2700 + M.hash(i, 2, 66) * 1300;
      const x = 500 + Math.cos(a) * rr, z = 420 + Math.sin(a) * rr;
      const h = 500 + M.hash(i, 3, 66) * 900, rad = 500 + M.hash(i, 4, 66) * 500;
      const mesa = M.hash(i, 5, 66) < 0.4;
      const geo = mesa ? new THREE.CylinderGeometry(rad * 0.55, rad, h * 0.6, 8, 1) : new THREE.ConeGeometry(rad, h, 7, 1);
      const m = new THREE.Mesh(geo, M.mat(i % 2 ? "#8b9aa6" : "#9aa68f", { flatShading: true, roughness: 1 }));
      m.position.set(x, (mesa ? h * 0.3 : h / 2) - 20, z); m.rotation.y = M.hash(i, 6, 66) * 3;
      S.add(m);
    }
  }

  /** Ground, brook, grass, ferns, flowers and the forest that fades into blue haze around the glade. */
  addForestLandscape(sc) {
    const S = this.scene, C = this.g.content;
    const stream = sc.stream;
    const segDist = (x, z, pts) => {
      let best = 1e9;
      for (let i = 0; i < pts.length - 1; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const vx = bx - ax, vz = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz)));
        best = Math.min(best, Math.hypot(x - ax - vx * t, z - az - vz * t));
      }
      return best;
    };
    const trail = [[-60, 450], [120, 452], [300, 430], [470, 452], [620, 500], [760, 470]];
    const outside = (x, z) => Math.max(0, Math.hypot((x - 510) / 1.08, z - 430) - 470);
    const height = (x, z) => {
      const ds = segDist(x, z, stream);
      let h = ds < 52 ? -13 * Math.pow(1 - ds / 52, 1.4) : 0;
      const d = outside(x, z);
      if (d > 0) h += Math.pow(Math.min(1, d / 1300), 1.4) * (60 + 260 * M.fbm(x / 600, z / 600, 4)) + Math.min(1, d / 200) * 10 * M.fbm(x / 110, z / 110, 9);
      return h;
    };
    this.heightAt = height;
    const size = 4600, seg = 260;
    const geo = new THREE.PlaneGeometry(size, size, seg, seg);
    geo.rotateX(-Math.PI / 2); geo.translate(500, 0, 430);
    const pos = geo.attributes.position, col = [], c = new THREE.Color();
    const lush = new THREE.Color("#8cad42"), sun = new THREE.Color("#b8c75a"), shade = new THREE.Color("#4e7638"), moss = new THREE.Color("#5f8a3c"),
      bank = new THREE.Color("#8a7a58"), wet = new THREE.Color("#5d6b4f"), trailC = new THREE.Color("#a49166"), far = new THREE.Color("#5e8a74");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      pos.setY(i, height(x, z));
      const n = M.fbm(x / 130, z / 130, 3), n2 = M.fbm(x / 50, z / 50, 6), n3 = M.fbm(x / 24, z / 24, 8);
      c.copy(shade).lerp(lush, Math.min(1, n * 1.5));
      if (n2 > 0.56) c.lerp(sun, Math.min(1, (n2 - 0.56) * 3));
      c.offsetHSL(0, 0, (n3 - 0.5) * 0.07);
      const td = segDist(x, z, trail);
      if (td < 22) c.lerp(trailC, (1 - td / 22) * 0.55 * (0.7 + 0.3 * n3));
      const ds = segDist(x, z, stream);
      if (ds < 70) c.lerp(ds < 40 ? wet : bank, Math.pow(1 - ds / 70, 0.8) * 0.85);
      const d = outside(x, z);
      if (d > 0) c.lerp(moss, Math.min(0.6, d / 300)).lerp(far, Math.min(0.55, d / 2200));
      col.push(c.r, c.g, c.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    const ground = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    ground.receiveShadow = true; S.add(ground);
    // the brook: a ribbon of water following its bed
    const pts = stream.map(([x, z]) => new THREE.Vector3(x, 0, z));
    const curve = new THREE.CatmullRomCurve3(pts);
    const N = 120, wpos = [], wuv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const t = i / N, p = curve.getPoint(t), tg = curve.getTangent(t);
      const nx = -tg.z, nz = tg.x, l = Math.hypot(nx, nz), hw = 38 + Math.sin(t * 9) * 5;
      for (const sgn of [-1, 1]) { wpos.push(p.x + (nx / l) * hw * sgn, -6.5, p.z + (nz / l) * hw * sgn); wuv.push(sgn < 0 ? 0 : 1, t * 14); }
      if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const wg = new THREE.BufferGeometry();
    wg.setAttribute("position", new THREE.Float32BufferAttribute(wpos, 3));
    wg.setAttribute("uv", new THREE.Float32BufferAttribute(wuv, 2));
    wg.setIndex(idx); wg.computeVertexNormals();
    const wtex = waterTexture();
    this.water = new THREE.Mesh(wg, new THREE.MeshStandardMaterial({ map: wtex, color: "#5a9fa8", roughness: 0.1, metalness: 0.2, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
    this.water.receiveShadow = true; S.add(this.water);
    // keep-out test for decoration
    const blocked = (x, z, pad = 0) => {
      for (const ob of sc.obstacles) {
        const xs = ob.map((p) => p[0]), zs = ob.map((p) => p[1]);
        if (x > Math.min(...xs) - pad && x < Math.max(...xs) + pad && z > Math.min(...zs) - pad && z < Math.max(...zs) + pad) return true;
      }
      for (const n of Object.values(C.nodes)) if (n.scene === "fernwild" && Math.hypot(x - n.pos[0], z - n.pos[1]) < 34 + pad) return true;
      return false;
    };
    const isWet = (x, z) => segDist(x, z, stream) < 46;
    // grass
    const tuft = grassTuftGeometry();
    const NG = 11000;
    const grass = new THREE.InstancedMesh(tuft, new THREE.MeshStandardMaterial({ roughness: 1, vertexColors: true, side: THREE.DoubleSide }), NG);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sv = new THREE.Vector3(), pv = new THREE.Vector3();
    let n = 0;
    for (let i = 0; n < NG && i < NG * 4; i++) {
      const rr = Math.sqrt(M.hash(i, 1, 23)) * 1500, a = M.hash(i, 2, 23) * Math.PI * 2;
      const x = 510 + Math.cos(a) * rr * 1.1, z = 430 + Math.sin(a) * rr;
      if (isWet(x, z) || blocked(x, z, 2) || segDist(x, z, trail) < 12) continue;
      const k = 0.8 + M.hash(i, 4, 23) * 1.0;
      e.set((M.hash(i, 5, 23) - 0.5) * 0.4, M.hash(i, 6, 23) * 6.28, (M.hash(i, 7, 23) - 0.5) * 0.4);
      q.setFromEuler(e); sv.set(k, k * (0.9 + M.hash(i, 8, 23) * 0.7), k); pv.set(x, height(x, z), z);
      mtx.compose(pv, q, sv); grass.setMatrixAt(n, mtx);
      c.set("#86a846").lerp(new THREE.Color("#c3c95e"), Math.pow(M.hash(i, 9, 23), 2) * 0.8).offsetHSL(0, 0, (M.hash(i, 10, 23) - 0.5) * 0.1);
      grass.setColorAt(n, c); n++;
    }
    grass.count = n; grass.receiveShadow = true; S.add(grass);
    // ferns: one instanced frond, many clumps
    const frondGeo = (() => { const f = M.makeFern("green", 1, 1).group.children[0].children[0].geometry; return f; })();
    const frondMat = M.makeFern("green", 1, 2).group.children[0].children[0].material.clone();
    frondMat.color.set("#ffffff");
    const NF = 2600, ferns = new THREE.InstancedMesh(frondGeo, frondMat, NF);
    ferns.castShadow = true; ferns.receiveShadow = true;
    let nf = 0;
    const clump = (cx, cz, sc2, seed) => {
      const count = 8 + Math.floor(M.hash(seed, 1, 61) * 5);
      const tint = new THREE.Color("#6d9c48").offsetHSL((M.hash(seed, 2, 61) - 0.5) * 0.05, 0, (M.hash(seed, 3, 61) - 0.5) * 0.12);
      for (let k = 0; k < count && nf < NF; k++) {
        e.set(0, (k / count) * 6.28 + M.hash(seed, k, 62) * 0.5, 0, "YXZ");
        e.x = -0.3 - M.hash(seed, k, 63) * 0.4;
        q.setFromEuler(e);
        const s2 = sc2 * (0.8 + M.hash(seed, k, 64) * 0.5);
        sv.set(s2, s2, s2); pv.set(cx, height(cx, cz), cz);
        mtx.compose(pv, q, sv); ferns.setMatrixAt(nf, mtx); ferns.setColorAt(nf, tint); nf++;
      }
    };
    for (let i = 0; i < 360; i++) {
      const edge = i < 140;
      const rr = edge ? 380 + M.hash(i, 1, 65) * 260 : 600 + M.hash(i, 1, 65) * 900, a = M.hash(i, 2, 65) * 6.28;
      const x = 510 + Math.cos(a) * rr * 1.08, z = 430 + Math.sin(a) * rr * 0.9;
      if (isWet(x, z) || blocked(x, z, 14) || segDist(x, z, trail) < 30) continue;
      clump(x, z, 1.1 + M.hash(i, 3, 65) * 0.9, i);
    }
    for (const [x, z] of [[230, 470], [420, 270], [760, 300], [610, 640], [120, 620], [930, 250], [380, 600], [650, 160]]) clump(x, z, 1.2, x + z);
    ferns.count = nf; S.add(ferns);
    // lupine-like flower spires and red feather-flowers
    const spire = new THREE.ConeGeometry(2.6, 22, 6); spire.translate(0, 11, 0);
    const spires = new THREE.InstancedMesh(spire, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 900);
    let ns = 0;
    for (let cl = 0; cl < 120; cl++) {
      const rr = 300 + Math.sqrt(M.hash(cl, 1, 71)) * 800, a = M.hash(cl, 2, 71) * 6.28;
      const cx = 510 + Math.cos(a) * rr, cz = 430 + Math.sin(a) * rr * 0.85;
      const palette = M.hash(cl, 3, 71) < 0.6 ? ["#8b6ad0", "#b07ad8", "#7a62c0"] : M.hash(cl, 4, 71) < 0.5 ? ["#d65a8a", "#e07aa0"] : ["#d4513f", "#e8743a"];
      for (let k = 0; k < 7 && ns < 900; k++) {
        const x = cx + (M.hash(cl, k, 72) - 0.5) * 50, z = cz + (M.hash(cl, k, 73) - 0.5) * 40;
        if (isWet(x, z) || blocked(x, z, 10)) continue;
        const s2 = 0.7 + M.hash(cl, k, 74) * 0.8;
        pv.set(x, height(x, z), z); sv.set(s2, s2, s2); q.identity();
        mtx.compose(pv, q, sv); spires.setMatrixAt(ns, mtx); spires.setColorAt(ns, c.set(palette[k % palette.length])); ns++;
      }
    }
    spires.count = ns; S.add(spires);
    // small white star-flowers in the grass
    const daisy = new THREE.SphereGeometry(1.7, 6, 5); daisy.translate(0, 3.5, 0);
    const daisies = new THREE.InstancedMesh(daisy, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 1400);
    let nd = 0;
    for (let i = 0; i < 1400; i++) {
      const rr = Math.sqrt(M.hash(i, 1, 81)) * 900, a = M.hash(i, 2, 81) * 6.28;
      const x = 510 + Math.cos(a) * rr, z = 430 + Math.sin(a) * rr * 0.85;
      if (isWet(x, z) || blocked(x, z, 4)) continue;
      pv.set(x, height(x, z), z); sv.set(1, 1, 1); q.identity();
      mtx.compose(pv, q, sv); daisies.setMatrixAt(nd, mtx); daisies.setColorAt(nd, c.set(M.hash(i, 3, 81) < 0.8 ? "#f6efdc" : "#f2d07a")); nd++;
    }
    daisies.count = nd; S.add(daisies);
    // stones along the brook
    for (let i = 0; i < 30; i++) {
      const t = M.hash(i, 1, 85), p = curve.getPoint(t), tg = curve.getTangent(t), side = M.hash(i, 2, 85) < 0.5 ? -1 : 1;
      const off = 34 + M.hash(i, 3, 85) * 22, x = p.x - tg.z * off * side, z = p.z + tg.x * off * side;
      const r = M.makeRock(0.5 + M.hash(i, 4, 85) * 1.1, i + 40); r.position.set(x, r.position.y + height(x, z), z); S.add(r);
    }
    // the forest: old trees and giant mushrooms ringing the glade, fading into haze
    const forest = [[60, 90, 1.3, "t"], [380, 30, 1.2, "t"], [640, 40, 1.4, "t"], [990, 80, 1.3, "m"], [1060, 300, 1.5, "t"],
      [-40, 300, 1.4, "t"], [-60, 640, 1.5, "t"], [140, 820, 1.3, "m"], [470, 880, 1.4, "t"], [940, 680, 1.2, "m"], [720, -30, 1.1, "m"]];
    for (let i = 0; i < 70; i++) {
      const rr = 700 + M.hash(i, 1, 95) * 1500, a = M.hash(i, 2, 95) * 6.28;
      const x = 510 + Math.cos(a) * rr * 1.08, z = 430 + Math.sin(a) * rr;
      if (isWet(x, z)) continue;
      forest.push([x, z, 1.2 + M.hash(i, 3, 95) * 1.1, M.hash(i, 4, 95) < 0.3 ? "m" : "t"]);
    }
    forest.forEach(([x, z, s2, kind], i) => {
      const obj = kind === "m" ? M.makeMushroom(s2, i + 20) : M.makeOldTree(s2, i + 20);
      obj.position.set(x, height(x, z), z); obj.rotation.y = M.hash(i, 5, 95) * 6.28; S.add(obj);
      if (Math.hypot(x - 510, z - 430) < 1400) { this.addOccluder(obj); obj.userData.frontFade = true; }
    });
  }

  // ===================================================================== per-frame sync
  updateCamera() {
    const g = this.g;
    const aspect = g.W / g.H;
    // portrait screens show a similar width of the yard instead of a thin slice
    const halfH = Math.max(BASE_VIEW / 2, (BASE_VIEW * 0.8 / 2) * (g.H / g.W)) / g.zoom3d;
    const cam = this.camera;
    cam.left = -halfH * aspect; cam.right = halfH * aspect; cam.top = halfH; cam.bottom = -halfH;
    cam.updateProjectionMatrix();
    const t = this.target;
    cam.position.set(t.x + Math.sin(this.yaw) * Math.cos(PITCH) * DIST, t.y + Math.sin(PITCH) * DIST, t.z + Math.cos(this.yaw) * Math.cos(PITCH) * DIST);
    cam.lookAt(t);
    cam.updateMatrixWorld();
  }

  /** Screen-relative movement: keyboard (right, down) -> ground (dx, dz). */
  screenToGround(vx, vy) {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return [vx * c + vy * s, -vx * s + vy * c];
  }

  rotate(dir) { this.yawGoal += dir * Math.PI / 2; }

  setRay(sx, sy) {
    this.ndc.set((sx / this.g.W) * 2 - 1, -(sy / this.g.H) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
  }

  groundAt(sx, sy) {
    this.setRay(sx, sy);
    const p = this.raycaster.ray.intersectPlane(this.ground, this.tmp);
    return p ? { x: p.x, y: p.z } : null;
  }

  pick(sx, sy) {
    this.setRay(sx, sy);
    const hits = this.raycaster.intersectObjects(this.pickables, true);
    for (const h of hits) if (h.object.userData.pick && shown(h.object)) return { ...h.object.userData.pick, point: h.point };
    return null;
  }

  /** Raycast grime decals; returns {sid, lx, ly, point, normal}. */
  pickSurface(sx, sy, only) {
    this.setRay(sx, sy);
    const meshes = [];
    for (const [sid, d] of this.decals) if ((!only || only === sid) && d.mesh.visible && !d.surface.done) meshes.push(d.mesh);
    if (!meshes.length) return null;
    const hits = this.raycaster.intersectObjects(meshes, false);
    if (!hits.length) return null;
    // a solid thing in front blocks the decal, unless it's the decal's own prop (decals sit on their surface)
    const solid = this.raycaster.intersectObjects([...this.pickables, ...this.blockers], true).find((h) => !h.object.userData.sid);
    const limit = solid ? solid.distance + 6 : Infinity;
    const near = hits.filter((h) => h.distance <= limit && h.distance - hits[0].distance < 3);
    if (!near.length) return null;
    // stacked layers (dust over mud on the floor): take the one that still has dirt here
    for (const h of near) {
      const r = this.surfaceHit(h), surf = this.decals.get(r.sid).surface;
      if (surf.dirtyAt(r.lx, r.ly, 8)) return r;
    }
    return this.surfaceHit(near[0]);
  }

  surfaceHit(h) {
    const sid = h.object.userData.sid, d = this.decals.get(sid), spec = d.spec;
    const w = spec.kind === "cylinder" ? spec.circ : spec.w, hh = spec.h;
    const normal = h.face ? h.face.normal.clone().transformDirection(h.object.matrixWorld) : new THREE.Vector3(0, 1, 0);
    if (spec.double && normal.dot(this.raycaster.ray.direction) > 0) normal.negate();
    const s = d.surface;
    return { sid, lx: (s.x0 || 0) + h.uv.x * w, ly: (s.y0 || 0) + (1 - h.uv.y) * hh, point: h.point.clone(), normal };
  }

  /** A world point on a decal at (u, v) in its flat frame (0..1). */
  decalPoint(sid, u, v) {
    const d = this.decals.get(sid), sp = d.spec, m = d.mesh;
    const p = sp.kind === "cylinder"
      ? new THREE.Vector3(Math.sin(u * Math.PI * 2) * sp.r, (0.5 - v) * sp.h, Math.cos(u * Math.PI * 2) * sp.r)
      : new THREE.Vector3((u - 0.5) * sp.w, (0.5 - v) * sp.h, 0);
    m.updateMatrixWorld();
    return m.localToWorld(p);
  }

  project(x, h, y) {
    this.tmp.set(x, h, y).project(this.camera);
    return { x: (this.tmp.x + 1) / 2 * this.g.W, y: (1 - this.tmp.y) / 2 * this.g.H, z: this.tmp.z };
  }

  creatureHead(id) {
    const C = this.entities.creatures.get(id);
    if (!C) return null;
    C.head.getWorldPosition(this.tmp);
    return this.project(this.tmp.x, this.tmp.y, this.tmp.z);
  }

  /** Bounding box on screen for a decal (for chronicle snapshots). */
  decalScreenRect(sid) {
    const d = this.decals.get(sid);
    if (!d) return null;
    const box = new THREE.Box3().setFromObject(d.mesh);
    const xs = [], ys = [];
    for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) {
      const p = this.project(x, y, z); xs.push(p.x); ys.push(p.y);
    }
    return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  }

  syncPerson(id, data, t) {
    let P = this.entities.people.get(id);
    if (!P) {
      P = M.makeHuman(data.look);
      P.root.traverse((o) => { if (o.isMesh) o.userData.pick = null; });
      this.scene.add(P.root);
      this.entities.people.set(id, P);
    }
    P.seen = t;
    P.setLook(data.look);
    P.setTool(data.tool);
    P.root.position.set(data.x, 0, data.y);
    let yaw = P.root.rotation.y, goal = data.yaw ?? yaw;
    let diff = Math.atan2(Math.sin(goal - yaw), Math.cos(goal - yaw));
    P.root.rotation.y = yaw + diff * Math.min(1, 0.25);
    let reach = null;
    if (data.act === "scrub" && data.reach) {
      P.root.updateMatrixWorld();
      reach = P.root.worldToLocal(new THREE.Vector3(data.reach.x, data.reach.h, data.reach.y));
    }
    const longReach = !!(reach && Math.hypot(reach.x - 10, reach.y - 50, reach.z) > 22);
    P.animate({ moving: data.moving, phase: data.phase, act: data.act, time: data.time, reach, longReach, slow: data.slow });
    // pole + tool head at the target when reaching far
    if (longReach) {
      if (!P.pole) {
        P.pole = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1, 6), M.mat("#9b7650"));
        P.pole.castShadow = true; this.scene.add(P.pole);
      }
      if (P.poleTool !== data.tool) {
        if (P.poleHead) this.scene.remove(P.poleHead);
        P.poleHead = M.makeToolHead(data.tool, false); if (P.poleHead) this.scene.add(P.poleHead);
        P.poleTool = data.tool;
      }
      const hand = new THREE.Vector3(); P.hands[1].getWorldPosition(hand);
      const tgt = new THREE.Vector3(data.reach.x, data.reach.h, data.reach.y);
      const mid = hand.clone().add(tgt).multiplyScalar(0.5), len = hand.distanceTo(tgt);
      P.pole.position.copy(mid); P.pole.scale.set(1, len, 1);
      P.pole.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tgt.clone().sub(hand).normalize());
      P.pole.visible = true;
      if (P.poleHead) { P.poleHead.position.copy(tgt); P.poleHead.quaternion.copy(P.pole.quaternion); P.poleHead.visible = true; }
    } else {
      if (P.pole) P.pole.visible = false;
      if (P.poleHead) P.poleHead.visible = false;
    }
  }

  syncCreature(c, t) {
    let C = this.entities.creatures.get(c.id);
    if (!C) {
      C = M.makeSailback(c.rec.markings, c.id.length * 7 + c.id.charCodeAt(c.id.length - 1));
      C.root.scale.setScalar(0.72);
      this.scene.add(C.root);
      this.addPick(C.root, { kind: "creature", id: c.id });
      this.entities.creatures.set(c.id, C);
    }
    C.seen = t;
    C.root.position.set(c.x, 0, c.y);
    const goal = c.yaw3 ?? C.root.rotation.y;
    const diff = Math.atan2(Math.sin(goal - C.root.rotation.y), Math.cos(goal - C.root.rotation.y));
    C.root.rotation.y += diff * 0.12;
    C.animate({ moving: c.moving, speed: c.speed, phase: c.phase, mood: c.mood, eat: c.eatAnim, sleep: c.sleepAnim, sail: c.sail, look: c.look, time: t, blink: c.blinkT < 0 });
  }

  syncPlaced(list, t, powered, night) {
    const seen = new Set();
    for (const p of list) {
      seen.add(p.id);
      let P = this.entities.placed.get(p.id);
      if (!P || P.kind !== p.kind) {
        if (P) this.scene.remove(P.group);
        P = M.makePlaceable(p.kind);
        this.scene.add(P.group);
        this.addPick(P.group, { kind: "placed", id: p.id });
        this.entities.placed.set(p.id, P);
      }
      P.group.position.set(p.x, 0, p.y);
      P.group.rotation.y = p.rot || 0;
      P.group.visible = p.id !== this.g.build?.moving?.pid;
      if (P.setColor) P.setColor(p.color ? this.g.content.paintColors[p.color] : null);
      if (P.setGrowth) P.setGrowth(p.data.planted != null ? Math.max(0, Math.min(1, (this.g.planetT - p.data.planted) / 240)) : -1);
      if (P.setStock) P.setStock(p.data.stock || 0);
      if (P.setGoods) P.setGoods(p.data.goods);
      if (P.lamp) P.lamp.material.emissiveIntensity = powered && night ? 2.2 : 0;
      if (P.shade) P.shade.emissiveIntensity = powered && night ? 0.55 : 0;
    }
    for (const [id, P] of this.entities.placed) if (!seen.has(id)) {
      this.scene.remove(P.group);
      this.pickables = this.pickables.filter((o) => o !== P.group);
      this.entities.placed.delete(id);
    }
  }

  // ===================================================================== building & decorating
  syncSites(list, t) {
    const seen = new Set();
    for (const s of list) {
      seen.add(s.id);
      let S = this.entities.sites.get(s.id);
      if (!S) {
        S = M.makeSite(s.bp, this.g.content.blueprints[s.bp].size);
        this.scene.add(S.group);
        this.addPick(S.group, { kind: "site", id: s.id });
        if (s.bp !== "pond") this.addOccluder(S.group);
        this.entities.sites.set(s.id, S);
      }
      S.group.position.set(s.x, 0, s.y);
      S.group.rotation.y = s.rot || 0;
      S.setState(s.status, s.stage);
      if (S.setBeds) S.setBeds((s.data?.beds || []).map((b) => (b.planted == null ? -1 : (this.g.planetT - b.planted) / (240 * 0.6))));
      if (S.water) S.water.color.setHSL(0.52, 0.32, 0.47 + Math.sin(t * 1.3) * 0.015);
    }
    for (const [id, S] of this.entities.sites) if (!seen.has(id)) {
      this.scene.remove(S.group);
      this.pickables = this.pickables.filter((o) => o !== S.group);
      this.occluders = this.occluders.filter((o) => o !== S.group);
      this.entities.sites.delete(id);
    }
  }

  /** A loop on the ground around a footprint (selection, or where a ghost will land). */
  setOutline(key, poly, color) {
    let L = this[key];
    if (!poly) { if (L) L.visible = false; return; }
    if (!L) {
      L = new THREE.LineLoop(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.95, depthTest: false }));
      L.renderOrder = 9; this.scene.add(L); this[key] = L;
    }
    const sig = poly.map((p) => p.join(",")).join(";") + color;
    if (L.userData.sig !== sig) {
      L.geometry.setFromPoints(poly.map(([x, z]) => new THREE.Vector3(x, 1.2, z)));
      L.material.color.set(color);
      L.userData.sig = sig;
    }
    L.visible = true;
  }

  /** Paths, paving and flower beds drawn over the homestead grass. */
  addGroundLayer() {
    const cs = this.g.content.groundCell, [W, H] = this.g.content.scenes.homestead.size;
    const canvas = document.createElement("canvas"); canvas.width = W; canvas.height = H;
    const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 1, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    m.rotation.x = -Math.PI / 2; m.position.set(W / 2, 0.35, H / 2); m.receiveShadow = true; m.renderOrder = 1;
    this.scene.add(m);
    const flowerGeo = new THREE.SphereGeometry(2.1, 6, 4); flowerGeo.translate(0, 5, 0);
    const flowers = new THREE.InstancedMesh(flowerGeo, new THREE.MeshStandardMaterial({ roughness: 0.8 }), 6000);
    flowers.count = 0; flowers.castShadow = false; flowers.frustumCulled = false; this.scene.add(flowers);
    const leafGeo = new THREE.ConeGeometry(2.4, 8, 5); leafGeo.translate(0, 4, 0);
    const leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshStandardMaterial({ color: "#5f8a4a", roughness: 0.9 }), 6000);
    leaves.count = 0; leaves.frustumCulled = false; this.scene.add(leaves);
    this.ground2 = { canvas, ctx: canvas.getContext("2d"), tex, cs, gw: W / cs, gh: H / cs, v: -1, flowers, leaves, cells: new Uint8Array((W / cs) * (H / cs)) };
  }

  /** Grass tufts and wild flowers that sit in a cell hide when the cell is landscaped. */
  indexDecor(mesh) {
    const cs = this.g.content.groundCell, gw = 1000 / cs, gh = 800 / cs;
    const mats = mesh.instanceMatrix.array.slice(0), cell = new Int32Array(mesh.count).fill(-1), m4 = new THREE.Matrix4(), p = new THREE.Vector3();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m4); p.setFromMatrixPosition(m4);
      const ci = Math.floor(p.x / cs), cj = Math.floor(p.z / cs);
      if (ci >= 0 && cj >= 0 && ci < gw && cj < gh) cell[i] = cj * gw + ci;
    }
    (this.decorIdx ||= []).push({ mesh, mats, cell });
  }

  setGround(g, force = false) {
    const G = this.ground2;
    if (!G) return;
    const local = this.g.groundLocal;
    const key = (g?.v ?? 0) + (local ? ":" + local.v : "");
    if (!force && key === G.v) return;
    G.v = key;
    const cells = local?.cells || (g?.cells ? Uint8Array.from(atob(g.cells), (c) => c.charCodeAt(0)) : new Uint8Array(G.gw * G.gh));
    G.cells = cells;
    const c = G.ctx, cs = G.cs;
    c.clearRect(0, 0, G.canvas.width, G.canvas.height);
    const at = (i, j) => (i < 0 || j < 0 || i >= G.gw || j >= G.gh ? 0 : cells[j * G.gw + i]);
    const blob = (kind, fill, pad) => {
      c.fillStyle = fill;
      for (let j = 0; j < G.gh; j++) for (let i = 0; i < G.gw; i++) {
        if (at(i, j) !== kind) continue;
        const x = i * cs, y = j * cs;
        c.beginPath(); c.roundRect(x - pad, y - pad, cs + pad * 2, cs + pad * 2, cs * 0.45); c.fill();
      }
    };
    // soft edges first, then the body of each kind
    blob(1, "rgba(150,124,86,.55)", 5); blob(1, "#ae9269", 1);
    blob(2, "rgba(120,112,100,.5)", 4); blob(2, "#a39c8e", 0.5);
    blob(3, "rgba(70,50,32,.55)", 4); blob(3, "#5b4330", 0);
    for (let j = 0; j < G.gh; j++) for (let i = 0; i < G.gw; i++) {
      const k = at(i, j), x = i * cs, y = j * cs;
      if (k === 1) {
        for (let n = 0; n < 14; n++) { c.fillStyle = M.hash(i * 31 + n, j, 41) < 0.5 ? "rgba(90,70,48,.35)" : "rgba(240,228,200,.4)"; c.fillRect(x + M.hash(i, j * 7 + n, 42) * cs, y + M.hash(i * 5 + n, j, 43) * cs, 1.6, 1.6); }
      } else if (k === 2) {
        // flagstones: two by two per cell, slightly irregular
        for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) {
          const tone = 0.86 + M.hash(i * 2 + a, j * 2 + b, 44) * 0.2;
          c.fillStyle = new THREE.Color("#b7b0a2").multiplyScalar(tone).getStyle();
          c.beginPath(); c.roundRect(x + a * cs / 2 + 1.2, y + b * cs / 2 + 1.2, cs / 2 - 2.4, cs / 2 - 2.4, 2.5); c.fill();
        }
      } else if (k === 3) {
        c.fillStyle = "rgba(40,28,18,.35)";
        for (let n = 0; n < 6; n++) c.fillRect(x + M.hash(i, j + n, 45) * cs, y + M.hash(i + n, j, 46) * cs, 2, 2);
      }
    }
    G.tex.needsUpdate = true;
    // flowers on flower beds
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sv = new THREE.Vector3(), pv = new THREE.Vector3(), col = new THREE.Color();
    const palette = ["#e8743a", "#f2d07a", "#d9507a", "#f6efdc", "#9a7fd0", "#d4513f"];
    let nf = 0, nl = 0;
    for (let j = 0; j < G.gh; j++) for (let i = 0; i < G.gw; i++) {
      if (at(i, j) !== 3) continue;
      for (let n = 0; n < 5 && nf < 6000; n++) {
        const x = i * cs + 3 + M.hash(i, j, 50 + n) * (cs - 6), z = j * cs + 3 + M.hash(j, i, 60 + n) * (cs - 6), s = 0.7 + M.hash(i + n, j, 70) * 0.6;
        pv.set(x, 0, z); sv.set(s, s, s); m4.compose(pv, q, sv);
        G.leaves.setMatrixAt(nl++, m4);
        pv.y = 2 + s * 2; m4.compose(pv, q, sv); G.flowers.setMatrixAt(nf, m4);
        G.flowers.setColorAt(nf++, col.set(palette[Math.floor(M.hash(i * 3 + n, j, 80) * palette.length)]));
      }
    }
    G.flowers.count = nf; G.leaves.count = nl;
    G.flowers.instanceMatrix.needsUpdate = true; G.leaves.instanceMatrix.needsUpdate = true;
    if (G.flowers.instanceColor) G.flowers.instanceColor.needsUpdate = true;
    // hide grass and wild flowers in landscaped cells
    for (const d of this.decorIdx || []) {
      const arr = d.mesh.instanceMatrix.array;
      for (let i = 0; i < d.cell.length; i++) {
        const k = d.cell[i] >= 0 ? cells[d.cell[i]] : 0, o = i * 16;
        if (k) { for (let e = 0; e < 16; e++) arr[o + e] = 0; }
        else for (let e = 0; e < 16; e++) arr[o + e] = d.mats[o + e];
      }
      d.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  applyTheme(key) {
    if (this.themeKey === key || !this.room) return;
    this.themeKey = key;
    const th = this.g.content.themes[key] || this.g.content.themes.homestead;
    this.room.plaster.color.set(th.walls);
    this.room.trim.color.set(th.trim);
    if (this.floorMesh) this.floorMesh.material.color.set(th.floor);
  }

  // ===================================================================== frame
  frame(dt, state) {
    const g = this.g, t = g.time;
    this.adapt(dt);
    // camera
    this.yaw += (this.yawGoal - this.yaw) * Math.min(1, dt * 6);
    const m = g.meState;
    const [bx0, bx1, bz0, bz1] = this.camBounds;
    const goal = new THREE.Vector3(Math.max(bx0, Math.min(bx1, m.x)), this.indoor ? 44 : 20, Math.max(bz0, Math.min(bz1, m.y)));
    this.target.lerp(goal, Math.min(1, dt * 3.5));
    this.updateCamera();
    this.updateCutaway();
    // light & weather
    const dl = daylight(state.minutes);
    const day = Math.max(0, Math.min(1, (dl.light - 0.32) / 0.6));
    const amb = new THREE.Color(`rgb(${dl.ambient.join(",")})`);
    const T = this.target;
    if (this.indoor) this.lightIndoor(state, dl, day, amb);
    else this.lightOutdoor(state, dl, day, amb);
    this.snapShadow();
    this.updateProps(dt, state, dl);
    this.frameRest(dt, state, dl);
  }

  lightOutdoor(state, dl, day, amb) {
    const T = this.target, forest = this.built === "fernwild";
    const sunDir = dl.night ? new THREE.Vector3(500, 900, -300) : new THREE.Vector3(-520, 880, 420);
    this.sun.position.copy(T).add(sunDir); this.sun.target.position.copy(T);
    this.sun.color.copy(dl.night ? new THREE.Color("#9fb4ff") : amb);
    this.sun.intensity = dl.night ? 0.55 : (0.8 + 1.5 * day * (state.rain ? 0.55 : 1)) * (forest ? 0.92 : 1);
    this.fill.position.copy(T).add(new THREE.Vector3(600, 400, -500)); this.fill.target.position.copy(T);
    this.hemi.color.set(dl.night ? "#5a6aa8" : forest ? "#cfeee8" : "#dceeff").lerp(amb, 0.3);
    this.hemi.groundColor.set(dl.night ? "#262d48" : forest ? "#6f8a4a" : "#8a8f4a");
    this.hemi.intensity = dl.night ? 0.5 : 0.6 + 0.35 * day;
    const fogC = dl.night ? new THREE.Color(forest ? "#1d3443" : "#25304f") : new THREE.Color(forest ? "#9fcac2" : "#c9dccf").lerp(amb, 0.3);
    if (state.rain) fogC.lerp(new THREE.Color("#9aa7aa"), 0.4);
    this.scene.fog.color.copy(fogC); this.scene.background.copy(fogC);
    this.scene.fog.near = DIST + (forest ? 120 : 250); this.scene.fog.far = DIST + (forest ? 1900 : 2600);
    this.post.uniforms.exposure.value = dl.night ? 1.35 : 1.0;
  }

  /** Keep the shadow map steady: move the light only in whole shadow-texel steps. */
  snapShadow() {
    const L = this.sun, cam = L.shadow.camera;
    const texel = (cam.right - cam.left) / L.shadow.mapSize.x;
    const dir = this.tmp.copy(L.position).sub(L.target.position).normalize();
    const right = new THREE.Vector3().crossVectors(new THREE.Vector3(0, 1, 0), dir).normalize();
    const up = new THREE.Vector3().crossVectors(dir, right);
    const t = L.target.position;
    const a = t.dot(right), b = t.dot(up);
    const off = right.multiplyScalar(Math.round(a / texel) * texel - a).add(up.multiplyScalar(Math.round(b / texel) * texel - b));
    L.target.position.add(off); L.position.add(off);
  }

  /** Inside: daylight comes only through the windows, brighter as they're cleaned; lamps at night. */
  lightIndoor(state, dl, day, amb) {
    const T = this.target, clean = this.g.windowClean();
    this.sun.position.copy(T).add(new THREE.Vector3(-380, 640, -560)); this.sun.target.position.copy(T);
    this.sun.color.copy(dl.night ? new THREE.Color("#9fb4ff") : new THREE.Color("#fff0d4").lerp(amb, 0.4));
    this.sun.intensity = dl.night ? 0.18 + 0.12 * clean : (1.3 + 2.2 * clean) * (0.35 + 0.65 * day) * (state.rain ? 0.6 : 1);
    this.hemi.color.set(dl.night ? "#4a5578" : "#fff0dc");
    this.hemi.groundColor.set(dl.night ? "#1f1c22" : "#8a6a4a");
    this.hemi.intensity = dl.night ? 0.5 : 0.5 + 0.45 * day * (0.6 + 0.4 * clean);
    const bg = dl.night ? new THREE.Color("#101219") : new THREE.Color("#221d19");
    this.scene.fog.color.copy(bg); this.scene.background.copy(bg);
    this.scene.fog.near = DIST + 40; this.scene.fog.far = DIST + 760;
    this.post.uniforms.exposure.value = dl.night ? 1.4 : 1.18;
  }

  /** Lights, glows and states of the things in each scene. */
  updateProps(dt, state, dl) {
    const g = this.g, t = g.time, W = g.world.objects;
    const lamps = state.powered && dl.light < 0.75;
    // cottage room
    if (this.room) {
      for (const sc of this.sconces) {
        sc.group.visible = !sc.wall.cut;
        const on = lamps && !sc.wall.cut;
        sc.bulb.emissiveIntensity = on ? 2.4 : 0;
        sc.light.intensity = lamps ? 26000 : 0;
      }
      const fire = state.powered ? 0.9 + 0.25 * Math.sin(t * 7) * Math.sin(t * 3.1) : 0;
      this.stove.fire.emissiveIntensity = fire * 1.6;
      this.stoveLight.intensity = fire * (dl.light < 0.75 ? 16000 : 5000);
      // the painted views outside follow the time of day: warm at dusk, stars and moon at night
      const dayK = Math.max(0, Math.min(1, (dl.light - 0.42) / 0.5));
      const tint = dl.night ? this.tmpColor.setRGB(1, 1, 1) : this.tmpColor.setRGB(...dl.ambient.map((v) => v / 255)).multiplyScalar(0.35 + 0.65 * dayK);
      for (const w of Object.values(this.room.walls)) w.extras.traverse((o) => {
        const v = o.userData.view;
        if (!v) return;
        const map = dl.night ? v.night : v.day;
        if (o.material.map !== map) { o.material.map = map; o.material.needsUpdate = true; }
        o.material.color.copy(tint);
      });
      const sb = W.sideboard || {};
      this.sideboard.setState(sb.stage, sb.finish ? g.content.finishes[sb.finish] : null);
      const fb = W.floorboard || {};
      this.floorboard.setState(!!fb.revealed, !!fb.opened);
    }
    // the Fernwild
    if (this.nodes.size) for (const [nid, n] of this.nodes) n.setReady(g.nodeReady(nid));
    if (this.water) this.water.material.map.offset.y -= dt * 0.35;
    if (this.moths) {
      const on = dl.light < 0.45;
      this.moths.forEach((sp, i) => {
        sp.visible = on;
        if (!on) return;
        const u = sp.userData, k = t * (0.35 + (i % 5) * 0.06) + u.ph;
        sp.position.set(u.hx + Math.sin(k) * 60 + Math.sin(k * 2.7) * 12, 28 + Math.sin(k * 1.9) * 16 + (i % 4) * 8, u.hz + Math.cos(k * 0.8) * 46);
        sp.material.opacity = 0.55 + 0.45 * Math.sin(t * 3 + i * 1.7);
      });
    }
  }

  frameRest(dt, state, dl) {
    const g = this.g, t = g.time;
    // homestead: cottage windows & door light
    const lit = state.powered && dl.light < 0.75;
    if (this.cottage) this.cottage.userData.glass.emissiveIntensity = lit ? 1.6 : 0;
    if (lit && !this.porch) { this.porch = new THREE.PointLight("#ffc77a", 0, 360, 1.6); this.porch.position.set(320, 70, 380); this.scene.add(this.porch); }
    if (this.porch) this.porch.intensity = lit ? 90000 : 0;
    // world objects
    const W = g.world.objects;
    if (this.solar) this.solar.led.material.color.set(W.solar?.powered ? "#9cf0a0" : "#c45a4a"), this.solar.led.material.emissive.set(W.solar?.powered ? "#7cff8a" : "#c45a4a");
    if (this.pump) {
      const rep = !!W.pump?.repaired, pumping = g.pumping > 0;
      this.pump.water.visible = rep; this.pump.stream.visible = rep && pumping;
      this.pump.handle.rotation.z = pumping ? Math.sin(t * 7) * 0.35 : rep ? -0.2 : 0.4;
    }
    if (this.bench) {
      const ok = !!W.workbench?.restored;
      this.bench.top.rotation.z = ok ? 0 : 0.03; this.bench.tools.visible = ok;
      this.bench.legs[1].scale.y = ok ? 1 : 0.9; this.bench.legs[1].position.y = ok ? 32 : 29;
    }
    if (this.salvage) this.salvage.glint.visible = Math.sin(t * 3) > 0.6;
    // grime decals
    const pulse = 0.5 + 0.5 * Math.sin(t * 4);
    for (const [sid, d] of this.decals) {
      const s = d.surface;
      if (s.refresh()) d.tex.needsUpdate = true;
      if (s.done) { s.fade = Math.max(0, (s.fade ?? 0) - dt * 1.2); d.mesh.material.opacity = s.fade; d.mesh.visible = s.fade > 0.01; }
      d.mesh.material.emissiveIntensity = g.showDirt && !s.done ? 0.25 + pulse * 0.55 : 0;
    }
    // people
    const seenAt = t;
    const me = g.meState;
    this.syncPerson("me", { x: me.x, y: me.y, yaw: me.yaw, look: g.player.appearance, tool: me.tool, moving: me.moving, phase: me.phase, act: me.act, time: t, slow: me.slow,
      reach: me.act === "scrub" && g.stroke?.point ? { x: g.stroke.point.x, h: g.stroke.point.y, y: g.stroke.point.z } : null }, seenAt);
    for (const p of g.others.values()) {
      if (p.scene !== g.sceneId) continue;
      this.syncPerson(p.id, { x: p.x, y: p.y, yaw: p.yaw, look: p.appearance, tool: p.tool, moving: p.walking, phase: p.phase, act: p.act, time: t, slow: p.slow,
        reach: p.act === "scrub" && p.reachX != null ? { x: p.reachX, h: p.reachH ?? 40, y: p.reachY } : null }, seenAt);
    }
    for (const [id, P] of this.entities.people) if (P.seen !== seenAt) {
      this.scene.remove(P.root); if (P.pole) this.scene.remove(P.pole); if (P.poleHead) this.scene.remove(P.poleHead);
      this.entities.people.delete(id);
    }
    // creatures
    for (const c of g.creatures.list.values()) this.syncCreature(c, t);
    for (const [id, C] of this.entities.creatures) if (C.seen !== t) {
      this.scene.remove(C.root); this.pickables = this.pickables.filter((o) => o !== C.root); this.entities.creatures.delete(id);
    }
    // placed things & lantern lights
    this.syncPlaced((g.world.placed || []).filter((p) => p.scene === g.sceneId), t, state.powered, dl.light < 0.75);
    const lanterns = [...this.entities.placed.values()].filter((P) => P.lamp && P.group.visible).slice(0, 6);
    while (this.lanternLights.length < lanterns.length) { const L = new THREE.PointLight("#ffcf86", 0, 300, 1.7); this.scene.add(L); this.lanternLights.push(L); }
    this.lanternLights.forEach((L, i) => {
      const P = lanterns[i];
      if (!P) { L.intensity = 0; return; }
      P.lamp.getWorldPosition(L.position);
      L.position.y -= 4;
      L.intensity = state.powered && dl.light < 0.75 ? (this.indoor ? 30000 : 60000) : 0;
    });
    this.syncSites((g.world.sites || []).filter((s) => s.scene === g.sceneId), t);
    if (g.world.ground && this.ground2) this.setGround(g.world.ground[g.sceneId]);
    if (this.room) this.applyTheme(g.world.theme || "homestead");
    this.setOutline("selLine", state.selection, "#ffd98a");
    // tossed fruit
    const tosses = state.tosses;
    while (this.entities.fruit.length < tosses.length) { const f = M.makeFruit(3.6); this.scene.add(f); this.entities.fruit.push(f); }
    this.entities.fruit.forEach((f, i) => { const o = tosses[i]; f.visible = !!o; if (o) f.position.set(o.x, 3.6, o.y); });
    // walk marker & brush ring
    if (g.marker && g.marker.t > 0) {
      this.marker.visible = true; this.marker.position.set(g.marker.x, 0.8, g.marker.y);
      const k = 1.4 - (g.marker.t / 0.8) * 0.4; this.marker.scale.set(k, k, k); this.marker.material.opacity = g.marker.t / 0.8;
    } else this.marker.visible = false;
    const b = state.brush;
    if (b) {
      this.brush.visible = true;
      this.brush.position.copy(b.point).addScaledVector(b.normal, 0.8);
      this.brush.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), b.normal);
      this.brush.scale.setScalar(b.r);
      this.brush.material.opacity = b.active ? 0.95 : 0.6;
    } else this.brush.visible = false;
    // ghost for placement
    const gh = state.ghost;
    if (gh) {
      const key = (gh.site ? "site:" : "") + gh.kind;
      if (!this.ghost || this.ghost.key !== key) {
        if (this.ghost) this.scene.remove(this.ghost.group);
        if (gh.site) { this.ghost = M.makeSite(gh.kind, this.g.content.blueprints[gh.kind].size); this.ghost.setState("done", 9); this.ghost.scaffold.visible = false; this.ghost.plan.visible = true; }
        else this.ghost = M.makePlaceable(gh.kind);
        this.ghost.key = key;
        this.ghost.mat = M.ghostify(this.ghost.group, true);
        if (this.ghost.setGrowth) this.ghost.setGrowth(-1);
        this.scene.add(this.ghost.group);
      }
      this.ghost.group.visible = true;
      this.ghost.group.position.set(gh.x, 0, gh.y);
      this.ghost.group.rotation.y = gh.rot || 0;
      this.ghost.mat.color.set(gh.ok ? "#bff0c4" : "#ffb2a4");
    } else if (this.ghost) this.ghost.group.visible = false;
    this.setOutline("footLine", gh?.poly, gh?.ok ? "#bff0c4" : "#ff9f8a");
    this.updateOccluders(dt, me);
    // focus the tilt-shift on the player
    const ps = this.project(me.x, 40, me.y);
    this.post.uniforms.focus.value = 1 - Math.max(0.2, Math.min(0.8, ps.y / g.H));
    this.render();
  }

  render() {
    const r = this.renderer;
    r.setRenderTarget(this.rt);
    r.render(this.scene, this.camera);
    const w = this.rt.width, h = this.rt.height;
    const u = this.post.uniforms;
    u.amount.value = 2.2 * this.dpr;
    u.tDiffuse.value = this.rt.texture; u.delta.value.set(1 / w, 0); u.finalPass.value = 0;
    r.setRenderTarget(this.rtB); r.render(this.postScene, this.postCam);
    u.tDiffuse.value = this.rtB.texture; u.delta.value.set(0, 1 / h); u.finalPass.value = 1;
    r.setRenderTarget(null); r.render(this.postScene, this.postCam);
    if (this.snapReq) { const fn = this.snapReq; this.snapReq = null; fn(this.canvas); }
  }
}
