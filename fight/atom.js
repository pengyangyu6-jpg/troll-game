/*
 * atom.js — 氮素术士 E「电子过载」的巨型氮原子
 *   原子核：7 个质子（橙红）+ 7 个中子（淡蓝白）挤成一团，术士就坐在它上面；
 *   K / L / M 三层电子轨道：发光的轨道线（十字交叉的两条带子，从哪个角度看都有宽度）
 *   + 一圈淡淡流动的电子云带；电子沿轨道转，身后拖着光点。
 *   吸收电子：L 层先补满到 8（N³⁻，八隅体），再多的电子只能挤进更外面、更大的 M 层 ——
 *   轨道一圈圈变大，原子越来越不稳定：核子抖得越来越厉害、原子核发白发烫、轨道扭曲摇摆、
 *   电子云忽明忽暗、电弧越来越多，地上的七角印（氮有 7 个质子）也跟着闪。
 */
import * as THREE from 'three';

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeBack = (u) => 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;
let seed = 9137;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + (b - a) * rnd();

/** RN：原子核半径（术士坐在上面）；MAX：最多吸收的电子数（0 → −11） */
export const ATOM = { RN: 0.57, MAX: 11, OCTET: 3 };

/** 轨道上的电子：白热的芯 → 青色 → 一圈深色描边（在淡色背景上也看得清），描边外透明 */
function electronTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.3, 'rgba(235,245,255,1)');
  gr.addColorStop(0.5, 'rgba(150,190,230,1)');
  gr.addColorStop(0.56, 'rgba(8,12,30,1)');
  gr.addColorStop(0.74, 'rgba(8,12,30,0.9)');
  gr.addColorStop(1, 'rgba(8,12,30,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function glowTex() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,1)');
  gr.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/* ---------- 着色器（所有 pow 的底数都先夹到 ≥ 0，避免 NaN） ---------- */
const UV_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
// 轨道线：深色的外鞘 + 炽亮的芯（普通混合：淡粉色地面上加法光会被洗掉，靠深色外鞘撑出对比，亮芯交给泛光）；
// 沿轨道有一道道往前流的亮纹；越不稳定越断续、越闪
const ORB_FS = `uniform vec3 uCol; uniform float uA, uT, uI, uFlash; varying vec2 vUv;
void main(){
  float x = vUv.x, e = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float core = smoothstep(0.5, 0.92, e), sheath = smoothstep(0.0, 0.4, e);
  float pulse = 0.7 + 0.3 * sin(x * 6.2832 * 3.0 - uT * 4.0);
  float dash = mix(1.0, 0.2 + 0.8 * step(0.38, fract(x * 46.0 + uT * 2.5)), uI);
  float flick = 1.0 - uI * 0.45 * (0.5 + 0.5 * sin(uT * 37.0 + x * 83.0));
  vec3 hot = uCol * (1.15 + 0.55 * pulse) * (1.0 + uFlash * 0.8);
  vec3 col = mix(vec3(0.01, 0.02, 0.07), hot, core * dash * flick);
  gl_FragColor = vec4(col, clamp(sheath * 0.9 * uA, 0.0, 1.0));
}`;
// 电子云带：轨道面上一圈淡淡的高斯光，带一颗颗闪烁的圆点（电子「可能在的地方」）
const BAND_FS = `uniform vec3 uCol; uniform float uA, uT, uI, uLen; varying vec2 vUv;
void main(){
  float x = vUv.x, y = vUv.y * 2.0 - 1.0;
  float g = exp(-y * y * 3.5);
  float n = 0.5 + 0.5 * sin(x * 6.2832 * 7.0 + uT * 1.7) * sin(x * 6.2832 * 3.0 - uT * 2.3 + y * 3.0);
  vec2 q = vec2(x * uLen, vUv.y * 6.0), id = floor(q), f = fract(q) - 0.5;
  float h = fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453);
  float tw = 0.5 + 0.5 * sin(uT * (3.0 + 6.0 * h) + h * 40.0);
  float dot = step(0.86 - uI * 0.08, h) * smoothstep(0.26, 0.12, length(f)) * tw;
  float a = (g * (0.3 + 0.7 * n) * 0.09 + dot * g * 0.9) * (1.0 + uI * 0.5 * sin(uT * 23.0 + x * 40.0));
  gl_FragColor = vec4(uCol * (0.8 + dot * 1.6), clamp(a * uA, 0.0, 1.0));
}`;
// 整颗原子外面一层电子云：边缘亮（菲涅耳），里面是一层很淡的深蓝（普通混合，让亮的轨道线更显眼）
const CLOUD_VS = `varying vec3 vN, vV, vP;
void main(){
  vP = position;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  vN = normalMatrix * normal;
  vV = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;
const CLOUD_FS = `uniform vec3 uCol; uniform float uA, uT, uI; varying vec3 vN, vV, vP;
void main(){
  vec3 n = normalize(vN + vec3(0.0, 1e-4, 0.0)), v = normalize(vV + vec3(0.0, 1e-4, 0.0));
  float f = 1.0 - clamp(abs(dot(n, v)), 0.0, 1.0);
  float rim = f * f * f;
  float wave = 0.85 + 0.15 * sin(vP.y * 9.0 - uT * 3.0) + uI * 0.25 * sin(uT * 29.0 + vP.x * 7.0);
  vec3 col = mix(vec3(0.015, 0.03, 0.09), uCol * 1.5, rim);
  gl_FragColor = vec4(col, clamp((0.07 + 0.08 * uI + rim * 0.55 * wave) * uA, 0.0, 1.0));
}`;
const ARC_FS = `uniform vec3 uCol; uniform float uA; varying vec2 vUv;
void main(){
  float e = 1.0 - abs(vUv.y * 2.0 - 1.0);
  float core = smoothstep(0.45, 0.9, e);
  vec3 col = mix(vec3(0.04, 0.01, 0.1), mix(uCol, vec3(3.4, 3.4, 3.6), core * core), core);
  gl_FragColor = vec4(col, clamp(smoothstep(0.0, 0.35, e) * uA, 0.0, 1.0));
}`;
// 地上的七角印：深蓝底 + 三圈轨道的投影 + 一正一反转的两个七边形 + 七条辐线 + 外圈刻度；越不稳定越偏紫、越闪
const SIGIL_VS = 'varying vec2 vL; void main(){ vL = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const SIGIL_FS = `uniform float uA, uT, uI, uK, uL, uM, uR; varying vec2 vL;
float line(float d, float w){ float q = d / w; return exp(-q * q); }
void main(){
  float r = length(vL), a = atan(vL.y, vL.x);
  if (r > uR) discard;
  float fade = 1.0 - smoothstep(uR * 0.86, uR, r);
  float rings = line(r - uK, 0.03) + line(r - uL, 0.035) + line(r - uM, 0.04) * step(0.01, uM);
  float sec = 6.2831853 / 7.0;
  float a1 = mod(a + uT * 0.25, sec) - sec * 0.5;
  float hept = line(r - uR * 0.8 * cos(sec * 0.5) / cos(a1), 0.035);
  float a2 = mod(-a + uT * 0.4, sec) - sec * 0.5;
  float hept2 = line(r - uR * 0.52 * cos(sec * 0.5) / cos(a2), 0.028);
  float spoke = line(abs(abs(a1) - sec * 0.5) * r, 0.022) * smoothstep(uR * 0.18, uR * 0.3, r) * (1.0 - smoothstep(uR * 0.74, uR * 0.8, r));
  float tk = step(0.5, fract(a / 6.2831853 * 84.0 - uT * 0.3)) * line(r - uR * 0.93, 0.05);
  float flick = 1.0 - uI * 0.5 * step(0.62, fract(sin(floor(uT * 18.0) * 3.7) * 43758.5));
  vec3 lineC = mix(vec3(0.45, 1.9, 3.0), vec3(2.6, 1.3, 3.2), uI);
  float lines = rings * 0.85 + hept + hept2 * 0.8 + spoke * 0.6 + tk * 0.5;
  vec3 col = vec3(0.01, 0.03, 0.08) + lineC * lines * flick;
  float alpha = (0.32 * (1.0 - r / uR) + 0.12) * fade + min(lines, 1.0) * 0.9 * fade;
  gl_FragColor = vec4(col, clamp(alpha * uA, 0.0, 1.0));
}`;

/* ---------- 轨道几何：沿圆周 N 个点，cross = 两条十字交叉的带子（4 顶点 / 点），否则一条轨道面内的带子 ---------- */
function stripGeo(N, cross) {
  const per = cross ? 4 : 2, uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    for (let k = 0; k < per; k++) uv.push(i / N, k % 2);
    if (i < N)
      for (let s = 0; s < per; s += 2) {
        const a = i * per + s, b = a + 1, c = a + per, d = c + 1;
        idx.push(a, b, c, b, d, c);
      }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((N + 1) * per * 3), 3).setUsage(THREE.DynamicDrawUsage));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
const ORB_N = 180;
// 三层轨道：半径、倾角（绕 x）、初始方位、进动速度、电子角速度、轨道色、电子色
const SHELLS = [
  { r: 1.2, tilt: 1.12, yaw: 0.0, prec: 0.45, speed: 3.4, col: [0.5, 1.7, 2.9], eCol: [1.6, 3.0, 3.4], eHex: ['#c4f6ff', '#5fe3ff', '#eafcff'] },
  { r: 1.95, tilt: 0.78, yaw: 2.1, prec: -0.32, speed: 2.1, col: [0.45, 1.3, 3.0], eCol: [1.4, 2.6, 3.6], eHex: ['#9fdcff', '#3d8bff', '#eafcff'] },
  { r: 2.8, tilt: 1.3, yaw: 4.2, prec: 0.2, speed: 1.3, col: [1.7, 0.95, 3.0], eCol: [2.6, 1.9, 3.6], eHex: ['#e2c9ff', '#b48cff', '#fff0ff'] },
];

export class GiantAtom {
  constructor(scene, sparks) {
    this.scene = scene;
    this.sparks = sparks;
    this.active = false;
    this.t = 0;
    this.n = 0;
    this.I = 0;
    this.extra = 0;
    this.squeeze = 1;
    this.alpha = 0;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    const glow = glowTex(), eTex = electronTex();
    this.glowTex = glow;
    // ---- 原子核：12 个核子排成二十面体 + 里面 2 个，共 7 质子 7 中子 ----
    this.nuc = new THREE.Group();
    this.group.add(this.nuc);
    const ph = (1 + Math.sqrt(5)) / 2;
    const ico = [[-1, ph, 0], [1, ph, 0], [-1, -ph, 0], [1, -ph, 0], [0, -1, ph], [0, 1, ph], [0, -1, -ph], [0, 1, -ph], [ph, 0, -1], [ph, 0, 1], [-ph, 0, -1], [-ph, 0, 1]].map((v) => new V3(...v).normalize().multiplyScalar(0.36));
    const packed = [...ico, new V3(0.09, 0.05, 0), new V3(-0.09, -0.05, 0)];
    const protons = new Set([0, 2, 5, 6, 9, 10, 12]);
    this.pMat = new THREE.MeshStandardMaterial({ color: 0xff6a45, roughness: 0.32, metalness: 0.08, emissive: new THREE.Color('#ff3a14'), emissiveIntensity: 0.5 });
    this.nMat = new THREE.MeshStandardMaterial({ color: 0xdfe9ff, roughness: 0.3, metalness: 0.1, emissive: new THREE.Color('#7fa8ff'), emissiveIntensity: 0.3 });
    const nGeo = new THREE.SphereGeometry(0.205, 24, 16);
    this.nucleons = packed.map((p, i) => {
      const m = new THREE.Mesh(nGeo, protons.has(i) ? this.pMat : this.nMat);
      m.castShadow = true;
      this.nuc.add(m);
      return { m, home: p.clone(), from: new V3(), delay: i * 0.028, ph: [rr(0, TAU), rr(0, TAU), rr(0, TAU)] };
    });
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: new THREE.Color(0.5, 1.4, 2.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 }));
    this.halo.renderOrder = 6;
    this.nuc.add(this.halo);
    this.light = new THREE.PointLight(0x5fd8ff, 0, 9, 1.6);
    this.group.add(this.light);
    // ---- 轨道 ----
    this.shells = SHELLS.map((S, k) => {
      const pivot = new THREE.Group(), tilt = new THREE.Group();
      pivot.add(tilt);
      this.group.add(pivot);
      const u = { uCol: { value: new THREE.Color(...S.col) }, uA: { value: 0 }, uT: { value: 0 }, uI: { value: 0 }, uFlash: { value: 0 } };
      const orb = new THREE.Mesh(stripGeo(ORB_N, true), new THREE.ShaderMaterial({ uniforms: u, vertexShader: UV_VS, fragmentShader: ORB_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      const bu = { uCol: { value: new THREE.Color(...S.col).multiplyScalar(0.9) }, uA: { value: 0 }, uT: { value: 0 }, uI: { value: 0 }, uLen: { value: 120 } };
      const band = new THREE.Mesh(stripGeo(ORB_N, false), new THREE.ShaderMaterial({ uniforms: bu, vertexShader: UV_VS, fragmentShader: BAND_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      for (const m of [band, orb]) {
        m.frustumCulled = false;
        m.renderOrder = m === orb ? 7 : 6;
        tilt.add(m);
      }
      return { S, k, pivot, tilt, orb, band, u, bu, es: [], spin: rr(0, TAU), r: S.r, rv: 0, vis: 0, flash: 0, ph: rr(0, TAU), eMat: new THREE.SpriteMaterial({ map: eTex, color: new THREE.Color(...S.eCol).multiplyScalar(0.95), depthWrite: false, transparent: true }) };
    });
    // ---- 外层电子云 ----
    this.cloudU = { uCol: { value: new THREE.Color(0.5, 1.5, 2.8) }, uA: { value: 0 }, uT: { value: 0 }, uI: { value: 0 } };
    this.cloud = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({ uniforms: this.cloudU, vertexShader: CLOUD_VS, fragmentShader: CLOUD_FS, transparent: true, depthWrite: false }));
    this.cloud.renderOrder = 5;
    this.group.add(this.cloud);
    // ---- 电弧（世界坐标，朝镜头的折线带） ----
    this.arcs = Array.from({ length: 10 }, () => {
      const u = { uCol: { value: new THREE.Color(1.2, 2.4, 3.4) }, uA: { value: 0 } };
      const m = new THREE.Mesh(stripGeo(13, false), new THREE.ShaderMaterial({ uniforms: u, vertexShader: UV_VS, fragmentShader: ARC_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      m.frustumCulled = false;
      m.renderOrder = 9;
      m.visible = false;
      scene.add(m);
      return { m, u, life: 0, age: 0, a: new V3(), b: new V3(), pts: Array.from({ length: 14 }, () => new V3()), regen: 0, w: 0.04 };
    });
    this.arcAcc = 0;
    // ---- 地上的七角印 ----
    this.sigU = { uA: { value: 0 }, uT: { value: 0 }, uI: { value: 0 }, uK: { value: 1.2 }, uL: { value: 1.95 }, uM: { value: 0 }, uR: { value: 3.9 } };
    const sg = new THREE.CircleGeometry(3.9, 128).rotateX(-Math.PI / 2);
    this.sigil = new THREE.Mesh(sg, new THREE.ShaderMaterial({ uniforms: this.sigU, vertexShader: SIGIL_VS, fragmentShader: SIGIL_FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.sigil.renderOrder = 3;
    this.sigil.visible = false;
    scene.add(this.sigil);
    this.sigA = 0;
    this._v = new V3();
    this._w = new V3();
  }
  get center() {
    return this.group.position;
  }
  /** 召唤：核子从四面八方飞来挤成原子核，轨道一层层张开 */
  begin(center) {
    this.active = true;
    this.t = 0;
    this.n = 0;
    this.I = 0;
    this.extra = 0;
    this.squeeze = 1;
    this.alpha = 1;
    this.group.visible = true;
    this.group.position.copy(center);
    this.group.scale.setScalar(1);
    this.sigil.visible = true;
    this.sigil.position.set(center.x, 0.035, center.z);
    for (const nc of this.nucleons) nc.from.set(rr(-1, 1), rr(-0.4, 1), rr(-1, 1)).normalize().multiplyScalar(rr(2.2, 3.4));
    for (const s of this.shells) {
      for (const e of s.es) s.tilt.remove(e.m);
      s.es = [];
      s.r = s.S.r;
      s.rv = 0;
      s.vis = 0;
      s.flash = 0;
    }
    // 中性氮原子：K 层 2 个、L 层 5 个
    for (let i = 0; i < 2; i++) this.addE(this.shells[0], (i / 2) * TAU, 0.38);
    for (let i = 0; i < 5; i++) this.addE(this.shells[1], (i / 5) * TAU, 0.5 + i * 0.04);
  }
  addE(s, ang, born = 0) {
    const m = new THREE.Sprite(s.eMat);
    m.renderOrder = 8;
    s.tilt.add(m);
    const e = { m, ang, born: this.t + born, pop: 0 };
    s.es.push(e);
    s.es.sort((a, b) => a.ang - b.ang);
    return e;
  }
  /** 下一颗电子要落进的轨道（L 没满进 L，满了进 M） */
  get recvShell() {
    return this.shells[this.n < ATOM.OCTET ? 1 : 2];
  }
  /** 那一层轨道上最大空隙的中点（相对自转的角度） */
  gapAngle(s) {
    if (!s.es.length) return 0;
    const a = s.es.map((e) => ((e.ang % TAU) + TAU) % TAU).sort((x, y) => x - y);
    let best = -1, at = 0;
    for (let i = 0; i < a.length; i++) {
      const nx = i + 1 < a.length ? a[i + 1] : a[0] + TAU, gap = nx - a[i];
      if (gap > best) {
        best = gap;
        at = a[i] + gap / 2;
      }
    }
    return at;
  }
  /** 轨道上角度 th（已含自转）处的局部坐标（带扭曲） */
  orbitLocal(s, th, out) {
    const I = this.I, t = this.t, r = s.r * (1 + I * (0.1 * Math.sin(3 * th + 2.3 * t + s.ph) + 0.05 * Math.sin(5 * th - 3.1 * t)));
    return out.set(Math.cos(th) * r, Math.sin(th) * r, s.r * I * 0.12 * Math.sin(2 * th + 1.7 * t + s.ph));
  }
  /** 下一颗电子的落点（世界坐标）：飞来的 e⁻ 一路追着它 */
  slotPos(out = new V3()) {
    const s = this.recvShell;
    this.orbitLocal(s, s.spin + this.gapAngle(s), out);
    return s.tilt.localToWorld(out);
  }
  /** 吸收一颗电子：返回 { shell, n }；满了返回 null */
  absorb() {
    if (!this.active || this.n >= ATOM.MAX) return null;
    const s = this.recvShell;
    this.n++;
    const e = this.addE(s, this.gapAngle(s));
    e.pop = 1;
    s.flash = 1;
    s.rv += s.k === 2 ? 2.2 : 1.4;
    if (s.k === 2 && s.es.length === 1) s.vis = Math.min(s.vis, 0.001);
    this.kick = 1;
    return { shell: s.k, n: this.n };
  }
  /** 所有电子当前的世界坐标（引爆时从这里甩出去） */
  electronPositions() {
    const out = [];
    for (const s of this.shells) for (const e of s.es) out.push(e.m.getWorldPosition(new V3()));
    return out;
  }
  hide() {
    this.active = false;
    this.group.visible = false;
    this.sigil.visible = false;
    this.light.intensity = 0;
    for (const a of this.arcs) {
      a.life = 0;
      a.m.visible = false;
    }
  }
  /** 七角印淡出（原子已经离开地面上空） */
  releaseSigil() {
    this.sigFade = true;
  }
  update(dt, cam) {
    if (!this.active) {
      if (this.sigil.visible) {
        this.sigA = Math.max(0, this.sigA - dt * 1.5);
        this.sigU.uA.value = this.sigA;
        if (this.sigA <= 0) this.sigil.visible = false;
      }
      return;
    }
    this.t += dt;
    const t = this.t, sp = this.sparks;
    const nI = this.n <= ATOM.OCTET ? 0 : (this.n - ATOM.OCTET) / (ATOM.MAX - ATOM.OCTET);
    this.I += (Math.max(nI, this.extra) - this.I) * (1 - Math.exp(-dt * 3));
    const I = this.I;
    this.kick = Math.max(0, (this.kick || 0) - dt * 4);
    this.group.scale.setScalar(this.squeeze);
    // ---- 原子核：飞来挤成一团；越不稳定抖得越厉害，心跳一样一下下鼓起来 ----
    const beat = 1 + (0.025 + 0.07 * I) * Math.pow(Math.max(0, Math.sin(t * (3 + 9 * I))), 8) + this.kick * 0.06;
    const jit = 0.004 + 0.07 * Math.pow(I, 1.5);
    for (const nc of this.nucleons) {
      const u = easeBack(smooth(0, 0.5, t - nc.delay));
      const p = nc.from.clone().lerp(nc.home, u).multiplyScalar(beat);
      p.x += jit * Math.sin(t * 31 + nc.ph[0]);
      p.y += jit * Math.sin(t * 27 + nc.ph[1]);
      p.z += jit * Math.sin(t * 35 + nc.ph[2]);
      nc.m.position.copy(p);
      nc.m.visible = t > nc.delay;
    }
    this.nuc.rotation.y += dt * (0.6 + 2.5 * I);
    this.nuc.rotation.x = Math.sin(t * 0.7) * 0.3;
    this.pMat.emissiveIntensity = 0.5 + 2.4 * I + this.kick * 0.8;
    this.nMat.emissiveIntensity = 0.3 + 1.8 * I + this.kick * 0.6;
    this.pMat.emissive.setRGB(1, 0.23 + 0.5 * I, 0.08 + 0.5 * I);
    const hot = new THREE.Color(0.5, 1.4, 2.6).lerp(new THREE.Color(2.6, 2.2, 2.9), I);
    this.halo.material.color.copy(hot);
    this.halo.scale.setScalar((1.7 + 1.3 * I + this.kick * 0.8) * (1 + 0.08 * Math.sin(t * 7)));
    this.halo.material.opacity = (0.32 + 0.25 * I) * this.alpha * smooth(0, 0.4, t);
    this.light.intensity = (5 + 8 * I) * smooth(0, 0.5, t) * this.alpha;
    this.light.color.setRGB(0.37 + 0.6 * I, 0.85, 1);
    // ---- 轨道 ----
    let outer = 0;
    const tmp = this._v;
    for (const s of this.shells) {
      const want = s.k === 0 ? smooth(0.25, 0.6, t) : s.k === 1 ? smooth(0.4, 0.78, t) : s.es.length ? 1 : 0;
      s.vis += (want - s.vis) * (1 - Math.exp(-dt * (s.k === 2 ? 5 : 9)));
      // 半径：L 每多一颗电子撑大一点，M 层随电子数和不稳定度一路变大；加一点弹簧回弹
      const base = s.k === 0 ? s.S.r : s.k === 1 ? s.S.r + 0.05 * Math.min(this.n, ATOM.OCTET) + 0.28 * I : s.S.r + 0.1 * Math.max(0, this.n - ATOM.OCTET) + 0.5 * I;
      s.rv += (base - s.r) * 60 * dt - s.rv * 9 * dt;
      s.r += s.rv * dt;
      const rShow = s.r * easeBack(clamp(s.vis, 0, 1));
      if (s.vis > 0.02) outer = Math.max(outer, rShow);
      s.spin += s.S.speed * (1 + 0.7 * I) * dt;
      s.pivot.rotation.y = s.S.yaw + t * s.S.prec * (1 + 1.5 * I);
      s.tilt.rotation.x = s.S.tilt + I * 0.28 * Math.sin(t * 2.6 + s.ph);
      s.tilt.rotation.z = I * 0.18 * Math.sin(t * 3.3 + s.ph * 2);
      s.flash = Math.max(0, s.flash - dt * 3);
      const vis = clamp(s.vis, 0, 1);
      s.orb.visible = s.band.visible = vis > 0.01;
      if (!s.orb.visible) {
        for (const e of s.es) e.m.visible = false;
        continue;
      }
      // 轨道线 + 电子云带（每帧按扭曲重算）
      const po = s.orb.geometry.attributes.position.array, pb = s.band.geometry.attributes.position.array, sc = rShow / Math.max(1e-3, s.r);
      const w = 0.055 * (1 + 0.5 * I), bw = 0.34 + 0.25 * I;
      let o = 0, ob = 0;
      for (let i = 0; i <= ORB_N; i++) {
        const th = (i / ORB_N) * TAU, c = Math.cos(th), sn = Math.sin(th);
        this.orbitLocal(s, th, tmp).multiplyScalar(sc);
        po[o++] = tmp.x - c * w; po[o++] = tmp.y - sn * w; po[o++] = tmp.z;
        po[o++] = tmp.x + c * w; po[o++] = tmp.y + sn * w; po[o++] = tmp.z;
        po[o++] = tmp.x; po[o++] = tmp.y; po[o++] = tmp.z - w;
        po[o++] = tmp.x; po[o++] = tmp.y; po[o++] = tmp.z + w;
        pb[ob++] = tmp.x - c * bw; pb[ob++] = tmp.y - sn * bw; pb[ob++] = tmp.z;
        pb[ob++] = tmp.x + c * bw; pb[ob++] = tmp.y + sn * bw; pb[ob++] = tmp.z;
      }
      s.orb.geometry.attributes.position.needsUpdate = true;
      s.band.geometry.attributes.position.needsUpdate = true;
      s.u.uA.value = vis * this.alpha;
      s.u.uT.value = t + s.k;
      s.u.uI.value = I;
      s.u.uFlash.value = s.flash;
      s.bu.uA.value = vis * this.alpha * (0.8 + 0.4 * I);
      s.bu.uT.value = t + s.k * 2;
      s.bu.uI.value = I;
      s.bu.uLen.value = Math.round((TAU * rShow) / 0.11);
      // 电子：慢慢滑到均匀分布；新来的那颗先鼓一下
      const nE = s.es.length;
      if (nE) {
        const anchor = s.es[0].ang;
        s.es.forEach((e, i) => {
          const tgt = anchor + (i / nE) * TAU;
          if (i) e.ang += (tgt - e.ang) * (1 - Math.exp(-dt * 5));
          e.pop = Math.max(0, e.pop - dt * 2.5);
          const th = s.spin + e.ang + I * 0.25 * Math.sin(t * 9 + i * 2.1);
          this.orbitLocal(s, th, e.m.position).multiplyScalar(sc);
          const show = t >= e.born;
          e.m.visible = show;
          e.m.scale.setScalar(0.34 * (show ? smooth(e.born, e.born + 0.15, t) : 0) * (1 + e.pop * 1.4) * (1 + 0.12 * Math.sin(t * 20 + i)));
          // 拖尾的光点；越不稳定越容易「漏」出火花
          if (show && dt > 0 && sp) {
            const wp = e.m.getWorldPosition(this._w);
            sp.emit(wp, new V3(rr(-0.2, 0.2), rr(-0.2, 0.2), rr(-0.2, 0.2)), { color: s.S.eHex[(rnd() * 3) | 0], i: rr(2.4, 3.4), size: rr(0.025, 0.04), life: rr(0.16, 0.3), drag: 3 });
            if (I > 0.35 && rnd() < dt * 3 * I) sp.emit(wp, wp.clone().sub(this.group.position).normalize().multiplyScalar(rr(2, 5)).add(new V3(0, rr(0, 1.5), 0)), { color: s.S.eHex[(rnd() * 3) | 0], i: 4, size: 0.04, stretch: 0.04, life: rr(0.2, 0.4), drag: 2.5 });
          }
        });
      }
    }
    // ---- 外层电子云 ----
    this.cloud.scale.setScalar(Math.max(0.01, outer * 1.12));
    this.cloudU.uA.value = smooth(0.4, 0.9, t) * this.alpha;
    this.cloudU.uT.value = t;
    this.cloudU.uI.value = I;
    this.cloudU.uCol.value.setRGB(0.5 + 1.2 * I, 1.5 - 0.3 * I, 2.8);
    // ---- 电弧：不稳定度越高越多；临界时满天都是 ----
    this.arcAcc += dt * (I * 16 + (I > 0.85 ? 12 : 0) + this.kick * 4);
    while (this.arcAcc >= 1) {
      this.arcAcc -= 1;
      this.spawnArc();
    }
    this.updateArcs(dt, cam);
    // ---- 七角印 ----
    this.sigA += ((this.sigFade ? 0 : 1) - this.sigA) * (1 - Math.exp(-dt * 4));
    const S0 = this.shells;
    this.sigU.uA.value = this.sigA * smooth(0, 0.5, t);
    this.sigU.uT.value = t;
    this.sigU.uI.value = I;
    this.sigU.uK.value = S0[0].r * 0.9;
    this.sigU.uL.value = S0[1].r * 0.9;
    this.sigU.uM.value = S0[2].vis > 0.05 ? S0[2].r * 0.9 : 0;
    this.sigU.uR.value = 3.9;
  }
  spawnArc() {
    const a = this.arcs.find((x) => x.life <= 0);
    if (!a) return;
    const es = [];
    for (const s of this.shells) if (s.vis > 0.3) for (const e of s.es) if (e.m.visible) es.push(e.m);
    if (!es.length) return;
    const from = es[(rnd() * es.length) | 0].getWorldPosition(new V3());
    // 一半从电子劈回原子核，一半在两颗电子之间跳
    if (rnd() < 0.5) a.b.copy(this.group.position).add(new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize().multiplyScalar(ATOM.RN * 0.9 * this.squeeze));
    else a.b.copy(es[(rnd() * es.length) | 0].getWorldPosition(new V3()));
    a.a.copy(from);
    a.life = rr(0.08, 0.17);
    a.age = 0;
    a.regen = 0;
    a.w = rr(0.035, 0.06);
    a.u.uCol.value.setRGB(...(rnd() < 0.5 ? [1.2, 2.4, 3.4] : [2.4, 1.6, 3.4]));
  }
  updateArcs(dt, cam) {
    const view = new V3(), tan = new V3(), side = new V3();
    for (const a of this.arcs) {
      if (a.life <= 0) continue;
      a.age += dt;
      if (a.age >= a.life) {
        a.life = 0;
        a.m.visible = false;
        continue;
      }
      a.regen -= dt;
      const N = a.pts.length, d = a.b.clone().sub(a.a), len = d.length();
      if (a.regen <= 0) {
        a.regen = 0.035;
        const n1 = new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).cross(d).normalize(), n2 = n1.clone().cross(d).normalize();
        for (let i = 0; i < N; i++) {
          const u = i / (N - 1), amp = Math.sin(Math.PI * u) * len * 0.16;
          a.pts[i].copy(a.a).addScaledVector(d, u).addScaledVector(n1, rr(-1, 1) * amp).addScaledVector(n2, rr(-1, 1) * amp);
        }
      }
      const p = a.m.geometry.attributes.position.array;
      for (let i = 0; i < N; i++) {
        tan.subVectors(a.pts[Math.min(N - 1, i + 1)], a.pts[Math.max(0, i - 1)]);
        view.subVectors(cam.position, a.pts[i]);
        side.crossVectors(tan, view).normalize().multiplyScalar(a.w);
        p[i * 6] = a.pts[i].x - side.x;
        p[i * 6 + 1] = a.pts[i].y - side.y;
        p[i * 6 + 2] = a.pts[i].z - side.z;
        p[i * 6 + 3] = a.pts[i].x + side.x;
        p[i * 6 + 4] = a.pts[i].y + side.y;
        p[i * 6 + 5] = a.pts[i].z + side.z;
      }
      a.m.geometry.attributes.position.needsUpdate = true;
      a.u.uA.value = (1 - a.age / a.life) * this.alpha * (0.7 + 0.3 * rnd());
      a.m.visible = true;
    }
  }
}

/* ------------------------------------------------------------------ */
/* 原子核爆炸：火球（白芯 → 青 → 紫，夹着质子的橙色火星）、冲击波穹顶、          */
/* 三圈轨道被炸开向外飞、一道等离子光柱、地上留下一圈电子灼烧的焦痕。            */
/* ------------------------------------------------------------------ */
const NOISE = `float h3(vec3 p){ return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
float vn(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3(i), h3(i + vec3(1,0,0)), f.x), mix(h3(i + vec3(0,1,0)), h3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3(i + vec3(0,0,1)), h3(i + vec3(1,0,1)), f.x), mix(h3(i + vec3(0,1,1)), h3(i + vec3(1,1,1)), f.x), f.y), f.z);
}`;
// 火球：普通混合。外层是翻滚的深紫色等离子烟（在淡色地面上撑出轮廓），里面是白热 → 青色的芯，
// 夹着质子碎片的橙色火星；冷却时芯先暗下去，只剩紫烟慢慢散掉
const BALL_FS = `uniform float uA, uT, uHeat; varying vec3 vN, vV, vP;
${NOISE}
void main(){
  vec3 n = normalize(vN + vec3(0.0, 1e-4, 0.0)), v = normalize(vV + vec3(0.0, 1e-4, 0.0));
  float c = clamp(abs(dot(n, v)), 0.0, 1.0);
  float tur = vn(vP * 3.2 + vec3(0.0, -uT * 2.5, uT)) * 0.6 + vn(vP * 7.5 - vec3(uT * 3.0)) * 0.4;
  float core = smoothstep(0.6, 0.97, c + (tur - 0.5) * 0.4) * uHeat;
  vec3 smoke = mix(vec3(0.025, 0.01, 0.08), vec3(0.16, 0.06, 0.36), tur);
  vec3 hot = mix(vec3(0.35, 1.5, 2.5), vec3(3.2, 3.2, 3.5), smoothstep(0.9, 1.0, c));
  vec3 col = mix(smoke, hot, core);
  col += vec3(3.2, 1.2, 0.3) * smoothstep(0.7, 0.84, tur) * (1.0 - core) * uHeat;
  float edge = smoothstep(0.0, 0.3, c + (tur - 0.5) * 0.35);
  gl_FragColor = vec4(col, clamp(edge * (0.86 + 0.14 * core) * uA, 0.0, 1.0));
}`;
const DOME_FS = `uniform float uA; uniform vec3 uCol; varying vec3 vN, vV, vP;
void main(){
  vec3 n = normalize(vN + vec3(0.0, 1e-4, 0.0)), v = normalize(vV + vec3(0.0, 1e-4, 0.0));
  float f = 1.0 - clamp(abs(dot(n, v)), 0.0, 1.0);
  float rim = f * f * f * f;
  float ground = smoothstep(-0.05, 0.25, vP.y);
  gl_FragColor = vec4(uCol * (0.5 + rim), clamp((rim * 0.75 + 0.015) * ground * uA, 0.0, 1.0));
}`;
const COL_VS = 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }';
const COL_FS = `uniform float uA, uT; varying vec2 vUv; varying vec3 vN, vV;
void main(){
  vec3 n = normalize(vN + vec3(0.0, 1e-4, 0.0)), v = normalize(vV + vec3(0.0, 1e-4, 0.0));
  float c = clamp(abs(dot(n, v)), 0.0, 1.0);
  float y = vUv.y, top = 1.0 - smoothstep(0.55, 1.0, y), bot = smoothstep(0.0, 0.06, y);
  float st = 0.65 + 0.35 * sin(vUv.x * 6.2832 * 9.0 + y * 14.0 - uT * 16.0);
  vec3 col = mix(vec3(0.6, 2.0, 3.2), vec3(3.2, 3.2, 3.4), c * c);
  gl_FragColor = vec4(col, clamp(c * c * top * bot * st * uA, 0.0, 1.0));
}`;
// 地上的焦痕：普通混合的深色底（亮色加法在粉色地面上会被洗掉）+ 一圈还在发光的电子灼痕 + 放射状的焦纹
const SCORCH_FS = `uniform float uA, uHeat, uT; varying vec2 vL;
${NOISE}
float line(float d, float w){ float q = d / w; return exp(-q * q); }
void main(){
  float r = length(vL), a = atan(vL.y, vL.x);
  if (r > 1.0) discard;
  float n = vn(vec3(vL * 6.0, 0.0)) * 0.6 + vn(vec3(vL * 17.0, 3.0)) * 0.4;
  float streak = 0.5 + 0.5 * sin(a * 23.0 + sin(a * 7.0) * 2.0 + n * 3.0);
  float edge = 1.0 - smoothstep(0.55 + n * 0.25, 1.0, r);
  float dark = edge * (0.55 + 0.3 * streak) * (0.75 + 0.25 * n);
  float rim = line(r - (0.72 + 0.1 * n), 0.05) + line(r - 0.36 - 0.06 * n, 0.03) * 0.6;
  float rays = line(abs(sin(a * 9.0 + n * 1.5)), 0.08) * smoothstep(0.15, 0.35, r) * (1.0 - smoothstep(0.6, 0.85, r));
  vec3 glow = mix(vec3(0.6, 1.9, 3.2), vec3(2.6, 1.0, 3.2), n) * (rim + rays * 0.7) * uHeat * (0.8 + 0.2 * sin(uT * 9.0 + a * 5.0));
  vec3 col = vec3(0.012, 0.01, 0.03) + glow;
  gl_FragColor = vec4(col, clamp((dark * 0.78 + min(rim + rays * 0.7, 1.0) * uHeat * 0.9) * uA, 0.0, 1.0));
}`;
const SCORCH_VS = 'varying vec2 vL; void main(){ vL = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';

export class AtomBlast {
  constructor(scene) {
    this.scene = scene;
    this.t = 99;
    this.g = new THREE.Group();
    this.g.visible = false;
    scene.add(this.g);
    const add = (geo, u, vs, fs, opts = {}) => {
      const m = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: vs, fragmentShader: fs, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, ...opts }));
      m.frustumCulled = false;
      this.g.add(m);
      return m;
    };
    this.bu = { uA: { value: 0 }, uT: { value: 0 }, uHeat: { value: 1 } };
    this.ball = add(new THREE.SphereGeometry(1, 64, 40), this.bu, CLOUD_VS, BALL_FS, { blending: THREE.NormalBlending });
    this.ball.renderOrder = 8;
    this.du = { uA: { value: 0 }, uCol: { value: new THREE.Color(1.4, 2.4, 3.2) } };
    this.dome = add(new THREE.SphereGeometry(1, 64, 40), this.du, CLOUD_VS, DOME_FS, { side: THREE.DoubleSide });
    this.dome.renderOrder = 8;
    this.cu = { uA: { value: 0 }, uT: { value: 0 } };
    this.col = add(new THREE.CylinderGeometry(1, 1, 1, 48, 1, true).translate(0, 0.5, 0), this.cu, COL_VS, COL_FS, { side: THREE.DoubleSide });
    this.col.renderOrder = 8;
    this.rings = SHELLS.map((S) => {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.014, 6, 160), new THREE.MeshBasicMaterial({ color: new THREE.Color(...S.col).multiplyScalar(1.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.renderOrder = 8;
      this.g.add(m);
      return { m, S };
    });
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex(), color: new THREE.Color(2.6, 2.8, 3.2), blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, transparent: true }));
    this.flash.renderOrder = 15;
    this.g.add(this.flash);
    // 焦痕（地面）
    this.su = { uA: { value: 0 }, uHeat: { value: 0 }, uT: { value: 0 } };
    this.scorch = new THREE.Mesh(new THREE.CircleGeometry(1, 96).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ uniforms: this.su, vertexShader: SCORCH_VS, fragmentShader: SCORCH_FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }));
    this.scorch.renderOrder = 3;
    this.scorch.visible = false;
    scene.add(this.scorch);
    this.st = 99;
  }
  /** at：爆心；k：0–1 威力（吸收的电子越多越大）；tilts：三圈轨道当时的朝向 */
  fire(at, k = 1, tilts = null) {
    this.t = 0;
    this.k = k;
    this.at = at.clone();
    this.g.visible = true;
    this.g.position.copy(at);
    this.rings.forEach((r, i) => {
      if (tilts && tilts[i]) r.m.quaternion.copy(tilts[i]);
      else r.m.rotation.set(r.S.tilt, r.S.yaw, 0);
    });
    this.st = 0;
    this.scorch.visible = true;
    this.scorch.position.set(at.x, 0.03, at.z);
    this.scorch.scale.setScalar(5.2 + 2.2 * k);
  }
  get busy() {
    return this.t < 2.2;
  }
  update(dt) {
    if (this.st < 9) {
      this.st += dt;
      this.su.uA.value = 1 - smooth(4.5, 8, this.st);
      this.su.uHeat.value = Math.exp(-this.st * 0.6) * (0.4 + 0.6 * this.k);
      this.su.uT.value = this.st;
      if (this.st >= 9) this.scorch.visible = false;
    }
    if (this.t > 2.4) {
      this.g.visible = false;
      return;
    }
    this.t += dt;
    const t = this.t, k = this.k, S = 1 + 0.35 * k;
    // 火球：0.22 秒内胀满，之后慢慢变大、冷却、淡出；略扁（贴着地面往外滚）
    const grow = 1 - Math.pow(1 - smooth(0, 0.24, t), 2);
    const R = (0.3 + 2.9 * grow + 0.6 * t) * S;
    this.ball.scale.set(R, R * 0.86, R);
    this.ball.position.y = R * 0.1;
    this.bu.uA.value = (1 - smooth(0.6, 1.6, t)) * smooth(0, 0.03, t);
    this.bu.uHeat.value = 1 - smooth(0.12, 0.8, t);
    this.bu.uT.value = t;
    // 冲击波穹顶：比火球快得多
    const D = (0.5 + 11 * (1 - Math.pow(1 - smooth(0, 0.55, t), 3))) * S;
    this.dome.scale.setScalar(D);
    this.du.uA.value = 1 - smooth(0.2, 0.6, t);
    // 等离子光柱
    const H = (2 + 13 * (1 - Math.pow(1 - smooth(0.02, 0.4, t), 2))) * S;
    const cr = (1.0 - 0.7 * smooth(0, 0.9, t)) * S;
    this.col.scale.set(cr, H, cr);
    this.cu.uA.value = 0.8 * (1 - smooth(0.4, 1.3, t)) * smooth(0, 0.05, t);
    this.cu.uT.value = t;
    // 三圈轨道被炸开：各自沿原来的朝向越飞越大、越来越淡，还会翻转一点
    this.rings.forEach((r, i) => {
      const rr2 = (1.5 + i * 0.9) * (1 + 6.5 * (1 - Math.pow(1 - smooth(0, 0.9 + i * 0.15, t), 2))) * S;
      r.m.scale.setScalar(rr2);
      r.m.rotateX(dt * (0.6 + i * 0.3));
      r.m.material.opacity = (1 - smooth(0.25, 1.1 + i * 0.2, t)) * smooth(0, 0.03, t);
    });
    this.flash.scale.setScalar((5 + 4 * k) * (0.6 + 0.4 * smooth(0, 0.05, t)));
    this.flash.material.opacity = 0.85 * (1 - smooth(0.01, 0.16, t));
  }
}
