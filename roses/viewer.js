import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { createMiddleSegment, createEndSegment, assembleGarland, disposeSegment, PALETTES, MIDDLE_LENGTH, STEM_RADIUS } from './rose-vine.js';

const $ = (s) => document.querySelector(s);
const canvas = $('#scene');
const small = Math.min(innerWidth, innerHeight) < 600;

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.shadowMap.autoUpdate = false;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.42;

const camera = new THREE.PerspectiveCamera(30, 1, 1, 3000);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 8;
controls.maxDistance = 900;

// 光：上午的斜阳 + 天光 + 逆光（让花瓣边缘透亮）
const sun = new THREE.DirectionalLight(0xfff0dc, 3.1);
sun.castShadow = true;
sun.shadow.mapSize.set(small ? 2048 : 4096, small ? 2048 : 4096);
sun.shadow.bias = -0.0003;
sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight(0xe6eeff, 0x6d5c48, 0.42);
scene.add(hemi);
const fill = new THREE.DirectionalLight(0xdbe6ff, 0.45);
scene.add(fill, fill.target);
const rim = new THREE.DirectionalLight(0xfff2e2, 1.5);
scene.add(rim, rim.target);

// 石灰墙
function plasterTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const x = Math.random() * 512, y = Math.random() * 512, r = 2 + Math.random() * 18;
    const v = 128 + (Math.random() - 0.5) * 34;
    g.fillStyle = `rgba(${v},${v},${v},0.16)`;
    g.beginPath();
    g.ellipse(x, y, r, r * (0.4 + Math.random() * 0.6), Math.random() * 3, 0, Math.PI * 2);
    g.fill();
  }
  const img = g.getImageData(0, 0, 512, 512), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (Math.random() - 0.5) * 22;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(10, 5);
  t.anisotropy = 8;
  return t;
}
const plaster = plasterTexture();
const wall = new THREE.Mesh(
  new THREE.PlaneGeometry(1200, 600),
  new THREE.MeshStandardMaterial({ color: 0xeae3d8, roughness: 0.96, bumpMap: plaster, bumpScale: 2.5 })
);
wall.receiveShadow = true;
wall.position.z = -10;
scene.add(wall);
const WALL_BG = new THREE.Color(0xe6dfd3), STUDIO_BG = new THREE.Color(0x141312);

// 接口标记
const jointMat = new THREE.MeshBasicMaterial({ color: 0xf2b705, transparent: true, opacity: 0.9, depthTest: false });
const jointGeo = new THREE.TorusGeometry(STEM_RADIUS * 1.9, 0.06, 8, 40);
const markers = new THREE.Group();
scene.add(markers);
const labelBox = $('#labels');

// 状态
const state = { view: 'middle', palette: 'pink', seed: 7, joints: true, wall: true };
try {
  const saved = JSON.parse(localStorage.getItem('rose-viewer') || '{}');
  if (saved.palette in PALETTES) state.palette = saved.palette;
} catch (e) {}

let model = null;
let jointList = [];
let dirty = true;

const META = {
  middle: () => `中间段 · 长 ${MIDDLE_LENGTH} cm · 两端接口茎径 ${(STEM_RADIUS * 2).toFixed(2)} cm，可首尾无限重复`,
  end: () => `收尾段 · 左右各一（同一模块镜像）· 接口在内侧，花簇收在外端`,
  combo: () => `拼接预览 · 收尾 + 中间 ×2 + 收尾 · 全长约 ${Math.round((MIDDLE_LENGTH * 2 + 64) / 10) / 10} m`,
};

function buildModel() {
  const { view, palette, seed } = state;
  const g = new THREE.Group();
  jointList = [];
  if (view === 'middle') {
    const m = createMiddleSegment({ seed, palette });
    g.add(m);
    jointList = m.userData.joints.map((j) => ({ label: `接口 ${j.name}`, pos: j.position.clone() }));
  } else if (view === 'end') {
    const gap = 26;
    const left = createEndSegment({ seed: seed + 1, palette, side: 'left' });
    const right = createEndSegment({ seed: seed + 2, palette, side: 'right' });
    left.position.x = -gap / 2;
    right.position.x = gap / 2;
    g.add(left, right);
    jointList = [
      { label: '左收尾 · 接口', pos: new THREE.Vector3(-gap / 2, 0, 0) },
      { label: '右收尾 · 接口', pos: new THREE.Vector3(gap / 2, 0, 0) },
    ];
  } else {
    const a = assembleGarland({ middles: 2, seed, palette });
    g.add(a);
    jointList = [0, 1, 2].map((i) => ({ label: '接缝', pos: new THREE.Vector3(i * MIDDLE_LENGTH, 0, 0) }));
  }
  return g;
}

function placeMarkers() {
  markers.clear();
  labelBox.textContent = '';
  for (const j of jointList) {
    const ring = new THREE.Mesh(jointGeo, jointMat);
    ring.rotation.y = Math.PI / 2;
    ring.position.copy(j.pos);
    ring.renderOrder = 10;
    markers.add(ring);
    const el = document.createElement('div');
    el.className = 'jl';
    el.textContent = j.label;
    labelBox.appendChild(el);
    j.el = el;
  }
  markers.visible = state.joints;
  labelBox.hidden = !state.joints;
}

function frameModel(resetCamera) {
  const box = new THREE.Box3().setFromObject(model);
  const c = box.getCenter(new THREE.Vector3());
  const s = box.getSize(new THREE.Vector3());
  const fov = camera.fov * (Math.PI / 180);
  const hud = ($('.bottom').offsetHeight + $('.top').offsetHeight + 40) / innerHeight;
  const dH = (s.y * 0.5 * 1.12) / Math.tan(fov / 2) / Math.max(0.45, 1 - hud);
  const dW = (s.x * 0.5 * 1.06) / (Math.tan(fov / 2) * camera.aspect);
  const d = Math.max(dH, dW) + s.z * 0.5;
  if (resetCamera) {
    controls.target.set(c.x, c.y - s.y * 0.04, c.z);
    camera.position.set(c.x + d * 0.1, c.y + d * 0.12, c.z + d);
    camera.near = Math.max(0.5, d / 200);
    camera.far = d * 12;
    camera.updateProjectionMatrix();
  }
  wall.position.z = Math.min(-5, box.min.z - 0.6);
  // 太阳与阴影相机跟随模型
  const span = Math.max(s.x, s.y) * 0.62 + 12;
  sun.target.position.copy(c);
  sun.position.copy(c).add(new THREE.Vector3(-0.42, 0.56, 0.72).normalize().multiplyScalar(160));
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 1, far: 420 });
  sun.shadow.camera.updateProjectionMatrix();
  fill.target.position.copy(c);
  fill.position.copy(c).add(new THREE.Vector3(0.8, 0.1, 0.6).multiplyScalar(100));
  rim.target.position.copy(c);
  rim.position.copy(c).add(new THREE.Vector3(0.25, 0.55, -0.8).multiplyScalar(100));
  renderer.shadowMap.needsUpdate = true;
  dirty = true;
}

const busy = $('#busy');
function rebuild(resetCamera = true) {
  busy.hidden = false;
  setTimeout(() => {
    if (model) {
      scene.remove(model);
      disposeSegment(model);
    }
    const t0 = performance.now();
    model = buildModel();
    console.info(`[roses] ${state.view} built in ${Math.round(performance.now() - t0)} ms, ${model.children.length} parts`);
    scene.add(model);
    placeMarkers();
    frameModel(resetCamera);
    $('#meta').textContent = META[state.view]();
    busy.hidden = true;
  }, 30);
}

function applyWall() {
  wall.visible = state.wall;
  scene.background = state.wall ? WALL_BG : STUDIO_BG;
  rim.intensity = state.wall ? 1.5 : 2.4;
  document.documentElement.dataset.scene = state.wall ? 'wall' : 'studio';
  renderer.shadowMap.needsUpdate = true;
  dirty = true;
}

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  dirty = true;
}

const v = new THREE.Vector3();
function updateLabels() {
  if (!state.joints) return;
  for (const j of jointList) {
    v.copy(j.pos).project(camera);
    const behind = v.z > 1;
    const half = j.el.offsetWidth / 2 + 6;
    const x = Math.min(innerWidth - half, Math.max(half, ((v.x + 1) / 2) * innerWidth));
    j.el.style.transform = `translate(${x}px, ${((1 - v.y) / 2) * innerHeight}px) translate(-50%, -100%) translateY(-22px)`;
    j.el.style.opacity = behind ? 0 : 1;
  }
}

controls.addEventListener('change', () => (dirty = true));
renderer.setAnimationLoop(() => {
  controls.update();
  if (!dirty || !model) return;
  renderer.render(scene, camera);
  updateLabels();
  dirty = false;
});

// —— 界面 ——
const sw = $('#swatches');
sw.innerHTML = Object.entries(PALETTES)
  .map(([k, p]) => `<button class="swatch" data-pal="${k}" aria-label="${p.name}色" title="${p.name}" style="--c:${p.swatch}"></button>`)
  .join('');
function syncUI() {
  document.querySelectorAll('[data-view]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === state.view)));
  document.querySelectorAll('[data-pal]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.pal === state.palette)));
  $('#jointsBtn').setAttribute('aria-pressed', String(state.joints));
  $('#wallBtn').setAttribute('aria-pressed', String(state.wall));
}
document.querySelectorAll('[data-view]').forEach((b) =>
  b.addEventListener('click', () => {
    if (state.view === b.dataset.view) return;
    state.view = b.dataset.view;
    syncUI();
    rebuild(true);
  })
);
sw.addEventListener('click', (e) => {
  const b = e.target.closest('[data-pal]');
  if (!b || b.dataset.pal === state.palette) return;
  state.palette = b.dataset.pal;
  try { localStorage.setItem('rose-viewer', JSON.stringify({ palette: state.palette })); } catch (err) {}
  syncUI();
  rebuild(false);
});
$('#reseed').addEventListener('click', () => {
  state.seed = (state.seed * 48271 + 11) % 99991;
  rebuild(false);
});
$('#jointsBtn').addEventListener('click', () => {
  state.joints = !state.joints;
  markers.visible = state.joints;
  labelBox.hidden = !state.joints;
  syncUI();
  dirty = true;
});
$('#wallBtn').addEventListener('click', () => {
  state.wall = !state.wall;
  applyWall();
  syncUI();
});
canvas.addEventListener('dblclick', () => frameModel(true));
addEventListener('resize', () => {
  resize();
  if (model) frameModel(false);
});

resize();
applyWall();
syncUI();
rebuild(true);

window.__roses = { scene, camera, controls, renderer, state, rebuild, frameModel, THREE };
