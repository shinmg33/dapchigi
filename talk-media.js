/* Never upload a raw file. Draw the chosen crop onto a fresh, size-limited
   canvas. Strokes have their own layer so erasing never erases the source. */
(() => {
  'use strict';
  function dialog(title,markup) {
    const d=document.createElement('dialog');
    d.className='content-dialog talk-modal';d.setAttribute('aria-label',title);
    d.innerHTML=markup;
    document.body.append(d);return d;
  }
  const picker=dialog('문제 그림 선택','<header><h2>문제 그림 선택</h2><button>닫기</button></header><div class="picture-options"></div>');
  const editor=dialog('사진에 표시하기',[
    '<header><h2>사진에 표시하기</h2><button id="penCancel">취소</button></header>',
    '<div class="pen-tools"><div class="pens"></div><label>굵기 <input type="range" min="1" max="12" value="4" aria-label="펜 굵기"></label>',
    '<button id="rub" aria-pressed="false">지우개</button><button id="undo">실행 취소</button><button id="redo">다시 실행</button></div>',
    '<div class="artboard"><canvas id="penPaper" aria-label="첨부 사진"></canvas><canvas id="penInk" aria-label="사진 위에 펜이나 손가락으로 그리기"></canvas></div>',
    '<p class="section-help" role="status">환자 이름이나 등록번호가 보이는 사진은 올리지 마세요.</p>',
    '<footer><button id="penClear">표시 지우기</button><button class="talk-primary" id="penDone">사진 첨부</button></footer>'
  ].join(''));
  const viewer=dialog('댓글 사진 확대','<header><h2>첨부 사진</h2><button>닫기</button></header><img alt="댓글 첨부 사진">');
  const sel=s=>editor.querySelector(s);
  const base=sel('#penPaper'), ink=sel('#penInk'), ctx=ink.getContext('2d');
  let strokes=[],redo=[],pointer=null,color,attach,serial=0;
  function images(q) {
    const rows=[];
    const add=(src,name)=>{ if(src)rows.push({region:typeof src==='string'?{src}:src,name}); };
    (q.sharedCase?.images||[]).forEach((v,i)=>add(v,'공통 그림 '+(i+1)));
    (q.sharedCase?.regions||[]).forEach((v,i)=>add(v,'공통 자료 '+(i+1)));
    (q.questionFigureRegions?.length?q.questionFigureRegions:q.hideQuestionFigures?[]:q.images||[]).forEach((v,i)=>add(v,'문제 그림 '+(i+1)));
    for(const [n,v] of Object.entries(q.choiceMedia||{}))add(v,'보기 '+n);
    if(!q.questionSourceAfterAnswer && !q.sourceCombined) {
      (q.sourcePages||[]).forEach((v,i)=>add(v,'문제 원문 '+(i+1)));
      (q.sourceImages||[]).forEach((v,i)=>add(v,'문제 원문 '+(i+1)));
    }
    return rows;
  }
  async function draw(canvas,region,max) {
    const img=new Image();
    img.src=SCHAssets.path(region.src);
    await img.decode();
    const W=img.naturalWidth,H=img.naturalHeight;
    if(!W||!H || W*H>55000000)throw Error('사진이 너무 크거나 읽을 수 없습니다.');
    const [x,y,x1,y1]=region.rect||[0,0,W,H], [w,h]=region.size||[W,H];
    const dw=(x1-x)*W/w,dh=(y1-y)*H/h,scale=Math.min(1,max/Math.max(dw,dh));
    canvas.width=Math.max(1,Math.round(dw*scale));canvas.height=Math.max(1,Math.round(dh*scale));
    const c=canvas.getContext('2d');
    c.fillStyle='white';c.fillRect(0,0,canvas.width,canvas.height);
    if(region.faintScan)c.filter='invert(1) brightness(4) invert(1)';
    c.drawImage(img,x*W/w,y*H/h,dw,dh,0,0,canvas.width,canvas.height);
    c.filter='none';
  }
  function mode(hex){
    color=hex;
    sel('#rub').setAttribute('aria-pressed',String(!hex));
    for(const b of editor.querySelectorAll('.pens button'))b.setAttribute('aria-pressed',String(b.dataset.hex===hex));
  }
  for(const [hex,name] of [['#ed263d','빨강'],['#1882ff','파랑'],['#ffd21c','노랑'],['#17af74','초록'],['#15161b','검정'],['#ffffff','흰색']]){
    const b=document.createElement('button');b.dataset.hex=hex;b.style.setProperty('--ink',hex);
    b.setAttribute('aria-label',name+' 펜');b.onclick=()=>mode(hex);sel('.pens').append(b);
  }
  function segment(stroke,a,b) {
    ctx.lineCap='round';ctx.lineJoin='round';
    ctx.globalCompositeOperation=stroke.color?'source-over':'destination-out';
    ctx.strokeStyle=stroke.color||'#000';ctx.lineWidth=stroke.width;
    ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(b[0]+.001,b[1]+.001);ctx.stroke();
  }
  function buttons(){
    sel('#undo').disabled=sel('#penClear').disabled=!strokes.length;
    sel('#redo').disabled=!redo.length;
  }
  function redraw(){
    ctx.clearRect(0,0,ink.width,ink.height);
    for(const s of strokes)s.points.forEach((b,i)=>segment(s,s.points[i-1]||b,b));
    buttons();
  }
  function point(e){
    const r=ink.getBoundingClientRect();
    return [(e.clientX-r.left)*ink.width/r.width,(e.clientY-r.top)*ink.height/r.height];
  }
  ink.onpointerdown=e=>{
    if(pointer!==null || e.button!==0)return;
    e.preventDefault();ink.setPointerCapture(e.pointerId);pointer=e.pointerId;
    const p=point(e), s={points:[p],color,width:Number(sel('input').value)*ink.width/ink.getBoundingClientRect().width*(color?1:5)};
    strokes.push(s);redo=[];segment(s,p,p);buttons();
  };
  ink.onpointermove=e=>{
    if(pointer!==e.pointerId)return;
    const p=point(e),s=strokes.at(-1);
    segment(s,s.points.at(-1),p);s.points.push(p);
  };
  ink.onlostpointercapture=ink.onpointercancel=ink.onpointerup=e=>{if(pointer===e.pointerId)pointer=null;};
  sel('#rub').onclick=()=>mode(null);
  sel('#undo').onclick=()=>{if(strokes.length && pointer===null){redo.push(strokes.pop());redraw();}};
  sel('#redo').onclick=()=>{if(redo.length && pointer===null){strokes.push(redo.pop());redraw();}};
  sel('#penClear').onclick=()=>{if(pointer===null){redo.push(...strokes.reverse());strokes=[];redraw();}};
  sel('#penCancel').onclick=()=>editor.close();
  editor.onclose=()=>{base.width=ink.width=1;strokes=[];redo=[];attach=null;pointer=null;};
  function jpeg(){
    const result=document.createElement('canvas');
    for(let ratio=1;ratio>.2;ratio*=.72){
      result.width=Math.max(1,Math.round(base.width*ratio));result.height=Math.max(1,Math.round(base.height*ratio));
      const c=result.getContext('2d');for(const layer of [base,ink])c.drawImage(layer,0,0,result.width,result.height);
      for(const quality of [.88,.73,.6]){
        const data=result.toDataURL('image/jpeg',quality);
        if(data.startsWith('data:image/jpeg;')&&data.length<479900)return data;
      }
    }
    throw Error('용량을 줄이지 못했습니다. 작은 사진을 선택해 주세요.');
  }
  sel('#penDone').onclick=()=>{try{attach(jpeg());editor.close();}catch{sel('[role=status]').textContent='사진을 처리하지 못했습니다. 앱의 웹 주소에서 다시 시도해 주세요.';}};
  async function edit(region,done,fail) {
    const id=++serial;
    try{
      const buffer=document.createElement('canvas');
      await draw(buffer,region,1600);if(id!==serial)return;
      base.width=ink.width=buffer.width;base.height=ink.height=buffer.height;
      base.getContext('2d').drawImage(buffer,0,0);
      sel('.artboard').style.width='min(100%, '+(base.width/base.height*52)+'dvh)';
      strokes=[];redo=[];pointer=null;mode('#ed263d');buttons();attach=done;
      if(picker.open)picker.close();editor.showModal();
    }catch{if(id===serial)fail('그림을 열지 못했습니다. 내려받은 JPG·PNG 사진이나 앱의 웹 주소를 이용해 주세요.');}
  }
  picker.querySelector('button').onclick=()=>{++serial;picker.close();};
  picker.oncancel=()=>{++serial;};
  function choose(q,done,fail){
    const box=picker.querySelector('.picture-options');box.replaceChildren();
    for(const {region,name} of images(q)){
      const b=document.createElement('button'),thumb=document.createElement('canvas');
      b.append(thumb,name);box.append(b);
      draw(thumb,region,280).catch(()=>{thumb.replaceWith('미리보기 없음');});
      b.onclick=()=>edit(region,done,msg=>{picker.close();fail(msg);});
    }
    picker.showModal();
  }
  async function file(f,done,fail){
    if(!f)return;
    if(!/^image\/(png|jpeg|webp|gif|avif)$/i.test(f.type) || f.size>20000000)return fail('20 MB 이하 JPG, PNG, GIF, AVIF 또는 WebP 사진을 선택해 주세요.');
    const src=URL.createObjectURL(f);
    try{await edit({src},done,fail);}finally{URL.revokeObjectURL(src);}
  }
  viewer.querySelector('button').onclick=()=>viewer.close();
  viewer.onclose=()=>viewer.querySelector('img').removeAttribute('src');
  window.SCHMedia={images,choose,file,edit,show(src){viewer.querySelector('img').src=src;viewer.showModal();},
    reset(){++serial;for(const d of [editor,picker,viewer])if(d.open)d.close();}};
})();
