import * as THREE from "../vendor/three.min.js";

/** An elliptical cloth section keyed by height, with a small asymmetric fold. */
export function garmentSection(profile, y) {
  const hi = profile.findIndex((ring) => ring[0] >= y);
  if (hi === -1) return profile.at(-1).slice(1);
  if (hi === 0) return profile[0].slice(1);
  const a = profile[hi - 1], b = profile[hi];
  const t = (y - a[0]) / (b[0] - a[0]);
  return a.slice(1).map((value, i) => THREE.MathUtils.lerp(value, b[i + 1], t));
}

export function garmentFront(profile, x, y) {
  const [width, depth, center] = garmentSection(profile, y);
  const u = Math.min(1, Math.abs(x) / Math.max(0.01, width));
  return center + depth * Math.sqrt(1 - u * u);
}

export function garmentGeometry(profile, bend) {
  const sides = 28, bottom = profile[0][0], height = profile.at(-1)[0] - bottom;
  const positions = [], uvs = [], indices = [], joints = [], weights = [];
  const rings = [...new Set([...profile.map(([y]) => y), ...Array.from({ length: Math.ceil(height) }, (_, j) => bottom + j)])]
    .sort((a, b) => a - b);
  for (const [j, y] of rings.entries()) {
    const [width, depth, center, folds] = garmentSection(profile, y);
    const upper = bend === undefined ? 1 : THREE.MathUtils.smoothstep(y, -bend - 3.15, -bend + 2.65);
    for (let i = 0; i <= sides; i++) {
      // Put the UV seam at the back, leaving the front panel and knee continuous.
      const a = Math.PI + i / sides * Math.PI * 2;
      const sx = Math.sin(a), cz = Math.cos(a);
      const drape = folds * (0.55 * Math.sin(a * 3 + y * 0.38) + 0.45 * Math.cos(a * 6 - y * 0.49));
      positions.push(sx * (width + drape), y, center + cz * (depth + drape * 0.74));
      uvs.push(i / sides, (y - bottom) / height);
      if (bend !== undefined) { joints.push(0, 1, 0, 0); weights.push(upper, 1 - upper, 0, 0); }
      if (j && i < sides) {
        const prev = (j - 1) * (sides + 1) + i, next = prev + sides + 1;
        indices.push(prev, prev + 1, next, prev + 1, next + 1, next);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (bend !== undefined) {
    geo.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(joints, 4));
    geo.setAttribute("skinWeight", new THREE.Float32BufferAttribute(weights, 4));
  }
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const normals = geo.attributes.normal, seam = new THREE.Vector3();
  for (let j = 0; j < rings.length; j++) {
    const a = j * (sides + 1), b = a + sides;
    seam.fromBufferAttribute(normals, a).add(new THREE.Vector3().fromBufferAttribute(normals, b)).normalize();
    normals.setXYZ(a, seam.x, seam.y, seam.z); normals.setXYZ(b, seam.x, seam.y, seam.z);
  }
  return geo;
}

export function dressedLimb(name, profile, bend) {
  const mount = new THREE.Group();
  const upper = new THREE.Bone(), lower = new THREE.Bone();
  lower.position.y = -bend;
  upper.add(lower);
  const clothing = new THREE.SkinnedMesh(garmentGeometry(profile, bend));
  clothing.name = name;
  clothing.castShadow = clothing.receiveShadow = true;
  clothing.frustumCulled = false;
  mount.add(upper, clothing);
  mount.updateMatrixWorld(true);
  clothing.bind(new THREE.Skeleton([upper, lower]));
  return { mount, upper, lower, clothing };
}
