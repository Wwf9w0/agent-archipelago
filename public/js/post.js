// Görüntü sonrası işleme: HDR + MSAA, bloom, minyatür (tilt-shift) odak, renk düzenleme, vinyet, gren.
import * as THREE from 'three';
import { EffectComposer } from '/vendor/addons/postprocessing/EffectComposer.js';
import { RenderPass } from '/vendor/addons/postprocessing/RenderPass.js';
import { ShaderPass } from '/vendor/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from '/vendor/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from '/vendor/addons/postprocessing/OutputPass.js';

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

const TiltShader = {
  uniforms: { tDiffuse: { value: null }, uDir: { value: new THREE.Vector2(1, 0) }, uRes: { value: new THREE.Vector2(1, 1) }, uAmount: { value: 1 }, uCenter: { value: 0.5 }, uBand: { value: 0.16 } },
  vertexShader: VERT,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uDir, uRes; uniform float uAmount, uCenter, uBand;
    varying vec2 vUv;
    void main(){
      float d = abs(vUv.y - uCenter);
      float k = smoothstep(uBand, uBand + 0.38, d) * uAmount;
      vec2 o = uDir / uRes * k;
      vec4 c = texture2D(tDiffuse, vUv) * 0.2270270270;
      c += texture2D(tDiffuse, vUv + o * 1.3846153846) * 0.3162162162;
      c += texture2D(tDiffuse, vUv - o * 1.3846153846) * 0.3162162162;
      c += texture2D(tDiffuse, vUv + o * 3.2307692308) * 0.0702702703;
      c += texture2D(tDiffuse, vUv - o * 3.2307692308) * 0.0702702703;
      gl_FragColor = c;
    }`,
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null }, uRes: { value: new THREE.Vector2(1, 1) }, uTime: { value: 0 },
    uSat: { value: 0.92 }, uCon: { value: 1.04 }, uVig: { value: 0.26 }, uGrain: { value: 0.016 }, uCA: { value: 0.0015 },
    uWarm: { value: 0 }, uLift: { value: 0 },
  },
  vertexShader: VERT,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uRes; uniform float uTime, uSat, uCon, uVig, uGrain, uCA, uWarm, uLift;
    varying vec2 vUv;
    void main(){
      vec2 cc = vUv - 0.5;
      float r2 = dot(cc, cc);
      vec2 off = cc * r2 * uCA * 4.0;
      vec3 col = vec3(texture2D(tDiffuse, vUv - off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv + off).b);
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col = (col - 0.5) * uCon + 0.5 + uLift;
      col *= vec3(1.0 + uWarm * 0.08, 1.0 + uWarm * 0.02, 1.0 - uWarm * 0.09);
      col *= 1.0 - uVig * smoothstep(0.12, 0.9, r2 * 1.9);
      float n = fract(sin(dot(vUv * uRes + fract(uTime * 7.31) * 97.0, vec2(12.9898, 78.233))) * 43758.5453);
      col += (n - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }`,
};

export const QUALITY = {
  ultra: { label: 'Ultra', dpr: 2, post: true, samples: 4, grass: 1, shadow: 4096, clouds: true },
  high: { label: 'Yüksek', dpr: 1.5, post: true, samples: 4, grass: 0.7, shadow: 2048, clouds: true },
  low: { label: 'Düşük', dpr: 1, post: false, samples: 0, grass: 0.3, shadow: 1024, clouds: false },
};

export class Post {
  constructor(renderer, scene, camera) {
    this.r = renderer; this.scene = scene; this.camera = camera;
    this.enabled = true;
    this.tiltAmount = 1;
  }
  build(q) {
    this.dispose();
    this.q = q;
    this.enabled = q.post;
    if (!q.post) return;
    const size = this.r.getSize(new THREE.Vector2());
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: q.samples });
    const c = new EffectComposer(this.r, rt);
    c.setPixelRatio(this.r.getPixelRatio());
    c.setSize(size.x, size.y);
    c.addPass(new RenderPass(this.scene, this.camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.3, 0.5, 1.2);
    c.addPass(this.bloom);
    this.tiltH = new ShaderPass(TiltShader); this.tiltH.uniforms.uDir.value.set(1, 0);
    this.tiltV = new ShaderPass(TiltShader); this.tiltV.uniforms.uDir.value.set(0, 1);
    c.addPass(this.tiltH); c.addPass(this.tiltV);
    c.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    c.addPass(this.grade);
    this.composer = c;
    this.resize();
  }
  resize() {
    if (!this.composer) return;
    const s = this.r.getSize(new THREE.Vector2());
    const pr = this.r.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(s.x, s.y);
    const rx = s.x * pr, ry = s.y * pr;
    for (const p of [this.tiltH, this.tiltV, this.grade]) p.uniforms.uRes.value.set(rx, ry);
  }
  update(T, { tilt, center, warm, night }) {
    if (!this.composer) return;
    const pr = this.r.getPixelRatio();
    for (const p of [this.tiltH, this.tiltV]) { p.uniforms.uAmount.value = tilt * pr; p.uniforms.uCenter.value = center; }
    const g = this.grade.uniforms;
    g.uTime.value = T;
    g.uWarm.value = warm;
    g.uSat.value = 0.9 + night * 0.05;
    g.uVig.value = 0.22 + night * 0.14;
    this.bloom.strength = 0.5 + night * 0.35;
  }
  render() {
    if (this.enabled && this.composer) this.composer.render();
    else this.r.render(this.scene, this.camera);
  }
  dispose() {
    if (this.composer) { this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose(); this.bloom?.dispose(); }
    this.composer = null;
  }
}
