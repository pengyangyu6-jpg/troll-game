/*
 * sfx.js — 程序合成的打击音效（WebAudio），不用任何音频文件。
 * 「到肉」靠三层叠在一起：低频的闷响（身体被打实）、湿润的果冻声（糰子是果冻做的）、高频的刃口切入声。
 * 重击再加一记带混响的轰鸣。第一次按键 / 点击之后才会创建 AudioContext（浏览器的自动播放限制）。
 */
let ctx = null, out = null, verb = null, noise = null;
let muted = false;
const last = Object.create(null);
try {
  muted = localStorage.getItem('fight-muted') === '1';
} catch (e) {
  /* 无法读取本地存储时默认开声音 */
}

function build() {
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return false;
  ctx = new AC();
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 12;
  comp.ratio.value = 5;
  comp.attack.value = 0.002;
  comp.release.value = 0.14;
  comp.connect(ctx.destination);
  out = ctx.createGain();
  out.gain.value = muted ? 0 : 0.85;
  out.connect(comp);
  // 混响：指数衰减的噪声脉冲
  const len = Math.floor(ctx.sampleRate * 1.7), ir = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = ir.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2);
  }
  const conv = ctx.createConvolver();
  conv.buffer = ir;
  verb = ctx.createGain();
  verb.gain.value = 0.55;
  verb.connect(conv);
  conv.connect(out);
  noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const nd = noise.getChannelData(0);
  for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;
  return true;
}

/** 同一种声音在 ms 毫秒内只响一次，避免多段命中叠成噪音 */
function gate(key, ms) {
  const now = performance.now();
  if (last[key] && now - last[key] < ms) return false;
  last[key] = now;
  return true;
}
function ready() {
  if (muted || !ctx) return false;
  if (ctx.state === 'suspended') ctx.resume();
  return true;
}
function env(g, t0, attack, peak, decay) {
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + attack + decay);
}
function tone(t0, dur, { type = 'sine', f0 = 440, f1 = f0, gain = 0.2, attack = 0.003, wet = 0 } = {}) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t0 + dur);
  env(g, t0, attack, gain, dur);
  o.connect(g);
  g.connect(out);
  if (wet) {
    const s = ctx.createGain();
    s.gain.value = wet;
    g.connect(s);
    s.connect(verb);
  }
  o.start(t0);
  o.stop(t0 + attack + dur + 0.05);
}
function hiss(t0, dur, { type = 'bandpass', f0 = 1000, f1 = f0, q = 1, gain = 0.2, attack = 0.002, wet = 0 } = {}) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise;
  f.type = type;
  f.Q.value = q;
  f.frequency.setValueAtTime(f0, t0);
  if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t0 + dur);
  env(g, t0, attack, gain, dur);
  s.connect(f);
  f.connect(g);
  g.connect(out);
  if (wet) {
    const w = ctx.createGain();
    w.gain.value = wet;
    g.connect(w);
    w.connect(verb);
  }
  s.start(t0, Math.random() * 1.5);
  s.stop(t0 + attack + dur + 0.05);
}

export const SFX = {
  get muted() {
    return muted;
  },
  setMuted(m) {
    muted = m;
    try {
      localStorage.setItem('fight-muted', m ? '1' : '0');
    } catch (e) {
      /* 存不了就只在本次生效 */
    }
    if (out) out.gain.value = m ? 0 : 0.85;
  },
  /** 在用户手势里调用一次 */
  unlock() {
    if (!ctx && !build()) return;
    if (ctx.state === 'suspended') ctx.resume();
  },
  /** 挥动的风声：k 越大越低沉 */
  swing(k = 1) {
    if (!ready() || !gate('swing', 110)) return;
    const t = ctx.currentTime;
    hiss(t, 0.16 + 0.08 * k, { f0: 420 / k, f1: 2200 / Math.sqrt(k), q: 1.4, gain: 0.16 + 0.06 * k, attack: 0.03 });
  },
  /** 一次命中：k 是力度（0.3–2），blade 有刃口声，moon 是月刃 */
  hit(k = 1, { blade = true, moon = false } = {}) {
    if (!ready() || !gate('hit', 28)) return;
    const t = ctx.currentTime, kk = Math.min(2, Math.max(0.3, k));
    // 闷响：身体被打实
    tone(t, 0.1 + 0.07 * kk, { f0: 120 + 50 * kk, f1: 42, gain: 0.55 + 0.25 * kk });
    // 果冻：湿润的噗叽声
    hiss(t, 0.08 + 0.06 * kk, { type: 'lowpass', f0: 1500, f1: 220, q: 3.5, gain: 0.3 + 0.18 * kk });
    tone(t + 0.008, 0.09, { f0: 420, f1: 130, gain: 0.12 + 0.05 * kk });
    if (blade) {
      // 刃口切入
      hiss(t, 0.045 + 0.02 * kk, { type: 'highpass', f0: 2600, q: 0.7, gain: 0.26 + 0.12 * kk });
      tone(t, 0.12, { type: 'triangle', f0: 3100, f1: 2500, gain: 0.035 + 0.02 * kk });
    }
    if (moon) {
      tone(t, 0.25, { f0: 990, f1: 760, gain: 0.09, wet: 0.4 });
      tone(t, 0.3, { f0: 1485, f1: 1180, gain: 0.05, wet: 0.4 });
    }
    if (kk >= 1.3) tone(t, 0.32, { f0: 70, f1: 30, gain: 0.5 * (kk - 0.9), wet: 0.3 });
  },
  /** 重击：轰鸣 + 低频的尘土声 + 回响 */
  heavy(k = 1) {
    if (!ready() || !gate('heavy', 60)) return;
    const t = ctx.currentTime;
    tone(t, 0.55 + 0.25 * k, { f0: 95, f1: 26, gain: 0.85 * Math.min(1.3, k), wet: 0.45 });
    hiss(t, 0.6 + 0.3 * k, { type: 'lowpass', f0: 520, f1: 70, q: 0.8, gain: 0.5 * Math.min(1.3, k), wet: 0.35 });
    hiss(t, 0.035, { type: 'highpass', f0: 1800, gain: 0.35 });
  },
  /** 地面被划开 / 砸裂：一串碎裂声 */
  crack(k = 1) {
    if (!ready() || !gate('crack', 70)) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 6; i++) hiss(t + i * 0.022 + Math.random() * 0.015, 0.05 + Math.random() * 0.05, { f0: 380 + Math.random() * 700, q: 2.2, gain: (0.16 + Math.random() * 0.1) * k });
    tone(t, 0.18, { f0: 160, f1: 55, gain: 0.3 * k });
  },
  /** 镰尖刮过地面（持续时每帧调用，自带节流） */
  scrape(k = 1) {
    if (!ready() || !gate('scrape', 45)) return;
    hiss(ctx.currentTime, 0.07, { f0: 700 + Math.random() * 500, q: 1.6, gain: 0.07 * k });
  },
  /** 收刀合鞘的「咔」 */
  click() {
    if (!ready() || !gate('click', 80)) return;
    const t = ctx.currentTime;
    tone(t, 0.05, { f0: 2900, gain: 0.22 });
    tone(t, 0.035, { f0: 5200, gain: 0.1 });
    hiss(t, 0.025, { type: 'highpass', f0: 4200, gain: 0.22 });
    tone(t, 0.05, { f0: 720, f1: 480, gain: 0.16 });
  },
  /** 玻璃碎裂 */
  shatter() {
    if (!ready() || !gate('shatter', 200)) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 18; i++) tone(t + Math.random() * 0.16, 0.05 + Math.random() * 0.18, { f0: 2800 + Math.random() * 6000, gain: 0.03 + Math.random() * 0.05, wet: 0.3 });
    hiss(t, 0.4, { type: 'highpass', f0: 3200, gain: 0.3, wet: 0.3 });
    tone(t, 0.3, { f0: 110, f1: 40, gain: 0.5 });
  },
  /** 还原：清脆的电音。ox 是还原后的氧化数，越低音越低——一路还原下去就是一串下行音阶 */
  zap(ox = 0) {
    if (!ready() || !gate('zap', 40)) return;
    const t = ctx.currentTime, f = 520 * Math.pow(2, (ox + 3) / 6);
    tone(t, 0.11, { type: 'triangle', f0: f * 2, f1: f, gain: 0.09, wet: 0.25 });
    tone(t, 0.06, { type: 'square', f0: f * 4, f1: f * 1.5, gain: 0.025 });
    hiss(t, 0.04, { type: 'highpass', f0: 5200, gain: 0.07 });
  },
  /** 氧化：上扬的嘶嘶声 */
  oxidize(k = 1) {
    if (!ready() || !gate('oxidize', 50)) return;
    const t = ctx.currentTime;
    hiss(t, 0.14, { f0: 900, f1: 3400, q: 2, gain: 0.12 * k });
    tone(t, 0.12, { type: 'triangle', f0: 480, f1: 1250, gain: 0.06 * k });
  },
  /** 巨型原子吸进一颗电子：清脆的「叮」；装得越多越低沉，泛音越来越失谐（不稳定） */
  absorb(n = 0) {
    if (!ready() || !gate('absorb', 45)) return;
    const t = ctx.currentTime, f = 1320 * Math.pow(2, -n / 10), det = 1 + 0.006 * Math.max(0, n - 3);
    tone(t, 0.2, { f0: f * 1.5, f1: f, gain: 0.08, wet: 0.45 });
    tone(t, 0.16, { type: 'triangle', f0: f * 2 * det, f1: f * 1.9 * det, gain: 0.025 + 0.004 * n, wet: 0.45 });
    if (n > 3) tone(t, 0.1, { type: 'square', f0: f * 0.5, f1: f * 0.47, gain: 0.012 * (n - 3) });
  },
  /** 原子核临界：低频嗡鸣往上爬 + 尖锐的啸叫 */
  critical(dur = 1) {
    if (!ready() || !gate('critical', 300)) return;
    const t = ctx.currentTime;
    tone(t, dur, { type: 'sawtooth', f0: 70, f1: 330, gain: 0.1, attack: 0.08, wet: 0.4 });
    tone(t, dur, { f0: 520, f1: 2600, gain: 0.05, attack: 0.1, wet: 0.5 });
    hiss(t, dur, { f0: 600, f1: 5200, q: 4, gain: 0.12, attack: 0.1, wet: 0.3 });
  },
  /** 原子核被丢出去：呼啸 */
  whoosh(k = 1) {
    if (!ready() || !gate('whoosh', 120)) return;
    const t = ctx.currentTime;
    hiss(t, 0.45, { f0: 2400, f1: 400, q: 1.2, gain: 0.25 * k, wet: 0.2 });
    tone(t, 0.4, { type: 'triangle', f0: 900, f1: 180, gain: 0.07 * k, wet: 0.3 });
  },
  /** 原子核爆炸：先一记「吸」，再是超低频的轰鸣 + 爆裂 + 长长的回响 */
  atomBoom(k = 1) {
    if (!ready() || !gate('atomBoom', 400)) return;
    const t = ctx.currentTime;
    tone(t, 0.12, { f0: 180, f1: 1400, gain: 0.12 });
    tone(t + 0.1, 1.6, { f0: 70, f1: 18, gain: 1.0 * k, wet: 0.6 });
    tone(t + 0.1, 0.9, { type: 'sawtooth', f0: 140, f1: 30, gain: 0.22 * k, wet: 0.5 });
    hiss(t + 0.1, 1.8, { type: 'lowpass', f0: 2400, f1: 60, q: 0.7, gain: 0.85 * k, wet: 0.6 });
    hiss(t + 0.1, 0.08, { type: 'highpass', f0: 2600, gain: 0.5 });
    for (let i = 0; i < 10; i++) hiss(t + 0.15 + i * 0.05 + Math.random() * 0.04, 0.06 + Math.random() * 0.08, { f0: 300 + Math.random() * 1200, q: 2, gain: 0.14 * k });
  },
  /** 落地 */
  land(k = 1) {
    if (!ready() || !gate('land', 90)) return;
    const t = ctx.currentTime;
    tone(t, 0.14, { f0: 110, f1: 40, gain: 0.45 * k });
    hiss(t, 0.12, { type: 'lowpass', f0: 700, f1: 160, gain: 0.22 * k });
  },
};
