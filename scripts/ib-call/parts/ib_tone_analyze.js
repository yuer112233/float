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
