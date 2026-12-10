/*
 * skills.js — 两位角色的技能数值与「技能说明」面板。
 *   伤害按攻击力 ATK 乘倍率计算；game.js 直接用这里的数值结算，面板也从同一份数值生成，
 *   所以面板上的倍率就是实际打出的倍率。
 *   剑士普攻 / 拔刀 / 终结技的数值写在 stickman.js 的关键帧事件里，这里从 ACTIONS 读出来。
 */
import { ACTIONS } from './stickman.js';

export const ATK = 1000;

/* ---------------- 蔷薇剑士 ---------------- */
export const SWORD_DMG = {
  scythe: { s1: 4280, s2: 7240, ring: 3360, flower: 3360, bloom: 18880 },
  scytheDur: 25, scytheCd: 5, breathPerStage: 0.125,
  iaiMinion: 38000,
  ultCd: 14, ultFollow: 0.42, domainDur: 18,
  cageSpear: [2600, 4200], cageFinal: 88888,
  entrance: [66666, 26666], entClick: [28888, 12888],
};

/* ---------------- 氮素术士（氧化还原） ---------------- */
// 氮的常见氧化数：-3 到 +5，每一级对应一种含氮物质
export const OX_MIN = -3, OX_MAX = 5;
export const OX_FORM = {
  '-3': ['NH₃', '氨'],
  '-2': ['N₂H₄', '肼'],
  '-1': ['NH₂OH', '羟胺'],
  0: ['N₂', '氮气'],
  1: ['N₂O', '一氧化二氮'],
  2: ['NO', '一氧化氮'],
  3: ['HNO₂', '亚硝酸'],
  4: ['NO₂', '二氧化氮'],
  5: ['HNO₃', '硝酸'],
};
// 价态颜色：还原态偏青蓝，氧化态偏橙红
export const OX_COL = { '-3': '#4fe0ff', '-2': '#7fd3ff', '-1': '#a9c6ff', 0: '#eef1fb', 1: '#ffe0b0', 2: '#ffc47e', 3: '#ff9d55', 4: '#ff7140', 5: '#ff4433' };
export const oxSign = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const sup = (n) => String(n).replace(/\d/g, (d) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[d]);

export const REDOX = {
  bolt: [1150, 1020, 1480], // 普攻三段：每发伤害
  boltN: [1, 2, 3], // 每段发数
  boltOx: 1, // 每发命中升高的价态
  reduceDmg: 3888, // 每还原 1 价的固定伤害
  // E「电子过载」：坐上巨型氮原子，不断吸收电子；打完 atomSets 套普攻后把不稳定的原子核丢出去引爆
  eCd: 14, // 爆炸之后才开始冷却
  atomSets: 2, // 坐在原子上打完几套普攻（每套三段）后丢出
  atomTrickle: 0.8, // 原子自己每隔几秒从四周吸进一颗电子
  atomMaxT: 16, // 最长坐多久（没打完两套也会自动丢出）
  atomMax: 11, // 最多装几颗电子：N → N¹¹⁻（3 颗填满 2p = 八隅体，之后挤进 M 层）
  atomBase: 12000, atomPerE: 1800, atomR: 7.5, // 爆炸伤害 = base + perE × 吸收的电子数；半径
  ultCd: 20, ultTop: [5, 4, 3],
  swordCd: 0.35, // 剑士还原同一只糰子的间隔
};

/* ---------------- 技能说明 ---------------- */
const pct = (d) => `${+((d / ATK) * 100).toFixed(1)}%`;
const num = (d) => d.toLocaleString('en-US');
const evOf = (name, type) => ACTIONS[name].events.filter((e) => e.type === type);

function swordDoc() {
  const n = ['n1', 'n2', 'n3', 'n4'].map((k) => evOf(k, 'hit')[0].dmg);
  const ult = evOf('ult', 'hit').map((e) => e.dmg), fin = evOf('ult', 'ultFinal')[0].dmg;
  const iai = evOf('iai', 'iaiSlash')[0].dmg, click = evOf('iai', 'click')[0].dmg;
  const S = SWORD_DMG, sc = S.scythe;
  return {
    name: '蔷薇剑士',
    tag: '近战 · 主力输出',
    intro: `倍率按攻击力 ${num(ATK)} 计算，实际伤害有 ±7% 浮动。`,
    skills: [
      {
        key: 'J', title: '普攻 · 四段连击',
        lines: [
          `第一段 踏步横斩：${pct(n[0])}`,
          `第二段 上挑斩：${pct(n[1])}，把糰子挑起`,
          `第三段 跃起回旋斩：${pct(n[2])}`,
          `第四段 蓄力突刺：${pct(n[3])}，击退`,
        ],
      },
      {
        key: 'E', title: '蔷薇之镰',
        desc: `刀化为长柄巨镰，持续 ${S.scytheDur} 秒；镰刀收回后冷却 ${S.scytheCd} 秒。镰刀形态下点按 J 四次，在空中斩出剑气，剑气落到地上留下纹路：`,
        lines: [
          `十字 · 起翎：空中大斩，弧形剑气整片落到地上斩出一道弧痕，弧线压到的每只糰子 ${pct(sc.s1)}`,
          `十字 · 交映：第二道弧，${pct(sc.s2)}，同上；两道弧交成一个弯的十字`,
          `高空 · 双环化花：空中回旋两圈，斩出两道圆环剑气落到地上，每道对花里所有糰子 ${pct(sc.ring)}；两个圆随即化成五瓣花纹，再 ${pct(sc.flower)}`,
          `收镰 · 千瓣初绽：俯冲落地，地上长出一朵层层叠叠的玫瑰，开足后约 1 秒整朵花引爆，对花里所有糰子 ${pct(sc.bloom)}`,
          `每打完一段，蔷薇之息 +${S.breathPerStage * 100}%`,
        ],
      },
      {
        key: '长按 J', title: '拔刀（蔷薇之息 100% 时）',
        desc: '按住约 0.45 秒触发，耗尽全部蔷薇之息。',
        lines: [`拔刀横斩：${pct(iai)}；同时斩到的小糰子各 ${pct(S.iaiMinion)}`, `收刀合鞘的一刻：${pct(click)}`],
      },
      {
        key: 'Q', title: '终结技 · 蔷薇庭园',
        desc: `冷却 ${S.ultCd} 秒。倒插长刀，脚下长出蔷薇花园（持续 ${S.domainDur} 秒）。`,
        lines: [
          `四连瞬斩：${ult.map(pct).join(' / ')}`,
          `跃起劈下：${pct(fin)}，随后追加 ${pct(Math.round(fin * S.ultFollow))}`,
          `花园时间到时化为牢笼：每根藤刺 ${pct(S.cageSpear[0])}–${pct(S.cageSpear[1])}，最后收拢 ${pct(S.cageFinal)}`,
        ],
      },
      {
        key: '换人', title: '登场技 · 蔷薇·断界',
        desc: '从氮素术士换回剑士时自动释放：画面被斩开、像玻璃一样碎掉。',
        lines: [`斩开时：主糰子 ${pct(S.entrance[0])}，小糰子 ${pct(S.entrance[1])}`, `收刀入鞘时迟来的伤害：主糰子 ${pct(S.entClick[0])}，小糰子 ${pct(S.entClick[1])}`],
      },
      {
        key: '被动', title: '还原剂',
        desc: `剑士的每次命中都能把糰子身上的氮还原 1 价（同一只糰子每 ${REDOX.swordCd} 秒最多一次），打出 ${num(REDOX.reduceDmg)} 点还原伤害。术士把价态拉得越高，剑士能还原的次数越多。`,
      },
    ],
  };
}

function redoxDoc() {
  const R = REDOX;
  return {
    name: '氮素术士',
    tag: '远程 · 氧化还原',
    intro: `倍率按攻击力 ${num(ATK)} 计算；还原伤害是固定值。`,
    ladder: true,
    skills: [
      {
        key: '核心', title: '氮的价态',
        desc: `每只糰子身上可以挂一个氮原子，头顶显示它当前的氧化数和对应的物质。氧化数在 ${oxSign(OX_MIN)}（${OX_FORM[OX_MIN][0]}）到 ${oxSign(OX_MAX)}（${OX_FORM[OX_MAX][0]}）之间变化：`,
      },
      {
        key: '被动', title: '还原伤害',
        desc: `氧化数每降低 1，糰子就受到 ${num(R.reduceDmg)} 点固定伤害：不浮动、不暴击、不吃倍率。氧化数升高不会直接造成伤害。`,
        lines: ['氧化 = 失去电子：每升 1 价，一颗 e⁻ 从糰子的氮里飞出去，被术士的原子收走', '还原 = 得到电子：每降 1 价，一颗 e⁻ 飞进糰子的氮，到达的那一刻才降价、打出伤害'],
      },
      {
        key: 'J', title: '普攻 · 氧化弹',
        desc: '身边的氮原子射出炽热的氧原子弹，三段一轮：',
        lines: [
          `第一段：${R.boltN[0]} 发，${pct(R.bolt[0])}`,
          `第二段：${R.boltN[1]} 发，每发 ${pct(R.bolt[1])}`,
          `第三段：跃起 ${R.boltN[2]} 发，每发 ${pct(R.bolt[2])}，分别飞向最近的三只糰子`,
          `每发命中使目标的氧化数 +${R.boltOx}（最高 ${oxSign(OX_MAX)} ${OX_FORM[OX_MAX][0]}）；没挂氮的糰子先挂上 ${OX_FORM[0][0]}（0 价）`,
        ],
      },
      {
        key: 'E', title: '电子过载',
        desc: `冷却 ${R.eCd} 秒（爆炸后开始计算）。召唤一颗巨大的氮原子（7 个质子、7 个中子，K 层 2 个、L 层 5 个电子），跳上去坐在原子核上，进入强化状态：`,
        lines: [
          `原子不断吸收电子：自己每 ${R.atomTrickle} 秒从四周吸进 1 颗；坐着打出的氧化弹每让糰子升 1 价，被抢走的那颗电子也飞进原子`,
          `得到电子 = 被还原：每吸 1 颗，原子的氧化数 −1（0 → ${oxSign(-3)}）。L 层补满 8 个（N³⁻，八隅体）后，再多的电子只能挤进更外面、更大的 M 层（3s、3p）`,
          `过载到 ${oxSign(-R.atomMax)}（N${sup(R.atomMax)}⁻）为止：轨道一圈圈胀大、扭曲，原子核越抖越厉害、发白发烫，电弧四射——越来越不稳定`,
          `坐着打完 ${R.atomSets} 套普攻（每套三段）后，术士站起来跃开，把这颗不稳定的原子核举过头顶丢向糰子；${R.atomMaxT} 秒内没打完也会自动丢出`,
          `原子核爆炸：半径 ${R.atomR} 内造成 ${pct(R.atomBase)} + 每颗电子 ${pct(R.atomPerE)}（装满 ${R.atomMax} 颗 = ${pct(R.atomBase + R.atomPerE * R.atomMax)}）`,
          `爆炸把吸进来的电子全部甩进范围内的糰子：每颗还原 1 价（${num(R.reduceDmg)} 固定伤害），优先给还能降得最多的；没挂氮的糰子先挂上 ${OX_FORM[0][0]}`,
          '强化期间不能换人、不能放 Q',
        ],
      },
      {
        key: 'Q', title: '终结技 · 全还原',
        desc: `冷却 ${R.ultCd} 秒。`,
        lines: [
          `先给场上每只糰子随机挂上最高三档价态之一：${R.ultTop.map((v) => `${oxSign(v)} ${OX_FORM[v][0]}`).join('、')}（覆盖原来的价态）`,
          `随即一口气还原到 ${oxSign(OX_MIN)} ${OX_FORM[OX_MIN][0]}：每降 1 价一次还原伤害，按挂上的价态共 ${R.ultTop.map((v) => v - OX_MIN).join(' / ')} 次`,
          `每只糰子最多 ${R.ultTop[0] - OX_MIN} × ${num(R.reduceDmg)} = ${num((R.ultTop[0] - OX_MIN) * R.reduceDmg)} 点`,
        ],
      },
      {
        key: '配合', title: '先氧化，再还原',
        desc: '用普攻把价态拉高（攒「电子空位」），再用 E 的爆炸、Q 或换剑士把它降下来——降得越多，打得越多。坐在原子上打的氧化弹越多，原子吸得越快、炸得越大，甩出去的电子也越多。',
      },
    ],
  };
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
function ladderHTML() {
  let h = '<ol class="ladder">';
  for (let v = OX_MAX; v >= OX_MIN; v--) h += `<li style="--c:${OX_COL[v]}"><b>${oxSign(v)}</b><span>${OX_FORM[v][0]}</span><small>${OX_FORM[v][1]}</small></li>`;
  return h + '</ol>';
}
/** 生成某位角色的技能说明 HTML（char：'sword' / 'witch'） */
export function skillsHTML(char) {
  const d = char === 'sword' ? swordDoc() : redoxDoc();
  let h = `<p class="sk-intro"><span class="sk-tag">${esc(d.tag)}</span>${esc(d.intro)}</p>`;
  for (const s of d.skills) {
    h += `<section class="sk"><h3><kbd>${esc(s.key)}</kbd>${esc(s.title)}</h3>`;
    if (s.desc) h += `<p>${esc(s.desc)}</p>`;
    if (s.key === '核心' && d.ladder) h += ladderHTML();
    if (s.lines) h += `<ul>${s.lines.map((l) => `<li>${esc(l)}</li>`).join('')}</ul>`;
    h += '</section>';
  }
  return h;
}
