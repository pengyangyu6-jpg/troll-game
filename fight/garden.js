/*
 * garden.js — 终结技「蔷薇庭园」：以 GARDEN_CENTER 为圆心，一圈光波向外扩散，
 * 光波经过的地方长出草地、蔷薇花丛，蔷薇拱门与挂满蔷薇的花架从地里升起，
 * 之后蝴蝶出现，花园一直保留。
 * 拱门和花架上的蔷薇用的是 roses/rose-vine.js 的长条模块（左收尾 + 中间 ×2 + 右收尾）。
 */
import * as THREE from 'three';
import { assembleGarland, createBloomGeometries, getMaterials, mulberry32 } from '../roses/rose-vine.js';

const V3 = THREE.Vector3;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const outBack = (x) => {
  x = clamp(x, 0, 1);
  return 1 + 2.9 * (x - 1) ** 3 + 1.9 * (x - 1) ** 2;
};
const rnd = mulberry32(4242);
const rr = (a, b) => a + (b - a) * rnd();
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

export const GARDEN_CENTER = new V3(0, 0, 2.6);
const INNER = 12.2; // 中央石板广场不长草
const OUTER = 36;
const GARLAND_SCALE = 0.066; // 长条模块单位是厘米

const BUSH_TINTS = ['#b3102e', '#c51f40', '#d24a6c', '#ee7d9c', '#f3c2cc', '#f4a07a', '#8f0a24'].map((c) => new THREE.Color(c));

function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function grassTex() {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#6f9f4a';
    g.fillRect(0, 0, w, h);
    const r = mulberry32(3);
    for (let i = 0; i < 2600; i++) {
      const x = r() * w, y = r() * h, l = 3 + r() * 7;
      g.strokeStyle = `hsla(${88 + r() * 30}, ${40 + r() * 25}%, ${26 + r() * 22}%, 0.55)`;
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, y);
      g.lineTo(x + (r() - 0.5) * 3, y - l);
      g.stroke();
    }
  });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(26, 26);
  return t;
}
function leafCardTex() {
  return canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.translate(w / 2, h / 2);
    for (let k = 0; k < 3; k++) {
      g.save();
      g.rotate((k - 1) * 0.7);
      g.translate(0, -18);
      g.beginPath();
      for (let i = 0; i <= 40; i++) {
        const v = i / 40, y = 40 - v * 80, hw = 17 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.85)), 0.75) * (1 - 0.1 * ((v * 9) % 1));
        i === 0 ? g.moveTo(hw, y) : g.lineTo(hw, y);
      }
      for (let i = 40; i >= 0; i--) {
        const v = i / 40, y = 40 - v * 80, hw = 17 * Math.pow(Math.sin(Math.PI * Math.pow(v, 0.85)), 0.75) * (1 - 0.1 * ((v * 9) % 1));
        g.lineTo(-hw, y);
      }
      g.fillStyle = '#ffffff';
      g.fill();
      g.strokeStyle = 'rgba(180,200,160,0.9)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(0, 40);
      g.lineTo(0, -38);
      g.stroke();
      g.restore();
    }
  });
}
function wingTex(hue) {
  return canvasTex(128, 128, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    const grd = g.createRadialGradient(20, 64, 4, 30, 64, 100);
    grd.addColorStop(0, `hsl(${hue}, 80%, 92%)`);
    grd.addColorStop(0.6, `hsl(${hue}, 75%, 70%)`);
    grd.addColorStop(1, `hsl(${hue + 20}, 60%, 40%)`);
    g.fillStyle = grd;
    g.beginPath();
    g.moveTo(4, 64);
    g.bezierCurveTo(30, 0, 120, 4, 112, 46);
    g.bezierCurveTo(108, 62, 80, 64, 70, 66);
    g.bezierCurveTo(110, 80, 104, 124, 70, 118);
    g.bezierCurveTo(40, 112, 20, 90, 4, 64);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.7)';
    for (const [x, y, r] of [[80, 34, 7], [92, 50, 4], [78, 96, 5]]) {
      g.beginPath();
      g.arc(x, y, r, 0, Math.PI * 2);
      g.fill();
    }
  });
}

/** 把一条长条花环弯成半圆拱（烘焙进几何体），拱顶在原点，两端在 (±R, −R) */
function bendGarland(garland, scale) {
  garland.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(garland);
  const xMid = (box.min.x + box.max.x) / 2, len = (box.max.x - box.min.x) * scale;
  const R = len / Math.PI;
  const out = new THREE.Group();
  const inv = garland.matrixWorld.clone().invert();
  garland.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    const M = inv.clone().multiply(o.matrixWorld);
    g.applyMatrix4(M);
    if (M.determinant() < 0 && g.index) {
      const a = g.index.array;
      for (let i = 0; i < a.length; i += 3) {
        const t = a[i + 1];
        a[i + 1] = a[i + 2];
        a[i + 2] = t;
      }
    }
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = (p.getX(i) - xMid) * scale, y = p.getY(i) * scale, z = p.getZ(i) * scale;
      const th = x / R, r = R + y;
      p.setXYZ(i, r * Math.sin(th), r * Math.cos(th) - R, z);
    }
    g.computeVertexNormals();
    g.computeBoundingSphere();
    out.add(new THREE.Mesh(g, o.material));
  });
  return { group: out, R };
}

export class Garden {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.visible = false;
    scene.add(this.group);
    this.u = { uRing: { value: 0 }, uTime: { value: 0 }, uCenter: { value: new THREE.Vector2(GARDEN_CENTER.x, GARDEN_CENTER.z) } };
    this.ring = 0;
    this.anim = null;
    this.grown = false;
    this.mix = 0;
    this.time = 0;
    this.rises = []; // 从地里升起的结构
    this.buildGround();
    this.buildGrass();
    this.buildBushes();
    this.buildArch();
    this.buildFences();
    this.buildButterflies();
    this.buildRing();
  }

  withRing(mat, emissiveEdge) {
    const u = this.u;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGw;')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvGw = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vGw; uniform float uRing; uniform vec2 uCenter;')
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
float gd = distance(vGw.xz, uCenter);
float ga = atan(vGw.z - uCenter.y, vGw.x - uCenter.x);
if (gd > uRing || gd < ${INNER.toFixed(1)} + 0.35 * sin(ga * 9.0) + 0.2 * sin(ga * 23.0)) discard;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
${emissiveEdge ? 'totalEmissiveRadiance += vec3(1.0, 0.5, 0.68) * exp(-abs(uRing - gd) * 2.2) * 2.4;' : ''}`);
    };
    mat.customProgramCacheKey = () => 'garden-ring-' + (emissiveEdge ? 1 : 0);
  }

  buildGround() {
    const g = new THREE.RingGeometry(INNER - 0.8, OUTER + 40, 160, 6);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.MeshStandardMaterial({ map: grassTex(), roughness: 0.92, metalness: 0 });
    this.withRing(m, true);
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(GARDEN_CENTER.x, 0.006, GARDEN_CENTER.z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  buildGrass() {
    const N = 9000;
    const geo = new THREE.BufferGeometry();
    const w = 0.035, h = 1;
    geo.setAttribute('position', new THREE.Float32BufferAttribute([-w, 0, 0, w, 0, 0, -w * 0.6, h * 0.5, 0.01, w * 0.6, h * 0.5, 0.01, 0, h, 0.03], 3));
    const c0 = new THREE.Color('#2d5a1e'), c1 = new THREE.Color('#5f9433'), c2 = new THREE.Color('#b9d36a');
    geo.setAttribute('color', new THREE.Float32BufferAttribute([...c0.toArray(), ...c0.toArray(), ...c1.toArray(), ...c1.toArray(), ...c2.toArray()], 3));
    geo.setIndex([0, 1, 2, 1, 3, 2, 2, 3, 4]);
    geo.computeVertexNormals();
    const aD = new Float32Array(N), aPh = new Float32Array(N);
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.75 });
    const u = this.u;
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aD; attribute float aPh; uniform float uRing; uniform float uTime;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>
float gk0 = clamp((uRing - aD) / 2.4, 0.0, 1.0);
float gk = gk0 * gk0 * (3.0 - 2.0 * gk0) * (1.0 + 0.3 * sin(gk0 * 3.14159));
transformed.y *= gk;
transformed.x *= max(gk0, 0.0001);
transformed.x += (sin(uTime * 1.7 + aPh + aD * 0.4) * 0.14 + sin(uTime * 3.3 + aPh * 2.0) * 0.04) * position.y * position.y * gk0;`);
    };
    const im = new THREE.InstancedMesh(geo, mat, N);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (let i = 0; i < N; i++) {
      const a = rnd() * Math.PI * 2, d = INNER + 0.5 + Math.sqrt(rnd()) * (OUTER - INNER);
      const p = new V3(GARDEN_CENTER.x + Math.cos(a) * d, 0, GARDEN_CENTER.z + Math.sin(a) * d);
      q.setFromEuler(e.set(rr(-0.15, 0.15), rr(0, 6.3), rr(-0.15, 0.15)));
      m.compose(p, q, new V3(rr(0.8, 1.4), rr(0.28, 0.62), 1));
      im.setMatrixAt(i, m);
      aD[i] = d;
      aPh[i] = rnd() * 6.28;
    }
    geo.setAttribute('aD', new THREE.InstancedBufferAttribute(aD, 1));
    geo.setAttribute('aPh', new THREE.InstancedBufferAttribute(aPh, 1));
    im.frustumCulled = false;
    im.receiveShadow = true;
    this.group.add(im);
  }

  buildBushes() {
    // 位置：内圈一圈矮篱（前后留出通道），外面随机散布
    const spots = [];
    const ok = (x, z, r) => spots.every((s) => Math.hypot(s.x - x, s.z - z) > s.r + r + 0.4);
    for (let a = 0; a < Math.PI * 2; a += 0.17) {
      const deg = ((a * 180) / Math.PI) % 360;
      if (Math.abs(deg - 90) < 24 || Math.abs(deg - 270) < 14) continue;
      const d = INNER + 1.5 + rr(-0.3, 0.3), r = rr(0.85, 1.15);
      const x = GARDEN_CENTER.x + Math.cos(a) * d, z = GARDEN_CENTER.z + Math.sin(a) * d;
      if (ok(x, z, r)) spots.push({ x, z, r, h: rr(1.0, 1.5), d });
    }
    for (let k = 0; k < 600 && spots.length < 80; k++) {
      const a = rnd() * Math.PI * 2, d = rr(INNER + 4, OUTER - 2), r = rr(0.9, 1.7);
      const x = GARDEN_CENTER.x + Math.cos(a) * d, z = GARDEN_CENTER.z + Math.sin(a) * d;
      if (Math.abs(x) < 11.5 && z < -4 && z > -11) continue; // 给拱门留位置
      if (ok(x, z, r)) spots.push({ x, z, r, h: rr(1.2, 2.3), d });
    }
    this.bushes = spots;

    // 叶团：一百多片叶片贴图卡片组成的椭球
    const cards = [], cols = [], uvs = [], idx = [];
    const leafG = [new THREE.Color('#244d1c'), new THREE.Color('#33662a'), new THREE.Color('#4a7f30'), new THREE.Color('#3b6b2a')];
    for (let i = 0; i < 170; i++) {
      const dir = new V3(rr(-1, 1), rr(-0.25, 1), rr(-1, 1)).normalize();
      const c = dir.clone().multiplyScalar(rr(0.75, 1.02));
      const t1 = new V3().crossVectors(dir, new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1))).normalize(), t2 = new V3().crossVectors(dir, t1);
      const sz = rr(0.2, 0.3), base = cards.length / 3;
      for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = c.clone().addScaledVector(t1, u * sz).addScaledVector(t2, v * sz);
        cards.push(p.x, p.y, p.z);
        uvs.push((u + 1) / 2, (v + 1) / 2);
        const col = pick(leafG).clone().multiplyScalar(0.8 + 0.35 * (dir.y * 0.5 + 0.5));
        cols.push(col.r, col.g, col.b);
      }
      idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
    const cg = new THREE.BufferGeometry();
    cg.setAttribute('position', new THREE.Float32BufferAttribute(cards, 3));
    cg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    cg.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    cg.setIndex(idx);
    cg.computeVertexNormals();
    const leafMat = new THREE.MeshStandardMaterial({ map: leafCardTex(), alphaTest: 0.45, side: THREE.DoubleSide, vertexColors: true, roughness: 0.55 });
    const n = spots.length;
    this.leafIM = new THREE.InstancedMesh(cg, leafMat, n);
    this.coreIM = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.82, 2), new THREE.MeshStandardMaterial({ color: '#1f3f18', roughness: 0.9 }), n);

    // 花丛上的蔷薇（盛开 / 半开），每丛一种花色
    const S = 0.07;
    const kinds = [
      createBloomGeometries({ stage: 1, petals: 14, seed: 41, palette: 'white', lod: true, openCenter: 0.85 }),
      createBloomGeometries({ stage: 0.58, petals: 12, seed: 43, palette: 'white', lod: true }),
    ];
    const M = getMaterials('white');
    this.roses = [];
    for (const s of spots) {
      const tint = pick(BUSH_TINTS);
      const nr = Math.round(rr(4, 7.5) * s.r);
      for (let j = 0; j < nr; j++) {
        const dir = new V3(rr(-1, 1), rr(0.05, 1), rr(-1, 1)).normalize();
        this.roses.push({ bush: s, dir, kind: rnd() < 0.65 ? 0 : 1, size: rr(0.85, 1.25), tint: tint.clone().multiplyScalar(rr(0.9, 1.08)), roll: rr(0, 6.3) });
      }
    }
    // 花丛之间贴地的蔷薇花床
    for (let p = 0; p < 18; p++) {
      const a = rnd() * Math.PI * 2, deg = ((a * 180) / Math.PI) % 360;
      if (Math.abs(deg - 90) < 22 || Math.abs(deg - 270) < 16) continue;
      const d0 = rr(INNER + 2.8, INNER + 9), cx = GARDEN_CENTER.x + Math.cos(a) * d0, cz = GARDEN_CENTER.z + Math.sin(a) * d0;
      const tint = pick(BUSH_TINTS);
      for (let j = 0; j < 9; j++) {
        const x = cx + rr(-1.3, 1.3), z = cz + rr(-1.3, 1.3);
        if (spots.some((s) => Math.hypot(s.x - x, s.z - z) < s.r + 0.2)) continue;
        this.roses.push({ bush: null, pos: new V3(x, rr(0.28, 0.5), z), d: Math.hypot(x - GARDEN_CENTER.x, z - GARDEN_CENTER.z), dir: new V3(rr(-0.4, 0.4), 1, rr(-0.4, 0.4)).normalize(), kind: rnd() < 0.6 ? 0 : 1, size: rr(0.8, 1.1), tint: tint.clone().multiplyScalar(rr(0.9, 1.08)), roll: rr(0, 6.3) });
      }
    }
    this.roseIM = kinds.map((k, ki) => {
      const cnt = Math.max(1, this.roses.filter((r) => r.kind === ki).length);
      k.petal.scale(S, S, S);
      k.green.scale(S, S, S);
      return [new THREE.InstancedMesh(k.petal, M.petal, cnt), new THREE.InstancedMesh(k.green, M.green, cnt)];
    });
    for (const im of [this.leafIM, this.coreIM, ...this.roseIM.flat()]) {
      im.frustumCulled = false;
      im.receiveShadow = true;
      this.group.add(im);
    }
    let c0 = 0, c1 = 0;
    for (const r of this.roses) {
      r.slot = r.kind === 0 ? c0++ : c1++;
      const [pm, gm] = this.roseIM[r.kind];
      pm.setColorAt(r.slot, r.tint);
      gm.setColorAt(r.slot, new THREE.Color(1, 1, 1));
    }
    this.placeBushes(0);
  }

  /** 按光波半径摆放花丛（还没长到的缩成 0） */
  placeBushes(ring) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new V3(), sc = new V3();
    this.bushes.forEach((s, i) => {
      const g = outBack((ring - s.d) / 2.6);
      q.setFromAxisAngle(new V3(0, 1, 0), s.d * 3.1);
      p.set(s.x, s.h * 0.42 * g - 0.1, s.z);
      sc.set(s.r * g, s.h * 0.62 * g, s.r * g);
      m.compose(p, q, sc);
      this.leafIM.setMatrixAt(i, m);
      sc.multiplyScalar(0.92);
      m.compose(p, q, sc);
      this.coreIM.setMatrixAt(i, m);
    });
    const Y = new V3(0, 1, 0);
    for (const r of this.roses) {
      const s = r.bush, g = outBack((ring - (s ? s.d : r.d) - (s ? 1.2 : 0.6)) / 1.6) * r.size;
      const pos = s ? new V3(s.x + r.dir.x * s.r * 1.08, s.h * 0.42 - 0.1 + r.dir.y * s.h * 0.62 * 1.08, s.z + r.dir.z * s.r * 1.08) : r.pos;
      const face = r.dir.clone().add(new V3(0, 0.35, 0)).normalize();
      q.setFromUnitVectors(Y, face).multiply(new THREE.Quaternion().setFromAxisAngle(Y, r.roll));
      m.compose(pos, q, sc.setScalar(Math.max(g, 0)));
      const [pm, gm] = this.roseIM[r.kind];
      pm.setMatrixAt(r.slot, m);
      gm.setMatrixAt(r.slot, m);
    }
    for (const im of [this.leafIM, this.coreIM, ...this.roseIM.flat()]) im.instanceMatrix.needsUpdate = true;
  }

  buildArch() {
    // 蔷薇拱门：白色木柱 + 半圆铁拱 + 弯成拱形的蔷薇花环
    const arch = new THREE.Group();
    const garland = assembleGarland({ middles: 2, seed: 9, palette: 'crimson', lod: true });
    const { group: bent, R } = bendGarland(garland, GARLAND_SCALE);
    const postH = 2.4;
    bent.position.y = postH + R;
    arch.add(bent);
    const wood = new THREE.MeshStandardMaterial({ color: '#f2ece4', roughness: 0.6 });
    const iron = new THREE.MeshStandardMaterial({ color: '#2b2427', roughness: 0.4, metalness: 0.7 });
    for (const sx of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.26, postH + 0.1, 0.26), wood);
      post.position.set(sx * R, (postH + 0.1) / 2, 0);
      const cap = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.36), wood);
      cap.position.set(sx * R, postH + 0.1, 0);
      arch.add(post, cap);
    }
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(R, 0.05, 8, 64, Math.PI), iron);
    hoop.position.y = postH;
    hoop.position.z = -0.08;
    arch.add(hoop);
    arch.position.set(0, 0, -8.6);
    this.group.add(arch);
    this.rises.push({ obj: arch, d: GARDEN_CENTER.distanceTo(arch.position) });
  }

  buildFences() {
    // 两侧花架：白色立柱和横栏，栏上挂一整条蔷薇花环（长条模块直接拼接）
    const wood = new THREE.MeshStandardMaterial({ color: '#f2ece4', roughness: 0.6 });
    for (const [sx, pal, seed] of [[-1, 'pink', 21], [1, 'pink', 33]]) {
      const fence = new THREE.Group();
      const len = 13.2;
      for (let k = 0; k <= 4; k++) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.1, 0.18), wood);
        post.position.set(0, 1.05, -len / 2 + (k * len) / 4);
        fence.add(post);
      }
      for (const y of [1.95, 1.0]) {
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, len + 0.3), wood);
        rail.position.set(0, y, 0);
        fence.add(rail);
      }
      const garland = assembleGarland({ middles: 2, seed, palette: pal, lod: true });
      const box = new THREE.Box3().setFromObject(garland);
      garland.scale.setScalar(GARLAND_SCALE);
      garland.rotation.y = sx < 0 ? Math.PI / 2 : -Math.PI / 2;
      const mid = ((box.min.x + box.max.x) / 2) * GARLAND_SCALE;
      garland.position.set(0.12 * -sx, 1.95, sx < 0 ? mid : -mid);
      fence.add(garland);
      fence.position.set(sx * 10.6, 0, 1.2);
      this.group.add(fence);
      this.rises.push({ obj: fence, d: GARDEN_CENTER.distanceTo(fence.position) });
    }
    for (const r of this.rises) r.obj.scale.set(1, 0.001, 1);
  }

  buildButterflies() {
    this.flies = [];
    for (let i = 0; i < 14; i++) {
      const tex = wingTex(pick([330, 345, 20, 45, 280, 200]));
      const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.5, emissive: new THREE.Color('#ffffff'), emissiveMap: tex, emissiveIntensity: 0.25 });
      const g = new THREE.PlaneGeometry(0.34, 0.34);
      g.translate(0.17, 0, 0);
      g.rotateX(-Math.PI / 2);
      const b = new THREE.Group();
      const L = new THREE.Mesh(g, mat), Rw = new THREE.Mesh(g, mat);
      Rw.scale.x = -1;
      const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.14, 3, 6), new THREE.MeshStandardMaterial({ color: '#2a1d1d' }));
      body.rotation.x = Math.PI / 2;
      b.add(L, Rw, body);
      b.visible = false;
      this.group.add(b);
      const s = pick(this.bushes);
      this.flies.push({ b, L, R: Rw, home: new V3(s.x, s.h + 0.6, s.z), rad: rr(1.2, 3), ph: rr(0, 6.3), sp: rr(0.4, 0.8), last: new V3() });
    }
  }

  buildRing() {
    const g = new THREE.RingGeometry(0.93, 1, 160);
    g.rotateX(-Math.PI / 2);
    this.ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb0c8').multiplyScalar(2.2), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ringMesh = new THREE.Mesh(g, this.ringMat);
    this.ringMesh.position.set(GARDEN_CENTER.x, 0.05, GARDEN_CENTER.z);
    this.ringMesh.visible = false;
    this.ringMesh.frustumCulled = false;
    this.scene.add(this.ringMesh);
  }

  /** 开始变成花园（已经是花园时只做一次光波） */
  start(dur = 1.7) {
    this.group.visible = true;
    this.ringMesh.visible = true;
    this.anim = { mode: this.grown ? 'pulse' : 'grow', t0: this.time, dur };
  }
  /** 花园收回：光环从外向里收，花丛、拱门、花架缩回地里，天色恢复 */
  recede(dur = 1.8) {
    if (!this.grown) return;
    this.ringMesh.visible = true;
    this.anim = { mode: 'recede', t0: this.time, dur };
  }
  get busy() {
    return !!this.anim;
  }

  update(dt, sparks) {
    this.time += dt;
    this.u.uTime.value = this.time;
    const A = this.anim;
    if (A) {
      const t = clamp((this.time - A.t0) / A.dur, 0, 1);
      const full = OUTER + 9;
      const r = A.mode === 'recede' ? (1 - t ** 1.6) * full : (1 - (1 - t) ** 2.2) * full;
      this.ringMesh.scale.setScalar(Math.max(0.01, r));
      this.ringMat.opacity = A.mode === 'recede' ? 1 - smooth(0.85, 1, t) : 1 - smooth(0.7, 1, t);
      if (sparks && t < 1 && dt > 0) {
        for (let k = 0; k < 26; k++) {
          const a = rnd() * Math.PI * 2;
          const p = new V3(GARDEN_CENTER.x + Math.cos(a) * r, 0.1, GARDEN_CENTER.z + Math.sin(a) * r);
          const out = A.mode === 'recede' ? -1 : 1;
          sparks.emit(p, new V3(Math.cos(a) * rr(1, 3) * out, rr(1, 3.5), Math.sin(a) * rr(1, 3) * out), { color: pick(['#ffd6e4', '#ffcf8a', '#ff8fb0', '#ffffff']), i: 3.2, size: rr(0.05, 0.1), life: rr(0.5, 1.0), stretch: 0.02, drag: 1.5 });
        }
      }
      if (A.mode !== 'pulse') {
        this.ring = r;
        this.u.uRing.value = r;
        this.placeBushes(r);
        for (const s of this.rises) s.obj.scale.set(1, Math.max(0.001, outBack((r - s.d) / 4)), 1);
        this.mix = smooth(4, OUTER - 4, r);
      }
      if (t >= 1) {
        this.anim = null;
        this.ringMesh.visible = false;
        if (A.mode === 'grow') {
          this.grown = true;
          this.ring = OUTER + 60;
          this.u.uRing.value = this.ring;
          this.placeBushes(this.ring);
          for (const s of this.rises) s.obj.scale.set(1, 1, 1);
          this.mix = 1;
        } else if (A.mode === 'recede') {
          this.grown = false;
          this.ring = 0;
          this.u.uRing.value = 0;
          this.mix = 0;
          this.group.visible = false;
          for (const f of this.flies) f.b.visible = false;
        }
      }
    }
    // 蝴蝶
    for (const f of this.flies) if (this.mix <= 0.6) f.b.visible = false;
    if (this.mix > 0.6) {
      for (const f of this.flies) {
        f.b.visible = true;
        const t = this.time * f.sp + f.ph;
        const p = f.home.clone().add(new V3(Math.cos(t) * f.rad + Math.sin(t * 2.3) * 0.4, Math.sin(t * 1.7) * 0.5 + Math.sin(t * 5.1) * 0.12, Math.sin(t * 1.3) * f.rad));
        f.b.position.copy(p);
        const v = p.clone().sub(f.last);
        if (v.lengthSq() > 1e-6) f.b.rotation.y = Math.atan2(v.x, v.z);
        f.last.copy(p);
        const flap = Math.sin(this.time * 18 + f.ph) * 0.9 + 0.2;
        f.L.rotation.z = flap;
        f.R.rotation.z = -flap;
      }
    }
  }
}
