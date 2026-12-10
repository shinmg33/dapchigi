const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base=process.env.DAPCHIGI_BASE_URL||'http://127.0.0.1:8767/dapchigi/';
let debugPages=[];
(async()=>{
 const browser=await chromium.launch({headless:true,executablePath:'C:/Program Files/Google/Chrome/Application/chrome.exe'});
 const contexts=[],pages=[],errors=[];
 const email=`sync-${Date.now()}@example.test`,password='Testing-only-123!';
 const r=await fetch('http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-api-key',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({email,password,returnSecureToken:true})});
 assert.equal(r.status,200);
 const config='window.DAPCHIGI_CLOUD={apiKey:"fake-api-key",projectId:"demo-dapchigi",authDomain:"localhost"};';
 const code=fs.readFileSync(require('node:path').join(__dirname,'../cloud-sync.js'),'utf8').replace("auth.languageCode = 'ko';","auth.languageCode = 'ko'; auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true}); db.useEmulator('127.0.0.1',8080);");
 for(let i=0;i<2;i++){
   const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block'});contexts.push(context);
   await context.route('**/cloud-config.js',route=>route.fulfill({contentType:'application/javascript',body:config}));
   await context.route('**/cloud-sync.js',route=>route.fulfill({contentType:'application/javascript',body:code}));
   const page=await context.newPage();pages.push(page);page.on('pageerror',e=>errors.push(e.message));
   await page.goto(base+'?subject=path_cheonan1');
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
 await a.selectOption('#subject','path_cheonan1');
 await a.locator('#jump').fill('4'); await a.locator('#jump').press('Tab');
 await a.locator('.choice').first().click();
 console.log('AFTER OFFLINE PICK',await a.evaluate(()=>({result:document.querySelector('.result')?.textContent,progress:localStorage.getItem('dapchigi.progress.v1'),item:window.DAPCHIGI.subjects.find(s=>s.id==='path_cheonan1').items[3].answer}))); await contexts[0].setOffline(false);
 await b.selectOption('#subject','path_cheonan1');
 await b.locator('#jump').fill('4'); await b.locator('#jump').press('Tab');
 await b.waitForFunction(()=>document.querySelector('.result'),null,{timeout:45000});
 // Deleted study progress propagates and is not restored by another device.
 await a.locator('#toggleSettings').click();
 await a.locator('#reset').click();
 await b.waitForFunction(()=>!document.querySelector('.result'),null,{timeout:45000});
 await a.locator('.bookmark-btn').click();
 await b.waitForFunction(()=>JSON.parse(localStorage.getItem('dapchigi.bookmarks.v1')).path_cheonan1?.['pdf-0001']===true);
 await a.locator('#cloudLogout').click();
 await a.waitForFunction(()=>!document.querySelector('#cloudLogin').hidden);
 const secondEmail=`other-${Date.now()}@example.test`;
 await a.evaluate(async({email,password})=>firebase.auth().createUserWithEmailAndPassword(email,password),{email:secondEmail,password});
 await a.waitForFunction(()=>document.querySelector('#cloudLogin').hidden);
 if(await a.locator('#studyControls').isHidden())await a.locator('#toggleBar').click();
 await a.selectOption('#subject','lm');
 assert.equal(await a.locator('.result').count(),0,'other account has no previous answers');
 assert.equal(await a.locator('[data-collection="saved"] .collection-count').innerText(),'0');
 assert.equal(await a.locator('[data-collection="twice"] .collection-count').innerText(),'0');
 assert.deepEqual(errors,[]);
 console.log(JSON.stringify({status:'passed',checks:['two separate browser profiles share answers','different subjects merge','offline changes upload after reconnect','reset syncs','account switch isolates records','no page errors']}));
 await browser.close();
})().catch(async e=>{console.error(e); for(const p of debugPages) console.log(await p.evaluate(()=>({status:document.querySelector('#syncStatus').textContent,online:navigator.onLine,card:document.querySelector('.card')?.textContent.slice(0,150),journal:JSON.parse(localStorage.getItem('dapchigi.sync.journal.'+firebase.auth().currentUser.uid))})));process.exit(1)});


