const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8770/dapchigi/';
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try{
  const email=`prefs-${Date.now()}@example.test`,password='Testing-only-123!';
  const signup=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});assert.equal(signup.status,200);
  const contexts=[],pages=[],errors=[];
  const code=fs.readFileSync(path.join(__dirname,'../cloud-sync.js'),'utf8').replace("auth.languageCode = 'ko';","auth.languageCode = 'ko'; auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true}); db.useEmulator('127.0.0.1',8080);");
  for(let i=0;i<2;i++){
   const ctx=await browser.newContext({viewport:{width:i?390:1365,height:900},serviceWorkers:'block'});contexts.push(ctx);
   await ctx.route('**/cloud-config.js',r=>r.fulfill({contentType:'application/javascript',body:'window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};'}));
   await ctx.route('**/cloud-sync.js',r=>r.fulfill({contentType:'application/javascript',body:code}));
   const page=await ctx.newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base);await page.evaluate(async({email,password})=>firebase.auth().signInWithEmailAndPassword(email,password),{email,password});
   await page.waitForFunction(()=>document.querySelector('#cloudLogin').hidden);await page.locator('#toggleBar').click();
  }
  const [a,b]=pages;
  async function settled(p){await p.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('모든 변경'),null,{timeout:45000});}
  async function field(p,id,value){await p.waitForFunction(({id,value})=>document.getElementById(id).value===value,{id,value},{timeout:45000});}
  await a.selectOption('#subject','eye');await field(b,'subject','eye');
  await a.locator('#openAccount').click();
  await a.selectOption('#progressYear','2023');await field(b,'progressYear','2023');
  assert.equal(await b.locator('#year').inputValue(),'');
  await a.locator('#closeAccount').click();
  const years=await a.locator('#year option').evaluateAll(n=>n.map(x=>x.value).filter(Boolean));
  const grades=await a.locator('#grade option').evaluateAll(n=>n.map(x=>x.value).filter(Boolean));
  assert.ok(years.length>1&&grades.length>1);
  await a.selectOption('#year',years[0]);await a.selectOption('#grade',grades[0]);await a.selectOption('#yearMode','exact');await a.selectOption('#sort','qnum');
  await a.locator('[data-view="single"]').click();
  await field(b,'year',years[0]);await field(b,'grade',grades[0]);await field(b,'yearMode','exact');await field(b,'sort','qnum');
  assert.equal(await b.locator('[data-view="single"]').getAttribute('aria-pressed'),'true');
  await a.locator('#toggleSettings').click();
  await a.locator('#floatingEnabled').uncheck();await a.locator('#toggleBar').click();
  await b.waitForFunction(()=>!document.querySelector('#floatingEnabled').checked);
  await b.reload();await field(b,'year',years[0]);await field(b,'grade',grades[0]);await settled(a);await settled(b);
  assert(await b.evaluate(()=>Number(localStorage.getItem('dapchigi.sync.checkpoint.'+firebase.auth().currentUser.uid))>0));
  await b.evaluate(()=>window.dispatchEvent(new Event('sch:quota')));
  await a.selectOption('#year',years[1]);await settled(a);
  assert.match(await b.locator('#syncStatus').textContent(),/한도/);
  await b.locator('#openAccount').click();await b.locator('#syncNow').click();
  await field(b,'year',years[1]);await settled(b);
  await b.locator('#closeAccount').click();
  await a.selectOption('#year',years[0]);await field(b,'year',years[0]);await settled(a);await settled(b);
  assert.equal(await b.locator('#floatingEnabled').isChecked(),false,'floating setting syncs and survives reload');
  // Two offline devices edit different fields; both changes must survive reconnection.
  await contexts[0].setOffline(true);await contexts[1].setOffline(true);
  await a.selectOption('#year',years[1]);await b.selectOption('#grade',grades[1]);
  await contexts[0].setOffline(false);await contexts[1].setOffline(false);
  await field(a,'grade',grades[1]);await field(b,'year',years[1]);await settled(a);await settled(b);
  // Explicit resets to an empty string must propagate too.
  await a.selectOption('#year','');await a.selectOption('#grade','');await a.selectOption('#yearMode','since');
  await field(b,'year','');await field(b,'grade','');
  await a.selectOption('#sort','default');await field(b,'sort','default');
  await a.selectOption('#subject','path_cheonan');await field(b,'subject','path_cheonan');
  const target=await a.evaluate(()=>SCHSubjects.find(SCHSubjects.subjects,'path_cheonan1','pdf-0004').displayNo);
  await a.locator('#jump').fill(target);await a.locator('#jump').press('Tab');await field(b,'jump',target);
  await b.locator('.memo-btn').click();await b.locator('.memo-box textarea').fill('진행 중인 메모 유지');
  await a.selectOption('#subject','lm');
  await b.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.preferences.v1')).app.subject==='lm');
  assert.equal(await b.locator('.memo-box textarea').inputValue(),'진행 중인 메모 유지');
  await b.locator('#toggleBar').focus();
  assert.equal(await b.locator('#subject').inputValue(),'path_cheonan');
  assert.equal(await b.locator('.card').getAttribute('data-no'),'pdf-0004');
  await b.locator('#openAccount').click();await b.locator('#resumeRemote').click();await field(b,'subject','lm');
  assert.equal(await b.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1')).path_cheonan1['pdf-0004']),'진행 중인 메모 유지');
  // A second account starts with defaults rather than the first account's selection.
  await b.evaluate(()=>firebase.auth().signOut());
  await b.evaluate(async({email,password})=>firebase.auth().createUserWithEmailAndPassword(email,password),{email:`other-${email}`,password});
  await b.waitForFunction(()=>document.querySelector('#subject').value===DAPCHIGI.subjects[0].id);
  assert.equal(await b.locator('#year').inputValue(),'');assert.equal(await b.locator('#grade').inputValue(),'');
  assert.equal(await b.locator('#floatingEnabled').isChecked(),true,'a different account gets the default enabled setting');
  assert.equal(await b.locator('#progressYear').inputValue(),'');
  assert.deepEqual(await b.evaluate(()=>JSON.parse(localStorage.getItem('dapchigi.notes.v1'))),{});
  assert.deepEqual(errors,[]);
  console.log('Preference sync passed: desktop/phone, reload, offline field merge, empty reset, question position, active memo preservation and account isolation.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exit(1)});
