// Account sessions reuse only the review step. PDF and registration calls stay on loopback.
import {autosave} from './exam-autosave.js';
export async function setup({$,post,notice,el,btn,icon,options,subjects,title,refreshShelf}){
  const res=await fetch('./exam-editor.html',{cache:'no-store',credentials:'omit',redirect:'error'});
  if(!res.ok)throw Error('문항 검토 화면을 불러오지 못했습니다. 새로고침해 주세요.');
  const css=el('link');
  css.rel='stylesheet';css.href='./exam-editor.css';document.head.append(css);
  const screen=new DOMParser().parseFromString(await res.text(),'text/html').getElementById('intake');
  $('workspace').append(screen);
  for(const [id,name] of [['exBack','back'],['exPrevPage','back'],['exNextPage','next']])$(id).append(icon(name));
  $('exDrop').prepend(icon('upload'));
  options($('exSubject'),[['','과목 선택'],...subjects.map(s=>[s.id,title(s)])]);
  options($('exGrade'),[['','학년 미상'],...[1,2,3,4,5,6].map(g=>[g,g+'학년'])]);
  const roles={question:'문제',answer:'정답·해설',shared:'공통 지문',ignore:'제외'};
  const status=(msg='',level='')=>{notice('exStatus',msg,level);if(level==='bad')$('exStatus').focus();};
  const clone=value=>structuredClone(value);
  let step=0,file,session,layout,items=[],meta,pos=0,pg=0,axis,history=[],busy=false,ticket,view=0;
  const pages=new Map();
  const call=(key,value={})=>post('exam-'+key,{job:session.job,...value});
  let saves,remote;
  const submit=btn('이 시험지 검증',()=>run('미니PC에 이 시험지의 검증을 요청합니다…',async()=>{
    await remote.verify();
    clearJob();screen.hidden=true;$('catalog').hidden=false;
    $('accountShelf').scrollIntoView({block:'start'});
    await refreshShelf();
  }),'primary');
  $('exNext').after(submit);
  const formNames=['Subject','Section','Source','Year','Grade','Count','Numbers','Custom'];
  const prop=name=>name==='Custom'?'checked':'value';
  const form=()=>Object.fromEntries(formNames.map(name=>[name,$('ex'+name)[prop(name)]]));
  function snapshot(dirty){
    const patch={step,pg,pos,form:form()};
    if(dirty.has('meta'))patch.meta=meta;
    if(dirty.has('extraction'))patch.extraction=items.map(r=>r.draft);
    for(const key of dirty.keys()){
      const [field,i]=key.split(':');
      if(field==='layout')(patch.layout??={})[i]=layout[i];
      if(field==='edits'&&!patch.extraction)(patch.edits??={})[i]=items[i].draft;
    }
    return patch;
  }
  function indicator(state,detail){
    const out=$('exSaved');
    out.hidden=false;out.dataset.state=state;$('exRetry').hidden=state!=='error';
    out.textContent=state==='ok'?(remote?'✓ 계정에 저장됨 · ':'✓ 이 PC에 자동 저장됨 · ')+new Date(detail).toLocaleTimeString('ko-KR'):
      state==='saving'?'저장 중…':'저장 실패';
    if(state==='error')status(detail,'bad');
  }
  function attach(updated){
    saves=autosave({job:session.job,post,snapshot,indicator});
    indicator('ok',updated);
    options($('exPage'),session.pages.map((p,i)=>[i,(i+1)+' / '+session.pages.length+'쪽'+(p.caution?' · 확인':'')]));
    $('exDrop').disabled=true;
    $('exFilename').textContent='검토 중인 시험지 · '+session.pages.length+'쪽';
    $('exLength').textContent='다른 시험지는 저장 후 닫고 새로 등록하세요.';
  }
  $('exRetry').onclick=async()=>{
    try{await saves.flush();status('검토 내용이 저장되었습니다.','ok');}catch{}
  };
  $('exMeta').addEventListener('input',()=>saves?.mark());
  window.addEventListener('pagehide',()=>saves?.leaving());
  document.addEventListener('visibilitychange',()=>{if(document.hidden)saves?.leaving();});
  function refresh(){
    submit.hidden=!remote||!items.every(i=>i.draft.reviewed);
    $('exSteps').hidden=$('exModify').hidden=!!remote;
    screen.querySelector('h1').textContent=remote?'계정 문항 검토':'시험지 PDF 등록';
    $('exBack').setAttribute('aria-label',remote?'검토함으로 돌아가기':'이전 단계');
    if(remote){
      $('exSummary').textContent=remote.head.source+' · 검토를 마치면 미니PC에 이 시험지의 검증을 요청할 수 있습니다.';
      $('exNext').classList.toggle('primary',submit.hidden);
      $('exNext').textContent='저장 후 닫기';$('exNext').disabled=false;$('exClose').hidden=true;
      return;
    }
    $('exNext').classList.add('primary');
    $('exSummary').textContent=!step?'원문 대조 후 로컬 문항집에 반영':
      $('exSource').value+'  ·  '+session.pages.length+'쪽  ·  '+meta.numbers.length+'문항';
    $('exNext').textContent=['자동 추출','문항 검토','이 시험지 검증'][step];
    $('exNext').disabled=step===2&&!items.every(r=>r.draft.reviewed);
    $('exClose').hidden=!session;
  }
  function show(n){
    step=n;status();refresh();window.scrollTo(0,0);
    saves?.mark();
    ['exUpload','exLayout','exReview'].forEach((id,i)=>{
      $(id).hidden=n!==i;
      const marker=$('exSteps').children[i];
      marker.className=i<n?'passed':i===n?'active':'';
      if(i===n)marker.setAttribute('aria-current','step');
      else marker.removeAttribute('aria-current');
    });
    if(n===1)showPage();
    if(n===2)reviewItem();
  }
  async function run(msg,action){
    if(busy)return;
    const current=remote;
    busy=true;screen.inert=true;status(msg);
    try{await saves?.flush();await action();}
    catch(error){
      if(current&&current!==remote)return;
      const m=error.message.match(/^(\d+)(번|쪽)/);
      if(m&&step===2&&m[2]==='번'){
        const i=items.findIndex(r=>r.draft.number===m[1]);
        if(i>=0){pos=i;items[i].draft.reviewed=false;saves?.mark('edits:'+i);reviewItem();}
      }else if(m&&step===1&&m[2]==='쪽'&&session.pages[Number(m[1])-1]){
        pg=Number(m[1])-1;showPage();
      }
      screen.inert=false;
      status(error.message,'bad');
    }finally{busy=false;screen.inert=false;refresh();}
  }
  function clearJob(){
    saves?.stop();saves=null;$('exSaved').hidden=$('exRetry').hidden=true;$('exDrop').disabled=false;
    session=null;layout=null;items=[];meta=null;ticket=null;pages.clear();history=[];step=pos=pg=0;++view;
    $('exImage').removeAttribute('src');
    for(const id of ['exCrops','exParts','exBoxes','exRaw','exChoices','exList','exReport'])$(id).replaceChildren();
    remote=null;$('exForm').reset();
    for(const id of ['exSummary','exHeading','exWarning','exProgress','exAnswer','exStatus','exSaved'])$(id).textContent='';
  }
  function choose(f){
    if(session)return;
    status();
    if(f&&(!/\.pdf$/i.test(f.name)||!f.size||f.size>64*1024*1024))
      return status('64 MB 이하의 PDF 한 개를 선택하세요.','bad');
    clearJob();
    file=f;refresh();
    $('exFilename').textContent=f?f.name:'PDF를 끌어 놓거나 파일 선택';
    $('exLength').textContent=f?(f.size/1024/1024).toFixed(2)+' MB · 다른 파일 선택':'시험지 한 회 · 최대 64 MB, 300쪽';
    $('exDrop').classList.toggle('picked',!!f);
  }
  function close(){
    run('검토 내용을 저장하고 있습니다…',async()=>{
      if(session)await call('discard');
      clearJob();choose(null);$('exMeta').reset();custom();screen.hidden=true;
      $('catalog').hidden=false;$('exam').focus();
      await refreshShelf();
    });
  }
  window.addEventListener('beforeunload',e=>{
    if(saves?.warn()||busy){e.preventDefault();e.returnValue='';}
  });
  $('exClose').onclick=close;
  $('exBack').onclick=()=>{
    if(!remote)return step?show(step-1):close();
    if(!$('exRetry').hidden&&saves.warn()){
      if(!confirm('계정에 저장되지 않은 입력이 있습니다. 이 입력을 버리고 검토함으로 돌아갈까요?'))return;
      saves.stop();saves=null;
    }
    close();
  };
  $('exModify').onclick=()=>{pg=items[pos].regions.find(r=>r.role==='question').page-1;show(1);};
  $('exDrop').onclick=()=>$('exFile').click();
  $('exFile').onchange=()=>{
    const f=$('exFile').files[0];$('exFile').value='';if(f)choose(f);
  };
  $('exDrop').ondragover=e=>{e.preventDefault();$('exDrop').classList.add('picked');};
  $('exDrop').ondragleave=()=>$('exDrop').classList.toggle('picked',!!file);
  $('exDrop').ondrop=e=>{
    e.preventDefault();
    if(e.dataTransfer.files.length===1)choose(e.dataTransfer.files[0]);
    else status('시험지 한 회가 담긴 PDF 한 개를 선택하세요.','bad');
  };
  function custom(){
    const yes=$('exCustom').checked;
    $('exNumbersBox').hidden=!yes;$('exNumbers').required=yes;
    $('exCount').disabled=yes;$('exCount').required=!yes;
  }
  $('exCustom').onchange=custom;
  $('exMeta').onsubmit=e=>e.preventDefault();
  $('exForm').onsubmit=e=>e.preventDefault();
  function upload(){
    if(!file&&!session)return status('시험지 PDF를 선택하세요.','bad');
    if(!$('exMeta').reportValidity())return;
    const numbers=$('exCustom').checked?$('exNumbers').value.trim().split(/[,\s]+/):
      Array.from({length:Number($('exCount').value)},(_,i)=>String(i+1));
    if(!numbers.length||numbers.length>1000||numbers.some(n=>!/^[1-9]\d{0,5}$/.test(n))||new Set(numbers).size!==numbers.length)
      return status('문항 번호는 중복 없이 1~1,000개를 입력하세요.','bad');
    const info={sid:$('exSubject').value,source:$('exSource').value.trim(),section:$('exSection').value.trim(),
      grade:$('exGrade').value||null,year:Number($('exYear').value)||null,numbers};
    if(!info.source)return status('원문에 기재된 시험명을 입력하세요.','bad');
    run('이 PC에서 PDF를 읽고 문항과 정답 영역을 나누고 있습니다…',async()=>{
      if(!session){
        const upload=await post('exam-upload',file);
        const saved=await post('exam-start',{job:upload.job,meta:info,form:form(),layout:upload.pages.map(p=>p.parts)});
        session=upload;
        layout=session.pages.map(p=>clone(p.parts));
        attach(saved.updated);file=null;
      }
      meta=info;saves.mark('meta');show(1);
      const found=new Set(layout.flat().filter(p=>p.role==='question'&&p.number).map(p=>p.number));
      const missing=numbers.filter(n=>!found.has(n)),extra=[...found].filter(n=>!numbers.includes(n));
      const text='문항 번호 '+found.size+'개 감지 · 예상 '+numbers.length+'개';
      status(text+(missing.length?'  /  누락 '+missing.slice(0,16).join(', '):'')+
        (extra.length?'  /  예상 외 '+extra.slice(0,16).join(', '):'')+
        '\n각 쪽의 원문과 영역을 대조한 뒤 문항 검토로 이동하세요.',missing.length||extra.length?'warn':'ok');
    });
  }
  async function image(page){
    if(!pages.has(page)){
      const job=session.job;
      const data=await call('page',{page});
      const img=new Image();
      img.src='data:image/webp;base64,'+data.image;
      await img.decode();
      if(job!==session?.job)return img;
      if(pages.size>=4)pages.delete(pages.keys().next().value);
      pages.set(page,img);
    }
    return pages.get(page);
  }
  async function showPage(){
    saves?.mark();
    const key=++view;
    $('exPage').value=pg;$('exPrevPage').disabled=!pg;$('exNextPage').disabled=pg===layout.length-1;
    $('exCaution').textContent=session.pages[pg].caution;$('exCaution').hidden=!session.pages[pg].caution;
    $('exPagePanel').scrollTop=0;$('exImage').removeAttribute('src');setAxis();draw();
    try{
      const src=(await image(pg+1)).src;
      if(view===key)$('exImage').src=src;
    }catch(e){if(view===key)status('원문을 열 수 없습니다. '+e.message,'bad');}
  }
  $('exPage').onchange=()=>{pg=Number($('exPage').value);showPage();};
  $('exPrevPage').onclick=()=>{pg--;showPage();};
  $('exNextPage').onclick=()=>{pg++;showPage();};
  function zoom(key,target){
    $(key).onclick=()=>{$(key).textContent=$(target).classList.toggle('zoomed')?'축소':'확대';};
  }
  zoom('exZoom','exSheet');zoom('exMagnify','exCrops');
  function setAxis(value){
    axis=value;
    for(const b of $('exCut').querySelectorAll('[data-axis]'))b.setAttribute('aria-pressed',String(Number(b.dataset.axis)===axis));
    $('exSheet').style.cursor=axis==null?'pointer':axis?'row-resize':'col-resize';
    $('exTip').textContent=axis==null?'나누기 방향을 선택하고 글자 사이의 여백을 누르세요. 한 영역으로 합친 뒤 다시 나눌 수도 있습니다.':
      '원문에서 '+(axis?'가로':'세로')+' 경계를 추가할 위치를 누르세요.';
  }
  for(const b of $('exCut').querySelectorAll('[data-axis]'))b.onclick=()=>setAxis(axis===Number(b.dataset.axis)?null:Number(b.dataset.axis));
  function checkpoint(){
    saves?.mark('layout:'+pg);
    history.push([pg,clone(layout[pg])]);
    if(history.length>80)history.shift();
    $('exUndo').disabled=false;status();
  }
  $('exUndo').onclick=()=>{const [i,before]=history.pop();layout[i]=before;pg=i;saves.mark('layout:'+pg);showPage();};
  $('exReset').onclick=()=>{
    checkpoint();layout[pg]=[{role:'question',number:'',rect:[0,0,...session.pages[pg].size]}];setAxis();draw();
  };
  function draw(){
    const [w,h]=session.pages[pg].size;
    $('exSheet').style.aspectRatio=w+'/'+h;
    $('exUndo').disabled=!history.length;
    $('exBoxes').replaceChildren();$('exParts').replaceChildren();
    layout[pg].forEach((part,i)=>{
      const mark=el('div'),num=el('span',String(i+1)),row=el('div',null,'part'),role=el('select'),field=el('input');
      const [x,y,r,b]=part.rect;
      Object.assign(mark.style,{top:y/h*100+'%',left:x/w*100+'%',width:(r-x)/w*100+'%',height:(b-y)/h*100+'%'});
      options(role,Object.entries(roles));role.value=part.role;field.value=part.number;
      role.setAttribute('aria-label',(i+1)+'번째 영역 종류');field.setAttribute('aria-label',(i+1)+'번째 영역의 인쇄 번호');
      function update(){
        field.disabled=part.role==='ignore';field.placeholder=field.disabled?'가림':part.role==='shared'?'1, 2':'문항 번호';
        field.inputMode=part.role==='shared'?'text':'numeric';
        row.dataset.role=mark.dataset.role=part.role;num.title=roles[part.role];
        mark.replaceChildren(el('b',(i+1)+''));
      }
      role.onchange=()=>{checkpoint();part.role=role.value;if(part.role==='ignore')field.value=part.number='';update();};
      field.onfocus=()=>{mark.classList.add('highlight');};
      field.onblur=()=>mark.classList.remove('highlight');
      field.oninput=()=>{checkpoint();part.number=field.value.trim();};
      mark.onclick=e=>{
        if(axis==null){(field.disabled?role:field).focus();return;}
        const bounds=$('exSheet').getBoundingClientRect();
        const v=Number((axis?(e.clientY-bounds.top)*h/bounds.height:(e.clientX-bounds.left)*w/bounds.width).toFixed(3));
        if(v-part.rect[axis]<4||part.rect[axis+2]-v<4)return status('기존 경계에서 조금 더 떨어진 곳을 누르세요.','warn');
        checkpoint();
        const next=clone(part);next.rect[axis]=v;part.rect[axis+2]=v;
        if(part.role==='question'&&axis===1&&part.number)next.role='answer';
        layout[pg].splice(i+1,0,next);setAxis();draw();
      };
      update();$('exBoxes').append(mark);
      row.append(num,role,field);$('exParts').append(row);
    });
  }
  function extract(){
    run('문항 번호와 원문을 대조하고 보기를 분석하고 있습니다…',async()=>{
      const data=await call('extract',{layout,meta});
      const prev=new Map(items.map(r=>[r.draft.number,r]));
      const nextBasis=new Map(data.items.map(r=>[r.draft.number,r.draft.basis]));
      const changed=items.filter(r=>nextBasis.get(r.draft.number)!==r.draft.basis);
      if(changed.length&&!confirm('번호나 원문 영역이 바뀐 '+changed.length+'문항의 검토 내용이 초기화됩니다. 다시 추출할까요?'))return status();
      items=data.items.map(r=>prev.get(r.draft.number)?.draft.basis===r.draft.basis?prev.get(r.draft.number):r);
      pos=Math.min(pos,items.length-1);
      saves.mark('extraction');
      show(2);
    });
  }
  const draft=()=>items[pos].draft;
  function batchable(item){
    const d=item.draft;
    // Only unchanged, unambiguous, single-key five-choice text on one page.
    return !remote&&!d.reviewed&&!item.notes.length&&!item.labels&&!d.hide&&!d.repeat&&!d.reason&&
      d.kind==='choice'&&d.choices.length===5&&new Set(d.choices).size===5&&d.choices.every(s=>s.trim())&&
      d.stem.trim()&&d.answer.length===1&&d.answer[0]>=1&&d.answer[0]<=5&&d.explanation.trim()&&
      item.regions.length===2&&item.regions[0].role==='question'&&item.regions[1].role==='answer'&&
      item.regions[0].page===item.regions[1].page&&
      (!item.original||Object.keys(d).every(k=>k==='reviewed'||JSON.stringify(item.original[k])===JSON.stringify(d[k])));
  }
  const needsCheck=item=>!item.draft.reviewed&&(item.notes.length>0||
    item.draft.kind==='choice'&&!item.draft.answer.length);
  function reviewCounts(){
    const risks=items.filter(needsCheck).length, ready=items.filter(batchable).length;
    $('exRisk').hidden=!risks;
    $('exRisk').textContent='확인 필요 '+risks;
    $('exBatch').hidden=ready<2;
    $('exBatch').textContent='한꺼번에 대조 '+Math.min(ready,8);
  }
  function nav(){
    const done=items.filter(r=>r.draft.reviewed).length;
    reviewCounts();
    $('exProgress').textContent='검토 완료 '+done+' / '+items.length+'문항';
    $('exPending').disabled=done===items.length;
    $('exList').replaceChildren(...items.map(({draft:d},i)=>{
      const b=btn(d.number,()=>{pos=i;reviewItem();},'small',d.number+'번 '+(d.reviewed?'검토 완료':'미검토'));
      if(d.reviewed)b.classList.add('done');
      if(needsCheck(items[i])){b.classList.add('risk');b.title=items[i].notes.join(' · ');}
      if(i===pos)b.setAttribute('aria-current','true');
      return b;
    }));
    const bar=$('exList'),cur=bar.children[pos];
    if(cur.offsetLeft<bar.scrollLeft||cur.offsetLeft+cur.offsetWidth>bar.scrollLeft+bar.clientWidth)
      bar.scrollLeft=cur.offsetLeft-bar.clientWidth/2;
    $('exDone').textContent=draft().reviewed?'검토 완료됨':done===items.length-1?'검토 완료':'검토 완료 · 다음';
    $('exDone').disabled=draft().reviewed;
    refresh();
  }
  function changed(){
    queueMicrotask(()=>{
      reviewCounts();
      $('exList').children[pos]?.classList.toggle('risk',needsCheck(items[pos]));
    });
    saves.mark('edits:'+pos);
    if(draft().reviewed){draft().reviewed=false;nav();}
    ticket=null;status();
  }
  function grade(){
    const d=draft(),written=d.kind!=='choice';
    $('exAnswer').textContent=d.kind==='ox'?'O/X · '+items[pos].ox.join(', '):
      written?'주관식 · 자가 확인':d.answer.length?'정답  '+d.answer.map(n=>n+'번').join(', '):'채점 보류';
    $('exExplanation').readOnly=d.kind==='ox';
    $('exHold').hidden=written;$('exHold').disabled=!d.answer.length;
    $('exChoiceBox').hidden=written;
    [...$('exChoices').children].forEach((row,i)=>row.firstChild.setAttribute('aria-pressed',String(d.answer.includes(i+1))));
  }
  function choices(){
    const d=draft();
    $('exChoices').replaceChildren(...d.choices.map((text,i)=>{
      const wrap=el('div',null,'choice'),field=el('textarea'),n=i+1;
      field.rows=1;field.maxLength=4000;field.value=text;field.setAttribute('aria-label','보기 '+n);
      field.oninput=()=>{changed();d.choices[i]=field.value;};
      const toggle=btn(items[pos].labels[i]||String(n),()=>{
        changed();
        d.answer=d.answer.includes(n)?d.answer.filter(a=>a!==n):[...d.answer,n].sort((a,b)=>a-b);
        grade();
      },'number',n+'번 정답 선택');
      const remove=btn(icon('remove'),()=>{
        changed();d.choices.splice(i,1);d.answer=[];choices();
      },'icon','보기 '+n+' 삭제');
      wrap.append(toggle,field,remove);return wrap;
    }));
    $('exAdd').disabled=d.choices.length>=20;
    grade();
  }
  $('exAdd').onclick=()=>{changed();draft().choices.push('');choices();$('exChoices').lastChild.children[1].focus();};
  $('exHold').onclick=()=>{changed();draft().answer=[];grade();};
  $('exKind').onchange=()=>{
    const d=draft();
    if(d.choices.some(Boolean)&&!confirm('유형을 바꾸면 보기와 선택한 정답을 지웁니다. 계속할까요?')){
      $('exKind').value=d.kind;return;
    }
    changed();d.kind=$('exKind').value;d.answer=[];d.choices=d.kind==='choice'?['','']:[];choices();
  };
  const fields={exStem:'stem',exExplanation:'explanation',exRepeat:'repeat',exReason:'reason'};
  for(const [id,name] of Object.entries(fields))$(id).oninput=()=>{
    changed();draft()[name]=$(id).value;
  };
  $('exHide').onchange=()=>{changed();draft().hide=$('exHide').checked;};
  async function regionCanvas({page,rect:[x,y,r,b],size:[w,h]}){
    const source=await image(page);
    const canvas=el('canvas'),sx=source.naturalWidth/w,sy=source.naturalHeight/h;
    const left=Math.round(x*sx),top=Math.round(y*sy);
    canvas.width=Math.max(1,Math.round(r*sx)-left);canvas.height=Math.max(1,Math.round(b*sy)-top);
    canvas.getContext('2d').drawImage(source,-left,-top);
    return canvas;
  }
  async function evidence(item){
    const key=++view;
    $('exCrops').replaceChildren();$('exEvidence').scrollTop=0;
    $('exRaw').textContent=[item.shared,item.raw,item.rawAnswer].filter(Boolean).join('\n\n')||'이미지 전용 원문';
    try{
      for(const region of item.regions){
        if(remote){
          const img=await remote.picture(region);
          if(view!==key)return;
          const block=el('div');
          img.alt=roles[region.role]+' · '+region.page+'쪽';
          block.append(el('small',img.alt),img);$('exCrops').append(block);
          continue;
        }
        const {role,page}=region;
        const canvas=await regionCanvas(region);
        if(view!==key)return;
        const block=el('div');
        block.append(el('small',roles[role]+' · '+page+'쪽'),canvas);
        $('exCrops').append(block);
      }
    }catch(e){if(view===key)status('원문을 확인하지 못했습니다. '+e.message,'bad');}
  }
  function reviewItem(){
    saves.mark();
    const item=items[pos],d=draft();
    item.original??=clone(d);
    $('exHeading').textContent=d.number+'번 문항';
    options($('exKind'),[['choice','선택형'],['written','주관식'],...(item.ox?[['ox','O/X']]:[])]);
    $('exKind').value=d.kind;
    for(const [id,name] of Object.entries(fields))$(id).value=d[name];
    $('exHide').checked=d.hide;
    $('exHide').disabled=item.regions.some(r=>r.role==='shared');
    $('exRepeatBox').open=!!d.repeat;
    $('exWarning').hidden=!item.notes.length;
    $('exWarning').textContent=item.notes.join(' · ');
    if(d.kind==='choice'&&!d.choices.length)d.choices=['',''];
    choices();nav();evidence(item);status();
    window.scrollTo(0,0);
  }
  $('exRestore').onclick=()=>{
    if(confirm('이 문항을 처음 추출한 상태로 되돌릴까요?')){
      items[pos].draft=clone(items[pos].original);changed();reviewItem();
    }
  };
  function pending(){
    let index=items.findIndex((r,i)=>!r.draft.reviewed&&i>pos);
    if(index<0)index=items.findIndex(r=>!r.draft.reviewed);
    if(index>=0){pos=index;reviewItem();}
  }
  $('exPending').onclick=pending;
  $('exRisk').onclick=()=>{
    let i=items.findIndex((r,k)=>k>pos&&needsCheck(r));
    if(i<0)i=items.findIndex(needsCheck);
    if(i>=0){pos=i;reviewItem();}
  };
  const compare=$('exCompare'),accept=$('exAccept'),rows=$('exCompareRows');
  let batchId=0;
  $('exCloseCompare').onclick=()=>compare.close();
  compare.onclose=()=>{batchId++;rows.replaceChildren();accept.onclick=null;};
  $('exBatch').onclick=async()=>{
    const id=++batchId,batch=items.filter(batchable).slice(0,8),selected=new Set();
    if(!batch.length)return nav();
    rows.replaceChildren();accept.disabled=true;compare.showModal();compare.scrollTop=0;
    let ready=false;
    const count=()=>{
      accept.textContent='대조한 '+selected.size+'문항 검토 완료';
      accept.disabled=!ready||!selected.size;
    };
    try{
      for(const item of batch){
        const d=item.draft,section=el('section'),bar=el('div',null,'section'),pair=el('div',null,'pair');
        const original=el('div'),preview=el('div');
        for(const region of item.regions){
          const canvas=await regionCanvas(region);
          if(id!==batchId||!compare.open)return;
          original.append(canvas);
        }
        preview.append(el('strong',d.stem));
        d.choices.forEach((c,i)=>preview.append(el('p',(i+1)+'. '+c,d.answer.includes(i+1)?'key':'')));
        preview.append(el('p','정답 '+d.answer[0]+'번','key'),el('p',d.explanation));
        selected.add(item);
        const defer=btn('개별 검토로 남기기',()=>{
          if(selected.has(item))selected.delete(item);else selected.add(item);
          defer.textContent=selected.has(item)?'개별 검토로 남기기':'다시 포함';
          section.classList.toggle('deferred',!selected.has(item));count();
        },'small');
        bar.append(el('strong',d.number+'번 · '+item.regions[0].page+'쪽'),defer);
        pair.append(original,preview);section.append(bar,pair);rows.append(section);
      }
      ready=true;count();
      accept.onclick=()=>{
        if(id!==batchId||!compare.open||!selected.size)return;
        for(const item of selected)if(!items.includes(item)||!batchable(item))return compare.close();
        for(const item of selected){
          item.original??=clone(item.draft);
          item.draft.reviewed=true;saves.mark('edits:'+items.indexOf(item));
        }
        ticket=null;compare.close();nav();
        if(items.every(r=>r.draft.reviewed))reviewItem();else pending();
      };
    }catch(e){
      if(id===batchId){compare.close();status('원문을 불러오지 못했습니다. '+e.message,'bad');}
    }
  };
  $('exDone').onclick=()=>{
    const d=draft();
    if(!d.stem.trim())return status('원문에서 지문을 옮겨 주세요.','bad');
    if(d.kind==='choice'&&(d.choices.length<2||d.choices.some(s=>!s.trim())))
      return status('선택형은 빈칸 없이 보기를 2개 이상 입력하세요.','bad');
    if((d.answer.length||d.explanation.trim())&&!items[pos].regions.some(r=>r.role==='answer'))
      return status('정답 또는 해설이 있으면 영역 조정에서 정답·해설 영역을 지정하세요.','bad');
    d.reviewed=true;saves.mark('edits:'+pos);nav();
    if(items.every(r=>r.draft.reviewed)){
      status(remote?'모든 문항을 검토했습니다. 전체 검증을 누르고 계정 검토함에서 결과를 확인하세요.':
        '모든 문항을 검토했습니다. ‘이 시험지 검증’을 눌러 원문과 문항집 중복 여부를 확인하세요.','ok');
      window.scrollTo(0,0);
    }else pending();
  };
  const review=()=>({meta,layout,edits:items.map(r=>r.draft)});
  function verify(){
    window.scrollTo(0,0);
    run('원문 근거, 중복 문항과 채점 기준을 검사하고 있습니다…',async()=>{
      const result=await call('verify',{review:review()});
      const {documentId,count,graded,written,ox}=result;
      ticket=result.ticket;
      status('검증 통과 · 등록할 문항 수와 채점 방식을 확인하세요.','ok');
      $('exReport').textContent=$('exSubject').selectedOptions[0].text+'  ·  '+meta.source+
        '\n'+documentId+'  ·  '+layout.length+'쪽\n\n전체 '+count+'문항  ·  자동 채점 '+graded+
        '  ·  주관식 '+written+(ox?'  ·  O/X '+ox:'')+'  ·  채점 보류 '+(count-graded-written-ox);
      $('exConsent').checked=false;$('exCommit').disabled=true;
      $('exConfirm').showModal();
    });
  }
  $('exConsent').onchange=()=>{$('exCommit').disabled=!$('exConsent').checked;};
  $('exCancel').onclick=()=>$('exConfirm').close();
  $('exCommit').onclick=()=>{
    if(!$('exConsent').checked||!ticket)return;
    $('exConfirm').close();
    run('원본을 다시 읽고 전 과목 문항집을 생성하고 있습니다. 이 창을 열어 두세요…',async()=>{
      const saved=await call('save',{review:review(),ticket});
      sessionStorage.setItem('sch.exam.saved',JSON.stringify(saved));
      clearJob();busy=false;location.reload();
    });
  };
  $('exNext').onclick=()=>remote?close():[upload,extract,verify][step]();
  const start=async(id,connection)=>{
    let dataStep=0;
    if(connection){
      connection.check();remote=connection;
      items=remote.items;pos=remote.issueIndex??remote.head.pos;dataStep=2;
      saves=remote.saver(indicator,()=>pos);
      indicator('ok',remote.head.updated.toDate());
    }else if(id){
      const data=await post('exam-resume',{id});
      dataStep=data.step;session={job:data.job,pages:data.pages};
      ({layout,items,meta,pg,pos}=data);
      for(const name of formNames)$('ex'+name)[prop(name)]=data.form[name];
      custom();attach(data.updated);
    }else $('exSubject').value=$('subject').value;
    $('catalog').hidden=true;screen.hidden=false;
    show(dataStep);
    if(remote?.issueIndex!=null)status(remote.head.result.error,'bad');
  };
  start.revoke=()=>{
    if(!remote)return;
    clearJob();screen.hidden=true;$('catalog').hidden=false;
  };
  return start;
}
