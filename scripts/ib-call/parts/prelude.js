/* ══════════════════════════════════════════════════════════════════════════
 * float × IB 通话引擎  prelude（float 适配层）
 *
 * 引擎主体（VAD / 语音打断 / 逐句朗读 / 声学语气 / 富转写 / 心跳 / 界面）来自
 * InternalBeyond-Mobile（IB机）index.html，按原样移植；本文件只提供：
 *   1. float 的存储适配（localStorage 里的 IB 通话设置 + 语音转写设置）
 *   2. IB 全局名 → window.__floatIbCallBridge 的转发（角色/会话/聊天生成/落库）
 *   3. 挂载容器（.phone-shell 内的 #float-ibcall-host）与小提示条
 * ══════════════════════════════════════════════════════════════════════════ */

var IB_CALL_SETTINGS_KEY = 'float.ibcall.settings.v1';
var IB_STT_SETTINGS_KEY = 'float.ibcall.stt.v1';

/* 通话中云端音频不再走 IB 的「语音条留档」队列（float 有自己的媒体库；这里避免长通话在内存里堆 base64） */
try { window.__ibCallNoClipArchive = true; } catch (e) { }

function _ibcBridge() { try { return window.__floatIbCallBridge || null; } catch (e) { return null; } }

function _ibcHost() {
  try { return document.getElementById('float-ibcall-host') || document.body; } catch (e) { return document.body; }
}

/* ── 小提示条（通话层内，不抢焦点） ── */
var _ibcToastEl = null, _ibcToastTimer = 0;
function toast(m, ms) {
  try {
    var host = _ibcHost();
    if (!_ibcToastEl || !_ibcToastEl.parentNode) {
      _ibcToastEl = document.createElement('div');
      _ibcToastEl.id = 'ibcall-toast';
      host.appendChild(_ibcToastEl);
    }
    _ibcToastEl.textContent = String(m == null ? '' : m);
    _ibcToastEl.classList.add('show');
    clearTimeout(_ibcToastTimer);
    _ibcToastTimer = setTimeout(function () { try { _ibcToastEl.classList.remove('show'); } catch (e) { } }, ms || Math.min(5200, 2200 + String(m || '').length * 70));
  } catch (e) { }
}

/* ── 宿主样式：把 #ibcall / #ibcall-pill 从 fixed 收进手机壳，并补齐 float 没有的 CSS 变量 ── */
function _ibcInstallHostStyle() {
  try {
    if (document.getElementById('float-ibcall-host-style')) return;
    var st = document.createElement('style');
    st.id = 'float-ibcall-host-style';
    st.textContent = ''
      + '#float-ibcall-host{position:absolute;inset:0;z-index:95;overflow:hidden;border-radius:inherit;pointer-events:none;'
      + '--serif:"Noto Serif SC","Songti SC","STSong",Georgia,serif;--glow:114,168,216;--acc:#6f93c2;'
      + '--monoP:ui-monospace,"SF Mono",Menlo,Consolas,monospace;--sat:0px;--sar:0px;--sab:0px;--sal:0px;'
      + 'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif}'
      + '#float-ibcall-host>*{pointer-events:auto}'
      + '#float-ibcall-host #ibcall{position:absolute;inset:0;z-index:2}'
      + '#float-ibcall-host #ibcall-pill{position:absolute;z-index:6}'
      + '#float-ibcall-host #ibcall-vwin{position:absolute;z-index:5}'
      + '#float-ibcall-host #ibcall-toast{position:absolute;left:50%;top:14px;transform:translate(-50%,-10px);max-width:calc(100% - 36px);z-index:9;'
      + 'padding:8px 15px;border-radius:999px;font-size:12.5px;line-height:1.55;text-align:center;color:#fff;background:rgba(20,30,50,.84);'
      + 'box-shadow:0 8px 24px rgba(10,20,40,.28);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);opacity:0;pointer-events:none;'
      + 'transition:opacity .2s,transform .2s;word-break:break-word}'
      + '#float-ibcall-host #ibcall-toast.show{opacity:1;transform:translate(-50%,0)}'
      + '#float-ibcall-host #ibcall .ibc-fset{position:absolute;left:14px;top:10px;z-index:7;width:44px;height:44px;border-radius:15px;'
      + 'border:1px solid rgba(255,255,255,0.28);background:rgba(255,255,255,0.14);color:inherit;display:flex;align-items:center;justify-content:center;'
      + 'cursor:pointer;padding:0;backdrop-filter:blur(10px) saturate(1.4);-webkit-backdrop-filter:blur(10px) saturate(1.4);'
      + 'box-shadow:inset 0 1px 0 rgba(255,255,255,0.3);-webkit-tap-highlight-color:transparent}'
      + 'body:not(.theme-infernal) #float-ibcall-host #ibcall .ibc-fset{border-color:rgba(255,255,255,0.85);background:rgba(255,255,255,0.55);'
      + 'box-shadow:inset 0 1px 0 #fff,0 6px 16px rgba(88,124,178,0.18)}'
      + '#float-ibcall-host #ibcall .ibc-fset svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}'
      + '#float-ibcall-host #ibcall .ibc-fset:active{transform:scale(0.94)}'
      + '#float-ibcall-host #ibcall.vid .ibc-fset{display:none}';
    /* 2026-12-16：原先这里把 .ibc-ly.me（我方字幕行）display:none 藏掉了，导致通话里说完话
       既听不见回声也看不到「你：…」字幕，像没被听见。IB 原版是显示的（浅蓝小一号），恢复原样。 */
    (document.head || document.documentElement).appendChild(st);
  } catch (e) { }
}

/* ── 通话界面左上角的设置齿轮（打开 float 的 IB 通话设置面板） ── */
function _ibcInjectGear(d) {
  try {
    if (!d || d.querySelector('#ibc-fset')) return;
    var b = document.createElement('button');
    b.type = 'button'; b.className = 'ibc-fset'; b.id = 'ibc-fset'; b.title = '通话设置'; b.setAttribute('aria-label', '通话设置');
    b.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3.1"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.7 1.7 0 0 0-1.87-.34 1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09a1.7 1.7 0 0 0-1.11-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.7 1.7 0 0 0 .34-1.87 1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09a1.7 1.7 0 0 0 1.55-1.11 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.7 1.7 0 0 0 1.87.34h.01a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09a1.7 1.7 0 0 0 1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.7 1.7 0 0 0-.34 1.87v.01a1.7 1.7 0 0 0 1.55 1H21a2 2 0 1 1 0 4h-.09a1.7 1.7 0 0 0-1.51 1z"/></svg>';
    b.addEventListener('click', function (ev) {
      try { ev.stopPropagation(); } catch (e) { }
      try { var br = _ibcBridge(); if (br && br.onOpenSettings) br.onOpenSettings(); else toast('设置面板不可用'); } catch (e) { }
    });
    d.appendChild(b);
  } catch (e) { }
}

/* ═══ 1. IB 通话设置（localStorage 持久化，结构对齐 IB 的 apiSettings/callSettings） ═══ */
var _callS = null, _callFromDb = false, _callDefSnap = '';
function _callDef() {
  return {
    id: 'callSettings', on: true, tts: 'sys', sysVoice: '', rate: 1, vol: 1, bargein: true,
    ep: '', key: '', model: '', voice: '', provider: 'oai', gid: '', lang: '', perApi: {},
    readThought: false, hb: false, hbSec: 45, vision: true,
    vidQ: 'm', vidSee: 'turn', vidGift: false, vidSnap: false, vidTts: '', vidFace: 'user', voiceKeep: 'on'
  };
}
async function loadCALL(force) {
  if (_callS && _callFromDb && !force) return _callS;
  var r = null;
  try { var raw = localStorage.getItem(IB_CALL_SETTINGS_KEY); if (raw) r = JSON.parse(raw); } catch (e) { r = null; }
  _callS = Object.assign(_callDef(), (r && typeof r === 'object') ? r : {});
  if (!_callS.perApi || typeof _callS.perApi !== 'object') _callS.perApi = {};
  _callFromDb = true;
  return _callS;
}
async function saveCALL() {
  if (!_callS) return;
  try { localStorage.setItem(IB_CALL_SETTINGS_KEY, JSON.stringify(_callS)); }
  catch (e) { toast('通话设置没能保存'); }
}
try { window.loadCALL = loadCALL; window.saveCALL = saveCALL; } catch (e) { }
function _callEffMerge(cs, fid) {
  cs = cs || {};
  var p = fid && cs.perApi && cs.perApi[fid];
  var base = (!p || !p.use) ? Object.assign({}, cs) : Object.assign({}, cs, {
    tts: (p.tts === 'cloud' || p.tts === 'off') ? p.tts : 'sys',
    sysVoice: String(p.sysVoice || ''),
    provider: /^(el|mm|az|ali|doubao|fish)$/.test(p.provider) ? p.provider : 'oai',
    ep: String(p.ep || ''), key: String(p.key || ''), gid: String(p.gid || ''),
    model: String(p.model || ''), voice: String(p.voice || ''),
    rate: Math.max(0.5, Math.min(2, parseFloat(p.rate) || 1)),
    lang: (p.lang && { en: 1, ja: 1, ko: 1 }[p.lang]) ? p.lang : '',
    vol: (p.vol != null && p.vol !== '') ? p.vol : cs.vol
  });
  base.vol = Math.max(0.1, Math.min(1, parseFloat(base.vol) || 1));
  base.vbOn = !!(p && p.vbOn);
  base.vbLang = (p && p.vbLang && { en: 1, ja: 1, ko: 1 }[p.vbLang]) ? p.vbLang : '';
  return base;
}

/* ═══ 2. IB 语音转写设置（localStorage，结构对齐 IB 的 apiSettings/voiceTrans） ═══ */
var _vt = null, _vtFromDb = false;
async function loadVT(force) {
  if (_vt && _vtFromDb && !force) return _vt;
  var r = null;
  try { var raw = localStorage.getItem(IB_STT_SETTINGS_KEY); if (raw) r = JSON.parse(raw); } catch (e) { r = null; }
  _vt = Object.assign({ endpoint: '', apiKey: '', model: 'whisper-1', rich: true }, (r && typeof r === 'object') ? r : {});
  _vtFromDb = true;
  return _vt;
}
function vtReady() { return !!(_vt && String(_vt.apiKey || '').trim() && String(_vt.model || '').trim()); }
try { window.loadVT = loadVT; window.vtReady = vtReady; } catch (e) { }

/* ═══ 3. 引擎需要的 IB 全局名 → float 桥接 ═══ */
var _sendKeys = new Set(), _acMap = {}, _msgs = [];
var _recPendM = {};
function _keyOf(cfgId, thId) { return String(cfgId || '') + '|' + String(thId || ''); }
function cfgName(c) { return (c && (c.name || c.nickname)) || 'TA'; }
function _pfAvatar(c) { try { return (c && c.avatar) || ''; } catch (e) { return ''; } }
function _noVisionM(c) { return !!(c && c.vision === false); }
function pickGroupUtilCfg(g) { return false; }
function _giftLineM(m) { return ''; }
async function _genCallRecM(m) { return null; }
function loadAbout() { var b = _ibcBridge(); return Promise.resolve({ name: (b && b.getUserName && b.getUserName()) || '你' }); }
function dbPut(tbl, obj) { var b = _ibcBridge(); if (b && b.dbPut) return b.dbPut(tbl, obj); return Promise.resolve(obj); }
function dbGetAll(tbl) { var b = _ibcBridge(); if (b && b.dbGetAll) return b.dbGetAll(tbl); return Promise.resolve([]); }
function dbGetByIndex(tbl, idx, key) { var b = _ibcBridge(); if (b && b.dbGetByIndex) return b.dbGetByIndex(tbl, idx, key); return Promise.resolve([]); }
function dbGet(tbl, id) { var b = _ibcBridge(); if (b && b.dbGet) return b.dbGet(tbl, id); return Promise.resolve(null); }
function redrawMsg() { }
function buildMsgEl() { return document.createElement('div'); }
function convEl() { return null; }
function pinBottom() { }
function _friendsBump() { }
function sendQuickText(text, opts) {
  var b = _ibcBridge();
  if (b && b.sendQuickText) return b.sendQuickText(text, opts);
  toast('通话桥接未就绪');
  return Promise.resolve(false);
}
function callAI(c, msgs, sys, onDelta, signal, pa) {
  var b = _ibcBridge();
  if (b && b.callAI) return b.callAI({ cfgId: c && c.id, ctx: (msgs && msgs[0] && msgs[0].content) || '', systemPrompt: sys || '', signal: signal });
  return Promise.resolve({ t: '' });
}
function mpAi(c) { return undefined; }
function _vidQNormM(v) { return v === 'l' || v === 'h' ? v : 'm'; }
function _ibcShowSettings() { try { var b = _ibcBridge(); if (b && b.onOpenSettings) b.onOpenSettings(); } catch (e) { } }

/* ═══ 3b. 礼物目录（引擎加载时即读取 _IBGIFT；float 只走语音通话，这里给最小占位，视频礼物功能不启用） ═══ */
try {
  if (!window._IBGIFT) window._IBGIFT = {
    heart: { t: '比心', ic: '❤' }, bouquet: { t: '花束', ic: '💐' }, fireworks: { t: '烟花', ic: '🎆' }, meteor: { t: '流星', ic: '🌠' }, galaxy: { t: '银河', ic: '🌌' }
  };
  if (typeof window._ibGiftIcon !== 'function') window._ibGiftIcon = function (g) { return (g && g.ic) || '❤'; };
} catch (e) { }

try {
  Object.defineProperty(window, '_activeCfg', { configurable: true, get: function () { var b = _ibcBridge(); return (b && b.getActiveCfg) ? b.getActiveCfg() : null; } });
  Object.defineProperty(window, '_activeThread', { configurable: true, get: function () { return { id: '' }; } });
  Object.defineProperty(window, '_cfgs', { configurable: true, get: function () { var b = _ibcBridge(); return (b && b.getCfgs) ? b.getCfgs() : []; } });
  Object.defineProperty(window, '_about', { configurable: true, get: function () { var b = _ibcBridge(); return { name: (b && b.getUserName) ? b.getUserName() : '你' }; } });
} catch (e) { }
