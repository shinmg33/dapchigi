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
      <p id="reportIdentity" role="status"></p>
      <fieldset id="reportCategory">
        <legend>어떤 문제가 있나요?</legend>
        <label><input type="radio" name="reportKind" value="copy" required aria-labelledby="reportCopyTitle" aria-describedby="reportCopyHint">
          <span><strong id="reportCopyTitle">원문을 옮기는 과정에서 오류가 생겼어요</strong><small id="reportCopyHint">표나 내용이 잘렸거나 선택지·정답이 원문과 달라요.</small></span>
        </label>
        <label><input type="radio" name="reportKind" value="source" aria-labelledby="reportSourceTitle" aria-describedby="reportSourceHint">
          <span><strong id="reportSourceTitle">원문 자체에 문제가 있어요</strong><small id="reportSourceHint">원문 해설이 부실하거나 원래 정답이 잘못됐어요.</small></span>
        </label>
        <label><input type="radio" name="reportKind" value="other" aria-labelledby="reportOtherTitle" aria-describedby="reportOtherHint" aria-controls="reportDetails">
          <span><strong id="reportOtherTitle">기타</strong><small id="reportOtherHint">직접 적거나 마침표(.) 하나로 검토를 요청하세요.</small></span>
        </label>
      </fieldset>
      <label id="reportDetails" hidden>제보 내용<textarea id="reportMessage" rows="4" maxlength="4000" disabled placeholder="어디가 이상했나요? 마침표(.) 하나만 보내도 문항 전체를 검토해요." aria-describedby="reportHelp reportStatus"></textarea></label>
      <p id="reportHelp">계정 식별 정보를 제외하고 AI가 제보와 문항을 검토할 수 있어요. 개인정보는 적지 마세요.</p>
      <p class="report-credit-help">문항당 첫 제보에 1크레딧이 쌓여요. 다시 보내면 이전 제보와 답변이 대체돼요.</p>
      <p id="reportPrevious" class="report-previous" hidden></p>
    </div>
    <div class="content-buttons"><p id="reportStatus" role="status" aria-live="polite"></p><button type="button" id="reportLogin">Google로 로그인</button><button type="button" id="reportChooseName" hidden>닉네임 만들기</button><button type="submit" id="reportSend" aria-describedby="reportIdentity">제보 보내기</button></div>
  </form>`;
  document.body.append(dialog);
  const $=id=>dialog.querySelector('#'+id);
  const kinds={
    copy:{category:'문제·선지',message:'[원문 대조] 앱에 옮긴 내용이 원문과 달라요.'},
    source:{category:'해설',message:'[원문 검토] 원문 자체의 정답이나 해설을 검토해 주세요.'},
    other:{category:'기타'}
  };
  const choices=$('reportForm').elements.reportKind, input=$('reportMessage');
  let current, busy=false, opener, session=0, owner=api.state.user?.uid || 'guest';
  const draftKey=(account=owner)=>`sch.report.draft.${account}.${C.key(current.sid,current.no)}`;
  function saveDraft(){
    if(!current||!choices.value)return;
    try{localStorage.setItem(draftKey(),JSON.stringify({kind:choices.value,category:kinds[choices.value].category,message:input.value}));}catch{}
  }
  function restoreDraft(){
    let draft;
    try{draft=JSON.parse(localStorage.getItem(draftKey()));}catch{}
    input.value=typeof draft?.message==='string'?draft.message:'';
    // Earlier versions stored free text for every category. Keep it editable.
    const kind=Object.hasOwn(kinds,draft?.kind)?draft.kind:input.value?'other':'';
    for(const choice of choices)choice.checked=choice.value===kind;
  }
  let cooldown=0,countdown;
  const profile=()=>window.SCHDiscussion?.reportProfile?.(api.state.user?.uid);
  function buttons(){
    clearTimeout(countdown);
    const remain=Math.max(0,Math.ceil((cooldown-Date.now())/1000));
    $('reportLogin').hidden=!!api.state.user;
    const member=profile(), name=member?.name;
    const identity=!api.state.user?'제보가 반영되면 해설 끝에 닉네임이 공개돼요.':
      member?.failed?'닉네임을 확인하지 못했어요. 다시 로그인해 주세요.':
      !member?.ready?'닉네임을 확인하고 있어요.':
      name?'반영되면 해설 끝에 “'+name+'님의 제보로 수정된 페이지입니다.”라고 공개돼요.':
      '제보하려면 먼저 닉네임을 정해 주세요. 제보가 반영되면 해설 끝에 닉네임이 공개돼요.';
    if($('reportIdentity').textContent!==identity)$('reportIdentity').textContent=identity;
    $('reportChooseName').hidden=!member?.ready||!!name;
    $('reportChooseName').disabled=busy||!navigator.onLine;
    $('reportSend').hidden=!$('reportChooseName').hidden;
    const other=choices.value==='other';
    $('reportDetails').hidden=!other;input.disabled=!other;input.required=other;
    $('reportSend').disabled=busy||!!remain||!name||!api.state.user||!navigator.onLine||!choices.value||(other&&!input.value.trim());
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
    $('reportPrevious').textContent=`이전 제보 · ${window.SCHReport.label(report)}${report.moderatorNote ? '\n답변 · '+report.moderatorNote : ''}`;
  }
  window.addEventListener('sch:report-inbox',previous);
  window.addEventListener('sch:report-profile',buttons);
  $('reportChooseName').onclick=()=>{saveDraft();window.SCHDiscussion?.askName();};
  window.SCHReport={open(q,trigger){
    ++session;current=q;opener=trigger;busy=false;
    $('reportQuestion').textContent=`${window.SCHSubjects.number(q)}번 · ${q.source}`;
    restoreDraft();
    $('reportStatus').textContent=!navigator.onLine?'오프라인입니다. 작성 내용은 이 기기에 임시 보관됩니다.':api.state.user?'':'제보를 보내려면 Google 계정으로 로그인해 주세요.';
    dialog.showModal();buttons();fit();previous();
    dialog.querySelector('.report-fields').scrollTop=0;
    if(!matchMedia('(pointer: coarse)').matches)(dialog.querySelector('input:checked')||choices[0]).focus({preventScroll:true});
  }};
  $('reportClose').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{clearTimeout(countdown);++session;opener?.focus({preventScroll:true});});
  input.addEventListener('input',()=>{saveDraft();buttons();});
  $('reportCategory').addEventListener('change',()=>{
    saveDraft();buttons();
    if(!input.disabled)input.scrollIntoView({block:'nearest'});
  });
  $('reportLogin').onclick=async()=>{busy=true;buttons();try{await api.login();saveDraft();$('reportStatus').textContent='로그인됐습니다. 내용을 확인하고 제보 보내기를 눌러 주세요.';}catch(e){$('reportStatus').textContent=api.errorMessage(e);}finally{busy=false;buttons();}};
  $('reportForm').onsubmit=async event=>{
    event.preventDefault();if($('reportSend').disabled||!profile()?.name)return;
    const kind=kinds[choices.value], text=input.value;
    busy=true;buttons();saveDraft();$('reportStatus').textContent='서버에 제출 중…';const sentSession=session,sentKey=draftKey();
    let sentDraft;
    try{sentDraft=localStorage.getItem(sentKey);}catch{}
    try{
      await api.submitReport(current,kind.category,kind.message||text);
      try{
        if(sentDraft&&sentDraft===localStorage.getItem(sentKey)){
          if(kind.message&&text)localStorage.setItem(sentKey,JSON.stringify({kind:'other',category:'기타',message:text}));
          else localStorage.removeItem(sentKey);
        }
      }catch{}
      if(owner===api.state.user?.uid&&sentKey===draftKey())cooldown=Date.now()+10000;
      if(sentSession!==session)return;
      if(kind.message)for(const choice of choices)choice.checked=false;
      else input.value='';
      $('reportStatus').textContent='제보를 접수했습니다. 창을 닫으면 상단에서 진행 상황을 볼 수 있어요.';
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
    if(owner!==next){
      ++session;busy=false;cooldown=0;
      let keepGuest=owner==='guest' && dialog.open && !!choices.value;
      if(keepGuest)try{
        const guest=draftKey(), member=draftKey(next), data=localStorage.getItem(guest);
        if(localStorage.getItem(member))keepGuest=false;
        else if(data){localStorage.setItem(member,data);localStorage.removeItem(guest);}
      }catch{}
      owner=next;
      if(current&&!keepGuest)restoreDraft();
      if(dialog.open)$('reportStatus').textContent='로그인 계정이 변경되었습니다. 제보 내용을 다시 확인해 주세요.';
    }
    buttons();previous();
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
  let stop, uid, generation=0, reports=null, failed=false, stale=false;
  const key=r=>C.key(r.sid,r.no);
  const questionUrl=r=>'index.html?'+new URLSearchParams({subject:r.sid,question:r.no});
  const millis=value=>value?.toMillis?.() || 0;
  const updated=r=>millis(r.updatedAt);
  const received=r=>millis(r.lastSubmittedAt);
  function proposalFor(r){
    if(r?.status!=='reviewing'||r.automation?.phase!=='approval'||r.moderatorNote!=='')return null;
    const p=r.proposal;
    const answers=v=>Array.isArray(v)&&v.every(n=>Number.isInteger(n)&&n>0&&n<=20);
    if(!p||typeof p.id!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(p.id)
        ||typeof p.before!=='string'||typeof p.explanation!=='string'||!p.explanation.trim()
        ||typeof p.reason!=='string'||!p.reason.trim()||!answers(p.answers)||!answers(p.beforeAnswers)
        ||!Array.isArray(p.references)||p.references.length>5||!p.references.every(url=>typeof url==='string'&&C.reference(url)))return null;
    return p;
  }
  const waitingForVote=r=>proposalFor(r)&&!('vote' in r);
  // A result is never inferred from a local vote. Only the worker can publish it.
  async function submitVote(r,vote){
    const owner=uid, run=generation, proposal=proposalFor(r);
    const signedIn=()=>owner&&owner===uid&&run===generation&&api.auth?.currentUser?.uid===owner&&api.state.user?.uid===owner;
    if(!signedIn()||r.uid!==owner||!proposal||'vote' in r||!['O','X'].includes(vote))throw Error('제보를 다시 확인해 주세요.');
    const ref=api.db.doc('reports/'+owner+'~'+key(r));
    await api.db.runTransaction(async tx=>{
      const doc=await tx.get(ref), latest=doc.data();
      if(!signedIn()||!doc.exists||latest.uid!==owner||key(latest)!==key(r)||
          !latest.lastSubmittedAt?.isEqual(r.lastSubmittedAt)||!waitingForVote(latest)||
          latest.proposal.id!==proposal.id){
        throw Error('이미 응답했거나 수정안이 바뀌었어요. 최신 상태를 확인해 주세요.');
      }
      const stamp=firebase.firestore.FieldValue.serverTimestamp();
      tx.update(ref,{vote,voteId:proposal.id,votedAt:stamp,updatedAt:stamp});
    });
  }
  // Restrict phase labels to compatible, server-authored states. A resubmitted
  // or manually resolved report must never show an old or implied AI action.
  function step(r) {
    const phase=r.automation?.phase;
    if(r.status==='resolved')return phase==='applied'?'applied':'resolved';
    if(r.status==='dismissed')return 'dismissed';
    if(r.status==='reviewing'){
      if(proposalFor(r)){
        if(!('vote' in r))return 'approval';
        if(r.voteId===r.proposal.id&&r.vote==='O')return 'agreed';
        if(r.voteId===r.proposal.id&&r.vote==='X')return 'held';
      }
      return ['review','write','decision','retry'].includes(phase)?phase:'reviewing';
    }
    return 'open';
  }
  const steps={
    open:['접수 완료','제보를 받았어요','검토가 시작되면 여기서 알려드릴게요.','chat'],
    review:['AI 검토 중','AI가 문항을 검토하고 있어요','문제와 보기, 정답, 해설을 대조하고 있어요.','search'],
    write:['수정안 작성 중','AI가 수정안을 작성하고 있어요','변경할 내용과 답변을 정리하고 있어요.','pen'],
    approval:['수정안 도착','수정안에 만족하시나요?','수정 전후를 확인하고 전체 반영 여부를 선택해 주세요.','review'],
    agreed:['반영 대기','반영 동의를 받았어요','검증을 거쳐 실제로 반영되면 알려드릴게요.','refresh'],
    held:['보류 전달 중','보류 요청을 받았어요','문항을 바꾸지 않고 관리자 확인을 기다려요.','user'],
    reviewing:['검토 중','제보를 검토하고 있어요','검토가 끝나면 답변을 알려드릴게요.','search'],
    decision:['관리자 확인 중','관리자가 확인할 차례예요','추가 판단이 필요해 관리자에게 전달했어요.','user'],
    retry:['검토 대기','잠시 검토를 기다리고 있어요','제보는 접수돼 있어요. 다시 보낼 필요가 없어요.','refresh'],
    applied:['문항 반영 완료','문항에 반영했어요','해당 문제에서 바뀐 내용을 확인할 수 있어요.','check'],
    resolved:['답변 도착','답변이 도착했어요','내 계정의 내 제보에서도 확인할 수 있어요.','chat'],
    dismissed:['검토 완료','검토를 마쳤어요','내 계정의 내 제보에서도 확인할 수 있어요.','chat']
  };
  window.SCHReport.label=r=>steps[step(r)][0];
  window.SCHReport.find=q=>uid&&uid===api.state.user?.uid&&reports?.find(r=>r.sid===q.sid&&String(r.no)===String(q.no));
  const readKey=r=>'sch.seen.'+uid+'.'+key(r);
  const sessionSeen=new Map();
  function seen(r) {
    if(sessionSeen.get(key(r))===updated(r))return true;
    try {return Number(localStorage.getItem(readKey(r)) || '0') >= updated(r);}
    catch {return false;}
  }
  function markRead(r) {
    if(!r?.moderatorNote || r.uid!==uid || seen(r))return;
    sessionSeen.set(key(r),updated(r));
    try {localStorage.setItem(readKey(r),String(updated(r)));} catch {}
    for(const item of inbox.children)if(item.dataset.key===key(r))item.classList.remove('unread');
    badge();
  }
  function badge(){
    const n=reports?.filter(r=>waitingForVote(r)||(r.moderatorNote && !seen(r))).length || 0;
    const count=$('reportUnread')||$('accountBadge');
    count.hidden=!n;
    count.textContent=n?String(n):'';
    window.dispatchEvent(new Event('sch:report-badge'));
  }
  // The chip is a second view of the existing private inbox. No polling,
  // speculative status changes or per-question Firestore listeners.
  function tracker(brand) {
    const icon=window.SCHUI.icon;
    const chip=node('button'), panel=node('dialog'), live=node('span',null,'report-announcement');
    chip.type='button';chip.id='reportProgress';chip.hidden=true;
    chip.setAttribute('aria-haspopup','dialog');
    chip.setAttribute('aria-controls','reportProgressDetail');
    chip.setAttribute('aria-expanded','false');
    chip.innerHTML='<span class="rp-symbol"></span><span class="rp-question"></span><strong></strong>'+
      '<span class="rp-count"></span><span class="rp-bars" aria-hidden="true"><i></i><i></i><i></i><i></i></span>';
    chip.append(icon('right'));
    panel.id='reportProgressDetail';
    panel.setAttribute('aria-labelledby','progressTitle');
    panel.innerHTML=`
      <div class="rp-container">
        <header><span class="rp-context"></span><button type="button" aria-label="진행 상황 닫기" autofocus></button></header>
        <select aria-label="다른 제보 보기" hidden></select>
        <h2 id="progressTitle" aria-live="polite"></h2><p class="rp-description"></p>
        <ol aria-label="제보 진행 단계">${['접수','검토','작성','결과'].map(label=>
          '<li><span></span><b>'+label+'</b><time></time></li>').join('')}</ol>
        <div class="rp-proposal" hidden>
          <section class="rp-before"><h3>수정 전 <span></span></h3><p></p></section>
          <section class="rp-after"><h3>수정 후 <span></span></h3><p></p></section>
          <section class="rp-why"><h3>수정 근거</h3><p></p><ul></ul></section>
          <div class="rp-decide">
            <p>등록을 선택하면 최종 검증 후 모든 사용자의 문항에 반영돼요. 관리자 검토를 요청하면 반영을 보류해요.</p>
            <p class="rp-credit" hidden></p>
            <div class="rp-votes">
              <button type="button" data-vote="O">잘 수정되었습니다. 이대로 등록합니다</button>
              <button type="button" data-vote="X">관리자의 검토가 필요합니다</button>
            </div>
            <p class="rp-vote-status" role="status"></p>
          </div>
        </div>
        <section class="rp-request"><h3>내 제보</h3><p></p></section>
        <section class="rp-answer" hidden><h3>제보 답변</h3><p></p></section>
        <footer><a>문제 보기</a><button type="button"></button></footer>
      </div>`;
    const get=selector=>panel.querySelector(selector);
    get('header button').append(icon('close'));
    live.setAttribute('role','status');live.setAttribute('aria-atomic','true');
    brand.after(chip);document.body.append(panel,live);
    const select=get('select'), action=get('footer button');
    const dateFormat=new Intl.DateTimeFormat('ko-KR',{month:'short',day:'numeric'});
    const timeFormat=new Intl.DateTimeFormat('ko-KR',{hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
    const subjectNames=new Map(SCHSubjects.subjects.map(s=>[s.id,s.title.replace(/\s*\(.*?\)\s*$/,'').trim()||s.title]));
    function name(r){
      const question=api.questions.get(key(r));
      return subjectNames.get(SCHSubjects.viewId(r.sid))+' '+SCHSubjects.number(question)+'번';
    }
    const finished=r=>r.status==='resolved'||r.status==='dismissed';
    // Older items, including unread legacy replies, stay available in 내 제보.
    const recent=r=>received(r)>0 && updated(r)>=received(r) &&
      (proposalFor(r)||Date.now()-updated(r)<86400000) && (!finished(r) || (r.moderatorNote && !seen(r)));
    const unavailable=()=>stale||failed||!navigator.onLine;
    let selected='',current=null,displayed='';
    const offered=new Set(), voting=new Map();
    const proposalKey=r=>key(r)+'~'+r.proposal.id;
    const popup=get('.rp-proposal');
    function showComparison(r){
      const p=proposalFor(r);
      const id=p?proposalKey(r):'';
      popup.hidden=!p;
      if(!p){
        displayed='';
        for(const field of popup.querySelectorAll('section p,h3 span,ul,.rp-vote-status,.rp-credit'))field.replaceChildren();
        return;
      }
      if(displayed!==id){
        if(popup.contains(document.activeElement))get('header button').focus({preventScroll:true});
        displayed=id;panel.scrollTop=0;
        const describe=nums=>'정답 '+(nums.length?nums.join(', ')+'번':'미지정');
        get('.rp-before span').textContent=describe(p.beforeAnswers);
        get('.rp-before p').textContent=p.before||'등록된 해설이 없어요.';
        get('.rp-after span').textContent=describe(p.answers);
        get('.rp-after p').textContent=p.explanation;
        get('.rp-why p').textContent=p.reason;
        get('.rp-why ul').replaceChildren(...p.references.map((url,i)=>{
          const link=node('a','근거 '+(i+1)+' · '+new URL(url).hostname);
          link.href=url;link.target='_blank';link.rel='noopener noreferrer';
          const li=node('li');li.append(link);return li;
        }));
      }
      if(waitingForVote(r))offered.add(id);
      const entry=voting.get(id);
      get('.rp-decide').hidden=!waitingForVote(r);
      const credit=get('.rp-credit');
      credit.hidden=!r.reporterName;
      credit.textContent=r.reporterName?'등록하면 해설 끝에 “'+r.reporterName+'님의 제보로 수정된 페이지입니다.”라고 공개돼요.':'';
      get('.rp-vote-status').textContent=entry?.message||'';
      for(const button of get('.rp-votes').children)button.disabled=unavailable()||!!entry?.locked||!waitingForVote(r);
    }
    for(const button of get('.rp-votes').children)button.onclick=async()=>{
      const r=current,vote=button.dataset.vote;
      if(!panel.open||!waitingForVote(r)||displayed!==proposalKey(r)||unavailable()||voting.get(displayed)?.locked)return;
      const id=displayed, attempt={locked:true,message:vote==='O'?'동의 전달 중…':'보류 전달 중…'};
      voting.set(id,attempt);
      showComparison(r);
      try{
        await submitVote(r,vote);
        attempt.message='의견을 보냈어요. 서버 확인을 기다리고 있어요.';
      }catch(error){
        attempt.locked=false;attempt.message=api.errorMessage(error);
      }
      if(voting.get(id)===attempt && current && panel.open)showComparison(current);
    };
    function open(r){
      selected=key(r);chip.setAttribute('aria-expanded','true');
      panel.showModal();panel.scrollTop=0;paint();
    }
    function offer(){
      if(!uid||!reports||document.hidden||unavailable()||panel.inert||
          document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]:not([hidden])'))return;
      const incoming=reports.filter(r=>recent(r)&&waitingForVote(r)&&!offered.has(proposalKey(r)));
      if(!incoming.length)return;
      // A batch gets one popup, with all choices still accessible through the selector.
      for(const r of incoming)offered.add(proposalKey(r));
      open(incoming[0]);
    }
    document.addEventListener('visibilitychange',offer);
    document.addEventListener('close',()=>queueMicrotask(offer),true);
    new MutationObserver(offer).observe(panel,{attributes:true,attributeFilter:['inert']});
    function paint(){
      const choices=(reports||[]).filter(recent);
      const r=choices.find(v=>key(v)===selected)||choices.find(waitingForVote)||choices[0];
      if(!r){
        if(panel.open)panel.close();
        chip.hidden=true;selected='';current=null;
        chip.setAttribute('aria-expanded','false');
        live.textContent='';
        for(const item of chip.querySelectorAll('.rp-question,strong,.rp-count'))item.textContent='';
        delete chip.dataset.phase;
        showComparison(null);
        chip.removeAttribute('aria-label');
        select.replaceChildren();get('footer a').removeAttribute('href');
        for(const item of panel.querySelectorAll('.rp-context,h2,.rp-description,.rp-request p,.rp-answer p,time'))item.textContent='';
        return;
      }
      current=r;
      const stage=step(r), [label,title,hint,glyph]=steps[stage];
      const offline=unavailable(), done=finished(r);
      const display=offline?(failed?'연결 재시도':'연결 확인 중'):label;
      const muted=offline||stage==='decision'||stage==='retry';
      chip.hidden=false;chip.dataset.phase=offline?'offline':stage;
      chip.classList.toggle('is-paused',muted);
      chip.querySelector('.rp-symbol').replaceChildren(icon(offline?'refresh':glyph));
      chip.querySelector('.rp-question').textContent=name(r);
      chip.querySelector('strong').textContent=display;
      const count=chip.querySelector('.rp-count');
      count.hidden=choices.length<2;count.textContent=count.hidden?'':'+'+(choices.length-1);
      const status=name(r)+' · '+display+(count.hidden?'':' · 총 '+choices.length+'건');
      chip.setAttribute('aria-label',status+' · 내 제보 열기');
      if(live.textContent!==status)live.textContent=panel.open?'':status;
      const tracked=stage!=='open' && (r.automation?.phase===stage||proposalFor(r));
      const when=value=>tracked && millis(value)>=received(r) && millis(value)<=updated(r) ? millis(value) : 0;
      const times=[received(r),when(r.automation?.reviewAt),when(r.automation?.writeAt),done?updated(r):0];
      const lastReview=times[2]?2:times[1]?1:0;
      const position=done||proposalFor(r)?3:stage==='open'?0:stage==='write'?2:stage==='retry'?lastReview:1;
      get('li:last-child b').textContent=proposalFor(r)?'확인':'결과';
      const bars=chip.querySelectorAll('i');
      panel.querySelectorAll('ol li').forEach((li,i)=>{
        const active=i===position && !done;
        const passed=!!times[i]&&!active;
        bars[i].className=li.className=active?(muted?'paused':'current'):passed?'passed':'later';
        if(active)li.setAttribute('aria-current','step');
        else li.removeAttribute('aria-current');
        li.querySelector('span').replaceChildren(icon(passed?'check':['chat','search','pen','check'][i]));
        const time=li.querySelector('time');
        time.textContent=times[i]?timeFormat.format(times[i]):'';
        if(times[i])time.dateTime=new Date(times[i]).toISOString();
        else time.removeAttribute('datetime');
      });
      if(!panel.open){offer();return;}
      selected=key(r);
      get('.rp-context').textContent=name(r)+' · '+r.category+' · '+dateFormat.format(received(r));
      select.hidden=choices.length<2;
      select.replaceChildren(...choices.map(v=>new Option(name(v)+' · '+window.SCHReport.label(v),key(v))));
      select.value=selected;
      get('h2').textContent=offline?'진행 상황을 확인할 수 없어요':title;
      get('.rp-description').textContent=offline?'마지막 상태는 ‘'+label+'’예요. 연결되면 다시 확인해요.':hint;
      showComparison(r);
      get('.rp-request p').textContent=/^\s*\.+\s*$/.test(r.message)?'문항 전체 검토 요청 ('+r.message.trim()+')':r.message;
      get('.rp-answer').hidden=!r.moderatorNote;
      get('.rp-answer p').textContent=r.moderatorNote||'';
      get('footer a').href=questionUrl(r);
      action.textContent=failed&&navigator.onLine?'다시 연결':done?'확인':waitingForVote(r)?'나중에':'접고 문제 풀기';
    }
    chip.onclick=()=>open(current);
    select.onchange=()=>{markRead(current);selected=select.value;paint();};
    get('header button').onclick=()=>panel.close();
    action.onclick=()=>failed&&navigator.onLine?subscribe(true):panel.close();
    panel.onclick=e=>{if(e.target===panel)panel.close();};
    panel.onclose=()=>{
      if(panel.open || !selected)return;
      markRead(current);selected='';
      chip.setAttribute('aria-expanded','false');
      paint();
      (chip.hidden?$('openAccount'):chip)?.focus({preventScroll:true});
    };
    return {paint,reset(){offered.clear();voting.clear();},open};
  }
  const brand=document.querySelector('#topbar .brand');
  const progress=brand&&window.SCHUI?tracker(brand):null;
  function row(r) {
    const q=api.questions.get(C.key(r.sid,r.no)), box=node('details',null,'inbox-item');
    const summary=node('summary'), date=r.updatedAt?.toDate?.().toLocaleDateString('ko-KR') || '';
    box.dataset.key=key(r);
    const state=node('span',window.SCHReport.label(r),'inbox-state');
    if(r.moderatorNote)state.classList.add('answered');
    const name=node('strong',window.SCHSubjects.number(q)+'번 · '+q.source);
    summary.append(state,name,node('small',r.category+' · '+date));
    box.append(summary);
    if(progress&&waitingForVote(r)){
      const inspect=node('button','수정안 확인하기');
      inspect.type='button';box.classList.add('unread');
      inspect.onclick=()=>{
        if(uid!==r.uid || !box.isConnected)return;
        account.close();progress.open(r);
      };
      box.append(inspect);
    }
    if(r.moderatorNote){
      const reply=node('section',null,'inbox-reply');
      reply.append(node('strong','제보 답변'),node('p',r.moderatorNote));
      box.append(reply);
      if(!seen(r))box.classList.add('unread');
      const owner=uid;
      box.addEventListener('toggle',()=>{
        if(!box.open||owner!==uid||!box.isConnected||!account.open)return;
        markRead(r);
        progress?.paint();
      });
    }
    const link=node('a','해당 문제 열기');
    link.href=questionUrl(q);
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
    status();badge();progress?.paint();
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
    if(uid!==next){reports=null;sessionSeen.clear();progress?.reset();}
    uid=next;failed=false;stale=true;
    $('accountOwner').textContent=user?(user.displayName || user.email || 'Google 계정'):'이 기기의 학습 기록';
    $('accountOwner').hidden=!!user;
    $('accountInfo').hidden=!uid;
    $('accountInfo').open=false;
    $('accountUid').textContent=uid;
    draw();
    if(!uid||!api.db)return;
    stop=api.db.collection('reports').where('uid','==',uid)
      .onSnapshot({includeMetadataChanges:true},snapshot=>{
        if(run!==generation || snapshot.metadata.hasPendingWrites)return;
        stale=snapshot.metadata.fromCache;
        if(stale){progress?.paint();return;}
        const unique=new Map();
        for(const doc of snapshot.docs){
          const r=doc.data(), key=C.key(r.sid,r.no);
          if(r.uid===uid && doc.id===uid+'~'+key && api.questions.has(key))unique.set(key,r);
        }
        const rows=[...unique.values()].sort((a,b)=>updated(b)-updated(a));
        if(reports && rows.length===reports.length && rows.every((r,i)=>key(r)===key(reports[i]) && updated(r)===updated(reports[i]) && step(r)===step(reports[i]) && r.proposal?.id===reports[i].proposal?.id)){
          progress?.paint();return;
        }
        reports=rows;draw();
      },error=>{
        if(run!==generation)return;
        failed=true;
        if(['permission-denied','unauthenticated'].includes(error?.code))reports=null;
        draw();
      });
  }
  $('accountLogin').onclick=async()=>{
    $('accountLogin').disabled=true;
    try {await api.login();}catch(e){$('accountStatus').textContent=api.errorMessage(e);}
    finally {$('accountLogin').disabled=false;}
  };
  $('accountRetry').onclick=()=>subscribe(true);
  window.addEventListener('sch:content-state',()=>subscribe());
  window.addEventListener('online',()=>{if(failed)subscribe(true);else {status();progress?.paint();}});
  window.addEventListener('offline',()=>{status();progress?.paint();});
  subscribe();
})();
