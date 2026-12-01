/** 读取史莱姆模型（打包成单文件时会被替换为内联数据）。 */
export async function loadMochiBuffer() {
  const res = await fetch(new URL('../assets/berry-mochi.glb', import.meta.url));
  if (!res.ok) throw new Error('无法加载 berry-mochi.glb');
  return res.arrayBuffer();
}
