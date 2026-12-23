// Display and edit plain-text math without changing correction identities or grading.
(function(root){
  'use strict';
  const engine=root.katex||(typeof require==='function'&&require('./vendor/katex.min.js'));
  const byKey=new Map(), state=new WeakMap();
  for(const row of root.SCHFormulaData||[]){
    if(!byKey.has(row.key))byKey.set(row.key,[]);
    byKey.get(row.key).push(row);
  }
  function key(q){return typeof q==='string'?q:q?.sid+'~'+q?.no;}
  const hint=/\\[([]|\$/;
  const marks={'\\(':'\\)','\\[':'\\]','$$':'$$','$':'$'};
  function tokens(text){
    if(!text||!hint.test(text))return [];
    const found=[],start=/\\[([]|\${1,2}/g;
    let m;
    while((m=start.exec(text))){
      const open=m[0],end=marks[open],i=m.index,from=start.lastIndex;
      if(text[i-1]==='\\'||(open==='$'&&/\s/.test(text[from])))continue;
      let j=text.indexOf(end,from);
      while(j>=0&&text[j-1]==='\\')j=text.indexOf(end,j+end.length);
      if(open==='$'&&(j<0||/\s/.test(text[j-1])||/[\r\n]/.test(text.slice(from,j))||/\d/.test(text[j+1]))){
        if(j<0&&/^(?:\\[a-zA-Z]+|[a-zA-Z0-9]+[_^])/.test(text.slice(from))){
          found.push({start:i,end:text.length,problem:'수식 끝에 $를 붙여 주세요.'});break;
        }
        continue;
      }
      if(j<0){found.push({start:i,end:text.length,problem:'수식 끝에 '+end+'를 붙여 주세요.'});break;}
      const tex=text.slice(from,j).trim();
      start.lastIndex=j+end.length;
      found.push({start:i,end:start.lastIndex,tex,display:open==='\\['||open==='$$'});
      if(found.length>100){found.at(-1).problem='한 칸에 수식은 100개까지 입력해 주세요.';break;}
    }
    return found;
  }
  function typeset(t,host){
    if(t.problem)return t.problem;
    if(!t.tex||t.tex.length>2000)return '수식은 1~2,000자로 입력해 주세요.';
    if(/\\(?:href|url|includegraphics|html\w*|class|style|cssId|def|gdef|edef|xdef|let|futurelet|newcommand|renewcommand|providecommand|global|expandafter|csname|require|verb)\b/i.test(t.tex))
      return '링크, 이미지, 사용자 명령은 수식에 넣을 수 없어요.';
    const options={displayMode:t.display,throwOnError:true,strict:'ignore',trust:false,maxExpand:400,maxSize:12,macros:{}};
    try{
      if(host)engine.render(t.tex,host,options);
      else engine.renderToString(t.tex,options);
      return '';
    }catch{return '수식의 명령어와 중괄호 짝을 확인해 주세요.';}
  }
  function validate(text){
    for(const t of tokens(text)){
      const error=typeset(t);
      if(error)return error;
    }
    return '';
  }
  // Match an exact, unique fragment in the specified field only. A later edit
  // to that fragment always takes precedence. Never patch inside fresh TeX.
  function changes(q,field,text){
    const rows=byKey.get(key(q));
    if(!rows||!text)return [];
    const math=tokens(text),edits=[];
    for(const row of rows){
      if(row.field!==field)continue;
      const i=text.indexOf(row.before),end=i+row.before.length;
      if(i<0||text.lastIndexOf(row.before)!==i||math.some(t=>t.start<end&&i<t.end))continue;
      if(row.after.startsWith(row.before)&&/^\s*(?:\\[([]|\$)/.test(text.slice(end)))continue;
      edits.push({...row,start:i,end});
    }
    return edits.sort((a,b)=>a.start-b.start);
  }
  function restore(q,field,text){
    for(const e of changes(q,field,text).reverse())text=text.slice(0,e.start)+e.after+text.slice(e.end);
    return text;
  }
  // Avoid interpreting the slash or conditional bar in a formula as a PDF table.
  function split(text,sep){
    if(!hint.test(text))return text.split(sep);
    const parts=[''];
    let last=0;
    function plain(s){
      const rows=s.split(sep);
      parts[parts.length-1]+=rows[0];
      parts.push(...rows.slice(1));
    }
    for(const t of tokens(text)){
      plain(text.slice(last,t.start));
      parts[parts.length-1]+=text.slice(t.start,t.end);
      last=t.end;
    }
    plain(text.slice(last));
    return parts;
  }
  // Some extracted fractions were themselves misidentified as tables. Keep
  // all other table offsets in the unmodified Unicode code-point coordinate space.
  function layouts(q,field,text,list){
    if(!list?.length)return list;
    const ranges=changes(q,field,text).map(e=>['start','end'].map(k=>Array.from(text.slice(0,e[k])).length));
    return list.filter(t=>!ranges.some(([a,b])=>t.start<b&&a<t.end&&
      !t.cells?.some(row=>row.some(([from,to])=>t.start+from<=a&&b<=t.start+to))));
  }
  function element(tag,cls,value){
    const el=document.createElement(tag);
    el.className=cls;
    if(value!==undefined)el.textContent=value;
    return el;
  }
  // Keep the original text for saved highlighter offsets. Neither the visible
  // KaTeX layout nor its parallel MathML tree participates in offset counting.
  function replacement(raw,display){
    const box=element('span','sch-formula'+(display?' sch-display':''));
    const source=element('span','sch-raw',raw);
    source.hidden=true;
    const view=element('span','sch-typeset');
    box.append(source,view);
    return {box,view};
  }
  function plain(s){
    return s.replace(/(?<=[\d/]\s?)(mm|cm|m)([23])(?![A-Za-z\d])/g,(_,u,n)=>u+(n==='2'?'²':'³'));
  }
  function fragment(text,edits=[]){
    const frag=document.createDocumentFragment();
    let cursor=0;
    function append(s){
      let pos=0;
      for(const t of tokens(s)){
        const raw=s.slice(t.start,t.end);
        const {box,view}=replacement(raw,t.display);
        const error=typeset(t,view);
        if(error){view.textContent=raw;view.title=error;box.classList.add('sch-invalid');}
        frag.append(plain(s.slice(pos,t.start)),box);
        pos=t.end;
      }
      frag.append(plain(s.slice(pos)));
    }
    for(const e of edits){
      append(text.slice(cursor,e.start));
      const {box,view}=replacement(e.field==='stem'?e.before.replaceAll(' / ',''):e.before,false);
      view.append(fragment(e.after));box.classList.add('sch-restored');
      frag.append(box);cursor=e.end;
    }
    append(text.slice(cursor));
    return frag;
  }
  function render(host,q,field){
    if(!host)return;
    const walker=document.createTreeWalker(host,NodeFilter.SHOW_TEXT);
    const jobs=[];
    for(let n=walker.nextNode();n;n=walker.nextNode()){
      const text=n.nodeValue;
      if(!text||n.parentElement?.closest('textarea,script,style,code,pre,.sch-formula,.katex,.table-retained-text'))continue;
      const edits=changes(q,field,text);
      if(edits.length||hint.test(text)||plain(text)!==text)jobs.push([n,fragment(text,edits)]);
    }
    for(const [n,f] of jobs)n.replaceWith(f);
  }
  function walker(host){
    return document.createTreeWalker(host,NodeFilter.SHOW_TEXT,{
      acceptNode:n=>n.parentElement.closest('.sch-typeset')?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT
    });
  }
  const tools=[
    ['분수','\\frac{a}{b}','a'],['제곱','x^{2}','x'],['아래첨자','x_{1}','x'],
    ['제곱근','\\sqrt{x}','x'],['곱하기','\\times ',''],['한글','\\text{내용}','내용'],
    ['인라인','x','x'],['독립 수식','a=b','a=b']
  ];
  function insert(input,label,pattern,slot){
    if(input.disabled||input.readOnly)return;
    const {value,selectionStart:a,selectionEnd:b}=input,selected=value.slice(a,b);
    const inside=tokens(value).find(t=>t.start<a&&b<t.end);
    const block=label==='독립 수식',wrap=label==='인라인'||block;
    let formula=pattern,offset=slot?pattern.lastIndexOf(slot):pattern.length,len=slot.length;
    if(selected&&slot){
      const value=wrap?selected:label==='제곱'||label==='아래첨자'?'{'+selected+'}':selected;
      formula=pattern.slice(0,offset)+value+pattern.slice(offset+slot.length);
      offset=formula.length;len=0;
      if(label==='분수'){offset=formula.lastIndexOf('b');len=1;}
    }
    if(!inside){
      formula=(block?'\\[':'\\(')+formula+(block?'\\]':'\\)');
      offset+=2;
    }
    if(input.maxLength>=0&&value.length-b+a+formula.length>input.maxLength){
      state.get(input).warn('입력 가능한 글자 수를 넘었어요.');return;
    }
    input.focus({preventScroll:true});
    input.setRangeText(formula,a,b,'end');
    input.setSelectionRange(a+offset,a+offset+len);
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }
  function attach(input){
    if(state.has(input))return state.get(input);
    const host=element('div','sch-tools'),toggle=element('button','sch-toggle','수식 넣기');
    const panel=element('div','sch-panel'),buttons=element('div','sch-buttons');
    const sample=element('div','sch-sample'),error=element('div','sch-warning');
    toggle.type='button';toggle.setAttribute('aria-expanded','false');panel.hidden=true;
    toggle.onclick=()=>{panel.hidden=!panel.hidden;toggle.setAttribute('aria-expanded',String(!panel.hidden));};
    for(const entry of tools){
      const btn=element('button','',entry[0]);btn.type='button';btn.title=entry[1];
      btn.onclick=()=>insert(input,...entry);buttons.append(btn);
    }
    panel.append(buttons,element('div','sch-help','문장 안은 $x^2$, 별도 줄은 $$\\frac{a}{b}$$처럼 입력하세요. 한글은 \\text{환자 수}로 감싸세요.'));
    error.setAttribute('role','status');
    host.append(toggle,panel,sample,error);
    (input.closest('label')||input).after(host);
    const warn=message=>{error.textContent=message;error.hidden=!message;};
    let last;
    const refresh=()=>{
      const value=input.value;
      host.hidden=input.readOnly||input.disabled;
      if(value===last)return;
      last=value;
      const math=tokens(value);
      sample.hidden=!math.length;
      sample.replaceChildren();
      let problem='';
      for(const t of math){
        const preview=element('span',t.display?'sch-display':'');
        const issue=typeset(t,preview);
        if(issue){problem||=issue;continue;}
        sample.append(preview);
      }
      warn(problem);
    };
    input.addEventListener('input',refresh);
    const info={host,warn,refresh};state.set(input,info);refresh();return info;
  }
  // Preserve an unchanged field exactly when publishing a different edit.
  function fill(input,raw,value=raw){
    input.value=value;
    const info=attach(input);
    info.raw=raw;info.initial=input.value;info.refresh();
  }
  function read(input){
    const info=state.get(input);
    return info&&input.value===info.initial?info.raw:input.value;
  }
  function check(...inputs){
    for(const input of inputs){
      if(input.disabled||input.readOnly||state.get(input)?.initial===input.value)continue;
      const message=validate(input.value);
      if(message){input.focus();throw Error(message);}
    }
  }
  const api={restore,changes,layouts,render,split,walker,attach,fill,read,check,validate,tokens,plain};
  root.SCHMath=api;
  if(typeof module==='object'&&module.exports)module.exports=api;
})(globalThis);
