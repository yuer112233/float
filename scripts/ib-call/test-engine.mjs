/* IB 通话引擎（public/ib-call/ib-call-engine.js）纯函数 / 加载冒烟测试
 * 用法：node scripts/ib-call/test-engine.mjs
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const bundlePath = path.join(__dirname, "..", "..", "public", "ib-call", "ib-call-engine.js");
const code = fs.readFileSync(bundlePath, "utf8");

let failed = 0;
const ok = (name, cond, extra = "") => {
  if (cond) console.log(`  ✓ ${name}`);
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
};

/* ── 1. 整包加载冒烟（最小 DOM 桩） ─────────────────────────────────────── */
function makeSandbox() {
  const el = (tag) => ({
    tagName: tag, style: {}, dataset: {}, hidden: true, innerHTML: "", textContent: "",
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    appendChild() {}, addEventListener() {}, removeEventListener() {}, setAttribute() {}, remove() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
  });
  const doc = {
    createElement: el, getElementById: () => null, head: el("head"), body: el("body"), documentElement: el("html"),
    addEventListener() {}, querySelector() { return null; }, querySelectorAll() { return []; }, visibilityState: "visible",
  };
  const sb = {
    console, setTimeout, clearTimeout, setInterval, clearInterval, Promise, Date, Math, JSON, Object, Array, String, Number, Boolean, RegExp,
    Error, TypeError, Map, Set, WeakMap, Symbol, parseInt, parseFloat, isNaN, encodeURIComponent, decodeURIComponent, atob, btoa,
    Blob: class {}, URL: { createObjectURL() { return ""; }, revokeObjectURL() {} },
    navigator: {}, document: doc,
    localStorage: (() => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; })(),
    location: { href: "http://localhost:3001/" }, addEventListener() {}, removeEventListener() {},
    innerWidth: 390, innerHeight: 844, devicePixelRatio: 2,
    getComputedStyle() { return { getPropertyValue() { return ""; } }; },
    speechSynthesis: { cancel() {}, getVoices() { return []; } },
    AudioContext: function () {}, requestAnimationFrame() { return 0; }, cancelAnimationFrame() {},
  };
  sb.window = sb; sb.globalThis = sb; sb.self = sb;
  return sb;
}

console.log("1) 引擎整包加载");
const sb = makeSandbox();
vm.createContext(sb);
try { vm.runInContext(code, sb, { filename: "ib-call-engine.js" }); } catch (e) { failed++; console.log("  ✗ load threw:", e && e.stack || e); }
const api = sb.__ibCallApi;
ok("window.__ibCallApi 暴露", !!api && typeof api.open === "function");
ok("window._IBCALL 暴露", !!sb._IBCALL && typeof sb._IBCALL.open === "function");
ok("window.cloudFetchTTS 暴露", typeof sb.cloudFetchTTS === "function");
ok("window._ibToneMap / _ibReactStripM 就绪", typeof sb._ibToneMap === "function" && typeof sb._ibReactStripM === "function");
ok("window._ibToneHint 可读写（语气提示传给合成端）", (() => { sb._ibToneHint = "开心"; return sb._ibToneHint === "开心"; })());
ok("_IBGIFT 占位存在（视频礼物目录不报错）", !!sb._IBGIFT && typeof sb._ibGiftIcon === "function");

console.log("2) 语气 / 富转写 / 合并设置");
ok("toneNatural 情绪→自然描述", /语气开心/.test(api.toneNatural("情绪倾向：开心（较高置信）；语速偏快；音量偏大")), api.toneNatural("情绪倾向：开心（较高置信）；语速偏快；音量偏大"));
ok("toneNatural 空串→空", api.toneNatural("") === "");
const rp1 = api.richParse("<|HAPPY|>你好呀 [laughs] 今天开心吗");
ok("richParse 解析 SenseVoice 标签 + 括号声音", rp1.text.includes("你好呀") && rp1.text.includes("今天开心吗") && Array.isArray(rp1.ev) && rp1.ev.includes("笑") && rp1.emo === "开心", JSON.stringify(rp1));
const rp2 = api.richParse("我没事。\n【声音】叹气、清嗓【情绪】难过、疲惫");
ok("richParse 解析 Omni 末行【声音】【情绪】", rp2.ev && rp2.ev.includes("叹气") && rp2.emo.includes("难过"), JSON.stringify(rp2));
const eff = api.callEffMerge({ tts: "sys", vol: 0.8, perApi: { c1: { use: 1, tts: "cloud", provider: "el", key: "k", voice: "v", model: "eleven_v3", rate: "1.2" } } }, "c1");
ok("callEffMerge 每角色覆盖生效", eff.tts === "cloud" && eff.provider === "el" && eff.rate === 1.2 && eff.vol === 0.8);
const eff2 = api.callEffMerge({ tts: "sys", vol: 1, provider: "oai", perApi: {} }, "c1");
ok("callEffMerge 未启用时用全局", eff2.tts === "sys" && eff2.provider === "oai");
ok("callLangClause 外语模式", /英语/.test(api.callLangClause("en")));
ok("callInstrBlock 指向 float 挂断留痕", api.callInstrBlock().includes("[我挂断了语音通话]"));

console.log("3) 纯函数区（从产物中取出 IBCALL-PURE 段）");
const m = code.match(/\/\*IBCALL-PURE-BEGIN\*\/([\s\S]*?)\/\*IBCALL-PURE-END\*\//);
ok("找到纯函数区", !!m);
if (m) {
  const pure = {};
  pure.window = pure;
  vm.createContext(pure);
  vm.runInContext(m[1] + "\n;this.__x={_ibcVadStep,_ibcSplit,_ibcSpeechSan,_ibcCleanSent,_ibcResample,_ibcWavEncode};", pure);
  const { _ibcVadStep, _ibcSplit, _ibcSpeechSan, _ibcCleanSent, _ibcResample, _ibcWavEncode } = pure.__x;

  // VAD 状态机：校准 16 帧 → 静音 → 说话 start → 持续 voiced → 静音 700ms 判 end
  const st = { cal: false, calN: 0, noise: 0.006, voiced: false, voMs: 0, siMs: 0 };
  let act = "";
  for (let i = 0; i < 16; i++) act = _ibcVadStep(st, 0.005, 42.6);
  ok("VAD 校准期不出动作", act === "" && st.cal === true);
  ok("VAD 安静时无动作", _ibcVadStep(st, 0.004, 42.6) === "");
  ok("VAD 开口 → start", _ibcVadStep(st, 0.08, 42.6) === "start" && st.voiced === true);
  for (let i = 0; i < 10; i++) act = _ibcVadStep(st, 0.07, 42.6);
  ok("VAD 持续说话不判尾", act === "" && st.voiced === true);
  let ended = "";
  for (let i = 0; i < 20; i++) { ended = _ibcVadStep(st, 0.003, 42.6); if (ended) break; }
  ok("VAD 静音约 700ms → end", ended === "end" && st.voiced === false);
  // 短促噪声（<320ms 有声）→ drop 不算一句
  const st2 = { cal: true, calN: 16, noise: 0.004, voiced: false, voMs: 0, siMs: 0 };
  _ibcVadStep(st2, 0.08, 42.6);
  for (let i = 0; i < 3; i++) _ibcVadStep(st2, 0.08, 42.6); // 共 ~170ms 有声
  let dr = "";
  for (let i = 0; i < 20; i++) { dr = _ibcVadStep(st2, 0.003, 42.6); if (dr) break; }
  ok("VAD 太短(咳嗽/杂音) → drop", dr === "drop");

  // 分句：流式增量 + 收尾
  const sn = "你好呀。今天天气真不错！要不要出去走走";
  const r1 = _ibcSplit(sn, 0, false);
  ok("分句（未收尾）只出带标点的完整句，尾巴留着", r1.sents.length === 2 && r1.sents[0] === "你好呀。" && r1.sents[1] === "今天天气真不错！", JSON.stringify(r1.sents));
  const r2 = _ibcSplit(sn, r1.next, true);
  ok("分句（收尾）补出最后一句", r2.sents.length === 1 && r2.sents[0].includes("要不要出去走走"), JSON.stringify(r2.sents));
  ok("分句不重复已读部分", _ibcSplit(sn, r1.next + r2.next, true).sents.length === 0);

  // 朗读净化
  ok("_ibcSpeechSan 剥 think 块与 XML 标签", _ibcSpeechSan("A<think>秘密</think>B<foo>x</foo>C").replace(/\s+/g, "") === "ABxC");
  ok("_ibcCleanSent 剥 markdown/emoji/链接", (() => { const t = _ibcCleanSent("**你好** 😀 https://a.com [笑](x)"); return !/[*😀]/.test(t) && t.includes("（链接）"); })());

  // 重采样 / WAV 封装
  const pcm = _ibcResample(new Float32Array([0, 0.5, -0.5, 1]), 48000, 16000);
  ok("重采样 48k→16k 长度 1/3", pcm.length === 1 || pcm.length === 2, "len=" + pcm.length);
  const wav = _ibcWavEncode([new Int16Array([0, 100, -100])], 16000);
  const head = String.fromCharCode(...new Uint8Array(wav, 0, 4));
  ok("WAV 封装头 RIFF + 44+2n 字节", head === "RIFF" && wav.byteLength === 44 + 3 * 2);
}

console.log("4) 声学语气分析（合成音频）");
{
  const SR = 16000, dur = 2.2, n = Math.round(SR * dur);
  const flat = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    // 0–1.4s 说话（基频 ~210Hz + 谐波，振幅有起伏），1.4–2.2s 停顿
    if (t < 1.4) flat[i] = 0.25 * Math.sin(2 * Math.PI * 210 * t) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3.5 * t)) + 0.08 * Math.sin(2 * Math.PI * 630 * t);
  }
  const ab = { sampleRate: SR, numberOfChannels: 1, length: n, duration: dur, getChannelData: () => flat };
  let tone = "";
  try { tone = api.toneAnalyze(ab, "你好呀，今天过得怎么样", { text: "你好呀，今天过得怎么样", ev: [], emo: "" }) || ""; } catch (e) { console.log("  toneAnalyze threw:", e); }
  ok("toneAnalyze 产出语气摘要", typeof tone === "string" && tone.length > 0, tone);
  ok("语气摘要含情绪/语速等维度", /情绪倾向|语速|音量|停顿|基频/.test(tone), tone);
  const natural = api.toneNatural(tone);
  ok("toneNatural(声学摘要) 可读", natural.length > 0, natural);
  console.log("    摘要:", tone.slice(0, 160));
  console.log("    自然描述:", natural.slice(0, 160));
}

console.log(failed ? `\nFAILED: ${failed} 项未通过` : "\nALL PASS");
process.exit(failed ? 1 : 0);
