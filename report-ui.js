(() => {
  'use strict';
  const api=window.SCHContent, C=window.SCHContentCore;
  const dialog=document.createElement('dialog'); dialog.className='content-dialog'; dialog.setAttribute('aria-labelledby','reportTitle');
  // This static template never includes user-provided content.
  dialog.innerHTML=`<form id="reportForm"><div class="content-dialog-head"><h2 id="reportTitle">문제 오류 제보</h2><button type="button" id="reportClose" class="ghost" aria-label="제보 창 닫기">닫기</button></div><p id="reportQuestion"></p><p class="section-help">제보와 계정 ID는 본인과 관리자만 봅니다. 첫 제보 시 문항당 1크레딧이 쌓입니다. 다시 보내면 이전 제보와 답변이 대체됩니다. 개인 정보는 적지 마세요.</p><label>어떤 부분이 이상한가요?<select id="reportCategory" required></select></label><label>제보 내용<textarea id="reportMessage" rows="5" maxlength="4000" required placeholder="잘못된 부분과 수정 의견을 적어 주세요."></textarea></label><p id="reportPrevious" class="report-previous" hidden></p><p id="reportStatus" role="status" aria-live="polite"></p><div class="content-buttons"><button type="button" id="reportLogin">Google로 로그인</button><button type="submit" id="reportSend">제보 보내기</button></div></form>`;
  document.body.append(dialog);
  const $=id=>dialog.querySelector('#'+id);
  C.categories.forEach(text=>{const o=new Option(text,text);$('reportCategory').add(o);});
  let current, busy=false, opener, run=0, session=0, owner=api.state.user?.uid || 'guest';
  const draftKey=()=>`sch.report.draft.${api.state.user?.uid || 'guest'}.${C.key(current.sid,current.no)}`;
  function saveDraft(){if(current)try{localStorage.setItem(draftKey(),JSON.stringify({category:$('reportCategory').value,message:$('reportMessage').value}));}catch{}}
  function buttons(){ $('reportLogin').hidden=!!api.state.user; $('reportSend').disabled=busy||!api.state.user||!navigator.onLine; $('reportLogin').disabled=busy; $('reportMessage').disabled=busy; $('reportCategory').disabled=busy; }
  async function previous(){
    const generation=++run;
    $('reportPrevious').hidden=true;
    $('reportPrevious').textContent='';
    if(!current || !api.state.user || !api.db || !dialog.open)return;
    const uid=api.state.user.uid;
    try{
      const snapshot=await api.db.collection('reports').where('uid','==',uid).where('sid','==',current.sid).where('no','==',String(current.no)).limit(1).get({source:'server'});
      if(generation!==run || !dialog.open || api.state.user?.uid!==uid)return;
      if(snapshot.empty)return;
      const report=snapshot.docs[0].data(); $('reportPrevious').hidden=false;
      $('reportPrevious').textContent=`이전 제보: ${C.statuses[report.status] || report.status}${report.moderatorNote ? '\n관리자 답변: '+report.moderatorNote : ''}`;
    }catch{ /* A new/offline report needs no previous report to be submitted. */ }
  }
  window.SCHReport={open(q,trigger){
    ++session;current=q;opener=trigger;busy=false;
    $('reportQuestion').textContent=`${window.SCHSubjects.number(q)}번 · ${q.source}`;
    let draft={};try{draft=JSON.parse(localStorage.getItem(draftKey()))||{};}catch{}
    $('reportCategory').value=C.categories.includes(draft.category)?draft.category:'해설';$('reportMessage').value=draft.message||'';
    $('reportStatus').textContent=!navigator.onLine?'오프라인입니다. 작성 내용은 이 기기에 임시 보관됩니다.':api.state.user?'':'제보를 보내려면 Google 계정으로 로그인해 주세요.';
    buttons();dialog.showModal();previous();$('reportMessage').focus();
  }};
  $('reportClose').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{saveDraft();++run;++session;opener?.focus();});
  $('reportMessage').addEventListener('input',saveDraft);$('reportCategory').addEventListener('change',saveDraft);
  $('reportLogin').onclick=async()=>{busy=true;buttons();try{await api.login();saveDraft();$('reportStatus').textContent='로그인됐습니다. 내용을 확인하고 제보 보내기를 눌러 주세요.';}catch(e){$('reportStatus').textContent=api.errorMessage(e);}finally{busy=false;buttons();}};
  $('reportForm').onsubmit=async event=>{
    event.preventDefault();if(busy)return;busy=true;buttons();saveDraft();$('reportStatus').textContent='서버에 제출 중…';const sentSession=session,sentKey=draftKey();
    try{
      await api.submitReport(current,$('reportCategory').value,$('reportMessage').value);
      localStorage.removeItem(sentKey);
      if(sentSession!==session)return;
      $('reportMessage').value='';
      $('reportStatus').textContent='제보를 접수했습니다. 문항당 1크레딧이 적립됩니다. 설정 → 내 계정에서 크레딧과 답변을 확인하세요.';
      await previous();
    }
    catch(e){if(sentSession===session)$('reportStatus').textContent=api.errorMessage(e);}finally{if(sentSession===session){busy=false;buttons();}}
  };
  window.addEventListener('sch:content-state',()=>{
    const next=api.state.user?.uid || 'guest';
    if(owner==='guest' && next!=='guest' && dialog.open){saveDraft();try{localStorage.removeItem(`sch.report.draft.guest.${C.key(current.sid,current.no)}`);}catch{}}
    if(owner!==next && owner!=='guest' && current){
      ++session;busy=false;
      try{localStorage.setItem(`sch.report.draft.${owner}.${C.key(current.sid,current.no)}`,JSON.stringify({category:$('reportCategory').value,message:$('reportMessage').value}));}catch{}
      let draft={};try{draft=JSON.parse(localStorage.getItem(draftKey()))||{};}catch{}
      $('reportMessage').value=draft.message||'';$('reportCategory').value=C.categories.includes(draft.category)?draft.category:'해설';
      $('reportStatus').textContent='로그인 계정이 변경되었습니다. 제보 내용을 다시 확인해 주세요.';
    }
    owner=next;buttons();previous();
  });
  window.addEventListener('online',buttons);window.addEventListener('offline',()=>{buttons();if(dialog.open)$('reportStatus').textContent='오프라인입니다. 아직 서버에 제출되지 않았습니다.';});
})();

// A report has one stable key per account and question. Never award credits
// for a local draft, a pending write, or an update to an existing report.
(() => {
  'use strict';
  const api=window.SCHContent, C=window.SCHContentCore, $=id=>document.getElementById(id);
  const inbox=$('accountReports'), account=$('accountDialog');
  // During a service worker upgrade the previous HTML can still be open.
  if(!account || !inbox)return;
  const node=(tag,text,cls)=>{
    const e=document.createElement(tag);
    if(cls)e.className=cls;
    if(text!=null)e.textContent=text;
    return e;
  };
  let stop, uid, generation=0, reports=null, failed=false;
  const updated=r=>r.updatedAt?.toMillis?.() || 0;
  function seen(r) {
    try {return Number(localStorage.getItem('sch.seen.'+uid+'.'+C.key(r.sid,r.no)) || '0') >= updated(r);}
    catch {return false;}
  }
  function badge(){
    const n=reports?.filter(r=>r.moderatorNote && !seen(r)).length || 0;
    $('accountBadge').hidden=!n;
    $('accountBadge').textContent=n?'새 답변 '+n:'';
    $('toggleSettings').classList.toggle('has-replies',!!n);
    if(n)$('toggleSettings').title='내 계정에 새 답변 '+n+'건';
    else $('toggleSettings').removeAttribute('title');
  }
  function row(r) {
    const q=api.questions.get(C.key(r.sid,r.no)), box=node('details',null,'inbox-item');
    const summary=node('summary'), date=r.updatedAt?.toDate?.().toLocaleDateString('ko-KR') || '';
    const state=node('span',C.statuses[r.status],'inbox-state');
    if(r.moderatorNote)state.classList.add('answered');
    const name=node('strong',window.SCHSubjects.number(q)+'번 · '+q.source);
    summary.append(state,name,node('small',r.category+' · '+date));
    box.append(summary);
    if(r.moderatorNote){
      const reply=node('section',null,'inbox-reply');
      reply.append(node('strong','관리자 답변'),node('p',r.moderatorNote));
      box.append(reply);
      if(!seen(r))box.classList.add('unread');
      const owner=uid;
      box.addEventListener('toggle',()=>{
        if(!box.open||owner!==uid||!box.isConnected||!account.open)return;
        try {localStorage.setItem('sch.seen.'+owner+'.'+C.key(r.sid,r.no),String(updated(r)));} catch {}
        box.classList.remove('unread');
        badge();
      });
    }
    const link=node('a','해당 문제 열기');
    link.href='index.html?'+new URLSearchParams({subject:q.sid,question:q.no});
    box.append(node('strong','보낸 제보'),node('p',r.message),link);
    return box;
  }
  function status(){
    $('accountLogin').hidden=!!uid;
    $('accountRetry').hidden=!uid || !failed || !navigator.onLine;
    let text;
    if(!uid)text='로그인하면 제보 내역과 크레딧을 확인할 수 있습니다.';
    else if(!navigator.onLine)text=reports?'오프라인입니다. 마지막으로 확인한 내역입니다.':'온라인에서 제보 내역을 확인할 수 있습니다.';
    else if(failed)text='제보 내역을 불러오지 못했습니다.';
    else if(!reports)text='제보 내역을 불러오는 중입니다.';
    else if(!reports.length)text='아직 접수된 제보가 없습니다.';
    else text='제보 '+reports.length+'건 · 답변 '+reports.filter(r=>r.moderatorNote).length+'건';
    $('accountStatus').textContent=text;
  }
  function draw(){
    status();badge();
    $('accountCredit').textContent='—';
    window.SCHDiscussion?.credits(uid,reports?.map(r=>C.key(r.sid,r.no))||null);
    inbox.replaceChildren(...(reports || []).map(row));
  }
  function subscribe(force=false){
    const user=api.state.user, next=user?.uid || '';
    if(!force && uid===next)return;
    const run=++generation;
    stop?.();stop=null;
    uid=next;reports=null;failed=false;
    $('accountOwner').textContent=user?(user.displayName || user.email || 'Google 계정'):'이 기기의 학습 기록';
    $('accountInfo').hidden=!uid;
    $('accountInfo').open=false;
    $('accountUid').textContent=uid;
    draw();
    if(!uid||!api.db)return;
    stop=api.db.collection('reports').where('uid','==',uid)
      .onSnapshot({includeMetadataChanges:true},snapshot=>{
        if(run!==generation || snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites)return;
        const unique=new Map();
        for(const doc of snapshot.docs){
          const r=doc.data(), key=C.key(r.sid,r.no);
          if(r.uid===uid && doc.id===uid+'~'+key && api.questions.has(key))unique.set(key,r);
        }
        const rows=[...unique.values()].sort((a,b)=>updated(b)-updated(a));
        if(reports && rows.length===reports.length && rows.every((r,i)=>r.sid===reports[i].sid && r.no===reports[i].no && updated(r)===updated(reports[i])))return;
        reports=rows;draw();
      },()=>{
        if(run!==generation)return;
        failed=true;reports=null;draw();
      });
  }
  $('accountLogin').onclick=async()=>{
    $('accountLogin').disabled=true;
    try {await api.login();}catch(e){$('accountStatus').textContent=api.errorMessage(e);}
    finally {$('accountLogin').disabled=false;}
  };
  $('accountRetry').onclick=()=>subscribe(true);
  window.addEventListener('sch:content-state',()=>subscribe());
  window.addEventListener('online',()=>failed?subscribe(true):status());
  window.addEventListener('offline',status);
  subscribe();
})();
