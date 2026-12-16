(() => {
  'use strict';
  const api=window.SCHContent, C=window.SCHContentCore;
  const dialog=document.createElement('dialog'); dialog.className='content-dialog'; dialog.setAttribute('aria-labelledby','reportTitle');
  // This static template never includes user-provided content.
  dialog.id='reportDialog';
  dialog.innerHTML=`<form id="reportForm">
    <div class="content-dialog-head"><h2 id="reportTitle">문제 오류 제보</h2><button type="button" id="reportClose" class="ghost" aria-label="제보 창 닫기">닫기</button></div>
    <div class="report-fields">
      <p id="reportQuestion"></p>
      <label>제보 항목<select id="reportCategory" required></select></label>
      <label>제보 내용<textarea id="reportMessage" rows="5" maxlength="4000" required placeholder="잘못된 부분과 수정 의견을 적어 주세요." aria-describedby="reportStatus"></textarea></label>
      <p class="section-help">본인과 관리자만 볼 수 있습니다. 개인정보는 적지 마세요. 첫 제보에 1크레딧이 적립되며, 다시 보내면 이전 제보와 답변이 대체됩니다.</p>
      <p id="reportPrevious" class="report-previous" hidden></p>
    </div>
    <div class="content-buttons"><p id="reportStatus" role="status" aria-live="polite"></p><button type="button" id="reportLogin">Google로 로그인</button><button type="submit" id="reportSend">제보 보내기</button></div>
  </form>`;
  document.body.append(dialog);
  const $=id=>dialog.querySelector('#'+id);
  C.categories.forEach(text=>{const o=new Option(text,text);$('reportCategory').add(o);});
  let current, busy=false, opener, session=0, owner=api.state.user?.uid || 'guest';
  const draftKey=()=>`sch.report.draft.${api.state.user?.uid || 'guest'}.${C.key(current.sid,current.no)}`;
  function saveDraft(){if(current)try{localStorage.setItem(draftKey(),JSON.stringify({category:$('reportCategory').value,message:$('reportMessage').value}));}catch{}}
  let cooldown=0,countdown;
  function buttons(){
    clearTimeout(countdown);
    const remain=Math.max(0,Math.ceil((cooldown-Date.now())/1000));
    $('reportLogin').hidden=!!api.state.user;
    $('reportSend').disabled=busy||!!remain||!api.state.user||!navigator.onLine;
    $('reportSend').textContent=busy?'처리 중…':remain?remain+'초 후 전송':'제보 보내기';
    $('reportLogin').disabled=busy;$('reportMessage').readOnly=busy;$('reportCategory').disabled=busy;
    if(remain&&dialog.open)countdown=setTimeout(buttons,300);
  }
  function fit(){
    if(!dialog.open)return;
    const viewport=window.visualViewport;
    dialog.style.setProperty('--available-h',(viewport?.height||innerHeight)+'px');
    dialog.style.setProperty('--available-top',(viewport?.offsetTop||0)+'px');
    const input=$('reportMessage');
    if(document.activeElement===input){
      const panel=input.closest('.report-fields'),r=input.getBoundingClientRect(),v=panel.getBoundingClientRect();
      if(r.bottom>v.bottom||r.top<v.top)panel.scrollTop+=r.top-v.top-4;
    }
  }
  window.visualViewport?.addEventListener('resize',fit);
  window.visualViewport?.addEventListener('scroll',fit);
  window.addEventListener('resize',fit);
  function previous(){
    $('reportPrevious').hidden=true;
    $('reportPrevious').textContent='';
    if(!current || !api.state.user || !api.db || !dialog.open)return;
    // Reuse the signed-in account's inbox instead of issuing a second query.
    const report=window.SCHReport.find?.(current);
    if(!report)return;
    $('reportPrevious').hidden=false;
    $('reportPrevious').textContent=`이전 제보: ${C.statuses[report.status] || report.status}${report.moderatorNote ? '\n관리자 답변: '+report.moderatorNote : ''}`;
  }
  window.addEventListener('sch:report-inbox',previous);
  window.SCHReport={open(q,trigger){
    ++session;current=q;opener=trigger;busy=false;
    $('reportQuestion').textContent=`${window.SCHSubjects.number(q)}번 · ${q.source}`;
    let draft={};try{draft=JSON.parse(localStorage.getItem(draftKey()))||{};}catch{}
    $('reportCategory').value=C.categories.includes(draft.category)?draft.category:'해설';$('reportMessage').value=draft.message||'';
    $('reportStatus').textContent=!navigator.onLine?'오프라인입니다. 작성 내용은 이 기기에 임시 보관됩니다.':api.state.user?'':'제보를 보내려면 Google 계정으로 로그인해 주세요.';
    dialog.showModal();buttons();fit();previous();
    dialog.querySelector('.report-fields').scrollTop=0;
    if(!matchMedia('(pointer: coarse)').matches)$('reportMessage').focus({preventScroll:true});
  }};
  $('reportClose').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{clearTimeout(countdown);saveDraft();++session;opener?.focus({preventScroll:true});});
  $('reportMessage').addEventListener('input',saveDraft);$('reportCategory').addEventListener('change',saveDraft);
  $('reportLogin').onclick=async()=>{busy=true;buttons();try{await api.login();saveDraft();$('reportStatus').textContent='로그인됐습니다. 내용을 확인하고 제보 보내기를 눌러 주세요.';}catch(e){$('reportStatus').textContent=api.errorMessage(e);}finally{busy=false;buttons();}};
  $('reportForm').onsubmit=async event=>{
    event.preventDefault();if(busy)return;busy=true;buttons();saveDraft();$('reportStatus').textContent='서버에 제출 중…';const sentSession=session,sentKey=draftKey();
    try{
      await api.submitReport(current,$('reportCategory').value,$('reportMessage').value);
      try{localStorage.removeItem(sentKey);}catch{}
      if(owner===api.state.user?.uid&&sentKey===draftKey())cooldown=Date.now()+10000;
      if(sentSession!==session)return;
      $('reportMessage').value='';
      $('reportStatus').textContent='제보를 접수했습니다. 내 계정 → 내 제보에서 확인하세요.';
      previous();
    }
    catch(e){
      if(sentSession!==session)return;
      if(e.retryAfter)cooldown=Date.now()+e.retryAfter;
      if(e.code==='resource-exhausted')window.dispatchEvent(new Event('sch:quota'));
      const message=e.code==='permission-denied'?'제보가 접수되지 않았습니다. 로그인 상태와 10초 전송 간격을 확인해 주세요.':api.errorMessage(e);
      $('reportStatus').textContent=message+' 작성 내용은 유지됩니다.';
    }finally{if(sentSession===session){busy=false;buttons();}}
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
    if(owner!==next)cooldown=0;
    owner=next;buttons();previous();
  });
  window.addEventListener('online',()=>{buttons();if(dialog.open)$('reportStatus').textContent='연결되었습니다. 작성 내용을 확인하고 전송해 주세요.';});window.addEventListener('offline',()=>{buttons();if(dialog.open)$('reportStatus').textContent='오프라인입니다. 아직 서버에 제출되지 않았습니다.';});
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
  window.SCHReport.find=q=>uid&&uid===api.state.user?.uid&&reports?.find(r=>r.sid===q.sid&&String(r.no)===String(q.no));
  const updated=r=>r.updatedAt?.toMillis?.() || 0;
  function seen(r) {
    try {return Number(localStorage.getItem('sch.seen.'+uid+'.'+C.key(r.sid,r.no)) || '0') >= updated(r);}
    catch {return false;}
  }
  function badge(){
    const n=reports?.filter(r=>r.moderatorNote && !seen(r)).length || 0;
    const count=$('reportUnread')||$('accountBadge');
    count.hidden=!n;
    count.textContent=n?String(n):'';
    window.dispatchEvent(new Event('sch:report-badge'));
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
    window.dispatchEvent(new Event('sch:report-inbox'));
  }
  function subscribe(force=false){
    const user=api.state.user, next=user?.uid || '';
    if(!force && uid===next)return;
    const run=++generation;
    stop?.();stop=null;
    uid=next;reports=null;failed=false;
    $('accountOwner').textContent=user?(user.displayName || user.email || 'Google 계정'):'이 기기의 학습 기록';
    $('accountOwner').hidden=!!user;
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
