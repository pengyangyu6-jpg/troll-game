/*
 * stickman.js — 全身漆黑的火柴人剑士 + 太刀与刀鞘
 *
 * 动作用关键帧描述：根（脚底中心）的世界位置与朝向、躯干弯曲，
 * 以及“根坐标系”里的右手位置 / 刀身方向 / 左手 / 双脚位置。
 * 手臂和腿用两骨 IK 求解，所以只需关心刀在哪里、指向哪里。
 * 在关键帧之上叠加程序化的二次动作：脚步落地后钉住不滑、移动时自动迈步，
 * 加减速带出身体前倾 / 后仰，落地下沉回弹，空着的左手有跟随摆动，快动作留残影。
 * 作者坐标 [右, 上, 前]；内部转成 three.js 局部坐标 (x=右, y=上, z=后)。
 */
import * as THREE from 'three';
import { createBloomGeometries, getMaterials } from '../roses/rose-vine.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smoothF = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export const DIM = { spine: 1.0, neck: 0.15, head: 0.27, shW: 0.2, shDrop: 0.08, upper: 0.72, fore: 0.7, hipW: 0.14, thigh: 0.82, shin: 0.8, limbR: 0.072, torsoR: 0.092 };
// 尺寸按「月下蔷薇」模型（weapon.js，缩放 0.555）：右手到刀身根部 0.22，刀身 1.55，刀尖向刀背弯约 0.29
export const SWORD = { grip: 0.22, blade: 1.55, sori: 0.05, tipBack: 0.29, lGrip: 0.31 };
export const HOME = new V3(0, 0, 6.6);

const L = (a) => new V3(a[0], a[1], -a[2]);
const EASE = {
  lin: (u) => u,
  in: (u) => u * u * u,
  in2: (u) => u * u,
  out: (u) => 1 - (1 - u) ** 3,
  io: (u) => (u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2),
  snap: (u) => 1 - (1 - u) ** 5,
  soft: (u) => u * u * (3 - 2 * u),
};
const VEC = ['root', 'rHand', 'blade', 'lHand', 'lFoot', 'rFoot', 'sMouth', 'sDir', 'edge'];
const NUM = ['yaw', 'pelvisH', 'lean', 'twist', 'side', 'lGrip', 'lMouth', 'ins', 'insW', 'sHold', 'wScale', 'lOff'];

/* ---------- 站姿模板 ---------- */
const T = {
  guard: { pelvisH: 1.36, lean: 0.12, twist: 0.3, side: 0, rHand: [0.22, 1.5, 0.6], blade: [0.05, 0.55, 1], edge: [0, -1, 0.55], lGrip: 1, lHand: [-0.3, 1.3, 0.4], lMouth: 0, rFoot: [0.3, 0, 0.42], lFoot: [-0.34, 0, -0.36], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: 0, insW: 0, wScale: 1, lOff: -0.31 },
  eguard: { pelvisH: 1.26, lean: 0.2, twist: -0.25, side: 0.04, rHand: [0.55, 1.18, 0.38], blade: [0.5, -0.5, 0.7], edge: [0.4, 0.6, 0.1], lGrip: 0, lHand: [-0.5, 1.35, 0.35], lMouth: 0, rFoot: [0.36, 0, 0.4], lFoot: [-0.38, 0, -0.42], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: 0, insW: 0, wScale: 1, lOff: -0.31 },
  sheathed: { pelvisH: 1.5, lean: 0.05, twist: 0.08, side: 0, rHand: [0.1, 1.4, 0.3], blade: [-0.3, -0.4, -0.85], edge: [0, 1, 0], lGrip: 0, lHand: [-0.3, 1.3, 0.3], lMouth: 1, rFoot: [0.24, 0, 0.2], lFoot: [-0.26, 0, -0.14], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: SWORD.blade, insW: 1, wScale: 1, lOff: -0.31 },
  // 蔷薇之镰：双手持长柄镰，镰刃悬在身前
  scythe: { pelvisH: 1.36, lean: 0.08, twist: -0.15, side: 0, rHand: [0.32, 1.75, 0.35], blade: [0.3, 0.75, 0.55], edge: [-0.9, 0, 0.5], lGrip: 1, lOff: -0.75, lHand: [0.1, 1.2, 0], lMouth: 0, rFoot: [0.36, 0, 0.44], lFoot: [-0.38, 0, -0.42], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: 0, insW: 0, wScale: 1 },
  // 氮素术士：站姿挺直，右手抬向身旁的氮原子
  witch: { pelvisH: 1.5, lean: 0.02, twist: 0.15, side: 0, rHand: [0.45, 1.55, 0.35], blade: [0, 1, 0], edge: [0, 0, 1], lGrip: 0, lHand: [-0.35, 1.2, 0.2], lMouth: 0, rFoot: [0.16, 0, 0.1], lFoot: [-0.16, 0, -0.06], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: 0, insW: 0, wScale: 1, lOff: 0 },
  // 坐在巨型氮原子的原子核上：骨盆贴着核顶，左腿翘在右腿上，左手搭在膝上，右手托着一点电光
  throne: { pelvisH: 0.85, lean: -0.08, twist: 0.12, side: 0.03, rHand: [0.55, 1.42, 0.42], blade: [0, 1, 0], edge: [0, 0, 1], lGrip: 0, lHand: [-0.3, 1.0, 0.6], lMouth: 0, rFoot: [0.24, 0, 0.7], lFoot: [-0.06, 0.24, 0.66], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: 0, insW: 0, wScale: 1, lOff: 0 },
};
function template(name) {
  const t = T[name] || T.guard, o = {};
  for (const k of NUM) if (k !== 'yaw' && t[k] !== undefined) o[k] = t[k];
  for (const k of VEC) if (k !== 'root' && t[k]) o[k] = L(t[k]);
  return o;
}
function clonePose(p) {
  const o = {};
  for (const k of NUM) o[k] = p[k];
  for (const k of VEC) o[k] = p[k].clone();
  return o;
}
export const faceYaw = (from, to) => Math.atan2(-(to.x - from.x), -(to.z - from.z));
const unwrap = (a, ref) => {
  while (a - ref > Math.PI) a -= Math.PI * 2;
  while (a - ref < -Math.PI) a += Math.PI * 2;
  return a;
};
const cr = (p0, p1, p2, p3, u) => {
  const u2 = u * u, u3 = u2 * u;
  return 0.5 * (2 * p1 + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
};

/** 绕糰子（原点）的一点：deg 方位角（从 +x 往 +z 转），r 半径，y 高度 */
const orbit = (deg, r, y) => [+(Math.cos(deg * DEG) * r).toFixed(3), y, +(Math.sin(deg * DEG) * r).toFixed(3)];

/* ---------- 动作片段 ---------- */
class Clip {
  constructor(spec, start, ctx) {
    this.spec = spec;
    this.dur = spec.dur;
    const qs = new THREE.Quaternion().setFromAxisAngle(UP, start.yaw);
    const keys = [Object.assign(clonePose(start), { t: 0, ease: 'io' })];
    for (const k of spec.keys) {
      const prev = keys[keys.length - 1];
      const b = Object.assign(clonePose(prev), { t: k.t, ease: k.ease || 'io', yawMode: null });
      if (k.idle) Object.assign(b, template(k.idle));
      for (const f of VEC) if (f !== 'root' && k[f]) b[f] = L(k[f]);
      for (const f of NUM) if (f !== 'yaw' && k[f] !== undefined) b[f] = k[f];
      if (k.pos) b.root = new V3(...k.pos);
      else if (k.rel) b.root = L(k.rel).applyQuaternion(qs).add(start.root);
      else if (k.home) b.root = ctx.home.clone();
      else if (k.near !== undefined) {
        // 站到离目标 near 米处（沿当前方向）
        const d = start.root.clone().sub(ctx.target).setY(0);
        if (d.lengthSq() < 1e-4) d.set(0, 0, 1);
        b.root = ctx.target.clone().setY(0).addScaledVector(d.normalize(), k.near);
      }
      if (k.y !== undefined) b.root.y = k.y;
      if (k.yawF !== undefined) b.yaw = unwrap(faceYaw(b.root, ctx.target), start.yaw) + k.yawF * DEG;
      else if (k.yaw === 'face') b.yaw = unwrap(faceYaw(b.root, ctx.target), prev.yaw);
      else if (k.yaw === 'path') b.yawMode = 'path';
      else if (typeof k.yaw === 'number') b.yaw = start.yaw + k.yaw * DEG;
      keys.push(b);
    }
    for (let i = 1; i < keys.length; i++) {
      if (keys[i].yawMode !== 'path') continue;
      const a = keys[i - 1].root, c = keys[Math.min(keys.length - 1, i + 1)].root;
      keys[i].yaw = unwrap(Math.atan2(-(c.x - a.x), -(c.z - a.z)), keys[i - 1].yaw);
    }
    this.keys = keys;
  }
  at(t, out) {
    const K = this.keys, n = K.length;
    t = clamp(t, 0, this.dur);
    let i = 0;
    while (i < n - 2 && K[i + 1].t <= t) i++;
    const a = K[i], b = K[Math.min(n - 1, i + 1)];
    const u = b.t > a.t ? clamp((t - a.t) / (b.t - a.t), 0, 1) : 1;
    const e = (EASE[b.ease] || EASE.io)(u);
    const p0 = K[Math.max(0, i - 1)], p3 = K[Math.min(n - 1, i + 2)];
    for (const f of NUM) out[f] = cr(p0[f], a[f], b[f], p3[f], e);
    for (const f of VEC) out[f].set(cr(p0[f].x, a[f].x, b[f].x, p3[f].x, e), cr(p0[f].y, a[f].y, b[f].y, p3[f].y, e), cr(p0[f].z, a[f].z, b[f].z, p3[f].z, e));
    // floor：落地 / 下蹲时样条曲线会往地下冲一点，钳在地面上（落地的那一下也因此是硬停）
    if (this.spec.floor && out.root.y < 0) out.root.y = 0;
    out.blade.normalize();
    out.sDir.normalize();
    return out;
  }
}

/* ---------- IK ---------- */
const _d = new V3(), _perp = new V3();
function ik(a, target, l1, l2, pole, mid, end) {
  _d.subVectors(target, a);
  let dist = _d.length();
  _d.divideScalar(dist || 1);
  dist = clamp(dist, 0.02, l1 + l2 - 0.002);
  end.copy(a).addScaledVector(_d, dist);
  const cosA = clamp((l1 * l1 + dist * dist - l2 * l2) / (2 * l1 * dist), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _perp.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_perp.lengthSq() < 1e-6) _perp.set(0, 1, 0).addScaledVector(_d, -_d.y);
  _perp.normalize();
  mid.copy(a).addScaledVector(_d, l1 * cosA).addScaledVector(_perp, l1 * sinA);
}

/* ---------- 太刀与刀鞘几何 ---------- */
function bladeGeometry() {
  const { grip, blade: BL, sori } = SWORD;
  const N = 44, w0 = 0.085, t0 = 0.016;
  const sec = (w, t) => [[0, w / 2], [t, 0.08 * w], [0.62 * t, -w / 2], [0, -w / 2 - 0.25 * t], [-0.62 * t, -w / 2], [-t, 0.08 * w]];
  const pos = [];
  const ring = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N;
    let w = w0 * (1 - 0.22 * s), cz = -sori * s * s;
    if (s > 0.9) {
      const k = Math.sqrt(Math.max(0, 1 - ((s - 0.9) / 0.1) ** 2));
      cz -= (1 - k) * w * 0.5;
      w *= Math.max(k, 0.001);
    }
    ring.push(sec(w, t0 * (s > 0.9 ? Math.max(0.15, 1 - (s - 0.9) * 8) : 1)).map(([x, z]) => new V3(x, grip + s * BL, cz + z)));
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < 6; j++) {
      const a = ring[i][j], b = ring[i][(j + 1) % 6], c = ring[i + 1][j], d = ring[i + 1][(j + 1) % 6];
      pos.push(...a.toArray(), ...c.toArray(), ...b.toArray(), ...b.toArray(), ...c.toArray(), ...d.toArray());
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}
function edgeGlowGeometry() {
  const { grip, blade: BL, sori } = SWORD;
  const N = 40, pos = [], uv = [];
  for (let i = 0; i <= N; i++) {
    const s = (i / N) * 0.97;
    const w = 0.085 * (1 - 0.22 * s);
    const z = -sori * s * s + w / 2 - 0.006;
    for (const side of [-1, 1]) {
      pos.push(side * 0.0035, grip + s * BL, z, side * 0.0035, grip + s * BL, z - 0.03);
      uv.push(s, 1, s, 0);
    }
  }
  const idx = [];
  for (let i = 0; i < N; i++)
    for (let sd = 0; sd < 2; sd++) {
      const a = i * 4 + sd * 2, b = a + 1, c = a + 4, d = a + 5;
      idx.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}
function roseTsuba() {
  const sh = new THREE.Shape();
  for (let i = 0; i <= 120; i++) {
    const a = (i / 120) * Math.PI * 2;
    const r = 0.1 * (0.86 + 0.14 * Math.abs(Math.cos(a * 2.5)));
    if (i === 0) sh.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else sh.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const hole = new THREE.Path();
  hole.absellipse(0, 0, 0.012, 0.04, 0, Math.PI * 2, true);
  sh.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(sh, { depth: 0.024, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.006, bevelSegments: 2, curveSegments: 4 });
  g.translate(0, 0, -0.012);
  g.rotateX(-Math.PI / 2);
  return g;
}
function sheathGeometry() {
  const { blade: BL, sori } = SWORD;
  const len = BL + 0.06, N = 40, R = 14;
  const pts = [], pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const s = i / N, y = s * len, sb = Math.min(1, y / BL);
    const cz = -sori * sb * sb;
    const rx = 0.036 * (1 - 0.15 * s), rz = 0.058 * (1 - 0.25 * s);
    for (let j = 0; j <= R; j++) {
      const a = (j / R) * Math.PI * 2;
      pos.push(Math.cos(a) * rx, y, cz + Math.sin(a) * rz);
    }
    pts.push(new V3(0, y, cz));
  }
  for (let i = 0; i < N; i++)
    for (let j = 0; j < R; j++) {
      const a = i * (R + 1) + j, b = a + 1, c = a + R + 1, d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  const c = pos.length / 3, e = pts[N];
  pos.push(e.x, e.y + 0.02, e.z);
  for (let j = 0; j < R; j++) idx.push(N * (R + 1) + j, c, N * (R + 1) + j + 1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/* ---------- 蔷薇之镰（刀坐标：原点 = 右手，+Y = 镰柄朝镰头，+Z = 镰刃伸出的方向） ---------- */
export const SCYTHE = { head: 2.0, tipY: 1.35, tipZ: 1.75, lGrip: 0.72 };
function buildScythe() {
  const g = new THREE.Group();
  const shaftMat = new THREE.MeshStandardMaterial({ color: 0x1a0a0e, roughness: 0.45, metalness: 0.3 });
  const gold = new THREE.MeshStandardMaterial({ color: 0xc08a4a, metalness: 1, roughness: 0.3 });
  const wrap = new THREE.MeshStandardMaterial({ color: 0x5a0d1c, roughness: 0.7 });
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x2a0710, metalness: 0.85, roughness: 0.22, emissive: new THREE.Color('#6a0014'), emissiveIntensity: 0.5 });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.042, 3.05, 12), shaftMat);
  shaft.position.y = 0.475;
  const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.047, 0.047, 1.05, 12), wrap);
  grip.position.y = -0.36;
  const spike = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.28, 10), gold);
  spike.rotation.x = Math.PI;
  spike.position.y = -1.18;
  g.add(shaft, grip, spike);
  for (const y of [-1.02, -0.22, 0.82, 1.98]) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.014, 8, 20), gold);
    r.rotation.x = Math.PI / 2;
    r.position.y = y;
    g.add(r);
  }
  // 弯月镰刃：外缘（刀背）与内缘（刃口）两条曲线围成，挤出厚度
  const sh = new THREE.Shape();
  sh.moveTo(-0.06, 2.16);
  sh.quadraticCurveTo(1.0, 2.42, 1.78, 1.33);
  sh.quadraticCurveTo(0.98, 1.98, 0.04, 1.83);
  sh.lineTo(-0.3, 1.92);
  sh.lineTo(-0.06, 2.16);
  const bg = new THREE.ExtrudeGeometry(sh, { depth: 0.03, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 28 });
  bg.translate(0, 0, -0.015);
  bg.rotateY(-Math.PI / 2);
  const blade = new THREE.Mesh(bg, bladeMat);
  blade.castShadow = true;
  g.add(blade);
  // 刃口发光
  const edgeCurve = new THREE.QuadraticBezierCurve3(new THREE.Vector3(0, 1.85, 0.05), new THREE.Vector3(0, 1.98, 0.98), new THREE.Vector3(0, 1.34, 1.76));
  const glowMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 0.25, 0.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  g.add(new THREE.Mesh(new THREE.TubeGeometry(edgeCurve, 32, 0.012, 6), glowMat));
  // 镰头一朵深红蔷薇
  try {
    const bl = createBloomGeometries({ stage: 1, petals: 18, seed: 77, palette: 'crimson', lod: true, openCenter: 0.85 });
    const M = getMaterials('crimson');
    const rose = new THREE.Group();
    rose.add(new THREE.Mesh(bl.petal, M.petal), new THREE.Mesh(bl.green, M.green));
    rose.scale.setScalar(0.05);
    rose.position.set(0, 2.0, -0.06);
    rose.rotation.x = -Math.PI / 2;
    g.add(rose);
  } catch (e) {
    /* 没有蔷薇模块时省略 */
  }
  g.userData = { glowMat, bladeMat };
  return g;
}

/* ---------- 火柴人 ---------- */
const SEGS = [
  ['pelvis', 'chest', 'torsoR'], ['chest', 'neck', 'limbR'], ['chest', 'shL'], ['chest', 'shR'],
  ['shL', 'elL'], ['elL', 'hL'], ['shR', 'elR'], ['elR', 'hR'],
  ['pelvis', 'hipL'], ['pelvis', 'hipR'], ['hipL', 'knL'], ['knL', 'anL'], ['hipR', 'knR'], ['knR', 'anR'], ['anL', 'toeL'], ['anR', 'toeR'],
];
const BALLS = [['pelvis', 1.05], ['chest', 1.0], ['shL'], ['shR'], ['elL'], ['elR'], ['hL', 1.25], ['hR', 1.25], ['hipL'], ['hipR'], ['knL'], ['knR'], ['anL'], ['anR'], ['toeL'], ['toeR']];
const JOINTS = ['pelvis', 'chest', 'neck', 'head', 'shL', 'shR', 'elL', 'elR', 'hL', 'hR', 'hipL', 'hipR', 'knL', 'knR', 'anL', 'anR', 'toeL', 'toeR', 'blade', 'edge', 'mouth', 'sDir', 'sUp', 'tip'];

export class Stickman {
  constructor(ctx) {
    this.ctx = ctx; // { home, target }
    this.group = new THREE.Group();
    this.stance = 'guard';
    this.clip = null;
    this.t = 0;
    this.clock = 0;
    this.pose = Object.assign(template('guard'), { root: ctx.home.clone(), yaw: faceYaw(ctx.home, ctx.target) });
    this.tmp = clonePose(this.pose);
    this.J = Object.fromEntries(JOINTS.map((k) => [k, new V3()]));
    this.edge = new V3(0, -1, 0);
    this.prevTip = null;
    this.glow = 0;
    this.sec = { lean: 0, side: 0, land: 0, landV: 0, prevRoot: null, prevVel: new V3(), prevYaw: 0, wasAir: false, airTime: 0 };
    this.feet = { L: { pos: null, from: new V3(), t: 1, dur: 0.1, h: 0, step: false, dist: 0 }, R: { pos: null, from: new V3(), t: 1, dur: 0.1, h: 0, step: false, dist: 0 } };
    this.footW = { L: new V3(), R: new V3() };
    this.lh = { pos: null, vel: new V3() };
    this.disp = clonePose(this.pose);
    this.ghostT = 0;
    this.ghostColor = new THREE.Color('#ff4f80');
    this.build();
    this.update(0);
  }

  build() {
    const mat = new THREE.MeshStandardMaterial({ color: 0x0b0b0e, roughness: 0.38, metalness: 0.15 });
    this.bodyMat = mat;
    const cyl = new THREE.CylinderGeometry(1, 1, 1, 14, 1, true);
    const ball = new THREE.SphereGeometry(1, 18, 12);
    const add = (geo) => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      this.group.add(m);
      return m;
    };
    this.segs = SEGS.map(([a, b, rk]) => ({ a, b, r: DIM[rk || 'limbR'], m: add(cyl) }));
    this.balls = BALLS.map(([k, s]) => ({ k, r: DIM.limbR * (s || 1), m: add(ball) }));
    this.headM = add(ball);

    // 残影：用两组实例化网格画出最近几帧的身形，叠加发光后逐渐淡出
    const GN = 10;
    this.ghostMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
    this.ghostSeg = new THREE.InstancedMesh(cyl, this.ghostMat, SEGS.length * GN);
    this.ghostBall = new THREE.InstancedMesh(ball, this.ghostMat, (BALLS.length + 1) * GN);
    const Z = new THREE.Matrix4().makeScale(0, 0, 0), K = new THREE.Color(0, 0, 0);
    for (const im of [this.ghostSeg, this.ghostBall]) {
      for (let i = 0; i < im.count; i++) {
        im.setMatrixAt(i, Z);
        im.setColorAt(i, K);
      }
      im.frustumCulled = false;
      im.renderOrder = 4;
      this.group.add(im);
    }
    this.ghosts = Array.from({ length: GN }, () => ({ age: 9, life: 0.3, color: new THREE.Color() }));
    this.ghostNext = 0;

    // 太刀
    const sword = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0xe4e8ee, metalness: 1, roughness: 0.16, flatShading: true });
    const bladeM = new THREE.Mesh(bladeGeometry(), steel);
    bladeM.castShadow = true;
    const gold = new THREE.MeshStandardMaterial({ color: 0xc89b54, metalness: 1, roughness: 0.3 });
    const iron = new THREE.MeshStandardMaterial({ color: 0x2a1d22, metalness: 0.8, roughness: 0.35 });
    const wrap = new THREE.MeshStandardMaterial({ color: 0x3d0b16, roughness: 0.7 });
    const tsuba = new THREE.Mesh(roseTsuba(), iron);
    tsuba.position.y = SWORD.grip - 0.012;
    const habaki = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.1), gold);
    habaki.position.set(0, SWORD.grip + 0.028, -0.004);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.043, 0.5, 12), wrap);
    handle.position.y = SWORD.grip - 0.27;
    handle.scale.z = 1.25;
    const kashira = new THREE.Mesh(new THREE.SphereGeometry(0.047, 12, 8), gold);
    kashira.position.y = SWORD.grip - 0.52;
    kashira.scale.set(1, 0.6, 1.25);
    this.glowMat = new THREE.ShaderMaterial({
      uniforms: { uGlow: { value: 0 }, uTime: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: 'uniform float uGlow, uTime; varying vec2 vUv; void main(){ float f = clamp(vUv.y, 0.0, 1.0) * clamp(vUv.y, 0.0, 1.0) * (0.75 + 0.25 * sin(vUv.x * 40.0 - uTime * 9.0)); gl_FragColor = vec4(vec3(2.6, 0.45, 0.8) * f * uGlow, 1.0); }',
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    const glow = new THREE.Mesh(edgeGlowGeometry(), this.glowMat);
    this.katana = new THREE.Group();
    this.katana.add(bladeM, tsuba, habaki, handle, kashira, glow);
    sword.add(this.katana);
    [tsuba, handle, kashira].forEach((m) => (m.castShadow = true));
    this.sword = sword;
    this.group.add(sword);

    // 刀鞘：黑漆，鞘口与鞘尾为蔷薇金
    const sheath = new THREE.Group();
    const lacquer = new THREE.MeshPhysicalMaterial({ color: 0x0d0709, roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.12 });
    const body = new THREE.Mesh(sheathGeometry(), lacquer);
    body.castShadow = true;
    const ringGeo = new THREE.TorusGeometry(0.05, 0.012, 8, 20);
    const koiguchi = new THREE.Mesh(ringGeo, gold);
    koiguchi.rotation.x = Math.PI / 2;
    koiguchi.scale.set(0.8, 1.2, 1);
    koiguchi.position.y = 0.01;
    const kojiri = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 8), gold);
    kojiri.position.set(0, SWORD.blade + 0.06, -SWORD.sori);
    kojiri.scale.set(0.72, 0.5, 1.1);
    const band = new THREE.Mesh(ringGeo, new THREE.MeshStandardMaterial({ color: 0x7a1026, roughness: 0.5 }));
    band.rotation.x = Math.PI / 2;
    band.scale.set(0.75, 1.15, 1.4);
    band.position.set(0, 0.22, -0.002);
    this.saya = new THREE.Group();
    this.saya.add(body, koiguchi, kojiri, band);
    sheath.add(this.saya);
    this.sheath = sheath;
    this.group.add(sheath);
  }

  /** 换上外部模型的刀与刀鞘（坐标约定见 weapon.js），隐藏内置的太刀 */
  /** 'blade' 太刀（月下蔷薇）/ 'scythe' 蔷薇之镰 */
  setWeaponMode(mode) {
    this.mode = mode;
    if (!this.scythe) {
      this.scythe = buildScythe();
      this.sword.add(this.scythe);
    }
    this.scythe.visible = mode === 'scythe';
    for (const c of this.sword.children) if (c !== this.scythe) c.visible = mode === 'blade' && (c !== this.katana || !this.hasModel);
  }
  /** 瞬间移到 pos、朝向 yaw，姿势换成模板（登场 / 换人用） */
  teleport(pos, yaw, tpl) {
    this.clip = null;
    this.t = 0;
    if (tpl) this.stance = tpl;
    Object.assign(this.pose, template(this.stance), { root: pos.clone(), yaw });
    for (const k of VEC) if (!(this.pose[k] instanceof V3)) this.pose[k] = new V3();
    this.feet.L.pos = this.feet.R.pos = null;
    this.feet.L.step = this.feet.R.step = false;
    this.sec.prevRoot = null;
    this.sec.prevVel.set(0, 0, 0);
    this.sec.lean = this.sec.side = this.sec.land = this.sec.landV = 0;
    this.lh.pos = null;
    this.prevTip = null;
    this.prevVp = null;
    for (const g of this.ghosts) g.age = 99;
    this.update(0);
  }
  setWeapon(sword, sheath) {
    this.hasModel = true;
    this.katana.visible = false;
    this.saya.visible = false;
    this.sword.add(sword);
    this.sheath.add(sheath);
  }

  /* ----- 动作控制 ----- */
  play(spec) {
    const start = clonePose(this.pose);
    this.clip = new Clip(spec, start, this.ctx);
    this.t = 0;
    this.firedEvents = new Set();
    if (spec.stance) this.stance = spec.stance;
    return this.clip;
  }
  get busy() {
    return !!this.clip && this.t < this.clip.dur;
  }
  idlePose(out, clock) {
    // 镰刀前三段之间悬停在半空：保持上一段结束时的姿势
    if (['s1', 's2', 's3'].includes(this.current) && this.stance === 'scythe') {
      Object.assign(out, clonePose(this.pose));
      return out;
    }
    Object.assign(out, template(this.stance));
    out.root.copy(this.pose.root);
    out.yaw = this.pose.yaw;
    const b = Math.sin(clock * 2.1);
    out.pelvisH += 0.018 * b;
    out.lean += 0.012 * b;
    out.rHand.y += 0.02 * Math.sin(clock * 2.1 + 0.6);
    // 缓慢的重心转移
    out.side += 0.035 * Math.sin(clock * 0.8);
    out.twist += 0.05 * Math.sin(clock * 0.55 + 1);
    return out;
  }
  /** 计算时刻 t 的姿势（不改变状态） */
  poseAt(t, out) {
    if (this.clip) this.clip.at(t, out);
    else this.idlePose(out, this.clock);
    // 不穿进史莱姆
    const tg = this.ctx.target, ko = (this.clip && this.clip.spec.keepOut) ?? 3.3;
    const dx = out.root.x - tg.x, dz = out.root.z - tg.z, d = Math.hypot(dx, dz);
    if (d < ko && out.root.y < 2.2) {
      const k = (ko - d) * clamp(1 - out.root.y / 2.2, 0, 1);
      out.root.x += (dx / (d || 1)) * k;
      out.root.z += (dz / (d || 1)) * k;
    }
    return out;
  }

  /** 正向求解骨架，写入 this.J（或给定对象） */
  solve(p, J = this.J, ov = null) {
    const qy = new THREE.Quaternion().setFromAxisAngle(UP, p.yaw);
    const toW = (v, out) => out.copy(v).applyQuaternion(qy).add(p.root);
    const dirW = (v, out) => out.copy(v).applyQuaternion(qy);
    const qT = qy.clone()
      .multiply(new THREE.Quaternion().setFromAxisAngle(UP, p.twist))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), -p.lean))
      .multiply(new THREE.Quaternion().setFromAxisAngle(new V3(0, 0, 1), -p.side));
    const qP = qy.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, p.twist * 0.35));
    const v = new V3();
    J.pelvis.copy(p.root).addScaledVector(UP, p.pelvisH);
    J.chest.copy(J.pelvis).add(v.set(0, DIM.spine, 0).applyQuaternion(qT));
    J.neck.copy(J.chest).add(v.set(0, DIM.neck, 0).applyQuaternion(qT));
    J.head.copy(J.neck).add(v.set(0, DIM.head * 1.02, -0.02).applyQuaternion(qT));
    J.shL.copy(J.chest).add(v.set(-DIM.shW, -DIM.shDrop, 0).applyQuaternion(qT));
    J.shR.copy(J.chest).add(v.set(DIM.shW, -DIM.shDrop, 0).applyQuaternion(qT));
    J.hipL.copy(J.pelvis).add(v.set(-DIM.hipW, -0.04, 0).applyQuaternion(qP));
    J.hipR.copy(J.pelvis).add(v.set(DIM.hipW, -0.04, 0).applyQuaternion(qP));

    // 刀鞘
    const beltMouth = J.pelvis.clone().add(v.set(-0.25, -0.05, -0.17).applyQuaternion(qP));
    const beltDir = new V3(-0.18, -0.42, 0.89).normalize().applyQuaternion(qP);
    const holdMouth = toW(p.sMouth, new V3()), holdDir = dirW(p.sDir, new V3());
    J.mouth.lerpVectors(beltMouth, holdMouth, p.sHold);
    J.sDir.lerpVectors(beltDir, holdDir, p.sHold).normalize();
    J.sUp.set(0, 1, 0).addScaledVector(J.sDir, -J.sDir.y).normalize();

    // 右手 + 刀
    const hT = toW(p.rHand, new V3());
    dirW(p.blade, J.blade).normalize();
    if (p.insW > 0.001) {
      const derived = J.mouth.clone().addScaledVector(J.sDir, p.ins - SWORD.blade - SWORD.grip);
      hT.lerp(derived, clamp(p.insW, 0, 1));
      J.blade.lerp(J.sDir, clamp(p.insW, 0, 1)).normalize();
    }
    ik(J.shR, hT, DIM.upper, DIM.fore, dirW(new V3(0.75, -0.45, 0.25), new V3()), J.elR, J.hR);

    // 左手：自由 / 双手握柄 / 握住鞘口
    const lT = toW(p.lHand, new V3());
    // 牢笼：左手两指先点在太阳穴，再沿额角拂过
    if (this.current === 'cageCmd' && this.clip) {
      const time = this.t, contact = smoothF(0.37, 0.76, time) * (1 - smoothF(1.22, 1.65, time));
      const sweep = smoothF(0.8, 1.22, time);
      const temple = new V3(-0.18 - 0.095 * sweep, 0.08 + 0.045 * Math.sin(Math.PI * sweep), -0.22 + 0.32 * sweep).applyQuaternion(qP).add(J.head);
      lT.lerp(temple, contact);
    }
    if (p.lGrip > 0.001) lT.lerp(J.hR.clone().addScaledVector(J.blade, p.lOff), clamp(p.lGrip, 0, 1));
    if (p.lMouth > 0.001) lT.lerp(J.mouth.clone().addScaledVector(J.sDir, 0.05), clamp(p.lMouth, 0, 1));
    if (ov && ov.live) {
      // 空着的左手：弹簧跟随，挥刀时会甩出去再回来
      const LH = this.lh, free = p.lGrip < 0.5 && p.lMouth < 0.5;
      if (!LH.pos || !free || !(ov.dt > 0)) {
        LH.pos = (LH.pos || new V3()).copy(lT);
        LH.vel.set(0, 0, 0);
      } else {
        const dt = Math.min(ov.dt, 1 / 30);
        LH.vel.addScaledVector(lT.clone().sub(LH.pos), 300 * dt).multiplyScalar(Math.max(0, 1 - 24 * dt));
        LH.pos.addScaledVector(LH.vel, dt);
        if (LH.pos.distanceTo(lT) > 0.45) LH.pos.copy(lT).addScaledVector(LH.pos.clone().sub(lT).normalize(), 0.45);
        lT.copy(LH.pos);
      }
    }
    ik(J.shL, lT, DIM.upper, DIM.fore, dirW(new V3(-0.75, -0.45, 0.25), new V3()), J.elL, J.hL);

    // 腿
    const fL = (ov && ov.feetW ? ov.feetW.L.clone() : toW(p.lFoot, new V3())).add(v.set(0, 0.07, 0));
    const fR = (ov && ov.feetW ? ov.feetW.R.clone() : toW(p.rFoot, new V3())).add(v.set(0, 0.07, 0));
    ik(J.hipL, fL, DIM.thigh, DIM.shin, dirW(new V3(-0.18, 0.1, -1), new V3()), J.knL, J.anL);
    ik(J.hipR, fR, DIM.thigh, DIM.shin, dirW(new V3(0.18, 0.1, -1), new V3()), J.knR, J.anR);
    J.toeL.copy(J.anL).add(dirW(new V3(-0.05, -0.05, -0.24), v));
    J.toeR.copy(J.anR).add(dirW(new V3(0.05, -0.05, -0.24), v));
    if (this.mode === 'scythe') J.tip.copy(J.hR).addScaledVector(J.blade, SCYTHE.tipY * p.wScale).addScaledVector(this.edge || J.edge, SCYTHE.tipZ * p.wScale);
    else J.tip.copy(J.hR).addScaledVector(J.blade, SWORD.grip + SWORD.blade).addScaledVector(this.edge || J.edge, -SWORD.tipBack);
    J.wScale = p.wScale;
    J.edge.copy(dirW(p.edge, v));
    J.insW = p.insW;
    return J;
  }

  /** 推进时间（游戏时间 dt），返回本帧触发的事件 */
  update(dt) {
    this.clock += dt;
    const events = [];
    if (this.clip) {
      const t0 = this.t;
      this.t += dt;
      for (const ev of this.clip.spec.events || []) if (ev.t > t0 - 1e-9 && ev.t <= this.t && !this.firedEvents.has(ev)) {
        this.firedEvents.add(ev);
        events.push(ev);
      }
      if (this.t >= this.clip.dur) {
        this.clip.at(this.clip.dur, this.pose);
        if (this.clip.spec.stance) this.stance = this.clip.spec.stance;
        this.clip = null;
        this.clock = 0;
        events.push({ type: 'end' });
      }
    }
    this.poseAt(this.t, this.tmp);
    for (const k of NUM) this.pose[k] = this.tmp[k];
    for (const k of VEC) this.pose[k].copy(this.tmp[k]);
    // 显示用姿势 = 关键帧姿势 + 二次动作（不写回 this.pose，避免累积到下一个动作）
    const D = this.disp;
    for (const k of NUM) D[k] = this.pose[k];
    for (const k of VEC) D[k].copy(this.pose[k]);
    this.secondary(D, dt, events);
    this.solve(D, this.J, { live: true, dt, feetW: this.footW });
    this.applyMeshes(dt);
    this.updateGhosts(dt);
    return events;
  }

  secondary(P, dt, events) {
    const s = this.sec, r = P.root;
    if (!s.prevRoot) {
      s.prevRoot = r.clone();
      s.prevYaw = P.yaw;
    }
    let vel = new V3(), yawRate = 0;
    if (dt > 0) {
      vel = r.clone().sub(s.prevRoot).divideScalar(dt);
      const acc = vel.clone().sub(s.prevVel).divideScalar(dt);
      yawRate = Math.abs(P.yaw - s.prevYaw) / dt;
      s.prevVel.copy(vel);
      s.prevRoot.copy(r);
      s.prevYaw = P.yaw;
      // 加速前倾、减速后仰，侧向加速时向那一侧倾
      const fwd = new V3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)), right = new V3(-fwd.z, 0, fwd.x);
      const k = 1 - Math.exp(-dt * 13);
      s.lean += (clamp(acc.dot(fwd) * 0.0035, -0.26, 0.26) - s.lean) * k;
      s.side += (clamp(acc.dot(right) * 0.0028, -0.16, 0.16) - s.side) * k;
      // 落地下沉
      const air = r.y > 0.08;
      if (!air && s.wasAir && s.airTime > 0.1) {
        s.landV -= 1.4 + Math.min(1.8, Math.max(0, -vel.y) * 0.22);
        events.push({ type: 'land', pos: r.clone().setY(0) });
      }
      s.airTime = air ? s.airTime + dt : 0;
      s.wasAir = air;
      s.landV += (-170 * s.land - 15 * s.landV) * dt;
      s.land += s.landV * dt;
    }
    P.lean += s.lean;
    P.side += s.side;
    P.pelvisH += clamp(s.land, -0.26, 0.05);
    this.plantFeet(P, dt, events, vel, yawRate);
  }

  /** 脚步：着地时钉在地面，偏离理想站位太多就迈一步；高速冲刺、旋转或腾空时直接跟随 */
  plantFeet(P, dt, events, vel, yawRate) {
    const qy = new THREE.Quaternion().setFromAxisAngle(UP, P.yaw);
    const fast = Math.hypot(vel.x, vel.z) > 7.5 || yawRate > 7 || P.root.y > 0.08;
    for (const [key, local, other] of [['L', P.lFoot, 'R'], ['R', P.rFoot, 'L']]) {
      const f = this.feet[key], o = this.feet[other];
      const tgt = L([local.x, local.y, -local.z]).applyQuaternion(qy).add(P.root);
      if (!f.pos) f.pos = tgt.clone();
      if (!(dt > 0)) {
        this.footW[key].copy(f.pos);
        continue;
      }
      if (fast || local.y > 0.06) {
        f.step = false;
        f.pos.lerp(tgt, 1 - Math.exp(-dt * 32));
      } else if (f.step) {
        f.t += dt / f.dur;
        const u = Math.min(1, f.t), e = u * u * (3 - 2 * u);
        f.pos.lerpVectors(f.from, tgt, e);
        f.pos.y = tgt.y + f.h * Math.sin(Math.PI * u);
        if (u >= 1) {
          f.step = false;
          f.pos.copy(tgt);
          if (f.dist > 0.5) events.push({ type: 'step', pos: tgt.clone() });
        }
      } else {
        f.pos.y = Math.max(0, f.pos.y - dt * 4);
        const d = Math.hypot(tgt.x - f.pos.x, tgt.z - f.pos.z);
        if (d > 0.24 && (!o.step || d > 0.7)) {
          f.step = true;
          f.t = 0;
          f.from.copy(f.pos);
          f.dist = d;
          f.dur = clamp(0.06 + d * 0.07, 0.08, 0.2);
          f.h = Math.min(0.3, 0.05 + d * 0.16);
        }
      }
      this.footW[key].copy(f.pos);
    }
  }

  /** 残影 */
  emitGhost(life = 0.3) {
    const g = this.ghosts[this.ghostNext], slot = this.ghostNext;
    this.ghostNext = (this.ghostNext + 1) % this.ghosts.length;
    g.age = 0;
    g.life = life;
    g.color.copy(this.ghostColor);
    const m = new THREE.Matrix4(), ns = SEGS.length, nb = BALLS.length + 1;
    this.segs.forEach((sg, i) => this.ghostSeg.setMatrixAt(slot * ns + i, m.compose(sg.m.position, sg.m.quaternion, sg.m.scale)));
    this.balls.forEach((b, i) => this.ghostBall.setMatrixAt(slot * nb + i, m.compose(b.m.position, b.m.quaternion, b.m.scale)));
    this.ghostBall.setMatrixAt(slot * nb + nb - 1, m.compose(this.headM.position, this.headM.quaternion, this.headM.scale));
    this.ghostSeg.instanceMatrix.needsUpdate = true;
    this.ghostBall.instanceMatrix.needsUpdate = true;
  }
  updateGhosts(dt) {
    const w = this.clip?.spec.ghost;
    if (w && dt > 0 && w.some(([a, b]) => this.t >= a && this.t <= b)) {
      this.ghostT -= dt;
      if (this.ghostT <= 0) {
        this.emitGhost();
        this.ghostT = 0.034;
      }
    }
    const ns = SEGS.length, nb = BALLS.length + 1, c = new THREE.Color();
    let any = false;
    this.ghosts.forEach((g, slot) => {
      if (g.age > g.life + 0.05) return;
      g.age += dt;
      // 刚生成时与本体重合，先隐藏一小会儿，等身体移开后才显出残影
      const f = clamp(1 - g.age / g.life, 0, 1) * smoothF(0.03, 0.08, g.age);
      c.copy(g.color).multiplyScalar(f * f * 0.42);
      for (let i = 0; i < ns; i++) this.ghostSeg.setColorAt(slot * ns + i, c);
      for (let i = 0; i < nb; i++) this.ghostBall.setColorAt(slot * nb + i, c);
      any = true;
    });
    if (any) {
      this.ghostSeg.instanceColor.needsUpdate = true;
      this.ghostBall.instanceColor.needsUpdate = true;
    }
  }

  applyMeshes(dt) {
    const J = this.J;
    const dir = new V3(), q = new THREE.Quaternion();
    for (const s of this.segs) {
      const A = J[s.a], B = J[s.b];
      dir.subVectors(B, A);
      const len = dir.length();
      s.m.position.addVectors(A, B).multiplyScalar(0.5);
      s.m.quaternion.setFromUnitVectors(UP, dir.divideScalar(len || 1));
      s.m.scale.set(s.r, len, s.r);
    }
    for (const b of this.balls) {
      b.m.position.copy(J[b.k]);
      b.m.scale.setScalar(b.r);
    }
    this.headM.position.copy(J.head);
    this.headM.scale.setScalar(DIM.head);
    if (this.fringe) {
      // 头发随身体转向；牢笼时左手拂过，额前一缕被拨起
      this.headM.rotation.y = this.pose.yaw + this.pose.twist * 0.45;
      const time = this.current === 'cageCmd' && this.clip ? this.t : 0;
      const brush = smoothF(0.77, 1.22, time) * (1 - smoothF(1.24, 1.81, time));
      this.fringe.rotation.x = -0.58 * brush;
      this.fringe.rotation.z = -0.29 - 0.34 * brush;
    }

    // 刃口方向：挥动时跟随速度（刃口在前），静止时用关键帧给定的方向
    // 镰刀用镰头的速度（刃尖本身随刃口方向摆动，会自激）
    const vp = this.mode === 'scythe' ? J.hR.clone().addScaledVector(J.blade, SCYTHE.head * (J.wScale ?? 1)) : J.tip;
    let w = 0;
    const auto = new V3();
    if (this.prevVp && dt > 0) {
      auto.subVectors(vp, this.prevVp).divideScalar(dt);
      auto.addScaledVector(J.blade, -auto.dot(J.blade));
      w = clamp(auto.length() / (this.mode === 'scythe' ? 9 : 7) - 0.15, 0, 1) * (1 - clamp(J.insW, 0, 1));
      auto.normalize();
    }
    if (dt > 0) this.swing = w; // 挥动速度（0–1），用来触发风声
    this.prevVp = (this.prevVp || new V3()).copy(vp);
    this.prevTip = (this.prevTip || new V3()).copy(J.tip);
    const want = J.insW > 0.5 ? J.sUp.clone() : J.edge.clone();
    want.lerp(auto, w);
    want.addScaledVector(J.blade, -want.dot(J.blade));
    if (want.lengthSq() < 1e-6) want.copy(this.edge);
    want.normalize();
    this.edge.lerp(want, dt > 0 ? clamp(dt * 22, 0, 1) : 1).addScaledVector(J.blade, -this.edge.dot(J.blade)).normalize();
    const X = new V3().crossVectors(J.blade, this.edge);
    this.sword.position.copy(J.hR);
    if (this.scythe) this.scythe.scale.setScalar(J.wScale ?? 1);
    this.sword.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, J.blade, this.edge));
    const SX = new V3().crossVectors(J.sDir, J.sUp);
    this.sheath.position.copy(J.mouth);
    this.sheath.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(SX, J.sDir, J.sUp));
    this.glowMat.uniforms.uGlow.value = this.glow;
    this.glowMat.uniforms.uTime.value = this.clock;
  }

  /** 刀身上两点（用于拖尾），t 为当前片段时间 */
  bladeSample(t, out) {
    const p = this.poseAt(t, this.tmpS || (this.tmpS = clonePose(this.pose)));
    const J = this.solve(p, this.JS || (this.JS = Object.fromEntries(JOINTS.map((k) => [k, new V3()]))));
    if (this.mode === 'scythe') out.base.copy(J.hR).addScaledVector(J.blade, SCYTHE.head * p.wScale).addScaledVector(this.edge, 0.15 * p.wScale);
    else out.base.copy(J.hR).addScaledVector(J.blade, SWORD.grip + SWORD.blade * 0.28);
    out.tip.copy(J.tip);
    return out;
  }
}

/* ------------------------------------------------------------------ */
/* 招式（坐标：史莱姆在原点，主角初始在 HOME，镜头在主角身后 +Z 方向）     */
/* ------------------------------------------------------------------ */
const BL = SWORD.blade;
/** 电子过载：原子核中心离地 atomY、在召唤时术士前方 fwd 米；坐上去时脚底（root）的高度 seatY */
export const THRONE = { atomY: 2.2, fwd: 1.0, seatY: 2.02 };
const SY = THRONE.seatY;
export const ACTIONS = {
  // —— 普通四连：踏步横斩 → 上挑 → 回旋斩 → 蓄力突刺 ——
  n1: {
    dur: 0.6, trail: [[0.08, 0.33]], cancel: 0.25, keepOut: 3.4, ghost: [[0.1, 0.22]],
    events: [{ t: 0.205, type: 'hit', dmg: 1240, power: 0.6, kind: 'n', arc: 'h' }],
    keys: [
      { t: 0.08, rel: [0, 0, -0.12], yaw: 'face', pelvisH: 1.27, lean: -0.04, twist: -0.85, rHand: [0.75, 1.75, -0.22], blade: [0.55, 0.45, -0.7], lGrip: 0, lHand: [-0.3, 1.55, 0.55], rFoot: [0.32, 0, 0.42], lFoot: [-0.34, 0, -0.42] },
      { t: 0.16, rel: [0, 0, 1.6], lean: 0.36, twist: -0.35, rHand: [0.62, 1.62, 0.66], blade: [0.65, 0.12, 1], ease: 'in2' },
      { t: 0.215, rel: [0, 0, 2.5], rHand: [-0.15, 1.52, 1.0], blade: [-0.45, 0.0, 1], twist: 0.3, pelvisH: 1.16, rFoot: [0.3, 0, 0.76], lFoot: [-0.36, 0, -0.7], ease: 'lin' },
      { t: 0.3, rHand: [-0.9, 1.38, 0.25], blade: [-1, -0.12, -0.2], twist: 0.92, lean: 0.3, lHand: [0.15, 1.3, -0.5], ease: 'out' },
      { t: 0.42, rHand: [-0.78, 1.42, 0.36], blade: [-0.95, -0.05, -0.05], twist: 0.74, lean: 0.22, ease: 'soft' },
      { t: 0.6, idle: 'guard' },
    ],
  },
  n2: {
    dur: 0.66, trail: [[0.1, 0.35]], cancel: 0.28, keepOut: 3.4, ghost: [[0.15, 0.34]],
    events: [{ t: 0.225, type: 'hit', dmg: 1385, power: 0.8, kind: 'n', lift: 1, arc: 'up' }],
    keys: [
      { t: 0.09, rel: [0, 0, 0.15], yaw: 'face', rHand: [-0.62, 0.9, 0.48], blade: [-0.55, -0.62, 0.6], twist: 0.68, pelvisH: 1.08, lean: 0.4, lGrip: 0, lHand: [0.42, 1.25, 0.2] },
      { t: 0.17, rel: [0, 0.15, 0.4], rHand: [-0.12, 1.28, 1.0], blade: [-0.2, -0.05, 1], twist: 0.2, ease: 'in2' },
      { t: 0.24, rel: [0, 0.45, 0.55], rHand: [0.38, 2.15, 0.8], blade: [0.35, 0.78, 0.55], twist: -0.3, lean: 0.1, ease: 'lin' },
      { t: 0.32, rel: [0, 0.62, 0.6], rHand: [0.62, 2.75, 0.12], blade: [0.42, 1, -0.35], twist: -0.55, lean: -0.08, lHand: [-0.55, 1.6, -0.1], lFoot: [-0.3, 0.15, -0.2], rFoot: [0.3, 0.32, 0.32], ease: 'out' },
      { t: 0.48, rel: [0, 0, 0.6], pelvisH: 1.15, lean: 0.25, rHand: [0.5, 2.2, 0.35], blade: [0.35, 0.85, 0.2], lFoot: [-0.34, 0, -0.38], rFoot: [0.32, 0, 0.42], ease: 'in2' },
      { t: 0.66, idle: 'guard' },
    ],
  },
  n3: {
    dur: 0.72, trail: [[0.1, 0.4]], cancel: 0.38, keepOut: 3.3, ghost: [[0.12, 0.37]],
    events: [{ t: 0.28, type: 'hit', dmg: 1120, power: 0.6, kind: 'n', arc: 'spin' }],
    keys: [
      { t: 0.08, rel: [0, 0, 0.1], yaw: 'face', rHand: [-0.65, 1.3, -0.1], blade: [-0.8, 0.0, -0.6], twist: 0.78, pelvisH: 1.08, lean: 0.25, lGrip: 0, lHand: [0.45, 1.3, 0.4] },
      { t: 0.16, yaw: 110, rel: [0, 0.35, 0.35], rHand: [0.82, 1.5, 0.25], blade: [1, 0.05, 0.15], twist: 0, lHand: [-0.65, 1.45, 0], lFoot: [-0.3, 0.25, -0.1], rFoot: [0.3, 0.35, 0.15], ease: 'in2' },
      { t: 0.23, yaw: 220, rel: [0, 0.5, 0.55], ease: 'lin' },
      { t: 0.3, yaw: 320, rel: [0, 0.38, 0.75], ease: 'lin' },
      { t: 0.37, yaw: 360, rel: [0, 0, 0.85], blade: [0.8, 0.05, 0.55], rHand: [0.65, 1.45, 0.55], pelvisH: 1.12, lFoot: [-0.36, 0, -0.4], rFoot: [0.34, 0, 0.42], ease: 'out' },
      { t: 0.52, pelvisH: 1.22, rHand: [0.45, 1.5, 0.6], blade: [0.35, 0.3, 1], ease: 'soft' },
      { t: 0.72, idle: 'guard' },
    ],
  },
  n4: {
    dur: 0.95, trail: [[0.22, 0.36]], keepOut: 3.3, ghost: [[0.22, 0.36]],
    events: [{ t: 0.3, type: 'hit', dmg: 2368, power: 1.3, kind: 'n', push: 1, arc: 'thrust' }],
    keys: [
      { t: 0.14, rel: [0, 0, -0.15], yaw: 'face', rHand: [0.3, 1.5, -0.35], blade: [0.02, 0.06, 1], twist: -0.55, pelvisH: 1.2, lean: 0.08, lGrip: 0.5, rFoot: [0.3, 0, 0.3], lFoot: [-0.34, 0, -0.52] },
      { t: 0.23, rHand: [0.33, 1.49, -0.42], twist: -0.6, ease: 'soft' },
      { t: 0.3, rel: [0, 0, 1.7], rHand: [0.08, 1.5, 1.25], blade: [0, 0, 1], twist: 0.2, pelvisH: 1.02, lean: 0.42, lGrip: 0, lHand: [-0.55, 1.45, -0.5], rFoot: [0.32, 0, 0.92], lFoot: [-0.3, 0, -0.82], ease: 'snap' },
      { t: 0.45, rHand: [0.1, 1.52, 1.2] },
      { t: 0.62, rHand: [0.55, 1.65, 0.4], blade: [0.5, 0.62, 0.5], pelvisH: 1.25, lean: 0.15, twist: -0.1, ease: 'io' },
      { t: 0.95, idle: 'guard' },
    ],
  },
  // —— 连击收尾：甩刀（血振り）残心 ——
  chiburi: {
    dur: 0.85, cancel: 0.18, trail: [[0.22, 0.33]],
    events: [{ t: 0.32, type: 'flick' }],
    keys: [
      { t: 0.18, yaw: 'face', rHand: [0.55, 2.3, 0.3], blade: [0.35, 0.85, -0.4], lGrip: 0, lHand: [-0.4, 1.35, 0.3], pelvisH: 1.42, twist: -0.2, lean: 0.02 },
      { t: 0.32, rHand: [0.72, 1.15, 0.45], blade: [0.55, -0.62, 0.55], twist: -0.35, pelvisH: 1.3, lean: 0.12, ease: 'snap' },
      { t: 0.55, rHand: [0.7, 1.18, 0.44] },
      { t: 0.85, idle: 'guard' },
    ],
  },
  // —— 闲置时转刀 ——
  flourish: {
    dur: 1.15, cancel: 0, trail: [[0.12, 0.85]],
    keys: [
      { t: 0.15, yaw: 'face', rHand: [0.62, 1.9, 0.32], blade: [0.15, 0.5, 0.87], lGrip: 0, lHand: [-0.38, 1.3, 0.3], twist: -0.15, pelvisH: 1.4 },
      { t: 0.25, blade: [0.15, -0.87, 0.5], ease: 'lin' },
      { t: 0.35, blade: [0.15, -0.5, -0.87], ease: 'lin' },
      { t: 0.45, blade: [0.15, 0.87, -0.5], ease: 'lin' },
      { t: 0.55, blade: [0.15, 0.5, 0.87], ease: 'lin' },
      { t: 0.65, blade: [0.15, -0.87, 0.5], ease: 'lin' },
      { t: 0.75, blade: [0.15, -0.5, -0.87], ease: 'lin' },
      { t: 0.86, blade: [0.15, 0.87, -0.5], ease: 'out' },
      { t: 1.15, idle: 'guard' },
    ],
  },
  eflourish: {
    dur: 1.2, cancel: 0, stance: 'eguard', trail: [[0.12, 0.9]],
    keys: [
      { t: 0.15, yaw: 'face', rHand: [0.62, 1.95, 0.32], blade: [0.15, -0.87, 0.5], lGrip: 0, lHand: [-0.5, 1.4, 0.3], twist: -0.2, pelvisH: 1.35 },
      { t: 0.27, blade: [0.15, -0.5, -0.87], ease: 'lin' },
      { t: 0.39, blade: [0.15, 0.87, -0.5], ease: 'lin' },
      { t: 0.51, blade: [0.15, 0.5, 0.87], ease: 'lin' },
      { t: 0.63, blade: [0.15, -0.87, 0.5], ease: 'lin' },
      { t: 0.78, blade: [0.4, -0.6, 0.65], rHand: [0.55, 1.3, 0.4], ease: 'out' },
      { t: 1.2, idle: 'eguard' },
    ],
  },
  // —— 附魔结束：放下刀 ——
  calm: {
    dur: 0.65, cancel: 0, stance: 'guard',
    keys: [
      { t: 0.3, rHand: [0.45, 1.2, 0.35], blade: [0.4, -0.8, 0.45], lGrip: 0, pelvisH: 1.42, lean: 0.05 },
      { t: 0.65, idle: 'guard' },
    ],
  },

  // —— E：蔷薇刃 —— 刀竖举在身前；八条笔直的蔷薇藤从画面边缘伸进来刺到刀上，左手再两指抚过刀身
  ecast: {
    dur: 2.95, stance: 'eguard',
    events: [{ t: 0.32, type: 'roseIn' }, { t: 1.42, type: 'eon' }],
    keys: [
      { t: 0.12, yaw: 'face', rHand: [0.45, 1.1, 0.1], blade: [0.4, -0.6, -0.7], lGrip: 0, lHand: [-0.4, 1.3, 0.4], pelvisH: 1.25, twist: -0.3, lean: 0.12 },
      { t: 0.3, rHand: [0.18, 1.6, 0.55], blade: [0.12, 1, 0.22], edge: [0, -0.22, 1], lHand: [0.08, 1.95, 0.68], twist: 0.12, pelvisH: 1.4, lean: 0.03, side: 0, rFoot: [0.3, 0, 0.32], lFoot: [-0.32, 0, -0.3], ease: 'out' },
      { t: 1.38, rHand: [0.18, 1.6, 0.55], lHand: [0.08, 1.95, 0.68], pelvisH: 1.39 },
      { t: 1.5, rHand: [0.18, 1.72, 0.55], pelvisH: 1.45, ease: 'out' },
      { t: 1.85, lHand: [0.2, 2.75, 0.86], ease: 'soft' },
      { t: 2.15, lHand: [-0.5, 2.25, 0.55], ease: 'out' },
      { t: 2.4, rHand: [0.18, 1.68, 0.55], pelvisH: 1.42, ease: 'soft' },
      { t: 2.95, idle: 'eguard' },
    ],
  },

  // —— 终结技（Q）：蔷薇庭园 —— 举刀、倒握插地 → 花园从脚下蔓延开 → 四次瞬斩 → 跃起劈下，巨型蔷薇绽放
  ult: {
    dur: 5.9, keepOut: 0, stance: 'guard', cine: 'ult',
    trail: [[2.6, 3.95], [4.25, 4.62]], ghost: [[0.04, 0.26], [2.58, 3.96], [4.05, 4.28], [4.45, 4.6]],
    events: [
      { t: 0.05, type: 'ultStart' },
      { t: 0.72, type: 'plant' },
      { t: 2.42, type: 'vortex' },
      { t: 2.7, type: 'hit', dmg: 6420, power: 0.4, kind: 'e', arc: 'ult' },
      { t: 3.0, type: 'hit', dmg: 6880, power: 0.4, kind: 'e', arc: 'ult' },
      { t: 3.3, type: 'hit', dmg: 7150, power: 0.4, kind: 'e', arc: 'ult' },
      { t: 3.6, type: 'hit', dmg: 7690, power: 0.4, kind: 'e', arc: 'ult' },
      { t: 4.08, type: 'leap' },
      { t: 4.56, type: 'ultFinal', dmg: 268888 },
    ],
    keys: [
      { t: 0.25, pos: [0, 0, 4.8], yaw: 'face', pelvisH: 1.42, lean: 0, twist: 0, side: 0, rHand: [0.1, 2.0, 0.4], blade: [0, 1, 0.1], edge: [0, 0, 1], lGrip: 1, lOff: -SWORD.lGrip, wScale: 1, insW: 0, ins: 0, lMouth: 0, sHold: 0, rFoot: [0.3, 0, 0.3], lFoot: [-0.3, 0, -0.3] },
      { t: 0.55, rHand: [0.05, 2.78, 0.18], blade: [0, 1, -0.05], pelvisH: 1.52, lean: -0.1, ease: 'soft' },
      { t: 0.62, rHand: [0.0, 2.55, 0.38], blade: [0, -1, 0.15], edge: [0, 0, -1], ease: 'snap' },
      { t: 0.72, rHand: [0.0, 1.05, 0.72], blade: [0, -1, 0.2], pelvisH: 0.85, lean: 0.52, rFoot: [0.4, 0, 0.22], lFoot: [-0.35, 0, -0.6], ease: 'in2' },
      { t: 2.3, rHand: [0.0, 1.1, 0.72], pelvisH: 0.9, lean: 0.48 },
      { t: 2.55, pos: [0, 0, 4.6], rHand: [0.6, 1.3, 0.2], blade: [0.6, 0.1, -0.8], edge: [0, 0, 1], lGrip: 0, lHand: [-0.45, 1.4, 0.4], pelvisH: 1.08, lean: 0.38, twist: -0.6, ease: 'io' },
      { t: 2.72, pos: [-3.4, 0, -1.2], yaw: 'path', rHand: [-0.7, 1.4, 0.45], blade: [-1, 0.0, 0.25], twist: 0.8, lHand: [0.5, 1.4, -0.5], ease: 'lin' },
      { t: 2.86, yaw: 'face', rHand: [0.6, 1.35, 0.2], blade: [0.7, 0.1, -0.7], twist: -0.55, ease: 'out' },
      { t: 3.02, pos: [3.5, 0, 0.9], yaw: 'path', rHand: [-0.7, 1.45, 0.45], blade: [-1, 0.1, 0.2], twist: 0.8, ease: 'lin' },
      { t: 3.16, yaw: 'face', rHand: [0.6, 1.35, 0.2], blade: [0.7, 0.1, -0.7], twist: -0.55, ease: 'out' },
      { t: 3.32, pos: [-2.4, 0, 3.4], yaw: 'path', rHand: [-0.7, 1.4, 0.45], blade: [-1, -0.1, 0.25], twist: 0.8, ease: 'lin' },
      { t: 3.46, yaw: 'face', rHand: [0.6, 1.35, 0.2], blade: [0.7, 0.1, -0.7], twist: -0.55, ease: 'out' },
      { t: 3.62, pos: [2.7, 0, -2.6], yaw: 'path', rHand: [-0.7, 1.45, 0.45], blade: [-1, 0.05, 0.2], twist: 0.8, ease: 'lin' },
      { t: 3.95, yaw: 'face', rHand: [0.3, 1.2, 0.4], blade: [0.3, -0.4, 0.85], pelvisH: 0.95, lean: 0.45, twist: 0, ease: 'out' },
      { t: 4.08, pelvisH: 0.82, lean: 0.5 },
      { t: 4.32, pos: [0.3, 4.4, 0.7], yaw: 'face', rHand: [0.12, 2.6, -0.1], blade: [0.1, 0.55, -0.83], lGrip: 1, pelvisH: 1.3, lean: -0.2, rFoot: [0.3, 0.4, 0.3], lFoot: [-0.3, 0.25, -0.2], ease: 'out' },
      { t: 4.42, rHand: [0.12, 2.65, -0.15], ease: 'soft' },
      { t: 4.56, pos: [0, 0, 4.8], rHand: [-0.1, 1.0, 0.85], blade: [-0.15, -0.75, 0.62], pelvisH: 0.85, lean: 0.55, rFoot: [0.42, 0, 0.55], lFoot: [-0.45, 0, -0.55], ease: 'in2' },
      { t: 4.95, pelvisH: 0.82, lGrip: 0, lHand: [-0.6, 1.2, -0.2] },
      { t: 5.3, rHand: [0.72, 1.15, 0.45], blade: [0.55, -0.62, 0.55], pelvisH: 1.3, lean: 0.12, twist: -0.35, ease: 'snap' },
      { t: 5.9, idle: 'guard' },
    ],
  },

  // —— E 后第一段：左弧突进斩 → 右上 45° → 劈向左下 ——
  ea1: {
    dur: 1.35, trail: [[0.12, 0.5], [0.66, 0.92]], cancel: 0.92, keepOut: 2.3, ghost: [[0.11, 0.5], [0.56, 0.9]],
    events: [
      { t: 0.11, type: 'dash' },
      { t: 0.355, type: 'hit', dmg: 3488, power: 0.7, kind: 'e', arc: 'pass' },
      { t: 0.6, type: 'leap' },
      { t: 0.8, type: 'hit', dmg: 4652, power: 1.1, kind: 'e', arc: 'diag' },
    ],
    keys: [
      { t: 0.1, rel: [0, 0, -0.25], yaw: 'face', pelvisH: 1.02, lean: 0.48, twist: -0.5, rHand: [0.55, 1.0, -0.35], blade: [0.5, -0.25, -0.8], lGrip: 0, lHand: [-0.4, 1.1, 0.5], rFoot: [0.35, 0, 0.5], lFoot: [-0.35, 0, -0.5] },
      { t: 0.2, pos: [-2.7, 0.15, 4.5], yaw: 'path', lean: 0.55, rHand: [-0.35, 1.2, 0.55], blade: [-0.9, -0.05, 0.4], twist: 0.35, lHand: [0.45, 1.25, -0.45], ease: 'lin' },
      { t: 0.28, pos: [-3.0, 0.1, 2.6], yaw: 'path', ease: 'lin' },
      { t: 0.36, pos: [0, 0.1, 2.45], yaw: 'path', rHand: [-0.6, 1.35, 0.35], blade: [-1, 0.02, 0.2], twist: 0.6, lHand: [0.5, 1.4, -0.55], ease: 'lin' },
      { t: 0.46, pos: [3.0, 0.3, 2.3], yaw: 'path', rHand: [-0.5, 1.5, 0.75], blade: [-0.55, 0.25, 0.8], twist: 0.3, ease: 'out' },
      { t: 0.58, pos: [3.0, 1.7, 2.0], yaw: 'face', pelvisH: 1.3, lean: 0.05, twist: 0.1, rHand: [0.15, 2.45, 0.1], blade: [0.12, 0.95, -0.3], lGrip: 1, rFoot: [0.3, 0.45, 0.32], lFoot: [-0.3, 0.2, -0.22], ease: 'out' },
      { t: 0.7, pos: [2.7, 2.5, 2.4], rHand: [0.12, 2.58, -0.12], blade: [0.12, 0.6, -0.8], lean: -0.18, ease: 'soft' },
      { t: 0.76, pos: [0.8, 1.45, 2.65], rHand: [0.0, 2.1, 0.85], blade: [-0.25, 0.25, 1], lean: 0.38, ease: 'in2' },
      { t: 0.84, pos: [-2.2, 0.0, 2.8], rHand: [-0.35, 1.0, 0.78], blade: [-0.6, -0.68, 0.45], pelvisH: 0.95, lean: 0.52, twist: 0.4, lGrip: 0, lHand: [-0.7, 1.2, -0.3], rFoot: [0.42, 0, 0.6], lFoot: [-0.52, 0, -0.5], ease: 'lin' },
      { t: 0.97, pelvisH: 0.86, ease: 'out' },
      { t: 1.12, rHand: [0.1, 1.15, 0.62], blade: [0.35, -0.55, 0.75], pelvisH: 1.05, lean: 0.35, twist: 0.1, ease: 'io' },
      { t: 1.35, pos: [-2.3, 0, 2.9], yaw: 'face', idle: 'eguard' },
    ],
  },

  // —— E 后第二段：镜头拉近，横向大斩 → 蔷薇缚身 → 收刀 → 蔷薇飘散 ——
  ea2: {
    dur: 4.6, trail: [[0.56, 0.86]], keepOut: 2.8, stance: 'sheathed', cine: 'finisher', ghost: [[0.56, 0.8]],
    events: [
      { t: 0.05, type: 'charge' },
      { t: 0.64, type: 'bigslash', dmg: 128840, power: 1.6, kind: 'crit' },
      { t: 1.86, type: 'sheathStart' },
      { t: 2.95, type: 'click', dmg: 86420, kind: 'crit' },
    ],
    keys: [
      { t: 0.38, pos: [-1.7, 0, 3.7], yaw: 'face', pelvisH: 1.0, lean: 0.35, twist: -0.95, side: -0.05, rHand: [0.78, 1.25, -0.45], blade: [0.86, 0.08, -0.5], edge: [0, 0, 1], lGrip: 0, lHand: [-0.25, 1.45, 0.8], rFoot: [0.55, 0, -0.28], lFoot: [-0.5, 0, 0.55] },
      { t: 0.5, rHand: [0.8, 1.24, -0.48], pelvisH: 0.97, ease: 'soft' },
      { t: 0.58, rHand: [0.83, 1.21, -0.52], blade: [0.9, 0.06, -0.42], pelvisH: 0.95, ease: 'soft' },
      { t: 0.64, rel: [0, 0, 0.5], rHand: [0.4, 1.4, 0.95], blade: [0.4, 0.02, 1], twist: -0.1, ease: 'in2' },
      { t: 0.7, rHand: [-0.6, 1.4, 0.78], blade: [-1, 0.0, 0.45], twist: 0.7, ease: 'lin' },
      { t: 0.82, rHand: [-0.85, 1.35, -0.05], blade: [-0.7, -0.05, -0.75], twist: 1.02, pelvisH: 0.93, lHand: [-0.2, 1.3, 0.6], ease: 'out' },
      { t: 1.55, rHand: [-0.82, 1.28, -0.02], blade: [-0.72, -0.25, -0.62], pelvisH: 1.0, ease: 'soft' },
      { t: 1.95, pelvisH: 1.42, lean: 0.06, twist: 0.12, side: 0, rHand: [1.05, 1.95, 0.85], blade: [-0.93, -0.15, -0.33], edge: [0, 1, 0], sHold: 1, sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], lMouth: 1, rFoot: [0.3, 0, 0.3], lFoot: [-0.3, 0, -0.25], ease: 'io' },
      { t: 2.2, insW: 1, ins: 0, ease: 'soft' },
      { t: 2.6, ins: BL * 0.42, ease: 'soft' },
      { t: 2.95, ins: BL, ease: 'in' },
      { t: 3.35, sHold: 0, ease: 'soft' },
      { t: 3.85, lean: 0.2, pelvisH: 1.44, ease: 'soft' },
      { t: 4.6, idle: 'sheathed' },
    ],
  },

  // —— 收刀状态下拔刀：居合式拔刀，顺势一挥回到中段 ——
  redraw: {
    dur: 0.95, stance: 'guard', trail: [[0.3, 0.52]], cancel: 0.6,
    events: [{ t: 0.33, type: 'draw' }],
    keys: [
      { t: 0.18, yaw: 'face', sHold: 1, insW: 1, ins: BL, lMouth: 1, pelvisH: 1.25, lean: 0.25, twist: 0.3, ease: 'soft' },
      { t: 0.34, ins: 0, ease: 'in2' },
      { t: 0.46, insW: 0, rHand: [1.0, 1.6, 0.9], blade: [0.75, 0.05, 0.65], lMouth: 0, sHold: 0.3, twist: -0.3, lean: 0.15, lHand: [-0.45, 1.35, 0.1], ease: 'out' },
      { t: 0.62, rHand: [0.6, 2.05, 0.4], blade: [0.3, 0.9, 0.3], sHold: 0, pelvisH: 1.35, ease: 'io' },
      { t: 0.95, idle: 'guard' },
    ],
  },

  // —— 回到初始位置 ——
  backstep: {
    dur: 0.5, cancel: 0,
    keys: [
      { t: 0.1, yaw: 'face', pelvisH: 1.22, lean: 0.16 },
      { t: 0.34, mid: 0.75, yaw: 'face', pelvisH: 1.3, lean: 0.05, ease: 'out' },
      { t: 0.5, home: true, yaw: 'face', idle: null },
    ],
  },
  retreat: {
    dur: 0.62, cancel: 0.05, ghost: [[0.1, 0.42]],
    keys: [
      { t: 0.12, yaw: 'face', pelvisH: 1.12, lean: 0.22 },
      { t: 0.38, mid: 0.55, yaw: 'face', pelvisH: 1.42, lean: -0.06, rFoot: [0.3, 0.35, 0.2], lFoot: [-0.3, 0.25, -0.1] },
      { t: 0.5, home: true, yaw: 'face', pelvisH: 1.15, lean: 0.18, ease: 'in2' },
      { t: 0.62, home: true, yaw: 'face', idle: null },
    ],
  },

  /* ================= 蔷薇之镰（E） ================= */
  // 变身：太刀竖举 → 暗红能量与花瓣卷上刀身 → 刀碎成光、镰刀从光里长出来 → 头顶单手转镰两圈 → 镰尾顿地
  scast: {
    dur: 1.38, stance: 'scythe', trail: [[0.64, 1.02]], ghost: [[0.62, 1.0]],
    events: [{ t: 0.04, type: 'scastStart' }, { t: 0.46, type: 'morph', to: 'scythe' }, { t: 1.08, type: 'scastEnd' }],
    keys: [
      { t: 0.16, yaw: 'face', rHand: [0.3, 1.55, 0.55], blade: [0.12, 1, 0.15], edge: [0, -0.2, 1], lGrip: 0, lHand: [-0.4, 1.3, 0.45], pelvisH: 1.4, lean: 0.03, twist: 0.05, side: 0, insW: 0, sHold: 0, lMouth: 0, wScale: 1, ease: 'out' },
      { t: 0.45, rHand: [0.3, 1.64, 0.55], pelvisH: 1.43, lHand: [-0.25, 1.55, 0.6], wScale: 0.12, ease: 'soft' },
      { t: 0.62, rHand: [0.22, 2.25, 0.3], blade: [0.1, 1, 0.05], edge: [0, 0, 1], lOff: -0.75, wScale: 1.15, pelvisH: 1.48, lean: -0.05, ease: 'out' },
      { t: 0.68, rHand: [0.2, 2.6, 0.2], blade: [1, 0.06, 0.05], lHand: [-0.55, 1.7, 0.25], wScale: 1, ease: 'in2' },
      { t: 0.74, blade: [0.05, 0.06, 1], ease: 'lin' },
      { t: 0.8, blade: [-1, 0.06, 0.05], ease: 'lin' },
      { t: 0.86, blade: [-0.05, 0.06, -1], ease: 'lin' },
      { t: 0.92, blade: [1, 0.06, -0.05], ease: 'lin' },
      { t: 0.98, blade: [0.05, 0.06, 1], ease: 'lin' },
      { t: 1.08, rHand: [0.32, 1.55, 0.42], blade: [0.25, 0.8, 0.5], edge: [-0.9, 0, 0.5], lGrip: 1, pelvisH: 1.2, lean: 0.18, rFoot: [0.38, 0, 0.46], lFoot: [-0.4, 0, -0.44], ease: 'out' },
      { t: 1.38, idle: 'scythe' },
    ],
  },
  // 时间到：镰刀化成花瓣散去，太刀回到手里
  sdispel: {
    dur: 0.95, stance: 'guard', cancel: 0.6,
    events: [{ t: 0.3, type: 'morph', to: 'blade' }],
    keys: [
      { t: 0.28, rHand: [0.3, 1.65, 0.45], blade: [0.15, 1, 0.2], lGrip: 0, lHand: [-0.4, 1.3, 0.3], wScale: 0.12, pelvisH: 1.38, ease: 'in2' },
      { t: 0.32, wScale: 1, lOff: -SWORD.lGrip },
      { t: 0.58, rHand: [0.45, 1.25, 0.4], blade: [0.4, -0.7, 0.5], edge: [0, -1, 0.5], ease: 'out' },
      { t: 0.95, idle: 'guard' },
    ],
  },
  // 镰刀四段都在空中斩，镰刀不碰地：下蹲 / 收势蓄力 → 一瞬间大斩甩出剑气 → 顺势带过 → 收回；剑气落到地上留下痕迹
  // 身体跟着镰刀走：大斩时整个人顺着刃的方向往前滑一大段，像舞者一样一条腿往后伸直（阿拉贝斯克），再慢慢浮起来收住；
  // 四段连起来是一条不断的弧线——从起跳点滑过糰子左上方、往后绕再朝镜头滑回来、绕着糰子回旋两圈、最后俯冲落地
  // 第一段：十字 · 起翎 —— 下蹲蹬地跃上半空，举镰拧腰，0.68 秒大斩，人顺着剑气的方向往前滑
  s1: {
    dur: 1.3, stage: '十字 · 起翎', trail: [[0.58, 0.82]], keepOut: 0, cancel: 1.0, ghost: [[0.17, 0.42], [0.58, 1.12]], floor: true,
    events: [{ t: 0, type: 'aerialFrame', stage: 1 }, { t: 0.2, type: 'kickoff' }, { t: 1.0, type: 'stage' }],
    keys: [
      { t: 0.12, pos: [-1.3, 0, 5.3], yaw: 'face', rHand: [0.45, 1.0, -0.15], blade: [0.3, -0.45, -0.84], lHand: [-0.3, 1.0, 0.38], lGrip: 0, lMouth: 0, ins: 0, insW: 0, sHold: 0, edge: [0, -1, 0.15], wScale: 1, pelvisH: 0.9, lean: 0.34, twist: -0.25, side: 0, rFoot: [0.36, 0, 0.42], lFoot: [-0.36, 0, -0.36], ease: 'out' },
      { t: 0.22, pos: [-2.9, 1.9, 4.0], yaw: 'face', rHand: [0.4, 2.2, -0.3], blade: [0.2, 0.9, -0.4], lHand: [-0.7, 1.9, -0.2], pelvisH: 1.45, lean: -0.08, twist: -0.35, side: 0.05, rFoot: [0.16, -0.05, -0.2], lFoot: [-0.2, -0.08, -0.3], ease: 'out' },
      { t: 0.42, pos: [-4.7, 3.35, 2.5], yaw: 'face', rHand: [0.4, 2.66, -0.13], blade: [0.22, 0.89, -0.4], lHand: [-0.92, 2.2, -0.26], twist: -0.5, lean: -0.06, side: 0.07, pelvisH: 1.4, lFoot: [-0.36, 0.37, -0.45], rFoot: [0.19, 0.02, 0.31], ease: 'out' },
      { t: 0.56, pos: [-5.25, 3.68, 1.85], yaw: 'face', rHand: [0.2, 2.75, -0.45], blade: [-0.1, 0.75, -0.66], lHand: [-0.95, 2.1, -0.1], twist: -0.88, lean: -0.16, lFoot: [-0.4, 0.5, -0.3], rFoot: [0.25, 0.25, 0.4], ease: 'soft' },
      { t: 0.66, pos: [-5.0, 3.36, 1.0], yaw: 'face', rHand: [0.66, 1.28, 0.48], blade: [0.94, -0.28, 0.25], lHand: [-0.75, 1.7, -0.4], twist: 0.62, lean: 0.22, lFoot: [-0.3, 0.3, -0.6], rFoot: [0.25, 0.3, 0.35], ease: 'in' },
      { t: 0.8, pos: [-4.15, 3.08, 0.25], yaw: 'face', rHand: [0.45, 1.35, 0.7], blade: [-0.2, -0.6, 0.78], lHand: [-0.95, 1.95, -0.45], twist: 0.8, lean: 0.3, lFoot: [-0.22, 0.7, -0.85], rFoot: [0.14, -0.08, 0.22], ease: 'out' },
      { t: 1.05, pos: [-3.6, 3.3, -0.12], yaw: 'face', rHand: [0.25, 1.7, 0.74], blade: [-0.34, -0.48, 0.8], lHand: [-0.85, 2.15, -0.3], twist: -0.1, lean: 0.08, lFoot: [-0.3, 0.55, -0.7], rFoot: [0.16, -0.04, 0.26], ease: 'soft' },
      { t: 1.3, pos: [-3.5, 3.5, -0.3], yaw: 'face', rHand: [0.53, 1.64, 0.45], blade: [0.57, 0.06, 0.82], lHand: [-0.92, 2.2, -0.26], twist: 0.1, lean: -0.06, lFoot: [-0.36, 0.37, -0.45], rFoot: [0.19, 0.02, 0.31], ease: 'soft' },
    ],
  },
  // 第二段：十字 · 交映 —— 往后上方浮起收势，0.46 秒大斩，第二道弧形剑气朝另一边偏着落下；人也跟着朝镜头滑回来
  s2: {
    dur: 1.15, stage: '十字 · 交映', trail: [[0.36, 0.62]], keepOut: 0, cancel: 0.9, ghost: [[0.14, 0.92]],
    events: [{ t: 0, type: 'aerialFrame', stage: 2 }, { t: 0.85, type: 'stage' }],
    keys: [
      { t: 0.2, pos: [-4.0, 3.55, -0.85], yaw: 'face', rHand: [0.4, 2.66, -0.13], blade: [0.1, 0.88, -0.47], lHand: [-0.92, 2.2, -0.26], lGrip: 0, lMouth: 0, ins: 0, insW: 0, sHold: 0, edge: [0, -1, 0.15], wScale: 1, twist: -0.54, lean: -0.06, side: 0.07, pelvisH: 1.4, lFoot: [-0.36, 0.37, -0.45], rFoot: [0.19, 0.02, 0.31], ease: 'out' },
      { t: 0.34, pos: [-4.45, 3.78, -1.3], yaw: 'face', rHand: [0.25, 2.8, -0.4], blade: [-0.15, 0.72, -0.68], lHand: [-0.95, 2.1, -0.1], twist: -0.92, lean: -0.16, lFoot: [-0.4, 0.5, -0.3], rFoot: [0.25, 0.25, 0.4], ease: 'soft' },
      { t: 0.44, pos: [-4.4, 3.6, -0.8], yaw: 'face', rHand: [0.66, 1.28, 0.48], blade: [0.94, -0.3, 0.15], lHand: [-0.75, 1.7, -0.4], twist: 0.66, lean: 0.24, lFoot: [-0.3, 0.3, -0.6], rFoot: [0.25, 0.3, 0.35], ease: 'in' },
      { t: 0.6, pos: [-4.1, 3.4, 0.4], yaw: 'face', rHand: [0.3, 1.4, 0.75], blade: [-0.35, -0.6, 0.7], lHand: [-0.95, 1.95, -0.45], twist: 0.82, lean: 0.32, lFoot: [-0.22, 0.7, -0.85], rFoot: [0.14, -0.08, 0.22], ease: 'out' },
      { t: 0.85, pos: [-3.95, 3.6, 1.3], yaw: 'face', rHand: [0.2, 1.57, 0.81], blade: [-0.5, -0.5, 0.72], lHand: [-0.88, 2.15, -0.3], twist: -0.2, lean: 0.08, lFoot: [-0.3, 0.55, -0.7], rFoot: [0.16, -0.04, 0.26], ease: 'soft' },
      { t: 1.15, pos: [-4.05, 3.85, 1.5], yaw: 'face', rHand: [0.56, 1.85, 0.27], blade: [0.83, 0.2, 0.5], lHand: [-0.92, 2.2, -0.26], twist: 0.08, lean: -0.06, lFoot: [-0.36, 0.37, -0.45], rFoot: [0.19, 0.02, 0.31], ease: 'soft' },
    ],
  },
  // 第三段：高空 · 双环化花 —— 升得更高，镰刀平伸、整个人在空中回旋两圈，同时绕着糰子滑过一段弧（像华尔兹）。
  // 每转完一圈甩出一道圆环剑气，落到糰子脚下成为一个圆；两个圆随后自己变成五瓣花纹（外圈大花瓣、内圈小花瓣）
  s3: {
    dur: 1.8, stage: '高空 · 双环化花', trail: [[0.36, 1.26]], keepOut: 0, cancel: 1.62, ghost: [[0.3, 1.5]],
    events: [{ t: 0, type: 'aerialFrame', stage: 3 }, { t: 0.8, type: 'qiRing', k: 1 }, { t: 1.22, type: 'qiRing', k: 2 }, { t: 1.55, type: 'stage' }],
    keys: [
      { t: 0.22, pos: orbit(156, 4.6, 5.65), yawF: -50, rHand: [0.5, 1.8, -0.4], blade: [0.8, -0.05, -0.6], lHand: [-0.8, 2.0, 0.1], lGrip: 0, lMouth: 0, ins: 0, insW: 0, sHold: 0, edge: [0, -1, 0.15], wScale: 1, twist: -0.7, lean: -0.04, side: 0.05, pelvisH: 1.4, lFoot: [-0.36, 0.37, -0.45], rFoot: [0.19, 0.02, 0.31], ease: 'out' },
      { t: 0.38, pos: orbit(151, 4.85, 5.95), yawF: 0, rHand: [0.85, 1.55, 0.1], blade: [0.98, -0.18, 0.05], lHand: [-0.85, 1.75, -0.1], twist: 0.15, lean: 0.12, lFoot: [-0.2, 0.62, -0.8], rFoot: [0.15, -0.05, 0.2], ease: 'in' },
      { t: 0.52, pos: orbit(146, 4.9, 6.05), yawF: 120, ease: 'lin' },
      { t: 0.66, pos: orbit(141, 4.92, 6.1), yawF: 240, ease: 'lin' },
      { t: 0.8, pos: orbit(136, 4.92, 6.12), yawF: 360, ease: 'lin' },
      { t: 0.94, pos: orbit(131, 4.92, 6.14), yawF: 480, ease: 'lin' },
      { t: 1.08, pos: orbit(127, 4.92, 6.15), yawF: 600, ease: 'lin' },
      { t: 1.22, pos: orbit(123, 4.92, 6.12), yawF: 720, ease: 'lin' },
      { t: 1.45, pos: orbit(120, 4.9, 6.02), yawF: 745, rHand: [0.55, 1.6, 0.55], blade: [0.6, -0.45, 0.66], lHand: [-0.85, 2.0, -0.3], twist: 0.45, lean: 0.2, lFoot: [-0.3, 0.5, -0.65], rFoot: [0.16, -0.04, 0.26], ease: 'out' },
      { t: 1.8, pos: orbit(118, 4.9, 5.88), yawF: 720, rHand: [0.54, 1.87, 0.42], blade: [0.65, -0.42, 0.63], lHand: [-0.92, 2.2, -0.26], twist: 0.07, lean: -0.06, lFoot: [-0.36, 0.37, -0.45], rFoot: [0.19, 0.02, 0.31], ease: 'soft' },
    ],
  },
  // 第四段：收镰 · 千瓣初绽 —— 镰刀收起，顺着回旋的弧线俯冲、单膝落地、手掌拍地；地上的花被震开、长成一朵层层叠叠的玫瑰，约 1 秒后引爆
  s4: {
    dur: 1.75, stage: '收镰 · 千瓣初绽', trail: [], keepOut: 0, floor: true, ghost: [[0.3, 0.62]],
    events: [{ t: 0, type: 'aerialFrame', stage: 4 }, { t: 0.62, type: 'roseSlam' }, { t: 0.95, type: 'stage' }],
    keys: [
      { t: 0.14, pos: orbit(117, 4.95, 6.08), yaw: 'face', rHand: [0.67, 1.87, -0.14], blade: [0.91, 0.2, -0.34], lHand: [-0.28, 1.37, 0.29], lGrip: 0, lMouth: 0, ins: 0, insW: 0, sHold: 0, edge: [0, -1, 0.15], twist: -0.26, lean: -0.06, side: 0.07, wScale: 0.5, pelvisH: 1.32, lFoot: [-0.3, 0.55, -0.2], rFoot: [0.25, 0.5, 0.25], ease: 'out' },
      { t: 0.3, pos: orbit(119, 5.05, 6.22), yaw: 'face', rHand: [-0.2, 1.45, 0.3], blade: [0.9, 0.06, -0.43], lHand: [-0.35, 1.4, 0.3], twist: -0.45, lean: 0.2, wScale: 0.015, pelvisH: 1.2, lFoot: [-0.3, 0.7, -0.1], rFoot: [0.25, 0.65, 0.3], ease: 'soft' },
      { t: 0.62, pos: orbit(134, 4.75, 0), yaw: 'face', rHand: [0.55, 1.0, 0.35], blade: [0.7, 0.06, 0.72], lHand: [-0.32, 0.08, 0.78], twist: 0.15, lean: 0.55, side: 0, wScale: 0.015, pelvisH: 0.7, rFoot: [0.42, 0, 0.55], lFoot: [-0.3, 0, -0.62], ease: 'in' },
      { t: 0.74, pos: orbit(134, 4.75, 0), yaw: 'face', lHand: [-0.34, 0.05, 0.8], pelvisH: 0.62, lean: 0.62, ease: 'out' },
      { t: 1.1, pos: orbit(134, 4.75, 0), yaw: 'face', pelvisH: 0.66, lean: 0.55, ease: 'soft' },
      { t: 1.45, pos: orbit(133, 4.85, 0), yaw: 'face', rHand: [0.41, 1.28, 0.31], lHand: [-0.4, 1.25, 0.3], pelvisH: 1.18, lean: 0.05, twist: 0, rFoot: [0.3, 0, 0.3], lFoot: [-0.3, 0, -0.3], ease: 'soft' },
      { t: 1.75, idle: 'scythe', y: 0, wScale: 0.015 },
    ],
  },

  /* ============ 蔷薇之息满：长按 J —— 镰刀变回太刀，拔刀斩 ============ */
  iai: {
    dur: 5.05, keepOut: 2.8, stance: 'sheathed', trail: [[1.02, 1.3]], ghost: [[1.0, 1.28]],
    events: [
      { t: 0.04, type: 'iaiStart' }, { t: 0.3, type: 'morph', to: 'blade' }, { t: 0.62, type: 'iaiSheathed' }, { t: 0.66, type: 'iaiCharge' },
      { t: 1.08, type: 'iaiSlash', dmg: 168880, power: 1.6 }, { t: 2.3, type: 'sheathStart' }, { t: 3.4, type: 'click', dmg: 108880 },
    ],
    keys: [
      { t: 0.14, yaw: 'face', rHand: [0.3, 1.85, 0.45], blade: [0.1, 1, 0.15], edge: [0, -0.2, 1], lGrip: 0, lHand: [-0.4, 1.35, 0.35], pelvisH: 1.4, lean: 0.02, twist: 0.05, side: 0, wScale: 1.15, insW: 0, ins: 0, sHold: 0, lMouth: 0, ease: 'out' },
      { t: 0.3, wScale: 0.12, rHand: [0.3, 1.8, 0.45], sHold: 1, sMouth: [-0.32, 1.32, 0.32], sDir: [-0.5, -0.3, -0.81], lMouth: 1, ease: 'in2' },
      { t: 0.31, wScale: 1, lOff: -SWORD.lGrip },
      { t: 0.45, insW: 1, ins: 0, edge: [0, 1, 0], ease: 'soft' },
      { t: 0.62, ins: BL, ease: 'in' },
      { t: 0.86, pelvisH: 0.98, lean: 0.42, twist: 0.35, side: -0.04, sMouth: [-0.28, 1.05, 0.45], sDir: [-0.42, -0.2, -0.88], rFoot: [0.5, 0, 0.62], lFoot: [-0.46, 0, -0.56], ease: 'soft' },
      { t: 0.99, pelvisH: 0.96, lean: 0.44 },
      { t: 1.02, ins: 0, ease: 'in2' },
      { t: 1.08, insW: 0, rHand: [0.15, 1.38, 1.02], blade: [-0.15, 0.0, 1], twist: 0.0, ease: 'lin' },
      { t: 1.14, rHand: [0.85, 1.42, 0.62], blade: [1, 0.02, 0.3], twist: -0.55, lMouth: 0.4, ease: 'lin' },
      { t: 1.3, rHand: [1.0, 1.44, -0.1], blade: [0.7, 0.05, -0.7], twist: -1.0, pelvisH: 0.95, lMouth: 0, lHand: [-0.55, 1.25, 0.3], sHold: 0.4, ease: 'out' },
      { t: 2.0, rHand: [0.98, 1.4, -0.08], blade: [0.72, -0.2, -0.66], pelvisH: 1.0, ease: 'soft' },
      { t: 2.3, pelvisH: 1.42, lean: 0.06, twist: 0.12, side: 0, rHand: [1.05, 1.95, 0.85], blade: [-0.93, -0.15, -0.33], edge: [0, 1, 0], sHold: 1, sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], lMouth: 1, rFoot: [0.3, 0, 0.3], lFoot: [-0.3, 0, -0.25], ease: 'io' },
      { t: 2.55, insW: 1, ins: 0, ease: 'soft' },
      { t: 2.95, ins: BL * 0.42, ease: 'soft' },
      { t: 3.4, ins: BL, ease: 'in' },
      { t: 3.8, sHold: 0, ease: 'soft' },
      { t: 4.3, lean: 0.2, pelvisH: 1.44, ease: 'soft' },
      { t: 5.05, idle: 'sheathed' },
    ],
  },

  /* ============ 登场「蔷薇·断界」：已经斩完 —— 背对敌人，甩刀，缓缓收刀；刀镡合上的一刻敌人才受到伤害 ============ */
  entrance: {
    dur: 3.4, keepOut: 0, stance: 'sheathed',
    events: [{ t: 0.56, type: 'flick' }, { t: 1.05, type: 'sheathStart' }, { t: 2.65, type: 'entClick' }],
    keys: [
      { t: 0.01, pelvisH: 1.02, lean: 0.3, twist: -0.35, side: 0.03, rHand: [0.95, 1.2, 0.3], blade: [0.82, -0.42, 0.38], edge: [0, -0.5, 1], lGrip: 0, lHand: [-0.45, 1.25, -0.25], lOff: -SWORD.lGrip, sHold: 0, insW: 0, ins: 0, lMouth: 0, wScale: 1, rFoot: [0.55, 0, 0.5], lFoot: [-0.5, 0, -0.55] },
      { t: 0.45, pelvisH: 1.12, lean: 0.22, rHand: [0.98, 1.3, 0.3], ease: 'soft' },
      { t: 0.56, rHand: [0.85, 1.05, 0.55], blade: [0.55, -0.75, 0.4], ease: 'snap' },
      { t: 0.92, rHand: [0.86, 1.08, 0.52] },
      { t: 1.32, pelvisH: 1.4, lean: 0.06, twist: 0.12, side: 0, rHand: [1.05, 1.95, 0.85], blade: [-0.93, -0.15, -0.33], edge: [0, 1, 0], sHold: 1, sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], lMouth: 1, rFoot: [0.3, 0, 0.3], lFoot: [-0.3, 0, -0.25], ease: 'io' },
      { t: 1.52, insW: 1, ins: 0, ease: 'soft' },
      { t: 2.2, ins: BL * 0.55, ease: 'soft' },
      { t: 2.65, ins: BL, ease: 'in' },
      { t: 3.0, sHold: 0, ease: 'soft' },
      { t: 3.4, idle: 'sheathed' },
    ],
  },

  /* ================= 氮素术士（氧化还原） ================= */
  w1: {
    dur: 0.52, cancel: 0.26, stance: 'witch',
    events: [{ t: 0.17, type: 'bolt', n: 1 }],
    keys: [
      { t: 0.1, yaw: 'face', rHand: [0.55, 1.8, 0.1], lHand: [-0.35, 1.3, 0.3], twist: -0.35, lean: -0.03, lGrip: 0 },
      { t: 0.18, rHand: [0.3, 1.72, 0.95], twist: 0.2, lean: 0.12, ease: 'snap' },
      { t: 0.52, idle: 'witch' },
    ],
  },
  w2: {
    dur: 0.56, cancel: 0.28, stance: 'witch',
    events: [{ t: 0.19, type: 'bolt', n: 2 }],
    keys: [
      { t: 0.1, yaw: 'face', lHand: [0.35, 1.65, 0.45], rHand: [0.45, 1.4, 0.2], twist: -0.45, lGrip: 0 },
      { t: 0.2, lHand: [-0.75, 1.55, 0.65], twist: 0.38, lean: 0.1, ease: 'snap' },
      { t: 0.56, idle: 'witch' },
    ],
  },
  w3: {
    dur: 0.82, stance: 'witch',
    events: [{ t: 0.33, type: 'bolt', n: 3 }],
    keys: [
      { t: 0.2, yaw: 'face', y: 0.3, rHand: [0.3, 2.35, 0.2], lHand: [-0.3, 2.35, 0.2], pelvisH: 1.55, lean: -0.1, lGrip: 0, rFoot: [0.16, 0.1, 0.1], lFoot: [-0.16, 0.2, -0.06] },
      { t: 0.34, y: 0, rHand: [0.25, 1.68, 0.92], lHand: [-0.25, 1.68, 0.92], lean: 0.16, pelvisH: 1.42, rFoot: [0.2, 0, 0.18], lFoot: [-0.2, 0, -0.12], ease: 'snap' },
      { t: 0.82, idle: 'witch' },
    ],
  },
  // 氮素术士 Q「全还原」：双手托起原子（先挂上高价态），收到胸前，再向前推出电子流
  wQ: {
    dur: 2.1, stance: 'witch',
    events: [{ t: 0.05, type: 'oxCharge' }, { t: 0.55, type: 'oxAll' }, { t: 1.05, type: 'reduceAll' }],
    keys: [
      { t: 0.3, yaw: 'face', rHand: [0.38, 2.6, 0.15], lHand: [-0.38, 2.6, 0.15], pelvisH: 1.56, lean: -0.14, twist: 0, lGrip: 0 },
      { t: 0.56, rHand: [0.62, 2.7, 0.35], lHand: [-0.62, 2.7, 0.35], lean: -0.18, ease: 'snap' },
      { t: 0.92, rHand: [0.22, 1.75, 0.2], lHand: [-0.22, 1.75, 0.2], pelvisH: 1.44, lean: -0.08, twist: -0.12, ease: 'soft' },
      { t: 1.06, rHand: [0.4, 1.45, 0.98], lHand: [-0.4, 1.45, 0.98], lean: 0.26, pelvisH: 1.3, twist: 0, rFoot: [0.2, 0, 0.32], lFoot: [-0.2, 0, -0.22], ease: 'snap' },
      { t: 1.5, rHand: [0.42, 1.5, 0.9], lHand: [-0.42, 1.5, 0.9], lean: 0.2, pelvisH: 1.34 },
      { t: 2.1, idle: 'witch' },
    ],
  },
  /* 氮素术士 E「电子过载」：召唤巨型氮原子 → 跳上去坐在原子核上 */
  aSummon: {
    dur: 1.35, stance: 'throne',
    events: [{ t: 0.04, type: 'atomSummon' }, { t: 0.9, type: 'atomSit' }],
    keys: [
      { t: 0.2, yaw: 'face', pelvisH: 1.14, lean: 0.24, twist: 0, side: 0, rHand: [0.5, 1.25, 0.75], lHand: [-0.5, 1.25, 0.75], lGrip: 0, rFoot: [0.24, 0, 0.18], lFoot: [-0.24, 0, -0.12] },
      { t: 0.38, pelvisH: 1.08, lean: -0.06, rHand: [0.78, 2.25, 0.85], lHand: [-0.78, 2.25, 0.85], ease: 'out' },
      { t: 0.56, rel: [0, 0, 0.3], y: 1.2, pelvisH: 1.4, lean: -0.1, rHand: [0.62, 2.15, 0.25], lHand: [-0.62, 2.15, 0.25], rFoot: [0.2, -0.05, 0.1], lFoot: [-0.2, 0.28, 0.25], ease: 'out' },
      { t: 0.75, rel: [0, 0, 0.82], y: 2.6, pelvisH: 1.08, lean: 0.04, rHand: [0.85, 1.75, 0.15], lHand: [-0.85, 1.75, 0.15], rFoot: [0.22, 0.22, 0.52], lFoot: [-0.2, 0.32, 0.46], ease: 'out' },
      { t: 0.92, rel: [0, 0, THRONE.fwd], y: SY - 0.04, pelvisH: 0.84, lean: -0.02, twist: 0.12, rHand: [0.6, 1.3, 0.35], lHand: [-0.42, 1.05, 0.55], rFoot: [0.24, 0, 0.7], lFoot: [-0.06, 0.24, 0.66], ease: 'in' },
      { t: 1.06, y: SY - 0.09, pelvisH: 0.82, lean: 0.04, ease: 'out' },
      { t: 1.35, idle: 'throne', y: SY, ease: 'soft' },
    ],
  },
  // 坐着的普攻：和 w1–w3 一样的出手（同样的 bolt 事件与取消窗口），手的高度按坐姿放低
  aw1: {
    dur: 0.52, cancel: 0.26, stance: 'throne',
    events: [{ t: 0.17, type: 'bolt', n: 1 }],
    keys: [
      { t: 0.1, yaw: 'face', rHand: [0.62, 1.55, 0.05], lHand: [-0.3, 1.0, 0.6], twist: -0.3, lean: -0.12 },
      { t: 0.18, rHand: [0.3, 1.32, 1.0], twist: 0.22, lean: 0.04, ease: 'snap' },
      { t: 0.52, idle: 'throne' },
    ],
  },
  aw2: {
    dur: 0.56, cancel: 0.28, stance: 'throne',
    events: [{ t: 0.19, type: 'bolt', n: 2 }],
    keys: [
      { t: 0.1, yaw: 'face', lHand: [0.3, 1.35, 0.45], rHand: [0.5, 1.15, 0.3], twist: -0.42 },
      { t: 0.2, lHand: [-0.78, 1.25, 0.72], twist: 0.36, lean: 0.02, ease: 'snap' },
      { t: 0.56, idle: 'throne' },
    ],
  },
  aw3: {
    dur: 0.82, stance: 'throne',
    events: [{ t: 0.33, type: 'bolt', n: 3 }],
    keys: [
      { t: 0.2, yaw: 'face', y: SY + 0.22, rHand: [0.32, 2.05, 0.2], lHand: [-0.32, 2.05, 0.2], pelvisH: 0.9, lean: -0.18 },
      { t: 0.34, y: SY, rHand: [0.26, 1.35, 1.0], lHand: [-0.26, 1.35, 1.0], lean: 0.12, pelvisH: 0.84, ease: 'snap' },
      { t: 0.82, idle: 'throne', y: SY },
    ],
  },
  // 原子核临界：站上核顶 → 向后跃开、把原子拽到头顶 → 落地后仰蓄力 → 双手把它砸向糰子
  aThrow: {
    dur: 2.6, stance: 'witch', floor: true,
    events: [{ t: 0.02, type: 'atomCrit' }, { t: 0.44, type: 'atomLift' }, { t: 1.02, type: 'atomThrow' }],
    keys: [
      { t: 0.22, yaw: 'face', y: SY + 0.72, pelvisH: 1.22, lean: 0.12, twist: 0, side: 0, rHand: [0.6, 1.6, 0.3], lHand: [-0.6, 1.6, 0.3], rFoot: [0.18, 0, 0.12], lFoot: [-0.18, 0, -0.1], ease: 'out' },
      { t: 0.38, pelvisH: 1.02, lean: 0.3, rHand: [0.42, 1.3, 0.62], lHand: [-0.42, 1.3, 0.62], ease: 'in' },
      { t: 0.6, rel: [0, 0, -1.7], y: 3.9, pelvisH: 1.36, lean: -0.26, rHand: [0.72, 2.45, 0.42], lHand: [-0.72, 2.45, 0.42], rFoot: [0.2, 0.26, -0.2], lFoot: [-0.2, 0.42, 0.12], ease: 'out' },
      { t: 0.84, rel: [0, 0, -2.6], y: 0, pelvisH: 1.2, lean: -0.06, rHand: [0.36, 2.78, 0.2], lHand: [-0.36, 2.78, 0.2], rFoot: [0.28, 0, 0.35], lFoot: [-0.3, 0, -0.42], ease: 'in' },
      { t: 0.98, pelvisH: 1.14, lean: -0.3, twist: 0.08, rHand: [0.3, 2.85, -0.38], lHand: [-0.3, 2.85, -0.38], ease: 'out' },
      { t: 1.08, pelvisH: 1.2, lean: 0.44, twist: 0, rHand: [0.3, 1.9, 1.15], lHand: [-0.3, 1.9, 1.15], rFoot: [0.28, 0, 0.58], lFoot: [-0.3, 0, -0.5], ease: 'snap' },
      { t: 1.6, pelvisH: 1.3, lean: 0.3, rHand: [0.36, 1.78, 1.0], lHand: [-0.36, 1.78, 1.0] },
      { t: 2.6, idle: 'witch', y: 0, ease: 'soft' },
    ],
  },
  wIn: {
    dur: 0.7, stance: 'witch',
    keys: [
      { t: 0.01, y: 0.6, yawF: -300, pelvisH: 1.5, rHand: [0.6, 1.9, 0.2], lHand: [-0.6, 1.9, 0.2], lGrip: 0 },
      { t: 0.42, y: 0, yawF: 0, rHand: [0.5, 1.5, 0.35], lHand: [-0.4, 1.25, 0.2], pelvisH: 1.4, ease: 'out' },
      { t: 0.7, idle: 'witch' },
    ],
  },
};

/** 庭园时间到：左手两指点在太阳穴、拂过额角，蔷薇从指间放出、在敌人四周长成穹顶牢笼 → 牢笼出刺 → 收束。返回当前架势 */
export function cageSpec(stance) {
  return {
    dur: 4.65, keepOut: 4.4, stance,
    events: [{ t: 1.22, type: 'roseRelease' }, { t: 2.96, type: 'cageStrike' }, { t: 4.04, type: 'cageFinal' }],
    keys: [
      { t: 0.32, yawF: -20, y: 0, lGrip: 0, lMouth: 0, insW: 0, ins: 0, sHold: 0, wScale: 1, pelvisH: 1.41, side: -0.06, lean: -0.04, twist: -0.19, lHand: [-0.46, 1.87, 0.32], rHand: [0.57, 1.31, -0.12], blade: [0.64, -0.24, -0.73], edge: [0, 1, 0], ease: 'soft' },
      { t: 0.8, lHand: [-0.19, 2.86, 0.23], y: 0.09, side: 0.03, twist: -0.12, ease: 'soft' },
      { t: 1.22, lHand: [-0.32, 2.91, -0.09], yawF: -9, y: 0.26, lFoot: [-0.22, 0.18, -0.39], rFoot: [0.17, 0.04, 0.12], ease: 'soft' },
      { t: 1.78, lHand: [-0.91, 2.58, -0.16], rHand: [0.66, 1.54, 0.07], blade: [0.79, 0.12, -0.6], yawF: 8, y: 0.63, pelvisH: 1.44, side: 0.08, lFoot: [-0.34, 0.34, -0.49], ease: 'soft' },
      { t: 2.48, lHand: [-1.12, 2.25, 0.13], y: 0.82, yawF: 26, twist: 0.24, rHand: [0.77, 1.69, 0.12], rFoot: [0.14, 0, 0.3], lFoot: [-0.29, 0.42, -0.52], ease: 'soft' },
      { t: 2.96, lHand: [-0.67, 2.18, 0.57], y: 0.76, yawF: 18, lean: 0.07, rHand: [0.67, 1.82, -0.12], ease: 'soft' },
      { t: 3.59, lHand: [-0.36, 1.99, 0.56], rHand: [0.46, 2.13, 0.06], blade: [0.3, 0.79, -0.53], y: 0.51, side: -0.03, twist: 0.12, ease: 'soft' },
      { t: 4.04, y: 0.18, yawF: 2, rHand: [0.49, 1.58, 0.49], blade: [0.65, 0.03, 0.76], lHand: [-0.72, 1.85, -0.11], pelvisH: 1.35, rFoot: [0.29, 0, 0.37], lFoot: [-0.31, 0.08, -0.37], ease: 'soft' },
      { t: 4.29, y: 0, pelvisH: 1.24, lean: 0.11, lFoot: [-0.31, 0, -0.37], ease: 'soft' },
      { t: 4.65, idle: stance, yaw: 'face', y: 0, ease: 'soft' },
    ],
  };
}

/** 终结技结束时回到当前架势（附魔中回到蔷薇刃架势） */
export function ultSpec(stance) {
  const s = JSON.parse(JSON.stringify(ACTIONS.ult));
  s.keys[s.keys.length - 1].idle = stance;
  s.stance = stance;
  return s;
}

/** 回原位：距离近就后撤两步，远就后跳 */
export function retreatSpec(from, home, stance) {
  const far = from.distanceTo(home) > 2.6;
  const s = JSON.parse(JSON.stringify(far ? ACTIONS.retreat : ACTIONS.backstep));
  for (const k of s.keys) {
    if (k.mid) {
      const m = from.clone().lerp(home, k.mid);
      m.y = far ? 0.9 : 0;
      k.pos = m.toArray();
      delete k.mid;
    }
    if (k.idle === null) k.idle = stance;
  }
  return s;
}
