(() => {
  'use strict';
  const api=window.SCHContent, C=window.SCHContentCore, $=id=>document.getElementById(id);
  let q, revision=0, published, dirty=false, busy=false, loaded=false, editorRun=0, reportsRun=0, reportCursor, identity='';
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const date=value=>value?.toDate ? value.toDate().toLocaleString('ko-KR') : '';
  const questionLabel=q=>`${window.SCHSubjects.number(q)}번 · ${q.source}`;
  const sourceText=C.explanationOf;
  const prettyChoices=choices=>choices.map((s,i)=>SCHMath.restore(q,'choice:'+i,s));
  const mathValue=id=>SCHMath.read($(id));
  let originalRows=[];
  // Keep report identity across drafts, history restores and reloads. Only the
  // explicit review action may publish a pending report without a reporter vote.
  let editReport=null, active=null, originalHash='', lastStem='', editorChoices=[], previewed=null;
  const publishHelp=$('correctionHelp').textContent;
  const mode=value=>document.querySelector('[name=answerMode][value='+value+']');
  const selectedMode=()=>document.querySelector('[name=answerMode]:checked').value;
  const pendingVote=r=>C.reportState(r).pending;
  const delegated=r=>C.reportState(r).delegated;
  const unresolved=r=>C.reportState(r).unresolved;
  const canPropose=r=>C.reportState(r).canPropose;
  const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const lockedMedia=()=>!!(Object.keys(q?.choiceMedia||{}).length||q?.choiceMediaMissing?.length);
  function contextText(r){
    return [r.category+' · '+r.message,r.previousNote&&'이전 답변\n'+r.previousNote,
      r.followUp&&'제보자의 추가 설명\n'+r.followUp,
      r.moderatorNote&&'최근 답변\n'+r.moderatorNote].filter(Boolean).join('\n\n');
  }
  function editMode(context){
    editReport=context;
    $('reportEditContext').hidden=!context;
    $('reportEditLabel').textContent=delegated(context)?'제보자가 관리자 검수에 맡긴 수정안':pendingVote(context)?'제보자 확인 대기 · 관리자 검수 가능':'제보 검수';
    $('reportEditMessage').textContent=context?contextText(context):'';
    $('loadSuggestion').hidden=!context?.suggestion;
    $('loadSuggestion').textContent=context?.approvalRequested?'반영 요청 확인':'제보자 수정안 불러오기';
    $('loadProposal').hidden=!context?.proposal;
    $('publishCorrection').textContent=context?'제보자에게 수정안 보내기':'최종 변경 게시';
    $('publishCorrection').classList.toggle('private-proposal',!!context);
    $('correctionHelp').textContent=!context?publishHelp:!unresolved(context)?'처리가 끝난 제보입니다. 문항 찾기에서 추가로 편집할 수 있습니다.':
      pendingVote(context)?'제보자가 확인 중입니다. 관리자가 검수 후 게시하면 대기 중인 요청이 종료되고 모두에게 반영됩니다.':
      '최종 변경을 게시하면 제보자 확인 없이 모두에게 바로 반영됩니다. 먼저 확인받으려면 제보자에게 수정안을 보내세요.';
  }
  function controls(){
    const blocked=busy||!loaded||!api.state.admin;
    const missing=$('editStemMissing').checked;
    const modified=q&&!same(editorChoices,q.choices);
    const agreed=canPropose(editReport)&&editReport.approvalRequested&&previewed&&matchesSuggestion(previewed);
    $('publishReviewed').hidden=!agreed;
    $('publishReviewed').disabled=!agreed||blocked||!navigator.onLine;
    $('publishCorrection').hidden=!!agreed||!!editReport&&!canPropose(editReport);
    $('publishAsAdmin').hidden=!unresolved(editReport)||!!agreed;
    $('publishAsAdmin').disabled=blocked||!navigator.onLine;
    $('switchEditor').disabled=blocked;
    $('editFigure').inert=blocked;
    $('editAnswerFigure').inert=blocked;
    $('publishCorrection').disabled=blocked||!navigator.onLine;
    $('previewCorrection').disabled=blocked;
    $('withdrawCorrection').disabled=blocked||!navigator.onLine;
    $('withdrawCorrection').hidden=!!editReport||!published?.enabled;
    $('loadSuggestion').disabled=$('loadProposal').disabled=blocked;
    $('splitMissingPrompt').disabled=blocked||lockedMedia();
    for(const input of $('correctionForm').querySelectorAll('input,textarea'))input.disabled=blocked;
    $('editStem').readOnly=missing;
    $('editChoices').readOnly=lockedMedia();
    if(loaded)for(const id of ['editStem','editChoices','editExplanation','editAll'])SCHMath.attach($(id)).refresh();
    mode('keep').disabled=blocked||modified||missing;
    mode('replace').disabled=blocked||missing||!editorChoices.length;
    $('editAnswers').hidden=selectedMode()!=='replace';
    $('editGradingHelp').textContent=missing?'발문을 복원하기 전에는 자동으로 채점하지 않습니다.':
      modified?'보기를 바꾸면 기존 정답 번호를 적용하지 않습니다. 새 정답을 선택하거나 채점을 보류하세요.':
      '기본 정답 '+(q?.answer?.map(n=>window.SCHReviewedBank.label(q,n)).join(', ')||'미지정')+' · 정답을 여러 개 선택할 수 있습니다.';
    $('adminLogout').disabled=busy;
  }
  function authState(){
    const {user,admin,status}=api.state;
    $('adminAccount').textContent=user?`로그인: ${user.email || user.displayName || 'Google 계정'}`:'Google 계정으로 로그인해 주세요.';
    $('adminLogin').hidden=!!user;$('adminLogout').hidden=!user;$('adminWorkspace').hidden=!admin;
    $('bankNav').hidden=!admin;
    $('adminAccess').textContent=user&&!admin?'관리자 전용 화면입니다. 문항 직접 수정과 오류 제보는 문제풀이 화면에서 할 수 있습니다.':'관리자는 제보를 검토하고 문항 이력을 복원할 수 있습니다. 제보 내용은 공개되지 않습니다.';
    $('adminNetwork').textContent=status;
    const next=admin?user.uid:'';
    if(identity!==next){
      if($('reviewConfirm').open)$('reviewConfirm').close('cancel');
      identity=next;++editorRun;++reportsRun;loaded=false;dirty=false;q=null;published=null;previewed=active=null;editMode(null);
      editorChoices=[];lastStem=originalHash='';$('editAnswers').replaceChildren();$('editorStatus').textContent='';
      baseline=[];$('beforeQuestion').replaceChildren();$('editChanges').textContent='';$('combinedError').textContent='';
      completed=false;reportCursor=null;$('reportsStatus').textContent='';$('moreReports').hidden=true;
      resetSurvey();
      $('reportsList').replaceChildren();$('correctionHistory').replaceChildren();$('correctionForm').reset();$('correctionPreview').replaceChildren();$('editor').hidden=true;
      watchReviews();
      if(next){search();loadReports();const params=new URLSearchParams(location.search);const selected=api.questions.get(C.key(params.get('subject'),params.get('question')));if(selected)selectQuestion(selected);}
      if(next&&location.hash==='#adminSurvey')$('adminSurvey').scrollIntoView({block:'start'});
    }
    controls();
  }
  $('adminLogin').onclick=async()=>{try{await api.login();}catch(e){$('adminAccount').textContent=api.errorMessage(e);}};
  $('adminLogout').onclick=async()=>{if((dirty||editingReview())&&!confirm('저장하지 않은 편집 내용을 닫고 로그아웃할까요?'))return;await api.auth.signOut();};
  for(const subject of window.SCHSubjects.subjects)$('adminSubject').add(new Option(subject.title,subject.id));
  function search(){
    const sid=$('adminSubject').value, text=$('adminSearch').value.trim().toLowerCase();
    const all=window.SCHSubjects.subjects.find(s=>s.id===sid)?.items||[];
    const rows=all.filter(item=>!text||(/^\d+$/.test(text)?window.SCHSubjects.number(item)===text:`${item.no} ${item.source} ${item.stem}`.toLowerCase().includes(text)));
    $('adminResults').replaceChildren(...rows.slice(0,30).map(item=>{
      const b=node('button');b.type='button';b.dataset.question=item.no;
      b.append(node('span',questionLabel(item)),node('span','직접 편집'));
      b.onclick=()=>openEditor(item);return b;
    }));
    $('searchStatus').textContent=`${rows.length}개 문항${rows.length>30?' · 상위 30개 표시, 검색어를 더 입력하세요.':''}`;
  }
  $('adminSubject').onchange=search;$('adminSearch').oninput=search;
  function choiceLines(values){
    return values.map(v=>v.replace(/[\r\n]+/g,' ')).join('\n');
  }
  function readChoices(){
    const value=mathValue('editChoices');
    if(value===choiceLines(q.choices))return q.choices.slice();
    return value.split('\n').map((v,i)=>v===originalRows[i]?.display?originalRows[i].raw:v.trim()).filter(Boolean);
  }
  function rebuildAnswers(choices,answers=[]){
    editorChoices=choices;
    $('editAnswers').replaceChildren(...choices.slice(0,20).map((text,i)=>{
      const label=node('label'),input=node('input');
      input.type='checkbox';input.value=String(i+1);input.checked=answers.includes(i+1);
      label.append(input,node('span',window.SCHReviewedBank.label(q,i+1)+'. '+text));
      SCHMath.render(label,q,'choice:'+i);return label;
    }));
    $('editChoiceHelp').textContent=lockedMedia()?'그림과 보기 번호가 연결된 문항입니다. 보기 순서와 내용은 원문에서만 바꿀 수 있습니다.':
      '보기를 번호 없이 한 줄에 하나씩 입력하세요. 빈 줄은 제외합니다. 현재 '+choices.length+'개 / 최대 20개';
  }
  function selection(){
    return [...$('editAnswers').querySelectorAll('input:checked')].map(i=>Number(i.value));
  }
  function currentFields(){
    const current=C.effective(q,active);
    return [current.stem,current.choices,current.stemMissing||active?.answerMode==='ungraded'?null:current.answer,
      active?.explanation||sourceText(q)];
  }
  const headings=['지문·발문','보기','정답','해설'];
  let baseline=[], crop, answerCrop;
  function showBaseline(){
    baseline=currentFields();
    const [stem,choices,answer,explanation]=baseline;
    $('beforeQuestion').replaceChildren(...[SCHMath.restore(q,'stem',stem)||'발문 없음',prettyChoices(choices).map((s,i)=>window.SCHReviewedBank.label(q,i+1)+'. '+s).join('\n')||'보기 없음',
      answer===null?'채점 보류':answer.map(n=>window.SCHReviewedBank.label(q,n)).join(', ')||'미지정',SCHMath.restore(q,'explanation',explanation)||'해설 없음'].map((value,i)=>{
      const block=node('div');block.append(node('h4',headings[i]),node('p',value));return block;
    }));
    SCHMath.render($('beforeQuestion'));
    const images=node('div');
    images.append(node('h4','문제 그림'),SCHFigure.preview(q,active?.figure));
    const answerImages=node('div');
    answerImages.append(node('h4','해설 그림'),SCHFigure.preview(q,active?.answerFigure,true));
    $('beforeQuestion').append(images,answerImages);
    $('beforeQuestion').parentElement.scrollTop=0;
  }
  function showChanges(){
    const answers=selectedMode()==='ungraded'?null:selectedMode()==='replace'?selection():q.answer;
    const values=[mathValue('editStem'),editorChoices,answers,mathValue('editExplanation')];
    const changed=headings.filter((_,i)=>{
      const different=!same(values[i],baseline[i]);
      $('beforeQuestion').children[i].classList.toggle('changed',different);
      return different;
    });
    const figureChanged=!same(crop?.read()||[],active?.figure||[]);
    const answerFigureChanged=!same(answerCrop?.read()||[],active?.answerFigure||[]);
    $('beforeQuestion').children[4].classList.toggle('changed',figureChanged);
    $('beforeQuestion').children[5].classList.toggle('changed',answerFigureChanged);
    if(answerFigureChanged)changed.push('해설 그림');
    if(figureChanged)changed.push('문제 그림');
    $('editChanges').textContent=changed.length?'변경한 항목 · '+changed.join(', '):'현재 문항과 같습니다.';
    return changed;
  }
  function combined(enabled){
    $('combinedEditor').hidden=!enabled;
    $('fieldEditor').hidden=$('explanationField').hidden=enabled;
    $('switchEditor').textContent=enabled?'항목별로 편집':'한 칸에서 편집';
    $('combinedError').textContent='';
    $('editAll').setCustomValidity('');
    $('editAll').value=enabled?['[지문]',$('editStem').value,'[보기]',$('editChoices').value,'[해설]',$('editExplanation').value].join('\n'):'';
    for(const id of ['editAll','editStem','editChoices','editExplanation'])SCHMath.attach($(id)).refresh();
  }
  function syncCombined(){
    const text=$('editAll').value;
    const markers=[...text.matchAll(/^\[(지문|보기|해설)\][ \t]*$/gm)];
    let error='';
    if(markers.map(m=>m[1]).join()!=='지문,보기,해설'||text.slice(0,markers[0].index).trim()){
      error='[지문], [보기], [해설]을 이 순서로 한 줄씩 남겨 주세요.';
    }else{
      const [stem,choices,explanation]=markers.map((m,i)=>text.slice(m.index+m[0].length,markers[i+1]?.index).trim());
      if(lockedMedia()&&choices!==choiceLines(q.choices).trim())error='그림이 연결된 보기는 원래대로 유지해 주세요.';
      else{
        $('editStem').value=stem;
        $('editStemMissing').checked=stem===C.MISSING_STEM;
        $('editChoices').value=lockedMedia()?choiceLines(q.choices):choices;
        $('editExplanation').value=explanation;
        if($('editStemMissing').checked)mode('ungraded').checked=true;
      }
    }
    $('combinedError').textContent=error;
    $('editAll').setCustomValidity(error);
    return !error;
  }
  $('switchEditor').onclick=()=>{
    if(!loaded||busy)return;
    if(!$('combinedEditor').hidden&&!syncCombined())return $('editAll').reportValidity();
    const enable=$('combinedEditor').hidden;
    combined(enable);
    if(enable)$('editAll').focus();
  };
  function fill(d){
    crop=SCHFigure.mount($('editFigure'),q,d?.figure??active?.figure);
    answerCrop=SCHFigure.mount($('editAnswerFigure'),q,d?.answerFigure??active?.answerFigure,true);
    const missing=d?.stemMissing??!!q.stemMissing;
    lastStem=missing?q.stem:(C.questionText(q,d?.stem)??q.stem);
    $('editStemMissing').checked=missing;
    const prompt=missing?C.MISSING_STEM:lastStem;
    SCHMath.fill($('editStem'),prompt,SCHMath.restore(q,'stem',prompt));
    const choices=d?.choices??q.choices;
    const display=lockedMedia()?choices:prettyChoices(choices);
    originalRows=choices.map((raw,i)=>({raw,display:choiceLines([display[i]])}));
    SCHMath.fill($('editChoices'),choiceLines(choices),choiceLines(display));
    const solution=d?.explanation||sourceText(q);
    SCHMath.fill($('editExplanation'),solution,SCHMath.restore(q,'explanation',solution));
    $('gradingError').hidden=true;
    $('editReason').value=d?.reason||'';
    $('editReferences').value=(d?.references||[]).join('\n');
    mode(missing?'ungraded':d?.answerMode||'keep').checked=true;
    rebuildAnswers(choices,d?.answers||[]);
    $('missingPromptNotice').hidden=missing||!C.missingPrompt({...q,stem:$('editStem').value,choices});
    const candidates=C.splitStatements(q);
    $('splitMissingPrompt').hidden=!candidates.length||lockedMedia()||!!choices.length;
    $('missingPromptDetail').textContent=$('splitMissingPrompt').hidden?
      '원문의 발문과 보기를 대조하세요. 질문이 복원되지 않았다면 아래에서 채점을 보류할 수 있습니다.':
      '지문에 보기로 추정되는 문장 '+candidates.length+'개가 붙어 있습니다. 원문에 발문이 없는지 확인하고, 맞다면 아래 버튼으로 초안을 만드세요.';
    combined(false);showBaseline();showChanges();
    previewed=null;$('correctionPreview').hidden=true;controls();
  }
  function restoreDraft(data,label,automatic=false){
    if(!q||busy||!loaded||!api.state.admin||!data)return;
    try{
      const clean=C.normalize(data,q.choices.length);
      if(lockedMedia()&&clean.choices&&!same(clean.choices,q.choices))throw Error('그림이 연결된 보기는 임의로 변경할 수 없습니다.');
      if(dirty&&!confirm('편집 중인 내용을 '+label+'으로 바꿀까요?'))return;
      fill(clean);dirty=!automatic;
      $('editorStatus').textContent=label+'을 불러왔습니다. 아직 게시되지 않았습니다.';
      preview();
      if(!automatic)$('afterTitle').scrollIntoView({block:'nearest'});
    }catch(e){$('editorStatus').textContent=e.message;}
  }
  $('loadSuggestion').onclick=()=>restoreDraft(editReport?.suggestion,'제보자 수정안');
  function proposalCurrent(p){
    if(p.manual||p.basis!=null||p.revision!=null)return p.basis===originalHash&&p.revision===revision;
    const [stem,choices,answer,explanation]=currentFields();
    return same(p.beforeAnswerFigure||[],active?.answerFigure||[])&&same(p.beforeFigure||[],active?.figure||[])&&p.before===explanation&&same(p.beforeAnswers,(answer||[]).slice().sort((a,b)=>a-b))&&
      (p.beforeStem===undefined||C.questionText(q,p.beforeStem)===stem)&&(!p.beforeChoices||same(p.beforeChoices,choices))&&
      (p.beforeAnswerMode===undefined||((p.beforeAnswerMode==='ungraded')===(answer===null)));
  }
  function proposalDraft(p){
    if(p.patch)return p.patch;
    const d={...active,...p,answerMode:p.answerMode||(p.answers?.length?'replace':'ungraded')};
    if(same(d.choices,q.choices))delete d.choices;
    return d;
  }
  $('loadProposal').onclick=()=>{
    const p=editReport?.proposal;if(!p)return;
    if(!proposalCurrent(p)&&!confirm('이전 판의 수정안입니다. 최신 변경이 사라지지 않도록 비교하며 편집할까요?'))return;
    restoreDraft(proposalDraft(p),'이전 수정안');
  };
  $('splitMissingPrompt').onclick=()=>{
    if(!q||busy||!loaded||!api.state.admin)return;
    const choices=C.splitStatements(q);
    if(!choices.length||lockedMedia())return;
    restoreDraft({stem:C.MISSING_STEM,stemMissing:true,choices,answerMode:'ungraded',answers:[],references:[],
      explanation:'복원 자료에 질문 문장이 없어 무엇을 고르는 문제인지 확인할 수 없습니다. 남아 있는 보기 '+choices.length+'개는 참고용입니다. 원문 해설의 추정 답은 채점에 사용하지 않습니다.',
      reason:'지문에 붙어 있던 보기 '+choices.length+'개를 분리하고, 발문이 복원되지 않아 채점을 보류합니다.'},'보기 분리안');
  };
  function sourceImages(item){
    const media=new Map();
    const add=(values,label)=>{
      for(const v of values||[]){
        const src=typeof v==='string'?v:v?.src;
        if(!src||media.has(src)||!/^assets\/(?:img|sources)\/[\w./-]+\.(?:webp|png|jpe?g|gif)$/i.test(src)||src.includes('..'))continue;
        media.set(src,label+(v.page?' '+v.page+'쪽':''));
      }
    };
    add(item.sharedCase?.images,'공통 자료');add(item.images,'문제 그림');add(item.sourceImages,'문제 원문');
    add(Object.values(item.choiceMedia||{}),'보기 그림');add(item.images_a,'해설 그림');
    add(item.sourceAnswerImages,'해설 원문');add(item.sourcePages,'문제 원문');add(item.sourceAnswerPages,'해설 원문');
    $('adminSourceImages').replaceChildren(...Array.from(media,([src,label])=>{
      const fig=node('figure'),link=node('a'),img=node('img');
      link.href=img.src=SCHAssets.path(src);link.target='_blank';link.rel='noopener noreferrer';
      img.alt=label;img.loading='lazy';link.append(img);
      fig.append(link,node('figcaption',label+' · 눌러서 원본 크기로 보기'));return fig;
    }));
  }
  function openEditor(item,context=null){
    const previous=editorRun;
    selectQuestion(item,false,context);
    if(previous!==editorRun){
      $('editorTitle').tabIndex=-1;
      $('editorTitle').focus({preventScroll:true});
      $('editor').scrollIntoView({block:'start'});
    }
  }
  const openReport=(item,id,report)=>openEditor(item,{...report,id});
  async function selectQuestion(item, force=false, context=null){
    if(busy)return;
    if(dirty&&!force&&!confirm('저장하지 않은 편집 내용을 닫고 문항을 바꿀까요?'))return;
    editMode(context);
    const run=++editorRun;q=api.originals.get(C.key(item.sid,item.no));loaded=false;dirty=false;published=null;revision=0;
    $('editor').hidden=false;$('editorTitle').textContent=questionLabel(q);$('editorStatus').textContent='현재 게시본 확인 중…';$('correctionHistory').replaceChildren();$('withdrawCorrection').hidden=true;
    $('questionLink').href='index.html?'+new URLSearchParams({subject:q.sid,question:q.no});
    for(const b of $('adminResults').children)b.setAttribute('aria-current',String($('adminSubject').value===window.SCHSubjects.viewId(q.sid)&&b.dataset.question===String(q.no)));
    $('adminOriginal').textContent=`${q.sharedCase?.text ? q.sharedCase.text+'\n\n' : ''}${q.stem}\n\n${q.choices.map((c,i)=>`${window.SCHReviewedBank.label(q,i+1)}. ${c}`).join('\n')}\n\n앱 기본 정답: ${q.answer.map(n=>window.SCHReviewedBank.label(q,n)).join(', ')||'미지정'}\n\n원문 해설\n${sourceText(q)}`;
    sourceImages(q);
    SCHFigure.sourceReader($('adminSourceToggle'),$('adminSource'),q);
    active=null;originalHash='';
    fill(null);$('editorVersion').textContent='';
    try{
      const key=C.key(q.sid,q.no);
      const [snapshot,hash,fresh]=await Promise.all([
        api.db.doc('corrections/'+key).get({source:'server'}),api.getHash(key),
        context?api.db.doc('reports/'+context.id).get({source:'server'}):null
      ]);
      if(run!==editorRun||!api.state.admin)return;
      if(context){
        if(!fresh.exists)throw Error('이 제보가 삭제되었습니다. 목록을 새로 불러와 주세요.');
        const r=fresh.data();
        if(!r||context.id!==r.uid+'~'+key||C.key(r.sid,r.no)!==key)
          throw Error('제보와 선택한 문항이 일치하지 않습니다.');
        editMode({...r,id:context.id});
      }
      originalHash=hash;
      published=snapshot.exists?snapshot.data():null;revision=published?.revision||0;
      const mismatch=published&&!C.valid(published,q,hash);
      active=published?.enabled&&!mismatch?C.effective(q,published).adminCorrection:null;
      loaded=true;fill(active);
      $('editorVersion').textContent=published?'정정 '+revision+'판 · '+(published.enabled?'게시 중':'게시 중단')+' · '+date(published.updatedAt)+
        (mismatch?' · 원문과 달라 기존 정정이 적용되지 않습니다. 현재 기본 문항을 확인해 주세요.':''):'아직 정정된 내용이 없습니다.';
      $('editorStatus').textContent='';controls();
      if(editReport?.automation?.phase==='decision'){
        const found=C.detachedChoice(q,{...q,...C.effective(q,active)});
        if(found){
          $('reportEditLabel').textContent='해설 끝에서 분리한 보기 초안입니다. 원문과 대조해 주세요.';
          restoreDraft(found.patch,'보기 복원안',true);
        }
      }else if((pendingVote(editReport)||delegated(editReport)||editReport?.approvalRequested)&&editReport.proposal){
        if(proposalCurrent(editReport.proposal)){
          restoreDraft(editReport.approvalRequested?editReport.suggestion:proposalDraft(editReport.proposal),
            editReport.approvalRequested?'반영 요청안':'대기 중인 수정안',true);
        }else{
          $('reportEditLabel').textContent='수정안 작성 후 문항이 바뀌었습니다. 최신 게시본을 기준으로 검수하세요.';
        }
      }
    }catch(e){if(run===editorRun){loaded=false;$('editorStatus').textContent=api.errorMessage(e);controls();}}
  }
  function draft(){
    if(!$('combinedEditor').hidden&&!syncCombined())throw Error($('combinedError').textContent);
    SCHMath.check($('editStem'),$('editChoices'),$('editExplanation'));
    const changed=showChanges();
    const proposed={explanation:mathValue('editExplanation')||(!baseline[3]?'원문 해설 없음':''),
      reason:$('editReason').value.trim()||'관리자 검수 · '+(changed.join(', ')||'참고 자료')+' 수정',
      references:$('editReferences').value.split('\n'),answerMode:selectedMode(),
      answers:selection()};
    const stem=mathValue('editStem').trim(),missing=$('editStemMissing').checked,choices=readChoices();
    const figure=crop.read();
    if(figure&&(figure.length||active?.figure))proposed.figure=figure;
    const answerFigure=answerCrop.read();
    if(answerFigure&&(answerFigure.length||active?.answerFigure))proposed.answerFigure=answerFigure;
    if(missing||stem!==(q.stem||'').trim())proposed.stem=stem;
    if(missing!==!!q.stemMissing)proposed.stemMissing=missing;
    if(!same(choices,q.choices)){
      if(lockedMedia())throw Error('그림이 연결된 보기는 임의로 변경할 수 없습니다.');
      proposed.choices=choices;
    }
    if(!missing&&stem===C.MISSING_STEM)throw Error('질문을 복원하거나 원문 발문 미복원을 선택해 주세요.');
    if(!missing&&proposed.answerMode==='replace'&&C.missingPrompt({...q,stem,choices,stemMissing:false})&&
       (!stem||stem===q.stem))throw Error('발문을 먼저 확인하세요. 질문이 없으면 채점을 보류해 주세요.');
    return C.normalize(proposed,q.choices.length);
  }
  function preview(){
    const d=draft(),box=$('correctionPreview');
    function view(label,patch){
      const section=node('section'),variants=patch?.choices||q.choices;
      const answer=patch?.answerMode==='replace'?patch.answers:q.answer;
      const grading=patch?.answerMode==='ungraded'?'채점 보류':answer.map(n=>window.SCHReviewedBank.label(q,n)).join(', ')||'미지정';
      const prompt=SCHMath.restore(q,'stem',patch?.stem??q.stem);
      section.append(node('strong',label),node('p',prompt),
        node('p',prettyChoices(variants).map((v,i)=>window.SCHReviewedBank.label(q,i+1)+'. '+v).join('\n')||'보기 없음'),node('p','정답: '+grading),
        node('p',SCHMath.restore(q,'explanation',patch?.explanation||sourceText(q))||'해설 없음','compare-explanation'));
      SCHFigure.previewStem(section.children[1],prompt);
      SCHMath.render(section);
      if(d.figure||active?.figure)section.children[1].after(SCHFigure.preview(q,patch?.figure));
      if(d.answerFigure||active?.answerFigure)section.append(node('h4','해설 그림'),SCHFigure.preview(q,patch?.answerFigure,true));
      return section;
    }
    const panes=node('div',null,'preview-panes');
    panes.append(view('편집 전',active),view('편집 후',d));
    box.replaceChildren(node('strong','게시 전 확인'),panes,node('strong','정정 이유'),node('p',d.reason));
    for(const url of d.references){
      const p=node('p'),a=node('a',url);
      a.href=url;a.target='_blank';a.rel='noopener noreferrer';p.append(a);box.append(p);
    }
    previewed=d;box.hidden=false;controls();return d;
  }
  function editorWarning(e){
    const message=e.code?api.errorMessage(e):e.message;
    $('editorStatus').textContent=message;
    const field=$('combinedError').textContent?$('editAll'):
      /정답|채점/.test(message)?$('gradingError'):
      /발문|보기/.test(message)?($('combinedEditor').hidden?(/발문/.test(message)?$('editStem'):$('editChoices')):$('editAll')):null;
    if(field){
      $('editChanges').textContent=message;
      if(field===$('gradingError')){field.hidden=false;field.textContent=message;}
      field.scrollIntoView({block:'center'});
    }
  }
  function matchesSuggestion(d){
    if(!editReport?.approvalRequested||!editReport.suggestion||editReport.proposal?.revision!==revision||editReport.proposal?.basis!==originalHash)return false;
    try{return same(C.normalize(editReport.suggestion,q.choices.length),d);}
    catch{return false;}
  }
  $('previewCorrection').onclick=()=>{
    try{preview();$('editorStatus').textContent='미리보기입니다. 아직 전송하거나 게시하지 않았습니다.';$('correctionPreview').scrollIntoView({block:'nearest'});}
    catch(e){editorWarning(e);}
  };
  $('correctionForm').oninput=e=>{
    if(!q||!loaded||busy)return;
    dirty=true;previewed=null;$('correctionPreview').hidden=true;$('editorStatus').textContent='';$('gradingError').hidden=true;
    if(e.target===$('editAll')&&!syncCombined()){
      $('editChanges').textContent='구분 줄과 보기 내용을 확인하세요.';controls();return;
    }
    const missing=$('editStemMissing').checked;
    if(e.target===$('editStemMissing')){
      if(missing){lastStem=$('editStem').value;$('editStem').value=C.MISSING_STEM;mode('ungraded').checked=true;}
      else $('editStem').value=lastStem===C.MISSING_STEM?'':lastStem;
    }
    if(e.target===$('editChoices')||e.target===$('editAll')){
      const choices=readChoices();
      if(!same(choices,editorChoices)){
        const previous=editorChoices.length, modeBefore=selectedMode();
        const keys=modeBefore==='keep'?q.answer:selection();
        const appended=previous>0&&choices.length>=previous&&
          (same(choices.slice(0,previous),editorChoices)||
           previous>q.choices.length&&same(choices.slice(0,previous-1),editorChoices.slice(0,-1))&&
           !keys.includes(previous));
        rebuildAnswers(choices,appended?keys:[]);
        if(missing||!choices.length)mode('ungraded').checked=true;
        else if(selectedMode()==='keep'&&!same(choices,q.choices))mode('replace').checked=true;
      }
    }
    showChanges();controls();
  };
  async function propose(report,item,d,expectedRevision,run){
    if(run!==editorRun||!api.state.admin||api.auth.currentUser?.uid!==identity)
      throw Error('계정이 바뀌었습니다. 제보를 다시 열어 주세요.');
    const before=active?.answerMode==='ungraded'?[]:active?.answerMode==='replace'?active.answers:q.answer;
    const after=d.answerMode==='ungraded'?[]:d.answerMode==='replace'?d.answers:q.answer;
    if((d.stem??q.stem)===(active?.stem??q.stem)&&same(d.choices||q.choices,active?.choices||q.choices)&&
       !!d.stemMissing===!!(active?.stemMissing??q.stemMissing)&&same(before,after)&&
       (d.answerMode==='ungraded')===(active?.answerMode==='ungraded')&&
       same(d.figure||[],active?.figure||[])&&same(d.answerFigure||[],active?.answerFigure||[])&&
       d.explanation===(active?.explanation||sourceText(q)).trim()&&same(d.references,active?.references||[]))
      throw Error('현재 문항과 같습니다. 제보된 부분을 수정해 주세요.');
    return api.sendProposal(report,item,d,expectedRevision);
  }
  function refreshListIfIdle(){
    if(!saving()&&!unsaved())loadReports();
    else showCount('제보가 변경되었습니다. 답변 저장 후 목록을 다시 불러오세요.');
  }
  $('correctionForm').onsubmit=async e=>{
    e.preventDefault();
    if(busy||!loaded||!api.state.admin||!navigator.onLine||(editReport&&!canPropose(editReport)))return;
    const run=editorRun,item=q,context=editReport;
    try{
      const d=preview();
      if(context&&matchesSuggestion(d)){
        $('editorStatus').textContent='제보자가 이미 승인했습니다. 승인된 내용 게시를 눌러 주세요.';return;
      }
      if(context&&!confirm(questionLabel(item)+' 수정안을 제보자에게 보낼까요? 제보자가 확인하기 전에는 공개되지 않습니다.'))return;
      if(!context&&!confirm(questionLabel(item)+'의 편집 내용을 모든 사용자에게 게시할까요?'))return;
      busy=true;controls();
      if(context){
        $('editorStatus').textContent='수정안을 저장하고 있습니다.';
        await propose(context,item,d,revision,run);
        if(run!==editorRun||!api.state.admin)return;
        dirty=false;busy=false;await selectQuestion(item,true,context);
        if(editorRun!==run+1||!loaded)return;
        $('editorStatus').textContent='제보자에게 수정안을 보냈습니다. 아직 공개되지 않았습니다.';
        refreshListIfIdle();
      }else{
        $('editorStatus').textContent='게시 중…';
        await api.saveCorrection(item,d,revision);
        if(run!==editorRun||!api.state.admin)return;
        dirty=false;busy=false;await selectQuestion(item,true);
        if(q===item&&!editReport)$('editorStatus').textContent='정정 내용을 게시했습니다. 정정 '+revision+'판이 학생 화면에 반영됩니다. 정정 이력에서 이전 판을 확인할 수 있습니다.';
      }
    }catch(error){if(run===editorRun)editorWarning(error);}
    finally{busy=false;controls();}
  };
  function confirmReview(item){
    const dialog=$('reviewConfirm'),clear=$('clearReviewNote');
    $('reviewQuestion').textContent=questionLabel(item);
    $('reviewChanges').textContent=$('editChanges').textContent;
    clear.checked=false;dialog.returnValue='';
    dialog.showModal();
    return new Promise(resolve=>dialog.addEventListener('close',()=>{
      resolve(dialog.returnValue==='publish'?{clear:clear.checked}:null);
    },{once:true}));
  }
  // Publishing and the automatic receipt are a single, rules-checked write.
  // Clear only that receipt. A later reply, revision or new report wins.
  async function clearReviewReceipt(context,applied,actor){
    const report=api.db.doc('reports/'+context.id);
    const key=C.key(context.sid,context.no);
    const history=api.db.doc('corrections/'+key+'/history/'+applied);
    return api.db.runTransaction(async tx=>{
      const receipt=(await tx.get(report)).data(),entry=(await tx.get(history)).data();
      if(!api.state.admin||identity!==actor||api.auth.currentUser?.uid!==actor||
         !entry||entry.editorUid!==actor||entry.reportId!==context.id||
         !receipt||receipt.uid!==context.uid||C.key(receipt.sid,receipt.no)!==key||
         !receipt.lastSubmittedAt?.isEqual(context.lastSubmittedAt)||receipt.status!=='resolved'||
         !receipt.adminReviewed||receipt.automation?.phase!=='applied'||receipt.appliedRevision!==applied)
        return false;
      if(receipt.moderatorNote==='')return true;
      if(!entry.updatedAt?.isEqual(receipt.updatedAt)||
         receipt.moderatorNote!=='관리자가 검수한 수정안을 문항에 반영했습니다.')return false;
      tx.update(report,{moderatorNote:'',updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      return true;
    });
  }
  $('publishAsAdmin').onclick=async()=>{
    if(busy||!loaded||!api.state.admin||!navigator.onLine||!unresolved(editReport)||$('reviewConfirm').open)return;
    const run=editorRun,item=q,context=editReport,actor=identity,version=revision;
    try{
      const d=preview();
      C.comparePatch(item,{...item,...C.effective(item,active)},d,C.reportCategory(context.category,context.message));
      const decision=await confirmReview(item);
      if(!decision||run!==editorRun||actor!==identity||api.auth.currentUser?.uid!==actor||
         !api.state.admin||!loaded||editReport!==context||item!==q)return;
      if(revision!==version||!same(d,draft()))throw Error('편집 내용이 바뀌었습니다. 다시 확인해 주세요.');
      busy=true;controls();$('editorStatus').textContent='문항과 제보 상태를 확인하고 있습니다.';
      const applied=await api.publishAsAdmin(context,item,d,version);
      if(run!==editorRun||!api.state.admin)return;
      dirty=false;loaded=false;previewed=null;
      let note='';
      if(decision.clear){
        $('editorStatus').textContent='게시했습니다. 기본 완료 문구를 확인하고 있습니다.';
        const cleared=await clearReviewReceipt(context,applied,actor).catch(()=>false);
        if(run!==editorRun||!api.state.admin)return;
        note=cleared?'기본 완료 문구를 지웠습니다. ':'기본 완료 문구를 지우지 못했습니다. 완료 목록을 확인하세요. ';
      }
      $('editorVersion').textContent='정정 '+applied+'판 · 게시 중';
      $('editorStatus').textContent='관리자 검수로 게시했습니다. '+note+'아래에서 실제 반영된 내용을 확인하세요.';
      $('reportEditLabel').textContent='관리자 검수 완료';
      $('correctionPreview').querySelector('strong').textContent='게시 완료 · 정정 '+applied+'판';
      $('correctionPreview').scrollIntoView({block:'nearest'});
      refreshListIfIdle();
    }catch(e){if(run===editorRun)editorWarning(e);}
    finally{busy=false;controls();}
  };
  $('publishReviewed').onclick=async()=>{
    if(busy||!loaded||!api.state.admin||!navigator.onLine||!canPropose(editReport)||!previewed)return;
    const run=editorRun,item=q,context=editReport;
    try{
      const d=draft();
      if(!matchesSuggestion(d)||!same(previewed,d))throw Error('수정안이 변경되었습니다. 제보자에게 확인을 다시 요청하세요.');
      if(!confirm(questionLabel(item)+' 수정안을 원문과 대조하셨나요?\n확인하면 이 내용을 모든 사용자에게 게시합니다.'))return;
      busy=true;controls();$('editorStatus').textContent='반영 요청을 검증하고 있습니다.';
      await api.publishReviewed(context,item,d,revision);
      if(run!==editorRun||!api.state.admin)return;
      dirty=false;loaded=false;previewed=null;
      $('editorStatus').textContent='승인된 내용을 게시했습니다. 정정 '+(revision+1)+'판이 학생 화면에 반영됩니다. 제보 처리도 완료했습니다.';
      refreshListIfIdle();
    }catch(e){if(run===editorRun)$('editorStatus').textContent=api.errorMessage(e);}
    finally{busy=false;controls();}
  };
  $('withdrawCorrection').onclick=async()=>{
    if(editReport||!published?.enabled||busy||!loaded)return;
    if(!confirm('게시를 중단하면 기본 지문·보기·해설·정답으로 돌아갑니다. 정정 이력은 보관됩니다. 중단할까요?'))return;
    const run=editorRun,item=q;busy=true;controls();
    try{
      await api.saveCorrection(item,{explanation:published.explanation,references:published.references,answerMode:'keep',answers:[],
        reason:'게시 중단 · '+published.reason.slice(0,990)},revision,false);
      if(run!==editorRun||!api.state.admin)return;
      dirty=false;busy=false;await selectQuestion(item,true);
      if(q===item&&!editReport)$('editorStatus').textContent='게시를 중단했습니다. 기본 문항으로 돌아갔습니다.';
    }catch(e){if(run===editorRun)$('editorStatus').textContent=api.errorMessage(e);}
    finally{busy=false;controls();}
  };
  $('reloadCorrection').onclick=()=>{if(q)selectQuestion(q,false,editReport);};
  $('loadHistory').onclick=async()=>{
    if(!q||busy||!loaded)return;
    const id=C.key(q.sid,q.no),run=editorRun;
    try{
      const snapshot=await api.db.collection('corrections/'+id+'/history').orderBy('updatedAt','desc').limit(20).get({source:'server'});
      if(run!==editorRun||!api.state.admin)return;
      $('correctionHistory').replaceChildren(...snapshot.docs.map(doc=>{
        const h=doc.data(),d=h.correction,box=node('div');
        const b=node('button',d.revision+'판 · '+(d.enabled?'게시':'중단')+' · '+date(h.updatedAt)+' · 편집기에 불러오기');
        b.type='button';b.disabled=!d.enabled||!C.valid(d,q,originalHash);
        b.onclick=()=>{if(run===editorRun&&!b.disabled)restoreDraft(d,d.revision+'판');};
        box.append(b,node('p',d.reason));
        if(d.editorName||d.reporterName)box.append(node('small',d.editorName?d.editorName+'님 직접 수정':d.reporterName+'님 제보'));
        if(b.disabled)box.append(node('p','중단된 이력이거나 원문이 달라 불러올 수 없습니다.','section-help'));
        return box;
      }));
      if(snapshot.empty)$('correctionHistory').textContent='정정 이력이 없습니다.';
    }catch(e){if(run===editorRun)$('editorStatus').textContent=api.errorMessage(e);}
  };
  // The private decision and reporter-visible report are separate documents.
  // Match both again on submit so an earlier decision cannot affect a resubmission.
  const reviewList=$('reviewList');
  const editingReview=()=>reviewList.querySelector('[data-editing="true"],[aria-busy="true"]');
  const emitCount=count=>window.dispatchEvent(new CustomEvent('sch:review-queue',{detail:{count}}));
  function matchesReport(id,review,report){
    return !!report && review.state==='pending' && report.status==='reviewing'
      && report.automation?.phase==='decision' && !report.moderatorNote && report.sid===review.sid && String(report.no)===String(review.no)
      && id===report.uid+'~'+C.key(report.sid,report.no)
      && review.lastSubmittedAt?.isEqual(report.lastSubmittedAt);
  }
  function reviewCard(id,review,report,live,sessionLive){
    const item=api.questions.get(C.key(review.sid,review.no)), box=node('article',null,'review-card');
    const context=node('div',null,'review-context'),actions=node('div',null,'review-actions');
    const edit=node('button','문항 직접 편집');
    edit.type='button';edit.disabled=!item;
    edit.onclick=()=>{if(live())openReport(item,id,report);};
    context.append(node('h3',item?questionLabel(item):review.sid+' · '+review.no),
      node('small',report.category+' · '+date(report.lastSubmittedAt)),edit);
    for(const [label,value] of [['제보 내용',report.message],['검토 결과',review.reason],['수정 제안',review.proposal]]){
      if(value)context.append(node('strong',label),node('p',value));
    }
    actions.append(node('strong',review.question||'어떻게 처리할까요?'));
    const options=node('div',null,'review-options'),dismiss=node('button','수정 없이 안내'),retry=node('button','지시 후 재검토');
    const form=node('form'),label=node('label'),caption=node('span'),input=node('textarea');
    const save=node('button'),message=node('p');
    form.hidden=true;input.rows=4;input.maxLength=1000;input.required=true;
    save.type='submit';message.setAttribute('role','status');
    label.append(caption,input);form.append(label,save);
    const original='제보 감사합니다. 문항을 검토했지만 수정할 부분을 찾지 못해 기존 내용을 유지했습니다. 의문이 드는 부분을 조금 더 알려주시면 다시 확인하겠습니다.';
    // Switching options must never copy a private instruction into the reply.
    const drafts={dismiss:original,retry:''};
    let action='',submitting=false;
    function toggle(){
      save.disabled=submitting||!navigator.onLine||!input.value.trim()||input.value.length>1000;
      retry.disabled=dismiss.disabled=input.disabled=submitting;
      box.dataset.editing=String(!!drafts.retry||drafts.dismiss!==original);
    }
    function choose(next){
      if(submitting)return;
      action=next;form.hidden=false;message.textContent='';
      const reply=next==='dismiss';
      dismiss.setAttribute('aria-pressed',String(reply));retry.setAttribute('aria-pressed',String(!reply));
      caption.textContent=reply?'제보자에게 보낼 답변':'AI에 전달할 지시 · 제보자에게 비공개';
      input.placeholder=reply?'보낼 답변을 확인해 주세요.':'어느 부분을 어떤 근거로 다시 확인할까요?';
      save.textContent=reply?'안내 요청하기':'재검토 요청하기';
      input.value=drafts[next];toggle();input.focus();
    }
    dismiss.type=retry.type='button';
    for(const button of [dismiss,retry])button.setAttribute('aria-pressed','false');
    dismiss.onclick=()=>choose('dismiss');retry.onclick=()=>choose('retry');
    input.oninput=()=>{drafts[action]=input.value;toggle();};
    form.onsubmit=async event=>{
      event.preventDefault();
      if(submitting||!live()||!action||!navigator.onLine)return;
      const instruction=input.value.trim(),actor=identity;
      if(!instruction||instruction.length>1000)return;
      submitting=true;toggle();box.setAttribute('aria-busy','true');message.textContent='요청을 저장하고 있어요.';
      const ref=api.db.doc('reportReviews/'+id),source=api.db.doc('reports/'+id);
      try{
        await api.db.runTransaction(async tx=>{
          const current=(await tx.get(ref)).data(),latest=(await tx.get(source)).data();
          if(!live()||!current||!current.updatedAt?.isEqual(review.updatedAt)
            ||!current.lastSubmittedAt?.isEqual(review.lastSubmittedAt)||!matchesReport(id,current,latest)
            ||!latest.updatedAt?.isEqual(report.updatedAt))
            throw Error('다른 곳에서 이미 처리했거나 제보가 바뀌었습니다. 최신 제보를 확인해 주세요.');
          tx.update(ref,{state:'requested',action,instruction,actor,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
        });
        if(sessionLive()){
          $('reviewResult').textContent=action==='dismiss'?'안내 요청을 접수했습니다.':'재검토 요청을 접수했습니다.';
          message.textContent='요청을 접수했습니다.';box.dataset.editing='false';
        }
      }catch(e){
        message.textContent=api.errorMessage(e);submitting=false;toggle();
      }finally{box.removeAttribute('aria-busy');}
    };
    options.append(dismiss,retry);actions.append(options,form,message);box.append(context,actions);
    box.refresh=toggle;
    return box;
  }
  let stopReviews;
  function watchReviews(){
    stopReviews?.();stopReviews=null;
    reviewList.replaceChildren();$('reviewStatus').textContent='';$('reviewResult').textContent='';
    $('reviewCount').hidden=true;$('reviewReconnect').hidden=true;
    if(!identity||!api.db){emitCount(0);return;}
    const owner=identity,entries=new Map();
    let active=true,lastCount=-1,stop;
    const live=()=>active&&identity===owner&&api.state.admin&&api.auth?.currentUser?.uid===owner;
    function drop(id){
      const entry=entries.get(id);
      entry.stop?.();entry.card?.remove();entries.delete(id);
    }
    function shutdown(){
      active=false;stop?.();
      for(const id of entries.keys())drop(id);
      window.removeEventListener('online',summary);window.removeEventListener('offline',summary);
    }
    function failed(){
      if(!live())return;
      shutdown();emitCount(0);$('reviewCount').hidden=true;
      $('reviewStatus').textContent='판단 요청을 불러오지 못했습니다.';$('reviewReconnect').hidden=false;
    }
    function summary(){
      if(!live())return;
      for(const card of reviewList.children)card.refresh();
      const count=reviewList.childElementCount,loading=[...entries.values()].some(e=>!e.ready);
      $('reviewCount').hidden=!count;$('reviewCount').textContent=count+'건';
      $('reviewStatus').textContent=!navigator.onLine?'오프라인입니다. 연결되면 요청할 수 있습니다.':
        loading?'제보 확인 중…':count?'관리자에게만 보입니다.':'판단이 필요한 제보가 없습니다.';
      if(count!==lastCount){lastCount=count;emitCount(count);}
    }
    stopReviews=shutdown;
    window.addEventListener('online',summary);window.addEventListener('offline',summary);
    $('reviewStatus').textContent='판단 요청 확인 중…';
    const confirmed=s=>!s.metadata.fromCache&&!s.metadata.hasPendingWrites;
    const options={includeMetadataChanges:true};
    stop=api.db.collection('reportReviews').where('state','==','pending').onSnapshot(options,snapshot=>{
      if(!live()||!confirmed(snapshot))return;
      const ids=new Set(snapshot.docs.map(doc=>doc.id));
      for(const id of entries.keys())if(!ids.has(id))drop(id);
      for(const doc of snapshot.docs){
        const {id}=doc,review=doc.data(),prior=entries.get(id);
        if(prior && review.updatedAt?.isEqual(prior.review.updatedAt) && review.lastSubmittedAt?.isEqual(prior.review.lastSubmittedAt))continue;
        if(prior)drop(id);
        const entry={review,ready:false};
        entries.set(id,entry);
        const current=()=>live()&&entries.get(id)===entry;
        entry.stop=api.db.doc('reports/'+id).onSnapshot(options,s=>{
          if(!current()||!confirmed(s))return;
          const report=s.data();
          entry.ready=true;
          if(!matchesReport(id,review,report)){entry.card?.remove();entry.card=null;}
          else if(!entry.card||!report.updatedAt?.isEqual(entry.lastUpdate)){
            entry.card?.remove();entry.lastUpdate=report.updatedAt;
            entry.card=reviewCard(id,review,report,()=>current()&&!!entry.card?.isConnected,live);
            reviewList.append(entry.card);
          }
          summary();
        },()=>{if(current())failed();});
      }
      summary();
    },failed);
  }
  $('reviewReconnect').onclick=watchReviews;
  let completed=false;
  const terminal=status=>status==='resolved'||status==='dismissed';
  const list=$('reportsList');
  const unsaved=()=>list.querySelector('[data-editing="true"]');
  const saving=()=>list.querySelector('[aria-busy="true"]');
  function showCount(note=''){
    const n=list.childElementCount;
    const text=n?n+'건 표시':!$('moreReports').hidden?'이전 제보를 더 확인할 수 있습니다.':
      completed?'답변 완료된 제보가 없습니다.':'처리할 제보가 없습니다.';
    $('reportsStatus').textContent=[note,text].filter(Boolean).join(' · ');
  }
  function reportCard(doc,profiles){
    const r=doc.data(),box=node('article',null,'admin-report'),item=api.questions.get(C.key(r.sid,r.no));
    const b=node('button',item?questionLabel(item):r.sid+' · '+r.no);
    b.type='button';b.disabled=!item;b.onclick=()=>openReport(item,doc.id,r);
    const reporter=node('div','제보자 ID ','reporter-id');
    reporter.append(node('code',r.uid));
    if(!profiles.has(r.uid))profiles.set(r.uid,api.db.doc('talkProfiles/'+r.uid).get({source:'server'}));
    profiles.get(r.uid).then(profile=>{
      if(box.isConnected&&api.state.admin&&profile.exists)reporter.prepend(node('strong',profile.data().name+' · '));
    }).catch(()=>{});
    const heading=node('p'),summary=node('div',null,'reply-summary');
    const compose=node('button',delegated(r)?'위임받은 수정안 검수':pendingVote(r)?'대기 중인 수정안 검수':r.approvalRequested?'반영 요청 확인':r.suggestion?'제보자 수정안 검토':'문항 직접 편집','edit-report');
    compose.type='button';compose.hidden=!item||!unresolved(r);compose.onclick=b.onclick;
    const locked=C.reportState(r).locked;
    const edit=node('button','답변 수정'),form=node('div',null,'reply-form'),status=node('select');
    edit.type='button';status.setAttribute('aria-label','제보 처리 상태');
    for(const [value,text] of Object.entries(C.statuses)){
      if(value==='resolved'&&r.status!=='resolved')continue;
      status.add(new Option(value==='dismissed'?'수정 없이 검토 종료':text,value));
    }
    const ask=node('button','추가 설명 요청'),caption=node('p','일반 답변은 문항에 반영되지 않습니다.','section-help');
    ask.type='button';ask.hidden=completed||locked;
    const reply=node('textarea');
    reply.setAttribute('aria-label','제보자에게 전달할 답변');reply.maxLength=2000;
    const save=node('button'),message=node('p'),cancel=node('button','취소');
    save.type=cancel.type='button';message.setAttribute('role','status');
    let asking=false;
    function update(){
      const changed=asking?!!reply.value.trim():reply.value.trim()!==r.moderatorNote||status.value!==r.status;
      box.dataset.editing=String(changed);
      save.disabled=!changed||locked;
      if(asking)save.textContent='추가 질문 보내기';
      else if(terminal(status.value))save.textContent=completed?'수정한 답변 보내기':'답변 보내고 완료';
      else if(completed)save.textContent='처리할 제보로 이동';
      else if(reply.value.trim()!==r.moderatorNote)save.textContent='중간 답변 보내기';
      else save.textContent='처리 상태 저장';
    }
    function display(editing,request=false){
      asking=request;
      const phase=r.automation?.phase;
      const label=delegated(r)?'관리자 검수 요청':r.approvalRequested?'반영 요청 도착':pendingVote(r)?'제보자 승인 대기':
        phase==='clarify'?'추가 설명 대기':phase==='changes'?'수정 요청 도착':C.statuses[r.status];
      heading.textContent=label+' · '+r.category+' · '+date(r.lastSubmittedAt);
      summary.hidden=!r.moderatorNote||(editing&&!request&&!locked);
      summary.textContent='전달된 답변\n'+(r.moderatorNote||'');
      form.hidden=locked||!editing;edit.hidden=locked||editing;cancel.hidden=!request&&!r.moderatorNote;
      status.hidden=asking;status.value=r.status;
      ask.hidden=asking||completed||locked;
      reply.value=asking?'':r.moderatorNote||'';
      reply.maxLength=asking?1000:2000;
      caption.textContent=asking?'제보자가 어떤 내용을 보충하면 되는지 구체적으로 물어보세요.':'일반 답변은 문항에 반영되지 않습니다.';
      reply.placeholder=asking?'예) 어느 보기가 잘렸나요? 기억나는 문장을 알려주세요.':'어떻게 처리했는지 제보자에게 알려 주세요.';
      reply.setAttribute('aria-label',asking?'제보자에게 보낼 추가 질문':'제보자에게 전달할 답변');
      update();
    }
    ask.onclick=()=>{
      if(box.dataset.editing==='true'&&!confirm('작성하던 답변을 닫고 추가 설명을 요청할까요?'))return;
      display(true,true);reply.focus();
    };
    edit.onclick=()=>{display(true);reply.focus();};
    cancel.onclick=()=>{display(!r.moderatorNote);message.textContent='';};
    status.onchange=reply.oninput=()=>{message.textContent='';update();};
    save.onclick=async()=>{
      if(locked||box.getAttribute('aria-busy')==='true'||!api.state.admin)return;
      let next=status.value;
      const note=reply.value.trim();
      if(!asking&&next==='open'&&!completed&&note&&note!==r.moderatorNote)next='reviewing';
      if(!note&&(asking||terminal(next)||r.moderatorNote)){
        message.textContent='제보자에게 보낼 내용을 작성해 주세요.';reply.focus();return;
      }
      const sent=note&&note!==r.moderatorNote;
      box.setAttribute('aria-busy','true');
      save.disabled=cancel.disabled=reply.disabled=status.disabled=ask.disabled=compose.disabled=true;
      try{
        if(asking){
          await api.requestDetails(doc.id,r,note);
          if(!box.isConnected||!api.state.admin)return;
          r.automation={phase:'clarify'};next='reviewing';
        }else await api.moderate(doc.id,next,note,r);
        if(!box.isConnected||!api.state.admin)return;
        r.status=next;r.moderatorNote=note;
        const result=asking?'제보자에게 추가 설명을 요청했습니다.':sent?'제보자의 내 제보에 답변을 전달했습니다.':'처리 상태를 저장했습니다.';
        if(terminal(next)!==completed){
          box.remove();showCount(result+(completed?' 처리할 제보로 이동했습니다.':' 답변 완료로 이동했습니다.'));
        }else{
          display(!note);message.textContent=result;
        }
      }catch(e){message.textContent=api.errorMessage(e);}
      finally{
        box.removeAttribute('aria-busy');cancel.disabled=reply.disabled=status.disabled=ask.disabled=compose.disabled=false;update();
      }
    };
    form.append(caption,status,reply,save,cancel);
    box.append(b,reporter,heading,node('p',r.message));
    if(r.hasPhoto){
      const show=node('button','제보 사진 보기');
      show.type='button';box.append(show);
      show.onclick=async()=>{
        const uid=api.state.user?.uid;
        show.disabled=true;
        try{
          const doc=await api.db.doc('reportImages/'+r.uid+'~'+C.key(r.sid,r.no)).get({source:'server'});
          if(!box.isConnected||!api.state.admin||uid!==api.state.user?.uid)return;
          const photo=doc.data();
          if(!photo?.at?.isEqual(r.lastSubmittedAt))throw Error();
          const image=node('img');image.alt='제보 사진';image.style.maxWidth='100%';
          image.src='data:image/jpeg;base64,'+photo.photo.toBase64();
          show.replaceWith(image);
        }catch{show.disabled=false;show.textContent='사진 다시 불러오기';}
      };
    }
    if(r.previousNote)box.append(node('strong','이전 답변'),node('p',r.previousNote));
    if(r.followUp)box.append(node('strong','추가 설명'),node('p',r.followUp));
    if(item&&C.missingPrompt(item)&&!item.stemMissing)
      box.append(node('p','발문 누락 의심 · 원문과 보기를 확인하세요.','section-help'));
    if(locked)box.append(node('p',r.approvalRequested?'반영 요청을 확인하고 직접 검토한 후 게시하세요.':'제보자가 수정안을 확인하고 있습니다.','section-help'));
    box.append(summary,compose,ask,edit,form,message);
    display(!r.moderatorNote);
    return box;
  }
  async function loadReports(more=false,done=completed){
    if(!api.state.admin)return;
    if(saving()){$('reportsStatus').textContent='답변을 저장하고 있습니다.';return;}
    if(!more&&unsaved()&&!confirm('보내지 않은 답변이 있습니다. 작성을 취소하고 목록을 바꿀까요?'))return;
    const run=++reportsRun;
    completed=done;
    $('pendingReports').setAttribute('aria-pressed',String(!done));
    $('doneReports').setAttribute('aria-pressed',String(done));
    if(!more){list.replaceChildren();reportCursor=null;$('moreReports').hidden=true;}
    $('reportsStatus').textContent='제보 확인 중…';$('moreReports').disabled=true;
    try{
      const states=done?['resolved','dismissed']:['open','reviewing'];
      let query=api.db.collection('reports').where('status','in',states).orderBy('updatedAt','desc').limit(30);
      if(more&&reportCursor)query=query.startAfter(reportCursor);
      const snapshot=await query.get({source:'server'});
      if(run!==reportsRun||!api.state.admin)return;
      const profiles=new Map();
      for(const doc of snapshot.docs)list.append(reportCard(doc,profiles));
      reportCursor=snapshot.docs.at(-1);$('moreReports').hidden=snapshot.size<30;showCount();
    }catch(e){if(run===reportsRun)$('reportsStatus').textContent=api.errorMessage(e);}
    finally{if(run===reportsRun)$('moreReports').disabled=false;}
  }
  $('pendingReports').onclick=()=>{if(completed)loadReports(false,false);};
  $('doneReports').onclick=()=>{if(!completed)loadReports(false,true);};
  $('refreshReports').onclick=()=>loadReports();$('moreReports').onclick=()=>loadReports(true);
  const surveyList=$('surveyResponses'), surveyRefresh=$('surveyRefresh'), surveyMore=$('surveyMore');
  let surveyRun=0,surveyCursor=null;
  function resetSurvey(){
    ++surveyRun;surveyCursor=null;
    surveyList.replaceChildren();
    $('surveyStatus').textContent='';
    surveyMore.hidden=$('surveyClose').hidden=true;
    surveyRefresh.disabled=surveyMore.disabled=false;
    surveyRefresh.textContent='응답 보기';
  }
  function surveyCard({submittedAt,feature,inconvenience}){
    const entry=node('article'), answers=node('dl');
    for(const [label,value] of [['추가되었으면 하는 기능',feature],['불편했던 점',inconvenience]]){
      const pair=node('div');
      pair.append(node('dt',label),node('dd',value||'미응답'));
      answers.append(pair);
    }
    entry.append(node('time',new Date(submittedAt).toLocaleString('ko-KR')),answers);
    return entry;
  }
  async function loadSurvey(more=false){
    if(!identity||!api.state.admin||api.auth.currentUser?.uid!==identity||surveyRefresh.disabled)return;
    const run=++surveyRun, size=25;
    const current=()=>run===surveyRun&&api.state.admin&&api.auth.currentUser?.uid===identity;
    $('surveyClose').hidden=false;
    surveyRefresh.disabled=surveyMore.disabled=true;
    $('surveyStatus').textContent='응답 확인 중…';
    try{
      if(!navigator.onLine)throw Error('offline');
      let query=firebase.database().ref('examSurvey2026').orderByChild('submittedAt');
      if(more&&surveyCursor)query=query.endBefore(surveyCursor.submittedAt,surveyCursor.key);
      const snapshot=await query.limitToLast(size+1).get();
      if(!current())return;
      const entries=[];
      snapshot.forEach(child=>{entries.push({key:child.key,data:child.val()});});
      const rows=entries.reverse().slice(0,size);
      const cards=rows.map(row=>surveyCard(row.data));
      if(more)surveyList.append(...cards);
      else surveyList.replaceChildren(...cards);
      // RTDB breaks timestamp ties by child key. Exclude only the last displayed row.
      const last=rows.at(-1);
      surveyCursor=last&&{submittedAt:last.data.submittedAt,key:last.key};
      surveyMore.hidden=entries.length<=size;
      surveyRefresh.textContent='새로고침';
      const count=surveyList.childElementCount;
      $('surveyStatus').textContent=count?(surveyMore.hidden?'총 '+count+'건':count+'건 표시 중'):'아직 응답이 없습니다.';
    }catch(e){
      if(!current())return;
      if(/permission[ _-]denied/i.test(e.code+' '+e.message)){
        resetSurvey();
        $('surveyStatus').textContent='설문 열람 권한을 확인해 주세요.';
      }else $('surveyStatus').textContent='응답을 불러오지 못했습니다. 다시 시도해 주세요.';
    }finally{
      if(current())surveyRefresh.disabled=surveyMore.disabled=false;
    }
  }
  $('surveyLink').onclick=e=>{
    if(!e.ctrlKey&&!e.shiftKey&&!e.metaKey&&!e.altKey&&$('surveyClose').hidden)loadSurvey();
  };
  surveyRefresh.onclick=()=>loadSurvey();
  surveyMore.onclick=()=>loadSurvey(true);
  $('surveyClose').onclick=()=>{resetSurvey();surveyRefresh.focus();};
  window.addEventListener('pagehide',resetSurvey);
  window.addEventListener('sch:content-state',authState);window.addEventListener('online',controls);window.addEventListener('offline',controls);
  window.addEventListener('beforeunload',e=>{if(dirty||unsaved()||saving()||editingReview()){e.preventDefault();e.returnValue='';}});
  api.ready.then(authState);authState();
})();

// Empty Web Push messages keep the question and the reporter off the lock screen.
(() => {
  const api=window.SCHContent, button=document.getElementById('reviewAlerts'), note=document.getElementById('reviewAlertStatus');
  if(!button)return;
  let owner='';
  const update=()=>{
    const id=api.state.admin ? api.state.user?.uid : '';
    if(owner!==id) { owner=id;note.textContent='';button.disabled=false; }
    button.hidden=!id || !('PushManager' in window && 'serviceWorker' in navigator && 'Notification' in window);
  };
  window.addEventListener('sch:content-state',update);update();
  button.onclick=async()=>{
    const uid=owner;
    if(!uid)return;
    button.disabled=true;
    try {
      if(await Notification.requestPermission()!=='granted')throw Error('permission');
      const key=(await api.db.doc('reviewControl/public').get({source:'server'})).data()?.key;
      if(!key)throw Error('pending');
      const reg=await navigator.serviceWorker.register('./sw.js');
      await navigator.serviceWorker.ready;
      const previous=await reg.pushManager.getSubscription();
      const serverKey=Uint8Array.from(atob(key.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
      if(previous && ![...serverKey].every((n,i)=>n===new Uint8Array(previous.options.applicationServerKey)[i]))await previous.unsubscribe();
      const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      if(owner!==uid)return;
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(sub.endpoint));
      const id=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
      await api.db.doc('reviewDevices/'+id).set({uid,endpoint:sub.endpoint,updatedAt:firebase.firestore.FieldValue.serverTimestamp()});
      if(owner===uid)note.textContent='이 기기에서 판단 요청만 받습니다. 브라우저의 사이트 알림 설정에서 해제할 수 있습니다.';
    } catch(e) {
      if(owner===uid)note.textContent=e.message==='permission'?'브라우저 알림 권한을 확인하세요.':
        e.message==='pending'?'미니PC에서 제보 처리를 시작한 뒤 다시 눌러 주세요.':'알림을 등록하지 못했습니다. 연결과 권한을 확인하세요.';
    } finally { if(owner===uid)button.disabled=false; }
  };
})();
