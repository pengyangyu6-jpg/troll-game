/*
 * game.js — 蔷薇剑士 & 氮素术士 vs 莓莓糰子（技能数值与说明见 skills.js，H 键打开技能说明）
 *   蔷薇剑士
 *     J / 普攻按钮：普攻（太刀四连，收尾甩刀）
 *     E：蔷薇之镰 —— 太刀化作暗红的长柄镰刀，普攻变为四段地面书法：
 *        十字 · 起翎 → 十字 · 交映 → 高空 · 玫瑰刻印 → 收镰 · 千瓣初绽（每完成一段 +12.5%「蔷薇之息」）
 *     蔷薇之息满时长按 J：镰刀变回太刀，拔刀斩（蔷薇缚身 → 收刀 → 迟来的一击），耗尽能量
 *     Q（或 R）：终结技「蔷薇庭园」
 *     被动「还原剂」：命中挂着氮的糰子时把它还原 1 价
 *   氮素术士（按 2 切换；按 1 切回剑士时触发登场技「蔷薇·断界」）
 *     糰子身上可以挂一个氮原子（氧化数 -3 ~ +5）；氧化数每降 1 就打出一次固定的还原伤害
 *     J：氧化弹（三连，每发 +1 价）  E：电子过载（坐上巨型氮原子吸收电子，两套普攻后丢出原子核引爆，见 atom.js）
 *     Q：全还原 —— 随机挂上 +5 / +4 / +3，再一口气还原到 -3
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Stickman, ACTIONS, HOME, retreatSpec, ultSpec, cageSpec, SWORD, SCYTHE, faceYaw, THRONE } from './stickman.js';
import { Garden, GARDEN_CENTER } from './garden.js';
import { RoseFX, SlashFX, Sparks, ScreenShader, ROSE_TINTS, GroundFX, Shards, Jelly } from './fx.js';
import { SFX } from './sfx.js';
import { Caster, OxBolts, Electrons, PC_OX, PC_E } from './redox.js';
import { GiantAtom, AtomBlast, ATOM } from './atom.js';
import { SWORD_DMG, REDOX, OX_MIN, OX_MAX, OX_FORM, OX_COL, oxSign, skillsHTML } from './skills.js';
import { Slime } from './slime.js';
import { createPetalGeometry, createLeafGeometries, createBloomGeometries, getMaterials, mulberry32 } from '../roses/rose-vine.js';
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
// 着色器偶尔算出的 NaN / 无穷大像素会被泛光放大成一块块黑色方形：进泛光之前先把它们清掉
composer.addPass(
  new ShaderPass({
    uniforms: { tDiffuse: { value: null } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform sampler2D tDiffuse; varying vec2 vUv; void main(){ vec4 c = texture2D(tDiffuse, vUv); if (any(isnan(c)) || any(isinf(c))) c = vec4(0.0, 0.0, 0.0, 1.0); gl_FragColor = min(max(c, vec4(0.0)), vec4(256.0)); }',
  }),
);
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
const gfx = new GroundFX(scene);
const shards = new Shards(scene);
const jelly = new Jelly(scene);
// 第二位角色：氮素术士（代码里沿用 witch 这个名字：G.char === 'witch'、站姿 'witch'）
const witch = new Caster(scene, { home: HOME, target });
witch.visible = false;
const bolts = new OxBolts(scene, sparks);
const elec = new Electrons(scene, sparks);
// E「电子过载」：术士坐在上面的巨型氮原子，和它最后的爆炸
const giant = new GiantAtom(scene, sparks);
const blast = new AtomBlast(scene);
const minions = [];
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
  blood: ['#ff2a3d', '#d0102e', '#ff6b7a'],
  ox: PC_OX,
  el: PC_E,
  m: ['#e2c9ff', '#b48cff', '#fff0ff', '#c49bff'], // M 层（过载）的电子
};
const rv = (k) => new V3(rr(-k, k), rr(-k, k), rr(-k, k));
const Y_UP = new V3(0, 1, 0);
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
  // 新机制
  char: 'sword', switchCd: 0, scythe: false, sTimer: 0, sCd: 0, lastS: null, lastSEnd: -9, breath: 0, breathFlash: 0,
  ent: null, entHit: [], iaiHit: [], warp: 0, warpOn: false, tremble: 0, atomCd: 0, atom: null, atomCam: 0, wCombo: 0, lastWEnd: -9, rUltCd: 0,
};
const E_DURATION = 20, E_CD = 4, ULT_CD = SWORD_DMG.ultCd, DOMAIN_DUR = SWORD_DMG.domainDur;
const S_DURATION = SWORD_DMG.scytheDur, S_CD = SWORD_DMG.scytheCd, SWITCH_CD = 1.2, HOLD_T = 0.45;
const MINION_BASE = [new V3(-4.9, 0, 1.5), new V3(4.9, 0, 1.3), new V3(-3.7, 0, -3.7), new V3(3.9, 0, -3.5)];
const ENT_POS = new V3(0.55, 0, 3.45);
const act = () => (G.char === 'witch' ? witch.st : stick);
const enemies = () => [slime, ...minions.filter((m) => m.alive)];
const ePos = (e) => e.group.position.clone().add(e.center);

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
  const sMode = ['scast', 's1', 's2', 's3', 's4'].includes(name) || (G.scythe && name !== 'iai');
  const eMode = G.eActive || ['ea1', 'ea2', 'ecast', 'eflourish', 'iai', 'entrance'].includes(name);
  // 镰刀：暗红刀身（普通混合的暗层）+ 红热刃口；拔刀：蔷薇红；普通：白蓝
  if (sMode) slash.trail.style('#ffd9e0', '#d0002a', name === 's4' ? 3 : 2.3, name === 's1' || name === 's2' ? 0.34 : 0.22, '#24000a', name === 's4' ? 0.5 : 0.85);
  else if (eMode) slash.trail.style('#fff3f6', '#ff2d5f', 2.6, 0.22, name === 'iai' ? '#3a0010' : null, 0.55);
  else slash.trail.style('#ffffff', '#b9c8ff', 2.7, 0.18);
  stick.ghostColor.set(sMode ? '#b0002a' : eMode ? '#ff4f80' : '#7f9cff');
  G.zanshinAt = 0;
}
function playW(name) {
  witch.st.play(ACTIONS[name]);
  witch.st.current = name;
}
function canAct() {
  return G.ready && !G.locked;
}
function press(kind) {
  if (!canAct()) return;
  if (G.char === 'witch') return pressWitch(kind);
  const busy = stick.busy;
  if (kind === 'attack') {
    if (busy || stick.stance === 'sheathed') return queue('attack');
    startAttack();
  } else if (kind === 'e') {
    // E：蔷薇之镰（原本的蔷薇刃 / 拔刀改由蔷薇之息长按 J 释放）
    if (G.scythe || G.sCd > 0) return pulse('#btnE');
    if (busy || stick.stance === 'sheathed') return queue('e');
    startScythe();
  } else if (kind === 'ult') {
    if (G.ultCd > 0 || (garden && (garden.grown || garden.busy)) || G.caging) return pulse('#btnQ');
    if (busy) return queue('ult');
    startUlt();
  }
}
function pressWitch(kind) {
  const w = witch.st, busy = w.busy, canCancel = busy && w.clip.spec.cancel !== undefined && w.t >= w.clip.spec.cancel;
  if (G.atom) {
    // 电子过载中：坐在原子核上只能普攻（aw1 → aw2 → aw3 为一套），E / Q 都不能用
    if (kind !== 'attack') return pulse(kind === 'e' ? '#btnE' : '#btnQ');
    if (G.atom.phase !== 'seat' || (busy && !canCancel)) return queue('attack');
    const chained = ['aw1', 'aw2'].includes(w.current) && (busy || G.time - G.lastWEnd < 0.6);
    if (!chained) G.wCombo = 0;
    playW(['aw1', 'aw2', 'aw3'][G.wCombo]);
    G.wCombo = (G.wCombo + 1) % 3;
    return;
  }
  if (kind === 'attack') {
    if (busy && !canCancel) return queue('attack');
    const chained = ['w1', 'w2'].includes(w.current) && (busy || G.time - G.lastWEnd < 0.6);
    if (!chained) G.wCombo = 0;
    playW(['w1', 'w2', 'w3'][G.wCombo]);
    G.wCombo = (G.wCombo + 1) % 3;
  } else if (kind === 'e') {
    if (G.atomCd > 0) return pulse('#btnE');
    if (busy && !canCancel) return queue('e');
    startAtom();
  } else if (kind === 'ult') {
    // 全还原
    if (G.rUltCd > 0) return pulse('#btnQ');
    if (busy && !canCancel) return queue('ult');
    G.rUltCd = REDOX.ultCd;
    G.locked = true;
    G.queue = null;
    playW('wQ');
  }
}
// 长按 J：蔷薇之息满时，按住超过 HOLD_T 秒释放拔刀；短按仍是普攻
const hold = { down: false, t0: 0, fired: false };
function attackDown() {
  if (G.char === 'sword' && G.breath >= 1 && canAct()) {
    hold.down = true;
    hold.t0 = G.real;
    hold.fired = false;
    return;
  }
  press('attack');
}
function attackUp() {
  if (!hold.down) return;
  hold.down = false;
  if (!hold.fired) press('attack');
}
function startBurst() {
  if (G.char !== 'sword' || G.breath < 1 || !canAct()) return;
  G.locked = true;
  G.queue = null;
  G.zanshinAt = 0;
  play('iai');
}
function startScythe() {
  play('scast');
}
/** 立即结束镰刀状态（终结技 / 换人时） */
function endScythe() {
  if (!G.scythe) return;
  G.scythe = false;
  G.sCd = S_CD;
  stick.setWeaponMode('blade');
  const p = stick.J.hR.clone().addScaledVector(stick.J.blade, 1.2);
  sparks.burst(p, 70, { speed: [2, 7], colors: PC.blood.concat(PC.hot), i: 4, size: [0.03, 0.06], life: [0.4, 0.8], drag: 2 });
  for (let i = 0; i < 40; i++) rose.emitPetal(p.clone().add(rv(0.6)), rv(3).add(new V3(0, 1.5, 0)), { life: rr(1, 2), drag: 1.5 });
}
function queue(k) {
  G.queue = k;
  G.queueT = G.real;
}
function startAttack() {
  if (G.scythe) {
    // 四段镰刀：s1 → s2 → s3（蓄势，结束后自动接 s4）
    const chain = { s1: 's2', s2: 's3', s3: 's4' };
    let next = 's1';
    if (stick.busy && chain[stick.current]) next = chain[stick.current];
    else if (G.time - G.lastSEnd < 1.25 && chain[G.lastS]) next = chain[G.lastS];
    play(next);
    return;
  }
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
  endScythe();
  G.domainSpent = false;
  G.ult = true;
  G.locked = true;
  G.queue = null;
  play('ult', ultSpec(G.eActive ? 'eguard' : 'guard'));
}
function startCage() {
  // 庭园时间到：剑士左手两指点在太阳穴，镜头先贴近脸，蔷薇从指间放出、长成穹顶牢笼时再拉远
  G.domainEnd = null;
  G.domainSpent = true;
  G.caging = true;
  G.locked = true;
  G.queue = null;
  endScythe();
  play('cageCmd', cageSpec(G.eActive ? 'eguard' : 'guard'));
  const head = stick.J.head.clone(), view = new V3(-2.8, 0.45, -3.6).applyAxisAngle(new V3(0, 1, 0), stick.pose.yaw);
  const close = head.clone().add(view), look = head.clone();
  look.y -= 0.32;
  const center = slime.center.clone().add(slime.group.position);
  const radius = Math.max((slime.radius + 0.8) * 1.42, slime.height * 0.63);
  const wideLook = center.clone().setY(radius + 0.05), wide = wideLook.clone().add(new V3(1, 0.25, 0.76).normalize().multiplyScalar(radius * 3.45));
  startCine([
    { t: 0.55, pos: close.toArray(), look: look.toArray(), fov: 37 },
    { t: 1.22, pos: close.clone().add(new V3(0, 0.22, 0.05)).toArray(), look: look.clone().add(new V3(0, 0.19, 0)).toArray(), fov: 37 },
    { t: 2.6, pos: wide.toArray(), look: wideLook.toArray(), fov: 49 },
    { t: 4.3, pos: wide.clone().add(new V3(0.5, 0.45, -0.75)).toArray(), look: wideLook.toArray(), fov: 47 },
  ], [4.2, 5.15]);
  toast('蔷薇庭园 · 牢笼');
}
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
  if (G.char === 'witch') return pressWitch(k);
  if (stick.stance === 'sheathed' && (k === 'attack' || k === 'e')) {
    // 收刀状态：先拔刀，拔刀的取消窗口再接上排队的动作
    play('redraw');
    G.queue = k;
    G.queueT = G.real;
    return;
  }
  if (k === 'attack') startAttack();
  else if (k === 'e') {
    if (!G.scythe && G.sCd <= 0) startScythe();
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
function hitPointOn(e, from = act().pose.root) {
  const c = ePos(e);
  return c.addScaledVector(from.clone().sub(c).setY(0).normalize(), e.radius * 0.75);
}
/** 伤害：opts.enemy 指定目标（默认主糰子）；opts.fixed 为固定伤害（不浮动）。
 *  被动「还原剂」：剑士命中挂着氮的糰子时，顺带把它还原 1 价（见 reduceOx） */
function dealDamage(dmg, kind, power, opts = {}) {
  const e = opts.enemy || slime;
  if (!e.alive) return;
  const real = opts.fixed ? dmg : Math.round(dmg * rr(0.93, 1.07));
  const from = opts.from || act().pose.root;
  const dir = ePos(e).sub(from).setY(0).normalize();
  const res = e.hit(real, power, dir, opts);
  const p = opts.at || (e === slime ? hitPoint() : hitPointOn(e));
  if (!opts.noNum) showDamage(real, kind, p, opts.jit);
  impact(e, opts.contact || hitPointOn(e, from), opts.knock || dir, power, kind, opts);
  if (G.char === 'sword' && !opts.noRedox && res !== 'dead' && e.ox !== null && e.ox > OX_MIN && G.time - (e.oxSwordT ?? -9) >= REDOX.swordCd) {
    e.oxSwordT = G.time;
    // 剑是还原剂：从刃口交出一个电子，电子飞进糰子头顶的氮，到达时才还原
    const src = (opts.contact || p).clone();
    giveElectron(src, e, { dur: 0.22, arc: 0.7, onArrive: () => reduceOx(e, { from: src }) });
  }
  G.hits = G.real - G.comboHitsT < 2.2 ? G.hits + 1 : 1;
  G.comboHitsT = G.real;
  if (res === 'dead') killMinion(e);
  else if (res) {
    e.ox = null;
    if (!opts.groundBloom) after(0.5, () => slime.play('Hop'));
    toast('莓莓糰子恢复了元气');
  }
}
/* ---------------- 氧化还原：糰子身上的氮 ---------------- */
// e.ox：氮的氧化数（-3 ~ +5，null = 没挂氮）。升高（氧化）不直接造成伤害；每降 1 价（还原）打出一次固定伤害
function oxidize(e, n = 1) {
  if (!e.alive) return;
  const was = e.ox;
  e.ox = Math.min(OX_MAX, (e.ox ?? 0) + (was === null ? 0 : n));
  if (was === null) oxTagFx(e, 0);
  else if (e.ox !== was) {
    oxTagFx(e, 1);
    takeElectrons(e, e.ox - was);
  }
  e.oxFlash = 1;
}
/* 电子转移：还原 = 电子飞进氮（到达时才降价），氧化 = 电子从氮里飞出去、被术士的原子收走 */
function giveElectron(from, e, o = {}) {
  elec.send(from, () => tagPos(e), { size: e.minion ? 0.56 : 0.7, ...o });
}
function takeElectrons(e, k, o = {}) {
  const from = tagPos(e);
  // 电子过载中：被抢走的电子不回术士身边的小原子，而是飞进她坐着的巨型原子，落进轨道上的空位
  const toAtom = !!G.atom && giant.active && ['summon', 'seat', 'crit', 'lift'].includes(G.atom.phase);
  for (let i = 0; i < k; i++)
    elec.send(from, toAtom ? () => giant.slotPos() : () => witch.ringCenter, {
      dur: toAtom ? 0.62 : 0.34, delay: i * (o.gap ?? 0.035), arc: toAtom ? 1.9 : 1.3, side: k > 1 ? (i / (k - 1) - 0.5) * 1.6 : rr(-0.4, 0.4), size: e.minion ? 0.5 : 0.62, ...o,
      onArrive: toAtom ? atomAbsorb : () => witch.pulse(0.25, 1),
    });
}
/** 还原 1 价：一次固定伤害（不浮动、不再触发剑士的还原），电子汇进糰子 */
function reduceOx(e, o = {}) {
  if (!e.alive || e.ox === null || e.ox <= OX_MIN) return false;
  e.ox--;
  e.oxFlash = 1;
  oxTagFx(e, -1);
  const c = ePos(e);
  sparks.converge(c, o.big ? 26 : 14, { r: [0.8, 1.9], colors: PC.el, i: 4.2, size: 0.05, life: 0.35, k: 30, swirl: 1.5 });
  sparks.burst(c, o.big ? 30 : 16, { speed: [2, 6], colors: PC.el, i: 4.2, size: [0.03, 0.05], life: [0.2, 0.4], stretch: 0.03, drag: 3 });
  // 连续还原（E / Q）时不再每价各弹一个数字，而是同一个数字「×2、×3…」往上跳，每跳一次弹一下
  const chain = o.step !== undefined, at = tagPos(e).add(new V3(0, e.minion ? 0.42 : 0.55, 0));
  dealDamage(REDOX.reduceDmg, 'rd', o.big ? 0.5 : 0.35, { enemy: e, fixed: true, noRedox: true, light: true, stop: o.stop ?? 0.012, cutDir: false, at, jit: 0.3, noNum: chain, from: o.from });
  if (chain) chainNum(e, o.step + 1, at);
  SFX.zap(e.ox);
  return true;
}
function chainNum(e, k, at) {
  let f = e.rdChain;
  if (k === 1 || !f || !floaters.includes(f)) {
    showDamage(REDOX.reduceDmg, 'rd', at, 0);
    f = e.rdChain = floaters[floaters.length - 1];
  }
  f.el.innerHTML = `${REDOX.reduceDmg.toLocaleString('en-US')}<small> ×${k}</small>`;
  f.t = 0;
  f.pos.copy(at);
}
/** 一道电子流：从 from 弯向 to */
function electronBeam(from, to, n = 34) {
  const mid = from.clone().lerp(to, 0.5).add(new V3(0, 1.2, 0));
  sparks.stream((u) => from.clone().multiplyScalar((1 - u) * (1 - u)).addScaledVector(mid, 2 * u * (1 - u)).addScaledVector(to, u * u), n, { speed: [2.6, 3.4], colors: PC.el, i: 4.4, size: 0.055, spreadT: 0.25, life: 0.5, jitter: 0.05 });
}
function tagPos(e) {
  return e.group.position.clone().add(new V3(0, e.height * e.group.scale.y + (e.minion ? 0.45 : 0.6), 0));
}
// 头顶的价态牌：大字是氧化数，小字是对应的物质
function addOxTag(e) {
  const el = document.createElement('div');
  el.className = 'oxtag' + (e.minion ? ' sm' : '');
  el.innerHTML = '<div class="ox-in"><b></b><i></i></div>';
  el.hidden = true;
  dmgLayer.appendChild(el);
  e.oxTag = { el, inner: el.firstChild, b: el.firstChild.children[0], i: el.firstChild.children[1], shown: undefined, fx: 0, fxN: 0, fxDone: 0 };
}
/** kind：-1 还原、1 氧化、0 刚挂上、2 终结技挂上 */
function oxTagFx(e, kind) {
  if (!e.oxTag) return;
  e.oxTag.fx = kind;
  e.oxTag.fxN++;
}
function updateOxTags() {
  for (const e of [slime, ...minions]) {
    const T = e.oxTag;
    if (!T) continue;
    const show = e.alive && e.ox !== null;
    T.el.hidden = !show;
    if (!show) {
      T.shown = undefined;
      continue;
    }
    if (T.shown !== e.ox) {
      T.shown = e.ox;
      T.b.textContent = oxSign(e.ox);
      T.i.textContent = OX_FORM[e.ox][0];
      T.el.style.setProperty('--c', OX_COL[e.ox]);
    }
    if (T.fxN !== T.fxDone) {
      T.fxDone = T.fxN;
      T.inner.classList.remove('up', 'down', 'set');
      void T.inner.offsetWidth;
      T.inner.classList.add(T.fx < 0 ? 'down' : T.fx === 2 ? 'set' : 'up');
    }
    pv.copy(tagPos(e)).project(camera);
    T.el.style.visibility = pv.z > 1 ? 'hidden' : '';
    T.el.style.transform = `translate(${((pv.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px,${((-pv.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px)`;
  }
}
/* ---------------- 打击感 ---------------- */
// 每一下命中：顿帧（按力度分档）→ 糰子沿打击方向凹进去、高频抖动 → 果冻飞溅 → 切痕
// → 镜头朝打击方向一顶、视野一收 → 闷响 + 果冻声 + 刃口声。顿帧结束后再慢放一小下（刀「吃」进肉里）
const KICK = { p: new V3(), v: new V3(), fov: 0, fovV: 0 };
function impact(e, p, dir, power, kind, opts = {}) {
  if (opts.quiet) return;
  const k = clamp(power, 0.2, 2.2), crit = kind === 'crit';
  const light = opts.light || kind === 'm' || kind === 'ox' || kind === 'rd' || kind === 'el';
  const blade = !['m', 'ox', 'rd', 'el'].includes(kind);
  let stop = light ? 0.02 + 0.02 * k : 0.05 + 0.045 * k + (crit ? 0.035 : 0);
  if (opts.stop !== undefined) stop = opts.stop;
  if (stop > 0) {
    G.hitstop = Math.max(G.hitstop, Math.min(0.2, stop));
    G.dragK = Math.max(G.dragK || 0, light ? 0 : k);
  }
  const d = dir.clone().setY(0);
  if (d.lengthSq() < 1e-6) d.copy(camera.getWorldDirection(new V3()).setY(0));
  d.normalize();
  e.punch(d, k);
  const cd = opts.cutDir || (act() === stick && stick.edge ? stick.edge.clone() : new V3(-d.z, 0.4, d.x));
  // 果冻顺着刃口方向、朝攻击者这一侧喷出来（往身体里喷会被挡住）
  const sd = cd.clone().setY(0).normalize().multiplyScalar(0.8).addScaledVector(d, -0.65);
  jelly.splash(p, sd.lengthSq() > 1e-4 ? sd : d.clone().negate(), k, { scale: (e.minion ? 0.7 : 1) * (light ? 0.5 : 1), size: e.minion ? 0.8 : 1 });
  if (blade && opts.cutDir !== false) {
    slash.cut(p, cd, camera.position, { len: (e.minion ? 1.7 : 2.8) * (0.75 + 0.3 * k), width: 0.11 + 0.05 * k, k: crit ? 1.3 : 1 });
  }
  KICK.v.addScaledVector(d, (light ? 0.7 : 2.2) * k);
  KICK.v.y -= (light ? 0.3 : 1.0) * k;
  KICK.fovV -= (light ? 8 : 26) * k;
  SFX.hit(k * (light ? 0.6 : 1), { blade, moon: kind === 'm' });
  if (crit && k >= 1.2) SFX.heavy(0.5 + 0.35 * k);
}
/* ---------------- 小糰子 ---------------- */
function killMinion(m) {
  m.deadT = 0;
  m.ox = null;
  const c = ePos(m);
  sparks.burst(c, 90, { speed: [3, 10], colors: PC.blood.concat(PC.hot, PC.rose), i: 4, size: [0.03, 0.07], life: [0.4, 0.9], stretch: 0.03, drag: 2.2 });
  for (let i = 0; i < 50; i++) rose.emitPetal(c.clone().add(rv(0.5)), rv(4).add(new V3(0, 3, 0)), { life: rr(1.2, 2.2), drag: 1.4 });
  gfx.puff(c.clone().setY(0.5), { size: 2.4, life: 1.1 });
  slash.ring(c, 2.6, '#ff6f94', 0.4);
}
function updateMinions(dt) {
  const who = act().pose.root, anchor = slime.group.position.clone().setY(0);
  for (const m of minions) {
    if (!m.alive) {
      m.deadT += dt;
      m.group.scale.setScalar(Math.max(0.001, 1 - m.deadT / 0.25));
      if (m.deadT > 8) {
        // 重生：从地里弹出来
        m.alive = true;
        m.hp = m.maxHp;
        m.home.copy(m.base);
        m.kb.set(0, 0, 0);
        m.kbv.set(0, 0, 0);
        m.spawnT = 0;
        gfx.puff(m.base.clone().setY(0.4), { size: 2, life: 0.9 });
        sparks.ring(m.base.clone().setY(0.08), 30, { speed: [3, 5], colors: PC.rose, i: 3, size: 0.05, life: [0.3, 0.5] });
      }
      continue;
    }
    if (m.spawnT !== undefined && m.spawnT < 0.5) {
      m.spawnT += dt;
      const u = Math.min(1, m.spawnT / 0.45), c1 = 2.2;
      m.group.scale.setScalar(Math.max(0.001, 1 + (c1 + 1) * (u - 1) ** 3 + c1 * (u - 1) ** 2));
    } else m.group.scale.setScalar(1);
    // 被打飞 / 推开后慢慢走回原位
    if ((m.returnT = Math.max(0, (m.returnT || 0) - dt)) <= 0) {
      const to = m.base.clone().sub(m.home).setY(0), d = to.length();
      if (d > 0.08) {
        m.home.addScaledVector(to.divideScalar(d), Math.min(d, 1.3 * dt));
        m.hopT = (m.hopT || 0) - dt;
        if (m.hopT <= 0) {
          m.play('Hop');
          m.hopT = 0.9;
        }
      }
    }
    m.group.rotation.y = Math.atan2(who.x - m.group.position.x, who.z - m.group.position.z);
  }
  // 互相推开，不叠在一起
  const all = enemies();
  for (let i = 0; i < all.length; i++)
    for (let j = i + 1; j < all.length; j++) {
      const a = all[i], b = all[j];
      if (!a.minion && !b.minion) continue;
      const d = b.home.clone().sub(a.home).setY(0), l = d.length(), min = a.radius + b.radius + 0.05;
      if (l < min && l > 1e-4) {
        d.multiplyScalar((min - l) / l);
        if (a.minion && b.minion) {
          a.home.addScaledVector(d, -0.5);
          b.home.addScaledVector(d, 0.5);
        } else (a.minion ? a : b).home.addScaledVector(d, a.minion ? -1 : 1);
      }
    }
}
/** 范围判定：center 周围 reach（按敌人表面算） */
function inRadius(center, reach) {
  return enemies().filter((e) => Math.hypot(e.group.position.x - center.x, e.group.position.z - center.z) - e.radius < reach);
}
/** 线形判定：从 start 沿 dir 长 len、半宽 hw；返回 [敌人, 沿线距离] */
function inLine(start, dir, len, hw) {
  const out = [];
  for (const e of enemies()) {
    const rel = e.group.position.clone().sub(start).setY(0);
    const along = rel.dot(dir), lat = Math.abs(rel.x * dir.z - rel.z * dir.x);
    if (along > -e.radius && along < len + e.radius && lat < hw + e.radius) out.push([e, Math.max(0, along)]);
  }
  return out;
}
/** 以剑士为原点的相对镜头：pos / look 为 [右, 上, 前]（前 = 朝向史莱姆） */
function relCine(keys, back, extra = {}) {
  const R = stick.pose.root.clone().setY(0);
  const f = target.clone().sub(R).setY(0).normalize(), r = new V3(-f.z, 0, f.x);
  const W = (a) => R.clone().addScaledVector(r, a[0]).add(new V3(0, a[1], 0)).addScaledVector(f, a[2]);
  startCine(keys.map((k) => ({ t: k.t, pos: W(k.pos).toArray(), look: W(k.look).toArray(), fov: k.fov })), back);
  Object.assign(G.cine, extra);
}
/** 镰刀横扫的命中（含特效） */
function scytheHit(e, dmg, power, k = 1) {
  if (!e.alive) return;
  const p = hitPointOn(e);
  dealDamage(dmg, 's', power, { enemy: e, at: p.clone().add(new V3(0, 0.5, 0)) });
  slash.flash(p, 1.8 * k, '#ff5470', 0.16, 1.6);
  sparks.burst(p, Math.round(34 * k), { speed: [4, 12], colors: PC.blood.concat(PC.hot), i: 4.5, size: [0.03, 0.07], life: [0.25, 0.55], stretch: 0.035, drag: 3, g: 3 });
  for (let i = 0; i < 6 * k; i++) rose.emitPetal(p.clone(), rv(2.5).add(new V3(0, 1.5, 0)), { life: rr(1, 1.8), drag: 1.5 });
  G.hitstop = Math.max(G.hitstop, 0.035 + 0.015 * k);
  G.shake = Math.max(G.shake, 0.1 + 0.05 * k);
}
/** 环形斩：地面斩痕随镰刀划出来，敌人在镰刀扫到它的那一刻受击 */
function ringSlash(o) {
  const { R, start, dur, radius, y, width, intensity, dmg, power, reach, k, heat, rIn, rOut } = o;
  const U = new V3(Math.cos(start), 0, Math.sin(start)), V = new V3(Math.sin(start), 0, -Math.cos(start));
  const tail = dur > 0.3 ? 2.2 : 2.6;
  slash.arc({ center: R.clone().setY(y), U, V, radius, span: Math.PI * 2, width, dur: dur + 0.32, sweep: dur, core: '#ffe2e8', edge: '#d0002a', intensity, dark: '#22000a', darkA: 0.82, ring: true, tail, sparks: 0.6 });
  slash.arc({ center: R.clone().setY(y - 0.12), U, V, radius: radius + 0.35, span: Math.PI * 2, width: width * 0.35, dur: dur + 0.22, sweep: dur, core: '#ffffff', edge: '#ff3355', intensity: intensity * 1.1, ring: true, tail, sparks: 0.3 });
  gfx.ring(R, { rIn, rOut, start, dir: -1, reveal: dur, heat });
  for (const e of enemies()) {
    const rel = e.group.position.clone().sub(R);
    if (Math.hypot(rel.x, rel.z) - e.radius > reach) continue;
    const a = Math.atan2(rel.z, rel.x);
    const prog = ((((start - a) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2);
    after(prog * dur, () => scytheHit(e, dmg, power, k));
  }
  // 地上沿着斩痕迸出的火星、碎屑与花瓣
  const n = Math.round(36 * k);
  for (let j = 0; j < n; j++) {
    const u = j / n, th = u * Math.PI * 2, d = U.clone().multiplyScalar(Math.cos(th)).addScaledVector(V, Math.sin(th));
    const tan = U.clone().multiplyScalar(-Math.sin(th)).addScaledVector(V, Math.cos(th));
    const q = R.clone().addScaledVector(d, (rIn + rOut) / 2).setY(0.06);
    sparks.emit(q, tan.clone().multiplyScalar(rr(5, 10)).addScaledVector(d, rr(0.5, 2)).add(new V3(0, rr(1, 3), 0)), { color: pick(PC.blood.concat(PC.gold)), i: rr(3, 5), size: rr(0.035, 0.06), life: rr(0.3, 0.6), stretch: 0.03, drag: 2.5, g: 4, delay: u * dur });
    if (j % 4 === 0)
      after(u * dur, () => {
        gfx.debris(q, Math.round(2 * k), { dir: tan, spread: 0.7, speed: [2, 5], up: [2.5, 6], size: [0.04, 0.12] });
        rose.emitPetal(q.clone().setY(0.5), tan.clone().multiplyScalar(rr(2, 4)).add(new V3(0, rr(1, 2.5), 0)), { life: rr(1, 1.8), drag: 1.6 });
        if (j % 8 === 0) gfx.puff(q.clone().setY(0.3), { size: 1.1 * k, life: 0.8, opacity: 0.35, vel: tan.clone().multiplyScalar(1.5) });
      });
  }
}
function addBreath(v) {
  const was = G.breath;
  G.breath = Math.min(1, G.breath + v);
  G.breathFlash = 1;
  if (G.breath >= 1 && was < 1) {
    toast('蔷薇之息已满 · 长按 J 拔刀');
    const c = stick.J.chest.clone();
    sparks.burst(c, 80, { speed: [2, 7], colors: PC.blood.concat(PC.rose, PC.hot), i: 4, size: [0.03, 0.07], life: [0.5, 1.0], drag: 2 });
    for (let i = 0; i < 40; i++) rose.emitPetal(c.clone().add(rv(0.8)), rv(2.5).add(new V3(0, 2, 0)), { life: rr(1.4, 2.4), drag: 1.2 });
    slash.ring(stick.pose.root, 3.6, '#ff3355', 0.6);
  }
}

/* ---------------- 镰刀四段：剑气落地成纹（十字两笔、双环化花、收镰绽放） ---------------- */
// 镰刀只在空中斩，不碰地；斩出的剑气落到地上，痕迹顺着剑气走过的地方一点点显现
let roseArt = null;
function dismissRose() {
  if (!roseArt) return;
  const materials = new Set(), geometries = new Set();
  roseArt.group.traverse((n) => {
    if (n.isMesh) {
      materials.add(n.material);
      geometries.add(n.geometry);
    }
  });
  scene.remove(roseArt.group);
  materials.forEach((m) => m.dispose());
  geometries.forEach((g) => g.dispose());
  roseArt = null;
}
function aerialCamera(stage) {
  // 比原来的远景俯视近：人和糰子都在画面里，镜头被打中时「一顶」才看得出来
  if (stage <= 2) {
    const pos = stage === 1 ? [2.8, 8.4, 12.8] : [-0.6, 9.0, 13.0], look = [-2.0, stage === 1 ? 2.5 : 2.8, 0.4];
    startCine([{ t: 0.35, pos, look, fov: 54 }, { t: 2, pos, look, fov: 54 }], [2.0, 2.9]);
  } else if (stage === 3) {
    const span = Math.max(10, roseArt.radius), pos = [1.0, span * 1.38, span * 1.9], look = [-1.6, 2.9, 0.2];
    startCine([{ t: 0.4, pos, look, fov: 54 }, { t: 2.2, pos, look, fov: 54 }], [2.3, 3.2]);
  } else {
    // 俯冲落地：镜头跟着往下压一点，等落地的那一下
    const span = Math.max(10, roseArt.radius), hi = [1.0, span * 1.38, span * 1.9], lo = [1.2, span * 1.42, span * 1.62];
    startCine([{ t: 0.22, pos: hi, look: [-1.6, 2.9, 0.2], fov: 54 }, { t: 0.66, pos: lo, look: [-1.4, 0.4, 1.4], fov: 54 }, { t: 2.5, pos: lo, look: [-1.2, 0.6, 1.2], fov: 54 }], [2.4, 3.3]);
  }
}
function beginRose() {
  dismissRose();
  const group = new THREE.Group();
  scene.add(group);
  group.position.copy(slime.group.position).setY(0.045);
  roseArt = { group, paths: [], petals: [], radius: 8.8, expires: G.time + 9, bloom: null, burst: null };
}
/** 弧形一斩：空中大斩甩出一道新月形剑气，离开镰刃后一边张大一边放平，整片落到地上，
 *  地上直接留下一道弧形斩痕（不刮地、不拖行）。两笔都从糰子正中斩过，交成一个弯的十字 */
const QI_FLIGHT = 0.2, QI_LAND_S = 2.3;
function arcSlash(which) {
  const art = roseArt;
  if (!art) return;
  art.paths.push({
    which, launch: G.time + (which === 1 ? 0.68 : 0.46), flight: QI_FLIGHT,
    dmg: which === 1 ? SWORD_DMG.scythe.s1 : SWORD_DMG.scythe.s2, power: which === 1 ? 0.95 : 1.15,
    qi: null, from: null, land: null, fwd: null, q0: null, q1: null, landed: null, mark: null, hit: new Set(), boom: false, shatter: false,
  });
  art.expires = G.time + 9;
}
/** 出刃：定下落点和落地时的朝向（凸的一边朝前，两笔各往一边偏一点，交叉成弯十字） */
function launchArc(path) {
  const art = roseArt, tip = stick.J.tip;
  path.from = tip.clone();
  path.land = art.group.position.clone().setY(0.07);
  const fwd = new V3(path.land.x - tip.x, 0, path.land.z - tip.z);
  if (fwd.lengthSq() < 1e-4) fwd.set(1, 0, 0);
  fwd.normalize().applyAxisAngle(Y_UP, path.which === 1 ? 0.62 : -0.62);
  const spread = new V3(-fwd.z, 0, fwd.x), dir = path.land.clone().sub(path.from).normalize();
  path.fwd = fwd;
  path.q0 = qiQuat(dir, spread);
  path.q1 = qiQuat(fwd, spread);
  path.qi = makeQi();
  slash.flash(path.from, 3.4, '#ff5470', 0.2, 2);
  slash.flash(path.from, 1.4, '#fff0e6', 0.1, 2.6);
  sparks.burst(path.from, 46, { speed: [3, 9], colors: PC.blood.concat(PC.hot, PC.gold), i: 4.6, size: [0.03, 0.06], life: [0.2, 0.45], stretch: 0.04, drag: 3 });
  // 出刃的一圈气浪：垂直于剑气飞出去的方向炸开
  sparks.ring(path.from, 40, { normal: dir, r0: 0.25, speed: [6, 11], colors: PC.rose.concat(PC.gold), lift: 0, size: 0.05, stretch: 0.06, life: [0.18, 0.32], drag: 3.5 });
  sparks.burst(path.from, 22, { dir, spread: 0.25, speed: [10, 18], colors: PC.hot.concat(PC.gold), i: 5, size: [0.03, 0.05], life: [0.12, 0.22], stretch: 0.08, drag: 2.5 });
  for (let j = 0; j < 10; j++) rose.emitPetal(path.from.clone().add(rv(0.4)), dir.clone().multiplyScalar(rr(3, 7)).add(rv(2.2)), { life: rr(0.9, 1.6), drag: 1.8 });
  G.shake = Math.max(G.shake, 0.08);
  KICK.fovV -= 6;
  SFX.swing(2.2);
}
// 地上的弧形斩痕：整片新月形的深酒红烙印（越靠刃口越深，内缘撕成一缕缕，中间是顺着弧走的细纹），
// 刃口一道深痕（暗酒红描边、玫红、正中一条金线），刃背再一道细痕
const MARK_FS = `uniform float uA, uHeat, uRev, uT; varying vec2 vUv;
void main(){
  float x = clamp(vUv.x, 0.0, 1.0), o = clamp(vUv.y, 0.0, 1.0), f = abs(x - 0.5) * 2.0;
  if (f > uRev) discard;
  float tip = pow(max(sin(3.14159 * x), 0.0), 0.45);
  float rag = 0.06 * sin(x * 67.0) + 0.04 * sin(x * 23.0 + 1.3) + 0.12;
  float fill = smoothstep(rag, rag + 0.4, o);
  float streak = 0.5 + 0.5 * sin(o * 64.0 + sin(x * 11.0) * 1.4); streak *= streak; streak *= streak;
  float e = abs(o - 0.9);
  float dark = 1.0 - smoothstep(0.07, 0.095, e), pink = 1.0 - smoothstep(0.032, 0.05, e), gold = 1.0 - smoothstep(0.006, 0.016, e);
  float back = 1.0 - smoothstep(0.01, 0.026, abs(o - 0.66 - 0.02 * sin(x * 37.0)));
  vec3 col = mix(vec3(0.05, 0.0, 0.016), vec3(0.24, 0.006, 0.06), fill) * (0.8 + 0.4 * streak);
  float a = fill * (0.36 + 0.3 * streak) * (1.0 - dark);
  a = max(a, back * 0.6);
  col = mix(col, vec3(0.42, 0.02, 0.1), back);
  a = max(a, dark * 0.95);
  col = mix(col, vec3(0.12, 0.008, 0.035), dark);
  col = mix(col, vec3(0.71, 0.06, 0.14), pink);
  col = mix(col, mix(vec3(1.0, 0.71, 0.33), vec3(3.4, 2.6, 2.0), uHeat), gold);
  // 刚落地时整道痕白热，很快冷下来
  float fl = 0.8 + 0.2 * sin(x * 140.0 - uT * 30.0);
  col += vec3(2.6, 0.5, 0.72) * uHeat * fl * (dark * 0.6 + fill * streak * 1.2 + back * 0.6);
  gl_FragColor = vec4(col, clamp(a * tip * uA, 0.0, 1.0));
}`;
/** 落地：剑气整片拍在地上，沿弧线炸开火星和花瓣，弧线压到的糰子都被斩到 */
function arcLand(path) {
  const art = roseArt, S = QI_LAND_S;
  path.landed = G.time;
  const mark = new THREE.Mesh(crescentGeo(QI_R, QI_W, QI_SPAN, 128), new THREE.ShaderMaterial({ uniforms: { uA: { value: 1 }, uHeat: { value: 1 }, uRev: { value: 0 }, uT: { value: 0 } }, vertexShader: QI_VS, fragmentShader: MARK_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  mark.position.copy(path.land).sub(art.group.position).setY(0.014);
  mark.quaternion.copy(path.q1);
  mark.scale.setScalar(S);
  mark.renderOrder = 3;
  art.group.add(mark);
  path.mark = mark;
  const hub = path.land.clone().addScaledVector(path.fwd, -(QI_R - QI_W * 0.5) * S), p = new V3(), out = new V3();
  for (let i = 0; i <= 44; i++) {
    qiEdge(path.qi, i / 44, p, 0.04);
    p.y = 0.1;
    out.copy(p).sub(hub).setY(0).normalize();
    sparks.emit(p, out.clone().multiplyScalar(rr(1.5, 5)).setY(rr(2.5, 6.5)), { color: pick(PC.gold.concat(PC.rose, PC.hot)), i: 4.4, size: rr(0.035, 0.06), stretch: 0.05, life: rr(0.25, 0.5), drag: 2.4, g: 4 });
    sparks.emit(p, out.clone().multiplyScalar(rr(6, 11)).setY(rr(0.3, 1.2)), { color: pick(PC.rose.concat(PC.hot)), i: 4, size: rr(0.03, 0.05), stretch: 0.07, life: rr(0.15, 0.28), drag: 3 });
    if (i % 4 === 0) rose.emitPetal(p.clone().setY(0.3), out.clone().multiplyScalar(rr(1, 3)).setY(rr(2, 4.5)), { life: rr(1, 1.7), drag: 1.5 });
    if (i % 11 === 5) gfx.puff(p.clone().setY(0.25), { size: 1.2, life: 0.6, opacity: 0.3, vel: out.clone().multiplyScalar(1.5) });
  }
  for (const u of [0.04, 0.96]) slash.flash(qiEdge(path.qi, u, p, 0.1).clone().setY(0.2), 1.2, '#ff8eae', 0.12, 1.6);
  slash.flash(path.land.clone().setY(0.25), 2.8, '#ff5c86', 0.16, 1.8);
  slash.ring(path.land, 2.4, '#ff5470', 0.3);
  shockAt(path.land, 0.75);
  arcHits(path);
  G.shake = Math.max(G.shake, 0.16);
  G.hitstop = Math.max(G.hitstop, 0.025);
  KICK.v.y -= 1.4;
  KICK.fovV -= 12;
  SFX.crack(0.9);
  SFX.heavy(0.4);
}
/** 弧线压到的糰子：沿刃身中线取点，离中线不到半个刃宽（加上糰子半径）就算斩到 */
function arcHits(path) {
  const S = QI_LAND_S, N = 36, pts = [], half = [];
  for (let i = 0; i <= N; i++) {
    const u = i / N, w = QI_W * Math.pow(Math.max(0, Math.cos((u - 0.5) * Math.PI)), 0.8);
    pts.push(qiEdge(path.qi, u, new V3(), 0.5));
    half.push(w * 0.5 * S);
  }
  for (const e of enemies()) {
    if (path.hit.has(e) || !e.alive) continue;
    const c = e.group.position;
    let best = Infinity, bi = 0;
    const contact = new V3();
    for (let i = 0; i < N; i++) {
      const a = pts[i], b = pts[i + 1], sx = b.x - a.x, sz = b.z - a.z, L2 = sx * sx + sz * sz;
      const t = L2 > 1e-8 ? clamp(((c.x - a.x) * sx + (c.z - a.z) * sz) / L2, 0, 1) : 0;
      const dx = a.x + sx * t - c.x, dz = a.z + sz * t - c.z, d2 = dx * dx + dz * dz;
      if (d2 < best) {
        best = d2;
        bi = i + t;
        contact.set(a.x + sx * t, 0, a.z + sz * t);
      }
    }
    if (Math.sqrt(best) > e.radius + half[Math.round(bi)] + 0.25) continue;
    path.hit.add(e);
    bladeHit(e, path, path.fwd);
  }
}
/* ---- 剑气（新月形的光刃）：飞行时斜着、落地前放平，整片拍在地上 ---- */
const QI_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const QI_R = 2.3, QI_W = 0.85, QI_SPAN = 2.4;
function crescentGeo(R = QI_R, width = QI_W, span = QI_SPAN, M = 48) {
  const pos = [], uv = [], idx = [];
  for (let i = 0; i <= M; i++) {
    const u = i / M, th = (u - 0.5) * span, w = width * Math.pow(Math.max(0, Math.cos((u - 0.5) * Math.PI)), 0.8), c = Math.cos(th), s = Math.sin(th);
    pos.push(c * R, s * R, 0, c * (R - w) - w * 0.4, s * (R - w), 0);
    uv.push(u, 1, u, 0);
    if (i < M) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  // 原点放在刃的正中：贴地时这一点就是剑气切进地面的地方
  g.translate(-(R - width * 0.5), 0, 0);
  return g;
}
// 注意：所有 pow 的底数都先夹到 ≥ 0，否则在真实显卡上会出 NaN，被泛光放大成黑块
const QI_GLOW_FS = `uniform float uA, uT; uniform vec3 uCore, uEdge; varying vec2 vUv;
void main(){
  float x = clamp(vUv.x, 0.0, 1.0), o = clamp(vUv.y, 0.0, 1.0), fl = abs(x - 0.5);
  float tip = pow(max(sin(3.14159 * x), 0.0), 0.6);
  // 刃上的能量纹：从刃中间往两个尖一道道流出去
  float s1 = 0.5 + 0.5 * sin(fl * 46.0 - uT * 30.0 + o * 6.0), s2 = 0.5 + 0.5 * sin(o * 31.0 + fl * 9.0 - uT * 11.0);
  float st = s1 * s1; st *= st; st *= st;
  float vein = tip * st * smoothstep(0.85, 1.0, s2) * smoothstep(0.2, 0.55, o) * (1.0 - smoothstep(0.86, 0.98, o));
  float body = tip * smoothstep(0.6, 0.97, o);
  // 最外缘一条更白更细的刃线，整体高频闪烁
  float lip = smoothstep(0.9, 1.0, o) * tip;
  float fk = 0.86 + 0.14 * sin(uT * 90.0 + x * 13.0);
  vec3 col = mix(uEdge, uCore, max(smoothstep(0.84, 1.0, o), vein * 0.6)) + uCore * lip * 0.4;
  gl_FragColor = vec4(col, clamp((body + vein * 0.9) * fk * uA, 0.0, 1.3));
}`;
const QI_DARK_FS = `uniform float uA, uT; varying vec2 vUv;
void main(){
  float x = clamp(vUv.x, 0.0, 1.0), o = clamp(vUv.y, 0.0, 1.0);
  float tip = pow(max(sin(3.14159 * x), 0.0), 0.7);
  // 内缘被撕成一缕缕往后飘的气
  float rag = 0.09 * sin(x * 61.0 + uT * 21.0) + 0.06 * sin(x * 23.0 - uT * 13.0) + 0.1;
  // 颜色是线性空间：输出时会转 sRGB 变亮很多，所以这里要压得很暗，在粉色地面上才是一片深酒红
  vec3 col = mix(vec3(0.03, 0.0, 0.008), vec3(0.36, 0.008, 0.07), smoothstep(0.3, 0.95, o));
  gl_FragColor = vec4(col, min(1.0, tip * 1.25) * smoothstep(rag, rag + 0.22, o) * uA);
}`;
// 外面一层暗红的气场，比刃大一圈（场景底色很亮，用压暗的方式才看得出轮廓）
const QI_AURA_FS = `uniform float uA, uT; varying vec2 vUv;
void main(){
  float x = clamp(vUv.x, 0.0, 1.0), o = clamp(vUv.y, 0.0, 1.0);
  float tip = max(sin(3.14159 * x), 0.0), b = 4.0 * o * (1.0 - o);
  float pulse = 0.85 + 0.15 * sin(uT * 40.0 + x * 9.0);
  gl_FragColor = vec4(vec3(0.09, 0.0, 0.025), tip * b * b * 0.3 * pulse * uA);
}`;
// 残影：一片片暗红的刃影，越往后越淡
const QI_ECHO_FS = `uniform float uA; uniform vec3 uCol; varying vec2 vUv;
void main(){
  float x = clamp(vUv.x, 0.0, 1.0), o = clamp(vUv.y, 0.0, 1.0);
  float tip = max(sin(3.14159 * x), 0.0);
  vec3 col = mix(uCol * 0.45, uCol, smoothstep(0.3, 0.95, o));
  gl_FragColor = vec4(col, tip * smoothstep(0.15, 0.6, o) * uA);
}`;
const QI_ECHO = [[0.62, 0xd81a4c], [0.42, 0xb01240], [0.24, 0x8a0c32]];
function makeQi() {
  const geo = crescentGeo(), grp = new THREE.Group();
  const uA = { value: 1 }, uT = { value: G.time };
  const shader = (fs, extra, o = {}) => new THREE.ShaderMaterial({ uniforms: { uA, uT, ...extra }, vertexShader: QI_VS, fragmentShader: fs, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...o });
  const add = { blending: THREE.AdditiveBlending };
  const aura = new THREE.Mesh(geo, shader(QI_AURA_FS, {}));
  const d = new THREE.Mesh(geo, shader(QI_DARK_FS, {}));
  const b = new THREE.Mesh(geo, shader(QI_GLOW_FS, { uCore: { value: new THREE.Color(3.2, 2.6, 2.3) }, uEdge: { value: new THREE.Color(2.4, 0.2, 0.5) } }, add));
  aura.scale.set(1.32, 1.2, 1);
  d.scale.setScalar(1.04);
  aura.renderOrder = 4;
  d.renderOrder = 5;
  b.renderOrder = 6;
  grp.add(aura, d, b);
  // 残影不挂在剑气上：各自按时间落后跟着走
  const echoes = QI_ECHO.map(([k, c]) => {
    const e = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: { uA: { value: 0 }, uCol: { value: new THREE.Color(c) } }, vertexShader: QI_VS, fragmentShader: QI_ECHO_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    e.renderOrder = 4;
    e.visible = false;
    e.userData.k = k;
    roseArt.group.add(e);
    return e;
  });
  Object.assign(grp.userData, { uA, uT, echoes, hist: [] });
  roseArt.group.add(grp);
  return grp;
}
const _qx = new V3(), _qy = new V3(), _qz = new V3(), _qm = new THREE.Matrix4();
/** 剑气朝向：凸的一边朝 fwd，两个尖沿 spread 方向张开 */
function qiQuat(fwd, spread, out = new THREE.Quaternion()) {
  _qx.copy(fwd).normalize();
  _qy.copy(spread).addScaledVector(_qx, -spread.dot(_qx)).normalize();
  _qz.crossVectors(_qx, _qy);
  return out.setFromRotationMatrix(_qm.makeBasis(_qx, _qy, _qz));
}
function placeQi(qi, world, quat, scale, alpha) {
  const ud = qi.userData;
  qi.position.copy(world).sub(roseArt.group.position);
  qi.quaternion.copy(quat);
  qi.scale.setScalar(scale);
  ud.uA.value = alpha;
  ud.uT.value = G.time;
  qi.visible = alpha > 0.001;
  // 残影：记下最近 0.2 秒走过的位置，三片残影各落后 0.03 秒跟着
  const h = ud.hist;
  h.push({ t: G.time, p: qi.position.clone(), q: quat.clone(), s: scale });
  while (h.length > 64 || (h.length > 2 && h[1].t < G.time - 0.2)) h.shift();
  ud.echoes.forEach((e, i) => {
    const want = G.time - 0.03 * (i + 1);
    let s = null;
    for (const x of h) {
      if (x.t > want) break;
      s = x;
    }
    const a = s ? alpha * e.userData.k : 0;
    e.material.uniforms.uA.value = a;
    e.visible = a > 0.001;
    if (!s) return;
    e.position.copy(s.p);
    e.quaternion.copy(s.q);
    e.scale.setScalar(s.s * (1 + 0.07 * (i + 1)));
  });
}
/** 剑气刃口上的一点（u：0–1 从一个尖到另一个尖；depth：0 外缘 → 1 内缘），世界坐标 */
function qiEdge(qi, u, out = new V3(), depth = 0) {
  const th = (u - 0.5) * QI_SPAN, w = QI_W * Math.pow(Math.max(0, Math.cos((u - 0.5) * Math.PI)), 0.8), r = QI_R - w * depth;
  out.set(Math.cos(th) * r - (QI_R - QI_W * 0.5), Math.sin(th) * r, 0);
  return out.multiplyScalar(qi.scale.x).applyQuaternion(qi.quaternion).add(qi.position).add(roseArt.group.position);
}
/** 刃口往后甩出的一缕缕气（火星拉成细丝）和花瓣；back：往后吹的方向 */
function qiWisps(qi, back, n, o = {}) {
  const p = new V3();
  for (let j = 0; j < n; j++) {
    const u = 0.5 + (rnd() - 0.5) * (rnd() < 0.5 ? 0.6 : 1);
    qiEdge(qi, u, p, rr(0.3, 0.9));
    sparks.emit(p, back.clone().multiplyScalar(rr(3, 8)).add(rv(1.2)).add(new V3(0, o.up ?? 0.6, 0)), { color: pick(rnd() < 0.25 ? PC.gold : PC.rose.concat(PC.blood)), i: rr(2.4, 3.6), size: rr(0.03, 0.05), stretch: 0.06, life: rr(0.18, 0.34), drag: 3.2 });
  }
  if (rnd() < (o.petal ?? 0.5)) rose.emitPetal(qiEdge(qi, rr(0.15, 0.85), p, rr(0.1, 0.6)).clone(), back.clone().multiplyScalar(rr(2, 4.5)).add(rv(1)).add(new V3(0, 1, 0)), { life: rr(0.8, 1.5), drag: 1.6, size: rr(0.6, 0.9) });
}
/* ---- 高空 · 双环化花：空中回旋两圈，两道圆环剑气落到地上，再自己变成五瓣花纹 ---- */
const MORPH_VS = `attribute float aAng; attribute float aSide;
uniform float uRc, uRp, uRot, uMorph, uW; varying float vSide, vAng;
float petal(float a){ return 0.69 + 0.31 * pow(max(0.5 + 0.5 * cos(5.0 * a), 1e-5), 0.74); }
vec2 P(float a){ return vec2(cos(a), sin(a)) * mix(uRc, uRp * petal(a - uRot), uMorph); }
void main(){
  vec2 p = P(aAng), t = P(aAng + 0.004) - P(aAng - 0.004);
  vec2 n = normalize(vec2(-t.y, t.x) + 1e-6);
  p += n * aSide * uW;
  vSide = aSide;
  vAng = aAng;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, 0.0, p.y, 1.0);
}`;
const MORPH_FS = `uniform float uA, uHeat; varying float vSide;
void main(){
  float d = abs(vSide);
  vec3 col = mix(vec3(1.0, 0.86, 0.61), vec3(1.0, 0.42, 0.58), smoothstep(0.06, 0.3, d));
  col = mix(col, vec3(0.41, 0.11, 0.22), smoothstep(0.34, 0.7, d));
  col += vec3(1.8, 0.7, 0.8) * uHeat * (1.0 - d);
  gl_FragColor = vec4(col, (1.0 - smoothstep(0.8, 1.0, d)) * uA);
}`;
// 透视：花纹被糰子挡住的部分用 GreaterDepth 再画一遍（只画在被挡住的地方），沿线流动、忽明忽暗，像隔着身体若隐若现
const XRAY_FS = `uniform float uA, uHeat, uT, uX; varying float vSide, vAng;
void main(){
  float d = abs(vSide), core = 1.0 - smoothstep(0.0, 0.95, d), hot = 1.0 - smoothstep(0.0, 0.4, d);
  float flow = 0.5 + 0.5 * sin(vAng * 15.0 - uT * 5.0);
  float flick = 0.5 + 0.5 * sin(uT * 7.3 + sin(uT * 2.9 + vAng * 2.0) * 2.0);
  vec3 col = mix(vec3(0.32, 0.0, 0.07), vec3(3.0, 2.2, 1.9), hot * hot * (0.3 + 0.7 * flow) + uHeat * 0.15);
  float a = core * (0.5 + 0.5 * flow) * (0.45 + 0.55 * flick) * uX * uA * 1.3;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
}`;
// 光幕：花纹成形时沿着花的轮廓升起一圈薄薄的光，直接穿过糰子的身体；被身体挡住的部分同样用透视画得更淡
const CURTAIN_VS = `attribute float aAng; attribute float aH;
uniform float uRc, uRp, uRot, uMorph, uH; varying float vH, vAng;
float petal(float a){ return 0.69 + 0.31 * pow(max(0.5 + 0.5 * cos(5.0 * a), 1e-5), 0.74); }
vec2 P(float a){ return vec2(cos(a), sin(a)) * mix(uRc, uRp * petal(a - uRot), uMorph); }
void main(){
  vec2 p = P(aAng);
  vH = aH;
  vAng = aAng;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p.x, aH * uH, p.y, 1.0);
}`;
const CURTAIN_FS = `uniform float uA, uT, uK, uSee; varying float vH, vAng;
void main(){
  float h = clamp(vH, 0.0, 1.0), fade = (1.0 - h) * (1.0 - h) * smoothstep(0.0, 0.06, h);
  float st = 0.5 + 0.5 * sin(vAng * 46.0 + uT * 2.6); st *= st; st *= st;
  float rise = 0.65 + 0.35 * sin(vAng * 9.0 - uT * 6.0 + h * 5.0);
  float flick = 0.5 + 0.5 * sin(uT * 9.0 + vAng * 3.0 + sin(uT * 3.1) * 1.5);
  vec3 col = mix(vec3(0.34, 0.0, 0.08), vec3(2.4, 1.0, 1.25), st * (1.0 - h) * 0.85);
  float a = (1.0 - h) * smoothstep(0.0, 0.05, h) * (0.45 + 0.55 * st) * rise * (0.4 + 0.6 * flick) * uA * uK * uSee * 0.95;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.8));
}`;
function curtainGeo() {
  const N = 240, ang = [], hh = [], pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    for (const h of [0, 1]) {
      ang.push(a);
      hh.push(h);
      pos.push(0, 0, 0);
    }
    if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aAng', new THREE.Float32BufferAttribute(ang, 1));
  g.setAttribute('aH', new THREE.Float32BufferAttribute(hh, 1));
  g.setIndex(idx);
  return g;
}
function petalRadius(angle) {
  return 0.69 + 0.31 * Math.pow(0.5 + 0.5 * Math.cos(5 * angle), 0.74);
}
/** 地上的一圈：rc 圆的半径；rp、rot 变成花后的大小与转角 */
function morphRing(rc, rp, rot, w) {
  const N = 360, ang = [], side = [], pos = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const a = (i / N) * Math.PI * 2;
    for (const s of [-1, 1]) {
      ang.push(a);
      side.push(s);
      pos.push(0, 0, 0);
    }
    if (i < N) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('aAng', new THREE.Float32BufferAttribute(ang, 1));
  g.setAttribute('aSide', new THREE.Float32BufferAttribute(side, 1));
  g.setIndex(idx);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uRc: { value: rc }, uRp: { value: rp }, uRot: { value: rot }, uMorph: { value: 0 }, uW: { value: w }, uA: { value: 0 }, uHeat: { value: 0 } },
    vertexShader: MORPH_VS, fragmentShader: MORPH_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  mesh.position.y = 0.012;
  mesh.visible = false;
  roseArt.group.add(mesh);
  const u = mat.uniforms;
  Object.assign(u, { uT: { value: 0 }, uX: { value: 0 } });
  // 透视的那一遍：和花纹共用同一组形状参数，抬高一点免得和地面抢深度
  const xr = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { ...u, uW: { value: w * 1.7 } }, vertexShader: MORPH_VS, fragmentShader: XRAY_FS, transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth, side: THREE.DoubleSide }));
  xr.frustumCulled = false;
  xr.renderOrder = 9;
  xr.position.y = 0.06;
  xr.visible = false;
  roseArt.group.add(xr);
  // 光幕：正常一遍 + 被挡住的透视一遍（更淡）
  const cu = { uRc: u.uRc, uRp: u.uRp, uRot: u.uRot, uMorph: u.uMorph, uA: u.uA, uT: u.uT, uH: { value: 0 }, uK: { value: 0 } };
  const cg = curtainGeo(), curtains = [];
  for (const [see, func, order] of [[1, THREE.LessEqualDepth, 7], [0.6, THREE.GreaterDepth, 9]]) {
    const c = new THREE.Mesh(cg, new THREE.ShaderMaterial({ uniforms: { ...cu, uSee: { value: see } }, vertexShader: CURTAIN_VS, fragmentShader: CURTAIN_FS, transparent: true, depthWrite: false, depthFunc: func, side: THREE.DoubleSide }));
    c.frustumCulled = false;
    c.renderOrder = order;
    c.position.y = 0.02;
    c.visible = false;
    roseArt.group.add(c);
    curtains.push(c);
  }
  return { mesh, xr, curtains, cu, u, rc, rp, rot, drop: null, landed: null };
}
/** 曲线上角度 a 处的点（与着色器一致），m 为变花的进度 */
function ringPoint(ring, a, m, out = new V3()) {
  const r = lerp(ring.rc, ring.rp * petalRadius(a - ring.rot), m);
  return out.set(Math.cos(a) * r, 0.05, Math.sin(a) * r).add(roseArt.group.position);
}
function etchFlower() {
  const art = roseArt;
  let reach = 0;
  for (const enemy of enemies()) {
    const p = ePos(enemy);
    reach = Math.max(reach, Math.hypot(p.x - art.group.position.x, p.z - art.group.position.z) + enemy.radius);
  }
  art.radius = Math.max(8.8, (reach + 0.65) / 0.69);
  const R = art.radius;
  // 外圈变成五片大花瓣，内圈转 36° 变成五片小花瓣，正好插在大花瓣之间
  art.rings = [morphRing(R * 0.86, R, 0, 0.18), morphRing(R * 0.5, R * 0.62, Math.PI / 5, 0.14)];
  art.morph = null;
  art.formed = false;
  art.expires = G.time + 9;
}
/** 第 k 圈回旋结束：剑气圆环离开镰刃，一边张大一边落到糰子脚下 */
function dropRing(k) {
  const art = roseArt, ring = art?.rings?.[k - 1];
  if (!ring) return;
  const root = stick.pose.root, tip = stick.J.tip;
  const band = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.8, 1.2, 1.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  const halo = new THREE.Mesh(band.geometry, new THREE.MeshBasicMaterial({ color: 0x5a0d24, transparent: true, opacity: 0.45, depthWrite: false, side: THREE.DoubleSide }));
  halo.scale.set(1.04, 1, 1.04);
  band.add(halo);
  band.renderOrder = 6;
  art.group.add(band);
  ring.drop = { band, t0: G.time, from: new V3(root.x, tip.y, root.z), r0: clamp(Math.hypot(tip.x - root.x, tip.z - root.z), 1.8, 3.4) };
  // 内圈一条更白更细的刃线
  const core = new THREE.Mesh(new THREE.RingGeometry(0.965, 0.985, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 2.7, 2.4), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  core.position.y = 0.01;
  band.add(core);
  slash.flash(tip.clone(), 3.2, '#ff5470', 0.2, 2);
  sparks.ring(new V3(root.x, tip.y, root.z), 60, { normal: new V3(0, 1, 0), r0: ring.drop.r0, speed: [3, 7], colors: PC.rose.concat(PC.gold), lift: 0, size: 0.05, stretch: 0.06, life: [0.2, 0.4], drag: 3 });
  for (let j = 0; j < 12; j++) {
    const a = rnd() * Math.PI * 2;
    rose.emitPetal(new V3(root.x + Math.cos(a) * ring.drop.r0, tip.y, root.z + Math.sin(a) * ring.drop.r0), new V3(-Math.sin(a) * rr(3, 6), rr(-1, 1), Math.cos(a) * rr(3, 6)), { life: rr(1, 1.8), drag: 1.6 });
  }
  KICK.fovV -= 5;
  SFX.swing(2);
}
const RING_DROP = 0.26;
// 圆环落地：砸出一圈痕迹，圈里的糰子都被往中间一压
function landRing(ring, k) {
  const art = roseArt, center = art.group.position.clone().setY(0);
  ring.landed = G.time;
  ring.mesh.visible = true;
  const p = new V3();
  for (let i = 0; i < 90; i++) {
    const a = (i / 90) * Math.PI * 2 + rr(-0.03, 0.03);
    ringPoint(ring, a, 0, p);
    const out = new V3(Math.cos(a), 0, Math.sin(a));
    sparks.emit(p, out.multiplyScalar(rr(1, 4)).setY(rr(2, 6)), { color: pick(PC.gold.concat(PC.rose, PC.hot)), i: 4.4, size: rr(0.035, 0.06), stretch: 0.04, life: rr(0.25, 0.5), drag: 2.4, g: 4 });
    if (i % 9 === 0) {
      gfx.puff(p.clone().setY(0.3), { size: 1.6, life: 0.8, opacity: 0.45 });
      gfx.debris(p, 3, { speed: [1.5, 4], up: [2.5, 5.5], size: [0.03, 0.1], r0: 0.2 });
    }
  }
  slash.ring(center, ring.rc * 1.06, '#ff9ab4', 0.3);
  shockAt(center, k === 2 ? 0.9 : 0.7);
  for (const e of inRadius(center, art.radius)) {
    const c = e.group.position, a = Math.atan2(c.z - center.z, c.x - center.x);
    dealDamage(SWORD_DMG.scythe.ring, 's', 0.6, { enemy: e, from: ringPoint(ring, a, 0), cutDir: false, stop: k === 2 ? 0.06 : 0.04 });
  }
  G.shake = Math.max(G.shake, 0.2);
  KICK.v.y -= 1.6;
  KICK.fovV -= 12;
  SFX.crack(1);
}
// 两个圆自己长成花：结束的一刻整朵花纹亮起来
function formFlower() {
  const art = roseArt, center = art.group.position.clone().setY(0);
  art.formed = true;
  const p = new V3();
  for (const ring of art.rings)
    for (let i = 0; i < 60; i++) {
      ringPoint(ring, (i / 60) * Math.PI * 2, 1, p);
      sparks.emit(p, new V3(rr(-1, 1), rr(2.5, 6), rr(-1, 1)), { color: pick(PC.gold.concat(PC.rose)), i: 4.2, size: rr(0.035, 0.06), life: rr(0.35, 0.6), drag: 2, g: 3 });
      if (i % 3 === 0) rose.emitPetal(p.clone().setY(0.4), new V3(rr(-1.5, 1.5), rr(1.5, 3.5), rr(-1.5, 1.5)), { life: rr(1, 1.8), drag: 1.5 });
    }
  slash.ring(center, art.radius * 1.12, '#ffe2bf', 0.42);
  slash.ring(center, art.radius * 0.6, '#ff8eae', 0.3);
  shockAt(center, 1);
  // 花心升起一根光柱
  sparks.burst(center.clone().setY(0.3), 46, { dir: new V3(0, 1, 0), spread: 0.08, speed: [8, 18], colors: ['#fff1e6', '#ffc2d2', '#ff7a9a'], i: 4.2, size: [0.035, 0.06], life: [0.3, 0.6], stretch: 0.12, drag: 1.6 });
  slash.flash(center.clone().setY(1.6), 5, '#ff8eae', 0.3, 1.6);
  for (const e of inRadius(center, art.radius)) dealDamage(SWORD_DMG.scythe.flower, 's', 0.85, { enemy: e, from: center, cutDir: false, stop: 0.07 });
  G.fxv.flash = Math.max(G.fxv.flash || 0, 0.12);
  G.shake = Math.max(G.shake, 0.24);
  KICK.v.y -= 2;
  KICK.fovV -= 16;
  SFX.crack(1.2);
  SFX.heavy(0.6);
}
function updateFlower(dt) {
  const art = roseArt;
  if (!art.rings) return;
  const center = art.group.position, fade = clamp((art.expires - G.time) / 0.65, 0, 1);
  art.rings.forEach((ring, i) => {
    const d = ring.drop;
    if (d && ring.landed === null) {
      const u = clamp((G.time - d.t0) / RING_DROP, 0, 1), f = u * u;
      const c = d.from.clone().lerp(new V3(center.x, 0.06, center.z), f), r = lerp(d.r0, ring.rc, 1 - (1 - u) ** 2);
      d.band.position.copy(c).sub(center);
      d.band.scale.set(r, 1, r);
      d.band.material.opacity = 0.5 + 0.5 * u;
      if (dt > 0) {
        for (let j = 0; j < 8; j++) {
          const a = rnd() * Math.PI * 2;
          sparks.emit(c.clone().add(new V3(Math.cos(a) * r, 0, Math.sin(a) * r)), new V3(Math.cos(a) * 2, -3 - 4 * u, Math.sin(a) * 2), { color: pick(PC.rose.concat(PC.gold)), i: 4, size: 0.045, life: 0.25, drag: 2 });
        }
        // 圆环还在转：沿切线甩出的细丝和花瓣
        for (let j = 0; j < 10; j++) {
          const a = rnd() * Math.PI * 2, tan = new V3(-Math.sin(a), 0, Math.cos(a));
          sparks.emit(c.clone().add(new V3(Math.cos(a) * r, 0, Math.sin(a) * r)), tan.multiplyScalar(rr(5, 10)).setY(rr(-1, 1.5)), { color: pick(rnd() < 0.3 ? PC.gold : PC.rose.concat(PC.hot)), i: rr(3.6, 5), size: rr(0.03, 0.05), stretch: 0.07, life: rr(0.15, 0.3), drag: 3 });
        }
        if (rnd() < 0.7) {
          const a = rnd() * Math.PI * 2;
          rose.emitPetal(c.clone().add(new V3(Math.cos(a) * r, 0.1, Math.sin(a) * r)), new V3(-Math.sin(a) * rr(2, 4), rr(0.5, 2), Math.cos(a) * rr(2, 4)), { life: rr(0.9, 1.6), drag: 1.6 });
        }
      }
      if (u >= 1) {
        d.band.visible = false;
        landRing(ring, i + 1);
      }
    }
    if (ring.landed === null) return;
    const m = art.morph === null ? 0 : smooth(0, 0.38, G.time - art.morph);
    ring.u.uMorph.value = m;
    ring.u.uHeat.value = Math.exp(-(G.time - ring.landed) * 4) + 0.9 * Math.sin(Math.PI * m) + (art.formed ? Math.exp(-(G.time - art.formedT) * 3) * 0.8 : 0);
    ring.u.uA.value = fade * (art.bloom === null ? 1 : 1 - smooth(0.15, 0.6, G.time - art.bloom));
    ring.u.uT.value = G.time + i * 1.7;
    // 透视：落地后就隔着糰子隐约看得到，变花时更亮
    const since = G.time - ring.landed, formedAge = art.formed ? G.time - art.formedT : -1;
    ring.u.uX.value = smooth(0, 0.2, since) * (0.45 + 0.4 * m + (formedAge >= 0 ? 0.5 * Math.exp(-formedAge * 1.5) : 0));
    ring.xr.visible = ring.u.uA.value > 0.001;
    // 光幕：变花时沿着正在弯折的线升起，成形的一刻冲到最高，然后退成一圈淡淡闪烁的光
    const k = art.morph === null ? 0 : formedAge >= 0 ? 0.28 + 0.72 * Math.exp(-formedAge * 2.2) : 0.85 * m;
    ring.cu.uK.value = k;
    ring.cu.uH.value = (i ? 1.6 : 2.2) * (art.morph === null ? 0 : formedAge >= 0 ? 0.8 + 0.35 * Math.exp(-formedAge * 2.5) : 0.25 + 0.75 * m);
    for (const c of ring.curtains) c.visible = k > 0.001 && ring.u.uA.value > 0.001;
    // 变形时沿着正在弯折的线迸出火星
    if (art.morph !== null && m < 1 && dt > 0)
      for (let j = 0; j < 7; j++) sparks.emit(ringPoint(ring, rnd() * Math.PI * 2, m), new V3(rr(-0.6, 0.6), rr(1.5, 3.5), rr(-0.6, 0.6)), { color: pick(PC.gold.concat(PC.rose)), i: 4, size: 0.045, life: 0.3, drag: 2, g: 3 });
  });
  // 花纹上不停升起细小的光点和花瓣，一直到花开
  if (art.morph !== null && art.bloom === null && dt > 0) {
    const m = smooth(0, 0.38, G.time - art.morph);
    for (const ring of art.rings) {
      for (let j = 0; j < 2; j++) sparks.emit(ringPoint(ring, rnd() * Math.PI * 2, m).add(new V3(0, rr(0, 0.3), 0)), new V3(rr(-0.15, 0.15), rr(0.5, 1.4), rr(-0.15, 0.15)), { color: pick(['#ffe9c4', '#ffd08a', '#ff9ab4', '#ff6f94']), i: rr(2.6, 3.6), size: rr(0.025, 0.045), stretch: 0.01, life: rr(1.0, 1.8), drag: 0.6, g: -0.25 });
      if (rnd() < 0.25) rose.emitPetal(ringPoint(ring, rnd() * Math.PI * 2, m).setY(0.25), new V3(rr(-0.3, 0.3), rr(1.2, 2.4), rr(-0.3, 0.3)), { life: rr(1.2, 2), drag: 1.4, g: 0.3, size: rr(0.6, 0.85) });
    }
  }
  const b = art.rings[1];
  if (art.morph === null && b.landed !== null && (G.time - b.landed >= 0.12 || art.bloom !== null)) art.morph = G.time;
  if (art.morph !== null && !art.formed && (G.time - art.morph >= 0.38 || art.bloom !== null)) {
    if (art.bloom !== null) art.morph = G.time - 0.38;
    art.formedT = G.time;
    formFlower();
  }
}
/* ---- 收镰 · 千瓣初绽：一朵层层叠叠的玫瑰 ----
 * 外面四层各五片花瓣（层层错开 36°、越往里越立起来），中心七片螺旋包着的花苞；
 * 每片花瓣有从根部散开的脉络、丝绸一样的细纹、往外翻卷的边、一圈金色的描边，根部深、边缘浅 */
const BLOOM_VS = `varying vec2 vUv; varying vec3 vN, vV;
void main(){
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vN = mat3(modelMatrix) * normal;
  vV = cameraPosition - wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;
// 花瓣上的脉络：一条主脉 + 从根部扇形散开的侧脉，越往外分得越细
const BLOOM_VEIN = `
float veins(float t, float s){
  float as = abs(s);
  float v1 = abs(fract(s * 3.5 + 0.5) - 0.5) * 2.0;
  float v2 = abs(fract(s * 7.0 + 0.5 + 0.06 * sin(t * 9.0)) - 0.5) * 2.0;
  float v3 = abs(fract(s * 14.0 + 0.5 + 0.08 * sin(t * 13.0 + s * 5.0)) - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.0, 0.1, v1)) * smoothstep(0.04, 0.2, t) * (1.0 - smoothstep(0.7, 0.96, t));
  float b = (1.0 - smoothstep(0.0, 0.08, v2)) * smoothstep(0.25, 0.5, t) * (1.0 - smoothstep(0.78, 0.97, t)) * 0.6;
  float c = (1.0 - smoothstep(0.0, 0.07, v3)) * smoothstep(0.5, 0.72, t) * (1.0 - smoothstep(0.84, 0.98, t)) * 0.35;
  float m = (1.0 - smoothstep(0.0, 0.035, as)) * smoothstep(0.02, 0.12, t) * (1.0 - smoothstep(0.6, 0.92, t));
  return max(max(a, m), max(b, c));
}
float rimDist(float t, float s){ return min((1.0 - t) * 3.0, (1.0 - abs(s)) * 1.5 + (1.0 - smoothstep(0.0, 0.35, t)) * 0.3); }`;
const BLOOM_FS = `uniform float uA, uT, uDeep, uOpen, uSeed; uniform vec3 uBase, uMid, uTip, uRim; varying vec2 vUv; varying vec3 vN, vV;
${BLOOM_VEIN}
void main(){
  float t = clamp(vUv.y, 0.0, 1.0), s = clamp(vUv.x, 0.0, 1.0) * 2.0 - 1.0;
  // 颜色：根部深酒红 → 玫红 → 边缘浅粉
  vec3 col = mix(uBase, uMid, smoothstep(0.0, 0.5, t));
  col = mix(col, uTip, smoothstep(0.5, 1.0, t) * 0.8);
  float vn = veins(t, s);
  col = mix(col, col * vec3(0.45, 0.22, 0.32), vn * 0.6);
  col += uTip * vn * smoothstep(0.4, 0.9, t) * 0.12;
  // 丝绸一样的细纹
  float silk = 0.5 + 0.5 * sin(s * 110.0 + sin(t * 15.0 + uSeed) * 2.5);
  col *= 0.9 + 0.1 * silk;
  // 光照：双面，包裹漫射 + 天鹅绒一样的掠射光 + 逆光透出来的一点亮
  vec3 n = normalize(vN + vec3(0.0, 1e-4, 0.0)), v = normalize(vV + vec3(0.0, 1e-4, 0.0));
  if (!gl_FrontFacing) n = -n;
  vec3 L = normalize(vec3(0.35, 1.0, 0.5));
  float nl = dot(n, L);
  float dif = 0.45 + 0.55 * max(nl, 0.0), thru = max(-nl, 0.0);
  float fres = pow(clamp(1.0 - abs(dot(n, v)), 0.0, 1.0), 3.0);
  float occ = mix(0.3, 1.0, smoothstep(0.0, 0.55, t)) * uDeep;
  col = col * (dif * occ + thru * 0.3) + uTip * fres * 0.3 * uDeep;
  // 边：一圈浅色的卷边，最外一条细金线，金线上有光点沿着边跑
  float d = rimDist(t, s);
  float rim = 1.0 - smoothstep(0.0, 0.09, d), line = 1.0 - smoothstep(0.004, 0.022, d);
  float glint = pow(max(sin(s * 5.0 + t * 3.0 - uT * 2.6 + uSeed), 0.0), 26.0);
  col = mix(col, vec3(1.0, 0.82, 0.74), rim * 0.4);
  col = mix(col, uRim * (0.8 + 1.4 * glint), line * (0.55 + 0.45 * uOpen));
  gl_FragColor = vec4(col, uA * smoothstep(0.0, 0.006, min(1.0 - t, 1.0 - abs(s))));
}`;
// 透视：被糰子挡住的花瓣（尤其是花心）用 GreaterDepth 再画一遍，只剩金边和脉络，忽明忽暗
const BLOOM_XRAY_FS = `uniform float uA, uT, uX, uSeed; uniform vec3 uRim; varying vec2 vUv; varying vec3 vN, vV;
${BLOOM_VEIN}
void main(){
  float t = clamp(vUv.y, 0.0, 1.0), s = clamp(vUv.x, 0.0, 1.0) * 2.0 - 1.0;
  float line = 1.0 - smoothstep(0.0, 0.05, rimDist(t, s)), vn = veins(t, s);
  float flow = 0.5 + 0.5 * sin(t * 11.0 - uT * 4.5 + uSeed);
  float flick = 0.55 + 0.45 * sin(uT * 7.0 + uSeed * 3.0 + sin(uT * 2.3) * 2.0);
  vec3 col = mix(vec3(0.3, 0.0, 0.07), uRim, clamp(line * 0.85 + vn * flow * 0.45, 0.0, 1.0));
  float a = (0.16 + line * 0.75 + vn * 0.4 * flow) * flick * uX * uA;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.9));
}`;
/** 一片花瓣（沿 +x 伸出去）：R 长度、hw 半张角；cup 往上兜、curl 两侧往上卷、roll 边缘往外翻 */
function petalGeo(R, hw, o) {
  const rows = 28, cols = 32, pos = [], uv = [], idx = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    // 宽度：根部是窄窄的瓣爪，往上很快张开，顶上圆、正中一点点心形的凹
    const wid = 0.22 + 0.78 * Math.pow(Math.sin((Math.min(1, t * 1.3) * Math.PI) / 2), 0.75);
    for (let j = 0; j <= cols; j++) {
      const s = (j / cols) * 2 - 1, ss = s * s, a = s * hw * wid;
      const top = 1 - 0.15 * ss - 0.045 * Math.exp(-ss * 28) + 0.015 * Math.sin(s * 11 + o.seed);
      const r = (o.base + (1 - o.base) * t) * R * (t > 0.6 ? lerp(1, top, (t - 0.6) / 0.4) : 1);
      const rollT = smooth(0.68, 1, t), rollS = smooth(0.62, 1, Math.abs(s));
      let y = R * (o.cup * t * t + o.curl * ss * Math.sin(t * Math.PI * 0.9));
      y -= R * o.roll * (rollT * rollT * (0.7 + 0.3 * ss) + 0.55 * rollS * rollS * t);
      y += R * o.wave * Math.sin(s * 6.5 + t * 4 + o.seed) * t * t;
      // 一边高一边低：相邻两片花瓣交叠时一片稳稳压着另一片（风车一样），不会互相闪
      y += R * 0.012 * s * t;
      pos.push(r * Math.cos(a), y, r * Math.sin(a));
      uv.push(j / cols, t);
      if (i && j) {
        const n = i * (cols + 1) + j;
        idx.push(n - cols - 2, n - cols - 1, n, n - cols - 2, n, n - 1);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// 由外到内：长度比例、半张角、每层片数、起始转角、开好时立起的角度、形状、颜色（根 / 中 / 边）、开的先后
const BLOOM_LAYERS = [
  { k: 1, hw: 0.7, n: 5, rot: 0, tilt: 0.07, cup: 0.05, curl: 0.045, roll: 0.03, wave: 0.006, base: 0.08, deep: 1, delay: 0, cols: [0x8a1640, 0xe8526f, 0xffc8bc] },
  { k: 0.78, hw: 0.72, n: 5, rot: Math.PI / 5, tilt: 0.3, cup: 0.07, curl: 0.07, roll: 0.035, wave: 0.008, base: 0.08, deep: 0.92, delay: 0.07, cols: [0x7a1239, 0xe44d72, 0xffc6bc] },
  { k: 0.57, hw: 0.76, n: 5, rot: 0.14, tilt: 0.55, cup: 0.1, curl: 0.1, roll: 0.04, wave: 0.01, base: 0.09, deep: 0.82, delay: 0.14, cols: [0x6a0c30, 0xd13a63, 0xffb2b0] },
  { k: 0.39, hw: 0.8, n: 5, rot: Math.PI / 5 + 0.16, tilt: 0.82, cup: 0.13, curl: 0.14, roll: 0.045, wave: 0.01, base: 0.1, deep: 0.72, delay: 0.2, cols: [0x5a0828, 0xbd2854, 0xff9ea4] },
];
const BLOOM_OPEN = 0.46, BLOOM_HOLD = 1.05;
const easeBack = (u) => 1 + 2.2 * (u - 1) ** 3 + 1.2 * (u - 1) ** 2;
function openRose() {
  const art = roseArt;
  if (!art || art.bloom !== null) return;
  art.bloom = G.time;
  art.expires = G.time + BLOOM_HOLD + 1.0;
  art.bloomFx = { peak: false, layer: -1 };
  const R = art.radius, rim = new THREE.Color(2.7, 1.95, 1.35);
  const addPetal = (geo, L, ang, o) => {
    const pivot = new THREE.Group();
    pivot.rotation.y = ang;
    pivot.position.y = 0.11 + o.layer * 0.03;
    art.group.add(pivot);
    const seed = rr(0, 6.28), cols = L.cols.map((c) => new THREE.Color(c));
    const u = { uA: { value: 1 }, uT: { value: 0 }, uDeep: { value: L.deep }, uOpen: { value: 0 }, uSeed: { value: seed }, uBase: { value: cols[0] }, uMid: { value: cols[1] }, uTip: { value: cols[2] }, uRim: { value: rim }, uX: { value: 0 } };
    const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: BLOOM_VS, fragmentShader: BLOOM_FS, transparent: true, side: THREE.DoubleSide }));
    mesh.renderOrder = 7;
    mesh.visible = false;
    mesh.position.x = o.off || 0;
    pivot.add(mesh);
    const xr = new THREE.Mesh(geo, new THREE.ShaderMaterial({ uniforms: u, vertexShader: BLOOM_VS, fragmentShader: BLOOM_XRAY_FS, transparent: true, depthWrite: false, depthFunc: THREE.GreaterDepth, side: THREE.DoubleSide }));
    xr.renderOrder = 6;
    xr.visible = false;
    mesh.add(xr);
    art.petals.push({ mesh, xr, u, tilt: L.tilt, closed: o.closed ?? 1.45, delay: L.delay + (o.jit || 0), len: R * L.k, off: o.off || 0, layer: o.layer, seed, spin: rnd() < 0.5 ? -1 : 1 });
  };
  BLOOM_LAYERS.forEach((L, li) => {
    const geo = petalGeo(R * L.k, L.hw, { ...L, seed: li * 1.7 });
    for (let i = 0; i < L.n; i++) addPetal(geo, L, L.rot + (i * Math.PI * 2) / L.n, { layer: li, jit: i * 0.012 });
  });
  // 花心：七片小花瓣按黄金角一圈圈螺旋包起来，越里越小、越立
  for (let i = 0; i < 7; i++) {
    const f = i / 6, L = { k: lerp(0.24, 0.13, f), hw: lerp(0.95, 1.15, f), tilt: lerp(1.18, 1.42, f), cup: 0.16, curl: 0.2, roll: lerp(0.03, 0.01, f), wave: 0.006, base: 0.05, deep: lerp(0.66, 0.52, f), delay: 0.26 + 0.025 * i, cols: [0x4a0520, 0xa31a46, 0xf58394] };
    addPetal(petalGeo(R * L.k, L.hw, { ...L, seed: 9 + i }), L, 0.4 + i * 2.39996, { layer: 4, off: R * 0.018 * (1 - f), closed: 1.52 });
  }
  // 花下一圈影子，把花从粉色的地面上托出来
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(R * 1.1, 96).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { uA: { value: 0 }, uR: { value: R * 1.1 } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uA; uniform float uR; varying vec2 vP;
void main(){ float r = length(vP) / uR; gl_FragColor = vec4(0.07, 0.0, 0.02, uA * 0.42 * (1.0 - smoothstep(0.55, 1.0, r))); }`,
    transparent: true, depthWrite: false,
  }));
  shadow.position.y = 0.02;
  shadow.renderOrder = 5;
  art.group.add(shadow);
  art.bloomShadow = shadow;
}
/** 花开的过程：一层层由外往里打开，开足了轻轻呼吸，花上闪着细碎的光、花心飘起金粉；BLOOM_HOLD 秒后引爆 */
function updateBloom(dt) {
  const art = roseArt, age = G.time - art.bloom, R = art.radius, center = art.group.position;
  if (age >= BLOOM_HOLD && art.burst === null) detonateRose(art);
  const blast = art.burst === null ? 0 : clamp((G.time - art.burst) / 0.55, 0, 1), fx = art.bloomFx;
  art.bloomShadow.material.uniforms.uA.value = smooth(0, 0.4, age) * (1 - blast);
  for (const P of art.petals) {
    const a = age - P.delay, open = smooth(0, BLOOM_OPEN, a), grow = smooth(0, BLOOM_OPEN * 0.7, a);
    P.mesh.visible = a > 0 && blast < 1;
    P.xr.visible = P.mesh.visible;
    const breathe = 0.022 * Math.sin(G.time * 3.1 + P.seed) * open;
    P.mesh.rotation.z = lerp(P.closed, P.tilt, easeBack(open)) + breathe - blast * (0.5 + P.tilt * 0.6);
    P.mesh.rotation.x = blast * blast * P.spin * 1.6;
    const sc = 0.12 + 0.88 * grow;
    P.mesh.scale.set(sc * (1 + 0.15 * blast), (0.25 + 0.75 * grow) * (1 - 0.5 * blast), sc * (1 + 0.15 * blast));
    P.mesh.position.y = blast * (2.2 - 1.6 * blast) * (1 + P.layer * 0.25);
    P.mesh.position.x = P.off + P.len * 0.5 * blast;
    P.u.uA.value = (1 - blast) * smooth(0, 0.08, a);
    P.u.uT.value = G.time;
    P.u.uOpen.value = open;
    P.mesh.material.depthWrite = blast === 0;
    // 透视：花心埋在糰子底下，隔着身体看得到金边和脉络
    P.u.uX.value = (0.55 + 0.35 * Math.exp(-Math.max(0, age - 0.75) * 2)) * open;
  }
  if (!(dt > 0) || blast > 0) return;
  // 每一层开始打开时，沿着它的边扬起一圈光点和花瓣
  const li = BLOOM_LAYERS.findIndex((L, i) => i > fx.layer && age >= L.delay);
  if (li >= 0) {
    fx.layer = li;
    const L = BLOOM_LAYERS[li], r = R * L.k * 0.5;
    sparks.ring(center.clone().setY(0.4 + li * 0.5), 40, { normal: new V3(0, 1, 0), r0: r * 0.3, speed: [3, 7], colors: ['#fff1e0', '#ffc2d2', '#ff8eae', '#ffd08a'], lift: 1.2, size: 0.045, stretch: 0.04, life: [0.3, 0.6], drag: 2.4 });
    SFX.swing(0.6 + li * 0.15);
  }
  // 开足的一刻：花心一道光、外缘一圈光环
  if (!fx.peak && age >= 0.78) {
    fx.peak = true;
    slash.flash(center.clone().setY(1.2), 4.5, '#ffb3c6', 0.28, 1.6);
    slash.ring(center, R * 1.08, '#ffe2bf', 0.4);
    shockAt(center, 0.6);
    sparks.burst(center.clone().setY(0.6), 40, { dir: new V3(0, 1, 0), spread: 0.12, speed: [6, 14], colors: ['#fff1e6', '#ffd08a', '#ffc2d2'], i: 4, size: [0.03, 0.055], life: [0.4, 0.8], stretch: 0.08, drag: 1.6 });
    SFX.heavy(0.35);
  }
  // 花瓣上一闪一闪的细碎光点（像露水），花心不停飘起金粉
  const opened = smooth(0, 0.5, age);
  for (let j = 0; j < 7 * opened; j++) {
    const ang = rnd() * Math.PI * 2, d = R * Math.sqrt(rr(0.04, 0.85)) * petalRadius(ang);
    sparks.emit(center.clone().add(new V3(Math.cos(ang) * d, rr(0.3, 0.9) + (1 - d / R) * 1.6, Math.sin(ang) * d)), new V3(rr(-0.1, 0.1), rr(0.1, 0.4), rr(-0.1, 0.1)), { color: pick(['#fff6ea', '#ffe2b8', '#ffc9d6']), i: rr(3, 4.4), size: rr(0.02, 0.04), life: rr(0.18, 0.4), drag: 2 });
  }
  for (let j = 0; j < 3; j++) {
    const ang = rnd() * Math.PI * 2, d = R * rr(0, 0.12);
    sparks.emit(center.clone().add(new V3(Math.cos(ang) * d, rr(1, 2.2), Math.sin(ang) * d)), new V3(rr(-0.4, 0.4), rr(1, 2.6), rr(-0.4, 0.4)), { color: pick(['#ffd08a', '#ffe9c4', '#ffb070']), i: rr(2.8, 3.8), size: rr(0.025, 0.04), life: rr(0.8, 1.5), drag: 0.8, g: -0.3 });
  }
  if (rnd() < 0.35 * opened) rose.emitPetal(center.clone().add(new V3(rr(-1, 1) * R * 0.5, rr(0.5, 1.5), rr(-1, 1) * R * 0.5)), new V3(rr(-0.6, 0.6), rr(0.8, 1.8), rr(-0.6, 0.6)), { life: rr(1.2, 2), drag: 1.4, g: 0.25, size: rr(0.6, 0.85) });
}
// 花开足之后引爆：整朵花炸开、地面沿五个花瓣裂开，所有糰子被掀起来
function detonateRose(art) {
  art.burst = G.time;
  const center = art.group.position.clone(), r = art.radius;
  slash.ring(center, r * 1.32, '#ff8eae', 0.46);
  slash.ring(center, r * 1.06, '#ffe2bf', 0.26);
  slash.ring(center, r * 0.5, '#fff1e0', 0.2);
  shockAt(center, 1.5);
  for (let i = 0; i < 140; i++) {
    const a = i * 2.399963, rim = r * petalRadius(a), d = rim * (0.24 + 0.73 * Math.sqrt((i + 0.5) / 140));
    const dir = new V3(Math.cos(a), 0, Math.sin(a)), p = center.clone().addScaledVector(dir, d);
    p.y += 0.24;
    rose.emitPetal(p, dir.clone().multiplyScalar(rr(6, 14)).add(new V3(-dir.z * 1.5, rr(2, 6.5), dir.x * 1.5)), { life: rr(0.6, 1.5), drag: 1.5, g: 1.6 });
    sparks.emit(p, dir.multiplyScalar(rr(12, 22)).setY(rr(1, 5)), { color: pick(PC.gold.concat(PC.rose, PC.hot)), i: 3.6, size: 0.06, stretch: 0.075, life: 0.42, drag: 1.8 });
  }
  for (let i = 0; i < 5; i++) {
    const a = (i * Math.PI * 2) / 5 + rr(-0.08, 0.08);
    gfx.crack(center, new V3(Math.cos(a), 0, Math.sin(a)), { len: r * 0.92, width: 3.2, r0: 2.4, reveal: 0.2, heat: 2.4, life: 7, decay: 0.55 });
  }
  gfx.puff(center.clone().setY(0.6), { size: 6, life: 1.5, opacity: 0.5 });
  gfx.debris(center, 46, { speed: [4, 12], up: [5, 12], size: [0.06, 0.22], r0: r * 0.45 });
  for (const enemy of inRadius(center, r)) dealDamage(SWORD_DMG.scythe.bloom, 'crit', 1.7, { enemy, groundBloom: true, lift: 1, stop: 0.17, from: center.clone().setY(0), cutDir: false });
  G.shake = Math.max(G.shake, 0.45);
  G.fxv.flash = Math.max(G.fxv.flash || 0, 0.24);
  slowmo(0.28, 0.5);
  KICK.v.y -= 3.2;
  KICK.fovV -= 34;
  SFX.heavy(1.5);
  SFX.crack(1.4);
}
// 剑气斩进糰子：从弧线压下来的那一侧切进去、顺着剑气飞的方向把它推开
function bladeHit(e, path, dir) {
  const c = ePos(e), k = e.minion ? 0.8 : 1;
  const contact = c.clone().addScaledVector(dir, -e.radius * 0.72);
  contact.y = Math.max(0.35, c.y * 0.75);
  dealDamage(path.dmg, 's', path.power * k, { enemy: e, from: contact.clone().addScaledVector(dir, -2), contact, knock: dir, cutDir: dir.clone().setY(0.3).normalize(), at: c.clone().add(new V3(0, 0.6, 0)), stop: e.minion ? 0.05 : undefined });
  slash.flash(contact, 2.2 * k, '#ff5470', 0.16, 1.7);
  sparks.burst(contact, Math.round(44 * k), { dir, spread: 0.7, speed: [5, 14], colors: PC.blood.concat(PC.hot), i: 4.8, size: [0.03, 0.07], life: [0.25, 0.55], stretch: 0.04, drag: 3, g: 3 });
  for (let i = 0; i < 8 * k; i++) rose.emitPetal(contact.clone(), dir.clone().multiplyScalar(rr(2, 5)).add(rv(1.5)).add(new V3(0, 1.5, 0)), { life: rr(1, 1.8), drag: 1.5 });
  G.shake = Math.max(G.shake, 0.16 + 0.06 * path.power);
}
// 镰刀四段在空中滑行时：身后拖一串花瓣和细碎的光，速度越快越多，像舞裙带起的风
const grace = { prev: null, acc: 0 };
function updateGrace(dt) {
  const on = ['s1', 's2', 's3', 's4'].includes(stick.current);
  if (!on || !(dt > 0)) {
    grace.prev = null;
    return;
  }
  const J = stick.J, now = J.pelvis.clone();
  if (!grace.prev) {
    grace.prev = now;
    return;
  }
  const vel = now.clone().sub(grace.prev).divideScalar(dt), speed = vel.length();
  grace.prev = now;
  if (speed < 1.2 || speed > 60) return;
  grace.acc += dt * Math.min(speed, 14) * 2.2;
  const back = vel.clone().normalize().negate();
  while (grace.acc >= 1) {
    grace.acc -= 1;
    const from = pick([J.toeL, J.toeR, J.pelvis, J.chest, J.hL]).clone().add(rv(0.12));
    rose.emitPetal(from, back.clone().multiplyScalar(rr(0.6, 1.8)).add(rv(0.5)).add(new V3(0, rr(-0.2, 0.4), 0)), { life: rr(0.9, 1.7), drag: 2.2, g: 0.5, size: rr(0.55, 0.85), spin: 0.8 });
    sparks.emit(from, back.clone().multiplyScalar(rr(1, 3)).add(rv(0.4)), { color: pick(PC.rose.concat(PC.gold)), i: rr(2.4, 3.4), size: rr(0.025, 0.04), stretch: 0.02, life: rr(0.35, 0.7), drag: 2.5, g: 0.6 });
  }
}
/* ---- 腰后两条丝带：镰刀在手时挂在腰后，跟着身体飘（verlet 链，跟随者约束） ---- */
const RIB_N = 28, RIB_SEG = 0.135;
const RIB_FS = `uniform float uA, uT; varying vec2 vUv;
void main(){
  float u = clamp(vUv.x, 0.0, 1.0), v = clamp(vUv.y, 0.0, 1.0), e = min(v, 1.0 - v) * 2.0;
  float rim = 1.0 - smoothstep(0.0, 0.35, e);
  float wave = 0.5 + 0.5 * sin(u * 16.0 - uT * 5.0);
  vec3 col = mix(vec3(0.26, 0.0, 0.055), vec3(0.8, 0.05, 0.19), wave * (1.0 - u * 0.4));
  col += vec3(2.4, 1.5, 0.7) * rim * (0.3 + 0.7 * (1.0 - u));
  float a = (1.0 - u * u) * smoothstep(0.0, 0.12, e + 0.06) * uA;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.95));
}`;
class Ribbon {
  constructor(side) {
    this.side = side;
    this.P = Array.from({ length: RIB_N }, () => new V3());
    this.O = this.P.map(() => new V3());
    this.ok = false;
    const uv = [], idx = [];
    for (let i = 0; i < RIB_N; i++) {
      uv.push(i / (RIB_N - 1), 0, i / (RIB_N - 1), 1);
      if (i < RIB_N - 1) idx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(RIB_N * 6), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    this.mat = new THREE.ShaderMaterial({ uniforms: { uA: { value: 0 }, uT: { value: 0 } }, vertexShader: QI_VS, fragmentShader: RIB_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 3;
    this.mesh.visible = false;
    scene.add(this.mesh);
  }
  update(dt, anchor, back, alpha) {
    const P = this.P, O = this.O, t = G.time, sd = this.side;
    if (!this.ok || P[0].distanceTo(anchor) > 4) {
      P.forEach((p, i) => {
        p.copy(anchor).addScaledVector(back, i * RIB_SEG * 0.6);
        p.y = Math.max(0.03, p.y - i * RIB_SEG * 0.8);
        O[i].copy(p);
      });
      this.ok = true;
    }
    if (dt > 0) {
      const h = Math.min(dt, 1 / 30), h2 = h * h;
      P[0].copy(anchor);
      O[0].copy(anchor);
      for (let i = 1; i < RIB_N; i++) {
        const p = P[i], o = O[i], fl = Math.sin(t * 7 + i * 0.7 + sd * 2) * 0.9;
        const vx = (p.x - o.x) * 0.95, vy = (p.y - o.y) * 0.95, vz = (p.z - o.z) * 0.95;
        o.copy(p);
        p.x += vx + (back.x * 3.2 - back.z * fl * sd * 1.6) * h2;
        p.y += vy + (-2.2 + Math.cos(t * 5 + i * 0.9) * 1.6) * h2;
        p.z += vz + (back.z * 3.2 + back.x * fl * sd * 1.6) * h2;
        if (p.y < 0.03) p.y = 0.03;
      }
      for (let i = 1; i < RIB_N; i++) {
        const a = P[i - 1], b = P[i], d = b.clone().sub(a), L = d.length() || 1e-4;
        b.copy(a).addScaledVector(d, RIB_SEG / L);
      }
    }
    // 朝镜头展开，再沿长度拧一拧，像真的绸带在翻
    const pos = this.mesh.geometry.attributes.position, T = new V3(), view = new V3(), side = new V3(), bi = new V3();
    for (let i = 0; i < RIB_N; i++) {
      T.subVectors(P[Math.min(RIB_N - 1, i + 1)], P[Math.max(0, i - 1)]).normalize();
      view.subVectors(camera.position, P[i]).normalize();
      side.crossVectors(T, view).normalize();
      bi.crossVectors(T, side);
      const th = Math.sin(i * 0.35 - t * 3 + sd) * 0.9, u = i / (RIB_N - 1), w = 0.11 * (1 - 0.4 * u) * Math.min(1, 0.4 + i * 0.3);
      side.multiplyScalar(Math.cos(th)).addScaledVector(bi, Math.sin(th)).multiplyScalar(w);
      pos.setXYZ(i * 2, P[i].x - side.x, P[i].y - side.y, P[i].z - side.z);
      pos.setXYZ(i * 2 + 1, P[i].x + side.x, P[i].y + side.y, P[i].z + side.z);
    }
    pos.needsUpdate = true;
    this.mat.uniforms.uA.value = alpha;
    this.mat.uniforms.uT.value = t;
    this.mesh.visible = alpha > 0.01;
  }
}
let ribbons = null, ribbonA = 0;
function updateRibbons(dt) {
  if (!ribbons) ribbons = [new Ribbon(-1), new Ribbon(1)];
  const want = stick.group.visible && (G.scythe || ['scast', 's1', 's2', 's3', 's4'].includes(stick.current)) ? 1 : 0;
  ribbonA = lerp(ribbonA, want, 1 - Math.exp(-(dt > 0 ? dt : 0) * (want ? 4 : 6)));
  if (ribbonA < 0.01 && !want) {
    for (const r of ribbons) {
      r.mesh.visible = false;
      r.ok = false;
    }
    return;
  }
  const yaw = stick.pose.yaw, fwd = new V3(-Math.sin(yaw), 0, -Math.cos(yaw)), right = new V3(-fwd.z, 0, fwd.x), back = fwd.clone().negate();
  ribbons.forEach((r, k) => {
    const anchor = stick.J.pelvis.clone().addScaledVector(back, 0.13).addScaledVector(right, r.side * 0.08).add(new V3(0, -0.04, 0));
    r.update(dt, anchor, back, ribbonA);
    // 甩得快时，丝带末端散出细碎的光
    if (dt > 0 && rnd() < 0.25 * ribbonA) {
      const tail = r.P[RIB_N - 1], prev = r.O[RIB_N - 1];
      if (tail.distanceTo(prev) / dt > 3) sparks.emit(tail, rv(0.5), { color: pick(PC.gold.concat(PC.rose)), i: 2.8, size: 0.03, life: rr(0.3, 0.6), drag: 2, g: -0.3 });
    }
  });
}
// 第三段回旋：身边卷起一圈花瓣旋风
function petalVortex(dt) {
  if (stick.current !== 's3' || !(dt > 0) || stick.t < 0.34 || stick.t > 1.32) return;
  const c = stick.J.pelvis;
  for (let j = 0; j < 3; j++) {
    const a = stick.t * 15 + j * 2.09 + rr(-0.2, 0.2), r = rr(1.0, 1.6);
    const dir = new V3(Math.cos(a), 0, Math.sin(a)), tan = new V3(-dir.z, 0, dir.x);
    const p = c.clone().addScaledVector(dir, r).add(new V3(0, rr(-0.7, 0.9), 0));
    rose.emitPetal(p, tan.clone().multiplyScalar(rr(5, 8)).addScaledVector(dir, rr(0.5, 1.5)).add(new V3(0, rr(-0.5, 1), 0)), { life: rr(0.7, 1.3), drag: 1.8, g: 0.6, size: rr(0.6, 0.9) });
    sparks.emit(p, tan.multiplyScalar(rr(6, 10)).addScaledVector(dir, 1), { color: pick(PC.rose.concat(PC.gold)), i: rr(2.6, 3.6), size: 0.035, stretch: 0.05, life: rr(0.2, 0.4), drag: 2.4 });
  }
}
// 在空中踩一步：脚下泛起一圈光的涟漪
function airStep(at, k = 1) {
  slash.ring(at, 1.9 * k, '#ff8fab', 0.36, true);
  slash.ring(at, 1.1 * k, '#ffe6d6', 0.24, true);
  sparks.ring(at, 30, { normal: new V3(0, 1, 0), r0: 0.3, speed: [3, 6], colors: PC.rose.concat(PC.gold), lift: 0, size: 0.04, stretch: 0.04, life: [0.2, 0.4], drag: 3 });
  for (let j = 0; j < 8; j++) {
    const a = rnd() * Math.PI * 2;
    rose.emitPetal(at.clone().add(new V3(Math.cos(a) * 0.4, 0, Math.sin(a) * 0.4)), new V3(Math.cos(a) * rr(1.5, 3), rr(-1.5, -0.3), Math.sin(a) * rr(1.5, 3)), { life: rr(0.9, 1.5), drag: 1.6 });
  }
  SFX.swing(0.8);
}
/* ---- 冲击波：画面上以命中点为圆心扩散的一圈折射 ---- */
G.shock = null;
function shockAt(pos, k = 1) {
  G.shock = { t: G.real, pos: pos.clone(), k };
}
function updateShock() {
  const sh = G.shock;
  if (!sh) {
    SU.uShock.value = 0;
    return;
  }
  const age = G.real - sh.t, life = 0.6;
  if (age >= life) {
    G.shock = null;
    SU.uShock.value = 0;
    return;
  }
  const c = sh.pos.clone().project(camera);
  SU.uShockC.value.set(c.x * 0.5 + 0.5, c.y * 0.5 + 0.5);
  SU.uShockR.value = 0.03 + age * 1.15;
  SU.uShock.value = sh.k * (1 - age / life) ** 1.5;
}
function updateRose(dt) {
  const art = roseArt;
  if (!art) return;
  if (G.time >= art.expires) {
    dismissRose();
    return;
  }
  const fade = clamp((art.expires - G.time) / 0.65, 0, 1), q = new THREE.Quaternion();
  // 两道弧痕在花纹成形时淡出
  const crossA = fade * (art.morph == null ? 1 : 1 - smooth(0, 0.4, G.time - art.morph));
  for (const path of art.paths) {
    if (G.time < path.launch) continue;
    // ---- 空中大斩：剑气离开镰刃 ----
    if (!path.qi) launchArc(path);
    if (path.landed === null) {
      // 飞行：越飞越快、越飞越大，从斜着慢慢放平，整片落到糰子脚下
      const u = clamp((G.time - path.launch) / path.flight, 0, 1), f = u * u * 0.45 + u * 0.55;
      const pos = path.from.clone().lerp(path.land, f), dir = path.land.clone().sub(path.from).normalize();
      q.copy(path.q0).slerp(path.q1, smooth(0.1, 0.92, u));
      placeQi(path.qi, pos, q, lerp(0.7, QI_LAND_S, f), 0.65 + 0.35 * u);
      if (dt > 0) {
        for (let j = 0; j < 4; j++) sparks.emit(pos.clone().add(rv(0.4)), dir.clone().multiplyScalar(-4).add(rv(1)), { color: pick(PC.blood.concat(PC.hot)), i: 4.2, size: rr(0.03, 0.05), stretch: 0.03, life: rr(0.15, 0.3), drag: 3 });
        qiWisps(path.qi, dir.clone().negate(), 6, { up: 0.2, petal: 0.45 });
        // 飞到一半破空：一圈音爆
        if (!path.boom && u >= 0.5) {
          path.boom = true;
          sparks.ring(pos, 30, { normal: dir, r0: 0.5, speed: [4, 7], colors: ['#ffe9df', '#ff9ab4', '#ff5c86'], lift: 0, size: 0.045, stretch: 0.05, life: [0.15, 0.26], drag: 4 });
          slash.flash(pos, 2.2, '#ff7a9a', 0.1, 1.6);
        }
      }
      if (u < 1) continue;
      arcLand(path);
    }
    // ---- 落地之后：剑气在地上亮一下、往上散成光丝，地上的弧痕从白热冷下来 ----
    const age = G.time - path.landed, k = clamp(age / 0.42, 0, 1);
    placeQi(path.qi, path.land.clone().add(new V3(0, k * 0.35, 0)), path.q1, QI_LAND_S * (1 + 0.07 * k), (1 - k) ** 1.6);
    if (dt > 0 && k < 1) qiWisps(path.qi, path.fwd.clone().multiplyScalar(0.35).setY(1).normalize(), Math.round(7 * (1 - k)), { up: 1.2, petal: 0.35 });
    if (!path.shatter && k >= 0.4) {
      path.shatter = true;
      const pt = new V3();
      for (let j = 0; j < 40; j++) {
        qiEdge(path.qi, j / 39, pt, rr(0, 0.7));
        sparks.emit(pt, path.fwd.clone().multiplyScalar(rr(0.5, 2)).add(rv(1.2)).add(new V3(0, rr(2, 4.5), 0)), { color: pick(PC.rose.concat(PC.gold, PC.hot)), i: rr(3.4, 4.6), size: rr(0.03, 0.055), stretch: 0.03, life: rr(0.35, 0.7), drag: 2.2, g: 1.2 });
        if (j % 4 === 0) rose.emitPetal(pt.clone().setY(0.3), new V3(rr(-1, 1), rr(1.5, 3), rr(-1, 1)), { life: rr(1, 1.8), drag: 1.4 });
      }
    }
    const mu = path.mark.material.uniforms;
    mu.uA.value = crossA;
    mu.uHeat.value = Math.exp(-age * 3.2);
    mu.uRev.value = smooth(0, 0.07, age) * 1.05;
    mu.uT.value = G.time;
    path.mark.visible = crossA > 0.001;
  }
  updateFlower(dt);
  if (art.bloom !== null) updateBloom(dt);
}

function onEvent(ev) {
  const J = stick.J;
  const eMode = G.eActive;
  switch (ev.type) {
    case 'hit': {
      const p = hitPoint();
      dealDamage(ev.dmg, ev.kind === 'e' ? 'e' : 'n', ev.power, { lift: ev.lift, push: ev.push, at: p.clone().add(new V3(0, 0.6, 0)) });
      G.hitstop = Math.max(G.hitstop, ev.kind === 'e' ? 0.085 : 0.06);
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
      SFX.swing(1.2);
      slash.ring(stick.pose.root, 2.4, '#ff8fab', 0.4);
      sparks.ring(stick.pose.root.clone().setY(0.08), 40, { speed: [4, 7], colors: PC.rose.concat(PC.gold), i: 4, size: 0.05, life: [0.3, 0.5], lift: 0.4 });
      G.emitters.push({ until: G.time + 0.42, fn: dashStreaks });
      for (let i = 0; i < 14; i++) rose.emitPetal(stick.pose.root.clone().add(new V3(0, 0.2, 0)), new V3(rr(-2, 2), rr(0.3, 2), rr(-2, 2)), { life: rr(1, 2) });
      break;
    case 'leap':
      SFX.swing(1.3);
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
      G.hitstop = Math.max(G.hitstop, 0.16);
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
      SFX.click();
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
      for (const m of G.iaiHit) {
        m.setBound(false);
        if (m.alive) dealDamage(22000, 'crit', 1.2, { enemy: m });
      }
      G.iaiHit = [];
      G.eActive = false;
      G.eCd = E_CD;
      G.eStage = 0;
      break;
    }
    case 'ultStart': {
      startRoseFinale();
      {
        const tg = ePos(slime), pos = tg.clone().add(new V3(2.8, 1.7, 11.8));
        startCine([{ t: 0.6, pos: pos.toArray(), look: tg.toArray(), fov: 41 }, { t: 5.35, pos: pos.clone().add(new V3(-1.1, 0.3, 0.3)).toArray(), look: tg.toArray(), fov: 40 }], [5.35, 6.25]);
      }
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
      // 跃起劈下：两枝蔷薇从画面两侧合拢（见 startRoseFinale）
      const center = ePos(slime);
      dealDamage(ev.dmg, 'crit', 1.1, { at: center, groundBloom: true });
      after(0.42, () => {
        dealDamage(Math.round(ev.dmg * SWORD_DMG.ultFollow), 'crit', 0.85, { at: ePos(slime), groundBloom: true });
        slime.setBound(false);
        G.fxv.flash = 0.14;
        G.shake = 0.22;
        sparks.burst(ePos(slime), 76, { speed: [3, 8], colors: PC.rose.concat(PC.gold), i: 3, size: [0.025, 0.06], life: [0.3, 0.6], drag: 2.2 });
      });
      break;
    }
    case 'aerialFrame': {
      if (ev.stage === 1) {
        beginRose();
        stick.setWeaponMode('scythe');
      }
      if (ev.stage <= 2) arcSlash(ev.stage);
      else if (ev.stage === 3) etchFlower();
      aerialCamera(ev.stage);
      if (ev.stage >= 2 && stick.pose.root.y > 1) airStep(stick.pose.root.clone(), ev.stage === 3 ? 1.25 : 1);
      break;
    }
    case 'unfoldRose':
      openRose();
      break;
    case 'qiRing':
      dropRing(ev.k);
      break;
    case 'kickoff': {
      // 蹬地起跳：脚下炸开一圈尘土，地面被蹬出浅坑
      const R = stick.pose.root.clone().setY(0.06);
      gfx.puff(R.clone().setY(0.3), { size: 2.4, life: 0.9 });
      gfx.debris(R, 14, { speed: [2, 5.5], up: [3, 6.5], size: [0.04, 0.12], r0: 0.5 });
      gfx.crack(R, faceDir(), { len: 0.05, width: 2.6, r0: 1.2, reveal: 0.06, heat: 1.1, life: 5, decay: 1 });
      shockAt(R, 0.45);
      slash.ring(R, 2.6, '#ff8fab', 0.32);
      sparks.ring(R.clone().setY(0.1), 34, { speed: [4, 7], colors: PC.rose.concat(PC.gold), i: 3.6, size: 0.05, life: [0.25, 0.45], lift: 0.5 });
      G.shake = Math.max(G.shake, 0.15);
      KICK.v.y -= 1.4;
      SFX.land(1.1);
      SFX.swing(1.6);
      break;
    }
    case 'roseSlam': {
      // 收镰俯冲：单膝落地、手掌拍地——这一下把地上的花震开，长成一朵玫瑰，开足后引爆
      const R = stick.pose.root.clone().setY(0.06);
      shockAt(R, 1.1);
      gfx.puff(R.clone().setY(0.4), { size: 3.4, life: 1.2 });
      gfx.debris(R, 26, { speed: [3, 8], up: [4, 9], size: [0.05, 0.16], r0: 0.8 });
      for (let i = 0; i < 3; i++) gfx.crack(R, faceDir().applyAxisAngle(new V3(0, 1, 0), -0.9 + 0.9 * i + rr(-0.15, 0.15)), { len: 3.4, width: 2.6, r0: 1.6, reveal: 0.1, heat: 2, life: 6, decay: 0.7 });
      slash.ring(R, 3.6, '#ffb3c6', 0.36);
      slash.ring(R, 2.2, '#fff0e0', 0.22);
      sparks.ring(R.clone().setY(0.1), 60, { speed: [6, 11], colors: PC.rose.concat(PC.gold, PC.hot), i: 4.2, size: 0.055, life: [0.3, 0.55], lift: 0.4 });
      G.hitstop = Math.max(G.hitstop, 0.08);
      G.shake = Math.max(G.shake, 0.32);
      KICK.v.y -= 2.6;
      KICK.fovV -= 20;
      SFX.land(1.6);
      SFX.crack(1.1);
      openRose();
      break;
    }
    case 'roseRelease': {
      slime.setBound(true);
      G.cageGrp = rose.cage({ center: slime.center, offset: slime.group.position.clone(), radius: slime.radius, height: slime.height, radiusAt: (h, a) => slime.radiusAt(h, a) }, garden.bushes, { camPos: camera.position });
      for (let i = 0; i < 7; i++) rose.emitPetal(stick.J.hL.clone(), new V3(rr(-0.7, 0.7), rr(0.3, 0.85), rr(-0.5, 0.5)), { life: 1.3, g: 0.35, drag: 1 });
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
            dealDamage(Math.round(rr(...SWORD_DMG.cageSpear)), 'e', 0.25, { at: end.clone().add(new V3(0, 0.3, 0)), light: true, stop: k % 3 ? 0.012 : 0.03, contact: end.clone(), knock: end.clone().sub(ePos(slime)).setY(0).negate() });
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
      dealDamage(SWORD_DMG.cageFinal, 'crit', 1.3, { at: sc.clone().add(new V3(0, 1.4, 0)) });
      if (grp) rose.scatter(grp, new V3(0.3, 1.6, 0.4));
      G.cageGrp = null;
      sparks.burst(sc, 200, { speed: [3, 12], colors: PC.hot.concat(PC.rose, PC.gold), i: 4, size: [0.03, 0.08], life: [0.5, 1.1], stretch: 0.03, drag: 1.8 });
      sparks.ring(sc.clone().setY(0.1), 120, { speed: [9, 14], colors: PC.rose.concat(PC.gold), i: 4, size: 0.07, life: [0.5, 0.9], lift: 0.5 });
      slash.flash(sc, 4, '#ffd0de', 0.35, 1.6);
      Object.assign(G.fxv, { flash: 0.3, line: 0 });
      G.hitstop = Math.max(G.hitstop, 0.12);
      G.shake = 0.5;
      slime.setBound(false);
      after(0.9, () => garden.recede(1.8));
      break;
    }
    case 'land': {
      SFX.land(1.2);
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
    /* ---------- 蔷薇之镰 ---------- */
    case 'scastStart': {
      // 暗红能量与花瓣卷上刀身
      relCine([{ t: 0.3, pos: [5.6, 2.3, 2.9], look: [0, 2.0, 0.3], fov: 42 }, { t: 1.2, pos: [6.0, 2.2, 3.2], look: [0, 1.9, 0.3], fov: 44 }], [1.25, 1.85]);
      G.emitters.push({
        until: G.time + 0.45,
        fn: (dt) => {
          const J2 = stick.J, mid = bladePoint(0.55, J2);
          sparks.converge(mid, Math.ceil(160 * dt), { r: [1.6, 3.4], colors: PC.blood.concat(PC.hot, PC.rose), i: 4.5, size: 0.05, life: 0.7, k: 24, swirl: 2 });
          for (let k = 0; k < Math.ceil(50 * dt); k++) {
            const a = rnd() * Math.PI * 2, r = rr(0.5, 1.1);
            const p = bladePoint(rnd(), J2).add(new V3(Math.cos(a) * r, rr(-0.3, 0.3), Math.sin(a) * r));
            rose.emitPetal(p, new V3(-Math.sin(a), 0.6, Math.cos(a)).multiplyScalar(rr(2.5, 4)), { life: rr(0.6, 1.0), drag: 2.5, g: -0.4 });
          }
        },
      });
      sparks.ring(stick.pose.root.clone().setY(0.06), 60, { r0: 3.2, speed: [-6, -4], colors: PC.blood, i: 3.5, size: 0.06, life: [0.5, 0.7], drag: 0.5 });
      G.fxv.tint = 0.5;
      break;
    }
    case 'morph': {
      const toScythe = ev.to === 'scythe';
      const J2 = stick.J;
      const p = J2.hR.clone().addScaledVector(J2.blade, toScythe ? 1.0 : 1.3);
      stick.setWeaponMode(ev.to);
      if (toScythe) {
        G.scythe = true;
        G.sTimer = S_DURATION;
        toast('蔷薇之镰');
      } else if (G.scythe) {
        G.scythe = false;
        G.sCd = S_CD;
      }
      slash.flash(p, toScythe ? 2.6 : 2, toScythe ? '#ff4060' : '#ffd0de', 0.25, 1.4);
      sparks.burst(p, 120, { speed: [3, 11], colors: PC.blood.concat(PC.hot, PC.gold), i: 4.5, size: [0.03, 0.08], life: [0.4, 0.9], stretch: 0.035, drag: 2.4 });
      sparks.ring(p, 50, { normal: new V3(0, 1, 0), speed: [5, 8], colors: PC.blood, i: 4, size: 0.06, life: [0.3, 0.5] });
      for (let i = 0; i < 70; i++) {
        const a = (i / 70) * Math.PI * 2;
        rose.emitPetal(p.clone().add(rv(0.3)), new V3(Math.cos(a) * rr(2, 4.5), rr(0.5, 3), Math.sin(a) * rr(2, 4.5)), { life: rr(1.1, 2.0), drag: 1.7 });
      }
      G.fxv.flash = Math.max(G.fxv.flash || 0, 0.12);
      G.shake = Math.max(G.shake, 0.2);
      break;
    }
    case 'scastEnd': {
      // 镰尾顿地：地面一圈斩痕、碎石、尘土
      const R = stick.pose.root.clone().setY(0);
      gfx.ring(R, { rIn: 0.9, rOut: 1.6, start: 0, dir: -1, reveal: 0.12, heat: 0.9, life: 4 });
      slash.ring(R, 5, '#ff3355', 0.5);
      sparks.ring(R.clone().setY(0.08), 90, { speed: [7, 12], colors: PC.blood.concat(PC.gold), i: 4, size: 0.07, life: [0.4, 0.7], lift: 0.6 });
      gfx.debris(R, 14, { speed: [2, 5], up: [3, 6], size: [0.05, 0.14], r0: 0.8 });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        gfx.puff(R.clone().add(new V3(Math.cos(a) * 0.9, 0.3, Math.sin(a) * 0.9)), { size: 1.4, life: 0.9, vel: new V3(Math.cos(a) * 2.5, 0.4, Math.sin(a) * 2.5), opacity: 0.4 });
      }
      G.shake = Math.max(G.shake, 0.3);
      break;
    }
    case 'sweep': {
      const R = stick.pose.root.clone().setY(0), tip = stick.J.tip;
      const start = Math.atan2(tip.z - R.z, tip.x - R.x);
      ringSlash({ R, start, dur: ev.spin, radius: 2.75, y: 1.2, width: 1.0, intensity: 2.6, dmg: ev.dmg, power: 0.8, reach: 3.35, k: 1, heat: 1.1, rIn: 2.0, rOut: 3.35 });
      G.shake = Math.max(G.shake, 0.18);
      break;
    }
    case 'spin': {
      // 三重旋舞：三圈各自一道环形斩，越转越快、越来越强
      const i = ev.i, R = stick.pose.root.clone().setY(0), tip = stick.J.tip;
      const start = Math.atan2(tip.z - R.z, tip.x - R.x);
      const k = [0.8, 1.05, 1.45][i];
      ringSlash({ R, start, dur: ev.dur, radius: [2.7, 2.85, 3.05][i], y: [1.2, 1.75, 0.95][i], width: [0.75, 0.95, 1.25][i], intensity: [2.2, 2.8, 3.6][i], dmg: ev.dmg, power: [0.55, 0.7, 1.0][i], reach: [3.3, 3.4, 3.6][i], k, heat: [0.8, 0.9, 1.4][i], rIn: [2.0, 2.15, 2.1][i], rOut: [3.2, 3.4, 3.7][i] });
      if (i === 2) {
        slash.ring(R, 6, '#ff3355', 0.5);
        sparks.ring(R.clone().setY(0.08), 110, { speed: [9, 15], colors: PC.blood.concat(PC.hot), i: 4, size: 0.07, life: [0.4, 0.7], lift: 0.5 });
        gfx.debris(R, 18, { speed: [4, 8], up: [3, 7], size: [0.05, 0.16], r0: 2.4 });
      }
      G.shake = Math.max(G.shake, [0.12, 0.16, 0.26][i]);
      break;
    }
    case 'stage':
      addBreath(SWORD_DMG.breathPerStage);
      break;
    case 'hopBack': {
      SFX.land(0.6);
      const R = stick.pose.root.clone().setY(0.1);
      gfx.puff(R, { size: 1.8, life: 0.9, vel: faceDir().multiplyScalar(-2) });
      gfx.debris(R, 8, { dir: faceDir().negate(), speed: [1, 3], up: [2, 4], size: [0.04, 0.1] });
      sparks.burst(R, 30, { speed: [2, 5], flat: 0.3, colors: PC.blood, i: 3, size: 0.04, life: [0.3, 0.5], drag: 3 });
      break;
    }
    case 'land2': {
      SFX.land(1);
      const R = stick.pose.root.clone().setY(0.1);
      gfx.puff(R, { size: 2.2, life: 1.0 });
      gfx.debris(R, 10, { speed: [1.5, 3.5], up: [2, 4], size: [0.04, 0.12], r0: 0.6 });
      G.shake = Math.max(G.shake, 0.22);
      break;
    }
    case 'chargeS': {
      // 巨镰蓄势：光点与花瓣被吸进镰刃，镰刀胀大，空间扭曲，脚下的能量向内收
      relCine([{ t: 0.3, pos: [7.6, 1.0, 0.8], look: [0, 3.0, 0.6], fov: 50 }, { t: 1.1, pos: [8.4, 0.95, 1.4], look: [0, 3.7, 0.9], fov: 55 }, { t: 2.6, pos: [8.5, 0.95, 1.45], look: [0, 3.7, 0.9], fov: 55 }], [2.2, 2.8]);
      G.warpOn = true;
      G.tremble = G.time + 1.45;
      G.emitters.push({
        until: G.time + 1.3,
        fn: (dt) => {
          const J2 = stick.J, s = J2.wScale || 1;
          const head = J2.hR.clone().addScaledVector(J2.blade, SCYTHE.head * s);
          const mid = head.clone().lerp(J2.tip, 0.5);
          sparks.converge(mid, Math.ceil(200 * dt), { r: [3, 6.5], colors: PC.blood.concat(PC.hot, PC.rose, PC.gold), i: 4.5, size: 0.055, life: 1.0, k: 16, swirl: 2.2 });
          for (let k = 0; k < Math.ceil(36 * dt); k++) {
            const a = rnd() * Math.PI * 2, r = rr(3, 5.5);
            const p = mid.clone().add(new V3(Math.cos(a) * r, rr(-2, 1), Math.sin(a) * r));
            rose.emitPetal(p, mid.clone().sub(p).multiplyScalar(rr(0.9, 1.4)).add(new V3(-Math.sin(a), 0, Math.cos(a)).multiplyScalar(2.5)), { life: rr(0.6, 0.9), drag: 0.6, g: -0.2 });
          }
          // 镰刃上窜动的暗红电弧
          for (let k = 0; k < Math.ceil(60 * dt); k++) {
            const u = rnd(), p = head.clone().lerp(J2.tip, u).add(rv(0.25 * s));
            sparks.emit(p, rv(3), { color: pick(PC.blood.concat(['#ffffff'])), i: 5, size: rr(0.03, 0.05), life: rr(0.08, 0.16), stretch: 0.06, drag: 4 });
          }
          if (rnd() < dt * 12) sparks.ring(stick.pose.root.clone().setY(0.06), 40, { r0: 4.2, speed: [-7, -5], colors: PC.blood, i: 3.5, size: 0.06, life: [0.5, 0.65], drag: 0.4 });
          if (rnd() < dt * 6) gfx.puff(stick.pose.root.clone().add(new V3(rr(-2, 2), 0.2, rr(-2, 2))), { size: 1.4, life: 0.9, opacity: 0.3, vel: new V3(rr(-1, 1), 0.6, rr(-1, 1)) });
          G.shake = Math.max(G.shake, 0.1 + 0.08 * (s - 1));
        },
      });
      break;
    }
    case 'chargeFull': {
      const J2 = stick.J, s = J2.wScale || 1;
      const head = J2.hR.clone().addScaledVector(J2.blade, SCYTHE.head * s), mid = head.clone().lerp(J2.tip, 0.5);
      slash.flash(mid, 7, '#ff3355', 0.35, 1.8);
      sparks.burst(mid, 120, { speed: [3, 10], colors: PC.blood.concat(PC.hot), i: 4.5, size: [0.04, 0.08], life: [0.4, 0.8], stretch: 0.03, drag: 2.4 });
      sparks.ring(mid, 70, { normal: J2.blade, speed: [6, 9], colors: PC.blood, i: 4, size: 0.06, life: [0.3, 0.5] });
      G.shake = Math.max(G.shake, 0.3);
      addBreath(SWORD_DMG.breathPerStage);
      break;
    }
    case 'slamGo':
      relCine([{ t: 0.12, pos: [6.4, 3.4, -4.4], look: [0, 1.4, 4.2], fov: 50 }, { t: 0.5, pos: [6.6, 3.5, -4.6], look: [0, 1.3, 4.3], fov: 50 }, { t: 1.4, pos: [7.2, 3.7, -5.0], look: [0, 1.3, 4.3], fov: 52 }], [1.5, 2.2]);
      G.warpOn = false;
      G.tremble = 0;
      G.emitters.push({ until: G.time + 0.18, fn: dashStreaks });
      break;
    case 'slam': {
      // 蔷薇裂地斩：冲击波、纵向裂地、碎石、尘土、花瓣从裂缝里喷出
      const f = faceDir(), P = stick.J.tip.clone().setY(0);
      const crackLen = 11;
      gfx.crack(P, f, { len: crackLen, width: 4.2, r0: 2.0, reveal: 0.3, heat: 2.0 });
      slash.ring(P, 10, '#ff3355', 0.6);
      slash.ring(P, 5.5, '#ffd0d8', 0.35);
      slash.flash(P.clone().setY(0.8), 6, '#ff5470', 0.3, 2);
      sparks.ring(P.clone().setY(0.1), 150, { speed: [12, 21], colors: PC.blood.concat(PC.hot), i: 3.8, size: 0.08, life: [0.5, 0.9], lift: 0.8 });
      sparks.burst(P, 130, { dir: new V3(0, 1, 0), spread: 0.9, speed: [5, 15], colors: PC.blood.concat(PC.hot, PC.gold), i: 4, size: [0.04, 0.08], life: [0.5, 1.1], stretch: 0.035, drag: 1.6, g: 9 });
      gfx.debris(P, 46, { speed: [3, 9], up: [6, 13], size: [0.08, 0.3], r0: 0.8 });
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        gfx.puff(P.clone().add(new V3(Math.cos(a) * 1.2, 0.5, Math.sin(a) * 1.2)), { size: 3, life: 1.4, vel: new V3(Math.cos(a) * 5, 0.8, Math.sin(a) * 5), opacity: 0.5 });
      }
      const lat = new V3(-f.z, 0, f.x);
      for (let d = 0.8; d < crackLen; d += 0.75) {
        after((d / crackLen) * 0.3, () => {
          const q = P.clone().addScaledVector(f, d).addScaledVector(lat, rr(-0.3, 0.3));
          gfx.debris(q, 4, { dir: lat.clone().multiplyScalar(rnd() < 0.5 ? 1 : -1), spread: 1, speed: [1.5, 4], up: [4, 9], size: [0.06, 0.22] });
          sparks.burst(q.clone().setY(0.1), 14, { dir: new V3(0, 1, 0), spread: 0.5, speed: [3, 8], colors: PC.blood.concat(PC.hot), i: 4, size: [0.03, 0.06], life: [0.3, 0.6], stretch: 0.04, drag: 2, g: 6 });
          gfx.puff(q.clone().setY(0.35), { size: 2, life: 1.1, opacity: 0.42, vel: new V3(0, 0.6, 0) });
          for (let j = 0; j < 4; j++) rose.emitPetal(q.clone().setY(0.2), new V3(rr(-1.5, 1.5), rr(3, 6), rr(-1.5, 1.5)), { life: rr(1.4, 2.4), drag: 1.2 });
        });
      }
      // 线形范围：裂缝经过的敌人随裂缝推进依次受击；冲击点附近的敌人受冲击波伤害
      const hitSet = new Set();
      for (const [e, along] of inLine(P.clone().addScaledVector(f, -1.5), f, crackLen + 1.5, 1.7)) {
        hitSet.add(e);
        after((along / crackLen) * 0.3, () => {
          if (!e.alive) return;
          dealDamage(ev.dmg, 'crit', 1.4, { enemy: e, lift: 1, at: ePos(e).add(new V3(0, 0.8, 0)) });
          sparks.burst(ePos(e), 60, { speed: [4, 12], colors: PC.blood.concat(PC.hot), i: 4.5, size: [0.03, 0.07], life: [0.3, 0.6], stretch: 0.035, drag: 2.6 });
        });
      }
      for (const e of inRadius(P, 4.5)) if (!hitSet.has(e)) dealDamage(6200, 's', 0.9, { enemy: e, lift: 1 });
      const sp = P.clone().project(camera);
      G.lineAngle = Math.PI / 2 + 0.04;
      G.lineX = sp.x * 0.5 + 0.5;
      Object.assign(G.fxv, { line: 0.7, flash: 0.22, aberr: 0.016, split: 0.01 });
      G.hitstop = Math.max(G.hitstop, 0.14);
      G.shake = 0.85;
      slowmo(0.4, 0.75);
      break;
    }
    case 'pullOut': {
      const J2 = stick.J, s = J2.wScale || 1, head = J2.hR.clone().addScaledVector(J2.blade, SCYTHE.head * s);
      gfx.debris(J2.tip.clone().setY(0.1), 10, { speed: [1, 3], up: [3, 6], size: [0.05, 0.14] });
      gfx.puff(J2.tip.clone().setY(0.4), { size: 1.8, life: 0.9 });
      G.emitters.push({
        until: G.time + 0.35,
        fn: (dt) => {
          const J3 = stick.J, s3 = J3.wScale || 1, hd = J3.hR.clone().addScaledVector(J3.blade, SCYTHE.head * s3);
          for (let k = 0; k < Math.ceil(150 * dt); k++) sparks.emit(hd.clone().lerp(J3.tip, rnd()), rv(4), { color: pick(PC.blood.concat(PC.hot)), i: 3.5, size: rr(0.03, 0.05), life: rr(0.3, 0.6), drag: 2 });
          if (rnd() < dt * 40) rose.emitPetal(hd.clone().lerp(J3.tip, rnd()), rv(2.5), { life: rr(0.8, 1.4), drag: 1.6 });
        },
      });
      void head;
      break;
    }
    /* ---------- 蔷薇之息：拔刀 ---------- */
    case 'iaiStart': {
      G.breath = 0;
      G.breathFlash = 1;
      const J2 = stick.J;
      for (let i = 0; i < 50; i++) rose.emitPetal(J2.hR.clone().addScaledVector(J2.blade, rr(0, 2)), rv(3).add(new V3(0, 2, 0)), { life: rr(1, 1.8), drag: 1.6 });
      sparks.burst(J2.hR.clone().addScaledVector(J2.blade, 1.2), 60, { speed: [2, 7], colors: PC.blood.concat(PC.hot), i: 4, size: [0.03, 0.06], life: [0.4, 0.8], drag: 2.2 });
      toast('蔷薇之息 · 拔刀');
      break;
    }
    case 'iaiSheathed':
      sparks.burst(stick.J.mouth, 30, { speed: [1.5, 4], colors: PC.gold.concat(PC.hot), i: 5, size: [0.03, 0.05], life: [0.2, 0.4], stretch: 0.03, drag: 3 });
      slash.flash(stick.J.mouth, 1.2, '#ffd0a0', 0.15);
      break;
    case 'iaiCharge': {
      relCine([
        { t: 0.2, pos: [5.6, 1.55, -3.4], look: [0.1, 1.45, 2.0], fov: 36 },
        { t: 0.36, pos: [4.6, 1.4, -2.7], look: [0.15, 1.4, 2.0], fov: 31 },
        { t: 0.44, pos: [4.6, 1.4, -2.7], look: [0.15, 1.4, 2.0], fov: 28 },
        { t: 1.1, pos: [4.3, 1.6, -3.2], look: [0.2, 1.5, 2.1], fov: 37 },
        { t: 1.6, pos: [4.3, 1.6, -3.2], look: [0.2, 1.5, 2.1], fov: 37 },
        { t: 2.1, pos: [6.6, 2.0, -1.4], look: [0, 1.75, 1.8], fov: 34 },
        { t: 3.0, pos: [6.2, 1.95, -1.2], look: [0, 1.75, 1.8], fov: 33 },
      ], [3.3, 4.3], { dark: 0.42, darkEnd: 2.8 });
      const tgt = stick.J.mouth.clone();
      G.emitters.push({
        until: G.time + 0.42,
        fn: (dt) => {
          tgt.copy(stick.J.mouth);
          sparks.converge(tgt, Math.ceil(180 * dt), { r: [2.5, 5], colors: PC.rose.concat(PC.hot, PC.blood), i: 4.5, size: 0.05, life: 0.8, k: 22, swirl: 1.6 });
        },
      });
      sparks.ring(stick.pose.root.clone().setY(0.06), 70, { r0: 3.8, speed: [-6.5, -4.5], colors: PC.rose.concat(PC.blood), i: 3.5, size: 0.06, life: [0.55, 0.7], drag: 0.5 });
      break;
    }
    case 'iaiSlash': {
      SFX.heavy(1.3);
      // 左下方拔出、向右横斩：横贯画面的巨大斩光，范围内所有敌人
      const c = J.chest.clone().setY(1.5);
      const f = faceDir(), r = rightDir();
      slash.arc({ center: c, U: r.clone().negate().addScaledVector(f, -0.15).normalize(), V: f, radius: 8, span: Math.PI * 1.15, width: 2.5, dur: 1.0, sweep: 0.1, core: '#ffffff', edge: '#ff1f55', intensity: 3.4, dark: '#30000c', darkA: 0.55 });
      slash.arc({ center: c.clone().add(new V3(0, 0.3, 0)), U: r.clone().negate(), V: f, radius: 5.8, span: Math.PI * 1.05, width: 1.1, dur: 0.8, sweep: 0.09, core: '#fff0f4', edge: '#ff5c86', intensity: 2.4 });
      slash.flash(hitPoint(), 7, '#ffd0de', 0.35);
      slash.ring(stick.pose.root, 10, '#ff5c86', 0.7);
      dealDamage(ev.dmg, 'crit', ev.power, { at: slime.center.clone().add(new V3(0, 0.9, 0)) });
      G.iaiHit = inRadius(stick.pose.root, 11).filter((e) => e.minion);
      for (const m of G.iaiHit) dealDamage(SWORD_DMG.iaiMinion, 'crit', 1.2, { enemy: m });
      G.hitstop = Math.max(G.hitstop, 0.16);
      G.shake = 0.55;
      slowmo(0.32, 1.1);
      G.lineAngle = 0.035;
      Object.assign(G.fxv, { line: 1, flash: 0.42, split: 0.03, aberr: 0.022 });
      rose.storm(camera, 1, { count: 560, roses: 28 });
      {
        const fwd = camera.getWorldDirection(new V3()), right = new V3().crossVectors(fwd, new V3(0, 1, 0)).normalize();
        for (let j = 0; j < 240; j++) {
          const d = rr(3, 15), hw = d * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
          const q = camera.position.clone().addScaledVector(fwd, d).addScaledVector(right, rr(-1.3, 1.3) * hw);
          q.y = 1.5 + rr(-0.35, 0.35) * (0.4 + d / 15);
          sparks.emit(q, right.clone().multiplyScalar(rr(18, 42)).add(rv(0.6)), { color: pick(PC.hot.concat(PC.rose)), i: rr(2, 3.6), size: rr(0.018, 0.04), life: rr(0.18, 0.42), stretch: 0.025, drag: 2.2 });
        }
        const sc = slime.center.clone().add(slime.group.position);
        sparks.burst(sc, 130, { speed: [4, 15], colors: PC.hot.concat(PC.rose, PC.gold), i: 4, size: [0.03, 0.08], life: [0.4, 1.0], stretch: 0.035, drag: 2.4, g: 2 });
        sparks.ring(stick.pose.root.clone().setY(0.08), 90, { speed: [10, 16], colors: PC.rose.concat(PC.hot), i: 3.5, size: 0.07, life: [0.5, 0.8], lift: 0.4 });
      }
      G.bindGrp = rose.bind({ center: slime.center, offset: slime.group.position.clone(), radius: slime.radius, height: slime.height, radiusAt: (y, a) => slime.radiusAt(y, a) }, camera, { count: 8 });
      slime.setBound(true);
      for (const m of G.iaiHit) m.setBound(true);
      break;
    }
    /* ---------- 登场：收刀合鞘的一刻，被斩过的敌人才受到伤害 ---------- */
    case 'entClick': {
      SFX.click();
      sparks.burst(J.mouth, 60, { speed: [2, 6], colors: PC.gold.concat(PC.hot), i: 6, size: [0.03, 0.06], life: [0.25, 0.5], stretch: 0.03, drag: 3 });
      slash.flash(J.mouth, 1.6, '#ffd0a0', 0.2);
      const list = G.entHit.filter((e) => e.alive);
      list.forEach((e, k) => {
        after(k * 0.05, () => {
          if (!e.alive) return;
          const c = ePos(e), s = e.minion ? 0.55 : 1;
          dealDamage(e.minion ? SWORD_DMG.entrance[1] : SWORD_DMG.entrance[0], 'crit', 1.3, { enemy: e, noMark: false, at: c.clone().add(new V3(0, 0.9 * s, 0)) });
          const cf = camera.getWorldDirection(new V3()).negate();
          const a = rnd() * Math.PI;
          const U = new V3(Math.cos(a), Math.sin(a), 0).applyQuaternion(camera.quaternion);
          slash.arc({ center: c.clone().addScaledVector(cf, 1.2 * s), U, V: cf, radius: 2.6 * s, span: Math.PI, width: 0.9 * s, dur: 0.6, sweep: 0.06, core: '#ffffff', edge: '#e0002a', intensity: 3.4, dark: '#24000a', darkA: 0.75 });
          sparks.burst(c, Math.round(110 * s), { speed: [3, 12], colors: PC.blood.concat(PC.hot, PC.rose), i: 4.5, size: [0.03, 0.08], life: [0.4, 0.9], stretch: 0.035, drag: 2.2 });
          for (let i = 0; i < 40 * s; i++) rose.emitPetal(c.clone().add(rv(0.6 * s)), rv(4).add(new V3(0, 2.5, 0)), { life: rr(1.2, 2.2), drag: 1.3 });
        });
      });
      G.lineAngle = G.entAngle ?? -0.1;
      Object.assign(G.fxv, { line: 0.6, flash: 0.32, split: 0.012, aberr: 0.015 });
      G.shake = 0.45;
      G.hitstop = Math.max(G.hitstop, 0.1);
      rose.storm(camera, 1, { count: 200, roses: 6 });
      break;
    }
    case 'end':
      onActionEnd();
      break;
  }
}

/* ---------------- 氮素术士 E「电子过载」 ---------------- */
// 召唤巨型氮原子 → 跳上去坐在原子核上 → 原子不断吸收电子（自己从四周吸 + 氧化弹从糰子身上抢来的）
// → 得到电子 = 被还原：氧化数 0 → −3（N³⁻，L 层补满 8 个，八隅体）→ 再多的电子只能挤进更大的 M 层（3s、3p）
// → 轨道一圈圈胀大、扭曲，原子越来越不稳定 → 坐着打完两套普攻，站起来把不稳定的原子核丢向糰子，大爆炸，
// 爆炸把吸进来的电子全部甩进糰子，每颗还原 1 价
const SUPS = '⁰¹²³⁴⁵⁶⁷⁸⁹';
const sup = (n) => String(n).split('').map((c) => SUPS[+c]).join('');
/** 吸了 n 颗电子的氮：电子组态（1s² 2s² 2p³ → 2p⁶ → 3s² → 3p⁶） */
function atomConfig(n) {
  let s = `1s² 2s² 2p${sup(3 + Math.min(n, 3))}`;
  if (n > 3) s += ` 3s${sup(Math.min(n - 3, 2))}`;
  if (n > 5) s += ` 3p${sup(n - 5)}`;
  return s;
}
function atomStage(n) {
  if (n === 0) return '中性氮原子';
  if (n < ATOM.OCTET) return '吸收电子 · 被还原';
  if (n === ATOM.OCTET) return '八隅体 · 稳定';
  if (n < 7) return '过载 · M 层打开';
  if (n < 10) return '不稳定 · 轨道扭曲';
  if (n < ATOM.MAX) return '极不稳定';
  return '临界';
}
/** 以原子 → 糰子方向为基准的局部坐标（镜头用）：[右, 上, 后] */
function atomFrame(c) {
  const d = c.clone().sub(slime.group.position).setY(0);
  if (d.lengthSq() < 1e-4) d.set(0, 0, 1);
  d.normalize();
  const r = new V3(d.z, 0, -d.x);
  return (o, base = c) => base.clone().addScaledVector(r, o[0]).add(new V3(0, o[1], 0)).addScaledVector(d, o[2]).toArray();
}
function startAtom() {
  G.atom = { phase: 'summon', t: 0, sets: 0, trickle: 0, start: G.time, c: new V3(), vel: new V3(), from: new V3(), to: new V3(), mid: new V3(), dur: 0.5, setFlash: 0 };
  G.wCombo = 0;
  G.queue = null;
  playW('aSummon');
}
function atomSummon() {
  const A = G.atom;
  if (!A) return;
  const P = witch.st.pose, f = new V3(-Math.sin(P.yaw), 0, -Math.cos(P.yaw));
  A.c.copy(P.root).addScaledVector(f, THRONE.fwd).setY(THRONE.atomY);
  A.vel.set(0, 0, 0);
  giant.begin(A.c);
  // 身旁的小原子化作一道光飞过去，变成巨型原子的核
  const from = witch.ringCenter.clone();
  sparks.stream((u) => from.clone().lerp(A.c, u).add(new V3(0, Math.sin(u * Math.PI) * 0.8, 0)), 50, { speed: [2.4, 3], colors: PC.el, i: 4.4, size: 0.05, spreadT: 0.2, life: 0.5, jitter: 0.04 });
  slash.ring(A.c.clone().setY(0.05), 3.8, '#5fe3ff', 0.6);
  sparks.ring(A.c.clone().setY(0.08), 90, { speed: [5, 9], colors: PC.el, i: 3.8, size: 0.06, life: [0.4, 0.7], lift: 0.5 });
  // 质子（橙）、中子（白）、电子（青）从四面八方汇过来
  G.emitters.push({ until: G.time + 0.62, fn: (dt) => sparks.converge(A.c, Math.ceil(240 * dt), { r: [2, 5.5], colors: PC.el.concat(['#ff8a5c', '#ffd2b8', '#eef3ff']), i: 4.2, size: 0.05, life: 0.55, k: 22, swirl: 2.4 }) });
  witch.pulse(2, -1);
  SFX.heavy(0.35);
  SFX.absorb(0);
  G.shake = Math.max(G.shake, 0.12);
  toast('电子过载');
  const F = atomFrame(A.c);
  startCine([{ t: 0.45, pos: F([5.2, 0.6, 6.4]), look: F([0, 0.6, 0.4]), fov: 46 }, { t: 1.35, pos: F([4.6, 0.9, 6.9]), look: F([0, 0.9, 0.3]), fov: 46 }], [1.35, 2.1]);
}
function atomSit() {
  const A = G.atom;
  if (!A) return;
  A.phase = 'seat';
  A.t = 0;
  A.trickle = 0;
  A.start = G.time;
  giant.kick = 1;
  A.vel.y -= 2.2; // 坐上去时原子往下一沉
  slash.ring(A.c.clone().setY(0.05), 2.6, '#9fe9ff', 0.4);
  sparks.burst(witch.st.J.pelvis, 30, { speed: [1.5, 4], colors: PC.el, i: 4, size: [0.03, 0.05], life: [0.25, 0.45], drag: 3 });
  SFX.land(0.5);
  G.shake = Math.max(G.shake, 0.1);
}
/** 从四周的空气里吸进一颗电子（被动） */
function ambientElectron() {
  const A = G.atom, a = rr(0, Math.PI * 2), el = rr(0.05, 1.0), R = rr(6.5, 8.5);
  const from = A.c.clone().add(new V3(Math.cos(a) * Math.cos(el) * R, Math.sin(el) * R * 0.55, Math.sin(a) * Math.cos(el) * R));
  from.y = Math.max(0.4, from.y);
  sparks.burst(from, 8, { speed: [0.5, 1.6], colors: PC.el, i: 3.6, size: [0.025, 0.04], life: [0.2, 0.4], drag: 3 });
  elec.send(from, () => giant.slotPos(), { dur: rr(0.75, 1.0), arc: rr(0.4, 1.6), side: rr(-1.4, 1.4), size: 0.46, onArrive: atomAbsorb });
}
/** 一颗电子落进原子的轨道 */
function atomAbsorb() {
  const A = G.atom;
  if (!A || !giant.active) return;
  const at = giant.slotPos();
  const r = giant.absorb();
  if (!r) {
    // 已经装满：电子被弹开，炸成一团火花
    sparks.burst(at, 14, { speed: [2, 5], colors: PC.m, i: 4, size: [0.03, 0.05], life: [0.2, 0.35], stretch: 0.03, drag: 3 });
    giant.kick = Math.max(giant.kick, 0.4);
    return;
  }
  const n = r.n, M = r.shell === 2, cols = M ? PC.m : PC.el;
  A.absorbFlash = 1;
  sparks.burst(at, M ? 26 : 16, { speed: [1.5, 4.5], colors: cols, i: 4.2, size: [0.03, 0.05], life: [0.2, 0.4], stretch: 0.03, drag: 3 });
  slash.flash(at, M ? 1.1 : 0.8, M ? '#c49bff' : '#7fe8ff', 0.12, 1.6);
  SFX.absorb(n);
  if (n === ATOM.OCTET) {
    // L 层满 8 个：N³⁻，八隅体
    toast('八隅体 · N³⁻（L 层 8 个电子）');
    sparks.ring(giant.center.clone(), 60, { normal: new V3(0, 1, 0), r0: 1.8, speed: [2, 4], colors: PC.el.concat(PC.hot), i: 4, size: 0.05, life: [0.3, 0.5], drag: 2 });
  } else if (n === ATOM.OCTET + 1) {
    toast('电子过载 · 挤进 M 层（3s）');
    sparks.ring(giant.center.clone(), 90, { normal: new V3(0, 1, 0), r0: 2.4, speed: [4, 7], colors: PC.m, i: 4.2, size: 0.055, life: [0.35, 0.6], drag: 2 });
    G.shake = Math.max(G.shake, 0.15);
    SFX.heavy(0.3);
  } else if (n === 8) {
    toast('原子核不稳定');
    G.shake = Math.max(G.shake, 0.12);
  } else if (n === ATOM.MAX) {
    toast(`临界 · N${sup(n)}⁻`);
    SFX.critical(0.8);
    G.shake = Math.max(G.shake, 0.22);
    slash.flash(giant.center, 3.5, '#e8d8ff', 0.2, 1.8);
  }
}
function startThrow() {
  const A = G.atom;
  if (!A || A.phase !== 'seat') return;
  A.phase = 'crit';
  A.t = 0;
  G.locked = true;
  G.queue = null;
  hold.down = false;
  playW('aThrow');
}
function atomCrit() {
  const A = G.atom;
  if (!A) return;
  giant.extra = 1;
  SFX.critical(1.1);
  slowmo(0.5, 0.45);
  G.shake = Math.max(G.shake, 0.22);
  toast('原子核临界！');
  // 电子被硬生生扯进来，地上的七角印爆亮
  G.emitters.push({ until: G.time + 1.0, fn: (dt) => sparks.converge(giant.center, Math.ceil(200 * dt), { r: [2.5, 6], colors: PC.el.concat(PC.m), i: 4.4, size: 0.05, life: 0.5, k: 26, swirl: 3 }) });
  sparks.ring(A.c.clone().setY(0.1), 120, { speed: [6, 11], colors: PC.m.concat(PC.el), i: 4, size: 0.06, life: [0.4, 0.7], lift: 0.6 });
  const F = atomFrame(A.c), S = slime.group.position.clone();
  startCine([
    { t: 0.32, pos: F([7.6, 0.9, 6.2]), look: F([0, 1.3, 0]), fov: 46 },
    { t: 0.92, pos: F([8.4, 2.2, 9.6]), look: F([0, 2.1, 1.6]), fov: 48 },
    { t: 1.3, pos: F([8.6, 3.4, 10.5]), look: F([0, 1.8, 0], A.c.clone().lerp(S, 0.5)), fov: 50 },
    { t: 1.75, pos: F([9.6, 7.0, 13.5], S), look: F([0, 1.6, 0.5], S), fov: 54 },
    { t: 2.7, pos: F([10.4, 7.6, 14.6], S), look: F([0, 1.5, 0.5], S), fov: 54 },
  ], [2.7, 3.5]);
}
function atomLift() {
  const A = G.atom;
  if (!A) return;
  A.phase = 'lift';
  A.t = 0;
  A.from.copy(giant.center);
  sparks.burst(giant.center, 50, { speed: [2, 6], colors: PC.m.concat(PC.el), i: 4.2, size: [0.03, 0.06], life: [0.3, 0.5], drag: 2.5 });
}
function atomThrow() {
  const A = G.atom;
  if (!A) return;
  A.phase = 'fly';
  A.t = 0;
  A.from.copy(giant.center);
  A.to.copy(ePos(slime));
  A.to.y = Math.max(1.1, A.to.y);
  A.mid.copy(A.from).lerp(A.to, 0.5).add(new V3(0, 2.6, 0));
  A.dur = 0.5;
  SFX.whoosh(1.2);
  G.shake = Math.max(G.shake, 0.15);
  KICK.v.y -= 0.8;
  sparks.burst(A.from, 70, { speed: [3, 8], colors: PC.m.concat(PC.el, PC.hot), i: 4.4, size: [0.03, 0.06], life: [0.25, 0.5], stretch: 0.04, drag: 2.6 });
}
/** 原子撞上糰子：一瞬间往里塌缩，然后炸开 */
function atomImplode() {
  const A = G.atom;
  A.phase = 'implode';
  A.t = 0;
  G.hitstop = Math.max(G.hitstop, 0.05);
  sparks.converge(giant.center, 160, { r: [1.5, 4.5], colors: PC.el.concat(PC.m, PC.hot), i: 4.6, size: 0.05, life: 0.16, k: 60, swirl: 1 });
  slash.flash(giant.center, 2.4, '#ffffff', 0.12, 2);
}
function atomBoom() {
  const A = G.atom, n = giant.n, k = n / ATOM.MAX, c = A.to.clone(), ground = c.clone().setY(0), R = REDOX.atomR;
  const tilts = giant.shells.map((s) => s.tilt.getWorldQuaternion(new THREE.Quaternion()));
  giant.hide();
  blast.fire(ground, 0.35 + 0.65 * k, tilts);
  // 冲击：顿帧 → 白闪 → 慢放，镜头往下一砸、视野一缩
  G.hitstop = Math.max(G.hitstop, 0.13);
  slowmo(0.25, 0.75);
  G.fxv.flash = Math.max(G.fxv.flash || 0, 0.2);
  G.shake = Math.max(G.shake, 0.75);
  KICK.v.y -= 4.2;
  KICK.fovV -= 42;
  shockAt(c, 2.2);
  SFX.atomBoom(0.8 + 0.4 * k);
  SFX.shatter();
  slash.flash(c, 5, '#e8f6ff', 0.2, 1.6);
  slash.ring(ground, R * 1.12, '#9fe9ff', 0.85);
  slash.ring(ground, R * 0.7, '#c49bff', 0.6);
  sparks.ring(ground.clone().setY(0.12), 280, { r0: 0.8, speed: [14, 24], colors: PC.el.concat(PC.m, PC.hot), i: 3.8, size: 0.08, stretch: 0.06, life: [0.5, 0.9], lift: 0.5, drag: 1.2 });
  sparks.burst(c, 320, { speed: [6, 22], colors: PC.el.concat(PC.m, PC.ox, PC.hot), i: 4.4, size: [0.04, 0.09], life: [0.5, 1.1], stretch: 0.05, drag: 1.6, g: 3 });
  sparks.burst(c, 70, { dir: new V3(0, 1, 0), spread: 0.35, speed: [12, 26], colors: PC.hot.concat(PC.el), i: 4.6, size: [0.05, 0.09], life: [0.5, 0.9], stretch: 0.08, drag: 1.4 });
  gfx.puff(ground.clone().setY(0.8), { size: 7.5, life: 1.8, opacity: 0.5 });
  gfx.debris(ground, 60, { speed: [5, 14], up: [6, 14], size: [0.06, 0.24], r0: 1.5 });
  for (let i = 0; i < 9; i++) {
    const a = (i * Math.PI * 2) / 9 + rr(-0.12, 0.12);
    gfx.crack(ground, new V3(Math.cos(a), 0, Math.sin(a)), { len: R * rr(0.7, 0.95), width: 3, r0: 2.6, reveal: 0.25, heat: 2.4, life: 7, decay: 0.55, hot: i % 3 ? [0.5, 1.8, 3.6] : [2.4, 0.9, 3.6] });
  }
  // 余烬：焦痕上一直往上飘的电光
  G.emitters.push({
    until: G.time + 2.2,
    fn: (dt) => {
      for (let i = 0; i < Math.ceil(70 * dt); i++) {
        const a = rr(0, Math.PI * 2), d = Math.sqrt(rnd()) * R * 0.7;
        sparks.emit(ground.clone().add(new V3(Math.cos(a) * d, 0.1, Math.sin(a) * d)), new V3(rr(-0.3, 0.3), rr(1.2, 3.5), rr(-0.3, 0.3)), { color: pick(PC.el.concat(PC.m)), i: 3.4, size: rr(0.03, 0.05), life: rr(0.5, 1.1), tw: 0.5, drag: 0.8 });
      }
    },
  });
  // 伤害：吸进来的电子越多，炸得越狠
  const dmg = REDOX.atomBase + REDOX.atomPerE * n;
  const hit = inRadius(ground, R);
  for (const e of hit) dealDamage(dmg, 'crit', 1.9, { enemy: e, lift: 1.2, stop: 0.16, from: ground, cutDir: false, jit: 0.3 });
  // 吸进来的 n 颗电子全部甩出去：每颗飞进一只糰子的氮，还原 1 价（优先给还能降得最多的）
  const live = hit.filter((e) => e.alive);
  for (const e of live) if (e.ox === null) oxidize(e, 0);
  const room = new Map(live.map((e) => [e, e.ox === null ? 0 : e.ox - OX_MIN])), steps = new Map();
  for (let i = 0; i < n; i++) {
    let best = null;
    for (const e of live) if (room.get(e) > 0 && (!best || room.get(e) > room.get(best))) best = e;
    const from = c.clone().add(new V3(rr(-1.2, 1.2), rr(0.4, 2.2), rr(-1.2, 1.2)));
    if (!best) {
      // 没有糰子能再收电子了：电子四散
      sparks.burst(from, 16, { speed: [3, 8], colors: PC.el, i: 4, size: [0.03, 0.05], life: [0.3, 0.5], drag: 2 });
      continue;
    }
    const e = best, step = steps.get(e) || 0;
    room.set(e, room.get(e) - 1);
    steps.set(e, step + 1);
    giveElectron(from, e, { delay: 0.32 + i * 0.07, dur: 0.42, arc: 2.2, side: rr(-1.6, 1.6), onArrive: () => reduceOx(e, { from, big: true, step, stop: 0.012 }) });
  }
  toast(`原子核爆炸 · 吸收 ${n} 颗电子`);
  G.atom = null;
  G.atomCd = REDOX.eCd;
}
function updateAtom(dt) {
  blast.update(dt);
  giant.update(dt, camera);
  const A = G.atom;
  if (!A || !(dt > 0)) return;
  A.t += dt;
  A.setFlash = Math.max(0, A.setFlash - dt * 2);
  A.absorbFlash = Math.max(0, (A.absorbFlash || 0) - dt * 3);
  const J = witch.st.J, pos = giant.group.position;
  if (A.phase === 'summon') pos.copy(A.c);
  else if (A.phase === 'seat') {
    // 原子托着术士：跟着骨盆走，带一点弹簧的滞后（坐上去、第三段跃起时原子会一沉一弹）
    const want = J.pelvis.clone();
    want.y -= ATOM.RN + 0.1;
    A.vel.addScaledVector(want.sub(A.c), 90 * dt).multiplyScalar(Math.max(0, 1 - 11 * dt));
    A.c.addScaledVector(A.vel, dt);
    pos.copy(A.c);
    // 被动：每隔一阵从四周吸进一颗电子；平时也有细碎的电光不断被吸过去
    A.trickle += dt;
    if (A.trickle >= REDOX.atomTrickle) {
      A.trickle -= REDOX.atomTrickle;
      if (giant.n < ATOM.MAX) ambientElectron();
    }
    sparks.converge(A.c, Math.ceil((30 + 50 * giant.I) * dt), { r: [3, 6.5], colors: giant.n > ATOM.OCTET ? PC.m.concat(PC.el) : PC.el, i: 3.6, size: 0.035, life: 0.7, k: 14, swirl: 2 });
    // 没打完两套也不能一直坐着：时间到了自动丢
    if (G.time - A.start > REDOX.atomMaxT && (!witch.st.busy || witch.st.clip.spec.cancel !== undefined)) startThrow();
  } else if (A.phase === 'crit') {
    // 临界：原子剧烈抖动
    pos.copy(A.c).add(rv(0.06 + 0.05 * giant.I));
  } else if (A.phase === 'lift') {
    // 术士跃开时用念力把原子拽到头顶，越拽越紧（压缩）
    const holdAt = J.hR.clone().add(J.hL).multiplyScalar(0.5).add(new V3(0, 1.0, 0));
    const u = smooth(0, 0.45, A.t);
    pos.copy(A.from).lerp(holdAt, u).add(rv(0.05));
    giant.squeeze = lerp(1, 0.6, u);
    if (rnd() < dt * 30) sparks.emit(pos.clone().add(rv(1)), rv(2), { color: pick(PC.m.concat(PC.el)), i: 4, size: 0.04, life: 0.3, drag: 2 });
  } else if (A.phase === 'fly') {
    // 丢出去：抛物线飞向糰子，越飞越快，身后拖着一长串电光
    const u = clamp(A.t / A.dur, 0, 1), e = u * (0.55 + 0.45 * u), q = 1 - e;
    const prev = pos.clone();
    pos.copy(A.from).multiplyScalar(q * q).addScaledVector(A.mid, 2 * q * e).addScaledVector(A.to, e * e);
    giant.squeeze = lerp(0.6, 0.85, u);
    const v = pos.clone().sub(prev);
    for (let i = 0; i < 6; i++) sparks.emit(prev.clone().lerp(pos, rnd()).add(rv(0.35)), v.clone().multiplyScalar(-rr(2, 6)).add(rv(1)), { color: pick(PC.m.concat(PC.el, PC.hot)), i: 4.2, size: rr(0.04, 0.08), stretch: 0.05, life: rr(0.25, 0.5), drag: 2 });
    if (u >= 1) atomImplode();
  } else if (A.phase === 'implode') {
    giant.squeeze = lerp(0.85, 0.06, smooth(0, 0.13, A.t));
    if (A.t >= 0.13) atomBoom();
  }
}
/** 原子旁边的价态牌：氧化数、离子符号、电子组态、阶段、不稳定度 */
function updateAtomTag() {
  const el = $('#atomTag');
  const A = G.atom, show = !!A && G.char === 'witch' && giant.active && A.phase !== 'fly' && A.phase !== 'implode';
  el.hidden = !show;
  if (!show) return;
  const n = giant.n, I = giant.I;
  if (el.dataset.n !== String(n)) {
    el.dataset.n = String(n);
    $('#atOx').textContent = oxSign(-n);
    $('#atSym').innerHTML = n ? `N<sup>${n > 1 ? n : ''}−</sup>` : 'N';
    $('#atCfg').textContent = atomConfig(n);
    $('#atE').textContent = `吸收 e⁻ × ${n} / ${ATOM.MAX}`;
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
  }
  setText('#atStage', A.phase === 'seat' || A.phase === 'summon' ? atomStage(n) : '临界 · 丢出！');
  $('#atBar').style.width = `${(Math.max(I, 0.02) * 100).toFixed(1)}%`;
  el.style.setProperty('--c', I < 0.01 ? (n >= ATOM.OCTET ? '#7fffd4' : '#5fe3ff') : I < 0.5 ? '#9f9bff' : I < 0.85 ? '#c78cff' : '#ffffff');
  el.classList.toggle('crit', I > 0.85 || A.phase !== 'seat');
  // 跟着原子：放在原子左侧（窄屏固定在上方）
  if (innerWidth < 640) {
    el.style.transform = `translate(${innerWidth / 2}px, 126px) translate(-50%, 0)`;
    return;
  }
  const c = giant.center, camR = new V3().setFromMatrixColumn(camera.matrixWorld, 0);
  const outer = giant.shells.reduce((m, s) => (s.vis > 0.05 ? Math.max(m, s.r) : m), 1.2) * giant.squeeze;
  pv.copy(c).project(camera);
  const x0 = (pv.x * 0.5 + 0.5) * innerWidth, y0 = (-pv.y * 0.5 + 0.5) * innerHeight;
  pv.copy(c).addScaledVector(camR, -outer).project(camera);
  const x1 = (pv.x * 0.5 + 0.5) * innerWidth;
  const x = clamp(x1 - 18, 400, innerWidth - 20), y = clamp(y0 - 20, 130, innerHeight - 190);
  el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-100%, -50%)`;
}

/* ---------------- 氮素术士的事件 ---------------- */
function onWitchEvent(ev) {
  const w = witch.st;
  switch (ev.type) {
    case 'bolt': {
      // 普攻：氧原子弹，每发命中把目标的氮 +1 价
      const n = ev.n;
      witch.pulse(n === 3 ? 1.4 : 1, 1);
      // 坐在原子上时从手心射出（第二段左手、第三段双手之间），平时从身旁的小原子射出
      const J = w.J, from = G.atom ? (n === 1 ? J.hR.clone() : n === 2 ? J.hL.clone() : J.hR.clone().add(J.hL).multiplyScalar(0.5)) : witch.ringCenter.clone();
      const list = enemies().sort((a, b) => a.group.position.distanceTo(w.pose.root) - a.radius - (b.group.position.distanceTo(w.pose.root) - b.radius));
      const dmg = REDOX.bolt[n - 1];
      for (let i = 0; i < REDOX.boltN[n - 1]; i++) {
        const e = list[i % list.length];
        const to = ePos(e).add(new V3(rr(-0.3, 0.3), rr(-0.2, 0.4), 0));
        const side = n === 1 ? 0.15 : (i - (n - 1) / 2) * 0.9;
        bolts.fire(from, to, {
          side, size: n === 3 ? 1.25 : 1, speed: 26, delay: i * 0.05,
          onHit: (p) => {
            if (!e.alive) return;
            dealDamage(dmg, 'ox', 0.4, { enemy: e, at: p.clone().add(new V3(0, 0.4, 0)) });
            oxidize(e, REDOX.boltOx);
            slash.flash(p, 1.6, '#ff8a4a', 0.16, 1.8);
            sparks.burst(p, 40, { speed: [3, 9], colors: PC.ox, i: 4.5, size: [0.03, 0.06], life: [0.25, 0.5], stretch: 0.035, drag: 3 });
            sparks.ring(p, 22, { normal: p.clone().sub(from).normalize(), speed: [4, 7], colors: PC.ox, i: 3.5, size: 0.05, life: [0.2, 0.35] });
            SFX.oxidize(n === 3 ? 1.3 : 1);
            G.shake = Math.max(G.shake, 0.08);
          },
        });
      }
      sparks.burst(from, 30, { speed: [2, 5], colors: PC.ox, i: 4, size: [0.03, 0.05], life: [0.2, 0.4], drag: 3 });
      break;
    }
    case 'atomSummon':
      atomSummon();
      break;
    case 'atomSit':
      atomSit();
      break;
    case 'atomCrit':
      atomCrit();
      break;
    case 'atomLift':
      atomLift();
      break;
    case 'atomThrow':
      atomThrow();
      break;
    case 'land':
      // 丢原子前从核顶跃下、落地
      if (w.current === 'aThrow') {
        SFX.land(0.9);
        sparks.ring(ev.pos.clone().setY(0.06), 30, { speed: [2.5, 4.5], colors: PC.el, i: 2.6, size: 0.05, life: [0.3, 0.5], lift: 0.4 });
        slash.ring(ev.pos, 1.4, '#9fe9ff', 0.3);
        G.shake = Math.max(G.shake, 0.08);
      }
      break;
    case 'oxCharge': {
      // Q 起手：原子被橙红的光点包住，镜头拉到侧面
      witch.pulse(2.4, 1);
      G.emitters.push({
        until: G.time + 0.5,
        fn: (dt) => sparks.converge(witch.ringCenter, Math.ceil(170 * dt), { r: [1.5, 4], colors: PC.ox, i: 4.4, size: 0.05, life: 0.6, k: 24, swirl: 2 }),
      });
      startCine([{ t: 0.35, pos: [6.2, 3.4, 12.2], look: [0.2, 1.3, 1.8], fov: 50 }, { t: 2.1, pos: [5.6, 3.6, 11.6], look: [0.2, 1.3, 1.5], fov: 50 }], [2.1, 2.9]);
      toast('全还原');
      break;
    }
    case 'oxAll': {
      // 先挂上：每只糰子随机挂上 +5 / +4 / +3（覆盖原来的价态）
      const from = witch.ringCenter.clone();
      for (const e of enemies()) {
        const v = pick(REDOX.ultTop), c = ePos(e), mid = from.clone().lerp(c, 0.5).add(new V3(0, 1.4, 0));
        sparks.stream((u) => from.clone().multiplyScalar((1 - u) * (1 - u)).addScaledVector(mid, 2 * u * (1 - u)).addScaledVector(c, u * u), 30, { speed: [3, 4], colors: PC.ox, i: 4.6, size: 0.06, spreadT: 0.2, life: 0.45, jitter: 0.05 });
        after(0.14, () => {
          if (!e.alive) return;
          // 价态升到 v：多出来的价数 = 被抽走的电子数，一颗颗飞回术士的原子
          takeElectrons(e, v - (e.ox ?? 0), { dur: 0.26, gap: 0.022 });
          e.ox = v;
          e.oxFlash = 1.5;
          oxTagFx(e, 2);
          sparks.burst(c, 46, { speed: [3, 9], colors: PC.ox, i: 4.6, size: [0.03, 0.06], life: [0.25, 0.5], stretch: 0.035, drag: 3 });
          slash.flash(c, e.minion ? 1.6 : 2.4, '#ff7a3d', 0.2, 1.6);
          e.punch(c.clone().sub(from).setY(0), 0.5);
        });
      }
      G.shake = Math.max(G.shake, 0.18);
      SFX.oxidize(1.6);
      break;
    }
    case 'reduceAll': {
      // 瞬间还原到 -3：每降 1 价一次固定伤害，最后报出这只糰子的总量
      witch.pulse(3, -1);
      const from = witch.ringCenter.clone();
      slash.ring(w.pose.root.clone().setY(0.05), 6, '#5fe3ff', 0.5);
      sparks.ring(w.pose.root.clone().setY(0.1), 90, { speed: [8, 13], colors: PC.el, i: 3.8, size: 0.06, life: [0.4, 0.7], lift: 0.4 });
      for (const e of enemies()) {
        if (e.ox === null) continue;
        const n = e.ox - OX_MIN;
        electronBeam(from, ePos(e), 50);
        // 一价一颗电子，沿着电子流排队飞进去；每到一颗降一价
        for (let i = 0; i < n; i++)
          giveElectron(from, e, {
            delay: i * 0.07, dur: 0.26, arc: 0.9, side: ((i % 3) - 1) * 0.35,
            onArrive: () => {
              reduceOx(e, { from, big: true, step: i, stop: i === n - 1 ? 0.07 : 0.01 });
              if (i === n - 1) after(0.08, () => total());
            },
          });
        const total = () => {
          if (!e.alive) return;
          showDamage(n * REDOX.reduceDmg, 'rdT', tagPos(e).add(new V3(0, e.minion ? 0.85 : 1.0, 0)), 0);
          sparks.burst(ePos(e), 70, { speed: [3, 10], colors: PC.el.concat(PC.hot), i: 4.6, size: [0.03, 0.07], life: [0.3, 0.6], stretch: 0.04, drag: 2.6 });
          slash.ring(e.group.position.clone().setY(0.05), e.radius * 2, '#9ff0ff', 0.35);
        };
      }
      G.shake = Math.max(G.shake, 0.3);
      KICK.v.y -= 1.5;
      KICK.fovV -= 14;
      SFX.heavy(0.8);
      break;
    }
    case 'end': {
      if (['w1', 'w2', 'w3', 'aw1', 'aw2', 'aw3'].includes(w.current)) G.lastWEnd = G.time;
      if (w.current === 'wQ' || w.current === 'aThrow') G.locked = false;
      if (w.current === 'aThrow') G.wCombo = 0;
      // 坐着打完一套（第三段收招）记一套；打满就丢出原子核
      if (w.current === 'aw3' && G.atom && G.atom.phase === 'seat') {
        G.atom.sets++;
        G.atom.setFlash = 1;
        if (G.atom.sets >= REDOX.atomSets) {
          startThrow();
          break;
        }
      }
      if (G.queue && G.real - G.queueT < 1.0) runQueue();
      else G.queue = null;
      break;
    }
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
  if (name === 's4') stick.scythe.visible = false;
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
  if (name === 'ea2' || name === 'iai' || name === 'entrance') {
    G.locked = false;
    after(name === 'entrance' ? 0.35 : 0.55, () => {
      if (!stick.busy && stick.stance === 'sheathed' && G.char === 'sword') play('redraw');
    });
  }
  if (['s1', 's2', 's3', 's4'].includes(name)) {
    G.lastS = name;
    G.lastSEnd = G.time;
  }
  if (G.queue && G.real - G.queueT < (G.scythe && G.queue === 'attack' ? 3 : 1)) runQueue();
  else G.queue = null;
}

/* ---------------- 换人 ---------------- */
function switchTo(c) {
  if (!G.ready) return;
  const btn = c === 'sword' ? '#mem1' : '#mem2';
  if (G.char === c) return;
  if (G.switchCd > 0 || G.locked || G.ent || G.caging || G.ult || G.atom) return pulse(btn);
  hold.down = false;
  G.queue = null;
  if (c === 'witch') {
    // 剑士化作花瓣离场，术士在一圈电子里出现
    const p = stick.J.chest.clone();
    endScythe();
    for (let i = 0; i < 50; i++) rose.emitPetal(p.clone().add(rv(0.6)), rv(2.5).add(new V3(0, 2, 0)), { life: rr(1, 2), drag: 1.4 });
    sparks.burst(p, 50, { speed: [2, 6], colors: PC.rose.concat(PC.blood), i: 4, size: [0.03, 0.06], life: [0.3, 0.7], drag: 2.4 });
    stick.clip = null;
    stick.group.visible = false;
    G.char = 'witch';
    witch.st.teleport(HOME.clone(), faceYaw(HOME, target), 'witch');
    witch.visible = true;
    playW('wIn');
    slash.ring(HOME, 3.5, '#5fa8ff', 0.5);
    sparks.ring(HOME.clone().setY(0.08), 70, { speed: [5, 8], colors: PC.el, i: 4, size: 0.06, life: [0.4, 0.7], lift: 0.6 });
    sparks.burst(HOME.clone().setY(1.5), 60, { speed: [1, 4], colors: PC.el, i: 4, size: [0.03, 0.06], life: [0.5, 1.0], drag: 1.5 });
    G.switchCd = SWITCH_CD;
    toast('氮素术士 · 氧化还原');
  } else startEntrance();
}

/* ---------------- 登场技「蔷薇·断界」 ---------------- */
// 未见其人，先见其斩：画面冻结变暗 → 一道极细的暗红剑光横扫 → 画面沿斩线真正裂成上下两半、错位 →
// 两半合拢的瞬间像玻璃一样碎开（暗红剑气、大量花瓣、登场伤害）→ 剑士出现在战场中央，背对敌人缓缓收刀 → 合鞘时迟来的伤害
function startEntrance() {
  const sc = slime.center.clone().add(slime.group.position).project(camera);
  G.ent = { r0: G.real, stage: 0, freeze: true, camHold: true, dark: 1.3, tint: 0.4, line: 0, reveal: 0, ly: clamp(sc.y * 0.5 + 0.5, 0.3, 0.7) };
  G.entAngle = -0.1;
  G.lineAngle = G.entAngle;
  G.lineX = 0.5;
  G.locked = true;
  G.queue = null;
  G.switchCd = SWITCH_CD;
  G.entHit = [];
  // 术士身形一闪而逝
  sparks.burst(witch.st.J.chest, 60, { speed: [1, 4], colors: PC.el, i: 4, size: [0.03, 0.06], life: [0.4, 0.8], drag: 2 });
  witch.visible = false;
  witch.st.clip = null;
  G.char = 'sword';
  G.fxv.desat = 0;
}
const easeOut = (x) => 1 - (1 - clamp(x, 0, 1)) ** 3;
function updateEntrance() {
  const E = G.ent, t = G.real - E.r0, fx = G.fxv;
  // 第一阶段：冻结、变暗去色，极细剑光从左向右扫过
  fx.desat = Math.min(0.92, t * 6);
  E.line = t > 0.1 ? 1 : 0;
  E.reveal = smooth(0.1, 0.36, t);
  // 第二阶段：画面沿斩线裂开、上下错位（剑士仍不出现）
  if (t >= 0.58 && t < 1.28) {
    const u = easeOut((t - 0.58) / 0.42);
    fx.gap = 0.05 * u;
    fx.shift = 0.05 * u + (t > 1.0 ? Math.sin(t * 90) * 0.0018 : 0);
    fx.tilt = 0.012 * u;
    E.line = Math.max(0, 1 - (t - 0.58) / 0.12);
    if (E.stage < 1) {
      E.stage = 1;
      G.shake = Math.max(G.shake, 0.25);
    }
  }
  // 两半合拢
  if (t >= 1.28 && t < 1.34) {
    const u = (t - 1.28) / 0.06;
    fx.gap = 0.05 * (1 - u * u);
    fx.shift = 0.05 * (1 - u * u);
    fx.tilt = 0.012 * (1 - u);
    E.line = 0;
  }
  // 第三阶段：玻璃般碎裂，暗红剑气与花瓣，登场伤害
  if (t >= 1.34 && E.stage < 2) {
    E.stage = 2;
    E.freeze = false;
    E.line = 0;
    fx.gap = 0;
    fx.shift = 0;
    fx.tilt = 0;
    fx.shatter = 1;
    E.dark = 0.3;
    E.tint = 0.35;
    SU.uSeed.value = rr(0, 40);
    const n = new THREE.Vector2(-Math.sin(G.entAngle), Math.cos(G.entAngle));
    shards.burst(camera, { n: 110, lineN: n });
    SFX.shatter();
    Object.assign(fx, { flash: 0.22, aberr: 0.022, split: 0.012 });
    G.shake = 0.6;
    const list = enemies();
    G.entHit = list.slice();
    const cf = camera.getWorldDirection(new V3()).negate();
    const camR = new V3(1, 0, 0).applyQuaternion(camera.quaternion);
    // 一道横贯敌群的暗红剑气
    const cc = slime.center.clone().add(slime.group.position);
    slash.arc({ center: cc.clone().addScaledVector(cf, -2), U: camR.clone().negate().applyAxisAngle(cf, G.entAngle), V: cf, radius: 9, span: Math.PI, width: 2.2, dur: 0.9, sweep: 0.08, core: '#ffffff', edge: '#e0002a', intensity: 3.6, dark: '#22000a', darkA: 0.8 });
    list.forEach((e, k) => {
      const c = ePos(e), s = e.minion ? 0.55 : 1;
      after(0.02 + k * 0.035, () => {
        dealDamage(e.minion ? SWORD_DMG.entClick[1] : SWORD_DMG.entClick[0], 'crit', 1.0, { enemy: e, at: c.clone().add(new V3(0, 0.8 * s, 0)), from: c.clone().addScaledVector(cf, 3) });
        sparks.burst(c, Math.round(90 * s), { speed: [4, 13], colors: PC.blood.concat(PC.hot), i: 4.5, size: [0.03, 0.07], life: [0.3, 0.7], stretch: 0.035, drag: 2.4 });
        for (let i = 0; i < 26 * s; i++) rose.emitPetal(c.clone().add(rv(0.5)), camR.clone().multiplyScalar(rr(2, 6)).add(rv(2)).add(new V3(0, 1.5, 0)), { life: rr(1.2, 2.2), drag: 1.3 });
        e.setBound(true);
        after(1.0, () => e.setBound(false));
      });
    });
    rose.storm(camera, 1, { count: 460, roses: 24 });
    // 横扫画面的暗红剑气光痕
    const fwd = camera.getWorldDirection(new V3());
    for (let j = 0; j < 200; j++) {
      const d = rr(3, 14), hw = d * Math.tan((camera.fov * Math.PI) / 360) * camera.aspect;
      const q = camera.position.clone().addScaledVector(fwd, d).addScaledVector(camR, rr(-1.3, 1.3) * hw);
      q.y = cc.y + rr(-0.5, 0.5) * (0.4 + d / 14);
      sparks.emit(q, camR.clone().multiplyScalar(rr(20, 44)).add(rv(0.6)), { color: pick(PC.blood.concat(PC.hot)), i: rr(2, 3.6), size: rr(0.018, 0.04), life: rr(0.18, 0.4), stretch: 0.025, drag: 2.2 });
    }
  }
  // 第四阶段：剑士出现在战场中央，背对敌人
  if (t >= 1.56 && E.stage < 3) {
    E.stage = 3;
    E.camHold = false;
    E.tint = 0;
    E.dark = 0;
    const yaw = faceYaw(ENT_POS, target) + Math.PI;
    stick.setWeaponMode('blade');
    stick.teleport(ENT_POS.clone(), yaw, 'guard');
    stick.group.visible = true;
    play('entrance');
    const p = ENT_POS.clone().setY(1.2);
    for (let i = 0; i < 70; i++) {
      const a = (i / 70) * Math.PI * 2;
      rose.emitPetal(p.clone().add(new V3(Math.cos(a) * 1.4, rr(-1, 1), Math.sin(a) * 1.4)), new V3(-Math.sin(a) * 3, rr(0.5, 2), Math.cos(a) * 3), { life: rr(1.2, 2.2), drag: 1.4 });
    }
    sparks.ring(ENT_POS.clone().setY(0.08), 90, { speed: [6, 10], colors: PC.blood.concat(PC.rose), i: 4, size: 0.06, life: [0.4, 0.7], lift: 0.4 });
    slash.ring(ENT_POS, 4, '#ff3355', 0.5);
    relCine([{ t: 0.05, pos: [2.1, 1.35, -8.2], look: [0.15, 1.45, 1.5], fov: 40 }, { t: 2.7, pos: [1.7, 1.45, -6.9], look: [0.15, 1.45, 1.5], fov: 38 }], [3.0, 3.9]);
    showTitle('蔷薇 · 断界');
  }
  if (t >= 1.7) G.ent = null;
}
function showTitle(txt) {
  const el = $('#bigTitle');
  el.textContent = txt;
  el.hidden = false;
  el.classList.remove('show');
  void el.offsetWidth;
  el.classList.add('show');
  clearTimeout(showTitle.h);
  showTitle.h = setTimeout(() => (el.hidden = true), 2600);
}
// 蔷薇之息满：花瓣绕身旋转，暗红剑气一缕缕往上窜
function breathAura(dt) {
  const J = stick.J, R = stick.pose.root;
  G.auraA = (G.auraA || 0) + dt * 34;
  while (G.auraA > 1) {
    G.auraA -= 1;
    const a = rnd() * Math.PI * 2, r = rr(0.7, 1.2);
    const p = R.clone().add(new V3(Math.cos(a) * r, rr(0.2, 2.2), Math.sin(a) * r));
    if (rnd() < 0.45) rose.emitPetal(p, new V3(-Math.sin(a) * 2.2, rr(0.6, 1.4), Math.cos(a) * 2.2), { life: rr(0.8, 1.3), drag: 1.2, g: -0.2 });
    else sparks.emit(p, new V3(-Math.sin(a) * 1.2, rr(2.5, 5), Math.cos(a) * 1.2), { color: pick(PC.blood.concat(['#ff9aa8'])), i: rr(3, 4.5), size: rr(0.03, 0.05), life: rr(0.35, 0.6), stretch: 0.06, drag: 1.5 });
  }
  G.auraR = (G.auraR || 0) - dt;
  if (G.auraR <= 0) {
    G.auraR = 0.7;
    slash.ring(R, 1.8, '#ff2a4a', 0.5);
  }
  void J;
}

/* ---------------- 终结技收尾：两枝蔷薇从画面两侧合拢 ---------------- */
// 贴着镜头平面布置：两枝都在画面外，直到入场那一刻
let roseFinale = null;
function startRoseFinale() {
  const group = new THREE.Group(), branches = [], blades = [], owned = [];
  const own = (item) => {
    owned.push(item);
    return item;
  };
  const bark = own(new THREE.MeshStandardMaterial({ color: 0x48322e, roughness: 0.76 })), green = getMaterials('crimson');
  const leaves = createLeafGeometries({ size: 0.23, n: 5, seed: 42, lod: true });
  own(leaves.leaf);
  own(leaves.green);
  for (const sign of [-1, 1]) {
    const arm = new THREE.Group(), bloom = new THREE.Group();
    const curve = new THREE.CatmullRomCurve3([new V3(0, 0, 0), new V3(sign * 0.75, 0.15 * sign, -0.05), new V3(sign * 1.75, -0.29 * sign, -0.22), new V3(sign * 3.6, 0.32 * sign, -0.48), new V3(sign * 6.4, -0.22 * sign, -0.52)]);
    arm.add(new THREE.Mesh(own(new THREE.TubeGeometry(curve, 48, 0.082, 8)), bark));
    for (let n = 0; n < 7; n++) {
      const twig = new THREE.Group();
      twig.position.copy(curve.getPointAt(0.08 + n * 0.125));
      twig.rotation.z = sign * (n % 2 ? 2.42 : 0.65);
      twig.rotation.y = sign * 0.36;
      twig.add(new THREE.Mesh(leaves.leaf, green.leaf), new THREE.Mesh(leaves.green, green.green));
      arm.add(twig);
    }
    const flower = createBloomGeometries({ stage: 1, size: 1, petals: 35, seed: sign < 0 ? 54 : 81, palette: 'crimson', lod: false, openCenter: 0.87 });
    flower.petal.computeBoundingSphere();
    const rad = flower.petal.boundingSphere.radius;
    const pigment = own(green.petal.clone());
    pigment.color.set(sign < 0 ? '#f7a3b7' : '#fa7996');
    bloom.add(new THREE.Mesh(own(flower.petal), pigment), new THREE.Mesh(own(flower.green), green.green));
    bloom.scale.setScalar(0.92 / rad);
    bloom.rotation.set(1.14, 0, sign * 0.56);
    arm.add(bloom);
    group.add(arm);
    branches.push({ arm, bloom, sign });
  }
  const geo = own(new THREE.BufferGeometry()), v = [], colors = [];
  const triangle = (a, b, c, tint) => {
    v.push(...a, ...b, ...c);
    const color = new THREE.Color(tint);
    for (let j = 0; j < 3; j++) colors.push(color.r, color.g, color.b);
  };
  triangle([-1, 0, 0], [0.75, 0.025, 0], [1.4, 0.005, 0], 0xffe4b0);
  triangle([-1, 0, 0], [1.4, 0.005, 0], [0.37, -0.031, 0], 0xff87ad);
  triangle([-1.08, -0.065, 0], [-0.94, 0.057, 0], [-0.91, 0.049, 0], 0xfbc4a1);
  triangle([-1.35, -0.012, 0], [-0.94, 0.014, 0], [-0.94, -0.014, 0], 0xbc6b8d);
  geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const rng = mulberry32(941);
  for (let i = 0; i < 96; i++) {
    const mat = own(new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, depthTest: false }));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.visible = false;
    mesh.renderOrder = 16;
    group.add(mesh);
    blades.push({ mesh, start: 0.18 + i * 0.039, angle: rng() * Math.PI * 2, offset: (rng() - 0.5) * 0.72, length: 0.52 + rng() * 0.9, life: 0.23 + rng() * 0.22 });
  }
  scene.add(group);
  roseFinale = { group, branches, blades, owned, start: G.time };
}
function updateRoseFinale() {
  const fx = roseFinale;
  if (!fx) return;
  const t = G.time - fx.start;
  if (t > 5.8) {
    scene.remove(fx.group);
    fx.owned.forEach((o) => o.dispose());
    roseFinale = null;
    return;
  }
  const forward = camera.getWorldDirection(new V3()), depth = Math.max(3, ePos(slime).sub(camera.position).dot(forward) - 0.65);
  fx.group.position.copy(camera.position).addScaledVector(forward, depth);
  fx.group.quaternion.copy(camera.quaternion);
  const halfY = Math.tan((camera.fov * Math.PI) / 360) * depth, halfX = halfY * camera.aspect, unit = Math.min(halfX, halfY) * 0.7;
  fx.group.scale.setScalar(unit);
  const width = halfX / unit;
  for (const b of fx.blades) {
    const p = (t - b.start) / b.life;
    b.mesh.visible = p >= 0 && p <= 1;
    if (!b.mesh.visible) continue;
    const d = (p - 0.5) * 2.5, cs = Math.cos(b.angle), sn = Math.sin(b.angle);
    b.mesh.position.set(cs * d - sn * b.offset, sn * d + cs * b.offset, 0.18);
    b.mesh.rotation.z = b.angle;
    b.mesh.scale.set(b.length * Math.sin(Math.PI * p) ** 0.45, 1.4, 1);
    b.mesh.material.opacity = Math.sin(Math.PI * p) ** 0.6;
  }
  const enter = smooth(3.12, 4.5, t), press = smooth(4.49, 4.95, t), retreat = smooth(5.13, 5.77, t);
  for (const { arm, bloom, sign } of fx.branches) {
    const outside = width + 1.7;
    arm.visible = t >= 3.12;
    const gap = lerp(lerp(outside, 0.86, enter), 0.52, press);
    arm.position.set(sign * lerp(gap, outside, retreat), sign * (0.42 * (1 - enter) + 0.07), 0.1);
    arm.rotation.z = sign * (0.19 * (1 - enter) - 0.07 * press + 0.15 * retreat);
    arm.scale.set(1 - 0.15 * press * (1 - retreat), 1 + 0.06 * press, 1);
    bloom.rotation.y = sign * (0.15 + 0.28 * enter);
  }
}

/* ---------------- 镜头 ---------------- */
const camLook = new V3(0, 1.5, 1);
const orbit = { yaw: 0, pitch: 0, dragging: false };
function followCam(out) {
  const s = act().pose.root;
  const anchor = HOME.clone().lerp(s, 0.28);
  const look = new V3(-0.9, 1.6, 1.8).lerp(new V3(anchor.x, 1.7, anchor.z), 0.25);
  const base = new V3(5.0, 3.9, 14.2).sub(new V3(-0.9, 1.6, 1.8));
  base.applyAxisAngle(new V3(0, 1, 0), orbit.yaw);
  const ax = new V3(base.z, 0, -base.x).normalize();
  base.applyAxisAngle(ax, -orbit.pitch);
  base.y = Math.max(base.y, 0.6 - look.y + 0.5);
  // 电子过载：术士坐得高、原子很大，镜头抬高一点、退远一点
  if (G.atomCam > 0.001) {
    look.y += 1.05 * G.atomCam;
    base.multiplyScalar(1 + 0.2 * G.atomCam);
  }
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
  if (G.ent && G.ent.camHold) {
    // 断界前半段：镜头定住，只有微微的震动
    const sh = G.shake * G.shake;
    camera.position.copy(camState.pos).add(new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).multiplyScalar(sh * 0.5));
    camera.lookAt(camState.look);
    G.shake = Math.max(0, G.shake - rdt * 1.6);
    return;
  }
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
  // 打击的镜头冲击（弹簧，用真实时间：顿帧时镜头还在被「顶」）
  {
    const h = Math.min(rdt, 1 / 30);
    KICK.v.addScaledVector(KICK.p, -150 * h).multiplyScalar(Math.max(0, 1 - 15 * h));
    KICK.p.addScaledVector(KICK.v, h);
    KICK.fovV += (-240 * KICK.fov - 22 * KICK.fovV) * h;
    KICK.fov += KICK.fovV * h;
  }
  const sh = G.shake * G.shake;
  camera.position.copy(camState.pos).add(new V3(rr(-1, 1), rr(-1, 1), rr(-1, 1)).multiplyScalar(sh * 0.9)).add(KICK.p);
  camera.fov = camState.fov + clamp(KICK.fov, -9, 4);
  camera.updateProjectionMatrix();
  camera.lookAt(camState.look.clone().add(KICK.p));
  G.shake = Math.max(0, G.shake - rdt * 1.6);
}

/* ---------------- 伤害数字 / 界面 ---------------- */
const dmgLayer = $('#dmg');
const floaters = [];
function showDamage(n, kind, pos, jit = 0.4) {
  const el = document.createElement('div');
  el.className = 'num ' + kind;
  el.textContent = n.toLocaleString('en-US');
  dmgLayer.appendChild(el);
  const big = kind === 'crit' || kind === 'rdT';
  floaters.push({ el, kind, pos: pos.clone().add(new V3(rr(-jit, jit), 0, 0)), t: 0, life: big ? 1.6 : 1.0, vy: big ? 0.6 : kind === 'rd' ? 0.7 : 1.1 });
}
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.h);
  toast.h = setTimeout(() => (el.hidden = true), 1600);
}
const pv = new V3();
const _txt = new Map();
function setText(sel, t) {
  if (_txt.get(sel) === t) return;
  _txt.set(sel, t);
  $(sel).textContent = t;
}
function updateUI(rdt) {
  for (const f of floaters) {
    f.t += rdt;
    f.pos.y += f.vy * rdt;
    pv.copy(f.pos).project(camera);
    // 镜头拉近时数字可能落到画面外：夹回画面内侧
    const mx = Math.min(140, innerWidth * 0.22);
    const x = clamp((pv.x * 0.5 + 0.5) * innerWidth, mx, innerWidth - mx), y = clamp((-pv.y * 0.5 + 0.5) * innerHeight, 90, innerHeight - 130);
    const pop = f.t < 0.12 ? 1.6 - (f.t / 0.12) * 0.6 : 1;
    // 暴击数字被「砸」出来时抖一下
    const jit = f.kind === 'crit' && f.t < 0.2 ? Math.sin(f.t * 130) * 7 * (1 - f.t / 0.2) : 0;
    f.el.style.transform = `translate(${x + jit}px, ${y}px) translate(-50%, -50%) scale(${pop})`;
    f.el.style.opacity = String(1 - smooth(f.life * 0.65, f.life, f.t));
    if (f.t > f.life) f.el.remove();
  }
  for (let i = floaters.length - 1; i >= 0; i--) if (floaters[i].t > floaters[i].life) floaters.splice(i, 1);
  $('#hpFill').style.width = `${(slime.hp / slime.maxHp) * 100}%`;
  $('#hpText').textContent = `${Math.max(0, Math.round(slime.hp)).toLocaleString('en-US')} / ${slime.maxHp.toLocaleString('en-US')}`;
  const btnE = $('#btnE'), btnQ = $('#btnQ'), btnA = $('#btnA');
  const W = G.char === 'witch';
  const domainLeft = G.domainEnd !== null ? Math.max(0, G.domainEnd - G.time) : 0;
  const domainOn = (!!(garden && (garden.grown || garden.busy)) && !G.domainSpent) || G.caging;
  // Q：剑士 = 蔷薇庭园；术士 = 全还原
  btnQ.style.setProperty('--cd', W ? G.rUltCd / REDOX.ultCd : domainOn ? 1 - domainLeft / DOMAIN_DUR : G.ultCd / ULT_CD);
  btnQ.classList.toggle('on', !W && (G.ult || domainOn));
  btnQ.classList.toggle('nitro', W);
  $('#cdQ').textContent = W ? (G.rUltCd > 0 ? G.rUltCd.toFixed(1) : '') : domainOn && domainLeft > 0 ? domainLeft.toFixed(0) : G.ultCd > 0 ? G.ultCd.toFixed(1) : '';
  setText('#bigQ', W ? '还' : '庭');
  btnQ.setAttribute('aria-label', W ? '终结技 全还原' : '终结技 蔷薇庭园');
  // E：剑士 = 蔷薇之镰；术士 = 电子过载
  const eCd = W ? (G.atom ? 0 : G.atomCd) : G.scythe ? 0 : G.sCd, eMax = W ? REDOX.eCd : S_CD;
  btnE.style.setProperty('--cd', eCd / eMax);
  btnE.classList.toggle('on', W ? !!G.atom : G.scythe);
  btnE.classList.toggle('nitro', W);
  $('#cdE').textContent = eCd > 0 ? eCd.toFixed(1) : '';
  setText('#bigE', W ? '核' : '镰');
  btnE.setAttribute('aria-label', W ? 'E 技能 电子过载' : 'E 技能 蔷薇之镰');
  setText('#bigA', W ? '氧' : G.scythe ? '镰' : '斩');
  btnA.classList.toggle('nitro', W);
  btnA.classList.toggle('rose', !W && (G.scythe || G.breath >= 1));
  btnA.style.setProperty('--hold', hold.down && !hold.fired ? clamp((G.real - hold.t0) / HOLD_T, 0, 1) : 0);
  setText('#kA', W ? '氧化弹 · J' : G.breath >= 1 ? '长按 J 拔刀' : '普攻 · J');
  // 队伍
  $('#mem1').classList.toggle('on', !W);
  $('#mem2').classList.toggle('on', W);
  for (const id of ['#mem1', '#mem2']) $(id).style.setProperty('--cd', G.switchCd / SWITCH_CD);
  // 蔷薇之息
  const br = $('#breath'), segs = br.children[1].children, filled = Math.round(G.breath * 8);
  for (let i = 0; i < 8; i++) segs[i].classList.toggle('f', i < filled);
  br.classList.toggle('full', G.breath >= 1);
  br.classList.toggle('dim', W);
  br.style.setProperty('--flash', G.breathFlash);
  setText('#breathPct', `${Math.round(G.breath * 100)}%`);
  const banner = $('#banner');
  const atomOn = !!G.atom && W;
  banner.hidden = !G.scythe && !G.ult && !(G.domainEnd !== null || G.caging) && !atomOn;
  const stageName = G.char === 'sword' && stick.busy ? stick.clip.spec.stage : null;
  if (G.ult) {
    $('#bannerText').textContent = '终结技 · 蔷薇庭园';
    $('#bannerBar').style.width = '100%';
  } else if (G.caging) {
    $('#bannerText').textContent = '蔷薇庭园 · 牢笼';
    $('#bannerBar').style.width = '0%';
  } else if (!G.eActive && G.domainEnd !== null) {
    $('#bannerText').textContent = `蔷薇庭园 · 剩余 ${Math.ceil(domainLeft)} 秒`;
    $('#bannerBar').style.width = `${(domainLeft / DOMAIN_DUR) * 100}%`;
  } else if (G.scythe) {
    $('#bannerText').textContent = stageName ? `蔷薇之镰 · ${stageName}` : `蔷薇之镰 · 剩余 ${Math.ceil(Math.max(0, G.sTimer))} 秒`;
    $('#bannerBar').style.width = `${(Math.max(0, G.sTimer) / S_DURATION) * 100}%`;
  } else if (atomOn) {
    const A = G.atom, left = Math.max(0, REDOX.atomMaxT - (G.time - A.start));
    if (A.phase === 'summon') {
      setText('#bannerText', '电子过载 · 召唤氮原子');
      $('#bannerBar').style.width = '100%';
    } else if (A.phase === 'seat') {
      setText('#bannerText', `电子过载 · 普攻 ${A.sets}/${REDOX.atomSets} 套 · ${Math.ceil(left)} 秒`);
      $('#bannerBar').style.width = `${(left / REDOX.atomMaxT) * 100}%`;
    } else {
      setText('#bannerText', '原子核临界 · 丢出！');
      $('#bannerBar').style.width = '100%';
    }
  }
  $('#banner').classList.toggle('nitro', atomOn && !G.scythe && !G.ult && G.domainEnd === null);
  updateAtomTag();
  updateOxTags();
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
  if (G.ent) updateEntrance();
  if (G.ent && G.ent.freeze) dt = 0;
  else if (G.hitstop > 0) {
    G.hitstop -= rdt;
    dt = 0;
    // 顿帧结束：再慢放一小下，像刀刃从肉里拖过去
    if (G.hitstop <= 0) {
      if (G.dragK > 0 && G.slowT <= 0) slowmo(0.38, 0.05 + 0.035 * G.dragK);
      G.dragK = 0;
    }
  } else {
    dt = rdt * timeScale();
    G.slowT = Math.max(0, G.slowT - rdt);
  }
  // 定时器
  const due = G.timers.filter((t) => t.t <= G.time + dt);
  G.timers = G.timers.filter((t) => t.t > G.time + dt);
  // 连招取消窗口
  {
    const a = act();
    if (G.queue && a.busy && a.clip.spec.cancel !== undefined && a.t >= a.clip.spec.cancel) runQueue();
  }
  // 长按 J
  if (hold.down && !hold.fired && G.real - hold.t0 >= HOLD_T) {
    hold.fired = true;
    if (G.breath >= 1) startBurst();
  }
  if (G.queue && G.real - G.queueT > (G.scythe && G.queue === 'attack' ? 3 : 1)) G.queue = null;
  // 刀光：在本帧时间段内细分采样
  if (stick.clip && dt > 0 && stick.group.visible) {
    const t0 = stick.t, t1 = Math.min(stick.t + dt, stick.clip.dur), n = 6;
    for (let k = 1; k <= n; k++) {
      const tk = t0 + ((t1 - t0) * k) / n;
      const inn = inTrail(tk);
      if (inn) {
        if (!wasIn) slash.trail.cut();
        stick.bladeSample(tk, cur);
        slash.trail.push(cur.base, cur.tip, G.time + (dt * k) / n);
        // 刀尖甩出的碎光 + 刀身上的光尘
        const sc = stick.mode === 'scythe';
        const e = G.eActive || ['ea1', 'ea2', 'iai', 'entrance'].includes(stick.current);
        const tv = wasIn ? cur.tip.clone().sub(prevTip).divideScalar(dt / n) : new V3();
        sparks.emit(cur.tip, tv.multiplyScalar(0.14).add(rv(0.9)), { color: pick(sc ? PC.blood.concat(PC.hot) : e ? PC.hot.concat(PC.rose, PC.gold) : PC.steel), i: 4.5, size: rr(0.03, 0.06), life: rr(0.25, 0.5), stretch: 0.02, drag: 3 });
        if (k % 2 === 0) sparks.emit(cur.base.clone().lerp(cur.tip, rnd()), rv(0.5), { color: pick(sc ? PC.blood.concat(PC.gold) : e ? PC.opal.concat(PC.rose) : PC.steel), i: 2.6, size: 0.035, life: rr(0.35, 0.6), tw: 0.5, drag: 2 });
        if (sc && k % 3 === 0 && rnd() < 0.5) rose.emitPetal(cur.base.clone().lerp(cur.tip, rnd()), tv.clone().multiplyScalar(0.05).add(rv(1)), { life: rr(0.7, 1.2), drag: 2 });
        prevTip.copy(cur.tip);
      }
      wasIn = inn;
    }
  }
  G.time += dt;
  if (stick.group.visible) {
    const evs = stick.update(dt);
    for (const ev of evs) onEvent(ev);
    // 蓄力时镰刀随能量震颤
    if (G.tremble > G.time) {
      const k = (stick.J.wScale || 1) - 0.8;
      stick.sword.position.add(rv(0.022 * k));
    }
  }
  if (witch.visible) for (const ev of witch.update(dt)) onWitchEvent(ev);
  // 电子过载期间，身旁的小原子收起来（她坐在大的那颗上）
  witch.ring.visible = witch.visible && !G.atom;
  witch.sit += ((G.atom && witch.st.stance === 'throne' ? 1 : 0) - witch.sit) * (1 - Math.exp(-dt * 8));
  for (const t of due) t.fn();
  // 衔接：连击停手后甩刀残心 → 回到原位；站久了转一下刀
  if (!stick.busy && !G.locked && !G.queue && G.char === 'sword' && stick.group.visible) {
    if (G.zanshinAt && G.time >= G.zanshinAt && stick.stance === 'guard') {
      G.zanshinAt = 0;
      play('chiburi');
    } else if (!G.zanshinAt && G.time - G.idleSince > (['s1', 's2', 's3'].includes(stick.current) ? 1.28 : 0.5) && stick.stance !== 'sheathed' && stick.pose.root.distanceTo(HOME) > 0.6) {
      play('retreat', retreatSpec(stick.pose.root, HOME, stick.stance));
    } else if (G.time - G.idleSince > 7 && (stick.stance === 'guard' || stick.stance === 'eguard') && stick.pose.root.distanceTo(HOME) < 0.6) {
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
  // 蔷薇之镰：持续时间到了，下一次空闲时收回
  if (G.scythe && !G.locked && G.char === 'sword') {
    G.sTimer -= dt;
    if (G.sTimer <= 0 && !stick.busy) play('sdispel');
  }
  if (!G.scythe) G.sCd = Math.max(0, G.sCd - dt);
  if (!G.atom) G.atomCd = Math.max(0, G.atomCd - dt);
  G.atomCam += ((G.atom ? 1 : 0) - G.atomCam) * (1 - Math.exp(-rdt * 2.5));
  G.rUltCd = Math.max(0, G.rUltCd - dt);
  G.switchCd = Math.max(0, G.switchCd - rdt);
  G.breathFlash = Math.max(0, G.breathFlash - rdt * 2);
  // 蔷薇之息满：周身环绕花瓣与暗红剑气
  if (G.breath >= 1 && G.char === 'sword' && stick.group.visible && dt > 0) breathAura(dt);
  if (!G.ult) G.ultCd = Math.max(0, G.ultCd - dt);
  if (garden) {
    garden.update(dt, sparks);
    if (garden.grown && !garden.busy && G.domainEnd === null && !G.caging && !G.domainSpent) G.domainEnd = G.time + DOMAIN_DUR;
    if (G.domainEnd !== null && G.time >= G.domainEnd && !G.locked && G.char === 'sword' && stick.group.visible && (!stick.busy || stick.clip.spec.cancel !== undefined)) startCage();
    applyEnv(garden.mix);
    if (garden.grown && dt > 0) gardenAmbient(dt);
  }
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
  for (const m of minions) m.update(dt);
  slime.react(rdt);
  for (const m of minions) if (m.alive) m.react(rdt);
  jelly.update(dt);
  if (G.ready) updateMinions(dt);
  updateRose(dt);
  updateGrace(dt);
  petalVortex(dt);
  updateRibbons(dt);
  updateAtom(dt);
  bolts.update(dt);
  elec.update(dt);
  rose.update(dt);
  slash.update(dt);
  sparks.update(dt);
  gfx.update(dt);
  shards.update(dt);
  // 挥动的风声：刀 / 镰刀速度刚越过阈值时
  if (dt > 0 && stick.group.visible) {
    const sw = stick.swing || 0;
    if (sw > 0.5 && (G.prevSwing || 0) <= 0.5) SFX.swing(stick.mode === 'scythe' ? 1.5 : 1);
    G.prevSwing = sw;
  }
  // 画面特效
  const fx = G.fxv;
  const dk = G.cine && G.cine.keys === CINE ? { at: 0.64, end: 3.0 } : G.cine && G.cine.dark !== undefined ? { at: G.cine.dark, end: G.cine.darkEnd } : null;
  const cineTau = dk ? G.time - G.cine.t0 : -1;
  let wantDark = dk && cineTau < dk.end ? smooth(0, 0.5, cineTau) * (cineTau < dk.at ? 1 : 0.55) : 0;
  let wantTint = dk && cineTau < dk.end ? (cineTau < dk.at ? smooth(0, 0.5, cineTau) * 0.8 : 0.45) : 0;
  // 蓄势：画面压暗、四周泛红
  if (G.warpOn) {
    wantDark = Math.max(wantDark, 0.55);
    wantTint = Math.max(wantTint, 0.6);
  }
  if (G.ent) {
    wantDark = Math.max(wantDark, G.ent.dark || 0);
    wantTint = Math.max(wantTint, G.ent.tint || 0);
  }
  fx.dark = lerp(fx.dark, wantDark, 1 - Math.exp(-rdt * (G.ent ? 14 : 6)));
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
  // 空间扭曲（蓄势）
  G.warp = lerp(G.warp, G.warpOn ? 1 : 0, 1 - Math.exp(-rdt * (G.warpOn ? 2.2 : 9)));
  SU.uWarp.value = G.warp > 0.01 ? G.warp : 0;
  updateShock();
  if (G.warp > 0.01) {
    const J2 = stick.J, hd = J2.hR.clone().addScaledVector(J2.blade, SCYTHE.head * (J2.wScale || 1)).lerp(J2.tip, 0.4).project(camera);
    SU.uWarpC.value.set(hd.x * 0.5 + 0.5, hd.y * 0.5 + 0.5);
  }
  // 断界之外：裂缝、碎裂、去色逐渐消退
  if (!G.ent) {
    fx.gap = Math.max(0, (fx.gap || 0) - rdt * 0.5);
    fx.shift = 0;
    fx.tilt = 0;
    fx.desat = Math.max(0, (fx.desat || 0) - rdt * 1.8);
  }
  fx.shatter = Math.max(0, (fx.shatter || 0) - rdt * 2.4);
  SU.uGap.value = fx.gap || 0;
  SU.uShift.value = fx.shift || 0;
  SU.uTilt.value = fx.tilt || 0;
  SU.uDesat.value = fx.desat || 0;
  SU.uShatter.value = fx.shatter;
  updateCamera(rdt);
  updateRoseFinale();
  // 斩线跟随斩击在画面中的高度
  const ly = new V3(0, 1.55, 0).add(slime.group.position).project(camera).y * 0.5 + 0.5;
  SU.uLineY.value = clamp(ly, 0.2, 0.8);
  if (G.fxv.line < 0.01 && !G.ent) {
    G.lineAngle = -0.035;
    G.lineX = 0.5;
  }
  SU.uAngle.value = G.lineAngle;
  SU.uLineX.value = G.lineX;
  if (G.ent) {
    // 断界：斩线 / 裂缝的位置固定在开场那一刻
    SU.uLineY.value = G.ent.ly;
    SU.uLine.value = G.ent.line;
    SU.uLineW.value = 0;
    SU.uReveal.value = G.ent.reveal;
    SU.uRevDir.value = 1;
  } else SU.uRevDir.value = 0;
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
// 第一次按键 / 点击后才能出声（浏览器限制）
addEventListener('keydown', () => SFX.unlock(), { capture: true });
addEventListener('pointerdown', () => SFX.unlock(), { capture: true });
/* ---------------- 技能说明 ---------------- */
// 文本由 skills.js 按实际伤害数值生成；打开时暂停战斗，关闭后恢复原状态
const sheet = { el: $('#skills'), body: $('#skBody'), char: 'sword', wasPaused: false, back: null };
function renderSkills(char) {
  sheet.char = char;
  sheet.el.dataset.char = char;
  sheet.body.innerHTML = skillsHTML(char);
  sheet.body.scrollTop = 0;
  for (const b of sheet.el.querySelectorAll('[role=tab]')) b.setAttribute('aria-selected', String(b.dataset.char === char));
}
function skillsOpen() {
  return !sheet.el.hidden;
}
function openSkills(char = G.char) {
  if (skillsOpen()) return;
  sheet.wasPaused = G.paused;
  sheet.back = document.activeElement;
  G.paused = true;
  attackUp();
  renderSkills(char);
  sheet.el.hidden = false;
  sheet.el.querySelector('[aria-selected=true]').focus();
}
function closeSkills() {
  if (!skillsOpen()) return;
  sheet.el.hidden = true;
  G.paused = sheet.wasPaused;
  last = performance.now();
  sheet.back?.focus?.();
}
for (const b of sheet.el.querySelectorAll('[role=tab]')) b.addEventListener('click', () => renderSkills(b.dataset.char));
sheet.el.querySelector('.sk-tabs').addEventListener('keydown', (e) => {
  if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const next = sheet.char === 'sword' ? 'witch' : 'sword';
  renderSkills(next);
  sheet.el.querySelector(`[data-char=${next}]`).focus();
  e.preventDefault();
});
$('#skClose').addEventListener('click', closeSkills);
sheet.el.addEventListener('pointerdown', (e) => {
  if (e.target === sheet.el) closeSkills();
});
$('#info').addEventListener('click', () => (skillsOpen() ? closeSkills() : openSkills()));
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (skillsOpen()) {
    if (k === 'escape' || k === 'h') {
      closeSkills();
      e.preventDefault();
    } else if (k === '1' || k === '2') renderSkills(k === '1' ? 'sword' : 'witch');
    return;
  }
  if (e.repeat) return;
  if (k === 'h') {
    openSkills();
    e.preventDefault();
    return;
  }
  if (k === 'j' || k === ' ') attackDown();
  else if (k === 'e') press('e');
  else if (k === 'q' || k === 'r') press('ult');
  else if (k === '1') switchTo('sword');
  else if (k === '2') switchTo('witch');
  else if (k === 'm') toggleSound();
  else return;
  e.preventDefault();
});
addEventListener('keyup', (e) => {
  const k = e.key.toLowerCase();
  if (k === 'j' || k === ' ') attackUp();
});
for (const [id, kind] of [['#btnE', 'e'], ['#btnQ', 'ult']])
  $(id).addEventListener('pointerdown', (e) => {
    e.preventDefault();
    press(kind);
  });
{
  const a = $('#btnA');
  a.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    a.setPointerCapture?.(e.pointerId);
    attackDown();
  });
  for (const t of ['pointerup', 'pointercancel']) a.addEventListener(t, () => attackUp());
}
function syncSound() {
  $('#snd').setAttribute('aria-pressed', String(!SFX.muted));
  $('#sndText').textContent = SFX.muted ? '音效 关' : '音效 开';
}
function toggleSound() {
  SFX.setMuted(!SFX.muted);
  syncSound();
}
syncSound();
$('#snd').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  toggleSound();
});
$('#mem1').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  switchTo('sword');
});
$('#mem2').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  switchTo('witch');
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
    addOxTag(slime);
    // 场上四只小糰子
    for (const b of MINION_BASE) {
      const m = new Slime(0.55).cloneFrom(slime);
      m.maxHp = m.hp = 36000;
      m.base = b.clone();
      m.home.copy(b);
      m.deadT = 0;
      scene.add(m.group);
      addOxTag(m);
      minions.push(m);
    }
    {
      // 剑士的头发：几缕酒红色的发束，额前一缕会被左手拂起
      const hair = new THREE.Group(), silk = new THREE.MeshStandardMaterial({ color: 0x512238, roughness: 0.42, metalness: 0.16 });
      const lock = (x, y, z, sx, sy, sz, angle) => {
        const mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), silk);
        mesh.position.set(x, y, z);
        mesh.scale.set(sx, sy, sz);
        mesh.rotation.z = angle;
        hair.add(mesh);
        return mesh;
      };
      lock(0, 0.49, 0.11, 1.04, 0.66, 0.96, -0.13);
      stick.fringe = lock(-0.72, 0.05, -0.44, 0.23, 0.84, 0.27, -0.29);
      lock(0.48, 0.48, -0.58, 0.36, 0.65, 0.3, -0.65);
      lock(0.06, -0.55, 0.76, 0.61, 0.96, 0.43, -0.13);
      stick.headM.add(hair);
    }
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
  G, stick, slime, rose, slash, sparks, enchant, camera, press, render, bloom, screen, composer, witch, minions, gfx, giant, blast, atomAbsorb, startThrow, bolts, shards, reduceOx, oxidize, jelly, KICK, switchTo, attackDown, attackUp, startBurst, hold,
  get roseArt() {
    return roseArt;
  },
  get garden() {
    return garden;
  },
  openSkills,
  closeSkills,
  pause(b = true) {
    G.paused = b;
  },
  advance(sec, fps = 60) {
    const n = Math.round(sec * fps);
    for (let i = 0; i < n; i++) step(1 / fps);
    render();
  },
};
