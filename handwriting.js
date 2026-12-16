/* A sheet uses 1,000 document units at every zoom level. The unmarked
   background is composed from the same source clips as the question card. */
(() => {
  'use strict';
  const store=window.SCHInkStore, modal=document.createElement('dialog');
  modal.id='inkEditor';modal.setAttribute('aria-label','손필기');
  const paths={
    undo:'M9 5 3 11l6 6M4 11h10a6 6 0 0 1 6 6v2',
    redo:'m15 5 6 6-6 6m5-6H10a6 6 0 0 0-6 6v2',
    move:'M7 12V6a1.5 1.5 0 0 1 3 0v5-7a1.5 1.5 0 0 1 3 0v7-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v7q0 7-7 7-4 0-6-4l-3-5q-1-3 2-2l2 2',
    erase:'M3 13 13 3q1-1 2 0l6 6q1 1 0 2L10 21H8l-5-5q-1-1.5 0-3ZM8 8l8 8m-6 5h11',
    line:'M6 18 18 6M4 16a2 2 0 1 0 0 4 2 2 0 1 0 0-4M20 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4',
    pen:'m3 21 2-7L16 3q1-1 2 0l3 3q1 1 0 2L10 19l-7 2Zm2-7 5 5m3-13 5 5',
    marker:'m4 14 9-11q1-1 2 0l6 5q1 1 0 2l-10 9-7-5Zm3-3 7 5M5 15l-3 5h6l2-2',
    settings:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0m7 10a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0',
    expand:'M4 9V4h5m6 0h5v5M4 15v5h5m6 0h5v-5',
    close:'m6 6 12 12M18 6 6 18',save:'M12 3v12m-5-5 5 5 5-5M4 17v4h16v-4',
    plus:'M5 12h14M12 5v14',minus:'M5 12h14',up:'m5 12 7-7 7 7m-7-6v14',
    note:'M5 3h10l4 4v14H5ZM9 11h6m-6 4h4'
  };
  const icon=id=>'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="'+paths[id]+'"/></svg>';
  const action=(id,img,label)=>'<button type="button" id="ink'+id+'" title="'+label+'" aria-label="'+label+'">'+icon(img)+'</button>';
  const tools=[['pen','펜'],['marker','형광펜'],['line','직선'],['erase','지우개'],['move','이동']];
  modal.innerHTML=`
    <header>
      <div class="ink-info"><strong id="inkTitle">손필기</strong><span id="inkStatus" role="status"></span></div>
      <div class="ink-group">${action('Undo','undo','실행 취소')}${action('Redo','redo','다시 실행')}</div>
      ${action('Focus','expand','집중 모드')}${action('Options','settings','도구 설정')}
      <button id="inkDone" type="button">완료</button>
    </header>
    <div class="ink-strip">
      <div class="inkTools" role="group" aria-label="필기 도구">
        ${tools.map(([tool,label])=>'<button type="button" title="'+label+'" aria-label="'+label+'" data-tool="'+tool+'">'+icon(tool)+'<span>'+label+'</span></button>').join('')}
      </div>
      <div class="inkColors" role="group" aria-label="빠른 색상">
        <span id="inkPalette"></span><button id="inkMix" type="button" aria-label="색상과 굵기 조절" title="색상과 굵기 조절"></button>
      </div>
      <div id="inkSizes" role="group" aria-label="빠른 굵기"></div>
    </div>
    <section id="inkPanel" aria-label="도구 설정" hidden>
      <div class="ink-heading"><strong>도구 설정</strong>${action('Dismiss','close','설정 닫기')}</div>
      <div class="ink-size-row"><label for="inkSize">굵기</label><input type="range" min="1" max="44" id="inkSize"><output for="inkSize" id="inkWidth"></output></div>
      <div id="inkSample" aria-hidden="true"><span></span></div>
      <div class="ink-mix"><input type="color" id="inkColor" aria-label="RGB 색상 선택"><div id="inkRGB"></div></div>
      <label class="ink-switch"><input id="inkStylus" type="checkbox">펜 전용 · 손가락으로 이동</label>
      <label class="ink-switch"><input id="inkStraight" type="checkbox" checked>선 끝을 0.5초 누르면 직선</label>
      <label class="ink-switch"><input id="inkBottom" type="checkbox">도구 막대를 아래에 배치</label>
      <button id="inkExport">${icon('save')}문제·해설 이미지 저장</button><button id="inkClear">필기 전체 지우기</button>
    </section>
    <div id="inkScroll" tabindex="0" aria-label="필기 용지"><div id="inkPaper"></div></div>
    <footer>
      <button id="inkReveal">해설 보기</button>
      ${action('Top','up','문제 처음으로')}
      <span id="inkTip"></span>
      <div class="ink-group">${action('Minus','minus','축소')}<button id="inkFit" aria-label="폭 맞춤" title="폭 맞춤">100%</button>${action('Plus','plus','확대')}</div>
    </footer>`;

  document.body.append(modal);
  const $=id=>modal.querySelector('#ink'+id), paper=$('Paper'), box=$('Scroll'), NS='http://www.w3.org/2000/svg';
  const svg=(tag,attrs={})=>{
    const e=document.createElementNS(NS,tag);
    for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);
    return e;
  };
  const prefs={tool:'pen',pen:'#1953cc',marker:'#ffdc26',thick:3,wide:23,radius:12};
  try{Object.assign(prefs,JSON.parse(localStorage.getItem('sch.ink.tools')||'{}'));}catch{}
  let q,sheet,layer,layout,revealed,zoom=1,strokes=[],undo=[],redo=[],draw,hold,operation=0;
  const fingers=new Map();
  const limit=(v,low,high)=>Math.min(high,Math.max(low,v));
  const xy=e=>[e.clientX,e.clientY];
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const middle=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const key=()=>prefs.tool==='marker'?'marker':'pen';
  const widthKey=()=>prefs.tool==='erase'?'radius':key()==='pen'?'thick':'wide';
  const presets=()=>prefs.tool==='erase'?[5,12,24]:key()==='pen'?[2,3,7]:[12,23,36];
  const palette=['#151b24','#1953cc','#e43547','#139875','#ffdc26','#a046cf'];
  const highlights=['#ffdc26','#59e2af','#ff8cb6','#78c5ff','#feab69','#c895ff'];
  function showStatus(message){
    $('Status').textContent=message;
    $('Status').dataset.state=/실패|초과|못했/.test(message)?'warning':/저장됨|동기화됨/.test(message)?'ok':'idle';
  }
  function style(){
    for(const b of modal.querySelectorAll('button[data-tool]'))b.setAttribute('aria-pressed',b.dataset.tool===prefs.tool);
    const marker=key()==='marker',colors=marker?highlights:palette;
    const names=marker?['레몬','민트','분홍','하늘','살구','연보라']:['검정','파랑','빨강','초록','노랑','보라'];
    [...$('Palette').children].forEach((b,i)=>{
      const hex=colors[i];b.dataset.color=hex;b.style.setProperty('--ink',hex);
      b.title=names[i];b.setAttribute('aria-label',names[i]);
      b.toggleAttribute('data-bright',marker||i===4);
      b.setAttribute('aria-pressed',prefs[key()]===hex);
    });
    $('Color').value=prefs[key()];$('Size').value=prefs[widthKey()];$('Width').value=$('Size').value;
    [...$('RGB').querySelectorAll('input')].forEach((e,i)=>e.value=parseInt($('Color').value.slice(1+2*i,3+2*i),16));
    $('Stylus').checked=!!prefs.stylus;$('Straight').checked=prefs.straight!==false;
    $('Bottom').checked=!!prefs.bottom;modal.classList.toggle('bottom',!!prefs.bottom);
    $('Tip').textContent=prefs.tool==='move'?'드래그로 이동':prefs.tool==='erase'?'닿은 획 지우기':prefs.tool==='line'?'드래그로 직선 긋기':prefs.stylus?'펜으로 필기 · 손가락으로 이동':'두 손가락으로 확대·이동';
    modal.style.setProperty('--stroke',prefs[key()]);
    modal.style.setProperty('--weight',Math.min(30,prefs[widthKey()])+'px');
    $('Mix').classList.toggle('custom',!colors.slice(0,[...$('Palette').children].filter(b=>getComputedStyle(b).display!=='none').length).includes(prefs[key()]));
    $('Sample').classList.toggle('eraser',prefs.tool==='erase');
    [...$('Sizes').children].forEach((b,i)=>{
      const size=presets()[i];
      b.setAttribute('aria-pressed',prefs[widthKey()]===size);
      b.setAttribute('aria-label','굵기 '+size);b.title='굵기 '+size;
      b.style.setProperty('--size',(prefs.tool==='pen'||prefs.tool==='line'?[2,4,7]:[5,9,14])[i]+'px');
    });
    paper.dataset.tool=prefs.tool;
    try{localStorage.setItem('sch.ink.tools',JSON.stringify(prefs));}catch{}
  }
  function setColor(hex){
    if(['erase','move'].includes(prefs.tool))prefs.tool='pen';
    prefs[key()]=hex;style();
  }
  palette.forEach(()=>{
    const b=document.createElement('button');b.type='button';
    b.onclick=()=>setColor(b.dataset.color);$('Palette').append(b);
  });
  for(const channel of 'RGB'){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='number';input.min=0;input.max=255;input.inputMode='numeric';label.append(channel,input);
    input.onchange=()=>setColor('#'+[...$('RGB').querySelectorAll('input')].map(e=>limit(Math.round(Number(e.value)),0,255).toString(16).padStart(2,'0')).join(''));
    $('RGB').append(label);
  }
  for(const [i] of presets().entries()){
    const b=document.createElement('button');b.type='button';
    b.onclick=()=>{if(prefs.tool==='move')prefs.tool='pen';prefs[widthKey()]=presets()[i];style();};
    $('Sizes').append(b);
  }
  for(const b of modal.querySelectorAll('button[data-tool]'))b.onclick=()=>{
    if(b.dataset.tool===prefs.tool&&prefs.tool!=='move')settings($('Panel').hidden);
    else {prefs.tool=b.dataset.tool;settings(false);style();}
  };
  $('Color').oninput=e=>setColor(e.target.value);
  $('Size').oninput=e=>{if(prefs.tool==='move')prefs.tool='pen';prefs[widthKey()]=Number(e.target.value);style();};
  $('Stylus').onchange=e=>{prefs.stylus=e.target.checked;style();};
  $('Straight').onchange=e=>{prefs.straight=e.target.checked;style();};
  $('Bottom').onchange=e=>{prefs.bottom=e.target.checked;style();};
  function settings(on){
    $('Panel').hidden=!on;
    for(const b of [$('Options'),$('Mix')]){
      b.setAttribute('aria-expanded',on);b.setAttribute('aria-controls','inkPanel');
    }
    if(on)$('Panel').scrollTop=0;
  }
  $('Options').onclick=$('Mix').onclick=()=>settings($('Panel').hidden);
  $('Dismiss').onclick=()=>{settings(false);$('Options').focus();};
  $('Focus').onclick=()=>{
    settings(false);
    const active=modal.classList.toggle('focused');
    $('Focus').setAttribute('aria-pressed',active);
    $('Focus').title=active?'도구 다시 보기':'집중 모드';
    $('Focus').setAttribute('aria-label',$('Focus').title);
  };
  $('Top').onclick=()=>box.scrollTo(0,0);
  box.addEventListener('pointerdown',e=>{
    if(!$('Panel').hidden){settings(false);e.preventDefault();e.stopPropagation();}
  },true);

  // Persist line positions as well as region geometry so mobile font metrics
  // and later changes to a corrected answer cannot displace existing ink.
  function makeLayout(item){
    const parts=[],measure=document.createElement('canvas').getContext('2d');
    let y=18;
    function paragraph(content,heading=false){
      if(!content)return;
      measure.font='25px "SCH Pretendard", sans-serif';
      for(const row of String(content).split(/\r?\n/)){
        let text='',length=0;
        const line=()=>{parts.push({text,y:y+27,heading});y+=37;text='';length=0;};
        for(const c of row){
          const w=measure.measureText(c).width;
          if(length+w>878)line();
          length+=w;text+=c;
        }
        line();
      }
      y+=12;
    }
    function image(value){
      const r=typeof value==='string'?{src:value}:value;
      const size=r.size||window.SCH_IMAGE_SIZES.main[r.src]||[1000,1000];
      const rect=r.rect||[0,0,...size],w=rect[2]-rect[0],h=rect[3]-rect[1];
      const width=Math.min(952,w*2.4),height=width*h/w;
      parts.push({src:r.src,rect,size,x:(1000-width)/2,y,w:width,h:height,faint:!!r.faintScan});
      y+=height+6;
    }
    function clips(kind){
      const list=[...(item[kind+'Pages']||[]),...(item[kind+'Images']||[])];
      list.forEach(image);return list.length>0;
    }
    paragraph(item.source||item.no+'번',true);
    const shared=item.sharedCase;
    if(shared){paragraph(shared.text);[...(shared.images||[]),...(shared.regions||[])].forEach(image);}
    if(item.sourceCombined||item.questionSourceAfterAnswer||item.sourcePageFallback||item.splitFrom||!clips('source')){
      paragraph(item.stem);
      (item.questionFigureRegions?.length?item.questionFigureRegions:item.hideQuestionFigures?[]:item.images||[]).forEach(image);
      item.choices.forEach((choice,i)=>{paragraph((i+1)+'. '+choice);if(item.choiceMedia?.[i+1])image(item.choiceMedia[i+1]);});
    }
    const split=Math.ceil(y)+10;y=split+10;
    paragraph('해설    '+(item.answer.length?'정답  '+item.answer.map(i=>'①②③④⑤⑥⑦⑧⑨⑩'[i-1]||i).join('  '):'원문 확인'),true);
    const correction=item.adminCorrection?.explanation || (item.sourceExplanationDisputed && item.answerResolution?.note);
    const text=correction||item.learnerExplanation||item.questionExplanation||item.recoveredExplanation;
    if(text)paragraph(text);
    if(!correction&&!clips('sourceAnswer')){
      if(!text)paragraph(item.originalAnswerText||item.answerText);
      (item.images_a||[]).forEach(image);
    }
    return {parts,split,height:Math.ceil(y)+24,revision:item.adminCorrection?.revision||0};
  }
  // Old sheets include two writing pads. Trim only unused space. Move the
  // answer and its annotations together, keeping a crossing stroke intact.
  function compactSheet(page,marks){
    if(!page.notes||!page.answerNotes)return page;
    const {parts,split,notes,answerNotes,height,revision}=page;
    let top=notes,bottom=answerNotes;
    const below=[];
    for(const stroke of marks){
      let lo=Infinity,hi=0;
      for(const [,y] of stroke.p){lo=Math.min(y,lo);hi=Math.max(y,hi);}
      const edge=Math.ceil(hi+stroke.w/2+10);
      if(lo<split)top=Math.max(top,edge);
      else below.push(stroke);
      bottom=Math.max(bottom,edge);
    }
    const shift=Math.max(0,split-top);
    for(const p of parts)if(p.y>=split)p.y-=shift;
    for(const stroke of below)for(const point of stroke.p)point[1]-=shift;
    return {parts,split:split-shift,height:Math.min(height,bottom)-shift,revision};
  }
  function paint(ctx,images,all){
    ctx.fillStyle='white';ctx.fillRect(0,0,1000,layout.height);
    for(const p of layout.parts){
      if(p.y>=layout.split&&!all)continue;
      if(p.src){
        const img=images.get(p.src),[x,y,x1,y1]=p.rect;
        const sx=img.naturalWidth/p.size[0],sy=img.naturalHeight/p.size[1];
        if(p.faint)ctx.filter='invert(1) brightness(4) invert(1)';
        ctx.drawImage(img,x*sx,y*sy,(x1-x)*sx,(y1-y)*sy,p.x,p.y,p.w,p.h);
        ctx.filter='none';
      }else{
        ctx.fillStyle=p.heading?'#2759ab':'#111827';ctx.font=(p.heading?'bold ':'')+'25px "SCH Pretendard", sans-serif';
        ctx.fillText(p.text,52,p.y,900);
      }
    }
  }
  let images;
  async function background(id){
    const loaded=new Map();
    for(const {src} of layout.parts){
      if(!src||loaded.has(src))continue;
      if(!/^assets\/(img|sources)\/[^?#\\]+$/i.test(src)||src.includes('..'))throw Error('파일 주소 확인 필요');
      const img=new Image();img.src=SCHAssets.path(src);
      await img.decode();if(id!==operation)return;
      loaded.set(src,img);
    }
    images=loaded;
  }
  function curve(points){
    const [a,...tail]=points;
    if(!tail.length)return 'M'+a+'h.01';
    if(tail.length===1)return 'M'+a+'L'+tail[0];
    let d='M'+a;
    for(let i=0;i<tail.length-1;i++)d+='Q'+tail[i]+' '+middle(tail[i],tail[i+1]);
    return d+'L'+tail.at(-1);
  }
  function path(s){
    return svg('path',{d:curve(s.p),fill:'none',stroke:/^#[a-f0-9]{6}$/i.test(s.c)?s.c:'#1953cc',
      'stroke-width':limit(+s.w,1,44),'stroke-opacity':s.m?.35:1,'stroke-linecap':'round','stroke-linejoin':'round'});
  }
  function refresh(){
    layer.replaceChildren(...strokes.map(path));
    $('Undo').disabled=!undo.length;$('Redo').disabled=!redo.length;
    $('Clear').disabled=!strokes.length;
  }
  function render(){
    const h=revealed?layout.height:layout.split;
    paper.replaceChildren();
    // Separate strips avoid the canvas height limit on long iPad sheets.
    for(let y=0;y<h;y+=1800){
      const canvas=document.createElement('canvas');canvas.width=1300;canvas.height=Math.ceil(Math.min(1800,h-y)*1.3);
      const ctx=canvas.getContext('2d');ctx.scale(1.3,1.3);ctx.translate(0,-y);paint(ctx,images,revealed);paper.append(canvas);
    }
    sheet=svg('svg',{viewBox:'0 0 1000 '+h,preserveAspectRatio:'none','aria-label':'문제 위에 필기하기'});
    layer=svg('g');sheet.append(layer);paper.append(sheet);
    paper.style.aspectRatio='1000 / '+h;
    $('Reveal').textContent=revealed?'해설 가리기':'해설 보기';
    refresh();
  }
  function save(){
    showStatus('저장 중…');
    store.save(q,strokes.length?JSON.stringify({layout,strokes}):'');
  }
  function commit(next){
    undo.push(strokes);if(undo.length>80)undo.shift();redo=[];strokes=next;
    refresh();save();
  }
  function step(from,to){
    if(draw||!from.length)return;
    to.push(strokes);strokes=from.pop();refresh();save();
  }
  $('Undo').onclick=()=>step(undo,redo);
  $('Redo').onclick=()=>step(redo,undo);
  $('Clear').onclick=()=>{if(strokes.length&&confirm('이 문항의 손필기를 모두 지울까요?')){commit([]);settings(false);}};
  $('Reveal').onclick=()=>{
    if(!sheet||draw)return;
    revealed=!revealed;render();
    if(revealed&&paper.clientWidth*layout.split/1000>box.scrollTop+box.clientHeight)
      box.scrollTo({top:layout.split*paper.clientWidth/1000-18});
  };
  function resize(z=zoom,at,move=[0,0]){
    const r=paper.getBoundingClientRect(),v=box.getBoundingClientRect();
    const [x,y]=at||[v.x+v.width/2,v.y+v.height/2];
    zoom=limit(z,1,5);
    paper.style.width=Math.min(1040,box.clientWidth-(box.clientWidth>700?48:16))*zoom+'px';
    const after=paper.getBoundingClientRect();
    if(r.width)box.scrollBy(after.x+(x-r.x)*after.width/r.width-x-move[0],after.y+(y-r.y)*after.width/r.width-y-move[1]);
    $('Fit').textContent=Math.round(zoom*100)+'%';$('Minus').disabled=zoom===1;$('Plus').disabled=zoom===5;
  }
  $('Fit').onclick=()=>resize(1);
  $('Minus').onclick=()=>resize(zoom/1.3);
  $('Plus').onclick=()=>resize(zoom*1.3);
  box.addEventListener('wheel',e=>{
    if(!sheet||!(e.ctrlKey||e.metaKey))return;
    e.preventDefault();resize(zoom*Math.exp(-e.deltaY*.004),xy(e));
  },{passive:false});
  window.addEventListener('resize',()=>{
    if(!modal.open)return;
    const atTop=box.scrollTop===0;
    resize();if(atTop)box.scrollTop=0;
  });
  function point(e){
    const r=sheet.getBoundingClientRect(),factor=1000/r.width;
    return [limit(Math.round((e.clientX-r.x)*factor*10)/10,0,1000),limit(Math.round((e.clientY-r.y)*factor*10)/10,0,sheet.viewBox.baseVal.height)];
  }
  function erase(at){
    for(let i=0;i<strokes.length;i++){
      if(draw.removed.has(i))continue;
      const s=strokes[i];
      for(let k=0;k<s.p.length;k++){
        const a=s.p[k],b=s.p[k+1]||a,dx=b[0]-a[0],dy=b[1]-a[1];
        const t=limit(((at[0]-a[0])*dx+(at[1]-a[1])*dy)/(dx*dx+dy*dy||1),0,1);
        if(distance(at,[a[0]+dx*t,a[1]+dy*t])<=s.w/2+prefs.radius){
          draw.removed.add(i);layer.children[i].style.display='none';break;
        }
      }
    }
  }
  function finish(cancel=false){
    clearTimeout(hold);
    if(!draw)return;
    const d=draw;draw=null;
    if(cancel)refresh();
    else if(d.removed){if(d.removed.size)commit(strokes.filter((_,i)=>!d.removed.has(i)));}
    else commit([...strokes,d.stroke]);
  }
  paper.oncontextmenu=e=>e.preventDefault();
  paper.onpointerdown=e=>{
    if(!sheet||e.button!==0&&e.button!==5)return;
    e.preventDefault();
    if(draw?.pen&&e.pointerType!=='pen')return;
    paper.setPointerCapture(e.pointerId);
    if(e.pointerType==='pen'){finish(true);fingers.clear();}
    fingers.set(e.pointerId,xy(e));
    if(fingers.size>1){finish(true);return;}
    if((prefs.tool==='move'&&e.button!==5)||prefs.stylus&&e.pointerType==='touch')return;
    const p=point(e);
    draw={id:e.pointerId,pen:e.pointerType==='pen',anchor:p,line:prefs.tool==='line'};
    if(prefs.tool==='erase'||e.button===5){draw.removed=new Set();erase(p);return;}
    draw.stroke={p:[p],c:prefs[key()],w:prefs[widthKey()],m:prefs.tool==='marker'};
    draw.temp=path(draw.stroke);layer.append(draw.temp);
  };
  paper.onpointermove=e=>{
    if(!fingers.has(e.pointerId))return;
    const before=[...fingers.values()],prev=fingers.get(e.pointerId);
    fingers.set(e.pointerId,xy(e));
    if(!draw){
      const after=[...fingers.values()];
      if(after.length===2){
        const a=middle(...before),b=middle(...after);
        resize(zoom*distance(...after)/Math.max(1,distance(...before)),a,[b[0]-a[0],b[1]-a[1]]);
      }else box.scrollBy(prev[0]-e.clientX,prev[1]-e.clientY);
      return;
    }
    if(draw.id!==e.pointerId)return;
    const p=point(e);
    if(draw.removed){erase(p);return;}
    const s=draw.stroke;
    if(draw.line)s.p=[s.p[0],p];
    else{
      if(distance(s.p.at(-1),p)<.65)return;
      s.p.push(p);
      if(prefs.straight!==false&&distance(draw.anchor,p)>4){
        clearTimeout(hold);draw.anchor=p;
        if(distance(s.p[0],p)>22)hold=setTimeout(()=>{
          if(!draw||draw.stroke!==s)return;
          draw.line=true;s.p=[s.p[0],s.p.at(-1)];draw.temp.setAttribute('d',curve(s.p));
          $('Tip').textContent='직선 · 끝점을 움직여 조절';
        },500);
      }
    }
    draw.temp.setAttribute('d',curve(s.p));
  };
  paper.onpointerup=paper.onpointercancel=paper.onlostpointercapture=e=>{
    fingers.delete(e.pointerId);
    if(draw?.id===e.pointerId){const straight=draw.line;finish(e.type==='pointercancel');if(straight)style();}
  };
  $('Export').onclick=()=>{
    if(!sheet)return;
    try{
      const h=layout.height;
      const ratio=Math.min(1.6,15000/h,Math.sqrt(12000000/(1000*h)));
      const canvas=document.createElement('canvas');canvas.width=Math.floor(1000*ratio);canvas.height=Math.ceil(h*ratio);
      const ctx=canvas.getContext('2d');ctx.scale(ratio,ratio);paint(ctx,images,true);
      ctx.lineJoin=ctx.lineCap='round';
      for(const s of strokes){
        ctx.strokeStyle=s.c;ctx.lineWidth=s.w;ctx.globalAlpha=s.m?.35:1;ctx.stroke(new Path2D(curve(s.p)));
      }
      const a=document.createElement('a');a.download='SCH-'+q.sid+'-'+q.no+'.png';a.href=canvas.toDataURL();a.click();
      settings(false);
    }catch{alert('이미지 저장에 실패했습니다. 앱의 웹 주소에서 다시 열어주세요.');}
  };
  function close(){
    finish();store.flush();modal.close();operation++;fingers.clear();
    paper.replaceChildren();images=null;sheet=null;layer=null;q=null;undo=[];redo=[];strokes=[];
  }
  $('Done').onclick=close;
  modal.oncancel=e=>{e.preventDefault();if(!$('Panel').hidden)settings(false);else if(modal.classList.contains('focused'))$('Focus').click();else close();};
  modal.onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&e.target.tagName!=='INPUT'){
      e.preventDefault();if(e.shiftKey)$('Redo').click();else $('Undo').click();
    }
  };
  window.addEventListener('sch:ink',e=>{
    if(!q||!modal.open)return;
    if(e.detail.status==='account'){finish(true);close();return;}
    if(e.detail.id===q.sid+'~'+q.no)showStatus(e.detail.status);
  });
  window.SCHInk={async open(item,showAnswer){
    const run=++operation;q=item;revealed=showAnswer;
    $('Title').textContent=item.source||'손필기';showStatus('준비 중…');
    if(modal.classList.contains('focused'))$('Focus').click();
    $('Focus').setAttribute('aria-pressed','false');
    settings(false);style();modal.showModal();
    $('Clear').disabled=$('Undo').disabled=$('Redo').disabled=true;
    try{
      const row=await store.read(item);await document.fonts.ready;if(run!==operation)return;
      const saved=row?.body?JSON.parse(row.body):null;
      strokes=saved?.strokes||[];layout=saved?.layout?compactSheet(saved.layout,strokes):makeLayout(item);
      await background(run);if(run!==operation)return;
      render();resize(1);box.scrollTo(0,0);
      showStatus(store.status(item));
      if(layout.revision!==(item.adminCorrection?.revision||0))$('Tip').textContent='정정 전 필기 · 최신 해설은 문제에서 확인';
    }catch{
      if(run!==operation)return;
      showStatus('원문을 열지 못했습니다');
      paper.textContent='인터넷 연결이나 과목 다운로드 상태를 확인하고 다시 열어 주세요. 기존 필기는 유지됩니다.';
    }
  }};
})();
