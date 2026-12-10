(() => {
  'use strict';
  const api=window.SCHContent, C=window.SCHContentCore;
  const dialog=document.createElement('dialog'); dialog.className='content-dialog'; dialog.setAttribute('aria-labelledby','reportTitle');
  // This static template never includes user-provided content.
  dialog.innerHTML=`<form id="reportForm"><div class="content-dialog-head"><h2 id="reportTitle">문제 오류 제보</h2><button type="button" id="reportClose" class="ghost" aria-label="제보 창 닫기">닫기</button></div><p id="reportQuestion"></p><p class="section-help">제보는 작성자와 관리자만 볼 수 있습니다. 같은 문항을 다시 제출하면 이전 제보가 갱신됩니다. 개인 정보는 적지 마세요.</p><label>어떤 부분이 이상한가요?<select id="reportCategory" required></select></label><label>제보 내용<textarea id="reportMessage" rows="5" maxlength="4000" required placeholder="잘못된 부분과 수정 의견을 적어 주세요."></textarea></label><p id="reportPrevious" class="report-previous" hidden></p><p id="reportStatus" role="status" aria-live="polite"></p><div class="content-buttons"><button type="button" id="reportLogin">Google로 로그인</button><button type="submit" id="reportSend">제보 보내기</button></div></form>`;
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
    $('reportQuestion').textContent=`${String(q.no).replace(/^pdf-0*/,'')}번 · ${q.source}`;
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
    try{await api.submitReport(current,$('reportCategory').value,$('reportMessage').value);localStorage.removeItem(sentKey);if(sentSession!==session)return;$('reportMessage').value='';$('reportStatus').textContent='제보를 접수했습니다. 검토 결과는 이 창에서 확인할 수 있습니다.';await previous();}
    catch(e){if(sentSession===session)$('reportStatus').textContent=api.errorMessage(e);}finally{if(sentSession===session){busy=false;buttons();}}
  };
  window.addEventListener('sch:content-state',()=>{
    const next=api.state.user?.uid || 'guest';
    if(owner==='guest' && next!=='guest' && dialog.open){saveDraft();try{localStorage.removeItem(`sch.report.draft.guest.${C.key(current.sid,current.no)}`);}catch{}}
    if(owner!==next && dialog.open && owner!=='guest'){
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
