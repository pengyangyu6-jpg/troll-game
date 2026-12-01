/** 读取 GLB 模型（打包成单文件时会被替换为内联数据）。 */
const FILES = {
  mochi: '../assets/berry-mochi.glb', // 莓莓糰子（史莱姆）
  moonrose: '../assets/moonrose.glb', // 月下蔷薇（刀与刀鞘）
};
export async function loadAsset(name) {
  const res = await fetch(new URL(FILES[name], import.meta.url));
  if (!res.ok) throw new Error(`无法加载 ${FILES[name]}`);
  return res.arrayBuffer();
}
