// Real compat SDK + local Firebase emulators. No production test accounts or reports.
const {chromium}=require('playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {initializeTestEnvironment}=require('@firebase/rules-unit-testing');
const {doc,setDoc}=require('firebase/firestore');
const root=path.resolve(__dirname,'..'),base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
const out=path.resolve(root,'../../work/content-review');fs.mkdirSync(out,{recursive:true});
const errors=[],pages=[];let browser,env;
(async()=>{
 env=await initializeTestEnvironment({projectId:'demo-dapchigi',firestore:{host:'127.0.0.1',port:8080,rules:fs.readFileSync(path.join(root,'firestore.rules'),'utf8')}});
 await env.clearFirestore();
 const password='Local-tests-only-123!';
 async function account(name){
  const email=`${name}-${Date.now()}@example.test`;
  const response=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
  const data=await response.json();assert.equal(response.status,200);
  const verified=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:update?key=fake-api-key',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer owner'},body:JSON.stringify({localId:data.localId,emailVerified:true})});
  assert.equal(verified.status,200,await verified.text());return {email,password,uid:data.localId};
 }
 const editor=await account('editor'),reporter=await account('reporter');
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),`admins/${editor.uid}`),{active:true}));
 browser=await chromium.launch({channel:'chrome',headless:true});
 const config='window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};';
 const inject="auth.languageCode = 'ko'; if (!auth.emulatorConfig) { auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true}); db.useEmulator('127.0.0.1',8080); }";
 async function page(mobile=false){
  const context=await browser.newContext({viewport:mobile?{width:390,height:844}:{width:1360,height:1000},colorScheme:mobile?'dark':'light',serviceWorkers:'block'});
  await context.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:config}));
  for(const file of ['cloud-sync.js','content-client.js'])await context.route(`**/${file}`,r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(root,file),'utf8').replace("auth.languageCode = 'ko';",inject)}));
  const p=await context.newPage();pages.push(p);p.on('pageerror',e=>errors.push(e.message));p.on('dialog',d=>d.accept());
  p.setDefaultTimeout(12000);
  await p.addInitScript(()=>localStorage.setItem('dapchigi.prefs.v1',JSON.stringify({subject:'an',view:'single',filter:'all',year:'',grade:'',collapsed:true})));
  return p;
 }
 await require('./question-identity.cjs')({page,env,base});
 const learner=await page(true),guest=await page(true),admin=await page();
 async function open(p,no='pdf-0340'){await p.goto(base+'?'+new URLSearchParams({subject:'an',question:no}));await p.locator('#q'+no+' .stem-zone').waitFor();await p.waitForFunction(()=>window.SCHContent?.db);}
 async function login(p,user){
  await p.evaluate(({email,uid})=>{
   if(!firebase.auth().emulatorConfig)throw Error('Tests require the local auth emulator');
   const token=JSON.stringify({sub:uid,email,email_verified:true});
   return firebase.auth().signInWithCredential(firebase.auth.GoogleAuthProvider.credential(token));
  },user);
  await p.waitForFunction(uid=>window.SCHContent.state.user?.uid===uid&&window.SCHContent.state.user?.emailVerified,user.uid);
 }
 // Source-checked corrections with no generated answer panel.
 for(const [no,answer] of [['pdf-0333',5],['pdf-0340',5],['pdf-0342',2]]){
  await open(guest,no);assert.equal(await guest.locator('.explain').count(),0);
  await guest.locator('.choice').nth(answer-1).click();await guest.locator('.result.ok').waitFor();
  assert.match(await guest.locator('.answer-line').innerText(),new RegExp(['①','②','③','④','⑤'][answer-1]));
  if(no!=='pdf-0333'){assert.equal(await guest.locator('.disputed-explanation').getAttribute('open'),null);assert.equal(await guest.locator('.ai-generated-explanation').count(),0);}
  if(no==='pdf-0333')assert.match(await guest.locator('[data-hl-zone="explain"]').textContent(),/답: ④/,'old explanation highlight zone is retained');
  if(no==='pdf-0340')assert.equal(await guest.locator('[data-hl-zone="ch-4"]').textContent(),'Norpepinephrine','original spelling and highlights remain in a folded copy');
 }
 await guest.screenshot({path:path.join(out,'corrected-mobile.png'),fullPage:false});
 // Guest can start drafting; sign-in is required to submit.
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'reviewControl/reportPhotos'),{enabled:true}));
 await open(learner);await learner.locator('.report-question').click();
 assert.equal(await learner.locator('#reportForm input[type=radio]').count(),0);
 await learner.locator('#reportMessage').fill('원문과 답이 달라요. <img src=x onerror=alert(1)>');
 assert(await learner.locator('#reportSend').isDisabled());await learner.locator('#reportClose').click();await learner.locator('.report-question').click();assert.match(await learner.locator('#reportMessage').inputValue(),/원문/);
 await login(learner,reporter);
 await learner.locator('#reportChooseName').waitFor();
 assert(await learner.locator('#reportSend').isDisabled());
 await learner.locator('#reportChooseName').click();
 await learner.locator('#handle').fill('문항검토자');await learner.locator('#handleCheck').check();
 await learner.locator('#registerHandle').click();await learner.locator('#handle').waitFor({state:'hidden'});
 assert.match(await learner.locator('#reportIdentity').innerText(),/문항검토자.*공개/);
 assert.match(await learner.locator('#reportMessage').inputValue(),/원문/);
 await learner.waitForFunction(()=>document.querySelector('#reportPhotoPick').textContent==='사진 첨부');
 await learner.locator('#reportFile').setInputFiles(path.join(root,'icons/icon-192.png'));
 await learner.locator('#reportPreview').waitFor();
 await learner.waitForFunction(()=>!document.querySelector('#reportSend').disabled);
 await learner.locator('#reportSend').click();await learner.waitForFunction(()=>document.querySelector('#reportStatus').textContent.includes('접수했습니다'));
 assert.equal(await learner.evaluate(async()=> (await SCHContent.db.doc('reports/'+SCHContent.state.user.uid+'~an~pdf-0340').get({source:'server'})).data().reporterName),'문항검토자');
 await learner.locator('#reportDialog').waitFor({state:'hidden'});
 await learner.screenshot({path:path.join(out,'report-mobile.png'),fullPage:false});
 // Non-admin remains locked out, including direct navigation.
 const memberAdmin=await learner.context().newPage();pages.push(memberAdmin);await memberAdmin.goto(base+'admin.html');await memberAdmin.waitForFunction(()=>window.SCHContent.state.user);assert(await memberAdmin.locator('#adminWorkspace').isHidden());await memberAdmin.close();
 await admin.goto(base+'admin.html?subject=an&question=pdf-0340');await admin.waitForFunction(()=>window.SCHContent?.auth);await login(admin,editor);await admin.waitForFunction(()=>!document.querySelector('#adminWorkspace').hidden);
 await admin.waitForFunction(()=>document.querySelector('#reportsList').textContent.includes('원문과 답이 달라요.'));
 assert.equal(await admin.locator('.admin-report img').count(),0,'report text is not HTML');
 await admin.getByRole('button',{name:'제보 사진 보기',exact:true}).click();
 await admin.locator('.admin-report img[alt="제보 사진"]').evaluate(async img=>{await img.decode();if(!img.src.startsWith('data:image/jpeg;base64,'))throw Error('photo was not re-encoded');});
 assert.equal(await admin.locator('.reporter-id code').textContent(),reporter.uid);
 await admin.locator('.admin-report select').selectOption('reviewing');await admin.locator('.admin-report textarea').fill('근거를 대조하고 있습니다.');await admin.getByRole('button',{name:'중간 답변 보내기',exact:true}).click();await admin.getByText('제보자의 내 제보에 답변을 전달했습니다.',{exact:true}).waitFor();
 await learner.locator('.report-question').click();await learner.waitForFunction(()=>document.querySelector('#reportPrevious').textContent.includes('근거를 대조'));await learner.locator('#reportClose').click();
 await learner.locator('#toggleSettings').click();
 await learner.locator('#openAccount').click();
 await learner.locator('[aria-controls="reportInbox"]').click();
 await learner.waitForFunction(()=>document.querySelector('#accountCredit').textContent==='1');
 assert.equal(await learner.locator('#accountUid').textContent(),reporter.uid);
 assert.equal(await learner.locator('#accountReports img').count(),0);
 await learner.locator('.inbox-item summary').click();
 assert.match(await learner.locator('.inbox-reply').innerText(),/근거를 대조/);
 assert.match(await learner.locator('.inbox-item a').getAttribute('href'),/subject=an&question=pdf-0340/);
 await learner.locator('#accountBadge').waitFor({state:'hidden'});
 assert(await learner.locator('#accountDialog').evaluate(e=>e.scrollWidth<=e.clientWidth+1));
 await learner.screenshot({path:path.join(out,'account-mobile.png')});
 await admin.getByRole('button',{name:'답변 수정',exact:true}).click();
 await admin.locator('.admin-report select').selectOption('dismissed');
 await admin.locator('.admin-report textarea').fill('최종 답변입니다.');
 await admin.getByRole('button',{name:'답변 보내고 완료',exact:true}).click();
 await admin.waitForFunction(()=>!document.querySelector('.admin-report')&&document.querySelector('#reportsStatus').textContent.includes('답변 완료로 이동'));
 await learner.waitForFunction(()=>document.querySelector('.inbox-reply')?.textContent.includes('최종 답변'));
 await admin.locator('#doneReports').click();
 await admin.locator('.reply-summary').filter({hasText:'최종 답변'}).waitFor();
 assert(await admin.locator('.admin-report textarea').isHidden());
 await admin.locator('#pendingReports').click();
 await admin.waitForFunction(()=>document.querySelector('#reportsStatus').textContent.includes('처리할 제보가 없습니다.'));
 await learner.locator('#closeAccount').click();await learner.locator('#toggleSettings').click();
 // Preserve a real learning attempt and memo on correction.
 await learner.locator('.choice').nth(4).click();await learner.locator('.memo-btn').click();await learner.locator('.memo-box textarea').fill('보존할 메모');await learner.locator('.memo-box textarea').blur();
 await admin.waitForFunction(()=>document.querySelector('#editorVersion').textContent.includes('없습니다'));
 await admin.locator('#editExplanation').fill('관리자가 대조한 해설입니다.\n둘째 문단 <script>window.injected=true</script>');await admin.locator('#editReason').fill('테스트: 출처 대조');await admin.locator('[name=answerMode][value=replace]').check();await admin.locator('#editAnswers input[value="2"]').check();
 await admin.locator('#previewCorrection').click();assert.match(await admin.locator('#correctionPreview').innerText(),/정답: 2/);
 await admin.locator('#publishCorrection').click();await admin.waitForFunction(()=>document.querySelector('#editorStatus').textContent.includes('게시했습니다'));
 await learner.waitForFunction(()=>document.querySelector('.grading-revised'));
 assert.equal(await learner.locator('.result').count(),0);assert.equal(await learner.locator('.memo-box textarea').inputValue(),'보존할 메모');
 assert.equal(await learner.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).an['pdf-0340'].attempts),1);
 await learner.getByRole('button',{name:'해설 보기',exact:true}).click();await learner.locator('.admin-correction').waitFor();assert.equal(await learner.evaluate(()=>window.injected),undefined);
 await open(guest);await guest.waitForFunction(()=>window.SCHContent.questions.get('an~pdf-0340').answer[0]===2);await guest.getByRole('button',{name:'해설 보기',exact:true}).click();await guest.locator('.admin-correction').waitFor();
 assert.equal(await guest.locator('.admin-correction script').count(),0);assert(await guest.locator('.related-source-explanation').first().isVisible());
 assert.equal(await guest.locator('.report-credit').count(),0);
 // Simulate a server-approved contribution. Only the nickname is public.
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'corrections/an~pdf-0340'),{reporterName:'문항검토자'},{merge:true}));
 await guest.locator('.report-credit').waitFor();
 assert.equal(await guest.locator('.report-credit').textContent(),'문항검토자님의 제보로 수정된 페이지입니다.');
 // Public correction cache works offline without depending on a login.
 await guest.context().setOffline(true);assert.equal(await guest.evaluate(()=>JSON.parse(localStorage.getItem('sch.content.corrections.v1.demo-dapchigi'))[0].answers[0]),2);
 await guest.locator('.report-question').click();assert(await guest.locator('#reportSend').isDisabled());await guest.locator('#reportClose').click();await guest.context().setOffline(false);
 // Reload with the remote correction client disabled: only the saved public cache can restore the answer.
 await guest.context().route('**/content-client.js',r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync(path.join(root,'content-client.js'),'utf8').replace('if (!window.firebase || !config?.projectId)','if (true)')}));
 await guest.reload();await guest.waitForFunction(()=>window.SCHContent?.questions.get('an~pdf-0340').answer[0]===2);
 assert.equal(await guest.evaluate(()=>window.SCHContent.db),undefined);
 await guest.getByRole('button',{name:'해설 보기',exact:true}).click();await guest.locator('.admin-correction').waitFor();
 // Old revision cannot overwrite a newer edit, even from the same admin.
 const conflict=await admin.evaluate(async()=>{try{const q=SCHContent.questions.get('an~pdf-0340'),d=SCHContent.corrections.get('an~pdf-0340');await SCHContent.saveCorrection(q,d,0);return 'unexpected';}catch(e){return e.message;}});assert.match(conflict,/다른 창/);
 await admin.locator('#loadHistory').click();await admin.waitForFunction(()=>document.querySelector('#correctionHistory').textContent.includes('1판'));
 await admin.screenshot({path:path.join(out,'admin-desktop.png'),fullPage:false});
 // Use the emulator clock rule, without adjusting the test account's permissions.
 const sentAt=await learner.evaluate(async()=>{
   const s=await SCHContent.db.doc('reportLimits/'+SCHContent.state.user.uid).get();
   return s.data().lastSubmittedAt.toMillis();
 });
 await learner.waitForFunction(t=>Date.now()-t>10500,sentAt,{polling:500});
 await learner.evaluate(()=>SCHContent.submitReport(SCHContent.questions.get('an~pdf-0340'),'해설','같은 문항 추가 제보'));
 await learner.waitForFunction(()=>document.querySelector('#accountReports').textContent.includes('같은 문항 추가 제보'));
 assert.equal(await learner.locator('#accountCredit').textContent(),'1');
 assert.equal(await learner.locator('.inbox-reply').count(),0);
 // Re-answer corrected key, withdraw and verify the old grading is stale again.
 await learner.locator('.choice').nth(1).click();await learner.locator('.result.ok').waitFor();
 await admin.locator('#withdrawCorrection').click();await admin.waitForFunction(()=>document.querySelector('#editorStatus').textContent.includes('중단했습니다'));
 await learner.waitForFunction(()=>document.querySelector('.grading-revised'));assert.equal(await learner.locator('.result').count(),0);
 await learner.locator('.choice').nth(4).click();await learner.locator('.result.ok').waitFor();assert.equal(await learner.locator('.grading-revised').count(),0);
 assert.equal(await learner.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).an['pdf-0340'].attempts),3);
 // Restore from history becomes a new audited revision, never overwrites history.
 await admin.locator('#loadHistory').click();await admin.getByRole('button',{name:/1판 .*편집기에 불러오기/}).click();await admin.locator('#publishCorrection').click();await admin.waitForFunction(()=>document.querySelector('#editorVersion').textContent.includes('3판'));
 // A nickname holder can fix the actual question without filing another report.
 await learner.waitForFunction(()=>SCHContent.corrections.get('an~pdf-0340')?.revision===3);
 await learner.locator('.report-question').click();
 await learner.getByRole('button',{name:'내가 직접 고치기',exact:true}).click();
 const panel=learner.locator('#reportFeedback'),submit=panel.locator('#rfSubmit');
 const currentStem=panel.locator('#rfCurrentStem'),draftStem=panel.locator('#rfStem');
 const sameRow=async(left,right)=>{
   const [a,b]=await Promise.all([left.boundingBox(),right.boundingBox()]);
   assert.ok(a&&b&&a.x+a.width<=b.x&&Math.abs(a.y-b.y)<6,'before and after share a row');
 };
 const savedStem=await draftStem.inputValue();
 assert.equal(await currentStem.textContent(),savedStem);
 assert.equal(await panel.locator('#rfChanges').textContent(),'변경 없음');
 assert.equal(await panel.locator('#rfPreview').isHidden(),true);
 await learner.setViewportSize({width:1180,height:840});
 await sameRow(currentStem,draftStem);
 await draftStem.fill('검사 | 결과 / A | 100');
 assert.equal(await panel.locator('#rfStemTable tr').count(),2);
 assert.equal(await currentStem.textContent(),savedStem);
 assert.equal(await panel.locator('#rfChanges').textContent(),'1개 항목 변경');
 // Jump without replacing the draft or the current comparison.
 const jump=async part=>{
   const picker=panel.locator('#rfJump');
   if(await picker.isVisible())await picker.selectOption(part);
   else await panel.locator('[data-rf-section="'+part+'"]').click();
   const section=panel.locator('#rf-part-'+part);
   assert(await section.evaluate(n=>n===document.activeElement));
   assert(await section.evaluate(n=>{
     const bar=document.querySelector('#rfEditor .rf-columns').getBoundingClientRect();
     const fields=n.closest('.rf-fields').getBoundingClientRect();
     const rect=n.getBoundingClientRect();
     return rect.top>=bar.bottom-1&&rect.top<fields.bottom-1;
   }),'selected section starts below the toolbar');
   assert.equal(await draftStem.inputValue(),'검사 | 결과 / A | 100');
 };
 assert.match(await panel.locator('[data-rf-section=stem]').getAttribute('aria-label'),/변경됨/);
 await jump('choices');
 if(await learner.evaluate(()=>CSS.supports('grid-template-rows','subgrid'))){
   const options=panel.locator('#rfCurrentChoices .rf-option');
   for(let i=0;i<await options.count();i++)await sameRow(options.nth(i),panel.locator('#rfChoices textarea').nth(i));
 }
 await jump('stem');
 // The editor's reference pane shows the full source, including continuation
 // pages, independently of the cropped question and answer images.
 const source=panel.locator('#rfSource'),toggleSource=panel.locator('#rfSourceToggle');
 const sourcePage=source.locator('#rfSourcePage'),sourceImage=source.locator('.rf-source-view img');
 const sourceAt=async(page,subject='an')=>{
   assert.equal(await sourcePage.inputValue(),String(page));
   await learner.waitForFunction(path=>{
     const img=document.querySelector('#rfSource .rf-source-view img');
     return img?.complete&&img.naturalWidth>0&&new URL(img.src).pathname.endsWith(path);
   },'/assets/sources/'+subject+'/p'+String(page).padStart(4,'0')+'.webp');
   assert.ok(await sourceImage.isVisible());
 };
 await learner.setViewportSize({width:1580,height:900});
 assert.ok(await source.isHidden());
 await toggleSource.click();
 assert.equal(await toggleSource.getAttribute('aria-expanded'),'true');
 await sourceAt(144);
 const [book,fields]=await Promise.all([source.boundingBox(),panel.locator('.rf-fields').boundingBox()]);
 assert.ok(book.x+book.width<=fields.x+1,'source sits beside the editing columns');
 await sameRow(currentStem,draftStem);
 const fitWidth=(await sourceImage.boundingBox()).width;
 await source.locator('#rfSourceZoomIn').click();
 assert.ok((await sourceImage.boundingBox()).width>fitWidth);
 await source.locator('#rfSourceFit').click();
 assert.ok(Math.abs((await sourceImage.boundingBox()).width-fitWidth)<1);
 await source.locator('#rfSourceNext').click();await sourceAt(145);
 await source.locator('#rfSourcePrev').click();await sourceAt(144);
 await sourcePage.fill('149');await sourcePage.press('Enter');await sourceAt(149);
 assert.ok(await source.locator('#rfSourceNext').isDisabled());
 assert.ok(await panel.locator('#rfPreview').isHidden(),'entering a page must not submit the draft');
 assert.equal(await panel.locator('#rfChanges').textContent(),'1개 항목 변경');
 await learner.setViewportSize({width:390,height:844});
 assert.ok(await panel.evaluate(d=>[d,d.querySelector('#rfSource'),d.querySelector('.rf-fields')].every(x=>x.scrollWidth<=x.clientWidth+1&&x.clientHeight>0)));
 await learner.setViewportSize({width:360,height:360});
 await panel.locator('.rf-source-view').waitFor();
 await learner.waitForFunction(()=>document.querySelector('#reportFeedback').classList.contains('rf-short'));
 assert.ok(await panel.evaluate(d=>d.querySelector('.rf-source-view').clientHeight>24&&d.querySelector('.rf-fields').clientHeight>64));
 await learner.setViewportSize({width:390,height:844});
 await toggleSource.click();
 assert.equal(await toggleSource.getAttribute('aria-expanded'),'false');
 assert.ok(await source.isHidden());
 assert.equal(await draftStem.inputValue(),'검사 | 결과 / A | 100');
 await jump('explanation');await jump('stem');
 assert.ok((await currentStem.boundingBox()).y<(await draftStem.boundingBox()).y);
 await panel.locator('#rfShowCurrent').click();
 assert.ok(await currentStem.isHidden());
 assert.equal(await draftStem.inputValue(),'검사 | 결과 / A | 100');
 await panel.locator('#rfShowCurrent').click();
 assert.ok(await currentStem.isVisible());
 await draftStem.fill(savedStem);
 assert.equal(await panel.locator('#rfChanges').textContent(),'변경 없음');
 await submit.click();
 assert.match(await panel.locator('#rfStatus').innerText(),/바꿀 내용/);
 // Appending a missing option keeps the existing numbering and answer.
 const answerBefore=await panel.locator('#rfChoices input:checked').getAttribute('aria-label');
 await panel.locator('#rfAdd').click();
 await submit.click();
 await panel.locator('#rfStatus.rf-error').waitFor();
 assert.match(await panel.locator('#rfStatus').innerText(),/보기가 비었어요/);
 await panel.locator('#rfChoices textarea').last().fill('빠진 보기 복원');
 assert.equal(await panel.locator('#rfChoices input:checked').getAttribute('aria-label'),answerBefore);
 assert.equal(await panel.locator('#rfDraftKey').textContent(),await panel.locator('#rfCurrentKey').textContent());
 assert.doesNotMatch(await panel.locator('#rfCurrentChoices').textContent(),/빠진 보기 복원/);
 await toggleSource.click();
 await sourcePage.fill('144');await sourcePage.press('Enter');await sourceAt(144);
 await learner.setViewportSize({width:1180,height:840});
 await submit.click();
 await panel.locator('#rfPreview .rf-after').waitFor();
 await sameRow(panel.locator('.rf-before'),panel.locator('.rf-after'));
 await learner.setViewportSize({width:390,height:844});
 await source.locator('#rfSourceNext').click();await sourceAt(145);
 assert.match(await panel.locator('.rf-after').innerText(),/빠진 보기 복원/);
 assert.doesNotMatch(await panel.locator('.rf-before').innerText(),/빠진 보기 복원/);
 await panel.locator('#rfBack').click();
 await sourceAt(145);
 assert.equal(await panel.locator('#rfChoices textarea').last().inputValue(),'빠진 보기 복원');
 await toggleSource.click();
 console.log('Verified original page navigation, zoom, mobile layout and preserved edits through preview.');
 await panel.locator('#rfChoices .rf-choice > button').last().click();
 const newStem='가상 검증용 질문 <img src=x>에 맞는 보기는?';
 await panel.locator('#rfStem').fill(newStem);
 await panel.getByLabel('3번 보기',{exact:true}).fill('교체한 세 번째 보기');
 assert.equal(await panel.locator('#rfChoices input:checked').count(),0);
 assert.equal(await panel.locator('#rfDraftKey').textContent(),'정답을 선택하세요');
 assert.equal(await currentStem.textContent(),savedStem);
 await submit.click();
 assert.match(await panel.locator('#rfStatus.rf-error').innerText(),/정답을 다시/);
 await panel.getByLabel('3번 정답',{exact:true}).check();
 assert.equal(await panel.locator('#rfDraftKey').textContent(),'정답 3번');
 await panel.locator('#rfExplanation').fill('새 해설 ');
 const toolbar=panel.locator('#rfExplanation + .sch-tools');
 await toolbar.locator('.sch-toggle').click();
 await toolbar.getByRole('button',{name:'분수',exact:true}).click();
 assert.equal(await toolbar.locator('.sch-sample .mfrac').count(),1);
 assert.ok((await panel.locator('#rfExplanation').inputValue()).includes('\\frac{a}{b}'));
 await panel.locator('#rfExplanation').fill('새 해설 $x^2$ · \\[\\frac{\\text{환자 수}}{100}\\]');
 assert.equal(await toolbar.locator('.sch-sample .katex').count(),2);
 await panel.locator('#rfReason').fill('누락된 지문과 선택지 정정');
 await submit.click();
 await panel.locator('.rf-after').waitFor();
 assert.match(await panel.locator('.rf-after').innerText(),/교체한 세 번째 보기/);
 assert.doesNotMatch(await panel.locator('.rf-before').innerText(),/교체한 세 번째 보기/);
 assert.equal(await panel.locator('.rf-after img').count(),0);
 assert.equal(await learner.evaluate(()=>SCHContent.corrections.get('an~pdf-0340').revision),3);
 await panel.locator('#rfBack').click();
 assert.equal(await panel.locator('#rfStem').inputValue(),newStem);
 for(const [width,height] of [[320,568],[1280,340],[390,844]]){
   await learner.setViewportSize({width,height});
   await learner.waitForFunction(()=>document.querySelector('#rfSubmit').getBoundingClientRect().bottom<=innerHeight+1);
   assert.ok(await panel.evaluate(d=>[d,d.querySelector('.rf-fields')].every(x=>x.scrollWidth<=x.clientWidth+1)));
 }
 await submit.click();await submit.click();
 await panel.getByText('문항에 반영했어요',{exact:true}).waitFor();
 await panel.locator('#rfClose').click();
 await learner.waitForFunction(()=>document.querySelector('.stem-zone')?.textContent.includes('가상 검증용'));
 assert.equal(await learner.locator('.stem-zone img').count(),0);
 await learner.locator('.choice').nth(2).click();
 await learner.locator('.result.ok').waitFor();
 assert.equal(await learner.locator('.report-credit').textContent(),'문항검토자님이 직접 수정한 페이지입니다.');
 const reader=await page(true);await open(reader);
 await reader.waitForFunction(()=>document.querySelectorAll('.choice')[2]?.textContent.includes('교체한 세 번째 보기'));
 await reader.locator('.choice').nth(2).click();await reader.locator('.result.ok').waitFor();
 assert.match(await reader.locator('.admin-correction').innerText(),/새 해설/);
 assert.equal(await reader.locator('.admin-correction .katex').count(),2);
 assert.equal(await reader.evaluate(()=>SCHContent.corrections.get('an~pdf-0340').editorUid),undefined);
 assert.equal(await learner.evaluate(()=>document.querySelectorAll('.inbox-item').length),1);
 console.log('Verified direct edit, preview, credit, new grading and second device.');
 // The administrator's proposal stays private until the reporter accepts it.
 await admin.locator('#refreshReports').click();
 await admin.locator('.admin-report').filter({hasText:'같은 문항 추가 제보'}).locator('.edit-report').click();
 await admin.waitForFunction(()=>document.querySelector('#editorVersion').textContent.includes('4판'));
 await admin.locator('#editStem').fill('제보로 다시 수정한 질문?');
 await admin.locator('#editReason').fill('원문과 다시 대조');
 await admin.locator('#previewCorrection').click();await admin.locator('#publishCorrection').click();
 const receipt=learner.locator('#reportProgressDetail');
 await learner.locator('#reportNotice button').filter({hasText:'수정안이 도착했어요'}).click();
 await receipt.locator('.rp-votes [data-vote="O"]').waitFor();
 assert.match(await receipt.locator('.rp-before').innerText(),/가상 검증용/);
 assert.match(await receipt.locator('.rp-after').innerText(),/제보로 다시 수정한 질문/);
 assert.match(await receipt.locator('.rp-commit').innerText(),/바로 바뀌어요/);
 assert.match(await reader.locator('.stem-zone').innerText(),/가상 검증용/);
 const reportKey=reporter.uid+'~an~pdf-0340';
 const proposed=await learner.evaluate(async key=>{
   const r=(await SCHContent.db.doc('reports/'+key).get({source:'server'})).data();
   if('suggestion' in r||r.approvalRequested!==false)throw Error('Unexpected previous approval');
   try{
     await SCHContent.respondToProposal({...r,proposal:{...r.proposal,stem:'다른 내용'}},'O');
     throw Error('Accepted a different preview');
   }catch(error){if(!error.message.includes('수정안을 다시 확인'))throw error;}
   return r.proposal;
 },reportKey);
 await receipt.locator('[data-vote="O"]').click();
 await receipt.getByText('문항에 반영했어요',{exact:true}).waitFor();
 assert.match(await receipt.locator('.rp-after').innerText(),/제보로 다시 수정한 질문/);
 assert.ok(await receipt.locator('.rp-decide').isHidden());
 await reader.waitForFunction(()=>document.querySelector('.stem-zone')?.textContent.includes('제보로 다시 수정한 질문'));
 const result=await admin.evaluate(async key=>{
   const read=async path=>(await SCHContent.db.doc(path).get({source:'server'})).data();
   const r=await read('reports/'+key),h=await read('corrections/an~pdf-0340/history/5');
   return {status:r.status,phase:r.automation.phase,pending:r.approvalRequested,revision:r.appliedRevision,
     proposal:r.appliedProposal,live:'proposal' in r||'suggestion' in r,uid:h.editorUid,reportId:h.reportId,
     name:h.correction.reporterName,editor:'editorName' in h.correction,stem:h.correction.stem};
 },reportKey);
 assert.deepEqual(result,{status:'resolved',phase:'applied',pending:false,revision:5,proposal:proposed,
   live:false,uid:reporter.uid,reportId:reportKey,name:'문항검토자',editor:false,stem:proposed.stem});
 await receipt.locator('footer button').click();
 await learner.locator('#toggleSettings').click();await learner.locator('#openAccount').click();
 await learner.locator('[aria-controls="reportInbox"]').click();await learner.locator('.inbox-item summary').click();
 await learner.getByRole('button',{name:'반영된 수정 전후 보기'}).click();
 await receipt.locator('.rp-after').waitFor();
 assert.match(await receipt.locator('.rp-before').innerText(),/가상 검증용/);
 await receipt.locator('footer button').click();
 console.log('Verified immediate reporter publication, private audit and persistent comparison.');
 // Pre-credit reports need no nickname. Returning a proposal leaves content intact.
 const legacy=await account('legacy'),anon=await page(true);
 await open(anon,'pdf-0333');await login(anon,legacy);
 const offerLegacy=async no=>{
   const key=legacy.uid+'~an~'+no;
   await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'reports/'+key),{
     uid:legacy.uid,sid:'an',no,category:'문제·선지',message:'누락된 발문',status:'open',
     moderatorNote:'',updatedAt:new Date(),lastSubmittedAt:new Date()}));
   return key;
 };
 const proposeLegacy=key=>admin.evaluate(async key=>{
   const r=(await SCHContent.db.doc('reports/'+key).get({source:'server'})).data();
   const q=SCHContent.originals.get('an~'+r.no);
   await SCHContent.sendProposal(r,q,{stem:'복원한 질문?',answerMode:'keep',answers:[],
     explanation:'기존 제보 확인',reason:'발문 복원',references:[]},0);
 },key);
 const answerLegacy=(key,vote)=>anon.evaluate(async({key,vote})=>{
   const ref=SCHContent.db.doc('reports/'+key);
   const r=(await ref.get({source:'server'})).data();
   await SCHContent.respondToProposal(r,vote);
   return (await ref.get({source:'server'})).data().automation.phase;
 },{key,vote});
 const anonymousKey=await offerLegacy('pdf-0333');
 await proposeLegacy(anonymousKey);
 assert.equal(await answerLegacy(anonymousKey,'X'),'changes');
 assert.equal(await anon.evaluate(async()=> (await SCHContent.db.doc('corrections/an~pdf-0333').get({source:'server'})).exists),false);
 await proposeLegacy(anonymousKey);
 assert.equal(await answerLegacy(anonymousKey,'O'),'applied');
 assert.equal(await anon.evaluate(async()=>{
   const d=(await SCHContent.db.doc('corrections/an~pdf-0333').get({source:'server'})).data();
   return d.stem==='복원한 질문?'&&!('editorName' in d||'reporterName' in d);
 }),true);
 // The administrator can still finish a request made in an older app.
 const pendingKey=await offerLegacy('pdf-0342');
 await proposeLegacy(pendingKey);
 const acceptedPatch=await anon.evaluate(async key=>
   (await SCHContent.db.doc('reports/'+key).get({source:'server'})).data().proposal.patch,pendingKey);
 await env.withSecurityRulesDisabled(c=>setDoc(doc(c.firestore(),'reports/'+pendingKey),
   {approvalRequested:true,automation:{phase:'requested'},suggestion:acceptedPatch,updatedAt:new Date()},{merge:true}));
 assert.equal(await admin.evaluate(async key=>{
   const r=(await SCHContent.db.doc('reports/'+key).get({source:'server'})).data();
   return SCHContent.publishReviewed(r,SCHContent.originals.get('an~pdf-0342'),r.suggestion,0);
 },pendingKey),1);
 console.log('Verified anonymous approval, rejection and legacy pending requests.');
 // A waiting proposal is editable. Only an explicit administrator action can
 // turn the new draft into a public revision with a matching private receipt.
 const unsolved=await admin.evaluate(()=>[...SCHContent.originals.values()].find(q=>q.sid==='an'&&
   q.no.startsWith('pdf-')&&!['pdf-0333','pdf-0340','pdf-0342'].includes(q.no)&&
   !q.stemMissing&&q.stem&&q.choices.length===5&&!SCHContentCore.fixedChoices(q)).no);
 const reviewKey=await offerLegacy(unsolved);
 await proposeLegacy(reviewKey);
 await admin.locator('#refreshReports').click();
 await admin.locator('.admin-report').filter({hasText:'제보자 승인 대기'}).filter({hasText:legacy.uid}).locator('.edit-report').click();
 await admin.waitForFunction(()=>document.querySelector('#editStem').value==='복원한 질문?');
 assert(await admin.locator('#publishCorrection').isHidden());
 assert(await admin.locator('#publishAsAdmin').isEnabled());
 assert(await admin.locator('#beforeQuestion').evaluate(el=>el.getBoundingClientRect().right<document.querySelector('#editStem').getBoundingClientRect().left));
 const beforeEdit=await admin.locator('#beforeQuestion').innerText();
 await admin.locator('#switchEditor').click();
 const whole=admin.locator('#editAll');
 await whole.fill('[지문]\n잘못된 입력');
 await admin.locator('#publishAsAdmin').click();
 assert.match(await admin.locator('#combinedError').textContent(),/보기/);
 assert(await admin.locator('#reviewConfirm').isHidden());
 await whole.fill('[지문]\n관리자가 고친 질문?\n[보기]\n첫 보기\n둘째 보기\n[해설]\n관리자 해설 $x^2$');
 assert.equal(await admin.locator('#combinedEditor .sch-sample .katex').count(),1);
 await whole.fill('[지문]\n관리자가 고친 질문?\n[보기]\n첫 보기\n둘째 보기\n[해설]\n관리자 해설 <b>그대로</b>');
 await admin.locator('[name=answerMode][value=replace]').check();
 await admin.locator('#editAnswers input[value="1"]').check();
 await admin.locator('#switchEditor').click();
 assert.equal(await admin.locator('#editStem').inputValue(),'관리자가 고친 질문?');
 assert.equal(await admin.locator('#beforeQuestion').innerText(),beforeEdit);
 await admin.locator('#previewCorrection').click();
 assert.equal(await admin.locator('#correctionPreview b').count(),0);
 await admin.locator('#adminSourceToggle').click();
 await admin.waitForFunction(()=>document.querySelector('#adminSource img')?.naturalWidth>0);
 const adminPage=admin.locator('#adminSourcePage');
 const currentPage=Number(await adminPage.inputValue());
 const adjacent=currentPage===1?2:currentPage-1;
 await adminPage.fill(String(adjacent));await adminPage.press('Enter');
 assert.equal(await adminPage.inputValue(),String(adjacent));
 assert.ok(await admin.locator('#correctionPreview').isVisible());
 assert.equal(await admin.locator('#editStem').inputValue(),'관리자가 고친 질문?');
 assert.ok(await admin.locator('#reviewConfirm').isHidden());
 await admin.locator('#adminSourceToggle').click();
 console.log('Verified full-page source navigation preserves the admin preview without submitting.');
 assert.equal(await anon.evaluate(async no=>(await SCHContent.db.doc('corrections/an~'+no).get({source:'server'})).exists,unsolved),false);
 await admin.locator('#publishAsAdmin').click();
 const confirmReview=admin.getByRole('dialog',{name:'검수한 내용을 게시할까요?'});
 assert(await confirmReview.isVisible());
 assert.equal(await admin.locator('#reviewQuestion').innerText(),await admin.locator('#editorTitle').innerText());
 assert.match(await admin.locator('#reviewChanges').innerText(),/보기/);
 await admin.locator('#clearReviewNote').check();
 await admin.keyboard.press('Escape');
 await confirmReview.waitFor({state:'hidden'});
 assert.equal(await anon.evaluate(async no=>(await SCHContent.db.doc('corrections/an~'+no).get({source:'server'})).exists,unsolved),false);
 await admin.locator('#publishAsAdmin').click();
 assert.equal(await admin.locator('#clearReviewNote').isChecked(),false);
 await admin.locator('#clearReviewNote').check();
 await admin.getByRole('button',{name:'게시하고 제보 완료'}).click();
 await admin.waitForFunction(()=>document.querySelector('#editorStatus').textContent.includes('관리자 검수로 게시했습니다'));
 assert.match(await admin.locator('#editorStatus').innerText(),/기본 완료 문구를 지웠습니다/);
 assert(await anon.evaluate(async key=>{
   const r=(await SCHContent.db.doc('reports/'+key).get({source:'server'})).data();
   const d=(await SCHContent.db.doc('corrections/an~'+r.no).get({source:'server'})).data();
   return r.adminReviewed&&r.status==='resolved'&&r.moderatorNote===''&&r.automation.phase==='applied'&&!r.proposal&&!r.vote&&
     r.appliedProposal.stem===d.stem&&d.stem==='관리자가 고친 질문?'&&d.choices.length===2&&
     d.answers[0]===1&&r.appliedRevision===d.revision&&d.revision===1;
 },reviewKey));
 console.log('Verified in-page admin confirmation, cancel, explicit publication and cleared receipt.');
 const [studyTab]=await Promise.all([admin.context().waitForEvent('page'),admin.locator('#questionLink').click()]);
 await studyTab.waitForURL('**/*question='+unsolved);
 await admin.locator('#adminSubject').selectOption('an');
 await admin.locator('#adminSearch').fill('340');
 await admin.locator('#adminResults button[data-question="pdf-0340"]').click();
 await admin.waitForFunction(()=>!document.querySelector('#editStem').disabled);
 assert.equal(await admin.locator('#editStem').inputValue(),'제보로 다시 수정한 질문?');
 await admin.locator('#questionLink').click();
 await studyTab.waitForURL('**/*question=pdf-0340',{timeout:8000});
 assert.equal(admin.context().pages().length,2);
 await studyTab.close();
 await admin.setViewportSize({width:390,height:844});
 assert(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'editor fits mobile');
 await admin.locator('#adminSourceToggle').click();
 await admin.locator('#adminSourceQuestion').click();
 assert.equal(await admin.locator('#adminSourcePage').inputValue(),'144');
 assert(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'admin PDF fits mobile');
 await admin.locator('#adminSourceToggle').click();
 console.log('Verified pending administrator publication, combined editor, side-by-side comparison and tab reuse.');
 // Simulate the two worker-owned documents, never real reports or AI calls.
 const samples=await learner.evaluate(async()=>{
   const all=[...SCHContent.originals.values()].filter(q=>q.sid==='an'&&q.no.startsWith('pdf-')&&
     !SCHContent.corrections.has('an~'+q.no)&&q.choices.length===5&&q.answer.length===1&&q.stem&&
     !q.stemMissing&&!SCHContentCore.fixedChoices(q)&&!SCHContentCore.missingPrompt(q)).slice(-2);
   return Promise.all(all.map(async q=>{
     const patch={stem:'자동 검토한 질문?',answerMode:'keep',answers:[],references:[],explanation:'검토 결과',reason:'원문 복원'};
     return {no:q.no,basis:await SCHContent.getHash('an~'+q.no),
       proposal:{id:crypto.randomUUID(),...SCHContentCore.comparePatch(q,q,patch,'문제·선지')}};
   }));
 });
 const seedOffer=async({no,basis,proposal})=>{
   const id=reporter.uid+'~an~'+no,submission=new Date();
   await env.withSecurityRulesDisabled(async c=>{
     const db=c.firestore();
     await setDoc(doc(db,'reviewJobs/'+id),{phase:'approval',submission,basis,revision:0,proposalId:proposal.id,patch:proposal.patch});
     await setDoc(doc(db,'reports/'+id),{uid:reporter.uid,no,sid:'an',reporterName:'문항검토자',status:'reviewing',
       category:'문제·선지',message:'[원문 대조] 지문을 고쳐주세요.',moderatorNote:'',automation:{phase:'approval'},proposal,
       lastSubmittedAt:submission,updatedAt:submission});
   });
   const toast=learner.locator('#reportNotice button').filter({hasText:'AI 수정안이 완성됐어요'});
   await toast.waitFor();
   assert.ok(!await receipt.isVisible());
   await toast.click();
   assert.match(await receipt.locator('.rp-after').innerText(),/자동 검토한 질문/);
   return id;
 };
 const finalId=await seedOffer(samples[0]);
 await receipt.locator('[data-edit-proposal]').click();
 assert.equal(await panel.locator('#rfStem').inputValue(),'자동 검토한 질문?');
 assert.doesNotMatch(await currentStem.textContent(),/자동 검토한 질문/);
 assert.ok(await panel.locator('.rf-pair.rf-edited #rfStem').isVisible());
 assert.equal(await panel.locator('#rfExplanation').inputValue(),'검토 결과');
 await panel.locator('#rfStem').fill('제보자가 직접 손본 질문?');
 await submit.click();await panel.locator('#rfPreview').waitFor();
 assert.match(await panel.locator('.rf-after').innerText(),/직접 손본 질문/);
 await submit.click();
 await panel.getByText('문항에 반영했어요',{exact:true}).waitFor();
 await panel.locator('#rfClose').click();
 await receipt.locator('.rp-after').filter({hasText:'직접 손본 질문'}).waitFor();
 assert.ok(await admin.evaluate(async id=>{
   const read=async path=>(await SCHContent.db.doc(path).get({source:'server'})).data();
   const r=await read('reports/'+id), d=await read('corrections/an~'+r.no);
   return r.reporterEdited&&r.status==='resolved'&&r.appliedProposal.stem===d.stem&&d.reporterName==='문항검토자';
 },finalId));
 await receipt.locator('footer button').click();
 const delegatedId=await seedOffer(samples[1]);
 await receipt.locator('[data-vote="X"]').click();
 await receipt.getByText('관리자에게 맡겼어요',{exact:true}).waitFor();
 await admin.locator('#refreshReports').click();
 await admin.getByRole('button',{name:'위임받은 수정안 검수'}).click();
 await admin.waitForFunction(()=>document.querySelector('#editStem').value==='자동 검토한 질문?');
 assert.ok(await admin.evaluate(async id=>{
   const r=(await SCHContent.db.doc('reports/'+id).get({source:'server'})).data();
   return r.automation.phase==='admin'&&r.proposal&&!r.vote&&!(await SCHContent.db.doc('corrections/an~'+r.no).get({source:'server'})).exists;
 },delegatedId));
 await receipt.locator('footer button').click();
 console.log('Verified AI final edit, live comparison, reporter credit and delegation without publication.');
 // A decision may only have an administrator note. Reconstruct a candidate
 // from the visible question and require the reporter to approve the diff.
 // Replay the uncorrected legacy import for the suggestion path. The
 // deployed item itself already ships with the restored fifth option.
 const raw=fs.readFileSync(path.join(root,'data.js'),'utf8');
 const legacy206=JSON.parse(raw.slice(raw.indexOf('{'),raw.lastIndexOf('}')+1)).subjects
   .find(s=>s.id==='ob').items.find(q=>String(q.no)==='206');
 await learner.evaluate(q=>{
   for(const map of [SCHContent.originals,SCHContent.questions]){
     const item=map.get('ob~206');
     Object.assign(item,q,{learnerExplanation:q.learnerExplanation||q.originalAnswerText});
   }
 },legacy206);
 const decisionId=reporter.uid+'~ob~206';
 await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore(),at=new Date();
   await setDoc(doc(db,'reportReviews/'+decisionId),{state:'pending',sid:'ob',no:'206',lastSubmittedAt:at,updatedAt:at});
   await setDoc(doc(db,'reports/'+decisionId),{uid:reporter.uid,sid:'ob',no:'206',reporterName:'문항검토자',
     status:'reviewing',category:'문제·선지',message:'보기 누락',moderatorNote:'',automation:{phase:'decision'},updatedAt:at,lastSubmittedAt:at});
 });
 await learner.locator('#reportNotice button').filter({hasText:'수정 초안이 준비됐어요'}).click();
 await receipt.getByRole('button',{name:'수정 전후 확인하기',exact:true}).click();
 await panel.locator('#rfPreview').waitFor();
 assert.equal(await panel.locator('.rf-before p').filter({hasText:/^5[.] /}).count(),0);
 assert.match(await panel.locator('.rf-after').innerText(),/5[.] 광범위 회음절개 및 자궁저부 압박/);
 assert.match(await panel.locator('.rf-after').innerText(),/정답 3번/);
 await submit.click();
 await panel.getByText('문항에 반영했어요',{exact:true}).waitFor();
 await panel.locator('#rfClose').click();
 await receipt.locator('footer button').click();
 assert.ok(await admin.evaluate(async()=>{
   const d=(await SCHContent.db.doc('corrections/ob~206').get({source:'server'})).data();
   return d.choices.length===5&&d.answers.join()==='3'&&!d.explanation.endsWith(d.choices[4]);
 }));
 console.log('Verified decision review with missing fifth option restored and grading preserved.');
 // Reporter's image-only change, live preview and rendering on a separate client.
 const graphId=reporter.uid+'~ob~207';
 await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore(),at=new Date();
   await setDoc(doc(db,'reportReviews/'+graphId),{state:'pending',sid:'ob',no:'207',lastSubmittedAt:at,updatedAt:at});
   await setDoc(doc(db,'reports/'+graphId),{uid:reporter.uid,sid:'ob',no:'207',reporterName:'문항검토자',
     status:'reviewing',category:'그림·표',message:'그림 복원',moderatorNote:'',automation:{phase:'decision'},updatedAt:at,lastSubmittedAt:at});
 });
 await learner.locator('#reportNotice button').filter({hasText:'관리자에게 검토를 요청했어요'}).click();
 await receipt.getByRole('button',{name:'내가 직접 고치기',exact:true}).click();
 await panel.locator('#rfFigure summary').click();
 await panel.getByRole('button',{name:'심박동·자궁수축 그래프 선택'}).click();
 const left=panel.locator('#rfFigure .crop-adjust input').first();
 await left.fill('6.5');await left.blur();
 assert.ok(await panel.locator('.rf-pair.rf-edited #rfFigure').isVisible());
 await panel.locator('#rfFigure summary').click();
 await panel.locator('#rfFigure > .crop-preview .crop-result img').waitFor();
 await submit.click();
 await panel.locator('.rf-after .crop-result img').waitFor();
 assert.match(await panel.locator('#rfPreview strong').first().innerText(),/변경 항목 +문제 그림$/);
 await submit.click();
 await panel.getByText('문항에 반영했어요',{exact:true}).waitFor();
 await panel.locator('#rfClose').click();
 await receipt.locator('.rp-after .crop-result img').waitFor();
 await receipt.locator('footer button').click();
 await reader.goto(base+'?subject=ob&question=207');
 await reader.locator('.corrected-figure img').waitFor();
 await reader.waitForFunction(()=>window.SCHContent?.questions.get('ob~207')?.adminCorrection?.figure?.[1]===650 &&
   document.querySelector('.corrected-figure img')?.naturalWidth>0);
 assert.deepEqual(await reader.evaluate(()=>{const q=SCHContent.questions.get('ob~207');return [q.answer,q.adminCorrection.figure,q.gradingVersion===SCHContent.originals.get('ob~207').gradingVersion];}),[[5],[109,650,4070,8332,6400],true]);
 console.log('Verified image-only change, report receipt, unchanged grading and second device.');
 // A shipped image must be removable independently of stem and answers.
 const hiddenId=reporter.uid+'~ob~120';
 await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore(),at=new Date();
   await setDoc(doc(db,'reportReviews/'+hiddenId),{state:'pending',sid:'ob',no:'120',lastSubmittedAt:at,updatedAt:at});
   await setDoc(doc(db,'reports/'+hiddenId),{uid:reporter.uid,sid:'ob',no:'120',reporterName:'문항검토자',
     status:'reviewing',category:'그림·표',message:'불필요한 그림 삭제',moderatorNote:'',automation:{phase:'decision'},updatedAt:at,lastSubmittedAt:at});
 });
 await learner.locator('#reportNotice button').filter({hasText:'관리자에게 검토를 요청했어요'}).click();
 await receipt.getByRole('button',{name:'내가 직접 고치기',exact:true}).click();
 await panel.locator('#rfFigure summary').click();
 const hide=panel.getByRole('button',{name:'문제 그림 없애기',exact:true});
 await hide.click();
 await panel.getByRole('button',{name:'기본 그림으로 복원',exact:true}).click();
 // The expanded picker replaces the collapsed summary preview on screen.
 await panel.locator('#rfFigure .crop-preview img').filter({visible:true}).waitFor();
 await hide.click();
 await submit.click();
 await panel.locator('.rf-before .crop-preview img').waitFor();
 assert.match(await panel.locator('.rf-after .crop-preview').innerText(),/문제 그림 없음/);
 await submit.click();
 await panel.getByText('문항에 반영했어요',{exact:true}).waitFor();
 await panel.locator('#rfClose').click();
 await receipt.locator('.rp-after .crop-preview').filter({hasText:'문제 그림 없음'}).waitFor();
 await receipt.locator('footer button').click();
 await reader.goto(base+'?subject=ob&question=120');
 await reader.waitForFunction(()=>window.SCHContent?.questions.get('ob~120')?.adminCorrection?.figure?.[0]==='hidden');
 assert.equal(await reader.locator('img[src*="p0120_1.webp"]').filter({visible:true}).count(),0);
 assert.deepEqual(await reader.evaluate(()=>SCHContent.questions.get('ob~120').answer),[2]);
 const figureOnly=reader.locator('#q120');
 await figureOnly.getByRole('button',{name:'해설 보기',exact:true}).click();
 await figureOnly.locator('.explain .report-credit').waitFor();
 assert.equal(await figureOnly.locator('.admin-correction').count(),0);
 assert.equal(await figureOnly.locator('.explain .source-explanation').count(),1);
 assert.doesNotMatch(await figureOnly.locator('.explain').textContent(),/정정 전 해설·원문 확인/);
 console.log('Verified removing a default figure without changing the grade or duplicating the explanation.');
 // Older decision reports get a reviewable, revision-checked spacing draft.
 const spacingId=reporter.uid+'~ob~211';
 await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore(),at=new Date();
   await setDoc(doc(db,'reportReviews/'+spacingId),{state:'pending',sid:'ob',no:'211',lastSubmittedAt:at,updatedAt:at});
   await setDoc(doc(db,'reports/'+spacingId),{uid:reporter.uid,sid:'ob',no:'211',reporterName:'문항검토자',
     status:'reviewing',category:'해설',message:'[원문 검토] 원문 자체의 정답이나 해설을 검토해 주세요. 띄어쓰기 고쳐주세요',moderatorNote:'',automation:{phase:'decision'},updatedAt:at,lastSubmittedAt:at});
 });
 await learner.locator('#reportNotice button').filter({hasText:'수정 초안이 준비됐어요'}).click();
 await receipt.getByText('띄어쓰기 7곳',{exact:true}).waitFor();
 assert.ok(await learner.evaluate(()=>!SCHContent.corrections.has('ob~211')));
 await receipt.getByRole('button',{name:'이대로 수정 승인하기',exact:true}).click();
 await receipt.getByRole('heading',{name:'문항에 반영했어요',exact:true}).waitFor();
 await receipt.locator('footer button').click();
 await reader.waitForFunction(()=>SCHContent.corrections.has('ob~211'));
 assert.ok(await reader.evaluate(()=>{
   const base=SCHContent.originals.get('ob~211'),q=SCHContent.questions.get('ob~211');
   return q.stem.replaceAll(' ','')===base.stem.replaceAll(' ','')&&q.stem.length===base.stem.length-7&&
     q.gradingVersion===base.gradingVersion&&q.answer.join()==='1'&&JSON.stringify(q.choices)===JSON.stringify(base.choices)&&
     SCHContentCore.explanationOf(q)===SCHContentCore.explanationOf(base)&&q.adminCorrection.reporterName==='문항검토자';
 }));
 console.log('Verified seven spacing fixes on approval and unchanged answers on second device.');
 // The learner must see the same restored question and answer as the worker.
 for(const no of [717,718]){
   await reader.goto(base+'?subject=pm&question='+no);
   const card=reader.locator('#q'+no);
   await card.getByRole('button',{name:'해설 보기',exact:true}).click();
   const text=card.locator('.explain .source-explanation');
   await text.waitFor();
   assert.equal(await text.locator('table').count(),0);
   if(no===717){
     assert.match(await text.innerText(),/제일 낮음/);
     assert.doesNotMatch(await text.innerText(),/사회역학/);
   }else assert.match(await text.innerText(),/다학제적 접근이 필수적/);
 }
 console.log('Verified answer boundary and prose instead of a stale five-row table.');
 // The printed answer for pediatrics 769 starts on a separate page.
 await learner.goto(base+'?subject=pedi&question=769');
 await learner.locator('#q769 .report-question').click();
 await learner.getByRole('button',{name:'내가 직접 고치기',exact:true}).click();
 await toggleSource.click();await sourceAt(400,'pedi');
 await source.locator('#rfSourceAnswer').click();await sourceAt(401,'pedi');
 await source.locator('#rfSourceQuestion').click();await sourceAt(400,'pedi');
 assert.equal(await panel.locator('#rfChanges').textContent(),'변경 없음');
 await panel.locator('#rfClose').click();
 // A picture-only direct edit of the explanation stays out of the exam.
 await learner.goto(base+'?subject=pm&question=285');
 await learner.locator('#q285 .report-question').click();
 await learner.getByRole('button',{name:'내가 직접 고치기',exact:true}).click();
 const pane=panel.locator('#rfAnswerFigure');
 await pane.locator('summary').click();
 assert.equal(await pane.locator('select').inputValue(),'131');
 await pane.getByRole('button',{name:'숫자로 해설 영역 지정'}).click();
 assert.equal(await panel.locator('.rf-pair.rf-edited #rfFigure').count(),0);
 assert.ok(await panel.locator('.rf-pair.rf-edited #rfAnswerFigure').isVisible());
 await submit.click();
 await panel.locator('.rf-after .crop-result img').waitFor();
 assert.match(await panel.locator('#rfPreview strong').first().innerText(),/변경 항목 +해설 그림$/);
 await submit.click();
 await panel.getByText('문항에 반영했어요',{exact:true}).waitFor();
 await panel.locator('#rfClose').click();
 await reader.goto(base+'?subject=pm&question=285');
 await reader.waitForFunction(()=>window.SCHContent?.questions.get('pm~285')?.adminCorrection?.answerFigure?.[0]===131);
 assert.equal(await reader.locator('#q285 .corrected-answer-figure').count(),0);
 await reader.locator('#q285').getByRole('button',{name:'해설 보기',exact:true}).click();
 await reader.locator('#q285 .explain .corrected-answer-figure img').waitFor();
 assert.equal(await reader.locator('#q285 .admin-correction').count(),0);
 assert.deepEqual(await reader.evaluate(()=>{const q=SCHContent.questions.get('pm~285');return [q.answer,q.adminCorrection.figure||[],q.adminCorrection.answerFigure,q.gradingVersion===SCHContent.originals.get('pm~285').gradingVersion]}),[[4],[],[131,1000,2500,9000,7500],true]);
 console.log('Verified answer-only crop preview, direct publication, hidden until reveal, and unchanged grade on another device.');
 // Test a decision with no proposed patch. A grade-only change must work on
 // a narrow screen and keep the printed explanation and the approval credit.
 const gradeNo=await admin.evaluate(()=>[...SCHContent.originals.values()].find(q=>q.sid==='su'&&
   q.answer.length===1&&q.choices.length===5&&q.stem&&!q.stemMissing&&SCHContentCore.explanationOf(q)&&
   !SCHContent.corrections.has('su~'+q.no)&&!SCHContentCore.missingPrompt(q)).no);
 const gradeKey='su~'+gradeNo,gradeId=reporter.uid+'~'+gradeKey;
 await env.withSecurityRulesDisabled(async c=>{
   const db=c.firestore(),at=new Date();
   const submission={sid:'su',no:gradeNo,lastSubmittedAt:at,updatedAt:at};
   await setDoc(doc(db,'reportReviews/'+gradeId),{...submission,state:'pending'});
   await setDoc(doc(db,'reports/'+gradeId),{...submission,uid:reporter.uid,reporterName:'문항검토자',
     status:'reviewing',category:'문제·선지',message:'원문 채점 확인 테스트',moderatorNote:'',automation:{phase:'decision'}});
 });
 const row=admin.locator('.review-card').filter({hasText:'원문 채점 확인 테스트'});
 await row.getByRole('button',{name:'문항 직접 편집'}).click();
 const hold=admin.getByRole('radio',{name:'채점 보류',exact:true});
 await hold.check();
 const printed=await admin.locator('#editExplanation').inputValue();
 await admin.locator('#publishAsAdmin').click();
 await confirmReview.waitFor();
 assert.ok(await confirmReview.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
 assert.match(await confirmReview.innerText(),/정답/);
 await admin.locator('#clearReviewNote').check();
 await admin.locator('#reviewCommit').click();
 await admin.getByText(/관리자 검수로 게시했습니다.*기본 완료 문구를 지웠습니다/).waitFor();
 await row.waitFor({state:'detached'});
 assert.ok(await admin.evaluate(async({gradeKey,gradeId,printed})=>{
   const read=async path=>(await SCHContent.db.doc(path).get({source:'server'})).data();
   const d=await read('corrections/'+gradeKey),r=await read('reports/'+gradeId),h=await read('corrections/'+gradeKey+'/history/1');
   return d.revision===1&&d.answerMode==='ungraded'&&!d.answers.length&&d.explanation===printed&&
     d.reporterName==='문항검토자'&&r.moderatorNote===''&&r.status==='resolved'&&h.reportId===gradeId;
 },{gradeKey,gradeId,printed}));
 console.log('Verified a mobile decision with grading on hold, original explanation, credit, saved history and an empty receipt.');
 // Administrator sign-out removes private report content and editor drafts from DOM.
 await learner.evaluate(()=>firebase.auth().signOut());
 await learner.waitForFunction(()=>document.querySelector('#accountUid').textContent==='');
 assert.equal(await learner.locator('#accountCredit').textContent(),'—');
 assert.doesNotMatch(await learner.locator('#reportIdentity').textContent(),/문항검토자/);
 assert.equal(await learner.locator('.inbox-item').count(),0);
 await login(learner,editor);
 await learner.waitForFunction(()=>document.querySelector('#accountCredit').textContent==='0');
 assert.equal(await learner.locator('.inbox-item').count(),0);
 await admin.locator('#adminLogout').click();await admin.waitForFunction(()=>document.querySelector('#adminWorkspace').hidden);assert.equal(await admin.locator('#reportsList').textContent(),'');assert.equal(await admin.locator('#editExplanation').inputValue(),'');
 assert.deepEqual(errors,[]);for(const p of [learner,guest])assert(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'mobile overflow');
 console.log(JSON.stringify({status:'passed',checks:['3 corrected source questions','guest draft and verified report','admin access isolation','private reply','publish to two devices including guest','XSS-safe text','memo and attempt preservation','offline cache','revision conflict','immutable history restore','withdrawal regrading','logout privacy','mobile layout']}));
})().catch(async e=>{
 console.error(e,errors);
 for(const p of pages)if(!p.isClosed()){
   console.error(await p.locator('#rfStatus,#editorStatus,#reportsStatus,#reportStatus,.rp-vote-status').allTextContents().catch(()=>[]));
   await p.screenshot({path:path.join(out,`failure-${pages.indexOf(p)}.png`),fullPage:false}).catch(()=>{});
 }
 process.exitCode=1;
}).finally(async()=>{await browser?.close();await env?.cleanup();});
