/*
 * witch.js — 队友「月蚀魔女」
 *   Witch       与剑士同一套火柴人骨架，换成深紫身体，加尖帽、裙摆、长发、发光的眼睛；
 *               身旁漂浮着法器「月轮」（金属圆环 + 发光新月 + 八枚符石），攻击时月轮移到手前高速旋转。
 *   MoonBlades  普攻射出的紫黑色月刃：黑紫的新月刃身包着一圈紫光，凸边在前，沿弧线飞向目标并拖出光尘。
 *   Eclipse     E「月蚀领域」：地面暗紫色重力旋涡（向内旋转的旋臂 + 刻度光环），
 *               上空一轮黑色的月蚀与紫色日冕；持续把领域里的敌人吸向中心并打上「月蚀印记」。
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
export const MOON = { violet: '#b46bff', lilac: '#e3ccff', deep: '#3b0d5c' };
export const PC_MOON = ['#c38bff', '#e3ccff', '#9a5cff', '#ff9ae6'];

/** 新月形：外圆减去偏移的内圆，凸边朝 +X */
function crescentShape(R = 0.5, off = 0.22, r2 = 0.46) {
  const s = new THREE.Shape();
  const N = 40;
  // 外弧（凸边，右侧）
  const a0 = Math.acos(clamp((R * R + off * off - r2 * r2) / (2 * R * off), -1, 1));
  for (let i = 0; i <= N; i++) {
    const a = -a0 + (2 * a0 * i) / N;
    const x = Math.cos(a) * R, y = Math.sin(a) * R;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  // 内弧（凹边）：圆心在 (-off, 0)，从上交点回到下交点
  const P = new V3(Math.cos(a0) * R, Math.sin(a0) * R, 0);
  const b0 = Math.atan2(P.y, P.x + off);
  for (let i = 1; i < N; i++) {
    const b = b0 - (2 * b0 * i) / N;
    s.lineTo(-off + Math.cos(b) * r2, Math.sin(b) * r2);
  }
  s.closePath();
  return s;
}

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
export class Witch {
  constructor(scene, ctx) {
    this.scene = scene;
    this.st = new Stickman(ctx);
    const st = this.st;
    st.bodyMat.color.set('#2a1640');
    st.bodyMat.roughness = 0.3;
    st.bodyMat.metalness = 0.25;
    st.sword.visible = false;
    st.sheath.visible = false;
    st.ghostColor.set('#a46bff');
    st.stance = 'witch';
    st.teleport(ctx.home.clone(), 0, 'witch');
    this.acc = new THREE.Group();
    scene.add(st.group, this.acc);
    this.clock = 0;
    this.cast = 0; // 月轮前移（攻击时）
    this.spin = 0;
    this.spinV = 1.2;
    this.build();
    this.visible = false;
  }
  build() {
    const dark = new THREE.MeshStandardMaterial({ color: 0x1d0f2c, roughness: 0.55, metalness: 0.1 });
    const trim = new THREE.MeshStandardMaterial({ color: 0x3a1a58, roughness: 0.3, metalness: 0.6, emissive: new THREE.Color('#9a4dff'), emissiveIntensity: 1.6 });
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
    const moon = new THREE.Mesh(new THREE.ExtrudeGeometry(crescentShape(0.07, 0.035, 0.065), { depth: 0.01, bevelEnabled: false }), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 1.8, 3) }));
    moon.position.set(0, 0.08, -0.26);
    moon.rotation.z = Math.PI / 2;
    hat.add(top, brim, band, moon);
    for (const m of [top, brim]) m.castShadow = true;
    this.hat = hat;
    // 裙摆：参差的下摆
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
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x140a20, roughness: 0.4, metalness: 0.2 });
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
    const eyeM = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.4, 1.2, 3.4) });
    this.eyes = [0, 1].map(() => new THREE.Mesh(new THREE.SphereGeometry(0.03, 10, 8), eyeM));
    this.acc.add(hat, this.skirt, this.hair, ...this.eyes);
    // 月轮
    const ring = new THREE.Group();
    const metal = new THREE.MeshStandardMaterial({ color: 0x2b1b3d, metalness: 0.9, roughness: 0.25, emissive: new THREE.Color('#7a3cff'), emissiveIntensity: 0.6 });
    ring.add(new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.03, 10, 72), metal));
    const inner = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.008, 6, 72), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.9, 2.6) }));
    ring.add(inner);
    const cres = new THREE.Mesh(new THREE.ExtrudeGeometry(crescentShape(0.27, 0.13, 0.245), { depth: 0.035, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 1 }), new THREE.MeshStandardMaterial({ color: 0xe8dcff, metalness: 0.4, roughness: 0.2, emissive: new THREE.Color('#c9a6ff'), emissiveIntensity: 1.5 }));
    cres.position.z = -0.0175;
    this.cres = cres;
    ring.add(cres);
    this.runes = [];
    for (let k = 0; k < 8; k++) {
      const r = new THREE.Mesh(new THREE.OctahedronGeometry(0.04, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.0, 1.0, 3.2) }));
      r.scale.set(0.7, 1.4, 0.7);
      ring.add(r);
      this.runes.push(r);
    }
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: new THREE.Color('#9a5cff').multiplyScalar(1.4), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 }));
    halo.scale.setScalar(1.6);
    ring.add(halo);
    this.halo = halo;
    ring.traverse((o) => o.isMesh && (o.castShadow = true));
    this.ring = ring;
    this.ringPos = new V3();
    this.scene.add(ring);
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
  /** 月轮中心（月刃从这里射出） */
  get ringCenter() {
    return this.ring.position;
  }
  pulse(k = 1) {
    this.cast = Math.max(this.cast, 0.55 * k);
    this.spinV = 14;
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
    // 裙摆跟随骨盆
    const sUp = J.chest.clone().sub(J.pelvis).normalize();
    const sB = back.clone().addScaledVector(sUp, -back.dot(sUp)).normalize();
    this.skirt.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new V3().crossVectors(sUp, sB), sUp, sB));
    this.skirt.position.copy(J.pelvis).addScaledVector(sUp, -0.3);
    // 月轮：平时漂在右肩外侧上下浮动；施法时移到手前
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
    // 圆环面朝前，绕自身轴旋转
    this.ring.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(r, UP, f.clone().negate()));
    this.ring.rotateZ(this.spin);
    this.cres.rotation.z = -this.spin * 0.6 + Math.sin(this.clock) * 0.2;
    this.runes.forEach((m, i) => {
      const a = (i / 8) * Math.PI * 2;
      m.position.set(Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0);
      m.rotation.z = a;
    });
    this.halo.material.opacity = 0.45 + 0.35 * k + 0.1 * Math.sin(this.clock * 5);
    this.trimMat.emissiveIntensity = 1.4 + 0.6 * Math.sin(this.clock * 3);
  }
}

/* ------------------------------------------------------------------ */
export class MoonBlades {
  constructor(scene, sparks) {
    this.scene = scene;
    this.sparks = sparks;
    this.list = [];
    const shape = crescentShape(0.5, 0.2, 0.47);
    this.geo = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015, bevelSegments: 1, curveSegments: 24 });
    this.geo.translate(0, 0, -0.025);
    this.core = new THREE.MeshBasicMaterial({ color: '#16041f' });
    this.glow = new THREE.MeshBasicMaterial({ color: new THREE.Color('#b46bff').multiplyScalar(2.6), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.9 });
  }
  /** from → 目标 to；side 让多枚月刃沿不同弧线飞；roll 刃面倾角 */
  fire(from, to, { side = 0, roll = 0, size = 1, speed = 24, onHit = null, delay = 0 } = {}) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(this.geo, this.core);
    const glow = new THREE.Mesh(this.geo, this.glow);
    glow.scale.set(1.18, 1.22, 1.6);
    glow.position.x = -0.03;
    core.renderOrder = 7;
    glow.renderOrder = 6;
    g.add(glow, core);
    g.scale.setScalar(size * 1.6);
    g.visible = false;
    this.scene.add(g);
    const dist = from.distanceTo(to);
    const dir = to.clone().sub(from).normalize();
    const lat = new V3().crossVectors(dir, UP).normalize();
    const mid = from.clone().lerp(to, 0.5).addScaledVector(lat, side * dist * 0.28).add(new V3(0, Math.abs(side) * 0.8 + 0.4, 0));
    this.list.push({ g, from: from.clone(), mid, to: to.clone(), u: 0, dur: dist / speed, roll, onHit, delay, size, prev: from.clone() });
  }
  update(dt) {
    for (const b of this.list) {
      if (b.delay > 0) {
        b.delay -= dt;
        continue;
      }
      b.g.visible = true;
      b.u = Math.min(1, b.u + dt / b.dur);
      const u = b.u, p = b.from.clone().multiplyScalar((1 - u) * (1 - u)).addScaledVector(b.mid, 2 * u * (1 - u)).addScaledVector(b.to, u * u);
      const vel = p.clone().sub(b.prev);
      if (vel.lengthSq() > 1e-8) {
        const X = vel.clone().normalize();
        let Y = new V3().crossVectors(UP, X).normalize();
        Y.applyAxisAngle(X, b.roll);
        const Z = new V3().crossVectors(X, Y);
        b.g.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z));
      }
      b.g.position.copy(p);
      b.g.scale.setScalar(b.size * 1.6 * (0.6 + 0.4 * Math.min(1, u * 4)));
      if (dt > 0 && this.sparks) {
        const n = Math.ceil(dt * 160);
        const back = vel.clone().normalize().negate();
        for (let k = 0; k < n; k++) {
          const q = b.prev.clone().lerp(p, rnd()).add(new V3(rr(-0.25, 0.25), rr(-0.25, 0.25), rr(-0.25, 0.25)).multiplyScalar(b.size));
          this.sparks.emit(q, back.clone().multiplyScalar(rr(1, 4)).add(new V3(rr(-0.6, 0.6), rr(-0.6, 0.6), rr(-0.6, 0.6))), { color: PC_MOON[(rnd() * 4) | 0], i: rr(3, 5), size: rr(0.03, 0.06), life: rr(0.25, 0.5), stretch: 0.025, drag: 2.5 });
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
  float rim = exp(-pow((1.0 - r) / 0.03, 2.0));
  float tick = exp(-pow((0.9 - r) / 0.007, 2.0)) * step(0.45, fract(a * 36.0 / 6.2831853 - uT * 0.15));
  float core = 1.0 - smoothstep(0.0, 0.28, r);
  vec3 col = vec3(0.06, 0.008, 0.11) + vec3(0.5, 0.12, 1.1) * (arms * 0.75 + fine) * (1.0 - r * 0.4) + vec3(1.6, 0.55, 3.2) * (rim + tick * 0.8);
  float alpha = (0.42 + 0.45 * core + 0.25 * arms) * smoothstep(1.0, 0.9, r) + rim + tick * 0.6;
  gl_FragColor = vec4(col, clamp(alpha, 0.0, 1.0) * uA);
}`;

export class Eclipse {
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
    // 月蚀：黑色球体 + 紫色日冕 + 一圈倾斜的光环
    this.orb = new THREE.Group();
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.85, 32, 20), new THREE.MeshBasicMaterial({ color: '#050009' }));
    const corona = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(0, true), color: new THREE.Color('#b46bff').multiplyScalar(2.6), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    corona.scale.setScalar(3.1);
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(0.3), color: new THREE.Color('#7a3cff').multiplyScalar(1.1), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.6 }));
    halo.scale.setScalar(6);
    this.band = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.018, 6, 96), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.8, 0.8, 3.2) }));
    this.band.rotation.x = 1.25;
    this.orb.add(halo, corona, ball, this.band);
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
    this.band.rotation.z = t * 0.9;
    if (dt > 0 && this.sparks && k > 0.2) {
      // 向内螺旋的光点 + 从月蚀落下的暗紫流光
      const n = Math.ceil(dt * 90 * k);
      for (let j = 0; j < n; j++) {
        const a = rnd() * Math.PI * 2, r = this.radius * rr(0.75, 1.0);
        const p = this.center.clone().add(new V3(Math.cos(a) * r, rr(0.05, 0.5), Math.sin(a) * r));
        const inward = this.center.clone().sub(p).setY(0).normalize();
        const tang = new V3(-inward.z, 0, inward.x);
        this.sparks.emit(p, inward.multiplyScalar(rr(4, 7)).addScaledVector(tang, rr(3, 6)), { color: PC_MOON[(rnd() * 4) | 0], i: rr(2.5, 4), size: rr(0.035, 0.06), life: rr(0.6, 1.0), stretch: 0.03, drag: 0.6, attract: { to: this.center.clone().setY(0.3), k: 3, kill: 0.6 } });
      }
      if (rnd() < dt * 30 * k) {
        const top = this.center.clone().setY(this.orb.position.y);
        this.sparks.emit(top.clone().add(new V3(rr(-0.6, 0.6), -0.8, rr(-0.6, 0.6))), new V3(rr(-0.4, 0.4), -rr(3, 6), rr(-0.4, 0.4)), { color: PC_MOON[(rnd() * 4) | 0], i: 3, size: 0.04, life: rr(0.6, 1.0), stretch: 0.04, drag: 0.4 });
      }
    }
    if (this.t > this.dur + 0.6) {
      this.active = false;
      this.grp.visible = false;
    }
  }
}
