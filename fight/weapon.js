/*
 * weapon.js — 把「月下蔷薇」模型（用户提供的 moonrose.glb）装到火柴人手上。
 * 模型里刀身沿 +X，刀柄在 −X；这里换算到 stickman.js 的刀坐标：
 *   原点 = 右手握点，+Y = 刀身方向，+Z = 刃口一侧（刀身弯向 −Z）。
 * 刀鞘同理：原点 = 鞘口，+Y = 往鞘里。每个部件按材质合并，减少绘制调用。
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export const MOON_SCALE = 0.555;
const GRIP_POINT = new THREE.Vector3(-0.4, 0.03, 0); // 刀模型局部：右手握在靠近护手处
const MOUTH_POINT = new THREE.Vector3(0, 0, 0); // 鞘模型局部：鞘口
// 模型局部 → 刀坐标：x' = −z, y' = x, z' = −y
const AXES = new THREE.Matrix4().set(0, 0, -1, 0, 1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 0, 1);

function bake(root, origin, s) {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const T = new THREE.Matrix4().makeScale(s, s, s).multiply(AXES).multiply(new THREE.Matrix4().makeTranslation(-origin.x, -origin.y, -origin.z));
  const byMat = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(T.clone().multiply(inv).multiply(o.matrixWorld));
    if (!byMat.has(o.material)) byMat.set(o.material, []);
    byMat.get(o.material).push(g);
  });
  const group = new THREE.Group();
  for (const [mat, list] of byMat) {
    const geos = list.every((g) => g.index) ? list : list.map((g) => (g.index ? g.toNonIndexed() : g));
    const mesh = new THREE.Mesh(mergeGeometries(geos, false), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = mat.name;
    group.add(mesh);
  }
  return group;
}

export async function loadMoonrose(buffer) {
  const gltf = await new GLTFLoader().parseAsync(buffer, '');
  const scene = gltf.scene;
  // GLTFLoader 会把节点名中的空格换成下划线
  const find = (n) => scene.getObjectByName(n) || scene.getObjectByName(n.replace(/\s/g, '_'));
  const relic = find('Moonrose relic');
  const sheathNode = find('Rosevine sheath');
  if (!relic || !sheathNode) throw new Error('moonrose.glb 里找不到刀或刀鞘');
  const inlay = [];
  let bladeMat = null;
  scene.traverse((o) => {
    if (!o.isMesh) return;
    const m = o.material;
    if (m.name === 'Opaline moonlight' && !m.userData.done) {
      const p = new THREE.MeshPhysicalMaterial({
        name: m.name, color: m.color, metalness: 0.5, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08,
        iridescence: 0.85, iridescenceIOR: 1.7, iridescenceThicknessRange: [180, 620], emissive: new THREE.Color('#b9a6ff'), emissiveIntensity: 0.12, side: THREE.DoubleSide,
      });
      p.userData.done = true;
      o.material = p;
      bladeMat = p;
    } else if (m.name === 'Awakening inlay' && !m.userData.done) {
      m.userData.done = true;
      m.emissiveIntensity = 0.35;
      inlay.push(m);
    } else if (bladeMat && m.name === 'Opaline moonlight') o.material = bladeMat;
  });
  const sword = bake(relic, GRIP_POINT, MOON_SCALE);
  const sheath = bake(sheathNode, MOUTH_POINT, MOON_SCALE);
  return { sword, sheath, inlay, bladeMat };
}
