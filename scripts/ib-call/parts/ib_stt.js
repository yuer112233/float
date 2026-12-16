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
