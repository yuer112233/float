/* ══════════════════════════════════════════════════════════════════════════
 * float × IB 通话引擎 构建脚本
 *
 * 把 parts/ 下的 IB 原文片段 + float 适配层（prelude / tail）拼成单文件：
 *   public/ib-call/ib-call-engine.js
 *
 * 用法：node scripts/ib-call/build.mjs
 * ══════════════════════════════════════════════════════════════════════════ */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const partsDir = path.join(__dirname, "parts");
const outFile = path.join(__dirname, "..", "..", "public", "ib-call", "ib-call-engine.js");

const read = (name) => fs.readFileSync(path.join(partsDir, name), "utf8");
const mustReplace = (src, from, to, label) => {
  const n = src.split(from).length - 1;
  if (n !== 1) throw new Error(`[patch] ${label}: expected 1 match, got ${n}`);
  return src.replace(from, () => to);
};

/* ── 1. 引擎原文补丁 ─────────────────────────────────────────────────────── */
let engine = read("ib_engine_raw.js");

/* 1a. 去掉开头的 _callEffMerge 与 IB 的设置持久化段（prelude 已按 float 的 localStorage 重写） */
{
  const anchor = "/*IBCALL-PURE-BEGIN*/";
  const i = engine.indexOf(anchor);
  if (i < 0) throw new Error("[patch] IBCALL-PURE-BEGIN not found");
  engine = engine.slice(i);
}

/* 1b. 界面挂进手机壳内的 #float-ibcall-host，并装上宿主样式与设置齿轮 */
engine = mustReplace(
  engine,
  "document.body.appendChild(d);",
  "var _ibcH9=(document.getElementById('float-ibcall-host')||document.body);_ibcH9.appendChild(d);try{_ibcInstallHostStyle();_ibcInjectGear(d)}catch(e){}",
  "append #ibcall to host"
);
engine = mustReplace(
  engine,
  "document.body.appendChild(_pill);",
  "(document.getElementById('float-ibcall-host')||document.body).appendChild(_pill);",
  "append #ibcall-pill to host"
);
engine = mustReplace(
  engine,
  "document.body.appendChild(_vw);",
  "(document.getElementById('float-ibcall-host')||document.body).appendChild(_vw);",
  "append #ibcall-vwin to host"
);

/* 1c. 通话中的云端音频不再走 IB 的「语音条留档」队列（float 有自己的消息存储，避免长通话在内存里堆 base64） */
engine = mustReplace(
  engine,
  "if(cs&&cs.voiceKeep!=='off'){",
  "if(cs&&cs.voiceKeep!=='off'&&!window.__ibCallNoClipArchive){",
  "voiceKeep archive guard"
);

/* 1d. 挂断收尾：通知 float 桥接（补写 0 轮通话的挂断留痕、收起通话层） */
engine = mustReplace(
  engine,
  "cfg=null;threadId='';myKey='';",
  "cfg=null;threadId='';myKey='';try{if(window.__floatIbCallBridge&&window.__floatIbCallBridge.onEngineEnd)window.__floatIbCallBridge.onEngineEnd(c?c.id:'')}catch(e){}",
  "endCall notify bridge"
);

/* 1e. 引擎里指向 IB 自带「API 页 → 多模态」的提示文案 → 改成 float 的设置入口（通话页左上角齿轮 / 设置 → 语音） */
engine = mustReplace(
  engine,
  "语音通话已关闭（API 页 → 多模态 → 通话设置 可重新开启）",
  "语音通话已关闭（可在 设置 → 语音 → IB 语音通话 里重新开启）",
  "hint: call disabled"
);
engine = mustReplace(
  engine,
  "这个配置还没有 API Key，请到 API 页填写",
  "这个角色还没有配置 API Key，请先在 float 的 API 设置里填写",
  "hint: no api key"
);
engine = mustReplace(
  engine,
  "想用嘴说，请到 API 页 → 多模态 → 语音转写 配好识别接口。",
  "想用嘴说，请点左上角齿轮（或 设置 → 语音 → IB 语音通话 → 听写）配好识别接口。",
  "hint: stt not configured"
);
engine = mustReplace(
  engine,
  "（检查语音转写接口）",
  "（检查「听写」里的识别接口）",
  "hint: stt failed"
);

/* 1f. 暴露麦克风状态：让 float 通话屏能区分「识别接口没配」与「麦克风打不开」，
      后者要给用户可见的恢复指引，而不是只闪一条 toast 后静默转打字模式。 */
engine = mustReplace(
  engine,
  "const IBCALL=(function(){",
  "const IBCALL=(function(){\nvar _ibcMicFail='';",
  "mic diag: declare"
);
engine = mustReplace(
  engine,
  "if(!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)){asrOff=true;toast(",
  "if(!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)){asrOff=true;_ibcMicFail=window.isSecureContext?'no-media-devices':'insecure-context';toast(",
  "mic diag: no mediaDevices"
);
engine = mustReplace(
  engine,
  "catch(err){stream=null;asrOff=true;toast('麦克风不可用（'",
  "catch(err){stream=null;asrOff=true;_ibcMicFail=String((err&&err.name)||err||'getUserMedia-failed');toast('麦克风不可用（'",
  "mic diag: getUserMedia error"
);
engine = mustReplace(
  engine,
  "  _onDelta:onDelta,_onAiMsg:onAiMsg,_onTurnEnd:onTurnEnd};",
  "  _onDelta:onDelta,_onAiMsg:onAiMsg,_onTurnEnd:onTurnEnd,\n  micState:function(){return{asrOff:!!asrOff,hasStream:!!stream,sttReady:vtReady(),fail:_ibcMicFail}}};",
  "mic diag: expose state"
);

/* ── 2. 拼接顺序 ─────────────────────────────────────────────────────────── */
const chunks = [
  { name: "banner", code: `/* ══════════════════════════════════════════════════════════════════════════
 * float × IB 通话引擎（自动生成，请勿手改；源码在 scripts/ib-call/parts/，改完运行 node scripts/ib-call/build.mjs）
 *
 * 引擎主体（采集 / VAD / 语音打断 / 逐句朗读 / 多服务商 TTS / 富转写 STT / 声学语气分析 /
 * 分句 / 心跳 / 通话界面）移植自 InternalBeyond-Mobile（IB机）index.html，保持原样；
 * 顶部与底部为 float 适配层（设置走 localStorage、角色与会话走 float 桥接）。
 * 对外只暴露 window.__ibCallApi 与 window.cloudFetchTTS / window._IBCALL。
 * ══════════════════════════════════════════════════════════════════════════ */` },
  { name: "prelude.js", code: read("prelude.js") },
  { name: "ib_tone_pack.js", code: read("ib_tone_pack.js") },
  { name: "ib_tone_natural.js", code: read("ib_tone_natural.js") },
  { name: "ib_tone_analyze.js", code: read("ib_tone_analyze.js") },
  { name: "ib_call_lang.js", code: read("ib_call_lang.js") },
  { name: "ib_stt.js", code: read("ib_stt.js") },
  { name: "ib_engine_raw.js (patched)", code: engine },
  { name: "tail.js", code: read("tail.js") },
];

const body = chunks
  .map((c) => `\n/* ───────────────────────── ${c.name} ───────────────────────── */\n${c.code.trim()}\n`)
  .join("\n");

const bundle = `(function(){\n${body}\n})();\n`;

fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, bundle, "utf8");

const kb = (Buffer.byteLength(bundle, "utf8") / 1024).toFixed(1);
console.log(`[ib-call] built ${path.relative(path.join(__dirname, "..", ".."), outFile)} (${kb} KB, ${bundle.split("\n").length} lines)`);
