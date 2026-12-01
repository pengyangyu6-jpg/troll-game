# 蔷薇长条模块

用 three.js 程序化生成的写实攀援蔷薇，分为两种可拼接的长条模块：

| 模块 | 函数 | 说明 |
| --- | --- | --- |
| 中间段 | `createMiddleSegment({ seed, palette, length })` | 长 60 cm，两端各一个接口，可首尾无限重复；4 个花簇上下交替 |
| 收尾段 | `createEndSegment({ seed, palette, side })` | 一端接口，另一端以顶生花簇和红色嫩叶收尾；`side: 'right'` 向 +X 延伸，`'left'` 为镜像 |

每朵花由花托、5 枚萼片（其中两枚带羽状裂片）、按 137.5° 黄金角螺旋排列的 22–26 片花瓣、雄蕊和柱头组成，
花期从青色花苞、露色花苞、半开到盛开。叶为 5–7 小叶的羽状复叶，小叶有锯齿、叶脉、沿主脉对折，
叶柄基部带托叶；茎上有钩向茎基的皮刺。花瓣材质带绒面光泽和逆光透光。

## 接口约定

单位为厘米，长条沿 +X 方向，+Y 向上，+Z 朝向观者。

- 接口处主茎中心位于模块局部原点（中间段的另一端在 `x = 60`）。
- 接口处主茎切线严格为 ±X，半径为 `STEM_RADIUS`（0.42 cm），截面环朝向固定，两端约 3 cm 保持笔直。
- 因此把一个模块的接口放到另一个模块的接口上即可无缝衔接。
- 中间段的 4 个花簇固定为「上、下、上、下」节奏，跨接缝时也保持交替；收尾段第一个花簇距接口约 13 cm，与相邻中间段错开。

拼接示例（左收尾 + N 个中间段 + 右收尾）：

```js
import { createMiddleSegment, createEndSegment, MIDDLE_LENGTH } from './rose-vine.js';

const left = createEndSegment({ seed: 1, side: 'left' });          // 接口在 x = 0
const mids = [0, 1, 2].map((i) => {
  const m = createMiddleSegment({ seed: 10 + i });
  m.position.x = i * MIDDLE_LENGTH;
  return m;
});
const right = createEndSegment({ seed: 2, side: 'right' });
right.position.x = mids.length * MIDDLE_LENGTH;
scene.add(left, ...mids, right);
```

`palette` 可选 `pink`（粉）、`crimson`（绯红）、`white`（白）、`apricot`（杏）。同一 `seed` 总是生成同一株。

## 预览

`index.html` 是查看器（中间段 / 收尾段 / 拼接预览）。ES 模块需要通过 HTTP 打开，例如：

```bash
cd roses && python3 -m http.server 8000
```

然后访问 http://localhost:8000 。three.js 通过 importmap 从 jsDelivr 加载（three@0.170.0）。
