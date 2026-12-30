(() => {
  'use strict';
  const api=window.SCHContent, C=window.SCHContentCore;
  const dialog=document.createElement('dialog'); dialog.className='content-dialog'; dialog.setAttribute('aria-labelledby','reportTitle');
  // Older multi-select drafts are converted only when this account reopens that question.
  const copyIssues={
    missing:'발문이 빠지고 보기나 그림만 있어요',
    choices:'보기가 빠지거나 번호·순서가 달라요',
    answer:'정답이 원문과 달라요',
    stem:'지문이 잘리거나 잘못 옮겨졌어요',
    table:'표가 빠지거나 행·열이 달라요',
    figure:'그림이 빠지거나 잘못 연결됐어요',
    grouped:'묶음 문제의 공통 지문·그림이 잘못 연결됐어요',
    merged:'여러 문항이 하나로 합쳐졌어요',
    explanation:'해설이 빠지거나 잘렸어요',
    spacing:'지문·보기의 띄어쓰기가 잘못됐어요',
    ocr:'문자 인식(OCR) 오류가 있어요'
  };
  dialog.id='reportDialog';
  dialog.innerHTML=`<form id="reportForm">
    <div class="content-dialog-head"><div><h2 id="reportTitle">문제 오류 제보</h2><p id="reportQuestion"></p></div><button type="button" id="reportClose" class="ghost" aria-label="제보 창 닫기">닫기</button></div>
    <div class="report-fields">
      <div id="reportExisting" hidden>
        <p id="reportPrevious" class="report-previous"></p>
        <div class="rp-tools"></div>
        <p class="report-replace">다시 보내면 이전 제보와 답변이 대체돼요.</p>
      </div>
      <label id="reportDetails" for="reportMessage">AI에게 어떻게 고쳐 달라고 할까요?</label>
      <textarea id="reportMessage" rows="4" required maxlength="4000" aria-describedby="reportQuestion reportHelp reportLength reportStatus" placeholder="예) 해설 첫 줄에 붙은 ⑤번을 마지막 보기로 옮겨 줘."></textarea>
      <div class="report-meta">
        <input type="file" id="reportFile" accept="image/*" hidden>
        <button type="button" class="ghost" id="reportPhotoPick" aria-controls="reportPhoto"></button>
        <span id="reportLength" hidden></span>
        <button type="button" class="ghost" id="reportNextDraft" hidden>다른 임시 저장 글</button>
      </div>
      <div id="reportPhoto" hidden>
        <div class="report-photo-row">
          <img id="reportPreview" alt="선택한 사진 미리보기" hidden>
          <span id="reportPhotoNote" role="status"></span>
          <button type="button" class="ghost" id="reportPhotoRemove">사진 빼기</button>
        </div>
        <div id="reportOcr" hidden>
          <textarea id="reportOcrText" rows="3" aria-label="사진에서 인식한 글 확인 및 수정"></textarea>
          <button type="button" id="reportOcrUse">요청에 글자 넣기</button>
        </div>
      </div>
      <p id="reportHelp">사진과 글에서 환자 이름과 등록번호를 빼 주세요.</p>
      <p id="reportIdentity" role="status"></p>
    </div>
    <div class="content-buttons">
      <p id="reportStatus" role="status" aria-live="polite"></p>
      <button type="button" id="reportEdit" class="ghost" aria-haspopup="dialog">내가 직접 고치기</button>
      <button type="button" id="reportLogin">Google로 로그인</button>
      <button type="button" id="reportChooseName" hidden>닉네임 만들기</button>
      <button type="submit" id="reportSend" aria-describedby="reportIdentity">AI에 수정 요청</button>
    </div>
  </form>`;
  document.body.append(dialog);
  const $=id=>dialog.querySelector('#'+id), input=$('reportMessage');
  if(window.SCHUI?.icon){
    $('reportTitle').prepend(SCHUI.icon('flag'));
    $('reportEdit').prepend(SCHUI.icon('pen'));
    $('reportClose').replaceChildren(SCHUI.icon('close'));
  }
  let current, busy=false, opener, session=0, owner=api.state.user?.uid || 'guest', remaining=[];
  const draftKey=(account=owner)=>`sch.report.draft.${account}.${C.key(current.sid,current.no)}`;
  // Never write image bytes or unconfirmed OCR to the text draft or journal.
  const pictures=new Map();
  const picture=()=>current&&pictures.get(draftKey());
  const canAttach=()=>api.reportPhotoEnabled===true;
  const picker=$('reportPhotoPick'),fileInput=$('reportFile'),ocrText=$('reportOcrText');
  async function jpeg(file){
    if(!file||!file.type.startsWith('image/')||file.type==='image/svg+xml')throw Error('format');
    const img=new Image(),url=URL.createObjectURL(file);
    try{
      img.src=url;await img.decode();
      const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
      const w=img.naturalWidth,h=img.naturalHeight;
      if(!w||!h)throw Error('size');
      for(let side=Math.min(1280,Math.max(w,h));side>0;side=Math.floor(side*.75)){
        const scale=side/Math.max(w,h);
        canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
        ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(img,0,0,canvas.width,canvas.height);
        for(const quality of [.9,.76,.6]){
          const data=canvas.toDataURL('image/jpeg',quality);
          if(data.startsWith('data:image/jpeg;base64,')&&data.length<=300000)return data;
        }
      }
      throw Error('size');
    }finally{URL.revokeObjectURL(url);}
  }
  function renderPicture(){
    const pic=picture(),img=$('reportPreview');
    $('reportPhoto').hidden=!pic;
    img.hidden=!pic?.url;
    if(!pic?.url)img.removeAttribute('src');
    else if(img.getAttribute('src')!==pic.url)img.src=pic.url;
    $('reportPhotoNote').textContent=!pic?'':pic.error||
      (pic.loading?(pic.attach?'사진 준비 중…':'사진에서 글자를 읽고 있어요…'):
        pic.attach?(canAttach()?'사진 1장을 함께 보내요.':'사진을 전송할 수 없어요. 사진을 빼고 다시 선택해 주세요.'):
        '사진은 전송되지 않아요. 읽은 글자를 확인해 주세요.');
    $('reportOcr').hidden=!pic?.text;
    ocrText.value=pic?.text||'';
    $('reportOcrUse').disabled=!ocrText.value.trim();
  }
  function removePicture(){
    pictures.delete(draftKey());renderPicture();buttons();input.focus();
  }
  async function selectPicture(file){
    if(!file||busy||!dialog.open)return;
    const key=draftKey(),pic={attach:canAttach(),loading:true};
    pictures.set(key,pic);
    const update=()=>{
      if(picture()!==pic||!dialog.open)return;
      renderPicture();buttons();
      $('reportPhoto').scrollIntoView({block:'nearest'});
    };
    update();
    try{
      pic.url=await jpeg(file);
      if(pictures.get(key)!==pic)return;
      if(!pic.attach){
        update();
        pic.text=(await window.SCHSourceOCR.readPhoto(file)).trim();
        if(!pic.text)pic.error='읽을 글자가 없어요. 글자가 선명한 사진을 선택해 주세요.';
      }
    }catch{
      pic.error=pic.url?'글자를 읽지 못했어요. 다른 사진을 선택하거나 직접 적어 주세요.':
        '사진을 열 수 없어요. JPG나 PNG 파일을 선택해 주세요.';
    }finally{pic.loading=false;update();}
  }
  let pickSession;
  picker.onclick=()=>{pickSession=session;fileInput.click();};
  fileInput.onchange=()=>{
    const file=fileInput.files[0];fileInput.value='';
    if(pickSession!==undefined&&pickSession!==session)return;
    selectPicture(file);
  };
  dialog.addEventListener('paste',event=>{
    const file=Array.from(event.clipboardData?.files||[]).find(f=>f.type.startsWith('image/'));
    if(file){event.preventDefault();selectPicture(file);}
  });
  $('reportPhotoRemove').onclick=removePicture;
  ocrText.oninput=()=>{
    const pic=picture();
    if(pic&&!pic.attach)pic.text=ocrText.value;
    $('reportOcrUse').disabled=!ocrText.value.trim();
  };
  $('reportOcrUse').onclick=()=>{
    if(!picture()||picture().attach||!ocrText.value.trim())return;
    const text=[input.value.trimEnd(),ocrText.value.trim()].filter(Boolean).join('\n');
    if(text.length>input.maxLength){
      $('reportPhotoNote').textContent='요청에 넣을 글자를 '+(text.length-input.maxLength)+'자 더 줄여 주세요.';
      return;
    }
    input.value=text;saveDraft();removePicture();input.setSelectionRange(text.length,text.length);
  };
  function draftValue(sent=false){
    const [message,...rest]=sent?remaining:[input.value,...remaining];
    return message||rest.length?JSON.stringify({kind:'other',category:'기타',message,remaining:rest}):null;
  }
  function saveDraft(){
    if(!current)return;
    const value=draftValue();
    try{
      if(value)localStorage.setItem(draftKey(),value);
      else localStorage.removeItem(draftKey());
    }catch{}
  }
  function restoreDraft(){
    let d;
    try{d=JSON.parse(localStorage.getItem(draftKey()));}catch{}
    const text=typeof d?.message==='string'?d.message:'';
    if(Array.isArray(d?.remaining)){
      input.value=text;
      remaining=d.remaining.filter(v=>typeof v==='string'&&v.trim());
      return;
    }
    const kind=d?.kind==='missing'?'copy':d?.kind;
    const issues=d?.kind==='missing'?['missing']:Array.isArray(d?.issues)?d.issues:[];
    const selected=issues.filter(k=>typeof k==='string'&&k!=='custom'&&Object.hasOwn(copyIssues,k));
    // Don't silently submit notes from a second category together with this one.
    const drafts=['copy','source','other'].map(k=>{
      const note=kind===k?text:typeof d?.texts?.[k]==='string'?d.texts[k]:'';
      if(k==='copy'&&(selected.length||note||kind==='copy')){
        const lines=selected.map(id=>copyIssues[id]+'.');
        return '[원문 대조] '+[...lines,note||'앱에 옮긴 내용이 원문과 달라요.'].join('\n');
      }
      if(k==='source'&&(note||kind==='source'))
        return '[원문 검토] 원문 자체의 정답이나 해설을 검토해 주세요.'+(note?'\n'+note:'');
      return note;
    });
    const active=['copy','source','other'].indexOf(kind);
    input.value=active>=0?drafts.splice(active,1)[0]:text;
    remaining=drafts.filter(v=>v.trim());
  }
  function requestCategory(text){
    // Plain prompts use the existing general-purpose review path. Keep the
    // worker's specialist handling for explanation art and legacy requests.
    if(text.startsWith('[원문 검토]'))return '해설';
    const copy=text.startsWith('[원문 대조]');
    const area=C.reportCategory?.('문제·선지',copy?text:'[원문 대조] '+text);
    return area==='해설'?'해설':copy?'문제·선지':'기타';
  }
  let cooldown=0,countdown;
  const profile=()=>window.SCHDiscussion?.reportProfile?.(api.state.user?.uid);
  function buttons(){
    clearTimeout(countdown);
    const remain=Math.max(0,Math.ceil((cooldown-Date.now())/1000));
    const member=profile(),name=member?.name,loggedIn=!!api.state.user;
    const identity=!loggedIn?'제보하려면 로그인해 주세요.':
      member?.failed?'닉네임을 확인하지 못했어요. 다시 로그인해 주세요.':
      !member?.ready?'닉네임을 확인하고 있어요.':
      name?'반영 시 닉네임 “'+name+'”이 공개돼요.':'제보하려면 닉네임이 필요해요.';
    if($('reportIdentity').textContent!==identity)$('reportIdentity').textContent=identity;
    $('reportLogin').hidden=loggedIn;
    $('reportChooseName').hidden=!loggedIn||!member?.ready||!!name;
    $('reportSend').hidden=!loggedIn||!$('reportChooseName').hidden;
    for(const id of ['reportLogin','reportChooseName','reportEdit'])$(id).disabled=busy||!navigator.onLine;
    $('reportNextDraft').hidden=!remaining.length;
    $('reportNextDraft').disabled=busy;
    const pic=picture();
    picker.textContent=canAttach()?(pic?'사진 바꾸기':'사진 첨부'):'사진에서 글자 가져오기';
    picker.disabled=$('reportPhotoRemove').disabled=busy;
    input.readOnly=busy;
    const size=input.value.trim().length,limit=input.maxLength;
    input.setCustomValidity(size>limit?'4,000자 이내로 줄여 주세요.':'');
    $('reportLength').hidden=size<limit-500;
    $('reportLength').textContent=size+' / '+limit+'자';
    const pendingPhoto=pic&&(pic.loading||pic.error||!pic.attach||!canAttach());
    $('reportSend').disabled=busy||!!pendingPhoto||!!remain||!name||!member?.ready||!loggedIn||!navigator.onLine||!size||size>limit;
    $('reportSend').textContent=busy?'전송 중…':remain?remain+'초 후 전송':'AI에 수정 요청';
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
    $('reportExisting').hidden=true;
    $('reportEdit').hidden=false;
    const tools=$('reportExisting').querySelector('.rp-tools');
    tools.replaceChildren();
    $('reportPrevious').textContent='';
    if(!current || !api.state.user || !api.db || !dialog.open)return;
    // Reuse the signed-in account's inbox instead of issuing a second query.
    const report=window.SCHReport.find?.(current);
    if(!report)return;
    $('reportExisting').hidden=false;
    window.SCHReport.actions?.(report,tools);
    $('reportEdit').hidden=!!tools.querySelector('[data-direct-edit]');
    $('reportPrevious').textContent=`이전 제보 · ${window.SCHReport.label(report)}${report.moderatorNote ? '\n답변 · '+report.moderatorNote : ''}`;
  }
  window.addEventListener('sch:report-inbox',previous);
  window.addEventListener('sch:report-profile',buttons);
  window.addEventListener('sch:report-photos',()=>{renderPicture();buttons();});
  $('reportChooseName').onclick=()=>{saveDraft();window.SCHDiscussion?.askName();};
  window.SCHReport={open(q,trigger){
    ++session;current=q;opener=trigger;busy=false;
    const groups=window.SCHSubjects,subject=groups.subjects.find(s=>s.id===groups.viewId(q.sid,q.no,q.section));
    $('reportQuestion').textContent=[groups.number(q)+'번',subject?.title?.replace(/\s*\(.*?\)\s*$/,'').trim()].filter(Boolean).join(' · ');
    api.checkReportPhotos?.();
    restoreDraft();renderPicture();
    $('reportStatus').textContent=navigator.onLine?'':'오프라인에서는 보낼 수 없어요.';
    dialog.showModal();buttons();fit();previous();
    dialog.querySelector('.report-fields').scrollTop=0;
    if(!matchMedia('(pointer: coarse)').matches)input.focus({preventScroll:true});
  }};
  $('reportClose').onclick=()=>{
    if(!busy&&current)window.SCHReport.closeProgress?.(current);
    dialog.close();
  };
  dialog.addEventListener('close',()=>{if(dialog.open)return;clearTimeout(countdown);++session;opener?.focus({preventScroll:true});});
  input.addEventListener('input',()=>{saveDraft();buttons();});
  $('reportNextDraft').onclick=()=>{
    if(!remaining.length||busy)return;
    if(input.value.trim())remaining.push(input.value);
    input.value=remaining.shift();
    saveDraft();buttons();input.focus();
  };
  $('reportEdit').onclick=()=>{
    if(!api.state.user){$('reportLogin').click();return;}
    if(!profile()?.name){
      if(profile()?.ready)window.SCHDiscussion?.askName();
      else $('reportStatus').textContent=$('reportIdentity').textContent;
      return;
    }
    window.SCHReport.edit(current);
  };
  $('reportLogin').onclick=async()=>{
    const run=session;
    busy=true;saveDraft();buttons();
    try{await api.login();if(run===session)$('reportStatus').textContent='로그인했습니다.';}
    catch(e){if(run===session)$('reportStatus').textContent=api.errorMessage(e);}
    finally{if(run===session){busy=false;buttons();}}
  };
  $('reportForm').onsubmit=async event=>{
    event.preventDefault();buttons();
    if(!dialog.open||$('reportSend').disabled||owner!==api.state.user?.uid)return;
    const message=input.value.trim();
    const photo=picture();
    const sentSession=session,sentKey=draftKey(),sentOwner=owner,question=current;
    const previousSubmission=window.SCHReport.find?.(question)?.lastSubmittedAt?.toMillis?.()||0;
    saveDraft();
    const sentDraft=draftValue(),unsent=draftValue(true);
    busy=true;buttons();$('reportStatus').textContent='서버에 제출 중…';
    try{
      await api.submitReport(question,requestCategory(message),message,undefined,undefined,undefined,photo?.url);
      if(photo&&pictures.get(sentKey)===photo)pictures.delete(sentKey);
      if(current&&draftKey()===sentKey)renderPicture();
      try{
        if(sentDraft===localStorage.getItem(sentKey)){
          if(unsent)localStorage.setItem(sentKey,unsent);
          else localStorage.removeItem(sentKey);
        }
      }catch{}
      if(sentOwner!==owner||owner!==api.state.user?.uid)return;
      cooldown=Date.now()+10000;
      const closed=sentSession!==session||!dialog.open;
      if(!closed){
        $('reportForm').reset();
        $('reportStatus').textContent='제보를 접수했습니다.';
        dialog.close();
      }else buttons();
      window.dispatchEvent(new CustomEvent('sch:report-sent',{detail:{sid:question.sid,no:question.no,previousSubmission,closed}}));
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
      let keepGuest=owner==='guest' && dialog.open && !!(input.value||remaining.length);
      if(keepGuest)try{
        const guest=draftKey(), member=draftKey(next), data=localStorage.getItem(guest);
        if(localStorage.getItem(member))keepGuest=false;
        else if(data){localStorage.setItem(member,data);localStorage.removeItem(guest);}
      }catch{}
      pictures.clear();owner=next;renderPicture();
      if(current&&!keepGuest)restoreDraft();
      if(dialog.open)$('reportStatus').textContent='계정이 바뀌었어요. 내용을 확인해 주세요.';
    }
    buttons();previous();
  });
  window.addEventListener('online',()=>{buttons();if(dialog.open)$('reportStatus').textContent='';});window.addEventListener('offline',()=>{buttons();if(dialog.open)$('reportStatus').textContent='오프라인에서는 보낼 수 없어요.';});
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
  function checkedProposal(p){
    const answers=v=>Array.isArray(v)&&v.every(n=>Number.isInteger(n)&&n>0&&n<=20);
    if(!p||typeof p.id!=='string'||!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(p.id)
        ||typeof p.before!=='string'||typeof p.explanation!=='string'||!p.explanation.trim()
        ||typeof p.reason!=='string'||!p.reason.trim()||!answers(p.answers)||!answers(p.beforeAnswers)
        ||!Array.isArray(p.references)||p.references.length>5||!p.references.every(url=>typeof url==='string'&&C.reference(url)))return null;
    const validChoices=v=>Array.isArray(v)&&v.length<=20&&v.every(t=>typeof t==='string'&&!!t.trim());
    if((p.stem!==undefined&&typeof p.stem!=='string')||(p.beforeStem!==undefined&&typeof p.beforeStem!=='string')||
       (p.choices!==undefined&&!validChoices(p.choices))||(p.beforeChoices!==undefined&&!validChoices(p.beforeChoices))||
       (p.stemMissing===true&&p.answers.length)||(p.answerMode==='ungraded'&&p.answers.length))return null;
    if(p.figure!==undefined||p.beforeFigure!==undefined){
      if(!C.validFigure(p.figure)||!C.validFigure(p.beforeFigure)||JSON.stringify(p.figure)!==JSON.stringify(p.patch?.figure))return null;
    }
    if(p.answerFigure!==undefined||p.beforeAnswerFigure!==undefined||p.patch?.answerFigure!==undefined){
      if(!C.validFigure(p.answerFigure)||!C.validFigure(p.beforeAnswerFigure)||
          JSON.stringify(p.answerFigure)!==JSON.stringify(p.patch?.answerFigure))return null;
    }
    return p;
  }
  const proposalFor=r=>C.reportState(r).offer?checkedProposal(r.proposal):null;
  const appliedFor=r=>r?.status==='resolved'&&r.automation?.phase==='applied'&&Number.isSafeInteger(r.appliedRevision)
    ?checkedProposal(r.appliedProposal):null;
  const waitingForVote=r=>C.reportState(r,!!proposalFor(r)).canRespond;
  const step=r=>C.reportState(r,!!proposalFor(r)).stage;
  const steps={
    open:['접수 완료','제보를 받았어요','검토가 시작되면 여기서 알려드릴게요.','chat'],
    followed:['추가 접수','추가 설명을 받았어요','관리자에게 재검토를 요청했어요. 아직 문항에는 반영되지 않았어요.','chat'],
    answered:['답변 도착','답변 도착 · 수정안 없음','아직 문항을 바꾸지 않았어요. 답변을 확인하거나 직접 문항을 고칠 수 있어요.','chat'],
    clarify:['추가 설명 요청','관리자가 추가 설명을 요청했어요','아래 질문을 확인하고 설명이나 수정안을 보내 주세요.','chat'],
    changes:['재검토 요청','수정안 반영을 보류했어요','관리자에게 재검토를 요청했어요. 고칠 부분을 더 알려주실 수 있어요.','user'],
    review:['AI 검토 중','AI가 문항을 검토하고 있어요','문제와 보기, 정답, 해설을 대조하고 있어요.','search'],
    write:['수정안 작성 중','AI가 초안을 한 번 더 검토하고 있어요','수정 전후와 원문을 다시 대조하고 있어요. 확인이 끝나면 알려드릴게요.','pen'],
    approval:['수정안 도착','수정안을 확인해 주세요','수정 전후를 비교하고 그대로 반영하거나 직접 고칠 수 있어요. 판단이 어려우면 관리자에게 맡겨 주세요.','review'],
    admin:['관리자 검수 대기','관리자에게 맡겼어요','수정안과 제보를 전달했어요. 관리자가 처리하면 알려드릴게요.','user'],
    agreed:['반영 대기','반영 동의를 받았어요','검증을 거쳐 실제로 반영되면 알려드릴게요.','refresh'],
    requested:['관리자 확인 대기','이전에 승인한 수정안이에요','이미 전달한 수정안은 관리자가 게시하면 이곳에서 확인할 수 있어요.','user'],
    held:['보류 전달 중','보류 요청을 받았어요','문항을 바꾸지 않고 관리자 확인을 기다려요.','user'],
    reviewing:['검토 중','제보를 검토하고 있어요','검토가 끝나면 답변을 알려드릴게요.','search'],
    decision:['관리자 확인 대기','관리자가 확인할 예정이에요','AI가 확정할 수 있는 수정안이 없어 관리자에게 전달했어요. 다시 제보할 필요는 없어요. 원하면 직접 고칠 수 있어요.','user'],
    retry:['검토 대기','자동으로 다시 검토할게요','제보는 저장돼 있어요. 다시 보내지 않아도 돼요.','refresh'],
    applied:['문항 반영 완료','문항에 반영했어요','해당 문제에서 바뀐 내용을 확인할 수 있어요.','check'],
    adminApplied:['관리자 반영 완료','관리자가 문항에 직접 반영했어요','해당 문제에서 바뀐 내용을 확인할 수 있어요.','check'],
    resolved:['답변 도착','답변이 도착했어요','내 계정의 내 제보에서도 확인할 수 있어요.','chat'],
    dismissed:['검토 완료','검토를 마쳤어요','내 계정의 내 제보에서도 확인할 수 있어요.','chat']
  };
  const slowAt=r=>['review','write'].includes(step(r))&&updated(r)?updated(r)+180000:0;
  function stepInfo(r,stage=step(r)){
    const slow=slowAt(r);
    if(slow&&slow<=Date.now())return ['검토 지연','검토가 평소보다 오래 걸려요',
      '마지막 진행 기록 이후 3분이 지났어요. 검토가 중단되면 자동으로 다시 시도해요. 다시 제보할 필요는 없어요.','refresh'];
    if(['review','write'].includes(stage)&&millis(r.automation?.recheckAt))
      return ['AI 재검토 중','원문과 다시 대조하고 있어요','첫 검토에서 확인이 필요한 부분을 다시 살펴보고 있어요. 공부를 계속하셔도 돼요.','search'];
    if(stage==='retry'&&millis(r.automation.retryAt)){
      const cause={quota:'오늘 검토 한도에 도달했어요.',timeout:'검토 시간이 길어져 중단됐어요.',
        auth:'검토기 로그인을 확인해야 해요.',connection:'자동 검토가 일시적으로 중단됐어요.',
        changed:'검토 중에 문항이 바뀌었어요.'}[r.automation.delay]||'제보를 다시 검토할게요.';
      const t=millis(r.automation.retryAt),future=t>Date.now();
      const when=future?new Date(t).toLocaleString('ko-KR',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'})+'부터 자동으로 다시 시도해요.':
        '다시 검토할 순서를 기다리고 있어요.';
      return [future?(r.automation.delay==='quota'?'한도 대기':'재시도 예정'):'재시도 대기',
        cause,when+' 제보는 저장돼 있어요. 다시 보내지 않아도 돼요.','refresh'];
    }
    if(stage==='decision'&&reviewDraft(r))return ['수정안 확인','수정 전후를 확인해 주세요','초안을 승인하거나 직접 고칠 수 있어요.','review'];
    return steps[stage==='applied'&&r.adminReviewed===true?'adminApplied':stage];
  }
  window.SCHReport.label=r=>stepInfo(r)[0];
  window.SCHReport.find=q=>uid&&uid===api.state.user?.uid&&reports?.find(r=>r.sid===q.sid&&String(r.no)===String(q.no));
  const questionText=(stem,choices,missing,q)=>[
    missing?'발문 미복원':stem,
    ...(choices||[]).map((s,i)=>window.SCHReviewedBank.label(q,i+1)+'. '+s)
  ].filter(Boolean).join('\n');
  const answerText=(answers,mode,q)=>mode==='ungraded'?'채점 보류':answers.length?'정답 '+window.SCHReviewedBank.names(q,answers):'정답 미지정';
  function changedFields(p){
    const labels=[];
    if((p.stem??p.beforeStem)!==p.beforeStem||!!(p.stemMissing??p.beforeStemMissing)!==!!p.beforeStemMissing)labels.push('발문');
    if(JSON.stringify(p.choices??p.beforeChoices)!==JSON.stringify(p.beforeChoices))labels.push('보기');
    if(answerText(p.answers,p.answerMode)!==answerText(p.beforeAnswers,p.beforeAnswerMode))labels.push('정답·채점');
    if(JSON.stringify(p.figure)!==JSON.stringify(p.beforeFigure))labels.push('문제 그림');
    if(p.before!==p.explanation)labels.push('해설');
    if(JSON.stringify(p.answerFigure)!==JSON.stringify(p.beforeAnswerFigure))labels.push('해설 그림');
    return labels.join(' · ');
  }
  // Align on the unchanged characters so a space is visible even on a
  // narrow screen. Include the surrounding word on both sides of the gap.
  function spacingSummary(p){
    let total=0;
    const rows=[],fields=[[p.beforeStem,p.stem],[p.before,p.explanation]];
    if(p.choices&&p.beforeChoices){
      if(p.choices.length!==p.beforeChoices.length)return null;
      p.choices.forEach((v,i)=>fields.push([p.beforeChoices[i],v]));
    }
    for(const [a,b] of fields){
      if(a===b)continue;
      if(!a||!b||a.replaceAll(' ','')!==b.replaceAll(' ',''))return null;
      let i=0,j=0,x=0,y=0;
      while(i<a.length||j<b.length){
        if(a[i]===b[j]){
          if(/[\s(]/.test(a[i])){x=i+1;y=j+1;}
          i++;j++;continue;
        }
        while(a[i]===' ')i++;
        while(b[j]===' ')j++;
        while(i<a.length&&j<b.length&&a[i]===b[j]&&!/[\s(]/.test(a[i])){i++;j++;}
        if(rows.length<20)rows.push([a.slice(x,i),b.slice(y,j)]);
        total++;
      }
    }
    if(!rows.length)return null;
    const box=node('div',null,'rp-spaces');
    box.append(node('strong','띄어쓰기 '+total+'곳'));
    for(const [before,after] of rows){
      const line=node('div');
      line.append(node('span',before),node('span','→'),node('b',after));
      box.append(line);
    }
    if(total>20)box.append(node('small','나머지 변경은 아래 전문에서 확인해 주세요.'));
    return box;
  }
  function comparison(p,q){
    const box=node('div',null,'rf-comparison');
    box.append(node('strong','변경 항목  '+changedFields(p)));
    const summary=spacingSummary(p);if(summary)box.append(summary);
    for(const after of [false,true]){
      const card=node('section',null,after?'rf-after':'rf-before');
      const choices=after?p.choices:p.beforeChoices,correct=after?p.answers:p.beforeAnswers;
      card.append(node('h3',after?'수정 후':'수정 전'));
      const line=(text,changed)=>{
        const row=node('p',text);
        if(changed)row.classList.add('rf-changed');
        card.append(row);
      };
      const prompt=SCHMath.restore(q,'stem',after?p.stem:p.beforeStem);
      line(prompt||'발문 없음',p.beforeStem!==p.stem);
      if(!p.stemMissing||!after)window.SCHFigure?.previewStem?.(card.lastElementChild,prompt);
      if(p.figure)card.append(SCHFigure.preview(q,after?p.figure:p.beforeFigure));
      choices.forEach((s,i)=>line(window.SCHReviewedBank.label(q,i+1)+'. '+SCHMath.restore(q,'choice:'+i,s),p.beforeChoices[i]!==p.choices[i]));
      line(answerText(correct,after?p.answerMode:p.beforeAnswerMode,q),answerText(p.answers,p.answerMode)!==answerText(p.beforeAnswers,p.beforeAnswerMode));
      if(p.before!==p.explanation)line(SCHMath.restore(q,'explanation',after?p.explanation:p.before)||'해설 없음',true);
      SCHMath.render(card);
      if(p.answerFigure)card.append(node('strong','해설 그림'),SCHFigure.preview(q,after?p.answerFigure:p.beforeAnswerFigure,true));
      box.append(card);
    }
    box.append(node('p',p.reason));
    return box;
  }
  function history(r,box){
    box.replaceChildren();
    const entry=(heading,value)=>{
      if(value)box.append(node('strong',heading),node('p',value));
    };
    entry('이전 답변',r.previousNote);
    entry('보낸 추가 설명',r.followUp);
    const patch=r.suggestion;
    if(patch&&Array.isArray(patch.answers)&&typeof patch.explanation==='string'){
      const details=node('details');
      details.append(node('summary','내가 제안한 수정안'));
      const answer=patch.answerMode==='ungraded'?'채점 보류':patch.answerMode==='replace'?answerText(patch.answers,patch.answerMode,api.questions.get(key(r))):'기존 정답 유지';
      details.append(node('p',[questionText(patch.stem,Array.isArray(patch.choices)?patch.choices:[],patch.stemMissing,api.questions.get(key(r))),
        answer,patch.explanation,patch.reason].filter(Boolean).join('\n\n')));
      box.append(details);
    }
    box.hidden=!box.childElementCount;
  }
  // One separate modal is shared by the inbox, progress panel and initial
  // report dialog. Inbox redraws never replace text the learner is typing.
  let feedback=null;
  const pending=new Set();
  const sameReport=r=>{
    const latest=window.SCHReport.find(r);
    return uid===r.uid&&latest&&updated(latest)===updated(r)&&received(latest)===received(r)
      &&latest.proposal?.id===r.proposal?.id&&latest.status===r.status&&latest.vote===r.vote;
  };
  const needsReview=r=>r?.status==='reviewing'&&['decision','admin'].includes(step(r));
  function reviewDraft(r){
    if(!needsReview(r))return null;
    if(step(r)==='admin')return checkedProposal(r.proposal);
    const base=api.originals.get(key(r)),q=api.questions.get(key(r));
    if(/띄[어워]|공백|붙여\s*쓰|단어\s*가?\s*끊/.test([r.message,r.followUp].join(' '))){
      if(r.proposal||r.suggestion||!['기타','문제·선지','해설'].includes(r.category))return null;
      const p=C.spacingDraft?.(base,q);
      return p?{...p,localSpacing:true,revision:api.corrections.get(key(r))?.revision||0}:null;
    }
    return C.detachedChoice(base,q);
  }
  function actions(r,box){
    box.replaceChildren();
    if(waitingForVote(r)&&progress&&box.closest('#reportExisting')){
      const inspect=node('button','수정안 확인하기');
      inspect.type='button';inspect.className='rp-review-own';
      inspect.onclick=()=>{if(sameReport(r)){document.getElementById('reportDialog').close();progress.open(r);}};
      box.hidden=false;box.append(inspect);return;
    }
    if(needsReview(r)){
      box.hidden=false;
      const candidate=reviewDraft(r);
      if(candidate?.localSpacing&&box.closest('#reportProgressDetail')){box.hidden=true;return;}
      const button=node('button',candidate?'수정 전후 확인하기':'내가 직접 고치기');
      button.type='button';button.className='rp-review-own';
      if(!candidate)button.dataset.directEdit='true';
      button.onclick=()=>{
        if(!sameReport(r))return;
        const p=reviewDraft(r);
        openFeedback(r,true,true,p||{},!!p);
      };
      box.append(button);
      if(candidate){
        const edit=node('button','내가 직접 고치기');
        edit.type='button';edit.dataset.directEdit='true';edit.onclick=()=>{if(sameReport(r))openFeedback(r,true,true,reviewDraft(r)||{});};
        box.append(edit);
      }
      return;
    }else if(r.approvalRequested||(proposalFor(r)&&r.vote)){
      box.hidden=true;
      return;
    }
    box.hidden=false;
    const add=(label,edit)=>{
      const b=node('button',label);
      b.type='button';
      if(edit)b.dataset.directEdit='true';
      b.onclick=()=>{if(sameReport(r))openFeedback(r,edit,edit);};
      box.append(b);
    };
    if(waitingForVote(r))add('수정 요청 남기기',false);
    else if(step(r)==='clarify')add('추가 설명 보내기',false);
    if(!waitingForVote(r)&&!needsReview(r))add('내가 직접 고치기',true);
  }
  window.SCHReport.actions=actions;
  window.SCHReport.edit=q=>openFeedback({uid,sid:q.sid,no:q.no},true,true);

  // Use one section list for the wide toolbar and the compact document picker.
  // Moving inside the existing form keeps unsaved inputs and the PDF pane intact.
  function sectionLinks(dialog,fields,editor){
    const chooser=dialog.querySelector('#rfJump');
    const group=dialog.querySelector('.rf-links');
    const columns=editor.querySelector('.rf-columns');
    const sections=[...editor.querySelectorAll('[data-rf-part]')];
    const targets=new Map();
    for(const section of sections){
      const id=section.dataset.rfPart;
      const label=section.querySelector('.rf-draft > :first-child').textContent;
      const button=node('button',label);
      button.type='button';button.dataset.rfSection=id;
      button.setAttribute('aria-controls',section.id);
      button.onclick=()=>go(id);
      group.append(button);chooser.add(new Option(label,id));
      targets.set(id,section);
    }
    function mark(id){
      if(chooser.value!==id)chooser.value=id;
      for(const button of group.children){
        if(button.dataset.rfSection===id)button.setAttribute('aria-current','location');
        else button.removeAttribute('aria-current');
      }
    }
    function go(id){
      const section=targets.get(id);
      if(!section)return;
      const sticky=getComputedStyle(columns).position==='sticky'?columns.offsetHeight:0;
      fields.scrollTop+=section.getBoundingClientRect().top-fields.getBoundingClientRect().top-sticky-4;
      mark(id);
      section.focus({preventScroll:true});
    }
    chooser.onchange=()=>go(chooser.value);
    let frame;
    fields.addEventListener('scroll',()=>{
      if(frame||editor.hidden)return;
      frame=requestAnimationFrame(()=>{
        frame=null;
        if(!editor.isConnected||editor.hidden)return;
        const edge=Math.max(fields.getBoundingClientRect().top,columns.getBoundingClientRect().bottom)+14;
        const active=sections.find(section=>section.getBoundingClientRect().bottom>edge)||sections.at(-1);
        if(fields.scrollTop+fields.clientHeight<fields.scrollHeight-2)mark(active.dataset.rfPart);
      });
    },{passive:true});
    mark(sections[0].dataset.rfPart);
  }
  function openFeedback(r,edit,direct=false,proposal=null,showPreview=false){
    if(feedback||!uid||((!direct||proposal)&&!sameReport(r)))return;
    // Live updates mutate the app's item in place. Keep this editor pinned to
    // the revision that supplied the text, including a withdrawn revision.
    const q={...api.questions.get(key(r))}, base=api.originals.get(key(r))||q;
    const revision=api.corrections.get(key(r))?.revision||0;
    const author=window.SCHDiscussion?.reportProfile?.(uid)?.name;
    const original=C.explanationOf(q),locked=C.fixedChoices(base);
    const formDialog=node('dialog',null,'content-dialog');
    formDialog.id='reportFeedback';
    formDialog.classList.toggle('rf-wide',edit);
    formDialog.setAttribute('aria-labelledby','rfTitle');
    formDialog.innerHTML=`<form>
      <div class="content-dialog-head">
        <h2 id="rfTitle"></h2>
        <button type="button" id="rfSourceToggle" class="rf-source-toggle" aria-controls="rfSource" aria-expanded="false" hidden>원문 PDF</button>
        <button type="button" class="ghost" id="rfClose">닫기</button>
      </div>
      <nav class="rf-nav" aria-label="편집 항목">
        <div class="rf-links"></div>
        <select id="rfJump" aria-label="편집 항목으로 이동"></select>
      </nav>
      <div class="rf-workspace">
      <aside id="rfSource" class="rf-source" aria-label="문항 원문" hidden></aside>
      <div class="rf-fields">
        <strong id="rfName"></strong>
        <p id="rfHelp"></p>
        <details id="rfNote"><summary>관리자 답변 보기</summary><p></p></details>
        <fieldset id="rfEditor" aria-label="수정할 문항">
          <div class="rf-columns">
            <strong>수정 전</strong>
            <button type="button" id="rfShowCurrent" aria-pressed="true">수정 전 표시</button>
            <div><strong>수정 후 <small>편집 중</small></strong><span id="rfChanges" role="status"></span></div>
          </div>
          <div class="rf-pair" tabindex="-1" id="rf-part-stem" data-rf-part="stem">
            <div class="rf-current"><strong>지문·발문</strong><div id="rfCurrentStem" class="rf-reading"></div></div>
            <div class="rf-draft">
              <label for="rfStem">지문·발문</label>
              <textarea id="rfStem" rows="4" maxlength="8000"></textarea>
              <div id="rfStemTable" hidden></div>
              <p id="rfDetected" hidden>질문 없이 보기만 있는 것으로 보여요. 원문에도 발문이 없다면 아래의 보기를 확인하고 채점을 보류해 주세요.</p>
              <label class="rf-toggle"><input type="checkbox" id="rfMissing">원문에 발문이 복원되지 않음</label>
            </div>
          </div>
          <div class="rf-pair" tabindex="-1" id="rf-part-figure" data-rf-part="figure">
            <div class="rf-current" id="rfCurrentFigure"><strong>문제 그림</strong></div>
            <div class="rf-draft"><strong>문제 그림</strong><div id="rfFigure"></div></div>
          </div>
          <div class="rf-pair" tabindex="-1" id="rf-part-choices" data-rf-part="choices">
            <div class="rf-current">
              <strong>보기와 정답</strong>
              <div id="rfCurrentKey" class="rf-key"></div>
              <div id="rfCurrentChoices"></div>
            </div>
            <div class="rf-draft">
              <strong>보기와 정답</strong>
              <div class="rf-row"><span id="rfDraftKey" class="rf-key"></span><button id="rfAdd" type="button">보기 추가</button></div>
              <div id="rfChoices"></div>
              <label class="rf-toggle"><input type="checkbox" id="rfUngraded">채점 보류</label>
              <p id="rfChoiceHelp">정답을 모두 체크하세요. 기존 보기를 고치거나 삭제하면 정답을 다시 선택해야 해요. 맨 뒤에 보기를 추가하면 기존 정답은 유지돼요.</p>
            </div>
          </div>
          <div class="rf-pair" tabindex="-1" id="rf-part-explanation" data-rf-part="explanation">
            <div class="rf-current"><strong>해설</strong><div id="rfCurrentExplanation" class="rf-reading"></div></div>
            <div class="rf-draft"><label for="rfExplanation">해설</label><textarea id="rfExplanation" rows="5" maxlength="40000"></textarea></div>
          </div>
          <div class="rf-pair" tabindex="-1" id="rf-part-answerFigure" data-rf-part="answerFigure">
            <div class="rf-current" id="rfCurrentAnswerFigure"><strong>해설 그림</strong></div>
            <div class="rf-draft"><strong>해설 그림</strong><div id="rfAnswerFigure"></div></div>
          </div>
          <label>수정 이유 (선택)<textarea id="rfReason" rows="2" maxlength="1000" placeholder="원문과 다른 부분이나 근거를 적어 주세요."></textarea></label>
        </fieldset>
        <label><span id="rfCaption"></span><textarea id="rfText" rows="4" maxlength="4000" placeholder="예) 82쪽에는 그림과 보기만 있고 질문 문장이 없습니다."></textarea></label>
        <div id="rfPreview" hidden></div>
        <p id="rfPrivacy">관리자가 검수 후 바로 반영하거나 제보자에게 수정안 확인을 요청할 수 있어요. 개인정보는 적지 마세요.</p>
      </div>
      </div>
      <div class="rf-footer"><p role="status" id="rfStatus"></p><button id="rfNickname" type="button" hidden>닉네임 만들기</button><button id="rfBack" type="button" hidden>다시 편집</button><button type="submit" id="rfSubmit"></button></div>
    </form>`;
    const find=s=>formDialog.querySelector(s);
    const form=find('form'), fields=find('.rf-fields'), stem=find('#rfStem'), list=find('#rfChoices'),
      missing=find('#rfMissing'), ungraded=find('#rfUngraded'), explanation=find('#rfExplanation'),
      message=find('#rfText'), send=find('#rfSubmit'), status=find('#rfStatus');
    const nickname=find('#rfNickname');
    const crop=edit?SCHFigure.mount(find('#rfFigure'),base,proposal?.patch?.figure??q.adminCorrection?.figure):null;
    const answerCrop=edit?SCHFigure.mount(find('#rfAnswerFigure'),base,proposal?.patch?.answerFigure??q.adminCorrection?.answerFigure,true):null;
    // Put validation messages in the visible footer, including on mobile.
    form.noValidate=true;
    function warn(text,target){
      status.textContent=text;
      status.classList.add('rf-error');
      if(target){
        target.setAttribute('aria-invalid','true');
        target.focus({preventScroll:true});
        target.scrollIntoView({block:'center'});
      }
    }
    function clearWarning(){
      for(const field of form.querySelectorAll('[aria-invalid]'))field.removeAttribute('aria-invalid');
      if(status.classList.contains('rf-error'))status.textContent='';
      status.classList.remove('rf-error');
    }
    form.addEventListener('input',clearWarning);
    nickname.onclick=()=>window.SCHDiscussion?.askName();
    const title=proposal?(proposal.patch?'수정안 직접 다듬기':'내가 직접 고치기'):direct?'내가 직접 고치기':'추가 설명 보내기';
    find('#rfTitle').textContent=title;
    if(window.SCHUI?.icon)find('#rfClose').prepend(SCHUI.icon('close'));
    find('#rfName').textContent=window.SCHSubjects.number(q)+'번 · '+q.source;
    find('#rfHelp').textContent=proposal?(step(r)==='decision'?(proposal.localSpacing?'잘못 끊긴 단어의 띄어쓰기를 고친 초안이에요.':proposal.patch?'해설 끝에서 분리한 보기 초안이에요. 원문과 대조해 주세요.':'현재 문항을 직접 고친 뒤 수정 전후를 확인해 주세요.'):'도착한 수정안을 불러왔어요. 마지막으로 고친 뒤 전후를 확인하세요.')+' 게시하면 모두에게 반영되고 제보가 완료돼요.'+(r.reporterName?' 해설 끝에 제보자 닉네임이 남아요.':''):
      direct?(author||'회원')+'님, 수정 전후를 확인한 뒤 게시하면 내용과 닉네임이 모두에게 공개돼요.':
      waitingForVote(r)?'보내면 현재 수정안 반영이 보류되고 다시 검토해요.':'이전 제보에 이어서 전달돼요. 추가 크레딧은 지급되지 않아요.';
    const note=r.moderatorNote||r.previousNote;
    find('#rfNote').hidden=!note;
    find('#rfNote p').textContent=note||'';
    find('#rfNote').open=step(r)==='clarify';
    find('#rfCaption').textContent=edit?'관리자에게 남길 말 (선택)':'추가 설명 또는 요청 사항';
    message.required=!edit;
    send.textContent=direct?'수정 전후 확인':'재검토 요청하기';
    const back=find('#rfBack'),preview=find('#rfPreview'),editor=find('#rfEditor');
    let prepared=null;
    if(direct){
      message.closest('label').hidden=message.disabled=true;
      find('#rfPrivacy').textContent='수정 이유도 공개돼요. 개인정보는 적지 마세요.';
    }
    let editScroll=0;
    back.onclick=()=>{
      prepared=null;back.hidden=preview.hidden=true;editor.hidden=false;
      find('#rfTitle').textContent=title;send.textContent='수정 전후 확인';
      status.textContent='';fields.scrollTop=editScroll;send.focus({preventScroll:true});
    };
    find('#rfEditor').hidden=find('#rfEditor').disabled=!edit;
    const rows=()=>[...list.children];
    const clearKeys=()=>rows().forEach(row=>row.querySelector('input').checked=false);
    function numberRows(){
      find('#rfAdd').disabled=locked||list.childElementCount>=20;
      if(!list.childElementCount||missing.checked)ungraded.checked=true;
      ungraded.disabled=!list.childElementCount||missing.checked;
      stem.disabled=missing.checked;
      SCHMath.attach(stem).refresh();
      rows().forEach((row,i)=>{
        const label=window.SCHReviewedBank.names(q,[i+1]);
        row.querySelector('span').textContent=label;
        const check=row.querySelector('input');
        check.disabled=ungraded.checked;
        check.setAttribute('aria-label',label+' 정답');
        row.querySelector('textarea').setAttribute('aria-label',label+' 보기');
        row.querySelector(':scope > button').setAttribute('aria-label',label+' 보기 삭제');
      });
    }
    function addChoice(value='',correct=false,appended=false){
      const row=node('div',null,'rf-choice'), check=node('input'), field=node('textarea'), remove=node('button','삭제');
      check.type='checkbox';check.checked=correct;
      field.rows=2;field.maxLength=2000;field.value=value;field.required=true;
      if(locked){field.readOnly=true;field.required=false;remove.hidden=true;}
      field.oninput=()=>{if(!appended)clearKeys();};
      remove.type='button';remove.onclick=()=>{
        clearWarning();
        const keep=appended&&row===list.lastElementChild;
        row.remove();if(!keep)clearKeys();numberRows();refreshDraft();
      };
      const label=node('label');
      label.append(check,node('span'));
      row.append(label,field,remove);
      list.append(row);
      if(!locked)SCHMath.fill(field,value,SCHMath.restore(q,'choice:'+(list.childElementCount-1),value));
      return field;
    }
    const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
    const currentAnswers=(q.answer||[]).slice().sort((a,b)=>a-b);
    const currentMode=q.adminCorrection?.answerMode||(q.stemMissing?'ungraded':'keep');
    const currentChoices=find('#rfCurrentChoices'),draftKey=find('#rfDraftKey'),table=find('#rfStemTable');
    let tablePrompt;
    // Read unfinished input without normalizing it. The final review still
    // validates and freezes the exact patch before anything can be published.
    function readDraft(){
      const items=rows();
      const choices=locked?q.choices:items.map(row=>SCHMath.read(row.querySelector('textarea')).trim());
      const answers=items.flatMap((row,i)=>row.querySelector('input').checked?[i+1]:[]);
      const prompt=missing.checked?C.MISSING_STEM:SCHMath.read(stem).trim();
      return {choices,answers,prompt};
    }
    function refreshDraft(){
      const {choices,answers,prompt}=readDraft();
      let count=0;
      const mark=(target,changed)=>{
        target.closest('.rf-pair').classList.toggle('rf-edited',changed);
        if(changed)count++;
      };
      mark(stem,prompt!==(q.stem||'').trim()||missing.checked!==!!q.stemMissing);
      if(tablePrompt!==prompt){
        table.hidden=missing.checked||!prompt.includes(' | ');
        table.replaceChildren();
        if(!table.hidden){SCHFigure.previewStem(table,stem.value);SCHMath.render(table);}
        tablePrompt=prompt;
      }
      const hold=ungraded.checked&&(missing.checked||currentMode==='ungraded'||!!currentAnswers.length||!!ungraded.dataset.chosen||!same(choices,q.choices));
      draftKey.textContent=ungraded.checked||answers.length?answerText(answers,hold?'ungraded':'keep',q):'정답을 선택하세요';
      draftKey.classList.toggle('rf-key-needed',!ungraded.checked&&!answers.length);
      const keyChanged=draftKey.textContent!==find('#rfCurrentKey').textContent;
      mark(list,keyChanged||!same(choices,q.choices));
      const items=rows();
      const rowCount=Math.max(q.choices.length,items.length);
      list.closest('.rf-pair').style.setProperty('--options',Math.max(1,rowCount));
      for(let i=0;i<rowCount;i++){
        const changed=choices[i]!==q.choices[i]||answers.includes(i+1)!==currentAnswers.includes(i+1);
        items[i]?.classList.toggle('rf-edited',changed);
        currentChoices.children[i]?.classList.toggle('rf-edited',changed);
      }
      mark(explanation,SCHMath.read(explanation).trim()!==original);
      for(const [picker,host,answer] of [[crop,find('#rfFigure'),false],[answerCrop,find('#rfAnswerFigure'),true]]){
        const value=picker.read()||[],before=q.adminCorrection?.[answer?'answerFigure':'figure']||[];
        mark(host,!same(value,before));
        // Leave the picker and its active image selection intact as text changes.
        const key=JSON.stringify(value);
        if(host.dataset.preview!==key){
          host.querySelector(':scope > .crop-preview')?.remove();
          const picture=SCHFigure.preview(base,value,answer);
          if(picture.childElementCount)host.prepend(picture);
          host.dataset.preview=key;
        }
      }
      const changes=find('#rfChanges'),summary=count?count+'개 항목 변경':'변경 없음';
      if(changes.textContent!==summary)changes.textContent=summary;
      for(const link of formDialog.querySelectorAll('[data-rf-section]')){
        const modified=find('#'+link.getAttribute('aria-controls')).classList.contains('rf-edited');
        if(link.classList.contains('modified')===modified)continue;
        link.classList.toggle('modified',modified);
        link.setAttribute('aria-label',link.textContent+(modified?' 변경됨':''));
      }
    }
    if(edit){
      sectionLinks(formDialog,fields,editor);
      SCHFigure.sourceReader(find('#rfSourceToggle'),find('#rfSource'),base);
      const toggle=find('#rfShowCurrent');
      toggle.onclick=()=>{
        const top=find('.rf-columns').getBoundingClientRect().bottom;
        const pair=[...editor.querySelectorAll('.rf-pair')].find(row=>row.getBoundingClientRect().bottom>top);
        toggle.setAttribute('aria-pressed',String(toggle.getAttribute('aria-pressed')!=='true'));
        if(pair)fields.scrollTop+=pair.getBoundingClientRect().top-top;
      };
      const currentStem=find('#rfCurrentStem');
      currentStem.textContent=SCHMath.restore(q,'stem',q.stem)||'발문 없음';
      SCHFigure.previewStem(currentStem,currentStem.textContent);
      SCHMath.render(currentStem);
      find('#rfCurrentExplanation').textContent=original||'해설 없음';
      SCHMath.render(find('#rfCurrentExplanation'),q,'explanation');
      find('#rfCurrentFigure').append(SCHFigure.preview(base,q.adminCorrection?.figure));
      find('#rfCurrentAnswerFigure').append(SCHFigure.preview(base,q.adminCorrection?.answerFigure,true));
      find('#rfCurrentKey').textContent=answerText(currentAnswers,currentMode,q);
      q.choices.forEach((choice,i)=>{
        const line=node('div',null,'rf-option');
        line.append(node('b',window.SCHReviewedBank.names(q,[i+1])),node('span',choice));
        SCHMath.render(line.lastElementChild,q,'choice:'+i);
        if(currentAnswers.includes(i+1))line.classList.add('rf-correct');
        currentChoices.append(line);
      });
      if(!q.choices.length)currentChoices.textContent='보기 없음';
      const initial=proposal?{...q,stem:C.questionText(q,proposal.stem)??q.stem,choices:proposal.choices??q.choices,
        stemMissing:proposal.stemMissing??q.stemMissing,answer:proposal.answers??q.answer}:q;
      const detected=C.missingPrompt(initial);
      const candidates=initial.choices.length||proposal?initial.choices:detected&&!locked?C.splitStatements(q):[];
      if(locked)find('#rfChoiceHelp').textContent='그림에 연결된 보기는 그대로 두고 정답만 선택할 수 있어요.';
      find('#rfDetected').hidden=!detected;
      missing.checked=!!initial.stemMissing;
      const prompt=initial.stemMissing?'':initial.stem||'';
      SCHMath.fill(stem,prompt,SCHMath.restore(q,'stem',prompt));
      ungraded.checked=missing.checked||!initial.answer.length||proposal?.answerMode==='ungraded';
      if(proposal?.answerMode==='ungraded')ungraded.dataset.chosen='true';
      candidates.forEach((s,i)=>addChoice(s,!ungraded.checked&&initial.answer.includes(i+1)));
      const solution=proposal?.explanation??original;
      SCHMath.fill(explanation,solution,SCHMath.restore(q,'explanation',solution));
      if(proposal)find('#rfReason').value=proposal.reason||'';
      missing.onchange=()=>{
        clearKeys();numberRows();
        if(missing.checked&&!explanation.value.trim())explanation.value='발문이 복원되지 않아 채점을 보류합니다.';
      };
      ungraded.onchange=()=>{ungraded.dataset.chosen='true';clearKeys();numberRows();};
      find('#rfAdd').onclick=()=>{
        if(list.childElementCount>=20)return;
        clearWarning();
        const f=addChoice('',false,true);numberRows();refreshDraft();f.focus();
      };
      numberRows();refreshDraft();
      editor.addEventListener('input',refreshDraft);
      editor.addEventListener('change',refreshDraft);
    }
    function suggestion(){
      SCHMath.check(stem,...list.querySelectorAll('textarea'),explanation);
      const {choices,answers,prompt}=readDraft();
      if(!locked&&choices.some(s=>!s))throw Error('빈 보기를 채우거나 삭제해 주세요.');
      if(!prompt&&q.stem)throw Error('발문을 적거나 발문 미복원을 선택해 주세요.');
      if(!missing.checked&&prompt===C.MISSING_STEM)throw Error('발문 미복원을 선택하거나 복원한 발문을 적어 주세요.');
      if(!ungraded.checked&&C.missingPrompt({...q,stem:prompt,choices,stemMissing:false})&&(!prompt||prompt===q.stem))
        throw Error('질문이 확인되지 않아요. 발문을 복원하거나 채점을 보류해 주세요.');
      if(!ungraded.checked&&!answers.length)throw Error('정답이나 채점 보류를 선택해 주세요.');
      const changed=prompt!==(q.stem||'').trim()||missing.checked!==!!q.stemMissing||!same(q.choices,choices)||
        !same(currentAnswers,ungraded.checked?[]:answers)||SCHMath.read(explanation).trim()!==original||
        (!q.answer.length&&!q.stemMissing&&q.adminCorrection?.answerMode!=='ungraded'&&ungraded.checked&&ungraded.dataset.chosen);
      const figure=crop.read(),figureChanged=!same(figure||[],q.adminCorrection?.figure||[]);
      const answerFigure=answerCrop.read(),answerChanged=!same(answerFigure||[],q.adminCorrection?.answerFigure||[]);
      if(!changed&&!figureChanged&&!answerChanged)throw Error('발문, 그림, 보기, 정답 또는 해설에서 바꿀 내용을 입력해 주세요.');
      const d={explanation:SCHMath.read(explanation)||(!original?'별도로 작성된 해설이 없습니다.':''),reason:find('#rfReason').value.trim()||
        (answerChanged?(C.hiddenFigure(answerFigure)?'해설 그림 삭제':answerFigure.length?'원문 '+answerFigure[0]+'쪽 해설 그림 복원':'기본 해설 그림으로 복원'):
         figureChanged?(C.hiddenFigure(figure)?'문제 그림 없음으로 변경':figure.length?'원문 '+figure[0]+'쪽 문제 그림 복원':'기본 문제 그림으로 복원'):missing.checked?'발문 미복원으로 채점 보류':direct?'커뮤니티 직접 수정':'제보자가 작성한 수정안'),
        answerMode:ungraded.checked?'ungraded':'replace',answers:ungraded.checked?[]:answers,
        references:proposal?.references||q.adminCorrection?.references||[]};
      if(figure&&(figure.length||q.adminCorrection?.figure))d.figure=figure;
      if(answerFigure&&(answerFigure.length||q.adminCorrection?.answerFigure))d.answerFigure=answerFigure;
      if(prompt!==(base.stem||'').trim()||missing.checked)d.stem=prompt;
      if(missing.checked||base.stemMissing)d.stemMissing=missing.checked;
      if(!same(choices,base.choices))d.choices=choices;
      if(!d.choices&&!missing.checked&&!q.stemMissing&&(!q.adminCorrection||q.adminCorrection.answerMode==='keep')&&
         same(q.answer,answers)&&(!ungraded.checked||(!q.answer.length&&!ungraded.dataset.chosen)))
        d.answerMode='keep';
      return C.normalize(d,base.choices.length);
    }
    let busy=false,sent=false;
    function fitFeedback(){
      const v=window.visualViewport;
      formDialog.style.setProperty('--rf-h',(v?.height||innerHeight)+'px');
      formDialog.classList.toggle('rf-short',(v?.height||innerHeight)<520);
      formDialog.style.setProperty('--rf-top',(v?.offsetTop||0)+'px');
      if(fields.contains(document.activeElement))document.activeElement.scrollIntoView({block:'nearest'});
    }
    function sync(){
      if(uid!==r.uid||(!direct&&(!reports||!window.SCHReport.find(r)))){close();return;}
      if(sent||busy)return;
      const profile=window.SCHDiscussion?.reportProfile?.(uid);
      const needsName=profile?.ready&&!profile.name;
      const hint=direct&&(api.corrections.get(key(r))?.revision||0)!==revision?'문항이 바뀌었어요. 작성한 내용을 복사한 뒤 최신 문항을 다시 열어 주세요.':
        (!direct||proposal)&&!sameReport(r)?'제보가 변경됐어요. 작성 내용을 복사한 뒤 최신 제보를 다시 열어 주세요.':
        !navigator.onLine||((!direct||proposal)&&(stale||failed))?'연결을 확인한 뒤 보낼 수 있어요. 작성 내용은 이 창에 남아 있어요.':
        needsName?'먼저 닉네임을 정해 주세요. 수정안이 반영되면 해설에 닉네임이 공개돼요.':
        !profile?.ready?'닉네임을 확인하고 있어요.':'';
      nickname.hidden=!needsName||!navigator.onLine;
      send.hidden=!nickname.hidden;
      if(hint||send.disabled)status.textContent=hint;
      send.disabled=!!hint||pending.has(key(r));
    }
    function close(){
      if(feedback?.dialog!==formDialog)return;
      feedback=null;
      window.visualViewport?.removeEventListener('resize',fitFeedback);
      window.visualViewport?.removeEventListener('scroll',fitFeedback);
      window.removeEventListener('resize',fitFeedback);
      window.removeEventListener('sch:report-profile',sync);
      window.removeEventListener('sch:content-changed',sync);
      window.removeEventListener('online',sync);
      window.removeEventListener('offline',sync);
      formDialog.close();formDialog.remove();
      if(direct&&sent){
        if(proposal)return;
        $('reportDialog').close();
        const card=[...document.querySelectorAll('.card[data-no]')].find(c=>c.dataset.sid===q.sid&&c.dataset.no===String(q.no));
        card?.scrollIntoView({block:'start'});
        card?.querySelector('.report-question')?.focus({preventScroll:true});
      }
    }
    formDialog.oncancel=e=>{e.preventDefault();if(!busy)close();};
    find('#rfClose').onclick=close;
    form.onsubmit=async e=>{
      e.preventDefault();
      if(busy||sent||send.disabled||pending.has(key(r)))return;
      sync();
      if(send.disabled||uid!==r.uid)return;
      clearWarning();
      if(edit&&!prepared){
        if(!locked){
          const empty=rows().findIndex(row=>!row.querySelector('textarea').value.trim());
          if(empty!==-1)return warn(window.SCHReviewedBank.names(q,[empty+1])+' 보기가 비었어요. 내용을 입력하거나 삭제해 주세요.',rows()[empty].querySelector('textarea'));
        }
        if(!missing.checked&&!stem.value.trim()&&q.stem)return warn('발문을 적거나 발문 미복원을 선택해 주세요.',stem);
        if(!ungraded.checked&&!rows().some(row=>row.querySelector('input').checked)){
          return warn('기존 보기가 바뀌었어요. 정답을 다시 체크하거나 채점 보류를 선택해 주세요.',list.querySelector('input')||ungraded);
        }
      }
      const text=message.value.trim();
      if(!edit&&!text){status.textContent='추가 설명을 적어 주세요.';message.focus();return;}
      try{
        const patch=prepared?.patch||(showPreview&&proposal?.patch?proposal.patch:edit?suggestion():null);
        showPreview=false;
        if(direct&&!prepared){
          prepared=C.comparePatch(base,q,patch,proposal?(C.reportCategory?.(r.category,r.message)??r.category):undefined);
          preview.replaceChildren(comparison(prepared,base));
          editScroll=fields.scrollTop;
          preview.hidden=back.hidden=false;editor.hidden=true;
          find('#rfTitle').textContent='수정 전후 확인';
          send.textContent=proposal?'이대로 수정 승인하기':'모두에게 바로 반영';
          status.textContent='아직 저장되지 않았어요.';
          fields.scrollTop=0;back.focus({preventScroll:true});return;
        }
        pending.add(key(r));busy=true;
        fields.inert=true;back.disabled=send.disabled=find('#rfClose').disabled=true;
        status.textContent=direct?'문항을 저장하고 있어요.':'보내는 중…';
        if(proposal)await api.publishReporterEdit(r,patch,revision);
        else if(direct)await api.editQuestion(q,patch,revision,r.uid,author);
        else await api.followUp(r,text,patch);
        if(feedback?.dialog!==formDialog)return;
        if(direct){
          sent=true;send.hidden=back.hidden=find('#rfPrivacy').hidden=true;
          find('#rfTitle').textContent='문항에 반영했어요';
          find('#rfHelp').textContent=proposal?'제보 처리가 완료됐어요.':'';
          status.textContent='저장 완료';fields.scrollTop=0;
          find('#rfClose').textContent=proposal?'결과로 돌아가기':'수정한 문항 보기';
          return;
        }
        sent=true;fields.hidden=true;send.hidden=true;
        status.textContent='추가 설명을 보냈어요. 재검토를 요청했습니다.';
        find('#rfClose').textContent='확인';
      }catch(err){
        warn(direct&&err.code==='permission-denied'?'저장하지 못했어요. 로그인과 업데이트 상태를 확인해 주세요.':api.errorMessage(err));
      }finally{
        if(busy)pending.delete(key(r));
        busy=false;fields.inert=false;back.disabled=find('#rfClose').disabled=false;
        if(!sent){send.disabled=false;sync();}
        else find('#rfClose').focus({preventScroll:true});
      }
    };
    feedback={dialog:formDialog,sync,close};
    window.addEventListener('sch:report-profile',sync);
    window.addEventListener('sch:content-changed',sync);
    window.addEventListener('online',sync);
    window.addEventListener('offline',sync);
    window.visualViewport?.addEventListener('resize',fitFeedback);
    window.visualViewport?.addEventListener('scroll',fitFeedback);
    window.addEventListener('resize',fitFeedback);
    document.body.append(formDialog);formDialog.showModal();fitFeedback();sync();
    fields.scrollTop=0;
    if(showPreview&&!send.disabled)form.requestSubmit();
    showPreview=false;
  }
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
    const n=reports?.filter(r=>(waitingForVote(r)||(r.moderatorNote && !seen(r)))&&!progress?.quiet(r)).length || 0;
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
          <div class="rp-summary" hidden></div>
          <section class="rp-before"><h3>수정 전 <span></span></h3><div class="rp-question-text" hidden></div><p></p></section>
          <section class="rp-after"><h3>수정 후 <span></span></h3><div class="rp-question-text" hidden></div><p></p></section>
          <section class="rp-why"><h3>수정 근거</h3><p></p><ul></ul></section>
          <div class="rp-decide">
            <p class="rp-commit"></p>
            <p class="rp-credit" hidden></p>
            <div class="rp-votes">
              <button type="button" data-vote="O">이대로 수정 승인하기</button>
              <button type="button" data-edit-proposal>내가 직접 고치기</button>
              <button type="button" data-vote="X">관리자에게 맡기기</button>
            </div>
            <p class="rp-vote-status" role="status"></p>
          </div>
        </div>
        <div class="rp-history" hidden></div>
        <section class="rp-request"><h3>내 제보</h3><p></p></section>
        <section class="rp-answer" hidden><h3>제보 답변</h3><p></p></section>
        <div class="rp-tools"></div>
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
    // Mute just the submission the learner closed. A progress timestamp can
    // change on every worker retry, so only a reply or a real draft breaks silence.
    const waitKey=r=>'sch.report.wait.'+r.uid+'.'+key(r);
    const waitFallback=new Map();
    function storeWait(id,marker){
      try{localStorage.setItem(id,marker);waitFallback.delete(id);}
      catch{waitFallback.set(id,marker);}
    }
    function draftTag(r){
      if(waitingForVote(r))return r.proposal.id;
      if(step(r)!=='decision')return '';
      const draft=reviewDraft(r);
      return draft?'local-'+(draft.localSpacing?'spacing':'choice')+'-'+(api.corrections.get(key(r))?.revision||0):'';
    }
    function waitingQuietly(r){
      const id=waitKey(r);
      let marker=waitFallback.get(id);
      if(!marker)try{marker=localStorage.getItem(id);}catch{}
      if(!marker)return false;
      // The submit transaction can finish before its first inbox snapshot.
      if(marker.startsWith('pending/')){
        if(received(r)<=Number(marker.slice(8)))return false;
        marker=received(r)+'/0/';
        storeWait(id,marker);
      }
      const [submission,when,closedDraft]=marker.split('/');
      if(Number(submission)!==received(r)||r.moderatorNote&&Number(when)!==updated(r))return false;
      const draft=draftTag(r);
      // A suggestion reconstructed by this device is not a new reply.
      return !draft||draft.startsWith('local-')||draft===closedDraft;
    }
    function waitForAdmin(r){
      if(!r||r.uid!==uid||!received(r))return;
      storeWait(waitKey(r),[received(r),updated(r),draftTag(r)].join('/'));
      if(noticeKey===key(r))dismiss();
      badge();
    }
    window.SCHReport.closeProgress=q=>{
      const r=window.SCHReport.find(q);
      if(!r||r.moderatorNote||draftTag(r))return;
      waitForAdmin(r);paint();
    };
    window.addEventListener('storage',e=>{
      if(!uid||!e.key?.startsWith('sch.report.wait.'+uid+'.'))return;
      waitFallback.delete(e.key);
      const r=reports?.find(item=>waitKey(item)===e.key);
      if(!r)return;
      if(noticeKey===key(r)&&waitingQuietly(r))dismiss();
      badge();paint();
    });
    // Older items, including unread legacy replies, stay available in 내 제보.
    const recent=r=>received(r)>0 && updated(r)>=received(r) && !waitingQuietly(r) &&
      (proposalFor(r)||['admin','decision','clarify'].includes(step(r))||Date.now()-updated(r)<86400000) && (!finished(r) || (r.moderatorNote && !seen(r)));
    const unavailable=()=>stale||failed||!navigator.onLine;
    let selected='',current=null,displayed='';
    const offered=new Set(), voting=new Map();
    const proposalKey=r=>key(r)+'~'+r.proposal.id;
    const popup=get('.rp-proposal');
    const localId=(r,p)=>key(r)+'~spacing~'+received(r)+'~'+updated(r)+'~'+p.revision;
    function showComparison(r){
      const applied=appliedFor(r),raw=applied||proposalFor(r)||reviewDraft(r);
      const p=raw&&{...raw,stem:C.questionText(r,raw.stem),beforeStem:C.questionText(r,raw.beforeStem)};
      const id=p?.localSpacing?localId(r,p):p?key(r)+'~'+(p.id||'recovery-'+(api.corrections.get(key(r))?.revision||0))+(applied?'~applied':''):'';
      const local=!!p?.localSpacing&&!p.id, canApprove=local||waitingForVote(r);
      const summary=get('.rp-summary');
      popup.hidden=!p;
      if(!p){
        displayed='';summary.replaceChildren();summary.hidden=true;
        for(const field of popup.querySelectorAll('section p,h3 span,ul,.rp-vote-status,.rp-credit,.rp-question-text'))field.replaceChildren();
        return;
      }
      if(displayed!==id){
        const question=api.questions.get(key(r));
        if(popup.contains(document.activeElement))get('header button').focus({preventScroll:true});
        displayed=id;panel.scrollTop=0;
        const removed=p.explanation&&p.before?.startsWith(p.explanation+'\n')&&changedFields(p)==='해설'
          ?p.before.slice(p.explanation.length).trim().match(/^(\d{1,3})[.)]\s*\S/):null;
        const changes=removed?node('strong','해설 끝의 '+removed[1]+'번부터 분리 · 발문과 채점은 그대로예요.'):spacingSummary(p);
        summary.replaceChildren();summary.hidden=!changes;
        if(changes)summary.append(changes);
        for(const selector of ['.rp-before p','.rp-after p'])get(selector).hidden=!!changes&&p.before===p.explanation;
        get('.rp-before span').textContent=answerText(p.beforeAnswers,p.beforeAnswerMode,question);
        get('.rp-before p').textContent=p.before||'등록된 해설이 없어요.';
        get('.rp-after span').textContent=answerText(p.answers,p.answerMode,question);
        get('.rp-after p').textContent=p.explanation;
        const prettyStem=s=>SCHMath.restore(key(r),'stem',s);
        const prettyChoices=values=>values?.map((v,i)=>SCHMath.restore(key(r),'choice:'+i,v));
        const before=questionText(prettyStem(p.beforeStem),prettyChoices(p.beforeChoices),p.beforeStemMissing,question);
        const after=questionText(prettyStem(p.stem??p.beforeStem),prettyChoices(p.choices??p.beforeChoices),p.stemMissing??p.beforeStemMissing,question);
        for(const [selector,text] of [['.rp-before',before],['.rp-after',after]]){
          const field=get(selector+' .rp-question-text');
          field.hidden=!text;
          field.textContent=text;
          const beforeSide=selector==='.rp-before';
          const stem=prettyStem(beforeSide?p.beforeStem:p.stem??p.beforeStem);
          if(stem?.includes(' | ')&&window.SCHFigure?.previewStem){
            SCHFigure.previewStem(field,stem);
            const choices=prettyChoices(beforeSide?p.beforeChoices:p.choices??p.beforeChoices);
            if(choices?.length)field.append(node('div',questionText('',choices,false,question)));
          }
          const explanation=get(selector+' p');
          SCHMath.render(field);
          SCHMath.render(explanation,key(r),'explanation');
          if(p.answerFigure){
            explanation.hidden=false;
            explanation.append(node('strong','해설 그림'),SCHFigure.preview(api.originals.get(key(r)),beforeSide?p.beforeAnswerFigure:p.answerFigure,true));
          }
          if(p.figure){
            field.hidden=false;
            field.append(SCHFigure.preview(api.originals.get(key(r)),selector==='.rp-before'?p.beforeFigure:p.figure));
          }
        }
        get('.rp-why p').textContent=p.reason;
        get('.rp-why ul').replaceChildren(...p.references.map((url,i)=>{
          const link=node('a','근거 '+(i+1)+' · '+new URL(url).hostname);
          link.href=url;link.target='_blank';link.rel='noopener noreferrer';
          const li=node('li');li.append(link);return li;
        }));
      }
      if(waitingForVote(r))offered.add(id);
      const entry=voting.get(id);
      get('.rp-decide').hidden=!canApprove;
      get('[data-vote="X"]').hidden=local;
      get('.rp-commit').textContent=applied?'':(local||p.manual===true)?
        '‘이대로 수정 승인하기’를 누르면 모든 사용자의 문항이 바로 바뀌어요.':
        '‘이대로 수정 승인하기’를 누르면 최종 검증 후 모든 사용자의 문항이 변경돼요.';
      if(!applied)get('.rp-tools').hidden=!!entry?.locked||local||(!waitingForVote(r)&&!needsReview(r));
      const credit=get('.rp-credit');
      credit.hidden=!r.reporterName;
      credit.textContent=r.reporterName?'등록하면 해설 끝에 “'+r.reporterName+'님의 제보로 수정된 페이지입니다.”라고 공개돼요.':'';
      get('.rp-vote-status').textContent=entry?.message||'';
      for(const button of get('.rp-votes').children)button.disabled=unavailable()||!!entry?.locked||!canApprove;
    }
    for(const button of get('.rp-votes').children)button.onclick=async()=>{
      const r=current,vote=button.dataset.vote;
      if(!panel.open||!r||unavailable()||voting.get(displayed)?.locked)return;
      const local=reviewDraft(r);
      if(local?.localSpacing&&!local.id){
        if(!sameReport(r)||displayed!==localId(r,local))return paint();
        if(button.hasAttribute('data-edit-proposal'))return openFeedback(r,true,true,local);
        if(vote!=='O')return;
        const id=displayed,attempt={locked:true,message:'문항에 반영 중…'};
        voting.set(id,attempt);showComparison(r);
        try{
          await api.publishReporterEdit(r,local.patch,local.revision);
          attempt.message='반영된 문항을 불러오고 있어요.';
        }catch(error){attempt.locked=false;attempt.message=api.errorMessage(error);}
        if(current&&panel.open&&voting.get(id)===attempt)showComparison(current);
        return;
      }
      if(!waitingForVote(r)||displayed!==proposalKey(r))return;
      if(button.hasAttribute('data-edit-proposal')){
        const p=r.proposal, q=api.questions.get(key(r));
        if((p.manual&&p.revision!==(api.corrections.get(key(r))?.revision||0))||
           (p.beforeStem!==undefined&&C.questionText(q,p.beforeStem)!==(q.stem||''))||
           JSON.stringify(p.beforeFigure||[])!==JSON.stringify(q.adminCorrection?.figure||[])||
           JSON.stringify(p.beforeAnswerFigure||[])!==JSON.stringify(q.adminCorrection?.answerFigure||[])||
           (p.beforeChoices&&JSON.stringify(p.beforeChoices)!==JSON.stringify(q.choices))){
          get('.rp-vote-status').textContent='수정안 작성 후 문항이 바뀌었어요. 관리자에게 검수를 맡겨 주세요.';return;
        }
        openFeedback(r,true,true,p);return;
      }
      const id=displayed, manual=r.proposal.manual===true;
      const attempt={locked:true,message:vote==='O'?(manual?'문항에 반영 중…':'동의 전달 중…'):'관리자에게 전달 중…'};
      voting.set(id,attempt);
      showComparison(r);
      try{
        if(vote==='X')await api.deferToAdmin(r);
        else if(manual)await api.respondToProposal(r,vote);
        else await api.submitVote(r,vote);
        attempt.message=vote==='X'?'관리자에게 검수를 맡겼어요.':manual?'반영된 문항을 불러오고 있어요.':'의견을 보냈어요. 서버 확인을 기다리고 있어요.';
      }catch(error){
        attempt.locked=false;attempt.message=api.errorMessage(error);
      }
      if(voting.get(id)===attempt && current && panel.open)showComparison(current);
    };
    const notice=node('aside'),readNotice=node('button'),hideNotice=node('button','닫기');
    notice.id='reportNotice';notice.hidden=true;
    notice.setAttribute('aria-label','제보 알림');
    readNotice.type=hideNotice.type='button';
    hideNotice.setAttribute('aria-label','제보 알림 닫기');
    notice.append(readNotice,hideNotice);document.body.append(notice);
    let noticeTimer,noticeKey='',noticeReport=null,receipt=null;
    function dismiss(){
      clearTimeout(noticeTimer);notice.hidden=true;noticeKey='';noticeReport=receipt=null;readNotice.textContent='';
    }
    function notify(r,title){
      dismiss();noticeKey=key(r);noticeReport=r;
      readNotice.replaceChildren(node('strong',title),node('span',name(r)+' · 진행 상황 보기'));
      notice.hidden=false;live.textContent=name(r)+' · '+title;
      noticeTimer=setTimeout(dismiss,12000);
    }
    function quietReceipt(q,previousSubmission){
      const r=window.SCHReport.find(q);
      // Closing an acknowledgement must not consume an unseen answer.
      const marker=r&&received(r)>previousSubmission?received(r)+'/0/':'pending/'+previousSubmission;
      storeWait(waitKey({uid,sid:q.sid,no:q.no}),marker);
      badge();paint();
    }
    hideNotice.onclick=()=>{
      const r=noticeReport, pending=receipt;
      dismiss();
      if(pending)quietReceipt(r,pending.previousSubmission);
      else if(r){waitForAdmin(r);paint();}
    };
    readNotice.onclick=()=>{
      const r=reports?.find(item=>key(item)===noticeKey);
      dismiss();if(r)open(r);
    };
    window.addEventListener('sch:report-sent',e=>{
      const q=api.questions.get(key(e.detail));
      if(!uid||!q)return;
      const {previousSubmission=0,closed}=e.detail;
      if(closed)return quietReceipt(q,previousSubmission);
      const r=window.SCHReport.find(q);
      if(r&&received(r)>previousSubmission&&(draftTag(r)||r.moderatorNote||waitingQuietly(r)))return;
      notify(q,'제보를 접수했어요. 결과가 오면 알려드릴게요.');
      receipt={previousSubmission};
    });
    function open(r){
      dismiss();
      selected=key(r);chip.setAttribute('aria-expanded','true');
      panel.showModal();panel.scrollTop=0;paint();
    }
    function offer(){
      if(!uid||!reports||document.hidden||unavailable()||panel.inert||
          document.querySelector('dialog[open],[role="dialog"][aria-modal="true"]:not([hidden])'))return;
      const token=r=>waitingForVote(r)?proposalKey(r):key(r)+'~reply~'+updated(r);
      const incoming=reports.filter(r=>recent(r)&&(waitingForVote(r)||step(r)==='decision'||r.moderatorNote&&!seen(r))&&!offered.has(token(r)));
      if(!incoming.length)return;
      // Keep the current exercise, answer focus and scroll position intact.
      for(const r of incoming)offered.add(token(r));
      const first=incoming.find(waitingForVote)||incoming[0];
      const title=waitingForVote(first)?(first.proposal.manual?'수정안이 도착했어요':'AI 수정안이 완성됐어요'):
        step(first)==='decision'?(reviewDraft(first)?'수정 초안이 준비됐어요':'관리자에게 검토를 요청했어요'):stepInfo(first)[1];
      notify(first,title+(incoming.length>1?' 외 '+(incoming.length-1)+'건':''));
    }
    document.addEventListener('visibilitychange',offer);
    document.addEventListener('close',()=>queueMicrotask(offer),true);
    new MutationObserver(offer).observe(panel,{attributes:true,attributeFilter:['inert']});
    let nextUpdate;
    function paint(){
      clearTimeout(nextUpdate);
      feedback?.sync();
      // A hidden report can still be opened explicitly from 내 제보.
      const choices=(reports||[]).filter(r=>recent(r)||(panel.open&&key(r)===selected));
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
        get('.rp-history').replaceChildren();get('.rp-tools').replaceChildren();
        for(const item of panel.querySelectorAll('.rp-context,h2,.rp-description,.rp-request p,.rp-answer p,time'))item.textContent='';
        return;
      }
      current=r;
      const stage=step(r), [label,title,hint,glyph]=stepInfo(r,stage);
      const offline=unavailable(), done=finished(r);
      const display=offline?(failed?'연결 재시도':'연결 확인 중'):label;
      const next=slowAt(r)||millis(r.automation?.retryAt);
      if(next>Date.now()&&next-Date.now()<86410000)nextUpdate=setTimeout(paint,next-Date.now()+100);
      const muted=offline||stage==='retry'||label==='검토 지연';
      chip.hidden=waitingQuietly(r);chip.dataset.phase=offline?'offline':stage;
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
      const position=done||proposalFor(r)?3:['open','followed'].includes(stage)?0:stage==='write'?2:stage==='retry'?lastReview:1;
      const manualReply=['answered','clarify','changes','admin','decision','requested','dismissed','resolved'].includes(stage);
      get('ol').hidden=manualReply;
      chip.querySelector('.rp-bars').hidden=manualReply;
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
      if(!offline&&stage==='decision'&&reviewDraft(r))get('.rp-description').textContent=reviewDraft(r).localSpacing?
        '띄어쓰기를 고친 초안이에요. 승인하기 전까지 문항은 그대로예요.':
        '해설 끝에 붙은 보기를 분리한 초안이에요. 원문과 비교해 승인하거나 관리자 확인을 기다려 주세요.';
      const applied=appliedFor(r);
      if(applied&&!offline)get('.rp-description').textContent=changedFields(applied)+' 반영 완료';
      actions(r,get('.rp-tools'));
      showComparison(r);
      history(r,get('.rp-history'));
      get('.rp-request p').textContent=/^\s*\.+\s*$/.test(r.message)?'문항 전체 검토 요청 ('+r.message.trim()+')':r.message;
      get('.rp-answer').hidden=!r.moderatorNote;
      get('.rp-answer h3').textContent=stage==='clarify'?'관리자 질문':'제보 답변';
      get('.rp-answer p').textContent=r.moderatorNote||'';
      get('footer a').href=questionUrl(r);
      get('footer a').textContent=applied?'수정한 문항 보기':'문제 보기';
      action.textContent=failed&&navigator.onLine?'다시 연결':done?'확인':waitingForVote(r)?'나중에':needsReview(r)?'관리자 확인 기다리기':manualReply?'닫기':'닫고 문제 풀기';
    }
    chip.onclick=()=>open(current);
    select.onchange=()=>{markRead(current);selected=select.value;paint();};
    function closeCurrent(){
      if(panel.open&&current&&sameReport(current)){
        waitForAdmin(current);markRead(current);
      }
      panel.close();
      // A native dialog queues its close event for a later animation frame.
      // Clear the completed report before a second click can reopen it.
      finishClose();
    }
    get('header button').onclick=closeCurrent;
    action.onclick=()=>{
      if(failed&&navigator.onLine)return subscribe(true);
      closeCurrent();
    };
    panel.onclick=e=>{if(e.target===panel)closeCurrent();};
    panel.oncancel=e=>{e.preventDefault();closeCurrent();};
    function finishClose(){
      if(panel.open || !selected)return;
      selected='';
      chip.setAttribute('aria-expanded','false');
      paint();
      (chip.hidden?$('openAccount'):chip)?.focus({preventScroll:true});
    }
    panel.onclose=finishClose;
    return {paint,quiet:waitingQuietly,reset(){dismiss();offered.clear();voting.clear();},open};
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
    if(progress&&(r.status==='open'||r.status==='reviewing'||appliedFor(r))){
      const inspect=node('button',appliedFor(r)?'반영된 수정 전후 보기':needsReview(r)?'검수 화면 열기':waitingForVote(r)?'수정안 확인하기':'진행 상황 보기');
      inspect.type='button';if(waitingForVote(r))box.classList.add('unread');
      inspect.onclick=()=>{
        if(uid!==r.uid || !box.isConnected)return;
        account.close();progress.open(r);
      };
      box.append(inspect);
    }
    if(r.moderatorNote){
      const reply=node('section',null,'inbox-reply');
      reply.append(node('strong',step(r)==='clarify'?'관리자 질문':'제보 답변'),node('p',r.moderatorNote));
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
    const prior=node('div',null,'rp-history'),tools=node('div',null,'rp-tools');
    history(r,prior);actions(r,tools);
    box.append(prior,node('strong','보낸 제보'),node('p',r.message),tools,link);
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
    if(uid!==next){feedback?.close();reports=null;sessionSeen.clear();progress?.reset();}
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
          const data=doc.data(),r=api.readReport?.(data)||data,key=C.key(r.sid,r.no);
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
  window.addEventListener('sch:content-changed',()=>progress?.paint());
  window.addEventListener('online',()=>{if(failed)subscribe(true);else {status();progress?.paint();}});
  window.addEventListener('offline',()=>{status();progress?.paint();});
  subscribe();
})();
