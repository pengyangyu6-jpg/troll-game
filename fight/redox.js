/*
 * redox.js — 队友「氮素术士」（氧化还原）
 *   Caster        与剑士同一套火柴人骨架：深蓝身体、尖帽、长袍、长发、发光的眼睛；
 *                 身旁漂浮着一个氮原子（原子核 + 两层电子轨道：内层 2 个、外层 5 个电子），施法时移到手前。
 *   OxBolts       普攻射出的氧原子弹：炽白的核心包着一层橙红的光，沿弧线飞向目标并拖出火星。
 *   Electrons     电子转移：标着 e⁻ 的小球。氧化时从糰子身上的氮飞出去，还原时飞进来，到达的一刻价态才改变。
 *   ElectronField E「电子还原」：地面青蓝色的电子旋涡，上空悬着一颗带三条轨道的原子；
 *                 持续把领域里的小糰子吸向中心。
 */
import * as THREE from 'three';
import { Stickman } from './stickman.js';

const V3 = THREE.Vector3;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
let seed = 4242;
const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const rr = (a, b) => a + (b - a) * rnd();
const UP = new V3(0, 1, 0);
// 氧化（失电子）用暖色，还原（得电子）用冷色
export const PC_OX = ['#ff7a3d', '#ffb15c', '#ff4a2e', '#ffe0a8'];
export const PC_E = ['#5fe3ff', '#c4f6ff', '#3d8bff', '#eafcff'];

function glowTexture(inner = 0.0, ring = false) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  if (ring) {
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.42, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, 'rgba(255,255,255,1)');
    gr.addColorStop(0.62, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
  } else {
    gr.addColorStop(inner, 'rgba(255,255,255,1)');
    gr.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
  }
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/* ------------------------------------------------------------------ */
export class Caster {
  constructor(scene, ctx) {
    this.scene = scene;
    this.st = new Stickman(ctx);
    const st = this.st;
    st.bodyMat.color.set('#14213d');
    st.bodyMat.roughness = 0.3;
    st.bodyMat.metalness = 0.25;
    st.sword.visible = false;
    st.sheath.visible = false;
    st.ghostColor.set('#4f9dff');
    st.stance = 'witch';
    st.teleport(ctx.home.clone(), 0, 'witch');
    this.acc = new THREE.Group();
    scene.add(st.group, this.acc);
    this.clock = 0;
    this.cast = 0; // 原子前移（攻击时）
    this.spin = 0;
    this.spinV = 1.2;
    this.heat = 0; // 0 = 平时（蓝），>0 偏氧化（橙），<0 偏还原（青）
    this.build();
    this.visible = false;
  }
  build() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x0f1a30, roughness: 0.55, metalness: 0.1 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x1a2f58, roughness: 0.3, metalness: 0.6, emissive: new THREE.Color('#3d8bff'), emissiveIntensity: 1.6 });
    this.trimMat = trim;
    // 尖帽：帽尖向后弯
    const cone = new THREE.ConeGeometry(0.25, 0.78, 28, 10, true);
    const pa = cone.attributes.position;
    for (let i = 0; i < pa.count; i++) {
      const y = pa.getY(i) + 0.39, u = y / 0.78;
      pa.setZ(i, pa.getZ(i) + u * u * 0.32);
      pa.setY(i, pa.getY(i) - u * u * 0.06);
    }
    cone.computeVertexNormals();
    const hat = new THREE.Group();
    const top = new THREE.Mesh(cone, dark);
    top.position.y = 0.39 + 0.05;
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.55, 0.022, 40), dark);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.252, 0.256, 0.06, 32, 1, true), trim);
    band.position.y = 0.07;
    // 帽徽：一颗小原子
    const badge = new THREE.Group();
    badge.add(new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.2, 3) })));
    for (const a of [0, 1.05, -1.05]) {
      const o = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.004, 4, 32), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 1.8, 2.6) }));
      o.rotation.set(1.2, a, 0);
      badge.add(o);
    }
    badge.position.set(0, 0.08, -0.27);
    hat.add(top, brim, band, badge);
    for (const m of [top, brim]) m.castShadow = true;
    this.hat = hat;
    // 长袍下摆：参差
    const sk = new THREE.CylinderGeometry(0.17, 0.52, 0.85, 36, 4, true);
    const sp = sk.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const y = sp.getY(i);
      if (y < -0.42) {
        const a = Math.atan2(sp.getZ(i), sp.getX(i));
        sp.setY(i, y - 0.08 * (0.5 + 0.5 * Math.cos(a * 9)));
      }
    }
    sk.computeVertexNormals();
    const skirtMat = dark.clone();
    skirtMat.side = THREE.DoubleSide;
    this.skirt = new THREE.Mesh(sk, skirtMat);
    this.skirt.castShadow = true;
    const hem = new THREE.Mesh(new THREE.TorusGeometry(0.515, 0.012, 6, 60), trim);
    hem.rotation.x = Math.PI / 2;
    hem.position.y = -0.43;
    this.skirt.add(hem);
    // 长发：几缕锥形，从后脑垂到背上
    this.hair = new THREE.Group();
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x0b1222, roughness: 0.4, metalness: 0.2 });
    for (let k = 0; k < 7; k++) {
      const len = 0.75 + rr(0, 0.35);
      const g = new THREE.ConeGeometry(0.06, len, 8, 4);
      g.translate(0, -len / 2, 0);
      const m = new THREE.Mesh(g, hairMat);
      const a = ((k - 3) / 3) * 1.05;
      m.position.set(Math.sin(a) * 0.2, 0.02, Math.cos(a) * 0.16);
      m.rotation.set(0.32 + rr(-0.05, 0.08), 0, -Math.sin(a) * 0.25);
      m.userData.base = m.rotation.x;
      m.castShadow = true;
      this.hair.add(m);
    }
    // 眼睛
    const eyeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.2, 2.4, 3.4) });
    this.eyes = [0, 1].map(() => new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), eyeM));
    this.acc.add(hat, this.skirt, this.hair, ...this.eyes);
    // 氮原子：原子核 + 内层 2 个电子 + 外层 5 个电子
    const atom = new THREE.Group();
    this.nucMat = new THREE.MeshStandardMaterial({ color: 0x2f5bff, roughness: 0.25, metalness: 0.3, emissive: new THREE.Color('#4a7dff'), emissiveIntensity: 1.4 });
    const nucleus = new THREE.Mesh(new THREE.SphereGeometry(0.15, 28, 18), this.nucMat);
    atom.add(nucleus);
    this.elMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.1, 2.6, 3.2) });
    this.orbitMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.7, 1.7, 2.6), transparent: true, opacity: 0.75 });
    this.shells = [];
    for (const [r, n, rx, ry, speed] of [[0.3, 2, 0.5, 0.2, 3.4], [0.52, 5, -1.0, 0.7, 2.1]]) {
      const shell = new THREE.Group();
      shell.rotation.set(rx, ry, 0);
      shell.add(new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 6, 96), this.orbitMat));
      const es = [];
      for (let i = 0; i < n; i++) {
        const e = new THREE.Mesh(new THREE.SphereGeometry(0.045, 12, 8), this.elMat);
        shell.add(e);
        es.push(e);
      }
      atom.add(shell);
      this.shells.push({ shell, r, es, speed, ry });
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color('#3d8bff').multiplyScalar(1.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
    halo.scale.setScalar(1.6);
    atom.add(halo);
    this.halo = halo;
    atom.traverse((o) => o.isMesh && (o.castShadow = true));
    this.ring = atom;
    this.ringPos = new V3();
    this.scene.add(atom);
  }
  set visible(v) {
    this._vis = v;
    this.st.group.visible = v;
    this.acc.visible = v;
    this.ring.visible = v;
  }
  get visible() {
    return this._vis;
  }
  /** 原子中心（氧原子弹从这里射出） */
  get ringCenter() {
    return this.ring.position;
  }
  /** k：施法力度；heat：+1 氧化（橙）/ -1 还原（青） */
  pulse(k = 1, heat = 0) {
    this.cast = Math.max(this.cast, 0.55 * k);
    this.spinV = 14;
    if (heat) this.heat = heat;
  }
  update(dt) {
    this.clock += dt;
    const ev = this.st.update(dt);
    this.place(dt);
    return ev;
  }
  place(dt) {
    const J = this.st.J, P = this.st.pose;
    const f = new V3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw)), r = new V3(-f.z, 0, f.x);
    // 头部坐标系
    const up = J.head.clone().sub(J.neck).normalize();
    const back = f.clone().negate().addScaledVector(up, f.dot(up)).normalize();
    const X = new V3().crossVectors(up, back);
    const qH = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, up, back));
    this.hat.position.copy(J.head).addScaledVector(up, 0.17).addScaledVector(back, 0.03);
    this.hat.quaternion.copy(qH).multiply(new THREE.Quaternion().setFromAxisAngle(new V3(1, 0, 0), -0.12));
    this.hair.position.copy(J.head).addScaledVector(up, 0.05);
    this.hair.quaternion.copy(qH);
    const sway = Math.sin(this.clock * 2.2) * 0.05;
    this.hair.children.forEach((h, i) => (h.rotation.x = h.userData.base + sway * (0.6 + 0.1 * i) + this.cast * 0.25));
    this.eyes.forEach((e, i) => e.position.copy(J.head).addScaledVector(back, -0.235).addScaledVector(X, i ? 0.085 : -0.085).addScaledVector(up, 0.02));
    // 长袍跟随骨盆
    const sUp = J.chest.clone().sub(J.pelvis).normalize();
    const sB = back.clone().addScaledVector(sUp, -back.dot(sUp)).normalize();
    this.skirt.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3().crossVectors(sUp, sB), sUp, sB));
    this.skirt.position.copy(J.pelvis).addScaledVector(sUp, -0.3);
    // 原子：平时漂在右肩外侧上下浮动；施法时移到手前
    this.cast = Math.max(0, this.cast - dt * 1.4);
    const k = smooth(0, 0.35, this.cast);
    const idle = J.shR.clone().addScaledVector(r, 0.62).addScaledVector(UP, 0.5 + Math.sin(this.clock * 1.7) * 0.08).addScaledVector(f, -0.12);
    const front = J.chest.clone().addScaledVector(f, 1.0).addScaledVector(UP, 0.35).addScaledVector(r, 0.15);
    const want = idle.lerp(front, k);
    if (!dt || this.ringPos.lengthSq() === 0) this.ringPos.copy(want);
    else this.ringPos.lerp(want, 1 - Math.exp(-dt * 12));
    this.ring.position.copy(this.ringPos);
    this.spinV += (1.2 - this.spinV) * (1 - Math.exp(-dt * 2.2));
    this.spin += this.spinV * dt;
    this.ring.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, UP, f.clone().negate()));
    this.ring.rotateY(this.clock * 0.6);
    for (const [j, s] of this.shells.entries()) {
      s.shell.rotation.y = s.ry + this.clock * (j ? -0.4 : 0.5);
      s.es.forEach((e, i) => {
        const a = this.spin * s.speed + (i / s.es.length) * Math.PI * 2;
        e.position.set(Math.cos(a) * s.r, Math.sin(a) * s.r, 0);
      });
    }
    // 颜色：氧化时原子核发橙，还原时发青，慢慢回到蓝色
    this.heat *= Math.exp(-dt * 1.6);
    const h = this.heat;
    const base = new THREE.Color('#4a7dff');
    if (h > 0) base.lerp(new THREE.Color('#ff7a3d'), Math.min(1, h));
    else if (h < 0) base.lerp(new THREE.Color('#5fe3ff'), Math.min(1, -h));
    this.nucMat.emissive.copy(base);
    this.nucMat.emissiveIntensity = 1.4 + 1.2 * k;
    this.halo.material.color.copy(base).multiplyScalar(1.4);
    this.halo.material.opacity = 0.45 + 0.35 * k + 0.1 * Math.sin(this.clock * 5);
    this.trimMat.emissiveIntensity = 1.4 + 0.6 * Math.sin(this.clock * 3);
  }
}

/* ------------------------------------------------------------------ */
/* 电子：氧化 = 糰子身上的氮失去电子（飞出去），还原 = 得到电子（飞进来）。     */
/* 每个电子是一颗标着「e⁻」的小球，沿弧线飞、拖出青色光点，到达时才算转移完成。 */
/* ------------------------------------------------------------------ */
function electronTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  gr.addColorStop(0, 'rgba(210,250,255,1)');
  gr.addColorStop(0.42, 'rgba(95,227,255,0.85)');
  gr.addColorStop(0.62, 'rgba(61,139,255,0.35)');
  gr.addColorStop(1, 'rgba(61,139,255,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 128, 128);
  g.beginPath();
  g.arc(64, 64, 31, 0, Math.PI * 2);
  g.fillStyle = '#0b2f63';
  g.fill();
  g.lineWidth = 5;
  g.strokeStyle = '#c4f6ff';
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = 'italic 900 44px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('e', 58, 68);
  g.fillRect(70, 43, 15, 6); // 右上角的负号
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
export class Electrons {
  constructor(scene, sparks) {
    this.scene = scene;
    this.sparks = sparks;
    this.mat = new THREE.SpriteMaterial({ map: electronTexture(), transparent: true, depthWrite: false, depthTest: false });
    this.list = [];
  }
  /** from → to（to 可以是返回位置的函数：目标在动时一路追着它）；arc 弧线高度；onArrive 到达时调用 */
  send(from, to, { dur = 0.3, delay = 0, arc = 1, side = 0, size = 0.5, onArrive = null } = {}) {
    const s = new THREE.Sprite(this.mat);
    s.renderOrder = 14;
    s.visible = false;
    this.scene.add(s);
    const goal = typeof to === 'function' ? to : () => to;
    this.list.push({ s, from: from.clone(), goal, dur, delay, arc, side, size, onArrive, t: 0, prev: from.clone(), spin: rr(0, 6.28) });
  }
  get busy() {
    return this.list.length > 0;
  }
  update(dt) {
    for (const e of this.list) {
      if (e.delay > 0) {
        e.delay -= dt;
        continue;
      }
      e.s.visible = true;
      e.t += dt;
      const u = Math.min(1, e.t / e.dur), to = e.goal();
      // 弧线：中点抬高，side 往一侧偏，几颗同时飞时不会叠成一颗
      const dir = to.clone().sub(e.from), len = dir.length();
      const lat = new V3().crossVectors(dir, UP).normalize();
      const mid = e.from.clone().lerp(to, 0.5).add(new V3(0, e.arc * Math.min(1.6, 0.25 + len * 0.18), 0)).addScaledVector(lat, e.side * len * 0.22);
      const w = u * u * (3 - 2 * u) * 0.35 + u * 0.65;
      const p = e.from.clone().multiplyScalar((1 - w) * (1 - w)).addScaledVector(mid, 2 * w * (1 - w)).addScaledVector(to, w * w);
      e.s.position.copy(p);
      e.s.scale.setScalar(e.size * Math.min(1, e.t / 0.06) * (1 + 0.1 * Math.sin(e.t * 30 + e.spin)));
      if (dt > 0 && this.sparks) {
        const n = Math.ceil(dt * 120);
        for (let k = 0; k < n; k++)
          this.sparks.emit(e.prev.clone().lerp(p, rnd()).add(new V3(rr(-0.06, 0.06), rr(-0.06, 0.06), rr(-0.06, 0.06))), new V3(rr(-0.5, 0.5), rr(-0.2, 0.6), rr(-0.5, 0.5)), { color: PC_E[(rnd() * 4) | 0], i: rr(3, 4.6), size: rr(0.025, 0.05), life: rr(0.18, 0.34), drag: 3 });
      }
      e.prev.copy(p);
      if (u >= 1) {
        e.done = true;
        this.scene.remove(e.s);
        this.sparks?.burst(p, 14, { speed: [1.5, 4], colors: PC_E, i: 4.4, size: [0.03, 0.05], life: [0.15, 0.3], drag: 3 });
        e.onArrive?.(p);
      }
    }
    this.list = this.list.filter((e) => !e.done);
  }
}

/* ------------------------------------------------------------------ */
export class OxBolts {
  constructor(scene, sparks) {
    this.scene = scene;
    this.sparks = sparks;
    this.list = [];
    this.coreGeo = new THREE.SphereGeometry(0.16, 20, 14);
    this.glowGeo = new THREE.SphereGeometry(0.3, 20, 14);
    this.ringGeo = new THREE.TorusGeometry(0.27, 0.012, 6, 48);
    this.core = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.2, 1.4) });
    this.glow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff6a2e').multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.7 });
    this.ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(3, 1.5, 0.7), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.85 });
  }
  /** from → 目标 to；side 让多发沿不同弧线飞 */
  fire(from, to, { side = 0, size = 1, speed = 24, onHit = null, delay = 0 } = {}) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(this.coreGeo, this.core);
    const glow = new THREE.Mesh(this.glowGeo, this.glow);
    const ring = new THREE.Mesh(this.ringGeo, this.ringMat);
    core.renderOrder = 7;
    glow.renderOrder = 6;
    ring.renderOrder = 7;
    g.add(glow, core, ring);
    g.scale.setScalar(size);
    g.visible = false;
    this.scene.add(g);
    const dist = from.distanceTo(to);
    const dir = to.clone().sub(from).normalize();
    const lat = new V3().crossVectors(dir, UP).normalize();
    const mid = from.clone().lerp(to, 0.5).addScaledVector(lat, side * dist * 0.28).add(new V3(0, Math.abs(side) * 0.8 + 0.4, 0));
    this.list.push({ g, ring, from: from.clone(), mid, to: to.clone(), u: 0, dur: dist / speed, onHit, delay, size, prev: from.clone(), t: 0 });
  }
  update(dt) {
    for (const b of this.list) {
      if (b.delay > 0) {
        b.delay -= dt;
        continue;
      }
      b.g.visible = true;
      b.t += dt;
      b.u = Math.min(1, b.u + dt / b.dur);
      const u = b.u, p = b.from.clone().multiplyScalar((1 - u) * (1 - u)).addScaledVector(b.mid, 2 * u * (1 - u)).addScaledVector(b.to, u * u);
      const vel = p.clone().sub(b.prev);
      b.g.position.copy(p);
      b.g.scale.setScalar(b.size * (0.6 + 0.4 * Math.min(1, u * 4)) * (1 + 0.08 * Math.sin(b.t * 40)));
      b.ring.rotation.set(b.t * 9, b.t * 6, 0);
      if (dt > 0 && this.sparks) {
        const n = Math.ceil(dt * 150);
        const back = vel.clone().normalize().negate();
        for (let k = 0; k < n; k++) {
          const q = b.prev.clone().lerp(p, rnd()).add(new V3(rr(-0.15, 0.15), rr(-0.15, 0.15), rr(-0.15, 0.15)).multiplyScalar(b.size));
          this.sparks.emit(q, back.clone().multiplyScalar(rr(1, 4)).add(new V3(rr(-0.6, 0.6), rr(-0.2, 1.2), rr(-0.6, 0.6))), { color: PC_OX[(rnd() * 4) | 0], i: rr(3, 5), size: rr(0.03, 0.06), life: rr(0.2, 0.45), stretch: 0.025, drag: 2.5 });
        }
      }
      b.prev.copy(p);
      if (u >= 1) {
        b.done = true;
        this.scene.remove(b.g);
        b.onHit?.(p.clone(), b);
      }
    }
    this.list = this.list.filter((b) => !b.done);
  }
}

/* ------------------------------------------------------------------ */
const FIELD_VS = 'varying vec2 vL; void main(){ vL = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const FIELD_FS = `uniform float uR, uT, uA; varying vec2 vL;
void main(){
  float r = length(vL) / uR;
  if (r > 1.0) discard;
  float a = atan(vL.y, vL.x);
  float sp = sin(a * 5.0 + log(r + 0.03) * 7.5 + uT * 4.0);
  float arms = smoothstep(0.15, 0.95, sp) * smoothstep(0.04, 0.3, r);
  float sp2 = sin(a * 9.0 + log(r + 0.03) * 12.0 + uT * 6.5);
  float fine = smoothstep(0.7, 1.0, sp2) * smoothstep(0.1, 0.5, r) * 0.6;
  float rq = (1.0 - r) / 0.03, tq = (0.9 - r) / 0.007;
  float rim = exp(-rq * rq);
  float tick = exp(-tq * tq) * step(0.45, fract(a * 36.0 / 6.2831853 - uT * 0.15));
  float core = 1.0 - smoothstep(0.0, 0.28, r);
  vec3 col = vec3(0.01, 0.04, 0.1) + vec3(0.1, 0.55, 1.1) * (arms * 0.75 + fine) * (1.0 - r * 0.4) + vec3(0.5, 2.0, 3.2) * (rim + tick * 0.8);
  float alpha = (0.36 + 0.42 * core + 0.25 * arms) * smoothstep(1.0, 0.9, r) + rim + tick * 0.6;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0) * uA);
}`;

export class ElectronField {
  constructor(scene, sparks) {
    this.scene = scene;
    this.sparks = sparks;
    this.active = false;
    this.center = new V3();
    this.radius = 6.5;
    this.grp = new THREE.Group();
    this.grp.visible = false;
    scene.add(this.grp);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uR: { value: 1 }, uT: { value: 0 }, uA: { value: 0 } },
      vertexShader: FIELD_VS, fragmentShader: FIELD_FS, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const disc = new THREE.CircleGeometry(1, 128);
    disc.rotateX(-Math.PI / 2);
    this.disc = new THREE.Mesh(disc, this.mat);
    this.disc.position.y = 0.03;
    this.disc.renderOrder = 3;
    // 上空的大原子：发光的核 + 三条倾斜的轨道，每条轨道上一颗电子
    this.orb = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.62, 32, 20), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 1.7, 3.0) }));
    const corona = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(0, true), color: new THREE.Color('#5fe3ff').multiplyScalar(2.2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    corona.scale.setScalar(2.6);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(0.3), color: new THREE.Color('#3d8bff').multiplyScalar(1.1), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
    halo.scale.setScalar(6);
    this.orb.add(halo, corona, ball);
    const bandMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.8, 2.2, 3.2) }), elMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(2, 3, 3.4) });
    this.bands = [0, 1, 2].map((i) => {
      const g = new THREE.Group();
      g.rotation.set(1.25, (i * Math.PI) / 3, 0);
      g.add(new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.018, 6, 96), bandMat));
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), elMat);
      g.add(e);
      this.orb.add(g);
      return { g, e, ph: i * 2.1 };
    });
    this.corona = corona;
    this.grp.add(this.disc, this.orb);
    this.t = 0;
  }
  start(center, radius, dur) {
    this.center.copy(center).setY(0);
    this.radius = radius;
    this.dur = dur;
    this.t = 0;
    this.active = true;
    this.closing = false;
    this.grp.visible = true;
    this.grp.position.copy(this.center);
    this.disc.scale.setScalar(radius);
    this.mat.uniforms.uR.value = 1;
  }
  get remain() {
    return this.active ? Math.max(0, this.dur - this.t) : 0;
  }
  /** 上空原子的世界坐标（电子从这里落下） */
  get top() {
    return this.center.clone().setY(this.orb.position.y);
  }
  /** 领域内（水平距离） */
  contains(p, pad = 0) {
    return this.active && !this.closing && Math.hypot(p.x - this.center.x, p.z - this.center.z) < this.radius + pad;
  }
  update(dt) {
    if (!this.active) return;
    this.t += dt;
    const t = this.t;
    const open = 1 - Math.pow(1 - clamp(t / 0.45, 0, 1), 3);
    const close = this.t > this.dur ? smooth(0, 0.55, this.t - this.dur) : 0;
    this.closing = close > 0;
    const k = open * (1 - close);
    this.disc.scale.setScalar(this.radius * Math.max(0.001, k * (1 + 0.04 * Math.sin(t * 3))));
    this.mat.uniforms.uT.value = t;
    this.mat.uniforms.uA.value = Math.min(1, k * 1.2);
    this.orb.position.y = 5.4 + Math.sin(t * 1.3) * 0.15;
    this.orb.scale.setScalar(Math.max(0.001, k));
    this.corona.material.opacity = 0.75 + 0.25 * Math.sin(t * 4.5);
    for (const b of this.bands) {
      b.g.rotation.z = t * 0.5;
      const a = t * 3.2 + b.ph;
      b.e.position.set(Math.cos(a) * 1.45, Math.sin(a) * 1.45, 0);
    }
    if (dt > 0 && this.sparks && k > 0.2) {
      // 向内螺旋的电子 + 从上空原子落下的光
      const n = Math.ceil(dt * 90 * k);
      for (let j = 0; j < n; j++) {
        const a = rnd() * Math.PI * 2, r = this.radius * rr(0.75, 1.0);
        const p = this.center.clone().add(new V3(Math.cos(a) * r, rr(0.05, 0.5), Math.sin(a) * r));
        const inward = this.center.clone().sub(p).setY(0).normalize();
        const tang = new V3(-inward.z, 0, inward.x);
        this.sparks.emit(p, inward.multiplyScalar(rr(4, 7)).addScaledVector(tang, rr(3, 6)), { color: PC_E[(rnd() * 4) | 0], i: rr(2.5, 4), size: rr(0.035, 0.06), life: rr(0.6, 1.0), stretch: 0.03, drag: 0.6, attract: { to: this.center.clone().setY(0.3), k: 3, kill: 0.6 } });
      }
      if (rnd() < dt * 30 * k) {
        const top = this.top;
        this.sparks.emit(top.clone().add(new V3(rr(-0.6, 0.6), -0.8, rr(-0.6, 0.6))), new V3(rr(-0.4, 0.4), -rr(3, 6), rr(-0.4, 0.4)), { color: PC_E[(rnd() * 4) | 0], i: 3, size: 0.04, life: rr(0.6, 1.0), stretch: 0.04, drag: 0.4 });
      }
    }
    if (this.t > this.dur + 0.6) {
      this.active = false;
      this.grp.visible = false;
    }
  }
}
