(() => {
  'use strict';
  const api=window.SCHContent, C=window.SCHContentCore, $=id=>document.getElementById(id);
  let q, revision=0, published, dirty=false, busy=false, loaded=false, editorRun=0, reportsRun=0, reportCursor, identity='';
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const date=value=>value?.toDate ? value.toDate().toLocaleString('ko-KR') : '';
  const questionLabel=q=>`${window.SCHSubjects.number(q)}번 · ${q.source}`;
  const sourceText=q=>q.learnerExplanation||q.questionExplanation||q.recoveredExplanation||q.originalAnswerText||(q.bodyHtml?new DOMParser().parseFromString(q.bodyHtml,'text/html').body.textContent:'');
  // A report-bound edit must remain a proposal, including after a refresh or history restore.
  let editReport=null;
  const publishHelp=$('correctionHelp').textContent;
  const canPropose=r=>r && ['open','reviewing'].includes(r.status) && r.automation?.phase!=='approval';
  function editMode(context){
    editReport=context;
    $('reportEditContext').hidden=!context;
    $('reportEditMessage').textContent=context?context.category+' · '+context.message:'';
    $('publishCorrection').textContent=context?'제보자에게 수정안 보내기':'정정 내용 게시';
    $('correctionHelp').textContent=!context?publishHelp:canPropose(context)?
      '정정 해설과 이유, 참고 링크를 제보자에게 먼저 보냅니다. 제보자가 승인한 뒤 문항에 반영됩니다.':
      context.automation?.phase==='approval'?'제보자가 수정안을 확인하고 있습니다.':'처리가 끝난 제보입니다.';
  }
  function controls(){
    for(const id of ['publishCorrection','previewCorrection','withdrawCorrection'])$(id).disabled=busy||!loaded||!api.state.admin||!navigator.onLine;
    if(editReport&&!canPropose(editReport))$('publishCorrection').disabled=true;
    $('withdrawCorrection').hidden=!!editReport||!published?.enabled;
    for(const input of $('correctionForm').querySelectorAll('input,textarea'))input.disabled=busy||!loaded;
    $('adminLogout').disabled=busy;
    $('editAnswers').hidden=document.querySelector('[name=answerMode]:checked').value!=='replace';
  }
  function authState(){
    const {user,admin,status}=api.state;
    $('adminAccount').textContent=user?`로그인: ${user.email || user.displayName || 'Google 계정'}`:'Google 계정으로 로그인해 주세요.';
    $('adminLogin').hidden=!!user;$('adminLogout').hidden=!user;$('adminWorkspace').hidden=!admin;
    $('adminAccess').textContent=user&&!admin?'이 계정은 관리자 권한이 없습니다. 오류 제보는 문제풀이 화면에서 보낼 수 있습니다.':'등록된 관리자만 정정 내용을 게시할 수 있습니다. 제보 내용은 공개되지 않습니다.';
    $('adminNetwork').textContent=status;
    const next=admin?user.uid:'';
    if(identity!==next){
      identity=next;++editorRun;++reportsRun;loaded=false;dirty=false;q=null;published=null;editMode(null);
      completed=false;reportCursor=null;$('reportsStatus').textContent='';$('moreReports').hidden=true;
      $('reportsList').replaceChildren();$('correctionHistory').replaceChildren();$('correctionForm').reset();$('correctionPreview').replaceChildren();$('editor').hidden=true;
      watchReviews();
      if(next){search();loadReports();const params=new URLSearchParams(location.search);const selected=api.questions.get(C.key(params.get('subject'),params.get('question')));if(selected)selectQuestion(selected);}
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
    $('adminResults').replaceChildren(...rows.slice(0,30).map(item=>{const b=node('button',questionLabel(item));b.type='button';b.onclick=()=>selectQuestion(item);return b;}));
    $('searchStatus').textContent=`${rows.length}개 문항${rows.length>30?' · 상위 30개 표시, 검색어를 더 입력하세요.':''}`;
  }
  $('adminSubject').onchange=search;$('adminSearch').oninput=search;
  function fill(d){
    $('editExplanation').value=d?.explanation||'';$('editReason').value=d?.reason||'';$('editReferences').value=(d?.references||[]).join('\n');
    document.querySelector(`[name=answerMode][value=${d?.answerMode==='replace'?'replace':'keep'}]`).checked=true;
    for(const input of $('editAnswers').querySelectorAll('input'))input.checked=(d?.answers||[]).includes(Number(input.value));
    $('correctionPreview').hidden=true;controls();
  }
  function openReport(item,id,report){
    const previous=editorRun;
    selectQuestion(item,false,{...report,id});
    if(previous!==editorRun){
      $('editorTitle').tabIndex=-1;
      $('editorTitle').focus({preventScroll:true});
      $('editor').scrollIntoView({block:'start'});
    }
  }
  async function selectQuestion(item, force=false, context=null){
    if(busy)return;
    if(dirty&&!force&&!confirm('저장하지 않은 편집 내용을 닫고 문항을 바꿀까요?'))return;
    editMode(context);
    const run=++editorRun;q=api.originals.get(C.key(item.sid,item.no));loaded=false;dirty=false;published=null;revision=0;
    $('editor').hidden=false;$('editorTitle').textContent=questionLabel(q);$('editorStatus').textContent='현재 게시본 확인 중…';$('correctionHistory').replaceChildren();$('withdrawCorrection').hidden=true;
    $('questionLink').href='index.html?'+new URLSearchParams({subject:q.sid,question:q.no});
    $('adminOriginal').textContent=`${q.sharedCase?.text ? q.sharedCase.text+'\n\n' : ''}${q.stem}\n\n${q.choices.map((c,i)=>`${i+1}. ${c}`).join('\n')}\n\n앱 기본 정답: ${q.answer.join(', ')||'미지정'}\n\n원문 해설\n${sourceText(q)}`;
    const images=[...new Set([...(q.sourceImages||[]),...(q.sourceAnswerImages||[])])];
    $('adminSourceImages').replaceChildren(...images.map(src=>{const img=node('img');img.src=SCHAssets.path(src);img.alt='원문 문제·해설';img.loading='lazy';return img;}));
    $('editAnswers').replaceChildren(...q.choices.map((text,i)=>{const label=node('label'),input=node('input');input.type='checkbox';input.value=i+1;label.append(input,node('span',`${i+1}. ${text}`));return label;}));
    fill(null);$('editorVersion').textContent='';
    try{
      const snapshot=await api.db.doc(`corrections/${C.key(q.sid,q.no)}`).get({source:'server'});
      if(run!==editorRun||!api.state.admin)return;
      published=snapshot.exists?snapshot.data():null;revision=published?.revision||0;loaded=true;fill(published);
      const mismatch=published&&published.basis!==await api.getHash(C.key(q.sid,q.no));
      if(run!==editorRun)return;
      $('editorVersion').textContent=published?`정정 ${revision}판 · ${published.enabled?'게시 중':'게시 중단'} · ${date(published.updatedAt)}${mismatch?' · 앱 기본 문항이 바뀌어 현재 정정 내용은 적용되지 않습니다. 재검토 후 게시하세요.':''}`:'아직 정정된 내용이 없습니다.';
      $('editorStatus').textContent='';controls();
    }catch(e){if(run===editorRun){$('editorStatus').textContent=api.errorMessage(e);controls();}}
  }
  function draft(){return C.normalize({explanation:$('editExplanation').value,reason:$('editReason').value,references:$('editReferences').value.split('\n'),answerMode:document.querySelector('[name=answerMode]:checked').value,answers:[...$('editAnswers').querySelectorAll('input:checked')].map(i=>Number(i.value))},q.choices.length);}
  function preview(){
    const d=draft(),box=$('correctionPreview');box.hidden=false;box.replaceChildren(node('strong',editReport?'제보자 검토용 수정안':'관리자 정정 해설'),node('p',`정답: ${(d.answerMode==='replace'?d.answers:q.answer).join(', ')||'미지정'}`),node('p',d.reason),node('p',d.explanation));
    for(const url of d.references){const p=node('p'),a=node('a',url);a.href=url;a.target='_blank';a.rel='noopener noreferrer';p.append(a);box.append(p);}return d;
  }
  $('previewCorrection').onclick=()=>{try{preview();$('editorStatus').textContent='미리보기입니다. 아직 게시하지 않았습니다.';}catch(e){$('editorStatus').textContent=e.message;}};
  $('correctionForm').oninput=()=>{dirty=true;$('correctionPreview').hidden=true;controls();};
  async function propose(report,item,d,expectedRevision,run){
    const actor=identity,key=C.key(item.sid,item.no);
    const ref=api.db.doc('reportDrafts/'+report.id);
    await api.db.runTransaction(async tx=>{
      const latest=(await tx.get(api.db.doc('reports/'+report.id))).data();
      const current=(await tx.get(api.db.doc('corrections/'+key))).data();
      const previous=(await tx.get(ref)).data();
      if(run!==editorRun||!api.state.admin||api.auth.currentUser?.uid!==actor)
        throw Error('계정이 바뀌었습니다. 제보를 다시 열어 주세요.');
      if(!canPropose(latest)||latest.status!==report.status||report.id!==latest.uid+'~'+key
        ||C.key(latest.sid,latest.no)!==key||!latest.updatedAt?.isEqual(report.updatedAt)
        ||!latest.lastSubmittedAt?.isEqual(report.lastSubmittedAt))
        throw Error('제보가 변경됐습니다. 작성한 내용을 복사한 뒤 최신 제보를 다시 열어 주세요.');
      if((current?.revision||0)!==expectedRevision)throw Error('정정 내용이 바뀌었습니다. 현재 게시본을 다시 불러와 주세요.');
      if(previous?.state==='requested')throw Error('이미 요청한 수정안이 처리 중입니다.');
      tx.set(ref,{sid:item.sid,no:String(item.no),actor,lastSubmittedAt:latest.lastSubmittedAt,expectedRevision,
        draft:C.normalize(d,item.choices.length),updatedAt:firebase.firestore.FieldValue.serverTimestamp(),state:'requested'});
    });
  }
  $('correctionForm').onsubmit=async e=>{
    e.preventDefault();
    if(busy||!loaded||!api.state.admin||!navigator.onLine||(editReport&&!canPropose(editReport)))return;
    const run=editorRun,item=q,context=editReport;
    try{
      const d=preview();busy=true;controls();
      if(context){
        $('editorStatus').textContent='수정안을 저장하고 있습니다.';
        await propose(context,item,d,revision,run);
        if(run!==editorRun||!api.state.admin)return;
        dirty=false;loaded=false;
        $('editorStatus').textContent='수정안 전달을 요청했습니다. 아직 게시되지 않았습니다.';
      }else{
        $('editorStatus').textContent='게시 중…';
        await api.saveCorrection(item,d,revision);
        if(run!==editorRun||!api.state.admin)return;
        dirty=false;busy=false;await selectQuestion(item,true);
        if(q===item&&!editReport)$('editorStatus').textContent='정정 내용을 게시했습니다. 연결된 기기에 자동으로 반영됩니다.';
      }
    }catch(error){if(run===editorRun)$('editorStatus').textContent=api.errorMessage(error);}
    finally{busy=false;controls();}
  };
  $('withdrawCorrection').onclick=async()=>{if(editReport||!published||busy)return;if(!confirm('게시를 중단하면 앱 기본 해설·정답으로 돌아갑니다. 정정 이력은 보관됩니다. 중단할까요?'))return;const run=editorRun,item=q;busy=true;controls();try{await api.saveCorrection(item,{...published,answerMode:'keep',answers:[],reason:'게시 중단: '+published.reason.slice(0,990)},revision,false);if(run!==editorRun||!api.state.admin)return;dirty=false;busy=false;await selectQuestion(item,true);$('editorStatus').textContent='게시를 중단했습니다. 기본 문항으로 돌아갔습니다.';}catch(e){if(run===editorRun)$('editorStatus').textContent=api.errorMessage(e);}finally{busy=false;controls();}};
  $('reloadCorrection').onclick=()=>{if(q)selectQuestion(q,false,editReport);};
  $('loadHistory').onclick=async()=>{
    if(!q)return;const id=C.key(q.sid,q.no),run=editorRun;
    try{const snapshot=await api.db.collection(`corrections/${id}/history`).orderBy('updatedAt','desc').limit(20).get({source:'server'});if(run!==editorRun||!api.state.admin)return;
      $('correctionHistory').replaceChildren(...snapshot.docs.map(doc=>{const h=doc.data(),d=h.correction,box=node('div'),b=node('button',`${d.revision}판 · ${d.enabled?'게시':'중단'} · ${date(h.updatedAt)} · 편집기에 불러오기`);b.type='button';b.onclick=()=>{if(dirty&&!confirm('현재 편집 내용을 이 이력으로 바꿀까요?'))return;fill(d);dirty=true;$('editorStatus').textContent=`${d.revision}판을 불러왔습니다. 검토 후 게시하면 새 이력으로 저장됩니다.`;};box.append(b,node('p',d.reason));return box;}));
      if(snapshot.empty)$('correctionHistory').textContent='정정 이력이 없습니다.';
    }catch(e){$('editorStatus').textContent=api.errorMessage(e);}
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
    const edit=node('button','답변 수정'),form=node('div',null,'reply-form'),status=node('select');
    edit.type='button';status.setAttribute('aria-label','제보 처리 상태');
    for(const [value,text] of Object.entries(C.statuses))status.add(new Option(text,value));
    const reply=node('textarea');
    reply.setAttribute('aria-label','제보자에게 전달할 답변');reply.maxLength=2000;
    reply.placeholder='어떻게 처리했는지 제보자에게 알려 주세요.';
    const save=node('button'),message=node('p'),cancel=node('button','취소');
    save.type=cancel.type='button';message.setAttribute('role','status');
    function update(){
      const changed=reply.value.trim()!==r.moderatorNote||status.value!==r.status;
      box.dataset.editing=String(changed);
      save.disabled=!changed;
      if(terminal(status.value))save.textContent=completed?'수정한 답변 보내기':'답변 보내고 완료';
      else if(completed)save.textContent='처리할 제보로 이동';
      else if(reply.value.trim()!==r.moderatorNote)save.textContent=status.value==='open'?'답변 보내고 완료':'중간 답변 보내기';
      else save.textContent='처리 상태 저장';
    }
    function display(editing){
      heading.textContent=C.statuses[r.status]+' · '+r.category+' · '+date(r.lastSubmittedAt);
      summary.hidden=!r.moderatorNote||editing;
      summary.textContent='전달된 답변\n'+r.moderatorNote;
      form.hidden=!editing;edit.hidden=editing;cancel.hidden=!r.moderatorNote;
      status.value=r.status;reply.value=r.moderatorNote;update();
    }
    edit.onclick=()=>{display(true);reply.focus();};
    cancel.onclick=()=>{display(false);message.textContent='';};
    status.onchange=reply.oninput=()=>{message.textContent='';update();};
    save.onclick=async()=>{
      let next=status.value;
      const note=reply.value.trim();
      if(next==='open'&&!completed&&note&&note!==r.moderatorNote)next='resolved';
      if(!note&&(terminal(next)||r.moderatorNote)){
        message.textContent='제보자에게 보낼 답변을 작성해 주세요.';reply.focus();return;
      }
      const sent=note&&note!==r.moderatorNote;
      box.setAttribute('aria-busy','true');
      save.disabled=cancel.disabled=reply.disabled=status.disabled=true;
      try{
        await api.moderate(doc.id,next,note,r);
        if(!box.isConnected||!api.state.admin)return;
        r.status=next;r.moderatorNote=note;
        const result=sent?'제보자의 내 제보에 답변을 전달했습니다.':'처리 상태를 저장했습니다.';
        if(terminal(next)!==completed){
          box.remove();showCount(result+(completed?' 처리할 제보로 이동했습니다.':' 답변 완료로 이동했습니다.'));
        }else{
          display(!note);message.textContent=result;
        }
      }catch(e){message.textContent=api.errorMessage(e);}
      finally{
        box.removeAttribute('aria-busy');cancel.disabled=reply.disabled=status.disabled=false;update();
      }
    };
    form.append(status,reply,save,cancel);
    box.append(b,reporter,heading,node('p',r.message),summary,edit,form,message);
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
