/*
 * slime.js — 莓莓糰子（用户提供的 Berry Mochi 模型）作为对手：
 * 自带 Idle / Hit / Hop 三段动画，另加受击闪白、果冻回弹、击退、被蔷薇束缚时的颤动。
 * 同一个模型也用来生成场上的小糰子（cloneFrom），它们有自己的位置（home）、血量，以及身上挂着的氮的氧化数。
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);

export class Slime {
  constructor(scale = 1.2) {
    this.scale = scale;
    this.home = new THREE.Vector3(); // 站位（主糰子在原点）
    this.ox = null; // 身上氮原子的氧化数（-3 ~ +5；null = 没挂氮）
    this.oxFlash = 0; // 价态变化时闪一下
    this.alive = true;
    this.minion = false;
    this.group = new THREE.Group(); // 位置 / 击退
    this.body = new THREE.Group(); // 果冻形变
    // 受击凹陷：dentA 转到打击方向、沿它压扁，dentB 再转回来，所以只沿打击方向形变
    this.dentA = new THREE.Group();
    this.dentB = new THREE.Group();
    this.group.add(this.dentA);
    this.dentA.add(this.dentB);
    this.dentB.add(this.body);
    this.dent = { x: 0, v: 0, a: 0 };
    this.vib = { amp: 0, dir: new THREE.Vector3(1, 0, 0), t: 0 };
    this.maxHp = 600000;
    this.hp = this.maxHp;
    this.flash = 0;
    this.sq = { x: 0, v: 0 }; // 压扁弹簧
    this.kb = new THREE.Vector3(); // 击退偏移
    this.kbv = new THREE.Vector3();
    this.lift = { y: 0, v: 0 };
    this.tilt = { x: 0, z: 0, vx: 0, vz: 0 }; // 受击后仰的摇摆
    this.hoverY = null;
    this.bound = 0;
    this.time = 0;
    this.center = new THREE.Vector3(0, 1.6, 0);
    this.radius = 1.85;
    this.height = 3.2;
  }

  async load(buffer) {
    const gltf = await new GLTFLoader().parseAsync(buffer, '');
    this.src = { scene: gltf.scene.clone(true), animations: gltf.animations };
    this.setup(gltf.scene, gltf.animations, true);
    return this;
  }
  /** 用已加载的主糰子复制出一只小糰子 */
  cloneFrom(main) {
    this.minion = true;
    this.setup(main.src.scene.clone(true), main.src.animations, false);
    return this;
  }
  setup(root, animations, profile) {
    this.materials = [];
    root.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      o.receiveShadow = true;
      const m = o.material.clone();
      if (m.name === 'Strawberry jelly') {
        const p = new THREE.MeshPhysicalMaterial({ color: m.color, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08, sheen: 0.4, sheenColor: new THREE.Color('#ffd0dc'), sheenRoughness: 0.4 });
        p.name = m.name;
        o.material = p;
      } else o.material = m;
      o.material.emissive = new THREE.Color(0, 0, 0);
      this.materials.push(o.material);
    });
    const box = new THREE.Box3().setFromObject(root);
    root.position.y = -box.min.y;
    root.position.x = -(box.min.x + box.max.x) / 2;
    root.position.z = -(box.min.z + box.max.z) / 2;
    this.body.add(root);
    this.body.scale.setScalar(this.scale);
    const size = box.getSize(new THREE.Vector3()).multiplyScalar(this.scale);
    this.height = size.y;
    this.radius = Math.max(size.x, size.z) / 2;
    this.center.set(0, size.y * 0.47, 0);

    if (profile) this.buildProfile();

    this.mixer = new THREE.AnimationMixer(root);
    const byName = Object.fromEntries(animations.map((c) => [c.name, c]));
    this.actions = {};
    for (const n of ['Idle', 'Hit', 'Hop']) {
      if (!byName[n]) continue;
      const a = this.mixer.clipAction(byName[n]);
      if (n !== 'Idle') {
        a.setLoop(THREE.LoopOnce, 1);
        a.clampWhenFinished = false;
      }
      this.actions[n] = a;
    }
    this.actions.Idle?.play();
    this.mixer.addEventListener('finished', (e) => {
      if (e.action !== this.actions.Idle) {
        this.actions.Idle.reset().play();
        e.action.crossFadeTo(this.actions.Idle, 0.18, false);
      }
    });
    if (this.minion) this.mixer.update(Math.random() * 3);
  }

  /** 用射线测出身体在不同高度、方向上的半径，供蔷薇贴身缠绕 */
  buildProfile() {
    const NY = 14, NA = 16, H = this.height, ray = new THREE.Raycaster();
    this.group.updateMatrixWorld(true);
    const r = new Float32Array(NY * NA), dir = new THREE.Vector3(), o = new THREE.Vector3();
    for (let iy = 0; iy < NY; iy++)
      for (let ia = 0; ia < NA; ia++) {
        const y = ((iy + 0.5) / NY) * H, a = (ia / NA) * Math.PI * 2;
        dir.set(-Math.cos(a), 0, -Math.sin(a));
        o.set(Math.cos(a) * 6, y, Math.sin(a) * 6);
        ray.set(o, dir);
        const hit = ray.intersectObject(this.body, true)[0];
        r[iy * NA + ia] = hit ? 6 - hit.distance : 0;
      }
    this.prof = { NY, NA, H, r };
  }
  /** 局部高度 y、方位角 a（atan2(z, x)）处的身体半径 */
  radiusAt(y, a) {
    if (!this.prof) return this.radius * 0.9 * Math.sqrt(Math.max(0, 1 - ((y - this.center.y) / (this.height * 0.55)) ** 2));
    const { NY, NA, H, r } = this.prof;
    const fy = clamp((y / H) * NY - 0.5, 0, NY - 1.001), iy = Math.floor(fy), ty = fy - iy;
    let fa = ((a / (Math.PI * 2)) * NA) % NA;
    if (fa < 0) fa += NA;
    const ia = Math.floor(fa), ta = fa - ia, ib = (ia + 1) % NA;
    const v0 = r[iy * NA + ia] * (1 - ta) + r[iy * NA + ib] * ta;
    const v1 = r[(iy + 1) * NA + ia] * (1 - ta) + r[(iy + 1) * NA + ib] * ta;
    return v0 * (1 - ty) + v1 * ty;
  }

  play(name) {
    const a = this.actions[name];
    if (!a) return;
    a.reset();
    a.setEffectiveWeight(1);
    a.play();
    this.actions.Idle.crossFadeTo(a, 0.06, false);
  }

  /** 受击：power 0.5–2，dir 世界方向（水平） */
  hit(dmg, power = 1, dir = new THREE.Vector3(0, 0, -1), opts = {}) {
    this.hp -= dmg;
    this.flash = Math.min(1.2, this.flash + 0.7 + power * 0.2);
    this.sq.v -= 2.4 * power;
    // 顶部朝远离攻击者的方向仰倒，再弹回
    const tp = (this.bound ? 0.35 : 1) * power;
    this.tilt.vx += dir.z * 2.6 * tp;
    this.tilt.vz -= dir.x * 2.6 * tp;
    if (!this.bound) {
      this.kbv.addScaledVector(dir, (opts.push ? 6 : 2.2) * power);
      if (opts.lift) this.lift.v += 4.5 * power;
      this.play('Hit');
    }
    let reset = false;
    if (this.hp <= 0) {
      if (this.minion) {
        this.hp = 0;
        this.alive = false;
        return 'dead';
      }
      this.hp = this.maxHp;
      reset = true;
    }
    return reset;
  }

  /** 打击的实感：沿打击方向凹进去再弹回（果冻），同时高频抖动——顿帧期间也在动 */
  punch(dir, k = 1) {
    const d = dir.clone().setY(0);
    if (d.lengthSq() > 1e-6) {
      d.normalize();
      this.dent.a = Math.atan2(-d.z, d.x);
      this.vib.dir.copy(d);
    }
    this.dent.v -= (2.6 + 2.4 * k) * (this.minion ? 1.25 : 1);
    this.vib.amp = Math.min(0.16, this.vib.amp + 0.035 + 0.04 * k) * (this.minion ? 1 : 0.8);
  }
  /** 用真实时间推进（顿帧时 dt = 0，但凹陷和抖动要继续） */
  react(rdt) {
    const D = this.dent, kk = 420, c = 11;
    D.v += (-kk * D.x - c * D.v) * rdt;
    D.x = clamp(D.x + D.v * rdt, -0.32, 0.25);
    this.dentA.rotation.y = D.a;
    this.dentB.rotation.y = -D.a;
    this.dentA.scale.set(1 + D.x, 1 - D.x * 0.28, 1 - D.x * 0.55);
    const V = this.vib;
    V.t += rdt;
    V.amp = Math.max(0, V.amp - rdt * 0.55);
    V.amp *= Math.exp(-rdt * 9);
    if (V.amp > 1e-4) {
      const w = Math.sin(V.t * 92) * V.amp;
      this.group.position.addScaledVector(V.dir, w);
      this.group.position.y += Math.abs(Math.sin(V.t * 71)) * V.amp * 0.25;
    }
  }

  setBound(b) {
    this.bound = b ? 1 : 0;
    if (this.mixer) this.mixer.timeScale = b ? 0.3 : 1;
  }

  update(dt) {
    this.time += dt;
    if (this.mixer) this.mixer.update(dt);
    // 果冻压扁回弹
    const k = 150, c = 9;
    this.sq.v += (-k * this.sq.x - c * this.sq.v) * dt;
    this.sq.x += this.sq.v * dt;
    // 击退（弹回原地）
    const kk = 22, kc = 8.5;
    this.kbv.x += (-kk * this.kb.x - kc * this.kbv.x) * dt;
    this.kbv.z += (-kk * this.kb.z - kc * this.kbv.z) * dt;
    this.kb.addScaledVector(this.kbv, dt);
    this.kb.y = 0;
    // 挑空
    if (this.hoverY != null) {
      // 被托在半空（终结技的巨型蔷薇在脚下绽放时）
      this.lift.v += ((this.hoverY - this.lift.y) * 40 - this.lift.v * 9) * dt;
    } else this.lift.v -= 30 * dt;
    this.lift.y += this.lift.v * dt;
    if (this.lift.y < 0) {
      if (this.lift.v < -4) this.sq.v -= this.lift.v * 0.25;
      this.lift.y = 0;
      this.lift.v = 0;
    }
    const tk = 90, tc = 7;
    this.tilt.vx += (-tk * this.tilt.x - tc * this.tilt.vx) * dt;
    this.tilt.vz += (-tk * this.tilt.z - tc * this.tilt.vz) * dt;
    this.tilt.x = clamp(this.tilt.x + this.tilt.vx * dt, -0.35, 0.35);
    this.tilt.z = clamp(this.tilt.z + this.tilt.vz * dt, -0.35, 0.35);
    this.body.rotation.set(this.tilt.x, 0, this.tilt.z);
    const tremble = this.bound ? 0.012 * Math.sin(this.time * 47) + 0.008 * Math.sin(this.time * 31) : 0;
    const s = clamp(this.sq.x, -0.3, 0.3);
    this.body.scale.set(this.scale * (1 - s * 0.55 + tremble), this.scale * (1 + s), this.scale * (1 - s * 0.55 - tremble));
    this.group.position.set(this.home.x + this.kb.x, this.lift.y, this.home.z + this.kb.z);
    this.oxFlash = Math.max(0, this.oxFlash - dt * 3);
    // 闪白
    this.flash = Math.max(0, this.flash - dt * 5);
    const f = this.flash * this.flash;
    // 闪白保持在泛光阈值以下，避免整屏发雾
    // 挂着氮时透出一点价态的颜色：高价偏橙红，低价偏青蓝
    let tr = 0, tg = 0, tb = 0;
    if (this.ox !== null) {
      const w = 0.05 + 0.03 * Math.sin(this.time * 5) + this.oxFlash * 0.35;
      if (this.ox > 0) {
        const k = this.ox / 5;
        [tr, tg, tb] = [w * (0.6 + 0.6 * k), w * (0.35 + 0.1 * k), w * 0.12];
      } else if (this.ox < 0) {
        const k = -this.ox / 3;
        [tr, tg, tb] = [w * 0.15, w * (0.5 + 0.3 * k), w * (0.7 + 0.4 * k)];
      } else tr = tg = tb = w * 0.5;
    }
    for (const m of this.materials || []) m.emissive.setRGB(f * 0.5 + tr, f * 0.4 + tg, f * 0.43 + tb);
  }
}
