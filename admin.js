(() => {
  'use strict';
  const api=window.SCHContent, C=window.SCHContentCore, $=id=>document.getElementById(id);
  let q, revision=0, published, dirty=false, busy=false, loaded=false, editorRun=0, reportsRun=0, reportCursor, identity='';
  const node=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n;};
  const date=value=>value?.toDate ? value.toDate().toLocaleString('ko-KR') : '';
  const questionLabel=q=>`${window.SCHSubjects.number(q)}번 · ${q.source}`;
  const sourceText=q=>q.learnerExplanation||q.questionExplanation||q.recoveredExplanation||q.originalAnswerText||(q.bodyHtml?new DOMParser().parseFromString(q.bodyHtml,'text/html').body.textContent:'');
  function controls(){
    for(const id of ['publishCorrection','previewCorrection','withdrawCorrection'])$(id).disabled=busy||!loaded||!api.state.admin||!navigator.onLine;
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
      identity=next;++editorRun;++reportsRun;loaded=false;dirty=false;q=null;published=null;
      completed=false;reportCursor=null;$('reportsStatus').textContent='';$('moreReports').hidden=true;
      $('reportsList').replaceChildren();$('correctionHistory').replaceChildren();$('correctionForm').reset();$('correctionPreview').replaceChildren();$('editor').hidden=true;
      if(next){search();loadReports();const params=new URLSearchParams(location.search);const selected=api.questions.get(C.key(params.get('subject'),params.get('question')));if(selected)selectQuestion(selected);}
    }
    controls();
  }
  $('adminLogin').onclick=async()=>{try{await api.login();}catch(e){$('adminAccount').textContent=api.errorMessage(e);}};
  $('adminLogout').onclick=async()=>{if(dirty&&!confirm('저장하지 않은 편집 내용을 닫고 로그아웃할까요?'))return;await api.auth.signOut();};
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
  async function selectQuestion(item, force=false){
    if(busy)return;
    if(dirty&&!force&&!confirm('저장하지 않은 편집 내용을 닫고 문항을 바꿀까요?'))return;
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
      $('withdrawCorrection').hidden=!published?.enabled;$('editorStatus').textContent='';controls();
    }catch(e){if(run===editorRun){$('editorStatus').textContent=api.errorMessage(e);controls();}}
  }
  function draft(){return C.normalize({explanation:$('editExplanation').value,reason:$('editReason').value,references:$('editReferences').value.split('\n'),answerMode:document.querySelector('[name=answerMode]:checked').value,answers:[...$('editAnswers').querySelectorAll('input:checked')].map(i=>Number(i.value))},q.choices.length);}
  function preview(){
    const d=draft(),box=$('correctionPreview');box.hidden=false;box.replaceChildren(node('strong','관리자 정정 해설'),node('p',`정답: ${(d.answerMode==='replace'?d.answers:q.answer).join(', ')||'미지정'}`),node('p',d.reason),node('p',d.explanation));
    for(const url of d.references){const p=node('p'),a=node('a',url);a.href=url;a.target='_blank';a.rel='noopener noreferrer';p.append(a);box.append(p);}return d;
  }
  $('previewCorrection').onclick=()=>{try{preview();$('editorStatus').textContent='미리보기입니다. 아직 게시하지 않았습니다.';}catch(e){$('editorStatus').textContent=e.message;}};
  $('correctionForm').oninput=()=>{dirty=true;$('correctionPreview').hidden=true;controls();};
  $('correctionForm').onsubmit=async e=>{e.preventDefault();if(busy||!loaded)return;const run=editorRun,item=q;try{const d=preview();busy=true;controls();$('editorStatus').textContent='게시 중…';await api.saveCorrection(item,d,revision);if(run!==editorRun||!api.state.admin)return;dirty=false;busy=false;await selectQuestion(item,true);$('editorStatus').textContent='정정 내용을 게시했습니다. 연결된 기기에 자동으로 반영됩니다.';}catch(error){if(run===editorRun)$('editorStatus').textContent=api.errorMessage(error);}finally{busy=false;controls();}};
  $('withdrawCorrection').onclick=async()=>{if(!published||busy)return;if(!confirm('게시를 중단하면 앱 기본 해설·정답으로 돌아갑니다. 정정 이력은 보관됩니다. 중단할까요?'))return;const run=editorRun,item=q;busy=true;controls();try{await api.saveCorrection(item,{...published,answerMode:'keep',answers:[],reason:'게시 중단: '+published.reason.slice(0,990)},revision,false);if(run!==editorRun||!api.state.admin)return;dirty=false;busy=false;await selectQuestion(item,true);$('editorStatus').textContent='게시를 중단했습니다. 기본 문항으로 돌아갔습니다.';}catch(e){if(run===editorRun)$('editorStatus').textContent=api.errorMessage(e);}finally{busy=false;controls();}};
  $('reloadCorrection').onclick=()=>{if(q)selectQuestion(q);};
  $('loadHistory').onclick=async()=>{
    if(!q)return;const id=C.key(q.sid,q.no),run=editorRun;
    try{const snapshot=await api.db.collection(`corrections/${id}/history`).orderBy('updatedAt','desc').limit(20).get({source:'server'});if(run!==editorRun||!api.state.admin)return;
      $('correctionHistory').replaceChildren(...snapshot.docs.map(doc=>{const h=doc.data(),d=h.correction,box=node('div'),b=node('button',`${d.revision}판 · ${d.enabled?'게시':'중단'} · ${date(h.updatedAt)} · 편집기에 불러오기`);b.type='button';b.onclick=()=>{if(dirty&&!confirm('현재 편집 내용을 이 이력으로 바꿀까요?'))return;fill(d);dirty=true;$('editorStatus').textContent=`${d.revision}판을 불러왔습니다. 검토 후 게시하면 새 이력으로 저장됩니다.`;};box.append(b,node('p',d.reason));return box;}));
      if(snapshot.empty)$('correctionHistory').textContent='정정 이력이 없습니다.';
    }catch(e){$('editorStatus').textContent=api.errorMessage(e);}
  };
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
    b.type='button';b.disabled=!item;b.onclick=()=>selectQuestion(item);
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
  window.addEventListener('beforeunload',e=>{if(dirty||unsaved()||saving()){e.preventDefault();e.returnValue='';}});
  api.ready.then(authState);authState();
})();
