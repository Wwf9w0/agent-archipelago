// Grass blades that sway in the wind and part for animals walking through (one draw call per island).
import * as THREE from 'three';
import { TIME } from './env.js';

export const MAX_PUSH = 48;
export const PUSH = { value: Array.from({ length: MAX_PUSH }, () => new THREE.Vector4()) };

const blade = (() => {
  const g = new THREE.BufferGeometry();
  const L = [[0.05, 0], [0.042, 0.35], [0.028, 0.7]];
  const pos = [], col = [];
  for (const [w, y] of L) { const z = y * y * 0.18; pos.push(-w, y, z, w, y, z); const c = 0.78 + y * 0.28; col.push(c, c, c, c, c, c); }
  pos.push(0, 1, 0.18); col.push(1.08, 1.08, 1.08);
  const idx = [0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6];
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(0).flatMap(() => [0, 1, 0]), 3));
  g.setIndex(idx);
  return g;
})();

const material = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.9 });
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = TIME;
    sh.uniforms.uPush = PUSH;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>\nuniform float uTime;\nuniform vec4 uPush[${MAX_PUSH}];`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        mat4 mi = modelMatrix * instanceMatrix;
        vec3 root = (mi * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float hh = position.y * position.y;
        float wv = sin(uTime * 1.7 + root.x * 0.32 + root.z * 0.21) * 0.6 + sin(uTime * 3.3 + root.x * 1.1 - root.z * 0.8) * 0.22;
        vec3 bend = vec3(wv * 0.07, 0.0, wv * 0.04);
        for (int i = 0; i < ${MAX_PUSH}; i++) {
          vec4 P = uPush[i];
          if (P.w <= 0.0) continue;
          vec2 d = root.xz - P.xy;
          float dl = length(d);
          float k = 1.0 - smoothstep(P.w * 0.35, P.w, dl);
          bend.xz += (d / max(dl, 1e-3)) * k * 0.2;
          bend.y -= k * 0.1;
        }
        transformed += inverse(mat3(mi)) * (bend * hh);`);
  };
  m.customProgramCacheKey = () => 'grass';
  return m;
})();

/** Grass for one island. No blade is placed where skip(x, z) returns true. */
export function makeGrass(R, rnd, skip, density = 1) {
  const n = Math.floor(Math.PI * R * R * 13 * density);
  const mesh = new THREE.InstancedMesh(blade, material, n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  const c = new THREE.Color();
  let k = 0;
  for (let i = 0; i < n * 1.4 && k < n; i++) {
    const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (R - 0.2);
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (skip(x, z)) continue;
    p.set(x, 0, z);
    q.setFromAxisAngle(up, rnd() * Math.PI * 2);
    const h = 0.07 + rnd() * rnd() * 0.12; // ankle-high on the animals so it never hides them
    s.set(0.7 + rnd() * 0.5, h, 1);
    m.compose(p, q, s);
    mesh.setMatrixAt(k, m);
    c.setHSL(0.26 + rnd() * 0.04, 0.3 + rnd() * 0.08, 0.6 + rnd() * 0.06); // calm, low contrast so the animals stand out
    if (rnd() < 0.02) c.setHSL(0.15, 0.4, 0.55);
    mesh.setColorAt(k, c);
    k++;
  }
  mesh.count = k;
  mesh.instanceMatrix.needsUpdate = true;
  if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  return mesh;
}
