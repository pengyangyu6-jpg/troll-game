/*
 * fx.js — 战斗特效
 *   RoseFX   蔷薇：弯曲的藤蔓沿路径“生长”（着色器裁切），藤上花朵与复叶瞬间绽放，
 *            之后凋零（变褐、下垂、花瓣掉落、藤蔓碎散）或被一阵风吹散成花瓣；
 *            E 技能时八条藤从画面外伸进来缠上刀身（附魔）。
 *   Sparks   光效粒子：沿速度拉长的发光光点，用于命中火花、刀光碎光、藤蔓生长的光头、
 *            汇聚 / 环形冲击 / 沿路径流动的光流，引导视线。
 *   SlashFX  刀光拖尾、巨大新月斩、命中闪光、地面冲击环。
 *   ScreenFX 全屏后期：横向斩线、画面错位、色散、闪白、蔷薇色暗角。
 * 所有藤蔓路径都带弯曲（正弦摆动 + 末端卷须），不会是直线。
 */
import * as THREE from 'three';
import { createBloomGeometries, createLeafGeometries, createPetalGeometry, getMaterials, mulberry32 } from '../roses/rose-vine.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const rnd = mulberry32(20261201);
const rr = (a, b) => a + (b - a) * rnd();
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const outBack = (x) => {
  x = clamp(x, 0, 1);
  const c1 = 1.9, c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
};
const outCubic = (x) => 1 - (1 - clamp(x, 0, 1)) ** 3;
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
const WHITE = new THREE.Color(1, 1, 1);

export const ROSE_TINTS = ['#b3102e', '#c51f40', '#8f0a24', '#a8122d', '#d24a6c', '#b81636'].map((c) => new THREE.Color(c));
const WITHER_PETAL = new THREE.Color('#5c3826');
const WITHER_GREEN = new THREE.Color('#6e5a32');
const LEAF_PETAL = new THREE.Color('#3f6a2a');

/* ------------------------------------------------------------------ */
/* 实例池                                                              */
/* ------------------------------------------------------------------ */
class Pool {
  constructor(scene, parts, max, shadow = true) {
    this.max = max;
    this.meshes = parts.map(({ geo, mat }) => {
      const m = new THREE.InstancedMesh(geo, mat, max);
      m.frustumCulled = false;
      m.castShadow = shadow;
      m.receiveShadow = true;
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      for (let i = 0; i < max; i++) {
        m.setMatrixAt(i, ZERO);
        m.setColorAt(i, WHITE);
      }
      m.count = 0;
      scene.add(m);
      return m;
    });
    this.free = [];
    for (let i = max - 1; i >= 0; i--) this.free.push(i);
    this.used = new Set();
  }
  alloc() {
    if (!this.free.length) return -1;
    const i = this.free.pop();
    this.used.add(i);
    return i;
  }
  release(i) {
    if (i < 0 || !this.used.has(i)) return;
    this.used.delete(i);
    for (const m of this.meshes) m.setMatrixAt(i, ZERO);
    this.free.push(i);
  }
  set(i, mat, c0, c1) {
    const [a, b] = this.meshes;
    a.setMatrixAt(i, mat);
    if (c0) a.setColorAt(i, c0);
    if (b) {
      b.setMatrixAt(i, mat);
      if (c1) b.setColorAt(i, c1);
    }
  }
  flush() {
    let hi = -1;
    for (const i of this.used) if (i > hi) hi = i;
    for (const m of this.meshes) {
      m.count = hi + 1;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }
}

/* ------------------------------------------------------------------ */
/* 藤蔓：几何 + 生长 / 凋零 / 溶解着色器                                  */
/* ------------------------------------------------------------------ */
const NOISE_GLSL = `
float h31(vec3 p){ p = fract(p * 0.3183099 + vec3(0.11, 0.17, 0.13)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vn(vec3 x){ vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h31(i), h31(i + vec3(1,0,0)), f.x), mix(h31(i + vec3(0,1,0)), h31(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h31(i + vec3(0,0,1)), h31(i + vec3(1,0,1)), f.x), mix(h31(i + vec3(0,1,1)), h31(i + vec3(1,1,1)), f.x), f.y), f.z); }`;

function vineMaterials() {
  const u = { uGrow: { value: 0 }, uTaper: { value: 0.05 }, uWither: { value: 0 }, uDissolve: { value: 0 }, uWitherCol: { value: new THREE.Color('#4d3321') } };
  const growVS = (vs) =>
    vs
      .replace('#include <common>', '#include <common>\nattribute float aT; attribute vec3 aSpine; uniform float uGrow, uTaper; varying vec3 vWP;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat gk = clamp((uGrow - aT) / uTaper, 0.0, 1.0);\ntransformed = mix(aSpine, transformed, gk);\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;');
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.46, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = growVS(sh.vertexShader);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uWither, uDissolve; uniform vec3 uWitherCol; varying vec3 vWP;\n${NOISE_GLSL}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
float wl = dot(diffuseColor.rgb, vec3(0.3, 0.5, 0.2));
diffuseColor.rgb = mix(diffuseColor.rgb, uWitherCol * (0.55 + 1.2 * wl), uWither);
float dn = vn(vWP * 6.0) * 0.6 + vn(vWP * 21.0) * 0.4;
float th = uDissolve * 1.1 - 0.05;
if (dn < th) discard;
diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.09, 0.035, 0.02), (1.0 - smoothstep(0.0, 0.07, dn - th)) * step(0.001, uDissolve));`
      );
  };
  m.customProgramCacheKey = () => 'vine-grow';
  const d = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  d.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = growVS(sh.vertexShader);
  };
  d.customProgramCacheKey = () => 'vine-grow-depth';
  return { mat: m, depth: d, u };
}

function frames(pts) {
  const n = pts.length, T = [], N = [], B = [];
  for (let k = 0; k < n; k++) T.push(new V3().subVectors(pts[Math.min(n - 1, k + 1)], pts[Math.max(0, k - 1)]).normalize());
  let n0 = new V3(0, 1, 0).addScaledVector(T[0], -T[0].y);
  if (n0.lengthSq() < 1e-4) n0.set(1, 0, 0).addScaledVector(T[0], -T[0].x);
  N.push(n0.normalize());
  B.push(new V3().crossVectors(T[0], N[0]));
  const ax = new V3();
  for (let k = 1; k < n; k++) {
    const nk = N[k - 1].clone();
    ax.crossVectors(T[k - 1], T[k]);
    const s = ax.length();
    if (s > 1e-6) nk.applyAxisAngle(ax.divideScalar(s), Math.atan2(s, T[k - 1].dot(T[k])));
    nk.addScaledVector(T[k], -nk.dot(T[k])).normalize();
    N.push(nk);
    B.push(new V3().crossVectors(T[k], nk));
  }
  return { T, N, B };
}

const C_STEM = new THREE.Color('#3e5f22'), C_STEM2 = new THREE.Color('#5a6a2a'), C_TIP = new THREE.Color('#7a2c2c'), C_THORN = new THREE.Color('#7a3a2a'), C_THORN_TIP = new THREE.Color('#d8b98a');

class Vine {
  constructor(scene, pts, { r0 = 0.085, r1 = 0.022, thorns = true, thornLast = Infinity } = {}) {
    this.pts = pts;
    const n = pts.length;
    this.s = [0];
    for (let k = 1; k < n; k++) this.s.push(this.s[k - 1] + pts[k].distanceTo(pts[k - 1]));
    this.L = this.s[n - 1];
    this.fr = frames(pts);
    this.r0 = r0;
    this.r1 = r1;
    const pos = [], col = [], aT = [], aS = [], idx = [];
    const RAD = 7, c = new THREE.Color();
    for (let k = 0; k < n; k++) {
      const t = this.s[k] / this.L, r = this.radiusAt(t), P = pts[k], N = this.fr.N[k], B = this.fr.B[k];
      c.copy(C_STEM).lerp(C_STEM2, 0.5 + 0.5 * Math.sin(k * 0.37)).lerp(C_TIP, smooth(0.6, 1, t) * 0.55);
      for (let i = 0; i <= RAD; i++) {
        const a = (i / RAD) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
        pos.push(P.x + (N.x * ca + B.x * sa) * r, P.y + (N.y * ca + B.y * sa) * r, P.z + (N.z * ca + B.z * sa) * r);
        const sh = 0.85 + 0.15 * Math.max(0, N.y * ca + B.y * sa);
        col.push(c.r * sh, c.g * sh, c.b * sh);
        aT.push(t);
        aS.push(P.x, P.y, P.z);
      }
    }
    for (let k = 0; k < n - 1; k++)
      for (let i = 0; i < RAD; i++) {
        const a = k * (RAD + 1) + i, b = a + 1, cc = a + RAD + 1, d = cc + 1;
        idx.push(a, b, cc, b, d, cc);
      }
    if (thorns) {
      for (let s = Math.max(rr(0.2, 0.4), this.L - thornLast); s < this.L - 0.25; s += rr(0.22, 0.42)) {
        const t = s / this.L, k = this.index(t), P = pts[k], T = this.fr.T[k];
        const a = rr(0, Math.PI * 2), R = this.fr.N[k].clone().multiplyScalar(Math.cos(a)).addScaledVector(this.fr.B[k], Math.sin(a));
        const r = this.radiusAt(t), base = P.clone().addScaledVector(R, r * 0.7), tip = base.clone().addScaledVector(R, r * 2.4).addScaledVector(T, -r * 1.5);
        const s0 = pos.length / 3, side = new V3().crossVectors(T, R);
        for (let j = 0; j < 4; j++) {
          const q = (j / 4) * Math.PI * 2, e = Math.cos(q) * r * 0.75, f = Math.sin(q) * r * 0.42;
          pos.push(base.x + T.x * e + side.x * f, base.y + T.y * e + side.y * f, base.z + T.z * e + side.z * f);
          col.push(C_THORN.r, C_THORN.g, C_THORN.b);
          aT.push(t);
          aS.push(P.x, P.y, P.z);
        }
        pos.push(tip.x, tip.y, tip.z);
        col.push(C_THORN_TIP.r, C_THORN_TIP.g, C_THORN_TIP.b);
        aT.push(t);
        aS.push(P.x, P.y, P.z);
        for (let j = 0; j < 4; j++) idx.push(s0 + j, s0 + ((j + 1) % 4), s0 + 4);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('aT', new THREE.Float32BufferAttribute(aT, 1));
    g.setAttribute('aSpine', new THREE.Float32BufferAttribute(aS, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const { mat, depth, u } = vineMaterials();
    u.uTaper.value = Math.min(0.12, 0.45 / this.L);
    this.u = u;
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.customDepthMaterial = depth;
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.grow = 0;
    this.atts = [];
  }
  radiusAt(t) {
    return lerp(this.r0, this.r1, Math.pow(t, 0.75));
  }
  index(t) {
    const s = t * this.L;
    let lo = 0, hi = this.s.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (this.s[m] < s) lo = m;
      else hi = m;
    }
    return hi;
  }
  dispose() {
    this.mesh.parent?.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.mesh.customDepthMaterial.dispose();
  }
}

/** 三次贝塞尔路径：靠近终点采样密、远处稀疏（藤蔓可以从很远的地方伸过来而不浪费顶点） */
function farCurve(P0, P1, P2, P3) {
  const M = 2400, pts = [], cum = [0];
  for (let i = 0; i <= M; i++) {
    const u = i / M, a = (1 - u) ** 3, b = 3 * (1 - u) ** 2 * u, c = 3 * (1 - u) * u * u, d = u ** 3;
    pts.push(new V3(P0.x * a + P1.x * b + P2.x * c + P3.x * d, P0.y * a + P1.y * b + P2.y * c + P3.y * d, P0.z * a + P1.z * b + P2.z * c + P3.z * d));
    if (i) cum.push(cum[i - 1] + pts[i].distanceTo(pts[i - 1]));
  }
  const L = cum[M], out = [];
  const ds = [];
  for (let d = 0; d < L; d += clamp(0.06 + d * 0.05, 0.06, 2.2)) ds.push(d);
  ds.push(L);
  for (let k = ds.length - 1; k >= 0; k--) {
    const sAt = L - ds[k];
    let lo = 0, hi = M;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (cum[m] < sAt) lo = m;
      else hi = m;
    }
    const f = (sAt - cum[lo]) / Math.max(1e-6, cum[hi] - cum[lo]);
    out.push(pts[lo].clone().lerp(pts[hi], clamp(f, 0, 1)));
  }
  return out;
}

/** 弯曲的路径：采样 Catmull-Rom，保证每段都有曲率 */
function curvy(ctrl, step = 0.1) {
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  const n = Math.max(8, Math.round(curve.getLength() / step));
  return curve.getSpacedPoints(n);
}

/* ------------------------------------------------------------------ */
/* 蔷薇特效                                                             */
/* ------------------------------------------------------------------ */
export class RoseFX {
  constructor(scene) {
    this.scene = scene;
    const M = getMaterials('white');
    const bloom = (o, s) => {
      const g = createBloomGeometries({ palette: 'white', lod: true, ...o });
      g.petal.scale(s, s, s);
      g.green.scale(s, s, s);
      return [{ geo: g.petal, mat: M.petal }, { geo: g.green, mat: M.green }];
    };
    const S = 0.095;
    this.pools = {
      open: new Pool(scene, bloom({ stage: 1, petals: 22, seed: 11, openCenter: 0.85 }, S), 380),
      half: new Pool(scene, bloom({ stage: 0.56, petals: 20, seed: 23 }, S), 220),
      bud: new Pool(scene, bloom({ stage: 0.2, petals: 14, seed: 31 }, S), 180),
    };
    const lg = createLeafGeometries({ size: 1, n: 5, seed: 5, lod: true });
    lg.leaf.scale(0.075, 0.075, 0.075);
    lg.green.scale(0.075, 0.075, 0.075);
    this.pools.leaf = new Pool(scene, [{ geo: lg.leaf, mat: M.leaf }, { geo: lg.green, mat: M.green }], 640);
    const pg = createPetalGeometry({ length: 3, seed: 3, palette: 'white' });
    pg.scale(0.078, 0.078, 0.078);
    this.petalPool = new Pool(scene, [{ geo: pg, mat: M.petal }], 2600, false);
    this.petals = [];
    this.flyers = [];
    this.groups = [];
    this.time = 0;
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._e = new THREE.Euler();
    this._c = new THREE.Color();
    this._c2 = new THREE.Color();
  }

  /* —— 花瓣粒子 —— */
  emitPetal(pos, vel, o = {}) {
    const i = this.petalPool.alloc();
    if (i < 0) return;
    this.petals.push({
      i, pos: pos.clone(), vel: vel.clone(), rot: new V3(rr(0, 6.3), rr(0, 6.3), rr(0, 6.3)), av: new V3(rr(-7, 7), rr(-7, 7), rr(-7, 7)).multiplyScalar(o.spin ?? 1),
      life: 0, max: o.life ?? rr(1.8, 3.2), size: (o.size ?? 1) * rr(0.7, 1.25), tint: (o.tint || pick(ROSE_TINTS)).clone(),
      wind: o.wind ? o.wind.clone() : new V3(0.4, 0.15, 0), drag: o.drag ?? 1.6, g: o.g ?? 1.1, ground: o.ground ?? true, seed: rr(0, 100),
    });
  }

  /* —— 在藤上放花 / 叶 —— */
  attach(v, kind, t, toCam, o = {}) {
    const pool = this.pools[kind], i = pool.alloc();
    if (i < 0) return null;
    const k = v.index(t), P = v.pts[k], T = v.fr.T[k];
    let best = null, bd = -9;
    for (let j = 0; j < 6; j++) {
      const a = rr(0, Math.PI * 2);
      const R = v.fr.N[k].clone().multiplyScalar(Math.cos(a)).addScaledVector(v.fr.B[k], Math.sin(a));
      const sc = R.dot(toCam) * (o.camBias ?? 0.8) + R.y * 0.3 + rnd() * 0.6;
      if (sc > bd) {
        bd = sc;
        best = R;
      }
    }
    if (o.side) best = o.side.clone();
    const r = v.radiusAt(t);
    const pos = P.clone().addScaledVector(best, r * 0.6);
    let dir, up;
    if (kind === 'leaf') {
      dir = best.clone().multiplyScalar(0.75).addScaledVector(T, 0.65).normalize();
      up = toCam.clone().add(UP).normalize();
    } else {
      dir = best.clone().multiplyScalar(0.85).addScaledVector(T, 0.2).addScaledVector(toCam, 0.45).normalize();
      up = new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1));
    }
    const a = {
      vine: v, kind, pool, i, t, pos, dir, up, size: (o.size ?? 1) * (kind === 'leaf' ? rr(0.8, 1.15) : rr(0.8, 1.2)),
      tint: kind === 'leaf' ? WHITE.clone() : (o.tint || pick(ROSE_TINTS)).clone(), born: null, wither: null, gone: false,
    };
    v.atts.push(a);
    return a;
  }
  drawAtt(a, now) {
    if (a.gone) return;
    if (a.fly && now < a.fly.t0 + a.fly.dur) {
      // 从花园飞来：沿弧线飞向牢笼上的位置，边飞边翻转，带一串光点
      if (now < a.fly.t0) {
        a.pool.set(a.i, ZERO, a.tint, WHITE);
        return;
      }
      const u = clamp((now - a.fly.t0) / a.fly.dur, 0, 1), e = u * u * (3 - 2 * u);
      const p = a.fly.from.clone().multiplyScalar((1 - e) * (1 - e)).addScaledVector(a.fly.mid, 2 * e * (1 - e)).addScaledVector(a.pos, e * e);
      this._q.setFromEuler(this._e.set(now * 7 + a.t * 20, now * 5, now * 6));
      this._m.compose(p, this._q, new V3().setScalar(a.size * 0.85));
      a.pool.set(a.i, this._m, a.tint, WHITE);
      if (this.sparks && this.dt > 0 && rnd() < 0.7) this.sparks.emit(p, new V3(rr(-0.3, 0.3), rr(-0.3, 0.3), rr(-0.3, 0.3)), { color: pick(['#ffd6e4', '#ffcf8a', '#ff8fb0']), i: 3.5, size: 0.05, life: 0.4, drag: 2 });
      return;
    }
    let s = 0;
    if (a.born !== null) s = outBack((now - a.born) / (a.kind === 'leaf' ? 0.22 : 0.26));
    let droop = 0, wc = 0;
    if (a.wither !== null) {
      const w = clamp((now - a.wither) / 0.45, 0, 1);
      wc = w;
      droop = w * 0.8;
      s *= 1 - 0.38 * w;
    }
    const dir = a.dir.clone().lerp(new V3(0, -1, 0), droop).normalize();
    const Y = dir, Z = a.up.clone().addScaledVector(Y, -a.up.dot(Y));
    if (Z.lengthSq() < 1e-6) Z.set(1, 0, 0);
    Z.normalize();
    const X = new V3().crossVectors(Y, Z);
    this._m.makeBasis(X.multiplyScalar(s * a.size), Y.multiplyScalar(s * a.size), Z.multiplyScalar(s * a.size)).setPosition(a.pos);
    const c0 = this._c.copy(a.tint).lerp(a.kind === 'leaf' ? WITHER_GREEN : WITHER_PETAL, wc);
    const c1 = this._c2.copy(WHITE).lerp(WITHER_GREEN, wc);
    a.pool.set(a.i, this._m, c0, c1);
  }
  release(a) {
    if (a.gone) return;
    a.gone = true;
    a.pool.release(a.i);
  }
  burstAtt(a, now, o = {}) {
    if (a.gone || a.born === null || now - a.born < 0.02) {
      this.release(a);
      return;
    }
    let n = a.kind === 'leaf' ? 2 : a.kind === 'bud' ? 4 : a.kind === 'half' ? 7 : 11;
    if (o.few) n = Math.ceil(n * 0.45);
    for (let j = 0; j < n; j++) {
      const v = new V3(rr(-1, 1), rr(-0.4, 1), rr(-1, 1)).normalize().multiplyScalar(rr(0.8, 2.6) * (o.force ?? 1));
      if (o.out) v.addScaledVector(o.out, rr(1, 3));
      this.emitPetal(a.pos.clone().add(new V3(rr(-0.15, 0.15), rr(-0.1, 0.15), rr(-0.15, 0.15))), v, {
        tint: a.kind === 'leaf' ? LEAF_PETAL : o.brown ? WITHER_PETAL.clone().lerp(a.tint, 0.35) : a.tint, wind: o.wind, life: o.few ? rr(1.0, 1.8) : rr(2.2, 3.6), drag: o.drag ?? 1.1, g: o.g ?? 0.6,
      });
    }
    if (this.sparks && !o.brown) for (let j = 0; j < 3; j++) this.sparks.emit(a.pos, new V3(rr(-1.5, 1.5), rr(0, 2), rr(-1.5, 1.5)), { color: pick(['#ffd6e4', '#ffcf8a']), i: 4, size: 0.05, life: rr(0.5, 1.1), tw: 0.5, drag: 1.4 });
    this.release(a);
  }

  /* —— E：八束蔷薇从远方伸进来接到刀上，随后凋零 ——
   * 每束由几根细茎绞在一起；起点在约 110 单位外的天边（隐没在雾里），
   * 所以无论镜头转到哪个角度，看到的都是从画面外一路连到刀上。 */
  enchantVines(base, tip, cam, o = {}) {
    const now = this.time, FAR = 110;
    const axis = tip.clone().sub(base), BLn = axis.length();
    axis.normalize();
    const mid = base.clone().lerp(tip, 0.5);
    const toCam = cam.pos.clone().sub(mid).normalize();
    const fwd = cam.look.clone().sub(cam.pos).setY(0).normalize(), side = new V3(-fwd.z, 0, fwd.x);
    const vines = [];
    const order = [0, 4, 2, 6, 1, 5, 3, 7];
    for (let i = 0; i < 8; i++) {
      // 方位绕一圈；朝向镜头的那几束从更高处过来，免得贴着镜头穿过
      let az = (i * Math.PI) / 4 + rr(-0.18, 0.18);
      if (Math.cos(az) < -0.8) az += Math.sign(Math.sin(az) || 1) * 0.6;
      const toward = Math.cos(az) < 0;
      const el = (toward ? rr(28, 42) : rr(7, 30)) * (Math.PI / 180);
      const H = fwd.clone().multiplyScalar(Math.cos(az)).addScaledVector(side, Math.sin(az));
      const D = H.clone().multiplyScalar(Math.cos(el)).add(new V3(0, Math.sin(el), 0)).normalize();
      const E = base.clone().addScaledVector(axis, BLn * (0.16 + 0.7 * (order[i] / 7)));
      const bend = new V3().crossVectors(D, UP).normalize().multiplyScalar(rnd() < 0.5 ? -1 : 1);
      const S = E.clone().addScaledVector(D, FAR);
      const C1 = E.clone().addScaledVector(D, FAR * 0.5).addScaledVector(bend, FAR * 0.07);
      const C2 = E.clone().addScaledVector(D, 4.5).addScaledVector(bend, rr(0.6, 1.3)).add(new V3(0, rr(-0.4, 0.5), 0));
      const core = farCurve(S, C1, C2, E);
      const fr = frames(core);
      // 一束：3~5 根细茎绞成一股，接近刀时散开、各自搭在刀身上
      const nS = 3 + Math.floor(rnd() * 3), tw = rr(1.5, 2.3) * (rnd() < 0.5 ? -1 : 1), Rb = 0.085;
      const cum = [0];
      for (let k = 1; k < core.length; k++) cum.push(cum[k - 1] + core[k].distanceTo(core[k - 1]));
      const Lc = cum[cum.length - 1];
      const bundle = [];
      for (let j = 0; j < nS; j++) {
        const ph0 = (j / nS) * Math.PI * 2 + rr(-0.3, 0.3);
        const Ej = E.clone().addScaledVector(axis, (j - (nS - 1) / 2) * 0.12).addScaledVector(new V3().crossVectors(axis, D).normalize(), rr(-0.05, 0.05));
        const pts = core.map((P, k) => {
          const dEnd = Lc - cum[k], a = ph0 + cum[k] * tw, r = Rb * (1 + 0.8 * smooth(1.2, 0, dEnd));
          const q = P.clone().addScaledVector(fr.N[k], Math.cos(a) * r).addScaledVector(fr.B[k], Math.sin(a) * r);
          return q.lerp(Ej, smooth(0.9, 0, dEnd));
        });
        const v = new Vine(this.scene, pts, { r0: 0.05, r1: 0.032, thornLast: 14 });
        v.start = now + i * 0.02 + rr(0, 0.025);
        v.dur = o.dur ?? 1.05;
        vines.push(v);
        if (j > 0) v.noHead = true; // 每束只让一根茎带光头
        bundle.push({ v, pts, ph0 });
      }
      // 花：靠近刀的一段很密，越远越疏
      for (let d = rr(0.45, 0.7); d < 40; d += 0.24 + d * 0.06) {
        const st = pick(bundle), v = st.v, t = 1 - d / v.L, k = v.index(t);
        const outw = st.pts[k].clone().sub(core[Math.min(k, core.length - 1)]).normalize();
        this.attach(v, d < 14 ? pick(['open', 'open', 'open', 'half', 'half', 'bud']) : 'open', t, toCam, { size: rr(0.72, 0.95), side: outw.lengthSq() > 0.5 ? outw : null });
      }
      for (let d = rr(0.6, 0.9); d < 30; d += 0.38 + d * 0.06) {
        const st = pick(bundle), v = st.v, t = 1 - d / v.L;
        this.attach(v, 'leaf', t, toCam, { size: rr(0.75, 0.9) });
      }
    }
    const grp = { kind: 'transient', vines, start: now, witherAt: now + (o.hold ?? 1.55), mode: 'grow', wd: 0.4, dd: 0.3, ddur: 0.55, spread: 0.12 };
    this.groups.push(grp);
    return grp;
  }

  /* —— 终结技：从画面外伸进来、缠住怪物的蔷薇 —— */
  bind(target, camera, o = {}) {
    const now = this.time;
    const C = target.center.clone().add(target.offset || new V3());
    const R = target.radius, Hs = target.height;
    const fwd = camera.getWorldDirection(new V3()), right = new V3().crossVectors(fwd, UP).normalize(), up = new V3().crossVectors(right, fwd).normalize();
    const d = camera.position.distanceTo(C);
    const hh = d * Math.tan((camera.fov * Math.PI) / 360), hw = hh * camera.aspect;
    const toCam = camera.position.clone().sub(C).normalize();
    const vines = [];
    const N = o.count ?? 8;
    for (let i = 0; i < N; i++) {
      const ph = (i / N) * Math.PI * 2 + rr(-0.2, 0.2);
      const sx = Math.cos(ph), sy = Math.sin(ph);
      const start = C.clone().addScaledVector(right, sx * hw * rr(1.25, 1.5)).addScaledVector(up, sy * hh * rr(1.2, 1.45)).addScaledVector(fwd, rr(-2.5, 2.0));
      start.y = Math.max(start.y, 0.4);
      // 起点再往远处延伸到天边，转视角时也看不到藤的起点
      const out = start.clone().sub(C).setY(0).normalize();
      out.y = rr(0.2, 0.45);
      out.normalize();
      // 先弯弯曲曲地伸向怪物
      const toC = C.clone().sub(start), dist = toC.length();
      toC.normalize();
      const perp = new V3().crossVectors(toC, fwd).normalize();
      const ctrl = [start.clone().addScaledVector(out, 100), start.clone().addScaledVector(out, 40), start.clone().addScaledVector(out, 12), start];
      const wig = rr(0.8, 1.6) * (rnd() < 0.5 ? -1 : 1);
      for (const f of [0.28, 0.5, 0.7]) ctrl.push(start.clone().addScaledVector(toC, dist * f).addScaledVector(perp, wig * Math.sin(f * Math.PI * 1.6)).add(new V3(0, rr(-0.3, 0.3), 0)));
      // 再绕着怪物缠 1~1.5 圈（贴着身体轮廓）
      const ang0 = Math.atan2(start.z - C.z, start.x - C.x);
      const turns = rr(0.9, 1.45) * (rnd() < 0.5 ? -1 : 1);
      const y0 = clamp(lerp(0.35, Hs * 0.62, 0.5 + 0.5 * sy) + rr(-0.25, 0.25), 0.3, Hs * 0.68);
      const y1 = clamp(y0 + rr(-0.9, 0.9), 0.3, Hs * 0.7);
      const steps = Math.ceil(Math.abs(turns) * 16);
      for (let q = 0; q <= steps; q++) {
        const f = q / steps, a = ang0 + turns * f * Math.PI * 2, y = lerp(y0, y1, f) + 0.1 * Math.sin(f * 9);
        const body = target.radiusAt ? target.radiusAt(y, a) : R * 0.9;
        if (body < 0.35) continue;
        const rad = body + 0.13;
        ctrl.push(new V3(C.x + Math.cos(a) * rad, y + (target.offset?.y || 0), C.z + Math.sin(a) * rad));
      }
      const pts = curvy(ctrl, 0.12);
      const v = new Vine(this.scene, pts, { r0: 0.1, r1: 0.045, thornLast: 30 });
      v.start = now + rr(0, 0.22);
      v.dur = rr(0.8, 0.95);
      vines.push(v);
      for (let s = Math.max(rr(1.0, 1.8), v.L - 26); s < v.L - 0.2; s += rr(1.25, 1.75)) this.attach(v, pick(['open', 'open', 'half', 'bud']), s / v.L, toCam, { size: 1.1 });
      for (let s = Math.max(rr(0.6, 0.9), v.L - 24); s < v.L - 0.2; s += rr(0.8, 1.15)) this.attach(v, 'leaf', s / v.L, toCam, { size: 1.0 });
    }
    const grp = { kind: 'bind', vines, start: now, mode: 'grow', center: C };
    this.groups.push(grp);
    return grp;
  }
  /* —— 蔷薇牢笼：两组反向螺旋的藤交织成菱形格子，罩住目标 —— */
  cage(target, bushes, o = {}) {
    const now = this.time;
    const C = target.center.clone().add(target.offset || new V3()).setY(0);
    // 球形穹顶：每根藤从脚下中心出发，沿半圆绕过侧面到正上方
    const R = Math.max((target.radius + 0.8) * 1.42, target.height * 0.63), H = 2 * R;
    const n = o.n ?? 8, PHI = Math.PI * 0.9, NS = 70;
    const toCam = (o.camPos || new V3(0, 3, 12)).clone().sub(C).normalize();
    const shape = (u) => ({ r: R * Math.sin(Math.PI * u), y: R * (1 - Math.cos(Math.PI * u)) });
    const helix = (a0, dir) => {
      const pts = [];
      for (let k = 0; k <= NS; k++) {
        const u = k / NS, th = a0 + dir * u * PHI, sh = shape(u);
        pts.push(new V3(C.x + Math.cos(th) * sh.r, 0.05 + sh.y, C.z + Math.sin(th) * sh.r));
      }
      return pts;
    };
    const cw = [], ccw = [], vines = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2, b = a + Math.PI / n;
      for (const [arr, a0, dir] of [[cw, a, 1], [ccw, b, -1]]) {
        const v = new Vine(this.scene, helix(a0, dir), { r0: 0.075, r1: 0.05 });
        v.start = now + i * 0.049 + (dir < 0 ? 0.14 : 0);
        v.dur = 1.14;
        v.a0 = a0;
        arr.push(v);
        vines.push(v);
      }
    }
    // 赤道一圈
    const ring = [];
    for (let k = 0; k <= 64; k++) {
      const th = (k / 64) * Math.PI * 2;
      ring.push(new V3(C.x + Math.cos(th) * R, R + 0.05, C.z + Math.sin(th) * R));
    }
    const base = new Vine(this.scene, ring, { r0: 0.09, r1: 0.09 });
    base.start = now;
    base.dur = 0.5;
    vines.push(base);
    // 交点上的蔷薇：从花园的花丛飞过来
    const nodes = [];
    for (const vc of cw)
      for (const vb of ccw)
        for (let m = -2; m <= 2; m++) {
          const u = (vb.a0 - vc.a0 + Math.PI * 2 * m) / (2 * PHI);
          if (u < 0.04 || u > 0.93) continue;
          const t = vc.s[Math.round(u * NS)] / vc.L;
          const a = this.attach(vc, pick(['open', 'open', 'half']), t, toCam, { size: rr(1.0, 1.25), side: vc.pts[Math.round(u * NS)].clone().sub(C).setY(0).normalize() });
          if (!a) continue;
          const b = bushes && bushes.length ? pick(bushes) : null;
          const from = b ? new V3(b.x, b.h + 0.3, b.z) : a.pos.clone().add(new V3(rr(-8, 8), 6, rr(-8, 8)));
          a.fly = { from, mid: from.clone().lerp(a.pos, 0.5).add(new V3(0, rr(3, 6), 0)), t0: now + 0.12 + u * 0.75, dur: rr(0.55, 0.74) };
          a.born = a.fly.t0 + a.fly.dur;
          nodes.push({ p: a.pos.clone(), u, th: Math.atan2(a.pos.z - C.z, a.pos.x - C.x) });
        }
    for (const v of cw.concat(ccw)) for (let s2 = rr(0.4, 0.7); s2 < v.L - 0.3; s2 += rr(0.6, 0.9)) this.attach(v, rnd() < 0.55 ? 'leaf' : 'bud', s2 / v.L, toCam, { size: 0.8 });
    const grp = { kind: 'cage', vines, start: now, mode: 'grow', center: C.clone().setY(target.height * 0.45), nodes, R, H, target };
    this.groups.push(grp);
    return grp;
  }
  /** 牢笼向内出刺：从格子交点射出带刺的短藤，扎向目标身体。返回刺中的点 */
  cageSpear(grp, node) {
    const T = grp.target, C = grp.center;
    const y = clamp(node.p.y, 0.3, T.height * 0.8);
    const body = T.radiusAt ? T.radiusAt(y, node.th) : T.radius * 0.9;
    const end = new V3(C.x + Math.cos(node.th) * body * 0.88, y, C.z + Math.sin(node.th) * body * 0.88);
    const pts = [];
    for (let k = 0; k <= 14; k++) pts.push(node.p.clone().lerp(end, k / 14));
    const v = new Vine(this.scene, pts, { r0: 0.08, r1: 0.02 });
    v.start = this.time;
    v.dur = 0.12;
    grp.vines.push(v);
    return end;
  }

  scatter(grp, wind) {
    if (!grp) return;
    grp.mode = 'scatter';
    grp.scatterAt = this.time;
    grp.wind = wind;
  }

  /* —— 全屏花瓣风暴（大斩时） —— */
  storm(camera, dirScreen = -1, o = {}) {
    const fwd = camera.getWorldDirection(new V3()), right = new V3().crossVectors(fwd, UP).normalize(), up = new V3().crossVectors(right, fwd).normalize();
    const n = o.count ?? 520;
    for (let j = 0; j < n; j++) {
      const d = rr(3.6, 14);
      const hh = d * Math.tan((camera.fov * Math.PI) / 360), hw = hh * camera.aspect;
      const x = rr(-1.1, 1.1) * hw, y = rr(-0.25, 0.25) * hh + rr(-1, 1) * hh * 0.85 * rnd();
      const p = camera.position.clone().addScaledVector(fwd, d).addScaledVector(right, x).addScaledVector(up, y);
      const v = right.clone().multiplyScalar(dirScreen * rr(5, 15)).addScaledVector(up, rr(-1.5, 2.5)).addScaledVector(fwd, rr(-2, 2));
      const wind = right.clone().multiplyScalar(dirScreen * rr(0.8, 2)).addScaledVector(up, rr(0.1, 0.6));
      this.emitPetal(p, v, { wind, life: rr(1.6, 3.2), drag: rr(1.4, 2.6), g: 0.35, size: rr(0.8, 1.25) * clamp(d / 7, 0.6, 1.2), spin: 1.6, ground: true });
    }
    const nf = o.roses ?? 26;
    for (let j = 0; j < nf; j++) {
      const i = this.pools.open.alloc();
      if (i < 0) break;
      const d = rr(4.5, 12), hh = d * Math.tan((camera.fov * Math.PI) / 360), hw = hh * camera.aspect;
      const p = camera.position.clone().addScaledVector(fwd, d).addScaledVector(right, rr(-0.4, 1.1) * hw).addScaledVector(up, rr(-0.9, 0.9) * hh);
      this.flyers.push({
        i, pos: p, vel: right.clone().multiplyScalar(dirScreen * rr(5, 11)).addScaledVector(up, rr(-1, 2)), rot: new V3(rr(0, 6), rr(0, 6), rr(0, 6)), av: new V3(rr(-4, 4), rr(-4, 4), rr(-4, 4)),
        life: 0, max: rr(1.4, 2.4), size: rr(0.9, 1.6), tint: pick(ROSE_TINTS).clone(), wind: right.clone().multiplyScalar(dirScreen * 1.2),
      });
    }
  }

  /* —— 刀身周围的蔷薇花瓣（蔷薇刃状态） —— */
  aura(base, tip, dt, rate = 30, wind = new V3(0, 0.6, 0)) {
    this._acc = (this._acc || 0) + dt * rate;
    while (this._acc > 1) {
      this._acc -= 1;
      const p = base.clone().lerp(tip, rnd());
      this.emitPetal(p, new V3(rr(-0.6, 0.6), rr(0.2, 1.0), rr(-0.6, 0.6)), { wind, life: rr(0.7, 1.3), size: 0.65, drag: 2, g: 0.2, ground: false });
    }
  }

  update(dt) {
    this.time += dt;
    this.dt = dt;
    const now = this.time;
    // 藤蔓组
    for (const grp of this.groups) {
      for (const v of grp.vines) {
        const g = clamp((now - v.start) / v.dur, 0, 1);
        const grow = v.ease === 'quad' ? 1 - (1 - g) * (1 - g) : outCubic(g);
        v.grow = grow;
        v.u.uGrow.value = grow * (1 + v.u.uTaper.value);
        if (this.sparks && !v.noHead && g > 0 && g < 1 && this.dt > 0) {
          // 生长的藤蔓前端是一颗发光的“光头”，后面拖着光尘，引导视线跟着藤走
          const k = v.index(grow), P = v.pts[k], T = v.fr.T[k];
          this.sparks.emit(P, T.clone().multiplyScalar(3), { color: '#ffd9e6', i: 7, size: v.ease === 'quad' ? 0.24 : 0.16, life: 0.09, stretch: 0.02 });
          for (let j = 0; j < 2; j++)
            this.sparks.emit(P.clone().add(new V3(rr(-0.08, 0.08), rr(-0.08, 0.08), rr(-0.08, 0.08))), new V3(rr(-0.4, 0.4), rr(-0.2, 0.6), rr(-0.4, 0.4)), { color: pick(['#ff5c8a', '#ffc9a0', '#ff8fb0']), i: 3.5, size: 0.045, life: rr(0.4, 0.8), tw: 0.6, drag: 1.5 });
        }
        for (const a of v.atts) if (a.born === null && grow >= a.t) a.born = now;
      }
      if (grp.witherAt !== undefined && grp.mode === 'grow' && now >= grp.witherAt) {
        grp.mode = 'wither';
        for (const v of grp.vines) {
          v.witherStart = now + rr(0, grp.spread ?? 0.25);
          for (const a of v.atts) a.wither = v.witherStart + a.t * (grp.wd ?? 0.6) * 0.5 + rr(0, 0.08);
        }
      }
      if (grp.mode === 'wither') {
        let alive = false;
        for (const v of grp.vines) {
          const w = clamp((now - v.witherStart) / (grp.wd ?? 0.6), 0, 1);
          v.u.uWither.value = w;
          v.u.uDissolve.value = clamp((now - v.witherStart - (grp.dd ?? 0.55)) / (grp.ddur ?? 0.75), 0, 1);
          if (this.sparks && v.u.uDissolve.value > 0 && v.u.uDissolve.value < 1 && rnd() < 0.9) {
            const P = v.pts[Math.floor(rnd() * v.pts.length)];
            this.sparks.emit(P, new V3(rr(-0.3, 0.3), rr(0.3, 1.0), rr(-0.3, 0.3)), { color: pick(['#ff9a6a', '#ff6a8a', '#ffd08a']), i: 2.6, size: 0.04, life: rr(0.5, 1.0), tw: 0.7, drag: 1, g: -0.2 });
          }
          for (const a of v.atts) {
            if (a.gone) continue;
            if (a.wither !== null && now > a.wither + 0.4) {
              if (a.kind === 'leaf') this.release(a);
              else this.burstAtt(a, now, { brown: true, force: 0.3, g: 1.6, drag: 2.4, wind: new V3(0.15, -0.3, 0.1), few: true });
            }
          }
          if (v.u.uDissolve.value < 1) alive = true;
        }
        if (!alive) grp.done = true;
      }
      if (grp.mode === 'scatter') {
        const t = now - grp.scatterAt;
        let alive = false;
        for (const v of grp.vines) {
          v.u.uDissolve.value = clamp(t / 0.7, 0, 1);
          v.u.uWither.value = clamp(t / 0.7, 0, 1) * 0.4;
          for (const a of v.atts) if (!a.gone && t > a.t * 0.25) this.burstAtt(a, now, { out: a.pos.clone().sub(grp.center).setY(0.4).normalize(), wind: grp.wind, force: 1.2, g: 0.25, drag: 0.9 });
          if (!v.emitted) {
            v.emitted = true;
            if (this.sparks) for (let s2 = 0.1; s2 < v.L; s2 += 0.22) {
              const p = v.pts[v.index(s2 / v.L)];
              this.sparks.emit(p, new V3(rr(-1.2, 1.2), rr(0, 1.8), rr(-1.2, 1.2)).add(grp.wind || new V3()), { color: pick(['#ffd6e4', '#ff6f9a', '#ffcf8a']), i: 4, size: 0.05, life: rr(0.6, 1.4), tw: 0.5, drag: 1.2 });
            }
            for (let s = 0.2; s < v.L; s += 0.45) {
              const p = v.pts[v.index(s / v.L)];
              this.emitPetal(p, new V3(rr(-1, 1), rr(0, 1.5), rr(-1, 1)), { wind: grp.wind, life: rr(1.6, 3), g: 0.25, drag: 1 });
            }
          }
          if (v.u.uDissolve.value < 1) alive = true;
        }
        if (!alive) grp.done = true;
      }
      for (const v of grp.vines) for (const a of v.atts) this.drawAtt(a, now);
    }
    for (const grp of this.groups.filter((g) => g.done)) {
      for (const v of grp.vines) {
        for (const a of v.atts) this.release(a);
        v.dispose();
      }
    }
    this.groups = this.groups.filter((g) => !g.done);

    // 花瓣
    const m = this._m, q = this._q, e = this._e, sc = new V3();
    for (const p of this.petals) {
      p.life += dt;
      const wob = Math.sin(now * 3.1 + p.seed) * 0.6;
      const k = 1 - Math.exp(-p.drag * dt);
      p.vel.x += (p.wind.x + wob - p.vel.x) * k;
      p.vel.z += (p.wind.z + Math.cos(now * 2.3 + p.seed) * 0.5 - p.vel.z) * k;
      p.vel.y += (p.wind.y - p.vel.y) * k * 0.6 - p.g * dt;
      p.pos.addScaledVector(p.vel, dt);
      let rest = false;
      if (p.ground && p.pos.y < 0.03) {
        p.pos.y = 0.03;
        p.vel.multiplyScalar(0.3);
        p.av.multiplyScalar(0.8);
        p.rot.x = lerp(p.rot.x, Math.PI / 2, 0.2);
        rest = true;
      }
      if (!rest) p.rot.addScaledVector(p.av, dt);
      const f = smooth(0, 0.08, p.life) * (1 - smooth(p.max * 0.7, p.max, p.life));
      q.setFromEuler(e.set(p.rot.x, p.rot.y, p.rot.z));
      m.compose(p.pos, q, sc.setScalar(p.size * f));
      this.petalPool.set(p.i, m, p.tint);
      if (p.life >= p.max) this.petalPool.release(p.i);
    }
    this.petals = this.petals.filter((p) => p.life < p.max);
    // 飞舞的整朵蔷薇
    for (const fl of this.flyers) {
      fl.life += dt;
      const k = 1 - Math.exp(-1.3 * dt);
      fl.vel.lerp(fl.wind, k);
      fl.vel.y -= 0.6 * dt;
      fl.pos.addScaledVector(fl.vel, dt);
      fl.rot.addScaledVector(fl.av, dt);
      const f = outBack(fl.life / 0.25) * (1 - smooth(fl.max * 0.6, fl.max, fl.life));
      q.setFromEuler(e.set(fl.rot.x, fl.rot.y, fl.rot.z));
      m.compose(fl.pos, q, sc.setScalar(fl.size * f));
      this.pools.open.set(fl.i, m, fl.tint, WHITE);
      if (fl.life >= fl.max) {
        for (let j = 0; j < 6; j++) this.emitPetal(fl.pos, fl.vel.clone().multiplyScalar(0.4).add(new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1))), { tint: fl.tint, wind: fl.wind.clone().multiplyScalar(0.6), life: rr(1, 2) });
        this.pools.open.release(fl.i);
      }
    }
    this.flyers = this.flyers.filter((f) => f.life < f.max);
    for (const p of Object.values(this.pools)) p.flush();
    this.petalPool.flush();
  }
}

/* ------------------------------------------------------------------ */
/* 刀光                                                                 */
/* ------------------------------------------------------------------ */
const TRAIL_VS = `attribute float aAge; attribute float aSide; varying float vAge; varying float vSide;
void main(){ vAge = aAge; vSide = aSide; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const TRAIL_FS = `uniform vec3 uCore, uEdge; uniform float uInt; varying float vAge; varying float vSide;
void main(){
  float a = pow(clamp(1.0 - vAge, 0.0, 1.0), 1.6);
  float s = clamp(vSide, 0.0, 1.0);
  float core = pow(s, 7.0);
  vec3 c = mix(uEdge, uCore, core) * uInt * (0.35 + 1.6 * core);
  gl_FragColor = vec4(c, a * (0.08 + 0.92 * s * s));
}`;

// 暗色层：普通混合的暗红刀身，叠在发光层下面，浅色背景上也能看清「暗红」斩击
const TRAIL_DARK_FS = `uniform vec3 uDark; uniform float uDA; varying float vAge; varying float vSide;
void main(){
  float a = pow(clamp(1.0 - vAge, 0.0, 1.0), 1.25);
  float s = clamp(vSide, 0.0, 1.0);
  gl_FragColor = vec4(uDark, a * uDA * smoothstep(0.0, 0.4, s) * (0.5 + 0.5 * s));
}`;

class Trail {
  constructor(scene, max = 90) {
    this.max = max;
    this.samples = [];
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 2 * 3);
    this.age = new Float32Array(max * 2);
    this.side = new Float32Array(max * 2);
    for (let i = 0; i < max; i++) {
      this.side[i * 2] = 0;
      this.side[i * 2 + 1] = 1;
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAge', new THREE.BufferAttribute(this.age, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSide', new THREE.BufferAttribute(this.side, 1));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(max * 6), 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uCore: { value: new THREE.Color(1, 1, 1) }, uEdge: { value: new THREE.Color(0.6, 0.7, 1) }, uInt: { value: 2.2 } },
      vertexShader: TRAIL_VS, fragmentShader: TRAIL_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    scene.add(this.mesh);
    this.darkMat = new THREE.ShaderMaterial({
      uniforms: { uDark: { value: new THREE.Color('#2a0009') }, uDA: { value: 0.8 } },
      vertexShader: TRAIL_VS, fragmentShader: TRAIL_DARK_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.darkMesh = new THREE.Mesh(g, this.darkMat);
    this.darkMesh.frustumCulled = false;
    this.darkMesh.renderOrder = 4;
    this.darkMesh.visible = false;
    scene.add(this.darkMesh);
    this.life = 0.2;
    this.brk = true;
  }
  style(core, edge, intensity, life, dark = null, darkA = 0.8) {
    this.mat.uniforms.uCore.value.set(core);
    this.mat.uniforms.uEdge.value.set(edge);
    this.mat.uniforms.uInt.value = intensity;
    this.life = life;
    this.darkMesh.visible = !!dark;
    if (dark) {
      this.darkMat.uniforms.uDark.value.set(dark);
      this.darkMat.uniforms.uDA.value = darkA;
    }
  }
  push(base, tip, time) {
    this.samples.push({ b: base.clone(), t: tip.clone().addScaledVector(tip.clone().sub(base), 0.04), time, brk: this.brk });
    this.brk = false;
    if (this.samples.length > this.max) this.samples.shift();
  }
  cut() {
    this.brk = true;
  }
  update(now) {
    this.samples = this.samples.filter((s) => now - s.time < this.life);
    const S = this.samples, idx = this.geo.index.array;
    let n = 0;
    for (let i = 0; i < S.length; i++) {
      const s = S[i], ag = clamp((now - s.time) / this.life, 0, 1);
      this.pos.set([s.b.x, s.b.y, s.b.z, s.t.x, s.t.y, s.t.z], i * 6);
      this.age[i * 2] = ag;
      this.age[i * 2 + 1] = ag;
      if (i > 0 && !s.brk) {
        const a = (i - 1) * 2;
        idx.set([a, a + 1, a + 2, a + 1, a + 3, a + 2], n);
        n += 6;
      }
    }
    this.geo.setDrawRange(0, n);
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aAge.needsUpdate = true;
    this.geo.index.needsUpdate = true;
  }
}

const ARC_FS = `uniform vec3 uCore, uEdge; uniform float uHead, uFade, uInt, uTail; varying float vU; varying float vV;
void main(){
  if (vU > uHead) discard;
  float tail = smoothstep(uHead - uTail, uHead, vU);
  float edge = pow(clamp(vV, 0.0, 1.0), 2.5);
  vec3 c = mix(uEdge, uCore, pow(edge, 3.0)) * uInt * (0.4 + 2.2 * edge);
  float a = tail * (1.0 - uFade) * smoothstep(0.0, 0.06, vU) * (0.15 + 0.85 * edge);
  gl_FragColor = vec4(c, a);
}`;
const ARC_DARK_FS = `uniform vec3 uDark; uniform float uHead, uFade, uDA, uTail; varying float vU; varying float vV;
void main(){
  if (vU > uHead) discard;
  float tail = smoothstep(uHead - uTail * 1.1, uHead, vU);
  float a = tail * (1.0 - uFade) * smoothstep(0.0, 0.05, vU) * smoothstep(0.0, 0.55, vV) * uDA;
  gl_FragColor = vec4(uDark, a);
}`;
const ARC_VS = `attribute float aU; attribute float aV; varying float vU; varying float vV;
void main(){ vU = aU; vV = aV; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export class SlashFX {
  constructor(scene) {
    this.scene = scene;
    this.trail = new Trail(scene);
    this.arcs = [];
    this.flashes = [];
    this.rings = [];
    this.cuts = [];
    this.time = 0;
    this.cutGeo = new THREE.PlaneGeometry(1, 1).translate(0.5, 0, 0);
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,220,230,0.65)');
    gr.addColorStop(1, 'rgba(255,120,160,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 128, 128);
    this.flareTex = new THREE.CanvasTexture(c);
  }
  /** 新月形斩击：center 圆心，U 起始方向，V 前进方向（与 U 垂直），span 弧度 */
  arc({ center, U, V, radius, span, width, dur = 0.42, sweep = 0.11, core = '#ffffff', edge = '#ff3a6a', intensity = 3, dark = null, darkA = 0.75, ring = false, tail = 1.05, sparks = 1 }) {
    const M = ring ? 128 : 80, pos = [], au = [], av = [], idx = [];
    for (let i = 0; i <= M; i++) {
      const u = i / M, th = u * span, d = U.clone().multiplyScalar(Math.cos(th)).addScaledVector(V, Math.sin(th));
      const w = ring ? width * (0.55 + 0.45 * Math.sin(Math.PI * u)) * Math.min(1, u * 14) : width * Math.pow(Math.sin(Math.PI * clamp(u * 0.92 + 0.08, 0, 1)), 0.6);
      const a = center.clone().addScaledVector(d, radius - w), b = center.clone().addScaledVector(d, radius + w * 0.12);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      au.push(u, u);
      av.push(0, 1);
      if (i < M) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aU', new THREE.Float32BufferAttribute(au, 1));
    g.setAttribute('aV', new THREE.Float32BufferAttribute(av, 1));
    g.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uCore: { value: new THREE.Color(core) }, uEdge: { value: new THREE.Color(edge) }, uHead: { value: 0 }, uFade: { value: 0 }, uInt: { value: intensity }, uTail: { value: tail } },
      vertexShader: ARC_VS, fragmentShader: ARC_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = 6;
    this.scene.add(mesh);
    const rec = { mesh, mat, t0: this.time, dur, sweep };
    if (dark) {
      const dm = new THREE.ShaderMaterial({
        uniforms: { uDark: { value: new THREE.Color(dark) }, uHead: mat.uniforms.uHead, uFade: mat.uniforms.uFade, uDA: { value: darkA }, uTail: mat.uniforms.uTail },
        vertexShader: ARC_VS, fragmentShader: ARC_DARK_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      });
      rec.dark = new THREE.Mesh(g, dm);
      rec.dark.frustumCulled = false;
      rec.dark.renderOrder = 5;
      this.scene.add(rec.dark);
    }
    this.arcs.push(rec);
    if (this.sparks && sparks > 0) {
      const n = Math.round((24 + radius * 6) * sparks);
      for (let j = 0; j < n; j++) {
        const u = rnd(), th = u * span, d = U.clone().multiplyScalar(Math.cos(th)).addScaledVector(V, Math.sin(th));
        const tan = U.clone().multiplyScalar(-Math.sin(th)).addScaledVector(V, Math.cos(th));
        const p = center.clone().addScaledVector(d, radius - width * rr(0, 0.9) * Math.sin(Math.PI * u));
        this.sparks.emit(p, tan.multiplyScalar(rr(3, 9) + radius).addScaledVector(d, rr(0.3, 2.2)), { color: rnd() < 0.4 ? core : edge, i: rr(3, 6), size: rr(0.035, 0.07), life: rr(0.25, 0.55), stretch: 0.03, drag: 3, delay: u * sweep });
      }
    }
  }
  flash(pos, size = 2, color = '#ffd6e2', life = 0.18, k = 2.2) {
    const m = new THREE.SpriteMaterial({ map: this.flareTex, color: new THREE.Color(color).multiplyScalar(k), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true });
    const s = new THREE.Sprite(m);
    s.position.copy(pos);
    s.renderOrder = 7;
    this.scene.add(s);
    this.flashes.push({ s, t0: this.time, life, size });
  }
  /** 刀刃切进身体的一瞬：一道极细、极亮的切痕沿刃口方向射过命中点 */
  cut(pos, dir, camPos, { len = 2.6, width = 0.16, color = '#ff2d5f', life = 0.2, k = 1 } = {}) {
    const X = dir.clone().normalize();
    if (X.lengthSq() < 1e-6) return;
    const Z = camPos.clone().sub(pos);
    Z.addScaledVector(X, -Z.dot(X)).normalize();
    const Y = new V3().crossVectors(Z, X);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uT: { value: 0 }, uCol: { value: new THREE.Color(color).multiplyScalar(2.2 * k) } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uT; uniform vec3 uCol; varying vec2 vUv;
void main(){
  float y = abs(vUv.y - 0.5) * 2.0;
  float head = smoothstep(0.0, 0.3, uT) * 1.15, tail = smoothstep(0.25, 1.0, uT);
  float a = step(vUv.x, head) * step(tail, vUv.x) * smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.86, vUv.x);
  float core = exp(-y * 9.0), glow = exp(-y * 2.6);
  gl_FragColor = vec4(vec3(1.0, 0.95, 0.97) * core * 3.0 + uCol * glow, a * (core + glow * 0.6));
}`,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(this.cutGeo, mat);
    mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
    mesh.position.copy(pos).addScaledVector(X, -len * 0.5);
    mesh.scale.set(len, width, 1);
    mesh.renderOrder = 12;
    this.scene.add(mesh);
    // 命中那一刻切痕已经完整出现（顿帧时也看得见），之后再收掉
    this.cuts.push({ mesh, t0: this.time - life * 0.3, life, width });
    mat.uniforms.uT.value = 0.3;
  }
  ring(pos, radius = 4, color = '#ff6f94', life = 0.45, keepY = false) {
    const g = new THREE.RingGeometry(0.85, 1, 64);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(g, m);
    mesh.position.copy(pos);
    if (!keepY) mesh.position.setY(0.04);
    this.scene.add(mesh);
    this.rings.push({ mesh, t0: this.time, life, radius });
  }
  update(dt) {
    this.time += dt;
    const now = this.time;
    this.trail.update(now);
    for (const a of this.arcs) {
      const t = now - a.t0;
      a.mat.uniforms.uHead.value = clamp(t / a.sweep, 0, 1) * 1.08;
      a.mat.uniforms.uFade.value = clamp((t - a.sweep) / (a.dur - a.sweep), 0, 1);
      if (t > a.dur) {
        this.scene.remove(a.mesh);
        a.mesh.geometry.dispose();
        a.mat.dispose();
        if (a.dark) {
          this.scene.remove(a.dark);
          a.dark.material.dispose();
        }
        a.done = true;
      }
    }
    this.arcs = this.arcs.filter((a) => !a.done);
    for (const f of this.flashes) {
      const t = (now - f.t0) / f.life;
      f.s.scale.setScalar(f.size * (0.4 + 1.2 * outCubic(t)));
      f.s.material.opacity = 1 - clamp(t, 0, 1);
      if (t >= 1) {
        this.scene.remove(f.s);
        f.s.material.dispose();
        f.done = true;
      }
    }
    this.flashes = this.flashes.filter((f) => !f.done);
    for (const r of this.rings) {
      const t = (now - r.t0) / r.life;
      r.mesh.scale.setScalar(0.3 + r.radius * outCubic(t));
      r.mesh.material.opacity = 1 - clamp(t, 0, 1);
      if (t >= 1) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mesh.material.dispose();
        r.done = true;
      }
    }
    this.rings = this.rings.filter((r) => !r.done);
    for (const c of this.cuts) {
      const t = (now - c.t0) / c.life;
      c.mesh.material.uniforms.uT.value = clamp(t, 0, 1);
      c.mesh.scale.y = c.width * (1 - 0.6 * clamp(t, 0, 1));
      if (t >= 1) {
        this.scene.remove(c.mesh);
        c.mesh.material.dispose();
        c.done = true;
      }
    }
    this.cuts = this.cuts.filter((c) => !c.done);
  }
}

/* ------------------------------------------------------------------ */
/* 果冻飞溅：命中时从糰子身上溅出的果冻滴，落地变成一摊再慢慢缩掉            */
/* ------------------------------------------------------------------ */
const JELLY_COLS = ['#ff3f74', '#ff6f96', '#e8285e', '#ff8fb0', '#ffd2df', '#ff4f80'].map((c) => new THREE.Color(c));
export class Jelly {
  constructor(scene, max = 420) {
    const geo = new THREE.IcosahedronGeometry(1, 1);
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.14, clearcoat: 1, clearcoatRoughness: 0.1, emissive: new THREE.Color('#ff2d63'), emissiveIntensity: 0.28 });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    for (let i = 0; i < max; i++) this.mesh.setColorAt(i, JELLY_COLS[0]);
    scene.add(this.mesh);
    this.max = max;
    this.D = [];
  }
  /** p 命中点，dir 飞溅方向（打击方向），k 力度 */
  splash(p, dir, k = 1, o = {}) {
    const n = Math.round((o.n ?? 10 + 14 * k) * (o.scale ?? 1));
    const d0 = dir.clone().setY(0);
    if (d0.lengthSq() < 1e-6) d0.set(rr(-1, 1), 0, rr(-1, 1));
    d0.normalize();
    for (let j = 0; j < n; j++) {
      if (this.D.length >= this.max) this.D.shift();
      const side = new V3(-d0.z, 0, d0.x).multiplyScalar(rr(-1, 1) * (o.spread ?? 0.9));
      const v = d0.clone().add(side).normalize().multiplyScalar(rr(2.5, 7.5) * (0.6 + 0.45 * k)).add(new V3(0, rr(1.2, 5.5) * (o.up ?? 1), 0));
      this.D.push({ p: p.clone().add(new V3(rr(-0.15, 0.15), rr(-0.15, 0.15), rr(-0.15, 0.15))), v, s: rr(0.035, 0.1) * (0.75 + 0.35 * k) * (o.size ?? 1), age: 0, land: -1, col: pick(JELLY_COLS) });
    }
  }
  update(dt) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3(), up = new V3(0, 1, 0), vn = new V3();
    let n = 0;
    for (const d of this.D) {
      d.age += dt;
      if (d.land < 0) {
        d.v.y -= 16 * dt;
        d.v.multiplyScalar(Math.max(0, 1 - 0.7 * dt));
        d.p.addScaledVector(d.v, dt);
        if (d.p.y <= 0.02) {
          d.p.y = 0.015;
          d.land = d.age;
        }
        const sp = d.v.length();
        q.setFromUnitVectors(up, vn.copy(d.v).divideScalar(sp || 1));
        sc.set(d.s, d.s * (1 + Math.min(2.2, sp * 0.12)), d.s);
      } else {
        // 落地：先溅开成扁扁的一摊，再慢慢缩小
        const t = d.age - d.land, open = 1 - Math.exp(-t * 26), fade = 1 - smooth(0.7, 1.6, t);
        q.identity();
        sc.set(d.s * (1 + 1.6 * open) * fade, d.s * 0.22 * fade, d.s * (1 + 1.6 * open) * fade);
        if (t > 1.6) d.dead = true;
      }
      if (d.dead || sc.x < 1e-4) continue;
      m.compose(d.p, q, sc);
      this.mesh.setMatrixAt(n, m);
      this.mesh.setColorAt(n, d.col);
      n++;
    }
    this.D = this.D.filter((d) => !d.dead);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
  }
}

/* ------------------------------------------------------------------ */
/* 光效粒子                                                             */
/* ------------------------------------------------------------------ */
const SPARK_VS = `attribute vec3 iPos; attribute vec3 iVel; attribute vec4 iCol; attribute vec2 iSize;
varying vec4 vCol; varying vec2 vQ;
void main(){
  vec4 mv = modelViewMatrix * vec4(iPos, 1.0);
  vec3 vv = (modelViewMatrix * vec4(iVel, 0.0)).xyz;
  float sp = length(vv.xy);
  vec2 dir = sp > 1e-4 ? vv.xy / sp : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);
  float len = iSize.x + sp * iSize.y;
  mv.xy += dir * position.x * len + nrm * position.y * iSize.x;
  gl_Position = projectionMatrix * mv;
  vCol = iCol; vQ = position.xy;
}`;
const SPARK_FS = `varying vec4 vCol; varying vec2 vQ;
void main(){
  float d = length(vQ);
  if (d > 1.0) discard;
  float a = (1.0 - d); a *= a;
  float core = smoothstep(0.45, 0.0, d);
  gl_FragColor = vec4(min(vCol.rgb * (a + core * 2.2), vec3(7.0)) * vCol.a, 1.0);
}`;
const _col = new THREE.Color();

export class Sparks {
  constructor(scene, max = 7000) {
    this.max = max;
    this.n = 0;
    this.time = 0;
    this.P = new Float32Array(max * 3);
    this.V = new Float32Array(max * 3);
    this.C = new Float32Array(max * 3);
    this.L = new Float32Array(max * 2); // 年龄, 寿命
    this.S = new Float32Array(max * 3); // 大小, 拉伸, 强度
    this.D = new Float32Array(max * 4); // 阻力, 重力, 闪烁, 随机相位
    this.X = new Array(max).fill(null); // 吸引 / 路径
    const base = new THREE.PlaneGeometry(2, 2);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    this.iPos = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iVel = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.iCol = new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(THREE.DynamicDrawUsage);
    this.iSize = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iPos', this.iPos);
    g.setAttribute('iVel', this.iVel);
    g.setAttribute('iCol', this.iCol);
    g.setAttribute('iSize', this.iSize);
    g.instanceCount = 0;
    this.geo = g;
    const mat = new THREE.ShaderMaterial({ vertexShader: SPARK_VS, fragmentShader: SPARK_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
    scene.add(this.mesh);
    this.pending = [];
    this.gain = 0.62; // 全局亮度
  }
  /** o: color, i(强度), size, life, stretch, drag, g(重力), tw(闪烁 0–1), attract{to,k,kill}, path(u→V3)+speed, delay */
  emit(p, v, o = {}) {
    if (o.delay > 0) {
      this.pending.push({ t: this.time + o.delay, p: p.clone(), v: v.clone(), o: { ...o, delay: 0 } });
      return;
    }
    if (this.n >= this.max) return;
    const i = this.n++;
    this.P.set([p.x, p.y, p.z], i * 3);
    this.V.set([v.x, v.y, v.z], i * 3);
    _col.set(o.color || '#ffffff');
    this.C.set([_col.r, _col.g, _col.b], i * 3);
    this.L[i * 2] = 0;
    this.L[i * 2 + 1] = o.life ?? 0.6;
    this.S.set([o.size ?? 0.05, o.stretch ?? 0.012, o.i ?? 3], i * 3);
    this.D.set([o.drag ?? 2, o.g ?? 0, o.tw ?? 0, rnd() * 6.28], i * 4);
    this.X[i] = o.attract || o.path ? { attract: o.attract, path: o.path, speed: o.speed ?? 1, u: 0, jitter: o.jitter ?? 0 } : null;
  }
  burst(p, n, o = {}) {
    const [s0, s1] = o.speed || [2, 6];
    for (let j = 0; j < n; j++) {
      let d = new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize();
      if (o.dir) d = o.dir.clone().addScaledVector(d, o.spread ?? 0.6).normalize();
      if (o.flat) d.y *= o.flat;
      this.emit(p.clone().addScaledVector(d, o.r0 ?? 0), d.multiplyScalar(rr(s0, s1)).add(o.base || new V3()), {
        ...o, color: Array.isArray(o.colors) ? pick(o.colors) : o.color, life: Array.isArray(o.life) ? rr(o.life[0], o.life[1]) : o.life, size: Array.isArray(o.size) ? rr(o.size[0], o.size[1]) : o.size,
      });
    }
  }
  /** 环形冲击：在 normal 所在平面内向外扩散 */
  ring(c, n, o = {}) {
    const N = (o.normal || UP).clone().normalize();
    const A = new V3(1, 0, 0).cross(N);
    if (A.lengthSq() < 1e-4) A.set(0, 0, 1).cross(N);
    A.normalize();
    const B = new V3().crossVectors(N, A);
    for (let j = 0; j < n; j++) {
      const a = (j / n) * Math.PI * 2 + rr(-0.05, 0.05);
      const d = A.clone().multiplyScalar(Math.cos(a)).addScaledVector(B, Math.sin(a));
      this.emit(c.clone().addScaledVector(d, o.r0 ?? 0.2), d.multiplyScalar(rr(o.speed?.[0] ?? 5, o.speed?.[1] ?? 8)).addScaledVector(N, rr(0, o.lift ?? 0.5)), {
        ...o, color: Array.isArray(o.colors) ? pick(o.colors) : o.color, life: rr(o.life?.[0] ?? 0.4, o.life?.[1] ?? 0.7), size: o.size ?? 0.06, stretch: o.stretch ?? 0.03,
      });
    }
  }
  /** 从四周汇聚到目标点（到达即消失） */
  converge(to, n, o = {}) {
    for (let j = 0; j < n; j++) {
      const d = new V3(rr(-1, 1), rr(-0.4, 1), rr(-1, 1)).normalize();
      const p = to.clone().addScaledVector(d, rr(o.r?.[0] ?? 2, o.r?.[1] ?? 4));
      const tang = new V3().crossVectors(d, UP).normalize().multiplyScalar(rr(1, 3) * (o.swirl ?? 1));
      this.emit(p, tang, { ...o, color: Array.isArray(o.colors) ? pick(o.colors) : o.color, life: o.life ?? 1.2, size: o.size ?? 0.05, stretch: 0.03, drag: 1.2, attract: { to, k: o.k ?? 22, kill: 0.12 } });
    }
  }
  /** 沿路径流动的光点：path(u) 返回 u∈[0,1] 处的位置 */
  stream(path, n, o = {}) {
    for (let j = 0; j < n; j++) this.emit(path(0), new V3(), { ...o, color: Array.isArray(o.colors) ? pick(o.colors) : o.color, path, speed: rr(o.speed?.[0] ?? 0.8, o.speed?.[1] ?? 1.4), delay: (o.delay ?? 0) + rr(0, o.spreadT ?? 0.3), jitter: o.jitter ?? 0.04 });
  }
  update(dt) {
    this.time += dt;
    if (this.pending.length) {
      const due = this.pending.filter((q) => q.t <= this.time);
      this.pending = this.pending.filter((q) => q.t > this.time);
      for (const q of due) this.emit(q.p, q.v, q.o);
    }
    const P = this.P, V = this.V, C = this.C, L = this.L, S = this.S, D = this.D, X = this.X;
    const ip = this.iPos.array, iv = this.iVel.array, ic = this.iCol.array, is = this.iSize.array;
    let i = 0;
    while (i < this.n) {
      L[i * 2] += dt;
      const age = L[i * 2], life = L[i * 2 + 1];
      const x = X[i];
      let dead = age >= life;
      if (!dead && dt > 0) {
        const i3 = i * 3;
        if (x && x.path) {
          x.u = Math.min(1, x.u + dt * x.speed);
          const q = x.path(x.u);
          const nx = q.x + Math.sin(age * 23 + D[i * 4 + 3]) * x.jitter, ny = q.y + Math.cos(age * 19 + D[i * 4 + 3]) * x.jitter, nz = q.z;
          V[i3] = (nx - P[i3]) / dt;
          V[i3 + 1] = (ny - P[i3 + 1]) / dt;
          V[i3 + 2] = (nz - P[i3 + 2]) / dt;
          P[i3] = nx;
          P[i3 + 1] = ny;
          P[i3 + 2] = nz;
          if (x.u >= 1) dead = true;
        } else {
          if (x && x.attract) {
            const t = x.attract.to, dx = t.x - P[i3], dy = t.y - P[i3 + 1], dz = t.z - P[i3 + 2];
            const k = x.attract.k * dt;
            V[i3] += dx * k;
            V[i3 + 1] += dy * k;
            V[i3 + 2] += dz * k;
            if (dx * dx + dy * dy + dz * dz < x.attract.kill * x.attract.kill) dead = true;
          }
          const f = Math.exp(-D[i * 4] * dt);
          V[i3] *= f;
          V[i3 + 1] = V[i3 + 1] * f - D[i * 4 + 1] * dt;
          V[i3 + 2] *= f;
          P[i3] += V[i3] * dt;
          P[i3 + 1] += V[i3 + 1] * dt;
          P[i3 + 2] += V[i3 + 2] * dt;
        }
      }
      if (dead) {
        const j = --this.n;
        if (j !== i) {
          P.copyWithin(i * 3, j * 3, j * 3 + 3);
          V.copyWithin(i * 3, j * 3, j * 3 + 3);
          C.copyWithin(i * 3, j * 3, j * 3 + 3);
          L.copyWithin(i * 2, j * 2, j * 2 + 2);
          S.copyWithin(i * 3, j * 3, j * 3 + 3);
          D.copyWithin(i * 4, j * 4, j * 4 + 4);
          X[i] = X[j];
        }
        X[j] = null;
        continue;
      }
      const u = age / life;
      let a = Math.min(1, age / 0.04) * (1 - u * u);
      const tw = D[i * 4 + 2];
      if (tw > 0) a *= 1 - tw * (0.5 + 0.5 * Math.sin(this.time * 17 + D[i * 4 + 3]));
      const inten = S[i * 3 + 2] * this.gain;
      ip[i * 3] = P[i * 3];
      ip[i * 3 + 1] = P[i * 3 + 1];
      ip[i * 3 + 2] = P[i * 3 + 2];
      iv[i * 3] = V[i * 3];
      iv[i * 3 + 1] = V[i * 3 + 1];
      iv[i * 3 + 2] = V[i * 3 + 2];
      ic[i * 4] = C[i * 3] * inten;
      ic[i * 4 + 1] = C[i * 3 + 1] * inten;
      ic[i * 4 + 2] = C[i * 3 + 2] * inten;
      ic[i * 4 + 3] = a;
      is[i * 2] = S[i * 3] * (0.6 + 0.4 * (1 - u));
      is[i * 2 + 1] = S[i * 3 + 1];
      i++;
    }
    this.geo.instanceCount = this.n;
    for (const at of [this.iPos, this.iVel, this.iCol, this.iSize]) {
      at.needsUpdate = true;
      at.clearUpdateRanges?.();
      at.addUpdateRange?.(0, this.n * at.itemSize);
    }
  }
}

/* ------------------------------------------------------------------ */
/* 全屏后期                                                             */
/* ------------------------------------------------------------------ */
export const ScreenShader = {
  uniforms: {
    tDiffuse: { value: null }, uAspect: { value: 1 }, uLine: { value: 0 }, uLineW: { value: 0 }, uLineY: { value: 0.5 }, uLineX: { value: 0.5 }, uAngle: { value: 0 }, uReveal: { value: 1 },
    uSplit: { value: 0 }, uFlash: { value: 0 }, uAberr: { value: 0 }, uTint: { value: 0 }, uDark: { value: 0 }, uTime: { value: 0 },
    // 斷界：画面沿斩线真正裂开（uGap 裂缝宽、uShift 沿线错位、uTilt 两半各自微转），uShatter 玻璃碎裂，uDesat 去色（保留红色）
    uGap: { value: 0 }, uShift: { value: 0 }, uTilt: { value: 0 }, uDesat: { value: 0 }, uShatter: { value: 0 }, uSeed: { value: 0 },
    // 蓄力时的空间扭曲（以 uWarpC 为中心的涟漪与向内收缩）
    uWarp: { value: 0 }, uWarpC: { value: new THREE.Vector2(0.5, 0.5) }, uRevDir: { value: 0 },
    // 冲击波：以 uShockC 为圆心、半径 uShockR 的一圈折射往外推
    uShock: { value: 0 }, uShockC: { value: new THREE.Vector2(0.5, 0.5) }, uShockR: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uAspect, uLine, uLineW, uLineY, uLineX, uAngle, uReveal, uSplit, uFlash, uAberr, uTint, uDark, uTime;
uniform float uGap, uShift, uTilt, uDesat, uShatter, uSeed, uWarp, uRevDir, uShock, uShockR; uniform vec2 uWarpC, uShockC; varying vec2 vUv;
vec2 hash2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
// x: 到最近裂纹的距离（F2-F1），yz: 所在碎片的随机数
vec3 vor(vec2 x){
  vec2 n = floor(x), f = fract(x);
  float d1 = 8.0, d2 = 8.0; vec2 id = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)), o = hash2(n + g + uSeed), r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = n + g; } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d2) - sqrt(d1), hash2(id + 3.7));
}
void main(){
  vec2 uv = vUv;
  if (uWarp > 0.0) {
    vec2 q = (uv - uWarpC) * vec2(uAspect, 1.0);
    float r = length(q);
    vec2 dir = r > 1e-4 ? q / r : vec2(0.0);
    float rip = sin(r * 42.0 - uTime * 16.0) * exp(-r * 2.4);
    uv += dir * (rip * 0.010 + exp(-r * 4.0) * 0.035) * uWarp / vec2(uAspect, 1.0);
  }
  if (uShock > 0.0) {
    vec2 q = (uv - uShockC) * vec2(uAspect, 1.0);
    float r = length(q), w = r - uShockR;
    vec2 dir = r > 1e-4 ? q / r : vec2(0.0);
    uv -= dir * exp(-w * w * 700.0) * 0.022 * uShock / vec2(uAspect, 1.0);
  }
  vec2 p = vec2((uv.x - uLineX) * uAspect, uv.y - uLineY);
  vec2 n = vec2(-sin(uAngle), cos(uAngle));
  vec2 td = vec2(cos(uAngle), sin(uAngle));
  float d = dot(p, n);
  float sd = d >= 0.0 ? 1.0 : -1.0;
  uv += vec2(td.x / uAspect, td.y) * uSplit * sd;
  uv.y += uSplit * 0.35 * sd;
  float hg = uGap * 0.5, inVoid = 0.0;
  if (uGap > 0.0 || abs(uShift) > 0.0 || abs(uTilt) > 0.0) {
    inVoid = 1.0 - step(hg, abs(d));
    vec2 q = p - sd * (n * hg + td * uShift);
    float an = -sd * uTilt;
    q = vec2(cos(an) * q.x - sin(an) * q.y, sin(an) * q.x + cos(an) * q.y);
    uv = vec2(q.x / uAspect + uLineX, q.y + uLineY);
  }
  vec3 vc = vec3(1.0, 0.5, 0.5);
  if (uShatter > 0.0) {
    vc = vor(vec2(uv.x * uAspect, uv.y) * 4.2);
    uv += (vc.yz - 0.5) * 0.045 * uShatter;
  }
  vec2 c = uv - 0.5;
  vec3 col;
  col.r = texture2D(tDiffuse, uv + c * uAberr).r;
  col.g = texture2D(tDiffuse, uv).g;
  col.b = texture2D(tDiffuse, uv - c * uAberr).b;
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  // 去色时只留下高饱和的血红（花瓣、剑光），粉色的糰子也一起褪成灰
  float keep = smoothstep(0.8, 0.94, (col.r - min(col.g, col.b)) / max(col.r, 1e-3)) * step(max(col.g, col.b), col.r);
  col = mix(col, vec3(lum) * vec3(0.92, 0.9, 0.96), uDesat * (1.0 - keep));
  col *= max(0.2, 1.0 - uDark * 0.5);
  float vig = smoothstep(0.35, 1.05, length(c * vec2(uAspect, 1.0)) / max(uAspect, 1.0) * 1.6);
  col = mix(col, col * vec3(0.55, 0.08, 0.16), vig * uTint);
  if (inVoid > 0.5) {
    // 裂缝里是虚空：近黑的暗红，几缕顺着斩线流动的细剑气，切口边缘发烫
    float e = abs(d) / max(hg, 1e-4);
    float al = dot(p, td);
    float st = pow(0.5 + 0.5 * sin(d * 520.0 + sin(al * 5.0 - uTime * 2.0) * 2.5), 30.0);
    st *= 0.5 + 0.5 * sin(al * 9.0 - uTime * 11.0 + d * 90.0);
    col = mix(vec3(0.01, 0.0, 0.004), vec3(0.3, 0.0, 0.045), pow(e, 2.5)) + vec3(0.75, 0.03, 0.12) * st * (1.0 - e * 0.6) + vec3(2.2, 0.1, 0.26) * pow(e, 20.0);
  }
  if (uGap > 0.0) col += vec3(2.4, 0.18, 0.34) * exp(-abs(abs(d) - hg) / 0.003) * min(1.0, uGap * 60.0);
  if (uShatter > 0.0) {
    float edge = 1.0 - smoothstep(0.0, 0.03, vc.x);
    col *= 1.0 + (vc.y - 0.5) * 0.45 * uShatter;
    col += (vec3(0.9, 0.75, 0.8) + vec3(1.2, 0.05, 0.2) * vc.z) * edge * uShatter;
  }
  float rv = uRevDir > 0.5 ? step(vUv.x, uReveal) : step(1.0 - uReveal, vUv.x);
  float w = mix(0.0025, 0.03, uLineW);
  float glow = exp(-abs(d) / w) * uLine * rv;
  float core = exp(-abs(d) / (w * 0.12)) * uLine * rv;
  col += vec3(1.0, 0.25, 0.42) * glow * 2.4 + vec3(1.0, 0.95, 0.97) * core * 4.0;
  col = mix(col, vec3(1.0, 0.94, 0.96) * 1.5, clamp(uFlash, 0.0, 1.0));
  gl_FragColor = vec4(col, 1.0);
}`,
};

/* ------------------------------------------------------------------ */
/* 地面：环形斩痕、纵向裂地、碎石、尘土                                    */
/* ------------------------------------------------------------------ */
const DECAL_VS = 'varying vec2 vL; void main(){ vL = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const DECAL_COMMON = `
float h1(float n){ return fract(sin(n) * 43758.5453); }
float vn(float x){ float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i + uSeed), h1(i + 1.0 + uSeed), f); }
vec2 hash2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
vec2 vEdge(vec2 x){
  vec2 n = floor(x), f = fract(x); float d1 = 8.0, d2 = 8.0; vec2 id = vec2(0.0);
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)), r = g + hash2(n + g + uSeed) - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = n + g; } else if (d < d2) d2 = d;
  }
  return vec2(sqrt(d2) - sqrt(d1), hash2(id).x);
}`;
// 环形斩痕：沿挥动方向逐渐“划”出来；中间一道红热的刃口，两侧焦黑、边缘参差
const SCAR_FS = `uniform float uRin, uRout, uStart, uDir, uReveal, uHeat, uAlpha, uSeed; varying vec2 vL;
${DECAL_COMMON}
void main(){
  float r = length(vL), a = atan(vL.y, vL.x);
  float prog = mod((a - uStart) * uDir, 6.2831853) / 6.2831853;
  if (prog > uReveal) discard;
  float v = (r - uRin) / (uRout - uRin);
  float wob = (vn(a * 5.0 + 3.0) - 0.5) * 0.16;
  float c0 = 0.5 + wob;
  float w0 = 0.075 + 0.06 * vn(a * 23.0);
  float d0 = abs(v - c0) / w0;
  float cut = 1.0 - smoothstep(0.55, 1.0, d0);
  // 主斩痕两侧各一道断续的细划痕
  float s1 = (1.0 - smoothstep(0.4, 1.0, abs(v - c0 + 0.21 + wob * 0.4) / 0.028)) * step(0.35, vn(a * 13.0 + 7.0));
  float s2 = (1.0 - smoothstep(0.4, 1.0, abs(v - c0 - 0.23) / 0.022)) * step(0.45, vn(a * 17.0 + 2.0));
  float sc = (v - c0) / 0.28;
  float scorch = exp(-sc * sc) * 0.28;
  float lead = smoothstep(uReveal - 0.2, uReveal, prog) * step(uReveal, 0.999);
  float core = exp(-d0 * d0 * 3.0) * cut;
  float mask = max(cut, max(s1 * 0.75, s2 * 0.6));
  float alpha = max(mask * 0.9, scorch) * uAlpha;
  if (alpha < 0.004) discard;
  vec3 col = mix(vec3(0.3, 0.13, 0.12), vec3(0.08, 0.012, 0.02), mask) + vec3(3.4, 0.22, 0.38) * (core + (s1 + s2) * 0.35) * (uHeat + lead * 1.6);
  gl_FragColor = vec4(col, alpha);
}`;
// 纵向裂地：冲击点一圈放射状裂纹的焦坑，一条参差的主裂缝向前延伸，两侧有分叉细缝，缝里透出红热
const CRACK_FS = `uniform float uLen, uR0, uReveal, uHeat, uAlpha, uSeed; uniform vec3 uHot; varying vec2 vL;
${DECAL_COMMON}
void main(){
  float x = vL.x, z = vL.y;
  float front = uReveal * uLen;
  if (z > front) discard;
  float xc = ((vn(z * 0.8) - 0.5) * 0.9 + (vn(z * 2.9 + 7.0) - 0.5) * 0.4 + (vn(z * 8.0 + 3.0) - 0.5) * 0.14) * smoothstep(0.0, 1.6, z);
  float taper = 1.0 - smoothstep(uLen * 0.55, uLen, z);
  float wm = (0.4 - 0.26 * clamp(z / uLen, 0.0, 1.0)) * taper + 0.012;
  float dm = abs(x - xc);
  float mainC = (1.0 - smoothstep(wm * 0.45, wm, dm)) * step(0.0, z);
  float lip = (1.0 - smoothstep(wm, wm * 2.6, dm)) * step(0.0, z) * taper;
  vec2 ve = vEdge(vL * vec2(1.4, 0.9));
  float near = exp(-dm * dm / 0.8) * taper * step(0.0, z);
  float fis = (1.0 - smoothstep(0.025, 0.07 + 0.05 * near, ve.x)) * near * step(0.3, ve.y);
  float rc = length(vL);
  float crater = 1.0 - smoothstep(uR0 * 0.55, uR0, rc);
  vec2 ve2 = vEdge(vec2(atan(vL.y, vL.x) * 2.2, log(rc + 0.25) * 3.2));
  float radial = (1.0 - smoothstep(0.02, 0.08, ve2.x)) * (1.0 - smoothstep(uR0 * 0.7, uR0 * 1.35, rc));
  float crack = clamp(max(mainC, max(fis * 0.85, radial * 0.9)), 0.0, 1.0);
  float inner = mainC * (1.0 - smoothstep(0.0, wm * 0.5, dm));
  float hot = uHeat * (inner * 1.4 + fis * 0.45 + radial * 0.6) * (0.55 + 0.45 * smoothstep(front - 3.0, front, z) + crater * 0.5);
  vec3 col = mix(vec3(0.3, 0.16, 0.15), vec3(0.05, 0.01, 0.015), max(crack, crater * 0.55)) + uHot * hot;
  float a = max(crack, max(crater * 0.4, lip * 0.45));
  gl_FragColor = vec4(col, a * uAlpha);
}`;

export class GroundFX {
  constructor(scene) {
    this.scene = scene;
    this.decals = [];
    this.time = 0;
    // 碎石
    const rg = new THREE.IcosahedronGeometry(1, 0);
    rg.computeVertexNormals();
    this.rockMax = 260;
    this.rocks = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0.02, flatShading: true }), this.rockMax);
    this.rocks.castShadow = true;
    this.rocks.frustumCulled = false;
    this.rocks.count = 0;
    this.rocks.setColorAt(0, new THREE.Color());
    scene.add(this.rocks);
    this.R = [];
    // 尘土（普通混合，浅色背景上也看得见）
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,255,255,0.9)');
    gr.addColorStop(0.5, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, 64, 64);
    this.dustTex = new THREE.CanvasTexture(c);
    this.dust = [];
  }
  /** 环形斩痕。center 地面圆心；start 起始方位角（atan2(z,x)）；dir ±1 挥动方向；reveal 划完所需秒数 */
  ring(center, { rIn = 1.8, rOut = 3.4, start = 0, dir = -1, reveal = 0.3, heat = 1, life = 7, seed = rnd() * 50 } = {}) {
    const geo = new THREE.RingGeometry(rIn, rOut, 128, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uRin: { value: rIn }, uRout: { value: rOut }, uStart: { value: start }, uDir: { value: dir }, uReveal: { value: 0 }, uHeat: { value: heat }, uAlpha: { value: 1 }, uSeed: { value: seed } },
      vertexShader: DECAL_VS, fragmentShader: SCAR_FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    return this.addDecal(geo, mat, center, 0, { reveal, heat, life });
  }
  /** 纵向裂地：从 start 沿 dir 延伸 len 米 */
  crack(start, dir, { len = 11, width = 3.2, r0 = 1.9, reveal = 0.28, heat = 1.4, life = 9, decay = 0.55, seed = rnd() * 50, hot = [3.8, 0.3, 0.26] } = {}) {
    const geo = new THREE.PlaneGeometry(width, len + r0 * 1.4, 1, 1);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, (len - r0 * 1.4) / 2);
    // PlaneGeometry 旋转后局部 z 与世界 -y 对应：翻转 z 让 +z 指向前方
    geo.scale(1, 1, -1);
    const mat = new THREE.ShaderMaterial({
      uniforms: { uLen: { value: len }, uR0: { value: r0 }, uReveal: { value: 0 }, uHeat: { value: heat }, uAlpha: { value: 1 }, uSeed: { value: seed }, uHot: { value: new THREE.Vector3(...hot) } },
      vertexShader: DECAL_VS.replace('vL = position.xz', 'vL = vec2(position.x, -position.z)'), fragmentShader: CRACK_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    });
    return this.addDecal(geo, mat, start, Math.atan2(-dir.x, -dir.z), { reveal, heat, life, decay });
  }
  addDecal(geo, mat, pos, rotY, o) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(pos.x, 0.018 + this.decals.length * 0.0004, pos.z);
    m.rotation.y = rotY;
    m.renderOrder = 2;
    m.receiveShadow = false;
    this.scene.add(m);
    const d = { m, mat, t0: this.time, ...o };
    this.decals.push(d);
    return d;
  }
  /** 碎石：o.dir 主方向（可省略）、spread、speed、up、size、colors、life */
  debris(pos, n, o = {}) {
    const cols = (o.colors || ['#9c8a82', '#b9a79d', '#7d6a64', '#cdbab0']).map((c) => new THREE.Color(c));
    for (let k = 0; k < n; k++) {
      if (this.R.length >= this.rockMax) this.R.shift();
      let d = new V3(rr(-1, 1), 0, rr(-1, 1)).normalize();
      if (o.dir) d = o.dir.clone().setY(0).normalize().addScaledVector(d, o.spread ?? 0.6).normalize();
      const sp = rr(...(o.speed || [2, 6]));
      this.R.push({
        p: pos.clone().add(new V3(rr(-1, 1), 0, rr(-1, 1)).multiplyScalar(o.r0 ?? 0.3)).setY(Math.max(0.05, pos.y)),
        v: d.multiplyScalar(sp).setY(rr(...(o.up || [4, 9]))),
        q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rr(0, 6), rr(0, 6), rr(0, 6))),
        ax: new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize(), w: rr(6, 16),
        s: rr(...(o.size || [0.06, 0.2])),
        sx: new V3(rr(0.7, 1.3), rr(0.5, 1), rr(0.7, 1.3)),
        c: pick(cols), age: 0, life: o.life ?? rr(2.2, 3.4), bounce: 0,
      });
    }
  }
  /** 尘土团 */
  puff(pos, { size = 1.6, life = 1.2, color = '#d9c8bf', vel = new V3(), opacity = 0.55 } = {}) {
    const m = new THREE.SpriteMaterial({ map: this.dustTex, color: new THREE.Color(color), transparent: true, depthWrite: false, opacity });
    const s = new THREE.Sprite(m);
    s.position.copy(pos);
    s.renderOrder = 3;
    this.scene.add(s);
    this.dust.push({ s, v: vel.clone(), age: 0, life, size, op: opacity, rot: rr(-1, 1) });
    if (this.dust.length > 90) this.killDust(this.dust.shift());
  }
  killDust(d) {
    this.scene.remove(d.s);
    d.s.material.dispose();
  }
  update(dt) {
    this.time += dt;
    for (const d of this.decals) {
      const t = this.time - d.t0;
      d.mat.uniforms.uReveal.value = d.reveal > 0 ? clamp(t / d.reveal, 0, 1) : 1;
      d.mat.uniforms.uHeat.value = d.heat * Math.exp(-Math.max(0, t - d.reveal) * (d.decay ?? 1.1));
      d.mat.uniforms.uAlpha.value = 1 - smooth(d.life - 1.6, d.life, t);
      if (t > d.life) {
        this.scene.remove(d.m);
        d.m.geometry.dispose();
        d.mat.dispose();
        d.done = true;
      }
    }
    this.decals = this.decals.filter((d) => !d.done);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3();
    let n = 0;
    for (const r of this.R) {
      r.age += dt;
      if (r.age > r.life) continue;
      if (dt > 0) {
        r.v.y -= 22 * dt;
        r.p.addScaledVector(r.v, dt);
        const floor = r.s * 0.45;
        if (r.p.y < floor) {
          r.p.y = floor;
          if (r.v.y < -1.5 && r.bounce < 2) {
            r.v.y *= -0.32;
            r.bounce++;
          } else r.v.y = 0;
          r.v.x *= 0.55;
          r.v.z *= 0.55;
          r.w *= 0.5;
        }
        r.q.premultiply(q.setFromAxisAngle(r.ax, r.w * dt));
      }
      const k = 1 - smooth(r.life - 0.6, r.life, r.age);
      m.compose(r.p, r.q, sc.copy(r.sx).multiplyScalar(r.s * k));
      this.rocks.setMatrixAt(n, m);
      this.rocks.setColorAt(n, r.c);
      n++;
    }
    this.R = this.R.filter((r) => r.age <= r.life);
    this.rocks.count = n;
    this.rocks.instanceMatrix.needsUpdate = true;
    if (this.rocks.instanceColor) this.rocks.instanceColor.needsUpdate = true;
    for (const d of this.dust) {
      d.age += dt;
      const u = d.age / d.life;
      d.s.position.addScaledVector(d.v, dt);
      d.v.multiplyScalar(Math.exp(-dt * 2.5));
      d.s.scale.setScalar(d.size * (0.45 + 1.1 * outCubic(u)));
      d.s.material.opacity = d.op * (1 - u) * Math.min(1, d.age / 0.06);
      d.s.material.rotation += d.rot * dt;
      if (u >= 1) {
        this.killDust(d);
        d.done = true;
      }
    }
    this.dust = this.dust.filter((d) => !d.done);
  }
}

/* ------------------------------------------------------------------ */
/* 玻璃碎片：画面碎裂时，镜头前飞散的反光碎片                               */
/* ------------------------------------------------------------------ */
export class Shards {
  constructor(scene, max = 120) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.6, 0, -0.45, -0.4, 0.02, 0.5, -0.3, -0.02], 3));
    g.setAttribute('bary', new THREE.Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1], 3));
    g.computeVertexNormals();
    // 玻璃碎片：几乎透明的暗红玻璃，掠射角泛白，碎口边缘发出红白的光
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `attribute vec3 bary; varying vec3 vB; varying float vF;
void main(){
  vB = bary;
  vec4 wp = modelMatrix * instanceMatrix * vec4(position, 1.0);
  vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vF = abs(dot(n, normalize(cameraPosition - wp.xyz)));
  gl_Position = projectionMatrix * viewMatrix * wp;
}`,
      fragmentShader: `varying vec3 vB; varying float vF;
void main(){
  float m = min(vB.x, min(vB.y, vB.z));
  float edge = 1.0 - smoothstep(0.0, 0.07, m);
  float glint = pow(max(1.0 - vF, 0.0), 4.0);
  vec3 col = mix(vec3(0.16, 0.0, 0.03), vec3(1.0, 0.86, 0.9) * 1.6, glint) + vec3(2.2, 0.35, 0.5) * edge;
  gl_FragColor = vec4(col, 0.28 + 0.5 * glint + 0.7 * edge);
}`,
    });
    this.mesh = new THREE.InstancedMesh(g, mat, max);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.renderOrder = 9;
    scene.add(this.mesh);
    this.max = max;
    this.S = [];
  }
  /** 以镜头为基准，在画面前方铺满碎片；它们从斩线向两侧、朝镜头飞散 */
  burst(camera, { n = 90, lineN = new THREE.Vector2(0, 1) } = {}) {
    const fwd = camera.getWorldDirection(new V3()), right = new V3().crossVectors(fwd, camera.up).normalize(), up = new V3().crossVectors(right, fwd);
    for (let k = 0; k < n; k++) {
      if (this.S.length >= this.max) this.S.shift();
      const d = rr(1.6, 3.2), hh = d * Math.tan((camera.fov * Math.PI) / 360), hw = hh * camera.aspect;
      const sx = rr(-1.05, 1.05), sy = rr(-1.05, 1.05);
      const side = sx * lineN.x + sy * lineN.y >= 0 ? 1 : -1;
      const out = right.clone().multiplyScalar(lineN.x).addScaledVector(up, lineN.y).multiplyScalar(side * rr(1.5, 4.5));
      this.S.push({
        p: camera.position.clone().addScaledVector(fwd, d).addScaledVector(right, sx * hw).addScaledVector(up, sy * hh),
        v: out.addScaledVector(right, sx * rr(1, 3)).addScaledVector(up, sy * rr(0.5, 2)).addScaledVector(fwd, rr(-2.5, 1.5)),
        q: new THREE.Quaternion().setFromEuler(new THREE.Euler(rr(-0.4, 0.4), rr(-0.4, 0.4), rr(0, 6.28))).premultiply(camera.quaternion),
        ax: new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).normalize(), w: rr(3, 11), s: rr(0.08, 0.34) * (d / 2.4), age: 0, life: rr(0.9, 1.5),
      });
    }
  }
  update(dt) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3();
    let n = 0;
    for (const s of this.S) {
      s.age += dt;
      if (s.age > s.life) continue;
      s.v.y -= 6 * dt;
      s.p.addScaledVector(s.v, dt);
      s.q.premultiply(q.setFromAxisAngle(s.ax, s.w * dt));
      m.compose(s.p, s.q, sc.setScalar(s.s * (1 - smooth(s.life * 0.6, s.life, s.age))));
      this.mesh.setMatrixAt(n++, m);
    }
    this.S = this.S.filter((s) => s.age <= s.life);
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
