// Grounded illustrations share the map's depth and camera, including during a turn.
import * as THREE from "../vendor/three.min.js";
import { CEL_HEIGHT, COLONIST_HEIGHT, colonistAssetsReady, drawColonist, walkFrame } from "./colonist.js";
import { stickyDirection } from "./colonist_motion_2d.js";

const UNIT = COLONIST_HEIGHT / CEL_HEIGHT;
const CEL_WIDTH = 112, CEL_BOTTOM = 10, CARD_HEIGHT = 150;
const RESOLUTION = 3;
const fieldCells = {
  tree: [15, 73, 505, 465],
  spearleaf: [545, 62, 984, 479],
  rocks: [1031, 146, 1505, 451],
  fern: [64, 567, 460, 956],
  grass: [534, 569, 980, 952],
  podbush: [1023, 581, 1498, 955],
};
const groveCells = {
  fanCap: [52, 22, 673, 704],
  spongeCap: [769, 263, 1345, 701],
  tallTree: [1514, 3, 2123, 708],
};

function canvasTexture(canvas) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

function card(width, height, map, bottom = 0) {
  const geometry = new THREE.PlaneGeometry(width, height);
  geometry.translate(0, height / 2 - bottom, 0);
  return new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ map, transparent: true, alphaTest: 0.22 }));
}

export class FieldArt {
  constructor(shadowMap) {
    this.maps = new Map();
    this.cards = new Set();
    this.shadowGeometry = new THREE.PlaneGeometry(1, 1);
    this.shadowMaterial = new THREE.MeshBasicMaterial({ map: shadowMap, transparent: true, depthWrite: false, opacity: 0.68 });
    this.tint = new THREE.Color();
    this.dayTint = new THREE.Color("#f1e7ce");
    this.nightTint = new THREE.Color("#888baf");
    this.loadAtlas("/art/illustrated-field-atlas.png", fieldCells);
    this.loadAtlas("/art/illustrated-grove-atlas.png", groveCells);
  }

  loadAtlas(src, cells) {
    const atlas = new Image(), frames = [];
    for (const [name, [left, top, right, bottom]] of Object.entries(cells)) {
      const canvas = document.createElement("canvas");
      canvas.width = right - left;
      canvas.height = bottom - top;
      const frame = { canvas, map: canvasTexture(canvas), left, top };
      this.maps.set(name, frame);
      frames.push(frame);
    }
    atlas.onload = () => {
      if (this.disposed) return;
      for (const frame of frames) {
        const { canvas, map, left, top } = frame;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        ctx.drawImage(atlas, left, top, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
        const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        frame.alpha = new Uint8Array(canvas.width * canvas.height);
        for (let i = 0; i < frame.alpha.length; i++) frame.alpha[i] = pixels[i * 4 + 3];
        map.needsUpdate = true;
      }
    };
    atlas.src = src;
  }

  make(name, height, flip = false) {
    const frame = this.maps.get(name);
    const { canvas, map } = frame;
    const width = height * canvas.width / canvas.height;
    const mesh = card(width, height, map);
    if (flip) {
      const uv = mesh.geometry.attributes.uv;
      for (let i = 0; i < uv.count; i++) uv.setX(i, 1 - uv.getX(i));
    }
    mesh.userData.containsInk = (uv) => {
      if (!uv || !frame.alpha) return false;
      const x = Math.min(canvas.width - 1, Math.floor(uv.x * canvas.width));
      const y = Math.min(canvas.height - 1, Math.floor((1 - uv.y) * canvas.height));
      return frame.alpha[y * canvas.width + x] > 66;
    };
    const group = new THREE.Group();
    group.add(mesh);
    if (["tree", "tallTree", "fanCap", "spongeCap", "rocks", "podbush"].includes(name)) {
      const shadow = new THREE.Mesh(this.shadowGeometry, this.shadowMaterial);
      shadow.rotation.x = -Math.PI / 2;
      shadow.position.y = 0.16;
      shadow.scale.set(width * (name === "tree" || name === "tallTree" ? 0.62 : 1.08), width * 0.41, 1);
      shadow.userData.noFade = true;
      group.add(shadow);
    }
    this.cards.add({ mesh, material: mesh.material });
    return group;
  }

  orient(yaw, light) {
    this.tint.copy(this.nightTint).lerp(this.dayTint, light);
    for (const { mesh } of this.cards) {
      mesh.rotation.y = yaw;
      mesh.material.color.copy(this.tint);
    }
  }

  clear() {
    for (const { mesh, material } of this.cards) {
      mesh.geometry.dispose();
      mesh.material.dispose();
      if (material !== mesh.material) material.dispose();
    }
    this.cards.clear();
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.shadowGeometry.dispose();
    this.shadowMaterial.dispose();
    for (const { map } of this.maps.values()) map.dispose();
  }
}

export class IllustratedColonist {
  constructor(shadowMap) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = CEL_WIDTH * RESOLUTION;
    this.canvas.height = CARD_HEIGHT * RESOLUTION;
    this.ctx = this.canvas.getContext("2d");
    this.map = canvasTexture(this.canvas);
    this.cel = card(CEL_WIDTH * UNIT, CARD_HEIGHT * UNIT, this.map, CEL_BOTTOM * UNIT);
    this.shadow = new THREE.Mesh(new THREE.PlaneGeometry(41, 27), new THREE.MeshBasicMaterial({
      map: shadowMap, transparent: true, depthWrite: false,
    }));
    this.shadow.position.y = 0.22;
    this.shadow.rotation.x = -Math.PI / 2;
    this.root = new THREE.Group();
    this.root.add(this.shadow, this.cel);
    this.yaw = 0;
    this.hand = new THREE.Vector3();
    this.dayColor = new THREE.Color("#f5ecda");
  }

  update(data, yaw, pitch, light) {
    this.root.position.set(data.x, 0, data.y);
    const turn = (data.yaw ?? this.yaw) - this.yaw;
    this.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * 0.26;
    this.cel.rotation.y = yaw;
    this.cel.material.color.copy(light).multiply(this.dayColor);

    const rel = Math.atan2(Math.sin(this.yaw - yaw), Math.cos(this.yaw - yaw));
    const qAngle = Math.round(rel * 36) / 36;
    // the painted view (front-left, front-right, back-left, back-right) only changes once the facing
    // is clearly past the line between two views, so walking up or down the screen doesn't flicker
    this.quad = stickyDirection(qAngle, this.quad);
    const isRunning = !!(data.moving && data.slow === false);
    const qPhase = data.moving ? Math.round(((data.phase || 0) % (Math.PI * 2)) * 24) / 24 : null;
    const frame = walkFrame(data.phase);
    const qTime = data.act
      ? Math.floor((data.time || 0) * 14) / 14
      : data.moving
        ? Math.floor((data.time || 0) * 12) / 12
        : Math.floor((data.time || 0) * 8) / 8;

    const dx = data.reach ? data.reach.x - data.x : 0;
    const dz = data.reach ? data.reach.y - data.y : 0;
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const reach = data.reach ? [
      Math.round((dx * cos - dz * sin) / UNIT),
      Math.round(((dx * sin + dz * cos) * Math.tan(pitch) - data.reach.h) / UNIT),
    ] : null;
    const look = JSON.stringify(data.look || {});
    const key = JSON.stringify([colonistAssetsReady(), look, data.moving ? qPhase : null, isRunning, qAngle, this.quad, data.act, qTime, reach]);
    if (key !== this.key) {
      this.key = key;
      const ctx = this.ctx;
      ctx.setTransform(RESOLUTION, 0, 0, RESOLUTION, this.canvas.width / 2, this.canvas.height - CEL_BOTTOM * RESOLUTION);
      ctx.clearRect(-CEL_WIDTH / 2, CEL_BOTTOM - CARD_HEIGHT, CEL_WIDTH, CARD_HEIGHT);
      this.grip = drawColonist(ctx, data.look, {
        moving: data.moving,
        slow: data.slow !== false,
        running: isRunning,
        phase: qPhase ?? undefined,
        frame,
        angle: qAngle,
        quad: this.quad,
        act: data.act,
        time: qTime,
        reach,
      });
      this.map.needsUpdate = true;
    }
    const [x, y] = this.grip;
    this.hand.set(data.x + x * UNIT * cos + 0.45 * sin, -y * UNIT, data.y - x * UNIT * sin + 0.45 * cos);
  }

  dispose() {
    this.root.removeFromParent();
    for (const part of [this.cel, this.shadow]) {
      part.geometry.dispose();
      part.material.dispose();
    }
    this.map.dispose();
  }
}

export function illustratedShadow() {
  const size = 64, pixels = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const d = Math.min(1, Math.hypot(x - 31.5, y - 31.5) / 31.5);
    pixels.set([38, 36, 32, Math.round(103 * (1 - d) ** 1.5)], (y * size + x) * 4);
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.needsUpdate = true;
  return map;
}
