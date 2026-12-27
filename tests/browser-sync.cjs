const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8767/dapchigi/';
let debugPages=[];
(async()=>{
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 const contexts=[],pages=[],errors=[];
 const email=`sync-${Date.now()}@example.test`,password='Testing-only-123!';
 const r=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
 assert.equal(r.status,200);
 const config='window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};';
 const code=fs.readFileSync(require('node:path').join(__dirname,'../cloud-sync.js'),'utf8').replace("auth.languageCode = 'ko';","auth.languageCode = 'ko'; auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true}); db.useEmulator('127.0.0.1',8080);");
 for(let i=0;i<2;i++){
   const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});contexts.push(context);
   await context.route('**/cloud-config.js*',route=>route.fulfill({contentType:'application/javascript',body:config}));
   await context.route('**/cloud-sync.js*',route=>route.fulfill({contentType:'application/javascript',body:code}));
   const page=await context.newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'?subject=path_cheonan1&question=pdf-0001');
   await page.evaluate(async({email,password})=>firebase.auth().signInWithEmailAndPassword(email,password),{email,password});
   await page.waitForFunction(()=>document.querySelector('#cloudLogin').hidden);
   await page.locator('#toggleBar').click();
 }
 const [a,b]=pages; debugPages=pages;a.on('dialog',d=>d.accept());
 await a.locator('.choice').nth(4).click();
 await b.waitForFunction(()=>document.querySelector('.result')?.textContent.includes('정답'));
 // Cumulative attempts, bookmarks, and memo-derived saved membership share the same account.
 await a.getByRole('button',{name:'다시 풀기',exact:true}).click(); await a.locator('.choice').first().click();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path_cheonan1['pdf-0001'].wrongCount===1);
 await a.getByRole('button',{name:'다시 풀기',exact:true}).click(); await a.locator('.choice').first().click();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path_cheonan1['pdf-0001'].wrongCount===2);
 await a.getByRole('button',{name:'오답노트에서 제외',exact:true}).click();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path_cheonan1['pdf-0001'].excludeWrong===true);
 assert.equal(await b.locator('[data-collection="twice"] .collection-count').innerText(),'0');
 await a.getByRole('button',{name:'오답노트에 다시 포함',exact:true}).click();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path_cheonan1['pdf-0001'].excludeWrong===false);
 await a.locator('.bookmark-btn').click();
 await b.waitForFunction(()=>document.querySelector('.bookmark-btn').getAttribute('aria-pressed')==='true');
 await a.locator('.memo-btn').click(); await a.locator('.memo-box textarea').fill('memo shared across devices');
 await b.waitForFunction(()=>document.querySelector('.saved-reason').textContent.includes('자동 보관'));
 await a.locator('.bookmark-btn').click();
 await b.waitForFunction(()=>document.querySelector('.bookmark-btn').getAttribute('aria-pressed')==='false');
 assert.equal(await b.locator('[data-collection="saved"] .collection-count').innerText(),'1');
 await a.getByRole('button',{name:'메모 삭제',exact:true}).click();
 await b.waitForFunction(()=>document.querySelector('[data-collection="saved"] .collection-count').textContent==='0');
 await b.selectOption('#subject','lm');
 await b.locator('.choice').first().click();
 await a.selectOption('#subject','lm');
 await a.waitForFunction(()=>document.querySelector('.result'));
 await a.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('모든 변경')); await b.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('모든 변경')); await contexts[0].setOffline(true);
 await a.selectOption('#subject','path_cheonan');
 const number=no=>a.evaluate(id=>SCHSubjects.find(SCHSubjects.subjects,'path_cheonan1',id).displayNo,no);
 const target=await number('pdf-0004');
 await a.locator('#jump').fill(target); await a.locator('#jump').press('Tab');
 await a.locator('.choice').first().click();
 await a.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path_cheonan1?.['pdf-0004']);
 await contexts[0].setOffline(false);
 await b.selectOption('#subject','path_cheonan');
 await b.locator('#jump').fill(target); await b.locator('#jump').press('Tab');
 await b.waitForFunction(()=>document.querySelector('.result'),null,{timeout:45000});
 // Deleted study progress propagates and is not restored by another device.
 await a.locator('#toggleSettings').click();
 await a.locator('#reset').click();
 await b.waitForFunction(()=>!document.querySelector('.result'),null,{timeout:45000});
 await b.waitForFunction(()=>!JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path_cheonan1?.['pdf-0004']);
 if(await a.locator('#studyControls').isHidden())await a.locator('#toggleBar').click();
 await a.locator('#jump').fill(await number('pdf-0001'));await a.locator('#jump').press('Tab');
 await a.locator('.bookmark-btn').click();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.bookmarks.v1')).path_cheonan1?.['pdf-0001']===true);
 // Simulate an independent offline answer and note edit in each profile.
 for(const p of pages)await p.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('모든 변경'));
 for(const context of contexts)await context.setOffline(true);
 for(const [i,p] of pages.entries())await p.evaluate(i=>{
   const set=(kind,value)=>{
     const key='dapchigi.'+kind+'.v1',map=JSON.parse(localStorage.getItem(key)||'{}');
     (map.path_cheonan1??={})['pdf-0001']=value;
     localStorage.setItem(key,JSON.stringify(map));DAPCHIGI_SYNC.capture(kind,map);
   };
   set('progress',{picked:[i],attempts:1,wrongCount:i,ok:!i,lastAttemptAt:Date.now()});
   set('notes','concurrent-'+i);
 },i);
 for(const context of contexts)await context.setOffline(false);
 for(const p of pages){
   await p.waitForFunction(()=>{
     const v=JSON.parse(localStorage.getItem('dapchigi.progress.v1')).path_cheonan1?.['pdf-0001'];
     return v?.attempts===2&&v.wrongCount===1;
   });
   await p.waitForFunction(()=>document.querySelector('#syncStatus').textContent.includes('모든 변경'));
 }
 assert((await Promise.all(pages.map(p=>p.evaluate(()=>!document.querySelector('#recoverNotes').hidden)))).some(Boolean));
 console.log('Study synchronization',await a.evaluate(()=>DAPCHIGI_SYNC.metrics));
 // Exercise both a warm device and a new local journal restored from studyCache.
 await b.reload();
 await b.waitForFunction(()=>DAPCHIGI_SYNC.metrics.sessions.some(s=>s.mode==='warm'));
 console.log('Warm device',await b.evaluate(()=>DAPCHIGI_SYNC.metrics.sessions[0]));
 await b.evaluate(async()=>{
   const auth=firebase.auth(),db=firebase.firestore();
   if(!auth.emulatorConfig||firebase.app().options.projectId!=='demo-dapchigi')throw Error('Requires emulator');
   const uid=auth.currentUser.uid,records=db.collection('users').doc(uid).collection('records');
   const batch=db.batch();
   for(let i=1;i<=65;i++){
     const no='pdf-'+String(i).padStart(4,'0');
     batch.set(records.doc('bookmarks~an~'+no),{kind:'bookmarks',sid:'an',no,clock:Date.now(),op:'cache-test-'+i,
       payload:'true',syncedAt:firebase.firestore.FieldValue.serverTimestamp()});
   }
   await batch.commit();
   const docs=await records.get({source:'server'});
   const since=Math.max(...docs.docs.map(d=>d.data().syncedAt.toMillis()));
   await StudyPages.publish(db,uid,docs.docs.map(d=>{const {syncedAt,...entry}=d.data();return entry;}),Math.floor(since),()=>true);
   localStorage.removeItem('dapchigi.sync.checkpoint.'+uid);
   localStorage.removeItem('dapchigi.sync.journal.'+uid);
   for(const k of DapchigiSyncCore.KINDS)localStorage.removeItem('dapchigi.'+k+'.v1');
 });
 await b.reload();
 await b.waitForFunction(()=>DAPCHIGI_SYNC.metrics.sessions.length&&DAPCHIGI_SYNC.metrics.cacheHits===1);
 console.log('Restored device',await b.evaluate(()=>DAPCHIGI_SYNC.metrics));
 await a.locator('#openAccount').click();await a.locator('#cloudLogout').click();await a.locator('#closeAccount').click();
 await a.waitForFunction(()=>!document.querySelector('#cloudLogin').hidden);
 const secondEmail=`other-${Date.now()}@example.test`;
 await a.evaluate(async({email,password})=>firebase.auth().createUserWithEmailAndPassword(email,password),{email:secondEmail,password});
 await a.waitForFunction(()=>document.querySelector('#cloudLogin').hidden);
 assert(await a.locator('#recoverNotes').isHidden());
 if(await a.locator('#studyControls').isHidden())await a.locator('#toggleBar').click();
 await a.selectOption('#subject','lm');
 assert.equal(await a.locator('.result').count(),0,'other account has no previous answers');
 assert.equal(await a.locator('[data-collection="saved"] .collection-count').innerText(),'0');
 assert.equal(await a.locator('[data-collection="twice"] .collection-count').innerText(),'0');
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({status:'passed',checks:['two separate browser profiles share answers','different subjects merge','offline changes upload after reconnect','reset syncs','account switch isolates records','no page errors']}));
 await browser.close();
})().catch(async e=>{console.error(e); for(const p of debugPages) console.log(await p.evaluate(()=>({status:document.querySelector('#syncStatus').textContent,online:navigator.onLine,card:document.querySelector('.card')?.textContent.slice(0,150),journal:JSON.parse(localStorage.getItem('dapchigi.sync.journal.'+firebase.auth().currentUser.uid))})));process.exit(1)});


