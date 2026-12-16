(function(){

/* ───────────────────────── banner ───────────────────────── */
/* ══════════════════════════════════════════════════════════════════════════
 * float × IB 通话引擎（自动生成，请勿手改；源码在 scripts/ib-call/parts/，改完运行 node scripts/ib-call/build.mjs）
 *
 * 引擎主体（采集 / VAD / 语音打断 / 逐句朗读 / 多服务商 TTS / 富转写 STT / 声学语气分析 /
 * 分句 / 心跳 / 通话界面）移植自 InternalBeyond-Mobile（IB机）index.html，保持原样；
 * 顶部与底部为 float 适配层（设置走 localStorage、角色与会话走 float 桥接）。
 * 对外只暴露 window.__ibCallApi 与 window.cloudFetchTTS / window._IBCALL。
 * ══════════════════════════════════════════════════════════════════════════ */


/* ───────────────────────── prelude.js ───────────────────────── */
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


/* ───────────────────────── ib_tone_pack.js ───────────────────────── */
var MAP={'平静':{el:{tag:'',t4:'',stab:.8,style:.1},mm:'',az:'calm'},'温柔':{el:{tag:'[gently]',t4:'[softly, warm]',stab:.65,style:.3},mm:'',az:'gentle'},'开心':{el:{tag:'[excited]',t4:'[happy, bright]',stab:.35,style:.55},mm:'happy',az:'cheerful'},'撒娇':{el:{tag:'[playfully]',t4:'[playful, sweet]',stab:.45,style:.5},mm:'happy',az:'affectionate'},'难过':{el:{tag:'[sad]',t4:'[sad, quiet]',stab:.55,style:.25},mm:'sad',az:'sad'},'生气':{el:{tag:'[angry]',t4:'[angry]',stab:.3,style:.6},mm:'angry',az:'angry'},'惊讶':{el:{tag:'[surprised]',t4:'[surprised]',stab:.35,style:.5},mm:'surprised',az:'excited'},'耳语':{el:{tag:'[whispers]',t4:'[whispering]',stab:.7,style:.2},mm:'',az:'whispering'},'困倦':{el:{tag:'[sleepy]',t4:'[sleepy, half asleep, voice soft and slow]',stab:.7,style:.15},mm:'calm',az:'calm'},'心疼':{el:{tag:'[softly]',t4:'[voice softening, tender and worried]',stab:.65,style:.3},mm:'sad',az:'gentle'},'逗你':{el:{tag:'[teasing]',t4:'[teasing, playful]',stab:.4,style:.5},mm:'happy',az:'cheerful'},'得意':{el:{tag:'[smug]',t4:'[smug, pleased with yourself]',stab:.4,style:.5},mm:'happy',az:'cheerful'},'吃醋':{el:{tag:'[jealous]',t4:'[a little jealous, sulky]',stab:.45,style:.45},mm:'',az:'disgruntled'},'闹别扭':{el:{tag:'[sulking]',t4:'[sulking, short and curt]',stab:.5,style:.4},mm:'sad',az:'disgruntled'},'慌乱':{el:{tag:'[flustered]',t4:'[flustered, caught off guard]',stab:.35,style:.5},mm:'fearful',az:'embarrassed'},'感动':{el:{tag:'[touched]',t4:'[touched, voice a little thick]',stab:.55,style:.3},mm:'',az:'gentle'},'犹豫':{el:{tag:'[hesitant]',t4:'[hesitant, choosing words carefully]',stab:.6,style:.2},mm:'calm',az:'calm'},'认真':{el:{tag:'[serious]',t4:'[serious, steady and sincere]',stab:.75,style:.15},mm:'calm',az:'serious'}};
window._ibToneMap=function(t){t=String(t||'').trim();return MAP[t]||null};
var RX=/【(笑|轻笑|偷笑|憋笑|叹气|呼气|吸气|倒吸气|清嗓子|打哈欠|吸鼻子|哽咽|停顿|亲一下|哼|唱)】/g,RXF=/【声[:：]\s*([^】\n]{1,80})】/g;/* 手机端 v710：句中声音 8 → 16，另加【声：英文描述】自由写（ElevenLabs v3 / v4 换成 [描述]，别处剥掉） */
var RE3={'笑':'[laughs]','轻笑':'[chuckles]','偷笑':'[giggles]','叹气':'[sighs]','吸气':'[inhales deeply]','清嗓子':'[clears throat]','停顿':'[short pause]','哽咽':'[sad]','憋笑':'[trying not to laugh]','呼气':'[exhales]','倒吸气':'[gasps]','打哈欠':'[yawns]','吸鼻子':'[sniffs]','亲一下':'[soft kiss]','哼':'[hums softly]','唱':'[sings]'};
var RE4={'笑':'[laughs]','轻笑':'[soft chuckle]','偷笑':'[giggling]','叹气':'[sighs]','吸气':'[sharp inhale]','清嗓子':'[clears throat]','停顿':'[brief pause]','哽咽':'[voice cracking, holding back tears]','憋笑':'[trying not to laugh]','呼气':'[slow exhale]','倒吸气':'[inhales sharply]','打哈欠':'[yawns]','吸鼻子':'[sniffles]','亲一下':'[soft kiss]','哼':'[hums softly]','唱':'[sings]'};/* v4 认自然语言标签，写成声音的样子（官方建议：写清是嗓音，免得被当成音效） */
window._ibElGenM=function(model){var m=String(model||'').toLowerCase();if(/eleven_v4|(^|[^a-z0-9])v4([^0-9]|$)/.test(m))return 4;if(/v3/.test(m))return 3;return 2};
window._ibReactStripM=function(s){s=String(s||'');if(s.indexOf('【')===-1)return s;return s.replace(RX,'').replace(RXF,'').replace(/【语气[:：][^】]{1,6}】\s*/g,'')};/* 不认标签的引擎、系统语音、字幕、气泡：剥掉 */
window._ibReactElM=function(s,gen){s=String(s||'');if(s.indexOf('【')===-1)return s;var T=gen>=4?RE4:(gen===3?RE3:null);if(!T)return window._ibReactStripM(s);return s.replace(RX,function(_,k){return ' '+T[k]+' '}).replace(RXF,function(_,d){d=String(d).replace(/[\[\]<>{}]/g,' ').replace(/\s+/g,' ').trim();return (d&&!/[\u3400-\u9fff]/.test(d))?' ['+d+'] ':' '}).replace(/【语气[:：][^】]{1,6}】\s*/g,'').replace(/ {2,}/g,' ').trim()};

window._ibSingRunsM=function(t){t=window._ibReactStripM(String(t||'').replace(/【唱】/g,'')).replace(/([㐀-鿿])[ \t　]+(?=[㐀-鿿])/g,'$1\u0001');
  var cl=t.split(/[\u0001，,。.！!？?、；;：:…—～~·\n]+/).map(function(x){return x.replace(/["“”「」『』（）()《》〈〉\[\]]/g,' ').replace(/\s+/g,' ').trim()}).filter(function(x){return /[㐀-鿿A-Za-z0-9]/.test(x)});
  cl=[].concat.apply([],cl.map(function(c){if(c.length<=36)return [c];var k=Math.ceil(c.length/30),L=Math.ceil(c.length/k),o=[],q='';if(/ /.test(c)){c.split(' ').forEach(function(x){if(q&&(q+' '+x).length>L){o.push(q);q=x}else q=q?q+' '+x:x});if(q)o.push(q);return o}for(var i=0;i<c.length;i+=L)o.push(c.slice(i,i+L));return o}));/* 手机端 v713：一个小句超过 36 字（没标点的长句）先按约 30 字切开 */
  var n=Math.max(1,Math.ceil(cl.length/4),Math.ceil(cl.join('').length/36)),per=Math.ceil(cl.length/n),out=[],cur='',nc=0;cl.forEach(function(c){var j=(cur&&/[A-Za-z0-9']$/.test(cur)&&/^[A-Za-z0-9']/.test(c))?' ':'';if(cur&&(nc>=per||(cur+j+c).length>36)){out.push(cur);cur=c;nc=1}else{cur+=j+c;nc++}});if(cur)out.push(cur);return out};/* 唱的那几句 → 一段段要包 [sings] 的文字（夜曲每句歌词也用它） */
window._ibMp3Cat=function(L){try{var B1=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320],B2=[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160],SR={3:[44100,48000,32000],2:[22050,24000,16000],0:[11025,12000,8000]};
  function hd(u,i){if(i+4>u.length||u[i]!==255||(u[i+1]&224)!==224)return null;var v=(u[i+1]>>3)&3,ly=(u[i+1]>>1)&3,bi=u[i+2]>>4,si=(u[i+2]>>2)&3;if(v===1||ly!==1||!bi||bi===15||si===3)return null;var sr=SR[v][si];return {n:Math.floor((v===3?144000:72000)*(v===3?B1:B2)[bi]/sr)+((u[i+2]>>1)&1),v:v,mono:((u[i+3]>>6)&3)===3,crc:!(u[i+1]&1),sr:sr,spf:v===3?1152:576}}
  var P=[],D=[],tot=0;for(var k=0;k<L.length;k++){var u=new Uint8Array(L[k]),i=0,e=u.length;
    if(e>10&&u[0]===73&&u[1]===68&&u[2]===51)i=10+(((u[6]&127)<<21)|((u[7]&127)<<14)|((u[8]&127)<<7)|(u[9]&127))+((u[5]&16)?10:0);/* 开头的 ID3v2 */
    if(e-i>=128&&u[e-128]===84&&u[e-127]===65&&u[e-126]===71)e-=128;/* 结尾的 ID3v1 */
    var lim=Math.min(e-4,i+8192);while(i<lim&&!hd(u,i))i++;var h=hd(u,i);if(!h)return null;
    var so=i+4+(h.crc?2:0)+(h.v===3?(h.mono?17:32):(h.mono?9:17)),tg=String.fromCharCode(u[so],u[so+1],u[so+2],u[so+3]),vb=String.fromCharCode(u[i+36],u[i+37],u[i+38],u[i+39]);
    if(tg==='Xing'||tg==='Info'||vb==='VBRI')i+=h.n;/* 第一帧是总长信息帧：拼起来以后它记的长度不对，去掉，让播放器按整条重新算 */
    var j=i,nf=0;while(j<e){var g=hd(u,j);if(!g||j+g.n>e)break;nf++;j+=g.n}if(!nf)return null;P.push(u.subarray(i,j));D.push(nf*h.spf/h.sr);tot+=j-i}
  var out=new Uint8Array(tot),o=0;P.forEach(function(p){out.set(p,o);o+=p.length});return {buf:out.buffer,durs:D}}catch(e){return null}};/* 几段 mp3 → 一条（durs：每段几秒） */
window._ibSingTTS=async function(s,cs,signal){s=String(s||'');if(!cs||cs.provider!=='el'||s.indexOf('【唱】')<0||typeof window.cloudFetchTTS!=='function')return null;
  if(window._ibElGenM(String(cs.model||'eleven_multilingual_v2'))<3)return null;
  var tn='',m=s.match(/^\s*【语气[:：]\s*([^】]{1,6})】\s*/);if(m){tn=m[1].trim();s=s.slice(m[0].length)}else if(window._ibToneHint)tn=String(window._ibToneHint);
  var seg=[],j=s.indexOf('【唱】'),pre=s.slice(0,j);if(/[㐀-鿿A-Za-z0-9]/.test(window._ibReactStripM(pre)))seg.push({s:0,t:pre});
  window._ibSingRunsM(s.slice(j+3)).forEach(function(x){seg.push({s:1,t:x})});
  if(!seg.some(function(x){return x.s}))return null;try{window._ibToneHint=''}catch(e){}
  var tm=tn?'【语气：'+tn+'】':'',bufs=[];for(var q=0;q<seg.length;q++)bufs.push(await window.cloudFetchTTS(seg[q].s?'[sings]'+seg[q].t+'[sings]':tm+seg[q].t,cs,signal));
  if(bufs.length===1)return bufs[0];var c=window._ibMp3Cat(bufs);if(c)return c.buf;
  var tot=0,o=0,u;bufs.forEach(function(b){tot+=b.byteLength});u=new Uint8Array(tot);bufs.forEach(function(b){u.set(new Uint8Array(b),o);o+=b.byteLength});return u.buffer};/* 拼不了就原样接上 */


/* ───────────────────────── ib_tone_natural.js ───────────────────────── */
function _vmEmoCatM(emo){/* v351-p：模型给的情绪词（顿号分开）→ 本机情绪类目串（最多两个，「，兼有」连接） */
  try{var MAP={'开心':'开心','兴奋':'兴奋','平静':'平静/中性','难过':'难过/低落','疲惫':'疲惫','紧张':'紧张/不安','生气':'愤怒/激动','撒娇':'亲昵/撒娇','惊讶':'惊讶','犹豫':'犹豫/不确定','厌恶':'厌恶'};var out=[];String(emo||'').split(/[、，,;；/\s]+/).forEach(function(x){x=x.trim();var c=MAP[x]||'';if(c&&out.indexOf(c)<0)out.push(c)});if(!out.length)return '';return out[0]+(out[1]?('，兼有'+out[1]):'')}catch(e){return ''}}
function _vmToneNatural(tone){
  try{
    var str=String(tone||'').trim();if(!str)return '';
    var EMO={'亲昵/撒娇':'语气亲昵、带点撒娇','开心':'语气开心','兴奋':'语气兴奋','愤怒/激动':'语气激动','难过/低落':'语气低落','疲惫':'听起来有些疲惫','紧张/不安':'语气有些紧张不安','犹豫/不确定':'语气有些犹豫','平静/中性':'语气平静','惊讶':'语气惊讶','厌恶':'语气里有点嫌弃'};
    var EMO2={'亲昵/撒娇':'撒娇','开心':'开心','兴奋':'兴奋','愤怒/激动':'激动','难过/低落':'低落','疲惫':'疲惫','紧张/不安':'不安','犹豫/不确定':'犹豫','平静/中性':'平静'};
    var out=[];
    str.split(/[；;]/).forEach(function(seg){
      seg=seg.trim();if(!seg)return;var m9;
      if((m9=seg.match(/^情绪倾向[:：](.+)$/))){var e9=m9[1].replace(/[\(（](?:较高|中等|较低)置信[\)）]\s*$/,'').trim().split(/，兼有|,兼有/);var a9=EMO[e9[0].trim()]||('语气'+e9[0].trim().replace(/\//g,'、'));if(e9[1]){var b9=e9[1].trim();a9+='，也有点'+(EMO2[b9]||b9.replace(/\//g,'、'))}out.push(a9);return}
      if((m9=seg.match(/^声音[:：](.+)$/))){var EVN={'笑':'中间有笑声','笑?':'像是笑了','咳嗽':'咳嗽了几声','咳嗽?':'可能咳嗽了','叹气':'叹了口气','叹气?':'像是叹了口气','哭腔':'带着哭腔','哭腔?':'可能带着哭腔','清嗓':'清了清嗓子','吸鼻子':'吸了吸鼻子','打哈欠':'打了个哈欠','喘':'喘着气','沉默':'中间沉默了一会儿'};m9[1].split('、').slice(0,4).forEach(function(x){x=x.trim();if(!x)return;out.push(EVN[x]||('有'+x.replace(/\?$/,'')+'声'))});return}/* v351-p：声音事件 */
      if((m9=seg.match(/^声线\/变化[:：](.+)$/))){m9[1].split('、').slice(0,3).forEach(function(v9){v9=v9.trim();if(v9&&!/\d/.test(v9))out.push(v9)});return}
      var t9=seg.replace(/\([^)]*\)/g,'').replace(/（[^）]*）/g,'').trim();
      if(/^语速/.test(t9)){if(/偏慢|偏快/.test(t9))out.push(t9);return}
      if(/^音量/.test(t9)){if(!/中等/.test(t9))out.push(t9);return}
      if(/停顿/.test(t9)){if(/较多/.test(t9))out.push('停顿较多');return}
      if(/^基频/.test(t9)){var r9=t9.split('·')[1];if(r9&&!/\d/.test(r9))out.push(r9.trim());return}
      if(/^语调/.test(t9)){if(!/中等/.test(t9))out.push(t9);return}
      if(t9&&t9.length<=12&&!/\d/.test(t9))out.push(t9);
    });
    return out.join('、');
  }catch(e){return ''}
}


/* ───────────────────────── ib_tone_analyze.js ───────────────────────── */
function _vmToneAnalyze(ab,transcript,rich){
  var richOnly=function(){try{var p=[];if(rich&&rich.emo){var ce=_vmEmoCatM(rich.emo);if(ce)p.push('情绪倾向:'+ce+'(较高置信)')}if(rich&&rich.ev&&rich.ev.length)p.push('声音:'+rich.ev.slice(0,4).join('、'));return p.join('；')}catch(e){return ''}};
  try{
    if(!ab||!ab.length||ab.duration<0.6)return richOnly();
    const srcRate=ab.sampleRate,chN=ab.numberOfChannels,srcLen=ab.length;
    /* 简易降采样到 ~16k：整数步长抽取（分析用途足够） */
    const step=Math.max(1,Math.round(srcRate/16000)),sr=srcRate/step,n=Math.floor(srcLen/step);
    const x=new Float32Array(n);
    for(let c=0;c<chN;c++){const d=ab.getChannelData(c);for(let i=0;i<n;i++)x[i]+=d[i*step]/chN}
    const frame=Math.round(sr*0.03),hop=Math.round(sr*0.015),nf=Math.max(1,Math.floor((n-frame)/hop));
    if(nf<8)return richOnly();
    const _median=function(a){if(!a.length)return 0;const b=a.slice().sort(function(u,v){return u-v});const m=Math.floor(b.length/2);return b.length%2?b[m]:(b[m-1]+b[m])/2};
    const rms=new Float32Array(nf);
    for(let f=0;f<nf;f++){let s=0,o=f*hop;for(let i=0;i<frame;i++){const v=x[o+i];s+=v*v}rms[f]=Math.sqrt(s/frame)}
    const sorted=Array.from(rms).sort(function(a,b){return a-b});
    const p10=sorted[Math.floor(nf*0.10)]||0,p90=sorted[Math.floor(nf*0.90)]||0;
    if(p90<0.004)return richOnly();/* 几乎无声 */
    const thr=Math.min(p90*0.65,Math.max(p90*0.18,p10*2.5,0.0025));/* 连续发声时 p10≈p90，阈值需封顶，避免整段被误判为静音 */
    let first=-1,last=-1;const act=new Uint8Array(nf);
    for(let f=0;f<nf;f++){if(rms[f]>=thr){act[f]=1;if(first<0)first=f;last=f}}
    if(first<0||last-first<4)return richOnly();
    let actN=0,sumDb=0,sumR=0,sumR2=0;const activeRms=[];
    for(let f=first;f<=last;f++){if(act[f]){const rv=rms[f];actN++;sumDb+=20*Math.log10(rv+1e-8);sumR+=rv;sumR2+=rv*rv;activeRms.push(rv)}}
    const meanDb=sumDb/Math.max(1,actN),meanR=sumR/Math.max(1,actN);
    const rmsStd=Math.sqrt(Math.max(0,sumR2/Math.max(1,actN)-meanR*meanR));
    const energyCv=rmsStd/Math.max(1e-6,meanR);
    const _segRms=function(a,b){let s=0,k=0;for(let f=Math.max(first,a);f<=Math.min(last,b);f++){if(act[f]){s+=rms[f];k++}}return k?s/k:0};
    const span=last-first+1,seg=Math.max(3,Math.floor(span*0.28));
    const earlyR=_segRms(first,first+seg-1),lateR=_segRms(last-seg+1,last);
    const energyTailDb=(earlyR>0&&lateR>0)?20*Math.log10(lateR/earlyR):0;
    /* 停顿：讲话跨度内的静音段占比与明显停顿次数 */
    let pauseFrames=0,longPauses=0,run=0;
    const hopSec=hop/sr;
    for(let f=first;f<=last;f++){
      if(!act[f]){run++;pauseFrames++}
      else{if(run*hopSec>=0.35)longPauses++;run=0}
    }
    if(run*hopSec>=0.35)longPauses++;
    const pauseRatio=pauseFrames/span;
    /* 基频：活跃帧自相关（60–400Hz）。保留时间顺序，用于尾音和声线变化判断 */
    const lagMin=Math.max(2,Math.floor(sr/400)),lagMax=Math.min(frame-2,Math.ceil(sr/60));
    const f0seq=[];
    for(let f=first;f<=last;f+=2){
      if(!act[f])continue;
      const o=f*hop;let e0=0;
      for(let i=0;i<frame;i++){const v=x[o+i];e0+=v*v}
      if(e0<=0)continue;
      let best=0,bestLag=0;
      for(let lag=lagMin;lag<=lagMax;lag++){
        let s=0;const lim=frame-lag;
        for(let i=0;i<lim;i+=2)s+=x[o+i]*x[o+i+lag];
        if(s>best){best=s;bestLag=lag}
      }
      const q=bestLag?best/(e0*0.5):0;
      if(bestLag&&q>0.32)f0seq.push({hz:sr/bestLag,f:f,q:Math.max(0,Math.min(1,q))});
    }
    let f0med=0,f0spread=0,f0TailDelta=0,f0Jitter=0,f0Quality=0;
    if(f0seq.length>=6){
      const f0vals=f0seq.map(function(v){return v.hz});
      f0med=_median(f0vals);
      const f0sorted=f0vals.slice().sort(function(a,b){return a-b});
      const q1=f0sorted[Math.floor(f0sorted.length*0.25)],q3=f0sorted[Math.floor(f0sorted.length*0.75)];
      f0spread=(q3-q1)/Math.max(1,f0med);
      const edge=Math.max(2,Math.floor(f0seq.length*0.30));
      const fEarly=_median(f0seq.slice(0,edge).map(function(v){return v.hz}));
      const fLate=_median(f0seq.slice(-edge).map(function(v){return v.hz}));
      if(fEarly&&fLate)f0TailDelta=(fLate-fEarly)/Math.max(1,f0med);
      let jd=0,jn=0,qs=0;
      for(let i=0;i<f0seq.length;i++){
        qs+=f0seq[i].q;
        if(i){const d=Math.abs(f0seq[i].hz-f0seq[i-1].hz);if(d/f0med<0.45){jd+=d;jn++}}
      }
      f0Jitter=(jn?jd/jn:0)/Math.max(1,f0med);
      f0Quality=qs/f0seq.length;
    }
    /* 语速：中文按字数，其他语言按词数 / 有效发声时长 */
    const txt=String(transcript||'').trim();
    const cjk=(txt.match(/[\u3400-\u9fff]/g)||[]).length;
    const words=(txt.match(/[A-Za-z0-9]+(?:'[A-Za-z]+)?/g)||[]).length;
    const voicedSec=actN*hopSec;
    const useCjk=cjk>=Math.max(4,words),units=useCjk?cjk:words,unitName=useCjk?'字':'词';
    let rate=0;if(units>=(useCjk?4:2)&&voicedSec>0.8)rate=units/voicedSec;
    const slowThr=useCjk?2.6:1.5,fastThr=useCjk?5.4:3.2;
    const rateDesc=!rate?'语速未知':(rate<slowThr?'语速偏慢':(rate>fastThr?'语速偏快':'语速中等'))+'('+rate.toFixed(1)+unitName+'/秒)';
    const volumeDesc=meanDb<-31?'音量很低':meanDb<-24?'音量偏低':meanDb>-11?'音量较大':'音量中等';
    const pauseDesc=(pauseRatio>0.42||longPauses>=3)?'停顿较多('+longPauses+'次明显停顿)':(pauseRatio>0.24||longPauses>=1)?'有少量停顿':'停顿较少';
    const pitchDesc=!f0med?'':(f0spread>0.30?'语调起伏明显':f0spread<0.08?'语调较平':'语调起伏中等');

    /* 声线变化：只描述本段内可观测变化，不建立说话人身份或长期基线 */
    const voice=[];
    const soft=meanDb<-21&&energyCv<0.72,strong=meanDb>-14;
    if(soft)voice.push('声线偏轻柔');else if(strong)voice.push('声线偏有力');
    if(f0TailDelta>0.14)voice.push('尾音明显上扬');else if(f0TailDelta>0.07)voice.push('尾音轻微上扬');else if(f0TailDelta<-0.14)voice.push('尾音明显下沉');else if(f0TailDelta<-0.07)voice.push('尾音轻微下沉');
    if(energyTailDb>3.5)voice.push('后段音量渐强');else if(energyTailDb<-3.5)voice.push('后段音量渐弱');
    if(f0Jitter>0.13&&f0Quality>0.45&&f0spread>0.12)voice.push('音高有轻微颤动倾向');
    
    let hfS=0,hfN=0,visN=0;const tiltA=new Float32Array(nf).fill(-1);/* v351-p：逐帧谱倾斜，给非语言声音判断用 */
    for(let f=first;f<=last;f+=2){if(act[f])visN++}
    for(let f=first;f<=last;f+=3){
      if(!act[f])continue;const o=f*hop;let e0=0,e1=0;
      for(let i=1;i<frame;i++){const v=x[o+i];e0+=v*v;const dv=v-x[o+i-1];e1+=dv*dv}
      if(e0>0){const tv=e1/e0;hfS+=tv;hfN++;tiltA[f]=tv;if(f+1<nf)tiltA[f+1]=tv;if(f+2<nf)tiltA[f+2]=tv}
    }
    const tilt9=hfN?hfS/hfN:0,vr9=visN?f0seq.length/visN:0;
    if(hfN){if(tilt9>0.52)voice.push('音色偏明亮清脆');else if(tilt9<0.13)voice.push('音色偏低沉柔和')}
    if(f0seq.length>=6){if(vr9>=0.8&&f0Quality>0.5)voice.push('发声清晰');else if(vr9<0.3)voice.push('带气声或含混倾向')}
    const reg9=!f0med?'':(f0med<115?'音区偏低':(f0med>255?'音区偏高':''));
    if(!voice.length&&f0med)voice.push(f0spread<0.08?'声线较稳定':'声线有自然起伏');

    
    var evL=[];
    try{
      var voA=new Uint8Array(nf);f0seq.forEach(function(v){voA[v.f]=1;if(v.f+1<nf)voA[v.f+1]=1});
      var segs=[],sA=-1,gp=0,GAPF=Math.max(3,Math.round(0.10/hopSec));
      for(let f=first;f<=last+1;f++){var on=(f<=last)&&act[f];if(on){if(sA<0)sA=f;gp=0}else if(sA>=0){gp++;if(gp>=GAPF||f>last){segs.push([sA,f-gp]);sA=-1;gp=0}}}
      var segF=segs.map(function(sg){var a=sg[0],b=sg[1],n=b-a+1,pk=0,sm=0,vo=0,ti=0,tn=0,f0s=[];
        for(let f=a;f<=b;f++){var r=rms[f];sm+=r;if(r>pk)pk=r;if(voA[f])vo++;if(tiltA[f]>=0){ti+=tiltA[f];tn++}}
        f0seq.forEach(function(v){if(v.f>=a&&v.f<=b)f0s.push(v.hz)});
        var h=Math.max(1,Math.floor(n/2)),e1=0,e2=0;for(let f=a;f<a+h;f++)e1+=rms[f];for(let f=b-h+1;f<=b;f++)e2+=rms[f];
        return {a:a,b:b,dur:n*hopSec,pk:pk,mean:sm/n,vr:vo/n,tilt:tn?ti/tn:-1,f0:f0s.length?_median(f0s):0,decay:e1>0?(e2/e1):1}});
      var cough=[],sigh=0,inhale=0,laugh=0,laughTxt=false;
      segF.forEach(function(g,i){var gb=i?(g.a-segF[i-1].b)*hopSec:9,ga=(i<segF.length-1)?(segF[i+1].a-g.b)*hopSec:9;
        if(g.dur>=0.08&&g.dur<=0.5&&g.pk>=p90*0.75&&g.vr<=0.35&&g.tilt>=0.30&&gb>=0.12&&ga>=0.10)cough.push(g.a*hopSec);/* 短、响、不带基频、宽带、前后都空：咳嗽 / 清嗓一类 */
        else if(g.dur>=0.45&&g.dur<=2.2&&g.vr<=0.40&&g.tilt>=0.22&&g.mean<=p90*0.9&&g.decay<=0.75)sigh++;/* 长、带气声、渐弱：叹气 */
        else if(g.dur>=0.08&&g.dur<=0.35&&g.vr<=0.30&&g.tilt>=0.25&&g.mean>=p90*0.12&&g.mean<=p90*0.8&&(ga<=0.5||gb<=0.5))inhale++;/* 短促吸气：哭腔的旁证 */
      });
      var phr=[];segs.forEach(function(sg){var L=phr[phr.length-1];if(L&&(sg[0]-L[1])*hopSec<=0.3)L[1]=sg[1];else phr.push([sg[0],sg[1]])});
      var txtL=/([哈嘿呵嘻]\s*){2,}|h[ae]h[ae]|lol/i.test(txt);
      phr.forEach(function(ph){var a=ph[0],b=ph[1];if((b-a+1)*hopSec<0.5)return;
        var sm=[],pkv=0;for(let f=a;f<=b;f++){var v=(rms[Math.max(a,f-1)]+rms[f]+rms[Math.min(b,f+1)])/3;sm.push(v);if(v>pkv)pkv=v}
        var peaks=[],minD=Math.round(0.09/hopSec);
        for(let k=1;k<sm.length-1;k++){if(sm[k]>=sm[k-1]&&sm[k]>sm[k+1]&&sm[k]>=pkv*0.35){var lo=sm[k];for(let j=Math.max(0,k-6);j<=Math.min(sm.length-1,k+6);j++)if(sm[j]<lo)lo=sm[j];if(sm[k]-lo>=pkv*0.25&&(!peaks.length||k-peaks[peaks.length-1].k>=minD))peaks.push({k:k,v:sm[k]})}}
        if(peaks.length<3)return;
        
        var runs=[],cur=[peaks[0]];
        for(let k=1;k<peaks.length;k++){var d=(peaks[k].k-peaks[k-1].k)*hopSec;if(cur.length===1){cur.push(peaks[k]);continue}var iv0=[];for(let j=1;j<cur.length;j++)iv0.push((cur[j].k-cur[j-1].k)*hopSec);var mu=iv0.reduce(function(x,y){return x+y},0)/iv0.length;if(Math.abs(d-mu)<=mu*0.22)cur.push(peaks[k]);else{runs.push(cur);cur=[peaks[k-1],peaks[k]]}}
        runs.push(cur);
        runs.forEach(function(rn){if(rn.length<3)return;
          var iv=[],amp=[];for(let k=1;k<rn.length;k++)iv.push((rn[k].k-rn[k-1].k)*hopSec);rn.forEach(function(p){amp.push(p.v)});
          var mI=iv.reduce(function(x,y){return x+y},0)/iv.length,mA=amp.reduce(function(x,y){return x+y},0)/amp.length;
          var cvA=Math.sqrt(amp.reduce(function(x,y){return x+(y-mA)*(y-mA)},0)/amp.length)/Math.max(1e-6,mA);
          var ra=a+rn[0].k-Math.round(0.08/hopSec),rb=a+rn[rn.length-1].k+Math.round(0.08/hopSec),f0s=[],vo=0,n=0;for(let f=Math.max(a,ra);f<=Math.min(b,rb);f++){n++;if(voA[f])vo++}f0seq.forEach(function(v){if(v.f>=ra&&v.f<=rb)f0s.push(v.hz)});var pf=f0s.length?_median(f0s):0;
          var hi=!!(f0med&&pf>=f0med*1.18);
          if(mI>=0.10&&mI<=0.35&&n&&vo/n>=0.4&&((txtL&&rn.length>=3)||(hi&&rn.length>=4&&cvA<=0.4))){laugh++;if(txtL)laughTxt=true}/* 等间隔、等响度的高音脉冲串：笑 */
        });
      });
      if(laugh)evL.push(laughTxt?'笑':'笑?');
      if(cough.length){var cc=0;for(let i=1;i<cough.length;i++)if(cough[i]-cough[i-1]<=0.8)cc++;evL.push((cc>=1||/咳/.test(txt))?'咳嗽':'咳嗽?')}
      if(sigh)evL.push(/(唉|哎|叹气|叹了)/.test(txt)?'叹气':'叹气?');
      var sobTxt=/(呜+|哭|抽泣|哽咽|想哭)/.test(txt);
      if(f0Jitter>=0.12&&f0Quality>0.4&&inhale>=2&&(pauseRatio>=0.22||longPauses>=2))evL.push(sobTxt?'哭腔':'哭腔?');
    }catch(eE){evL=[]}
    var ev=(rich&&Array.isArray(rich.ev))?rich.ev.slice(0,4):evL.slice(0,4);
    /* 本地情绪融合：借鉴“声学特征 + 文字语义”的两阶段思路，但不增加第二次联网调用 */
    const score={'亲昵/撒娇':0,'开心':0,'兴奋':0,'愤怒/激动':0,'难过/低落':0,'疲惫':0,'紧张/不安':0,'犹豫/不确定':0,'平静/中性':0.8};
    const add=function(k,v){score[k]+=v};var textHit=false;const addT=function(k,v){score[k]+=v;textHit=true};/* v351-p：文字里有情绪词 */
    if(/(宝贝|宝宝|亲爱的|老公|老婆|爹地|哥哥|姐姐|想你|爱你|抱抱|亲亲|么么|撒娇|陪我|哄我|叫我)/i.test(txt))addT('亲昵/撒娇',3.6);
    if(/(开心|高兴|好棒|太好|喜欢|幸福|哈哈|嘿嘿|笑死|爱死)/i.test(txt))addT('开心',3.4);
    if(/(激动|兴奋|迫不及待|太爽|绝了|冲啊|哇塞)/i.test(txt))addT('兴奋',3.6);
    if(/(生气|气死|愤怒|烦死|闭嘴|讨厌|滚|凭什么|受够)/i.test(txt))addT('愤怒/激动',4.0);
    if(/(难过|伤心|委屈|想哭|哭了|失落|心疼|痛苦|不开心|崩溃)/i.test(txt))addT('难过/低落',4.0);
    if(/(好累|累死|疲惫|困死|好困|没力气|撑不住|想睡|熬不动)/i.test(txt))addT('疲惫',4.2);
    if(/(紧张|害怕|怕死|担心|焦虑|不安|慌|怎么办|完了)/i.test(txt))addT('紧张/不安',3.9);
    if(/(不知道|不确定|也许|可能吧|要不要|可以吗|行吗|好吗|是不是)/i.test(txt))addT('犹豫/不确定',2.8);
    if(/(没事|还好|没关系|慢慢来|挺好的|平静|放心)/i.test(txt))addT('平静/中性',2.2);
    const endingSoft=/[嘛呀啦呐哟哦诶哼～~]{1,3}[。！？!?]*$/.test(txt);
    if(endingSoft)add('亲昵/撒娇',0.8);
    var AF=textHit?1:1.5;const addA=function(k,v){score[k]+=v*AF};/* v351-p：文字没给线索时声学线索加权 1.5 */
    var evS={};ev.forEach(function(x){var qq=/\?$/.test(x),kk=x.replace(/\?$/,'');evS[kk]=qq?0.6:1});if(evS['笑'])add('开心',3.2*evS['笑']);if(evS['哭腔'])add('难过/低落',4.0*evS['哭腔']);if(evS['叹气']){add('疲惫',1.4*evS['叹气']);add('难过/低落',0.9*evS['叹气'])}/* v351-p：声音事件是强证据（疑似减半） */
    if(rate){
      if(rate<slowThr){addA('疲惫',1.1);addA('难过/低落',0.7);addA('平静/中性',0.5);addA('亲昵/撒娇',0.3)}
      else if(rate>fastThr){addA('兴奋',1.2);addA('紧张/不安',0.9);addA('愤怒/激动',0.8)}
    }
    if(meanDb<-25){addA('疲惫',1.1);addA('难过/低落',0.8);addA('亲昵/撒娇',0.4)}
    else if(meanDb>-13){addA('兴奋',1.2);addA('愤怒/激动',1.1);addA('开心',0.5)}
    if(pauseRatio>0.40||longPauses>=3){addA('疲惫',1.2);addA('难过/低落',0.9);addA('紧张/不安',0.5)}
    else if(pauseRatio<0.12){addA('开心',0.4);addA('兴奋',0.4)}
    if(f0spread>0.30){addA('兴奋',0.9);addA('紧张/不安',0.7);addA('亲昵/撒娇',0.4)}
    else if(f0med&&f0spread<0.08){addA('平静/中性',0.9);addA('疲惫',0.3)}
    if(f0TailDelta>0.10){addA('亲昵/撒娇',1.1);addA('开心',0.3);addA('犹豫/不确定',0.3)}
    else if(f0TailDelta<-0.10){addA('难过/低落',0.5);addA('疲惫',0.5);addA('平静/中性',0.3)}
    if(soft){addA('亲昵/撒娇',0.7);addA('平静/中性',0.7);addA('疲惫',0.3)}
    if(strong&&rate>fastThr){addA('愤怒/激动',0.9);addA('兴奋',0.8)}
    if(energyCv>0.75){addA('兴奋',0.5);addA('紧张/不安',0.4);addA('愤怒/激动',0.3)}
    else if(energyCv<0.35){addA('平静/中性',0.7);addA('疲惫',0.2)}
    if(endingSoft&&soft&&f0TailDelta>0.05)addA('亲昵/撒娇',1.2);
    const ranked=Object.keys(score).sort(function(a,b){return score[b]-score[a]});
    const top=ranked[0],second=ranked[1],topScore=score[top],gap=topScore-score[second];
    let emotion=top;
    if(topScore<(textHit?2.2:1.9))emotion='平静/中性';
    else if(score[second]>=2.8&&gap<0.9&&second!=='平静/中性')emotion=top+'，兼有'+second;
    let confidence=(topScore>=6&&gap>=1.2)?'较高':topScore>=3.5?'中等':'较低';
    if(rich&&rich.emo&&!(/^平静$/.test(String(rich.emo))&&textHit)){var ce9=_vmEmoCatM(rich.emo);if(ce9){emotion=ce9;confidence='较高'}}/* v351-p：模型听出的情绪优先；它只说「平静」而文字里明明有情绪词时听文字的 */

    const parts=['情绪倾向:'+emotion+'('+confidence+'置信)'];if(ev.length)parts.push('声音:'+ev.join('、'));
    if(voice.length)parts.push('声线/变化:'+voice.slice(0,4).join('、'));
    parts.push(rateDesc,volumeDesc,pauseDesc);
    if(f0med)parts.push('基频约'+Math.round(f0med)+'Hz'+(reg9?('·'+reg9):''),pitchDesc);
    return parts.filter(Boolean).join('；');
  }catch(e){return richOnly()}
}


/* ───────────────────────── ib_call_lang.js ───────────────────────── */
const _CALL_LANG_NAMES={en:'英语',ja:'日语',ko:'韩语'};const _CALL_LANG_EX={en:'It is a bit cold today.',ja:'今日はちょっと寒いね。',ko:'오늘은 좀 춥네.'};
function _callLangClause(l){var n=_CALL_LANG_NAMES[l]||'';return '\n【通话外语模式】本次通话开启了'+n+'朗读：通话中你的每一句话先用中文写出（用作屏幕字幕），随后紧跟同一句的'+n+'版本、整句包在 <ibsay> 与 </ibsay> 之间，例：今天有点冷。<ibsay>'+(_CALL_LANG_EX[l]||'It is a bit cold today.')+'</ibsay>。屏幕只显示中文，<ibsay> 里的'+n+'会被读出来；除这个标签外不要用任何其它标记，也不要单独解释翻译。非通话消息不使用此格式。'}/* v138-c：③外语朗读子句 */


/* ───────────────────────── ib_stt.js ───────────────────────── */
function _vtNormBase(ep,def){
  /* 2026-12-17：没写协议头的地址是「相对地址」，fetch 会把它拼到网页站点自己身上，
     换来 Next.js 的 404「Server action not found.」——看着像接口挂了，其实请求根本没发到服务商。
     这里：带域名形状的补全 https://；明显不是网址的（/ 开头、含空格等）直接报错，不发请求。 */
  let raw=String(ep==null?'':ep).trim().replace(/／/g,'/');
  if(!raw)return String(def||'').trim().replace(/\/+$/,'');
  if(!/^https?:\/\//i.test(raw)){
    if(/^[a-z0-9-]+(\.[a-z0-9-]+)+(?::\d+)?(\/|$)/i.test(raw))raw='https://'+raw;
    else throw new Error('接口地址要填完整网址如 https://api.siliconflow.cn/v1');
  }
  return raw.replace(/\/+$/,'');
}
function vtUrl(ep){
  let u=_vtNormBase(ep,'https://api.openai.com/v1');
  if(!/\/audio\/transcriptions$/.test(u)){
    if(!/\/v\d+$/.test(u))u+='/v1';
    u+='/audio/transcriptions';
  }
  return u;
}
function _vtDsNativeM(vt){return /^(qwen-audio-[\d.]+-asr-flash|fun-asr-flash)(?!.*(filetrans|streaming|realtime))/i.test(String((vt&&vt.model)||''))}
function _vtChatAudioM(vt){return /^qwen[\w.-]*(asr|omni)/i.test(String((vt&&vt.model)||''))&&!_vtDsNativeM(vt)}/* 千问 ASR / Omni 在百炼 compatible-mode 只以 chat 音频输入形态提供，按模型名自动切路径 */
function _vtB64M(blob){return new Promise((res,rej)=>{const fr=new FileReader();fr.onload=()=>res(String(fr.result).split(',')[1]||'');fr.onerror=rej;fr.readAsDataURL(blob)})}
async function _vtViaChatM(vt,blob,mime,ext,rich){
  const b64=await _vtB64M(blob);
  let base=_vtNormBase(vt.endpoint,'https://dashscope.aliyuncs.com/compatible-mode/v1').replace(/\/audio\/transcriptions$/,'').replace(/\/chat\/completions$/,'');if(!/\/v\d+$/.test(base))base+='/v1';
  const omni=/omni/i.test(String(vt.model||''));/* v330-p：Omni 在 compatible-mode 只许流式，且要一句指令才只做转写 */
  const parts=[{type:'input_audio',input_audio:{data:'data:'+String(mime||'audio/webm').split(';')[0]+';base64,'+b64,format:ext}}];
  if(omni)parts.push({type:'text',text:rich?_VT_RICH_PROMPT_M:'把这段语音逐字转写成文字。只输出转写结果，不回答、不翻译、不加任何说明。'});/* v351-p：开着「语气声音与情绪」时让 Omni 顺带写一行【声音】【情绪】 */
  const body={model:vt.model,stream:omni,messages:[{role:'user',content:parts}]};if(omni)body.modalities=['text'];
  const ac=new AbortController();const tmr=setTimeout(()=>ac.abort(),45000);
  try{const res=await fetch(base+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+vt.apiKey},body:JSON.stringify(body),signal:ac.signal});clearTimeout(tmr);
    const raw=await res.text();if(!res.ok)throw new Error('HTTP '+res.status+'：'+raw.slice(0,120));
    if(omni){let out='';raw.split('\n').forEach(l=>{l=l.trim();if(l.indexOf('data:')!==0)return;const d=l.slice(5).trim();if(!d||d==='[DONE]')return;try{const j=JSON.parse(d),c=j&&j.choices&&j.choices[0]&&j.choices[0].delta&&j.choices[0].delta.content;if(typeof c==='string')out+=c}catch(e){}});if(out)return out.trim()}
    let j=null;try{j=JSON.parse(raw)}catch(e){return raw.trim()}
    const c=j&&j.choices&&j.choices[0]&&j.choices[0].message&&j.choices[0].message.content;
    return String(typeof c==='string'?c:(Array.isArray(c)?c.map(x=>(x&&(x.text||''))).join(''):'')).trim();
  }catch(err){clearTimeout(tmr);throw err}
}
async function _vtViaDsM(vt,blob,mime,ext){
  const b64=await _vtB64M(blob);
  let org='https://dashscope.aliyuncs.com';try{const u=new URL(String(vt.endpoint||'').trim());if(u.origin&&u.origin!=='null')org=u.origin}catch(e){}
  const body={model:vt.model,input:{messages:[{role:'user',content:[{type:'input_audio',input_audio:{data:'data:'+String(mime||'audio/webm').split(';')[0]+';base64,'+b64}}]}]},parameters:{format:ext==='mp4'?'m4a':ext}};
  const ac=new AbortController();const tmr=setTimeout(()=>ac.abort(),45000);
  try{const res=await fetch(org+'/api/v1/services/aigc/multimodal-generation/generation',{method:'POST',headers:{'Content-Type':'application/json','Authorization':'Bearer '+vt.apiKey,'X-DashScope-SSE':'disable'},body:JSON.stringify(body),signal:ac.signal});clearTimeout(tmr);
    const raw=await res.text();let j=null;try{j=JSON.parse(raw)}catch(e){}
    if(!res.ok)throw new Error('HTTP '+res.status+'：'+String((j&&(j.message||j.code))||raw).slice(0,120));
    const o=(j&&j.output)||{};let t=o.text||(o.sentence&&o.sentence.text)||(o.output&&((o.output.sentence&&o.output.sentence.text)||o.output.text))||'';
    if(!t&&Array.isArray(o.choices)&&o.choices[0]&&o.choices[0].message){const c=o.choices[0].message.content;t=Array.isArray(c)?c.map(x=>(x&&x.text)||'').join(''):String(c||'')}
    if(!t&&!j)return raw.trim();
    return String(t).trim();
  }catch(err){clearTimeout(tmr);throw err}
}
function _vtRichParseM(raw){
  var t=String(raw||''),ev=null,emo='',seen=false;
  var EVM=[[/^(laugh(?:s|ter|ing)?|chuckles?|giggles?|笑声?|大笑|轻笑|哈哈+|嘿嘿|呵呵)$/i,'笑'],[/^(cough(?:s|ing)?|咳嗽?|咳了?几声)$/i,'咳嗽'],[/^(sigh(?:s|ing)?|叹气|叹息|唉)$/i,'叹气'],[/^(cr(?:y|ies|ying)|sob(?:s|bing)?|哭腔?|哭泣|抽泣|啜泣|呜咽|哽咽)$/i,'哭腔'],[/^(clears? (?:his |her |their )?throat|清嗓子?)$/i,'清嗓'],[/^(sniff(?:s|le|les|ling)?|吸鼻子)$/i,'吸鼻子'],[/^(yawn(?:s|ing)?|打?哈欠)$/i,'打哈欠'],[/^(breath(?:s|es|ing)?|喘气?|喘息|深呼吸|呼吸声?)$/i,'喘'],[/^(silence|pause|沉默|停顿)$/i,'沉默']];
  var EMM=[[/^(happy|joy|开心|高兴|快乐|愉快|喜悦|欢快)$/i,'开心'],[/^(excited|兴奋|激动)$/i,'兴奋'],[/^(sad|upset|难过|伤心|低落|悲伤|沮丧|委屈|失落)$/i,'难过'],[/^(tired|疲惫|疲倦|累|困|倦怠)$/i,'疲惫'],[/^(fearful|nervous|anxious|worried|紧张|不安|害怕|焦虑|恐惧|担心)$/i,'紧张'],[/^(angry|annoyed|生气|愤怒|恼火|不耐烦|烦躁)$/i,'生气'],[/^(撒娇|亲昵|黏人|甜)$/i,'撒娇'],[/^(surprised|惊讶|吃惊|诧异)$/i,'惊讶'],[/^(hesitant|犹豫|不确定|迟疑)$/i,'犹豫'],[/^(disgusted|厌恶|嫌弃)$/i,'厌恶'],[/^(neutral|calm|平静|中性|淡定|平和)$/i,'平静']];
  function evOf(x){x=String(x||'').trim().replace(/[。.!！～~]+$/,'');if(!x)return '';for(var i=0;i<EVM.length;i++)if(EVM[i][0].test(x))return EVM[i][1];return ''}
  function emOf(x){x=String(x||'').trim().replace(/[。.!！～~]+$/,'');if(!x)return '';for(var i=0;i<EMM.length;i++)if(EMM[i][0].test(x))return EMM[i][1];return ''}
  var push=function(e){if(!e)return;if(!ev)ev=[];if(ev.indexOf(e)<0)ev.push(e)};
  var m=t.match(/【声音】\s*([^【\n]*?)\s*【情绪】\s*([^\n]*)/);/* ③ Omni 最后一行 */
  if(m){seen=true;if(!ev)ev=[];String(m[1]||'').split(/[、，,;；/\s]+/).forEach(function(x){if(!x||/^(无|没有|none|无明显|没听到)$/i.test(x))return;push(evOf(x))});var em=[];String(m[2]||'').split(/[、，,;；/\s]+/).forEach(function(x){var e=emOf(x);if(!e||em.indexOf(e)>=0)return;if(e==='平静'){if(!em.length)em.push(e)}else{if(em[0]==='平静')em.shift();em.push(e)}});emo=em.slice(0,2).join('、');t=t.replace(m[0],' ')}
  t=t.replace(/<\|([A-Za-z_]+)\|>/g,function(_,k){seen=true;k=k.toUpperCase();if(k==='LAUGHTER')push('笑');else if(k==='CRY')push('哭腔');else if(k==='COUGH'||k==='SNEEZE')push('咳嗽');else if(k==='BREATH')push('喘');else if(/^(HAPPY|SAD|ANGRY|FEARFUL|DISGUSTED|SURPRISED)$/.test(k)){if(!emo)emo=emOf(k)}return ' '});/* ① SenseVoice：NEUTRAL / Speech / BGM / 语种 / withitn 只当「有标签」，不记事件、不定情绪 */
  t=t.replace(/[\[（(【]\s*([^\]）)】\n]{1,16})\s*[\]）)】]/g,function(all,inner){var e=evOf(inner);if(e){seen=true;push(e);return ' '}return all});/* ② 括号里的声音；别的括号原样留 */
  t=t.replace(/[ \t]{2,}/g,' ').replace(/^\s+|\s+$/g,'');
  if(seen&&!ev)ev=[];
  return {text:t,ev:ev,emo:emo};
}
var _VT_RICH_PROMPT_M='先把这段语音逐字转写成文字：只写听到的话，不回答、不翻译、不解释。转写完另起一行，用这个固定格式写最后一行：【声音】这段录音里听到的非语言声音，从「笑、哭腔、叹气、咳嗽、清嗓、吸鼻子、打哈欠、喘」里挑实际有的，用顿号分开，都没有就写「无」【情绪】说话人此刻的情绪，从「开心、兴奋、平静、难过、疲惫、紧张、生气、撒娇、惊讶、犹豫」里挑最贴切的一到两个，用顿号分开。';
async function vtTranscribeX(blob,mime){
  const vt=await loadVT();const rich=vt.rich!==false;
  const ext=/wav/.test(mime)?'wav':(/mp4/.test(mime)?'mp4':(/ogg/.test(mime)?'ogg':'webm'));
  let raw='';
  if(_vtDsNativeM(vt))raw=await _vtViaDsM(vt,blob,mime,ext);/* 手机端 v436 */
  else if(_vtChatAudioM(vt))raw=await _vtViaChatM(vt,blob,mime,ext,rich);/* 千问系走 chat 音频输入 */
  else{
    const fd=new FormData();
    fd.append('file',blob,'voice.'+ext);
    fd.append('model',vt.model||'whisper-1');
    if(/^glm-asr/i.test(String(vt.model||'')))fd.append('stream','false');/* 手机端 v436：智谱 GLM-ASR 明说不要流式 */
    const ac=new AbortController();const tmr=setTimeout(()=>ac.abort(),30000);
    try{
      const res=await fetch(vtUrl(vt.endpoint),{method:'POST',headers:{'Authorization':'Bearer '+vt.apiKey},body:fd,signal:ac.signal});
      clearTimeout(tmr);
      const t=await res.text();
      if(!res.ok){
        let host='';try{host=new URL(vtUrl(vt.endpoint)).host}catch(e){}
        const flat=String(t).replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
        if(/Server action not found|This page could not be found/i.test(flat))throw new Error('HTTP '+res.status+(host?' @'+host:'')+'：接口地址填成了网页，请改填服务商 API 地址');
        throw new Error('HTTP '+res.status+(host?' @'+host:'')+'：'+flat.slice(0,80));
      }
      try{const j=JSON.parse(t);raw=j.text||(j.data&&j.data.text)||''}catch(e){raw=t.trim()}
    }catch(err){clearTimeout(tmr);throw err}
  }
  const r=_vtRichParseM(raw);if(!rich){r.ev=null;r.emo=''}return r;
}


/* ───────────────────────── ib_engine_raw.js (patched) ───────────────────────── */
/*IBCALL-PURE-BEGIN*/
/* ── 纯函数区（重采样 / WAV 封装 / 朗读净化 / 分句 / VAD 推进），可脱离 DOM 单测 ── */
function _ibcResample(f32,srcRate,dstRate){
  var n,i;
  if(srcRate===dstRate){n=f32.length;var o0=new Int16Array(n);for(i=0;i<n;i++){var v0=Math.max(-1,Math.min(1,f32[i]));o0[i]=v0<0?v0*0x8000:v0*0x7FFF}return o0}
  n=Math.max(1,Math.round(f32.length*dstRate/srcRate));
  var o=new Int16Array(n);var step=(f32.length-1)/Math.max(1,n-1);
  for(i=0;i<n;i++){var p=i*step;var i0=Math.floor(p);var i1=Math.min(f32.length-1,i0+1);var t=p-i0;
    var v=f32[i0]*(1-t)+f32[i1]*t;v=Math.max(-1,Math.min(1,v));o[i]=v<0?v*0x8000:v*0x7FFF}
  return o;
}
function _ibcWavEncode(chunks,rate){
  var n=0,i,j;for(i=0;i<chunks.length;i++)n+=chunks[i].length;
  var buf=new ArrayBuffer(44+n*2);var dv=new DataView(buf);
  function ws(off,s){for(var k=0;k<s.length;k++)dv.setUint8(off+k,s.charCodeAt(k))}
  ws(0,'RIFF');dv.setUint32(4,36+n*2,true);ws(8,'WAVE');ws(12,'fmt ');
  dv.setUint32(16,16,true);dv.setUint16(20,1,true);dv.setUint16(22,1,true);
  dv.setUint32(24,rate,true);dv.setUint32(28,rate*2,true);dv.setUint16(32,2,true);dv.setUint16(34,16,true);
  ws(36,'data');dv.setUint32(40,n*2,true);
  var off=44;for(i=0;i<chunks.length;i++){var c=chunks[i];for(j=0;j<c.length;j++){dv.setInt16(off,c[j],true);off+=2}}
  return buf;
}
function _ibcSpeechSan(s){
  s=String(s||'');
  try{var _tq=s.match(/^\s*【语气[:：]\s*([^】]{1,6})】\s*/);if(_tq){window._ibToneHint=_tq[1].trim();s=s.slice(_tq[0].length)}}catch(e){}/* 语气标记只给合成端：念前剥掉、系统语音不念 */
  var F='(?:(?:ws|mem|cal|ib|bt|am|make|beyond|mcp|tool|file|fs)_[a-z0-9_]*|tool|run|think|thinking|mcp|ibvoice|find|replace)';
  s=s.replace(new RegExp('<('+F+')\\b[^>]*>[\\s\\S]*?<\\/\\1\\s*>','gi'),' ');
  s=s.replace(new RegExp('<'+F+'\\b[^>]*\\/>','gi'),' ');/* 只吃自闭合；未闭合的开标签交给下一步截断，流式中途不念出指令正文 */
  var m=s.search(new RegExp('<'+F+'(?![a-z0-9_])','i'));if(m>=0)s=s.slice(0,m);
  s=s.replace(/<\/?[a-z][a-z0-9_:.-]*\b[^>]*\/?>/gi,' ');/* 未知标签只去标记，正文保留 */
  s=s.replace(/```[\s\S]*?```/g,' ');
  var f=s.indexOf('```');if(f>=0)s=s.slice(0,f);
  return s;
}
function _ibcCleanSent(s){
  s=String(s||'');
  s=s.replace(/<ibvoice\b[^>]*>[\s\S]*?<\/ibvoice\s*>/gi,' ').replace(/<\/?ibvoice[^>]*\/?>/gi,' ');/* 手机端：#2 通话中不该出现语音条标签，出现也不朗读原文 */
  s=s.replace(/<\/?[a-z][a-z0-9_:.-]*\b[^>]*\/?>/gi,' ');
  s=s.replace(/\[([^\]]{1,60})\]\([^)]*\)/g,'$1');
  s=s.replace(/https?:\/\/\S+/g,'（链接）');
  s=s.replace(/[*_`~#>|]+/g,'');
  s=s.replace(/[\u{1F000}-\u{1FAFF}]/gu,'');
  s=s.replace(/[\u2190-\u21FF\u2460-\u25FF\u2700-\u27BF\u2B00-\u2BFF\uFE0F]/g,'');
  s=s.replace(/\s+/g,' ').trim();
  return s;
}
function _ibcSplit(sn,from,fin){
  var out=[],i=from,last=from;
  var B='。！？!?…\n',S='；;';
  var CL='。！？!?…”」』〉》）)\u0027"~\n';
  for(;i<sn.length;i++){
    var c=sn.charAt(i);
    if(B.indexOf(c)>=0||S.indexOf(c)>=0){
      var j=i+1;while(j<sn.length&&CL.indexOf(sn.charAt(j))>=0)j++;
      var seg=sn.slice(last,j);
      if(seg.trim().length>=2)out.push(seg);
      last=j;i=j-1;
      continue;
    }
    if(i-last>=88){
      var k=i;while(k>last+20&&'，,、 \u3000'.indexOf(sn.charAt(k))<0)k--;
      if(k>last+20){var sg=sn.slice(last,k+1);if(sg.trim().length>=2)out.push(sg);last=k+1;i=k}
    }
  }
  if(fin){var tail=sn.slice(last);if(tail.trim().length>=1){out.push(tail);last=sn.length}}
  return{sents:out,next:last};
}
function _ibcVadStep(st,rms,ms){
  
  if(!st.cal){st.calN=(st.calN||0)+1;st.noise=(st.noise||0.006)*0.9+rms*0.1;if(st.calN>=16){st.cal=true;st.noise=Math.max(0.002,st.noise)}return ''}
  if(rms<Math.max(st.noise*1.5,0.004))st.noise=st.noise*0.995+rms*0.005;
  var thS=Math.max(st.noise*3.2,0.012),thK=Math.max(st.noise*2.0,0.008);
  if(!st.voiced){
    if(rms>thS){st.voiced=true;st.voMs=ms;st.siMs=0;return 'start'}
    return '';
  }
  if(rms>thK){st.voMs+=ms;st.siMs=0}else st.siMs+=ms;
  if(st.siMs>=700||st.voMs+st.siMs>=45000){
    var ok=st.voMs>=320;st.voiced=false;st.voMs=0;st.siMs=0;return ok?'end':'drop';
  }
  return '';
}
function _ibcHexToBuf(h){
  h=String(h||'').replace(/\s+/g,'');
  if(!h||h.length%2)return null;
  if(!/^[0-9a-fA-F]+$/.test(h))return null;
  var n=h.length/2,u=new Uint8Array(n);
  for(var i=0;i<n;i++)u[i]=parseInt(h.substr(i*2,2),16);
  return u.buffer;
}
/*IBCALL-PURE-END*/
const IBCALL=(function(){
var _ibcMicFail='';
'use strict';
const SR=16000;
const UI={};
let built=false,isOpen=false;
let cfg=null,threadId='',myKey='';
let stream=null,ctx=null,srcNode=null,anaMic=null,proc=null,muteGain=null,outGain=null,anaOut=null;
let state='idle',muted=false;
let t0=0,timerIv=0,turns=0,raf=0,wl=null;
let cloudDead=false,sysDead=false,asrOff=false;
let ring=[],ringSamples=0,utterStart=-1;
const RING_MAX=SR*60;
let vad={cal:false,calN:0,noise:0.006,voiced:false,voMs:0,siMs:0};
let bargeMs=0;
let q=[],speaking=false,curSrc=null;
let curRaw='',cur=0,dropStream=false,turnBusy=false,lastSaid='',lastTurnT=0;
let rawCur=0,langMode='',_confSig='';/* v138-c：③外语解析游标 / ④确认条签名 */
let speakGen=0,ttsAc=null,_min9=false,_pill=null,_pillT=null;/* 手机端：#4 悬浮窗最小化态 *//* 打断代际号：作废迟到的云端音频 */
let accCol='#72a8d8';
let avLvl=0,avPh=0;/* v174：③头像后声波：电平与相位 */
let hbLastUser=0,hbLastAi=0,hbCount=0,hbBusy=false,hbGen=0,hbJit=-1,hbJitKey=0;/* v174：①hbJit＝这一次心跳在间隔之上再多等的随机秒数（0～90% 间隔，静默计时起点变了就重掷） *//* v174：①通话心跳：最近一次你开口 / TA 说完的时刻、连续心跳句数、在途生成代际号 */

const CSS=''

+'#ibcall{position:fixed;inset:0;z-index:4300;display:flex;flex-direction:column;align-items:center;'
+'padding:calc(14px + var(--sat,0px)) calc(22px + var(--sar,0px)) calc(18px + var(--sab,0px)) calc(22px + var(--sal,0px));overflow:hidden;touch-action:manipulation;'
+'color:#e9effc;background:linear-gradient(178deg,#131c31 0%,#0d1426 46%,#080d1b 100%)}'
+'body:not(.theme-infernal) #ibcall{color:#122644;background:linear-gradient(180deg,#aecae6 0%,#c5d9ee 34%,#dee9f6 66%,#f3f7fc 100%)}'
+'#ibcall[hidden]{display:none}'
+'#ibcall:not(.mini){will-change:opacity;isolation:isolate}'
+'body.ibcall-full #cv-msgs>*{visibility:hidden}'/* 手机端：全屏通话期间底下聊天列表只排版不绘制（收成小条时恢复），流式落字不再逐字重绘被盖住的列表 */
+'#ibcall::before{content:"";position:absolute;inset:-10%;pointer-events:none;z-index:0;'
+'background:radial-gradient(46% 34% at 22% 24%,rgba(120,170,226,0.26),transparent 72%),radial-gradient(40% 30% at 78% 58%,rgba(96,140,204,0.2),transparent 72%),radial-gradient(34% 26% at 52% 86%,rgba(140,178,224,0.14),transparent 72%)}'
+'body:not(.theme-infernal) #ibcall::before{background:'
+'radial-gradient(52% 18% at 18% 20%,rgba(255,255,255,0.95),rgba(255,255,255,0) 72%),'
+'radial-gradient(40% 14% at 44% 14%,rgba(255,255,255,0.85),rgba(255,255,255,0) 70%),'
+'radial-gradient(58% 20% at 82% 30%,rgba(255,255,255,0.8),rgba(255,255,255,0) 74%),'
+'radial-gradient(46% 15% at 64% 44%,rgba(255,255,255,0.55),rgba(255,255,255,0) 70%),'
+'radial-gradient(70% 22% at 30% 58%,rgba(255,255,255,0.4),rgba(255,255,255,0) 74%)}'
+'#ibcall::after{content:"";position:absolute;inset:-12%;pointer-events:none;z-index:0;'
+'background:radial-gradient(54% 40% at 70% 20%,rgba(150,140,220,0.13),transparent 74%),radial-gradient(48% 36% at 26% 74%,rgba(90,150,210,0.15),transparent 74%)}'
+'body:not(.theme-infernal) #ibcall::after{background:'
+'radial-gradient(120% 34% at 50% 100%,rgba(255,255,255,0.85),rgba(255,255,255,0) 78%),'
+'radial-gradient(60% 30% at 84% 74%,rgba(194,213,236,0.49),rgba(194,213,236,0) 72%),'
+'linear-gradient(180deg,rgba(155,186,222,0.26) 0%,rgba(155,186,222,0) 40%)}'/* 手机端 #1：霁光与高空青同步回调半档 *//* 手机端 #2a：地平霁光＋高空一层青，撑开纵深 */
+'#ibcall>*{position:relative;z-index:1}'
+'#ibcall .ibc-top{width:100%;display:flex;flex-direction:column;align-items:center;flex:none}'
+'#ibcall .ibc-timer{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI","PingFang SC","Noto Sans SC",sans-serif;font-weight:500;font-size:0.92rem;letter-spacing:0.03em;opacity:0.8;font-variant-numeric:tabular-nums;margin-top:9px}'/* 手机端：①系统无衬线、等宽数字 *//* 手机端 #1：字体改聊天窗口计时同族等宽栈（--monoP）、字距收窄；位置移到昵称与状态词之间 */
+'#ibcall .ibc-mid{flex:1;width:100%;display:flex;flex-direction:column;align-items:center;min-height:0;padding-top:clamp(2px,3.2vh,30px);gap:8px}'
+'#ibcall .ibc-avaw{flex:none;position:relative;display:flex;align-items:center;justify-content:center;padding:12px}'
+'#ibcall .ibc-ava{position:relative;z-index:1;width:124px;height:124px;border-radius:50%;display:flex;align-items:center;justify-content:center;'
+'font-family:var(--serif);font-size:2.4rem;background:linear-gradient(160deg,rgba(255,255,255,0.16),rgba(255,255,255,0.04));'
+'border:1px solid rgba(255,255,255,0.28);box-shadow:inset 0 1px 0 rgba(255,255,255,0.4),inset 0 -6px 14px rgba(255,255,255,0.06),0 12px 36px rgba(0,0,0,0.32);flex:none}'
+'body:not(.theme-infernal) #ibcall .ibc-ava{background:linear-gradient(160deg,rgba(255,255,255,0.92),rgba(255,255,255,0.5));border-color:#fff;box-shadow:inset 0 1px 0 #fff,inset 0 -6px 14px rgba(120,160,210,0.12),0 12px 30px rgba(70,110,170,0.3)}'
+'#ibcall .ibc-ava img{width:100%;height:100%;border-radius:50%;object-fit:cover}'
+'#ibcall .ibc-ava::before{content:"";position:absolute;inset:-10px;border-radius:50%;border:1px solid currentColor;opacity:0;pointer-events:none}'

+'#ibcall[data-state="think"] .ibc-ava::before{opacity:0.45;animation:ibcSpin 1.6s linear infinite;border-color:transparent;border-top-color:currentColor}'

+'#ibcall .ibc-breath{position:absolute;inset:-12px;border-radius:50%;pointer-events:none;z-index:0;'
+'background:radial-gradient(circle,rgba(255,255,255,0.72) 0%,rgba(172,198,232,0.38) 44%,rgba(158,186,222,0) 70%);'
+'animation:ibcHalo 3.8s ease-in-out infinite;will-change:transform,opacity}'
+'body.theme-infernal #ibcall .ibc-breath{background:radial-gradient(circle,rgba(208,226,252,0.4) 0%,rgba(122,168,226,0.3) 46%,rgba(96,140,204,0) 70%)}'
+'#ibcall[data-state="speak"] .ibc-breath{animation-duration:2.5s;--ho:0.88}'
+'@keyframes ibcHalo{0%,100%{transform:scale(0.985);opacity:0.4}50%{transform:scale(1.05);opacity:var(--ho,0.68)}}'

+'#ibcall .ibc-avwave{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:520px;max-width:100vw;height:150px;pointer-events:none;z-index:0;display:block}'
+'@keyframes ibcSpin{to{transform:rotate(360deg)}}'
+'@media (prefers-reduced-motion:reduce){#ibcall .ibc-ava,#ibcall .ibc-ava::before,#ibcall .ibc-breath{animation:none!important;transition:none!important}#ibcall .ibc-breath{opacity:0.35}}'/* 手机端 #3：清单随光效改组更新 */
+'#ibcall .ibc-name{font-family:var(--serif);font-weight:600;font-size:1.62rem;letter-spacing:0.05em;margin-top:-2px;'
+'text-shadow:0 1px 0 rgba(255,255,255,0.08),0 2px 6px rgba(0,0,0,0.55),0 0 14px rgba(var(--glow),0.24)}'/* #4 社交圈名片同族衬线＋站内字效（ph-cn 同配方放大） */
+'body:not(.theme-infernal) #ibcall .ibc-name{color:#4f6a93;text-shadow:0 1px 0 rgba(255,255,255,0.92),0 2px 5px rgba(120,152,200,0.3),0 4px 10px rgba(120,152,200,0.16)}'/* 手机端：明亮模式昵称改低饱和蓝灰，描影只留白高光与淡蓝柔影，不再压黑 */
+'body:not(.theme-infernal) #ibcall{color:#4b6690}body:not(.theme-infernal) #ibcall .ibc-timer{color:#6c84aa;opacity:0.92}body:not(.theme-infernal) #ibcall .ibc-en{color:#7b91b5;opacity:0.88}body:not(.theme-infernal) #ibcall .ibc-sub{color:#6d84a8}'/* 手机端：明亮模式基色 / 计时 / 状态词 / 提示行统一降到蓝灰 */
+'body:not(.theme-infernal) #ibcall .ibc-ly{color:#6b82a8;opacity:0.62}body:not(.theme-infernal) #ibcall .ibc-ly.cur{color:#3f5b87;opacity:1}'/* 手机端：歌词区 TA 的句子：平句蓝灰、当前句低饱和藏青，不再是墨黑 */
+'#ibcall .ibc-en{font-family:-apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI","PingFang SC","Noto Sans SC",sans-serif;font-style:normal;font-weight:400;font-size:0.8rem;letter-spacing:0.16em;opacity:0.55;margin:0 0 2px;min-height:1.2em;text-align:center}'/* 手机端：①状态词改无衬线正体 *//* 手机端 #1：状态词换衬线斜体、0.4em 大字距收到 0.13em *//* 手机端 #2b：字号 0.64→0.8rem、整行下移约 10px */
+'#ibcall .ibc-wavew{flex:none;width:min(100%,440px);height:52px;padding:0 10px;margin-top:12px}'/* 手机端 #2b：随状态行同步下移 */
+'#ibcall .ibc-wavew canvas{display:block;width:100%;height:100%}'
+'#ibcall .ibc-lyr{flex:1 1 auto;min-height:120px;width:min(100%,540px);margin-top:6px;overflow-y:auto;scrollbar-width:none;-ms-overflow-style:none;overscroll-behavior:contain;contain:layout paint;'
+'display:flex;flex-direction:column;align-items:center;gap:11px;padding:16px;text-align:center;'
+'-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 26px,#000 calc(100% - 26px),transparent 100%);mask-image:linear-gradient(180deg,transparent 0,#000 26px,#000 calc(100% - 26px),transparent 100%)}'
+'#ibcall .ibc-lyr::before,#ibcall .ibc-lyr::after{content:"";flex:none;margin:auto}'/* 句少时垂直居中；一旦溢出 margin:auto 自动压 0，退化为普通滚动、顶部内容仍可达 */
+'#ibcall .ibc-lyr::-webkit-scrollbar{display:none}'
+'#ibcall .ibc-ly{flex:none;max-width:100%;font-family:"Noto Sans SC","PingFang SC",-apple-system,BlinkMacSystemFont,sans-serif;font-size:0.95rem;letter-spacing:0.01em;line-height:1.6;opacity:0.4;word-break:break-word;transition:opacity 0.45s,color 0.45s}'
+'#ibcall .ibc-ly.cur{opacity:1;font-size:1.06rem;text-shadow:0 2px 16px rgba(0,0,0,0.28)}'
+'#ibcall .ibc-ly .ibc-ly-sub{display:block;font-size:inherit;line-height:inherit;letter-spacing:inherit;opacity:1;margin-top:3px}'
+'body:not(.theme-infernal) #ibcall .ibc-ly.cur{text-shadow:0 2px 12px rgba(255,255,255,0.65)}'
+'#ibcall .ibc-ly.me{font-family:"Noto Sans SC",sans-serif;font-size:0.84rem;letter-spacing:0.02em;opacity:0.6;color:#7fb2e4}'
+'body:not(.theme-infernal) #ibcall .ibc-ly.me{color:#6f93c2}'/* 手机端：我方句子同步降一档 */
+'#ibcall .ibc-ly.me.cur{opacity:0.95;font-size:0.9rem;color:#a6ccf2;text-shadow:none}'
+'body:not(.theme-infernal) #ibcall .ibc-ly.me.cur{color:#4577b3}'/* 手机端 #2：当前句＝明亮主题 acc 本色 */
+'#ibcall .ibc-flex{display:none}'
+'#ibcall .ibc-sub{flex:none;width:min(100%,500px);min-height:1.3em;font-size:0.76rem;line-height:1.7;opacity:0.55;text-align:center;padding:0 6px}'
+'#ibcall .ibc-btns{flex:none;display:flex;align-items:flex-end;justify-content:center;gap:26px;width:100%;padding:8px 0 22px}'
+'#ibcall .ibc-bw{position:relative}'
+'#ibcall .ibc-b{width:58px;height:58px;border-radius:50%;cursor:pointer;display:flex;align-items:center;justify-content:center;color:inherit;'
+'border:1px solid rgba(255,255,255,0.24);background:linear-gradient(168deg,rgba(255,255,255,0.16),rgba(255,255,255,0.05));'
+'backdrop-filter:blur(14px) saturate(1.45);-webkit-backdrop-filter:blur(14px) saturate(1.45);'
+'box-shadow:inset 0 1px 0 rgba(255,255,255,0.3),0 10px 26px rgba(0,0,0,0.3);-webkit-tap-highlight-color:transparent;transition:transform 0.16s,background 0.3s,box-shadow 0.3s}'
+'body:not(.theme-infernal) #ibcall .ibc-b{background:linear-gradient(168deg,rgba(255,255,255,0.8),rgba(255,255,255,0.48));border-color:#fff;box-shadow:inset 0 1px 0 #fff,0 8px 20px rgba(88,124,178,0.2)}'
+'#ibcall .ibc-b:active{transform:scale(0.92)}'
+'#ibcall .ibc-b svg{width:25px;height:25px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}'
+'#ibcall .ibc-b.on{background:rgba(226,96,92,0.26);border-color:rgba(230,120,116,0.7);color:#ffd9d7}'
+'body:not(.theme-infernal) #ibcall .ibc-b.on{background:rgba(226,84,84,0.2);border-color:rgba(216,90,90,0.75);color:#b0413d}'
+'#ibcall .ibc-b.end{width:64px;height:64px;color:#f2f7ff;border-color:rgba(158,186,224,0.55);'
+'background:linear-gradient(168deg,#6d84a8,#55698b);'
+'box-shadow:inset 0 1px 0 rgba(255,255,255,0.35),0 10px 26px rgba(0,0,0,0.32),0 0 18px rgba(114,150,200,0.2)}'
+'body:not(.theme-infernal) #ibcall .ibc-b.end{color:#fff;border-color:rgba(255,255,255,0.75);background:linear-gradient(168deg,#93abcd,#7a93b8);box-shadow:inset 0 1px 0 rgba(255,255,255,0.55),0 10px 24px rgba(88,124,178,0.34)}'
+'#ibcall .ibc-b.end svg{width:29px;height:29px;fill:currentColor;stroke:none}'
+'#ibcall .ibc-b.intr{width:46px;height:46px;opacity:0.35;pointer-events:none}'/* 手机端 #2f：打断降为小钮（46px 仍够指尖），排位挪到静音与挂断之间 */
+'#ibcall .ibc-b.intr svg{width:19px;height:19px}'
+'#ibcall[data-state="speak"] .ibc-b.intr,#ibcall[data-state="think"] .ibc-b.intr{opacity:1;pointer-events:auto}#ibcall.nobarge .ibc-bw:has(#ibc-intr){display:none}#ibcall.nobarge .ibc-btns{gap:34px}'
+'#ibcall .ibc-blab{position:absolute;bottom:-19px;left:50%;transform:translateX(-50%);font-size:0.66rem;letter-spacing:0.1em;opacity:0.6;white-space:nowrap}'
+'#ibcall .ibc-type{flex:none;width:min(100%,460px);display:flex;gap:8px;padding:4px 0 2px}'
+'#ibcall .ibc-type[hidden]{display:none}'
+'#ibcall .ibc-type input{flex:1;min-width:0;border-radius:999px;border:1px solid rgba(255,255,255,0.22);background:rgba(255,255,255,0.09);color:inherit;padding:10px 16px;font-size:0.95rem;outline:none;'
+'backdrop-filter:blur(12px) saturate(1.4);-webkit-backdrop-filter:blur(12px) saturate(1.4);box-shadow:inset 0 1px 0 rgba(255,255,255,0.24)}'
+'body:not(.theme-infernal) #ibcall .ibc-type input{background:rgba(255,255,255,0.7);border-color:rgba(120,160,210,0.5)}'
+'#ibcall .ibc-type button{flex:none;border-radius:999px;border:1px solid rgba(255,255,255,0.26);background:linear-gradient(168deg,rgba(255,255,255,0.2),rgba(255,255,255,0.08));color:inherit;padding:0 18px;font-size:0.9rem;'
+'backdrop-filter:blur(12px) saturate(1.4);-webkit-backdrop-filter:blur(12px) saturate(1.4);box-shadow:inset 0 1px 0 rgba(255,255,255,0.28)}'
+'body:not(.theme-infernal) #ibcall .ibc-type button{background:rgba(255,255,255,0.75);border-color:rgba(120,160,210,0.55)}'
+'#ibcall .ibc-conf{flex:none;width:min(100%,460px);max-height:118px;overflow:auto;display:flex;flex-direction:column;gap:6px;padding:2px 0}'
+'#ibcall .ibc-conf[hidden]{display:none}'
+'#ibcall .ibc-conf-row{display:flex;align-items:center;gap:8px;border:1px solid rgba(255,255,255,0.18);background:rgba(255,255,255,0.08);border-radius:14px;padding:7px 10px;font-size:0.78rem;'
+'backdrop-filter:blur(12px) saturate(1.4);-webkit-backdrop-filter:blur(12px) saturate(1.4);box-shadow:inset 0 1px 0 rgba(255,255,255,0.2)}'
+'body:not(.theme-infernal) #ibcall .ibc-conf-row{background:rgba(255,255,255,0.62);border-color:rgba(120,160,210,0.5)}'
+'#ibcall .ibc-conf-t{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;opacity:0.9}'
+'#ibcall .ibc-cb{flex:none;border-radius:10px;border:1px solid rgba(255,255,255,0.32);background:rgba(255,255,255,0.14);color:inherit;padding:5px 11px;font-size:0.76rem}'
+'#ibcall .ibc-cb.ok{background:rgba(114,168,216,0.3);border-color:rgba(114,168,216,0.7)}'
+'body:not(.theme-infernal) #ibcall .ibc-cb{background:rgba(255,255,255,0.8);border-color:rgba(120,160,210,0.55)}'
+'#ibcall .ibc-conf-row.pay{opacity:0.85}';/* v138-c：②④样式 */

const MIC_ON='<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>';
const MIC_OFF='<svg viewBox="0 0 24 24"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/></svg>';

function ensureUI(){
  if(built)return;built=true;
  try{
    const st=document.createElement('style');st.id='ibcall-style';st.textContent=CSS;document.head.appendChild(st);
    const d=document.createElement('div');d.id='ibcall';d.hidden=true;
    d.innerHTML=''
      +'<div class="ibc-top"></div>'/* 手机端 #1：计时迁出顶栏 */
      +'<div class="ibc-mid">'
      +'<div class="ibc-en" id="ibc-en"></div><div class="ibc-avaw"><i class="ibc-breath" aria-hidden="true"></i><canvas class="ibc-avwave" id="ibc-avwave" aria-hidden="true"></canvas><div class="ibc-ava" id="ibc-ava"><span id="ibc-ava-t"></span><img id="ibc-ava-i" alt="" style="display:none"></div></div>'/* 手机端 #3：光效层收敛为呼吸盘＋三波纹 *//* 手机端 #2c：光效层置于头像下方 */
      +'<div class="ibc-name" id="ibc-name"></div><div class="ibc-timer" id="ibc-timer">0:00</div>'/* 手机端 #1：昵称 → 计时 → 状态词 *//* 手机端：#4 英文状态行 */
      +'<div class="ibc-wavew"><canvas id="ibc-wave" aria-hidden="true"></canvas></div>'
      +'<div class="ibc-lyr" id="ibc-lyr" aria-live="polite"></div><div class="ibc-sub" id="ibc-sub"></div><i class="ibc-flex" aria-hidden="true"></i>'/* 手机端：#2 歌词流；手机端：#4 压矮＋弹性垫底 */
      +'</div>'
      +'<div class="ibc-dm" id="ibc-dm"><div class="ibc-gl" id="ibc-gl"></div><div class="ibc-dmw" id="ibc-dmw"></div></div>'/* 手机端：视频模式弹幕区（非视频态由 CSS 隐藏） */
      +'<div class="ibc-conf" id="ibc-conf" hidden></div>'
      +'<div class="ibc-type" id="ibc-type" hidden><input id="ibc-type-in" type="text" maxlength="500" placeholder="Type something or not..." autocomplete="off"><button type="button" id="ibc-type-send">Send</button></div>'
      +'<div class="ibc-btns">'
      +'<div class="ibc-bw"><button class="ibc-b" id="ibc-kb" aria-label="打字"><svg viewBox="0 0 24 24"><rect x="3" y="7" width="18" height="11" rx="2.4"/><path d="M6.2 10.4h.01M9.4 10.4h.01M12.6 10.4h.01M15.8 10.4h.01M6.2 13.2h.01M9.4 13.2h.01M12.6 13.2h.01M15.8 13.2h.01M8 15.8h8"/></svg></button><span class="ibc-blab">打字</span></div>'
      +'<div class="ibc-bw"><button class="ibc-b end" id="ibc-end" aria-label="挂断"><svg viewBox="0 0 24 24"><path d="M3.6 14.9c-1.1-1.1-1-2.9.2-3.9C6.5 8.8 9.3 7.8 12 7.8s5.5 1 8.2 3.2c1.2 1 1.3 2.8.2 3.9l-1.3 1.3c-.9.9-2.3 1-3.3.3l-1.6-1.2c-.6-.4-.9-1.1-.9-1.8v-1c-.4-.1-.8-.1-1.3-.1s-.9 0-1.3.1v1c0 .7-.3 1.4-.9 1.8l-1.6 1.2c-1 .7-2.4.6-3.3-.3z"/></svg></button><span class="ibc-blab">挂断</span></div>'/* 手机端 #2：挂断挪到打字与静音之间 */
      +'<div class="ibc-bw"><button class="ibc-b" id="ibc-mute" aria-label="静音">'+MIC_ON+'</button><span class="ibc-blab">静音</span></div>'
      +'<div class="ibc-bw"><button class="ibc-b intr" id="ibc-intr" aria-label="打断"><svg viewBox="0 0 24 24"><rect x="6.8" y="6.8" width="10.4" height="10.4" rx="2"/></svg></button><span class="ibc-blab">打断</span></div>'/* 手机端 #2：打断收尾第四位 */
      +'</div>'
      +'<video class="ibc-cam" id="ibc-cam" autoplay playsinline muted></video>'/* 手机端：本机摄像头铺底，muted 防回授 */
      +'<div class="ibc-doo" id="ibc-doo"></div>'/* 手机端：AI 装饰贴纸层 */
      +'<div class="ibc-vt" id="ibc-vt"><button type="button" class="ibc-vb" id="ibc-shot" aria-label="夹带画面：随下一句发给 TA"><svg viewBox="0 0 24 24"><path d="M4 8.2c0-1 .8-1.8 1.8-1.8h1.7l1.3-1.9h6.4l1.3 1.9h1.7c1 0 1.8.8 1.8 1.8v8.6c0 1-.8 1.8-1.8 1.8H5.8c-1 0-1.8-.8-1.8-1.8z"/><circle cx="12" cy="12.4" r="3.4"/></svg></button><div class="ibc-shotc" id="ibc-shotc" hidden><img id="ibc-shotc-img" alt=""><button type="button" class="sc-x" id="ibc-shotc-x" aria-label="取消夹带">×</button></div><button type="button" class="ibc-vb" id="ibc-flip" aria-label="翻转镜头"><svg viewBox="0 0 24 24"><path d="M4.8 9.5A7.6 7.6 0 0 1 19 11M19.2 14.5A7.6 7.6 0 0 1 5 13"/><path d="M19 6.8V11h-4.2M5 17.2V13h4.2"/></svg></button><button type="button" class="ibc-vgc" id="ibc-vgc" hidden>🎁<b id="ibc-vgn">0</b></button></div>'
      +'<div class="ibc-vgp" id="ibc-vgp" hidden><div class="vgp-t">本次礼物</div><div id="ibc-vgl"></div></div>'/* 手机端：礼物统计下拉 */
      +'<button type="button" class="ibc-minb" id="ibc-min" aria-label="缩小成悬浮窗" title="缩小成悬浮窗，通话不断"><svg viewBox="0 0 24 24"><path d="M6 10l6 6 6-6"/></svg></button>';
    var _ibcH9=(document.getElementById('float-ibcall-host')||document.body);_ibcH9.appendChild(d);try{_ibcInstallHostStyle();_ibcInjectGear(d)}catch(e){}
    
    try{
      var st2=document.createElement('style');st2.id='ibcall-style-v150';st2.textContent='#ibcall .ibc-minb{position:absolute;right:calc(14px + var(--sar,0px));top:calc(10px + var(--sat,0px));z-index:6;width:44px;height:44px;border-radius:15px;touch-action:manipulation;-webkit-tap-highlight-color:transparent;border:1px solid rgba(255,255,255,0.22);background:rgba(255,255,255,0.10);color:inherit;display:flex;align-items:center;justify-content:center;cursor:pointer;padding:0;backdrop-filter:blur(10px) saturate(1.4);-webkit-backdrop-filter:blur(10px) saturate(1.4);box-shadow:inset 0 1px 0 rgba(255,255,255,0.25)}body:not(.theme-infernal) #ibcall .ibc-minb{border-color:rgba(255,255,255,0.85);background:rgba(255,255,255,0.55);box-shadow:inset 0 1px 0 #fff}#ibcall .ibc-minb::before{content:"";position:absolute;inset:-10px;border-radius:26px}#ibcall .ibc-minb svg{width:19px;height:19px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;pointer-events:none}#ibcall .ibc-minb:active{transform:scale(0.94)}#ibcall.mini{visibility:hidden;pointer-events:none}#ibcall-pill{position:fixed;z-index:4700;top:calc(64px + var(--sat,0px));right:12px;display:flex;align-items:center;gap:10px;padding:9px 15px 9px 9px;border-radius:999px;border:1px solid rgba(255,255,255,0.65);background:linear-gradient(150deg,rgba(255,255,255,0.9),rgba(238,246,255,0.6));color:#122644;box-shadow:0 14px 34px rgba(20,35,70,0.26),inset 0 1px 0 #fff,inset 0 -10px 18px rgba(140,170,220,0.14);backdrop-filter:blur(22px) saturate(1.55);-webkit-backdrop-filter:blur(22px) saturate(1.55);cursor:pointer;user-select:none;-webkit-user-select:none;touch-action:none}body.theme-infernal #ibcall-pill{background:linear-gradient(150deg,rgba(52,70,108,0.5),rgba(18,28,52,0.32));color:#eef3fd;border-color:rgba(255,255,255,0.34);box-shadow:0 14px 34px rgba(0,0,0,0.42),inset 0 1px 0 rgba(255,255,255,0.32),inset 0 -10px 18px rgba(110,150,215,0.14);backdrop-filter:blur(26px) saturate(1.75);-webkit-backdrop-filter:blur(26px) saturate(1.75)}#ibcall-pill[hidden]{display:none}#ibcall-pill .pl-ava{position:relative;width:42px;height:42px;border-radius:50%;background:rgba(120,150,200,0.25);border:1px solid rgba(255,255,255,0.65);display:flex;align-items:center;justify-content:center;font-size:1rem;overflow:hidden;flex:none}#ibcall-pill .pl-ava img{width:100%;height:100%;object-fit:cover;display:none}#ibcall-pill .pl-nm{max-width:124px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:0.92rem;font-weight:600;letter-spacing:0.02em}#ibcall-pill .pl-t{font-family:"IBM Plex Mono",monospace;font-size:0.95rem;letter-spacing:0.06em;font-variant-numeric:tabular-nums}#ibcall-pill .pl-dot{width:8px;height:8px;border-radius:50%;background:#6fae7d;flex:none;animation:ibcPd 1.6s ease-in-out infinite}#ibcall-pill[data-st=speak] .pl-dot{background:#72a8d8}#ibcall-pill[data-st=think] .pl-dot{background:#d8b06a}#ibcall-pill[data-st=rec] .pl-dot,#ibcall-pill[data-st=asr] .pl-dot{background:#d88a8a}@keyframes ibcPd{0%,100%{opacity:0.45;transform:scale(0.85)}50%{opacity:1;transform:scale(1)}}@media (prefers-reduced-motion:reduce){#ibcall-pill .pl-dot{animation:none}}';document.head.appendChild(st2);
      _pill=document.createElement('div');_pill.id='ibcall-pill';_pill.hidden=true;_pill.setAttribute('role','button');_pill.setAttribute('aria-label','回到通话');_pill.title='点一下回到通话，按住可拖动';
      _pill.innerHTML='<span class="pl-ava"><span id="ibcp-t"></span><img id="ibcp-i" alt=""></span><span class="pl-nm" id="ibcp-n"></span><span class="pl-t" id="ibcp-t2">0:00</span><span class="pl-dot"></span>';/* 手机端：#3 胶囊补昵称 */
      (document.getElementById('float-ibcall-host')||document.body).appendChild(_pill);_pillT=_pill.querySelector('#ibcp-t2');
      var _pd=null;
      _pill.addEventListener('pointerdown',function(ev){_pd={x:ev.clientX,y:ev.clientY,l:_pill.offsetLeft,t:_pill.offsetTop,mv:false};try{_pill.setPointerCapture(ev.pointerId)}catch(e){}});
      _pill.addEventListener('pointermove',function(ev){if(!_pd)return;var dx=ev.clientX-_pd.x,dy=ev.clientY-_pd.y;if(!_pd.mv&&dx*dx+dy*dy<49)return;_pd.mv=true;var L=Math.max(6,Math.min(window.innerWidth-_pill.offsetWidth-6,_pd.l+dx)),T=Math.max(6,Math.min(window.innerHeight-_pill.offsetHeight-6,_pd.t+dy));_pill.style.left=L+'px';_pill.style.top=T+'px';_pill.style.right='auto'});
      _pill.addEventListener('pointerup',function(){var mv=_pd&&_pd.mv;_pd=null;if(!mv)setMini(false)});
      _pill.addEventListener('pointercancel',function(){_pd=null});
      var mb=d.querySelector('#ibc-min');if(mb)mb.addEventListener('click',function(){setMini(true)});
      window.addEventListener('resize',function(){if(isOpen&&!_min9)sizeCanvas()});/* 手机端：#3 旋屏/键盘改尺后画布重取尺，波形不再拉糊 */
      window.addEventListener('orientationchange',function(){setTimeout(function(){if(isOpen&&!_min9)sizeCanvas()},350)});
      document.addEventListener('visibilitychange',function(){try{if(document.visibilityState==='hidden')_fxReset()}catch(e){}/* 手机端：切后台即停特效 */if(isOpen&&document.visibilityState==='visible'){try{var C9=window.Capacitor;if(!(C9&&C9.isNativePlatform&&C9.isNativePlatform()&&C9.Plugins&&C9.Plugins.IBShell)){kaw(false);kaw(true)}}catch(e){kaw(false);kaw(true)}}});/* 手机端：#3 网页 wakeLock 切后台被系统释放，回前台重取；壳内原生 FLAG 常驻不折腾 */
    }catch(e){}
    UI.root=d;UI.en=d.querySelector('#ibc-en');UI.timer=d.querySelector('#ibc-timer');/* 手机端：#4 状态行→昵称下英文状态 */
    UI.avaT=d.querySelector('#ibc-ava-t');UI.avaI=d.querySelector('#ibc-ava-i');UI.name=d.querySelector('#ibc-name');
    UI.wave=d.querySelector('#ibc-wave');UI.lyr=d.querySelector('#ibc-lyr');UI.sub=d.querySelector('#ibc-sub');UI.avw=d.querySelector('#ibc-avwave');/* v174：③头像后声波画布 */
    try{UI.lyr.addEventListener('scroll',function(){var el9=UI.lyr;var atB=el9.scrollHeight-el9.scrollTop-el9.clientHeight<28;_lyrHold=!atB;if(_lyrHoldT)clearTimeout(_lyrHoldT);if(_lyrHold)_lyrHoldT=setTimeout(function(){_lyrHold=false;_lyrFollow()},2600)},{passive:true})}catch(e){}/* 手机端：#2 手动上翻回看：停在半途 2.6s 无操作自动回到最新 */
    UI.mute=d.querySelector('#ibc-mute');
    UI.conf=d.querySelector('#ibc-conf');UI.type=d.querySelector('#ibc-type');UI.typeIn=d.querySelector('#ibc-type-in');UI.kb=d.querySelector('#ibc-kb');/* v138-c：②④ */
    UI.cam=d.querySelector('#ibc-cam');UI.vt=d.querySelector('#ibc-vt');
    try{['playing','loadeddata'].forEach(function(ev9){UI.cam.addEventListener(ev9,function(){try{UI.cam.classList.add('live')}catch(e){}})})}catch(e){}UI.dm=d.querySelector('#ibc-dm');UI.doo=d.querySelector('#ibc-doo');UI.dmw=d.querySelector('#ibc-dmw');UI.gl=d.querySelector('#ibc-gl');UI.att=d.querySelector('#ibc-shot');UI.vgc=d.querySelector('#ibc-vgc');UI.vgn=d.querySelector('#ibc-vgn');UI.vgp=d.querySelector('#ibc-vgp');UI.vgl=d.querySelector('#ibc-vgl');/* 手机端：视频通话件；手机端：+装饰层；手机端：+弹幕滚层 */
    try{UI.dmw.addEventListener('scroll',function(){var el9=UI.dmw;_dmHold=el9.scrollHeight-el9.scrollTop-el9.clientHeight>=28})}catch(e){}/* 手机端：手指上滑即停跟，滑回底部恢复 */
    try{if(UI.vgc)UI.vgc.addEventListener('click',function(ev){ev.stopPropagation();_vgPanel()})}catch(e){}/* 手机端：礼物统计下拉 */
    try{var _ab9=d.querySelector('#ibc-shot');if(_ab9)_ab9.addEventListener('click',async function(){/* 手机端：按下＝夹住并弹缩略图；再按＝换成当前画面；× 才取消 */
      if(!vidOn)return;
      var csA=null;try{csA=await loadCALL()}catch(e){}
      var QA=_vidQPick(csA),fr=_vidFrame(QA.e,QA.q);
      if(!fr){toast('画面还没就绪');return}
      var re9=!!_vidPend;_vidPend=fr;_shotChip(fr);
      try{navigator.vibrate&&navigator.vibrate(re9?[20,40,20]:30)}catch(e){}
      toast(re9?'已换成当前画面':'已夹住当前画面——随你下一句一起发给 TA；再按换一帧，点缩略图上的 × 取消');
    })}catch(e){}/* 手机端：手动夹带画面 */
    try{var _scx9=d.querySelector('#ibc-shotc-x');if(_scx9)_scx9.addEventListener('click',function(ev){ev.stopPropagation();_vidPend=null;_shotChip(null);toast('已取消夹带')})}catch(e){}
    try{var stV2=document.createElement('style');stV2.id='ibcall-style-vid2';stV2.textContent='#ibcall-vwin{position:fixed;right:12px;top:calc(84px + var(--sat,0px));width:104px;height:148px;z-index:4310;border-radius:16px;overflow:hidden;border:1px solid rgba(255,255,255,0.35);box-shadow:0 6px 22px rgba(0,0,0,0.38);background:#000;touch-action:none}#ibcall-vwin[hidden]{display:none}#ibcall-vwin video{width:100%;height:100%;object-fit:cover}#ibcall-vwin video.mir{transform:scaleX(-1)}#ibcall-vwin .vw-t{position:absolute;left:0;right:0;bottom:0;padding:3px 0 4px;text-align:center;font-size:0.68rem;color:#fff;background:linear-gradient(0deg,rgba(0,0,0,0.55),transparent);pointer-events:none}#ibcall .ibc-doo{position:absolute;inset:0;pointer-events:none;z-index:1;overflow:hidden}#ibcall:not(.vid) .ibc-doo{display:none}#ibcall .ibc-doo span{position:absolute;font-size:34px;transform:translate(-50%,-50%);animation:ibcDoo 5.6s ease forwards;filter:drop-shadow(0 2px 6px rgba(0,0,0,0.35))}@keyframes ibcDoo{0%{opacity:0;transform:translate(-50%,-50%) scale(0.4)}12%{opacity:1;transform:translate(-50%,-50%) scale(1.15)}22%{transform:translate(-50%,-50%) scale(1)}78%{opacity:1}100%{opacity:0;transform:translate(-50%,-62%) scale(1)}}#ibcall .ibc-gl{width:min(73%,420px);display:flex;flex-direction:column;gap:6px;pointer-events:none;padding-bottom:4px}.ibc-gb{align-self:flex-start;display:flex;align-items:center;gap:7px;padding:6px 13px 6px 9px;border-radius:999px;color:#fff;font-size:0.85rem;border:1px solid rgba(255,255,255,0.22);background:linear-gradient(96deg,rgba(118,150,202,0.62),rgba(88,114,168,0.56));box-shadow:0 4px 14px rgba(40,60,110,0.3);backdrop-filter:blur(8px) saturate(1.3);-webkit-backdrop-filter:blur(8px) saturate(1.3);animation:ibcGbIn 0.32s ease;opacity:1;transition:opacity 0.4s}.ibc-gb.gb-heart{background:linear-gradient(96deg,rgba(248,182,208,0.94),rgba(238,142,188,0.9));border-color:rgba(255,222,236,0.62);box-shadow:0 4px 16px rgba(232,124,172,0.38);color:#fff;text-shadow:0 1px 3px rgba(160,50,100,0.35)}.ibc-gb.out{opacity:0}.ibc-gb .gb-ic{flex:none;width:22px;height:22px;display:block;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.18))}.ibc-gb .gb-ic svg,.ibc-gb .gb-ic img{width:100%;height:100%;display:block}.ibc-gb .gb-e{font-size:1rem;line-height:1}.ibc-gb.gb-bouquet{border-radius:15px;padding:6px 14px 6px 9px;background:linear-gradient(96deg,rgba(228,239,254,0.96),rgba(184,208,244,0.92));border-color:rgba(255,255,255,0.88);box-shadow:0 4px 18px rgba(118,158,222,0.4),inset 0 1px 0 #fff;color:#2f4c7c;text-shadow:0 1px 0 rgba(255,255,255,0.65)}.ibc-gb.gb-bouquet .gb-ic{width:26px;height:26px;margin:-2px 0}.ibc-gb.gb-fireworks{position:relative;overflow:hidden;padding:6px 8px 6px 9px;background:linear-gradient(96deg,rgba(34,44,88,0.94),rgba(74,58,124,0.9));border-color:rgba(255,214,150,0.6);box-shadow:0 6px 22px rgba(255,170,90,0.3),0 0 16px rgba(255,200,120,0.28),inset 0 1px 0 rgba(255,235,190,0.35);color:#fff4dc;text-shadow:0 1px 4px rgba(120,60,0,0.45)}.ibc-gb.gb-fireworks .gb-ic{width:26px;height:26px;margin:-2px 0;filter:drop-shadow(0 0 5px rgba(255,208,120,0.7))}.ibc-gb.gb-fireworks::after{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 32%,rgba(255,255,255,0.3) 50%,transparent 68%);transform:translateX(-120%);animation:ibcGbSheen 2.4s ease-in-out 0.35s 2;pointer-events:none}@keyframes ibcGbSheen{to{transform:translateX(120%)}}@media (prefers-reduced-motion:reduce){.ibc-gb.gb-fireworks::after{animation:none}}.ibc-gb .gb-t,.ibc-gb .gb-ic{position:relative;z-index:1}.ibc-gb.gb-meteor{position:relative;overflow:hidden;padding:7px 9px 7px 10px;background:linear-gradient(96deg,rgba(22,30,72,0.95),rgba(60,44,118,0.92));border-color:rgba(190,210,255,0.65);box-shadow:0 8px 26px rgba(90,120,255,0.35),0 0 18px rgba(150,180,255,0.3),inset 0 1px 0 rgba(220,230,255,0.4);color:#eef2ff;text-shadow:0 1px 4px rgba(20,30,90,0.6)}.ibc-gb.gb-meteor .gb-ic{width:28px;height:28px;margin:-3px 0;filter:drop-shadow(0 0 6px rgba(180,200,255,0.8))}.ibc-gb.gb-meteor .gb-streak{position:absolute;left:-34%;top:-10%;width:34%;height:120%;background:linear-gradient(115deg,transparent 40%,rgba(255,255,255,0.55) 50%,transparent 60%);transform:skewX(-20deg);animation:ibcGbStreak 1.6s ease-in-out 0.2s 3;pointer-events:none;z-index:0}@keyframes ibcGbStreak{to{left:110%}}.ibc-gb.gb-galaxy{position:relative;overflow:hidden;padding:8px 12px 8px 11px;background:linear-gradient(96deg,#0b1231 0%,#1a2050 46%,#2b1d55 100%);border-color:rgba(255,226,170,0.55);box-shadow:0 10px 30px rgba(40,60,160,0.45),0 0 22px rgba(255,210,140,0.22),inset 0 1px 0 rgba(255,236,200,0.28);color:#fff7e8;text-shadow:0 1px 4px rgba(0,0,40,0.7)}.ibc-gb.gb-galaxy .gb-ic{width:30px;height:30px;margin:-4px 0;filter:drop-shadow(0 0 7px rgba(255,220,150,0.8))}.ibc-gb.gb-galaxy .gb-way{position:absolute;left:-20%;right:-20%;top:-40%;bottom:-40%;z-index:0;pointer-events:none;background:linear-gradient(100deg,transparent 22%,rgba(190,206,255,0.14) 40%,rgba(255,240,210,0.34) 50%,rgba(190,206,255,0.14) 60%,transparent 78%);filter:blur(4px);animation:ibcGbWay 6s ease-in-out infinite alternate}@keyframes ibcGbWay{from{transform:translateX(-6%) rotate(-2deg)}to{transform:translateX(6%) rotate(2deg)}}@media (prefers-reduced-motion:reduce){.ibc-gb.gb-meteor .gb-streak,.ibc-gb.gb-galaxy .gb-way{animation:none}}.ibc-fx{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;display:none;z-index:4305}#ibcall .ibc-fx{position:absolute;z-index:0}.ibc-fx.on{display:block}.ibc-gb i{font-style:normal;font-weight:700;margin-left:1px}@keyframes ibcGbIn{from{opacity:0;transform:translateX(-14px)}to{opacity:1;transform:none}}#ibcall .ibc-vgc{min-width:46px;height:34px;border-radius:999px;padding:0 11px;display:flex;gap:5px;align-items:center;justify-content:center;border:1px solid rgba(255,255,255,0.24);background:rgba(0,0,0,0.30);color:#fff;font-size:0.98rem;backdrop-filter:blur(10px) saturate(1.3);-webkit-backdrop-filter:blur(10px) saturate(1.3)}#ibcall .ibc-vgc b{font-size:0.8rem;font-weight:700}#ibcall .ibc-vgc[hidden]{display:none}#ibcall .ibc-vgp{position:absolute;right:calc(12px + var(--sar,0px));top:calc(216px + var(--sat,0px));z-index:6;min-width:158px;border-radius:14px;padding:10px 13px;background:rgba(18,18,26,0.8);border:1px solid rgba(255,255,255,0.18);backdrop-filter:blur(14px) saturate(1.3);-webkit-backdrop-filter:blur(14px) saturate(1.3);color:#fff;font-size:0.85rem}#ibcall .ibc-vgp[hidden]{display:none}#ibcall .ibc-vgp .vgp-t{font-weight:600;opacity:0.75;margin-bottom:6px;font-size:0.74rem;letter-spacing:0.08em}#ibcall .ibc-vgp .r{display:flex;justify-content:space-between;gap:16px;padding:3px 0}#ibcall .ibc-vgp .r.tt{border-top:1px solid rgba(255,255,255,0.14);margin-top:4px;padding-top:6px}.ibc-vb.on{background:rgba(88,140,220,0.62);border-color:rgba(190,215,255,0.9);box-shadow:0 0 0 3px rgba(120,170,240,0.35),0 0 14px rgba(120,170,240,0.5)}#ibcall .ibc-shotc{position:absolute;right:58px;top:0;width:52px;height:52px;border-radius:12px;overflow:hidden;border:1px solid rgba(255,255,255,0.75);box-shadow:0 4px 14px rgba(0,0,0,0.4);background:#000;z-index:3}#ibcall .ibc-shotc[hidden]{display:none}#ibcall .ibc-shotc img{width:100%;height:100%;object-fit:cover;display:block}#ibcall .ibc-shotc .sc-x{position:absolute;right:2px;top:2px;width:18px;height:18px;border-radius:50%;border:0;padding:0;background:rgba(0,0,0,0.58);color:#fff;font-size:13px;line-height:18px;text-align:center}#ibcall .ibc-shotc.in{animation:ibcShotIn 0.32s cubic-bezier(0.2,0.9,0.3,1.15)}@keyframes ibcShotIn{0%{transform:scale(0.55);opacity:0;filter:brightness(2)}60%{filter:brightness(1.6)}100%{transform:scale(1);opacity:1;filter:brightness(1)}}#ibcall .ibc-cam{transition:filter 0.7s ease}#ibcall.fx-glow .ibc-cam{filter:brightness(1.12) saturate(1.16) contrast(1.02)}#ibcall-vwin video{transition:filter 0.7s ease}#ibcall-vwin.fx-glow video{filter:brightness(1.12) saturate(1.16)}#ibcall .ibc-vgp .gb-ic{display:inline-block;width:16px;height:16px;vertical-align:-3px;margin-right:5px}#ibcall .ibc-vgp .gb-ic svg,#ibcall .ibc-vgp .gb-ic img{width:100%;height:100%;display:block}#ibcall .ibc-vgp .gb-e{font-size:0.9rem}';document.head.appendChild(stV2)}catch(e){}
    try{
      _vw=document.createElement('div');_vw.id='ibcall-vwin';_vw.hidden=true;_vw.setAttribute('role','button');_vw.title='点按回到视频通话';
      _vw.innerHTML='<video id="ibcw-v" autoplay playsinline muted></video><span class="vw-t" id="ibcw-t">0:00</span>';
      (document.getElementById('float-ibcall-host')||document.body).appendChild(_vw);_vwV=_vw.querySelector('#ibcw-v');_vwT=_vw.querySelector('#ibcw-t');
      var _vd=null;
      _vw.addEventListener('pointerdown',function(ev){_vd={x:ev.clientX,y:ev.clientY,l:_vw.offsetLeft,t:_vw.offsetTop,mv:false};try{_vw.setPointerCapture(ev.pointerId)}catch(e){}});
      _vw.addEventListener('pointermove',function(ev){if(!_vd)return;var dx=ev.clientX-_vd.x,dy=ev.clientY-_vd.y;if(!_vd.mv&&dx*dx+dy*dy<49)return;_vd.mv=true;var L=Math.max(6,Math.min(window.innerWidth-_vw.offsetWidth-6,_vd.l+dx)),T=Math.max(6,Math.min(window.innerHeight-_vw.offsetHeight-6,_vd.t+dy));_vw.style.left=L+'px';_vw.style.top=T+'px';_vw.style.right='auto';_vw.style.bottom='auto'});
      _vw.addEventListener('pointerup',function(){var mv=_vd&&_vd.mv;_vd=null;if(!mv)setMini(false)});
      _vw.addEventListener('pointercancel',function(){_vd=null});
    }catch(e){}/* 手机端：视频折叠小画面窗（同流双消费，点按还原，可拖动） */
    try{var stV=document.createElement('style');stV.id='ibcall-style-vid';stV.textContent='#ibcall.vid::before,#ibcall.vid::after{display:none}#ibcall>.ibc-cam{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0;background:#000;opacity:0;transition:opacity 0.28s}#ibcall>.ibc-cam.live{opacity:1}#ibcall .ibc-cam.mir{transform:scaleX(-1)}#ibcall:not(.vid) .ibc-cam,#ibcall:not(.vid) .ibc-vt,#ibcall:not(.vid) .ibc-dm{display:none}#ibcall.vid,body:not(.theme-infernal) #ibcall.vid{color:#fff;background:#000}#ibcall.vid .ibc-mid{position:absolute;left:calc(12px + var(--sal,0px));top:calc(10px + var(--sat,0px));right:auto;width:auto;flex:none;flex-direction:row;align-items:center;gap:9px;padding:5px 13px 5px 6px;min-height:0;border-radius:999px;background:rgba(0,0,0,0.32);border:1px solid rgba(255,255,255,0.16);backdrop-filter:blur(10px) saturate(1.3);-webkit-backdrop-filter:blur(10px) saturate(1.3);z-index:2;max-width:72vw}#ibcall.vid .ibc-avaw{padding:0}#ibcall.vid .ibc-ava{width:38px;height:38px;font-size:1rem}#ibcall.vid .ibc-ava::before{inset:-5px}#ibcall.vid .ibc-breath{inset:-6px}#ibcall.vid .ibc-avwave,#ibcall.vid .ibc-wavew,#ibcall.vid .ibc-lyr,#ibcall.vid .ibc-sub,#ibcall.vid .ibc-en,#ibcall.vid .ibc-flex{display:none}#ibcall.vid .ibc-name,body:not(.theme-infernal) #ibcall.vid .ibc-name{font-size:0.98rem;margin-top:0;color:#fff;text-shadow:0 1px 6px rgba(0,0,0,0.55)}#ibcall.vid .ibc-timer,body:not(.theme-infernal) #ibcall.vid .ibc-timer{font-size:0.78rem;opacity:0.88;color:#fff;margin:0 0 0 2px}#ibcall .ibc-vt{position:absolute;right:calc(12px + var(--sar,0px));top:calc(62px + var(--sat,0px));display:flex;flex-direction:column;gap:12px;z-index:2}#ibcall .ibc-vb{width:46px;height:46px;border-radius:50%;border:1px solid rgba(255,255,255,0.24);background:rgba(0,0,0,0.30);color:#fff;display:flex;align-items:center;justify-content:center;backdrop-filter:blur(10px) saturate(1.3);-webkit-backdrop-filter:blur(10px) saturate(1.3)}#ibcall .ibc-vb svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}#ibcall .ibc-vb:active{transform:scale(0.94)}#ibcall .ibc-dm{flex:1 1 auto;min-height:0;width:calc(100% + 10px);margin-left:-10px;align-self:flex-start;display:flex;flex-direction:column;justify-content:flex-end;align-items:flex-start;padding:0 14px 4px 0;pointer-events:none;z-index:1}#ibcall .ibc-dmw{width:min(73%,420px);max-height:34vh;overflow-y:auto;scrollbar-width:none;-ms-overflow-style:none;display:flex;flex-direction:column;gap:6px;pointer-events:auto;-webkit-mask-image:linear-gradient(180deg,transparent 0,#000 22%);mask-image:linear-gradient(180deg,transparent 0,#000 22%);overscroll-behavior:contain}#ibcall .ibc-dmw::-webkit-scrollbar{display:none}#ibcall .ibc-dmi{max-width:100%;background:rgba(0,0,0,0.36);border:1px solid rgba(255,255,255,0.10);border-radius:15px;padding:6px 12px;font-size:0.87rem;line-height:1.42;color:#fff;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);animation:ibcDmIn 0.28s ease;word-break:break-word;white-space:pre-wrap}#ibcall .ibc-dmi.me{background:rgba(64,110,180,0.42);border-color:rgba(140,180,240,0.28)}#ibcall .ibc-dmi .ibc-dmn{font-weight:600;opacity:0.8;margin-right:6px}@keyframes ibcDmIn{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}#ibcall .ibc-flash{position:absolute;inset:0;background:#fff;opacity:0.85;z-index:5;pointer-events:none;animation:ibcFlash 0.42s ease forwards}@keyframes ibcFlash{to{opacity:0}}#ibcall.vid .ibc-minb{background:rgba(0,0,0,0.30);border-color:rgba(255,255,255,0.24);color:#fff}#ibcall.vid .ibc-b:not(.end){background:rgba(0,0,0,0.34);border-color:rgba(255,255,255,0.2);color:#fff}#ibcall.vid .ibc-blab{display:none}#ibcall.vid .ibc-btns{padding:8px 0 12px}';document.head.appendChild(stV)}catch(e){}
    try{var _fb9=d.querySelector('#ibc-flip');if(_fb9)_fb9.addEventListener('click',function(){doFlip()})}catch(e){}
    
    try{if(UI.cam)UI.cam.addEventListener('click',function(){if(state==='speak'||state==='think')interrupt('tap')})}catch(e){}
    UI.mute.addEventListener('click',toggleMute);
    if(UI.kb)UI.kb.addEventListener('click',function(){try{if(UI.type.hidden){UI.type.hidden=false;UI.typeIn.focus()}else{UI.type.hidden=true}}catch(e){}});
    var _tsB=d.querySelector('#ibc-type-send');if(_tsB)_tsB.addEventListener('click',doTypeSend);
    if(UI.typeIn)UI.typeIn.addEventListener('keydown',function(ev){if(ev.key==='Enter'&&!ev.isComposing){ev.preventDefault();doTypeSend()}});
    d.querySelector('#ibc-end').addEventListener('click',function(){endCall('user')});
    d.querySelector('#ibc-intr').addEventListener('click',function(){interrupt('tap')});
    UI.wave.addEventListener('click',function(){if(state==='speak'||state==='think')interrupt('tap')});
    try{var _avT9=d.querySelector('#ibc-ava');if(_avT9)_avT9.addEventListener('click',function(){if(state==='speak'||state==='think')interrupt('tap')})}catch(e){}/* 手机端：#3界面 头像盖在画布中央，点头像同样打断 */
  }catch(e){built=false}
}
function refreshColors(){try{const s=getComputedStyle(document.body);const a=(s.getPropertyValue('--acc')||'').trim();if(a)accCol=a}catch(e){}}
function sizeCanvas(){try{const cv=UI.wave;const dpr=Math.min(2,window.devicePixelRatio||1);
  cv.width=Math.max(200,Math.round(cv.clientWidth*dpr));cv.height=Math.max(28,Math.round((cv.clientHeight||52)*dpr));
  var aw=UI.avw;if(aw){var w9=Math.max(240,Math.min(520,(UI.root&&UI.root.clientWidth)||window.innerWidth||360));aw.style.width=w9+'px';aw.width=Math.round(w9*dpr);aw.height=Math.round(150*dpr)}/* v174：③头像后声波画布随页宽取尺 */}catch(e){}}/* 手机端：#6 独立细条取尺 *//* 手机端：#3界面 画布随 hero 横区取尺 */
function _ibcNavHang(nid,nth){
  try{
    if(!isOpen||!cfg)return;
    if(nid===cfg.id&&String(nth||'')===String(threadId||''))return;/* 回到同一会话（通知直达等）不动 */
    endCall('nav');
    toast('已离开通话所在的会话，通话已挂断——悬浮通话目前只在会话内有效');
  }catch(e){}
}
function setMini(on){
  _min9=!!on;try{if(_fxRun)_fxMount()}catch(e){}/* 手机端：特效画布随全屏 / 小窗换挂载点，场不断 */
  try{UI.root.classList.toggle('mini',_min9)}catch(e){}
  try{document.body.classList.toggle('ibcall-full',!!isOpen&&!_min9);if(_min9){var _bx9=document.getElementById('cv-msgs');if(_bx9)_bx9.scrollTop=_bx9.scrollHeight}}catch(e){}/* 手机端：收成小条＝聊天列表恢复绘制并滚到底 */
  try{
    if(!_pill)return;
    if(_min9){
      var t9=_pill.querySelector('#ibcp-t'),i9=_pill.querySelector('#ibcp-i');
      var srcA=(UI.avaI&&UI.avaI.style.display!=='none')?UI.avaI.src:'';
      if(srcA){i9.src=srcA;i9.style.display='block';t9.style.display='none'}
      else{i9.style.display='none';t9.style.display='';t9.textContent=(UI.avaT&&UI.avaT.textContent)||'☎'}
      if(_pillT)_pillT.textContent=fmtDur(Math.max(0,Math.round((Date.now()-t0)/1000)));
      try{var n9=_pill.querySelector('#ibcp-n');if(n9)n9.textContent=(cfg?cfgName(cfg):'')||''}catch(e){}/* 手机端：#3 昵称随头像同步 */
      _pill.dataset.st=state;_pill.hidden=false;
      try{if(vidOn&&_vw){_vwV.srcObject=vidStream;_vwV.classList.toggle('mir',!!(UI.cam&&UI.cam.classList.contains('mir')));_vw.hidden=false;_pill.hidden=true;if(_vwT)_vwT.textContent=fmtDur(Math.max(0,Math.round((Date.now()-t0)/1000)))}}catch(e){}/* 手机端：视频折叠成小画面窗 */
    }else{_pill.hidden=true;try{if(_vw){_vw.hidden=true;if(_vwV)_vwV.srcObject=null}}catch(e){}sizeCanvas()}/* 手机端：还原时收窗断流引用 */
  }catch(e){}
}
var _statTx='';
function setState(st,txt){state=st;try{UI.root.dataset.state=st;if(txt!=null)_statTx=String(txt);if(UI.en)UI.en.textContent=({listen:'Listening...',rec:'Listening...',asr:'Listening...',speak:'Saying...',think:'Thinking...'})[st]||''}catch(e){}}
var _lyrHold=false,_lyrHoldT=0,_lyrLast=null,_lyrShowMe=true;
var vidOn=false,vidStream=null,vidFace='user',_dmLast=null,_dmHold=false,_vidErr='',_vidLastLook=0,_vw=null,_vwV=null,_vwT=null;var _vtSeen=[];var _vgCnt={},_vgTotal=0;var _vidPend=null;/* 手机端：看画面节拍 / 小画面窗 / 标签去重；手机端：礼物计数 *//* 手机端：视频通话状态 */
function _lyrMeName(){try{return (_about&&_about.name)||'你'}catch(e){return '你'}}
function _lyrAiName(){try{return _capNm||(cfg&&cfgName(cfg))||'TA'}catch(e){return 'TA'}}/* 手机端：#6 歌词行带昵称 */
function _lyrReset(){try{UI.lyr.innerHTML='';_lyrHold=false;_lyrLast=null;if(_lyrHoldT){clearTimeout(_lyrHoldT);_lyrHoldT=0}}catch(e){}}
function _lyrFollow(){try{if(!_lyrHold)UI.lyr.scrollTop=UI.lyr.scrollHeight}catch(e){}}
function _lyrPush(who,text,sub){/* v174：②sub＝第二行（外语模式下的中文字幕） */
  try{
    if(!text)return;
    if(_lyrLast&&_lyrLast.who===who&&_lyrLast.text===text&&(_lyrLast.sub||'')===(sub||''))return;/* 连续同句去重（重试/回显） */
    var prev=UI.lyr.lastElementChild;if(prev)prev.classList.remove('cur');
    var d9=document.createElement('div');d9.className='ibc-ly cur'+(who==='me'?' me':'');d9.textContent=text;
    if(sub){var s9=document.createElement('span');s9.className='ibc-ly-sub';s9.textContent=sub;d9.appendChild(s9)}
    UI.lyr.appendChild(d9);_lyrLast={who:who,text:text,sub:sub||''};
    try{if(vidOn)_dmPush(who,text)}catch(e){}/* 手机端：视频模式下同一条字幕并联进弹幕区 */
    while(UI.lyr.childElementCount>120)UI.lyr.removeChild(UI.lyr.firstElementChild);/* 超长通话截尾，只留近 120 句 */
    _lyrFollow();
  }catch(e){}
}
function setCap(main,sub){
  try{
    if(sub!=null)UI.sub.textContent=sub;
    if(main==null)return;
    var s=String(main);
    if(!s){var c9=UI.lyr&&UI.lyr.lastElementChild;if(c9)c9.classList.remove('cur');_lyrLast=null;return}
    if(s.indexOf('你：')===0){if(_lyrShowMe)_lyrPush('me',_lyrMeName()+'：'+s.slice(2))}
    else _lyrPush('ai',_lyrAiName()+'：'+s.replace(/^[“"]+|[”"]+$/g,''));
  }catch(e){}
}
function setCapAi(cap,foreign){
  try{UI.sub.textContent='';var c9=String(cap||'').replace(/^[“"]+|[”"]+$/g,''),f9=String(foreign||'').replace(/^[“"]+|[”"]+$/g,'');
    if(!c9&&!f9)return;
    if(f9&&f9!==c9){var pre9=(_lyrLast&&_lyrLast.who==='ai')?'':(_lyrAiName()+'：');_lyrPush('ai',pre9+f9,c9)}/* v174：②双语只在 TA 这一段的第一句带昵称，后面连着的句子不再每句重复「昵称：」 */
    else _lyrPush('ai',_lyrAiName()+'：'+(c9||f9))}catch(e){}
}
function fmtDur(s){return Math.floor(s/60)+':'+('0'+(s%60)).slice(-2)}
function kaw(on){
  try{const C=window.Capacitor;
    if(C&&C.isNativePlatform&&C.isNativePlatform()&&C.Plugins&&C.Plugins.IBShell&&typeof C.Plugins.IBShell.keepAwake==='function'){C.Plugins.IBShell.keepAwake({on:!!on});return}
  }catch(e){}
  if(on){try{if(navigator.wakeLock&&navigator.wakeLock.request)navigator.wakeLock.request('screen').then(function(l){wl=l}).catch(function(){})}catch(e){}}
  else{try{if(wl)wl.release()}catch(e){}wl=null}
}
async function openCall(opts){
  const c=_activeCfg,wantVid=!!(opts&&opts.video);/* 手机端 */
  if(isOpen){
    if(c&&cfg&&c.id===cfg.id){if(!!wantVid!==!!vidOn){toast(vidOn?'视频通话进行中——先挂断这通，再从菜单拨语音':'语音通话进行中——先挂断这通，再从菜单拨视频');return}setMini(false)}/* 手机端：两条入口不互通 */
    else toast('正在与「'+((cfg&&cfgName(cfg))||'对方')+'」通话中，请先挂断再拨打');
    return;
  }
  if(!c){toast('先打开一个对话再拨打');return}
  if(c._group&&!(typeof pickGroupUtilCfg==='function'&&pickGroupUtilCfg(c._group))){toast('群里还没有配好 API Key 的成员');return}
  const cs=await loadCALL();
  if(cs.on===false){toast('语音通话已关闭（可在 设置 → 语音 → IB 语音通话 里重新开启）');return}
  if(wantVid&&!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)){toast(window.isSecureContext?'这台环境没有摄像头通道——想聊就从菜单拨语音通话':'非 HTTPS 环境开不了摄像头——想聊就从菜单拨语音通话');return}
  await loadVT();
  asrOff=!vtReady();
  var vidTypeSel=(wantVid&&cs.vidIn==='type');if(vidTypeSel)asrOff=true;
  if(!c.apiKey&&!c._group){toast('这个角色还没有配置 API Key，请先在 float 的 API 设置里填写');return}/* 手机端：群聊看成员 */
  if(!(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia)){asrOff=true;_ibcMicFail=window.isSecureContext?'no-media-devices':'insecure-context';toast(window.isSecureContext?'此环境不支持麦克风——转打字模式':'非 HTTPS 环境浏览器禁用麦克风——转打字模式')}/* 手机端：#5 降级而非拒绝进入 */
  cfg=c;threadId=_activeThread?_activeThread.id:'';myKey=_keyOf(cfg.id,threadId);_spkFid='';_spkNm='';_capNm='';_voiceFid='';/* 手机端 */
  ensureUI();if(!built){toast('通话界面初始化失败');return}
  const _efO=_callEffMerge(cs,c.id);langMode=(_efO.lang&&{en:1,ja:1,ko:1}[_efO.lang])?_efO.lang:'';if(c._group)langMode='';rawCur=0;_confSig='';/* v138-c：③④；手机端：#2 外语模式按该 API 有效值 */
  try{UI.conf.hidden=true;UI.conf.innerHTML='';UI.type.hidden=true;UI.typeIn.value=''}catch(e){}
  /* 用户手势内解锁：AudioContext 静音一帧 + 预热 speechSynthesis */
  try{if(!ctx||ctx.state==='closed')ctx=new (window.AudioContext||window.webkitAudioContext)()}catch(e){ctx=null}
  try{if(ctx&&ctx.state==='suspended')ctx.resume()}catch(e){}
  try{if(ctx){const b=ctx.createBuffer(1,1,22050);const s=ctx.createBufferSource();s.buffer=b;s.connect(ctx.destination);s.start(0)}}catch(e){}
  try{if('speechSynthesis' in window){speechSynthesis.cancel();speechSynthesis.getVoices()}}catch(e){}
  if(!ctx){toast('此环境不支持音频处理');cleanupAudio();return}
  
  if(!asrOff){
    try{stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}})}
    catch(err){stream=null;asrOff=true;_ibcMicFail=String((err&&err.name)||err||'getUserMedia-failed');toast('麦克风不可用（'+String((err&&err.message)||err).slice(0,50)+'）——转打字模式')}
  }
  try{
    if(!asrOff&&stream){
      srcNode=ctx.createMediaStreamSource(stream);
      anaMic=ctx.createAnalyser();anaMic.fftSize=1024;anaMic.smoothingTimeConstant=0.55;
      proc=ctx.createScriptProcessor(2048,1,1);
      muteGain=ctx.createGain();muteGain.gain.value=0;/* 采集链静音落地：ScriptProcessor 需要接到 destination 才会跑，增益 0 防自听 */
      srcNode.connect(anaMic);
      srcNode.connect(proc);proc.connect(muteGain);muteGain.connect(ctx.destination);
      proc.onaudioprocess=onAudio;
    }
    outGain=ctx.createGain();anaOut=ctx.createAnalyser();anaOut.fftSize=1024;anaOut.smoothingTimeConstant=0.5;
    outGain.connect(anaOut);anaOut.connect(ctx.destination);
  }catch(e){toast('音频初始化失败：'+String((e&&e.message)||e).slice(0,60));cleanupAudio();return}
  /* 复位 */
  ring=[];ringSamples=0;utterStart=-1;
  vad={cal:false,calN:0,noise:0.006,voiced:false,voMs:0,siMs:0};bargeMs=0;
  q=[];speaking=false;curSrc=null;curRaw='';cur=0;dropStream=false;turnBusy=false;lastSaid='';lastTurnT=0;_vbCol=null;_vbPendV9=[];_vbT0V9=Date.now();/* 本轮：语音条收集器随开打清空，记下通话起点 */
  cloudDead=false;sysDead=false;muted=false;turns=0;t0=Date.now();
  hbLastUser=t0;hbLastAi=0;hbCount=0;hbBusy=false;hbGen++;avLvl=0;/* v174：①③复位 */
  isOpen=true;
  try{document.body.classList.add('ibcall-full')}catch(e){}/* 手机端：全屏通话标记 */
  _lyrReset();/* 手机端：#2 新通话清空歌词流 */
  try{_lyrShowMe=(cs.lyrMe!==false)}catch(e){_lyrShowMe=true}/* 手机端：#6 我方句子显隐（全局设置） */
  try{UI.mute.classList.remove('on');UI.mute.innerHTML=MIC_ON}catch(e){}
  try{const av=_pfAvatar(cfg);/* v176-p：群头像走 _pfAvatar（认群） */
    if(av){UI.avaI.src=av;UI.avaI.style.display='';UI.avaT.style.display='none'}
    else{UI.avaI.style.display='none';UI.avaT.style.display='';UI.avaT.textContent=(cfgName(cfg)||'?').charAt(0).toUpperCase()}
    UI.name.textContent=cfgName(cfg)||'';
  }catch(e){}
  try{_min9=false;UI.root.classList.remove('mini');if(_pill)_pill.hidden=true}catch(e){}/* 手机端：#4 */
  UI.root.hidden=false;
  try{Promise.resolve(loadCALL()).then(function(s9){UI.root.classList.toggle('nobarge',!!(s9&&s9.bargein===false))})}catch(e){}/* 手机端：③语音打断关闭时不出「打断」钮 */
  vidOn=false;try{UI.root.classList.remove('vid')}catch(e){}
  if(wantVid){
    vidOn=true;vidFace=(cs.vidFace==='env')?'environment':'user';try{UI.root.classList.add('vid')}catch(e){}_dmReset();_vidLastLook=0;_vtSeen.length=0;try{if(UI.doo)UI.doo.innerHTML=''}catch(e){}_fxReset();_vgCnt={};_vgTotal=0;_vidPend=null;try{_shotChip(null)}catch(e){}try{window._ibcEphM=null}catch(e){}try{if(UI.att)UI.att.classList.remove('on');if(UI.gl)UI.gl.innerHTML='';if(UI.vgc){UI.vgc.hidden=(cs.vidGift!==true);if(UI.vgn)UI.vgn.textContent='0'}if(UI.vgp)UI.vgp.hidden=true}catch(e){}/* 手机端；手机端：夹带/临时帧复位 */
    try{if(cs.vidSee&&cs.vidSee!=='off'&&typeof _noVisionM==='function'){if(c._group){var _mv9=(c._group.members||[]).map(function(id){return (_cfgs||[]).find(function(a){return a.id===id})}).filter(function(a){return a&&a.apiKey&&!_noVisionM(a)});if(!_mv9.length)toast('注意：群里没有标记为「识图」的成员，画面不会发给任何人——去成员的编辑页打开「支持图片识别（视觉能力）」')}else if(_noVisionM(c)){toast('注意：这条 API 被标记为「不识图」，画面不会发过去——模型确实带视觉的话，去它的编辑页打开「支持图片识别（视觉能力）」再试')}}}catch(e){}/* 手机端：拨视频当场把话说明 */
    vidStart().then(function(ok){if(!ok&&isOpen&&vidOn){toast('摄像头没打开（'+(_vidErr||'未知原因')+'）——已挂断；想聊可以从菜单拨语音通话');try{endCall('viderr')}catch(e){}}});
  }
  refreshColors();sizeCanvas();
  kaw(true);
  startTimer();
  if(raf)cancelAnimationFrame(raf);
  raf=requestAnimationFrame(loop);
  try{var mw9=UI.mute.closest('.ibc-bw');(mw9||UI.mute).style.display=asrOff?'none':''}catch(e){}
  if(vidTypeSel){/* 手机端：用户主动选的文字视频，不提「配识别」 */
    setState('listen','文字模式');
    setCap('','文字视频通话：点下面的「打字」和 TA 说话。');
    try{UI.type.hidden=false}catch(e){}
  }else if(asrOff){
    setState('listen','打字模式');
    setCap('','这次通话不收音：点下面的「打字」和 TA 说话，TA 照常出声回你。想用嘴说，请点左上角齿轮（或 设置 → 语音 → IB 语音通话 → 听写）配好识别接口。');
  }else{
    setState('listen','正在听 · 校准环境音');
    setCap('','');/* 手机端：提示行「像打电话一样开口就行，说完停一下会自动发出」按要求删空（提示词审查 #8） */
  }
}
function onAudio(e){
  if(!isOpen)return;
  let f;try{f=e.inputBuffer.getChannelData(0)}catch(err){return}
  let s=0;for(let i=0;i<f.length;i++){const v=f[i];s+=v*v}
  const rms=Math.sqrt(s/f.length);
  const frameMs=f.length/ctx.sampleRate*1000;
  const seg=_ibcResample(f,ctx.sampleRate,SR);
  ring.push(seg);ringSamples+=seg.length;
  while(ringSamples>RING_MAX&&ring.length>1){ringSamples-=ring[0].length;ring.shift();if(utterStart>0)utterStart--;else if(utterStart===0)utterStart=0}
  if(state==='speak'){
    /* 语音打断：TA 说话时持续开麦，连续高能量约 0.42s 即打断（回声消除已开；误触多可在设置里关掉） */
    if(!muted&&_callS&&_callS.bargein!==false){
      if(rms>Math.max(vad.noise*6,0.035))bargeMs+=frameMs;else bargeMs=Math.max(0,bargeMs-frameMs*2);
      if(bargeMs>=420){bargeMs=0;interrupt('voice')}
    }
    return;
  }
  bargeMs=0;
  if(muted||state==='asr'||state==='think'){vad.voiced=false;vad.voMs=0;vad.siMs=0;utterStart=-1;return}
  if(state!=='listen'&&state!=='rec')return;
  const act=_ibcVadStep(vad,rms,frameMs);
  if(act==='start'){
    /* 起点回拨约 0.35s，别吃掉第一个字 */
    let back=Math.round(SR*0.35),idx=ring.length-1,acc=0;
    while(idx>0&&acc<back){acc+=ring[idx].length;idx--}
    utterStart=idx;
    hbLastUser=Date.now();hbCount=0;hbGen++;
    setState('rec','在听你说…');
  }else if(act==='end'){
    const st0=utterStart;utterStart=-1;
    if(st0>=0)finishUtter(st0);else setState('listen','正在听…');
  }else if(act==='drop'){
    utterStart=-1;setState('listen','正在听…');
  }else if(!vad.cal&&state==='listen'){/* 校准中不动状态文案 */}
  else if(vad.cal&&state==='listen'&&_statTx.indexOf('校准')>=0){setState('listen',muted?'已关闭麦克风':'正在听…')}/* 手机端：#4 改读内部留档 */
}
async function finishUtter(st0){
  let chunks=ring.slice(Math.max(0,st0));
  let drop=Math.round(SR*0.3);/* 结尾静音少带一点 */
  while(drop>0&&chunks.length){const lastC=chunks[chunks.length-1];
    if(lastC.length<=drop){drop-=lastC.length;chunks.pop()}
    else{chunks[chunks.length-1]=lastC.subarray(0,lastC.length-drop);drop=0}}
  if(!chunks.length){setState('listen','正在听…');return}
  if(asrOff){setCap('','这次通话没配语音识别，听不见你——请点「打字」');setState('listen','打字模式');return}/* 手机端：#5 */
  const blob=new Blob([_ibcWavEncode(chunks,SR)],{type:'audio/wav'});
  setState('asr','听清中…');
  let text='';
  let rx9=null;try{rx9=await callASR(blob);text=String((rx9&&rx9.text)||'')}/* v351-p：{text,ev,emo} */
  catch(err){
    if(!isOpen)return;
    setCap('','识别失败：'+String((err&&err.message)||err).slice(0,60)+'（检查「听写」里的识别接口）');
    setState('listen','正在听…');return;
  }
  if(!isOpen)return;
  text=String(text||'').trim();
  if(!text&&rx9&&rx9.ev&&rx9.ev.length){var exv9=rx9.ev.filter(function(x){return /^(笑|哭腔|叹气)$/.test(x)});if(exv9.length)text='（'+exv9.join('、')+'）'}/* v351-p：只有笑 / 哭腔 / 叹气、没有话时也发一轮，TA 能接住 */
  if(!text){setCap('','没听清，再说一次？');setState('listen','正在听…');return}
  var tone9='';
  try{
    var tl9=0,i9;for(i9=0;i9<chunks.length;i9++)tl9+=chunks[i9].length;
    if(tl9>SR*0.6||(rx9&&((rx9.ev&&rx9.ev.length)||rx9.emo))){
      var flat9=new Float32Array(tl9),o9=0;
      for(i9=0;i9<chunks.length;i9++){var ck9=chunks[i9];for(var j9=0;j9<ck9.length;j9++)flat9[o9+j9]=ck9[j9]/32768;o9+=ck9.length}
      tone9=_vmToneAnalyze({sampleRate:SR,numberOfChannels:1,length:tl9,duration:tl9/SR,getChannelData:function(){return flat9}},text,rx9)||'';
    }
  }catch(e9){}
  setCap('你：'+text,'');
  sendOut(text,tone9);
}
async function callASR(blob){
  try{return await vtTranscribeX(blob,'audio/wav')}catch(err){throw (err&&err.name==='AbortError'?new Error('超时'):err)}
}
async function sendOut(text,tone){
  if(!isOpen)return;
  if(!_activeCfg||_activeCfg.id!==cfg.id||((_activeThread?_activeThread.id:'')!==threadId)){endCall('convGone');try{toast('会话已切换，通话已挂断')}catch(e){}return}
  turnBusy=true;dropStream=false;curRaw='';cur=0;rawCur=0;lastSaid='';lastTurnT=Date.now();/* v138-c：③rawCur 同步复位 */
  hbLastUser=Date.now();hbCount=0;hbGen++;
  setState('think','对方在想…');
  var sent9=false;try{sent9=(await sendQuickText((vidOn?'[视频通话] ':'[语音通话] ')+text,await (async function(){var ex9=tone?{callTone:tone}:{};try{if(vidOn){var cs9=await loadCALL(),Q9=_vidQPick(cs9);
    if(_vidPend){ex9.images=[{dataUrl:_vidPend,mime:'image/jpeg'}];_vidPend=null;try{_shotChip(null)}catch(e){}}
    var md9=String(cs9.vidSee||'off');
    if(md9!=='off'&&!ex9.images){var iv9=(md9==='turn')?0:(parseInt(md9)||0)*1000;
      if(!iv9||Date.now()-_vidLastLook>=iv9){var fr9=_vidFrame(Q9.e,Q9.q);if(fr9){ex9.ephImages=[{dataUrl:fr9,mime:'image/jpeg'}];_vidLastLook=Date.now()}}
    }
  }}catch(e){}return Object.keys(ex9).length?ex9:null})()))!==false}catch(e){}
  if(sent9)turns++;/* 修：发送被锁挡下 / 无 Key 时这轮没发出，不再计入轮数（结束卡 Round 虚高） */
  /* 若发送锁被占且这条没发出去，sendQuickText 会 toast；400ms 后核对状态，避免卡在「在想」 */
  setTimeout(function(){try{
    if(isOpen&&turnBusy&&!speaking&&!q.length&&!_sendKeys.has(myKey)){turnBusy=false;if(state==='think')setState('listen','正在听…')}
  }catch(e){}},400);
}
/* ── 发送管线三处回调（genReply/saveAi 里各一行挂钩） ── */
function onDelta(c,t,spk){
  if(!isOpen||!c||!cfg||c.id!==cfg.id||dropStream)return;
  lastTurnT=Date.now();if(spk){if(spk.id!==_spkFid){curRaw='';cur=0;rawCur=0;lastSaid=''}_spkFid=spk.id;_spkNm=cfgName(spk)}
  curRaw=String(t||'');
  if(langMode){feedLang(curRaw,false);return}/* v138-c：③外语模式走原文游标 */
  const sn=_ibcSpeechSan(curRaw);
  if(cur>sn.length)cur=sn.length;
  const r=_ibcSplit(sn,cur,false);
  if(r.sents.length){let sg9=sn.slice(0,cur).indexOf('【唱】')>=0;cur=r.next;for(let i=0;i<r.sents.length;i++){enq(r.sents[i],sg9);if(r.sents[i].indexOf('【唱】')>=0)sg9=true}}/* 手机端 v713：这一轮前面有句带了【唱】，后面的句子也唱（每轮各算各的） */
}
function onAiMsg(c,am,spk){
  if(!isOpen||!c||!cfg||c.id!==cfg.id||dropStream)return;
  lastTurnT=Date.now();if(spk){if(spk.id!==_spkFid){curRaw='';cur=0;rawCur=0;lastSaid=''}_spkFid=spk.id;_spkNm=cfgName(spk)}/* 手机端：换人复位（同 onDelta） *//* 手机端 */
  try{_vidTags(String((am&&am.content)||''),am&&am.id)}catch(e){}/* 手机端：TA 自主拍照 / 画装饰 */
  if(langMode){
    const full=String((am&&am.content)||'');
    if(!curRaw)rawCur=0;/* 续答轮 / 后台整条：从头解析 */
    if(rawCur>full.length)rawCur=0;
    feedLang(full,true);
    curRaw='';rawCur=0;cur=0;
    return;
  }
  const sn=_ibcSpeechSan(String((am&&am.content)||''));
  const sr=_ibcSpeechSan(curRaw);
  let from=0;
  if(sr&&cur>0){
    const n=Math.min(cur,sn.length,sr.length);
    if(n>0&&sn.slice(0,n)===sr.slice(0,n))from=Math.min(cur,sn.length);/* 同一条流式的收尾：只补没读的尾巴 */
  }
  const r=_ibcSplit(sn,from,true);
  let sg9=sn.slice(0,from).indexOf('【唱】')>=0;for(let i=0;i<r.sents.length;i++){enq(r.sents[i],sg9);if(r.sents[i].indexOf('【唱】')>=0)sg9=true}/* 手机端 v713：这一轮前面有句带了【唱】，后面的句子也唱（每轮各算各的） */
  curRaw='';cur=0;
}
function onTurnEnd(c){
  try{window._ibcEphM=null}catch(e){}/* 手机端：临时帧一轮即焚 */
  if(!isOpen||!c||!cfg||c.id!==cfg.id)return;
  turnBusy=false;dropStream=false;curRaw='';cur=0;hbLastAi=Date.now();/* v174：①静默计时从 TA 这轮结束起算 */
  if(!speaking&&!q.length&&state!=='asr'&&state!=='rec')setState('listen',muted?'已关闭麦克风':'正在听…');
}
function feedLang(raw,fin){
  var OP='<ibsay>',CL='</ibsay>';
  if(rawCur>raw.length)rawCur=0;
  for(;;){
    var o=raw.indexOf(OP,rawCur);
    if(o<0)break;
    var c=raw.indexOf(CL,o+OP.length);
    if(c<0)break;
    var cap=_ibcCleanSent(_ibcSpeechSan(raw.slice(rawCur,o)));
    var say=_ibcCleanSent(_ibcSpeechSan(raw.slice(o+OP.length,c)));
    rawCur=c+CL.length;
    if(say)enq2(say,cap||say,langMode);
    else if(cap)enq2(cap,cap,'');
  }
  if(fin){
    var rest=raw.slice(rawCur);rawCur=raw.length;
    var sn=_ibcSpeechSan(rest);
    var r=_ibcSplit(sn,0,true);
    for(var i=0;i<r.sents.length;i++){var s2=_ibcCleanSent(r.sents[i]);if(s2)enq2(s2,s2,'')}
  }
}
var _spkFid='',_spkNm='',_capNm='',_voiceFid='';
var _vbT0V9=0,_vbPendV9=[];
var _vbCol=null;
function _abB64V9(ab){try{var u=new Uint8Array(ab),CH=8192,out='';for(var i=0;i<u.length;i+=CH){out+=String.fromCharCode.apply(null,u.subarray(i,Math.min(i+CH,u.length)))}return btoa(out)}catch(e){return ''}}
function _vbMimeV9(ab){try{var h=new Uint8Array(ab,0,4),s4=String.fromCharCode(h[0],h[1],h[2],h[3]);if(s4==='RIFF')return 'data:audio/wav;base64,';if(s4==='OggS')return 'data:audio/ogg;base64,';if(s4==='fLaC')return 'data:audio/flac;base64,'}catch(e){}return 'data:audio/mpeg;base64,'}
function _vbFlushV9(fin){
  var col=_vbCol;_vbCol=null;if(col&&col.clips&&col.clips.length)_vbPendV9.push(col);
  if(!_vbPendV9.length)return;
  var batches=_vbPendV9;_vbPendV9=[];var convId=cfg?cfg.id:'';var isG=!!(cfg&&cfg._group);var t0=_vbT0V9||0;
  var pick=function(list,strict,x0,fx){var fb=null;
    for(var i=list.length-1;i>=0;i--){var m=list[i];if(!m||m.role!=='assistant'||m.callHb)continue;
      if((m.timestamp||0)<t0-60000)continue;
      if(String(m.friendId||'')!==String(convId))continue;
      if(isG&&String(m.senderId||'')!==String(fx))continue;
      if(x0){try{if(_ibcSpeechSan(String(m.content||'')).indexOf(x0)>=0)return m}catch(e){}}
      if(!strict&&!fb&&!m.callAudio)fb=m;
    }
    return fb};
  var attach=async function(col,strict){var clips=col.clips.map(function(c){return{d:c.d,s:c.s}});var fx=col.fid||'';var x0=String((col.clips[0]&&col.clips[0].x)||'').slice(0,24);
    var tgt=null,inMem=false;
    try{if(typeof _msgs!=='undefined'&&Array.isArray(_msgs)&&_activeCfg&&_activeCfg.id===convId){tgt=pick(_msgs,strict,x0,fx);inMem=!!tgt}}catch(e){}
    if(!tgt){var all=[];try{all=await dbGetAll('chatMessages')}catch(e){}
      all=all.filter(function(m){return m&&String(m.friendId||'')===String(convId)}).sort(function(x,y){return (x.timestamp||0)-(y.timestamp||0)});
      tgt=pick(all,strict,x0,fx)}
    if(!tgt)return false;
    tgt.callAudio=(Array.isArray(tgt.callAudio)?tgt.callAudio:[]).concat(clips).slice(0,200);
    await dbPut('chatMessages',tgt);
    if(inMem){try{redrawMsg(tgt)}catch(e){}}
    return true};
  (async function(){try{
    var left=[];
    for(var b=0;b<batches.length;b++){var ok=false;try{ok=await attach(batches[b],true)}catch(e){}if(!ok)left.push(batches[b])}
    if(!left.length)return;
    if(!fin){_vbPendV9=left.concat(_vbPendV9);return}
    await new Promise(function(r){setTimeout(r,1500)});
    for(var b2=0;b2<left.length;b2++){var ok2=false;try{ok2=await attach(left[b2],true)}catch(e){}if(!ok2){try{await attach(left[b2],false)}catch(e){}}}
  }catch(e){}})()}
function enq2(say,cap,lg){
  if(!say)return;
  if(say===lastSaid)return;lastSaid=say;
  q.push({t:say,c:(window._ibReactStripM?window._ibReactStripM(cap||say):(cap||say)),lg:lg||'',fid:_spkFid,nm:_spkNm});/* 手机端 v378 同步（v495）：字幕不显示句中声音 */
  if(!speaking)drain();
}
function enq(s,sg){
  var tn='';try{var _m9=String(s||'').match(/^\s*【语气[:：]\s*([^】]{1,6})】\s*/);if(_m9){tn=_m9[1].trim();s=String(s).slice(_m9[0].length)}}catch(e){}
  s=_ibcCleanSent(s);
  if(!s)return;
  if(s===lastSaid)return;lastSaid=s;
  q.push({t:s,c:(window._ibReactStripM?window._ibReactStripM(s):s),lg:'',fid:_spkFid,nm:_spkNm,tn:tn,sg:(sg&&s.indexOf('【唱】')<0)?1:0});/* 手机端 v378 同步（v495）：字幕那份剥掉句中声音，语气随句带走 *//* 手机端：每句带上成员 */
  if(!speaking)drain();
}
async function drain(){
  if(speaking)return;speaking=true;
  setState('speak','对方在说…');
  while(isOpen&&q.length){
    const it=q.shift();
    const say=(typeof it==='string')?it:it.t;
    const cap=(typeof it==='string')?it:(it.c||it.t);
    const lg=(typeof it==='string')?'':(it.lg||'');
    _capNm=(typeof it==='string')?'':(it.nm||'');_voiceFid=(typeof it==='string')?'':(it.fid||'');
    setCapAi(cap,lg?(window._ibReactStripM?window._ibReactStripM(say):say):'');/* v174：②双语 */
    try{await speakOne(say,lg,(typeof it==='string')?'':(it.tn||''),(typeof it==='string')?0:(it.sg||0))}catch(e){}
  }
  try{_vbFlushV9()}catch(eV9){}
  speaking=false;hbLastAi=Date.now();/* v174：①TA 说完了 */
  if(!isOpen)return;
  if(turnBusy)setState('think','对方在想…');
  else{setState('listen',muted?'已关闭麦克风':'正在听…');setCap('','')}
}
async function speakOne(s,lg,tn,sg){
  const g=speakGen;
  const cs=_callEffMerge(await loadCALL(),cfg?cfg.id:'');/* 手机端：#2 按当前对话 API 取有效声音 */
  if(g!==speakGen||!isOpen)return;
  if(vidOn&&_callS&&_callS.vidTts==='mute')cs.tts='off';
  const mode=(cs.tts==='cloud'&&!cloudDead)?'cloud':(cs.tts==='off'?'off':'sys');
  if(mode==='off'){await new Promise(function(r){setTimeout(r,Math.min(2600,420+s.length*130))});return}
  if(mode==='cloud'){
    try{await speakCloud((tn?'【语气：'+tn+'】':'')+(sg?'【唱】':'')+s,cs);return}/* 手机端 v713：sg＝这一轮前面唱过，这句也唱 *//* 手机端 v378 同步（v495）：这一句自己的语气 */
    catch(err){if(String((err&&err.message)||'')==='已打断')return;cloudDead=true;toast('云端音色失败，本次通话改用系统语音：'+String((err&&err.message)||err).slice(0,70))}
  }
  await speakSys(window._ibReactStripM?window._ibReactStripM(s):s,cs,lg);/* 手机端 v378 同步（v495）：系统语音不念句中声音 */
}
function speakSys(s,cs,lg){
  return new Promise(function(res){
    if(sysDead||!('speechSynthesis' in window)){
      setCap(null,'本机没有可用的语音引擎，只显示字幕');/* v174：②句子已由 drain 入歌词流，这里只写提示行，不再重复推一遍原句 */
      setTimeout(res,Math.min(2600,420+s.length*130));return;
    }
    let done=false,tm=0;
    const fin=function(){if(done)return;done=true;clearTimeout(tm);res()};
    let u;
    try{u=new SpeechSynthesisUtterance(s)}catch(e){sysDead=true;fin();return}
    const LMAP={en:'en-US',ja:'ja-JP',ko:'ko-KR'};
    u.lang=(lg&&LMAP[lg])?LMAP[lg]:'zh-CN';u.volume=Math.max(0.1,Math.min(1,parseFloat(cs.vol)||1));/* v138-c：③外语句按语种发音 *//* 手机端：#1 音量随有效配置 */
    u.rate=Math.max(0.5,Math.min(2,parseFloat(cs.rate)||1));
    try{const vs=speechSynthesis.getVoices()||[];
      let v=null;
      if(cs.sysVoice)v=vs.find(function(x){return x&&(x.voiceURI===cs.sysVoice||x.name===cs.sysVoice)})||null;
      if(lg){const pf=u.lang.slice(0,2).toLowerCase();
        if(!(v&&String(v.lang||'').toLowerCase().indexOf(pf)===0))v=vs.find(function(x){return x&&String(x.lang||'').toLowerCase().indexOf(pf)===0})||null;
      }
      if(v)u.voice=v;
    }catch(e){}
    u.onend=fin;
    u.onerror=function(ev){const er=ev&&ev.error;if(er==='not-allowed'||er==='synthesis-unavailable'||er==='synthesis-failed'||er==='language-unavailable'||er==='voice-unavailable')sysDead=true;fin()};
    tm=setTimeout(fin,3200+s.length*360);
    try{speechSynthesis.speak(u)}catch(e){sysDead=true;fin()}
  });
}
function ttsUrl(ep){
  let u=String(ep||'').trim().replace(/\/+$/,'');
  if(!u)return'';
  if(/\/audio\/speech$/i.test(u))return u;
  if(!/\/v\d+[a-z]*$/i.test(u))u+='/v1';
  return u+'/audio/speech';
}
async function cloudFetchTTS(s,cs,signal){if(window._ibSingTTS){var _sgA=await window._ibSingTTS(s,cs,signal);if(_sgA)return _sgA}/* 手机端 v712：带【唱】的那条另走拼接那条路（见语气包 _ibSingTTS） */
  const prov=(cs&&cs.provider)||'oai';
  var _tn='';try{var _tm9=String(s||'').match(/^\s*【语气[:：]\s*([^】]{1,6})】\s*/);if(_tm9){_tn=_tm9[1].trim();s=String(s).slice(_tm9[0].length)}else if(window._ibToneHint){_tn=String(window._ibToneHint)}}catch(e){}try{window._ibToneHint=''}catch(e){}var _tone=(typeof window._ibToneMap==='function')?window._ibToneMap(_tn):null;/* 语气：标签只到这里，剥掉再按引擎映射 */if(prov!=='el'){try{if(window._ibReactStripM)s=window._ibReactStripM(s)}catch(e){}}/* 手机端 v712 同步：句中声音只有 ElevenLabs v3 / v4 认，别家剥掉免得念出来 */
  let res;
  if(prov==='el'){
    if(!cs.key)throw new Error('未配置 ElevenLabs Key');
    if(!cs.voice)throw new Error('ElevenLabs 需在「音色」填 voice_id');
    let base=String(cs.ep||'').trim().replace(/\/+$/,'')||'https://api.elevenlabs.io';
    if(!/\/v\d+$/i.test(base))base+='/v1';
    const u=base+'/text-to-speech/'+encodeURIComponent(cs.voice)+'?output_format=mp3_44100_128';
    res=await fetch(u,{method:'POST',headers:{'xi-api-key':cs.key,'Content-Type':'application/json'},body:JSON.stringify((function(){var _md=String(cs.model||'eleven_multilingual_v2'),_g=window._ibElGenM?window._ibElGenM(_md):(/v3/i.test(_md)?3:2),_tg=(_tone&&_tone.el)?(_g>=4?String((_tone.el.t4!=null?_tone.el.t4:_tone.el.tag)||''):(_g===3?String(_tone.el.tag||''):'')):'',_tx=window._ibReactElM?window._ibReactElM(s,_g):s;return Object.assign({text:(_tg?_tg+' ':'')+_tx,model_id:_md},(_tone&&_tone.el&&_g<3)?{voice_settings:{stability:_tone.el.stab,similarity_boost:0.75,style:_tone.el.style,use_speaker_boost:true}}:{})})()),signal:signal});
  }else if(prov==='mm'){
    if(!cs.key)throw new Error('未配置 MiniMax Key');
    
    let base=String(cs.ep||'').trim().replace(/\/+$/,'')||'https://api.minimax.chat';
    if(!/\/v\d+$/i.test(base))base+='/v1';
    const rr0=Math.max(0.5,Math.min(2,parseFloat(cs.rate)||1));
    res=await fetch(base+'/t2a_v2'+(cs.gid?('?GroupId='+encodeURIComponent(cs.gid)):''),{method:'POST',headers:{'Authorization':'Bearer '+cs.key,'Content-Type':'application/json'},body:JSON.stringify({model:(cs.model||'speech-02-turbo'),text:s,stream:false,voice_setting:Object.assign({voice_id:(cs.voice||'female-shaonv'),speed:rr0},(_tone&&_tone.mm)?{emotion:_tone.mm}:{}),audio_setting:{format:'mp3',sample_rate:32000}}),signal:signal});
  }else if(prov==='az'){
    if(!cs.key)throw new Error('未配置 Azure 密钥');
    let base=String(cs.ep||'').trim().replace(/\/+$/,'');
    if(!base)throw new Error('Azure 需在 Endpoint 填区域端点（如 https://eastasia.tts.speech.microsoft.com/cognitiveservices/v1）');
    if(!/\/cognitiveservices\/v1$/i.test(base))base+='/cognitiveservices/v1';
    const voA=cs.voice||'zh-CN-XiaoxiaoNeural';
    const lgA=(/^([a-z]{2,3}-[A-Za-z]{2,4})/.exec(voA)||[])[1]||'zh-CN';
    const rrA=Math.max(0.5,Math.min(2,parseFloat(cs.rate)||1));
    const escX=function(x){return String(x).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')};
    const ssml='<speak version="1.0" xmlns:mstts="https://www.w3.org/2001/mstts" xml:lang="'+lgA+'"><voice name="'+escX(voA)+'">'+((_tone&&_tone.az)?('<mstts:express-as style="'+_tone.az+'">'):'')+'<prosody rate="'+Math.round((rrA-1)*100)+'%">'+escX(s)+'</prosody>'+((_tone&&_tone.az)?'</mstts:express-as>':'')+'</voice></speak>';
    res=await fetch(base,{method:'POST',headers:{'Ocp-Apim-Subscription-Key':cs.key,'Content-Type':'application/ssml+xml','X-Microsoft-OutputFormat':'audio-24khz-48kbitrate-mono-mp3'},body:ssml,signal:signal});
  }else if(prov==='doubao'){
    const kd9=String(cs.key||'').trim();let ki9=kd9.indexOf(':');if(ki9<0)ki9=kd9.indexOf('|');
    if(!kd9||ki9<=0)throw new Error('豆包需在 Key 栏填「appid:access_token」（中间英文冒号）');
    const appid9=kd9.slice(0,ki9).trim(),tok9=kd9.slice(ki9+1).trim();
    if(!cs.voice)throw new Error('豆包需在「音色」填 voice_type');
    let baseD=String(cs.ep||'').trim().replace(/\/+$/,'')||'https://openspeech.bytedance.com';
    const urlD=/\/api\/v1\/tts$/i.test(baseD)?baseD:baseD+'/api/v1/tts';
    const rrD=Math.max(0.5,Math.min(2,parseFloat(cs.rate)||1));
    const bodyD={app:{appid:appid9,token:tok9,cluster:(cs.model||'volcano_tts')},user:{uid:'ib_user'},audio:{voice_type:cs.voice,encoding:'mp3',speed_ratio:rrD},request:{reqid:'ib'+Date.now()+'_'+Math.floor(Math.random()*1e6),text:s,operation:'query'}};
    const hdrD={'Authorization':'Bearer;'+tok9,'Content-Type':'application/json'};
    let jD=null;
    try{res=await fetch(urlD,{method:'POST',headers:hdrD,body:JSON.stringify(bodyD),signal:signal});if(!res.ok)throw new Error('HTTP '+res.status);jD=await res.json()}
    catch(eD9){const C9=window.Capacitor,H9=(C9&&C9.isNativePlatform&&C9.isNativePlatform())?(C9.Plugins&&C9.Plugins.CapacitorHttp):null;
      if(!H9||typeof H9.request!=='function')throw eD9;
      const n9=await H9.request({url:urlD,method:'POST',headers:hdrD,data:bodyD,connectTimeout:22000,readTimeout:22000});
      jD=(typeof n9.data==='string')?JSON.parse(n9.data):n9.data}
    if(!jD||jD.code!==3000||!jD.data)throw new Error('豆包 TTS：'+String((jD&&(jD.message||jD.code))||'返回异常').slice(0,60));
    const bs9=atob(String(jD.data)),u89=new Uint8Array(bs9.length);for(let i9=0;i9<bs9.length;i9++)u89[i9]=bs9.charCodeAt(i9);
    return u89.buffer;
  }else if(prov==='ali'){
    if(!cs.key)throw new Error('未配置阿里云 DashScope Key');
    let base=String(cs.ep||'').trim().replace(/\/+$/,'')||'https://dashscope.aliyuncs.com';
    const r1=await fetch(base+'/api/v1/services/aigc/multimodal-generation/generation',{method:'POST',headers:{'Authorization':'Bearer '+cs.key,'Content-Type':'application/json'},body:JSON.stringify({model:(cs.model||'qwen-tts'),input:{text:s,voice:(cs.voice||'Cherry')}}),signal:signal});
    const raw1=await r1.text();
    if(!r1.ok)throw new Error('HTTP '+r1.status+(raw1?' · '+raw1.slice(0,80):''));
    let j1=null;try{j1=JSON.parse(raw1)}catch(e){}
    const au=j1&&j1.output&&j1.output.audio&&(j1.output.audio.url||j1.output.audio.data);
    if(!au)throw new Error('阿里云未返回音频'+((j1&&j1.message)?('：'+String(j1.message).slice(0,60)):''));
    if(!/^https?:/i.test(au)){const bsA=atob(String(au).replace(/\s+/g,''));const u8A=new Uint8Array(bsA.length);for(let i4=0;i4<bsA.length;i4++)u8A[i4]=bsA.charCodeAt(i4);return u8A.buffer}
    res=await fetch(au,{signal:signal});
  }else{
    const u=ttsUrl(cs.ep);
    if(!u||!cs.key)throw new Error('未配置云端音色（Endpoint / Key）');
    const body={model:cs.model||'',input:s,response_format:'mp3'};
    if(cs.voice)body.voice=cs.voice;
    const rr=parseFloat(cs.rate);if(rr&&rr!==1)body.speed=Math.max(0.5,Math.min(2,rr));
    res=await fetch(u,{method:'POST',headers:{'Authorization':'Bearer '+cs.key,'Content-Type':'application/json'},body:JSON.stringify(body),signal:signal});
  }
  if(!res.ok){let raw='';try{raw=await res.text()}catch(e){}throw new Error('HTTP '+res.status+(raw?' · '+raw.slice(0,80):''))}
  if(prov==='mm'){
    const raw=await res.text();
    let j=null;try{j=JSON.parse(raw)}catch(e){}
    const hx=j&&j.data&&j.data.audio;
    if(!hx)throw new Error('MiniMax 未返回音频'+((j&&j.base_resp&&j.base_resp.status_msg)?('：'+String(j.base_resp.status_msg).slice(0,60)):''));
    let ab=_ibcHexToBuf(hx);
    if(!ab||ab.byteLength<200){try{const bs=atob(String(hx).replace(/\s+/g,''));const u8=new Uint8Array(bs.length);for(let i2=0;i2<bs.length;i2++)u8[i2]=bs.charCodeAt(i2);ab=u8.buffer}catch(e){}}
    if(!ab||ab.byteLength<200)throw new Error('MiniMax 音频解码失败');
    return ab;
  }
  return await res.arrayBuffer();
}
async function speakCloud(s,cs){
  const g=speakGen;/* 代际号：打断/挂断后作废迟到的音频 */
  const ac=new AbortController();ttsAc=ac;const tm=setTimeout(function(){ac.abort()},22000);
  let ab;
  try{ab=await cloudFetchTTS(s,cs,ac.signal)}
  catch(err){clearTimeout(tm);if(ttsAc===ac)ttsAc=null;if(g!==speakGen||!isOpen)throw new Error('已打断');
    const ms=String((err&&err.message)||'');
    if(err&&err.name==='AbortError')throw new Error('超时');
    if(/未配置|需填|需在|未返回|^HTTP |MiniMax|Azure|阿里|解码/.test(ms))throw new Error(ms);/* 手机端：#5 */
    throw new Error('网络或跨域拦截（接口需允许 CORS）')}
  clearTimeout(tm);if(ttsAc===ac)ttsAc=null;
  if(g!==speakGen||!isOpen)throw new Error('已打断');
  if(!ab||ab.byteLength<200)throw new Error('返回音频为空');
  const buf=await new Promise(function(ok,bad){try{ctx.decodeAudioData(ab.slice(0),ok,bad)}catch(e){bad(e)}});
  if(g!==speakGen||!isOpen)throw new Error('已打断');
  try{if(cs&&cs.voiceKeep!=='off'&&!window.__ibCallNoClipArchive){
    if(_vbCol&&_vbCol.fid!==(_voiceFid||''))_vbFlushV9();
    if(!_vbCol)_vbCol={fid:(_voiceFid||''),clips:[]};
    var b64V=_abB64V9(ab);
    if(b64V&&_vbCol.clips.length<200)_vbCol.clips.push({d:_vbMimeV9(ab)+b64V,s:Math.max(1,Math.round((buf&&buf.duration)||1)),x:String(s||'').replace(/^(?:\s*【(?:语气[:：][^】]{1,6}|唱)】)+\s*/,'').slice(0,80)});/* 手机端 v713：记句首文字时去掉补上的【语气】【唱】，挂回消息时才对得上原文 */
  }}catch(eV9){}
  await new Promise(function(resv){
    let done=false,sf=0;
    const fin=function(){if(done)return;done=true;clearTimeout(sf);curSrc=null;resv()};
    let src;
    try{src=ctx.createBufferSource();src.buffer=buf;src.connect(outGain)}catch(e){fin();return}
    try{if(outGain&&outGain.gain)outGain.gain.value=Math.max(0.1,Math.min(1,parseFloat(cs.vol)||1))}catch(e){}/* 手机端：#1 音量 */
    curSrc=src;
    let du=buf.duration;
    try{if(/^(el|ali)$/.test((cs&&cs.provider)||'oai')){const rrE=Math.max(0.5,Math.min(2,parseFloat(cs.rate)||1));if(rrE!==1){src.playbackRate.value=rrE;du=buf.duration/rrE}}}catch(e){}/* v138-c：①ElevenLabs 无服务端语速，本机变速 */
    sf=setTimeout(fin,du*1000+2500);
    src.onended=fin;
    try{src.start(0)}catch(e){fin()}
  });
}
function interrupt(why){
  if(!isOpen)return;
  try{_vbFlushV9()}catch(eV9){}
  speakGen++;try{if(ttsAc)ttsAc.abort()}catch(e){}
  dropStream=true;q.length=0;lastSaid='';
  try{if('speechSynthesis' in window)speechSynthesis.cancel()}catch(e){}
  try{if(curSrc)curSrc.stop(0)}catch(e){}
  try{if(_sendKeys.has(myKey)){const c=_acMap[myKey];if(c)c.abort()}}catch(e){}
  turnBusy=false;hbGen++;hbLastUser=Date.now();/* v174：①打断＝你在动作，作废在途心跳 */
  setCap('','已打断');
  setState('listen',muted?'已关闭麦克风':'正在听…');
}
function toggleMute(){
  muted=!muted;
  vad.voiced=false;vad.voMs=0;vad.siMs=0;utterStart=-1;
  try{UI.mute.classList.toggle('on',muted);UI.mute.innerHTML=muted?MIC_OFF:MIC_ON}catch(e){}
  if(state==='listen'||state==='rec')setState('listen',muted?'已关闭麦克风':'正在听…');
}
function doTypeSend(){
  try{
    var v=String((UI.typeIn&&UI.typeIn.value)||'').trim();
    if(!v)return;
    UI.typeIn.value='';try{UI.type.hidden=true}catch(e){}
    if(speaking||q.length||state==='speak'||state==='think')interrupt('type');
    vad.voiced=false;vad.voMs=0;vad.siMs=0;utterStart=-1;
    setCap('你：'+v,'');
    sendOut(v);
  }catch(e){}
}
function _rowTs(el){try{var r=el.closest('.m');var m9=/^msg_(\d+)/.exec((r&&r.dataset&&r.dataset.id)||'');return m9?+m9[1]:0}catch(e){return 0}}
function confAct(title,idx,which){/* v138-c：④确认条＝替你按下聊天里那张卡的按钮；元素现查现按，卡片重绘不串位 */
  try{
    var cards=document.querySelectorAll('#cv-msgs .ws-op-card.pending');
    var hit=null,pool=[];
    for(var i=0;i<cards.length;i++){
      if(_rowTs(cards[i])<t0)continue;
      var bt=cards[i].querySelector('.ws-op-btns');if(!bt)continue;
      var bs=bt.querySelectorAll('button');if(bs.length<2)continue;
      var tt='';try{var b=cards[i].querySelector('.ws-op-text b');tt=String((b&&b.textContent)||(cards[i].querySelector('.ws-op-text')||{}).textContent||'')}catch(e){}
      var it={t:String(tt||'').slice(0,40),bs:bs};pool.push(it);
      if(!hit&&title&&it.t===title)hit=it;
    }
    if(!hit)hit=pool[Math.min(idx,pool.length-1)]||null;
    if(!hit)return;
    (which==='ok'?hit.bs[0]:hit.bs[1]).click();
  }catch(e){}
}
function confScan(){
  try{
    var box=UI.conf;if(!box)return;
    var rows=[];
    var cards=document.querySelectorAll('#cv-msgs .ws-op-card.pending');
    for(var i=0;i<cards.length;i++){
      if(_rowTs(cards[i])<t0)continue;
      var bt=cards[i].querySelector('.ws-op-btns');if(!bt)continue;
      var bs=bt.querySelectorAll('button');if(bs.length<2)continue;
      var tt='';try{var b=cards[i].querySelector('.ws-op-text b');tt=String((b&&b.textContent)||(cards[i].querySelector('.ws-op-text')||{}).textContent||'')}catch(e){}
      rows.push(String(tt||'待确认的调用').slice(0,40));
    }
    var payN=0;var pcs=document.querySelectorAll('#cv-msgs .pr-card');
    for(var k=0;k<pcs.length;k++){if(_rowTs(pcs[k])>=t0&&!/\b(paid|declined)\b/.test(pcs[k].className))payN++}
    if(!rows.length&&!payN){if(!box.hidden){box.hidden=true;box.innerHTML=''}_confSig='';return}
    var sig=rows.join('|')+'#'+payN;
    if(sig===_confSig&&!box.hidden)return;
    _confSig=sig;box.innerHTML='';
    rows.forEach(function(t,ix){
      var d=document.createElement('div');d.className='ibc-conf-row';
      var s1=document.createElement('span');s1.className='ibc-conf-t';s1.textContent=t;
      var b1=document.createElement('button');b1.type='button';b1.className='ibc-cb ok';b1.textContent='执行';
      b1.addEventListener('click',function(){confAct(t,ix,'ok')});
      var b2=document.createElement('button');b2.type='button';b2.className='ibc-cb';b2.textContent='跳过';
      b2.addEventListener('click',function(){confAct(t,ix,'no')});
      d.appendChild(s1);d.appendChild(b1);d.appendChild(b2);box.appendChild(d);
    });
    if(payN){var p=document.createElement('div');p.className='ibc-conf-row pay';p.textContent='TA 发起了 '+payN+' 笔 AI付——支付要你亲手在支付宝完成，请挂断后在聊天里处理';box.appendChild(p)}
    box.hidden=false;
  }catch(e){}
}
function _hbTick(){
  if(!isOpen||!_callS||_callS.hb!==true)return;
  if(cfg&&cfg._group)return;
  if(hbBusy||hbCount>=10)return;
  if(state!=='listen'||speaking||q.length||turnBusy)return;
  if(_sendKeys.has(myKey))return;
  var sec=Math.max(20,Math.min(600,parseInt(_callS.hbSec)||45));
  var from=Math.max(hbLastUser||0,hbLastAi||0,t0||0);
  if(hbJitKey!==from||hbJit<0){hbJitKey=from;hbJit=Math.random()*sec*0.9;if(Math.random()<0.12)hbJit+=sec*0.6}
  if(Date.now()-from<(sec+hbJit)*1000)return;
  _hbFire();
}
async function _hbFire(){
  hbBusy=true;var g=++hbGen,c=cfg,th=threadId;
  try{
    if(!c||!c.apiKey)return;
    var about=null;try{about=await loadAbout()}catch(e){}
    var meN=(about&&about.name)||'用户';
    var ctx='当前时间：'+new Date().toLocaleString('zh-CN',{year:'numeric',month:'long',day:'numeric',weekday:'long',hour:'2-digit',minute:'2-digit'})+'。\n';
    if(c.relationship)ctx+='你和对方的关系是：'+c.relationship+'。\n';
    var seal=th?Number((_activeThread&&_activeThread.id===th&&_activeThread.sealTimestamp)||0):Number(c.sealTimestamp||0),hist=[];/* v174：⑧频道用频道封档线 */
    try{hist=(await dbGetByIndex('chatMessages','byFriend',c.id)).filter(function(m){return String(m.threadId||'')===String(th||'')&&(m.timestamp||0)>seal&&!m.callFold}).sort(function(a,b){return (a.timestamp||0)-(b.timestamp||0)}).slice(-10)}catch(e){}
    if(hist.length){ctx+='\n【最近的对话（含这次通话里已经说过的话）】\n';hist.forEach(function(m){ctx+=(m.gift?_giftLineM(m):((m.role==='user'?meN:cfgName(c))+'：'+String(m.content||(m.voice?'[语音消息]':'')).replace(/^\[(?:语音|视频)通话\] /,'').slice(0,160)))+'\n'})}
    var quiet=Math.max(0,Math.round((Date.now()-Math.max(hbLastUser||0,hbLastAi||0,t0||0))/1000));
    var hbStyles=['接着刚才的话题往下说一点，或者补一句你刚想到的','随口说说你此刻在想什么、在做什么，不必提问','轻轻问一句对方在干什么、是不是走神了','说点无关紧要的闲话，像电话那头的人自言自语','对TA主动说一句话吧——一声哼、一句嘟囔、叫一声 TA 的名字、一句温柔的话语，询问TA还在不在'];
    var hbStyle=hbStyles[Math.floor(Math.random()*hbStyles.length)];
    ctx+='\n你们正在语音通话中，电话没有挂断，但已经安静了大约 '+quiet+' 秒——对方一直没有说话'+(hbCount?'；在这之前你已经主动开口 '+hbCount+' 次，对方都没有回应，别再重复同样的问法，语气可以更随意、更短，也可以只是陪着不催':'')+'。\n请像真的在打电话一样自然地主动说一句（这次的方向：'+hbStyle+'）：口语、简短，一两句以内，不要客套、不要总结、不要一上来就问"在吗"；不要用列表、标题、表格、括号动作描写，不要输出任何标签或说明，直接输出你要说的话。';
    if(langMode&&typeof _callLangClause==='function')ctx+=_callLangClause(langMode);
    var ac=new AbortController();var pa=(typeof mpAi==='function')?mpAi(c):undefined;
    var r=await callAI(Object.assign({},c,{thinkingEnabled:false,streaming:false}),[{role:'user',content:ctx}],(c.systemPrompt||'').trim(),function(){},ac.signal,pa);
    var t=String((r&&r.t)||'').replace(/<think(?:ing)?>[\s\S]*?<\/think(?:ing)?>/gi,'').trim();
    if(!t)return;
    if(g!==hbGen||!isOpen||state!=='listen'||speaking||q.length||turnBusy||_sendKeys.has(myKey))return;/* 撞车即弃：生成期间你开口 / 打字 / 挂断了 */
    if(!_activeCfg||_activeCfg.id!==c.id||((_activeThread?_activeThread.id:'')!==(th||'')))return;
    var am={id:'msg_'+Date.now()+'_chb',role:'assistant',content:t.slice(0,600),friendId:c.id,senderName:cfgName(c),timestamp:Date.now(),proactive:true,callHb:true};
    if(th)am.threadId=th;
    await dbPut('chatMessages',am);
    try{_msgs.push(am);var bx=convEl('cv-msgs');if(bx){var em=bx.querySelector('.empty');if(em)em.remove();bx.appendChild(buildMsgEl(am,_msgs[_msgs.length-2]||null));pinBottom()}}catch(e){}
    hbCount++;lastTurnT=Date.now();
    if(langMode){rawCur=0;feedLang(t,true);rawCur=0}
    else{var sn=_ibcSpeechSan(t),rr=_ibcSplit(sn,0,true);for(var i=0;i<rr.sents.length;i++)enq(rr.sents[i])}
    try{_friendsBump()}catch(e){}
  }catch(e){}finally{hbBusy=false}
}
function startTimer(){
  stopTimer();
  timerIv=setInterval(function(){
    if(!isOpen)return;
    const sec=Math.max(0,Math.round((Date.now()-t0)/1000));
    try{UI.timer.textContent=fmtDur(sec)}catch(e){}
    try{if(_min9){if(_pillT)_pillT.textContent=fmtDur(sec);if(_pill)_pill.dataset.st=state;if(_vw&&!_vw.hidden&&_vwT)_vwT.textContent=fmtDur(sec)}}catch(e){}try{refreshColors()}catch(e){}/* 手机端：#4 胶囊随动；#3 通话中切主题波形跟色 */
    try{confScan()}catch(e){}/* v138-c：④确认条随心跳刷新 */
    try{_hbTick()}catch(e){}/* v174：①通话心跳 */
    /* 看门狗：请求失败等异常路径若没走到回合结束钩子，别卡死在「在想」 */
    try{if(turnBusy&&!speaking&&!q.length&&state==='think'&&!_sendKeys.has(myKey)&&Date.now()-lastTurnT>3000){turnBusy=false;setState('listen',muted?'已关闭麦克风':'正在听…')}}catch(e){}
  },500);
}
function stopTimer(){if(timerIv){clearInterval(timerIv);timerIv=0}}

let fakeT=0,waveLvl=0,wavePh=0,_wvB9=null;
function _wvBuf9(n){if(!_wvB9||_wvB9.length!==n)_wvB9=new Uint8Array(n);return _wvB9}/* 手机端 #2d：每帧 new Uint8Array→复用缓冲，掐掉 60fps 的分配/GC 底噪 */
function _ibcLvl(data){/* 波形样本 → 0–1 峰值电平 */
  if(!data)return 0;
  let mx=0;for(let i=0;i<data.length;i+=2){const v=Math.abs(data[i]-128);if(v>mx)mx=v}
  return Math.min(1,mx/96);
}
function fakeLvl(a){fakeT+=0.05;return a*(0.62+0.38*Math.sin(fakeT*2.3)*Math.sin(fakeT*0.7+1.4))}
function loop(){
  if(!isOpen){raf=0;return}
  raf=requestAnimationFrame(loop);
  if(_min9)return;/* 手机端：#4 悬浮态不画 */
  const cv=UI.wave;if(!cv||!cv.width)return;
  const g=cv.getContext('2d');if(!g)return;
  const W=cv.width,H=cv.height,mid=H/2;
  
  let target=0;
  if(state==='speak'){
    if(curSrc&&anaOut){const d2=_wvBuf9(anaOut.fftSize);anaOut.getByteTimeDomainData(d2);target=_ibcLvl(d2)}
    else target=Math.max(0.2,fakeLvl(0.85));
  }else if(state==='think')target=Math.max(0.05,fakeLvl(0.13));
  else if(muted)target=0.04;
  else if(anaMic){const d3=_wvBuf9(anaMic.fftSize);anaMic.getByteTimeDomainData(d3);target=_ibcLvl(d3)}
  else target=0.06;
  waveLvl+=(target-waveLvl)*(target>waveLvl?0.5:0.08);
  wavePh+=0.055+waveLvl*0.11;
  try{_ibcDrawAvWave(state==='speak'?target:(state==='think'?0.14:0.07))}catch(e){}/* v174：③头像后声波只随 TA 说话的电平走 */
  
  g.clearRect(0,0,W,H);
  const N=56,gap=W/N,bw=Math.max(2,gap*0.42),r=Math.min(bw/2,H*0.08);
  const base=Math.max(1.5,H*0.05),amp=H*0.44*(0.1+0.9*waveLvl);
  g.fillStyle=_ibcBarFill(g,W,H);/* 手机端：明亮模式改白＋浅蓝（中央偏白、两端浅蓝），暗色照旧主题强调色 */
  for(let i2=0;i2<N;i2++){
    const t=i2/(N-1),cx2=t*2-1;
    const env=0.2+0.8*Math.exp(-cx2*cx2*3.1);
    const n1=Math.sin(wavePh*1.35+i2*0.52),n2=Math.sin(wavePh*0.62+i2*0.23+1.7),n3=Math.sin(wavePh*2.3+i2*0.91+4.1);
    const h=Math.max(base,base+amp*env*Math.abs(0.55*n1+0.3*n2+0.15*n3));
    const x=gap*i2+(gap-bw)/2,y=mid-h;
    if(env>0.86&&waveLvl>0.08){const gw=bw*2.1,gx=x-(gw-bw)/2;g.globalAlpha=0.09+0.2*waveLvl;
      if(g.roundRect){g.beginPath();g.roundRect(gx,y,gw,h*2,gw/2);g.fill()}else g.fillRect(gx,y,gw,h*2)}
    g.globalAlpha=(0.24+(_ibcLight()?0.14:0))+0.66*env*(0.35+0.65*waveLvl);
    if(g.roundRect){g.beginPath();g.roundRect(x,y,bw,h*2,r);g.fill()}
    else g.fillRect(x,y,bw,h*2);
  }
  g.globalAlpha=1;
}

var _avwGrd=null,_avwGrdKey='',_avwGlow=null,_barGrd=null,_barGrdKey='';
function _ibcLight(){try{return !document.body.classList.contains('theme-infernal')}catch(e){return true}}
function _ibcBarFill(g,W,H){if(window._ibcWvRGB){var _g9=g.createLinearGradient(0,0,W,0),_c9=window._ibcWvRGB;_g9.addColorStop(0,'rgba('+_c9+',.5)');_g9.addColorStop(.5,'rgba('+_c9+',1)');_g9.addColorStop(1,'rgba('+_c9+',.5)');return _g9}/* v286-p：声波跟「通话」文字色 */if(!_ibcLight())return accCol;var key=W+'|'+H;if(_barGrdKey!==key||!_barGrd){_barGrd=g.createLinearGradient(0,0,W,0);_barGrd.addColorStop(0,'#9dbbe2');_barGrd.addColorStop(0.5,'#f7faff');_barGrd.addColorStop(1,'#9dbbe2');_barGrdKey=key}return _barGrd}
function _ibcRgb(c,fb){try{var m=String(c||'').trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);if(m){var h=m[1];if(h.length===3)h=h[0]+h[0]+h[1]+h[1]+h[2]+h[2];return parseInt(h.slice(0,2),16)+','+parseInt(h.slice(2,4),16)+','+parseInt(h.slice(4,6),16)}var r=String(c||'').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);if(r)return r[1]+','+r[2]+','+r[3]}catch(e){}return fb}
function _ibcDrawAvWave(lvlT){
  var cv=UI.avw;if(!cv||!cv.width)return;
  var g=cv.getContext('2d');if(!g)return;
  avLvl+=(lvlT-avLvl)*(lvlT>avLvl?0.32:0.06);
  var rm=false;try{rm=document.body.classList.contains('ib-reduce')||(window.matchMedia&&window.matchMedia('(prefers-reduced-motion: reduce)').matches)}catch(e){}
  if(!rm)avPh+=0.014+avLvl*0.075;
  var W=cv.width,H=cv.height,mid=H/2,dark=false;
  try{dark=document.body.classList.contains('theme-infernal')}catch(e){}
  var col=dark?_ibcRgb(accCol,'150,190,232'):'255,255,255',colG=dark?col:'255,255,255',key=W+'|'+col+'|'+colG;
  if(_avwGrdKey!==key||!_avwGrd){_avwGrd=g.createLinearGradient(0,0,W,0);_avwGrd.addColorStop(0,'rgba('+col+',0)');_avwGrd.addColorStop(0.14,'rgba('+col+',1)');_avwGrd.addColorStop(0.86,'rgba('+col+',1)');_avwGrd.addColorStop(1,'rgba('+col+',0)');_avwGlow=g.createLinearGradient(0,0,W,0);_avwGlow.addColorStop(0,'rgba('+colG+',0)');_avwGlow.addColorStop(0.14,'rgba('+colG+',1)');_avwGlow.addColorStop(0.86,'rgba('+colG+',1)');_avwGlow.addColorStop(1,'rgba('+colG+',0)');_avwGrdKey=key}
  g.clearRect(0,0,W,H);
  var A=H*0.36*(0.12+0.88*avLvl),N=84,dpr=W/Math.max(1,cv.clientWidth||W);
  var L=[{f:1.55,k:1,p:0,sp:1},{f:1.15,k:0.78,p:2.1,sp:-0.8},{f:1.95,k:0.62,p:4.2,sp:1.35}];
  g.lineCap='round';g.lineJoin='round';g.strokeStyle=_avwGrd;
  for(var li=0;li<L.length;li++){var ln=L[li];
    g.beginPath();
    for(var j=0;j<=N;j++){var t=j/N,x=t*W,env=Math.pow(Math.sin(Math.PI*t),1.15);
      var y=mid+A*ln.k*env*Math.sin(2*Math.PI*ln.f*t+ln.p+avPh*ln.sp);
      if(j)g.lineTo(x,y);else g.moveTo(x,y)}
    g.strokeStyle=_avwGlow||_avwGrd;g.lineWidth=(dark?5.5:6.5)*dpr;g.globalAlpha=dark?(0.05+0.1*avLvl):(0.14+0.2*avLvl);g.stroke();
    g.strokeStyle=_avwGrd;g.lineWidth=(li?1.3:1.6)*dpr;g.globalAlpha=dark?((li?0.3:0.42)+0.3*avLvl):((li?0.62:0.82)+0.18*avLvl);g.stroke();/* 手机端：明亮模式白线需更实、浅蓝柔光略宽略亮才看得出 */
  }
  g.globalAlpha=1;
}
function cleanupAudio(){
  try{if(proc){proc.onaudioprocess=null;proc.disconnect()}}catch(e){}
  try{if(srcNode)srcNode.disconnect()}catch(e){}
  try{if(muteGain)muteGain.disconnect()}catch(e){}
  try{if(anaMic)anaMic.disconnect()}catch(e){}
  try{if(outGain)outGain.disconnect()}catch(e){}
  try{if(anaOut)anaOut.disconnect()}catch(e){}
  try{if(stream)stream.getTracks().forEach(function(t){t.stop()})}catch(e){}
  stream=null;proc=null;srcNode=null;muteGain=null;anaMic=null;anaOut=null;outGain=null;curSrc=null;
}

function _dmReset(){try{var _dw=UI.dmw||UI.dm;if(_dw)_dw.innerHTML='';_dmLast=null;_dmHold=false}catch(e){}}
function _dmPush(who,text){
  try{
    var _dw=UI.dmw||UI.dm;if(!_dw||!text)return;
    if(_dmLast&&_dmLast.who===who&&_dmLast.text===text)return;_dmLast={who:who,text:String(text)};
    var d=document.createElement('div');d.className='ibc-dmi'+(who==='me'?' me':'');
    var t=String(text),i=t.indexOf(':');
    if(i>0&&i<14){var b=document.createElement('b');b.className='ibc-dmn';b.textContent=t.slice(0,i);d.appendChild(b);d.appendChild(document.createTextNode(t.slice(i+1)))}
    else d.appendChild(document.createTextNode(t));
    _dw.appendChild(d);if(!_dmHold)try{_dw.scrollTop=_dw.scrollHeight}catch(e){}
    while(_dw.children.length>60)_dw.removeChild(_dw.firstChild);/* 手机端：可回看，上限 60 条 */
  }catch(e){}
}
function _vidFrame(edge,q){/* 手机端：抓当前帧（大窗或小窗谁活着用谁；前置纠镜像） */
  try{
    var v=(UI.cam&&UI.cam.videoWidth)?UI.cam:((_vwV&&_vwV.videoWidth)?_vwV:null);
    if(!v)return '';
    var sc=Math.min(1,(edge||512)/Math.max(v.videoWidth,v.videoHeight));
    var cv=document.createElement('canvas');cv.width=Math.max(2,Math.round(v.videoWidth*sc));cv.height=Math.max(2,Math.round(v.videoHeight*sc));
    var g=cv.getContext('2d');
    if(v.classList.contains('mir')){g.translate(cv.width,0);g.scale(-1,1)}
    g.drawImage(v,0,0,cv.width,cv.height);
    return cv.toDataURL('image/jpeg',q||0.72);
  }catch(e){return ''}
}
function _vidQPick(cs){var v=_vidQNormM(cs&&cs.vidQ);return v==='l'?{e:384,q:0.6}:(v==='h'?{e:768,q:0.8}:{e:512,q:0.72})}/* 手机端：画质三档 */
function _dooSpawn(kind,x,y){/* 手机端：贴一枚装饰，5.8s 自散 */
  try{
    if(!UI.doo)return;
    var MAP={heart:'❤️',star:'⭐',sparkle:'✨',flower:'🌸',note:'🎵'};
    var sp=document.createElement('span');sp.textContent=MAP[String(kind||'').toLowerCase()]||'✨';
    x=parseFloat(x);y=parseFloat(y);
    if(!(x>=0&&x<=1))x=0.5;if(!(y>=0&&y<=1))y=0.35;
    sp.style.left=(Math.max(0.04,Math.min(0.96,x))*100)+'%';sp.style.top=(Math.max(0.06,Math.min(0.94,y))*100)+'%';
    UI.doo.appendChild(sp);
    while(UI.doo.children.length>12)UI.doo.removeChild(UI.doo.firstChild);
    setTimeout(function(){try{sp.remove()}catch(e){}},5800);
  }catch(e){}
}
var _fxQ=[],_fxP=[],_fxS=[],_fxRun=false,_fxNext=0,_fxLast=0,_fxEl=null;
var _FXGAP={fireworks:1300,meteor:2600,galaxy:8600};/* 同种类相邻两场的起始间隔 ms */
function _fxMount(){
  try{
    if(!_fxEl){_fxEl=document.createElement('canvas');_fxEl.className='ibc-fx';_fxEl.setAttribute('aria-hidden','true')}
    var want=_min9?document.body:UI.root;if(!want)return null;
    if(_fxEl.parentNode!==want){if(_min9)want.appendChild(_fxEl);else{var ref=UI.doo;if(ref&&ref.parentNode===want)want.insertBefore(_fxEl,ref.nextSibling);else want.appendChild(_fxEl)}}
    var dpr=Math.min(2,window.devicePixelRatio||1),w=window.innerWidth,h=window.innerHeight;
    if(_fxEl.width!==Math.round(w*dpr)||_fxEl.height!==Math.round(h*dpr)){_fxEl.width=Math.round(w*dpr);_fxEl.height=Math.round(h*dpr)}
    _fxEl._dpr=dpr;return _fxEl;
  }catch(e){return null}
}
function _fxChatVisible(){/* 小窗态只在对话界面可见时放：#conv 打开且屏幕中部命中的元素属于它（锁屏 / 其它页盖上去即停） */
  try{
    var cv=document.getElementById('conv');if(!cv||!cv.classList.contains('open')||!document.body.classList.contains('on-conv'))return false;
    var r=cv.getBoundingClientRect();if(!(r.width>0&&r.height>0))return false;
    var el=document.elementFromPoint(Math.round(window.innerWidth/2),Math.round(window.innerHeight*0.6));
    if(!el)return true;return !!(el.closest&&el.closest('#conv'));
  }catch(e){return true}
}
function _fxCanPlay(){try{if(!isOpen||!vidOn)return false;if(document.visibilityState==='hidden')return false;return _min9?_fxChatVisible():true}catch(e){return false}}
function _fxReset(){try{_fxQ.length=0;_fxP.length=0;_fxS.length=0;_fxRun=false;_fxGlow(false);if(_fxEl){var g=_fxEl.getContext('2d');if(g)g.clearRect(0,0,_fxEl.width,_fxEl.height);_fxEl.classList.remove('on')}}catch(e){}}
function _fxQueue(kind,n){
  try{
    if(!_fxCanPlay())return;
    if(window.matchMedia&&window.matchMedia('(prefers-reduced-motion:reduce)').matches)return;
    n=Math.max(1,Math.min(10,parseInt(n,10)||1));
    for(var i=0;i<n;i++)_fxQ.push(kind);
    if(!_fxRun){if(!_fxMount())return;_fxRun=true;_fxNext=0;_fxLast=0;_fxEl.classList.add('on');requestAnimationFrame(_fxFrame)}
  }catch(e){}
}
function _fxDim(){var c=_fxEl,dpr=c._dpr||1,H=c.height/dpr;return {W:c.width/dpr,H:H,sc:Math.max(0.7,Math.min(1.3,H/800))}}
function _fxLaunch(kind){/* 开一场 */
  var D=_fxDim();
  if(kind==='meteor'){_fxS.push({k:'meteor',t:0,dur:5200,next:0,big:600,D:D,stars:_fxStars(D,34,0.72),fl:0});_fxGlow(true)}
  else if(kind==='galaxy'){_fxS.push({k:'galaxy',t:0,dur:8200,D:D,stars:_fxStars(D,120,0.6),emit:0,met:0,img:_fxGalaxyBuild(D)})}/* v165-p：上半屏银河 8.2s */
  else{var tx=D.W*(0.2+Math.random()*0.6),ty=D.H*(0.14+Math.random()*0.3);_fxS.push({k:'rocket',t:0,dur:680+Math.random()*180,x:tx+(Math.random()-0.5)*D.W*0.1,y:D.H*0.98,tx:tx,ty:ty,tail:[],D:D})}
}
function _fxStars(D,n,hf){var a=[];for(var i=0;i<n;i++)a.push({x:Math.random()*D.W,y:Math.random()*D.H*hf,r:0.6+Math.random()*1.3,ph:Math.random()*6.28,sp:1.5+Math.random()*2.5});return a}
function _fxGlow(on){try{if(UI.root)UI.root.classList.toggle('fx-glow',!!on);if(_vw)_vw.classList.toggle('fx-glow',!!on)}catch(e){}}
function _fxBurst(s){/* 烟火炸开（手机端 加码）：110 粒、三套配色轮换（含紫白）、三成粒子半途二次炸裂、冲击环＋大光晕 */
  var D=s.D,PALS=[['#ffd98a','#ffbf7d','#ff9a86','#ffe9b8','#bfdcff'],['#c9a0ff','#e2b8ff','#ffffff','#9fd0ff','#ffd98a'],['#bfe6ff','#ffd6a0','#ffffff','#ffb0a0','#9fd0ff']],PAL=PALS[Math.floor(Math.random()*PALS.length)];
  var n=110,base=Math.random()*6.283;
  for(var i=0;i<n;i++){var a=base+i/n*6.283+(Math.random()-0.5)*0.16,sp=(2.8+Math.random()*3.4)*D.sc;
    _fxP.push({x:s.tx,y:s.ty,px:s.tx,py:s.ty,vx:Math.cos(a)*sp,vy:Math.sin(a)*sp,life:1,dec:0.3+Math.random()*0.28,c:PAL[i%PAL.length],r:1.6+Math.random()*1.3,tw:Math.random()*6.28,g:0.026,dr:0.981,st:1,cr:(i%10<3)?1:0})}
  _fxP.push({x:s.tx,y:s.ty,vx:0,vy:0,life:1,dec:2.2,c:'#fff6dc',r:88*D.sc,glow:1});
  _fxP.push({x:s.tx,y:s.ty,vx:0,vy:0,life:1,dec:1.9,r:6*D.sc,ring:1,c:PAL[0]});
}
function _fxCrackle(p){/* 二次炸裂：5 粒小白火 */for(var i=0;i<5;i++){var a=Math.random()*6.283,sp=0.9+Math.random()*1.4;_fxP.push({x:p.x,y:p.y,px:p.x,py:p.y,vx:p.vx*0.4+Math.cos(a)*sp,vy:p.vy*0.4+Math.sin(a)*sp,life:1,dec:1.4+Math.random()*0.8,c:['#ffffff','#fff3c9','#ffe1ff'][i%3],r:0.9+Math.random()*0.8,tw:Math.random()*6.28,g:0.02,dr:0.97})}}
function _fxMeteorStep(s,dt){/* 流星雨（手机端 加码）：小流星密集、大流星带光晕头＋火星尾并触发闪光；发射窗口到 dur-1100ms */
  s.fl=Math.max(0,s.fl-dt/300);
  if(s.t>=s.dur-1100)return;
  var D=s.D;s.next-=dt;s.big-=dt;
  var spawn=function(big){var fromTop=Math.random()<0.7,x=fromTop?D.W*(0.3+Math.random()*0.75):D.W*1.04,y=fromTop?-12-Math.random()*D.H*0.08:D.H*(-0.05+Math.random()*0.4);
    var sp=(big?(6+Math.random()*3):(9+Math.random()*6))*D.sc,ang=2.28+(Math.random()-0.5)*0.22;
    _fxP.push({x:x,y:y,px:x,py:y,vx:Math.cos(ang)*sp,vy:Math.sin(ang)*sp,life:1,dec:big?(0.55+Math.random()*0.25):(1+Math.random()*0.5),c:big?'#ffffff':['#ffffff','#dfe9ff','#cfd9ff','#ffe9c9'][Math.floor(Math.random()*4)],r:big?(2.6+Math.random()*0.8):(1+Math.random()*0.8),tw:Math.random()*6.28,g:0.006,dr:0.998,line:big?(18+Math.random()*8):(6+Math.random()*4),big:big?1:0})};
  if(s.next<=0){s.next=90+Math.random()*110;spawn(false)}
  if(s.big<=0){s.big=620+Math.random()*420;spawn(true);s.fl=1}
}
function _fxMeteorDraw(g,s){/* 光幕＋星幕：进场 600ms 渐显、末尾 900ms 渐隐；大流星出现时闪一下 */
  var D=s.D,T=s.t,A=Math.min(1,T/600)*Math.min(1,Math.max(0,(s.dur-T)/900));
  var lg=g.createLinearGradient(0,0,0,D.H);lg.addColorStop(0,'rgba(124,142,255,'+((0.22+0.1*s.fl)*A).toFixed(3)+')');lg.addColorStop(0.55,'rgba(96,110,220,'+((0.12+0.05*s.fl)*A).toFixed(3)+')');lg.addColorStop(1,'rgba(60,70,160,0)');
  g.globalAlpha=1;g.fillStyle=lg;g.fillRect(0,0,D.W,D.H);
  for(var i=0;i<s.stars.length;i++){var st=s.stars[i];g.globalAlpha=A*(0.25+0.75*Math.abs(Math.sin(st.ph+T/1000*st.sp)));g.fillStyle='#eef4ff';g.beginPath();g.arc(st.x,st.y,st.r,0,6.283);g.fill()}
  g.globalAlpha=1;
}
function _fxRailPt(D,u){return {x:-D.W*0.08+u*D.W*1.16,y:D.H*0.42-u*D.H*0.24+Math.sin(u*Math.PI*1.3)*D.H*0.05}}
function _fxGalaxyBuild(D){
  try{var c=document.createElement('canvas'),dpr=Math.min(1.5,(_fxEl&&_fxEl._dpr)||1),W=D.W,H=D.H*0.62;c.width=Math.round(W*dpr);c.height=Math.round(H*dpr);var g=c.getContext('2d');if(!g)return null;g.setTransform(dpr,0,0,dpr,0,0);
    var blobs=[['186,204,255',0.16],['210,196,255',0.13],['255,236,200',0.11],['160,190,255',0.14],['236,222,255',0.1]];
    for(var i=0;i<34;i++){var u=i/33,p=_fxRailPt(D,u),r=D.H*0.07+Math.random()*D.H*0.075,b=blobs[i%blobs.length],gr=g.createRadialGradient(p.x,p.y,0,p.x,p.y,r);gr.addColorStop(0,'rgba('+b[0]+','+b[1]+')');gr.addColorStop(0.55,'rgba('+b[0]+','+(b[1]*0.35).toFixed(3)+')');gr.addColorStop(1,'rgba('+b[0]+',0)');g.fillStyle=gr;g.beginPath();g.arc(p.x,p.y+(Math.random()-0.5)*D.H*0.05,r,0,6.283);g.fill()}
    for(var j=0;j<40;j++){var u2=j/39,p2=_fxRailPt(D,u2),r2=D.H*0.022+Math.random()*D.H*0.02,g2=g.createRadialGradient(p2.x,p2.y,0,p2.x,p2.y,r2);g2.addColorStop(0,'rgba(255,248,232,0.24)');g2.addColorStop(1,'rgba(255,248,232,0)');g.fillStyle=g2;g.beginPath();g.arc(p2.x,p2.y,r2,0,6.283);g.fill()}
    var CS=['#ffffff','#dfe9ff','#fff1d6','#cfd8ff'];
    for(var k=0;k<900;k++){var u3=Math.random(),p3=_fxRailPt(D,u3),sp=(Math.random()-0.5)*D.H*0.24*Math.sqrt(Math.random());g.globalAlpha=0.25+Math.random()*0.5;g.fillStyle=CS[k%4];g.beginPath();g.arc(p3.x+(Math.random()-0.5)*W*0.02,p3.y+sp,0.35+Math.random()*0.7,0,6.283);g.fill()}
    g.globalAlpha=1;return c;
  }catch(e){return null}
}
function _fxGalaxyDraw(g,s,dt){
  var D=s.D,T=s.t,A=Math.min(1,T/1000)*Math.min(1,Math.max(0,(s.dur-T)/1400)),H2=D.H*0.62;
  var lg=g.createLinearGradient(0,0,0,H2);lg.addColorStop(0,'rgba(8,12,40,'+(0.36*A).toFixed(3)+')');lg.addColorStop(0.75,'rgba(8,12,40,'+(0.16*A).toFixed(3)+')');lg.addColorStop(1,'rgba(8,12,40,0)');g.globalAlpha=1;g.fillStyle=lg;g.fillRect(0,0,D.W,H2);
  if(s.img){var dx=Math.sin(T/6000)*D.W*0.015,dy=Math.cos(T/7000)*D.H*0.008;g.globalAlpha=A*0.96;try{g.drawImage(s.img,dx,dy,D.W,H2)}catch(e){}}
  for(var i=0;i<s.stars.length;i++){var st=s.stars[i],tw=0.3+0.7*Math.abs(Math.sin(st.ph+T/1000*st.sp));g.globalAlpha=A*tw;g.fillStyle='#f4f7ff';g.beginPath();g.arc(st.x,st.y,st.r,0,6.283);g.fill();
    if(st.r>1.35){var L=st.r*4*tw;g.globalAlpha=A*tw*0.7;g.strokeStyle='#f4f7ff';g.lineWidth=0.6;g.beginPath();g.moveTo(st.x-L,st.y);g.lineTo(st.x+L,st.y);g.moveTo(st.x,st.y-L);g.lineTo(st.x,st.y+L);g.stroke()}}
  var u=Math.max(0,Math.min(1,(T-900)/5600));u=u<0.5?2*u*u:1-Math.pow(-2*u+2,2)/2;
  if(T>=900&&u<1){
    var hp=_fxRailPt(D,u),gr=g.createRadialGradient(hp.x,hp.y,0,hp.x,hp.y,40*D.sc);gr.addColorStop(0,'rgba(255,236,190,'+(0.42*A).toFixed(3)+')');gr.addColorStop(1,'rgba(255,236,190,0)');g.globalAlpha=1;g.fillStyle=gr;g.beginPath();g.arc(hp.x,hp.y,40*D.sc,0,6.283);g.fill();
    for(var c=0;c<7;c++){var uu=u-c*0.024;if(uu<0)break;var p1=_fxRailPt(D,uu),p2=_fxRailPt(D,Math.max(0,uu-0.012)),ang=Math.atan2(p2.y-p1.y,p2.x-p1.x);g.save();g.translate(p1.x,p1.y);g.rotate(ang);g.globalAlpha=A*(c===0?1:0.85);g.fillStyle=c===0?'#fff6e2':'#ffd98a';var Lc=D.sc*(c===0?16:13),Hh=D.sc*(c===0?7:6);g.fillRect(-Lc/2,-Hh/2,Lc,Hh);g.globalAlpha=A*0.95;g.fillStyle='#fff9ea';g.fillRect(-Lc/2+2,-Hh/2+1.5,Lc/2-3,Hh-3);g.fillRect(2,-Hh/2+1.5,Lc/2-3,Hh-3);g.restore()}
    s.emit-=dt;if(s.emit<=0){s.emit=80;var tp=_fxRailPt(D,Math.max(0,u-0.17));_fxP.push({x:tp.x,y:tp.y,px:tp.x,py:tp.y,vx:(Math.random()-0.5)*0.5,vy:-0.25-Math.random()*0.45,life:1,dec:0.8+Math.random()*0.5,c:['#ffe9b8','#ffd98a','#ffffff'][Math.floor(Math.random()*3)],r:0.8+Math.random()*1,tw:Math.random()*6.28,g:-0.003,dr:0.99})}
  }
  if(!s.met&&T>=3400){s.met=1;var sx=D.W*(0.55+Math.random()*0.4),sy=-8,ang2=2.35,spd=8*D.sc;_fxP.push({x:sx,y:sy,px:sx,py:sy,vx:Math.cos(ang2)*spd,vy:Math.sin(ang2)*spd,life:1,dec:0.75,c:'#ffffff',r:2.2,tw:0,g:0.004,dr:0.998,line:20,big:1})}
  g.globalAlpha=1;
}
function _fxFrame(ts){
  try{
    if(!_fxRun)return;
    if(!_fxCanPlay()){_fxReset();return}
    var c=_fxMount();if(!c){_fxReset();return}var g=c.getContext('2d'),dpr=c._dpr||1;if(!g){_fxReset();return}
    var dt=_fxLast?Math.min(48,ts-_fxLast):16;_fxLast=ts;var f=dt/16.7;
    if(_fxQ.length&&ts>=_fxNext){var kq=_fxQ.shift();_fxLaunch(kq);_fxNext=ts+(_FXGAP[kq]||1000)+Math.random()*200}
    g.setTransform(dpr,0,0,dpr,0,0);g.clearRect(0,0,c.width/dpr,c.height/dpr);
    var hasMeteor=false;
    for(var i=_fxS.length-1;i>=0;i--){var s=_fxS[i];s.t+=dt;
      if(s.k==='rocket'){var k=Math.min(1,s.t/s.dur),e9=1-Math.pow(1-k,3),x=s.x+(s.tx-s.x)*e9,y=s.y+(s.ty-s.y)*e9;
        s.tail.unshift({x:x,y:y});if(s.tail.length>10)s.tail.pop();
        for(var j=0;j<s.tail.length;j++){var p9=s.tail[j];g.globalAlpha=(1-j/s.tail.length)*0.6;g.fillStyle='#ffe4a8';g.beginPath();g.arc(p9.x,p9.y,Math.max(0.4,1.8-j*0.12),0,6.283);g.fill()}
        g.globalAlpha=1;g.fillStyle='#fff8e4';g.beginPath();g.arc(x,y,2.3,0,6.283);g.fill();
        if(Math.random()<0.6)_fxP.push({x:x,y:y,px:x,py:y,vx:(Math.random()-0.5)*0.9,vy:0.4+Math.random()*0.8,life:1,dec:2.2+Math.random(),c:'#ffd98a',r:0.8+Math.random()*0.7,tw:0,g:0.03,dr:0.98});/* 手机端：升空撒火花 */
        if(k>=1){_fxS.splice(i,1);_fxBurst(s)}}
      else if(s.k==='meteor'){hasMeteor=true;_fxMeteorDraw(g,s);_fxMeteorStep(s,dt);if(s.t>=s.dur)_fxS.splice(i,1)}
      else if(s.k==='galaxy'){_fxGalaxyDraw(g,s,dt);if(s.t>=s.dur)_fxS.splice(i,1)}
    }
    if(!hasMeteor&&UI.root&&UI.root.classList.contains('fx-glow'))_fxGlow(false);
    for(var i2=_fxP.length-1;i2>=0;i2--){var p=_fxP[i2];
      if(p.glow){p.life-=p.dec*dt/1000;if(p.life<=0){_fxP.splice(i2,1);continue}var gr=g.createRadialGradient(p.x,p.y,0,p.x,p.y,p.r);gr.addColorStop(0,'rgba(255,246,220,'+(0.6*p.life).toFixed(3)+')');gr.addColorStop(1,'rgba(255,246,220,0)');g.globalAlpha=1;g.fillStyle=gr;g.beginPath();g.arc(p.x,p.y,p.r,0,6.283);g.fill();continue}
      if(p.ring){p.life-=p.dec*dt/1000;if(p.life<=0){_fxP.splice(i2,1);continue}var rr=p.r+(1-p.life)*140*(p.r/6);g.globalAlpha=0.55*p.life;g.strokeStyle=p.c;g.lineWidth=2.2*p.life+0.4;g.beginPath();g.arc(p.x,p.y,rr,0,6.283);g.stroke();continue}
      p.px=p.x;p.py=p.y;var dr=Math.pow(p.dr||0.975,f);p.vx*=dr;p.vy=p.vy*dr+(p.g||0)*f;p.x+=p.vx*f;p.y+=p.vy*f;p.life-=p.dec*dt/1000;p.tw+=0.35*f;
      if(p.life<=0){_fxP.splice(i2,1);continue}
      if(p.cr&&p.life<0.52){p.cr=0;_fxCrackle(p)}
      var a=Math.max(0,Math.min(1,p.life))*(p.life<0.35?(0.55+0.45*Math.abs(Math.sin(p.tw))):1);
      if(p.line){var L=p.line,lg=g.createLinearGradient(p.x,p.y,p.x-p.vx*L,p.y-p.vy*L);lg.addColorStop(0,p.c);lg.addColorStop(1,'rgba(255,255,255,0)');g.globalAlpha=a;g.strokeStyle=lg;g.lineWidth=p.r;g.lineCap='round';g.beginPath();g.moveTo(p.x,p.y);g.lineTo(p.x-p.vx*L,p.y-p.vy*L);g.stroke();
        if(p.big){var hg=g.createRadialGradient(p.x,p.y,0,p.x,p.y,p.r*6);hg.addColorStop(0,'rgba(255,255,255,'+(0.7*a).toFixed(3)+')');hg.addColorStop(0.4,'rgba(200,215,255,'+(0.28*a).toFixed(3)+')');hg.addColorStop(1,'rgba(200,215,255,0)');g.fillStyle=hg;g.beginPath();g.arc(p.x,p.y,p.r*6,0,6.283);g.fill();
          if(Math.random()<0.7&&_fxP.length<420)_fxP.push({x:p.x-p.vx*(1+Math.random()*3),y:p.y-p.vy*(1+Math.random()*3),px:p.x,py:p.y,vx:(Math.random()-0.5)*0.8,vy:(Math.random()-0.5)*0.8,life:1,dec:1.6+Math.random()*0.8,c:['#ffffff','#ffe9c9','#dfe9ff'][Math.floor(Math.random()*3)],r:0.7+Math.random()*0.7,tw:0,g:0.012,dr:0.985})}
        g.fillStyle='#fff';g.beginPath();g.arc(p.x,p.y,p.r*0.9,0,6.283);g.fill();continue}
      if(p.st){g.globalAlpha=a*0.55;g.strokeStyle=p.c;g.lineWidth=p.r*1.5;g.lineCap='round';g.beginPath();g.moveTo(p.px,p.py);g.lineTo(p.x,p.y);g.stroke()}
      g.globalAlpha=a;g.fillStyle=p.c;g.beginPath();g.arc(p.x,p.y,p.r*(0.6+0.4*p.life),0,6.283);g.fill()}
    g.globalAlpha=1;
    if(!_fxQ.length&&!_fxS.length&&!_fxP.length){_fxReset();return}
    requestAnimationFrame(_fxFrame);
  }catch(e){_fxReset()}
}
function _vidTags(txt,mid){
  try{
    if(!vidOn||!txt)return;
    if(mid){if(_vtSeen.indexOf(mid)>=0)return;_vtSeen.push(mid);if(_vtSeen.length>10)_vtSeen.shift()}
    var cs=_callS||{};
    if(cs.vidSnap!==false&&/<ws_vsnap\b[^>]*\/?>/i.test(txt))doShot('ai');
    if(cs.vidGift===true){
      var g0=/<ws_vgift\b([^>]*?)\/?>/i.exec(txt);
      if(g0){var ga=g0[1]||'';
        var gk=String(((/kind\s*=\s*"?([a-zA-Z]+)/.exec(ga)||[])[1]||'heart')).toLowerCase();
        _vgSend(gk,1);/* 手机端：一次一件，不再解析 n */
      }
    }
  }catch(e){}
}
function _shotChip(fr){
  try{var c=UI.root&&UI.root.querySelector('#ibc-shotc'),im=c&&c.querySelector('img');if(!c)return;
    if(!fr){c.hidden=true;if(im)im.removeAttribute('src');if(UI.att)UI.att.classList.remove('on');return}
    if(im)im.src=fr;c.hidden=false;c.classList.remove('in');void c.offsetWidth;c.classList.add('in');if(UI.att)UI.att.classList.add('on');
  }catch(e){}}
var _VG=_IBGIFT;/* 手机端：礼物表改引全局目录 _IBGIFT（五档预置、三档开放）；手机端：礼物一期 */
function _vgSend(kind,n){
  try{
    if(!vidOn)return;var cs=_callS||{};if(cs.vidGift!==true)return;
    var g=_VG[kind];if(!g||g.on===false){kind='heart';g=_VG.heart}/* 手机端：未开放档回落小心心 */
    n=1;/* 手机端：一次一件（去掉数量，AI 不必选数字） */
    _vgCnt[kind]=(_vgCnt[kind]||0)+1;_vgTotal+=1;
    _vgBubble(g,n,kind);_vgChipUpd();if(g.fx)_fxQueue(g.fx,n);/* 手机端：有特效的档送几件排几场 */
    var c9=cfg,th9=threadId;if(!c9)return;
    var um={id:'msg_'+Date.now()+'_g',role:'user',content:'[TA 送出了礼物：'+g.t+']',friendId:c9.id,timestamp:Date.now(),gift:{kind:kind,n:n,by:'ai'}};try{um.content=_giftLineM(um)}catch(e){}/* v171-p：落库正文即写明谁送给谁 */
    if(th9)um.threadId=th9;
    dbPut('chatMessages',um).then(function(){
      try{
        if(_activeCfg&&_activeCfg.id===c9.id&&((_activeThread?_activeThread.id:'')===(th9||''))){
          _msgs.push(um);var box=convEl('cv-msgs');
          if(box){var ee=box.querySelector('.empty');if(ee)ee.remove();box.appendChild(buildMsgEl(um,_msgs[_msgs.length-2]||null));pinBottom();}
        }
      }catch(e){}
    }).catch(function(){});
  }catch(e){}
}
function _vgPill(g,n){
  var b=document.createElement('div');b.className='ibc-gb'+(g.cls?' '+g.cls:'');
  var ic=document.createElement('span');ic.className='gb-ic';ic.innerHTML=_ibGiftIcon(g);
  var sp=document.createElement('span');sp.className='gb-t';sp.textContent=_lyrAiName()+' 送出 '+g.t;
  b.appendChild(ic);b.appendChild(sp);return b;/* 手机端：一次一件，去掉 ×n 与跳数 */
}
var _VGB={
  heart:function(g,n){return _vgPill(g,n)},
  bouquet:function(g,n){return _vgPill(g,n)},
  fireworks:function(g,n){return _vgPill(g,n)},
  meteor:function(g,n){var b=_vgPill(g,n);var s=document.createElement('span');s.className='gb-streak';b.appendChild(s);return b},/* 手机端：斜向流光扫过 */
  galaxy:function(g,n){var b=_vgPill(g,n);var s=document.createElement('span');s.className='gb-way';b.appendChild(s);return b}
};
function _vgBubble(g,n,kind){
  try{
    if(!UI.gl)return;
    var mk=_VGB[kind]||_VGB.heart,b=mk(g,n);
    UI.gl.appendChild(b);
    while(UI.gl.children.length>3)UI.gl.removeChild(UI.gl.firstChild);
    setTimeout(function(){try{b.classList.add('out');setTimeout(function(){try{b.remove()}catch(e){}},430)}catch(e){}},g.dur||4200);
  }catch(e){}
}
function _vgChipUpd(){try{if(UI.vgn)UI.vgn.textContent=String(_vgTotal);if(UI.vgc&&_vgTotal>0)UI.vgc.hidden=false}catch(e){}}
function _vgPanel(){
  try{
    if(!UI.vgp)return;
    if(!UI.vgp.hidden){UI.vgp.hidden=true;return}
    var h='',ks=Object.keys(_vgCnt);
    if(!ks.length)h='<div class="r"><span>还没有收到礼物</span></div>';
    else{ks.forEach(function(k){var g=_VG[k]||_VG.heart;h+='<div class="r"><span><i class="gb-ic">'+_ibGiftIcon(g)+'</i>'+g.t+'</span><b>×'+_vgCnt[k]+'</b></div>'});h+='<div class="r tt"><span>共</span><b>'+_vgTotal+' 件</b></div>'}
    UI.vgl.innerHTML=h;UI.vgp.hidden=false;
  }catch(e){}
}
async function vidStart(){
  try{
    if(window.IBNative&&window.IBNative.camPerm){/* 原生先要 CAMERA 运行时权限：首答未落地时轮询等用户点完（最长约 8s） */
      var g=null;try{g=await window.IBNative.camPerm()}catch(e){}
      if(g&&!g.granted&&g.requested){for(var w9=0;w9<16;w9++){await new Promise(function(r){setTimeout(r,500)});try{g=await window.IBNative.camPerm()}catch(e){break}if(g&&g.granted)break}}
      if(g&&!g.granted)throw new Error('相机权限未授予');
    }
    vidStream=await navigator.mediaDevices.getUserMedia({video:{facingMode:vidFace,width:{ideal:1280},height:{ideal:720}},audio:false});
    if(!vidOn||!isOpen){try{vidStream.getTracks().forEach(function(t){t.stop()})}catch(e){}vidStream=null;return true}
    UI.cam.srcObject=vidStream;try{UI.cam.classList.toggle('mir',vidFace==='user')}catch(e){}
    try{await UI.cam.play()}catch(e){}
    return true;
  }catch(err){
    _vidErr=String((err&&err.message)||err).slice(0,40);
    vidStop();
    return false;
  }
}
function vidStop(){try{if(UI.cam){UI.cam.srcObject=null;UI.cam.classList.remove('live')}}catch(e){}try{if(vidStream)vidStream.getTracks().forEach(function(t){t.stop()})}catch(e){}vidStream=null}
async function doFlip(){
  if(!vidOn)return;
  var prev=vidFace;vidFace=(vidFace==='user')?'environment':'user';vidStop();
  if(await vidStart())return;
  vidFace=prev;
  if(await vidStart()){toast('这台设备切不了那个镜头，保持原镜头');return}
  toast('镜头没能恢复（'+(_vidErr||'未知原因')+'）——已挂断');
  try{endCall('viderr')}catch(e){}
}
function doShot(by){/* 手机端：by='ai' 表示 TA 自主拍照 */
  try{
    if(!vidOn||!vidStream){toast('摄像头未就绪');return}
    var v=(UI.cam&&UI.cam.videoWidth)?UI.cam:((_vwV&&_vwV.videoWidth)?_vwV:null);if(!v){toast('画面还没出来，稍等一下');return}/* 手机端：折叠时从小画面窗取帧 */
    var sc=Math.min(1,1280/Math.max(v.videoWidth,v.videoHeight));
    var cv=document.createElement('canvas');cv.width=Math.round(v.videoWidth*sc);cv.height=Math.round(v.videoHeight*sc);
    var g=cv.getContext('2d');
    if(v.classList.contains('mir')){g.translate(cv.width,0);g.scale(-1,1)}/* 快照与预览同向（前置镜像） */
    g.drawImage(v,0,0,cv.width,cv.height);
    var du=cv.toDataURL('image/jpeg',0.82);
    if(!_min9)try{var fl=document.createElement('i');fl.className='ibc-flash';UI.root.appendChild(fl);setTimeout(function(){try{fl.remove()}catch(e){}},430)}catch(e){}
    var c9=cfg,th9=threadId;if(!c9)return;
    var um={id:'msg_'+Date.now()+'_u',role:'user',content:'[视频通话快照]',friendId:c9.id,timestamp:Date.now(),images:[{dataUrl:du,mime:'image/jpeg'}],snap:by||'ai'};/* 手机端：记下拍摄者（与电脑端同字段） */if(c9._group&&by==='ai'&&_spkNm)um.snapBy=_spkNm;
    if(th9)um.threadId=th9;
    dbPut('chatMessages',um).then(function(){
      try{
        if(_activeCfg&&_activeCfg.id===c9.id&&((_activeThread?_activeThread.id:'')===(th9||''))){
          _msgs.push(um);var box=convEl('cv-msgs');
          if(box){var ee=box.querySelector('.empty');if(ee)ee.remove();box.appendChild(buildMsgEl(um,_msgs[_msgs.length-2]||null));pinBottom()}
        }
      }catch(e){}
      toast(by==='ai'?'TA 拍了一张，存进了这段聊天':'已拍下一张，存进了这段聊天');
    }).catch(function(){toast('快照保存失败')});
    _dmLast=null;if(by==='ai')_dmPush('ai',((c9._group&&_spkNm)?_spkNm:_lyrAiName())+':📷 拍了一张');else _dmPush('me','📷 拍了一张快照');_dmLast=null;/* 手机端：群里按快门的是正在生成的成员（与 snapBy 同口径），不是正在朗读的成员 */
  }catch(e){toast('快照失败：'+String((e&&e.message)||e).slice(0,40))}
}
async function endCall(reason){
  if(!isOpen)return;isOpen=false;
  try{_vbFlushV9(true)}catch(eV9){}
  var wasVid=vidOn;vidOn=false;vidStop();try{UI.root.classList.remove('vid')}catch(e){}_dmReset();try{if(_vw){_vw.hidden=true;if(_vwV)_vwV.srcObject=null}}catch(e){}try{if(UI.doo)UI.doo.innerHTML=''}catch(e){}_fxReset();_vtSeen.length=0;var _vgSnap=(wasVid&&_vgTotal>0)?{total:_vgTotal,kinds:Object.assign({},_vgCnt)}:null;_vgCnt={};_vgTotal=0;_vidPend=null;try{_shotChip(null)}catch(e){}try{window._ibcEphM=null}catch(e){}try{if(UI.att)UI.att.classList.remove('on');if(UI.vgc)UI.vgc.hidden=true;if(UI.vgp)UI.vgp.hidden=true;if(UI.gl)UI.gl.innerHTML=''}catch(e){}/* 手机端；手机端：收窗清层；手机端：礼物快照与复位 */
  try{document.body.classList.remove('ibcall-full');var _bx8=document.getElementById('cv-msgs');if(_bx8)_bx8.scrollTop=_bx8.scrollHeight}catch(e){}/* 手机端 */
  speakGen++;try{if(ttsAc)ttsAc.abort()}catch(e){}
  const dur=Math.max(1,Math.round((Date.now()-t0)/1000));
  const myTurns=turns,c=cfg,th=threadId;
  try{if('speechSynthesis' in window)speechSynthesis.cancel()}catch(e){}
  try{if(curSrc)curSrc.stop(0)}catch(e){}
  q.length=0;speaking=false;turnBusy=false;dropStream=false;
  stopTimer();
  if(raf){cancelAnimationFrame(raf);raf=0}
  cleanupAudio();
  ring=[];ringSamples=0;utterStart=-1;
  kaw(false);
  try{UI.root.hidden=true;setCap('','')}catch(e){}
  try{if(_lyrHoldT){clearTimeout(_lyrHoldT);_lyrHoldT=0}_lyrHold=false}catch(e){}
  try{_min9=false;UI.root.classList.remove('mini');if(_pill)_pill.hidden=true}catch(e){}/* 手机端：#4 */
  try{UI.conf.hidden=true;UI.conf.innerHTML='';UI.type.hidden=true;UI.typeIn.value=''}catch(e){}langMode='';rawCur=0;_confSig='';/* v138-c：②③④ */
  /* 通话记录标记：只入历史不触发回复；AI 下条消息自然看到，缓存按追加走 */
  if(myTurns>0&&c){
    try{
      const um={id:'msg_'+Date.now()+'_u',role:'user',content:'[语音通话已结束 · 时长 '+fmtDur(dur)+' · 共 '+myTurns+' 轮]',friendId:c.id,timestamp:Date.now(),callEnd:{dur:dur,turns:myTurns}};if(wasVid){um.callEnd.video=1;if(_vgSnap)um.callEnd.gifts=_vgSnap;um.content='[视频通话已结束 · 时长 '+fmtDur(dur)+' · 共 '+myTurns+' 轮]'}/* 手机端：结束卡走 VIDEO 角标，标记两种均被识别 *//* 手机端：①结构化字段（与电脑端同） */
      if(th)um.threadId=th;
      await dbPut('chatMessages',um);
      try{const s9=await loadCALL();const pp9=(s9&&s9.perApi&&s9.perApi[c.id])||{};if(pp9.autoRec===1){_recPendM[um.id]=1;_genCallRecM(um).catch(function(){})}}catch(e){}
      if(_activeCfg&&_activeCfg.id===c.id&&((_activeThread?_activeThread.id:'')===(th||''))){
        _msgs.push(um);
        const box=convEl('cv-msgs');
        if(box){const emptyEl=box.querySelector('.empty');if(emptyEl)emptyEl.remove();
          box.appendChild(buildMsgEl(um,_msgs[_msgs.length-2]||null));pinBottom()}
      }
    }catch(e){}
  }
  cfg=null;threadId='';myKey='';try{if(window.__floatIbCallBridge&&window.__floatIbCallBridge.onEngineEnd)window.__floatIbCallBridge.onEngineEnd(c?c.id:'')}catch(e){}
}
/* ── 试听（设置页「试听一句」）：走当前音色设置，独立于通话 ── */
async function testSpeak(ov){/* 手机端：#2 可传入一套合并后的配置试听（每 API 行的「试听这套配置」用） */
  const cs=ov||await loadCALL(true);
  const s='你好，这是语音通话的试听，一切正常。';
  if(cs.tts==='off'){toast('当前选择「仅字幕」，通话中不发声');return}
  if(cs.tts==='cloud'){
    toast('云端合成中…');
    try{
      const ab=await cloudFetchTTS(s,cs,null);/* v138-c：①与通话同一套多服务商请求 */
      if(!ab||ab.byteLength<200)throw new Error('返回音频为空');
      const a=new Audio(URL.createObjectURL(new Blob([ab],{type:'audio/mpeg'})));
      try{if(/^(el|ali)$/.test((cs&&cs.provider)||'oai')){const rrT=Math.max(0.5,Math.min(2,parseFloat(cs.rate)||1));if(rrT!==1)a.playbackRate=rrT}}catch(e){}
      a.onended=function(){try{URL.revokeObjectURL(a.src)}catch(e){}};a.onerror=a.onended;/* 手机端：#3 失败也回收 objectURL */
      try{a.volume=Math.max(0.1,Math.min(1,parseFloat(cs.vol)||1))}catch(e){}/* 手机端：#1 */
      await a.play();
    }catch(err){toast('试听失败：'+String((err&&err.message)||err).slice(0,90))}
    return;
  }
  if(!('speechSynthesis' in window)){toast('此环境没有系统语音合成');return}
  try{
    speechSynthesis.cancel();
    const u=new SpeechSynthesisUtterance(s);
    u.lang='zh-CN';u.rate=Math.max(0.5,Math.min(2,parseFloat(cs.rate)||1));u.volume=Math.max(0.1,Math.min(1,parseFloat(cs.vol)||1));/* 手机端：#1 */
    if(cs.sysVoice){const vs=speechSynthesis.getVoices()||[];
      const v=vs.find(function(x){return x&&(x.voiceURI===cs.sysVoice||x.name===cs.sysVoice)});
      if(v)u.voice=v}
    u.onerror=function(){toast('系统语音播放失败——本机可能没有中文语音引擎')};
    speechSynthesis.speak(u);
  }catch(e){toast('系统语音不可用')}
}
try{window.cloudFetchTTS=cloudFetchTTS;window._ibcCleanSent=_ibcCleanSent}catch(e){}/* 手机端：#2 供 IBVB 语音条模块复用（本块是 IIFE） */
return{open:openCall,end:endCall,test:testSpeak,active:function(){return isOpen},vid:function(){return vidOn},
  _onDelta:onDelta,_onAiMsg:onAiMsg,_onTurnEnd:onTurnEnd,
  micState:function(){return{asrOff:!!asrOff,hasStream:!!stream,sttReady:vtReady(),fail:_ibcMicFail}}};
})();
try{window._IBCALL=IBCALL}catch(e){}


/* ───────────────────────── tail.js ───────────────────────── */
/* ═══ 4. 对外 API（float 桥接层调用） ═══ */

/* 语音通话系统提示（IB 原文；通话回合作为一次性系统提示注入 float 的 chat-engine） */
var _CALL_INSTR_BLOCK = '\n\n【语音通话】以「[语音通话] 」开头的用户消息不是文字消息，而是对方此刻正与你实时通话时说出口的话。语音已被识别成文字，可能有少量同音错别字，按语境理解即可、不必逐字指出。此时你在接电话，而不是在处理任务，请像平时打电话一样口语化地接住这句话：短句、直接回应，一般三五句以内；不要用列表、标题、表格、代码块或括号动作描写，也不要把对方说的话当成任务需求来分析。前缀方括号内还可能附有「声学语气参考」——那是本机对这句话音频的即时声学摘要（情绪倾向/语速/音量/语调等），供你感知对方此刻的状态，自然回应即可，不要复述或逐项点评。你的回复会被逐句朗读给对方。历史里出现「[我挂断了语音通话]」即表示电话已挂断，之后恢复平时的聊天方式。';

window.__ibCallApi = {
  open: function (opts) { return IBCALL.open(opts); },
  end: function (reason) { return IBCALL.end(reason); },
  test: function (cfg) { return IBCALL.test(cfg); },
  active: function () { return IBCALL.active(); },
  vid: function () { return IBCALL.vid(); },
  micState: function () { return IBCALL.micState ? IBCALL.micState() : null; },
  _onDelta: function (c, t, spk) { return IBCALL._onDelta(c, t, spk); },
  _onAiMsg: function (c, am, spk) { return IBCALL._onAiMsg(c, am, spk); },
  _onTurnEnd: function (c) { return IBCALL._onTurnEnd(c); },
  loadCALL: loadCALL,
  saveCALL: saveCALL,
  callEffMerge: _callEffMerge,
  loadVT: loadVT,
  vtReady: vtReady,
  toneNatural: _vmToneNatural,
  toneAnalyze: _vmToneAnalyze,
  richParse: _vtRichParseM,
  callLangClause: _callLangClause,
  callInstrBlock: function () { return _CALL_INSTR_BLOCK; },
  installHostStyle: _ibcInstallHostStyle,
  toast: toast,
  /* 发送锁：引擎的 interrupt()/看门狗会读 _sendKeys / _acMap，桥接层在这里登记在途请求的 AbortController */
  trackSend: function (key, ctrl) { _sendKeys.add(key); _acMap[key] = ctrl; },
  untrackSend: function (key) { _sendKeys.delete(key); delete _acMap[key]; },
  isSending: function (key) { return _sendKeys.has(key); },
  abortSend: function (key) { try { var c = _acMap[key]; if (c && c.abort) c.abort(); } catch (e) { } },
  /* 供桥接层判断引擎是否已加载 */
  version: 'ib-call-port-1'
};

})();
