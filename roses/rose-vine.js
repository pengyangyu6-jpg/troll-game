/*
 * rose-vine.js — 程序化写实蔷薇（攀援蔷薇）长条模块
 *
 * 单位：厘米（cm）。长条沿 +X 方向延伸，+Y 向上，+Z 朝向观者（墙面在 -Z）。
 *
 * 两种模块：
 *   createMiddleSegment()  中间段：两端各有一个接口，可无限首尾相接
 *   createEndSegment()     收尾段：一端接口，另一端以花簇和嫩叶自然收尾（side: 'right' | 'left'）
 *
 * 接口约定（所有模块一致）：
 *   接口处主茎中心位于局部原点（中间段的另一个接口在 x = length），
 *   主茎切线严格为 ±X，茎半径 = STEM_RADIUS，截面环的朝向固定，
 *   因此任意两个接口重合即可无缝拼接。
 */
import * as THREE from 'three';

export const STEM_RADIUS = 0.42;
export const MIDDLE_LENGTH = 60;

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const FRONT = new V3(0, 0, 1);
const DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/* ------------------------------------------------------------------ */
/* 随机数与噪声                                                        */
/* ------------------------------------------------------------------ */

export function mulberry32(seed) {
  let a = seed >>> 0 || 0x9e3779b9;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rr = (r, a, b) => a + (b - a) * r();
const hashSeed = (seed, salt) => (Math.imul((seed | 0) + 0x632be5ab, 2654435761) ^ Math.imul(salt, 40503)) >>> 0;

function ihash(x, y, z) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967295;
}
function noise3(x, y, z) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const a = lerp(ihash(xi, yi, zi), ihash(xi + 1, yi, zi), u);
  const b = lerp(ihash(xi, yi + 1, zi), ihash(xi + 1, yi + 1, zi), u);
  const c = lerp(ihash(xi, yi, zi + 1), ihash(xi + 1, yi, zi + 1), u);
  const d = lerp(ihash(xi, yi + 1, zi + 1), ihash(xi + 1, yi + 1, zi + 1), u);
  return lerp(lerp(a, b, v), lerp(c, d, v), w) * 2 - 1;
}
const fbm = (x, y, z) =>
  noise3(x, y, z) * 0.6 + noise3(x * 2.13, y * 2.13, z * 2.13) * 0.28 + noise3(x * 4.37, y * 4.37, z * 4.37) * 0.12;

/* ------------------------------------------------------------------ */
/* 颜色                                                                */
/* ------------------------------------------------------------------ */

const col = (h) => new THREE.Color(h);

export const PALETTES = {
  pink: { name: '粉', swatch: '#e8849f', base: '#f6eccf', body: '#ee8aa8', deep: '#d24f7c', edge: '#f8c3d2', sheen: '#ffe0ea', trans: '#ff9ab8' },
  crimson: { name: '绯红', swatch: '#a8142f', base: '#e6c27a', body: '#b01530', deep: '#72061a', edge: '#940d26', sheen: '#ff9aa8', trans: '#d82040' },
  white: { name: '白', swatch: '#f1ebe2', base: '#eef0c8', body: '#f7f2ea', deep: '#eedfc8', edge: '#fcfaf7', sheen: '#ffffff', trans: '#fff4dc' },
  apricot: { name: '杏', swatch: '#f0a77c', base: '#f7e2a0', body: '#f6b58c', deep: '#ea8a5c', edge: '#fad6bd', sheen: '#ffe8d6', trans: '#ffb27a' },
};
const palCache = {};
function getPalette(key) {
  if (!palCache[key]) {
    const p = PALETTES[key] || PALETTES.pink;
    palCache[key] = { key, base: col(p.base), body: col(p.body), deep: col(p.deep), edge: col(p.edge), sheen: col(p.sheen), trans: col(p.trans) };
  }
  return palCache[key];
}

const GC = {
  stemGreen: col('#4d6e2c'), stemOlive: col('#6a6b35'), stemRed: col('#7c3528'), pith: col('#c9d49a'),
  hip: col('#62803a'), hipLow: col('#4b692a'), disc: col('#cfc775'),
  sepal: col('#4f6f2d'), sepalTip: col('#86502f'),
  pedicel: col('#58763a'), pedicelRed: col('#7d3e2d'),
  leaf: col('#2d5021'), leaf2: col('#416d2b'), leafEdge: col('#6a8a36'),
  leafYoung: col('#8a2432'), leafYoung2: col('#4f6a26'),
  rachis: col('#58742f'),
  thornBase: col('#6a3328'), thornMid: col('#8c4a32'), thornTip: col('#cfae7c'),
  filament: col('#f2e6a8'), anther: col('#e5a521'), antherDark: col('#b8780f'), stigma: col('#d9d27c'),
};

/* ------------------------------------------------------------------ */
/* 几何累加器                                                          */
/* ------------------------------------------------------------------ */

class Builder {
  constructor() {
    this.p = [];
    this.c = [];
    this.t = [];
    this.i = [];
  }
  get n() {
    return this.p.length / 3;
  }
  vert(x, y, z, c, u, v, M) {
    if (M) {
      const e = M.elements;
      this.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
    } else this.p.push(x, y, z);
    this.c.push(c.r, c.g, c.b);
    this.t.push(u, v);
  }
  grid(base, nu, nv, flip) {
    const w = nu + 1;
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = base + j * w + i, b = a + 1, c = a + w, d = c + 1;
        if (flip) this.i.push(a, c, b, b, c, d);
        else this.i.push(a, b, c, b, d, c);
      }
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.t, 2));
    g.setIndex(this.n > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}
const makeParts = () => ({ petal: new Builder(), green: new Builder(), leaf: new Builder(), stem: new Builder(), stamen: new Builder() });
const COL = new THREE.Color();

function basisMatrix(pos, yDir, zHint) {
  const Y = yDir.clone().normalize();
  let Z = zHint.clone().addScaledVector(Y, -zHint.dot(Y));
  if (Z.lengthSq() < 1e-6) Z = new V3(1, 0, 0).addScaledVector(Y, -Y.x);
  Z.normalize();
  const X = new V3().crossVectors(Y, Z);
  return new THREE.Matrix4().makeBasis(X, Y, Z).setPosition(pos);
}
const rotY = (a) => new THREE.Matrix4().makeRotationY(a);
const trans = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const sampleCurve = (ctrl, n) => new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.5).getSpacedPoints(n);

/* ------------------------------------------------------------------ */
/* 基础形体：管、旋转体、叶片状曲面                                      */
/* ------------------------------------------------------------------ */

function frames(pts, up, fixed) {
  const n = pts.length, T = [], N = [], B = [];
  for (let k = 0; k < n; k++) {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(n - 1, k + 1)];
    T.push(new V3().subVectors(b, a).normalize());
  }
  if (fixed) {
    for (let k = 0; k < n; k++) {
      const b = new V3().crossVectors(T[k], up);
      if (b.lengthSq() < 1e-8) b.set(0, 0, 1);
      b.normalize();
      B.push(b);
      N.push(new V3().crossVectors(b, T[k]));
    }
  } else {
    let n0 = up.clone().addScaledVector(T[0], -up.dot(T[0]));
    if (n0.lengthSq() < 1e-6) n0 = new V3(1, 0, 0).addScaledVector(T[0], -T[0].x);
    n0.normalize();
    N.push(n0);
    B.push(new V3().crossVectors(T[0], n0));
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
  }
  return { T, N, B };
}

/** 变半径管。radius(t, angle, k)；color(t, angle, dir, pos, out)。返回框架。 */
function addTube(B, pts, o) {
  const { radius, color, radial = 10, up = UP, fixed = false, capStart = false, capEnd = false, uvLen = 3, capColor = null } = o;
  const fr = frames(pts, up, fixed);
  const n = pts.length, base = B.n, dir = new V3();
  let s = 0;
  for (let k = 0; k < n; k++) {
    if (k) s += pts[k].distanceTo(pts[k - 1]);
    const t = k / (n - 1), P = pts[k], N = fr.N[k], Bn = fr.B[k];
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      dir.set(N.x * ca + Bn.x * sa, N.y * ca + Bn.y * sa, N.z * ca + Bn.z * sa);
      const rad = radius(t, a, k);
      color(t, a, dir, P, COL);
      B.vert(P.x + dir.x * rad, P.y + dir.y * rad, P.z + dir.z * rad, COL, i / radial, s / uvLen);
    }
  }
  B.grid(base, radial, n - 1, false);
  const cap = (k, end) => {
    const c = B.n, P = pts[k], T = fr.T[k];
    const e = end ? 0.01 : -0.01;
    B.vert(P.x + T.x * e, P.y + T.y * e, P.z + T.z * e, capColor || COL, 0.5, 0.5);
    const ring = base + k * (radial + 1);
    for (let i = 0; i < radial; i++) {
      if (end) B.i.push(ring + i, ring + i + 1, c);
      else B.i.push(ring + i + 1, ring + i, c);
    }
  };
  if (capStart) cap(0, false);
  if (capEnd) cap(n - 1, true);
  return fr;
}

function addLathe(B, M, nu, nv, prof, color, flip = false) {
  const base = B.n;
  for (let j = 0; j <= nv; j++) {
    const t = j / nv, pr = prof(t);
    for (let i = 0; i <= nu; i++) {
      const a = (i / nu) * Math.PI * 2;
      color(t, a, COL);
      B.vert(pr.r * Math.cos(a), pr.y, -pr.r * Math.sin(a), COL, i / nu, t, M);
    }
  }
  B.grid(base, nu, nv, flip);
}

/**
 * 叶片状曲面（花瓣、萼片）。局部坐标：基部在原点，沿 +Y 生长，向 +Z（远离花心）张开，X 为横向。
 * 主脉为 YZ 平面内的曲线（角度 a0→a1 + 末端反卷），横向按曲率 kappa 卷曲。
 */
function addBlade(B, M, o) {
  const { L, half, top = 0.3, a0, a1, bendPow = 1.3, reflex = 0, reflexStart = 0.45, kappa, roll = 0, rollPow = 2.2, ruffle = 0, seed = 0, notch = 0, nu = 12, nv = 16, color, flip = true, rho0 = 0 } = o;
  const NS = 48;
  const SY = new Float32Array(NS + 1), SZ = new Float32Array(NS + 1), SP = new Float32Array(NS + 1);
  const phiAt = (v) => a0 + (a1 - a0) * Math.pow(v, bendPow) + reflex * Math.pow(smooth(reflexStart, 1, v), 1.5);
  let y = 0, z = 0;
  for (let j = 0; j <= NS; j++) {
    SY[j] = y;
    SZ[j] = z;
    SP[j] = phiAt(j / NS);
    const pm = phiAt((j + 0.5) / NS);
    y += (Math.cos(pm) * L) / NS;
    z += (Math.sin(pm) * L) / NS;
  }
  const base = B.n;
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1;
      const lenU = 1 - top * (1 - Math.sqrt(Math.max(0, 1 - u * u))) - notch * Math.exp(-((u / 0.2) ** 2));
      const sv = v * lenU;
      const x = u * half(sv);
      const f = sv * NS, j0 = Math.min(NS - 1, Math.floor(f)), ft = f - j0;
      const ys = lerp(SY[j0], SY[j0 + 1], ft), zs = lerp(SZ[j0], SZ[j0 + 1], ft), ph = lerp(SP[j0], SP[j0 + 1], ft);
      const k = kappa(sv, rho0 + zs);
      let ax = x, nn = 0;
      if (Math.abs(k) > 1e-5) {
        const th = x * k;
        ax = Math.sin(th) / k;
        nn = -(1 - Math.cos(th)) / k;
      }
      if (roll) nn += roll * L * 0.16 * Math.pow(Math.abs(u), rollPow) * smooth(0.4, 1, sv);
      if (ruffle) {
        nn += ruffle * L * fbm(u * 2.3 + seed, sv * 3.1, seed * 1.7) * smooth(0.12, 0.85, sv);
        nn += ruffle * L * 0.6 * Math.sin(u * 9.5 + seed * 3.1) * u * u * smooth(0.45, 1, sv);
      }
      const sn = Math.sin(ph), cs = Math.cos(ph);
      color(u, sv, COL);
      B.vert(ax, ys - sn * nn, zs + cs * nn, COL, u * 0.5 + 0.5, sv, M);
    }
  }
  B.grid(base, nu, nv, flip);
}

/* ------------------------------------------------------------------ */
/* 花                                                                   */
/* ------------------------------------------------------------------ */

function petalHalf(W) {
  const c = 0.55;
  return (s) => (s < c ? W * (0.13 + 0.87 * Math.pow(Math.sin((s / c) * Math.PI * 0.5), 0.7)) : W * (1 - 0.1 * ((s - c) / (1 - c)) ** 2));
}

function petalColor(pal, k, o, vary, age, seed) {
  const deepAmt = clamp(k * 0.8 + (1 - o) * 0.3, 0, 1);
  const edgeAmt = (0.25 + 0.55 * (1 - k)) * age;
  const ao0 = lerp(0.74, 0.36, k);
  return (u, s, out) => {
    out.copy(pal.base).lerp(pal.body, smooth(0.0, 0.34, s));
    out.lerp(pal.deep, deepAmt * smooth(0.1, 0.5, s) * (1 - 0.45 * smooth(0.7, 1, s)));
    out.lerp(pal.edge, clamp(smooth(0.5, 1.0, s) * edgeAmt + Math.pow(Math.abs(u), 5) * 0.15, 0, 1));
    const streak = 1 + 0.045 * noise3(u * 7 + seed, s * 2.2, seed);
    out.multiplyScalar(lerp(ao0, 1, smooth(0.0, 0.5, s)) * vary * streak);
  };
}

/**
 * 一朵蔷薇。局部坐标：花托底部（与花梗相接处）在原点，花朝 +Y。
 * f.stage: 0 青色花苞 → 0.25 露色花苞 → 0.5 半开（杯状）→ 1 盛开
 */
function addFlower(P, M, f, pal) {
  const r = mulberry32(f.seed);
  const S = f.size, st = f.stage;
  const hipH = S * 0.27, hipR = S * 0.115;
  const age = f.age ?? 1;
  const lo = !!f.lod; // 低模：用于大量实例化的特效

  // 花托（蔷薇果的雏形）
  const hipProf = (t) => ({ r: hipR * (0.32 + 0.68 * Math.pow(Math.sin(Math.PI * t * 0.82), 0.8)), y: t * hipH });
  addLathe(P.green, M, lo ? 8 : 12, lo ? 5 : 8, hipProf, (t, a, out) => out.copy(GC.hipLow).lerp(GC.hip, smooth(0, 0.6, t)).multiplyScalar(1 + 0.06 * noise3(a * 3, t * 4, f.seed % 97)));
  const rimR = hipProf(1).r;
  addLathe(P.green, M, lo ? 8 : 12, lo ? 2 : 3, (t) => ({ r: rimR * (1 - t), y: hipH - 0.04 * S * Math.sin(Math.PI * t * 0.5) }), (t, a, out) => out.copy(GC.hip).lerp(GC.disc, smooth(0.2, 0.9, t)));

  // 萼片 ×5（“五兄弟，二有须、二无须、一半有”）
  const so = smooth(0.12, 0.62, st);
  for (let s = 0; s < 5; s++) {
    const ang = s * 72 * DEG + rr(r, -0.15, 0.15);
    const lobes = s < 2 ? 1 : s === 2 ? 0.5 : 0;
    const L = S * rr(r, 0.6, 0.76);
    const w = S * 0.072;
    const half = (v) => {
      let h = w * (0.55 + 0.45 * Math.sin(Math.min(v / 0.18, 1) * Math.PI * 0.5)) * (1 - 0.93 * smooth(0.08, 0.97, v));
      if (lobes) h += lobes * w * 0.9 * (Math.exp(-(((v - 0.42) / 0.045) ** 2)) + 0.8 * Math.exp(-(((v - 0.6) / 0.04) ** 2)));
      h += w * 0.55 * Math.exp(-(((v - 0.86) / 0.06) ** 2)) * (s % 2); // 叶状萼尖
      return h;
    };
    const Ms = M.clone().multiply(rotY(ang)).multiply(trans(0, hipH * 0.93, rimR * 0.95));
    addBlade(P.green, Ms, {
      L, half, top: 0, nu: lo ? 3 : 6, nv: lo ? 9 : lobes ? 26 : 16, flip: false,
      a0: lerp(16, 92, so) * DEG + rr(r, -0.1, 0.1),
      a1: lerp(-4, 150, so) * DEG + rr(r, -0.15, 0.15),
      bendPow: 1.1, reflex: so * 30 * DEG, reflexStart: 0.3,
      kappa: (v, rho) => lerp(1 / Math.max(rho + 0.06, 0.08), 1.2 / S, so),
      ruffle: 0.03, seed: r() * 50,
      color: (u, v, out) => out.copy(GC.sepal).lerp(GC.sepalTip, smooth(0.65, 1, v) * 0.45).multiplyScalar(1 + 0.08 * noise3(u * 4, v * 9, s)),
    });
  }

  // 花瓣（螺旋排列：137.5° 黄金角）
  const n = f.petals;
  const g = smooth(0, 0.55, st);
  const st2 = clamp((st - 0.22) / 0.78, 0, 1); // 花瓣在露色之后才开始张开
  const openC = f.openCenter ?? 0.6;
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1);
    const o = clamp(st2 * (1.36 - (1.12 - 0.55 * openC) * k) + rr(r, -0.04, 0.04) * st2, 0, 1);
    const L = S * (1 - 0.45 * Math.pow(k, 1.2)) * rr(r, 0.9, 1.07) * (0.7 + 0.3 * g);
    const W = L * (0.6 - 0.12 * k) * (0.5 + 0.5 * o);
    const rho0 = rimR * 0.85 * (1 - 0.55 * k);
    const ang = i * 137.508 * DEG + rr(r, -0.1, 0.1);
    const Mp = M.clone().multiply(rotY(ang)).multiply(trans(0, hipH * 0.97 + k * S * 0.035, rho0));
    Mp.multiply(new THREE.Matrix4().makeRotationZ(rr(r, -0.1, 0.1) * o)).multiply(rotY(rr(r, -0.12, 0.12) * o));
    const ko = 1 / (1.55 * W);
    addBlade(P.petal, Mp, {
      L, half: petalHalf(W), top: 0.32, notch: 0.035, rho0, nu: lo ? 6 : 12, nv: lo ? 8 : 16,
      a0: lerp(lerp(24, 10, k), lerp(74, 50, k), o) * DEG + rr(r, -0.07, 0.07) * o,
      a1: lerp(lerp(-20, -34, k), lerp(98, 58, k), o) * DEG + rr(r, -0.08, 0.08),
      bendPow: 1.25,
      reflex: o * o * lerp(34, 6, k) * DEG * rr(r, 0.7, 1.25),
      kappa: (s, rho) => lerp(Math.min(1 / Math.max(rho + 0.04, 0.05), 2.3 / W), ko * (1.25 - 0.75 * s), o),
      roll: o * (1 - 0.5 * k) * rr(r, 0.9, 1.6), rollPow: 2.6,
      ruffle: 0.014 + 0.04 * o, seed: r() * 100,
      color: petalColor(pal, k, o, rr(r, 0.93, 1.06), age, r() * 50),
    });
  }

  // 雄蕊与柱头
  if (st > 0.62 && f.stamens !== false) {
    const vis = smooth(0.62, 1, st);
    const ns = lo ? 16 : 46;
    for (let j = 0; j < ns; j++) {
      const a = j * 137.508 * DEG;
      const rad = hipR * rr(r, 0.28, 0.62);
      const len = S * rr(r, 0.13, 0.21) * (0.4 + 0.6 * vis);
      const tilt = rr(r, 12, 42) * DEG * (0.5 + 0.5 * vis);
      const ca = Math.cos(a), sa = -Math.sin(a);
      const p0 = new V3(rad * ca, hipH * 0.96, rad * sa);
      const d = new V3(Math.sin(tilt) * ca, Math.cos(tilt), Math.sin(tilt) * sa);
      const p1 = p0.clone().addScaledVector(d, len * 0.5);
      const p2 = p1.clone().addScaledVector(d, len * 0.5).add(new V3(ca, 0, sa).multiplyScalar(len * 0.12));
      const pts = sampleCurve([p0, p1, p2], 4).map((p) => p.applyMatrix4(M));
      addTube(P.stamen, pts, { radius: (t) => S * (lo ? 0.016 : 0.011) * (1 - 0.3 * t), radial: lo ? 3 : 4, color: (t, aa, dd, pp, out) => out.copy(GC.filament).multiplyScalar(lerp(0.7, 1, t)) });
      const tipDir = new V3().subVectors(p2, p1).normalize();
      const Ma = M.clone().multiply(basisMatrix(p2, tipDir, new V3(-sa, 0, ca)));
      const ar = S * rr(r, 0.026, 0.034);
      addLathe(P.stamen, Ma, lo ? 4 : 6, lo ? 3 : 4, (t) => ({ r: ar * 0.62 * Math.sin(Math.PI * t), y: -ar * Math.cos(Math.PI * t) + ar * 0.6 }), (t, aa, out) => out.copy(GC.anther).lerp(GC.antherDark, 0.35 * Math.abs(Math.sin(aa * 2))));
    }
    for (let j = 0, nst = lo ? 4 : 9; j < nst; j++) {
      const a = j * 137.508 * DEG, rad = hipR * 0.16 * Math.sqrt(j / nst);
      const Mc = M.clone().multiply(trans(rad * Math.cos(a), hipH + S * 0.02, -rad * Math.sin(a)));
      const sr = S * 0.03;
      addLathe(P.stamen, Mc, lo ? 4 : 6, lo ? 3 : 4, (t) => ({ r: sr * Math.sin(Math.PI * t), y: -sr * 0.8 * Math.cos(Math.PI * t) }), (t, aa, out) => out.copy(GC.stigma).multiplyScalar(lerp(0.75, 1, t)));
    }
  }
}

/* ------------------------------------------------------------------ */
/* 叶                                                                   */
/* ------------------------------------------------------------------ */

function addLeaflet(B, M, o) {
  const { len, wid, fold, arch, curl, young, seed, vary, lod } = o;
  const nu = lod ? 4 : 10, nT = lod ? 9 : 15, nv = nT * (lod ? 3 : 4);
  const base = B.n;
  const c1 = young > 0 ? GC.leaf.clone().lerp(GC.leafYoung, young * 0.55) : GC.leaf;
  const c2 = young > 0 ? GC.leaf2.clone().lerp(GC.leafYoung2, young * 0.7) : GC.leaf2;
  const asym = rr(mulberry32(seed | 0), -0.06, 0.06);
  for (let j = 0; j <= nv; j++) {
    const v = j / nv;
    let hw = wid * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.85)), 0.72);
    const f = v * nT + 0.35, tooth = Math.pow(f - Math.floor(f), 1.6);
    hw *= 1 - 0.09 * (1 - tooth) * smooth(0.06, 0.22, v) * (1 - smooth(0.9, 0.99, v));
    for (let i = 0; i <= nu; i++) {
      const u = (i / nu) * 2 - 1;
      const x = u * hw * (1 + asym * Math.sign(u));
      const au = Math.abs(u);
      const z = fold * Math.abs(x) - arch * len * v * v - curl * wid * au * au * au + 0.035 * wid * fbm(u * 2 + seed, v * 4, seed);
      const y = v * len;
      out(u, v);
      B.vert(x, y, z, COL, u * 0.5 + 0.5, v, M);
    }
  }
  function out(u, v) {
    COL.copy(c1).lerp(c2, 0.5 + 0.5 * fbm(u * 1.5 + seed, v * 2.5, seed * 0.3));
    COL.lerp(GC.leafEdge, Math.pow(Math.abs(u), 6) * 0.35);
    if (young > 0) COL.lerp(GC.leafYoung, young * clamp(0.85 * Math.pow(Math.abs(u), 2.5) + 0.6 * smooth(0.7, 1, v), 0, 0.9));
    COL.multiplyScalar(vary);
  }
  B.grid(base, nu, nv, false);
}

/** 羽状复叶。局部：叶柄基部在原点，叶轴沿 +Y，叶面朝 +Z。 */
function addCompoundLeaf(P, M, o, r) {
  const { size = 1, n = 5, young = 0, lod = false } = o;
  const pairs = (n - 1) >> 1;
  const pet = 1.25 * size, gap = 1.45 * size;
  const Lr = pet + gap * pairs;
  const droop = rr(r, 0.08, 0.2) * Lr;
  const sideBend = rr(r, -0.07, 0.07) * Lr;
  const rachis = (t) => new V3(sideBend * Math.sin(t * Math.PI), t * Lr, -droop * t * t);
  const pts = [];
  for (let k = 0; k <= 14; k++) pts.push(rachis(k / 14).applyMatrix4(M));
  const rc = young > 0 ? GC.rachis.clone().lerp(GC.leafYoung, young * 0.8) : GC.rachis;
  addTube(P.green, pts, { radius: (t) => size * lerp(0.075, 0.04, t), radial: lod ? 4 : 5, color: (t, a, d, p, out) => out.copy(rc) });
  // 托叶（贴生于叶柄基部，边缘细裂）
  for (const sgn of [-1, 1]) {
    const Ms = M.clone().multiply(basisMatrix(new V3(0, 0, 0), new V3(sgn * 0.25, 1, 0.05), new V3(0, 0, 1)));
    addBlade(P.leaf, Ms, {
      L: pet * 0.75, top: 0, nu: lod ? 2 : 4, nv: lod ? 8 : 14, flip: false, a0: 0, a1: 0.25,
      half: (v) => size * 0.11 * Math.sin(Math.PI * Math.pow(v, 0.7)) * (1 + 0.45 * Math.abs(Math.sin(v * 28))),
      kappa: () => 0, color: (u, v, out) => out.copy(GC.leaf2).lerp(GC.leafEdge, 0.3),
    });
  }
  const tan = (t) => rachis(Math.min(1, t + 0.01)).sub(rachis(Math.max(0, t - 0.01))).normalize();
  const leaflet = (t, side, lenL, ang) => {
    const p = rachis(t), T = tan(t);
    const Nn = new V3(0, 0, 1).addScaledVector(T, -T.z).normalize();
    const Xd = new V3().crossVectors(T, Nn);
    const a = ang * DEG;
    const D = T.clone().multiplyScalar(Math.cos(a)).addScaledVector(Xd, side * Math.sin(a)).normalize();
    const face = Nn.clone().addScaledVector(Xd, -side * rr(r, 0.1, 0.35)).normalize();
    const Ml = M.clone().multiply(basisMatrix(p.addScaledVector(D, 0.08 * size), D, face));
    addLeaflet(P.leaf, Ml, {
      len: lenL, wid: lenL * rr(r, 0.29, 0.34), fold: rr(r, 0.18, 0.34) + young * 0.35, arch: rr(r, 0.04, 0.12), curl: rr(r, 0.05, 0.16),
      young, seed: r() * 1000, vary: rr(r, 0.9, 1.08), lod,
    });
  };
  for (let p = 0; p < pairs; p++) {
    const t = (pet + gap * p) / Lr;
    const lenL = 3.0 * size * lerp(0.66, 0.9, pairs > 1 ? p / (pairs - 1) : 1);
    leaflet(t, -1, lenL * rr(r, 0.95, 1.04), rr(r, 52, 66));
    leaflet(t + 0.012, 1, lenL * rr(r, 0.95, 1.04), rr(r, 52, 66));
  }
  leaflet(1, 1, 3.3 * size, rr(r, -6, 6));
}

/* ------------------------------------------------------------------ */
/* 茎、皮刺、花梗、花簇                                                  */
/* ------------------------------------------------------------------ */

function stemColor(seed, opts = {}) {
  const { fadeAt = null, young = 0 } = opts;
  return (t, a, d, p, out) => {
    let fade = 1;
    if (fadeAt) for (const fx of fadeAt) fade *= smooth(0.4, 2.6, Math.abs(p.x - fx));
    const sun = clamp(d.y * 0.75 + d.z * 0.35, 0, 1);
    const nz = fbm(p.x * 0.33 + seed, p.y * 0.33, p.z * 0.33) * fade;
    const fleck = Math.max(0, noise3(p.x * 4.1 + seed, p.y * 4.1 + a * 1.3, p.z * 4.1) - 0.55) * fade;
    out.copy(GC.stemGreen).lerp(GC.stemOlive, clamp(0.3 + 0.3 * nz - young * 0.2, 0, 1));
    out.lerp(GC.stemRed, clamp(sun * (0.32 + 0.3 * nz) + young * 0.25, 0, 1));
    out.multiplyScalar(1 + fleck * 0.9);
  };
}

function addThorn(B, P0, T, R, size, stemR) {
  const len = 0.55 * size, rb = 0.17 * size;
  const pts = [];
  for (let k = 0; k <= 6; k++) {
    const t = k / 6;
    pts.push(P0.clone().addScaledVector(R, stemR * 0.82 + len * t).addScaledVector(T, -len * 0.55 * Math.pow(t, 1.7)));
  }
  addTube(B, pts, {
    up: T, radial: 7,
    radius: (t, a) => rb * Math.pow(1 - t, 1.15) * (1 + 1.3 * (1 - t) * Math.cos(a) ** 2) + 0.004,
    color: (t, a, d, p, out) => (t < 0.5 ? out.copy(GC.thornBase).lerp(GC.thornMid, t * 2) : out.copy(GC.thornMid).lerp(GC.thornTip, (t - 0.5) * 2)),
  });
}

function addPedicel(P, start, d0, d1, len, R = 0.09) {
  const p1 = start.clone().addScaledVector(d0, len * 0.45);
  const p2 = p1.clone().addScaledVector(d0.clone().lerp(d1, 0.5).normalize(), len * 0.32);
  const p3 = p2.clone().addScaledVector(d1, len * 0.23);
  const pts = sampleCurve([start, p1, p2, p3], 12);
  const fr = addTube(P.green, pts, {
    radius: (t) => R * (1.2 - 0.25 * t), radial: 6,
    color: (t, a, d, p, out) => out.copy(GC.pedicel).lerp(GC.pedicelRed, clamp(d.y * 0.4 + 0.15 + 0.2 * noise3(p.x * 3, p.y * 3, p.z * 3), 0, 1)),
  });
  return { end: pts[pts.length - 1], dir: fr.T[pts.length - 1] };
}

let SEG_LOD = false; // 生成长条模块时是否使用低模（大量摆放时用）
function flowerAt(P, pal, r, end, dir, f) {
  const roll = new V3(rr(r, -1, 1), rr(r, -1, 1), rr(r, -1, 1));
  addFlower(P, basisMatrix(end, dir, roll), { seed: (r() * 4294967296) >>> 0, lod: SEG_LOD, ...f }, pal);
}

/** 伞房状花簇：中心一朵先开，其余在周围（花苞、半开）。 */
function addCluster(P, pal, r, tip, tipDir, c) {
  const axis = tipDir.clone().addScaledVector(FRONT, c.frontBias ?? 0.9).normalize();
  const mainFace = axis.clone().addScaledVector(FRONT, 0.35).normalize();
  const pm = addPedicel(P, tip, tipDir, mainFace, rr(r, 1.3, 1.9));
  flowerAt(P, pal, r, pm.end, pm.dir, { size: c.mainSize ?? rr(r, 2.9, 3.3), stage: c.mainStage ?? rr(r, 0.93, 1), petals: c.petals ?? 26, openCenter: rr(r, 0.75, 0.95) });

  // 侧花方向在画面平面内展开，避开主茎一侧
  const away = Math.atan2(tipDir.y, tipDir.x);
  const offs = { 1: [rr(r, -80, 80)], 2: [-70, 70], 3: [-85, 0, 85], 4: [-115, -40, 40, 115] }[c.side.length] || [];
  c.side.forEach((stage, j) => {
    const psi = away + (offs[j] + rr(r, -14, 14)) * DEG;
    const scr = new V3(Math.cos(psi), Math.sin(psi), 0);
    const radial = scr.addScaledVector(axis, -scr.dot(axis)).normalize();
    const tilt = rr(r, 62, 78) * DEG;
    const dirOut = axis.clone().multiplyScalar(Math.cos(tilt)).addScaledVector(radial, Math.sin(tilt)).normalize();
    const start = tip.clone().addScaledVector(tipDir, -rr(r, 0.3, 1.1));
    const big = stage > 0.4;
    const len = rr(r, 4.4, 5.6) * (big ? 1.12 : 0.95);
    const face = dirOut.clone().addScaledVector(axis, 0.8).addScaledVector(FRONT, 0.35).normalize();
    const pe = addPedicel(P, start, dirOut, face, len, 0.085);
    flowerAt(P, pal, r, pe.end, pe.dir, { size: big ? rr(r, 2.6, 3.0) : rr(r, 2.3, 2.7), stage, petals: big ? 26 : 22, openCenter: rr(r, 0.4, 0.7) });
  });
}

function radialDir(fr, k, a) {
  return fr.N[k].clone().multiplyScalar(Math.cos(a)).addScaledVector(fr.B[k], Math.sin(a));
}

function leafOnStem(P, r, pts, fr, k, a, stemR, o) {
  const T = fr.T[k], R = radialDir(fr, k, a);
  const lean = rr(r, 42, 58) * DEG;
  const D = T.clone().multiplyScalar(Math.cos(lean)).addScaledVector(R, Math.sin(lean)).normalize();
  const face = new V3(rr(r, -0.25, 0.25), 0.55 + rr(r, -0.2, 0.2), 1).normalize();
  const M = basisMatrix(pts[k].clone().addScaledVector(R, stemR * 0.55), D, face);
  addCompoundLeaf(P, M, { lod: SEG_LOD, ...o }, r);
}

/** 侧枝：从主茎长出，末端是花簇，枝上带 1–2 片复叶。 */
function addShoot(P, pal, r, startP, d0, goal, len, R0, cluster, leafCount = 1) {
  const p1 = startP.clone().addScaledVector(d0, len * 0.3);
  const d1 = d0.clone().lerp(goal, 0.6).normalize();
  const p2 = p1.clone().addScaledVector(d1, len * 0.35);
  const p3 = p2.clone().addScaledVector(goal, len * 0.35);
  const pts = sampleCurve([startP, p1, p2, p3], 26);
  const fr = addTube(P.stem, pts, { radius: (t) => R0 * (1 - 0.35 * t), color: stemColor(r() * 100, { young: 0.5 }), radial: 8 });
  for (let i = 0; i < leafCount; i++) {
    const k = Math.round(lerp(0.3, 0.62, leafCount > 1 ? i / (leafCount - 1) : 0.5) * (pts.length - 1));
    const a = (i % 2 ? 1 : -1) * rr(r, 70, 110) * DEG;
    leafOnStem(P, r, pts, fr, k, a, R0, { size: rr(r, 0.72, 0.86), n: 5, young: 0.15 });
  }
  for (let i = 0; i < 2; i++) {
    const k = Math.round(rr(r, 0.15, 0.8) * (pts.length - 1));
    addThorn(P.stem, pts[k], fr.T[k], radialDir(fr, k, rr(r, 0, Math.PI * 2)), rr(r, 0.45, 0.65), R0 * 0.85);
  }
  const n = pts.length - 1;
  addCluster(P, pal, r, pts[n], fr.T[n], cluster);
}

/* ------------------------------------------------------------------ */
/* 材质与纹理                                                          */
/* ------------------------------------------------------------------ */

function canvasTex(w, h, draw, srgb) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
function grain(g, w, h, amp, seed) {
  const img = g.getImageData(0, 0, w, h), d = img.data, r = mulberry32(seed);
  for (let i = 0; i < d.length; i += 4) {
    const n = (r() - 0.5) * amp;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
}
function petalVeins(g, w, h, bump) {
  const r = mulberry32(bump ? 7 : 5);
  g.fillStyle = bump ? '#808080' : '#f2f2f2';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 170; i++) {
    const tx = (i / 169) * w * 1.24 - w * 0.12 + (r() - 0.5) * 6;
    const sx = w / 2 + (tx - w / 2) * 0.1;
    g.beginPath();
    g.moveTo(sx, h);
    g.bezierCurveTo(sx + (tx - sx) * 0.15, h * 0.72, tx + (r() - 0.5) * 30, h * 0.3, tx + (r() - 0.5) * 20, -10);
    g.strokeStyle = bump ? `rgba(255,255,255,${0.12 + r() * 0.2})` : `rgba(130,130,130,${0.035 + r() * 0.05})`;
    g.lineWidth = 0.6 + r() * 1.0;
    g.stroke();
  }
  // 柔和的色斑
  for (let i = 0; i < 60; i++) {
    const x = r() * w, y = r() * h, rad = 20 + r() * 60;
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    const a = bump ? 0 : 0.035 + r() * 0.04;
    gr.addColorStop(0, `rgba(${r() < 0.5 ? '255,255,255' : '150,150,150'},${a})`);
    gr.addColorStop(1, 'rgba(128,128,128,0)');
    g.fillStyle = gr;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  grain(g, w, h, bump ? 22 : 7, bump ? 3 : 4);
}
function leafVeins(g, w, h, bump) {
  const r = mulberry32(bump ? 11 : 13);
  g.fillStyle = bump ? '#9a9a9a' : '#d4d4d4';
  g.fillRect(0, 0, w, h);
  // 细网脉
  g.lineWidth = 1;
  for (let i = 0; i < 900; i++) {
    const x = r() * w, y = r() * h, a = r() * Math.PI;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
    g.strokeStyle = bump ? 'rgba(70,70,70,.35)' : 'rgba(255,255,255,.12)';
    g.stroke();
  }
  const mid = w / 2;
  g.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const y0 = h - 30 - i * ((h - 60) / 10);
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(mid, y0);
      g.quadraticCurveTo(mid + s * w * 0.22, y0 - h * 0.05, mid + s * w * 0.47, y0 - h * 0.16);
      g.strokeStyle = bump ? 'rgba(25,25,25,.85)' : 'rgba(240,240,225,.32)';
      g.lineWidth = bump ? 6 : 3.2;
      g.stroke();
    }
  }
  g.beginPath();
  g.moveTo(mid, h);
  g.lineTo(mid, 0);
  g.strokeStyle = bump ? 'rgba(10,10,10,1)' : 'rgba(245,245,225,.62)';
  g.lineWidth = bump ? 12 : 7;
  g.stroke();
  grain(g, w, h, bump ? 20 : 10, bump ? 17 : 19);
}

let TEX = null;
function textures() {
  if (TEX) return TEX;
  TEX = {
    petal: canvasTex(512, 512, (g, w, h) => petalVeins(g, w, h, false), true),
    petalBump: canvasTex(512, 512, (g, w, h) => petalVeins(g, w, h, true), false),
    leaf: canvasTex(512, 512, (g, w, h) => leafVeins(g, w, h, false), true),
    leafBump: canvasTex(512, 512, (g, w, h) => leafVeins(g, w, h, true), false),
    stem: canvasTex(64, 64, (g, w, h) => {
      const r = mulberry32(21);
      for (let x = 0; x < w; x++) {
        const v = 215 + r() * 40;
        g.fillStyle = `rgb(${v},${v},${v})`;
        g.fillRect(x, 0, 1, h);
      }
    }, true),
  };
  return TEX;
}

/** 给材质加入：背面色调（花瓣背面更浅）与透光（逆光时花瓣/叶片透亮）。 */
function enhance(mat, key, { trans = 0.5, transTint, backDesat = 0, backMul = 1, backAdd = new THREE.Color(0, 0, 0) }) {
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTrans = { value: trans };
    sh.uniforms.uTransTint = { value: transTint };
    sh.uniforms.uBackDesat = { value: backDesat };
    sh.uniforms.uBackMul = { value: backMul };
    sh.uniforms.uBackAdd = { value: backAdd };
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTrans; uniform vec3 uTransTint; uniform float uBackDesat; uniform float uBackMul; uniform vec3 uBackAdd;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
if (!gl_FrontFacing) {
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(lum), uBackDesat) * uBackMul + uBackAdd;
}`
      )
      .replace(
        '#include <lights_fragment_begin>',
        `#include <lights_fragment_begin>
#if NUM_DIR_LIGHTS > 0
for (int ti = 0; ti < NUM_DIR_LIGHTS; ti++) {
  float bl = saturate(dot(-geometryNormal, directionalLights[ti].direction));
  reflectedLight.directDiffuse += directionalLights[ti].color * bl * BRDF_Lambert(diffuseColor.rgb) * uTransTint * uTrans;
}
#endif`
      );
  };
  mat.customProgramCacheKey = () => key;
  return mat;
}

const matCache = {};
export function getMaterials(palette = 'pink') {
  if (matCache[palette]) return matCache[palette];
  const T = textures(), pal = getPalette(palette);
  const shared = matCache._shared || (matCache._shared = {
    green: enhance(new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.55, sheen: 0.6, sheenRoughness: 0.5, sheenColor: col('#c8dca0'), side: THREE.DoubleSide }), 'rv-green', { trans: 0.35, transTint: col('#a8d060'), backDesat: 0.25, backMul: 1.25, backAdd: col('#1c2412') }),
    leaf: enhance(new THREE.MeshPhysicalMaterial({ vertexColors: true, map: T.leaf, bumpMap: T.leafBump, bumpScale: 1.6, roughness: 0.4, clearcoat: 0.35, clearcoatRoughness: 0.32, specularIntensity: 0.55, side: THREE.DoubleSide }), 'rv-leaf', { trans: 0.55, transTint: col('#b4e05a'), backDesat: 0.3, backMul: 1.2, backAdd: col('#18200f') }),
    stem: new THREE.MeshPhysicalMaterial({ vertexColors: true, map: T.stem, roughness: 0.42, clearcoat: 0.25, clearcoatRoughness: 0.4 }),
    stamen: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
  });
  const petal = enhance(
    new THREE.MeshPhysicalMaterial({ vertexColors: true, map: T.petal, bumpMap: T.petalBump, bumpScale: 0.7, roughness: 0.6, sheen: 0.55, sheenRoughness: 0.42, sheenColor: pal.sheen, specularIntensity: 0.35, side: THREE.DoubleSide }),
    'rv-petal',
    { trans: 0.65, transTint: pal.trans, backDesat: 0.12, backMul: 1.06, backAdd: col('#0b0809') }
  );
  matCache[palette] = { ...shared, petal };
  return matCache[palette];
}

function partsToGroup(P, palette) {
  const mats = getMaterials(palette);
  const g = new THREE.Group();
  for (const key of ['stem', 'leaf', 'green', 'petal', 'stamen']) {
    if (!P[key].n) continue;
    const m = new THREE.Mesh(P[key].geometry(), mats[key]);
    m.name = key;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

function nearestIndex(pts, x) {
  let best = 0, bd = Infinity;
  for (let k = 0; k < pts.length; k++) {
    const d = Math.abs(pts[k].x - x);
    if (d < bd) {
      bd = d;
      best = k;
    }
  }
  return best;
}

/* ------------------------------------------------------------------ */
/* 模块：中间段                                                          */
/* ------------------------------------------------------------------ */

export function createMiddleSegment({ seed = 1, palette = 'pink', length = MIDDLE_LENGTH, lod = false } = {}) {
  SEG_LOD = lod;
  const r = mulberry32(hashSeed(seed, 101));
  const pal = getPalette(palette);
  const P = makeParts();
  const L = length, R0 = STEM_RADIUS;

  // 主茎：两端 3.2 cm 内保持笔直，切线严格为 +X
  const ctrl = [new V3(0, 0, 0), new V3(3.2, 0, 0)];
  const nIn = Math.max(3, Math.round(L / 12));
  const ph = r() * 6.28, amp = rr(r, 0.9, 1.7);
  for (let i = 0; i < nIn; i++) {
    const x = lerp(8.5, L - 8.5, i / (nIn - 1));
    ctrl.push(new V3(x + rr(r, -1.2, 1.2), amp * Math.sin(ph + i * 1.9), rr(r, -0.8, 0.8)));
  }
  ctrl.push(new V3(L - 3.2, 0, 0), new V3(L, 0, 0));
  const pts = sampleCurve(ctrl, Math.round(L * 2.6));

  const nodes = [];
  for (let x = rr(r, 3.2, 4.2); x < L - 3; x += rr(r, 4.6, 5.8)) nodes.push(x);
  const nodeBump = (x) => nodes.reduce((s, nx) => s + Math.exp(-(((x - nx) / 0.55) ** 2)), 0);
  const fr = addTube(P.stem, pts, {
    fixed: true, radial: 12, capStart: true, capEnd: true, capColor: GC.pith,
    radius: (t, a, k) => {
      const x = pts[k].x, fade = smooth(0.3, 2.6, x) * smooth(0.3, 2.6, L - x);
      return R0 * (1 + fade * (0.035 * fbm(x * 0.4, seed, 0.5) + 0.09 * nodeBump(x)));
    },
    color: stemColor(seed % 1000, { fadeAt: [0, L] }),
  });

  // 四个节长花枝，上、下交替（固定节奏，保证跨接缝时也上下交替，不会撞在一起），其余节长叶
  const targets = [0.12, 0.37, 0.63, 0.88].map((f) => f * L);
  const clusterNodes = [];
  for (const tx of targets) {
    let bi = -1;
    nodes.forEach((nx, i) => {
      if (!clusterNodes.includes(i) && (bi < 0 || Math.abs(nx - tx) < Math.abs(nodes[bi] - tx))) bi = i;
    });
    clusterNodes.push(bi);
    nodes[bi] = lerp(nodes[bi], tx, 0.7);
  }
  let leafTurn = r() < 0.5 ? 0 : 1;
  nodes.forEach((x, i) => {
    const k = nearestIndex(pts, x);
    const ci = clusterNodes.indexOf(i);
    if (ci >= 0) {
      const up = ci % 2 === 0;
      const a = (up ? rr(r, 12, 40) : rr(r, 128, 152)) * DEG; // 0 = 上，90° = 前，180° = 下
      const R = radialDir(fr, k, a);
      const start = pts[k].clone().addScaledVector(R, R0 * 0.3);
      const d0 = fr.T[k].clone().multiplyScalar(0.55).add(R).normalize();
      const goal = up ? new V3(rr(r, -0.25, 0.3), 1, rr(r, 0.7, 1.1)).normalize() : new V3(rr(r, -0.2, 0.25), -0.55, 1).normalize();
      const sides = up ? [rr(r, 0.45, 0.62), rr(r, 0.24, 0.36), rr(r, 0, 0.08)] : [rr(r, 0.4, 0.6), rr(r, 0.05, 0.2)];
      if (r() < 0.4) sides.splice(1, 0, rr(r, 0.12, 0.2));
      addShoot(P, pal, r, start, d0, goal, up ? rr(r, 5.5, 7.5) : rr(r, 4.2, 5.8), 0.22, { side: sides, frontBias: up ? 0.85 : 1.1 }, up ? 2 : 1);
      if (r() < 0.6) leafOnStem(P, r, pts, fr, Math.min(pts.length - 1, k + 3), (up ? rr(r, 150, 200) : rr(r, -30, 20)) * DEG, R0, { size: rr(r, 0.85, 1.0), n: 5 });
    } else {
      const zone = leafTurn++ % 3;
      const a = (zone === 0 ? rr(r, -30, 40) : zone === 1 ? rr(r, 140, 205) : rr(r, 70, 110)) * DEG;
      leafOnStem(P, r, pts, fr, k, a, R0, { size: rr(r, 0.9, 1.1), n: r() < 0.55 ? 7 : 5 });
    }
  });

  // 皮刺：沿主茎随机分布，钩向茎基
  const nThorn = Math.round(L * 0.36);
  for (let i = 0; i < nThorn; i++) {
    const x = rr(r, 1.5, L - 1.5), k = nearestIndex(pts, x);
    addThorn(P.stem, pts[k], fr.T[k], radialDir(fr, k, rr(r, 0, Math.PI * 2)), rr(r, 0.7, 1.15), R0);
  }

  const g = partsToGroup(P, palette);
  g.name = 'rose-middle';
  g.userData = {
    kind: 'middle', length: L, stemRadius: R0,
    joints: [
      { name: 'A', position: new V3(0, 0, 0), direction: new V3(-1, 0, 0) },
      { name: 'B', position: new V3(L, 0, 0), direction: new V3(1, 0, 0) },
    ],
  };
  return g;
}

/* ------------------------------------------------------------------ */
/* 模块：收尾段                                                          */
/* ------------------------------------------------------------------ */

export function createEndSegment({ seed = 1, palette = 'pink', side = 'right', lod = false } = {}) {
  SEG_LOD = lod;
  const r = mulberry32(hashSeed(seed, 202));
  const pal = getPalette(palette);
  const P = makeParts();
  const R0 = STEM_RADIUS;

  // 主茎：从接口出发，逐渐变细并向上扬起，末端以花簇收尾
  const lift = rr(r, 3.8, 5.6);
  const ctrl = [
    new V3(0, 0, 0), new V3(3.2, 0, 0),
    new V3(9.5, rr(r, -0.7, 0.5), rr(r, -0.4, 0.4)),
    new V3(16, rr(r, 0.2, 0.9), rr(r, 0.1, 0.6)),
    new V3(21.5, lift * 0.45, rr(r, 0.5, 1.0)),
    new V3(25.5, lift, rr(r, 1.0, 1.6)),
  ];
  const pts = sampleCurve(ctrl, 74);
  const n = pts.length - 1;
  const fr = addTube(P.stem, pts, {
    fixed: true, radial: 12, capStart: true, capEnd: true, capColor: GC.pith,
    radius: (t, a, k) => {
      const x = pts[k].x;
      return R0 * (1 - 0.5 * smooth(0.12, 1, t)) * (1 + smooth(0.3, 2.6, x) * 0.035 * fbm(x * 0.4, seed, 0.5));
    },
    color: stemColor(seed % 1000, { fadeAt: [0], young: 0 }),
  });

  // 中途一个下垂的花枝（离接口约 13 cm，与相邻中间段的花簇错开）
  {
    const k = nearestIndex(pts, rr(r, 12.5, 14));
    const R = radialDir(fr, k, rr(r, 132, 150) * DEG);
    addShoot(P, pal, r, pts[k].clone().addScaledVector(R, R0 * 0.3), fr.T[k].clone().multiplyScalar(0.55).add(R).normalize(), new V3(0.15, -0.55, 1).normalize(), rr(r, 4.2, 5.4), 0.2, { side: [rr(r, 0.42, 0.6), rr(r, 0.14, 0.24), rr(r, 0, 0.08)], frontBias: 1.1 }, 1);
  }
  // 叶
  const leafSpots = [
    [rr(r, 3.5, 4.5), rr(r, -25, 25), { size: 1.0, n: 7 }],
    [rr(r, 7.5, 9), rr(r, 150, 200), { size: 1.0, n: 7 }],
    [rr(r, 11, 12), rr(r, -20, 30), { size: 0.95, n: 5 }],
    [rr(r, 17, 18.5), rr(r, 155, 200), { size: 0.9, n: 5 }],
    [rr(r, 19.5, 21), rr(r, -10, 40), { size: 0.85, n: 5, young: 0.35 }],
  ];
  for (const [x, a, o] of leafSpots) leafOnStem(P, r, pts, fr, nearestIndex(pts, x), a * DEG, R0 * 0.8, o);
  // 末端嫩叶（偏红）
  for (const [t, a] of [[0.9, rr(r, 160, 220)], [0.95, rr(r, -60, -20)]]) {
    const k = Math.round(t * n);
    leafOnStem(P, r, pts, fr, k, a * DEG, R0 * 0.55, { size: rr(r, 0.55, 0.68), n: 5, young: rr(r, 0.65, 0.9) });
  }
  // 皮刺
  for (let i = 0; i < 9; i++) {
    const k = Math.round(rr(r, 0.04, 0.9) * n);
    addThorn(P.stem, pts[k], fr.T[k], radialDir(fr, k, rr(r, 0, Math.PI * 2)), rr(r, 0.6, 1.0) * (1 - 0.3 * (k / n)), R0 * (1 - 0.45 * (k / n)));
  }
  // 顶生花簇：收尾的主体
  addCluster(P, pal, r, pts[n], fr.T[n], { side: [rr(r, 0.52, 0.66), rr(r, 0.26, 0.4), rr(r, 0.9, 1), rr(r, 0.12, 0.22)], frontBias: 0.75, mainSize: rr(r, 3.1, 3.4) });

  const inner = partsToGroup(P, palette);
  const g = new THREE.Group();
  g.add(inner);
  if (side === 'left') inner.scale.x = -1;
  g.name = `rose-end-${side}`;
  g.userData = {
    kind: 'end', side, stemRadius: R0,
    joints: [{ name: side === 'left' ? 'B' : 'A', position: new V3(0, 0, 0), direction: new V3(side === 'left' ? 1 : -1, 0, 0) }],
  };
  return g;
}

/* ------------------------------------------------------------------ */
/* 简单拼接（用于检查接口）                                              */
/* ------------------------------------------------------------------ */

export function assembleGarland({ middles = 2, seed = 1, palette = 'pink', lod = false } = {}) {
  const g = new THREE.Group();
  g.add(createEndSegment({ seed: seed * 31 + 7, palette, side: 'left', lod }));
  for (let i = 0; i < middles; i++) {
    const m = createMiddleSegment({ seed: seed * 17 + i * 101 + 3, palette, lod });
    m.position.x = i * MIDDLE_LENGTH;
    g.add(m);
  }
  const right = createEndSegment({ seed: seed * 13 + 5, palette, side: 'right', lod });
  right.position.x = middles * MIDDLE_LENGTH;
  g.add(right);
  g.userData = { kind: 'garland', middles, length: middles * MIDDLE_LENGTH };
  return g;
}

/* ------------------------------------------------------------------ */
/* 单件几何（供特效实例化使用）                                          */
/* ------------------------------------------------------------------ */

/** 一朵花：返回 { petal, green }（雄蕊并入 green）。局部：花托底部在原点，花朝 +Y，单位 cm。 */
export function createBloomGeometries({ stage = 1, size = 3, petals = 22, seed = 1, palette = 'white', lod = true, openCenter = 0.8 } = {}) {
  const P = makeParts();
  addFlower(P, new THREE.Matrix4(), { stage, size, petals, seed, openCenter, lod }, getPalette(palette));
  for (let i = 0; i < P.stamen.i.length; i++) P.stamen.i[i] += P.green.n;
  P.green.p.push(...P.stamen.p);
  P.green.c.push(...P.stamen.c);
  P.green.t.push(...P.stamen.t);
  P.green.i.push(...P.stamen.i);
  return { petal: P.petal.geometry(), green: P.green.geometry() };
}

/** 一片羽状复叶：返回 { leaf, green }。局部：叶柄基部在原点，叶轴沿 +Y，叶面朝 +Z，单位 cm。 */
export function createLeafGeometries({ size = 1, n = 5, seed = 1, young = 0, lod = true } = {}) {
  const P = makeParts();
  addCompoundLeaf(P, new THREE.Matrix4(), { size, n, young, lod }, mulberry32(seed));
  return { leaf: P.leaf.geometry(), green: P.green.geometry() };
}

/** 一片散落的花瓣（略带杯状和反卷）。局部：基部在原点，沿 +Y，单位 cm。 */
export function createPetalGeometry({ length = 3, seed = 1, palette = 'white', open = 0.85 } = {}) {
  const B = new Builder(), r = mulberry32(seed), W = length * 0.56;
  addBlade(B, null, {
    L: length, half: petalHalf(W), top: 0.32, notch: 0.035, nu: 6, nv: 8,
    a0: lerp(10, 40, open) * DEG, a1: lerp(20, 75, open) * DEG, bendPow: 1.3, reflex: 0.3 * open,
    kappa: (sv) => (1 / (1.4 * W)) * (1.2 - 0.7 * sv), roll: open, rollPow: 2.6, ruffle: 0.03, seed: r() * 50,
    color: petalColor(getPalette(palette), 0.2, open, 1, 1, r() * 20),
  });
  return B.geometry();
}

export function disposeSegment(obj) {
  obj.traverse((o) => o.isMesh && o.geometry.dispose());
}
