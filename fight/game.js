/*
 * game.js — 蔷薇剑士 vs 莓莓糰子
 *   J / 鼠标左键 / 普攻按钮：普攻（四连，收尾甩刀）
 *   E：蔷薇刃 —— 八条笔直的蔷薇藤从画面边缘伸进来刺到刀上，刀被附魔；之后的普攻变为「蔷薇连斩」两段
 *   Q（或 R）：终结技「蔷薇庭园」—— 场景变成生机盎然的蔷薇花园，四次瞬斩后跃起劈下，巨型蔷薇绽放
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Stickman, ACTIONS, HOME, retreatSpec, ultSpec, cageSpec, SWORD } from './stickman.js';
import { Garden, GARDEN_CENTER } from './garden.js';
import { RoseFX, SlashFX, Sparks, ScreenShader, ROSE_TINTS } from './fx.js';
import { Slime } from './slime.js';
import { createPetalGeometry, getMaterials, mulberry32 } from '../roses/rose-vine.js';
import { loadAsset } from './assets.js';
import { loadMoonrose } from './weapon.js';

const V3 = THREE.Vector3;
const $ = (s) => document.querySelector(s);
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const rnd = mulberry32(77);
const rr = (a, b) => a + (b - a) * rnd();
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

/* ---------------- 渲染器与场景 ---------------- */
const canvas = $('#c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0xf0dcd6, 24, 70);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.45;

const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 400);

// 天空渐变（终结技之后渐变成花园的蓝天）
const SKY_U = { top: { value: new THREE.Color('#f4e6e6') }, mid: { value: new THREE.Color('#f6e2da') }, bot: { value: new THREE.Color('#efd2cc') } };
{
  const g = new THREE.SphereGeometry(200, 32, 16);
  const m = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: SKY_U,
    vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 top, mid, bot; varying vec3 vP; void main(){ float h = vP.y; vec3 c = h > 0.0 ? mix(mid, top, pow(h, 0.6)) : mix(mid, bot, pow(-h, 0.5)); gl_FragColor = vec4(c, 1.0); }',
  });
  scene.add(new THREE.Mesh(g, m));
}

// 地面：浅色石板 + 淡淡的同心圆
function groundTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d');
  g.fillStyle = '#ece0d8';
  g.fillRect(0, 0, 1024, 1024);
  const r = mulberry32(9);
  for (let i = 0; i < 3500; i++) {
    const v = 200 + r() * 40;
    g.fillStyle = `rgba(${v},${v - 18},${v - 24},0.12)`;
    const x = r() * 1024, y = r() * 1024, s = 2 + r() * 14;
    g.fillRect(x, y, s, s * (0.4 + r()));
  }
  g.strokeStyle = 'rgba(150,100,100,0.16)';
  for (const rad of [70, 140, 230, 330, 440]) {
    g.lineWidth = rad === 230 ? 4 : 2;
    g.beginPath();
    g.arc(512, 512, rad, 0, Math.PI * 2);
    g.stroke();
  }
  for (let a = 0; a < 16; a++) {
    const th = (a / 16) * Math.PI * 2;
    g.beginPath();
    g.moveTo(512 + Math.cos(th) * 230, 512 + Math.sin(th) * 230);
    g.lineTo(512 + Math.cos(th) * 512, 512 + Math.sin(th) * 512);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
const ground = new THREE.Mesh(new THREE.CircleGeometry(90, 96), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 }));
{
  const tex = groundTexture();
  const big = new THREE.Mesh(new THREE.CircleGeometry(14, 96), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7, metalness: 0 }));
  big.rotation.x = -Math.PI / 2;
  big.position.y = 0.002;
  big.receiveShadow = true;
  scene.add(big);
  ground.material.color.set('#eadbd3');
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
}
// 地上零落的花瓣（装饰）
{
  const pg = createPetalGeometry({ length: 3, seed: 8 });
  pg.scale(0.075, 0.075, 0.075);
  const n = 260, im = new THREE.InstancedMesh(pg, getMaterials('white').petal, n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < n; i++) {
    const a = rnd() * Math.PI * 2, d = 3 + Math.pow(rnd(), 0.7) * 16;
    q.setFromEuler(e.set(Math.PI / 2 + rr(-0.3, 0.3), rr(0, 6.3), rr(-0.3, 0.3)));
    m.compose(new V3(Math.cos(a) * d, 0.02, Math.sin(a) * d), q, new V3().setScalar(rr(0.7, 1.2)));
    im.setMatrixAt(i, m);
    im.setColorAt(i, ROSE_TINTS[i % ROSE_TINTS.length].clone().lerp(new THREE.Color('#f3c6cf'), rnd() * 0.5));
  }
  im.receiveShadow = true;
  scene.add(im);
}

// 灯光
const sun = new THREE.DirectionalLight(0xfff0e2, 2.1);
sun.position.set(-7, 13, 9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -11, right: 11, top: 11, bottom: -11, near: 1, far: 50 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
scene.add(sun);
const hemi = new THREE.HemisphereLight(0xfdf1f0, 0xb39088, 0.6);
scene.add(hemi);
const rim = new THREE.DirectionalLight(0xffc2d2, 1.8);
rim.position.set(5, 6, -10);
scene.add(rim);

// 场景两套配色：试斩场 → 蔷薇花园
const ENV = [
  [SKY_U.top.value, '#f4e6e6', '#8ec9f2'], [SKY_U.mid.value, '#f6e2da', '#fdf0dc'], [SKY_U.bot.value, '#efd2cc', '#cfe3b8'],
  [scene.fog.color, '#f0dcd6', '#e9f1e2'], [ground.material.color, '#eadbd3', '#7ea95a'],
  [sun.color, '#fff0e2', '#fff1d2'], [hemi.color, '#fdf1f0', '#e8f3ff'], [hemi.groundColor, '#b39088', '#5d8a43'],
].map(([c, a, b]) => ({ c, a: new THREE.Color(a), b: new THREE.Color(b) }));
function applyEnv(k) {
  for (const e of ENV) e.c.copy(e.a).lerp(e.b, k);
  sun.intensity = lerp(2.1, 2.5, k);
  hemi.intensity = lerp(0.6, 0.78, k);
  scene.fog.near = lerp(24, 34, k);
  scene.fog.far = lerp(70, 110, k);
}

/* ---------------- 后期 ---------------- */
const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
const composer = new EffectComposer(renderer, rt);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.62, 0.12, 2.2); // 半径小一些：光晕集中在发光物附近，不会整屏发雾
composer.addPass(bloom);
const screen = new ShaderPass(ScreenShader);
composer.addPass(screen);
composer.addPass(new OutputPass());
const SU = screen.uniforms;

/* ---------------- 角色与特效 ---------------- */
const slime = new Slime(1.2);
scene.add(slime.group);
const target = new V3(0, 0, 0);
const stick = new Stickman({ home: HOME, target });
scene.add(stick.group);
const rose = new RoseFX(scene);
const slash = new SlashFX(scene);
let garden = null; // 加载时建好
const sparks = new Sparks(scene);
rose.sparks = sparks;
slash.sparks = sparks;
// 附魔：点亮「月下蔷薇」刀身上的发光茎纹（Awakening inlay），并让光点沿刀身升起
const enchant = { level: 0, target: 0, inlay: [], blade: null };
function setEnchant(on) {
  if (!on && enchant.target > 0) sparks.burst(bladePoint(0.5), 50, { speed: [0.5, 2.2], colors: PC.opal.concat(PC.rose), i: 3.5, size: [0.03, 0.06], life: [0.6, 1.3], tw: 0.5, drag: 1.4 });
  enchant.target = on ? 1 : 0;
}
// 粒子配色
const PC = {
  rose: ['#ff2d5f', '#ff5c8a', '#ff8fb0'],
  hot: ['#ffffff', '#ffe0ea', '#ff9fbd'],
  gold: ['#ffcf8a', '#ffe4b8', '#ffb46e'],
  opal: ['#cdb8ff', '#ebe0ff', '#ffd6f0'],
  steel: ['#ffffff', '#d7e4ff', '#9fb4ff'],
};
const rv = (k) => new V3(rr(-k, k), rr(-k, k), rr(-k, k));
function bladePoint(u, J = stick.J) {
  return J.hR.clone().addScaledVector(J.blade, SWORD.grip + SWORD.blade * u).addScaledVector(stick.edge, -SWORD.tipBack * u * u);
}

/* ---------------- 游戏状态 ---------------- */
const G = {
  time: 0, real: 0, hitstop: 0, slowT: 0, slowDur: 0, slowMin: 1,
  eActive: false, eTimer: 0, eCd: 0, eStage: 0, eStageT: -9, eFx: null, ultCd: 0, ult: false, lineAngle: -0.035, lineX: 0.5, giant: null, domainEnd: null, cageGrp: null, caging: false, domainSpent: false,
  combo: 0, lastNormalEnd: -9, queue: null, queueT: 0, locked: false,
  shake: 0, cine: null, timers: [], idleSince: 0, bindGrp: null, fxv: { dark: 0, tint: 0 },
  hits: 0, comboHitsT: -9, ready: false, paused: false, emitters: [], prevRoot: new V3(),
};
const E_DURATION = 20, E_CD = 4, ULT_CD = 14, DOMAIN_DUR = 18;

function timeScale() {
  if (G.slowT <= 0) return 1;
  return lerp(1, G.slowMin, smooth(0, 0.25, G.slowT / G.slowDur));
}
function slowmo(min, dur) {
  G.slowMin = min;
  G.slowDur = dur;
  G.slowT = dur;
}
const after = (sec, fn) => G.timers.push({ t: G.time + sec, fn });

/* ---------------- 动作调度 ---------------- */
function play(name, spec = ACTIONS[name]) {
  stick.play(spec);
  stick.current = name;
  (G.log ||= []).push(name + '@' + G.time.toFixed(2));
  if (G.log.length > 30) G.log.shift();
  slash.trail.cut();
  const eMode = G.eActive || name === 'ea1' || name === 'ea2' || name === 'ecast' || name === 'eflourish';
  if (eMode) slash.trail.style('#fff3f6', '#ff2d5f', 2.6, 0.22);
  else slash.trail.style('#ffffff', '#b9c8ff', 2.7, 0.18);
  stick.ghostColor.set(eMode ? '#ff4f80' : '#7f9cff');
  G.zanshinAt = 0;
}
function canAct() {
  return G.ready && !G.locked;
}
function press(kind) {
  if (!canAct()) return;
  const busy = stick.busy;
  if (kind === 'attack') {
    if (busy || stick.stance === 'sheathed') return queue('attack');
    startAttack();
  } else if (kind === 'e') {
    if (G.eActive || G.eCd > 0) return pulse('#btnE');
    if (busy || stick.stance === 'sheathed') return queue('e');
    startE();
  } else if (kind === 'ult') {
    if (G.ultCd > 0 || (garden && (garden.grown || garden.busy)) || G.caging) return pulse('#btnQ');
    if (busy) return queue('ult');
    startUlt();
  }
}
function queue(k) {
  G.queue = k;
  G.queueT = G.real;
}
function startAttack() {
  if (G.eActive) {
    if (G.eStage === 1 && G.time - G.eStageT < 2.4) {
      G.eStage = 2;
      G.locked = true;
      play('ea2');
    } else {
      G.eStage = 1;
      G.eStageT = G.time + 9;
      play('ea1');
    }
    return;
  }
  const chained = ['n1', 'n2', 'n3'].includes(stick.current) && (stick.busy || G.time - G.lastNormalEnd < 0.55);
  if (!chained || G.combo > 3) G.combo = 0;
  play(['n1', 'n2', 'n3', 'n4'][G.combo]);
  G.combo++;
}
function startUlt() {
  G.domainSpent = false;
  G.ult = true;
  G.locked = true;
  G.queue = null;
  play('ult', ultSpec(G.eActive ? 'eguard' : 'guard'));
}
const CAGE_CINE = [
  { t: 0.4, pos: [10.5, 3.0, 6.5], look: [0, 2.0, 1.6], fov: 44 },
  { t: 2.3, pos: [9.6, 2.7, 6.0], look: [0, 2.0, 1.4], fov: 42 },
  { t: 2.5, pos: [9.6, 2.7, 6.0], look: [0, 2.0, 1.4], fov: 38 },
  { t: 3.2, pos: [10.2, 3.0, 6.4], look: [0, 2.0, 1.6], fov: 44 },
];
function startCage() {
  // 庭园时间到：花园的蔷薇拼成菱形格子牢笼罩住敌人
  G.domainEnd = null;
  G.domainSpent = true;
  G.caging = true;
  G.locked = true;
  G.queue = null;
  slime.setBound(true);
  G.cageGrp = rose.cage({ center: slime.center, offset: slime.group.position.clone(), radius: slime.radius, height: slime.height, radiusAt: (y, a) => slime.radiusAt(y, a) }, garden.bushes, { camPos: new V3(10.5, 3.0, 6.5) });
  play('cageCmd', cageSpec(G.eActive ? 'eguard' : 'guard'));
  startCine(CAGE_CINE, [3.0, 3.8]);
  const c = slime.center.clone().add(slime.group.position).setY(0.1);
  sparks.ring(c, 90, { r0: 6, speed: [-8, -6], colors: PC.rose.concat(PC.gold), i: 3.5, size: 0.06, life: [0.6, 0.75], drag: 0.4 });
  toast('蔷薇庭园 · 牢笼');
}
const ULT_CINE = [
  { t: 0.3, pos: [3.6, 1.1, 10.2], look: [0, 2.4, 4.6], fov: 42 },
  { t: 0.72, pos: [3.2, 1.0, 9.6], look: [0, 2.0, 4.6], fov: 40 },
  { t: 1.15, pos: [4.8, 2.3, 13.2], look: [0, 1.7, 2.5], fov: 50 },
  { t: 2.2, pos: [6.6, 2.3, 13.0], look: [0, 1.7, 0.5], fov: 50 },
  { t: 2.55, pos: [7.5, 3.6, 13.5], look: [0, 1.6, 0.5], fov: 44 },
  { t: 3.95, pos: [7.0, 4.4, 12.0], look: [0, 1.8, 0.5], fov: 42 },
  { t: 4.3, pos: [6.0, 1.0, 9.5], look: [0, 3.6, 0.5], fov: 46 },
  { t: 4.62, pos: [6.8, 2.7, 13.2], look: [0, 2.9, 0], fov: 46 },
  { t: 5.4, pos: [7.0, 2.8, 13.6], look: [0, 2.8, 0], fov: 46 },
];
function startE() {
  play('ecast');
  // 镜头移到主角右侧，刀身居中；蔷薇藤从这个画面的外面伸进来
  stick.bladeSample(0.45, cur);
  const R = stick.pose.root.clone();
  const f = target.clone().sub(R).setY(0).normalize(), r = new V3(-f.z, 0, f.x);
  const bc = cur.base.clone().lerp(cur.tip, 0.5);
  const look = bc.clone().lerp(R.clone().add(new V3(0, 1.6, 0)), 0.4);
  const pos = R.clone().addScaledVector(r, 6.2).addScaledVector(f, 1.7).add(new V3(0, 2.1, 0));
  const pos2 = R.clone().addScaledVector(r, 5.7).addScaledVector(f, 1.5).add(new V3(0, 2.0, 0));
  startCine([{ t: 0.3, pos: pos.toArray(), look: look.toArray(), fov: 38 }, { t: 2.4, pos: pos2.toArray(), look: look.toArray(), fov: 37 }], [2.55, 3.25]);
  const w = widenFactor();
  G.eFx = { base: cur.base.clone(), tip: cur.tip.clone(), cam: { pos: look.clone().add(pos.clone().sub(look).multiplyScalar(w)), look, fov: 38, aspect: camera.aspect } };
}
function runQueue() {
  const k = G.queue;
  G.queue = null;
  if (k === 'attack') startAttack();
  else if (k === 'e') {
    if (!G.eActive && G.eCd <= 0) startE();
  } else if (k === 'ult') {
    if (G.ultCd <= 0) startUlt();
  }
}
function pulse(sel) {
  const el = $(sel);
  el.classList.remove('deny');
  void el.offsetWidth;
  el.classList.add('deny');
}

/* ---------------- 事件 ---------------- */
const tmpJ = () => stick.J;
function faceDir() {
  return new V3(-Math.sin(stick.pose.yaw), 0, -Math.cos(stick.pose.yaw));
}
function rightDir() {
  const f = faceDir();
  return new V3(-f.z, 0, f.x);
}
function hitPoint() {
  const c = slime.center.clone().add(slime.group.position);
  const toS = stick.pose.root.clone().sub(c).setY(0).normalize();
  return c.addScaledVector(toS, slime.radius * 0.75);
}
function dealDamage(dmg, kind, power, opts = {}) {
  const real = Math.round(dmg * rr(0.93, 1.07));
  const dir = slime.group.position.clone().add(slime.center).sub(stick.pose.root).setY(0).normalize();
  const reset = slime.hit(real, power, dir, opts);
  const p = opts.at || hitPoint();
  showDamage(real, kind, p);
  G.hits = G.real - G.comboHitsT < 2.2 ? G.hits + 1 : 1;
  G.comboHitsT = G.real;
  if (reset) {
    after(0.5, () => slime.play('Hop'));
    toast('莓莓糰子恢复了元气');
  }
}

function onEvent(ev) {
  const J = stick.J;
  const eMode = G.eActive;
  switch (ev.type) {
    case 'hit': {
      const p = hitPoint();
      dealDamage(ev.dmg, ev.kind === 'e' ? 'e' : 'n', ev.power, { lift: ev.lift, push: ev.push, at: p.clone().add(new V3(0, 0.6, 0)) });
      G.hitstop = ev.kind === 'e' ? 0.085 : 0.06;
      G.shake = Math.max(G.shake, 0.12 + 0.12 * ev.power);
      slash.flash(p, ev.kind === 'e' ? 2.6 : 1.5, ev.kind === 'e' ? '#ff9ab4' : '#e8eeff', 0.16, ev.kind === 'e' ? 1.8 : 1.25);
      arcFor(ev.arc, ev.kind === 'e');
      {
        const e = ev.kind === 'e' || eMode, dirS = slime.center.clone().add(slime.group.position).sub(stick.pose.root).setY(0).normalize();
        sparks.burst(p, e ? 80 : 50, { speed: [5, 14], colors: e ? PC.hot.concat(PC.rose, PC.gold) : PC.steel, i: 5.5, size: [0.03, 0.07], life: [0.25, 0.6], stretch: 0.035, drag: 3.2, g: 3 });
        sparks.ring(p, e ? 36 : 26, { normal: dirS, speed: [5, 8], colors: e ? PC.rose : PC.steel, i: 4, size: 0.05, life: [0.25, 0.45], drag: 2.5 });
        sparks.burst(p, 18, { speed: [0.4, 1.8], colors: e ? PC.gold.concat(PC.opal) : PC.steel, i: 3, size: 0.05, life: [0.7, 1.3], tw: 0.6, drag: 1.5 });
      }
      if (ev.kind === 'e' || eMode) for (let i = 0; i < 26; i++) rose.emitPetal(p, new V3(rr(-3, 3), rr(-0.5, 3.5), rr(-1, 3.5)), { life: rr(1.2, 2.4), drag: 1.4, wind: new V3(0.3, 0.1, 0.4) });
      break;
    }
    case 'dash':
      slash.ring(stick.pose.root, 2.4, '#ff8fab', 0.4);
      sparks.ring(stick.pose.root.clone().setY(0.08), 40, { speed: [4, 7], colors: PC.rose.concat(PC.gold), i: 4, size: 0.05, life: [0.3, 0.5], lift: 0.4 });
      G.emitters.push({ until: G.time + 0.42, fn: dashStreaks });
      for (let i = 0; i < 14; i++) rose.emitPetal(stick.pose.root.clone().add(new V3(0, 0.2, 0)), new V3(rr(-2, 2), rr(0.3, 2), rr(-2, 2)), { life: rr(1, 2) });
      break;
    case 'leap':
      slash.ring(stick.pose.root.clone().setY(0), 2.2, '#ff8fab', 0.35);
      sparks.burst(stick.pose.root.clone().add(new V3(0, 0.3, 0)), 50, { dir: new V3(0, 1, 0), spread: 0.7, speed: [3, 8], colors: PC.hot.concat(PC.rose), i: 4.5, size: [0.03, 0.06], life: [0.3, 0.6], stretch: 0.03, drag: 2.5 });
      sparks.ring(stick.pose.root.clone().setY(0.08), 36, { speed: [4, 6], colors: PC.rose, i: 3.5, size: 0.05, life: [0.3, 0.5] });
      G.emitters.push({ until: G.time + 0.5, fn: dashStreaks });
      break;
    case 'roseIn':
      if (G.eFx) {
        rose.enchantVines(G.eFx.base, G.eFx.tip, G.eFx.cam, { hold: 1.55, dur: 1.05 });
        // 光点从四周汇向刀身，脚下一圈光向内收拢
        const mid = G.eFx.base.clone().lerp(G.eFx.tip, 0.5);
        sparks.converge(mid, 90, { r: [2.2, 4.2], colors: PC.opal.concat(PC.rose, PC.gold), i: 4, size: 0.05, life: 1.0, k: 16 });
        sparks.ring(stick.pose.root.clone().setY(0.06), 70, { r0: 3.2, speed: [-5.5, -4], colors: PC.rose.concat(PC.gold), i: 3.5, size: 0.06, life: [0.55, 0.7], lift: 0.2, drag: 0.6 });
      }
      break;
    case 'eon': {
      // 蔷薇触到刀身：附魔
      G.eActive = true;
      G.eTimer = E_DURATION;
      G.eStage = 0;
      setEnchant(true);
      const mid = bladePoint(0.5);
      sparks.burst(mid, 85, { speed: [3, 10], colors: PC.hot.concat(PC.rose, PC.gold, PC.opal), i: 4.5, size: [0.03, 0.08], life: [0.4, 0.9], stretch: 0.03, drag: 2.4 });
      sparks.ring(stick.pose.root.clone().setY(0.08), 80, { speed: [6, 9], colors: PC.rose.concat(PC.gold), i: 4.5, size: 0.07, life: [0.5, 0.8], lift: 0.3 });
      {
        // 光流沿刀身螺旋而上
        const b0 = J.hR.clone(), bd = J.blade.clone(), e0 = stick.edge.clone(), x0 = new V3().crossVectors(bd, e0);
        for (const ph of [0, Math.PI]) {
          const path = (u) => b0.clone().addScaledVector(bd, SWORD.grip + SWORD.blade * u).addScaledVector(e0, -SWORD.tipBack * u * u + Math.cos(u * 12 + ph) * 0.16).addScaledVector(x0, Math.sin(u * 12 + ph) * 0.16);
          sparks.stream(path, 45, { speed: [1.6, 2.4], colors: PC.gold.concat(PC.hot, PC.opal), i: 5, size: 0.05, spreadT: 0.6, life: 1.2 });
        }
      }
      for (let i = 0; i < 60; i++) {
        const a = (i / 60) * Math.PI * 2;
        rose.emitPetal(J.hR.clone().addScaledVector(J.blade, rr(0.2, 1.5)), new V3(Math.cos(a) * rr(1.2, 3), rr(0.3, 2.2), Math.sin(a) * rr(1.2, 3)), { life: rr(1.2, 2.2), drag: 1.8 });
      }
      slash.ring(stick.pose.root, 3.4, '#ff5c86', 0.55);
      slash.flash(mid, 2.2, '#ff8fb0', 0.3);
      G.fxv.flash = 0.08;
      G.shake = Math.max(G.shake, 0.15);
      break;
    }
    case 'charge': {
      startCine(CINE, [3.6, 4.7]);
      // 蓄力：光点从四面八方被吸进刀身
      const tgt = bladePoint(0.55);
      G.emitters.push({
        until: G.time + 0.62,
        fn: (dt) => {
          tgt.copy(bladePoint(0.55));
          sparks.converge(tgt, Math.ceil(170 * dt), { r: [2.5, 5], colors: PC.rose.concat(PC.hot, PC.opal), i: 4.5, size: 0.05, life: 0.9, k: 20, swirl: 1.5 });
        },
      });
      sparks.ring(stick.pose.root.clone().setY(0.06), 60, { r0: 3.6, speed: [-6, -4.5], colors: PC.rose, i: 3.5, size: 0.06, life: [0.6, 0.75], drag: 0.5 });
      break;
    }
    case 'sheathStart':
      setEnchant(false);
      // 收刀：光沿刀身流进鞘口
      G.emitters.push({
        until: G.time + 1.1,
        fn: (dt) => {
          const J2 = stick.J;
          for (let k = 0; k < Math.ceil(70 * dt); k++) {
            sparks.emit(bladePoint(rnd(), J2), J2.blade.clone().multiplyScalar(rr(1.5, 3)).add(rv(0.3)), { color: pick(PC.opal.concat(PC.rose)), i: 3.5, size: 0.04, life: rr(0.3, 0.5), stretch: 0.02, drag: 1 });
          }
          if (rnd() < 0.6) sparks.emit(J2.mouth, rv(0.8), { color: pick(PC.gold), i: 4, size: 0.05, life: 0.4, tw: 0.5 });
        },
      });
      break;
    case 'bigslash': {
      const c = J.chest.clone().setY(1.55);
      const f = faceDir(), r = rightDir();
      slash.arc({ center: c, U: r.clone().multiplyScalar(-1).addScaledVector(f, -0.2).normalize().negate(), V: f, radius: 7.5, span: Math.PI * 1.15, width: 2.4, dur: 1.0, sweep: 0.1, core: '#ffffff', edge: '#ff1f55', intensity: 3.4 });
      slash.arc({ center: c.clone().add(new V3(0, 0.25, 0)), U: r, V: f, radius: 5.6, span: Math.PI * 1.05, width: 1.1, dur: 0.8, sweep: 0.09, core: '#fff0f4', edge: '#ff5c86', intensity: 2.4 });
      slash.flash(hitPoint(), 7, '#ffd0de', 0.35);
      slash.ring(stick.pose.root, 9, '#ff5c86', 0.7);
      dealDamage(ev.dmg, 'crit', ev.power, { at: slime.center.clone().add(new V3(0, 0.9, 0)) });
      G.hitstop = 0.16;
      G.shake = 0.55;
      slowmo(0.32, 1.1);
      Object.assign(G.fxv, { line: 1, flash: 0.7, split: 0.035, aberr: 0.03 });
      rose.storm(camera, -1, { count: 560, roses: 28 });
      {
        // 横贯画面的光痕：一条条高速光线沿斩击方向掠过
        const fwd = camera.getWorldDirection(new V3()), right = new V3().crossVectors(fwd, new V3(0, 1, 0)).normalize();
        for (let j = 0; j < 240; j++) {
          const d = rr(3, 15), hw = d * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
          const q = camera.position.clone().addScaledVector(fwd, d).addScaledVector(right, rr(-1.3, 1.3) * hw);
          q.y = 1.55 + rr(-0.35, 0.35) * (0.4 + d / 15);
          sparks.emit(q, right.clone().multiplyScalar(-rr(18, 42)).add(rv(0.6)), { color: pick(PC.hot.concat(PC.rose)), i: rr(2, 3.6), size: rr(0.018, 0.04), life: rr(0.18, 0.42), stretch: 0.025, drag: 2.2 });
        }
        const sc = slime.center.clone().add(slime.group.position);
        sparks.burst(sc, 130, { speed: [4, 15], colors: PC.hot.concat(PC.rose, PC.gold), i: 4, size: [0.03, 0.08], life: [0.4, 1.0], stretch: 0.035, drag: 2.4, g: 2 });
        sparks.ring(stick.pose.root.clone().setY(0.08), 90, { speed: [10, 16], colors: PC.rose.concat(PC.hot), i: 3.5, size: 0.07, life: [0.5, 0.8], lift: 0.4 });
      }
      G.bindGrp = rose.bind({ center: slime.center, offset: slime.group.position.clone(), radius: slime.radius, height: slime.height, radiusAt: (y, a) => slime.radiusAt(y, a) }, camera, { count: 8 });
      slime.setBound(true);
      break;
    }
    case 'click': {
      Object.assign(G.fxv, { line: 0.55, flash: 0.35, split: 0.012, aberr: 0.012 });
      const wind = rightDir().multiplyScalar(-1.6).add(new V3(0.2, 0.7, 0.4));
      rose.scatter(G.bindGrp, wind);
      G.bindGrp = null;
      slime.setBound(false);
      dealDamage(ev.dmg, 'crit', 1.3, { at: slime.center.clone().add(new V3(0.6, 1.4, 0)) });
      G.shake = 0.3;
      slash.flash(slime.center.clone(), 5, '#ffc2d4', 0.4);
      rose.storm(camera, -1, { count: 160, roses: 0 });
      {
        const sc = slime.center.clone().add(slime.group.position);
        sparks.burst(J.mouth, 50, { speed: [2, 6], colors: PC.gold.concat(PC.hot), i: 6, size: [0.03, 0.06], life: [0.25, 0.5], stretch: 0.03, drag: 3 });
        sparks.burst(sc, 150, { speed: [3, 13], colors: PC.hot.concat(PC.rose, PC.gold, PC.opal), i: 4, size: [0.03, 0.08], life: [0.6, 1.3], stretch: 0.03, drag: 1.8, delay: 0 });
        sparks.ring(sc.clone().setY(0.1), 120, { speed: [8, 13], colors: PC.rose.concat(PC.gold), i: 4.5, size: 0.07, life: [0.5, 0.9], lift: 0.5 });
      }
      G.eActive = false;
      G.eCd = E_CD;
      G.eStage = 0;
      break;
    }
    case 'ultStart': {
      startCine(ULT_CINE, [5.4, 6.5]);
      const tgt = bladePoint(0.6);
      G.emitters.push({
        until: G.time + 0.6,
        fn: (dt) => {
          tgt.copy(bladePoint(0.6));
          sparks.converge(tgt, Math.ceil(150 * dt), { r: [2.5, 5], colors: PC.gold.concat(PC.rose, PC.hot), i: 4, size: 0.05, life: 0.9, k: 18, swirl: 1.4 });
        },
      });
      break;
    }
    case 'plant': {
      // 刀插入地面：光波扩散，花园从脚下长开
      const p = J.tip.clone().setY(0.05);
      garden.start(garden.grown ? 1.2 : 1.7);
      sparks.ring(p, 130, { speed: [12, 20], colors: PC.hot.concat(PC.gold, PC.rose), i: 3.6, size: 0.08, life: [0.6, 1.0], lift: 0.6, drag: 0.8 });
      sparks.burst(p, 90, { dir: new V3(0, 1, 0), spread: 0.8, speed: [4, 12], colors: PC.gold.concat(PC.hot), i: 3.8, size: [0.04, 0.08], life: [0.5, 1.1], stretch: 0.03, drag: 1.6 });
      for (let i = 0; i < 70; i++) rose.emitPetal(p.clone().add(rv(0.5)), new V3(rr(-4, 4), rr(2, 7), rr(-4, 4)), { life: rr(2, 3.5), drag: 1, g: 0.5 });
      slash.ring(p, 14, '#ffd0a0', 0.9);
      slash.flash(p.clone().setY(0.6), 2.6, '#ffe0c0', 0.35, 1.6);
      G.fxv.flash = 0.12;
      G.shake = 0.4;
      break;
    }
    case 'vortex': {
      // 花园里的蔷薇放出光点和花瓣，旋转着涌向史莱姆
      const sc = slime.center.clone().add(slime.group.position);
      slime.setBound(true);
      for (let k = 0; k < 46; k++) {
        const b = pick(garden.bushes);
        const from = new V3(b.x, b.h + 0.4, b.z), mid = from.clone().lerp(sc, 0.5).add(new V3(rr(-3, 3), rr(3, 6), rr(-3, 3)));
        const path = (u) => from.clone().multiplyScalar((1 - u) * (1 - u)).addScaledVector(mid, 2 * u * (1 - u)).addScaledVector(sc, u * u);
        sparks.stream(path, 6, { speed: [0.9, 1.4], colors: PC.gold.concat(PC.rose, PC.hot), i: 4, size: 0.06, spreadT: 0.4, life: 1.4, jitter: 0.08 });
        for (let j = 0; j < 3; j++) rose.emitPetal(from.clone().add(rv(0.4)), sc.clone().sub(from).multiplyScalar(rr(0.35, 0.6)).add(new V3(0, rr(2, 4), 0)), { life: rr(1.4, 2.2), drag: 0.6, g: 1.6 });
      }
      break;
    }
    case 'ultFinal': {
      // 跃起劈下：纵向斩线，巨型蔷薇在史莱姆脚下绽放后炸成花瓣
      const sc = slime.center.clone().add(slime.group.position);
      dealDamage(ev.dmg, 'crit', 1.6, { at: sc.clone().add(new V3(0, 1.6, 0)) });
      Object.assign(G.fxv, { line: 1, flash: 0.38, split: 0.025, aberr: 0.022 });
      const sp = sc.clone().project(camera);
      G.lineAngle = Math.PI / 2 + 0.05;
      G.lineX = sp.x * 0.5 + 0.5;
      G.hitstop = 0.18;
      G.shake = 0.65;
      slowmo(0.35, 1.0);
      slash.arc({ center: sc.clone().add(new V3(0, 0.5, 1.2)), U: new V3(0, 1, 0), V: new V3(0, 0, 1), radius: 4.5, span: Math.PI, width: 1.8, dur: 0.9, sweep: 0.1, core: '#ffffff', edge: '#ff2d5f', intensity: 3 });
      sparks.burst(sc, 220, { speed: [4, 15], colors: PC.hot.concat(PC.rose, PC.gold), i: 4.5, size: [0.03, 0.08], life: [0.5, 1.1], stretch: 0.035, drag: 2 });
      sparks.ring(sc.clone().setY(0.1), 140, { speed: [10, 17], colors: PC.rose.concat(PC.gold), i: 4, size: 0.08, life: [0.6, 1.0], lift: 0.5 });
      // 把史莱姆托到半空，巨型蔷薇在它脚下完整绽开（不穿模）
      slime.hoverY = 2.6;
      G.giant = spawnGiantRose(sc.clone().setY(0));
      after(1.15, () => {
        burstGiantRose();
        slime.hoverY = null;
        slime.setBound(false);
        dealDamage(Math.round(ev.dmg * 0.42), 'crit', 1.4, { push: 1, at: sc.clone().add(new V3(0.8, 2.2, 0)) });
        rose.storm(camera, 1, { count: 260, roses: 18 });
      });
      break;
    }
    case 'cageStrike': {
      // 牢笼向内出刺：沿螺旋顺序一根接一根扎进去
      const grp = G.cageGrp;
      if (!grp) break;
      const nodes = grp.nodes.slice().sort((a, b) => a.u - b.u || a.th - b.th).filter((_, k) => k % 2 === 0);
      nodes.forEach((nd, k) => {
        after(k * 0.036, () => {
          if (!G.cageGrp) return;
          const end = rose.cageSpear(grp, nd);
          after(0.12, () => {
            dealDamage(Math.round(rr(2600, 4200)), 'e', 0.25, { at: end.clone().add(new V3(0, 0.3, 0)) });
            sparks.burst(end, 16, { speed: [2, 6], colors: PC.hot.concat(PC.rose), i: 4, size: [0.03, 0.06], life: [0.2, 0.4], stretch: 0.03, drag: 3 });
            G.shake = Math.max(G.shake, 0.1);
          });
        });
      });
      break;
    }
    case 'cageFinal': {
      const grp = G.cageGrp;
      const sc = slime.center.clone().add(slime.group.position);
      dealDamage(88888, 'crit', 1.3, { at: sc.clone().add(new V3(0, 1.4, 0)) });
      if (grp) rose.scatter(grp, new V3(0.3, 1.6, 0.4));
      G.cageGrp = null;
      sparks.burst(sc, 200, { speed: [3, 12], colors: PC.hot.concat(PC.rose, PC.gold), i: 4, size: [0.03, 0.08], life: [0.5, 1.1], stretch: 0.03, drag: 1.8 });
      sparks.ring(sc.clone().setY(0.1), 120, { speed: [9, 14], colors: PC.rose.concat(PC.gold), i: 4, size: 0.07, life: [0.5, 0.9], lift: 0.5 });
      slash.flash(sc, 4, '#ffd0de', 0.35, 1.6);
      Object.assign(G.fxv, { flash: 0.3, line: 0 });
      G.hitstop = 0.12;
      G.shake = 0.5;
      slime.setBound(false);
      after(0.9, () => garden.recede(1.8));
      break;
    }
    case 'land': {
      const e = G.eActive;
      sparks.ring(ev.pos.clone().setY(0.06), 30, { speed: [2.5, 4.5], colors: e ? PC.rose.concat(PC.gold) : ['#f3d9d2', '#ffffff', '#d7e4ff'], i: e ? 3 : 1.6, size: 0.05, life: [0.3, 0.5], lift: 0.4 });
      slash.ring(ev.pos, 1.4, e ? '#ff8fab' : '#e9d6d0', 0.3);
      G.shake = Math.max(G.shake, 0.08);
      break;
    }
    case 'step':
      sparks.burst(ev.pos.clone().setY(0.05), 5, { speed: [0.4, 1.2], flat: 0.3, colors: G.eActive ? PC.rose : ['#f1dcd6', '#ffffff'], i: G.eActive ? 2.2 : 1.2, size: 0.04, life: [0.25, 0.4], drag: 3 });
      break;
    case 'flick': {
      // 甩刀：刀身上的光沿甩动方向洒出去
      const e = G.eActive, J2 = stick.J, dir = J2.blade.clone().multiplyScalar(0.4).add(rightDir()).normalize();
      for (let k = 0; k < 36; k++) sparks.emit(bladePoint(rnd()), dir.clone().multiplyScalar(rr(3, 7)).add(rv(0.8)), { color: pick(e ? PC.rose.concat(PC.gold) : PC.steel), i: 3.5, size: rr(0.03, 0.05), life: rr(0.3, 0.6), stretch: 0.03, drag: 3, g: 4 });
      for (let k = 0; k < 8; k++) rose.emitPetal(bladePoint(rnd()), dir.clone().multiplyScalar(rr(2, 4)).add(rv(0.6)), { life: rr(0.8, 1.4), drag: 2 });
      break;
    }
    case 'draw':
      sparks.burst(J.mouth, 40, { speed: [2, 6], colors: PC.steel.concat(PC.gold), i: 4, size: [0.03, 0.06], life: [0.25, 0.5], stretch: 0.03, drag: 3 });
      sparks.ring(J.mouth, 24, { normal: J.sDir, speed: [3, 5], colors: PC.steel, i: 3, size: 0.04, life: [0.2, 0.35] });
      break;
    case 'end':
      onActionEnd();
      break;
  }
}
function arcFor(kind, e) {
  const J = stick.J, f = faceDir(), r = rightDir(), up = new V3(0, 1, 0);
  const core = e ? '#ffffff' : '#ffffff', edge = e ? '#ff2d5f' : '#9fb4ff';
  const c = J.chest.clone().setY(J.chest.y - 0.6);
  const sc = slime.center.clone().add(slime.group.position);
  switch (kind) {
    case 'h':
      slash.arc({ center: c, U: r, V: f, radius: 2.2, span: Math.PI, width: 0.75, core, edge });
      break;
    case 'up':
      slash.arc({ center: c, U: r.clone().negate().sub(up).normalize(), V: f, radius: 2.2, span: Math.PI, width: 0.75, core, edge });
      break;
    case 'spin':
      slash.arc({ center: c, U: r, V: f, radius: 2.3, span: Math.PI * 1.9, width: 0.6, sweep: 0.16, core, edge });
      break;
    case 'thrust':
      slash.flash(J.tip, 2.4, e ? '#ff9ab4' : '#dfe6ff', 0.22);
      sparks.burst(J.tip, 60, { dir: f, spread: 0.35, speed: [8, 17], colors: e ? PC.hot.concat(PC.rose) : PC.steel, i: 5, size: [0.03, 0.06], life: [0.25, 0.5], stretch: 0.04, drag: 3 });
      slash.ring(sc, 3.2, e ? '#ff5c86' : '#9fb4ff', 0.4);
      break;
    case 'ult': {
      const a = rnd() * Math.PI, U = new V3(Math.cos(a), Math.sin(a), 0);
      slash.arc({ center: sc.clone().add(new V3(0, 0.2, 1.0)), U, V: new V3(0, 0, 1), radius: 2.6, span: Math.PI, width: 1.0, core, edge, intensity: 3 });
      break;
    }
    case 'pass':
      slash.arc({ center: sc.clone().setY(1.5), U: new V3(-1, 0, 0), V: new V3(0, 0, 1), radius: 2.15, span: Math.PI, width: 0.9, core, edge, intensity: 3.2 });
      break;
    case 'diag':
      slash.arc({ center: sc.clone().add(new V3(0, 0.1, 0.9)), U: new V3(1, 1, 0).normalize(), V: new V3(0, 0, 1), radius: 2.9, span: Math.PI, width: 1.2, core, edge, intensity: 3.6 });
      slash.ring(new V3(-2.2, 0, 2.8), 3, '#ff5c86', 0.45);
      break;
  }
}
function onActionEnd() {
  const name = stick.current;
  G.idleSince = G.time;
  if (['n1', 'n2', 'n3', 'n4'].includes(name)) {
    G.lastNormalEnd = G.time;
    if (!G.queue && !G.eActive) G.zanshinAt = G.time + (name === 'n4' ? 0.05 : 0.42);
  }
  if (name === 'ea1') G.eStageT = G.time;
  if (name === 'ult') {
    G.locked = false;
    G.ult = false;
  }
  if (name === 'cageCmd') {
    G.locked = false;
    G.caging = false;
    G.ultCd = ULT_CD;
  }
  if (name === 'ea2') {
    G.locked = false;
    after(0.55, () => {
      if (!stick.busy && stick.stance === 'sheathed') play('redraw');
    });
  }
  if (G.queue && G.real - G.queueT < 1.0) runQueue();
  else G.queue = null;
}

/* ---------------- 巨型蔷薇（终结技收尾） ---------------- */
function spawnGiantRose(pos) {
  const [pm, gm] = rose.pools.open.meshes;
  const mat = pm.material.clone();
  mat.color.set('#c8183c');
  const g = new THREE.Group();
  g.add(new THREE.Mesh(pm.geometry, mat), new THREE.Mesh(gm.geometry, gm.material));
  g.position.copy(pos).setY(-1.05);
  g.scale.setScalar(0.01);
  scene.add(g);
  return { g, t0: G.time, mat, burst: null };
}
function burstGiantRose() {
  const gr = G.giant;
  if (!gr) return;
  gr.burst = G.time;
  const c = gr.g.position.clone().setY(1.4);
  for (let i = 0; i < 380; i++) {
    const a = rnd() * Math.PI * 2, r = rr(1.5, 4.2);
    const p = c.clone().add(new V3(Math.cos(a) * r, rr(-1, 1.6), Math.sin(a) * r));
    rose.emitPetal(p, new V3(Math.cos(a), rr(0.4, 1.6), Math.sin(a)).multiplyScalar(rr(3, 9)), { tint: ROSE_TINTS[i % ROSE_TINTS.length], life: rr(2, 3.8), drag: 1, g: 0.6, size: rr(1, 1.6) });
  }
  sparks.burst(c, 200, { speed: [3, 12], colors: PC.hot.concat(PC.rose, PC.gold), i: 4, size: [0.04, 0.08], life: [0.6, 1.3], stretch: 0.03, drag: 1.6 });
  Object.assign(G.fxv, { flash: 0.35, line: 0 });
  G.shake = Math.max(G.shake, 0.4);
}
function updateGiantRose() {
  const gr = G.giant;
  if (!gr) return;
  const t = G.time - gr.t0;
  let s = 13 * (1 + 2.9 * (Math.min(t / 0.55, 1) - 1) ** 3 + 1.9 * (Math.min(t / 0.55, 1) - 1) ** 2);
  gr.g.rotation.y = t * 0.6;
  if (gr.burst !== null) s *= 1 - smooth(0, 0.22, G.time - gr.burst);
  gr.g.scale.setScalar(Math.max(0.001, s));
  if (gr.burst !== null && G.time - gr.burst > 0.25) {
    scene.remove(gr.g);
    gr.mat.dispose();
    G.giant = null;
  }
}

/* ---------------- 镜头 ---------------- */
const camLook = new V3(0, 1.5, 1);
const orbit = { yaw: 0, pitch: 0, dragging: false };
function followCam(out) {
  const s = stick.pose.root;
  const anchor = HOME.clone().lerp(s, 0.28);
  const look = new V3(-0.9, 1.6, 1.8).lerp(new V3(anchor.x, 1.7, anchor.z), 0.25);
  const base = new V3(5.0, 3.9, 14.2).sub(new V3(-0.9, 1.6, 1.8));
  base.applyAxisAngle(new V3(0, 1, 0), orbit.yaw);
  const ax = new V3(base.z, 0, -base.x).normalize();
  base.applyAxisAngle(ax, -orbit.pitch);
  base.y = Math.max(base.y, 0.6 - look.y + 0.5);
  out.pos.copy(look).add(base).add(new V3((anchor.x - HOME.x) * 0.35, 0, (anchor.z - HOME.z) * 0.25));
  out.look.copy(look);
  out.fov = 40;
  return out;
}
const CINE = [
  { t: 0.45, pos: [1.7, 2.2, 10.4], look: [-0.6, 1.75, 1.7], fov: 36 },
  { t: 0.62, pos: [1.35, 2.0, 9.1], look: [-0.5, 1.7, 1.6], fov: 33 },
  { t: 0.7, pos: [1.35, 2.0, 9.1], look: [-0.5, 1.7, 1.6], fov: 29 },
  { t: 1.4, pos: [1.0, 2.15, 9.6], look: [-0.5, 1.7, 1.6], fov: 37 },
  { t: 1.8, pos: [1.0, 2.15, 9.6], look: [-0.5, 1.7, 1.6], fov: 37 },
  { t: 2.35, pos: [3.7, 2.1, 8.2], look: [-0.9, 1.75, 2.0], fov: 34 },
  { t: 3.3, pos: [3.3, 2.0, 7.7], look: [-0.9, 1.75, 2.0], fov: 33 },
  { t: 3.6, pos: [3.3, 2.0, 7.7], look: [-0.9, 1.75, 2.0], fov: 33 },
];
const widenFactor = () => clamp(Math.pow(1.3 / camera.aspect, 0.8), 1, 2.6);
function startCine(keys, back) {
  const w = widenFactor();
  const from = { pos: camState.pos.clone().sub(camState.look).divideScalar(w).add(camState.look), look: camState.look.clone(), fov: camState.fov };
  G.cine = { t0: G.time, from, keys, back };
}
function cineCam(tau, from, list, out) {
  const keys = [{ t: 0, pos: from.pos.toArray(), look: from.look.toArray(), fov: from.fov }, ...list];
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1].t <= tau) i++;
  const a = keys[i], b = keys[i + 1];
  const u = smooth(0, 1, clamp((tau - a.t) / (b.t - a.t), 0, 1));
  out.pos.fromArray(a.pos).lerp(new V3().fromArray(b.pos), u);
  out.look.fromArray(a.look).lerp(new V3().fromArray(b.look), u);
  out.fov = lerp(a.fov, b.fov, u);
  return out;
}
const camState = { pos: new V3(), look: new V3(), fov: 40 };
const shotA = { pos: new V3(), look: new V3(), fov: 40 }, shotB = { pos: new V3(), look: new V3(), fov: 40 };
let camInit = false;
function updateCamera(rdt) {
  followCam(shotA);
  let want = shotA;
  if (G.cine) {
    const tau = G.time - G.cine.t0;
    cineCam(tau, G.cine.from, G.cine.keys, shotB);
    const back = smooth(G.cine.back[0], G.cine.back[1], tau);
    shotB.pos.lerp(shotA.pos, back);
    shotB.look.lerp(shotA.look, back);
    shotB.fov = lerp(shotB.fov, shotA.fov, back);
    want = shotB;
    if (tau > G.cine.back[1]) G.cine = null;
  }
  // 竖屏 / 窄屏时把镜头拉远，保证主角和史莱姆都在画面里
  const widen = widenFactor();
  if (widen > 1) want.pos.sub(want.look).multiplyScalar(widen).add(want.look);
  if (!camInit || G.cine) {
    camState.pos.copy(want.pos);
    camState.look.copy(want.look);
    camState.fov = want.fov;
    camInit = true;
  } else {
    const k = 1 - Math.exp(-rdt * 5);
    camState.pos.lerp(want.pos, k);
    camState.look.lerp(want.look, k);
    camState.fov = lerp(camState.fov, want.fov, k);
  }
  camLook.copy(camState.look);
  const sh = G.shake * G.shake;
  camera.position.copy(camState.pos).add(new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).multiplyScalar(sh * 0.9));
  camera.fov = camState.fov;
  camera.updateProjectionMatrix();
  camera.lookAt(camState.look);
  G.shake = Math.max(0, G.shake - rdt * 1.6);
}

/* ---------------- 伤害数字 / 界面 ---------------- */
const dmgLayer = $('#dmg');
const floaters = [];
function showDamage(n, kind, pos) {
  const el = document.createElement('div');
  el.className = 'num ' + kind;
  el.textContent = n.toLocaleString('en-US');
  dmgLayer.appendChild(el);
  floaters.push({ el, pos: pos.clone().add(new V3(rr(-0.4, 0.4), 0, 0)), t: 0, life: kind === 'crit' ? 1.6 : 1.0, vy: kind === 'crit' ? 0.6 : 1.1 });
}
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (el.hidden = true), 1600);
}
const pv = new V3();
function updateUI(rdt) {
  for (const f of floaters) {
    f.t += rdt;
    f.pos.y += f.vy * rdt;
    pv.copy(f.pos).project(camera);
    const x = (pv.x * 0.5 + 0.5) * innerWidth, y = (-pv.y * 0.5 + 0.5) * innerHeight;
    const pop = f.t < 0.12 ? 1.6 - (f.t / 0.12) * 0.6 : 1;
    f.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
    f.el.style.opacity = String(1 - smooth(f.life * 0.65, f.life, f.t));
    if (f.t > f.life) f.el.remove();
  }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].t > floaters[i].life) floaters.splice(i, 1);
  $('#hpFill').style.width = `${(slime.hp / slime.maxHp) * 100}%`;
  $('#hpText').textContent = `${Math.max(0, Math.round(slime.hp)).toLocaleString('en-US')} / ${slime.maxHp.toLocaleString('en-US')}`;
  const btnE = $('#btnE'), btnQ = $('#btnQ');
  btnE.style.setProperty('--cd', G.eActive ? 0 : G.eCd / E_CD);
  const domainLeft = G.domainEnd !== null ? Math.max(0, G.domainEnd - G.time) : 0;
  const domainOn = (!!(garden && (garden.grown || garden.busy)) && !G.domainSpent) || G.caging;
  btnQ.style.setProperty('--cd', domainOn ? 1 - domainLeft / DOMAIN_DUR : G.ultCd / ULT_CD);
  btnQ.classList.toggle('on', G.ult || domainOn);
  $('#cdQ').textContent = domainOn && domainLeft > 0 ? domainLeft.toFixed(0) : G.ultCd > 0 ? G.ultCd.toFixed(1) : '';
  btnE.classList.toggle('on', G.eActive);
  $('#cdE').textContent = G.eCd > 0 && !G.eActive ? G.eCd.toFixed(1) : '';
  const banner = $('#banner');
  banner.hidden = !G.eActive && !G.ult && !(G.domainEnd !== null || G.caging);
  if (G.ult) {
    $('#bannerText').textContent = '终结技 · 蔷薇庭园';
    $('#bannerBar').style.width = '100%';
  } else if (G.caging) {
    $('#bannerText').textContent = '蔷薇庭园 · 牢笼';
    $('#bannerBar').style.width = '0%';
  } else if (!G.eActive && G.domainEnd !== null) {
    $('#bannerText').textContent = `蔷薇庭园 · 剩余 ${Math.ceil(domainLeft)} 秒`;
    $('#bannerBar').style.width = `${(domainLeft / DOMAIN_DUR) * 100}%`;
  } else if (G.eActive) {
    $('#bannerText').textContent = G.eStage === 1 && !stick.busy && G.time - G.eStageT < 2.4 ? '再按普攻 · 终结「蔷薇缚」' : G.eStage === 2 ? '蔷薇缚 · 收刀' : '蔷薇刃 · 普攻变为「蔷薇连斩」';
    $('#bannerBar').style.width = `${(G.eTimer / E_DURATION) * 100}%`;
  }
  $('#btnA').classList.toggle('rose', G.eActive);
  const combo = $('#combo');
  const show = G.real - G.comboHitsT < 2.2 && G.hits > 1;
  combo.hidden = !show;
  if (show) $('#comboN').textContent = G.hits;
}

/* ---------------- 主循环 ---------------- */
const cur = { base: new V3(), tip: new V3() };
let wasIn = false;
const prevTip = new V3();
function dashStreaks(dt) {
  // 突进时身后留下一串光痕，沿着冲刺的弧线
  const J = stick.J, v = stick.pose.root.clone().sub(G.prevRoot).divideScalar(Math.max(dt, 1e-3));
  for (let k = 0; k < Math.ceil(110 * dt); k++) {
    const p = J.pelvis.clone().lerp(J.chest, rnd()).add(rv(0.25));
    sparks.emit(p, v.clone().multiplyScalar(-rr(0.05, 0.25)).add(rv(0.4)), { color: pick(PC.hot.concat(PC.rose)), i: 4, size: rr(0.03, 0.06), life: rr(0.25, 0.45), stretch: 0.05, drag: 2 });
  }
}
function inTrail(t) {
  const w = stick.clip?.spec.trail;
  if (!w) return false;
  return w.some(([a, b]) => t >= a && t <= b);
}
function step(rdt) {
  G.real += rdt;
  let dt;
  if (G.hitstop > 0) {
    G.hitstop -= rdt;
    dt = 0;
  } else {
    dt = rdt * timeScale();
    G.slowT = Math.max(0, G.slowT - rdt);
  }
  // 定时器
  const due = G.timers.filter((t) => t.t <= G.time + dt);
  G.timers = G.timers.filter((t) => t.t > G.time + dt);
  // 连招取消窗口
  if (G.queue && stick.busy && stick.clip.spec.cancel !== undefined && stick.t >= stick.clip.spec.cancel) runQueue();
  if (G.queue && G.real - G.queueT > 1.0) G.queue = null;
  // 刀光：在本帧时间段内细分采样
  if (stick.clip && dt > 0) {
    const t0 = stick.t, t1 = Math.min(stick.t + dt, stick.clip.dur), n = 6;
    for (let k = 1; k <= n; k++) {
      const tk = t0 + ((t1 - t0) * k) / n;
      const inn = inTrail(tk);
      if (inn) {
        if (!wasIn) slash.trail.cut();
        stick.bladeSample(tk, cur);
        slash.trail.push(cur.base, cur.tip, G.time + (dt * k) / n);
        // 刀尖甩出的碎光 + 刀身上的光尘
        const e = G.eActive || stick.current === 'ea1' || stick.current === 'ea2';
        const tv = wasIn ? cur.tip.clone().sub(prevTip).divideScalar(dt / n) : new V3();
        sparks.emit(cur.tip, tv.multiplyScalar(0.14).add(rv(0.9)), { color: pick(e ? PC.hot.concat(PC.rose, PC.gold) : PC.steel), i: 4.5, size: rr(0.03, 0.06), life: rr(0.25, 0.5), stretch: 0.02, drag: 3 });
        if (k % 2 === 0) sparks.emit(cur.base.clone().lerp(cur.tip, rnd()), rv(0.5), { color: pick(e ? PC.opal.concat(PC.rose) : PC.steel), i: 2.6, size: 0.035, life: rr(0.35, 0.6), tw: 0.5, drag: 2 });
        prevTip.copy(cur.tip);
      }
      wasIn = inn;
    }
  }
  G.time += dt;
  const evs = stick.update(dt);
  for (const ev of evs) onEvent(ev);
  for (const t of due) t.fn();
  // 衔接：连击停手后甩刀残心 → 回到原位；站久了转一下刀
  if (!stick.busy && !G.locked && !G.queue) {
    if (G.zanshinAt && G.time >= G.zanshinAt && stick.stance === 'guard') {
      G.zanshinAt = 0;
      play('chiburi');
    } else if (!G.zanshinAt && G.time - G.idleSince > 0.5 && stick.stance !== 'sheathed' && stick.pose.root.distanceTo(HOME) > 0.6) {
      play('retreat', retreatSpec(stick.pose.root, HOME, stick.stance));
    } else if (G.time - G.idleSince > 7 && stick.stance !== 'sheathed' && stick.pose.root.distanceTo(HOME) < 0.6) {
      play(stick.stance === 'eguard' ? 'eflourish' : 'flourish');
    }
  }
  // E 状态
  if (G.eActive && !G.locked) {
    G.eTimer -= dt;
    if (G.eTimer <= 0) {
      G.eActive = false;
      G.eCd = E_CD;
      G.eStage = 0;
      setEnchant(false);
      if (!stick.busy || stick.clip.spec.cancel !== undefined) play('calm');
      else stick.stance = 'guard';
    }
  }
  if (!G.eActive) G.eCd = Math.max(0, G.eCd - dt);
  if (!G.ult) G.ultCd = Math.max(0, G.ultCd - dt);
  if (garden) {
    garden.update(dt, sparks);
    if (garden.grown && !garden.busy && G.domainEnd === null && !G.caging && !G.domainSpent) G.domainEnd = G.time + DOMAIN_DUR;
    if (G.domainEnd !== null && G.time >= G.domainEnd && !G.locked && (!stick.busy || stick.clip.spec.cancel !== undefined)) startCage();
    applyEnv(garden.mix);
    if (garden.grown && dt > 0) gardenAmbient(dt);
  }
  updateGiantRose();
  enchant.level += (enchant.target - enchant.level) * (1 - Math.exp(-rdt * (enchant.target > enchant.level ? 5 : 2.2)));
  stick.glow = enchant.level;
  for (const m of enchant.inlay) m.emissiveIntensity = 0.35 + enchant.level * (4.2 + 1.8 * Math.sin(G.real * 5));
  if (enchant.blade) enchant.blade.emissiveIntensity = 0.12 + enchant.level * 0.55;
  if (dt > 0) {
    for (const em of G.emitters) em.fn(dt);
    G.emitters = G.emitters.filter((em) => em.until > G.time);
    if (enchant.level > 0.05) {
      // 附魔中：刀身不断升起光点
      G.moteAcc = (G.moteAcc || 0) + dt * 45 * enchant.level;
      while (G.moteAcc > 1) {
        G.moteAcc -= 1;
        sparks.emit(bladePoint(rnd()), new V3(rr(-0.25, 0.25), rr(0.3, 0.9), rr(-0.25, 0.25)), { color: pick(PC.opal.concat(PC.rose, PC.gold)), i: 3.2, size: rr(0.03, 0.055), life: rr(0.6, 1.2), tw: 0.6, drag: 1.2 });
      }
    }
  }
  G.prevRoot.copy(stick.pose.root);
  if (G.eActive && dt > 0) rose.aura(stick.J.hR.clone().addScaledVector(stick.J.blade, 0.3), stick.J.tip, dt, stick.busy ? 28 : 8);
  slime.update(dt);
  rose.update(dt);
  slash.update(dt);
  sparks.update(dt);
  // 画面特效
  const fx = G.fxv;
  const cineTau = G.cine && G.cine.keys === CINE ? G.time - G.cine.t0 : -1;
  const wantDark = cineTau >= 0 && cineTau < 3.0 ? smooth(0, 0.5, cineTau) * (cineTau < 0.64 ? 1 : 0.55) : 0;
  const wantTint = cineTau >= 0 && cineTau < 3.0 ? (cineTau < 0.64 ? smooth(0, 0.5, cineTau) * 0.8 : 0.45) : 0;
  fx.dark = lerp(fx.dark, wantDark, 1 - Math.exp(-rdt * 6));
  fx.tint = lerp(fx.tint, wantTint, 1 - Math.exp(-rdt * 6));
  fx.line = Math.max(0, (fx.line || 0) - rdt * 1.6);
  fx.flash = Math.max(0, (fx.flash || 0) - rdt * 3.2);
  fx.split = Math.max(0, (fx.split || 0) - rdt * 0.06);
  fx.aberr = Math.max(0, (fx.aberr || 0) - rdt * 0.05);
  SU.uLine.value = fx.line;
  SU.uLineW.value = fx.line;
  SU.uReveal.value = 1;
  SU.uFlash.value = fx.flash;
  SU.uSplit.value = fx.split;
  SU.uAberr.value = fx.aberr + fx.dark * 0.004;
  SU.uDark.value = fx.dark;
  SU.uTint.value = fx.tint;
  SU.uTime.value = G.real;
  updateCamera(rdt);
  // 斩线跟随斩击在画面中的高度
  const ly = new V3(0, 1.55, 0).add(slime.group.position).project(camera).y * 0.5 + 0.5;
  SU.uLineY.value = clamp(ly, 0.2, 0.8);
  if (G.fxv.line < 0.01) {
    G.lineAngle = -0.035;
    G.lineX = 0.5;
  }
  SU.uAngle.value = G.lineAngle;
  SU.uLineX.value = G.lineX;
  updateUI(rdt);
}
// 花园里一直有花瓣飘落、花丛间有细小的光点
function gardenAmbient(dt) {
  G.ambA = (G.ambA || 0) + dt * 5;
  const fwd = camera.getWorldDirection(new V3()), right = new V3().crossVectors(fwd, new V3(0, 1, 0)).normalize();
  while (G.ambA > 1) {
    G.ambA -= 1;
    const d = rr(4, 16), hw = d * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
    const p = camera.position.clone().addScaledVector(fwd, d).addScaledVector(right, rr(-1.1, 1.1) * hw);
    p.y = rr(3, 7);
    rose.emitPetal(p, new V3(rr(0.2, 0.8), rr(-0.6, -0.2), rr(-0.3, 0.3)), { life: rr(4, 6), drag: 0.9, g: 0.15, wind: new V3(0.6, -0.25, 0.2) });
    if (garden.bushes.length) {
      const b = pick(garden.bushes);
      sparks.emit(new V3(b.x + rr(-1, 1), b.h * rr(0.6, 1.1), b.z + rr(-1, 1)), new V3(rr(-0.2, 0.2), rr(0.1, 0.4), rr(-0.2, 0.2)), { color: pick(PC.gold.concat(['#fff4c8'])), i: 3, size: 0.05, life: rr(1.5, 2.5), tw: 0.8, drag: 0.6 });
    }
  }
}
function render() {
  composer.render();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  composer.setSize(w, h);
  composer.setPixelRatio(Math.min(devicePixelRatio, 2));
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  SU.uAspect.value = w / h;
}
addEventListener('resize', resize);
resize();

let last = performance.now();
function frame(now) {
  const rdt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (G.ready && !G.paused) step(rdt);
  if (!G.paused) render();
  requestAnimationFrame(frame);
}

/* ---------------- 输入 ---------------- */
addEventListener('keydown', (e) => {
  if (e.repeat) return;
  const k = e.key.toLowerCase();
  if (k === 'j' || k === ' ') press('attack');
  else if (k === 'e') press('e');
  else if (k === 'q' || k === 'r') press('ult');
  else return;
  e.preventDefault();
});
for (const [id, kind] of [['#btnA', 'attack'], ['#btnE', 'e'], ['#btnQ', 'ult']])
  $(id).addEventListener('pointerdown', (e) => {
    e.preventDefault();
    press(kind);
  });
let drag = null;
canvas.addEventListener('pointerdown', (e) => {
  drag = { x: e.clientX, y: e.clientY, yaw: orbit.yaw, pitch: orbit.pitch, moved: false };
  canvas.setPointerCapture(e.pointerId);
});
canvas.addEventListener('pointermove', (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  if (Math.hypot(dx, dy) > 6) drag.moved = true;
  orbit.yaw = clamp(drag.yaw - dx * 0.006, -1.3, 1.3);
  orbit.pitch = clamp(drag.pitch + dy * 0.004, -0.25, 0.45);
});
canvas.addEventListener('pointerup', () => {
  if (drag && !drag.moved && (!matchMedia('(pointer: coarse)').matches)) press('attack');
  drag = null;
});
canvas.addEventListener('dblclick', () => {
  orbit.yaw = 0;
  orbit.pitch = 0;
});

/* ---------------- 启动 ---------------- */
(async () => {
  try {
    const [mochiBuf, moonBuf] = await Promise.all([loadAsset('mochi'), loadAsset('moonrose')]);
    await slime.load(mochiBuf);
    garden = new Garden(scene);
    try {
      const w = await loadMoonrose(moonBuf);
      stick.setWeapon(w.sword, w.sheath);
      enchant.inlay = w.inlay;
      enchant.blade = w.bladeMat;
    } catch (err) {
      console.warn('月下蔷薇模型加载失败，改用内置太刀', err);
    }
    G.ready = true;
    $('#loading').hidden = true;
  } catch (err) {
    $('#loading').textContent = '模型加载失败：' + err.message;
    console.error(err);
  }
})();
requestAnimationFrame(frame);

// 调试 / 自动测试用
window.__fight = {
  G, stick, slime, rose, slash, sparks, enchant, camera, press, render, bloom, screen,
  get garden() {
    return garden;
  },
  pause(b = true) {
    G.paused = b;
  },
  advance(sec, fps = 60) {
    const n = Math.round(sec * fps);
    for (let i = 0; i < n; i++) step(1 / fps);
    render();
  },
};
