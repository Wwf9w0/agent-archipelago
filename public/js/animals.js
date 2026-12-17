// Alçak poligonlu, el yapımı hayvanlar. Her biri ilkel geometrilerden kurulur, dışarıdan dosya gerekmez.
// Kurallar: hayvan +z yönüne bakar, ayakları y=0'dadır, boyu ~1 birimdir.
import * as THREE from 'three';
import { TIME } from './env.js';

/** Gün saatine göre değişen kenar ışığı; tüm sahne malzemeleri paylaşır. */
export const RIM = { color: { value: new THREE.Color(0xffffff) }, strength: { value: 0.3 } };

/** Malzemeye kenar ışığı ve (isteğe bağlı) rüzgâr salınımı ekler. */
export function stylize(m, { wind = false, rim = true } = {}) {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uRimC = RIM.color;
    sh.uniforms.uRimS = RIM.strength;
    sh.uniforms.uTime = TIME;
    if (rim) {
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uRimC; uniform float uRimS;')
        .replace('#include <opaque_fragment>', 'outgoingLight += uRimC * uRimS * pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);\n#include <opaque_fragment>');
    }
    if (wind) {
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 wpw = modelMatrix * vec4(transformed, 1.0);
          float sw = sin(uTime * 1.3 + wpw.x * 0.25 + wpw.z * 0.2) * 0.6 + sin(uTime * 2.4 + wpw.x * 0.7) * 0.25;
          float amt = max(wpw.y - 0.5, 0.0) * 0.04;
          transformed += inverse(mat3(modelMatrix)) * vec3(sw * amt, 0.0, sw * amt * 0.6);`);
    }
  };
  m.customProgramCacheKey = () => `st${rim ? 'r' : ''}${wind ? 'w' : ''}`;
  return m;
}

export const SPECIES = ['fox', 'panda', 'octopus', 'owl', 'turtle', 'penguin', 'lion', 'frog', 'koala', 'tiger', 'rabbit', 'raccoon', 'whale', 'hedgehog', 'bee', 'butterfly'];
export const EMOJI = {
  fox: '🦊', panda: '🐼', octopus: '🐙', owl: '🦉', turtle: '🐢', penguin: '🐧', lion: '🦁', frog: '🐸',
  koala: '🐨', tiger: '🐯', rabbit: '🐰', raccoon: '🦝', whale: '🐳', hedgehog: '🦔', bee: '🐝', butterfly: '🦋',
};
export const SPECIES_TR = {
  fox: 'Tilki', panda: 'Panda', octopus: 'Ahtapot', owl: 'Baykuş', turtle: 'Kaplumbağa', penguin: 'Penguen', lion: 'Aslan', frog: 'Kurbağa',
  koala: 'Koala', tiger: 'Kaplan', rabbit: 'Tavşan', raccoon: 'Rakun', whale: 'Balina', hedgehog: 'Kirpi', bee: 'Arı', butterfly: 'Kelebek',
};

const PI = Math.PI;
const G = {
  sph: new THREE.SphereGeometry(1, 14, 10),
  lo: new THREE.SphereGeometry(1, 8, 6),
  box: new THREE.BoxGeometry(1, 1, 1),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 10),
  cone: new THREE.ConeGeometry(1, 1, 8),
  ico: new THREE.IcosahedronGeometry(1, 0),
  ico1: new THREE.IcosahedronGeometry(1, 1),
  dome: new THREE.SphereGeometry(1, 12, 6, 0, PI * 2, 0, PI / 2),
  torus: new THREE.TorusGeometry(1, 0.28, 6, 18),
  arc: new THREE.TorusGeometry(1, 0.1, 5, 14, PI),
  band: new THREE.CylinderGeometry(0.11, 0.095, 0.09, 10, 1, true),
  ring: new THREE.TorusGeometry(1, 0.12, 6, 20),
};

const mats = new Map();
export function mat(color, o = {}) {
  const k = `${color}|${JSON.stringify(o)}`;
  let m = mats.get(k);
  if (!m) {
    const { wind, ...rest } = o;
    m = stylize(new THREE.MeshStandardMaterial({ color, roughness: 0.72, metalness: 0, flatShading: true, ...rest }), { wind });
    mats.set(k, m);
  }
  return m;
}
const EYE = new THREE.MeshStandardMaterial({ color: 0x14141a, roughness: 0.18 });
const SHINE = new THREE.MeshBasicMaterial({ color: 0xffffff });
const BLUSH = new THREE.MeshBasicMaterial({ color: 0xff8fa3, transparent: true, opacity: 0.55, depthWrite: false });
const WING = new THREE.MeshStandardMaterial({ color: 0xeaf6ff, transparent: true, opacity: 0.55, roughness: 0.1, side: THREE.DoubleSide, depthWrite: false });

function part(parent, g, color, p = [0, 0, 0], s = 1, r) {
  const mesh = new THREE.Mesh(g, color && color.isMaterial ? color : mat(color));
  mesh.position.set(p[0], p[1], p[2]);
  if (typeof s === 'number') mesh.scale.setScalar(s); else mesh.scale.set(s[0], s[1], s[2]);
  if (r) mesh.rotation.set(r[0], r[1], r[2]);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}
function grp(parent, p = [0, 0, 0], r) {
  const g = new THREE.Group();
  g.position.set(p[0], p[1], p[2]);
  if (r) g.rotation.set(r[0], r[1], r[2]);
  parent.add(g);
  return g;
}
function eyes(m, parent, x, y, z, r = 0.042, yaw = 0.3) {
  for (const sx of [-1, 1]) {
    const g = grp(parent, [sx * x, y, z], [0, sx * yaw, 0]);
    part(g, G.sph, EYE, [0, 0, 0], [r, r * 1.18, r * 0.75]);
    part(g, G.lo, SHINE, [r * 0.35, r * 0.45, r * 0.6], r * 0.32).castShadow = false;
    m.eyes.push(g);
  }
}
function blush(parent, x, y, z, s = 0.05, yaw = 0.5) {
  for (const sx of [-1, 1]) part(parent, G.lo, BLUSH, [sx * x, y, z], [s, s * 0.6, s * 0.3], [0, sx * yaw, 0]).castShadow = false;
}
function leg(m, parent, x, y, z, len, r, color, paw = color) {
  const g = grp(parent, [x, y, z]);
  part(g, G.cyl, color, [0, -len / 2, 0], [r, len, r]);
  part(g, G.lo, paw, [0, -len, 0.02], [r * 1.25, r * 0.8, r * 1.45]);
  m.legs.push(g);
  return g;
}
function arm(m, parent, x, y, z, len, r, color, side) {
  const g = grp(parent, [x, y, z], [0, 0, side * 0.18]);
  part(g, G.sph, color, [0, -len / 2, 0], [r, len / 2 + r * 0.3, r]);
  g.userData.side = side;
  g.userData.base = side * 0.18;
  m.arms.push(g);
  return g;
}
function head(m, p) { const h = grp(m.rig, p); m.head = h; return h; }
function tail(m, parent, p, lift) { const t = grp(parent, p, [lift, 0, 0]); m.tails.push(t); return t; }

/* ---------------- türler ---------------- */
const BUILD = {
  fox(m) {
    const F = 0xe8772e, W = 0xfff3e4, D = 0x2e211b;
    part(m.rig, G.sph, F, [0, 0.42, 0], [0.3, 0.27, 0.38]);
    part(m.rig, G.sph, W, [0, 0.39, 0.14], [0.2, 0.2, 0.25]);
    for (const [x, z] of [[-0.15, 0.17], [0.15, 0.17], [-0.15, -0.17], [0.15, -0.17]]) leg(m, m.rig, x, 0.27, z, 0.22, 0.06, D);
    const h = head(m, [0, 0.8, 0.24]);
    part(h, G.sph, F, [0, 0, 0], [0.3, 0.26, 0.27]);
    part(h, G.sph, W, [-0.13, -0.08, 0.1], [0.14, 0.11, 0.13]);
    part(h, G.sph, W, [0.13, -0.08, 0.1], [0.14, 0.11, 0.13]);
    part(h, G.cone, W, [0, -0.07, 0.3], [0.09, 0.2, 0.08], [PI / 2, 0, 0]);
    part(h, G.sph, D, [0, -0.06, 0.4], [0.035, 0.03, 0.03]);
    for (const sx of [-1, 1]) {
      const e = grp(h, [sx * 0.15, 0.19, -0.02], [0, 0, -sx * 0.28]);
      part(e, G.cone, F, [0, 0.11, 0], [0.1, 0.24, 0.06]);
      part(e, G.cone, D, [0, 0.2, 0.01], [0.05, 0.09, 0.035]);
      m.ears.push(e);
    }
    eyes(m, h, 0.11, 0.04, 0.23, 0.04);
    const t = tail(m, m.rig, [0, 0.47, -0.34], 0.75);
    part(t, G.sph, F, [0, 0, -0.26], [0.13, 0.13, 0.3]);
    part(t, G.sph, W, [0, 0, -0.53], [0.1, 0.1, 0.12]);
    m.height = 1.22; m.hat = { parent: h, p: [0, 0.22, 0.03] }; m.neck = { y: 0.6, z: 0.18, rad: 0.19, tilt: -0.5 };
  },

  panda(m) {
    const W = 0xf7f7f2, K = 0x26262b;
    part(m.rig, G.sph, W, [0, 0.42, 0], [0.33, 0.36, 0.3]);
    part(m.rig, G.sph, K, [0, 0.56, -0.02], [0.34, 0.13, 0.3]);
    leg(m, m.rig, -0.16, 0.16, 0.06, 0.1, 0.09, K);
    leg(m, m.rig, 0.16, 0.16, 0.06, 0.1, 0.09, K);
    arm(m, m.rig, -0.29, 0.6, 0.06, 0.26, 0.085, K, -1);
    arm(m, m.rig, 0.29, 0.6, 0.06, 0.26, 0.085, K, 1);
    const h = head(m, [0, 0.95, 0.03]);
    part(h, G.sph, W, [0, 0, 0], [0.34, 0.3, 0.3]);
    for (const sx of [-1, 1]) {
      const e = grp(h, [sx * 0.23, 0.22, -0.02]);
      part(e, G.sph, K, [0, 0, 0], [0.1, 0.1, 0.07]);
      m.ears.push(e);
      part(h, G.sph, K, [sx * 0.12, 0.01, 0.24], [0.085, 0.115, 0.05], [0, sx * 0.3, sx * 0.55]);
    }
    part(h, G.sph, W, [0, -0.1, 0.25], [0.12, 0.08, 0.08]);
    part(h, G.sph, K, [0, -0.06, 0.32], [0.04, 0.03, 0.03]);
    eyes(m, h, 0.12, 0.02, 0.285, 0.033, 0.25);
    blush(h, 0.2, -0.09, 0.22, 0.05, 0.6);
    m.height = 1.3; m.hat = { parent: h, p: [0, 0.27, 0.02] }; m.neck = { y: 0.71, z: 0.02, rad: 0.25 };
  },

  octopus(m) {
    const P = 0x9b5de5, L = 0xc9a7f5;
    const h = head(m, [0, 0.6, 0]);
    part(h, G.sph, P, [0, 0.06, -0.03], [0.36, 0.4, 0.36]);
    part(h, G.lo, L, [0.14, 0.3, -0.12], 0.05);
    part(h, G.lo, L, [-0.1, 0.36, -0.06], 0.04);
    part(h, G.lo, L, [0.02, 0.22, -0.3], 0.05);
    eyes(m, h, 0.13, 0.02, 0.3, 0.06, 0.28);
    part(h, G.arc, 0x3b1d5e, [0, -0.11, 0.33], [0.05, 0.05, 0.05], [0, 0, PI]);
    blush(h, 0.22, -0.08, 0.26, 0.05, 0.6);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * PI * 2 + PI / 8;
      const base = grp(m.rig, [Math.sin(a) * 0.2, 0.32, Math.cos(a) * 0.2], [0, a, 0]);
      const piv = grp(base, [0, 0, 0]);
      part(piv, G.sph, P, [0, -0.06, 0.1], [0.09, 0.08, 0.12]);
      part(piv, G.sph, P, [0, -0.15, 0.2], [0.07, 0.06, 0.1]);
      part(piv, G.sph, L, [0, -0.2, 0.29], [0.05, 0.04, 0.07]);
      piv.userData.i = i;
      m.tentacles.push(piv);
    }
    m.height = 1.08; m.hat = { parent: h, p: [0, 0.44, -0.02] }; m.neck = null;
  },

  owl(m) {
    const B = 0x8b5e3c, C = 0xf1dec0, O = 0xf59e0b;
    part(m.rig, G.sph, B, [0, 0.5, 0], [0.34, 0.44, 0.31]);
    part(m.rig, G.sph, C, [0, 0.43, 0.12], [0.24, 0.3, 0.22]);
    for (let i = 0; i < 3; i++) part(m.rig, G.cone, 0xd6bd96, [0, 0.52 - i * 0.1, 0.33], [0.03, 0.04, 0.02], [PI, 0, 0]);
    for (const sx of [-1, 1]) {
      const w = grp(m.rig, [sx * 0.32, 0.62, -0.02]);
      part(w, G.sph, 0x6e4529, [0, -0.15, 0], [0.08, 0.24, 0.17], [0, 0, sx * 0.15]);
      w.userData.side = sx;
      m.wings.push(w);
    }
    leg(m, m.rig, -0.11, 0.07, 0.06, 0.05, 0.04, O);
    leg(m, m.rig, 0.11, 0.07, 0.06, 0.05, 0.04, O);
    const h = head(m, [0, 0.74, 0.02]);
    part(h, G.sph, B, [0, 0.05, -0.03], [0.3, 0.24, 0.27]);
    for (const sx of [-1, 1]) {
      part(h, G.sph, 0xf6e7c8, [sx * 0.12, 0, 0.2], [0.12, 0.12, 0.06]);
      const e = grp(h, [sx * 0.2, 0.22, 0], [0, 0, -sx * 0.4]);
      part(e, G.cone, B, [0, 0.06, 0], [0.06, 0.15, 0.05]);
      m.ears.push(e);
      const eg = grp(h, [sx * 0.12, 0, 0.255]);
      part(eg, G.sph, mat(0xf4b400, { roughness: 0.3 }), [0, 0, 0], [0.07, 0.07, 0.03]);
      part(eg, G.sph, EYE, [0, 0, 0.015], [0.045, 0.045, 0.03]);
      part(eg, G.lo, SHINE, [0.018, 0.02, 0.04], 0.014).castShadow = false;
      m.eyes.push(eg);
    }
    part(h, G.cone, O, [0, -0.07, 0.27], [0.04, 0.09, 0.04], [PI * 0.85, 0, 0]);
    m.height = 1.12; m.hat = { parent: h, p: [0, 0.27, -0.02] }; m.neck = null;
  },

  turtle(m) {
    const S = 0x4c9a5b, L = 0x6dbe7a, K = 0x9bcb7a, Y = 0xe9d8a6;
    part(m.rig, G.dome, S, [0, 0.2, 0], [0.44, 0.36, 0.48]);
    part(m.rig, G.cyl, Y, [0, 0.19, 0], [0.43, 0.06, 0.47]);
    part(m.rig, G.ico, L, [0, 0.55, 0], [0.13, 0.04, 0.13]);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      part(m.rig, G.ico, L, [Math.sin(a) * 0.25, 0.45, Math.cos(a) * 0.28], [0.1, 0.035, 0.1], [0.5 * Math.cos(a), 0, -0.5 * Math.sin(a)]);
    }
    for (const [x, z] of [[-0.3, 0.26], [0.3, 0.26], [-0.3, -0.24], [0.3, -0.24]]) leg(m, m.rig, x, 0.17, z, 0.12, 0.08, K);
    const h = head(m, [0, 0.36, 0.5]);
    part(h, G.sph, K, [0, 0, 0], [0.17, 0.15, 0.18]);
    eyes(m, h, 0.08, 0.04, 0.14, 0.032, 0.4);
    blush(h, 0.11, -0.04, 0.12, 0.035, 0.7);
    const t = tail(m, m.rig, [0, 0.2, -0.46], 0.3);
    part(t, G.cone, K, [0, 0, -0.06], [0.05, 0.12, 0.05], [-PI / 2, 0, 0]);
    m.height = 0.75; m.size = 1.1; m.hat = { parent: h, p: [0, 0.14, -0.01], s: 0.8 }; m.neck = { y: 0.3, z: 0.4, rad: 0.13, tilt: -0.9 };
  },

  penguin(m) {
    const K = 0x22262e, W = 0xfaf9f6, O = 0xf59e0b;
    part(m.rig, G.sph, K, [0, 0.47, 0], [0.32, 0.42, 0.3]);
    part(m.rig, G.sph, W, [0, 0.43, 0.1], [0.25, 0.35, 0.24]);
    arm(m, m.rig, -0.3, 0.62, 0, 0.3, 0.06, K, -1);
    arm(m, m.rig, 0.3, 0.62, 0, 0.3, 0.06, K, 1);
    leg(m, m.rig, -0.12, 0.06, 0.1, 0.03, 0.05, O);
    leg(m, m.rig, 0.12, 0.06, 0.1, 0.03, 0.05, O);
    const h = head(m, [0, 0.86, 0.01]);
    part(h, G.sph, K, [0, 0, 0], [0.27, 0.25, 0.26]);
    part(h, G.sph, W, [0, -0.03, 0.1], [0.2, 0.18, 0.18]);
    eyes(m, h, 0.085, 0.02, 0.255, 0.034, 0.25);
    part(h, G.cone, O, [0, -0.06, 0.3], [0.05, 0.12, 0.045], [PI / 2, 0, 0]);
    blush(h, 0.15, -0.07, 0.22, 0.04, 0.6);
    m.height = 1.15; m.waddle = true; m.hat = { parent: h, p: [0, 0.23, 0.01] }; m.neck = { y: 0.67, z: 0.02, rad: 0.25 };
  },

  lion(m) {
    const T = 0xe3ac58, M = 0xa0522d, L = 0xf5deb3, D = 0x4a2c1d;
    part(m.rig, G.sph, T, [0, 0.43, 0], [0.31, 0.28, 0.4]);
    part(m.rig, G.sph, L, [0, 0.39, 0.12], [0.21, 0.21, 0.27]);
    for (const [x, z] of [[-0.16, 0.18], [0.16, 0.18], [-0.16, -0.18], [0.16, -0.18]]) leg(m, m.rig, x, 0.28, z, 0.22, 0.07, T, L);
    const h = head(m, [0, 0.82, 0.24]);
    part(h, G.ico1, M, [0, 0, -0.07], [0.42, 0.4, 0.26]);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * PI * 2;
      part(h, G.cone, 0xc0662e, [Math.sin(a) * 0.36, Math.cos(a) * 0.34, -0.1], [0.08, 0.16, 0.06], [0, 0, -a]);
    }
    part(h, G.sph, T, [0, 0, 0.05], [0.26, 0.24, 0.24]);
    part(h, G.sph, L, [0, -0.09, 0.24], [0.14, 0.09, 0.1]);
    part(h, G.sph, D, [0, -0.04, 0.32], [0.05, 0.035, 0.035]);
    for (const sx of [-1, 1]) { const e = grp(h, [sx * 0.19, 0.18, 0.02]); part(e, G.sph, T, [0, 0, 0], [0.07, 0.07, 0.05]); m.ears.push(e); }
    eyes(m, h, 0.1, 0.04, 0.26, 0.036);
    blush(h, 0.17, -0.07, 0.22, 0.045, 0.6);
    const t = tail(m, m.rig, [0, 0.48, -0.38], 0.35);
    part(t, G.cyl, T, [0, 0, -0.15], [0.03, 0.3, 0.03], [PI / 2, 0, 0]);
    const t2 = grp(t, [0, 0, -0.29], [1.1, 0, 0]);
    part(t2, G.cyl, T, [0, 0, -0.1], [0.028, 0.2, 0.028], [PI / 2, 0, 0]);
    part(t2, G.sph, M, [0, 0, -0.23], [0.07, 0.07, 0.09]);
    m.height = 1.25; m.hat = { parent: h, p: [0, 0.3, -0.02] }; m.neck = null;
  },

  frog(m) {
    const G1 = 0x6bbf59, L = 0xd9f2b4, D = 0x3f8a3a;
    part(m.rig, G.sph, G1, [0, 0.3, 0], [0.38, 0.27, 0.34]);
    part(m.rig, G.sph, L, [0, 0.25, 0.14], [0.28, 0.18, 0.22]);
    part(m.rig, G.lo, D, [0.15, 0.48, -0.1], 0.05);
    part(m.rig, G.lo, D, [-0.18, 0.44, -0.16], 0.04);
    for (const sx of [-1, 1]) {
      part(m.rig, G.sph, G1, [sx * 0.29, 0.14, -0.1], [0.13, 0.11, 0.2]);
      leg(m, m.rig, sx * 0.17, 0.14, 0.2, 0.08, 0.05, G1, L);
    }
    const h = head(m, [0, 0.44, 0.12]);
    for (const sx of [-1, 1]) {
      part(h, G.sph, G1, [sx * 0.16, 0.13, 0.03], [0.12, 0.11, 0.11]);
    }
    eyes(m, h, 0.16, 0.15, 0.12, 0.05, 0.25);
    part(h, G.arc, 0x2c5b2a, [0, -0.03, 0.2], [0.13, 0.1, 0.12], [-0.25, 0, PI]);
    blush(h, 0.25, -0.02, 0.22, 0.05, 0.7);
    m.height = 0.72; m.size = 1.12; m.hat = { parent: h, p: [0, 0.17, -0.06], s: 0.9 }; m.neck = null;
  },

  koala(m) {
    const Gr = 0x9aa3ad, W = 0xeef0f2, P = 0xf4c2c2, K = 0x2b2b30;
    part(m.rig, G.sph, Gr, [0, 0.42, 0], [0.31, 0.35, 0.29]);
    part(m.rig, G.sph, W, [0, 0.4, 0.12], [0.2, 0.25, 0.2]);
    leg(m, m.rig, -0.15, 0.15, 0.07, 0.1, 0.085, Gr);
    leg(m, m.rig, 0.15, 0.15, 0.07, 0.1, 0.085, Gr);
    arm(m, m.rig, -0.27, 0.6, 0.06, 0.24, 0.08, Gr, -1);
    arm(m, m.rig, 0.27, 0.6, 0.06, 0.24, 0.08, Gr, 1);
    const h = head(m, [0, 0.92, 0.03]);
    part(h, G.sph, Gr, [0, 0, 0], [0.32, 0.28, 0.28]);
    for (const sx of [-1, 1]) {
      const e = grp(h, [sx * 0.29, 0.13, -0.02], [0, 0, -sx * 0.2]);
      part(e, G.sph, Gr, [0, 0, 0], [0.16, 0.16, 0.08]);
      part(e, G.sph, P, [0, 0, 0.04], [0.1, 0.1, 0.04]);
      m.ears.push(e);
    }
    part(h, G.sph, K, [0, -0.04, 0.28], [0.075, 0.095, 0.06]);
    eyes(m, h, 0.13, 0.05, 0.24, 0.033, 0.35);
    blush(h, 0.18, -0.08, 0.22, 0.045, 0.6);
    m.height = 1.25; m.hat = { parent: h, p: [0, 0.25, 0] }; m.neck = { y: 0.7, z: 0.02, rad: 0.24 };
  },

  tiger(m) {
    const O = 0xf08a24, W = 0xfff5e8, K = 0x1f1a17;
    part(m.rig, G.sph, O, [0, 0.43, 0], [0.31, 0.28, 0.4]);
    part(m.rig, G.sph, W, [0, 0.38, 0.13], [0.2, 0.2, 0.26]);
    for (const z of [-0.2, -0.04, 0.12]) { const f = Math.sqrt(1 - (z / 0.4) ** 2); part(m.rig, G.arc, K, [0, 0.43, z], [0.315 * f, 0.29 * f, 0.6]); }
    for (const [x, z] of [[-0.16, 0.18], [0.16, 0.18], [-0.16, -0.18], [0.16, -0.18]]) leg(m, m.rig, x, 0.28, z, 0.22, 0.07, O, W);
    const h = head(m, [0, 0.82, 0.25]);
    part(h, G.sph, O, [0, 0, 0], [0.29, 0.26, 0.26]);
    part(h, G.sph, W, [-0.1, -0.09, 0.17], [0.12, 0.09, 0.1]);
    part(h, G.sph, W, [0.1, -0.09, 0.17], [0.12, 0.09, 0.1]);
    part(h, G.sph, 0xe56b8a, [0, -0.05, 0.26], [0.04, 0.03, 0.03]);
    for (const x of [-0.07, 0, 0.07]) part(h, G.box, K, [x, 0.2, 0.15], [0.025, 0.09, 0.03], [0.6, 0, x * 3]);
    for (const sx of [-1, 1]) {
      part(h, G.box, K, [sx * 0.27, 0.0, 0.05], [0.03, 0.03, 0.1], [0, sx * 0.4, sx * 0.4]);
      const e = grp(h, [sx * 0.19, 0.2, 0]);
      part(e, G.sph, O, [0, 0, 0], [0.08, 0.08, 0.05]);
      part(e, G.sph, K, [0, 0, -0.02], [0.06, 0.06, 0.04]);
      m.ears.push(e);
    }
    eyes(m, h, 0.1, 0.04, 0.23, 0.036);
    const t = tail(m, m.rig, [0, 0.48, -0.38], 0.6);
    part(t, G.cyl, O, [0, 0, -0.2], [0.04, 0.4, 0.04], [PI / 2, 0, 0]);
    part(t, G.cyl, K, [0, 0, -0.15], [0.045, 0.04, 0.045], [PI / 2, 0, 0]);
    part(t, G.cyl, K, [0, 0, -0.3], [0.045, 0.04, 0.045], [PI / 2, 0, 0]);
    part(t, G.sph, K, [0, 0, -0.41], 0.05);
    m.height = 1.18; m.hat = { parent: h, p: [0, 0.24, 0.01] }; m.neck = { y: 0.62, z: 0.18, rad: 0.19, tilt: -0.5 };
  },

  rabbit(m) {
    const W = 0xf5efe6, P = 0xf7b6c2, D = 0xd9cbb8;
    part(m.rig, G.sph, W, [0, 0.38, 0], [0.29, 0.32, 0.31]);
    part(m.rig, G.sph, 0xffffff, [0, 0.35, -0.3], 0.1);
    leg(m, m.rig, -0.13, 0.08, 0.08, 0.02, 0.07, D);
    leg(m, m.rig, 0.13, 0.08, 0.08, 0.02, 0.07, D);
    arm(m, m.rig, -0.22, 0.52, 0.12, 0.18, 0.06, W, -1);
    arm(m, m.rig, 0.22, 0.52, 0.12, 0.18, 0.06, W, 1);
    const h = head(m, [0, 0.78, 0.06]);
    part(h, G.sph, W, [0, 0, 0], [0.26, 0.24, 0.24]);
    for (const sx of [-1, 1]) {
      const e = grp(h, [sx * 0.09, 0.18, -0.03], [sx === 1 ? -0.5 : 0, 0, -sx * 0.14]);
      part(e, G.sph, W, [0, 0.25, 0], [0.07, 0.27, 0.045]);
      part(e, G.sph, P, [0, 0.24, 0.025], [0.04, 0.2, 0.02]);
      m.ears.push(e);
    }
    part(h, G.sph, P, [0, -0.04, 0.24], [0.035, 0.026, 0.025]);
    part(h, G.box, 0xffffff, [0, -0.11, 0.21], [0.05, 0.04, 0.015]);
    eyes(m, h, 0.1, 0.03, 0.2, 0.036, 0.35);
    blush(h, 0.15, -0.06, 0.18, 0.045, 0.6);
    m.height = 1.45; m.hat = { parent: h, p: [0, 0.21, 0.04] }; m.neck = { y: 0.6, z: 0.04, rad: 0.21 };
  },

  raccoon(m) {
    const Gr = 0x8e8e96, K = 0x2a2a30, W = 0xf2f2f2;
    part(m.rig, G.sph, Gr, [0, 0.42, 0], [0.3, 0.27, 0.38]);
    part(m.rig, G.sph, 0xc9c9cf, [0, 0.38, 0.13], [0.2, 0.19, 0.25]);
    for (const [x, z] of [[-0.15, 0.17], [0.15, 0.17], [-0.15, -0.17], [0.15, -0.17]]) leg(m, m.rig, x, 0.27, z, 0.22, 0.06, K);
    const h = head(m, [0, 0.8, 0.24]);
    part(h, G.sph, Gr, [0, 0, 0], [0.29, 0.25, 0.26]);
    part(h, G.sph, W, [0, -0.07, 0.17], [0.15, 0.11, 0.13]);
    part(h, G.sph, K, [0, 0.03, 0.17], [0.26, 0.075, 0.1]);
    part(h, G.sph, W, [-0.1, 0.11, 0.18], [0.07, 0.025, 0.05]);
    part(h, G.sph, W, [0.1, 0.11, 0.18], [0.07, 0.025, 0.05]);
    part(h, G.sph, K, [0, -0.04, 0.3], [0.04, 0.03, 0.03]);
    for (const sx of [-1, 1]) {
      const e = grp(h, [sx * 0.17, 0.19, -0.02], [0, 0, -sx * 0.3]);
      part(e, G.cone, Gr, [0, 0.07, 0], [0.08, 0.15, 0.05]);
      part(e, G.cone, W, [0, 0.06, 0.02], [0.045, 0.09, 0.02]);
      m.ears.push(e);
    }
    eyes(m, h, 0.1, 0.035, 0.245, 0.035);
    const t = tail(m, m.rig, [0, 0.47, -0.36], 0.7);
    for (let i = 0; i < 5; i++) part(t, G.sph, i % 2 ? K : Gr, [0, 0, -0.07 - i * 0.1], [0.11 - i * 0.008, 0.11 - i * 0.008, 0.07]);
    m.height = 1.15; m.hat = { parent: h, p: [0, 0.22, 0.02] }; m.neck = { y: 0.6, z: 0.18, rad: 0.19, tilt: -0.5 };
  },

  whale(m) {
    const B = 0x4a7bd0, W = 0xdde8f6, D = 0x355fa8;
    part(m.rig, G.sph, B, [0, 0.42, 0], [0.4, 0.37, 0.5]);
    part(m.rig, G.sph, W, [0, 0.32, 0.1], [0.31, 0.25, 0.42]);
    for (let i = 0; i < 4; i++) part(m.rig, G.box, 0xc4d5ee, [0, 0.13, 0.05 + i * 0.08], [0.24 - i * 0.03, 0.012, 0.02]);
    for (const sx of [-1, 1]) {
      const f = grp(m.rig, [sx * 0.37, 0.3, 0.1], [0, 0, sx * 0.6]);
      part(f, G.sph, D, [sx * 0.08, -0.03, 0], [0.13, 0.03, 0.08]);
      f.userData.side = sx;
      m.wings.push(f);
    }
    const t = tail(m, m.rig, [0, 0.5, -0.45], 0.5);
    part(t, G.sph, B, [0, 0, -0.1], [0.12, 0.1, 0.16]);
    part(t, G.sph, D, [-0.13, 0.02, -0.22], [0.15, 0.03, 0.08], [0, -0.5, 0]);
    part(t, G.sph, D, [0.13, 0.02, -0.22], [0.15, 0.03, 0.08], [0, 0.5, 0]);
    const h = head(m, [0, 0.55, 0.28]);
    eyes(m, h, 0.24, 0.0, 0.07, 0.038, 0.9);
    part(h, G.arc, 0x1e3a6e, [0, -0.1, 0.17], [0.08, 0.07, 0.08], [0, 0, PI]);
    blush(h, 0.27, -0.08, 0.04, 0.05, 1.0);
    part(m.rig, G.cyl, D, [0, 0.79, 0.06], [0.03, 0.03, 0.03]);
    m.height = 0.85; m.hat = { parent: m.rig, p: [0, 0.79, -0.05] }; m.neck = null; m.spout = [0, 0.82, 0.06];
  },

  hedgehog(m) {
    const B = 0x6b4a33, S = 0x4a3020, T = 0xe8c9a0, K = 0x1f1a17;
    part(m.rig, G.sph, B, [0, 0.33, -0.02], [0.35, 0.29, 0.38]);
    const n = 46;
    for (let i = 0; i < n; i++) {
      const y = 1 - (i / (n - 1)) * 1.6, r = Math.sqrt(Math.max(0, 1 - y * y)), a = i * 2.399963;
      const v = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
      if (v.z > 0.45 || v.y < -0.35) continue;
      const c = part(m.rig, G.cone, i % 3 ? S : 0x8a6446, [v.x * 0.37, 0.33 + v.y * 0.31, -0.02 + v.z * 0.4], [0.045, 0.16, 0.045]);
      c.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), v.normalize());
    }
    for (const [x, z] of [[-0.15, 0.15], [0.15, 0.15], [-0.15, -0.15], [0.15, -0.15]]) leg(m, m.rig, x, 0.1, z, 0.07, 0.05, T);
    const h = head(m, [0, 0.36, 0.27]);
    part(h, G.sph, T, [0, 0, 0], [0.2, 0.19, 0.18]);
    part(h, G.cone, T, [0, -0.04, 0.17], [0.09, 0.17, 0.08], [PI / 2, 0, 0]);
    part(h, G.sph, K, [0, -0.04, 0.26], 0.035);
    for (const sx of [-1, 1]) { const e = grp(h, [sx * 0.13, 0.14, -0.03]); part(e, G.sph, T, [0, 0, 0], [0.05, 0.05, 0.03]); m.ears.push(e); }
    eyes(m, h, 0.08, 0.05, 0.15, 0.03, 0.45);
    blush(h, 0.13, -0.03, 0.12, 0.035, 0.7);
    m.height = 0.85; m.size = 1.08; m.hat = { parent: m.rig, p: [0, 0.68, 0.05], s: 0.9 }; m.neck = null;
  },

  bee(m) {
    const Y = 0xffc83d, K = 0x26221e;
    part(m.rig, G.sph, Y, [0, 0.5, -0.05], [0.29, 0.27, 0.34]);
    for (const [z, s] of [[0.02, 0.98], [-0.17, 0.84]]) part(m.rig, G.ring, K, [0, 0.5, z], [0.29 * s, 0.27 * s, 0.7]);
    part(m.rig, G.cone, K, [0, 0.5, -0.42], [0.04, 0.1, 0.04], [-PI / 2, 0, 0]);
    for (const sx of [-1, 1]) {
      const w = grp(m.rig, [sx * 0.08, 0.74, -0.05]);
      part(w, G.sph, WING, [sx * 0.17, 0.02, 0], [0.18, 0.015, 0.11], [0, sx * 0.3, 0]).castShadow = false;
      part(w, G.sph, WING, [sx * 0.13, 0.0, -0.13], [0.11, 0.012, 0.07], [0, -sx * 0.4, 0]).castShadow = false;
      w.userData.side = sx;
      m.wings.push(w);
      leg(m, m.rig, sx * 0.1, 0.27, 0.02, 0.12, 0.018, K);
    }
    const h = head(m, [0, 0.58, 0.28]);
    part(h, G.sph, Y, [0, 0, 0], [0.21, 0.2, 0.18]);
    eyes(m, h, 0.08, 0.02, 0.15, 0.036, 0.35);
    blush(h, 0.13, -0.05, 0.13, 0.04, 0.7);
    for (const sx of [-1, 1]) {
      const e = grp(h, [sx * 0.07, 0.17, 0.02], [0.3, 0, -sx * 0.35]);
      part(e, G.cyl, K, [0, 0.08, 0], [0.012, 0.16, 0.012]);
      part(e, G.lo, K, [0, 0.17, 0], 0.03);
      m.ears.push(e);
    }
    m.height = 1.0; m.size = 1.1; m.flying = 0.75; m.hat = { parent: h, p: [0, 0.18, -0.02], s: 0.85 }; m.neck = null;
  },

  butterfly(m) {
    const K = 0x3b2f4a, P = 0xf472b6, O = 0xfdba74, V = 0x8b5cf6;
    part(m.rig, G.sph, K, [0, 0.5, -0.04], [0.07, 0.07, 0.3]);
    for (const sx of [-1, 1]) {
      const w = grp(m.rig, [sx * 0.04, 0.52, 0]);
      part(w, G.sph, mat(P, { side: THREE.DoubleSide }), [sx * 0.24, 0.0, 0.08], [0.24, 0.012, 0.18], [0, sx * 0.35, 0]);
      part(w, G.sph, mat(V, { side: THREE.DoubleSide }), [sx * 0.28, 0.008, 0.11], [0.08, 0.01, 0.06]);
      part(w, G.sph, mat(O, { side: THREE.DoubleSide }), [sx * 0.17, -0.005, -0.15], [0.15, 0.01, 0.12], [0, -sx * 0.4, 0]);
      part(w, G.lo, mat(0xffffff), [sx * 0.33, 0.012, 0.16], [0.03, 0.008, 0.03]);
      w.userData.side = sx;
      m.wings.push(w);
    }
    const h = head(m, [0, 0.54, 0.3]);
    part(h, G.sph, K, [0, 0, 0], 0.1);
    eyes(m, h, 0.05, 0.02, 0.075, 0.026, 0.5);
    for (const sx of [-1, 1]) {
      const e = grp(h, [sx * 0.04, 0.07, 0.02], [0.4, 0, -sx * 0.4]);
      part(e, G.cyl, K, [0, 0.11, 0], [0.01, 0.22, 0.01]);
      part(e, G.lo, P, [0, 0.23, 0], 0.025);
      m.ears.push(e);
    }
    m.height = 0.85; m.size = 1.45; m.flying = 0.7; m.hat = { parent: h, p: [0, 0.09, -0.01], s: 0.6 }; m.neck = null;
  },
};

/** Bir hayvan modeli kurar. Dönüş: { root, rig, head, legs, arms, ears, tails, wings, tentacles, eyes, height, flying, ... } */
export function buildAnimal(species) {
  const root = new THREE.Group();
  const base = new THREE.Group();
  const rig = new THREE.Group();
  root.add(base);
  base.add(rig);
  const m = { species, root, base, squash: 0, rig, head: null, legs: [], arms: [], ears: [], tails: [], wings: [], tentacles: [], eyes: [], height: 1, flying: 0, waddle: false, hat: null, neck: null, scarf: null, phase: 0, blinkAt: 1 + Math.random() * 3 };
  (BUILD[species] || BUILD.fox)(m);
  if (m.size) { base.scale.setScalar(m.size); m.height *= m.size; if (m.flying) m.flying *= m.size; }
  if (!m.head) m.head = grp(rig);
  for (const t of m.tails) t.userData.lift = t.rotation.x;
  for (const e of m.ears) e.userData.rz = e.rotation.z;
  return m;
}

/** Ana agent'a taç, alt agent'lara renkli fular. */
export function addAccessory(m, kind, color) {
  if (kind === 'crown' && m.hat) {
    const g = grp(m.hat.parent, m.hat.p);
    g.scale.setScalar(m.hat.s || 1);
    const gold = mat(0xffc83d, { metalness: 0.55, roughness: 0.3, emissive: 0x3a2500, side: THREE.DoubleSide });
    part(g, G.band, gold, [0, 0.045, 0]);
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * PI * 2;
      part(g, G.cone, gold, [Math.sin(a) * 0.1, 0.12, Math.cos(a) * 0.1], [0.03, 0.07, 0.03]);
      part(g, G.lo, gold, [Math.sin(a) * 0.1, 0.16, Math.cos(a) * 0.1], 0.016);
    }
    part(g, G.lo, mat(0xe11d48, { roughness: 0.2, emissive: 0x400010 }), [0, 0.05, 0.105], 0.024);
    m.crown = g;
  } else if (kind === 'scarf') {
    const c = mat(color);
    if (m.neck) {
      const g = grp(m.rig, [0, m.neck.y, m.neck.z], [m.neck.tilt || 0, 0, 0]);
      part(g, G.torus, c, [0, 0, 0], [m.neck.rad, m.neck.rad, m.neck.rad * 1.2], [PI / 2, 0, 0]);
      const tail = grp(g, [m.neck.rad * 0.55, 0, m.neck.rad * 0.8]);
      part(tail, G.box, c, [0, -0.08, 0], [0.07, 0.17, 0.025], [0, 0, 0.2]);
      m.scarf = tail;
    } else if (m.hat) {
      // boynu olmayanlara (ahtapot, baykuş, arı...) küçük bere
      const g = grp(m.hat.parent, m.hat.p);
      g.scale.setScalar(m.hat.s || 1);
      part(g, G.dome, c, [0, 0, 0], [0.15, 0.11, 0.15]);
      part(g, G.lo, mat(0xffffff), [0, 0.12, 0], 0.045);
      part(g, G.cyl, mat(0xffffff), [0, 0.005, 0], [0.152, 0.03, 0.152]);
      m.beanie = g;
    }
  }
}

/**
 * Modeli duruma göre canlandırır.
 * st: { T, dt, status, speed, dragged, airborne }
 */
export function animateModel(m, st) {
  const { T, dt, status } = st;
  const sp = Math.min((st.speed || 0) / 2, 1);
  m.phase += dt * (4 + sp * 10);
  const ph = m.phase;
  const rig = m.rig;
  const flying = !!m.flying;

  // bacaklar
  m.legs.forEach((g, i) => {
    const off = m.legs.length === 4 ? (i === 1 || i === 2 ? PI : 0) : (i % 2 ? PI : 0);
    let a = Math.sin(ph + off) * 0.65 * sp;
    if (st.dragged) a = Math.sin(T * 18 + i * 1.7) * 0.6;
    else if (flying) a = 0.25 + Math.sin(T * 3 + i) * 0.12;
    g.rotation.x = a;
  });

  // gövde: zıplama / paytak yürüyüş
  let by = Math.abs(Math.sin(ph)) * 0.06 * sp;
  let rz = m.waddle ? Math.sin(ph) * 0.14 * sp : 0;
  let sx = 1, sy = 1;
  if (status === 'idle') { const b = Math.sin(T * 1.6); sy = 0.93 + b * 0.02; sx = 1.03 - b * 0.01; }
  if (m.squash > 0.001) { sy *= 1 - m.squash * 0.35; sx *= 1 + m.squash * 0.22; m.squash *= Math.exp(-dt * 9); }
  if (st.vy) { const k = Math.min(Math.abs(st.vy) * 0.035, 0.18); sy *= 1 + k; sx *= 1 - k * 0.5; }
  else if (status === 'done') by += Math.max(0, Math.sin(T * 2.4)) * 0.035;
  if (flying) by += Math.sin(T * 2.2) * 0.06;
  rig.position.set(status === 'error' ? Math.sin(T * 42) * 0.025 : 0, by, 0);
  rig.rotation.z = rz;
  rig.scale.set(sx, sy, sx);

  // baş
  const h = m.head;
  if (h) {
    let hx = 0, hz = 0, hy = 0;
    if (status === 'thinking') { hz = Math.sin(T * 1.3) * 0.2; hx = -0.15; }
    else if (status === 'idle') hx = 0.32;
    else if (status === 'error') hz = Math.sin(T * 22) * 0.07;
    else if (status === 'waiting') { hx = -0.12; hz = Math.sin(T * 3) * 0.08; }
    else if (status === 'working') { hx = 0.08 + Math.sin(ph * 2) * 0.03; hy = Math.sin(T * 0.9) * 0.15; }
    h.rotation.x += (hx - h.rotation.x) * Math.min(1, dt * 6);
    h.rotation.z += (hz - h.rotation.z) * Math.min(1, dt * 6);
    h.rotation.y += (hy - h.rotation.y) * Math.min(1, dt * 4);
  }

  // kollar
  m.arms.forEach((g, i) => {
    const s = g.userData.side;
    let z = g.userData.base + Math.sin(ph + i * PI) * 0.25 * sp;
    let x = Math.sin(ph + i * PI) * 0.4 * sp;
    if (status === 'waiting' && s === 1) { z = 2.5 + Math.sin(T * 9) * 0.35; x = 0; }
    if (status === 'done') { z = s * (0.35 + Math.max(0, Math.sin(T * 2.4)) * 0.5); }
    if (st.dragged) { z = s * (2 + Math.sin(T * 14 + i) * 0.5); x = 0; }
    g.rotation.z += (z - g.rotation.z) * Math.min(1, dt * 10);
    g.rotation.x += (x - g.rotation.x) * Math.min(1, dt * 10);
  });

  // kanatlar / yüzgeçler
  m.wings.forEach((g) => {
    const s = g.userData.side;
    let a;
    if (m.species === 'bee') a = Math.sin(T * 38) * 0.7;
    else if (m.species === 'butterfly') a = 0.55 + Math.sin(T * (status === 'idle' ? 2 : 9)) * 0.55;
    else if (m.species === 'owl') a = status === 'waiting' || st.dragged ? 0.4 + Math.sin(T * 14) * 0.5 : 0.05 + Math.sin(T * 1.5) * 0.04;
    else a = Math.sin(T * 3 + s) * 0.25 + (status === 'waiting' ? Math.sin(T * 9) * 0.4 : 0);
    g.rotation.z = s * a;
  });

  // kuyruk ve kulak
  const wag = status === 'working' || status === 'done' ? 11 : status === 'idle' ? 1.2 : 3.5;
  m.tails.forEach((t) => { t.rotation.y = Math.sin(T * wag) * (status === 'idle' ? 0.1 : 0.35); t.rotation.x = t.userData.lift + (status === 'idle' ? -0.4 : 0); });
  const twitch = Math.sin(T * 0.7) > 0.96 ? Math.sin(T * 40) * 0.15 : 0;
  m.ears.forEach((e, i) => { e.rotation.z = e.userData.rz + (i % 2 ? twitch : -twitch) + (status === 'idle' ? (i % 2 ? -0.15 : 0.15) : 0); });

  // ahtapot kolları
  m.tentacles.forEach((p) => { p.rotation.x = Math.sin(T * (2.5 + sp * 6) + p.userData.i) * (0.22 + sp * 0.2) + (st.dragged ? 0.6 : 0); });

  // fular
  if (m.scarf) m.scarf.rotation.x = Math.sin(T * 5) * 0.15 - sp * 0.5;

  // gözler: kırpma, uyku, mutluluk
  if (T > m.blinkAt) m.blinkAt = T + 2.5 + Math.random() * 3.5;
  const blinking = m.blinkAt - T < 0.12;
  let ey = 1;
  if (status === 'idle') ey = 0.12;
  else if (status === 'done') ey = 0.55;
  else if (blinking) ey = 0.15;
  if (st.dragged) ey = 1.3;
  for (const e of m.eyes) e.scale.y += (ey - e.scale.y) * Math.min(1, dt * 18);
}

/** Model kaynaklarını sahneden ayırır (geometri ve malzemeler paylaşımlı, silinmez). */
export function detach(m) { m.root.removeFromParent(); }
