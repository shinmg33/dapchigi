(() => {
  'use strict';
  const defaults=['ArrowLeft','ArrowRight','Space','Enter','C',...'1234567890'];
  const labels=['이전 문제','다음 문제','해설 열기·닫기','복수 답안 제출','AI 튜터',...Array.from({length:10},(_,i)=>(i+1)+'번 보기')];
  const keys=['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space','Enter',...'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'];
  const label=k=>({ArrowLeft:'←',ArrowRight:'→',ArrowUp:'↑',ArrowDown:'↓','-':'사용 안 함'})[k]||k;
  const valid=value=>{
    if(typeof value!=='string')return false;
    const arr=value.split(',');
    return arr.length===defaults.length && arr.every((k,i)=>k==='-' || (keys.includes(k)&&arr.indexOf(k)===i));
  };
  const parse=v=>valid(v)?v.split(','):defaults.slice();
  function match(e,config){
    if(e.ctrlKey||e.metaKey||e.altKey||e.shiftKey||e.isComposing||e.repeat||e.defaultPrevented)return -1;
    const key=e.code?.match(/^Key([A-Z])$/)?.[1] || (e.key===' '?'Space':(e.key.length===1?e.key.toUpperCase():e.key));
    return keys.includes(key)?parse(config).indexOf(key):-1;
  }
  function hint(config){
    const list=document.getElementById('hint'), values=parse(config);
    if(!list || list.dataset.keys===values.join())return;
    list.dataset.keys=values.join();list.replaceChildren();
    const group=(text,...codes)=>{
      if(codes.includes('-'))return;
      const box=document.createElement('span');
      for(const k of codes){const key=document.createElement('kbd');key.textContent=label(k);box.append(key);}
      box.append(text);list.append(box);
    };
    if(!values.slice(0,2).includes('-'))group('이동',...values.slice(0,2));
    else {group('이전',values[0]);group('다음',values[1]);}
    if(values.slice(5).join('')==='1234567890')group('보기 선택','1–9','0');
    else if(values.slice(5).some(v=>v!=='-'))group('보기 단축키','사용자 지정');
    group('해설',values[2]);group('채점',values[3]);group('AI 튜터',values[4]);
    list.hidden=!list.children.length;
  }
  function setup(read,save){
    const modal=document.getElementById('keyDialog'), fields=document.getElementById('keyFields');
    const selects=labels.map((title,i)=>{
      const item=document.createElement('label'), select=document.createElement('select');
      for(const k of ['-',...keys])select.add(new Option(label(k),k));
      select.onchange=()=>{
        const duplicate=selects.find(other=>other!==select&&other.value===select.value);
        if(duplicate&&select.value!=='-'){
          duplicate.value=select.dataset.before;
          document.getElementById('keyNote').textContent=labels[selects.indexOf(duplicate)]+' 단축키도 '+label(duplicate.value)+'(으)로 바뀝니다.';
        }
        selects.forEach(s=>s.dataset.before=s.value);
      };
      item.append(title,select);fields.append(item);return select;
    });
    const fill=arr=>{selects.forEach((s,i)=>s.value=s.dataset.before=arr[i]);document.getElementById('keyNote').textContent='이미 사용 중인 키를 고르면 두 기능의 키가 서로 바뀝니다.';};
    document.getElementById('editKeys').onclick=()=>{fill(parse(read()));modal.showModal();};
    document.getElementById('keyCancel').onclick=()=>modal.close();
    document.getElementById('keyDefaults').onclick=()=>fill(defaults);
    document.getElementById('keySave').onclick=()=>{
      const value=selects.map(s=>s.value).join(',');
      if(valid(value)){save(value);modal.close();}
    };
  }

  // Keep TeX and code out of markdown parsing. Only KaTeX's untrusted mode
  // produces formula markup; model prose still goes through text escaping.
  function formulas(source){
    const html=[], hold=s=>'\ue000'+(html.push(s)-1)+'\ue001';
    const escape=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    function math(raw,tex,block){
      if(!window.katex||tex.length>5000)return hold(escape(raw));
      try {
        let value=tex.trim();
        if(/^\\\\[a-zA-Z]/.test(value))value=value.replace(/\\\\(?=[a-zA-Z])/g,'\\');
        const rendered=window.katex.renderToString(value,{displayMode:block,throwOnError:true,trust:false,strict:'ignore',maxSize:12,maxExpand:400});
        return hold('<span class="tutor-math'+(block?' block':'')+'">'+rendered+'</span>');
      }catch{return hold('<code class="math-fallback">'+escape(raw)+'</code>');}
    }
    const value=String(source||'').replace(/[\ue000\ue001]/g,'')
      .replace(/\x0crac\b/g,'\\frac').replace(/\x08eta\b/g,'\\beta')
      .replace(/\x08egin\{/g,'\\begin{').replace(/\x09ext\{/g,'\\text{')
      .replace(/~~~(?:latex|math)\s*\n([\s\S]*?)~~~/gi,(_,tex)=>math(_,tex,true))
      .replace(/\x60\x60\x60(?:latex|math)\s*\n([\s\S]*?)\x60\x60\x60/gi,(raw,tex)=>math(raw,tex,true))
      .replace(/\x60([^\x60\n]+)\x60/g,(_,t)=>hold('<code>'+escape(t)+'</code>'))
      .replace(/\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$([^\n$]+?)\$/g,
        (raw,a,b,c,d)=>math(raw,a||b||c||d,!!(a||b)))
      .replace(/\\(?:frac|dfrac|tfrac)\{[^{}\n]*\}\{[^{}\n]*\}|\\(?:ce|mathrm|text|sqrt)\{[^{}\n]*\}|\\(?:leftrightarrow|rightleftharpoons|rightarrow|leftarrow|uparrow|downarrow|Rightarrow|to|geq?|leq?|approx|neq|times|pm|cdot|infty|alpha|beta|gamma|delta|Delta|mu|sigma|theta|pi|Omega|phi|rho|tau|lambda|circ|%)(?![a-zA-Z])/g,raw=>math(raw,raw,false));
    return {value,restore:s=>s.replace(/\ue000(\d+)\ue001/g,(_,i)=>html[i])};
  }
  // Most choice banks end with the last statement. Some PDF columns place
  // the question *after* the bank, without even a space before the prompt.
  const afterStatements = {
    'pm:107':'우리나라의 사망 원인', 'pm:126':'전염병의 집단유행',
    'pm:378':'다음은 바람직한', 'pm:384':'보건의료체계의 구성요소',
    'pm:413':'다음은 보건의료자원', 'pm:439':'의료의 질 관리 정책',
    'pm:448':'사회보험으로 행해지는', 'pm:451':'민간보험이 아닌',
    'pm:453':'우리나라에서 사회보험으로', 'pm:456':'다음 보기에서',
    'pm:489':'Andersen 의료이용', 'uro:82':'R1.', 'uro:351':'R4.'
  };
  const sentenceStarts = {
    'os:pdf-0189':['74세 여자환자가','환자는 버스를','주치의가 시행한'],
    'os:pdf-0190':['74세 여자 환자가','환자는 최근',null,'보행 모습을 촬영한']
  };
  const sequences=['ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ','가나다라마바사아자차카타파하','ABCDEFGHIJKLMNOPQRSTUVWXYZ','abcdefghijklmnopqrstuvwxyz','123456789'];
  // Never treat clinical measurements, figure references, or a list of
  // separate questions as statements just because it contains numbers.
  const numbered = new Set(['ent:286','rm:99-2','rm:99-3','rm:103-3','rm:103-4','rm:209-3','path:15']);
  function statementBlocks(text,key=''){
    if(!text || text.includes(' | '))return null;
    // A few restorations lost just the labels, or retained only the caption.
    const labels=({'em:566':'가나다라마','ob:485':'가나다라'})[key];
    if(labels){
      const [plain,...lines]=text.split(' / ');
      if(lines.length===labels.length && lines.every(Boolean))
        return [{plain},{rows:lines.map((body,i)=>({label:labels[i],marker:'',body}))}];
    }
    if(key==='pm:820'||key==='path:6'||key==='su:506'){
      const match=/ \/ (<보기> \/ |보기[ ):：]+)([\s\S]+)/.exec(text);
      if(match)return [{plain:text.slice(0,match.index)},{caption:match[1],rows:match[2].split(' / ').map(body=>({body}))}];
    }
    const end=afterStatements[key]?text.lastIndexOf(afterStatements[key]):text.length;
    if(end<0)return null;
    const main=text.slice(0,end);
    const tokens=[];
    const pattern=/(?<!\S)(?:\(([ㄱ-ㅎ가나다라마바사아자차카타파하A-Za-z1-9])\)|([ㄱ-ㅎ가나다라마바사아자차카타파하A-Za-z1-9])(?:[.)]|[ \t]*[:：]|,(?= 영상 검사가)))(?=\s)/gu;
    for(const match of main.matchAll(pattern)){
      const label=match[1]||match[2];
      if(/\d/.test(label)&&!numbered.has(key))continue;
      if(/[A-Za-z]/.test(label)&&match[0].endsWith(')'))continue;
      tokens.push({label,marker:match[0],index:match.index,start:match.index});
    }
    const sets=[];
    for(let i=0;i<tokens.length;i++){
      const order=sequences.find(seq=>seq[0]===tokens[i].label);
      if(!order)continue;
      let j=i+1;
      while(j<tokens.length && tokens[j].label===order[j-i])j++;
      const pair=key==='pm:489'||key==='pm:822'||key==='os:pdf-0186'||key==='path:15';
      if(j-i<(pair?2:3))continue;
      const rows=tokens.slice(i,j);
      // These inline labels sit mid-sentence. Keep the introductory words
      // with their own row instead of leaving them on the preceding line.
      for(const [r,anchor] of (sentenceStarts[key]||[]).entries()){
        if(!anchor)continue;
        const pos=main.lastIndexOf(anchor,rows[r]?.index);
        if(!rows[r]||pos<0||(r&&pos<=rows[r-1].index))return null;
        rows[r].start=pos;
      }
      sets.push(rows);
      i=j-1;
    }
    if(!sets.length)return null;
    const blocks=[];
    for(let n=0;n<sets.length;n++){
      const set=sets[n], rows=[];
      let caption='';
      if(!n){
        const before=main.slice(0,set[0].start);
        caption=before.match(/(?:^|(?<=\s))(?:<보기>|보\s*기\s*[:：]?)(?:\s| \/ )*$/u)?.[0]||'';
        const plain=before.slice(0,before.length-caption.length);
        if(plain)blocks.push({plain});
      }
      for(const [i,t] of set.entries()){
        const stop=set[i+1]?.start??sets[n+1]?.[0].start??end;
        const body=text.slice(t.index+t.marker.length,stop);
        if(!body.replaceAll(' / ','').trim())return null;
        rows.push({label:t.label,marker:t.marker,lead:text.slice(t.start,t.index),body});
      }
      blocks.push({caption,rows});
    }
    if(end<text.length)blocks.push({plain:text.slice(end)});
    return blocks;
  }
  window.SCHStudyTools={defaults:defaults.join(','),valid,match,hint,setup,formulas,statementBlocks};
})();
