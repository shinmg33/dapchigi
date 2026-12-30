(() => {
  'use strict';
  const C=window.SCHContentCore;
  // A JPEG can be reused with different PDF drawing layers on different pages.
  const artwork=new Map((window.SCHPageArtwork||[]).map(row=>[row.key+'|'+row.side+'|'+row.src,row.region]));
  function annotated(q,answer,src){
    return artwork.get(C.key(q.sid,q.no)+'|'+(answer?'a':'q')+'|'+src);
  }
  function distinct(q,answer,files){
    const used=new Set();
    return files.filter(src=>{
      const crop=annotated(q,answer,src);
      if(!crop)return true;
      const id=crop.src+'|'+crop.rect.join(',')+'|'+crop.size.join(',');
      if(used.has(id))return false;
      used.add(id);return true;
    });
  }
  const element=(name,text,cls)=>{
    const n=document.createElement(name);
    if(text)n.textContent=text;
    if(cls)n.className=cls;
    return n;
  };
  function defaults(q,answer){
    if(answer)return [...(q?.answerFigures||[]),...distinct(q,true,(q?.images_a||[]).filter(src=>!q.sourceTableImages?.explanation?.includes(src)))];
    return q?.questionFigureRegions?.length?q.questionFigureRegions:q?.hideQuestionFigures?[]:
      (q?.images||[]).filter(src=>!q.sourceTableImages?.question?.includes(src));
  }
  function preview(q,value,answer=false){
    const label=answer?'해설':'문제';
    const box=element('div',null,'crop-preview');
    if(C.hiddenFigure(value)){
      box.textContent=answer?'해설 그림 없음 · 원문과 문제 그림은 유지됩니다.':'문제 그림 없음 · 원문과 해설은 유지됩니다.';
      return box;
    }
    const page=answer?C.answerFigurePage(q,value):C.figurePage(q,value);
    if(!page){
      const media=defaults(q,answer);
      if(!media.length)box.textContent='등록된 '+label+' 그림 없음';
      for(const raw of media){
        const mediaItem=typeof raw==='string'?(annotated(q,answer,raw)||raw):raw;
        if(mediaItem.rect){box.append(clip(mediaItem));continue;}
        const img=element('img');img.alt='기본 '+label+' 그림';img.src=SCHAssets.path(mediaItem);box.append(img);
      }
      return box;
    }
    box.append(clip(page),element('small','원문 '+page.page+'쪽에서 자른 그림'));
    return box;
  }
  function clip(page){
    const frame=element('span',null,'crop-result'),img=element('img');
    const [l,t,r,b]=page.rect,w=r-l,h=b-t;
    frame.style.aspectRatio=w+'/'+h;
    img.style.width=page.size[0]/w*100+'%';
    img.style.left=-l/w*100+'%';img.style.top=-t/h*100+'%';
    img.alt='선택한 원문 그림';img.onerror=()=>frame.replaceChildren('그림을 불러오지 못했습니다.');
    img.src=SCHAssets.path(page.src);frame.append(img);return frame;
  }
  function mount(host,q,initial,answer=false){
    const label=answer?'해설':'문제';
    host.replaceChildren();
    const pages=window.DAPCHIGI?.sourceDocuments?.[q.sourceDocument]?.pages||[];
    const max=Math.min(1000,pages.length);
    host.hidden=false;
    const recommended=!answer&&q.sid==='ob'&&String(q.no)==='207'&&q.sourceDocument==='ob.pdf'?[109,716,4070,8332,6400]:null;
    const first=(!C.hiddenFigure(initial)&&initial?.[0])||(answer&&(q.sourceAnswerPages?.[0]?.page||q.sourceAnswerStartPage))||q.sourcePages?.[0]?.page||q.pdfPage||1;
    let value=initial?.slice(),page=Math.min(max,Math.max(1,first)),drag=null;
    const details=element('details',null,'crop-picker'),summary=element('summary',label+' 그림 추가·교체');
    const info=element('p',(answer?'해설을 연 뒤에만 보입니다. 해설 그림을 새로 선택하면 기존 해설 그림을 대체해요. 문제 그림과 원문은 유지돼요.':'문제 그림을 바꿔도 해설 그림과 원문은 유지돼요.')+
      (max?' 원문에서 필요한 부분을 드래그하세요.':' 이 문항에는 선택할 원문 페이지가 없어요.'));
    const bar=element('div',null,'crop-bar'), stage=element('div',null,'crop-stage');
    const img=element('img'),rect=element('span'),result=element('div'),notice=element('p');
    const pageSelect=element('select');
    pageSelect.setAttribute('aria-label',answer?'해설 그림 원문 페이지':'그림 원문 페이지');
    for(let i=1;i<=max;i++)pageSelect.add(new Option(i+'쪽',String(i)));
    pageSelect.value=String(page);
    const btn=(title,fn)=>{const b=element('button',title);b.type='button';b.onclick=fn;return b;};
    const updateRect=v=>{
      rect.hidden=v?.length!==5||v[0]!==page;
      if(rect.hidden)return;
      const [,x,y,r,b]=v;
      rect.style.cssText='left:'+x/100+'%;top:'+y/100+'%;width:'+(r-x)/100+'%;height:'+(b-y)/100+'%';
    };
    const adjust=element('div',null,'crop-adjust');
    const controls=['왼쪽','위','오른쪽','아래'].map((label,i)=>{
      const l=element('label',label+' (%)'),input=element('input');
      input.type='number';input.min='0';input.max='100';input.step='0.01';input.inputMode='decimal';
      input.onchange=()=>{
        const next=value.slice();next[i+1]=Math.round(input.valueAsNumber*100);
        if(C.validFigure(next))set(next);
        else {input.value=String(value[i+1]/100);notice.textContent='그림의 너비와 높이는 각각 0.5% 이상이어야 합니다.';}
      };
      l.append(input);adjust.append(l);return input;
    });
    function show(){
      if(!max)return;
      pageSelect.value=String(page);
      img.src=SCHAssets.path(pages[page-1]);updateRect(value);
    }
    function paint(){
      updateRect(value);
      adjust.hidden=value?.length!==5;
      if(!adjust.hidden)controls.forEach((input,i)=>input.value=String(value[i+1]/100));
      summary.textContent=label+(C.hiddenFigure(value)?' 그림 없음 · 변경하기':
        value?.length?' 그림 편집 · '+value[0]+'쪽':' 그림 추가·교체·삭제');
      const hasBase=!!(recommended||defaults(q,answer).length);
      quick.hidden=!hasBase&&!initial?.length&&!value?.length;
      hide.disabled=C.hiddenFigure(value);
      hide.textContent=label+(hide.disabled?' 그림 없음':' 그림 없애기');
      restore.disabled=!value?.length;
      result.replaceChildren(preview(q,value,answer));
    }
    function set(v){
      value=v?.slice();notice.textContent='';
      if(v?.length===5&&page!==v[0]){page=v[0];show();}
      paint();host.dispatchEvent(new Event('input',{bubbles:true}));
    }
    pageSelect.onchange=()=>{page=Number(pageSelect.value);show();};
    const hide=btn(label+' 그림 없애기',()=>set(['hidden']));
    hide.className='crop-remove';
    const quick=element('div',null,'crop-bar');
    const restore=btn(answer?'기본 해설 그림으로 복원':'기본 그림으로 복원',()=>set([]));
    quick.append(hide,restore);
    bar.append(btn(answer?'해설 그림 선택 취소':'선택 취소',()=>set(initial)));
    if(max)bar.append(pageSelect);
    const point=e=>{
      const r=stage.getBoundingClientRect();
      return [(e.clientX-r.left)/r.width,(e.clientY-r.top)/r.height].map(n=>Math.round(Math.min(1,Math.max(0,n))*10000));
    };
    const area=e=>{
      const [l,t]=drag.origin,[r,b]=point(e);
      return [page,Math.min(l,r),Math.min(t,b),Math.max(l,r),Math.max(t,b)];
    };
    img.draggable=false;img.alt=answer?'해설 그림을 선택할 원문 페이지':'자를 영역을 선택할 원문 페이지';
    img.onerror=()=>notice.textContent='원문을 불러오지 못했어요. 연결을 확인한 뒤 다시 열어 주세요.';
    stage.onpointerdown=e=>{
      if(drag||e.button!==0||!img.naturalWidth)return;
      e.preventDefault();stage.setPointerCapture(e.pointerId);drag={id:e.pointerId,origin:point(e)};
    };
    stage.onpointermove=e=>{if(drag?.id===e.pointerId)updateRect(area(e));};
    stage.onpointerup=e=>{
      if(drag?.id!==e.pointerId)return;
      const next=area(e);drag=null;
      if(C.validFigure(next))set(next);
      else {updateRect(value);notice.textContent='그림이 들어가도록 조금 더 넓게 드래그해 주세요.';}
    };
    stage.onlostpointercapture=stage.onpointercancel=()=>{drag=null;updateRect(value);};
    stage.append(img,rect);notice.setAttribute('role','status');
    details.append(summary,info);
    if(recommended)details.append(btn('심박동·자궁수축 그래프 선택',()=>set(recommended)));
    result.setAttribute('aria-live','polite');
    details.append(bar,notice,result);
    if(max)details.append(stage,btn(answer?'숫자로 해설 영역 지정':'숫자로 영역 지정',()=>set([page,1000,2500,9000,7500])),adjust);
    details.ontoggle=()=>{if(details.open)show();};
    host.append(quick,details);paint();
    return {read:()=>value?.slice()};
  }
  // Use the same row and cell separators as the study screen. Delimiters
  // inside choices and explanation formulae must stay literal.
  function previewStem(host,stem){
    if(!stem?.includes(' | '))return;
    const frag=document.createDocumentFragment();
    let table;
    for(const part of SCHMath.split(stem,' / ')){
      const cells=SCHMath.split(part,' | ');
      if(cells.length===1){table=null;frag.append(element('div',part));continue;}
      if(!table){
        const wrap=element('div',null,'stem-table-wrap');
        table=element('table',null,'stem-table');wrap.append(table);frag.append(wrap);
      }
      const row=element('tr'),tag=table.rows.length?'td':'th';
      for(const cell of cells)row.append(element(tag,cell.trim()));
      table.append(row);
    }
    host.replaceChildren(frag);
  }
  // Read the full published page independently of the two crop pickers. The
  // source is the original question, never a live correction or draft value.
  function sourceReader(toggle,host,q){
    const pages=window.DAPCHIGI?.sourceDocuments?.[q.sourceDocument]?.pages;
    const question=q.sourcePages?.[0],answer=q.sourceAnswerPages?.[0];
    const first=question?.page||q.pdfPage;
    const last=answer?.page||q.sourceAnswerStartPage||first;
    const valid=p=>Number.isInteger(p)&&p>0&&typeof pages?.[p-1]==='string'&&!!pages[p-1];
    const reopen=!host.hidden;
    host.hidden=true;
    host.replaceChildren();
    toggle.onclick=null;
    toggle.setAttribute('aria-expanded','false');
    toggle.hidden=!valid(first);
    if(toggle.hidden)return;
    const id=host.id;
    const controls=element('div',null,'rf-source-controls');
    const jumps=element('div'),nav=element('div'),zoom=element('div');
    const view=element('div',null,'rf-source-view'),sheet=element('div',null,'rf-source-sheet');
    const notice=element('div',null,'rf-source-notice'),mark=element('span');
    const input=element('input');
    let page=0,scale=100,image,pendingY=null,ocr;
    function align(){
      if(pendingY===null||host.hidden||!image.clientHeight)return;
      view.scrollLeft=0;view.scrollTop=Math.max(0,pendingY*image.clientHeight-14);
      pendingY=null;
    }
    function button(parent,suffix,text,label,action){
      const b=element('button',text);
      b.id=id+suffix;b.type='button';b.title=label;b.setAttribute('aria-label',label);
      b.onclick=action;parent.append(b);
      return b;
    }
    const questionBtn=button(jumps,'Question','문제','문제 위치로 이동',()=>open(first,question));
    const answerBtn=button(jumps,'Answer','해설','해설 위치로 이동',()=>open(last,answer,true));
    answerBtn.disabled=!valid(last);
    const prev=button(nav,'Prev','‹','이전 페이지',()=>open(page-1));
    input.id=id+'Page';input.type='number';input.min='1';input.max=String(pages.length);
    input.inputMode='numeric';input.autocomplete='off';input.setAttribute('aria-label','원문 PDF 쪽수');
    const jump=()=>{
      if(valid(input.valueAsNumber)&&input.valueAsNumber!==page)open(input.valueAsNumber);
      else input.value=String(page);
    };
    input.onkeydown=e=>{
      if(e.key==='Enter'){e.preventDefault();e.stopPropagation();jump();}
    };
    input.onchange=jump;
    // Navigating the book must never count as a form edit or clear a warning.
    for(const type of ['change','input'])input.addEventListener(type,e=>e.stopPropagation());
    nav.append(input,element('span','/ '+pages.length));
    const next=button(nav,'Next','›','다음 페이지',()=>open(page+1));
    const out=button(zoom,'ZoomOut','−','원문 축소',()=>resize(scale-25));
    const fit=button(zoom,'Fit','100%','원문 너비에 맞추기',()=>resize(100));
    const plus=button(zoom,'ZoomIn','+','원문 확대',()=>resize(scale+25));
    function resize(value){
      const ratio=value/scale;
      const x=(view.scrollLeft+view.clientWidth/2)*ratio;
      const y=(view.scrollTop+view.clientHeight/2)*ratio;
      scale=value;
      sheet.style.width=scale+'%';fit.textContent=scale+'%';
      out.disabled=scale<=100;plus.disabled=scale>=300;
      view.scrollLeft=x-view.clientWidth/2;view.scrollTop=y-view.clientHeight/2;
    }
    function open(number,region,isAnswer=false){
      if(!valid(number))return;
      ocr?.reset();
      page=number;input.value=String(page);
      prev.disabled=page===1;next.disabled=page===pages.length;
      const anchored=!!region?.rect&&region.size?.[1]>0;
      questionBtn.classList.toggle('at-source',!isAnswer&&(anchored||number===first));
      answerBtn.classList.toggle('at-source',isAnswer);
      const img=element('img');
      img.alt='PDF 원문 '+page+'쪽';img.draggable=false;
      image=img;pendingY=null;mark.hidden=true;
      notice.hidden=false;notice.textContent='원문 '+page+'쪽 불러오는 중…';
      img.onload=()=>{
        if(img!==image)return;
        notice.hidden=true;
        ocr?.ready(img,region,isAnswer);
        const y=anchored?region.rect[1]/region.size[1]:0;
        if(anchored){
          mark.style.top=y*100+'%';
          mark.style.height=(region.rect[3]-region.rect[1])/region.size[1]*100+'%';
          mark.hidden=false;
        }
        pendingY=y;align();
      };
      img.onerror=()=>{
        if(img!==image)return;
        img.hidden=true;
        notice.textContent='원문을 불러오지 못했어요. 연결을 확인해 주세요.';
        button(notice,'Retry','다시 시도','원문 다시 시도',()=>open(number,region,isAnswer));
      };
      sheet.replaceChildren(img,mark);
      img.src=SCHAssets.path(pages[page-1]);
    }
    controls.append(jumps,nav,zoom);
    notice.setAttribute('role','status');
    view.tabIndex=0;view.setAttribute('role','region');view.setAttribute('aria-label','원문 PDF 전체 페이지');
    view.append(sheet,notice);host.append(controls,view);
    if(id==='rfSource')ocr=window.SCHSourceOCR?.mount(host,jumps,view,sheet,q);
    out.disabled=true;
    toggle.onclick=()=>{
      host.hidden=!host.hidden;
      if(host.hidden)ocr?.cancel();
      toggle.setAttribute('aria-expanded',String(!host.hidden));
      if(!host.hidden&&!page)open(first,question);
      else if(!host.hidden)align();
    };
    if(reopen)toggle.onclick();
  }
  window.SCHFigure={mount,preview,previewStem,sourceReader,annotated,distinct};
})();
