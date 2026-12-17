// Takımada: her proje bir ada, her agent bir hayvan. three.js ile çizilir, Rapier ile fizik.
import * as THREE from 'three';
import { OrbitControls } from '/vendor/OrbitControls.js';
import { CSS2DRenderer, CSS2DObject } from '/vendor/CSS2DRenderer.js';
import * as RAPIER from '/vendor/rapier.js';
import { buildAnimal, addAccessory, animateModel, mat, RIM } from './animals.js';
import { TIME, WATER_Y, MAX_ISLES, TimeOfDay, makeSky, makeWater, Clouds, Birds } from './env.js';
import { Post, QUALITY } from './post.js';
import { makeGrass, PUSH, MAX_PUSH } from './grass.js';

export const STATUS_HEX = { working: 0xf59e0b, thinking: 0x818cf8, waiting: 0xf472b6, idle: 0x64748b, done: 0x34d399, error: 0xef4444 };
const ACCENTS = [0x60a5fa, 0xf87171, 0x34d399, 0xfbbf24, 0xa78bfa, 0xf472b6, 0x2dd4bf, 0xfb923c];
const SLOT = 34;
const SAND_Y = -0.22;
const BALL_R = 0.38;
const STEP = 1 / 60;
const STALE_MS = 120000;
const PI = Math.PI;
const hot = (hex, k) => new THREE.Color(hex).multiplyScalar(k); // bloom için 1'in üstünde parlaklık

export function hash(s) { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const easeBack = (t) => { const c = 1.4; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
const damp = (a, b, k, dt) => a + (b - a) * (1 - Math.exp(-k * dt));

// Altıgen ızgara üzerinde ada yerleri, merkezden dışa doğru.
const SLOTS = (() => {
  const out = [];
  for (let q = -6; q <= 6; q++) for (let r = -6; r <= 6; r++) {
    if (Math.abs(-q - r) > 6) continue;
    out.push([SLOT * (q + r / 2), SLOT * (r * Math.sqrt(3) / 2)]);
  }
  out.sort((a, b) => (a[0] ** 2 + a[1] ** 2) - (b[0] ** 2 + b[1] ** 2) || Math.atan2(a[1], a[0]) - Math.atan2(b[1], b[0]));
  return out;
})();

/* ---------------- dokular ---------------- */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const softTex = canvasTex(64, 64, (g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.4, 'rgba(255,255,255,.6)'); r.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = r; g.fillRect(0, 0, w, w);
});
const blobTex = canvasTex(64, 64, (g, w) => {
  const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  r.addColorStop(0, 'rgba(0,0,0,.75)'); r.addColorStop(0.55, 'rgba(0,0,0,.35)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, w, w);
});
const zTex = canvasTex(64, 64, (g) => { g.fillStyle = '#fff'; g.font = 'bold 46px ui-rounded, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('z', 32, 34); });
const beamTex = canvasTex(4, 128, (g, w, h) => {
  const l = g.createLinearGradient(0, 0, 0, h);
  l.addColorStop(0, 'rgba(255,255,255,0)'); l.addColorStop(0.7, 'rgba(255,255,255,.35)'); l.addColorStop(1, 'rgba(255,255,255,.9)');
  g.fillStyle = l; g.fillRect(0, 0, w, h);
});

const TOOL_STYLE = {
  Bash: { bg: '#1e293b', fg: '#4ade80', glyph: '>_' },
  Read: { bg: '#2563eb', glyph: '📖' },
  Edit: { bg: '#ea580c', glyph: '✏️' }, MultiEdit: { bg: '#ea580c', glyph: '✏️' }, NotebookEdit: { bg: '#ea580c', glyph: '📓' },
  Write: { bg: '#d97706', glyph: '📝' },
  Grep: { bg: '#7c3aed', glyph: '🔍' }, Glob: { bg: '#9333ea', glyph: '🗂️' },
  WebFetch: { bg: '#0d9488', glyph: '🌐' }, WebSearch: { bg: '#0891b2', glyph: '🔎' },
  Task: { bg: '#db2777', glyph: '🐾' }, Agent: { bg: '#db2777', glyph: '🐾' },
  TodoWrite: { bg: '#16a34a', glyph: '☑️' },
  '': { bg: '#a16207', glyph: '⚙️' },
};
const toolMats = new Map();
export function toolStyle(tool) { return TOOL_STYLE[tool || ''] || { bg: `hsl(${hash(tool) % 360} 55% 42%)`, fg: '#fff', glyph: String(tool).replace(/^mcp__/, '').slice(0, 2) }; }
function toolMaterial(tool) {
  const k = tool || '';
  if (toolMats.has(k)) return toolMats.get(k);
  const st = toolStyle(k);
  const tex = canvasTex(128, 128, (g) => {
    const grd = g.createLinearGradient(0, 0, 128, 128);
    grd.addColorStop(0, st.bg); grd.addColorStop(1, '#00000055');
    g.fillStyle = st.bg; g.fillRect(0, 0, 128, 128);
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    g.strokeStyle = 'rgba(255,255,255,.45)'; g.lineWidth = 7; g.strokeRect(7, 7, 114, 114);
    g.fillStyle = st.fg || '#fff';
    g.font = `bold ${st.glyph.length > 2 ? 40 : 62}px ui-monospace, "Apple Color Emoji", "Segoe UI Emoji", sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(st.glyph, 64, 68);
  });
  tex.anisotropy = 4;
  const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 });
  toolMats.set(k, m);
  return m;
}

/* ---------------- parçacıklar (kozmetik) ---------------- */
class Puffs {
  constructor(scene) { this.scene = scene; this.list = []; }
  spawn(pos, { color = 0xffffff, size = 0.4, vel = [0, 1, 0], life = 1, grow = 1.5, opacity = 0.8, gravity = 0, blend } = {}) {
    if (this.list.length > 600) return;
    const m = new THREE.SpriteMaterial({ map: softTex, color, transparent: true, opacity, depthWrite: false, blending: blend || THREE.NormalBlending });
    const s = new THREE.Sprite(m);
    s.position.copy(pos);
    s.scale.setScalar(size);
    s.layers.set(1);
    this.scene.add(s);
    this.list.push({ s, v: new THREE.Vector3(...vel), life, age: 0, size, grow, opacity, gravity });
  }
  update(dt) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) { this.scene.remove(p.s); p.s.material.dispose(); this.list.splice(i, 1); continue; }
      p.v.y -= p.gravity * dt;
      p.s.position.addScaledVector(p.v, dt);
      p.s.scale.setScalar(p.size * (1 + (p.grow - 1) * k));
      p.s.material.opacity = p.opacity * (1 - k) * Math.min(1, k * 8);
    }
  }
}

/* ---------------- durum efektleri ---------------- */
function makeFx() {
  const g = new THREE.Group();
  const cube = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), toolMaterial(''));
  g.add(cube);
  const orbs = new THREE.Group();
  for (let i = 0; i < 3; i++) orbs.add(new THREE.Mesh(new THREE.SphereGeometry(0.06 + i * 0.015, 12, 8), new THREE.MeshBasicMaterial({ color: hot(0xc7d2fe, 2.6) })));
  g.add(orbs);
  const bang = new THREE.Group();
  const bangMat = new THREE.MeshBasicMaterial({ color: hot(STATUS_HEX.waiting, 2.4) });
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.045, 0.32, 10), bangMat); bar.position.y = 0.12;
  const dot = new THREE.Mesh(new THREE.SphereGeometry(0.06, 12, 8), bangMat); dot.position.y = -0.13;
  bang.add(bar, dot);
  g.add(bang);
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.08 : 0.19, a = (i / 10) * PI * 2 + PI / 2; const x = Math.cos(a) * r, y = Math.sin(a) * r; i ? shape.lineTo(x, y) : shape.moveTo(x, y); }
  const star = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1 }), new THREE.MeshStandardMaterial({ color: 0xffd23f, emissive: 0xffb000, emissiveIntensity: 1.4, metalness: 0.4, roughness: 0.35 }));
  star.geometry.center();
  g.add(star);
  const zzz = new THREE.Group();
  for (let i = 0; i < 3; i++) zzz.add(new THREE.Sprite(new THREE.SpriteMaterial({ map: zTex, color: 0xdbeafe, transparent: true, depthWrite: false })));
  g.add(zzz);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.32, 9, 16, 1, true), new THREE.MeshBasicMaterial({ map: beamTex, color: STATUS_HEX.waiting, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
  g.traverse((o) => o.layers.set(1));
  beam.layers.set(1);
  return { g, cube, orbs, bang, bangMat, star, zzz, beam, tool: null };
}

/* ---------------- agent ---------------- */
class AgentView {
  constructor(W, island, a, species, isRoot) {
    this.W = W; this.island = island; this.sid = island.sid; this.aid = a.id; this.key = `${island.sid}/${a.id}`;
    this.a = a; this.species = species; this.isRoot = isRoot;
    this.home = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.nextWander = 0; this.nextHop = 0; this.face = 0; this.thrown = 0; this.spin = 0; this.splashT = 0;
    this.dragged = false; this.reportT = 0; this.prevVy = 0;
    this.bubble = { text: '', shown: 0, until: 0, kind: '', persist: false };
    this.buildModel();
    const ringMat = new THREE.MeshBasicMaterial({ color: STATUS_HEX.idle, transparent: true, opacity: 0.85, depthWrite: false });
    this.ring = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.56, 40), ringMat);
    this.ring.rotation.x = -PI / 2;
    this.ring.layers.set(1);
    this.blob = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: 0.7 }));
    this.blob.rotation.x = -PI / 2;
    this.blob.layers.set(1);
    this.selRing = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.74, 48, 1, 0, PI * 1.6), new THREE.MeshBasicMaterial({ color: hot(0xffffff, 1.6), transparent: true, opacity: 0.95, depthWrite: false }));
    this.selRing.rotation.x = -PI / 2;
    this.selRing.visible = false;
    this.selRing.layers.set(1);
    W.scene.add(this.ring, this.blob, this.selRing);
    // etiket + konuşma balonu
    const root = document.createElement('div');
    root.className = 'alabel';
    root.innerHTML = '<div class="bubble" hidden><span class="bt"></span></div><div class="tag"><span class="tag-dot"></span><b></b><span class="tag-tool"></span></div>';
    const tag = root.querySelector('.tag');
    tag.addEventListener('pointerdown', (e) => e.stopPropagation());
    tag.addEventListener('click', (e) => { e.stopPropagation(); W.opts.onPickAgent?.(this.sid, this.aid); });
    tag.addEventListener('pointerenter', () => W.setHover(this.key, 'label'));
    tag.addEventListener('pointerleave', () => W.setHover(null));
    this.labelEl = root; this.tagEl = tag; this.tagName = tag.querySelector('b'); this.tagTool = tag.querySelector('.tag-tool');
    this.bubbleEl = root.querySelector('.bubble'); this.bubbleText = root.querySelector('.bt');
    this.label = new CSS2DObject(root);
    this.label.center.set(0.5, 1);
    this.label.layers.set(1);
    W.scene.add(this.label);
    this.body = null;
  }

  buildModel() {
    if (this.model) this.model.root.removeFromParent();
    const m = buildAnimal(this.species);
    addAccessory(m, this.isRoot ? 'crown' : 'scarf', ACCENTS[hash(this.aid) % ACCENTS.length]);
    m.root.traverse((o) => { o.userData.key = this.key; });
    this.model = m;
    this.W.scene.add(m.root);
    if (!this.fx) this.fx = makeFx();
    this.W.scene.add(this.fx.g, this.fx.beam);
    if (this.body) m.root.position.copy(this.body.translation()).y -= BALL_R;
  }

  spawnBody(drop) {
    const W = this.W;
    const p = this.home.clone();
    p.y = BALL_R + (this.model.flying || 0) + (drop ? 7 + Math.random() * 4 : 0);
    if (this.body) W.world.removeRigidBody(this.body);
    const bd = RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y, p.z).lockRotations().setLinearDamping(0.3).setCcdEnabled(true);
    this.body = W.world.createRigidBody(bd);
    W.world.createCollider(RAPIER.ColliderDesc.ball(BALL_R).setFriction(0.5).setRestitution(0.25).setDensity(1), this.body);
    if (this.model.flying) { this.body.setGravityScale(0, true); this.body.setLinearDamping(1.2); }
    this.model.root.position.set(p.x, p.y - BALL_R, p.z);
    this.face = Math.atan2(-this.home.x + this.island.center.x, -this.home.z + this.island.center.z);
  }

  setHome(v, first) {
    this.home.copy(v);
    this.target.copy(v);
    if (first) this.spawnBody(true);
  }

  say(text, kind = 'msg', persist = false) {
    const t = String(text || '').replace(/\s+/g, ' ').trim();
    if (!t) return;
    this.bubble = { text: t.length > 110 ? `${t.slice(0, 108)}…` : t, shown: 0, until: this.W.T + Math.min(9, 3.5 + t.length / 22), kind, persist, drawn: -1 };
    this.bubbleEl.className = `bubble k-${kind}`;
  }

  dispose() {
    const W = this.W;
    this.model.root.removeFromParent();
    W.scene.remove(this.ring, this.blob, this.selRing, this.label, this.fx.g, this.fx.beam);
    this.labelEl.remove();
    if (this.body) W.world.removeRigidBody(this.body);
    this.body = null;
  }

  // Fizik öncesi: hayvanı hedefe doğru yürüt
  control(dt, T) {
    const b = this.body;
    if (!b || this.dragged) return;
    const p = b.translation(), v = b.linvel();
    const st = this.a.status;
    const flying = this.model.flying;
    if (this.thrown) {
      const grounded = flying ? Math.hypot(v.x, v.y, v.z) < 1.6 : (Math.abs(v.y) < 0.6 && p.y < BALL_R + 0.15);
      if (grounded && T - this.thrown > 0.35) { this.thrown = 0; this.W.dust(new THREE.Vector3(p.x, p.y - BALL_R, p.z), 8); }
      else return;
    }
    const stale = this.W.isStale(this.a);
    if (st === 'working' && !stale) {
      if (T > this.nextWander) {
        const a = Math.random() * PI * 2, r = 0.5 + Math.random() * 0.9;
        this.target.set(this.home.x + Math.cos(a) * r, 0, this.home.z + Math.sin(a) * r);
        this.nextWander = T + 1.2 + Math.random() * 2;
      }
    } else this.target.copy(this.home);
    const dx = this.target.x - p.x, dz = this.target.z - p.z, d = Math.hypot(dx, dz);
    const max = st === 'working' ? 2.1 : 1.6;
    const s = d < 0.06 ? 0 : Math.min(max, d * 2.6);
    const vx = d ? (dx / d) * s : 0, vz = d ? (dz / d) * s : 0;
    const k = 1 - Math.exp(-dt * 8);
    let vy = v.y;
    if (flying) {
      const hy = BALL_R + flying + (st === 'idle' ? -flying * 0.7 : 0);
      vy = (hy - p.y) * 3 + Math.sin(T * 2 + this.home.x) * 0.25;
    } else {
      const grounded = Math.abs(v.y) < 0.4 && p.y < BALL_R + 0.12;
      if (grounded && T > this.nextHop) {
        if (st === 'working' && !stale && s > 0.25) { vy = 2.6; this.nextHop = T + 0.32 + Math.random() * 0.25; }
        else if (st === 'waiting') { vy = 4.2; this.nextHop = T + 1.3 + Math.random() * 0.6; }
        else if (st === 'done' && Math.random() < 0.004) { vy = 3; this.nextHop = T + 3; }
        else this.nextHop = T + 0.2;
      }
    }
    b.setLinvel({ x: v.x + (vx - v.x) * k, y: vy, z: v.z + (vz - v.z) * k }, true);
  }

  // Fizik sonrası: görüntüyü güncelle
  sync(dt, T, cam) {
    const W = this.W, m = this.model, b = this.body;
    if (!b) return;
    const p = b.translation(), v = b.linvel();
    if (p.y < -1.6) {
      if (!this.splashT) { this.splashT = T; W.splash(new THREE.Vector3(p.x, WATER_Y, p.z)); }
      if (T - this.splashT > 1.1) { this.splashT = 0; this.thrown = 0; this.spawnBody(true); }
      m.root.visible = false;
      this.ring.visible = this.blob.visible = false;
      return;
    }
    // yere iniş: ez, toz kaldır
    if (!m.flying && this.prevVy < -4.5 && v.y > -1) { m.squash = Math.min(1, -this.prevVy / 10); if (this.prevVy < -7) W.dust(new THREE.Vector3(p.x, p.y - BALL_R, p.z), 7); }
    this.prevVy = v.y;
    m.root.visible = true;
    m.root.position.set(p.x, p.y - BALL_R, p.z);
    const hs = Math.hypot(v.x, v.z);
    const st = this.a.status;
    const stale = W.isStale(this.a);
    let want = this.face;
    if (hs > 0.35 && !this.thrown) want = Math.atan2(v.x, v.z);
    else if (hs < 0.25 && !this.thrown) want = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
    const dA = ((want - this.face + PI) % (PI * 2) + PI * 2) % (PI * 2) - PI;
    this.face += dA * (1 - Math.exp(-dt * 7));
    m.root.rotation.y = this.face;
    if (this.thrown && !m.flying) this.spin += dt * 9; else this.spin = damp(this.spin, Math.round(this.spin / (PI * 2)) * PI * 2, 10, dt);
    m.rig.rotation.x = this.spin;
    const hovered = W.hoverKey === this.key;
    const sc = damp(m.root.scale.x, hovered ? 1.12 : 1, 12, dt);
    m.root.scale.setScalar(sc);
    animateModel(m, { T, dt, status: stale ? 'idle' : st, speed: hs, dragged: this.dragged, airborne: !!this.thrown, vy: m.flying ? 0 : v.y });

    const gy = Math.hypot(p.x - this.island.center.x, p.z - this.island.center.z) < this.island.radius ? 0.03 : SAND_Y + 0.03;
    const air = Math.max(0, p.y - BALL_R - gy - (m.flying || 0));
    this.ring.visible = this.blob.visible = true;
    this.ring.position.set(p.x, gy, p.z);
    this.ring.scale.setScalar(Math.max(0.4, 1 - air * 0.12) * (hovered ? 1.15 : 1));
    this.ring.material.color.set(STATUS_HEX[st] || STATUS_HEX.idle).multiplyScalar(st === 'idle' || stale ? 1 : 1.7);
    this.ring.material.opacity = stale ? 0.35 : 0.55 + (st === 'waiting' || st === 'error' ? Math.sin(T * 6) * 0.3 + 0.15 : 0.2);
    this.blob.position.set(p.x, gy + 0.008, p.z);
    const bs = Math.max(0.3, 1 - air * 0.15) * (m.flying ? 0.75 : 1);
    this.blob.scale.setScalar(bs);
    this.blob.material.opacity = 0.7 * bs;
    const sel = W.selKey === this.key;
    this.selRing.visible = sel;
    if (sel) { this.selRing.position.set(p.x, gy + 0.01, p.z); this.selRing.rotation.z = T * 1.5; }

    // efektler
    const fx = this.fx, top = m.root.position.y + m.height * sc + 0.32;
    fx.g.position.set(p.x, top, p.z);
    const working = st === 'working' && !stale;
    fx.cube.visible = working;
    if (working) {
      const tool = this.a.tool || '';
      if (fx.tool !== tool) { fx.tool = tool; fx.cube.material = toolMaterial(tool); }
      fx.cube.rotation.set(0.35, T * 2.2, 0.15);
      fx.cube.position.y = 0.12 + Math.sin(T * 4) * 0.05;
    }
    fx.orbs.visible = st === 'thinking' && !stale;
    if (fx.orbs.visible) fx.orbs.children.forEach((o, i) => { const a = T * 2.4 + (i * PI * 2) / 3; o.position.set(Math.cos(a) * 0.32, 0.1 + Math.sin(T * 3 + i) * 0.08, Math.sin(a) * 0.32); });
    const alarm = st === 'waiting' || st === 'error';
    fx.bang.visible = fx.beam.visible = alarm;
    if (alarm) {
      fx.bangMat.color.set(STATUS_HEX[st]).multiplyScalar(2.4);
      fx.bang.position.y = 0.22 + Math.abs(Math.sin(T * 5)) * 0.16;
      fx.bang.scale.setScalar(1 + Math.sin(T * 10) * 0.06);
      fx.bang.rotation.y = Math.atan2(cam.position.x - p.x, cam.position.z - p.z);
      fx.beam.position.set(p.x, 4.5 + gy, p.z);
      fx.beam.material.color.set(STATUS_HEX[st]).multiplyScalar(1.1);
      fx.beam.material.opacity = 0.3 + Math.sin(T * 4) * 0.12;
    }
    fx.star.visible = st === 'done';
    if (st === 'done') { const ph = (hash(this.key) % 100) / 16; fx.star.rotation.y = Math.atan2(cam.position.x - p.x, cam.position.z - p.z) + Math.sin(T * 1.8 + ph) * 0.55; fx.star.position.y = 0.15 + Math.sin(T * 2 + ph) * 0.05; }
    const sleepy = st === 'idle' || stale;
    fx.zzz.visible = sleepy;
    if (sleepy) fx.zzz.children.forEach((s, i) => { const k = ((T * 0.45 + i / 3) % 1); s.position.set(0.15 + k * 0.35, k * 0.7, 0); s.scale.setScalar(0.14 + k * 0.2); s.material.opacity = Math.sin(k * PI) * (stale ? 0.5 : 0.9); });
    if (st === 'error' && Math.random() < dt * 5) W.puffs.spawn(new THREE.Vector3(p.x + (Math.random() - 0.5) * 0.3, top - 0.2, p.z), { color: 0x3a3a3a, size: 0.35, vel: [(Math.random() - 0.5) * 0.3, 0.9, 0], life: 1.6, grow: 2.5, opacity: 0.55 });
    if (working && m.spout && Math.random() < dt * 14) {
      const q = new THREE.Vector3(...m.spout).applyMatrix4(m.root.matrixWorld);
      W.puffs.spawn(q, { color: 0xbfe9ff, size: 0.12, vel: [(Math.random() - 0.5) * 0.8, 2.8, (Math.random() - 0.5) * 0.8], life: 0.9, grow: 1.2, gravity: 6, opacity: 0.9 });
    }

    // etiket ve konuşma balonu
    this.label.position.set(p.x, top + (alarm ? 0.55 : 0.28), p.z);
    const B = this.bubble;
    const visible = B.text && (B.persist ? st === 'waiting' : T < B.until) && this.bubbleOk && !this.labelEl.classList.contains('far');
    if (visible) {
      B.shown = Math.min(B.text.length, B.shown + dt * 55);
      const n = Math.floor(B.shown);
      if (n !== B.drawn) { B.drawn = n; this.bubbleText.textContent = B.text.slice(0, n); }
      if (this.bubbleEl.hidden) this.bubbleEl.hidden = false;
    } else if (!this.bubbleEl.hidden) this.bubbleEl.hidden = true;
    if (B.text && (B.persist ? st !== 'waiting' : T >= B.until)) B.text = '';
  }
}

/* ---------------- ada ---------------- */
class Island {
  constructor(W, sid, slot) {
    this.W = W; this.sid = sid; this.slot = slot;
    const [x, z] = SLOTS[slot % SLOTS.length];
    this.center = new THREE.Vector3(x, 0, z);
    this.group = new THREE.Group();
    this.group.position.copy(this.center);
    this.group.position.y = -6;
    this.born = W.T;
    W.scene.add(this.group);
    this.terrain = new THREE.Group();
    this.group.add(this.terrain);
    this.radius = 0;
    this.seed = hash(sid);
    this.agents = new Map();
    this.links = [];
    this.topo = '';
    this.body = null;
    this.disposables = [];
    this.fire = this.makeFire();
    this.heat = 0.5;
    const el = document.createElement('button');
    el.className = 'isle';
    el.type = 'button';
    el.innerHTML = '<span class="isle-name"></span><span class="isle-dots"></span>';
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => { e.stopPropagation(); W.opts.onPickIsland?.(sid); });
    this.tagEl = el;
    this.label = new CSS2DObject(el);
    this.label.layers.set(1);
    this.group.add(this.label);
  }

  makeFire() {
    const g = new THREE.Group();
    const r = rng(this.seed + 7);
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * PI * 2;
      const s = new THREE.Mesh(new THREE.IcosahedronGeometry(0.13 + r() * 0.05, 0), mat(0x8d8f94));
      s.position.set(Math.cos(a) * 0.52, 0.06, Math.sin(a) * 0.52);
      s.rotation.set(r() * 3, r() * 3, 0);
      s.castShadow = true;
      g.add(s);
    }
    for (const a of [0.4, -0.4 + PI / 2, 1.3]) {
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.08, 0.75, 7), mat(0x6b4226));
      l.rotation.set(PI / 2, a, 0.15);
      l.position.y = 0.09;
      l.castShadow = true;
      g.add(l);
    }
    const flames = [];
    for (const [c, s, y, k] of [[0xff5a14, 1, 0, 3.2], [0xff9a2a, 0.72, 0.02, 4], [0xffe27a, 0.42, 0.04, 5]]) {
      const f = new THREE.Mesh(new THREE.ConeGeometry(0.22 * s, 0.7 * s, 8), new THREE.MeshBasicMaterial({ color: hot(c, k), transparent: true, opacity: 0.92 }));
      f.position.y = 0.18 + y + 0.35 * s;
      f.userData = { s, y };
      flames.push(f);
      g.add(f);
    }
    const ember = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff4d1a }));
    ember.scale.y = 0.4; ember.position.y = 0.12;
    g.add(ember);
    this.group.add(g);
    return { g, flames, ember };
  }

  dispose() {
    for (const v of this.agents.values()) v.dispose();
    this.agents.clear();
    this.clearTerrain();
    this.W.scene.remove(this.group);
    this.tagEl.remove();
  }

  clearTerrain() {
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.terrain.clear();
    this.links = [];
    this.pickMeshes = [];
    this.grass = null;
    if (this.body) { this.W.world.removeRigidBody(this.body); this.body = null; }
  }

  // Ağaç düzeni: kök ateşin yanında, alt agent'lar halkalar halinde dışa doğru
  layout(agents) {
    const ids = new Set(agents.map((a) => a.id));
    const kids = new Map();
    for (const a of agents) {
      const p = a.parent && ids.has(a.parent) && a.parent !== a.id ? a.parent : '';
      if (!kids.has(p)) kids.set(p, []);
      kids.get(p).push(a);
    }
    const seen = new Set();
    const tree = (a, d) => { seen.add(a.id); const ch = (kids.get(a.id) || []).filter((c) => !seen.has(c.id)).map((c) => tree(c, d + 1)); return { a, d, ch, leaves: Math.max(1, ch.reduce((s, c) => s + c.leaves, 0)) }; };
    const roots = (kids.get('') || []).map((a) => tree(a, 0));
    const perDepth = [];
    const count = (n) => { perDepth[n.d] = (perDepth[n.d] || 0) + n.leaves; n.ch.forEach(count); };
    roots.forEach(count);
    const R = [roots.length > 1 ? 2.2 : 1.6];
    for (let d = 1; d < perDepth.length; d++) R[d] = Math.max(d === 1 ? 4.4 : R[d - 1] + 2.7, (perDepth[d] * 1.5) / (PI * 2));
    const homes = new Map();
    const total = roots.reduce((s, r) => s + r.leaves, 0) || 1;
    const start = -PI / 2;
    let acc = 0;
    const place = (n, a0, a1) => {
      const mid = (a0 + a1) / 2;
      const r = R[n.d];
      homes.set(n.a.id, { x: Math.cos(mid) * r, z: Math.sin(mid) * r });
      let c0 = a0;
      for (const c of n.ch) { const w = ((a1 - a0) * c.leaves) / n.leaves; place(c, c0, c0 + w); c0 += w; }
    };
    for (const r of roots) { const w = (PI * 2 * r.leaves) / total; place(r, start + acc, start + acc + w); acc += w; }
    if (roots.length === 1) { const h = homes.get(roots[0].a.id); h.x = 0; h.z = 1.6; }
    const lost = agents.filter((a) => !homes.has(a.id));
    lost.forEach((a, i) => { const t = (i / lost.length) * PI * 2 + 0.3, r = (R[R.length - 1] || 2) + 2; homes.set(a.id, { x: Math.cos(t) * r, z: Math.sin(t) * r }); });
    const parentOf = new Map();
    const walk = (n) => n.ch.forEach((c) => { parentOf.set(c.a.id, n.a.id); walk(c); });
    roots.forEach(walk);
    const maxR = Math.max(0, ...[...homes.values()].map((h) => Math.hypot(h.x, h.z)));
    return { homes, parentOf, radius: Math.max(5.5, Math.ceil((maxR + 2.6) * 2) / 2) };
  }

  rebuild(lay) {
    this.clearTerrain();
    this.lay = lay;
    const W = this.W, R = lay.radius;
    this.radius = R;
    const r = rng(this.seed);
    const ph1 = r() * 10, ph2 = ((ph1 * 7.13) % 1) * 10; // su shader'ı aynı formülle kıyıyı bulur
    this.ph1 = ph1;
    const jitter = (geo) => {
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i), z = pos.getZ(i), d = Math.hypot(x, z);
        if (d < 0.5) continue;
        const a = Math.atan2(z, x), f = 1 + 0.045 * Math.sin(a * 5 + ph1) + 0.03 * Math.sin(a * 11 + ph2);
        pos.setX(i, x * f); pos.setZ(i, z * f);
      }
      geo.computeVertexNormals();
      this.disposables.push(geo);
      return geo;
    };
    const grassGeo = jitter(new THREE.CylinderGeometry(R, R + 0.2, 0.6, 72, 1));
    grassGeo.translate(0, -0.3, 0);
    const grass = new THREE.Mesh(grassGeo, [W.dirtMat, W.grassMat, W.dirtMat]); // yan yüz toprak, üst çimen
    grass.receiveShadow = true;
    grass.userData.sid = this.sid;
    const sandGeo = jitter(new THREE.CylinderGeometry(R + 1.2, R + 1.8, 0.5, 72, 1));
    sandGeo.translate(0, SAND_Y - 0.25, 0);
    const sand = new THREE.Mesh(sandGeo, mat(0xe2cfa4));
    sand.receiveShadow = true;
    sand.userData.sid = this.sid;
    const rockGeo = new THREE.ConeGeometry(R + 1.8, 3.2, 14);
    rockGeo.rotateX(PI);
    rockGeo.translate(0, SAND_Y - 0.5 - 1.6, 0);
    this.disposables.push(rockGeo);
    const rock = new THREE.Mesh(rockGeo, mat(0x7a6a58));
    this.terrain.add(grass, sand, rock);
    this.pickMeshes = [grass, sand];

    const body = W.world.createRigidBody(RAPIER.RigidBodyDesc.fixed().setTranslation(this.center.x, 0, this.center.z));
    W.world.createCollider(RAPIER.ColliderDesc.cylinder(0.5, R).setTranslation(0, -0.5, 0).setFriction(0.8), body);
    W.world.createCollider(RAPIER.ColliderDesc.cylinder(0.5, R + 1.25).setTranslation(0, SAND_Y - 0.5, 0).setFriction(0.9), body);
    this.body = body;

    // yollar
    const homes = lay.homes;
    const blocked = [...homes.values()].map((h) => [h.x, h.z, 1.5]);
    blocked.push([0, 0, 1.2]);
    const stones = [];
    const stoneMat = mat(0xe6d6b0);
    for (const [cid, pid] of lay.parentOf) {
      const a = homes.get(pid), b = homes.get(cid);
      const A = new THREE.Vector3(a.x, 0, a.z), B = new THREE.Vector3(b.x, 0, b.z);
      const mid = A.clone().add(B).multiplyScalar(0.5);
      const n = new THREE.Vector3(-(B.z - A.z), 0, B.x - A.x).normalize().multiplyScalar(0.5 * ((hash(cid) % 2) ? 1 : -1));
      const curve = new THREE.QuadraticBezierCurve3(A, mid.add(n), B);
      const len = curve.getLength(), cnt = Math.max(2, Math.floor(len / 0.62));
      for (let i = 1; i < cnt; i++) {
        const t = i / cnt;
        if (t < 0.12 || t > 0.88) continue;
        const q = curve.getPoint(t);
        const s = new THREE.Mesh(W.geo.stone, stoneMat);
        s.position.set(q.x, 0.01, q.z);
        s.rotation.y = r() * PI;
        s.scale.set(0.8 + r() * 0.4, 1, 0.8 + r() * 0.4);
        s.receiveShadow = true;
        this.terrain.add(s);
        blocked.push([q.x, q.z, 0.7]);
        stones.push([q.x, q.z]);
      }
      const spark = new THREE.Mesh(W.geo.spark, new THREE.MeshBasicMaterial({ color: 0xffffff }));
      spark.layers.set(1);
      spark.visible = false;
      this.terrain.add(spark);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softTex, color: 0xffd27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.scale.setScalar(0.8);
      glow.layers.set(1);
      spark.add(glow);
      this.disposables.push(spark.material, glow.material);
      this.links.push({ cid, pid, curve, spark, glow, t: r() });
    }

    // süs
    const free = (x, z) => blocked.every(([bx, bz, br]) => (x - bx) ** 2 + (z - bz) ** 2 > br * br);
    const spot = (r0, r1, tries = 30) => {
      for (let i = 0; i < tries; i++) {
        const a = r() * PI * 2, d = r0 + Math.sqrt(r()) * (r1 - r0);
        const x = Math.cos(a) * d, z = Math.sin(a) * d;
        if (free(x, z)) return [x, z];
      }
      return null;
    };
    const nTrees = Math.round(R * 0.9);
    const back = (s) => s && s[1] < R * 0.15;
    const trunks = [];
    for (let i = 0; i < nTrees; i++) {
      let s = spot(R * 0.45, R - 0.7);
      for (let k = 0; k < 6 && s && !back(s); k++) s = spot(R * 0.45, R - 0.7);
      if (!back(s)) continue;
      const t = (r() < 0.55 ? this.pine : this.roundTree).call(this, r);
      t.position.set(s[0], 0, s[1]);
      t.rotation.y = r() * PI * 2;
      this.terrain.add(t);
      blocked.push([s[0], s[1], 1.3]);
      trunks.push([s[0], s[1]]);
      W.world.createCollider(RAPIER.ColliderDesc.cylinder(0.8, 0.22).setTranslation(s[0], 0.8, s[1]), body);
    }
    for (let i = 0; i < Math.round(R * 0.5); i++) {
      const s = spot(1.5, R - 0.4);
      if (!s) continue;
      const k = new THREE.Mesh(W.geo.rock, mat(r() < 0.5 ? 0x9a9ca3 : 0xb3ada2));
      const sc = 0.18 + r() * 0.28;
      k.scale.set(sc * 1.3, sc, sc);
      k.position.set(s[0], sc * 0.35, s[1]);
      k.rotation.set(r(), r() * 3, r());
      k.castShadow = true; k.receiveShadow = true;
      this.terrain.add(k);
      blocked.push([s[0], s[1], 0.5]);
    }
    const petals = [0xff7eb6, 0xffd23f, 0xffffff, 0xa78bfa, 0xff8a5b];
    for (let i = 0; i < Math.round(R * 2.6); i++) {
      const s = spot(1.2, R - 0.3, 6);
      if (!s) continue;
      const fl = new THREE.Group();
      const stem = new THREE.Mesh(W.geo.stem, mat(0x4f8f3f));
      stem.position.y = 0.12;
      const head = new THREE.Mesh(W.geo.flower, mat(petals[Math.floor(r() * petals.length)], { wind: true }));
      head.position.y = 0.26;
      const eye = new THREE.Mesh(W.geo.flower, mat(0xffd23f));
      eye.scale.setScalar(0.45); eye.position.set(0, 0.28, 0.04);
      fl.add(stem, head, eye);
      fl.position.set(s[0], 0, s[1]);
      fl.scale.setScalar(0.8 + r() * 0.6);
      this.terrain.add(fl);
    }
    // kıyıda kayalar ve deniz kabukları
    for (let i = 0; i < Math.round(R * 0.8); i++) {
      const a = r() * PI * 2, d = R + 0.5 + r() * 0.7;
      const k = new THREE.Mesh(W.geo.rock, mat(0xc9c2b4));
      const sc = 0.1 + r() * 0.16;
      k.scale.set(sc * 1.4, sc * 0.7, sc);
      k.position.set(Math.cos(a) * d, SAND_Y + sc * 0.2, Math.sin(a) * d);
      k.rotation.set(r(), r() * 3, r());
      this.terrain.add(k);
    }
    const palms = 2 + Math.floor(r() * 3);
    for (let i = 0; i < palms; i++) {
      const a = PI + 0.25 + r() * (PI - 0.5), d = R + 0.55;
      const p = this.palm(r);
      p.position.set(Math.cos(a) * d, SAND_Y, Math.sin(a) * d);
      p.rotation.y = -a + PI / 2;
      this.terrain.add(p);
    }
    // rüzgârda dalgalanan çimenler
    const homeList = [...lay.homes.values()];
    this.skipGrass = (x, z) => x * x + z * z < 1.1 || homeList.some((h) => (x - h.x) ** 2 + (z - h.z) ** 2 < 0.8) || stones.some(([sx, sz]) => (x - sx) ** 2 + (z - sz) ** 2 < 0.09) || trunks.some(([tx, tz]) => (x - tx) ** 2 + (z - tz) ** 2 < 0.05);
    this.buildGrass();
    this.label.position.set(0, 4.2, -R * 0.75);
  }

  buildGrass() {
    if (this.grass) { this.terrain.remove(this.grass); this.grass.dispose(); this.grass = null; }
    const d = this.W.quality.grass;
    if (!d || !this.radius) return;
    this.grass = makeGrass(this.radius, rng(this.seed + 99), this.skipGrass, d);
    this.terrain.add(this.grass);
  }

  pine(r) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(this.W.geo.trunk, mat(0x7a4f2c));
    trunk.scale.set(1, 0.7, 1); trunk.position.y = 0.35; trunk.castShadow = true;
    g.add(trunk);
    const c = r() < 0.5 ? 0x2f7d4f : 0x3b8f5a;
    for (let i = 0; i < 3; i++) {
      const k = new THREE.Mesh(this.W.geo.cone, mat(c, { wind: true }));
      const s = 0.9 - i * 0.22;
      k.scale.set(s, 0.85, s);
      k.position.y = 0.85 + i * 0.5;
      k.castShadow = true;
      g.add(k);
    }
    g.scale.setScalar(0.85 + r() * 0.6);
    return g;
  }

  roundTree(r) {
    const g = new THREE.Group();
    const trunk = new THREE.Mesh(this.W.geo.trunk, mat(0x8a5a33));
    trunk.position.y = 0.5; trunk.castShadow = true;
    g.add(trunk);
    const colors = [0x5dae5b, 0x7cc46a, 0xf0a04b, 0xe86f8a];
    const c = colors[Math.floor(r() * (r() < 0.75 ? 2 : 4))];
    for (let i = 0; i < 3; i++) {
      const b = new THREE.Mesh(this.W.geo.blob, mat(c, { wind: true }));
      const s = 0.55 + r() * 0.25;
      b.scale.set(s, s * 0.9, s);
      b.position.set((r() - 0.5) * 0.5, 1.25 + r() * 0.35, (r() - 0.5) * 0.5);
      b.castShadow = true;
      g.add(b);
    }
    g.scale.setScalar(0.8 + r() * 0.5);
    return g;
  }

  palm(r) {
    const g = new THREE.Group();
    let y = 0, x = 0;
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Mesh(this.W.geo.trunk, mat(i % 2 ? 0x9b6b43 : 0x86592f));
      s.scale.set(0.8 - i * 0.05, 0.4, 0.8 - i * 0.05);
      x += 0.06 + i * 0.015;
      s.position.set(x, y + 0.2, 0);
      s.rotation.z = -0.15 - i * 0.04;
      s.castShadow = true;
      g.add(s);
      y += 0.36;
    }
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * PI * 2;
      const l = new THREE.Mesh(this.W.geo.leaf, mat(0x3f9b4a, { side: THREE.DoubleSide, wind: true }));
      l.position.set(x + 0.05, y + 0.1, 0);
      l.rotation.set(0, a, 0.45);
      l.castShadow = true;
      g.add(l);
    }
    const nut = new THREE.Mesh(this.W.geo.blob, mat(0x5b3a1f));
    nut.scale.setScalar(0.09); nut.position.set(x, y, 0.08);
    g.add(nut);
    g.scale.setScalar(0.9 + r() * 0.3);
    return g;
  }

  update(dt, T) {
    // denizden yükseliş
    const k = Math.min(1, (T - this.born) / 2.2);
    this.group.position.y = k >= 1 ? 0 : -6 * (1 - easeBack(k));
    let active = 0, waiting = 0, n = 0, done = 0;
    for (const v of this.agents.values()) {
      n++;
      const st = this.W.isStale(v.a) ? 'idle' : v.a.status;
      if (st === 'working' || st === 'thinking') active++;
      else if (st === 'waiting' || st === 'error') waiting++;
      else if (st === 'done') done++;
    }
    this.alert = waiting;
    const goal = !n ? 0.05 : active ? 0.7 + Math.min(0.3, active * 0.1) : waiting ? 0.55 : done === n ? 0.06 : 0.3;
    this.heat = damp(this.heat, goal, 1.5, dt);
    const h = this.heat;
    this.fire.flames.forEach((f, i) => {
      const fl = 1 + Math.sin(T * (9 + i * 3) + i) * 0.1 + Math.sin(T * 23 + i * 2) * 0.05;
      const s = Math.max(0.001, h * fl);
      f.scale.set(s, s * (1 + Math.sin(T * 7 + i) * 0.08), s);
      f.position.y = 0.16 + f.userData.y + 0.35 * f.userData.s * s;
      f.rotation.y = T * (0.5 + i * 0.3);
      f.visible = h > 0.12;
    });
    this.fire.ember.material.color.setHSL(0.03, 1, 0.35 + Math.sin(T * 3) * 0.08).multiplyScalar(1.8);
    const c = this.center;
    if (h < 0.12 && Math.random() < dt * 2.5) this.W.puffs.spawn(c.clone().setY(0.4), { color: 0x9aa0a6, size: 0.35, vel: [0.1, 0.8, 0], life: 2.5, grow: 3, opacity: 0.35 });
    if (h > 0.5 && Math.random() < dt * 7 * h) this.W.puffs.spawn(c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.3, 0.6, (Math.random() - 0.5) * 0.3)), { color: hot(0xffb347, 3), size: 0.07, vel: [(Math.random() - 0.5) * 0.4, 1.6 + Math.random(), (Math.random() - 0.5) * 0.4], life: 1.3, grow: 0.3, opacity: 1, blend: THREE.AdditiveBlending });
    for (const L of this.links) {
      const ch = this.agents.get(L.cid);
      const st = ch && (this.W.isStale(ch.a) ? 'idle' : ch.a.status);
      const flowing = st === 'working' || st === 'thinking';
      const report = ch && T < ch.reportT;
      L.spark.visible = flowing || report;
      if (!L.spark.visible) continue;
      L.t = (L.t + dt * (report ? 0.9 : 0.45)) % 1;
      const q = L.curve.getPoint(report ? 1 - L.t : L.t);
      L.spark.position.set(q.x, 0.25 + Math.sin(L.t * PI) * 0.5, q.z);
      const col = report ? 0x34d399 : STATUS_HEX[st];
      L.spark.material.color.set(col).multiplyScalar(4);
      L.glow.material.color.set(col).multiplyScalar(1.5);
    }
  }

  setTag(name, counts, waiting) {
    this.tagEl.querySelector('.isle-name').textContent = name;
    const dots = this.tagEl.querySelector('.isle-dots');
    dots.textContent = '';
    for (const st of ['waiting', 'error', 'working', 'thinking', 'idle', 'done']) {
      if (!counts[st]) continue;
      const i = document.createElement('i');
      i.className = `d st-${st}`;
      i.textContent = counts[st];
      dots.append(i);
    }
    this.tagEl.classList.toggle('alert', waiting > 0);
  }
}

/* ---------------- balıklar ---------------- */
class Fish {
  constructor(W) {
    this.W = W;
    const g = new THREE.Group();
    const col = [0xff8a3d, 0x9ad1ff, 0xffd23f, 0xf472b6][Math.floor(Math.random() * 4)];
    const b = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), mat(col));
    b.scale.set(0.09, 0.12, 0.26);
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.16, 4), mat(col));
    t.rotation.x = -PI / 2; t.position.z = -0.3; t.scale.set(0.3, 1, 1.2);
    g.add(b, t);
    g.traverse((o) => { o.castShadow = true; });
    g.visible = false;
    W.scene.add(g);
    this.g = g; this.t = 1;
  }
  launch(isl) {
    const a = Math.random() * PI * 2, d = isl.radius + 3 + Math.random() * 6;
    this.a = new THREE.Vector3(isl.center.x + Math.cos(a) * d, WATER_Y, isl.center.z + Math.sin(a) * d);
    const dir = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
    this.b = this.a.clone().addScaledVector(dir, 2 + Math.random());
    this.h = 1 + Math.random() * 0.8;
    this.t = 0; this.g.visible = true;
    this.W.splash(this.a, 0.35);
  }
  update(dt) {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / 1.15);
    const t = this.t;
    const p = this.a.clone().lerp(this.b, t);
    p.y = WATER_Y - 0.2 + Math.sin(t * PI) * this.h;
    this.g.position.copy(p);
    this.g.lookAt(this.a.clone().lerp(this.b, t + 0.02).setY(WATER_Y - 0.2 + Math.sin((t + 0.02) * PI) * this.h));
    this.g.rotation.z += Math.sin(t * 30) * 0.2;
    if (t >= 1) { this.g.visible = false; this.W.splash(this.b, 0.35); }
  }
}

/* ---------------- dünya ---------------- */
export class World {
  constructor(container, opts = {}) {
    this.container = container;
    this.opts = opts;
    this.islands = new Map();
    this.slots = new Map();
    this.crates = [];
    this.confetti = [];
    this.hoverKey = null;
    this.selKey = null;
    this.focusSid = null;
    this.T = 0;
    this.acc = 0;
    this.inset = 0; this.insetNow = 0;
    this.tod = new TimeOfDay();
    this.qualityName = 'high';
    this.quality = QUALITY.high;
    this.autoQuality = true;
    this.cinematic = true;
    this.lastInput = performance.now();
    this.fps = { frames: 0, t: 0, value: 60, low: 0 };
  }

  isStale(a) { return (a.status === 'working' || a.status === 'thinking') && Date.now() - a.updated > STALE_MS; }

  async init() {
    await RAPIER.init();
    this.world = new RAPIER.World({ x: 0, y: -20, z: 0 });
    const c = this.container;
    const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1.0;
    r.domElement.setAttribute('role', 'img');
    r.domElement.setAttribute('aria-label', 'Takımada haritası: her ada bir proje, her hayvan bir agent. Sürükleyerek döndür, kaydırarak yakınlaş; listeyi soldaki panelden kullan.');
    c.prepend(r.domElement);
    this.renderer = r;
    const lr = new CSS2DRenderer();
    lr.domElement.className = 'labels';
    r.domElement.after(lr.domElement);
    this.labels = lr;

    const scene = new THREE.Scene();
    this.scene = scene;
    scene.fog = new THREE.Fog(0xd8ecff, 60, 260);
    const cam = new THREE.PerspectiveCamera(40, 1, 0.1, 2000);
    cam.layers.enable(1);
    cam.position.set(0, 220, 180);
    this.camera = cam;

    this.sky = makeSky();
    scene.add(this.sky.mesh);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x445533, 1);
    scene.add(this.hemi);
    const sun = new THREE.DirectionalLight(0xffffff, 2.5);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
    sun.shadow.radius = 3;
    sun.shadow.camera.near = 1; sun.shadow.camera.far = 160;
    scene.add(sun, sun.target);
    this.sun = sun;
    this.fireLights = [0, 1, 2].map(() => { const l = new THREE.PointLight(0xff8a3d, 0, 16, 1.4); scene.add(l); return l; });

    this.geo = {
      stone: new THREE.CylinderGeometry(0.2, 0.22, 0.06, 7),
      flower: new THREE.IcosahedronGeometry(0.07, 0),
      stem: new THREE.CylinderGeometry(0.012, 0.016, 0.24, 4),
      spark: new THREE.SphereGeometry(0.09, 12, 8),
      rock: new THREE.DodecahedronGeometry(1, 0),
      trunk: new THREE.CylinderGeometry(0.1, 0.14, 1, 7),
      cone: new THREE.ConeGeometry(0.6, 0.9, 7),
      blob: new THREE.IcosahedronGeometry(1, 0),
      leaf: (() => { const g = new THREE.PlaneGeometry(1.1, 0.28, 3, 1); g.translate(0.55, 0, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) - (p.getX(i) ** 2) * 0.25); g.rotateX(PI / 2); g.computeVertexNormals(); return g; })(),
      crate: new THREE.BoxGeometry(0.34, 0.34, 0.34),
      confetti: new THREE.BoxGeometry(0.09, 0.015, 0.13),
    };
    this.grassMat = new THREE.MeshStandardMaterial({ color: 0x7aa762, roughness: 0.95, flatShading: true });
    this.dirtMat = mat(0x9a7350);

    const water = makeWater();
    this.water = water;
    scene.add(water.mesh);
    this.clouds = new Clouds(scene);
    this.birds = new Birds(scene);
    this.fishes = [new Fish(this), new Fish(this)];
    this.nextFish = 3;

    const fg = new THREE.BufferGeometry();
    this.flyBase = new Float32Array(180 * 4);
    fg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(180 * 3), 3));
    this.flies = new THREE.Points(fg, new THREE.PointsMaterial({ map: softTex, color: hot(0xd9ff7a, 3), size: 0.32, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.flies.layers.set(1);
    this.flies.frustumCulled = false;
    scene.add(this.flies);

    this.puffs = new Puffs(scene);
    this.post = new Post(r, scene, cam);

    const dom = r.domElement;
    this.ray = new THREE.Raycaster();
    this.ndc = new THREE.Vector2();
    dom.addEventListener('pointerdown', (e) => { this.poke(); this.onDown(e); });
    const ctl = new OrbitControls(cam, dom);
    ctl.enableDamping = true;
    ctl.dampingFactor = 0.08;
    ctl.maxPolarAngle = 1.38;
    ctl.minDistance = 3;
    ctl.maxDistance = 420;
    ctl.screenSpacePanning = false;
    ctl.autoRotateSpeed = 0.3;
    ctl.addEventListener('start', () => { this.tween = null; this.poke(); });
    this.controls = ctl;
    dom.addEventListener('pointermove', (e) => this.onMove(e));
    window.addEventListener('pointerup', (e) => this.onUp(e));
    dom.addEventListener('dblclick', (e) => this.onDbl(e));
    dom.addEventListener('wheel', () => this.poke(), { passive: true });
    dom.addEventListener('pointerleave', () => { if (!this.drag) this.setHover(null); });

    this.setQuality(this.qualityName, true);
    new ResizeObserver(() => this.resize()).observe(c);
    this.resize();
    this.applyTod();
    this.last = performance.now();
    r.setAnimationLoop(() => this.tick());
  }

  poke() { this.lastInput = performance.now(); if (this.controls) this.controls.autoRotate = false; }

  setQuality(name, initial) {
    const q = QUALITY[name] || QUALITY.high;
    this.qualityName = name in QUALITY ? name : 'high';
    this.quality = q;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q.dpr));
    this.sun.shadow.mapSize.set(q.shadow, q.shadow);
    if (this.sun.shadow.map) { this.sun.shadow.map.dispose(); this.sun.shadow.map = null; }
    for (const c of this.clouds.list) c.visible = q.clouds;
    this.resize();
    this.post.build(q);
    if (!initial) for (const isl of this.islands.values()) isl.buildGrass();
  }

  resize() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h);
    this.labels.setSize(w, h);
    this.camera.aspect = w / h;
    this.applyViewOffset();
    this.post?.resize();
  }

  applyViewOffset() {
    const w = this.container.clientWidth, h = this.container.clientHeight;
    if (this.insetNow > 0.5) this.camera.setViewOffset(w, h, this.insetNow / 2, 0, w, h);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
  }

  setRightInset(px) { this.inset = px; }
  setLightMode(mode) { this.tod.mode = mode; }

  applyTod() {
    const t = this.tod, p = t.p;
    const s = this.sky.u;
    s.uTop.value.copy(p.top); s.uMid.value.copy(p.mid); s.uHor.value.copy(p.hor);
    s.uSunDir.value.copy(t.sunDir); s.uMoonDir.value.copy(t.moonDir);
    s.uSunCol.value.copy(p.sun);
    s.uNight.value = p.night;
    s.uSunVis.value = THREE.MathUtils.smoothstep(t.sunDir.y, -0.12, 0.04);
    this.scene.fog.color.copy(p.fog);
    this.hemi.color.copy(p.hemiS); this.hemi.groundColor.copy(p.hemiG); this.hemi.intensity = p.hemiI;
    this.sun.color.copy(p.sun); this.sun.intensity = p.sunI;
    const w = this.water.u;
    w.uDeep.value.copy(p.deep); w.uShallow.value.copy(p.shallow); w.uFoam.value.copy(p.foam);
    w.uSkyTop.value.copy(p.top); w.uSkyHor.value.copy(p.hor);
    w.uSunDir.value.copy(t.day > 0.5 ? t.sunDir : t.moonDir);
    w.uSunCol.value.copy(p.sun); w.uSunI.value = t.day > 0.5 ? p.sunI : 0.8;
    RIM.color.value.copy(p.rim); RIM.strength.value = p.rimI;
    this.flies.material.opacity = p.night;
    this.fireBoost = 0.9 + p.night * 2.4;
    this.renderer.toneMappingExposure = p.exp;
  }

  /* ---------- veri eşitleme ---------- */
  sync(sessions, speciesFor) {
    for (const sid of [...this.islands.keys()]) {
      if (!sessions.has(sid)) { this.islands.get(sid).dispose(); this.islands.delete(sid); this.slots.delete(sid); this.isleDirty = true; }
    }
    const ordered = [...sessions.values()].sort((a, b) => a.started - b.started);
    for (const s of ordered) {
      let isl = this.islands.get(s.id);
      if (!isl) {
        const used = new Set(this.slots.values());
        let slot = 0;
        while (used.has(slot)) slot++;
        this.slots.set(s.id, slot);
        isl = new Island(this, s.id, slot);
        this.islands.set(s.id, isl);
      }
      const agents = [...s.agents.values()].sort((a, b) => a.started - b.started);
      const topo = agents.map((a) => `${a.id}>${a.parent || ''}`).join(',');
      let lay = null;
      if (topo !== isl.topo) {
        isl.topo = topo;
        lay = isl.layout(agents);
        isl.rebuild(lay);
        for (const c of this.crates) if (c.sid === s.id) c.body.wakeUp();
        this.isleDirty = true;
      }
      for (const id of [...isl.agents.keys()]) if (!s.agents.has(id)) { isl.agents.get(id).dispose(); isl.agents.delete(id); }
      const counts = {};
      let waiting = 0;
      for (const a of agents) {
        const species = speciesFor(s.id, a);
        const isRoot = !a.parent || !s.agents.has(a.parent) || a.parent === a.id;
        let v = isl.agents.get(a.id);
        if (!v) {
          v = new AgentView(this, isl, a, species, isRoot);
          isl.agents.set(a.id, v);
          const h = lay.homes.get(a.id);
          v.setHome(new THREE.Vector3(isl.center.x + h.x, 0, isl.center.z + h.z), true);
          if (a.status === 'waiting') { const last = [...(a.logs || [])].reverse().find((e) => e.type === 'msg'); if (last) v.say(last.text, 'waiting', true); }
        } else {
          v.a = a;
          if (v.species !== species || v.isRoot !== isRoot) { v.species = species; v.isRoot = isRoot; v.buildModel(); }
          if (lay) { const h = lay.homes.get(a.id); v.setHome(new THREE.Vector3(isl.center.x + h.x, 0, isl.center.z + h.z), false); }
        }
        v.tagName.textContent = a.name;
        v.tagTool.textContent = a.tool || '';
        v.tagTool.hidden = !a.tool || a.status !== 'working';
        const stale = this.isStale(a);
        const cls = `alabel st-${stale ? 'stale' : a.status}${v.isRoot ? ' root' : ''}`;
        if (v.cls !== cls) { v.cls = cls; v.labelEl.classList.remove(...[...v.labelEl.classList].filter((c) => c === 'alabel' || c.startsWith('st-') || c === 'root')); v.labelEl.classList.add(...cls.split(' ')); }
        const cs = stale ? 'idle' : a.status;
        counts[cs] = (counts[cs] || 0) + 1;
        if (a.status === 'waiting' || a.status === 'error') waiting++;
      }
      isl.setTag(s.name || s.id, counts, waiting);
    }
    if (this.isleDirty) this.refreshIsles();
  }

  refreshIsles() {
    this.isleDirty = false;
    const isl = [...this.islands.values()];
    const u = this.water.u;
    u.uIslN.value = Math.min(isl.length, MAX_ISLES);
    isl.slice(0, MAX_ISLES).forEach((I, i) => this.water.isles[i].set(I.center.x, I.center.z, I.radius + 1.34, I.ph1 || 0));
    if (!isl.length) return;
    for (let i = 0; i < 180; i++) {
      const I = isl[i % isl.length];
      const a = Math.random() * PI * 2, d = Math.random() * (I.radius + 0.5);
      this.flyBase.set([I.center.x + Math.cos(a) * d, 0.5 + Math.random() * 2, I.center.z + Math.sin(a) * d, Math.random() * 100], i * 4);
    }
  }

  view(sid, aid) { return this.islands.get(sid)?.agents.get(aid); }
  say(sid, aid, text, kind, persist) { this.view(sid, aid)?.say(text, kind, persist); }

  /** Yeni olaylar geldiğinde: araç kutuları, konfeti, toz. */
  notify(sid, aid, logs, prevStatus) {
    const v = this.view(sid, aid);
    if (!v || !v.body) return;
    let crates = 0;
    for (const e of logs) if (e.type === 'tool' && crates < 2) { this.spawnCrate(v, e.tool); crates++; }
    const st = v.a.status;
    if (prevStatus && prevStatus !== st) {
      if (st === 'done') { this.burstConfetti(v); v.reportT = this.T + 3.5; }
      if (st === 'error') this.dust(v.model.root.position, 14, 0xff6b6b);
      if (st === 'waiting') { const b = v.body; const l = b.linvel(); b.setLinvel({ x: l.x, y: 5, z: l.z }, true); }
    }
  }

  spawnCrate(v, tool) {
    const p = v.body.translation();
    const mesh = new THREE.Mesh(this.geo.crate, toolMaterial(tool));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.scene.add(mesh);
    const bd = RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x + (Math.random() - 0.5) * 0.4, p.y + 1.8, p.z + (Math.random() - 0.5) * 0.4)
      .setRotation(new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 3, Math.random() * 3, Math.random() * 3)))
      .setLinvel((Math.random() - 0.5) * 3, 2.5, (Math.random() - 0.5) * 3)
      .setAngvel({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 })
      .setLinearDamping(0.1).setAngularDamping(0.4);
    const body = this.world.createRigidBody(bd);
    this.world.createCollider(RAPIER.ColliderDesc.cuboid(0.17, 0.17, 0.17).setRestitution(0.35).setFriction(0.7).setDensity(0.4), body);
    this.crates.push({ mesh, body, born: this.T, sid: v.sid, die: 0 });
    const mine = this.crates.filter((c) => c.sid === v.sid && !c.die);
    if (mine.length > 24) mine[0].die = this.T;
    if (this.crates.length > 90) this.crates.find((c) => !c.die).die = this.T;
  }

  burstConfetti(v) {
    const p = v.body.translation();
    const colors = [0xff5d8f, 0xffd23f, 0x4ade80, 0x60a5fa, 0xa78bfa, 0xfb923c];
    for (let i = 0; i < 30; i++) {
      const mesh = new THREE.Mesh(this.geo.confetti, new THREE.MeshStandardMaterial({ color: colors[i % colors.length], emissive: colors[i % colors.length], emissiveIntensity: 0.6, side: THREE.DoubleSide, roughness: 0.4 }));
      mesh.layers.set(1);
      this.scene.add(mesh);
      const a = Math.random() * PI * 2, s = 1 + Math.random() * 2.2;
      const body = this.world.createRigidBody(RAPIER.RigidBodyDesc.dynamic().setTranslation(p.x, p.y + 1, p.z)
        .setLinvel(Math.cos(a) * s, 5 + Math.random() * 3.5, Math.sin(a) * s)
        .setAngvel({ x: (Math.random() - 0.5) * 20, y: (Math.random() - 0.5) * 20, z: (Math.random() - 0.5) * 20 })
        .setLinearDamping(1.6).setAngularDamping(0.5).setGravityScale(0.45));
      this.world.createCollider(RAPIER.ColliderDesc.cuboid(0.045, 0.008, 0.065).setDensity(0.2).setFriction(0.9).setCollisionGroups(0x00020001), body);
      this.confetti.push({ mesh, body, born: this.T });
    }
    this.opts.onSound?.('pop');
  }

  dust(pos, n = 8, color = 0xf3e8d0) {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * PI * 2;
      this.puffs.spawn(pos.clone().setY(pos.y + 0.1), { color, size: 0.3, vel: [Math.cos(a) * 1.4, 0.3, Math.sin(a) * 1.4], life: 0.7, grow: 2, opacity: 0.7 });
    }
  }

  splash(pos, k = 1) {
    for (let i = 0; i < 18 * k; i++) {
      const a = Math.random() * PI * 2, s = (0.8 + Math.random() * 1.6) * k;
      this.puffs.spawn(pos.clone().setY(WATER_Y + 0.1), { color: 0xdff6ff, size: 0.18 * Math.max(0.6, k), vel: [Math.cos(a) * s, (3 + Math.random() * 2.5) * k, Math.sin(a) * s], life: 1, grow: 1.4, gravity: 9, opacity: 0.95 });
    }
    for (let i = 0; i < 6 * k; i++) this.puffs.spawn(pos.clone().setY(WATER_Y + 0.05), { color: 0xffffff, size: (0.5 + i * 0.25) * k, vel: [0, 0, 0], life: 1.2, grow: 3, opacity: 0.4 });
    if (k >= 1) this.opts.onSound?.('splash');
  }

  /* ---------- seçim & kamera ---------- */
  setHover(key) {
    if (this.hoverKey === key) return;
    this.hoverKey = key;
    this.renderer.domElement.style.cursor = key ? 'grab' : '';
    for (const isl of this.islands.values()) for (const v of isl.agents.values()) v.labelEl.classList.toggle('hover', v.key === key);
    this.opts.onHover?.(key);
  }

  setSelected(sid, aid) {
    this.selKey = sid && aid ? `${sid}/${aid}` : null;
    for (const isl of this.islands.values()) for (const v of isl.agents.values()) v.labelEl.classList.toggle('sel', v.key === this.selKey);
  }

  flyTo(target, dist, polar, dur = 1.1) {
    const ctl = this.controls;
    const from = new THREE.Spherical().setFromVector3(this.camera.position.clone().sub(ctl.target));
    const to = new THREE.Spherical(dist, polar ?? from.phi, from.theta);
    let dT = to.theta - from.theta;
    dT = ((dT + PI) % (PI * 2) + PI * 2) % (PI * 2) - PI;
    to.theta = from.theta + dT;
    this.tween = { t: 0, dur: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0.01 : dur, fromT: ctl.target.clone(), toT: target.clone(), from, to };
  }

  overviewTarget() {
    const list = [...this.islands.values()];
    if (!list.length) return { c: new THREE.Vector3(), d: 60 };
    const box = new THREE.Box3();
    for (const i of list) box.expandByPoint(i.center.clone().addScalar(i.radius + 2)).expandByPoint(i.center.clone().addScalar(-i.radius - 2));
    const c = box.getCenter(new THREE.Vector3()).setY(0);
    const r = box.getSize(new THREE.Vector3()).length() / 2;
    return { c, d: Math.max(32, r / Math.sin((this.camera.fov * PI) / 360) * 0.95) };
  }

  focusOverview(intro) {
    this.focusSid = null;
    const { c, d } = this.overviewTarget();
    if (intro) { this.controls.target.copy(c); this.camera.position.set(c.x - 40, 260, c.z + 220); }
    this.flyTo(c, d, 0.82, intro ? 3.6 : 1.1);
  }

  focusIsland(sid, intro) {
    const isl = this.islands.get(sid);
    if (!isl) return;
    this.focusSid = sid;
    if (intro) { this.controls.target.copy(isl.center); this.camera.position.set(isl.center.x - 40, 240, isl.center.z + 200); }
    this.flyTo(isl.center.clone(), isl.radius * 2.4 + 8, 0.92, intro ? 3.6 : 1.1);
  }

  focusAgent(sid, aid, intro) {
    const v = this.view(sid, aid);
    if (!v || !v.body) return;
    this.focusSid = sid;
    const p = v.home;
    if (intro) { this.controls.target.copy(p); this.camera.position.set(p.x - 30, 200, p.z + 180); }
    this.flyTo(new THREE.Vector3(p.x, 0.6, p.z), 12.5, 0.98, intro ? 3.6 : 1.1);
  }

  /** Mini harita için özet. */
  minimap() {
    const isl = [...this.islands.values()].map((I) => ({
      sid: I.sid, x: I.center.x, z: I.center.z, r: I.radius, alert: I.alert, heat: I.heat,
      agents: [...I.agents.values()].map((v) => { const p = v.model.root.position; return { x: p.x, z: p.z, st: this.isStale(v.a) ? 'idle' : v.a.status, key: v.key }; }),
    }));
    const pts = [];
    const ray = new THREE.Raycaster();
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const hit = new THREE.Vector3();
      if (ray.ray.intersectPlane(plane, hit) && hit.distanceTo(this.camera.position) < 600) pts.push([hit.x, hit.z]);
      else { const d = ray.ray.direction.clone().setY(0).normalize().multiplyScalar(300); pts.push([this.camera.position.x + d.x, this.camera.position.z + d.z]); }
    }
    const t = this.controls.target;
    return { islands: isl, view: pts, target: [t.x, t.z], cam: [this.camera.position.x, this.camera.position.z] };
  }

  flyToPoint(x, z) { this.poke(); this.flyTo(new THREE.Vector3(x, 0, z), this.camera.position.distanceTo(this.controls.target), undefined, 0.9); }

  /* ---------- işaretçi ---------- */
  setNdc(e) {
    const r = this.renderer.domElement.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.camera);
  }

  pickAgent() {
    const roots = [];
    for (const isl of this.islands.values()) for (const v of isl.agents.values()) if (v.model.root.visible) roots.push(v.model.root);
    const hit = this.ray.intersectObjects(roots, true)[0];
    return hit?.object.userData.key || null;
  }

  viewByKey(key) { const i = key.indexOf('/'); return this.view(key.slice(0, i), key.slice(i + 1)); }

  screenOf(sid, aid) {
    const v = this.view(sid, aid);
    if (!v) return null;
    const q = v.model.root.position.clone().setY(v.model.root.position.y + v.model.height * 0.45).project(this.camera);
    const r = this.renderer.domElement.getBoundingClientRect();
    return { x: r.left + ((q.x + 1) / 2) * r.width, y: r.top + ((1 - q.y) / 2) * r.height };
  }

  pickIsland() {
    const meshes = [];
    for (const isl of this.islands.values()) meshes.push(...(isl.pickMeshes || []));
    const hit = this.ray.intersectObjects(meshes, false)[0];
    return hit ? { sid: hit.object.userData.sid, point: hit.point } : null;
  }

  onDown(e) {
    if (e.button !== 0) return;
    this.setNdc(e);
    const key = this.pickAgent();
    this.down = { x: e.clientX, y: e.clientY, key, t: performance.now() };
    if (key) { this.controls.enabled = false; this.renderer.domElement.setPointerCapture?.(e.pointerId); }
  }

  onMove(e) {
    this.setNdc(e);
    const d = this.down;
    if (d && d.key && !this.drag && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) this.startDrag(d.key);
    if (this.drag) {
      const pt = new THREE.Vector3();
      if (this.ray.ray.intersectPlane(this.drag.plane, pt)) this.drag.goal.copy(pt);
      return;
    }
    if (!d) this.setHover(this.pickAgent());
  }

  startDrag(key) {
    const v = this.viewByKey(key);
    if (!v || !v.body) return;
    v.dragged = true;
    v.body.setBodyType(RAPIER.RigidBodyType.KinematicPositionBased, true);
    const p = v.body.translation();
    this.drag = { v, plane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -2.2), goal: new THREE.Vector3(p.x, 2.2, p.z), pos: new THREE.Vector3(p.x, p.y, p.z), vel: new THREE.Vector3() };
    this.renderer.domElement.style.cursor = 'grabbing';
    this.opts.onToast?.(`${v.a.name} havada! Bırak, fırlasın 🌀`);
    this.opts.onSound?.('lift');
  }

  onUp(e) {
    const d = this.down;
    this.down = null;
    this.controls.enabled = true;
    if (this.drag) {
      const { v, vel } = this.drag;
      this.drag = null;
      v.dragged = false;
      v.body.setBodyType(RAPIER.RigidBodyType.Dynamic, true);
      vel.clampLength(0, 16);
      v.body.setLinvel({ x: vel.x, y: Math.max(vel.y, 1.5) + 2, z: vel.z }, true);
      v.thrown = this.T;
      this.renderer.domElement.style.cursor = this.hoverKey ? 'grab' : '';
      this.opts.onSound?.('throw');
      return;
    }
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) return;
    if (d.key) { const i = d.key.indexOf('/'); this.opts.onPickAgent?.(d.key.slice(0, i), d.key.slice(i + 1)); return; }
    if (e.target !== this.renderer.domElement) return;
    const hit = this.pickIsland();
    if (hit && hit.sid !== this.focusSid) this.opts.onPickIsland?.(hit.sid);
  }

  onDbl(e) {
    this.setNdc(e);
    const hit = this.pickIsland();
    if (hit) this.flyTo(hit.point.clone().setY(0), Math.max(6, this.camera.position.distanceTo(this.controls.target) * 0.55), undefined, 0.7);
  }

  /* ---------- döngü ---------- */
  tick() {
    const now = performance.now();
    const dt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.T += dt;
    const T = this.T;
    TIME.value = T;

    // kare hızı: otomatik kalitede gerekirse bir kademe düş
    const F = this.fps;
    F.frames++; F.t += dt;
    if (F.t >= 2.5) {
      F.value = F.frames / F.t; F.frames = 0; F.t = 0;
      if (this.autoQuality && T > 8 && !document.hidden) {
        F.low = F.value < 34 ? F.low + 1 : 0;
        if (F.low >= 2 && this.qualityName !== 'low') {
          F.low = 0;
          const next = this.qualityName === 'ultra' ? 'high' : 'low';
          this.setQuality(next);
          this.opts.onQuality?.(next, true);
        }
      }
    }

    if (this.tod.update(dt)) this.applyTod();

    if (this.drag) {
      const D = this.drag;
      const next = D.pos.clone().lerp(D.goal, 1 - Math.exp(-dt * 18));
      D.vel.copy(next).sub(D.pos).divideScalar(Math.max(dt, 1e-3)).multiplyScalar(0.6).add(D.vel.clone().multiplyScalar(0.4));
      D.pos.copy(next);
      D.v.body.setNextKinematicTranslation({ x: next.x, y: next.y, z: next.z });
    }

    this.acc += dt;
    let steps = 0;
    while (this.acc >= STEP && steps < 4) {
      for (const isl of this.islands.values()) for (const v of isl.agents.values()) v.control(STEP, T);
      this.world.step();
      this.acc -= STEP;
      steps++;
    }
    if (steps === 4) this.acc = 0;

    const cam = this.camera;
    const ctl = this.controls;
    let pi = 0;
    const push = PUSH.value;
    const views = [];
    for (const isl of this.islands.values()) {
      isl.update(dt, T);
      for (const v of isl.agents.values()) { v.sync(dt, T, cam); views.push(v); }
    }
    views.sort((a, b) => a.model.root.position.distanceToSquared(ctl.target) - b.model.root.position.distanceToSquared(ctl.target));
    for (const v of views) { if (pi >= MAX_PUSH) break; const p = v.model.root.position; push[pi++].set(p.x, p.z, 0, v.model.root.visible && p.y < 0.6 ? 1.0 : 0); }
    while (pi < MAX_PUSH) push[pi++].w = 0;

    for (let i = this.crates.length - 1; i >= 0; i--) {
      const c = this.crates[i];
      const p = c.body.translation(), q = c.body.rotation();
      c.mesh.position.set(p.x, p.y, p.z);
      c.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      if (!c.die && (T - c.born > 150 || p.y < -2)) { c.die = T; if (p.y < -1) this.splash(new THREE.Vector3(p.x, WATER_Y, p.z), 0.5); }
      if (c.die) {
        const k = 1 - (T - c.die) / 0.6;
        if (k <= 0) { this.scene.remove(c.mesh); this.world.removeRigidBody(c.body); this.crates.splice(i, 1); continue; }
        c.mesh.scale.setScalar(k);
      }
    }
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      const age = T - c.born;
      if (age > 4.5) { this.scene.remove(c.mesh); c.mesh.material.dispose(); this.world.removeRigidBody(c.body); this.confetti.splice(i, 1); continue; }
      const p = c.body.translation(), q = c.body.rotation();
      c.mesh.position.set(p.x, p.y, p.z);
      c.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      c.mesh.scale.setScalar(age > 3.5 ? 4.5 - age : 1);
    }
    this.puffs.update(dt);

    // balıklar ve martılar
    const isles = [...this.islands.values()];
    if (isles.length && T > this.nextFish) {
      const f = this.fishes.find((x) => x.t >= 1);
      if (f) f.launch(isles[Math.floor(Math.random() * isles.length)]);
      this.nextFish = T + 2.5 + Math.random() * 5;
    }
    for (const f of this.fishes) f.update(dt);
    this.birds.update(dt, T, isles.map((i) => i.center), this.tod);
    for (const b of this.birds.list) if (b.visible && b.position.distanceTo(this.camera.position) < 16) b.visible = false; // kameranın dibinden geçen martı görüntüyü kapatmasın

    // kamera
    if (this.tween) {
      const tw = this.tween;
      tw.t = Math.min(1, tw.t + dt / tw.dur);
      const k = ease(tw.t);
      ctl.target.lerpVectors(tw.fromT, tw.toT, k);
      const s = new THREE.Spherical(tw.from.radius + (tw.to.radius - tw.from.radius) * k, tw.from.phi + (tw.to.phi - tw.from.phi) * k, tw.from.theta + (tw.to.theta - tw.from.theta) * k);
      cam.position.copy(ctl.target).add(new THREE.Vector3().setFromSpherical(s));
      if (tw.t >= 1) this.tween = null;
    }
    ctl.autoRotate = this.cinematic && !this.tween && !this.drag && now - this.lastInput > 45000;
    ctl.update();
    if (Math.abs(this.insetNow - this.inset) > 0.5) { this.insetNow = damp(this.insetNow, this.inset, 8, dt); this.applyViewOffset(); }

    const dist = cam.position.distanceTo(ctl.target);
    this.sky.mesh.position.copy(cam.position);
    this.scene.fog.near = dist * 0.9 + 25;
    this.scene.fog.far = dist * 3.2 + 160;
    this.water.mesh.position.x = Math.round(ctl.target.x / 6.25) * 6.25;
    this.water.mesh.position.z = Math.round(ctl.target.z / 6.25) * 6.25;
    if (this.quality.clouds) {
      const oc = this.overviewTarget().c;
      this.clouds.update(dt, oc, cam.position, this.tod, ctl.target, isles.map((i) => ({ x: i.center.x, z: i.center.z, r: i.radius + 4 })));
    }

    const span = THREE.MathUtils.clamp(dist * 0.75, 14, 90);
    const sc = this.sun.shadow.camera;
    if (Math.abs(sc.right - span) / span > 0.1) { sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.far = span * 4 + 40; sc.updateProjectionMatrix(); }
    this.sun.position.copy(ctl.target).addScaledVector(this.tod.lightDir, span * 1.6 + 30);
    this.sun.target.position.copy(ctl.target);

    const near = isles.slice().sort((a, b) => a.center.distanceToSquared(ctl.target) - b.center.distanceToSquared(ctl.target));
    this.fireLights.forEach((l, i) => {
      const isl = near[i];
      if (!isl) { l.intensity = 0; return; }
      l.position.set(isl.center.x, 1.1 + isl.group.position.y, isl.center.z);
      l.intensity = isl.heat * this.fireBoost * (3.2 + Math.sin(T * 13 + i) * 0.4);
    });

    if (this.flies.material.opacity > 0.01) {
      const pa = this.flies.geometry.attributes.position, b = this.flyBase;
      for (let i = 0; i < 180; i++) {
        const o = b[i * 4 + 3];
        pa.setXYZ(i, b[i * 4] + Math.sin(T * 0.4 + o) * 0.8, b[i * 4 + 1] + Math.sin(T * 0.9 + o * 2) * 0.35, b[i * 4 + 2] + Math.cos(T * 0.35 + o) * 0.8);
      }
      pa.needsUpdate = true;
      this.flies.material.size = 0.26 + Math.sin(T * 3) * 0.06;
    }

    for (const isl of isles) {
      const d = cam.position.distanceTo(isl.center);
      const far = d > isl.radius * 2.4 + 20;
      isl.tagEl.classList.toggle('show', far || this.focusSid !== isl.sid);
      for (const v of isl.agents.values()) {
        const dv = cam.position.distanceTo(v.model.root.position);
        const important = v.a.status === 'waiting' || v.a.status === 'error' || v.key === this.selKey || v.key === this.hoverKey;
        const focused = this.focusSid === isl.sid;
        const farL = important ? dv > 75 : !focused && dv > 24;
        v.labelEl.classList.toggle('far', farL);
        v.bubbleOk = (focused && dv < 60) || dv < 30;
        v.labelEl.classList.toggle('mid', !important && !farL && dv > (focused ? 26 : 16));
      }
    }

    // minyatür odak: uzaktan bakınca daha belirgin
    const tilt = THREE.MathUtils.clamp((dist - 14) / 50, 0.15, 1.1); // yakında karakterler bulanıklaşmasın
    this.post.update(T, { tilt, center: 0.5, warm: this.tod.p.warm, night: this.tod.p.night });
    this.post.render();
    this.labels.render(this.scene, cam);
    this.portrait?.render(dt, T);
  }
}

/* ---------------- çekmecedeki canlı portre ---------------- */
export class Portrait {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.r.toneMapping = THREE.NeutralToneMapping;
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x556655, 1.5));
    const d = new THREE.DirectionalLight(0xfff1dc, 2.6);
    d.position.set(2, 3, 4);
    const back = new THREE.DirectionalLight(0x9fc4ff, 1.6);
    back.position.set(-3, 2, -3);
    this.scene.add(d, back);
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.75, 0.8, 0.12, 40), new THREE.MeshStandardMaterial({ color: 0x7cc46a, flatShading: true, roughness: 0.9 }));
    disc.position.y = -0.06;
    this.scene.add(disc);
    this.m = null;
    this.status = 'idle';
    this.active = false;
  }
  set(species, isRoot, aid) {
    if (this.m) this.scene.remove(this.m.root);
    this.m = buildAnimal(species);
    addAccessory(this.m, isRoot ? 'crown' : 'scarf', ACCENTS[hash(aid) % ACCENTS.length]);
    if (this.m.flying) this.m.root.position.y = 0.25;
    this.scene.add(this.m.root);
    const h = this.m.height;
    this.cam.position.set(0, h * 0.75, h * 2.6 + 0.6);
    this.cam.lookAt(0, h * 0.48, 0);
    this.active = true;
  }
  render(dt, T) {
    if (!this.active || !this.m) return;
    const c = this.r.domElement;
    if (!c.isConnected || !c.offsetParent) return;
    const w = c.clientWidth, h = c.clientHeight;
    if (c.width !== Math.round(w * this.r.getPixelRatio())) { this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
    this.m.root.rotation.y = Math.sin(T * 0.6) * 0.5;
    animateModel(this.m, { T, dt, status: this.status, speed: this.status === 'working' ? 1.2 : 0 });
    this.r.render(this.scene, this.cam);
  }
}
