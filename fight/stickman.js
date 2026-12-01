/*
 * stickman.js — 全身漆黑的火柴人剑士 + 太刀与刀鞘
 *
 * 动作用关键帧描述：根（脚底中心）的世界位置与朝向、躯干弯曲，
 * 以及“根坐标系”里的右手位置 / 刀身方向 / 左手 / 双脚位置。
 * 手臂和腿用两骨 IK 求解，所以只需关心刀在哪里、指向哪里。
 * 作者坐标 [右, 上, 前]；内部转成 three.js 局部坐标 (x=右, y=上, z=后)。
 */
import * as THREE from 'three';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const DEG = Math.PI / 180;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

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
const NUM = ['yaw', 'pelvisH', 'lean', 'twist', 'side', 'lGrip', 'lMouth', 'ins', 'insW', 'sHold'];

/* ---------- 站姿模板 ---------- */
const T = {
  guard: { pelvisH: 1.36, lean: 0.12, twist: 0.3, side: 0, rHand: [0.22, 1.5, 0.6], blade: [0.05, 0.55, 1], edge: [0, -1, 0.55], lGrip: 1, lHand: [-0.3, 1.3, 0.4], lMouth: 0, rFoot: [0.3, 0, 0.42], lFoot: [-0.34, 0, -0.36], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: 0, insW: 0 },
  eguard: { pelvisH: 1.26, lean: 0.2, twist: -0.25, side: 0.04, rHand: [0.55, 1.18, 0.38], blade: [0.5, -0.5, 0.7], edge: [0.4, 0.6, 0.1], lGrip: 0, lHand: [-0.5, 1.35, 0.35], lMouth: 0, rFoot: [0.36, 0, 0.4], lFoot: [-0.38, 0, -0.42], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: 0, insW: 0 },
  sheathed: { pelvisH: 1.5, lean: 0.05, twist: 0.08, side: 0, rHand: [0.1, 1.4, 0.3], blade: [-0.3, -0.4, -0.85], edge: [0, 1, 0], lGrip: 0, lHand: [-0.3, 1.3, 0.3], lMouth: 1, rFoot: [0.24, 0, 0.2], lFoot: [-0.26, 0, -0.14], sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], sHold: 0, ins: SWORD.blade, insW: 1 },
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
      if (k.yaw === 'face') b.yaw = unwrap(faceYaw(b.root, ctx.target), prev.yaw);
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
      fragmentShader: 'uniform float uGlow, uTime; varying vec2 vUv; void main(){ float f = pow(vUv.y, 2.0) * (0.75 + 0.25 * sin(vUv.x * 40.0 - uTime * 9.0)); gl_FragColor = vec4(vec3(2.6, 0.45, 0.8) * f * uGlow, 1.0); }',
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
  setWeapon(sword, sheath) {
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
    Object.assign(out, template(this.stance));
    out.root.copy(this.pose.root);
    out.yaw = this.pose.yaw;
    const b = Math.sin(clock * 2.1);
    out.pelvisH += 0.018 * b;
    out.lean += 0.012 * b;
    out.rHand.y += 0.02 * Math.sin(clock * 2.1 + 0.6);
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
  solve(p, J = this.J) {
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
    if (p.lGrip > 0.001) lT.lerp(J.hR.clone().addScaledVector(J.blade, -SWORD.lGrip), clamp(p.lGrip, 0, 1));
    if (p.lMouth > 0.001) lT.lerp(J.mouth.clone().addScaledVector(J.sDir, 0.05), clamp(p.lMouth, 0, 1));
    ik(J.shL, lT, DIM.upper, DIM.fore, dirW(new V3(-0.75, -0.45, 0.25), new V3()), J.elL, J.hL);

    // 腿
    const fL = toW(p.lFoot, new V3()).add(v.set(0, 0.07, 0));
    const fR = toW(p.rFoot, new V3()).add(v.set(0, 0.07, 0));
    ik(J.hipL, fL, DIM.thigh, DIM.shin, dirW(new V3(-0.18, 0.1, -1), new V3()), J.knL, J.anL);
    ik(J.hipR, fR, DIM.thigh, DIM.shin, dirW(new V3(0.18, 0.1, -1), new V3()), J.knR, J.anR);
    J.toeL.copy(J.anL).add(dirW(new V3(-0.05, -0.05, -0.24), v));
    J.toeR.copy(J.anR).add(dirW(new V3(0.05, -0.05, -0.24), v));
    J.tip.copy(J.hR).addScaledVector(J.blade, SWORD.grip + SWORD.blade).addScaledVector(this.edge || J.edge, -SWORD.tipBack);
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
    this.solve(this.pose);
    this.applyMeshes(dt);
    return events;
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

    // 刃口方向：挥动时跟随速度（刃口在前），静止时用关键帧给定的方向
    const tip = J.tip;
    let w = 0;
    const auto = new V3();
    if (this.prevTip && dt > 0) {
      auto.subVectors(tip, this.prevTip).divideScalar(dt);
      auto.addScaledVector(J.blade, -auto.dot(J.blade));
      w = clamp(auto.length() / 7 - 0.15, 0, 1) * (1 - clamp(J.insW, 0, 1));
      auto.normalize();
    }
    this.prevTip = (this.prevTip || new V3()).copy(tip);
    const want = J.insW > 0.5 ? J.sUp.clone() : J.edge.clone();
    want.lerp(auto, w);
    want.addScaledVector(J.blade, -want.dot(J.blade));
    if (want.lengthSq() < 1e-6) want.copy(this.edge);
    want.normalize();
    this.edge.lerp(want, dt > 0 ? clamp(dt * 22, 0, 1) : 1).addScaledVector(J.blade, -this.edge.dot(J.blade)).normalize();
    const X = new V3().crossVectors(J.blade, this.edge);
    this.sword.position.copy(J.hR);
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
    out.base.copy(J.hR).addScaledVector(J.blade, SWORD.grip + SWORD.blade * 0.28);
    out.tip.copy(J.tip);
    return out;
  }
}

/* ------------------------------------------------------------------ */
/* 招式（坐标：史莱姆在原点，主角初始在 HOME，镜头在主角身后 +Z 方向）     */
/* ------------------------------------------------------------------ */
const BL = SWORD.blade;
export const ACTIONS = {
  // —— 普通三连 ——
  n1: {
    dur: 0.62, trail: [[0.08, 0.34]], cancel: 0.24, keepOut: 3.4,
    events: [{ t: 0.205, type: 'hit', dmg: 1240, power: 0.6, kind: 'n', arc: 'h' }],
    keys: [
      { t: 0.09, rel: [0, 0, 0.5], yaw: 'face', pelvisH: 1.3, lean: 0.25, twist: -0.75, rHand: [0.8, 1.72, -0.12], blade: [0.62, 0.35, -0.72], lGrip: 0, lHand: [-0.45, 1.45, 0.45], rFoot: [0.3, 0, 0.45], lFoot: [-0.3, 0, -0.4] },
      { t: 0.17, rel: [0, 0, 1.9], rHand: [0.6, 1.62, 0.72], blade: [0.6, 0.12, 1], twist: -0.25, lean: 0.32, ease: 'in2' },
      { t: 0.23, rel: [0, 0, 2.6], rHand: [-0.2, 1.55, 0.98], blade: [-0.5, 0.02, 1], twist: 0.35, rFoot: [0.3, 0, 0.72], lFoot: [-0.35, 0, -0.66], pelvisH: 1.2, ease: 'lin' },
      { t: 0.32, rHand: [-0.85, 1.42, 0.32], blade: [-1, -0.08, -0.15], twist: 0.85, lHand: [-0.6, 1.25, -0.4], ease: 'out' },
      { t: 0.62, idle: 'guard' },
    ],
  },
  n2: {
    dur: 0.72, trail: [[0.1, 0.36]], cancel: 0.27, keepOut: 3.4,
    events: [{ t: 0.235, type: 'hit', dmg: 1385, power: 0.8, kind: 'n', lift: 1, arc: 'up' }],
    keys: [
      { t: 0.1, rel: [0, 0, 0.2], yaw: 'face', rHand: [-0.62, 0.92, 0.5], blade: [-0.55, -0.6, 0.62], twist: 0.6, pelvisH: 1.12, lean: 0.36, lGrip: 0, lHand: [0.35, 1.25, 0.25] },
      { t: 0.18, rHand: [-0.12, 1.3, 0.98], blade: [-0.2, -0.05, 1], twist: 0.2, ease: 'in2' },
      { t: 0.25, rel: [0, 0.35, 0.45], rHand: [0.35, 2.1, 0.82], blade: [0.35, 0.75, 0.6], twist: -0.25, ease: 'lin' },
      { t: 0.34, rel: [0, 0.55, 0.5], rHand: [0.6, 2.7, 0.15], blade: [0.42, 1, -0.32], twist: -0.5, lFoot: [-0.3, 0.12, -0.2], rFoot: [0.3, 0.28, 0.3], ease: 'out' },
      { t: 0.52, rel: [0, 0, 0.5], pelvisH: 1.2, ease: 'in2' },
      { t: 0.72, idle: 'guard' },
    ],
  },
  n3: {
    dur: 1.05, trail: [[0.1, 0.42], [0.52, 0.68]], keepOut: 3.3,
    events: [
      { t: 0.29, type: 'hit', dmg: 1120, power: 0.6, kind: 'n', arc: 'spin' },
      { t: 0.6, type: 'hit', dmg: 2368, power: 1.3, kind: 'n', push: 1, arc: 'thrust' },
    ],
    keys: [
      { t: 0.1, rel: [0, 0, 0.1], yaw: 'face', rHand: [-0.65, 1.3, -0.1], blade: [-0.8, 0.0, -0.6], twist: 0.7, pelvisH: 1.15, lean: 0.25, lGrip: 0, lHand: [0.45, 1.3, 0.4] },
      { t: 0.17, yaw: 100, rel: [0, 0, 0.3], rHand: [0.8, 1.45, 0.25], blade: [1, 0.05, 0.15], twist: 0, lHand: [-0.6, 1.35, 0], ease: 'in2' },
      { t: 0.24, yaw: 200, rel: [0, 0, 0.5], ease: 'lin' },
      { t: 0.31, yaw: 290, rel: [0, 0, 0.7], ease: 'lin' },
      { t: 0.38, yaw: 360, rel: [0, 0, 0.8], blade: [0.8, 0.05, 0.55], rHand: [0.65, 1.45, 0.55], ease: 'out' },
      { t: 0.5, yaw: 360, rHand: [0.3, 1.5, -0.25], blade: [0.0, 0.06, 1], twist: -0.4, pelvisH: 1.28, lGrip: 0.4 },
      { t: 0.6, rel: [0, 0, 1.6], rHand: [0.08, 1.5, 1.2], blade: [0, 0, 1], twist: 0.15, pelvisH: 1.08, lGrip: 0, lHand: [-0.55, 1.4, -0.45], rFoot: [0.3, 0, 0.88], lFoot: [-0.3, 0, -0.78], ease: 'snap' },
      { t: 0.74, rel: [0, 0, 1.6] },
      { t: 1.05, idle: 'guard' },
    ],
  },

  // —— E：蔷薇刃 —— 刀竖举在身前，八方蔷薇从画面外伸来缠上刀身，刀被附魔
  ecast: {
    dur: 2.05, stance: 'eguard',
    events: [{ t: 0.1, type: 'roseIn' }, { t: 0.58, type: 'eon' }],
    keys: [
      { t: 0.28, yaw: 'face', rHand: [0.18, 1.6, 0.55], blade: [0.12, 1, 0.22], edge: [0, -0.22, 1], lGrip: 1, twist: 0.12, pelvisH: 1.4, lean: 0.03, side: 0, rFoot: [0.3, 0, 0.32], lFoot: [-0.32, 0, -0.3], ease: 'out' },
      { t: 0.5, rHand: [0.18, 1.6, 0.55] },
      { t: 0.66, rHand: [0.18, 1.72, 0.55], pelvisH: 1.44, ease: 'out' },
      { t: 1.55, rHand: [0.18, 1.68, 0.55], pelvisH: 1.42, ease: 'soft' },
      { t: 2.05, idle: 'eguard' },
    ],
  },

  // —— E 后第一段：左弧突进斩 → 右上 45° → 劈向左下 ——
  ea1: {
    dur: 1.3, trail: [[0.12, 0.5], [0.66, 0.92]], cancel: 0.92, keepOut: 2.3,
    events: [
      { t: 0.11, type: 'dash' },
      { t: 0.355, type: 'hit', dmg: 3488, power: 0.7, kind: 'e', arc: 'pass' },
      { t: 0.6, type: 'leap' },
      { t: 0.8, type: 'hit', dmg: 4652, power: 1.1, kind: 'e', arc: 'diag' },
    ],
    keys: [
      { t: 0.1, rel: [0, 0, -0.25], yaw: 'face', pelvisH: 1.05, lean: 0.45, twist: -0.5, rHand: [0.55, 1.0, -0.35], blade: [0.5, -0.25, -0.8], lGrip: 0, lHand: [-0.4, 1.1, 0.5], rFoot: [0.35, 0, 0.5], lFoot: [-0.35, 0, -0.5] },
      { t: 0.2, pos: [-2.7, 0.15, 4.5], yaw: 'path', lean: 0.55, rHand: [-0.35, 1.2, 0.55], blade: [-0.9, -0.05, 0.4], twist: 0.35, lHand: [0.45, 1.25, -0.45], ease: 'lin' },
      { t: 0.28, pos: [-3.0, 0.1, 2.6], yaw: 'path', ease: 'lin' },
      { t: 0.36, pos: [0, 0.1, 2.45], yaw: 'path', rHand: [-0.6, 1.35, 0.35], blade: [-1, 0.02, 0.2], twist: 0.6, ease: 'lin' },
      { t: 0.46, pos: [3.0, 0.3, 2.3], yaw: 'path', rHand: [-0.5, 1.5, 0.75], blade: [-0.55, 0.25, 0.8], twist: 0.3, ease: 'out' },
      { t: 0.58, pos: [3.0, 1.7, 2.0], yaw: 'face', pelvisH: 1.3, lean: 0.05, twist: 0.1, rHand: [0.15, 2.45, 0.1], blade: [0.12, 0.95, -0.3], lGrip: 1, rFoot: [0.3, 0.45, 0.32], lFoot: [-0.3, 0.2, -0.22], ease: 'out' },
      { t: 0.7, pos: [2.7, 2.5, 2.4], rHand: [0.12, 2.55, -0.08], blade: [0.12, 0.62, -0.78], lean: -0.15, ease: 'soft' },
      { t: 0.76, pos: [0.8, 1.45, 2.65], rHand: [0.0, 2.1, 0.85], blade: [-0.25, 0.25, 1], lean: 0.35, ease: 'in2' },
      { t: 0.84, pos: [-2.2, 0.0, 2.8], rHand: [-0.35, 1.0, 0.78], blade: [-0.6, -0.68, 0.45], pelvisH: 0.95, lean: 0.5, twist: 0.4, lGrip: 0, lHand: [-0.7, 1.2, -0.3], rFoot: [0.42, 0, 0.6], lFoot: [-0.52, 0, -0.5], ease: 'lin' },
      { t: 0.96, pelvisH: 0.88, ease: 'out' },
      { t: 1.3, pos: [-2.3, 0, 2.9], yaw: 'face', idle: 'eguard' },
    ],
  },

  // —— E 后第二段：镜头拉近，横向大斩 → 蔷薇缚身 → 收刀 → 蔷薇飘散 ——
  ea2: {
    dur: 4.5, trail: [[0.56, 0.86]], keepOut: 2.8, stance: 'sheathed', cine: 'finisher',
    events: [
      { t: 0.05, type: 'charge' },
      { t: 0.64, type: 'bigslash', dmg: 128840, power: 1.6, kind: 'crit' },
      { t: 1.86, type: 'sheathStart' },
      { t: 2.95, type: 'click', dmg: 86420, kind: 'crit' },
    ],
    keys: [
      { t: 0.38, pos: [-1.7, 0, 3.7], yaw: 'face', pelvisH: 1.0, lean: 0.35, twist: -0.95, side: -0.05, rHand: [0.78, 1.25, -0.45], blade: [0.86, 0.08, -0.5], edge: [0, 0, 1], lGrip: 0, lHand: [-0.25, 1.45, 0.8], rFoot: [0.55, 0, -0.28], lFoot: [-0.5, 0, 0.55] },
      { t: 0.58, rHand: [0.82, 1.22, -0.5], blade: [0.9, 0.06, -0.42], ease: 'soft' },
      { t: 0.64, rel: [0, 0, 0.5], rHand: [0.4, 1.4, 0.95], blade: [0.4, 0.02, 1], twist: -0.1, ease: 'in2' },
      { t: 0.7, rHand: [-0.6, 1.4, 0.78], blade: [-1, 0.0, 0.45], twist: 0.7, ease: 'lin' },
      { t: 0.82, rHand: [-0.85, 1.35, -0.05], blade: [-0.7, -0.05, -0.75], twist: 1.0, pelvisH: 0.95, lHand: [-0.2, 1.3, 0.6], ease: 'out' },
      { t: 1.55, rHand: [-0.82, 1.28, -0.02], blade: [-0.72, -0.25, -0.62], ease: 'soft' },
      { t: 1.95, pelvisH: 1.42, lean: 0.06, twist: 0.12, side: 0, rHand: [1.05, 1.95, 0.85], blade: [-0.93, -0.15, -0.33], edge: [0, 1, 0], sHold: 1, sMouth: [-0.58, 1.68, 0.27], sDir: [-0.93, -0.15, -0.33], lMouth: 1, rFoot: [0.3, 0, 0.3], lFoot: [-0.3, 0, -0.25], ease: 'io' },
      { t: 2.2, insW: 1, ins: 0, ease: 'soft' },
      { t: 2.6, ins: BL * 0.42, ease: 'soft' },
      { t: 2.95, ins: BL, ease: 'in' },
      { t: 3.35, sHold: 0, ease: 'soft' },
      { t: 4.5, idle: 'sheathed' },
    ],
  },

  // —— 收刀状态下拔刀 ——
  redraw: {
    dur: 1.0, stance: 'guard',
    keys: [
      { t: 0.25, sHold: 1, insW: 1, ins: BL, pelvisH: 1.4, ease: 'soft' },
      { t: 0.5, ins: 0, rHand: [1.05, 1.95, 0.85], blade: [-0.93, -0.15, -0.33], ease: 'in2' },
      { t: 0.62, insW: 0, lMouth: 0, rHand: [0.9, 2.1, 0.5], blade: [0.3, 1, 0.3], ease: 'out' },
      { t: 0.8, sHold: 0, idle: 'guard', ease: 'soft' },
      { t: 1.0, idle: 'guard' },
    ],
  },

  // —— 回到初始位置（后跳） ——
  retreat: {
    dur: 0.62,
    keys: [
      { t: 0.12, yaw: 'face', pelvisH: 1.15, lean: 0.2 },
      { t: 0.38, mid: true, yaw: 'face', pelvisH: 1.4, lean: -0.05, rFoot: [0.3, 0.35, 0.2], lFoot: [-0.3, 0.25, -0.1] },
      { t: 0.5, home: true, yaw: 'face', pelvisH: 1.15, lean: 0.18, ease: 'in2' },
      { t: 0.62, home: true, yaw: 'face', idle: null },
    ],
  },
};

/** 后跳需要根据起点生成中间点 */
export function retreatSpec(from, home, stance) {
  const mid = from.clone().lerp(home, 0.55);
  mid.y = 0.9;
  const s = JSON.parse(JSON.stringify(ACTIONS.retreat));
  s.keys[1].pos = mid.toArray();
  delete s.keys[1].mid;
  s.keys[3].idle = stance;
  return s;
}
