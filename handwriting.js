/* A sheet uses 1,000 document units at every zoom level. The unmarked
   background is composed from the same source clips as the question card. */
(() => {
  'use strict';
  const store=window.SCHInkStore, modal=document.createElement('dialog');
  modal.id='inkEditor';modal.setAttribute('aria-label','손필기');
  modal.innerHTML=[
    '<header><strong id="inkTitle">손필기</strong><span id="inkStatus" role="status"></span><button id="inkDone">완료</button></header>',
    '<div class="inkTools" role="group" aria-label="필기 도구">',
    '<button data-tool="pen">펜</button><button data-tool="marker">형광펜</button><button data-tool="erase">지우개</button><button data-tool="move">이동</button>',
    '<button id="inkUndo" aria-label="실행 취소" title="실행 취소">↶</button><button id="inkRedo" aria-label="다시 실행" title="다시 실행">↷</button>',
    '<button id="inkOptions" aria-expanded="false" aria-controls="inkPanel">도구 설정</button></div>',
    '<div class="inkColors"><span id="inkPalette"></span><input type="color" id="inkColor" aria-label="RGB 색상 선택">',
    '<input type="range" min="1" max="44" id="inkSize" aria-label="펜 굵기"><output for="inkSize" id="inkWidth"></output></div>',
    '<div id="inkPanel" hidden><label><input id="inkStylus" type="checkbox"> 펜 전용 · 손가락으로 이동</label>',
    '<label><input id="inkStraight" type="checkbox" checked> 선 끝을 0.5초 누르면 직선</label>',
    '<div id="inkRGB"></div><button id="inkExport">문제·해설 이미지 저장</button><button id="inkClear">필기 전체 지우기</button></div>',
    '<div id="inkScroll" tabindex="0"><div id="inkPaper"></div></div>',
    '<footer><button id="inkReveal">해설 보기</button><span id="inkTip">두 손가락으로 확대·이동</span><button id="inkMinus" aria-label="축소">−</button><button id="inkFit" aria-label="폭 맞춤">100%</button><button id="inkPlus" aria-label="확대">＋</button></footer>'
  ].join('');
  document.body.append(modal);
  const $=id=>modal.querySelector('#ink'+id), paper=$('Paper'), box=$('Scroll'), NS='http://www.w3.org/2000/svg';
  const svg=(tag,attrs={})=>{
    const e=document.createElementNS(NS,tag);
    for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);
    return e;
  };
  const prefs={tool:'pen',pen:'#1953cc',marker:'#ffdc26',thick:3,wide:23};
  try{Object.assign(prefs,JSON.parse(localStorage.getItem('sch.ink.tools')||'{}'));}catch{}
  let q,sheet,layer,layout,revealed,zoom=1,strokes=[],undo=[],redo=[],draw,hold,operation=0;
  const fingers=new Map();
  const limit=(v,low,high)=>Math.min(high,Math.max(low,v));
  const xy=e=>[e.clientX,e.clientY];
  const distance=(a,b)=>Math.hypot(a[0]-b[0],a[1]-b[1]);
  const middle=(a,b)=>[(a[0]+b[0])/2,(a[1]+b[1])/2];
  const key=()=>prefs.tool==='marker'?'marker':'pen';
  const widthKey=()=>key()==='pen'?'thick':'wide';
  const palette=['#151b24','#1953cc','#e43547','#139875','#ffdc26','#a046cf'];
  function style(){
    for(const b of modal.querySelectorAll('[data-tool]'))b.setAttribute('aria-pressed',b.dataset.tool===prefs.tool);
    for(const b of $('Palette').children)b.setAttribute('aria-pressed',prefs[key()]===b.dataset.color);
    $('Color').value=prefs[key()];$('Size').value=prefs[widthKey()];$('Width').value=$('Size').value;
    [...$('RGB').querySelectorAll('input')].forEach((e,i)=>e.value=parseInt($('Color').value.slice(1+2*i,3+2*i),16));
    $('Stylus').checked=!!prefs.stylus;$('Straight').checked=prefs.straight!==false;
    $('Tip').textContent=prefs.tool==='move'?'드래그로 이동':prefs.stylus?'손가락으로 이동':'두 손가락으로 확대·이동';
    paper.dataset.tool=prefs.tool;
    try{localStorage.setItem('sch.ink.tools',JSON.stringify(prefs));}catch{}
  }
  function setColor(hex){
    prefs.tool=key();prefs[key()]=hex;style();
  }
  palette.forEach((hex,i)=>{
    const b=document.createElement('button');b.dataset.color=hex;b.style.setProperty('--ink',hex);
    b.setAttribute('aria-label',['검정','파랑','빨강','초록','노랑','보라'][i]);
    b.onclick=()=>setColor(hex);$('Palette').append(b);
  });
  for(const channel of 'RGB'){
    const label=document.createElement('label'),input=document.createElement('input');
    input.type='number';input.min=0;input.max=255;input.inputMode='numeric';label.append(channel,input);
    input.onchange=()=>setColor('#'+[...$('RGB').querySelectorAll('input')].map(e=>limit(Math.round(Number(e.value)),0,255).toString(16).padStart(2,'0')).join(''));
    $('RGB').append(label);
  }
  for(const b of modal.querySelectorAll('[data-tool]'))b.onclick=()=>{prefs.tool=b.dataset.tool;style();};
  $('Color').oninput=e=>setColor(e.target.value);
  $('Size').oninput=e=>{prefs.tool=key();prefs[widthKey()]=Number(e.target.value);style();};
  $('Stylus').onchange=e=>{prefs.stylus=e.target.checked;style();};
  $('Straight').onchange=e=>{prefs.straight=e.target.checked;style();};
  function settings(on){$('Panel').hidden=!on;$('Options').setAttribute('aria-expanded',on);}
  $('Options').onclick=()=>settings($('Panel').hidden);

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
    const split=y+65;y=split+22;
    paragraph('해설    '+(item.answer.length?'정답  '+item.answer.map(i=>'①②③④⑤⑥⑦⑧⑨⑩'[i-1]||i).join('  '):'원문 확인'),true);
    const correction=item.adminCorrection?.explanation;
    const text=correction||item.learnerExplanation||item.questionExplanation||item.recoveredExplanation;
    if(text)paragraph(text);
    if(!correction&&!clips('sourceAnswer')){
      if(!text)paragraph(item.originalAnswerText||item.answerText);
      (item.images_a||[]).forEach(image);
    }
    return {parts,split,height:Math.ceil(y+310),revision:item.adminCorrection?.revision||0};
  }
  function paint(ctx,images,all){
    ctx.fillStyle='white';ctx.fillRect(0,0,1000,layout.height);
    ctx.fillStyle='#e8eef7';ctx.fillRect(0,layout.split,1000,3);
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
      const img=new Image();img.src=src;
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
    $('Status').textContent='저장 중…';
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
  $('Reveal').onclick=()=>{if(!sheet||draw)return;revealed=!revealed;render();};
  function resize(z=zoom,at,move=[0,0]){
    const r=paper.getBoundingClientRect(),v=box.getBoundingClientRect();
    const [x,y]=at||[v.x+v.width/2,v.y+v.height/2];
    zoom=limit(z,1,5);
    paper.style.width=Math.min(1060,box.clientWidth-16)*zoom+'px';
    const after=paper.getBoundingClientRect();
    if(r.width)box.scrollBy(after.x+(x-r.x)*after.width/r.width-x-move[0],after.y+(y-r.y)*after.width/r.width-y-move[1]);
    $('Fit').textContent=Math.round(zoom*100)+'%';$('Minus').disabled=zoom===1;$('Plus').disabled=zoom===5;
  }
  $('Fit').onclick=()=>resize(1);
  $('Minus').onclick=()=>resize(zoom/1.3);
  $('Plus').onclick=()=>resize(zoom*1.3);
  window.addEventListener('resize',()=>{if(modal.open)resize();});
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
        if(distance(at,[a[0]+dx*t,a[1]+dy*t])<=s.w/2+12){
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
    if(prefs.tool==='move'||prefs.stylus&&e.pointerType==='touch')return;
    const p=point(e);
    draw={id:e.pointerId,pen:e.pointerType==='pen',anchor:p};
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
  modal.oncancel=e=>{e.preventDefault();close();};
  modal.onkeydown=e=>{
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&e.target.tagName!=='INPUT'){
      e.preventDefault();if(e.shiftKey)$('Redo').click();else $('Undo').click();
    }
  };
  window.addEventListener('sch:ink',e=>{
    if(!q||!modal.open)return;
    if(e.detail.status==='account'){finish(true);close();return;}
    if(e.detail.id===q.sid+'~'+q.no)$('Status').textContent=e.detail.status;
  });
  window.SCHInk={async open(item,showAnswer){
    const run=++operation;q=item;revealed=showAnswer;
    $('Title').textContent='손필기 · '+item.source;$('Status').textContent='준비 중…';
    settings(false);style();modal.showModal();
    $('Clear').disabled=$('Undo').disabled=$('Redo').disabled=true;
    try{
      const row=await store.read(item);await document.fonts.ready;if(run!==operation)return;
      const saved=row?.body?JSON.parse(row.body):null;
      strokes=saved?.strokes||[];layout=saved?.layout||makeLayout(item);
      await background(run);if(run!==operation)return;
      render();resize(1);box.scrollTo(0,0);
      $('Status').textContent=store.status(item);
      if(layout.revision!==(item.adminCorrection?.revision||0))$('Tip').textContent='정정 전 필기 · 최신 해설은 문제에서 확인';
    }catch{
      if(run!==operation)return;
      $('Status').textContent='원문을 열지 못했습니다';
      paper.textContent='인터넷 연결이나 과목 다운로드 상태를 확인하고 다시 열어 주세요. 기존 필기는 유지됩니다.';
    }
  }};
})();
