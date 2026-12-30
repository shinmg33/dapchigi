// Exercise the shipping inbox and UI, with synthetic snapshots and no external connections.
const assert=require('node:assert/strict');
const {spawn}=require('node:child_process');
const {once}=require('node:events');
const {createInterface}=require('node:readline');
const path=require('node:path');
const {chromium}=require('playwright');

function stubInbox(){
  const original=window.SCHContent;
  const state={user:null}, feeds=[], sent=[], votes=[],store=new Map();
  const db={collection(name){
    if(name!=='reports')throw Error('unexpected collection');
    return {where(field,op,uid){
      if(field!=='uid'||op!=='=='||uid!==state.user.uid)throw Error('unscoped read');
      return {onSnapshot(options,send,fail){
        const listener={uid,send,fail};
        feeds.push(listener);
        return ()=>listener.closed=true;
      }};
    }};
  }};
  db.doc=path=>({path});
  db.runTransaction=async work=>work({
    get:async ref=>({exists:store.has(ref.path),data:()=>store.get(ref.path)}),
    update(ref,value){
      if(!value.updatedAt||!value.votedAt||Object.keys(value).sort().join()!=='updatedAt,vote,voteId,votedAt')
        throw Error('unexpected fields');
      const row=store.get(ref.path);
      if(value.voteId!==row.proposal.id || row.vote!=null)throw Error('stale attempt');
      votes.push([ref.path,value.vote,value.voteId]);
      store.set(ref.path,{...row,...value});
    }
  });
  const auth={get currentUser(){return state.user;}};
  window.SCHContent={...original,state,auth,db,reportPhotoEnabled:false,
    submitReport:async(q,category,message,previous,followUp,suggestion,photo)=>{
      if(previous||followUp||suggestion)throw Error('new report unexpectedly carries follow-up fields');
      if(window.feed.failNext){window.feed.failNext=false;throw Error('mock upload error');}
      sent.push([q.sid,q.no,category,message,...(photo?[photo]:[])]);
    }};
  window.SCHContent.deferToAdmin=async r=>{
    const path='reports/'+r.uid+'~'+r.sid+'~'+r.no,latest=store.get(path);
    if(!latest||!latest.lastSubmittedAt.isEqual(r.lastSubmittedAt)||latest.proposal.id!==r.proposal.id||latest.vote)
      throw Error('이미 응답했거나 수정안이 바뀌었어요.');
    votes.push([path,'admin',r.proposal.id]);
  };
  // Preserve the synthetic server timestamps across an actual page reload.
  const start=Number(sessionStorage.getItem('mockReportStart'))||Date.now()-60000;
  sessionStorage.setItem('mockReportStart',String(start));
  const stamp=t=>({toMillis:()=>start+t,toDate:()=>new Date(start+t),isEqual:other=>start+t===other?.toMillis()});
  window.feed={
    original,feeds,sent,votes,store,client:window.SCHContent,
    login(uid,name='공부중'){
      state.user=uid?{uid}:null;
      window.SCHDiscussion.reportProfile=id=>id&&id===uid?{ready:true,name}:null;
      window.dispatchEvent(new Event('sch:content-state'));
    },
    emit(rows,metadata={},index=feeds.length-1){
      const docs=rows.map(({sid='ob',no='115',phase,rechecking,retryAt,delay,status='reviewing',at=3000,submitted=0,
        note='',message='.',uid=feeds[index].uid,id,proposal,vote,voteId,category='해설',reporterName='공부중'})=>{
        const data={sid,no,uid,status,category,message,reporterName,moderatorNote:note,
          updatedAt:stamp(at),lastSubmittedAt:stamp(submitted)};
        if(phase){
          data.automation={phase,reviewAt:stamp(submitted+1000)};
          if(retryAt!=null)Object.assign(data.automation,{retryAt:stamp(retryAt),delay});
          if(rechecking)data.automation.recheckAt=stamp(at);
          if(['write','applied','approval'].includes(phase))data.automation.writeAt=stamp(submitted+2000);
        }
        if(proposal)data.proposal=proposal;
        if(vote)Object.assign(data,{vote,voteId});
        const docId=id||uid+'~'+sid+'~'+no;
        if(!metadata.fromCache&&!metadata.hasPendingWrites)store.set('reports/'+docId,data);
        return {id:docId,data:()=>data};
      });
      feeds[index].send({docs,metadata});
    }
  };
}

async function test(browser,url){
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:'block',reducedMotion:'reduce'});
  page.setDefaultTimeout(7000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==url.origin||route.request().method()!=='GET'){
      errors.push('unexpected request '+u.origin);return route.abort();
    }
    if(u.pathname==='/dapchigi/report-ui.js'){
      const source=await (await route.fetch()).text();
      return route.fulfill({contentType:'application/javascript',
        body:'('+stubInbox.toString()+')();\n'+source+'\nwindow.SCHContent=window.feed.original;'});
    }
    return route.continue();
  });
  await page.goto(url.href+'?subject=ob&question=115');
  assert.ok(!await page.evaluate(()=>window.DAPCHIGI_CLOUD));
  await page.evaluate(async()=>{await SCHFeatures.community();window.feed.login('learner');return document.fonts.ready;});
  const chip=page.locator('#reportProgress'), detail=page.locator('#reportProgressDetail');
  const emit=(rows,metadata)=>page.evaluate(([r,m])=>window.feed.emit(r,m),[rows,metadata]);
  const stage=async label=>{
    await chip.waitFor({state:label?'visible':'hidden'});
    if(label)assert.equal(await chip.locator('strong').textContent(),label);
  };
  const check=async widths=>{
    for(const width of widths){
      await page.setViewportSize({width,height:width===320?568:844});
      const overflow=await page.evaluate(()=>[...document.querySelectorAll(
        '#topbar,#topbar .compact-row,#reportProgress,#reportProgress strong,#reportProgressDetail[open],#reportDialog[open],#reportForm,.report-fields,#reportForm .content-buttons'
      )].filter(e=>e.scrollWidth>e.clientWidth+1||e.getBoundingClientRect().right>innerWidth+1).map(e=>e.id||e.className||e.tagName));
      assert.deepEqual(overflow,[],'overflow at '+width+': '+overflow.join(', '));
    }
  };
  const active={phase:'review'};
  const writing={phase:'write',at:4000};
  const other={no:'114',status:'open',at:5000,submitted:5000};
  const applied={phase:'applied',status:'resolved',at:8000,note:'영문 철자를 정정했어요. <img src=x>'};
  await emit([{status:'resolved',at:-100000000,submitted:-100000000,note:'old'},
    {...active,uid:'someone'},{...other,id:'fake'}]);
  await stage(null);
  assert.equal(await page.locator('.inbox-item').count(),1);
  await page.locator('.report-question').first().click();
  const field=page.locator('#reportMessage'),submit=page.locator('#reportSend');
  assert.equal(await page.locator('#reportForm input:visible').count(),0);
  assert.equal(await page.locator('#reportDialog textarea:visible').count(),1);
  assert.ok(await field.isVisible()&&await submit.isDisabled());
  assert.equal(await field.getAttribute('maxlength'),'4000');
  assert.ok(await page.getByRole('textbox',{name:/AI에게/}).isVisible());
  assert.match(await page.locator('#reportPrevious').innerText(),/답변 · old/);
  await check([320,390,820,1280,390]);
  await field.fill('장'.repeat(4000));
  assert.ok(await page.locator('#reportLength').isVisible()&&await submit.isEnabled());
  await field.fill('   ');
  assert.ok(await submit.isDisabled());
  await field.fill('.');
  await page.locator('#reportClose').click();await page.locator('.report-question').first().click();
  assert.equal(await field.inputValue(),'.');
  await page.locator('#reportSend').click();
  await page.waitForFunction(()=>document.querySelector('#reportStatus').textContent.includes('접수했습니다'));
  await page.locator('#reportDialog').waitFor({state:'hidden'});
  await page.locator('#reportNotice').waitFor();
  assert.deepEqual(await page.evaluate(()=>window.feed.sent[0].slice(2)),['기타','.']);
  await emit([active],{hasPendingWrites:true});await stage(null);
  await emit([active],{fromCache:true});await stage(null);
  await emit([{status:'open',phase:'applied'}]);await stage('접수 완료');
  await emit([active]);await stage('AI 검토 중');
  await chip.press('Enter');await detail.waitFor();
  assert.match(await detail.locator('.rp-context').textContent(),/^산과 115번/);
  assert.match(await detail.locator('.rp-request p').textContent(),/문항 전체 검토 요청/);
  await emit([{phase:'write',submitted:-250000,at:-240000}]);await stage('검토 지연');
  await emit([{...writing,at:3300,submitted:-5000,rechecking:true}]);await stage('AI 재검토 중');
  await emit([{...writing,submitted:-5000}]);await stage('수정안 작성 중');
  assert.equal(await detail.locator('li[aria-current=step] b').innerText(),'작성');
  assert.equal(await detail.locator('time[datetime]').count(),3);
  assert.equal(await detail.locator('.rp-answer').isVisible(),false);
  assert.equal(await chip.locator('.current').evaluate(e=>getComputedStyle(e).animationName),'none');
  await check([320,390,720,830,961,1110,1111,1168,1280,1500,390]);
  await page.keyboard.press('Escape');
  await stage(null);await page.locator('#openAccount:focus').waitFor();
  await emit([{...writing,phase:'retry',submitted:-5000,at:4500}]);await stage(null);
  await emit([writing,other]);await stage('접수 완료');
  assert.equal(await chip.locator('.rp-count').textContent(),'+1');
  await chip.click();
  await detail.locator('select').selectOption('ob~115');
  await stage('수정안 작성 중');
  await page.evaluate(()=>{
    document.getElementById('topbar').classList.add('has-update');
    const update=document.getElementById('updateBadge');
    update.hidden=false;update.dataset.kind='questions';update.textContent='문항 업데이트 있음';
  });
  await check([320,390,720,830,961,1110,1111,1168,1280,1500,390]);
  await page.emulateMedia({colorScheme:'dark'});
  await emit([{phase:'decision',at:5500},other]);await stage('관리자 확인 대기');
  await detail.getByRole('button',{name:'내가 직접 고치기'}).waitFor();
  assert.equal(await detail.getByRole('button',{name:'추가 설명 보내기'}).count(),0);
  assert.ok(await detail.locator('.rp-proposal').isHidden());
  await check([320,390]);
  // End the simulated update layout so the account menu is available again.
  await page.evaluate(()=>{
    document.getElementById('topbar').classList.remove('has-update');
    const badge=document.getElementById('updateBadge');badge.hidden=true;delete badge.dataset.kind;badge.textContent='';
  });
  await emit([{phase:'retry',at:6000},other]);await stage('검토 대기');
  await emit([{phase:'retry',at:6100,delay:'connection',retryAt:900000},other]);await stage('재시도 예정');
  assert.match(await detail.locator('h2').textContent(),/자동 검토가 일시적으로 중단/);
  assert.match(await detail.locator('.rp-description').textContent(),/자동으로 다시 시도해요.*다시 보내지 않아도/);
  await check([320,390]);
  await emit([{phase:'retry',at:6200,delay:'quota',retryAt:900000},other]);await stage('한도 대기');
  await emit([{phase:'retry',at:6300,delay:'timeout',retryAt:6400},other]);await stage('재시도 대기');
  await emit([applied,other],{fromCache:true});await stage('연결 확인 중');
  assert.equal(await detail.locator('.rp-answer').isVisible(),false);
  await emit([applied,other]);await stage('문항 반영 완료');
  assert.equal(await detail.locator('.rp-answer p').innerText(),applied.note);
  assert.equal(await detail.locator('.rp-answer img').count(),0);
  assert.equal(await page.locator('#reportUnread').textContent(),'1');
  // The chip is already visible when another submission is pending. Check
  // what a second click would see before the native dialog close event.
  await detail.locator('footer button').evaluate(button=>button.addEventListener('click',()=>{
    const progress=document.querySelector('#reportProgress');
    window.feed.atClose=[progress.getAttribute('aria-expanded'),progress.querySelector('strong').textContent];
  },{once:true}));
  await detail.locator('footer button').click();
  assert.deepEqual(await page.evaluate(()=>window.feed.atClose),['false','접수 완료']);
  await page.locator('#reportUnread[hidden]').waitFor({state:'attached'});
  await stage('접수 완료');
  await emit([{status:'open',at:9000,submitted:9000,message:'재제보'}]);
  await chip.click();await stage('접수 완료');
  assert.equal(await detail.locator('time[datetime]').count(),1);
  assert.equal(await detail.locator('.rp-answer p').textContent(),'');
  assert.equal(await page.evaluate(()=>window.feed.feeds.length),1);
  await page.evaluate(()=>window.feed.feeds[0].fail({code:'unavailable'}));
  await stage('연결 재시도');
  await detail.locator('footer button').click();
  assert.equal(await page.evaluate(()=>window.feed.feeds[0].closed),true);
  // Reconnection must resume the new submission, not replay the closed one.
  await emit([{...active,submitted:9000,at:11000}]);await stage('AI 검토 중');
  await page.evaluate(()=>{window.feed.login('next');window.feed.emit([{message:'private'}],{},1);});
  await stage(null);
  await detail.waitFor({state:'hidden'});
  assert.doesNotMatch(await detail.textContent(),/private|재제보/);
  assert.equal(await page.locator('.inbox-item').count(),0);
  await emit([{status:'dismissed',phase:'dismissed',note:'내용을 확인했습니다.'}]);
  await stage('검토 완료');
  await page.evaluate(()=>window.feed.feeds.at(-1).fail({code:'permission-denied'}));
  await stage(null);
  assert.equal(await page.locator('.inbox-item').count(),0);
  await page.evaluate(()=>document.getElementById('accountRetry').click());
  await emit([{status:'resolved',phase:'review',note:'관리자 답변'}]);
  await stage('답변 도착');
  await chip.click();
  await page.evaluate(()=>window.feed.login(null));
  await stage(null);
  assert.doesNotMatch(await detail.textContent(),/관리자 답변/);
  // Approval proposals arrive ONLY through a verified server snapshot. A
  // visible editor or another modal must retain control until it closes.
  await page.evaluate(()=>window.feed.login('owner'));
  const proposal={id:'f3976a12-04a4-4815-a27b-a444fed4c611',before:'기존 해설',explanation:'수정 해설 <img src=x>',
    beforeAnswers:[2],answers:[1,3],reason:'원문과 대조했어요.',references:['https://example.org/one']};
  const request={phase:'approval',proposal,submitted:-180000000,at:-179997000};
  const otherRequest={...request,no:'114',proposal:{...proposal,id:'2f5b3e2a-5392-4814-9e96-10314529aa38'}};
  const agree=detail.getByRole('button',{name:'이대로 수정 승인하기',exact:true});
  const hold=detail.getByRole('button',{name:'관리자에게 맡기기',exact:true});
  const notice=page.locator('#reportNotice button').filter({hasText:'AI 수정안이 완성됐어요'});
  const later=detail.getByRole('button',{name:'나중에',exact:true});
  const votes=()=>page.evaluate(()=>window.feed.votes);
  await emit([request],{fromCache:true});
  await emit([request],{hasPendingWrites:true});
  await emit([{...request,uid:'other'}]);
  await stage(null);
  await page.locator('.report-question').first().click();
  await emit([request,otherRequest]);await stage('수정안 도착');
  assert.ok(!await detail.isVisible());
  await page.locator('#reportClose').click();
  await notice.waitFor();
  assert.ok(!await detail.isVisible(),'a new proposal must not interrupt studying');
  await notice.click();
  await detail.waitFor();
  assert.equal(await detail.locator('.rp-before p').textContent(),proposal.before);
  assert.equal(await detail.locator('.rp-after p').textContent(),proposal.explanation);
  assert.equal(await detail.locator('.rp-after img').count(),0);
  assert.match(await detail.locator('.rp-before h3').innerText(),/정답 2번/);
  assert.match(await detail.locator('.rp-after h3').innerText(),/정답 1, 3번/);
  assert.equal(await detail.locator('.rp-why a').getAttribute('href'),proposal.references[0]);
  assert.match(await detail.locator('.rp-decide').innerText(),/모든 사용자/);
  assert.match(await detail.locator('.rp-credit').innerText(),/공부중님의 제보로 수정된 페이지입니다/);
  await check([320,390,820,1280,390]);
  await later.click();
  await page.locator('#reportProgress[aria-expanded=false]').waitFor();
  await emit([request,otherRequest]);
  assert.ok(!await detail.isVisible());
  assert.deepEqual(await votes(),[]);
  assert.equal(await page.locator('#reportUnread').textContent(),'1');
  assert.match(await chip.locator('.rp-question').innerText(),/114번/);
  await page.locator('#openAccount').click();
  await page.locator('button[aria-controls=reportInbox]').click();
  const parked=page.locator('#accountReports [data-key="ob~115"]');
  await parked.locator('summary').click();
  await parked.getByRole('button',{name:'수정안 확인하기',exact:true}).click();
  await emit([request,otherRequest],{fromCache:true});
  assert.ok(await agree.isDisabled() && await hold.isDisabled());
  await emit([request,otherRequest]);
  await agree.evaluate(button=>{button.click();button.click();});
  assert.deepEqual(await votes(),[['reports/owner~ob~115','O',proposal.id]]);
  assert.ok(await agree.isDisabled()&&await hold.isDisabled());
  assert.doesNotMatch(await detail.locator('h2').innerText(),/반영했어요/);
  await emit([{...request,vote:'O',voteId:proposal.id,at:3000},otherRequest]);
  assert.match(await detail.locator('h2').innerText(),/반영 동의/);
  assert.ok(!await agree.isVisible());
  await emit([applied,otherRequest]);await stage('문항 반영 완료');
  await detail.locator('select').selectOption('ob~114');
  await hold.click();
  await emit([{...otherRequest,phase:'admin',at:9000}]);
  await stage('관리자 검수 대기');
  assert.ok(!await hold.isVisible());
  assert.deepEqual((await votes()).at(-1),['reports/owner~ob~114','admin',otherRequest.proposal.id]);
  await page.keyboard.press('Escape');
  await page.locator('#reportProgress[aria-expanded=false]').waitFor({state:'attached'});
  // A new proposal for the same question is a fresh popup. A stale screen
  // cannot approve it after a competing account action or resubmission.
  const newer={...request,at:10000,proposal:{...proposal,id:'6b25e341-65d5-4494-8811-488d88001387'}};
  await emit([newer]);
  await notice.click();
  await detail.waitFor();
  await agree.focus();
  const latest={...newer,at:11000,proposal:{...proposal,id:'97749fa3-e284-450b-b38c-570ce3b82065'}};
  await emit([latest]);
  assert.ok(!await agree.evaluate(button=>button.matches(':focus')));
  const rejected=async button=>{
    await button.click();
    await detail.getByText(/이미 응답했거나/).waitFor();
    assert.equal((await votes()).length,2);
  };
  await page.evaluate(()=>{
    const path='reports/owner~ob~115',row=window.feed.store.get(path);
    window.feed.store.set(path,{...row,proposal:{...row.proposal,id:'69c09084-1baa-4715-8e88-948a5fa13311'}});
  });
  await rejected(agree);
  await emit([latest]);
  await page.evaluate(()=>{
    const path='reports/owner~ob~115',row=window.feed.store.get(path);
    window.feed.store.set(path,{...row,vote:'X',voteId:row.proposal.id});
  });
  await rejected(agree);
  await emit([latest]);
  await page.evaluate(()=>{
    const path='reports/owner~ob~115',row=window.feed.store.get(path);
    window.feed.store.set(path,{...row,lastSubmittedAt:row.updatedAt});
  });
  await rejected(hold);
  await page.evaluate(()=>window.feed.login('different'));
  await stage(null);await detail.waitFor({state:'hidden'});
  assert.doesNotMatch(await detail.textContent(),/기존 해설|수정 해설|원문과 대조|공부중/);
  assert.equal(await detail.locator('.rp-why a').count(),0);
  // Guest drafts transfer on sign-in, with no cross-account leakage.
  const login=async uid=>{
    await page.evaluate(()=>SCHFeatures.community());
    await page.waitForFunction(()=>window.feed&&window.SCHDiscussion);
    await page.evaluate(id=>window.feed.login(id),uid);
  };
  const capture=async name=>{
    if(process.env.SCH_CAPTURE)await page.screenshot({path:path.resolve(process.env.SCH_CAPTURE,name+'.png')});
  };
  await page.emulateMedia({colorScheme:'light'});
  await page.setViewportSize({width:390,height:844});
  await login(null);
  await page.locator('.report-question').first().click();
  await field.fill('저장할 제보');
  assert.ok(await submit.isDisabled());
  await page.evaluate(()=>window.feed.login('first',''));
  assert.ok(await page.locator('#reportChooseName').isVisible()&&await submit.isDisabled());
  await page.evaluate(()=>document.querySelector('#reportForm').requestSubmit());
  assert.equal(await page.evaluate(()=>window.feed.sent.length),1);
  await page.evaluate(()=>window.feed.login('first','내별명'));
  assert.ok(await submit.isEnabled());
  assert.match(await page.locator('#reportIdentity').textContent(),/내별명.*공개/);
  assert.equal(await field.inputValue(),'저장할 제보');
  await login('second');
  assert.doesNotMatch(await page.locator('#reportIdentity').textContent(),/내별명/);
  assert.ok(await field.isVisible()&&await submit.isDisabled());
  assert.equal(await field.inputValue(),'');
  const prompt='해설 첫 줄의 ⑤를 보기로 옮겨 줘.\n정답 ③은 유지해 줘.';
  await field.fill(prompt);
  await page.locator('#reportClose').click();await page.locator('.report-question').first().click();
  assert.equal(await field.inputValue(),prompt);
  assert.ok(await submit.isEnabled());
  await page.mouse.move(1,1);
  await capture('feedback-form');
  await submit.click();
  assert.deepEqual(await page.evaluate(()=>window.feed.sent.at(-1).slice(2)),['기타',prompt]);
  await login('first');
  await page.locator('.report-question').first().click();
  assert.equal(await field.inputValue(),'저장할 제보');
  await field.fill('해설의 그림을 원문대로 복구해 줘.');
  await submit.click();
  assert.deepEqual(await page.evaluate(()=>window.feed.sent.at(-1).slice(2)),['해설','해설의 그림을 원문대로 복구해 줘.']);
  await page.locator('.report-question').first().click();
  assert.equal(await field.inputValue(),'');
  await field.fill('전송 후 다시 제보');
  assert.ok(await submit.isDisabled());
  assert.match(await submit.innerText(),/초 후/);
  await page.evaluate(()=>{
    localStorage.setItem('sch.report.draft.legacy.ob~115',JSON.stringify({category:'해설',message:'이전 버전 제보'}));
    window.feed.login('legacy');
  });
  assert.equal(await field.inputValue(),'이전 버전 제보');
  await field.focus();
  await page.setViewportSize({width:1280,height:340});
  await page.waitForFunction(()=>document.querySelector('#reportSend').getBoundingClientRect().bottom<=visualViewport.height);
  await page.locator('#reportClose').click();
  await page.setViewportSize({width:390,height:844});
  await page.evaluate(()=>{
    localStorage.setItem('sch.report.draft.multiple.ob~115',JSON.stringify({kind:'copy',
      issues:['missing','table','choices','grouped','custom'],message:'두 문제의 공통 자료를 원문대로 연결해 주세요.',
      texts:{other:'미전송 메모',source:'원문 해설 오류'}}));
  });
  await login('multiple');
  await page.locator('.report-question').first().click();
  assert.ok(await field.isVisible()&&await submit.isEnabled());
  const restored=await field.inputValue();
  await page.locator('#reportClose').click();await page.locator('.report-question').first().click();
  assert.equal(await field.inputValue(),restored);
  await submit.click();
  const combined=await page.evaluate(()=>window.feed.sent.at(-1)[3]);
  for(const phrase of ['[원문 대조]','발문','표','보기','묶음','두 문제의 공통 자료'])assert.ok(combined.includes(phrase),phrase);
  assert.doesNotMatch(combined,/미전송 메모|원문 해설 오류/);
  await page.locator('.report-question').first().click();
  assert.match(await field.inputValue(),/^\[원문 검토\].*\n원문 해설 오류/);
  await page.locator('#reportNextDraft').click();
  assert.equal(await field.inputValue(),'미전송 메모');
  await page.locator('#reportClose').click();
  await login('demo');
  await emit([{...request,category:'문제·선지',message:'[원문 대조] 앱에 옮긴 내용이 원문과 달라요.',proposal:{...proposal,
    before:'정답은 2번입니다.',explanation:'복수 정답 문항입니다. 1번과 3번이 정답입니다.',
    reason:'원문 정답표와 대조한 가상 예시입니다.',references:[]}}]);
  await notice.click();
  await detail.waitFor();
  await capture('feedback-approval');
  await later.click();
  await detail.waitFor({state:'hidden'});

  // Both manual dismissal and explicit waiting silence this submission.
  // A delayed initial server snapshot must not revive the receipt.
  const toast=page.locator('#reportNotice');
  const closeNotice=toast.getByRole('button',{name:'제보 알림 닫기'});
  await login('quick-close');
  await page.locator('.report-question').first().click();
  await field.fill('발문과 보기를 원문과 비교해 줘.');await submit.click();await closeNotice.click();
  await emit([{status:'open',at:2000}]);await stage(null);
  await emit([active]);await stage(null);
  await emit([writing]);await stage(null);
  await emit([{phase:'decision',at:5500}]);await stage(null);assert.ok(await toast.isHidden());
  await emit([{phase:'admin',at:5600}]);await stage(null);assert.ok(await toast.isHidden());
  await emit([other,writing]);await stage('접수 완료');
  assert.ok(await chip.locator('.rp-count').isHidden());
  await chip.click();
  await detail.getByRole('button',{name:'닫고 문제 풀기'}).click();await stage(null);
  await page.reload();await login('quick-close');await emit([other,writing]);await stage(null);
  await emit([{phase:'clarify',at:6000,note:'확인할 그림은 어디에 있나요?'},other]);
  await stage('추가 설명 요청');await closeNotice.click();await stage(null);
  assert.equal(await page.locator('#reportUnread').textContent(),'');
  await emit([{phase:'clarify',at:7000,note:'수정 내용을 알려주세요.'},other]);
  await stage('추가 설명 요청');await closeNotice.click();await stage(null);
  await emit([{...request,submitted:0,at:8000}]);await stage('수정안 도착');await closeNotice.click();
  await stage(null);await emit([{...request,submitted:0,at:8500}]);await stage(null);
  await emit([{...newer,submitted:0,at:9000}]);await stage('수정안 도착');await notice.waitFor();
  await closeNotice.click();await stage(null);assert.deepEqual(await votes(),[]);
  await emit([{status:'open',submitted:10000,at:10000}]);await stage('접수 완료');
  await page.locator('.report-question').first().click();await page.locator('#reportClose').click();
  await stage(null);
  await emit([{phase:'decision',submitted:10000,at:12000}]);await stage(null);
  assert.ok(await toast.isHidden());
  console.log('Verified explicit close across delayed receipt, review, retries, handoff, new replies and replacement drafts.');
  const waiting=detail.getByRole('button',{name:'관리자 확인 기다리기',exact:true});
  const decision={no:'207',phase:'decision',at:6500,category:'기타',message:'그림 범위 수정'};
  await login('waiter');await emit([decision]);
  await toast.waitFor();await stage('관리자 확인 대기');
  await chip.click();await detail.locator('header button').click();
  await detail.waitFor({state:'hidden'});await stage(null);
  await toast.waitFor({state:'hidden'});
  assert.equal(await page.locator('#accountReports .inbox-item').count(),1);
  await emit([decision,other]);await stage('접수 완료');
  assert.ok(await chip.locator('.rp-count').isHidden());
  await emit([decision]);await stage(null);

  // No stale chip or popup on reload. A muted report remains fully accessible.
  await page.reload();await login('waiter');await emit([decision]);await stage(null);
  assert.ok(await toast.isHidden());
  await page.locator('#openAccount').click();
  await page.locator('button[aria-controls=reportInbox]').click();
  await page.locator('#accountReports summary').click();
  await page.locator('#accountReports').getByRole('button',{name:'검수 화면 열기'}).click();
  await waiting.waitFor();
  assert.match(await detail.locator('.rp-context').textContent(),/207번/);
  await waiting.click();await detail.waitFor({state:'hidden'});await stage(null);
  assert.deepEqual(await votes(),[]);
  await login('another-waiter');await emit([decision]);await stage('관리자 확인 대기');
  await login('waiter');await emit([decision]);await stage(null);
  await emit([{...decision,phase:'admin',at:6600}]);await stage(null);
  await emit([{...decision,phase:'clarify',at:7000,note:'추가 내용을 알려주세요.'}]);
  await stage('추가 설명 요청');await toast.waitFor();
  assert.equal(await page.locator('#reportUnread').textContent(),'1');
  await emit([{...request,no:'207',at:8000,submitted:0}]);
  await stage('수정안 도착');await notice.waitFor();
  await emit([{...decision,submitted:9000,at:10000,phase:'admin'}]);
  await stage('관리자 검수 대기');await chip.click();await waiting.click();
  await detail.waitFor({state:'hidden'});await stage(null);
  await emit([{...applied,no:'207',submitted:9000,at:12000}]);await stage('문항 반영 완료');await toast.waitFor();
  await emit([{...decision,submitted:14000,at:15000}]);await stage('관리자 확인 대기');
  await login('spacing-reader');
  const spacing={no:'211',phase:'decision',submitted:19000,at:20000,category:'해설',message:'[원문 검토] 원문 자체의 정답이나 해설을 검토해 주세요. 띄어쓰기 고쳐주세요'};
  await emit([{...spacing,phase:'review'}]);await stage('AI 검토 중');
  await chip.click();await detail.locator('header button').click();await stage(null);
  await emit([{...spacing,at:21000}]);await stage(null);
  assert.ok(await toast.isHidden());
  // A separate account that has not dismissed the same report can see the draft.
  await login('spacing-preview');
  await emit([{...spacing,at:21000}]);await stage('수정안 확인');
  await chip.click();
  await detail.getByText('띄어쓰기 7곳',{exact:true}).waitFor();
  assert.match(await detail.locator('.rp-before .rp-question-text').innerText(),/황산마 그네슘/);
  assert.match(await detail.locator('.rp-after .rp-question-text').innerText(),/황산마그네슘.*투여 4시간.*활력징후.*호흡수.*양호하였다/);
  assert.ok(await agree.isVisible()&&await hold.isHidden());
  assert.ok(await detail.getByRole('button',{name:'추가 설명 보내기'}).isHidden());
  await check([320,390,820,1280,390]);
  await detail.locator('[data-edit-proposal]').click();
  assert.match(await page.locator('#rfStem').inputValue(),/투여 4시간/);
  await page.locator('#rfClose').click();
  await waiting.click();await stage(null);
  await emit([{...spacing,at:22000}]);await stage(null);assert.ok(await toast.isHidden());
  await emit([{...spacing,submitted:24000,at:25000,message:'그림을 고쳐주세요'}]);
  await stage('관리자 확인 대기');await chip.click();
  assert.equal(await detail.locator('.rp-spaces').count(),0);
  assert.ok(await agree.isHidden());
  await emit([{...spacing,phase:'clarify',at:26000,note:'어느 부분인가요?'}]);
  await detail.getByRole('button',{name:'추가 설명 보내기'}).waitFor();
  await page.keyboard.press('Escape');
  assert.deepEqual(await votes(),[]);
  console.log('Verified waiting hides the chosen alert across reloads, preserves history and allows future replies.');
  await login('boundary-reader');
  const split={...proposal,before:'원래 해설\n21. 다음 문항',explanation:'원래 해설',beforeAnswers:[],answers:[],
    stem:'주관식',beforeStem:'주관식',choices:[],beforeChoices:[],references:[]};
  await emit([{phase:'approval',proposal:split,at:28000,submitted:27000}]);
  await stage('수정안 도착');
  await chip.click();
  assert.match(await detail.locator('.rp-summary').innerText(),/21번부터 분리/);
  assert.equal(await detail.locator('.rp-before p').innerText(),split.before);
  assert.equal(await detail.locator('.rp-after p').innerText(),split.explanation);
  assert.ok(await agree.isVisible());
  await check([320,390,1280]);
  await page.keyboard.press('Escape');
  await detail.waitFor({state:'hidden'});
  // Synthetic pictures only. No file uploads, OCR network calls or real accounts.
  const picker=page.locator('#reportPhotoPick'),preview=page.locator('#reportPreview');
  const openForm=()=>page.locator('.report-question').first().click();
  const closeForm=()=>page.locator('#reportClose').click();
  const jpeg=Buffer.from(await page.evaluate(()=>{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    canvas.width=1920;canvas.height=1200;
    const pixels=ctx.createImageData(canvas.width,canvas.height);
    let r=12345;
    for(let i=0;i<pixels.data.length;i++){
      r=(Math.imul(1664525,r)+1013904223)>>>0;
      pixels.data[i]=i%4===3?255:r>>>24;
    }
    ctx.putImageData(pixels,0,0);
    window.SCHSourceOCR={readPhoto:async()=> '인식된 글자'};
    return canvas.toDataURL('image/jpeg',.92).split(',')[1];
  }),'base64');
  const tag=Buffer.from('Exif\0\0mock-private-tag');
  const file={name:'patient-name.jpg',mimeType:'image/jpeg',buffer:Buffer.concat([
    jpeg.subarray(0,2),Buffer.from([255,225,0,tag.length+2]),tag,jpeg.subarray(2)
  ])};
  const choose=()=>page.locator('#reportFile').setInputFiles(file);
  await login('ocr');await openForm();
  assert.equal(await picker.textContent(),'사진에서 글자 가져오기');
  await field.fill('이 부분을 고쳐 줘.');
  await choose();
  const ocr=page.locator('#reportOcrText');
  await ocr.waitFor();
  assert.equal(await ocr.inputValue(),'인식된 글자');
  assert.equal(await field.inputValue(),'이 부분을 고쳐 줘.');
  assert.ok(await submit.isDisabled());
  await ocr.fill('확인한 내용');
  await page.locator('#reportOcrUse').click();
  assert.ok(await preview.isHidden());
  await submit.click();
  assert.deepEqual(await page.evaluate(()=>feed.sent.at(-1).slice(2)),['기타','이 부분을 고쳐 줘.\n확인한 내용']);

  await login('photos');await openForm();
  await page.evaluate(()=>{feed.client.reportPhotoEnabled=true;dispatchEvent(new Event('sch:report-photos'));});
  assert.equal(await picker.textContent(),'사진 첨부');
  await field.fill('사진과 보기 순서를 맞춰 줘.');
  await choose();await preview.waitFor();
  const dimensions=await preview.evaluate(async img=>{await img.decode();return [img.naturalWidth,img.naturalHeight];});
  assert.ok(Math.max(...dimensions)<=1280&&Math.min(...dimensions)>0);
  await check([320,390,820,1280,390]);
  await capture('report-photo-preview');
  assert.ok(await page.evaluate(()=>!JSON.stringify(localStorage).includes('data:image/jpeg')));
  await closeForm();
  await page.evaluate(()=>SCHReport.open(SCHSubjects.subjects.find(s=>s.id==='ob').items.find(q=>String(q.no)==='114')));
  assert.ok(await preview.isHidden());
  await closeForm();await openForm();
  assert.ok(await preview.isVisible());
  await page.locator('#reportPhotoRemove').click();
  assert.ok(await preview.isHidden());
  await field.evaluate(async field=>{
    const c=document.createElement('canvas');c.width=480;c.height=320;
    const blob=await new Promise(resolve=>c.toBlob(resolve));
    const data=new DataTransfer();data.items.add(new File([blob],'test.png',{type:'image/png'}));
    field.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,clipboardData:data}));
  });
  await preview.waitFor();
  assert.equal(await preview.evaluate(async img=>{await img.decode();return img.naturalWidth;}),480);
  await page.evaluate(()=>{feed.failNext=true;});
  await submit.click();
  await page.waitForFunction(()=>document.querySelector('#reportStatus').textContent.includes('유지'));
  assert.ok(await preview.isVisible());
  assert.equal(await field.inputValue(),'사진과 보기 순서를 맞춰 줘.');
  await choose();
  await page.waitForFunction(()=>document.querySelector('#reportPreview').naturalWidth>480&&!document.querySelector('#reportSend').disabled);
  await submit.click();
  const upload=await page.evaluate(()=>feed.sent.at(-1));
  assert.equal(upload[3],'사진과 보기 순서를 맞춰 줘.');
  assert.match(upload[4],/^data:image\/jpeg;base64,/);
  assert.ok(upload[4].length<=300*1024);
  assert.ok(!Buffer.from(upload[4].split(',')[1],'base64').includes(tag));
  await openForm();assert.ok(await preview.isHidden());
  await choose();await preview.waitFor();
  await login('new-reader');assert.ok(await preview.isHidden());
  await login('photos');assert.ok(await preview.isHidden());
  await closeForm();
  assert.deepEqual(errors,[]);
}

(async()=>{
  const server=spawn(process.env.PYTHON||(process.platform==='win32'?'python':'python3'),
    ['-X','utf8','-u','tools/dev.py','--port','0'],{cwd:path.resolve(__dirname,'..'),stdio:['ignore','pipe','inherit']});
  let browser;
  try{
    const lines=createInterface({input:server.stdout});
    const [address]=await Promise.race([once(lines,'line',{signal:AbortSignal.timeout(15000)}),once(server,'exit')]);
    lines.close();
    const url=new URL(address.match(/http:\/\/127\.0\.0\.1:\d+\/dapchigi\//)[0]);
    browser=await chromium.launch({channel:'chrome'});
    await test(browser,url);
    console.log('Report status passed: live inbox, private replies, reconnection, mobile and desktop.');
  }finally{server.kill();await browser?.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
