// Environment: day cycle, sky dome, water, clouds, seagulls.
import * as THREE from 'three';
import { mergeGeometries } from '/vendor/addons/utils/BufferGeometryUtils.js';

const PI = Math.PI;
export const TIME = { value: 0 };            // shared clock for all shaders
export const WATER_Y = -0.34;

/* ---------------- day cycle ---------------- */
// Hour -> palette. Colours are blended in linear space.
const NIGHT = { top: 0x040816, mid: 0x0b1634, hor: 0x1f2f5c, fog: 0x18264f, sun: 0xb4c4ff, sunI: 1.45, hemiS: 0x8f9fdc, hemiG: 0x2c3a30, hemiI: 1.4, deep: 0x06213d, shallow: 0x1d6f82, foam: 0x9fb8e0, rim: 0x9fb8ff, rimI: 0.7, night: 1, warm: -0.1, exp: 1.1 };
const KEYS = [
  [0, NIGHT],
  [4.9, NIGHT],
  [6.1, { top: 0x2b3d78, mid: 0x7a6a9a, hor: 0xffa47a, fog: 0xe0a08c, sun: 0xffa66b, sunI: 1.7, hemiS: 0xffc9a8, hemiG: 0x3d4a3a, hemiI: 0.95, deep: 0x1d4f7a, shallow: 0x4fb3b8, foam: 0xffe6d6, rim: 0xffb38a, rimI: 0.55, night: 0.35, warm: 0.22, exp: 1.0 }],
  [7.7, { top: 0x3f8fe8, mid: 0x8cc4f5, hor: 0xd9ecff, fog: 0xcfe4f7, sun: 0xfff0d8, sunI: 2.9, hemiS: 0xe3f0ff, hemiG: 0x5f7f45, hemiI: 1.15, deep: 0x26698c, shallow: 0x67b5aa, foam: 0xffffff, rim: 0xffffff, rimI: 0.5, night: 0, warm: 0.03, exp: 0.92 }],
  [12.5, { top: 0x2f86ea, mid: 0x7dbcf5, hor: 0xd6ecff, fog: 0xcde6fa, sun: 0xffffff, sunI: 3.1, hemiS: 0xe6f2ff, hemiG: 0x5f7f45, hemiI: 1.2, deep: 0x23648a, shallow: 0x62b4a9, foam: 0xffffff, rim: 0xffffff, rimI: 0.5, night: 0, warm: 0, exp: 0.9 }],
  [16.8, { top: 0x3a84dc, mid: 0x9cc2ea, hor: 0xffe2b8, fog: 0xf0dcc4, sun: 0xffd29a, sunI: 2.8, hemiS: 0xffe8cc, hemiG: 0x5f7a45, hemiI: 1.1, deep: 0x255e80, shallow: 0x68ada2, foam: 0xfffaf0, rim: 0xffe2b8, rimI: 0.55, night: 0, warm: 0.1, exp: 0.92 }],
  [18.6, { top: 0x24376e, mid: 0xb86a7c, hor: 0xff8f55, fog: 0xe0906e, sun: 0xffa066, sunI: 2.3, hemiS: 0xffcfb0, hemiG: 0x5c5a42, hemiI: 1.2, deep: 0x24486e, shallow: 0x5a9aa8, foam: 0xffd9c4, rim: 0xffa66b, rimI: 0.6, night: 0.12, warm: 0.24, exp: 1.0 }],
  [19.8, { top: 0x0d1736, mid: 0x3c3a6e, hor: 0x8a5a7a, fog: 0x3d3b63, sun: 0x9a8cff, sunI: 1.15, hemiS: 0x8a88c8, hemiG: 0x232a2a, hemiI: 0.9, deep: 0x0e2f52, shallow: 0x2a6f84, foam: 0xc4c8f0, rim: 0x9aa8ff, rimI: 0.5, night: 0.7, warm: 0, exp: 1.0 }],
  [21.2, NIGHT],
  [24, NIGHT],
];
const COLOR_KEYS = ['top', 'mid', 'hor', 'fog', 'sun', 'hemiS', 'hemiG', 'deep', 'shallow', 'foam', 'rim'];
const C = (h) => new THREE.Color(h);

export function phaseName(h) {
  if (h < 5 || h >= 21) return { icon: '🌙', id: 'night' };
  if (h < 7.2) return { icon: '🌅', id: 'dawn' };
  if (h < 11) return { icon: '🌤️', id: 'morning' };
  if (h < 15.5) return { icon: '☀️', id: 'noon' };
  if (h < 18) return { icon: '🌇', id: 'afternoon' };
  if (h < 19.6) return { icon: '🌆', id: 'sunset' };
  return { icon: '🌌', id: 'dusk' };
}

export class TimeOfDay {
  constructor() {
    this.mode = 'auto';      // auto | day | sunset | night
    this.hour = this.realHour();
    this.p = {};
    for (const k of COLOR_KEYS) this.p[k] = new THREE.Color();
    this.sunDir = new THREE.Vector3();
    this.moonDir = new THREE.Vector3();
    this.lightDir = new THREE.Vector3();
    this.compute();
  }
  realHour() { const d = new Date(); return d.getHours() + d.getMinutes() / 60 + d.getSeconds() / 3600; }
  target() { return this.mode === 'day' ? 12.8 : this.mode === 'sunset' ? 18.55 : this.mode === 'night' ? 23.2 : this.realHour(); }
  update(dt) {
    const t = this.target();
    let d = ((t - this.hour) % 24 + 24) % 24;       // always moves forward
    if (d > 12 && this.mode === 'auto') d -= 24;     // in real-time mode, rewinding is allowed too
    if (Math.abs(d) < 0.002) return false;
    const step = Math.sign(d) * Math.min(Math.abs(d), Math.max(0.02, Math.abs(d) * 1.8) * dt * 2.2);
    this.hour = ((this.hour + step) % 24 + 24) % 24;
    this.compute();
    return true;
  }
  compute() {
    const h = this.hour;
    let i = 0;
    while (i < KEYS.length - 2 && KEYS[i + 1][0] <= h) i++;
    const [h0, a] = KEYS[i], [h1, b] = KEYS[i + 1];
    let t = (h - h0) / (h1 - h0 || 1);
    t = t * t * (3 - 2 * t);
    for (const k of COLOR_KEYS) this.p[k].copy(C(a[k])).lerp(C(b[k]), t);
    for (const k of ['sunI', 'hemiI', 'rimI', 'night', 'warm', 'exp']) this.p[k] = a[k] + (b[k] - a[k]) * t;
    const ang = ((h - 6) / 12) * PI;
    this.sunDir.set(Math.cos(ang), Math.sin(ang) * 0.88 + 0.04, 0.42).normalize();
    this.moonDir.set(Math.cos(ang + PI), Math.sin(ang + PI) * 0.88 + 0.04, 0.42).normalize();
    const day = THREE.MathUtils.smoothstep(this.sunDir.y, -0.08, 0.12);
    this.day = day;
    this.lightDir.copy(this.moonDir).lerp(this.sunDir, day);
    this.lightDir.y = Math.max(this.lightDir.y, 0.42);
    this.lightDir.normalize();
  }
}

/* ---------------- sky dome ---------------- */
export function makeSky() {
  const u = {
    uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uMoonDir: { value: new THREE.Vector3() },
    uNight: { value: 0 }, uSunVis: { value: 1 }, uTime: TIME,
  };
  const m = new THREE.ShaderMaterial({
    uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: `varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position.z = gl_Position.w; }`,
    fragmentShader: `
      uniform vec3 uTop, uMid, uHor, uSunDir, uSunCol, uMoonDir; uniform float uNight, uSunVis, uTime;
      varying vec3 vDir;
      float hash(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      void main(){
        vec3 d = normalize(vDir);
        float y = d.y;
        vec3 col = mix(uHor, uMid, smoothstep(0.0, 0.22, y));
        col = mix(col, uTop, smoothstep(0.16, 0.85, y));
        col = mix(col, uHor * 0.85, smoothstep(0.0, -0.2, y));
        float sd = max(dot(d, uSunDir), 0.0);
        col += uSunCol * (pow(sd, 2400.0) * 30.0 + pow(sd, 120.0) * 0.7 + pow(sd, 7.0) * 0.22) * uSunVis;
        float md = dot(d, uMoonDir);
        float moon = smoothstep(0.99935, 0.99962, md);
        float crescent = smoothstep(0.99935, 0.99962, dot(d, normalize(uMoonDir + vec3(0.012, 0.01, 0.0))));
        col += vec3(2.4, 2.4, 2.7) * moon * (1.0 - crescent * 0.85) * uNight + vec3(0.45, 0.55, 0.95) * pow(max(md, 0.0), 260.0) * 0.5 * uNight;
        vec3 p = d * 230.0; vec3 c = floor(p); float h = hash(c);
        if (h > 0.982) {
          vec3 sp = c + vec3(hash(c + 1.3), hash(c + 2.7), hash(c + 5.1));
          float s = 1.0 - smoothstep(0.0, 0.2, length(p - sp));
          float tw = 0.55 + 0.45 * sin(uTime * (1.3 + h * 3.0) + h * 90.0);
          col += vec3(s * tw * (h > 0.996 ? 4.0 : 1.6)) * uNight * smoothstep(0.03, 0.3, y);
        }
        // northern lights: a quiet surprise at night
        float au = sin(d.x * 6.0 + uTime * 0.07) * 0.5 + sin(d.x * 13.0 - uTime * 0.11 + d.z * 4.0) * 0.25;
        float band = smoothstep(0.08, 0.22, y + au * 0.06) * (1.0 - smoothstep(0.22, 0.48, y + au * 0.08)) * smoothstep(0.1, -0.6, d.z);
        col += vec3(0.1, 0.9, 0.55) * band * 0.22 * uNight * (0.6 + 0.4 * sin(uTime * 0.3 + d.x * 3.0));
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(800, 32, 16), m);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return { mesh, u };
}

/* ---------------- water ---------------- */
export const MAX_ISLES = 24;
export function makeWater() {
  const isles = Array.from({ length: MAX_ISLES }, () => new THREE.Vector4());
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uDeep: { value: new THREE.Color() }, uShallow: { value: new THREE.Color() }, uFoam: { value: new THREE.Color() },
    uSkyTop: { value: new THREE.Color() }, uSkyHor: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3() }, uSunCol: { value: new THREE.Color() }, uSunI: { value: 1 },
    uIslN: { value: 0 }, uIsl: { value: isles },
  }]);
  uniforms.uTime = TIME;
  uniforms.uIsl.value = isles;
  const mat = new THREE.ShaderMaterial({
    uniforms, fog: true,
    vertexShader: `
      uniform float uTime;
      varying vec3 vW;
      #include <fog_pars_vertex>
      void main(){
        vec4 w = modelMatrix * vec4(position, 1.0);
        w.y += sin(dot(w.xz, vec2(0.8, 0.6)) * 0.33 + uTime * 1.1) * 0.09 + sin(dot(w.xz, vec2(-0.5, 0.85)) * 0.41 + uTime * 0.9) * 0.08;
        vW = w.xyz;
        vec4 mvPosition = viewMatrix * w;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec3 uDeep, uShallow, uFoam, uSkyTop, uSkyHor, uSunDir, uSunCol;
      uniform float uTime, uSunI;
      uniform int uIslN;
      uniform vec4 uIsl[${MAX_ISLES}];
      varying vec3 vW;
      #include <fog_pars_fragment>
      float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
      vec2 wgrad(vec2 p, vec2 dir, float f, float a, float s){ return dir * a * f * cos(dot(p, dir) * f + uTime * s); }
      void main(){
        vec2 p = vW.xz;
        float dmin = 1e4;
        for (int i = 0; i < ${MAX_ISLES}; i++) {
          if (i >= uIslN) break;
          vec4 I = uIsl[i];
          vec2 r = p - I.xy;
          float a = atan(r.y, r.x);
          float ph2 = fract(I.w * 7.13) * 10.0;
          float f = 1.0 + 0.045 * sin(a * 5.0 + I.w) + 0.03 * sin(a * 11.0 + ph2);
          dmin = min(dmin, length(r) - I.z * f);
        }
        vec2 g = wgrad(p, vec2(0.8, 0.6), 0.33, 0.09, 1.1) + wgrad(p, vec2(-0.5, 0.85), 0.41, 0.08, 0.9)
               + wgrad(p, vec2(0.95, -0.3), 0.8, 0.035, 1.7) + wgrad(p, vec2(0.2, 1.0), 1.3, 0.02, 2.3);
        vec2 q = p * 1.6 + vec2(uTime * 0.32, uTime * 0.21);
        float n1 = noise(q), n2 = noise(q * 2.3 - uTime * 0.4);
        vec3 N = normalize(vec3(-g.x + (n1 - 0.5) * 0.28, 1.0, -g.y + (n2 - 0.5) * 0.28));
        vec3 V = normalize(cameraPosition - vW);
        float shallow = exp(-max(dmin, 0.0) * 0.3);
        vec3 col = mix(uDeep, uShallow, shallow);
        // sandy shimmer in the shallows (caustics)
        float ca = noise(p * 2.2 + uTime * 0.5) * noise(p * 3.1 - uTime * 0.37);
        col += uShallow * smoothstep(0.25, 0.6, ca) * shallow * 0.45;
        col *= 0.62 + 0.38 * max(dot(N, uSunDir), 0.0);
        float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
        col = mix(col, mix(uSkyHor, uSkyTop, 0.3), fres * 0.6);
        vec3 H = normalize(uSunDir + V);
        float nh = max(dot(N, H), 0.0);
        col += uSunCol * pow(nh, 260.0) * uSunI * 2.6;
        float sp = step(0.9, noise(p * 7.0 + uTime * vec2(0.7, -0.45))) * pow(nh, 30.0);
        col += uSunCol * sp * uSunI * 1.4;
        // shore foam + wave rings lapping at the shore
        float edge = dmin + (n1 - 0.5) * 0.45;
        float band = 1.0 - smoothstep(-0.1, 0.75, edge);
        float rings = smoothstep(0.82, 1.0, sin(edge * 4.5 - uTime * 1.5 + n2 * 2.5) * 0.5 + 0.5) * (1.0 - smoothstep(0.4, 3.2, edge));
        float foam = clamp(band * 0.95 + rings * 0.6, 0.0, 1.0) * smoothstep(-1.2, -0.4, dmin);
        col = mix(col, uFoam, foam);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const geo = new THREE.PlaneGeometry(1000, 1000, 160, 160);
  geo.rotateX(-PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = WATER_Y;
  mesh.frustumCulled = false;
  return { mesh, u: mat.uniforms, isles };
}

/* ---------------- clouds ---------------- */
export class Clouds {
  constructor(scene, count = 16) {
    this.scene = scene;
    this.list = [];
    const variants = [];
    for (let v = 0; v < 4; v++) {
      const parts = [];
      const n = 5 + v * 2;
      for (let i = 0; i < n; i++) {
        const g = new THREE.IcosahedronGeometry(1, 1);
        const s = 0.9 + Math.random() * 0.9;
        g.scale(s * 1.2, s * 0.85, s);
        g.translate((i - n / 2) * 0.95 + Math.random() * 0.4, Math.random() * 0.5 - (Math.abs(i - n / 2) * 0.15), Math.random() * 1.2 - 0.6);
        parts.push(g);
      }
      const merged = mergeGeometries(parts);
      merged.computeVertexNormals();
      variants.push(merged);
    }
    for (let i = 0; i < count; i++) {
      const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true, transparent: true, opacity: 1, emissive: 0x000000 });
      const mesh = new THREE.Mesh(variants[i % variants.length], m);
      mesh.castShadow = true;
      const s = 1.2 + Math.random() * 1.6;
      mesh.scale.set(s, s * 0.8, s);
      mesh.userData = { x: (Math.random() - 0.5) * 320, z: (Math.random() - 0.5) * 320, y: 16 + Math.random() * 14, sp: 0.6 + Math.random() * 0.8 };
      mesh.rotation.y = Math.random() * PI;
      scene.add(mesh);
      this.list.push(mesh);
    }
  }
  update(dt, center, camPos, tod, target, avoid = []) {
    const tint = tod.p.hor.clone().lerp(new THREE.Color(0xffffff), 0.55);
    const seg = target ? new THREE.Line3(camPos, target) : null;
    const q = new THREE.Vector3();
    for (const c of this.list) {
      const u = c.userData;
      u.x += dt * u.sp * 1.1; u.z += dt * u.sp * 0.45;
      if (u.x > 160) u.x -= 320;
      if (u.z > 160) u.z -= 320;
      c.position.set(center.x + u.x, u.y, center.z + u.z);
      const d = c.position.distanceTo(camPos);
      let o = THREE.MathUtils.smoothstep(d, 10, 34) * (0.95 - tod.p.night * 0.4);
      // a cloud covering the focus point fades out so the focus is never hidden
      if (seg) { seg.closestPointToPoint(c.position, true, q); o *= 0.12 + 0.88 * THREE.MathUtils.smoothstep(q.distanceTo(c.position), 6, 16 + c.scale.x * 2); }
      // fade out while passing over islands so islands and characters stay visible
      for (const a of avoid) { const dx = c.position.x - a.x, dz = c.position.z - a.z; o *= 0.08 + 0.92 * THREE.MathUtils.smoothstep(Math.sqrt(dx * dx + dz * dz) - a.r, 2, 14); }
      c.material.opacity = o;
      c.visible = c.material.opacity > 0.02;
      c.material.color.copy(tint);
      c.material.emissive.copy(tod.p.hor).multiplyScalar(0.18 * (1 - tod.p.night * 0.7));
    }
  }
}

/* ---------------- seagulls ---------------- */
export class Birds {
  constructor(scene, count = 7) {
    this.list = [];
    const wingGeo = new THREE.BufferGeometry();
    wingGeo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.12, 0, 0, -0.12, 0.75, 0.02, -0.05], 3));
    wingGeo.computeVertexNormals();
    const wm = new THREE.MeshStandardMaterial({ color: 0xf8fafc, side: THREE.DoubleSide, roughness: 0.8, flatShading: true, transparent: true });
    const bm = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.8, flatShading: true, transparent: true });
    this.mats = [wm, bm];
    for (let i = 0; i < count; i++) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.5, 5), bm);
      body.rotation.x = PI / 2;
      const L = new THREE.Mesh(wingGeo, wm), R = new THREE.Mesh(wingGeo, wm);
      R.scale.x = -1;
      g.add(body, L, R);
      g.castShadow = false;
      g.userData = { L, R, a: Math.random() * PI * 2, r: 9 + Math.random() * 9, h: 7 + Math.random() * 6, sp: 0.18 + Math.random() * 0.14, ph: Math.random() * 10, isle: i };
      g.scale.setScalar(1.3);
      scene.add(g);
      this.list.push(g);
    }
  }
  update(dt, T, centers, tod) {
    const vis = 1 - THREE.MathUtils.smoothstep(tod.p.night, 0.3, 0.7);
    this.mats.forEach((m) => { m.opacity = vis; });
    for (const b of this.list) {
      const u = b.userData;
      b.visible = vis > 0.02 && centers.length > 0;
      if (!b.visible) continue;
      const c = centers[u.isle % centers.length];
      u.a += dt * u.sp;
      const x = c.x + Math.cos(u.a) * u.r, z = c.z + Math.sin(u.a) * u.r;
      const y = u.h + Math.sin(T * 0.5 + u.ph) * 0.8;
      b.position.set(x, y, z);
      b.rotation.set(0, -u.a, Math.sin(T * 0.7 + u.ph) * 0.25 - 0.3);
      const glide = Math.sin(T * 0.4 + u.ph) > 0.3;
      const f = glide ? 0.12 : Math.sin(T * 9 + u.ph) * 0.6;
      u.L.rotation.z = f; u.R.rotation.z = -f;
    }
  }
}
