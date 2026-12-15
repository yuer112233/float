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
