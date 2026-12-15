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
