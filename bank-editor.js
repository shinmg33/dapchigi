(() => {
  'use strict';
  const $=id=>document.getElementById(id), F=window.SCHBankForm, api=window.SCHContent;
  const {subjects,sourceDocuments:docs}=window.DAPCHIGI, anchors=window.SCHBankAnchors;
  const count=n=>n.toLocaleString('ko-KR'), modeName=m=>F.modes[m];
  const title=s=>s.title.split(' (')[0], subject=sid=>subjects.find(s=>s.id===sid);
  const iconPaths={
    paper:'M14 2H5v20h14V7l-5-5ZM14 2v6h5M9 12h6m-6 4h6',
    search:'M16 16l5 5 M18 10.5a7.5 7.5 0 1 1-15 0a7.5 7.5 0 1 1 15 0',
    plus:'M12 5v14 M5 12h14', reset:'M3 11a9 9 0 1 1 2 7 M3 4v7h7',
    next:'M9 5l7 7-7 7',back:'M15 5l-7 7 7 7',remove:'M6 6l12 12 M6 18L18 6',
    check:'M21 12a9 9 0 1 1-9-9 M8 11l4 4 9-10',
    out:'M6 18L18 6 M7 6h11v11', upload:'M12 16V3 M6 9l6-6 6 6 M3 16v5h18v-5',
  };
  function el(tag,text,cls){
    const item=document.createElement(tag);
    if(text!=null)item.textContent=text;
    if(cls)item.className=cls;
    return item;
  }
  function icon(key){
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    for(const [k,v] of Object.entries({viewBox:'0 0 24 24',stroke:'currentColor','stroke-width':'1.9',
      fill:'none','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'}))svg.setAttribute(k,v);
    const path=document.createElementNS(svg.namespaceURI,'path');
    path.setAttribute('d',iconPaths[key]);svg.append(path);return svg;
  }
  document.querySelectorAll('[data-icon]').forEach(i=>i.replaceWith(icon(i.dataset.icon)));
  function btn(text,click,cls='',label=''){
    const b=el('button',typeof text==='string'?text:null,cls);b.type='button';
    if(typeof text!=='string')b.append(text);
    if(label){b.setAttribute('aria-label',label);b.title=label;}
    b.onclick=click;
    return b;
  }
  function notice(id,msg,level=''){
    const box=$(id);box.className='notice '+level;box.textContent=msg;box.hidden=!msg;
    if(id==='status'&&level==='bad')box.focus();
  }
  const press=(id,on)=>$(id).setAttribute('aria-pressed',String(on));
  function options(box,values){
    box.replaceChildren(...values.map(([value,text])=>new Option(text,value)));
  }
  const localHost=location.hostname==='127.0.0.1'&&!window.DAPCHIGI_CLOUD;
  const sessionKey='sch.bank.editor.session';
  let token='';
  if(localHost){
    const fragment=new URLSearchParams(location.hash.slice(1));
    if(fragment.has('local')){
      token=fragment.get('local');
      history.replaceState(null,'',location.pathname+location.search);
      sessionStorage.setItem(sessionKey,token);
    }else token=sessionStorage.getItem(sessionKey)||'';
  }
  const local=!!token;
  let user='', generation=0, busy=false, rows=[], index=new Map(), page=1, searchTimer;
  let form=null, base=null, original=null, ticket=null, started='', scrollYBefore=0;
  let currentPage=1, regionKey='sourcePages', drag=null, customKey=false;
  const pageSizes=new Map(), pageSize=15;
  let inspection, flagged=false;
  const reviewLabels={
    'other-exam-in-source':'다른 시험의 내용이 이어지는지 확인', 'printed-correction':'인쇄된 정답 변경 표시 확인',
    'answer-only':'정답 외에 해설이 있는지 확인', 'possible-missing-figure':'문제 그림 누락 여부 확인',
    'duplicate-option':'동일한 보기 확인', 'original-options':'원문 보기 복원 여부 확인',
    'uncovered-source-gap':'문제와 해설 사이에 빠진 내용 확인', 'possible-missing-answer-image':'해설 그림 누락 여부 확인',
    'fifth-in-explanation':'해설에 다섯 번째 보기가 포함됐는지 확인', 'no-answer-source':'답안 원문 확인',
    'no-text-explanation':'해설 텍스트 확인','combined-source':'문제와 해설 분리 확인','missing-prompt':'발문 누락 여부 확인',
    'multiple-printed-answers':'여러 정답 표기 확인','overlapping-source-regions':'문제·해설 범위 중첩 확인',
    'extra-source-row':'원문의 추가 보기 확인','solution-in-question':'문제 영역의 해설 노출 여부 확인',
    'thin-crop':'좁게 잘린 원문 영역 확인','whole-page-fallback':'원문 전체 페이지로 표시되는 문항',
    'incomplete-choice-media':'보기 그림 연결 확인','concept-or-mixed-stem':'지문에 다른 내용이 섞였는지 확인',
    'no-question-source':'문제 원문 확인','source-year':'출처 연도 대조','source-grade':'출처 학년 대조',
    'written-label-on-mcq':'주관식·선택형 구분 확인','printed-answer-disagrees':'표시된 답과 정답 대조',
  };
  function auditRows(){
    inspection=window.SCHBankAudit(window.SCHContentCore,rows.map(r=>r.q),docs,window.DAPCHIGI_OFFLINE.assets);
    for(const item of inspection.items)index.get(item.id).report=item;
    $('flagged').textContent='원문 확인 '+count(inspection.review);
  }
  $('flagged').onclick=()=>{flagged=!flagged;press('flagged',flagged);page=1;render();};
  async function post(action,body={},keepalive=false){
    const upload=action==='exam-upload';
    const res=await fetch('_bank/'+action,{method:'POST',cache:'no-store',redirect:'error',credentials:'omit',keepalive,
      headers:{'Content-Type':upload?'application/pdf':'application/json','X-SCH-Editor':token},body:upload?body:JSON.stringify(body)});
    if(!res.headers.get('content-type')?.includes('application/json'))throw Error('로컬 편집기 실행 창을 다시 열어 주세요.');
    const result=await res.json();
    if(!res.ok)throw Error(result.error||'문항집에 연결하지 못했습니다.');
    return result;
  }
  function permission(){
    if(!user||(!local&&(!api.state.admin||api.auth?.currentUser?.uid!==user)))
      throw Error('관리자 계정을 다시 확인하세요.');
  }
  function block(msg){
    account?.reset();
    ++generation; user='';form=null;base=original=ticket=null;started='';
    $('workspace').hidden=true;$('gate').hidden=false;$('gateText').textContent=msg;
    $('env').textContent='관리자 전용';$('login').hidden=!!api.state.user||!window.DAPCHIGI_CLOUD;
    $('confirm').close();$('form').reset();
    for(const id of ['results','preview','choices','tags','draftList','diff','status','banner','areaList'])$(id).replaceChildren();
    $('image').removeAttribute('src');
    $('edit').hidden=true;$('catalog').hidden=false;
  }
  function authorize(id){
    if(id===user)return;
    if(!anchors||anchors.bank!==window.DAPCHIGI_OFFLINE.bankSha256||Object.keys(anchors.items).length!==api.originals.size)
      return block('문항집과 검증 정보의 버전이 다릅니다. 앱을 업데이트한 후 다시 열어 주세요.');
    user=id;++generation;
    initAccount(generation);
    $('gate').hidden=true;$('workspace').hidden=false;$('audit').hidden=false;$('tabs').hidden=local;
    $('env').textContent=local?'로컬 편집':'웹 관리자';
    $('save').textContent=local?'미니PC 문항집에 저장':'비공개 편집안 저장';
    if(local){
      $('exit').href='index.html';$('exit').textContent='문제풀이 ↗';$('exit').target='_blank';
      $('home').href='bank-editor.html';
      refreshShelf();
    }
    if(!rows.length)buildIndex();
    const exam=local&&sessionStorage.getItem('sch.exam.saved');
    if(exam){
      sessionStorage.removeItem('sch.exam.saved');
      const {documentId,count,cleanupPending}=JSON.parse(exam);
      $('search').value=documentId;
      notice('banner','시험지 '+count+'문항을 표준 문항집에 등록했습니다. 전체 빌드와 검증을 통과했습니다. 운영에는 게시되지 않았습니다.','ok');
      if(cleanupPending)notice('banner','시험지를 등록했습니다. 검토 사본 정리에 실패했습니다. 목록에서 해당 사본을 삭제해 주세요.','warn');
    }
    const saved=local&&sessionStorage.getItem('sch.bank.saved');
    if(saved){
      sessionStorage.removeItem('sch.bank.saved');$('search').value=saved;
      notice('banner',saved+' 문항을 로컬 문항집에 저장했습니다. 전체 빌드와 검증을 통과했습니다. 운영에는 게시되지 않았습니다.','ok');
    }
    if(!local)showList();
    render();
  }
  function auth(){
    if(api.state.admin&&api.state.user)authorize(api.state.user.uid);
    else block(api.state.user?'관리자 계정으로만 문항집을 편집할 수 있습니다.':
      window.DAPCHIGI_CLOUD?'문항 관리자로 로그인해 주세요.':'로컬 문항 관리 실행 파일에서 편집기를 열어 주세요.');
  }
  $('login').onclick=()=>api.login().catch(e=>$('gateText').textContent=api.errorMessage(e));
  function buildIndex(){
    const years=new Set();
    rows=Array.from(api.originals,([key,q])=>{
      const shown=window.SCHProofreading.display(q),sub=title(subject(q.sid)),ys=F.years(q);
      const explanation=window.SCHContentCore.explanationOf(shown);
      const row={key,q,shown,sub,years:ys,mode:F.mode(q),explanation,
        text:F.terms(shown,sub,explanation)+' '+F.norm(q.stem)};
      index.set(key,row);ys.forEach(y=>years.add(y));
      for(const p of [...q.sourcePages||[],...q.sourceAnswerPages||[]])if(p.size)pageSizes.set(p.src,p.size);
      return row;
    });
    const list=subjects.map(s=>[s.id,title(s)]);
    options($('subject'),[['','전체 과목'],...list]);options($('sid'),list);
    options($('year'),[['','전체 연도'],...[...years].sort((a,b)=>b-a).map(y=>[y,y+'년']),['unknown','연도 미상']]);
    auditRows();
    $('summary').textContent=subjects.length+'개 과목  ·  '+count(rows.length)+'문항  ·  원문 '+Object.keys(docs).length+'개';
  }
  function render(){
    if(!user)return;
    const words=F.norm($('search').value).split(' ').filter(Boolean);
    const sid=$('subject').value, year=$('year').value, grade=$('mode').value;
    const selected=rows.filter(r=>(!flagged||r.report.review.length)&&F.matches(r,words,sid,year,grade));
    if(words.length===1&&/^[0-9-]+$/.test(words[0])){
      const exact=r=>String(r.q.no)===words[0]||r.q.displayNo===words[0];
      selected.sort((a,b)=>Number(exact(b))-Number(exact(a)));
    }
    const n=selected.length,last=Math.ceil(n/pageSize);
    page=Math.max(1,Math.min(page,last));
    const start=(page-1)*pageSize;
    $('found').textContent=(words.length||sid||year||grade?'검색 결과 ':'전체 ')+count(n)+'문항';
    $('range').textContent=n?count(start+1)+'–'+count(Math.min(n,start+pageSize))+' / '+count(n):'';
    const buttons=selected.slice(start,start+pageSize).map(r=>{
      const b=btn('',()=>open(r.key),'row');
      b.dataset.key=r.key;
      const a=el('span',null,'idcell'),t=el('span',null,'qtext');
      a.append(el('b',r.sub,'qid'),el('small',r.key));
      t.append(el('b',r.shown.stem||'원문 발문 확인 필요'),el('small',r.q.source+' · '+r.q.section));
      b.append(a,t,el('span',r.q.year||'미상','yearcell'),el('em',modeName(r.mode),'chip '+r.mode),icon('next'));
      return b;
    });
    if(!n)buttons.push(el('p','조건에 맞는 문항이 없습니다. 검색어나 필터를 바꿔 보세요.','empty'));
    $('results').replaceChildren(...buttons);
    const pager=$('pages');pager.replaceChildren();pager.hidden=last<=1;
    const nav=(label,n,aria)=>{
      const b=btn(label,()=>{page=n;render();$('list').scrollIntoView();},'',aria);
      b.disabled=n<1||n>last;if(n===page)b.setAttribute('aria-current','page');pager.append(b);
    };
    nav(icon('back'),page-1,'이전 페이지');
    const left=Math.max(1,Math.min(page-2,last-4));
    for(let n=left;n<=Math.min(last,left+4);n++)nav(String(n),n,n+'페이지');
    nav(icon('next'),page+1,'다음 페이지');
  }
  for(const id of ['subject','year','mode'])$(id).onchange=()=>{page=1;render();};
  $('search').oninput=()=>{clearTimeout(searchTimer);page=1;searchTimer=setTimeout(render,130);};
  $('reset').onclick=()=>{
    for(const id of ['subject','year','mode','search'])$(id).value='';
    flagged=false;press('flagged',false);page=1;render();$('search').focus();
  };
  $('new').onclick=()=>open(null);
  function showList(){
    $('list').hidden=false;$('draftList').hidden=true;
    press('listTab',true);press('draftTab',false);
  }
  $('listTab').onclick=showList;
  const gradeFields=['stem','choices','answer'];
  function blank(sid){
    const q=subject(sid).items[0];
    return {source:'',year:null,section:'',sourceDocument:q.sourceDocument,printedNumber:'',
      stem:'',choices:['','','',''],answer:[],explanation:'',sourcePages:[],sourceAnswerPages:[]};
  }
  function editable(row){
    const {shown:q,explanation}=row;
    return structuredClone({source:q.source,section:q.section,year:q.year,examTags:q.examTags??null,
      stem:q.stem,choices:q.choices,answer:q.answer,explanation,sourcePages:q.sourcePages||[],
      sourceAnswerPages:q.sourceAnswerPages||[]});
  }
  function open(key,imported=null){
    permission();
    const row=key?index.get(key):null,add=!row;
    const sid=row?.q.sid||imported?.id.split('~')[0]||$('subject').value||subjects[0].id;
    if(!subject(sid))throw Error('등록된 과목을 선택하세요.');
    original=row?.q||null;base=row?editable(row):blank(sid);
    const f=structuredClone(base);
    if(imported){
      Object.assign(f,structuredClone(imported.fields));
      if(row&&imported.fields.choices)f.choices=f.choices.map((v,i)=>v===original.choices[i]?base.choices[i]:v);
      const pages=docs[original?.sourceDocument||f.sourceDocument]?.pages;
      if(!pages||[...f.sourcePages,...f.sourceAnswerPages].some(p=>!F.rectOK(p,pages)))
        throw Error('편집안의 원문 페이지와 영역이 일치하지 않습니다.');
    }
    form={schemaVersion:1,kind:add?'add':'edit',id:key||imported?.id||sid+'~',
      baseSha256:row?anchors.items[key]:'',fields:f,reason:imported?.reason||'',gradingReviewed:false};
    customKey=!!imported;ticket=null;scrollYBefore=window.scrollY;
    $('banner').hidden=true;$('catalog').hidden=true;$('edit').hidden=false;
    $('editing').textContent=add?'문항 추가':'문항 수정';
    $('meta').textContent=add?'등록된 시험지에서 누락된 문항':row.sub+' · '+key+' · '+(anchors.revisions[key]||0)+'회 수정';
    $('sid').value=sid;$('sid').disabled=!add;$('newKey').value=add?form.id.split('~')[1]:'';
    $('kind').value=f.choices.length?'choice':'written';$('kind').disabled=!add;
    for(const id of ['codeBox','numberBox','fileBox'])$(id).hidden=!add;
    for(const id of ['reasonBox','reasonHint','tagBox'])$(id).hidden=add;
    for(const id of ['section','source','stem','explanation'])$(id).value=f[id];
    $('examYear').value=f.year??'';$('printed').value=f.printedNumber||'';$('reason').value=form.reason;
    $('tagBox').open=false;$('reviewed').checked=false;
    fillDocuments();drawTags();drawChoices();setRegion('sourcePages');
    setPage(f.sourcePages[0]?.page||original?.pdfPage||f.sourceAnswerPages[0]?.page||1);
    inspect(false);refresh();
    const flags=row?.report.review||[];
    notice('warning',flags.length?'원문 확인 후보  ·  '+flags.map(code=>reviewLabels[code]||code).join(' / '):'','warn');
    started=JSON.stringify(form);
    window.scrollTo(0,0);
  }
  function dirty(){return !!form&&started!==JSON.stringify(form);}
  window.addEventListener('beforeunload',e=>{if(dirty()||busy){e.preventDefault();e.returnValue='';}});
  $('back').onclick=()=>{
    if(busy||dirty()&&!window.confirm('저장하지 않은 변경을 닫고 목록으로 돌아갈까요?'))return;
    form=null;ticket=null;$('edit').hidden=true;$('catalog').hidden=false;window.scrollTo(0,scrollYBefore);
  };
  function fillDocuments(){
    const names=new Set(subject($('sid').value).items.map(q=>q.sourceDocument));
    options($('document'),[...names].map(name=>[name,name]));
    $('document').value=original?.sourceDocument||form.fields.sourceDocument;
  }
  function autoKey(){
    const f=form.fields,sid=$('sid').value;
    if(!customKey){
      const doc=f.sourceDocument.replace(/\.pdf$/i,'').replace(/[^a-z0-9]+/gi,'-').toLowerCase().slice(0,38);
      $('newKey').value=f.printedNumber?'extra-'+doc+'-'+f.printedNumber:'';
    }
    form.id=sid+'~'+$('newKey').value.trim();
  }
  function refresh(){
    if(!form)return;
    ticket=null;$('save').disabled=true;
    if(!original)autoKey();
    $('key').textContent=original?form.id:form.id.split('~')[1]?form.id:'새 문항';
    const f=form.fields,grading=original?gradeFields.some(k=>!F.equal(base[k],f[k])):!!f.answer.length;
    $('reviewBox').hidden=!grading;
    $('answerLabel').textContent=f.answer.length?'정답  '+f.answer.map(label).join(', '):f.choices.length?'채점 보류':'자가 확인';
    $('hold').hidden=!f.choices.length;$('hold').disabled=!f.answer.length;
    $('areaCount').textContent=f.sourcePages.length+f.sourceAnswerPages.length;
    const live=api.corrections.get(form.id)?.enabled;
    notice('status',live?'실시간 정정이 적용 중입니다. 여기서는 표준 문항을 편집합니다. 게시 전 정정 내용도 대조하세요.':
      original?'변경한 항목만 저장됩니다. 지문·보기·정답을 바꾸면 채점 기준을 다시 확인하세요.':
      '등록된 문서를 선택하고 원문 영역에서 문제와 해설 범위를 그려 주세요.');
    preview();
  }
  function unreview(){
    $('reviewed').checked=false;form.gradingReviewed=false;
  }
  function remove(fn,name){return btn(icon('remove'),fn,'icon',name+' 삭제');}
  function label(n){return original?.choiceLabels?.[n-1]||String(n);}
  function drawChoices(){
    const f=form.fields,box=$('choices');box.replaceChildren();
    const fixed=!!(original?.shortAnswer||original?.oxAnswers||original?.choiceMedia||original?.choiceMediaMissing);
    const sized=fixed||!!original?.choiceLabels?.length;
    $('choiceBox').hidden=!f.choices.length;
    $('fixedNote').hidden=!fixed;
    $('addChoice').hidden=sized;$('addChoice').disabled=f.choices.length>=20;
    f.choices.forEach((v,i)=>{
      const n=i+1,line=el('div',null,'choice');
      const answer=btn(label(n),()=>{
        f.answer=f.answer.includes(n)?f.answer.filter(a=>a!==n):[...f.answer,n].sort((a,b)=>a-b);
        answer.setAttribute('aria-pressed',String(f.answer.includes(n)));unreview();refresh();
      },'number',label(n)+'번 정답');
      answer.setAttribute('aria-pressed',String(f.answer.includes(n)));
      answer.disabled=!!(original?.shortAnswer||original?.stemMissing||original?.oxAnswers);
      const input=el('textarea');input.value=v;input.rows=v.length>42||v.includes('\n')?2:1;
      input.maxLength=4000;input.placeholder=label(n)+'번 보기';input.setAttribute('aria-label',input.placeholder);
      input.disabled=fixed;input.oninput=()=>{f.choices[i]=input.value;unreview();refresh();};
      line.append(answer,input);
      if(!sized){
        const del=remove(()=>{f.choices.splice(i,1);f.answer=[];unreview();drawChoices();refresh();},n+'번 보기');
        del.disabled=f.choices.length<=2;line.append(del);
      }
      box.append(line);
    });
  }
  $('addChoice').onclick=()=>{form.fields.choices.push('');unreview();drawChoices();refresh();$('choices').lastChild.querySelector('textarea').focus();};
  $('hold').onclick=()=>{form.fields.answer=[];unreview();drawChoices();refresh();};
  $('kind').onchange=()=>{
    const f=form.fields;
    if($('kind').value==='written'&&f.choices.some(v=>v)&&!confirm('보기를 지우고 주관식으로 전환할까요?')){
      $('kind').value='choice';return;
    }
    f.choices=$('kind').value==='written'?[]:['','','',''];f.answer=[];unreview();drawChoices();refresh();
  };
  $('reviewed').onchange=()=>{form.gradingReviewed=$('reviewed').checked;refresh();};
  $('form').onsubmit=e=>e.preventDefault();
  for(const k of ['section','source','explanation','stem','reason','printed','newKey']){
    $(k).oninput=()=>{
      if(k==='reason')form.reason=$(k).value;
      else if(k==='newKey')customKey=!!$(k).value;
      else form.fields[k==='printed'?'printedNumber':k]=$(k).value;
      if(['stem','printed','source'].includes(k))unreview();
      refresh();
    };
  }
  $('examYear').oninput=()=>{
    const f=form.fields;
    f.year=$('examYear').value===''?null:$('examYear').valueAsNumber;
    if(original){
      if(!f.examTags?.length)f.examTags=[{year:f.year,grade:null,number:String(original.printedNumber||original.displayNo||original.no)}];
      if(f.examTags.length===1)f.examTags[0].year=f.year;
      drawTags();$('tagBox').open=true;
    }
    refresh();
  };
  function drawTags(){
    const tags=form.fields.examTags||[];
    $('tagCount').textContent='('+tags.length+')';$('tags').replaceChildren();
    tags.forEach((tag,i)=>{
      const line=el('div',null,'tag'),year=el('input'),grade=el('select'),num=el('input');
      year.type='number';year.min='1900';year.max='2199';year.value=tag.year??'';year.placeholder='연도';
      options(grade,[['','학년 미상'],...['1','2','3','4'].map(n=>[n,n+'학년'])]);
      grade.value=tag.grade||'';num.value=tag.number;num.placeholder='인쇄 번호';num.maxLength=60;
      [[year,'연도'],[grade,'학년'],[num,'인쇄 번호']].forEach(([input,text])=>input.setAttribute('aria-label','이력 '+(i+1)+' '+text));
      year.oninput=()=>{tag.year=year.value?year.valueAsNumber:null;refresh();};
      grade.onchange=()=>{tag.grade=grade.value||null;refresh();};
      num.oninput=()=>{tag.number=num.value;refresh();};
      line.append(year,grade,num,remove(()=>{tags.splice(i,1);drawTags();refresh();},'이력 '+(i+1)));
      $('tags').append(line);
    });
  }
  $('addTag').onclick=()=>{
    const f=form.fields;(f.examTags??=[]).push({year:f.year,grade:null,number:''});drawTags();refresh();
  };
  // Source rectangles use original page units. Drawing never modifies the image.
  function documentName(){return original?.sourceDocument||form.fields.sourceDocument;}
  function contextChanged(e){
    const f=form.fields;
    if((f.sourcePages.length||f.sourceAnswerPages.length)&&!window.confirm('원문 문서를 변경하면 선택한 영역이 초기화됩니다. 계속할까요?')){
      $('sid').value=form.id.split('~')[0];$('document').value=f.sourceDocument;return;
    }
    if(e.target===$('sid')){
      f.sourceDocument=subject($('sid').value).items[0].sourceDocument;fillDocuments();
    }else f.sourceDocument=$('document').value;
    f.sourcePages=[];f.sourceAnswerPages=[];unreview();setPage(1);refresh();
  }
  $('sid').onchange=contextChanged;$('document').onchange=contextChanged;
  function inspect(areas){
    press('areaTab',areas);press('previewTab',!areas);$('regions').hidden=!areas;$('preview').hidden=areas;
    if(areas)loadPage();else preview();
  }
  $('editJump').onchange=event=>{
    const id=event.target.value;
    if(!id||busy)return;
    event.target.value='';
    const target=$(id);
    const pane=id==='areaTab'||id==='previewTab';
    if(pane)inspect(id==='areaTab');
    const section=pane?target.closest('.inspect'):target;
    const head=document.querySelector('#edit .edithead');
    const offset=getComputedStyle(head).position==='sticky'?head.offsetHeight:0;
    // Keep the sticky preview alongside the current field on wide screens.
    if(!pane||getComputedStyle(section).position!=='sticky')
      window.scrollBy(0,section.getBoundingClientRect().top-offset-8);
    if(pane)section.scrollTop=0;
    target.focus({preventScroll:true});
  };
  $('areaTab').onclick=()=>inspect(true);$('previewTab').onclick=()=>inspect(false);
  function setRegion(key){
    regionKey=key;press('pickQ',key==='sourcePages');press('pickA',key==='sourceAnswerPages');
  }
  $('pickQ').onclick=()=>setRegion('sourcePages');$('pickA').onclick=()=>setRegion('sourceAnswerPages');
  function setPage(n){
    const name=documentName(),pages=docs[name].pages;
    currentPage=Math.max(1,Math.min(pages.length,Math.round(n)||1));drag=null;
    $('page').value=currentPage;$('page').max=pages.length;$('pageCount').textContent='/ '+pages.length;
    $('prevPage').disabled=currentPage===1;$('nextPage').disabled=currentPage===pages.length;
    $('docName').textContent=name;
    if(!$('regions').hidden)loadPage();
    areaList();
  }
  $('prevPage').onclick=()=>setPage(currentPage-1);$('nextPage').onclick=()=>setPage(currentPage+1);
  $('page').onchange=()=>setPage($('page').valueAsNumber);
  function loadPage(){
    const src=docs[documentName()].pages[currentPage-1];
    if($('image').getAttribute('src')!==src){
      $('imageStatus').textContent='원문 불러오는 중…';$('imageStatus').hidden=false;
      $('image').src=src;
    }
    boxes();
  }
  $('image').onload=()=>{$('imageStatus').hidden=true;};
  $('image').onerror=()=>{if(form){$('imageStatus').textContent='원문을 불러오지 못했습니다. 이미지 파일을 확인하세요.';$('imageStatus').hidden=false;}};
  function areaList(){
    const list=$('areaList');list.replaceChildren();
    for(const k of ['sourcePages','sourceAnswerPages']){
      const parts=form.fields[k],answer=k==='sourceAnswerPages';
      parts.forEach((p,i)=>{
        const name=(answer?'해설 ':'문제 ')+(i+1)+' · '+p.page+'쪽',line=el('div',null,'areaLine'+(answer?' answer':''));
        line.append(btn(name,()=>{setRegion(k);setPage(p.page);}),remove(()=>{
          parts.splice(i,1);unreview();areaList();refresh();
        },name));list.append(line);
      });
    }
    boxes();
  }
  function boxes(){
    const dest=$('boxes');dest.replaceChildren();
    const rect=(k,[l,t,r,b],[w,h])=>{
      const node=el('div',null,k==='sourceAnswerPages'?'answer':'');
      Object.assign(node.style,{left:l*100/w+'%',top:t*100/h+'%',width:(r-l)*100/w+'%',height:(b-t)*100/h+'%'});
      dest.append(node);
    };
    for(const k of ['sourcePages','sourceAnswerPages'])for(const p of form.fields[k]){
      if(p.page===currentPage)rect(k,p.rect,p.size);
    }
    if(drag)rect(regionKey,drag.bounds,[1,1]);
  }
  function point(e){
    const b=$('sheet').getBoundingClientRect(),clip=v=>Math.max(0,Math.min(1,v));
    return [clip((e.clientX-b.left)/b.width),clip((e.clientY-b.top)/b.height)];
  }
  $('sheet').onpointerdown=e=>{
    if(busy||!e.isPrimary||e.button!==0||!$('image').complete||!$('image').naturalWidth)return;
    const [x,y]=point(e);drag={id:e.pointerId,x,y,bounds:[x,y,x,y]};
    $('sheet').setPointerCapture(e.pointerId);
  };
  function move(e){
    if(!drag||drag.id!==e.pointerId)return;
    const [x,y]=point(e);
    drag.bounds=[Math.min(drag.x,x),Math.min(drag.y,y),Math.max(drag.x,x),Math.max(drag.y,y)];boxes();
  }
  $('sheet').onpointermove=move;
  $('sheet').onpointercancel=()=>{drag=null;boxes();};
  $('sheet').onpointerup=e=>{
    if(!drag||drag.id!==e.pointerId)return;
    move(e);
    const bounds=drag.bounds;drag=null;
    if(bounds[2]-bounds[0]<.01||bounds[3]-bounds[1]<.004){boxes();return;}
    const src=docs[documentName()].pages[currentPage-1],image=$('image');
    const size=pageSizes.get(src)||[image.naturalWidth,image.naturalHeight];
    const rect=bounds.map((v,i)=>Math.min(size[i%2],Number((v*size[i%2]).toFixed(3))));
    const part={src,page:currentPage,size,rect};
    const other=regionKey==='sourcePages'?'sourceAnswerPages':'sourcePages';
    if(form.fields[other].some(p=>F.overlaps(p,part))){
      boxes();$('imageStatus').textContent='문제와 해설 영역이 겹쳐서 추가하지 않았습니다.';$('imageStatus').hidden=false;return;
    }
    $('imageStatus').hidden=true;
    form.fields[regionKey].push(part);unreview();areaList();refresh();
  };
  function preview(){
    if(!form||$('preview').hidden)return;
    const f=form.fields,box=$('preview');
    box.replaceChildren(el('p',f.source||'출처 미입력','hint'));
    if(original?.sharedCase?.text)box.append(el('p',original.sharedCase.text));
    box.append(el('h3',f.stem||'지문을 입력하면 이곳에 표시됩니다.'));
    f.choices.forEach((v,i)=>{
      const right=f.answer.includes(i+1),p=el('p',null,'option'+(right?' right':''));
      p.append(el('b',label(i+1)),el('span',v||'보기 미입력'));if(right)p.append(icon('check'));box.append(p);
    });
    box.append(el('h3',$('answerLabel').textContent,'solution'),el('p',f.explanation||'해설 없음'));
    if(original){
      const link=el('a','현재 문항을 문제풀이 화면에서 열기 ↗');
      link.href='index.html?'+new URLSearchParams({subject:original.sid,question:original.no,view:'single',year:''});
      link.target='_blank';link.rel='noopener';box.append(link);
    }
    box.append(el('small','텍스트와 채점 기준을 확인하는 미리보기입니다. 그림과 표는 원문 영역에서 확인하세요.'));
  }
  function lock(on){
    busy=on;
    for(const id of ['form','regions','back','editJump','verify','save','audit','new','readFile','results','draftList']){
      $(id).inert=on;
    }
    $('verify').disabled=on;$('save').disabled=on||!ticket;$('audit').disabled=on;
  }
  function validate(){
    permission();
    const c=F.change(form,base,original);
    const errors=F.validate(c,form.fields,original,docs,subject($('sid').value).items);
    if(new TextEncoder().encode(JSON.stringify(c)).length>180000)errors.push('편집안이 너무 큽니다. 내용을 나누어 수정하세요.');
    if(errors.length)throw Error(errors.map(v=>'• '+v).join('\n'));
    return c;
  }
  const errorText=e=>e.code?api.errorMessage(e):e.message||'연결하지 못했습니다. 편집기 실행 창을 확인하세요.';
  $('verify').onclick=async()=>{
    if(busy)return;
    ticket=null;
    const run=generation;
    try{
      permission();
      if(original&&F.equal(form.fields,base)&&!form.reason.trim()){
        const report=index.get(form.id).report;
        if(report.errors.length)throw Error('구조 오류  ·  '+report.errors.join(', '));
        const msg=report.review.length?'원문 확인 후보 '+report.review.length+'건을 아래에서 대조하세요.':'원문 확인 경고가 없습니다.';
        notice('status','현재 문항의 구조 검사 통과  ·  '+msg,'ok');
        $('status').scrollIntoView({block:'nearest'});return;
      }
      const change=validate();lock(true);
      notice('status','문항 정보와 채점 기준을 대조하고 있습니다…');
      const result=local?await post('verify',{change}):{};
      if(run!==generation)return;
      permission();
      if(JSON.stringify(change)!==JSON.stringify(validate()))throw Error('내용이 바뀌었습니다. 다시 검증하세요.');
      ticket={change,result};
      const changes=Object.keys(change.fields).map(k=>F.labels[k]).join(', ');
      notice('status',(local?'문항 검증 통과':'입력 검증 통과 · 문항집 반영 전 미니PC에서 다시 검증합니다.')+
        (original?'  ·  '+changes:'  ·  새 문항 '+change.id)+
        (result.folded?'  ·  기존 표시 교정 '+result.folded+'곳을 변경된 본문에 통합합니다.':''),'ok');
      $('status').scrollIntoView({block:'nearest'});
    }catch(e){notice('status',errorText(e),'bad');}
    finally{lock(false);}
  };
  function describe(field,v){
    if(field==='answer')return v?.map(label).join(', ')||'채점 보류';
    if(field==='choices')return v.map((s,i)=>label(i+1)+'. '+s).join('\n');
    if(field==='examTags')return v?.map(t=>[t.year||'미상',t.grade?t.grade+'학년':'',t.number+'번'].join(' ')).join(', ')||'없음';
    if(field.endsWith('Pages'))return v.map(p=>p.page+'쪽 ('+p.rect.join(', ')+')').join(' / ')||'없음';
    return v==null||v===''?'없음':String(v);
  }
  function checked(){
    const c=validate();
    if(!ticket||JSON.stringify(ticket.change)!==JSON.stringify(c))throw Error('입력 내용을 다시 검증하세요.');
    return c;
  }
  $('save').onclick=()=>{
    try{
      const c=checked();
      $('confirmTitle').textContent=local?'로컬 문항집에 저장할까요?':'비공개 편집안을 저장할까요?';
      $('confirmInfo').textContent=title(subject($('sid').value))+' · '+c.id+' · '+(original?'수정':'신규');
      const details=[];
      for(const k of Object.keys(c.fields)){
        if(original&&F.equal(form.fields[k],base[k]))continue;
        details.push('['+F.labels[k]+']\n'+(original?'기존  '+describe(k,base[k])+'\n변경  ':'')+describe(k,form.fields[k]));
      }
      if(c.reason)details.push('[수정 이유]\n'+c.reason);
      $('diff').textContent=details.join('\n\n');$('diff').scrollTop=0;
      $('impact').textContent=(original&&gradeFields.some(k=>!F.equal(form.fields[k],base[k]))?'채점 버전이 바뀝니다. ':'')+
        (local?'전체 검사에 통과하면 로컬 파일에 반영됩니다. 운영에는 게시되지 않습니다.':
          '관리자만 열 수 있습니다. 미니PC에서 검증·반영하기 전까지 문항집은 바뀌지 않습니다.');
      $('confirm').showModal();
    }catch(e){ticket=null;lock(false);notice('status',errorText(e),'bad');}
  };
  $('cancel').onclick=()=>$('confirm').close();
  $('commit').onclick=async()=>{
    if(busy)return;
    const run=generation;
    $('confirm').close();
    try{
      const change=checked();lock(true);
      if(local){
        notice('status','전체 문항과 이미지, 편집 허용 ID를 검사하며 저장 중입니다. 창을 닫지 마세요.');
        $('status').scrollIntoView({block:'nearest'});
        await post('save',{change,ticket:ticket.result.ticket});
        started=JSON.stringify(form);busy=false;sessionStorage.setItem('sch.bank.saved',change.id);
        location.reload();return;
      }
      if(!navigator.onLine)throw Error('인터넷에 연결한 뒤 다시 시도하세요.');
      notice('status','관리자 전용 보관함에 저장 중입니다…');
      await api.db.collection('bankDrafts').add({key:change.id,kind:change.kind,author:user,
        payload:JSON.stringify(change),createdAt:firebase.firestore.FieldValue.serverTimestamp()});
      if(run!==generation)return;
      permission();started=JSON.stringify(form);
      form=null;$('edit').hidden=true;$('catalog').hidden=false;
      notice('banner','비공개 편집안을 저장했습니다. 편집안을 내려받아 미니PC의 편집안 열기에서 반영할 수 있습니다.','ok');
      window.scrollTo(0,0);await drafts();
    }catch(e){
      if(run===generation)notice('status',errorText(e),'bad');
    }finally{ticket=null;lock(false);}
  };
  $('audit').onclick=async()=>{
    if(busy)return;
    try{
      permission();lock(true);notice('banner',local?'전체 문항집, 이미지와 편집 허용 ID를 대조하고 있습니다…':'문항 구조와 원문 참조를 검사 중입니다…');
      await new Promise(resolve=>setTimeout(resolve,30));
      permission();
      auditRows();
      const result=local?await post('audit'):inspection;
      notice('banner',(local?'문항집 전체 검사 · 전체 빌드 검증':'문항집 전체 검사 · 전체 구조 검증')+' 완료  ·  '+count(result.count)+'문항  ·  구조 오류 '+result.errors+'건  ·  원문 확인 후보 '+count(result.review)+'문항',result.errors?'bad':'ok');
    }catch(e){notice('banner',errorText(e),'bad');}
    finally{lock(false);}
  };
  function importChange(value){
    permission();
    const c=F.checkProposal(value,anchors.items,docs);
    open(c.kind==='add'?null:c.id,c);
    notice('status','편집안을 불러왔습니다. 변경 내용과 채점 근거를 확인한 후 검증해 주세요.');
  }
  $('readFile').onclick=()=>$('proposal').click();
  $('proposal').onchange=async()=>{
    const file=$('proposal').files[0];$('proposal').value='';
    if(!file)return;
    try{
      if(file.size>180000||!file.name.toLowerCase().endsWith('.schq'))throw Error('SCH 편집안(.schq) 파일을 선택하세요.');
      importChange(JSON.parse(await file.text()));
    }catch(e){notice('banner',e instanceof SyntaxError?'읽을 수 없는 편집안입니다.':errorText(e),'bad');}
  };
  function exportChange(c){
    permission();
    const a=el('a'),url=URL.createObjectURL(new Blob([JSON.stringify(c)],{type:'application/octet-stream'}));
    a.href=url;a.download=c.id+'.schq';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  async function drafts(after=null){
    if(local)return;
    const list=$('draftList'),run=generation;
    try{
      permission();
      $('list').hidden=true;list.hidden=false;press('listTab',false);press('draftTab',true);
      if(!after)list.replaceChildren();
      const wait=el('p','비공개 편집안을 불러오는 중입니다.','empty');list.append(wait);
      let query=api.db.collection('bankDrafts').orderBy('createdAt','desc');
      if(after)query=query.startAfter(after);
      const snap=await query.limit(31).get({source:'server'});
      if(run!==generation)return;
      permission();wait.remove();
      for(const doc of snap.docs.slice(0,30)){
        const data=doc.data(),line=el('div',null,'draft'),description=el('div'),tools=el('div',null,'tools');
        description.append(el('strong',data.key+' · '+(data.kind==='edit'?'수정':'추가')),
          el('small',data.createdAt.toDate().toLocaleString('ko-KR')));
        try{
          const c=F.checkProposal(JSON.parse(data.payload),anchors.items,docs);
          if(data.key!==c.id||data.kind!==c.kind)throw Error('편집안 정보 불일치');
          description.append(el('small',(c.reason||c.fields.source||'').slice(0,80)));
          tools.append(btn('열기',()=>{try{importChange(c);}catch(e){notice('banner',errorText(e),'bad');}}),
            btn('내려받기',()=>exportChange(c),'primary'));
        }catch{tools.append(el('small','원본이 변경됐거나 유효하지 않은 편집안'));}
        line.append(description,tools);list.append(line);
      }
      if(!after&&snap.empty)list.append(el('p','저장된 편집안이 없습니다.','empty'));
      if(snap.docs.length>30){
        const more=btn('이전 편집안 더 보기',()=>{more.remove();drafts(snap.docs[29]);});list.append(more);
      }
    }catch(e){if(run===generation)list.replaceChildren(el('p',errorText(e),'empty'));}
  }
  $('draftTab').onclick=()=>drafts();
  let examScreen,shelfRequest=0,account;
  async function initAccount(run){
    try{
      const {setupAccount}=await import('./exam-cloud.js');
      if(run!==generation)return;
      account??=setupAccount({$,el,btn,notice,api,local,post,subject,title,refreshShelf,
        open:remote=>openExam(null,remote),revoke:()=>examScreen?.revoke()});
      account.start();
    }catch{
      if(run===generation)notice('banner','계정 검토함을 불러오지 못했습니다. 새로고침해 주세요.','bad');
    }
  }
  async function refreshShelf(){
    if(!local||!user)return;
    const request=++shelfRequest;
    const box=$('examShelf'),list=$('examRows'),hint=$('examShelfNotice');
    try{
      const {drafts}=await post('exam-drafts');
      if(request!==shelfRequest)return;
      box.hidden=!drafts.length;
      hint.textContent='문항 검토 단계에서 저장 후 닫으면 계정에 동기화할 수 있습니다. 등록을 마치면 이 PC의 검토 사본이 삭제됩니다.';
      $('examShelfTitle').textContent='이 PC의 시험지 '+drafts.length+'건';
      list.replaceChildren(...drafts.map(d=>{
        const row=el('div',null,'draft'),info=el('div'),buttons=el('div',null,'tools');
        const when=new Date(d.updated).toLocaleString('ko-KR',{dateStyle:'medium',timeStyle:'short'});
        const stage=d.channel?'동기화 전 PC 사본':['시험 정보','영역 조정 · '+d.page+'쪽','문항 검토 · '+d.number+'번'][d.step];
        info.append(el('strong',d.source),el('small',[title(subject(d.sid)),d.year&&d.year+'년',stage,when+' 저장'].filter(Boolean).join('  ·  ')));
        const meter=el('div',null,'meter'),bar=el('progress');
        bar.max=d.total;bar.value=d.done;bar.setAttribute('aria-label','검토 완료');
        meter.append(bar,el('span',d.done+' / '+d.total+'문항'));
        const remove=btn('삭제',async()=>{
          if(!confirm('「'+d.source+'」의 검토 기록과 이 PC에 보관한 PDF 사본을 삭제할까요? 원본 파일은 유지됩니다.'))return;
          try{await post('exam-remove',{id:d.id,rev:d.rev});await refreshShelf();}
          catch(e){hint.textContent=e.message;}
        },'small',d.source+' 검토본 삭제');
        if(!d.channel)buttons.append(remove,btn('이어서 검토',()=>openExam(d.id),'primary',d.source+' 이어서 검토'));
        else meter.replaceChildren(el('small','계정 연결됨'));
        account?.localActions(d,buttons);
        row.append(info,meter,buttons);return row;
      }));
    }catch(e){
      if(request!==shelfRequest)return;
      box.hidden=false;list.replaceChildren();hint.textContent=e.message;
    }
  }
  $('refreshShelf').onclick=refreshShelf;
  $('exam').onclick=()=>openExam();
  async function openExam(id,remote){
    if(!local&&!remote)return notice('banner','원본 PDF는 이 PC에서만 처리합니다. SCH-Bank-Editor.cmd를 열고 로컬 편집 화면에서 시험지 PDF 등록을 선택하세요.');
    try{
      permission();
      $('exam').disabled=true;
      $('examShelf').inert=true;
      if(id)notice('banner','저장된 원문과 검토 내용을 열고 있습니다…');
      if(!examScreen){
        const {setup}=await import('./exam-editor.js');
        examScreen=await setup({$,post,notice,el,btn,icon,options,subjects,title,refreshShelf});
      }
      permission();
      await examScreen(id,remote);
      notice('banner','');
    }catch(e){if(remote)throw e;notice('banner',e.message,'bad');}
    finally{$('exam').disabled=false;$('examShelf').inert=false;}
  }
  if(local){
    post('session').then(()=>authorize('local')).catch(()=>block('로컬 문항 관리 실행 파일을 다시 열어 주세요.'));
  }else{
    window.addEventListener('sch:content-state',auth);api.ready.then(auth);auth();
  }
})();
